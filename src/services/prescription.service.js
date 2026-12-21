import { randomUUID } from "node:crypto";
import { getStore } from "../store/index.js";
import { validate } from "../utils/schema.js";
import {
  confirmSchema, EXTRACTION_STATUS, manualPrescriptionSchema, PRESCRIPTION_STATUS, prescriptionSchema,
} from "../schemas/prescription.schema.js";
import { httpError } from "../utils/http-error.js";
import { consentInternals, findActiveConsent, findActiveForGrantee } from "./consent.service.js";
import { effectiveOrganizationStatus, organizationType } from "./organization-policy.service.js";

const COLLECTION = "prescriptions";
const PRESCRIPTION_SCOPE = "prescriptions";
const UNASSIGNED = Object.freeze({
  pharmacyId: null, pharmacyName: null, currentAssignmentId: null, conversationId: null, orderStatus: null,
});

export function isPublishedPrescription(prescription) {
  return prescription?.status === PRESCRIPTION_STATUS.CONFIRMED;
}

export function isDiscardedPrescription(prescription) {
  return prescription?.status === PRESCRIPTION_STATUS.DISCARDED;
}

function isUnassignedDraft(draft) {
  return draft?.status === PRESCRIPTION_STATUS.PENDING && !draft.confirmedAt && !draft.pharmacyId
    && !draft.pharmacyName && !draft.orderStatus && !draft.currentAssignmentId && !draft.conversationId;
}

const unavailableDraft = () => httpError(404, "Prescription draft not available");
const draftChanged = () => httpError(409, "Only an unassigned pending prescription can be changed");
const affiliationOf = (row) => row?.institutionId || null;

async function authorizeDraft(draft, doctorId, institutionId) {
  if (!draft || draft.doctorId !== doctorId || affiliationOf(draft) !== institutionId || isDiscardedPrescription(draft)) {
    throw unavailableDraft();
  }
  if (!isUnassignedDraft(draft)) throw draftChanged();
  const [grant, patient] = await Promise.all([
    requirePrescriptionConsent(draft.patientId, doctorId),
    getStore().get("users", draft.patientId),
  ]);
  if (patient?.role !== "patient" || patient.status !== "active") throw unavailableDraft();
  return grant;
}

export async function viewDraft(draft, doctorId, institutionId = null) {
  await authorizeDraft(draft, doctorId, institutionId);
  return prescriptionView(draft);
}

// Commit only the status change, and verify that the input snapshot still
// belongs to this verified prescriber, patient, current consent and affiliation.
export async function discardDraft(id, doctorId, { institutionId = null, sessionId } = {}) {
  if (!sessionId) throw httpError(401, "Sign in again");
  const store = getStore();
  const draft = await getById(id);
  const grant = await authorizeDraft(draft, doctorId, institutionId);
  await store.patchTogether([
    [COLLECTION, id], [consentInternals.CONSENTS, grant.id], ["users", doctorId], ["doctors", doctorId],
    ["users", draft.patientId], ["authSessions", sessionId], ...(institutionId ? [["institutions", institutionId]] : []),
  ], (current, consent, account, profile, patient, session, organization) => {
    const now = new Date();
    if (!current || current.doctorId !== doctorId || current.patientId !== draft.patientId ||
        affiliationOf(current) !== institutionId) throw unavailableDraft();
    if (!isUnassignedDraft(current)) throw draftChanged();
    if (account?.role !== "doctor" || account.status !== "active" || account.credentialUpdatePending ||
        profile?.verified !== true || profile.active === false || profile.disabled === true ||
        (profile.institutionId || account.institutionId || null) !== institutionId ||
        (profile.institutionId && account.institutionId && profile.institutionId !== account.institutionId) ||
        (institutionId && effectiveOrganizationStatus(organization, organizationType(organization)) !== "active") ||
        !isPrescriptionGrant(consent, draft.patientId, doctorId)) throw httpError(403, "An active prescription consent is required");
    if (patient?.role !== "patient" || patient.status !== "active") throw unavailableDraft();
    const cutoff = [account.sessionInvalidBefore, account.affiliationChangedAt, organization?.sessionInvalidBefore];
    if (!session || session.userId !== doctorId || session.role !== "doctor" || session.revokedAt ||
        (account.credentialEpoch ?? null) !== (session.credentialEpoch ?? null) ||
        (account.loginPinEnabled === true && session.pinVerified !== true) ||
        !(new Date(session.expiresAt) > now) || !(new Date(session.idleExpiresAt) > now) ||
        cutoff.some(value => value && !(new Date(session.createdAt) > new Date(value)))) {
      throw httpError(401, "Sign in again");
    }
    return [{ status: PRESCRIPTION_STATUS.DISCARDED, discardedAt: now, discardedBy: doctorId, updatedAt: now }];
  });
  return { id, patientId: draft.patientId, status: PRESCRIPTION_STATUS.DISCARDED };
}

