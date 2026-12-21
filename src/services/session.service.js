import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { getJwtSecret } from "../auth/jwt-secret.js";
import { idleMinutesForRole } from "../constants/auth.js";
import { MFA_POLICY_REF, MFA_RECORD, policyFor, validMfaSession } from "./mfa-policy.service.js";
import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";

/**
 * OneMed session layer (R3/R65).
 *
 * The identity provider (local or Firebase) authenticates the user once. OneMed
 * then issues its own 15-minute access JWT and a rotating opaque refresh token.
 * The refresh token is stored only as a SHA-256 hash and transported in an
 * httpOnly cookie. Every refresh invalidates the presented token; replay of an
 * already-rotated token revokes the whole session.
 */

const SESSIONS = "authSessions";
const USERS = "users";
const ACCESS_TYPE = "access";
const MFA_TYPE = "mfa";
const PIN_TYPE = "login_pin";
const SETUP_TYPE = "mfa_setup";
const GENERIC_INVALID = "Invalid or expired session";

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");
const newRefreshToken = () => `rt_${crypto.randomBytes(48).toString("base64url")}`;
const asDate = (value) => (value ? new Date(value) : null);
const isPast = (value, now = new Date()) => {
  const date = asDate(value);
  return Boolean(date && date.getTime() <= now.getTime());
};

function signAccess({ userId, role, sessionId, mfa, email }) {
  return jwt.sign(
    { typ: ACCESS_TYPE, role, sid: sessionId, mfa: Boolean(mfa), email: email ?? null },
    getJwtSecret(),
    {
      algorithm: "HS256",
      subject: userId,
      issuer: env.authJwtIssuer,
      audience: env.authJwtAudience,
      expiresIn: env.authAccessTtlSeconds,
    },
  );
}

function signScopedToken(type, user, stage, claims = {}) {
  return jwt.sign({ ...claims, typ: type, stage, role: user.role, credentialEpoch: user.credentialEpoch ?? null }, getJwtSecret(), {
    algorithm: "HS256",
    subject: user.id,
    issuer: env.authJwtIssuer,
    audience: env.authJwtAudience,
    expiresIn: env.authMfaTokenTtlSeconds,
  });
}

function decode(token, expectedType) {
  try {
    const payload = jwt.verify(token, getJwtSecret(), {
      algorithms: ["HS256"],
      issuer: env.authJwtIssuer,
      audience: env.authJwtAudience,
    });
    if (typeof payload === "string" || !payload.sub || payload.typ !== expectedType) {
      throw new Error("Unexpected token type");
    }
    return payload;
  } catch {
    throw httpError(401, expectedType === ACCESS_TYPE ? GENERIC_INVALID : "Invalid or expired challenge token");
  }
}

export function verifyAccessToken(token) {
  const payload = decode(token, ACCESS_TYPE);
  if (!payload.sid || !payload.role) throw httpError(401, GENERIC_INVALID);
  return {
    uid: payload.sub,
    email: payload.email ?? null,
    role: payload.role,
    sessionId: payload.sid,
    mfa: payload.mfa === true,
  };
}

export function signPinChallenge(user, nonce) {
  return signScopedToken(PIN_TYPE, user, "login", { jti: nonce });
}

export function verifyPinChallenge(token) {
  const p = decode(token, PIN_TYPE);
  if (p.stage !== "login" || typeof p.jti !== "string") throw httpError(401, "Invalid or expired challenge token");
  return { uid: p.sub, role: p.role, nonce: p.jti, credentialEpoch: p.credentialEpoch ?? null };
}

export function signMfaToken(user, pinVerified = false, policyRevision = null) {
  return signScopedToken(MFA_TYPE, user, "login", { jti: crypto.randomUUID(), pinVerified, policyRevision });
}

export function signMfaSetupToken(user, pinVerified = false, policyRevision = null) {
  return signScopedToken(SETUP_TYPE, user, "setup", { pinVerified, policyRevision });
}

export function verifyMfaToken(token) {
  const payload = decode(token, MFA_TYPE);
  if (typeof payload.jti !== "string") throw httpError(401, "Invalid or expired challenge token");
  return { nonce: payload.jti, uid: payload.sub, role: payload.role, stage: payload.stage, credentialEpoch: payload.credentialEpoch ?? null, pinVerified: payload.pinVerified === true, policyRevision: payload.policyRevision ?? null };
}

