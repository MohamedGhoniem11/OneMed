import crypto from "node:crypto";
import { env } from "../config/env.js";
import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";
import { decryptBytes, encryptBytes } from "./file-storage.service.js";

/**
 * Opaque, domain-separated capability tokens (R24/R29/R34/R35/R37).
 *
 * Tokens contain NO patient identifier: they are random strings with a domain
 * prefix, and only their SHA-256 hashes plus the patient/reference metadata are
 * stored in verifier records. The current QR slot additionally holds an encrypted
 * copy for the authenticated owner. This satisfies the document's "no direct patient ID in
 * the URL" rule and keeps raw tokens out of the database and logs.
 */
const CONNECTIONS = "connectionTokens";
const hash = (token) => crypto.createHash("sha256").update(token).digest("hex");
const newSecret = () => crypto.randomBytes(32).toString("base64url");

function issueConnectionToken(ttlSeconds) {
  return {
    jti: crypto.randomUUID(),
    token: "om_conn_" + newSecret(),
    expiresAt: new Date(Date.now() + ttlSeconds * 1000),
  };
}

async function resolveConnectionToken(token) {
  const prefix = "om_conn_";
  if (typeof token !== "string" || !token.startsWith(prefix)) throw httpError(400, "Invalid token type");
  const { items } = await getStore().query(CONNECTIONS, {
    where: [{ field: "tokenHash", op: "==", value: hash(token) }], limit: 1,
  });
  const record = items[0];
  if (!record) throw httpError(404, "Token not found");
  if (record.revokedAt) throw httpError(403, "Token has been revoked");
  if (record.expiresAt && new Date(record.expiresAt) <= new Date()) throw httpError(400, "Token has expired");
  return record;
}

export async function createConnection({ patientId, doctorId, doctorName, scope, purpose, ttlSeconds = env.connectionTtlSeconds }) {
  const { jti, token, expiresAt } = issueConnectionToken(ttlSeconds);
  const now = new Date();
  const record = await getStore().set(CONNECTIONS, jti, {
    tokenHash: hash(token),
    patientId, doctorId, doctorName: doctorName || null, scope, purpose: purpose || "",
    createdAt: now, expiresAt, acceptedAt: null, revokedAt: null,
  });
  return { token, record, url: `${env.publicBaseUrl}/qr/${token}`, expiresAt };
}

export async function resolveConnection(token) {
  const record = await resolveConnectionToken(token);
  return { payload: {
    typ: "connection", patientId: record.patientId, doctorId: record.doctorId,
    doctorName: record.doctorName, scope: record.scope, purpose: record.purpose,
    exp: new Date(record.expiresAt).getTime() / 1000,
  }, record };
}

export async function acceptConnection(token, { patientId }) {
  const { payload, record } = await resolveConnection(token);
  if (payload.patientId !== patientId) throw httpError(403, "This connection belongs to another patient");
  if (record.acceptedAt) throw httpError(409, "Connection already accepted");
  await getStore().update(CONNECTIONS, record.id, { acceptedAt: new Date() });
  return { doctorId: payload.doctorId, doctorName: payload.doctorName, scope: payload.scope, purpose: payload.purpose, expiresAt: new Date(payload.exp * 1000) };
}

const WEARABLE_ACCESS = "wearableAccess";
const WEARABLE_VERSION = 3;
const WEARABLE = {
  emergency: { prefix: "om_em_v3_", collection: "emergencyQr", slot: "qr", path: "/emergency/", ttl: env.emergencyTtlSeconds },
  nfc: { prefix: "om_nfc_v3_", collection: "nfcTokens", slot: "nfc", path: "/nfc/", ttl: env.nfcTtlSeconds },
};
const invalidLink = () => httpError(404, "Emergency link unavailable.");
const activePatient = (user) => user?.role === "patient" && user.status === "active";
const activeSlot = (slot, now) => typeof slot?.id === "string" && new Date(slot.expiresAt).getTime() > now;
const currentState = (state, patientId) => state?.schemaVersion === WEARABLE_VERSION
  && state.patientId === patientId && typeof state.epoch === "string";

