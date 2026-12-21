import { getStore } from "../store/index.js";
import { HOSPITAL_RECORDS_POLICY } from "../schemas/consent.schema.js";
import { effectiveOrganizationStatus, organizationType } from "./organization-policy.service.js";
import { chartText, explicitlyPublished, recordedValues } from "../utils/recorded-dashboard-data.js";
import { httpError } from "../utils/http-error.js";
import { consentInternals } from "./consent.service.js";
import { safeConsentId } from "./consent-recipient.service.js";
import { CARE, ENROLLMENTS, eligibleDoctor, isAttributedCare, isEnrollment } from "./hospital-population.service.js";

const eq = (field, value) => ({ field, op: "==", value });
const active = eq("state", "active");
const chunks = (rows, size) => Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, (i + 1) * size));
const recordTypes = new Set(["lab", "imaging", "vital", "vitals", "note", "visit"]);
export const hospitalReadable = row => explicitlyPublished(row) && recordTypes.has(row.type);

// No raw upload, processing metadata, prescription or review draft is part of a
// hospital grant. Expose only the published clinical result, not the source file.
export function hospitalRecordView(row) {
  const keys = ["id", "patientId", "institutionId", "type", "observedAt", "createdAt", "status", "lifecycle", "reviewed"];
  return { ...Object.fromEntries(keys.filter(key => Object.hasOwn(row, key)).map(key => [key, row[key]])),
    title: chartText(row.title), summary: chartText(row.summary, 800), data: { values: recordedValues(row) } };
}

async function pages(collection, where) {
  const rows = [];
  let cursor;
  do {
    const page = await getStore().query(collection, { where, limit: 100, startAfter: cursor });
    rows.push(...page.items);
    if (page.nextCursor && page.nextCursor === cursor) throw httpError(503, "Clinical access temporarily unavailable");
    cursor = page.nextCursor;
  } while (cursor);
  return rows;
}

function currentAssignment(row, collection, patient, doctor, hospital, now) {
  return (collection === ENROLLMENTS ? isEnrollment(row) : isAttributedCare(row))
    && row.patientId === patient && row.doctorId === doctor && row.hospitalId === hospital
    && !row.endedAt && row.createdAt && new Date(row.createdAt) <= now;
}
function currentGrant(row, patient, hospital, now) {
  return row?.patientId === patient && row.granteeType === "institution" && row.granteeId === hospital
    && row.accessPolicy === HOSPITAL_RECORDS_POLICY && row.granteeKind === "hospital"
    && row.scope?.length === 1 && row.scope[0] === "records" && row.expiresAt && consentInternals.isActive(row, now);
}

// Don't combine snapshots in which the assignment and consent were never valid
// at the same time. Candidate discovery is not authorization; re-read every
// authority together, including the actual organization and both accounts.
async function confirm(patient, doctor, hospital, relations, grants) {
  const store = getStore();
  const found = new Map();
  for (const group of chunks(grants, 40)) {
    for (const assignments of chunks(relations, 40)) {
      const refs = [["users", doctor], ["doctors", doctor], ["institutions", hospital], ["users", patient],
        ...assignments, ...group.map(row => ["consents", row.id])];
      const [account, profile, organization, owner, ...rest] = await store.patchTogether(refs, () => refs.map(() => null));
      if (!eligibleDoctor(hospital, account, profile) || profile.disabled === true || owner?.role !== "patient"
          || owner.status !== "active" || organizationType(organization) !== "hospital" || organization.verified !== true
          || organization.active !== true || effectiveOrganizationStatus(organization, "hospital") !== "active") return [];
      const now = new Date();
      if (!assignments.some(([collection], i) => currentAssignment(rest[i], collection, patient, doctor, hospital, now))) continue;
      for (const row of rest.slice(assignments.length)) if (currentGrant(row, patient, hospital, now)) found.set(row.id, row);
      break;
    }
  }
  return [...found.values()];
}

// An organization grant never makes the staff roster a clinical access list.
// Intersect the clinician's current, exact treatment assignments with explicit
// new-policy records grants. Historical hospital grants were NOT chart grants.
export async function hospitalRecordGrants(req, patientId) {
  const affiliation = req.affiliation;
  const hospital = affiliation?.institutionId;
  const doctor = req.user?.uid;
  if (req.user?.role !== "doctor" || affiliation?.type !== "hospital" || !hospital
      || !affiliation.active || !affiliation.verified || req.doctorProfile?.disabled === true
      || !eligibleDoctor(hospital, req.userRecord, req.doctorProfile)) return [];
  const where = [eq("doctorId", doctor), eq("hospitalId", hospital), active, ...(patientId ? [eq("patientId", patientId)] : [])];
  const [enrollments, care] = await Promise.all([pages(ENROLLMENTS, where), pages(CARE, where)]);
  const now = new Date();
  const assignments = new Map();
  for (const [collection, rows] of [[ENROLLMENTS, enrollments], [CARE, care]]) {
    for (const row of rows) {
      const patient = row.patientId;
      if (!safeConsentId(patient) || !currentAssignment(row, collection, patient, doctor, hospital, now)) continue;
      if (!assignments.has(patient)) assignments.set(patient, []);
      assignments.get(patient).push([collection, row.id]);
    }
  }
  const result = [];
  for (const ids of chunks([...assignments.keys()], 10)) {
    const grants = await pages("consents", [eq("granteeType", "institution"), eq("granteeId", hospital),
      eq("status", "active"), ids.length === 1 ? eq("patientId", ids[0]) : { field: "patientId", op: "in", value: ids }]);
    for (const patient of ids) {
      const candidates = grants.filter(row => currentGrant(row, patient, hospital, now));
      if (candidates.length) result.push(...await confirm(patient, doctor, hospital, assignments.get(patient), candidates));
    }
  }
  return result;
}