export function verifyMfaSetupToken(token) {
  const payload = decode(token, SETUP_TYPE);
  return { uid: payload.sub, role: payload.role, stage: payload.stage, credentialEpoch: payload.credentialEpoch ?? null, policyRevision: payload.policyRevision ?? null };
}

export async function createSession(user, { ip = "", userAgent = "", mfa = false, mfaPolicyRevision = null, pinVerified = false, requireCurrentAccount = false } = {}) {
  const now = new Date();
  const idleMinutes = idleMinutesForRole(user.role, env);
  const refreshToken = newRefreshToken();
  const store = getStore();
  const record = {
    userId: user.id,
    role: user.role,
    email: user.email,
    mfa: Boolean(mfa),
    mfaPolicyRevision,
    pinVerified: pinVerified === true,
    credentialEpoch: user.credentialEpoch ?? null,
    refreshTokenHash: hashToken(refreshToken),
    usedTokenHashes: [],
    createdAt: now,
    updatedAt: now,
    lastUsedAt: now,
    idleExpiresAt: new Date(now.getTime() + idleMinutes * 60_000),
    expiresAt: new Date(now.getTime() + env.authRefreshTtlDays * 86_400_000),
    revokedAt: null,
    ip,
    userAgent,
  };
  const created = async () => {
    const id = crypto.randomUUID();
    const [, session] = await store.patchTogether([[USERS, user.id], [SESSIONS, id], MFA_POLICY_REF, [MFA_RECORD, user.id]], (current, existing, policy, factor) => {
      const snapshotMatches = ["sessionInvalidBefore", "affiliationChangedAt", "credentialEpoch"]
        .every((field) => (current?.[field] ?? null) === (user[field] ?? null));
      if (!current || current.credentialUpdatePending || current.role !== user.role || existing
          || (current.loginPinEnabled === true && pinVerified !== true)
          || !validMfaSession(policyFor(policy), current, factor, record)
          || ["inactive", "disabled", "pending_verification"].includes(current.status) || !snapshotMatches) {
        throw httpError(401, GENERIC_INVALID);
      }
      return [null, record, null, null];
    });
    return session;
  };
  const session = requireCurrentAccount ? await created() : await store.add(SESSIONS, record);

  return {
    session,
    refreshToken,
    accessToken: signAccess({
      userId: user.id,
      role: user.role,
      sessionId: session.id,
      mfa,
      email: user.email,
    }),
    expiresIn: env.authAccessTtlSeconds,
    refreshExpiresAt: session.expiresAt,
    idleExpiresAt: session.idleExpiresAt,
  };
}

async function findSessionByToken(field, value, op) {
  const { items } = await getStore().query(SESSIONS, {
    where: [{ field, op, value }],
    limit: 1,
  });
  return items[0] ?? null;
}

export async function revokeSession(sessionId, reason = "logout") {
  const session = await getStore().get(SESSIONS, sessionId);
  if (!session || session.revokedAt) return false;
  await getStore().update(SESSIONS, sessionId, {
    revokedAt: new Date(),
    revokedReason: reason,
    updatedAt: new Date(),
  });
  return true;
}

export async function revokeUserSessions(userId, reason = "security", { before } = {}) {
  const store = getStore();
  let count = 0;
  let cursor;
  do {
    const { items, nextCursor } = await store.query(SESSIONS, {
      where: [{ field: "userId", op: "==", value: userId }],
      limit: 200, startAfter: cursor,
    });
    for (const session of items) {
      if (before && new Date(session.createdAt) > new Date(before)) continue;
      if (!session.revokedAt && await revokeSession(session.id, reason)) count += 1;
    }
    cursor = nextCursor;
  } while (cursor);
  return count;
}

