import { getIdp } from "../auth/index.js";
import { requiresMfa } from "../constants/auth.js";
import { env } from "../config/env.js";
import { getStore } from "../store/index.js";
import { appendAudit } from "./audit.service.js";
import * as mfa from "./mfa.service.js";
import { accountPolicy, getMfaPolicy } from "./mfa-policy.service.js";
import * as otp from "./otp.service.js";
import { startPinChallenge, consumePinChallenge } from "./login-pin.service.js";
import { verifyPinChallenge } from "./session.service.js";
import { beginStaffPasskeyLogin, staffUsesPasskey } from "./staff-passkey.service.js";
import { createSession, findSessionByRefreshToken, refreshSession, revokeSession, signMfaSetupToken, signMfaToken, verifyMfaSetupToken, verifyMfaToken } from "./session.service.js";
import { httpError } from "../utils/http-error.js";
import { effectiveAffiliationFor } from "./organization-policy.service.js";

const USERS = "users";
const PATIENTS = "patients";
const DOCTORS = "doctors";

function httpStatusForAuthError(error) {
  switch (error?.code) {
    case "auth/email-already-exists":
      return 409;
    case "auth/invalid-email":
    case "auth/invalid-password":
    case "auth/weak-password":
    case "auth/invalid-display-name":
      return 400;
    default:
      return null;
  }
}

export function safeUser(user, activeMfa = false) {
  return {
    id: user.id,
    uid: user.id,
    name: user.name,
    ...(user.nameEn && { nameEn: user.nameEn }),
    ...(user.nameAr && { nameAr: user.nameAr }),
    ...(user.workTitle && { workTitle: user.workTitle }),
    email: user.email,
    phone: user.phone ?? "",
    role: user.role,
    status: user.status ?? "active",
    emailVerified: user.emailVerified === true,
    mfaEnabled: activeMfa,
  };
}

function sessionPayload(user, session) {
  return {
    user: safeUser(user, session.session?.mfa === true),
    accessToken: session.accessToken,
    idToken: session.accessToken, // backwards-compatible alias for older clients
    tokenType: "Bearer",
    expiresIn: session.expiresIn,
    refreshExpiresAt: session.refreshExpiresAt,
    idleExpiresAt: session.idleExpiresAt,
  };
}

async function audit(entry) {
  return appendAudit(entry).catch((error) => {
    console.error("[audit] append failed");
    throw error;
  });
}

async function findByEmail(email) {
  const { items } = await getStore().query(USERS, {
    where: [{ field: "email", op: "==", value: email.trim().toLowerCase() }],
    limit: 1,
  });
  return items[0] ?? null;
}

async function ensureUnique(field, value, collection, label) {
  const { items } = await getStore().query(collection, {
    where: [{ field, op: "==", value }],
    limit: 1,
  });
  if (items.length) throw httpError(409, `${label} already exists`);
}

async function createRoleProfile(uid, data) {
  const now = new Date();
  if (data.role === "patient") {
    if (!data.patient) throw httpError(400, "patient profile details are required for the patient role");
    await ensureUnique("nationalId", data.patient.nationalId, PATIENTS, "National ID");
    await getStore().set(PATIENTS, uid, {
      ...data.patient,
      emergencyContacts: [data.emergencyContact],
      createdAt: now,
      updatedAt: now,
    });
    return;
  }

  if (data.role === "doctor") {
    if (!data.doctor) throw httpError(400, "doctor profile details are required for the doctor role");
    await ensureUnique("licenseNumber", data.doctor.licenseNumber, DOCTORS, "Medical license number");
    await getStore().set(DOCTORS, uid, {
      ...data.doctor,
      verified: false,
      createdAt: now,
      updatedAt: now,
    });
  }
}

/**
 * Creates a pending account and issues a challenge when verification is enabled.
 * In isolated local mode, the account can sign in with its password immediately,
 * but no contact information or professional profile is considered verified.
 */
