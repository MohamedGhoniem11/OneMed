import crypto from "node:crypto";
import { promisify } from "node:util";
import { getIdp } from "../auth/index.js";
import { env } from "../config/env.js";
import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";
import { appendAudit } from "./audit.service.js";
import { signPinChallenge } from "./session.service.js";

// The verifier is private server data, never part of a profile, token or audit event.
// This is an additional knowledge check, not an independent authentication factor.
const PINS = "authLoginPins";
const MAX_ATTEMPTS = 5;
const COOLDOWN = 15 * 60_000;
const scrypt = promisify(crypto.scrypt);
const derive = (pin, salt) => scrypt(pin, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
const stale = () => httpError(401, "Sign-in challenge expired. Sign in again.");
const limited = () => httpError(429, "Too many attempts. Try again in 15 minutes.");
const refs = uid => [["users", uid], [PINS, uid]];
const fresh = (a, b) => a && b && a.role === b.role && !a.credentialUpdatePending
  && !["disabled", "inactive", "pending_verification"].includes(a.status)
  && ["credentialEpoch", "sessionInvalidBefore", "affiliationChangedAt"]
    .every(key => (a[key] ?? null) === (b[key] ?? null));

// Reserve before checking a secret, inside the store transaction. New challenges,
// other clients and server restarts do not replenish the per-account budget.
function reserve(counter) {
  const now = Date.now();
  const open = counter?.until > now;
  if (open && counter.count >= MAX_ATTEMPTS) throw limited();
  const count = (open ? counter.count : 0) + 1;
  return { count, until: !open || count === MAX_ATTEMPTS ? now + COOLDOWN : counter.until };
}

export async function startPinChallenge(user) {
  const nonce = crypto.randomUUID();
  const token = signPinChallenge(user, nonce);
  await getStore().patchTogether(refs(user.id), (account, factor) => {
    if (!fresh(account, user) || account.loginPinEnabled !== true) throw stale();
    if (!factor?.hash || !factor.salt) throw httpError(503, "Sign-in PIN is unavailable.");
    return [null, { nonce }];
  });
  return { pinRequired: true, pinToken: token, expiresIn: env.authMfaTokenTtlSeconds };
}

export async function consumePinChallenge(user, challenge, pin) {
  const store = getStore();
  const subject = refs(user.id);
  function assertChallenge(account, factor) {
    if (!fresh(account, user) || account.loginPinEnabled !== true || !factor?.hash || !factor.salt
        || factor.nonce !== challenge.nonce || challenge.role !== account.role
        || challenge.credentialEpoch !== (account.credentialEpoch ?? null)) throw stale();
  }
  const [, snapshot] = await store.patchTogether(subject, (account, factor) => {
    assertChallenge(account, factor);
    return [null, { pinAttempts: reserve(factor.pinAttempts) }];
  });
  const actual = await derive(pin, snapshot.salt);
  const expected = Buffer.from(snapshot.hash, "hex");
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    await appendAudit({ actorId: user.id, actorRole: user.role, action: "login_failed", resourceType: "auth" });
    throw httpError(401, "Incorrect sign-in PIN.");
  }
  // Consume exactly once; a concurrent change or a newer sign-in invalidates it.
  await store.patchTogether(subject, (account, factor) => {
    assertChallenge(account, factor);
    return [null, { nonce: null, pinAttempts: null }];
  });
}

export async function changeLoginPin(user, session, { action, currentPassword, pin }) {
  const store = getStore();
  const subject = [...refs(user.id), ["authSessions", session.id]];
  function assertCurrent(account, currentSession) {
    if (!fresh(account, user) || !currentSession || currentSession.revokedAt
        || currentSession.userId !== user.id || currentSession.role !== account.role
        || (currentSession.credentialEpoch ?? null) !== (account.credentialEpoch ?? null)
        || new Date(currentSession.expiresAt) <= new Date() || new Date(currentSession.idleExpiresAt) <= new Date()) {
      throw httpError(401, "Sign in again before changing your PIN.");
    }
    if ((account.loginPinEnabled === true) === (action === "enable")) {
      throw httpError(409, "PIN settings changed. Reload your settings.");
    }
  }
  await store.patchTogether(subject, (account, factor, currentSession) => {
    assertCurrent(account, currentSession);
    return [null, { passwordAttempts: reserve(factor?.passwordAttempts) }, null];
  });
  let identity;
  try {
    identity = await getIdp().signInWithPassword(user.email, currentPassword);
  } catch (error) {
    if (error?.status !== 401) throw error;
    throw httpError(403, "Current password was not accepted.");
  }
  if (identity.uid !== user.id) throw httpError(403, "Current password was not accepted.");
  const enabled = action !== "disable";
  const salt = enabled ? crypto.randomBytes(16).toString("hex") : null;
  const hash = enabled ? (await derive(pin, salt)).toString("hex") : null;
  const now = new Date();
  const credentialEpoch = crypto.randomUUID();
  await store.patchTogether(subject, (account, _factor, currentSession) => {
    assertCurrent(account, currentSession);
    // Rotating the credential epoch invalidates all sessions and pending MFA/PIN
    // challenges. Never change contact verification, privileges or provider MFA.
    return [{ loginPinEnabled: enabled, credentialEpoch, credentialUpdatedAt: now, updatedAt: now },
      { salt, hash, nonce: null, pinAttempts: null, passwordAttempts: null }, null];
  });
  await appendAudit({ actorId: user.id, actorRole: user.role, action: "login_pin_" +
    ({ enable: "enabled", change: "changed", disable: "disabled" })[action], resourceType: "auth" });
  return { enabled, signInRequired: true };
}
