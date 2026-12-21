import { randomUUID } from "node:crypto";
import { generateSecret, generateURI, verify } from "otplib";
import { env } from "../config/env.js";
import { appendAudit } from "./audit.service.js";
import { MFA_POLICY_REF, MFA_RECORD, accountPolicy, assertCurrent, getMfaPolicy, isTotpEnabled, policyFor, usesPasskey, verifyCurrentPassword } from "./mfa-policy.service.js";
import { requiresMfa } from "../constants/auth.js";
import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";

/**
 * Server-enforced TOTP MFA for clinical staff (R3, OQ14).
 *
 * Secrets live in a separate `userMfa/{uid}` document so they are not returned
 * by user/profile reads. TOTP verification happens server-side only; the client
 * never receives an MFA bypass. Firebase phone MFA can replace this later.
 */

const MFA_COLLECTION = MFA_RECORD;
const ISSUER = "OneMed";

export async function getMfaRecord(userId) {
  return getStore().get(MFA_COLLECTION, userId);
}

export async function isMfaEnabled(user, policy) {
  return isTotpEnabled(policy ?? await getMfaPolicy(), await getMfaRecord(user.id), user);
}

export async function beginMfaSetup(user) {
  if (accountPolicy(await getMfaPolicy(), user).mode !== "legacy") throw httpError(404, "Not found");
  if (!requiresMfa(user.role)) {
    throw httpError(400, "MFA is only required for clinical and administrative staff");
  }
  const secret = generateSecret();
  const now = new Date();
  await getStore().patchTogether([[MFA_COLLECTION, user.id], MFA_POLICY_REF, ["users", user.id]], (existing, row, current) => {
    assertLegacy(current, user, row);
    if (existing?.enabled) throw httpError(409, "MFA is already enabled for this account");
    return [{ userId: user.id, secret, enabled: false, createdAt: existing?.createdAt ?? now, updatedAt: now }, null, null];
  });

  return {
    secret,
    otpauthUrl: generateURI({ secret, label: user.email, issuer: ISSUER }),
    algorithm: "SHA1",
    digits: 6,
    period: 30,
  };
}

async function verifyCode(userId, code) {
  const record = await getMfaRecord(userId);
  if (!record?.secret) throw httpError(400, "MFA has not been set up for this account");
  await checkCode(record.secret, code);
  return record;
}

