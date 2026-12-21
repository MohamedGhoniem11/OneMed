import { randomUUID } from "node:crypto";
import { validReplacementPassword } from "../../shared/password-policy.js";
import { getIdp } from "../auth/index.js";
import { MFA_POLICY_REF, MFA_RECORD, policyFor, validMfaSession } from "./mfa-policy.service.js";
import { PASSWORD_CHANGE_RECOVERY_REQUIRED } from "../constants/auth.js";
import { ROLES } from "../constants/roles.js";
import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";
import { appendAudit } from "./audit.service.js";

const ATTEMPTS = "authPasswordChangeAttempts";
const MAX_ATTEMPTS = 5;
const COOLDOWN = 15 * 60_000;
const expires = (value) => !(new Date(value ?? 0).getTime() > Date.now());
const epoch = (row) => row?.credentialEpoch ?? null;
const notCurrent = () => httpError(401, "Sign in again before changing your password.");
const conflict = () => httpError(409, "Account settings changed. Sign in again and retry.");
const wrongPassword = () => httpError(403, "Current password was not accepted.");
const limited = () => httpError(429, "Too many attempts. Try again later.");
const unavailable = () => httpError(503, "Password change could not be confirmed.");

function assertCurrent(original, account, session, row, factor) {
  if (!account || account.id !== original.id || !ROLES.includes(account.role) ||
      (account.status != null && account.status !== "active") || !session || session.revokedAt ||
      session.userId !== account.id || session.role !== original.role || expires(session.expiresAt) ||
      expires(session.idleExpiresAt) || !validMfaSession(policyFor(row), account, factor, session) ||
      (account.loginPinEnabled === true && session.pinVerified !== true)) throw notCurrent();
  if (account.credentialUpdatePending || account.role !== original.role || account.email !== original.email ||
      ["credentialEpoch", "affiliationChangedAt", "sessionInvalidBefore"]
        .some(field => (account[field] ?? null) !== (original[field] ?? null))) throw conflict();
  if (epoch(session) !== epoch(account)) throw notCurrent();
}

function reserve(row) {
  const now = Date.now();
  const inWindow = row?.until > now;
  const count = inWindow ? row.count : 0;
  if (count >= MAX_ATTEMPTS) throw limited();
  return { count: count + 1, until: inWindow ? row.until : now + COOLDOWN };
}

/** Password changes are bound to the authenticated account and live session, never a client target. */
export async function changePassword(subject, actor, { currentPassword, newPassword }) {
  if (typeof currentPassword !== "string" || !currentPassword.length || currentPassword.length > 100) {
    throw httpError(400, "Enter your current password.");
  }
  if (!validReplacementPassword(newPassword)) throw httpError(400, "Choose a password of 12 to 100 characters");
  // The existing sign-in path trims outer whitespace before checking a password.
  // Reject it rather than silently changing the new secret or saving an unusable one.
  if (newPassword !== newPassword.trim()) throw httpError(400, "Choose a password without leading or trailing spaces.");
  if (currentPassword === newPassword) throw httpError(400, "Choose a different password.");

  const store = getStore();
  const accountRef = ["users", subject.id];
  const sessionRef = ["authSessions", actor.id];
  const attemptRef = [ATTEMPTS, subject.id];
  const factorRef = [MFA_RECORD, subject.id];
  await store.patchTogether([accountRef, sessionRef, attemptRef, MFA_POLICY_REF, factorRef], (account, session, attempts, row, factor) => {
    assertCurrent(subject, account, session, row, factor);
    return [null, null, reserve(attempts)];
  });

  const idp = getIdp();
  let identity;
  try {
    identity = await idp.signInWithPassword(subject.email, currentPassword);
  } catch (error) {
    if (error?.status === 401 || error?.status === 403) throw wrongPassword();
    if (error?.status === 429) throw limited();
    throw unavailable();
  }
  if (!identity?.uid) throw unavailable();
  if (identity.uid !== subject.id) throw wrongPassword();

  const credentialEpoch = randomUUID();
  await store.patchTogether([accountRef, sessionRef, MFA_POLICY_REF, factorRef], (account, session, row, factor) => {
    // Repeat the session and account checks after the provider call. A concurrent
    // reset, PIN/passkey change or sign-out must not turn stale proof into a write.
    assertCurrent(subject, account, session, row, factor);
    return [{ credentialUpdatePending: true, credentialEpoch, passwordResetId: null }, null];
  });

  let confirmed = false;
  try {
    await idp.updateUser(subject.id, { password: newPassword });
    confirmed = true;
  } catch {
    // A transport failure does not tell us whether the provider committed. Only
    // affirmative provider confirmation for the exact account can reopen sign-in.
    try {
      const result = await idp.signInWithPassword(subject.email, newPassword);
      confirmed = result?.uid === subject.id;
    } catch { /* Keep the account locked for authorized recovery. */ }
  }

  const now = new Date();
  await store.patchTogether([accountRef, attemptRef], (account) => {
    if (!account || epoch(account) !== credentialEpoch || account.credentialUpdatePending !== true) throw unavailable();
    return [{
      credentialUpdatePending: confirmed ? false : PASSWORD_CHANGE_RECOVERY_REQUIRED,
      credentialUpdatedAt: now, updatedAt: now,
    }, confirmed ? { count: 0, until: 0 } : null];
  });
  if (!confirmed) throw unavailable();

  // Changing the epoch invalidates every previous session and pending login
  // challenge without touching the separate PIN, authenticator or passkey.
  await appendAudit({ actorId: subject.id, actorRole: subject.role, action: "password_changed", resourceType: "auth" })
    .catch(() => console.error("[audit] password change event append failed"));
  return { signInAgain: true };
}
