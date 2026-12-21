import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";
import { effectiveOrganizationStatus } from "./organization-policy.service.js";

export const ENROLLMENTS = "hospitalEnrollments";
export const CARE = "hospitalCareRelationships";
export const DEPARTMENTS = "hospitalDepartments";
export const HOSPITALS = "institutions";
const PAGE = 100;

export async function scopedRows(collection, field, id) {
  const store = getStore();
  const rows = [];
  let cursor;
  do {
    const page = await store.query(collection, {
      where: [{ field, op: "==", value: id }], limit: PAGE, startAfter: cursor,
    });
    rows.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  return rows;
}

async function exactDocs(collection, ids) {
  const store = getStore();
  const rows = [];
  for (let i = 0; i < ids.length; i += PAGE) {
    rows.push(...(await store.getMany(collection, ids.slice(i, i + PAGE))).filter(Boolean));
  }
  return new Map(rows.map((row) => [row.id, row]));
}

export function requireHospitalManager(institution, account) {
  if (!institution?.id || institution.type !== "hospital"
      || effectiveOrganizationStatus(institution, "hospital") !== "active"
      || account?.role !== "hospital_admin" || account.status !== "active"
      || account.institutionId !== institution.id
      || (institution.organizationStatus !== undefined && account.organizationAdmin !== true)) {
    throw httpError(403, "An active hospital administrator affiliation is required");
  }
  return account;
}

export async function hospitalContext(req) {
  if (req.user?.role !== "hospital_admin" || !req.user.uid) {
    throw httpError(403, "An active hospital administrator affiliation is required");
  }
  const store = getStore();
  const membership = await store.get("users", req.user.uid);
  const hospitalId = membership?.institutionId;
  const institution = hospitalId ? await store.get(HOSPITALS, hospitalId) : null;
  requireHospitalManager(institution, membership);
  return { hospitalId, institution, membership };
}

export function eligibleDoctor(hospitalId, account, profile) {
  return account?.role === "doctor" && account.institutionId === hospitalId
    && account.status === "active" && profile?.institutionId === hospitalId
    && profile.active !== false && profile.verified === true;
}

export function isEnrollment(row) {
  return row?.state === "active" && row.patientAgreed === true;
}

export function isAttributedCare(row) {
  return row?.state === "active" && row.hospitalAttributed === true;
}

export async function loadHospitalDoctors(hospitalId) {
  const [users, profiles] = await Promise.all([
    scopedRows("users", "institutionId", hospitalId),
    scopedRows("doctors", "institutionId", hospitalId),
  ]);
  const profilesById = new Map(profiles.map((item) => [item.id, item]));
  return users.filter((account) => account.role === "doctor" && profilesById.has(account.id)).map((account) => {
    const profile = profilesById.get(account.id);
    return {
      id: account.id, account, profile, membership: account,
      active: account.status === "active" && profile.active !== false,
      eligible: eligibleDoctor(hospitalId, account, profile),
    };
  });
}

export function safeDate(value) {
  if (typeof value !== "string" && !(value instanceof Date)) return null;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) ? date.toISOString() : null;
}

function ascendingDate(a, b) {
  return (safeDate(a.createdAt) ?? "9999").localeCompare(safeDate(b.createdAt) ?? "9999")
    || a.id.localeCompare(b.id);
}

/** Internal raw data only. Callers must project roster/analytics at the HTTP boundary. */
export async function loadHospitalPopulation(hospitalId) {
  const [doctors, enrollments, care] = await Promise.all([
    loadHospitalDoctors(hospitalId),
    scopedRows(ENROLLMENTS, "hospitalId", hospitalId),
    scopedRows(CARE, "hospitalId", hospitalId),
  ]);
  const eligibleDoctors = new Set(doctors.filter(({ eligible }) => eligible).map(({ id }) => id));
  const relationships = new Map();
  const scoped = [
    ...enrollments.filter(isEnrollment).map((row) => ({ ...row, collection: ENROLLMENTS })),
    ...care.filter((row) => isAttributedCare(row) && eligibleDoctors.has(row.doctorId))
      .map((row) => ({ ...row, collection: CARE })),
  ];
  for (const row of scoped) {
    if (typeof row.patientId !== "string" || !row.patientId) continue;
    if (!relationships.has(row.patientId)) relationships.set(row.patientId, []);
    relationships.get(row.patientId).push(row);
  }

  const ids = [...relationships.keys()];
  const [users, profiles] = await Promise.all([exactDocs("users", ids), exactDocs("patients", ids)]);
  const patients = [];
  for (const [patientId, rows] of relationships) {
    const user = users.get(patientId);
    if (user?.role !== "patient" || user.status !== "active") continue;
    const sorted = rows.sort(ascendingDate);
    const canonical = sorted.find((row) => row.collection === ENROLLMENTS) ?? sorted[0];
    const visit = sorted.map((row) => safeDate(row.lastVisitAt)).filter(Boolean).sort().at(-1) ?? null;
    patients.push({
      patientId, user, patient: profiles.get(patientId) ?? null, rosterRow: canonical,
      doctorId: eligibleDoctors.has(canonical.doctorId) ? canonical.doctorId : null,
      status: canonical.collection === ENROLLMENTS ? "enrolled" : "in_care",
      eligibleAt: safeDate(sorted[0].createdAt), lastVisitAt: visit, relationships: sorted,
    });
  }
  return { doctors, patients };
}
