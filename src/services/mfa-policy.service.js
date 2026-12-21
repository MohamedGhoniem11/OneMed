import { randomUUID } from "node:crypto";
import { env } from "../config/env.js";
import { requiresMfa } from "../constants/auth.js";
import { getIdp } from "../auth/index.js";
import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";
import { appendAudit } from "./audit.service.js";

export const MFA_POLICY_REF = ["settings", "authenticatorPolicy"];
export const MFA_RECORD = "userMfa";
export function policyFor(row) {
  if (typeof row?.enabled === "boolean" && typeof row.revision === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(row.revision)) {
    return { mode: row.enabled ? "optional" : "disabled", revision: row.revision };
  }
  return { mode: env.mfaEnabled ? "legacy" : "disabled", revision: null };
}
export async function getMfaPolicy() {
  return policyFor(await getStore().get(...MFA_POLICY_REF));
}
export const accountPolicy = (policy, account) =>
  policy.mode === "legacy" && (account?.legacyMfaOptOut === true || !requiresMfa(account?.role)) ? { ...policy, mode: "optional" } : policy;
export const usesPasskey = (policy, account) => policy.mode !== "disabled" && env.mfaEnabled
  && requiresMfa(account?.role) && account.staffPasskeyCount > 0
  && (account.staffPasskeyPolicyRevision ?? null) === policy.revision
  && (account.legacyMfaOptOut !== true || account.staffPasskeyUserOptIn === true);
export const isTotpEnabled = (policy, record, account) => policy.mode !== "disabled"
  && (account?.legacyMfaOptOut !== true || record?.userOptIn === true)
  && (record?.policyRevision ?? null) === policy.revision && Boolean(record?.enabled && record?.secret);
export const needsMfa = (policy, account, record) =>
  usesPasskey(policy, account) || (accountPolicy(policy, account).mode === "legacy" && requiresMfa(account?.role)) || isTotpEnabled(policy, record, account);
export const validMfaSession = (policy, account, record, session) =>
  (session.mfa !== true || (session.mfaPolicyRevision ?? null) === policy.revision)
    && (!needsMfa(policy, account, record) || session.mfa === true);

export function requirePasswordInput(currentPassword) {
  if (typeof currentPassword !== "string" || !currentPassword || currentPassword.length > 128) {
    throw httpError(400, "Enter your current password.");
  }
}

export async function verifyCurrentPassword(account, password) {
  requirePasswordInput(password);
  let identity;
  try { identity = await getIdp().signInWithPassword(account.email, password); }
  catch (error) {
    if (![400, 401, 403].includes(error?.status)) throw error;
  }
  if (identity?.uid !== account.id) throw httpError(403, "Current password was not accepted.");
}

export function assertCurrent(account, original, session, policy, record) {
  if (!account || account.status !== "active" || account.credentialUpdatePending ||
      account.role !== original.role || account.email !== original.email ||
      (account.credentialEpoch ?? null) !== (original.credentialEpoch ?? null) ||
      !session || session.revokedAt || session.userId !== account.id || session.role !== account.role ||
      (session.credentialEpoch ?? null) !== (account.credentialEpoch ?? null) ||
      !(new Date(session.idleExpiresAt).getTime() > Date.now()) ||
      !(new Date(session.expiresAt).getTime() > Date.now()) ||
      (account.loginPinEnabled === true && !session.pinVerified) ||
      !validMfaSession(policy, account, record, session)) {
    throw httpError(401, "Sign in again before changing security settings.");
  }
}

export async function changeMfaPolicy(account, session, { enabled, currentPassword, revision }) {
  if (account.role !== "admin") throw httpError(403, "Forbidden");
  if (typeof enabled !== "boolean" || !(revision === null || typeof revision === "string")) {
    throw httpError(400, "Choose an authenticator policy.");
  }
  await verifyCurrentPassword(account, currentPassword);
  const next = { enabled, revision: randomUUID(), updatedAt: new Date() };
  const [, , updated] = await getStore().patchTogether([
    ["users", account.id], ["authSessions", session.id], MFA_POLICY_REF, [MFA_RECORD, account.id],
  ], (current, currentSession, setting, factor) => {
    const previous = policyFor(setting);
    assertCurrent(current, account, currentSession, previous, factor);
    if (previous.revision !== revision) throw httpError(409, "Policy changed. Reload settings.");
    if (previous.mode === (enabled ? "optional" : "disabled")) return [null, null, null, null];
    return [null, null, next, null];
  });
  if (updated?.revision === next.revision) {
    await appendAudit({ actorId: account.id, actorRole: account.role, action: "authenticator_policy_changed", resourceType: "auth", metadata: { mfa: enabled } });
  }
  return policyFor(updated);
}