export async function register(data) {
  const idp = getIdp();
  const store = getStore();
  const normalizedEmail = data.email.trim().toLowerCase();

  let uid;
  try {
    ({ uid } = await idp.createUser({
      email: normalizedEmail,
      password: data.password,
      displayName: data.nameEn,
    }));
  } catch (error) {
    const status = httpStatusForAuthError(error);
    if (status === 409) throw httpError(409, "Email already exists");
    if (status) throw httpError(status, error.message);
    throw error;
  }

  try {
    const now = new Date();
    const status = env.mfaEnabled ? "pending_verification" : "active";
    await idp.setCustomUserClaims(uid, { role: data.role });
    await store.set(USERS, uid, {
      // Keep name for legacy consumers. Both spellings come from the account holder.
      name: data.nameEn,
      nameEn: data.nameEn,
      nameAr: data.nameAr,
      email: normalizedEmail,
      phone: data.phone,
      role: data.role,
      status,
      emailVerified: false,
      mfaEnabled: false,
      legacyMfaOptOut: true,
      ...(data.role === "patient" && data.emergencyContact ? { emergencyContact: data.emergencyContact } : {}),
      createdAt: now,
      updatedAt: now,
    });
    await createRoleProfile(uid, data);

    const challenge = env.mfaEnabled ? await otp.createOtpChallenge({
      userId: uid,
      email: normalizedEmail,
      phone: data.phone,
      purpose: "registration",
      name: data.nameEn,
    }) : null;

    await audit({
      actorId: uid,
      actorRole: data.role,
      action: "account_registered",
      resourceType: "user",
      resourceId: uid,
      metadata: { role: data.role, status },
    });

    return {
      user: safeUser({ id: uid, ...data, name: data.nameEn, email: normalizedEmail, status, mfaEnabled: false }),
      requiresOtp: env.mfaEnabled,
      ...challenge,
    };
  } catch (error) {
    await getStore().delete(PATIENTS, uid).catch(() => {});
    await getStore().delete(DOCTORS, uid).catch(() => {});
    await getStore().delete(USERS, uid).catch(() => {});
    await idp.deleteUser(uid).catch(() => {});
    throw error;
  }
}

export async function verifyRegistrationOtp({ challengeId, code }) {
  const challenge = await otp.verifyOtpChallenge({ challengeId, code, purpose: "registration" });
  const user = await getStore().get(USERS, challenge.userId);
  if (!user) throw httpError(404, "Account not found");

  const now = new Date();
  const updated =
    user.status === "active"
      ? user
      : await getStore().update(USERS, challenge.userId, {
          status: "active",
          emailVerified: true,
          emailVerifiedAt: now,
          updatedAt: now,
        });

  await audit({
    actorId: user.id,
    actorRole: user.role,
    action: "email_verified",
    resourceType: "user",
    resourceId: user.id,
  });

  const mfaRequired = accountPolicy(await getMfaPolicy(), user).mode === "legacy" && requiresMfa(user.role);
  return {
    verified: true,
    user: safeUser(updated),
    next: mfaRequired ? "login_mfa" : "login",
    mfaRequired,
  };
}

export async function resendRegistrationOtp({ challengeId, email }) {
  let userId;
  const targetEmail = email?.trim().toLowerCase();

  if (challengeId) {
    const challenge = await getStore().get(otp.otpInternals.CHALLENGES, challengeId);
    if (!challenge) throw httpError(400, "Invalid verification challenge");
    userId = challenge.userId;
  } else if (targetEmail) {
    const user = await findByEmail(targetEmail);
    if (!user) throw httpError(400, "No pending account matches that email");
    userId = user.id;
  } else {
    throw httpError(400, "challengeId or email is required");
  }

  const user = await getStore().get(USERS, userId);
  if (!user) throw httpError(404, "Account not found");
  if (user.status === "active") throw httpError(400, "Account is already verified");
  if (user.status === "disabled") throw httpError(403, "Account is disabled");

  const challenge = await otp.createOtpChallenge({
    userId,
    email: user.email,
    phone: user.phone,
    purpose: "registration",
    name: user.name,
  });
  await audit({
    actorId: user.id,
    actorRole: user.role,
    action: "otp_resent",
    resourceType: "user",
    resourceId: user.id,
  });
  return { user: safeUser(user), requiresOtp: true, ...challenge };
}

async function requireActiveUser(uid) {
  const user = await getStore().get(USERS, uid);
  if (!user) throw httpError(403, "No OneMed profile is linked to this account; contact an administrator.");
  if (user.status === "disabled" || user.status === "inactive" || user.credentialUpdatePending) {
    throw httpError(403, "Account is disabled");
  }
  if (user.status === "pending_verification") {
    throw httpError(403, env.mfaEnabled
      ? "Account is not verified. Complete the OTP verification first."
      : "Account activation is pending. Contact an administrator.");
  }
  await effectiveAffiliationFor(user, { allowUnaffiliated: true });
  return user;
}

