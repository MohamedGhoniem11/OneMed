import { getStore } from "../store/index.js";
import { parseLimit } from "../utils/query.js";
import { httpError } from "../utils/http-error.js";
import { authorizedPatientGroups } from "../middleware/consent.js";
import { allowedPatientsFor } from "./consent.service.js";
import { auditRequest } from "./audit.service.js";
import { preserveRecordedAllergies } from "./patient-allergies.js";

const COLLECTION = "patients";
const PRESCRIPTIONS = "prescriptions";

export async function getPatient(id) {
  const patient = await getStore().get(COLLECTION, id);
  if (!patient) return null;
  const user = await getStore().get("users", id);
  return {
    ...patient,
    name: user?.nameEn || user?.nameAr || patient.name || user?.name || id,
    ...(user?.nameEn && { nameEn: user.nameEn }),
    ...(user?.nameAr && { nameAr: user.nameAr }),
    // The array is authoritative, including an explicit empty list. Fall back
    // to older single-contact rows only when the array was never created.
    emergencyContact: Array.isArray(patient.emergencyContacts) ? patient.emergencyContacts[0] || null
      : patient.emergencyContact || user?.emergencyContact || null,
  };
}

/** Return only consenting patients, with a matching-only lab projection. */
export async function searchPatients(req, query, limit = 20) {
  const { direct, hospital } = await authorizedPatientGroups(req, { allowLab: true, allowHospital: true });
  // Rx-only and assigned-hospital recipients may be matched by name, never
  // searched by national ID/phone or exposed with a full patient profile.
  const rx = req.user.role === "doctor" ? await allowedPatientsFor("doctor", req.user.uid, "prescriptions") : [];
  const ids = [...new Set([...direct, ...hospital, ...rx])];
  if (!ids.length) return [];
  const store = getStore();
  const [patients, users] = await Promise.all([store.getMany(COLLECTION, ids), store.getMany("users", ids)]);
  const needle = String(query || "").trim().toLowerCase();
  const lab = req.user.role === "lab_staff";
  return patients.flatMap((patient, index) => {
    if (!patient) return [];
    const { id, nationalId, phone, dateOfBirth, gender, city, bloodGroup, allergies, chronicDiseases } = patient;
    const user = users[index];
    const name = user?.nameEn || user?.nameAr || patient.name || user?.name || null;
    const limited = lab || !direct.has(id);
    const spellings = [name, user?.nameEn, user?.nameAr];
    const matchFields = limited ? spellings : [...spellings, nationalId, phone];
    if (needle && !matchFields.some((value) => String(value || "").toLowerCase().includes(needle))) return [];
    return [limited
      ? { id, name }
      : { id, name, nationalId, phone, dateOfBirth, gender, city, bloodGroup, allergies: allergies || [], chronicDiseases: chronicDiseases || [] }];
  }).slice(0, parseLimit(limit));
}

/** Queue an account erasure request without retaining a free-form rationale. */
export async function requestDeletion(patientId) {
  const store = getStore();
  if (!await store.get(COLLECTION, patientId)) throw httpError(404, "Patient not found");
  const { items } = await store.query("deletionRequests", {
    where: [{ field: "patientId", op: "==", value: patientId }, { field: "status", op: "in", value: ["pending", "processing"] }],
    limit: 1,
  });
  if (items[0]) return items[0];
  const now = new Date();
  const dueAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  return store.add("deletionRequests", {
    patientId,
    status: "pending",
    requestedAt: now,
    dueAt,
    createdAt: now,
  });
}

/** Emergency override: written justification, bounded TTL, fully audited. */
export async function emergencyOverride(req, patientId, { reason, ttlMinutes = 15 }) {
  const patient = await getStore().get(COLLECTION, patientId);
  if (!patient) throw httpError(404, "Patient not found");
  const expiresAt = new Date(Date.now() + ttlMinutes * 60_000);
  await getStore().add("emergencyOverrides", {
    patientId,
    doctorId: req.user.uid,
    reason,
    scope: "critical",
    createdAt: new Date(),
    expiresAt,
  });
  await auditRequest(req, {
    action: "emergency_override",
    resourceType: "patient",
    resourceId: patient.id,
    patientId: patient.id,
    purpose: reason,
    metadata: { expiresAt, ttlMinutes },
  });
  return {
    patientId: patient.id,
    reason,
    expiresAt,
    critical: {
      bloodGroup: patient.bloodGroup || null,
      allergies: patient.allergies || [],
      chronicDiseases: patient.chronicDiseases || [],
    },
  };
}

export async function listPatientPrescriptions(patientId, { limit, startAfter } = {}) {
  return getStore().query(PRESCRIPTIONS, {
    where: [{ field: "patientId", op: "==", value: patientId }, { field: "status", op: "==", value: "confirmed" }],
    orderBy: [{ field: "createdAt", direction: "desc" }],
    limit: parseLimit(limit),
    startAfter,
  });
}

export async function updatePatientProfile(patientId, data) {
  const [patient] = await getStore().patchTogether([[COLLECTION, patientId]], (existing) => {
    if (!existing) throw httpError(404, "Patient not found");
    return [{ ...data, ...(Object.hasOwn(data, "allergies") && {
      allergies: preserveRecordedAllergies(existing.allergies, data.allergies),
    }), updatedAt: new Date() }];
  });
  return patient;
}