function safeStatus(state, patientId, now = Date.now()) {
  const visible = (slot) => activeSlot(slot, now) ? { createdAt: slot.createdAt, expiresAt: slot.expiresAt } : null;
  const current = currentState(state, patientId) ? state : {};
  const qr = activeSlot(current.qr, now) ? { ...visible(current.qr), id: current.qr.id } : null;
  const nfc = visible(current.nfc);
  return { activeCount: Number(Boolean(qr)) + Number(Boolean(nfc)), tagCount: Number(Boolean(nfc)),
    expiresAt: qr?.expiresAt ?? nfc?.expiresAt ?? null, qr, nfc };
}

export async function emergencyLinks(patientId) {
  return safeStatus(await getStore().get(WEARABLE_ACCESS, patientId), patientId);
}

/** Recover only the current authenticated owner's QR; legacy digest-only URLs are not recoverable. */
export async function ownerEmergencyLinks(patientId) {
  const state = await getStore().get(WEARABLE_ACCESS, patientId);
  const status = safeStatus(state, patientId);
  const sealed = status.qr ? state.qr.recovery : null;
  if (!sealed) return status;
  let token;
  try {
    token = decryptBytes(Object.fromEntries(["iv", "tag", "ciphertext"].map((key) =>
      [key, Buffer.from(sealed[key], "base64")]))).toString("utf8");
  } catch {
    // Key rotation/corrupt ciphertext must not disable status or revocation.
    return status;
  }
  try {
    const verified = await resolveEmergency(token, { countScan: false });
    if (verified.patientId !== patientId || verified.record.id !== status.qr.id || verified.kind !== "emergency") return status;
    return { ...status, qrUrl: env.publicBaseUrl + WEARABLE.emergency.path + token };
  } catch (error) {
    if (error?.status !== 404) throw error;
    // If another session replaced/revoked this slot during the read, show fresh status.
    return emergencyLinks(patientId);
  }
}

export async function revokeEmergencyQr(patientId, qrId) {
  const [state] = await getStore().patchTogether([[WEARABLE_ACCESS, patientId], ["patients", patientId], ["users", patientId]],
    (current, patient, user) => {
      if (!patient) throw httpError(404, "Patient not found");
      if (!activePatient(user)) throw httpError(403, "Forbidden");
      const now = new Date();
      if (!currentState(current, patientId) || current.qr?.id !== qrId || !activeSlot(current.qr, now.getTime())) {
        throw httpError(409, "The active QR link changed. Refresh its status and try again.");
      }
      return [{ qr: null, updatedAt: now }, null, null];
    });
  return safeStatus(state, patientId);
}

async function issueWearable(kind, { patientId, issuedBy, ttlSeconds = WEARABLE[kind].ttl, rotate = false }) {
  // A new patient-controlled link cannot be issued on behalf of another patient.
  // Local synthetic seeding uses the internal "system" actor, never an API grant.
  if (issuedBy !== patientId && issuedBy !== "system") throw httpError(403, "Forbidden");
  const { prefix, collection, slot, path } = WEARABLE[kind];
  const token = prefix + newSecret();
  const id = crypto.randomUUID();
  const newEpoch = crypto.randomUUID();
  const tokenHash = hash(token);
  const recovery = kind === "emergency"
    ? Object.fromEntries(Object.entries(encryptBytes(Buffer.from(token))).map(([key, value]) => [key, value.toString("base64")]))
    : null;
  let replacedCount = 0;
  const [state, record] = await getStore().patchTogether(
    [[WEARABLE_ACCESS, patientId], [collection, id], ["patients", patientId], ["users", patientId]],
    (current, exists, patient, user) => {
      if (!patient) throw httpError(404, "Patient not found");
      if (!activePatient(user)) throw httpError(403, "Forbidden");
      if (exists) throw httpError(503, "Emergency link issuance unavailable.");
      const now = new Date();
      const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);
      if (!Number.isFinite(expiresAt.getTime()) || expiresAt <= now) throw httpError(400, "Invalid link expiry.");
      const prior = currentState(current, patientId) ? current : {};
      if (kind === "emergency" && !rotate && activeSlot(prior.qr, now.getTime())) {
        throw httpError(409, "A QR link is already active. Regenerate to get a new link.");
      }
      replacedCount = rotate ? safeStatus(prior, patientId, now.getTime()).activeCount : Number(activeSlot(prior[slot], now.getTime()));
      const epoch = !rotate && prior.epoch ? prior.epoch : newEpoch;
      return [
        { patientId, epoch, schemaVersion: WEARABLE_VERSION, qr: rotate ? null : prior.qr || null, nfc: rotate ? null : prior.nfc || null,
          [slot]: { id, createdAt: now, expiresAt, ...(recovery && { recovery }) }, updatedAt: now },
        { patientId, tokenHash, epoch, schemaVersion: WEARABLE_VERSION, createdAt: now, expiresAt, scanCount: 0, lastScanAt: null },
        null, null,
      ];
    },
  );
  return { token, url: env.publicBaseUrl + path + token, record, status: safeStatus(state, patientId), replacedCount };
}