function isPrescriptionGrant(grant, patientId, doctorId) {
  return grant?.patientId === patientId && grant.granteeType === "doctor" && grant.granteeId === doctorId
    && Array.isArray(grant.scope) && grant.scope.includes(PRESCRIPTION_SCOPE) && consentInternals.isActive(grant);
}

export async function requirePrescriptionConsent(patientId, doctorId) {
  if (typeof patientId !== "string" || !/^[^/\s]{1,160}$/.test(patientId)) {
    throw httpError(400, "Invalid prescription patient identifier.");
  }
  const grant = await findActiveConsent(patientId, "doctor", doctorId, PRESCRIPTION_SCOPE);
  if (!grant) throw httpError(403, "An active prescription consent is required");
  return grant;
}

export async function authorizedPrescriptionPatients(doctorId) {
  const grants = await findActiveForGrantee("doctor", doctorId);
  return new Set(grants.filter((grant) => Array.isArray(grant.scope) && grant.scope.includes(PRESCRIPTION_SCOPE))
    .map((grant) => grant.patientId));
}

const safeFields = [
  "id", "doctorId", "patientId", "doctorName", "patientName", "diagnosis", "reason", "notes",
  "status", "source", "extractionStatus", "extractionConfidence", "date", "createdAt", "updatedAt", "confirmedAt",
  "pharmacyId", "pharmacyName", "orderStatus", "conversationId",
];
const safeItemFields = ["name", "dose", "dosage", "frequency", "duration", "instructions", "notes", "confidence"];
const pick = (source, fields) => Object.fromEntries(fields
  .filter((key) => Object.hasOwn(source, key)).map((key) => [key, source[key]]));

export function prescriptionView(prescription) {
  const items = Array.isArray(prescription.items) ? prescription.items
    : Array.isArray(prescription.medicines) ? prescription.medicines : [];
  // Never re-expose a retired link or assignment internals from a legacy row.
  return { ...pick(prescription, safeFields), items: items.filter(Boolean).map((item) => pick(item, safeItemFields)) };
}

function checkUnassignedInput(body) {
  const denied = ["pharmacy", "pharmacyId", "pharmacyName", "orderStatus", "assignmentId",
    "currentAssignmentId", "conversationId", "linkToken", "linkExpiresAt", "fulfillmentLink", "whatsappUrl"];
  if (body && denied.some((field) => Object.hasOwn(body, field))) {
    throw httpError(400, "Only the patient may assign a pharmacy.");
  }
}

function reviewedItems(items) {
  return items.map((item, index) => {
    const { dose, dosage } = item;
    if (!dose && !dosage) throw httpError(400, "A dose is required for medicine " + (index + 1));
    if (dose && dosage && dose !== dosage) throw httpError(400, "Conflicting dose fields for medicine " + (index + 1));
    return { ...item, dosage: dosage || dose };
  });
}