async function assertCredentialSession(session) {
  const store = getStore();
  const [user, setting] = await Promise.all([store.get(USERS, session.userId), store.get(...MFA_POLICY_REF)]);
  if (user?.credentialUpdatePending || (user?.loginPinEnabled === true && session.pinVerified !== true)
      || (user?.credentialEpoch ?? null) !== (session.credentialEpoch ?? null)) {
    await revokeSession(session.id, "credentials_changed").catch(() => {});
    throw httpError(401, GENERIC_INVALID);
  }
  const policy = policyFor(setting);
  const factor = policy.mode === "disabled" || !user?.mfaEnabled ? null : await store.get(MFA_RECORD, session.userId);
  if (!validMfaSession(policy, user, factor, session)) {
    await revokeSession(session.id, "mfa_required").catch(() => {});
    throw httpError(401, GENERIC_INVALID);
  }
}

export async function getSession(sessionId) {
  return getStore().get(SESSIONS, sessionId);
}

/**
 * Validate a live session and slide its idle window. Writes are throttled to one
 * per minute per session to keep Firestore costs bounded.
 */
export async function touchSession(sessionId, userId) {
  const session = await getSession(sessionId);
  if (!session || session.userId !== userId) throw httpError(401, GENERIC_INVALID);
  const now = new Date();
  if (session.revokedAt) throw httpError(401, GENERIC_INVALID);
  if (isPast(session.expiresAt, now) || isPast(session.idleExpiresAt, now)) {
    await revokeSession(sessionId, "expired").catch(() => {});
    throw httpError(401, GENERIC_INVALID);
  }

  await assertCredentialSession(session);
  const lastUsed = asDate(session.lastUsedAt);
  if (!lastUsed || now.getTime() - lastUsed.getTime() > 60_000) {
    const idleMinutes = idleMinutesForRole(session.role, env);
    const idleExpiresAt = new Date(now.getTime() + idleMinutes * 60_000);
    await getStore().update(SESSIONS, sessionId, {
      lastUsedAt: now,
      idleExpiresAt,
      updatedAt: now,
    });
    return { ...session, lastUsedAt: now.toISOString(), idleExpiresAt: idleExpiresAt.toISOString() };
  }
  return session;
}

export async function findSessionByRefreshToken(refreshToken) {
  if (!refreshToken) return null;
  return findSessionByToken("refreshTokenHash", hashToken(refreshToken), "==");
}

export async function refreshSession(refreshToken, { ip = "", userAgent = "" } = {}) {  if (!refreshToken) throw httpError(401, "Missing refresh token");
  const tokenHash = hashToken(refreshToken);
  const session = await findSessionByToken("refreshTokenHash", tokenHash, "==");

  if (!session) {
    // A known-but-rotated token means the cookie was replayed: revoke everything
    // tied to that token rather than silently issuing a new session.
    const replayed = await findSessionByToken("usedTokenHashes", tokenHash, "array-contains");
    if (replayed) {
      await revokeSession(replayed.id, "refresh_token_reuse").catch(() => {});
    }
    throw httpError(401, GENERIC_INVALID);
  }

  const now = new Date();
  if (session.revokedAt || isPast(session.expiresAt, now) || isPast(session.idleExpiresAt, now)) {
    if (!session.revokedAt) await revokeSession(session.id, "expired").catch(() => {});
    throw httpError(401, GENERIC_INVALID);
  }

  await assertCredentialSession(session);
  const nextToken = newRefreshToken();
  const used = Array.isArray(session.usedTokenHashes) ? session.usedTokenHashes : [];
  const idleMinutes = idleMinutesForRole(session.role, env);
  const updated = await getStore().update(SESSIONS, session.id, {
    refreshTokenHash: hashToken(nextToken),
    usedTokenHashes: [...used, tokenHash].slice(-10),
    lastUsedAt: now,
    idleExpiresAt: new Date(now.getTime() + idleMinutes * 60_000),
    updatedAt: now,
    ip: ip || session.ip || "",
    userAgent: userAgent || session.userAgent || "",
  });

  return {
    session: updated,
    refreshToken: nextToken,
    accessToken: signAccess({
      userId: updated.userId,
      role: updated.role,
      sessionId: updated.id,
      mfa: updated.mfa,
      email: updated.email,
    }),
    expiresIn: env.authAccessTtlSeconds,
    refreshExpiresAt: updated.expiresAt,
    idleExpiresAt: updated.idleExpiresAt,
  };
}
