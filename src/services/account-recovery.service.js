import { createHash, randomBytes, randomUUID } from "node:crypto";
import { validReplacementPassword } from "../../shared/password-policy.js";
import { getIdp } from "../auth/index.js";
import { PASSWORD_CHANGE_RECOVERY_REQUIRED } from "../constants/auth.js";
import { ROLES } from "../constants/roles.js";
import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";
import { appendAudit } from "./audit.service.js";
import { MFA_POLICY_REF, MFA_RECORD, assertCurrent, policyFor, requirePasswordInput } from "./mfa-policy.service.js";

// Both kinds share a single current receipt on the account. A replacement, an
// account-management change or a credential-epoch rotation voids older links.
const RECEIPTS = "accountPasswordResets";
const ADMIN_ATTEMPTS = "authAdminRecoveryAttempts";
const PIN_ATTEMPTS = "authPinRecoveryAttempts";
const REASONS = new Set(["owner_request", "forgotten", "suspected_compromise"]);
const KINDS = new Set(["password", "pin"]);
const LIFETIME = 30 * 60_000;
const LIMITED_WINDOW = 15 * 60_000;
const limited = () => httpError(429, "Too many attempts. Try again later.");
const unavailable = () => httpError(503, "Account recovery could not be confirmed.");
const closed = () => httpError(410, "This link is unavailable. Ask your administrator for a new one.");
const wrongPassword = () => httpError(403, "Current password was not accepted.");
const clearAttempts = () => ({ count: 0, until: 0 });
const digest = value => createHash("sha256").update(value).digest("hex");
const version = account => account?.credentialEpoch ?? null;
const isActive = account => account?.status === "active" && account.disabled !== true;
const adminCurrent = account => isActive(account) && account.role === "admin" && !account.credentialUpdatePending;
const profileMarker = account => [account.role, account.institutionId ?? null, account.affiliationChangedAt ?? null,
  account.sessionInvalidBefore ?? null, account.recoveryAuthorityRevision ?? null, version(account)];
const matches = (account, marker) => Array.isArray(marker) && marker.length === 6 &&
  profileMarker(account).every((value, i) => value === marker[i]);
const eligible = (account, kind) => isActive(account) && ROLES.includes(account.role) && (
  !account.credentialUpdatePending || (kind === "password" && account.credentialUpdatePending === PASSWORD_CHANGE_RECOVERY_REQUIRED)
) && (kind !== "pin" || account.loginPinEnabled === true);

const notices = {
  password: {
    requested: "A password reset link was issued. / صدر رابط لإعادة ضبط كلمة المرور.",
    completed: "Your account password was reset. / تمت إعادة ضبط كلمة مرور حسابك.",
  },
  pin: {
    requested: "A PIN recovery link was issued. / صدر رابط لاستعادة رمز الدخول.",
    completed: "Your sign-in PIN was removed. / تمت إزالة رمز الدخول.",
  },
};

// In-app only, in the credential transaction. Never push, email or include the
// receipt, reason, operator name, email, or any patient information.
function notice(userId, kind, stage, now) {
  return { userId, type: "system", read: false, createdAt: now,
    title: "Account security / أمان الحساب",
    body: notices[kind][stage] + " If this was unexpected, contact your administrator. / لو ما طلبتش ده، تواصل مع مسؤول النظام.",
  };
}

function reserve(attempt) {
  const now = Date.now();
  const open = attempt?.until > now;
  if (open && attempt.count >= 5) throw limited();
  return { count: (open ? attempt.count : 0) + 1, until: open ? attempt.until : now + LIMITED_WINDOW };
}

async function verifyOwner(account, password) {
  let result;
  try { result = await getIdp().signInWithPassword(account.email, password); }
  catch (error) {
    if ([400, 401, 403].includes(error?.status)) throw wrongPassword();
    if (error?.status === 429) throw limited();
    throw unavailable();
  }
  if (!result?.uid) throw unavailable();
  if (result.uid !== account.id) throw wrongPassword();
}

function liveAdmin(current, initial, session, policy, factor) {
  if (!adminCurrent(current) || initial?.role !== "admin") throw httpError(403, "Platform administrator required.");
  assertCurrent(current, initial, session, policyFor(policy), factor);
  if (!matches(current, profileMarker(initial))) throw httpError(401, "Sign in again before issuing a recovery link.");
}

// The operator provides the reason as an enumerated code. Never store free text,
// clinician notes, credentials, or the bearer token in an audit entry.
async function record(action, actorId, actorRole, targetId, reason) {
  await appendAudit({ action, actorId, actorRole, resourceType: "user", resourceId: targetId, metadata: { reason } })
    .catch(() => console.error("[audit] recovery event append failed"));
}