export async function login({ email, password }, meta = {}) {
  const normalizedEmail = email.trim().toLowerCase();
  let identity;
  const startedAt = Date.now();
  try {
    identity = await getIdp().signInWithPassword(normalizedEmail, password);
  } catch (error) {
    await audit({
      actorId: null,
      actorRole: null,
      action: "login_failed",
      resourceType: "auth",
      metadata: { email: normalizedEmail, ip: meta.ip ?? "" },
    }).catch(() => {});
    throw error;
  }

  const user = await requireActiveUser(identity.uid);
  if (user.credentialUpdatedAt && new Date(user.credentialUpdatedAt).getTime() >= startedAt) {
    throw httpError(401, "Please sign in again");
  }
  if (user.loginPinEnabled === true) return startPinChallenge(user);
  return continueLogin(user, meta);
}

export async function verifyLoginPin({ pinToken, pin }, meta = {}) {
  const challenge = verifyPinChallenge(pinToken);
  const user = await requireActiveUser(challenge.uid);
  await consumePinChallenge(user, challenge, pin);
  return continueLogin(user, meta, true);
}

// Password and, if enrolled, the optional PIN have been checked. An independent
// staff factor is still required wherever the deployment policy mandates it.
async function continueLogin(user, meta, pinVerified = false) {
  const policy = accountPolicy(await getMfaPolicy(), user);
  if (staffUsesPasskey(user, policy)) {
    return { ...(await beginStaffPasskeyLogin(user, pinVerified, policy)), user: safeUser(user, true) };
  }
  const enabled = await mfa.isMfaEnabled(user, policy);
  if (enabled || (policy.mode === "legacy" && requiresMfa(user.role))) {
    if (enabled) {
      await audit({
        actorId: user.id,
        actorRole: user.role,
        action: "login_mfa_challenge",
        resourceType: "auth",
      });
      return {
        mfaRequired: true,
        mfaToken: signMfaToken(user, pinVerified, policy.revision),
        expiresIn: env.authMfaTokenTtlSeconds,
        user: safeUser(user, true),
      };
    }
    await audit({
      actorId: user.id,
      actorRole: user.role,
      action: "mfa_setup_required",
      resourceType: "auth",
    });
    return {
      mfaSetupRequired: true,
      setupToken: signMfaSetupToken(user, pinVerified, policy.revision),
      expiresIn: env.authMfaTokenTtlSeconds,
      user: safeUser(user),
    };
  }

  const session = await createSession(user, { ...meta, pinVerified, requireCurrentAccount: true });
  const now = new Date();
  const withLogin = await getStore().update(USERS, user.id, { lastLoginAt: now, updatedAt: now });
  await audit({
    actorId: user.id,
    actorRole: user.role,
    action: "login_success",
    resourceType: "auth",
  });
  return { ...sessionPayload(withLogin, session), refreshToken: session.refreshToken };
}

// Called only after successful WebAuthn assertion verification and single-use
// challenge consumption, never directly from a client-provided proof flag.
export async function completeStaffPasskeyLogin(user, meta, pinVerified, revision) {
  const active = await requireActiveUser(user.id);
  const policy = accountPolicy(await getMfaPolicy(), user);
  if (policy.revision !== revision || !staffUsesPasskey(active, policy) || active.role !== user.role ||
      (user.credentialEpoch ?? null) !== (active.credentialEpoch ?? null)) {
    throw httpError(401, "Sign in again.");
  }
  const session = await createSession(user, { ...meta, mfa: true, mfaPolicyRevision: revision, pinVerified, requireCurrentAccount: true });
  const now = new Date();
  const updated = await getStore().update(USERS, user.id, { lastLoginAt: now, updatedAt: now });
  await audit({ actorId: user.id, actorRole: user.role, action: "login_success", resourceType: "auth", metadata: { mfa: true } });
  return { ...sessionPayload(updated, session), refreshToken: session.refreshToken };
}