async function checkCode(secret, code) {
  const token = String(code ?? "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(token)) throw httpError(400, "MFA code must be six digits");

  try {
    const { valid } = await verify({ token, secret, window: 1 });
    if (!valid) throw httpError(401, "Invalid MFA code");
  } catch (error) {
    if (error?.status === 401) throw error;
    throw httpError(400, "MFA code is invalid");
  }
}

function assertLegacy(current, user, row) {
  const policy = accountPolicy(policyFor(row), current);
  if (policy.mode !== "legacy" || !current || current.status !== "active" || current.role !== user.role ||
      current.credentialUpdatePending || (current.credentialEpoch ?? null) !== (user.credentialEpoch ?? null) ||
      usesPasskey(policy, current)) throw httpError(401, "Start authenticator setup again.");
}
export async function enableMfa(user, code) {
  const snapshot = await verifyCode(user.id, code);
  const now = new Date();
  await getStore().patchTogether([[MFA_COLLECTION, user.id], MFA_POLICY_REF, ["users", user.id]], (factor, row, current) => {
    assertLegacy(current, user, row);
    if (factor?.secret !== snapshot.secret || factor.enabled) throw httpError(409, "Authenticator setup changed.");
    return [{ enabled: true, enabledAt: now, updatedAt: now }, null, { mfaEnabled: true, updatedAt: now }];
  });
  return { enabled: true, enabledAt: now.toISOString() };
}

export async function verifyLoginMfa(user, code, policy, nonce) {
  const record = await getMfaRecord(user.id);
  if (!isTotpEnabled(policy, record, user)) throw httpError(400, "MFA is not enabled for this account");
  await checkCode(record.secret, code);
  await getStore().patchTogether([[MFA_COLLECTION, user.id], MFA_POLICY_REF, ["users", user.id]], (current, row, account) => {
    const fresh = policyFor(row);
    if (fresh.revision !== policy.revision || !isTotpEnabled(fresh, current, account) || current.secret !== record.secret ||
        !account || account.status !== "active" || account.role !== user.role || account.credentialUpdatePending ||
        (account.credentialEpoch ?? null) !== (user.credentialEpoch ?? null) || usesPasskey(fresh, account)) {
      throw httpError(401, "Invalid or expired challenge token");
    }
    const now = Date.now();
    const redeemed = (current.redeemed ?? []).filter(entry => entry.until > now);
    if (redeemed.some(entry => entry.nonce === nonce) || redeemed.length >= 30) {
      throw httpError(401, "Invalid or expired challenge token");
    }
    return [{ redeemed: [...redeemed, { nonce, until: now + 1000 * env.authMfaTokenTtlSeconds }] }, null, null];
  });
  return { verified: true };
}

export async function resetMfa(userId) {
  await getStore().delete(MFA_COLLECTION, userId);
  await getStore().update("users", userId, { mfaEnabled: false, updatedAt: new Date() });
}

export const mfaInternals = { MFA_COLLECTION, env };

const refs = (account, session) => [
  ["users", account.id], ["authSessions", session.id], MFA_POLICY_REF, [MFA_COLLECTION, account.id],
];

export async function getAuthenticatorStatus(account) {
  const [policy, record] = await Promise.all([getMfaPolicy(), getMfaRecord(account.id)]);
  return { ...policy, canEnroll: accountPolicy(policy, account).mode === "optional", enrolled: isTotpEnabled(policy, record, account), passkeyEnabled: usesPasskey(policy, account),
    recommendPin: (policy.mode !== "legacy" || account.legacyMfaOptOut === true) && !account.loginPinEnabled &&
      !isTotpEnabled(policy, record, account) && !usesPasskey(policy, account) };
}

export async function startAuthenticatorSettings(account, session, { currentPassword }) {
  await verifyCurrentPassword(account, currentPassword);
  const secret = generateSecret();
  const now = new Date();
  await getStore().patchTogether(refs(account, session), (current, live, row, factor) => {
    const policy = policyFor(row);
    assertCurrent(current, account, live, policy, factor);
    if (accountPolicy(policy, current).mode !== "optional" || usesPasskey(policy, current)) throw httpError(403, "Authenticator setup is unavailable.");
    if (isTotpEnabled(policy, factor, current)) throw httpError(409, "Authenticator already enabled.");
    return [null, null, null, { userId: account.id, secret, policyRevision: policy.revision,
      enabled: false, setupSessionId: session.id, expiresAt: new Date(now.getTime() + 5 * 60_000),
      createdAt: now, updatedAt: now }];
  });
  return { secret, otpauthUrl: generateURI({ secret, label: account.email, issuer: ISSUER }) };
}

export async function completeAuthenticatorSettings(account, session, { code }) {
  const store = getStore();
  const snapshot = await getMfaRecord(account.id);
  if (snapshot?.setupSessionId !== session.id ||
      !(new Date(snapshot?.expiresAt).getTime() > Date.now())) throw httpError(401, "Restart authenticator setup.");
  await checkCode(snapshot.secret, code);
  const now = new Date();
  await store.patchTogether(refs(account, session), (current, live, row, factor) => {
    const policy = policyFor(row);
    assertCurrent(current, account, live, policy, factor);
    if (accountPolicy(policy, current).mode !== "optional" || usesPasskey(policy, current) || snapshot.secret !== factor?.secret ||
        snapshot.policyRevision !== policy.revision || factor.setupSessionId !== session.id || factor.enabled ||
        !(new Date(factor.expiresAt).getTime() > Date.now())) throw httpError(401, "Restart authenticator setup.");
    return [{ mfaEnabled: true, credentialEpoch: randomUUID(), credentialUpdatedAt: now, updatedAt: now },
      null, null, { enabled: true, userOptIn: true, enabledAt: now, updatedAt: now, setupSessionId: null, expiresAt: null }];
  });
  await appendAudit({ actorId: account.id, actorRole: account.role, action: "mfa_enabled", resourceType: "auth" });
  return { enabled: true, signInRequired: true };
}
