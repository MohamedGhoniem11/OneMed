import { randomUUID } from "node:crypto";
import { HOSPITAL_RECORDS_POLICY } from "../schemas/consent.schema.js";
import { getStore } from "../store/index.js";
import { addHistoricalNames, recipientGuard, requireConsentRecipient, safeConsentId } from "./consent-recipient.service.js";
import { httpError } from "../utils/http-error.js";

/**
 * Consent service (R23, R28).
 *
 * A grant is a record with a scope list and a grantee (doctor or institution).
 * Reads and record access are consent-gated by `consent.service.js` helpers.
 * Revocation is explicit and audited.
 */

const CONSENTS = "consents";

function normalizeScope(scope) {
  const unique = [...new Set(scope)];
  return unique;
}

export function keyFor(consent) {
  return `${consent.granteeType}:${consent.granteeId}:${[...consent.scope].sort().join("+")}`;
}

function isActive(consent, now = new Date()) {
  if (!consent || consent.status !== "active" || consent.revokedAt || !Array.isArray(consent.scope)) return false;
  if (consent.expiresAt != null) {
    const expiry = new Date(consent.expiresAt);
    if (!Number.isFinite(expiry.getTime()) || expiry <= now) return false;
  }
  return true;
}

export async function grant(patientId, data) {
  const scope = normalizeScope(data.scope);
  const expiresAt = new Date(data.expiresAt);
  const day = typeof data.expiresAt === "string" ? data.expiresAt.slice(0, 10) : "";
  const calendar = new Date(day + "T00:00:00Z");
  if (!Number.isFinite(calendar.valueOf()) || calendar.toISOString().slice(0, 10) !== day
      || !Number.isFinite(expiresAt.valueOf()) || expiresAt.valueOf() <= Date.now()) {
    throw httpError(400, "Consent expiration must be a future date");
  }
  const guard = await recipientGuard(data.granteeType, data.granteeId);
  const refs = [[CONSENTS, randomUUID()], ["users", patientId], ["patients", patientId], ...guard.refs];
  const [consent] = await getStore().patchTogether(refs, (existing, account, patient, ...recipientDocs) => {
    const now = new Date();
    if (existing) throw httpError(409, "Consent already exists");
    if (account?.role !== "patient" || account.status !== "active" || !patient) throw httpError(403, "Active patient required");
    if (expiresAt <= now) throw httpError(400, "Consent expiration must be a future date");
    const recipient = requireConsentRecipient(guard, recipientDocs, scope);
    return [{ patientId, granteeType: data.granteeType, granteeId: recipient.granteeId,
      granteeKind: recipient.kind, granteeName: recipient.name,
      ...(recipient.kind === "hospital" ? { accessPolicy: HOSPITAL_RECORDS_POLICY } : {}),
      scope, purpose: data.purpose ?? "", status: "active", grantedAt: now,
      expiresAt, revokedAt: null, createdAt: now, updatedAt: now }, ...refs.slice(1).map(() => null)];
  });
  return patientConsentView(consent);
}

export function patientConsentView(row) {
  const keys = ["id", "patientId", "granteeType", "granteeId", "granteeKind", "granteeName", "scope", "purpose",
    "status", "grantedAt", "expiresAt", "revokedAt", "createdAt", "updatedAt"];
  return Object.fromEntries(keys.filter(key => Object.hasOwn(row, key)).map(key => [key, row[key]]));
}

export async function revoke(patientId, consentId, reason = "") {
  if (!safeConsentId(consentId)) throw httpError(400, "Invalid consent reference");
  let changed = false;
  const [row] = await getStore().patchTogether([[CONSENTS, consentId]], current => {
    if (!current) throw httpError(404, "Consent not found");
    if (current.patientId !== patientId) throw httpError(403, "Only the patient may revoke this consent");
    changed = current.status !== "revoked";
    const now = new Date();
    return [changed ? { status: "revoked", revokedAt: now, revokedReason: reason, updatedAt: now } : null];
  });
  return { consent: patientConsentView(row), changed };
}

export async function listForPatient(patientId, { status } = {}) {
  const where = [{ field: "patientId", op: "==", value: patientId }];
  if (status) where.push({ field: "status", op: "==", value: status });
  const { items } = await getStore().query(CONSENTS, {
    where,
    orderBy: [{ field: "grantedAt", direction: "desc" }],
    limit: 200,
  });
  return items;
}

async function* consentPages(where, limit = 100) {
  let cursor;
  do {
    const page = await getStore().query(CONSENTS, { where, limit, startAfter: cursor });
    yield page.items;
    if (page.nextCursor && page.nextCursor === cursor) throw httpError(503, "Consent temporarily unavailable");
    cursor = page.nextCursor;
  } while (cursor);
}

export async function findActiveConsent(patientId, granteeType, granteeId, scope, now = new Date(), accepts = () => true) {
  if (!patientId || !granteeId) return null;
  const where = [
    { field: "patientId", op: "==", value: patientId }, { field: "granteeType", op: "==", value: granteeType },
    { field: "granteeId", op: "==", value: granteeId }, { field: "status", op: "==", value: "active" },
  ];
  for await (const items of consentPages(where)) {
    const active = items.find(row => isActive(row, now) && row.scope.includes(scope) && accepts(row));
    if (active) return active;
  }
  return null;
}

export async function hasActiveConsent(...args) {
  return Boolean(await findActiveConsent(...args));
}

export async function findActiveForGrantee(granteeType, granteeId, now = new Date()) {
  const { items } = await getStore().query(CONSENTS, {
    where: [
      { field: "granteeType", op: "==", value: granteeType },
      { field: "granteeId", op: "==", value: granteeId },
      { field: "status", op: "==", value: "active" },
    ],
    // Keep server-side limiting in Firestore (the adapter only pushes `limit`
    // down when an order is present) so this hot-path query stays bounded.
    orderBy: [{ field: "grantedAt", direction: "desc" }],
    limit: 500,
  });
  return items.filter((consent) => isActive(consent, now));
}

/** Return only the patient IDs granted to a verified clinical actor. */
export async function allowedPatientsFor(granteeType, granteeId, scope = "records", now = new Date(), accepts = () => true) {
  if (!granteeId) return new Set();
  const grants = await findActiveForGrantee(granteeType, granteeId, now);
  return new Set(grants.filter((grant) => grant.scope.includes(scope) && accepts(grant)).map((grant) => grant.patientId));
}

// Complete patient-owned history, including an older active grant after many revocations.
export async function patientHistory(patientId) {
  const rows = [];
  // Firestore orderBy(grantedAt) excludes legacy grants without that field.
  // Such a grant must not remain readable while hidden from its owner.
  for await (const items of consentPages([{ field: "patientId", op: "==", value: patientId }])) {
    rows.push(...items.map(patientConsentView));
  }
  const time = row => Date.parse(row.grantedAt) || 0;
  rows.sort((a, b) => time(b) - time(a) || a.id.localeCompare(b.id));
  return addHistoricalNames(rows);
}

export const consentInternals = { CONSENTS, isActive };