export async function verifyLoginMfa({ mfaToken, code }, meta = {}) {
  const token = verifyMfaToken(mfaToken);
  const user = await requireActiveUser(token.uid);
  const policy = accountPolicy(await getMfaPolicy(), user);
  if (staffUsesPasskey(user, policy)) throw httpError(403, "Use your passkey to sign in.");
  if (user.role !== token.role || (user.credentialEpoch ?? null) !== token.credentialEpoch) {
    throw httpError(401, "Invalid or expired challenge token");
  }
  if (policy.revision !== token.policyRevision) throw httpError(401, "Invalid or expired challenge token");
  await mfa.verifyLoginMfa(user, code, policy, token.nonce);

  const now = new Date();
  const updated = await getStore().update(USERS, user.id, {
    lastLoginAt: now,
    updatedAt: now,
  });
  const session = await createSession(user, { ...meta, mfa: true, mfaPolicyRevision: policy.revision, pinVerified: token.pinVerified, requireCurrentAccount: true });
  await audit({
    actorId: user.id,
    actorRole: user.role,
    action: "login_success",
    resourceType: "auth",
    metadata: { mfa: true },
  });
  return { ...sessionPayload(updated, session), refreshToken: session.refreshToken };
}

export async function beginMfaSetup({ setupToken }) {
  const token = verifyMfaSetupToken(setupToken);
  const user = await requireActiveUser(token.uid);
  if (user.role !== token.role || (user.credentialEpoch ?? null) !== token.credentialEpoch) {
    throw httpError(401, "Invalid or expired challenge token");
  }
  const policy = accountPolicy(await getMfaPolicy(), user);
  if (policy.mode !== "legacy" || policy.revision !== token.policyRevision || !requiresMfa(user.role) || staffUsesPasskey(user, policy)) {
    throw httpError(401, "Invalid or expired challenge token");
  }
  if (await mfa.isMfaEnabled(user)) throw httpError(409, "MFA is already enabled; sign in with your authenticator code");
  const result = await mfa.beginMfaSetup(user);
  await audit({
    actorId: user.id,
    actorRole: user.role,
    action: "mfa_setup_started",
    resourceType: "user",
    resourceId: user.id,
  });
  return result;
}

export async function enableMfa({ setupToken, code }) {
  const token = verifyMfaSetupToken(setupToken);
  const user = await requireActiveUser(token.uid);
  if (user.role !== token.role || (user.credentialEpoch ?? null) !== token.credentialEpoch) {
    throw httpError(401, "Invalid or expired challenge token");
  }
  const policy = accountPolicy(await getMfaPolicy(), user);
  if (policy.mode !== "legacy" || policy.revision !== token.policyRevision || !requiresMfa(user.role) || staffUsesPasskey(user, policy)) {
    throw httpError(401, "Invalid or expired challenge token");
  }
  const result = await mfa.enableMfa(user, code);
  await audit({
    actorId: user.id,
    actorRole: user.role,
    action: "mfa_enabled",
    resourceType: "user",
    resourceId: user.id,
  });
  return { ...result, next: "login" };
}

export async function refreshSessionForRequest(refreshToken, meta = {}) {
  const { session, ...tokens } = await refreshSession(refreshToken, meta);
  const user = await getStore().get(USERS, session.userId);
  if (!user || user.role !== session.role) {
    await revokeSession(session.id, "account_or_role_changed");
    throw httpError(401, "Invalid or expired session");
  }
  if (["disabled", "inactive", "pending_verification"].includes(user.status)) {
    await revokeSession(session.id, "account_disabled");
    throw httpError(403, "Account is disabled");
  }
  try {
    await effectiveAffiliationFor(user, { session, allowUnaffiliated: true });
  } catch (error) {
    if ([401, 403].includes(error.status)) await revokeSession(session.id, "organization_access_changed");
    throw error;
  }
  await audit({
    actorId: user.id,
    actorRole: user.role,
    action: "session_refreshed",
    resourceType: "auth",
  });
  return { ...sessionPayload(user, { ...tokens, session }), refreshToken: tokens.refreshToken };
}

export async function logout(sessionId, actor = {}) {
  const revoked = await revokeSession(sessionId, "logout");
  if (revoked) {
    await audit({
      actorId: actor.uid ?? null,
      actorRole: actor.role ?? null,
      action: "logout",
      resourceType: "auth",
      metadata: { sessionId },
    }).catch(() => {});
  }
  return { loggedOut: true };
}

export async function logoutByRefreshToken(refreshToken) {
  if (!refreshToken) return { loggedOut: true };
  const session = await findSessionByRefreshToken(refreshToken);
  if (!session) return { loggedOut: true };
  return logout(session.id, { uid: session.userId, role: session.role });
}