export function createEmergency(input) {
  return issueWearable("emergency", { ...input, rotate: false });
}

export function rotateEmergency(input) {
  return issueWearable("emergency", { ...input, rotate: true });
}

export function createNfc(input) {
  return issueWearable("nfc", { ...input, rotate: false });
}

export async function revokeWearables(patientId) {
  const nextEpoch = crypto.randomUUID();
  let count = 0;
  await getStore().patchTogether([[WEARABLE_ACCESS, patientId], ["patients", patientId], ["users", patientId]],
    (current, patient, user) => {
      if (!patient) throw httpError(404, "Patient not found");
      if (!activePatient(user)) throw httpError(403, "Forbidden");
      const now = new Date();
      count = safeStatus(current, patientId, now.getTime()).activeCount;
      return [{ patientId, schemaVersion: WEARABLE_VERSION, epoch: nextEpoch, qr: null, nfc: null, updatedAt: now }, null, null];
    });
  return count;
}

function tokenKind(token, nfcOnly) {
  if (typeof token !== "string") throw invalidLink();
  for (const [kind, { prefix }] of Object.entries(WEARABLE)) {
    if (nfcOnly && kind !== "nfc") continue;
    if (token.startsWith(prefix) && /^[A-Za-z0-9_-]{43}$/.test(token.slice(prefix.length))) return kind;
  }
  throw invalidLink();
}

async function resolveWearable(token, { nfcOnly, countScan = true, forPublicCard = false } = {}) {
  const kind = tokenKind(token, nfcOnly);
  const { collection, slot } = WEARABLE[kind];
  const tokenHash = hash(token);
  const store = getStore();
  const { items: [candidate] } = await store.query(collection, {
    where: [{ field: "tokenHash", op: "==", value: tokenHash }], limit: 1,
  });
  if (!candidate || typeof candidate.patientId !== "string" || !candidate.patientId) throw invalidLink();
  const patientId = candidate.patientId;
  const [record, , patient, owner] = await store.patchTogether(
    [[collection, candidate.id], [WEARABLE_ACCESS, patientId], ["patients", patientId], ["users", patientId]],
    (current, state, profile, user) => {
      const now = new Date();
      if (!current || !currentState(state, patientId) || current.schemaVersion !== WEARABLE_VERSION
          || current.patientId !== patientId || current.tokenHash !== tokenHash
          || current.epoch !== state.epoch || state[slot]?.id !== current.id
          || !activeSlot(state[slot], now.getTime()) || !(new Date(current.expiresAt) > now)
          || current.revokedAt || !profile || !activePatient(user)) throw invalidLink();
      return [countScan ? { scanCount: (current.scanCount || 0) + 1, lastScanAt: now } : null, null, null, null];
    },
  );
  // Only the card renderer requests display spellings, never the assistant or NFC lookup.
  // Use the same transactional snapshot as the consent, active account and capability.
  const choice = patient.emergencyPrivacy;
  const cardIdentity = forPublicCard && (choice?.showFullName === true || choice?.showInitials === true)
    ? { role: owner.role, nameEn: owner.nameEn, nameAr: owner.nameAr,
      ...(choice.showInitials === true && { name: owner.name }) } : null;
  return { patientId, record, kind, patient, ...(cardIdentity && { cardIdentity }) };
}

export function resolveEmergency(token, options) {
  return resolveWearable(token, options);
}

export function resolveNfc(token, options = {}) {
  return resolveWearable(token, { ...options, nfcOnly: true });
}