async function writePrescription({ doctorId, patientId, institutionId = null, id = randomUUID(), data, publish, confirmDraft }) {
  const grant = await requirePrescriptionConsent(patientId, doctorId);
  const refs = [
    [COLLECTION, id],
    [consentInternals.CONSENTS, grant.id],
    ["users", doctorId],
    ["doctors", doctorId],
    ["users", patientId],
    ["patients", patientId],
  ];
  if (institutionId) refs.push(["institutions", institutionId]);
  if (publish) refs.push(["notifications", randomUUID()]);
  const [saved] = await getStore().patchTogether(refs, (...docs) => {
    const [existing, currentGrant, account, profile, patientAccount, patient] = docs;
    const doctorInstitution = profile?.institutionId || account?.institutionId || null;
    if (account?.role !== "doctor" || account.status !== "active" || profile?.verified !== true
        || profile.active === false || doctorInstitution !== institutionId
        || (profile.institutionId && account.institutionId && profile.institutionId !== account.institutionId)
        || (institutionId && docs[6]?.active !== true)) {
      throw httpError(403, "An active, verified doctor is required");
    }
    if (!isPrescriptionGrant(currentGrant, patientId, doctorId)) {
      throw httpError(403, "An active prescription consent is required");
    }
    if (patientAccount?.role !== "patient" || patientAccount.status !== "active" || !patient) {
      throw httpError(404, "Patient is not available");
    }
    if (confirmDraft) {
      if (!existing || existing.doctorId !== doctorId || existing.patientId !== patientId) {
        throw httpError(403, "Forbidden");
      }
      if (!isUnassignedDraft(existing) || affiliationOf(existing) !== institutionId) throw draftChanged();
    } else if (existing) {
      throw httpError(409, "Prescription already exists");
    }
    const now = new Date();
    const patches = Array(refs.length).fill(null);
    patches[0] = {
      ...data,
      ...UNASSIGNED,
      // The validated clinician affiliation is captured at this write, never inferred from a later transfer.
      institutionId,
      doctorId,
      patientId,
      doctorName: account.name || profile.name || "Doctor",
      patientName: patient.name || patient.fullName || patientAccount.name || "Patient",
      status: publish ? PRESCRIPTION_STATUS.CONFIRMED : PRESCRIPTION_STATUS.PENDING,
      extractionStatus: publish ? EXTRACTION_STATUS.CONFIRMED : (data.extractionStatus || EXTRACTION_STATUS.EXTRACTED),
      ...(publish ? { confirmedAt: now } : {}),
      ...(!confirmDraft ? { createdAt: now } : {}),
      updatedAt: now,
    };
    if (publish) {
      // Commit the in-app alert with publication. A failed or retried write
      // must not announce an unpublished or duplicate prescription.
      patches[patches.length - 1] = {
        userId: patientId, title: "OneMed update", body: "Open OneMed to view it.",
        type: "prescription", read: false, createdAt: now,
      };
    }
    return patches;
  });
  return prescriptionView(saved);
}

export async function create(doctorId, body, { institutionId = null } = {}) {
  checkUnassignedInput(body);
  const data = validate(prescriptionSchema, body);
  return writePrescription({ doctorId, patientId: data.patientId, institutionId, data: { ...data, source: "extracted" } });
}

export async function createManual(doctorId, body, { institutionId = null } = {}) {
  checkUnassignedInput(body);
  const data = validate(manualPrescriptionSchema, body);
  if (Object.keys(body).some((key) => !Object.hasOwn(manualPrescriptionSchema.fields, key))) {
    throw httpError(400, "Unexpected manual prescription fields.");
  }
  return writePrescription({
    doctorId, patientId: data.patientId, institutionId, publish: true,
    data: { ...data, source: "manual", items: reviewedItems(data.items) },
  });
}

export async function confirm(id, doctorId, body, { institutionId = null } = {}) {
  checkUnassignedInput(body);
  const clean = validate(confirmSchema, body);
  if (clean.confirmed !== true) throw httpError(400, "Doctor confirmation is required");
  const existing = await getById(id);
  if (!existing) throw httpError(404, "Prescription not found");
  if (existing.doctorId !== doctorId) throw httpError(403, "Forbidden");
  return writePrescription({
    id, doctorId, patientId: existing.patientId, institutionId, publish: true, confirmDraft: true,
    data: { items: reviewedItems(clean.items), source: existing.source || "extracted" },
  });
}

export async function list({ doctorId, patientId, publishedOnly = false, allowedPatients, institutionId = null, limit = 20, startAfter } = {}) {
  const where = [];
  if (doctorId) where.push({ field: "doctorId", op: "==", value: doctorId });
  if (patientId) where.push({ field: "patientId", op: "==", value: patientId });
  if (publishedOnly) where.push({ field: "status", op: "==", value: PRESCRIPTION_STATUS.CONFIRMED });
  if (allowedPatients?.size === 0) return { prescriptions: [], nextCursor: null };
  const { items, nextCursor } = await getStore().query(COLLECTION, {
    where,
    orderBy: [{ field: "createdAt", direction: "desc" }],
    limit,
    startAfter,
  });
  const visible = items.filter((item) => !isDiscardedPrescription(item)
    && (!allowedPatients || allowedPatients.has(item.patientId))
    && (item.status !== PRESCRIPTION_STATUS.PENDING || (item.doctorId === doctorId
      && isUnassignedDraft(item) && affiliationOf(item) === institutionId)));
  return { prescriptions: visible.map(prescriptionView), nextCursor };
}

export async function getById(id) {
  if (typeof id !== "string" || !/^[^/\s]{1,160}$/.test(id)) throw httpError(400, "Invalid prescription identifier");
  return getStore().get(COLLECTION, id);
}