export async function issueAccountRecovery(kind, operator, session, { accountId, reason, currentPassword }) {
  if (!KINDS.has(kind) || !REASONS.has(reason)) throw httpError(400, "Select a recovery reason.");
  if (!operator?.id || !session?.id || operator.role !== "admin") throw httpError(403, "Platform administrator required.");
  if (typeof accountId !== "string" || !/^[a-zA-Z0-9_-]{1,160}$/.test(accountId) || accountId === operator.id) {
    throw httpError(400, "Select another eligible account.");
  }
  requirePasswordInput(currentPassword);
  const store = getStore();
  const base = [["users", operator.id], ["authSessions", session.id], MFA_POLICY_REF, [MFA_RECORD, operator.id], ["users", accountId]];
  const budget = [ADMIN_ATTEMPTS, operator.id];
  const assert = (current, live, policy, factor, target) => {
    liveAdmin(current, operator, live, policy, factor);
    if (!target) throw httpError(404, "Account not found.");
    if (!eligible(target, kind)) throw httpError(409, kind === "pin" ? "An active account with an enrolled PIN is required." : "Account is inactive or recovery is in progress.");
  };
  const [, , , , original] = await store.patchTogether([...base, budget], (...rows) => {
    assert(...rows);
    return [null, null, null, null, null, reserve(rows[5])];
  });
  await verifyOwner(operator, currentPassword);
  const token = randomBytes(32).toString("base64url");
  const key = digest(token), resetId = randomUUID();
  const now = new Date(), expiresAt = new Date(now.getTime() + LIFETIME);
  await store.patchTogether([...base, budget, [RECEIPTS, key], ["notifications", randomUUID()]], (...rows) => {
    const [current, , policy, , target, , previous] = rows;
    assert(...rows);
    if (previous || !matches(target, profileMarker(original))) throw httpError(409, "Account changed. Reload and try again.");
    return [null, null, null, null, { passwordResetId: resetId }, clearAttempts(), {
      version: 2, kind, reason, resetId, targetId: accountId, issuerId: operator.id,
      state: "pending", expiresAt, createdAt: now,
      targetMarker: profileMarker(target), issuerMarker: profileMarker(current), policyRevision: policyFor(policy).revision,
    }, notice(accountId, kind, "requested", now)];
  });
  await record(kind + "_reset_issued", operator.id, "admin", accountId, reason);
  return { expiresAt: expiresAt.toISOString(), delivery: "manual", acceptPath: "/reset-" + kind + "#token=" + token };
}

function assertReceipt(current, target, issuer, policy, kind) {
  if (!current || current.version !== 2 || current.kind !== kind || current.state !== "pending" ||
      !(new Date(current.expiresAt).getTime() > Date.now()) || !eligible(target, kind) ||
      current.targetId === current.issuerId || !adminCurrent(issuer) || target.passwordResetId !== current.resetId ||
      !matches(target, current.targetMarker) || !matches(issuer, current.issuerMarker) ||
      current.policyRevision !== policyFor(policy).revision) throw closed();
}

async function recoveryRefs(token, kind) {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw closed();
  const receiptRef = [RECEIPTS, digest(token)];
  const receipt = await getStore().get(...receiptRef);
  // Never accept receipts from before privileged reauthentication was required.
  if (receipt?.version !== 2 || receipt.kind !== kind || !receipt.targetId || !receipt.issuerId) throw closed();
  return [receiptRef, ["users", receipt.targetId], ["users", receipt.issuerId], MFA_POLICY_REF];
}

export async function completePasswordReset({ token, password }) {
  if (!validReplacementPassword(password) || password !== password.trim()) {
    throw httpError(400, "Choose a password of 12 to 100 characters with no leading or trailing spaces.");
  }
  const refs = await recoveryRefs(token, "password");
  const store = getStore(), epoch = randomUUID();
  const [claimed, account] = await store.patchTogether(refs, (receipt, target, issuer, policy) => {
    assertReceipt(receipt, target, issuer, policy, "password");
    // No role/status/other factor is changed. Issuer must still be a *distinct*
    // active usable admin, checked in the same write: reciprocal resets serialize.
    return [{ state: "claimed", claimedAt: new Date() }, {
      passwordResetId: null, credentialEpoch: epoch, credentialUpdatePending: true,
    }];
  });
  let confirmed = false;
  const idp = getIdp();
  try {
    await idp.updateUser(account.id, { password });
    confirmed = true;
  } catch {
    // The provider may have committed before its response failed. Do not
    // unblock the account unless it confirms the new password for this exact UID.
    try { confirmed = (await idp.signInWithPassword(account.email, password))?.uid === account.id; }
    catch { /* A fresh authorized recovery is required. */ }
  }
  const now = new Date();
  await store.patchTogether([...refs.slice(0, 2), ["notifications", randomUUID()]], (current, target) => {
    if (current?.state !== "claimed" || target?.credentialEpoch !== epoch || target.credentialUpdatePending !== true) throw unavailable();
    return [{ state: confirmed ? "accepted" : "unconfirmed", finishedAt: now }, {
      credentialUpdatePending: confirmed ? false : PASSWORD_CHANGE_RECOVERY_REQUIRED, credentialUpdatedAt: now, updatedAt: now,
    }, confirmed ? notice(account.id, "password", "completed", now) : null];
  });
  await record(confirmed ? "password_reset_completed" : "password_reset_unconfirmed", null, "public", account.id, claimed.reason);
  if (!confirmed) throw unavailable();
  return { reset: true, next: "login" };
}

export async function completePinReset({ token, currentPassword }) {
  requirePasswordInput(currentPassword);
  const refs = await recoveryRefs(token, "pin"), uid = refs[1][1];
  const store = getStore(), budget = [PIN_ATTEMPTS, uid];
  const [, original] = await store.patchTogether([...refs, budget], (receipt, target, issuer, policy, attempt) => {
    assertReceipt(receipt, target, issuer, policy, "pin");
    return [null, null, null, null, reserve(attempt)];
  });
  await verifyOwner(original, currentPassword);
  const epoch = randomUUID(), now = new Date();
  const [claimed] = await store.patchTogether([...refs, budget, ["authLoginPins", uid], ["notifications", randomUUID()]], (receipt, target, issuer, policy) => {
    assertReceipt(receipt, target, issuer, policy, "pin");
    return [{ state: "accepted", finishedAt: now }, {
      passwordResetId: null, credentialEpoch: epoch, credentialUpdatedAt: now, updatedAt: now, loginPinEnabled: false,
    }, null, null, clearAttempts(), { salt: null, hash: null, nonce: null, pinAttempts: null, passwordAttempts: null }, notice(uid, "pin", "completed", now)];
  });
  await record("pin_reset_completed", uid, original.role, uid, claimed.reason);
  return { reset: true, next: "login" };
}
