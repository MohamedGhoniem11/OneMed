/** Clinical access is distinct from operational and platform administration. */
import { allowedPatientsFor, hasActiveConsent } from "../services/consent.service.js";
import { getStore } from "../store/index.js";
import { hospitalRecordGrants } from "../services/hospital-consent.service.js";
import { httpError } from "../utils/http-error.js";
import { effectiveAffiliationFor } from "../services/organization-policy.service.js";

function requireClinicalDoctor(req) {
  if (req.userRecord?.status !== "active" || req.doctorProfile?.verified !== true || req.doctorProfile.active === false
      || req.doctorProfile.disabled === true
      || (req.affiliation?.institutionId && req.affiliation.active !== true)) {
    throw httpError(403, "An active, verified doctor profile is required");
  }
}

export function requireLabInstitution(req) {
  const membership = req.affiliation;
  if (req.user?.role !== "lab_staff" || !membership?.institutionId
      || membership.active !== true || membership.type !== "laboratory") {
    throw httpError(403, "An active laboratory affiliation is required");
  }
  return membership.institutionId;
}

/** Only explicitly laboratory-scoped routes may use institutional consent. */
function clinicalGrantee(req, allowLab) {
  if (req.user?.role === "doctor") {
    requireClinicalDoctor(req);
    return ["doctor", req.user.uid];
  }
  if (allowLab && req.user?.role === "lab_staff") {
    return ["institution", requireLabInstitution(req)];
  }
  throw httpError(403, "Patient record is not available to you");
}

// Legacy lab grants retain their original exact-lab behavior. New grants are
// additionally tied to a verified laboratory, never a reclassified hospital.
const applicable = req => grant => grant.granteeType !== "institution" || (grant.granteeKind == null
  || (grant.granteeKind === "laboratory" && req.affiliation?.verified === true));

export async function authorizedPatientGroups(req, { allowLab = false, allowHospital = false } = {}) {
  if (req.user?.role === "patient") return { direct: new Set([req.user.uid]), hospital: new Set() };
  const [type, id] = clinicalGrantee(req, allowLab);
  const [direct, grants] = await Promise.all([
    allowedPatientsFor(type, id, "records", new Date(), applicable(req)),
    allowHospital ? hospitalRecordGrants(req) : [],
  ]);
  return { direct, hospital: new Set(grants.map(row => row.patientId)) };
}

export async function authorizedPatientIds(req, options) {
  const { direct, hospital } = await authorizedPatientGroups(req, options);
  return new Set([...direct, ...hospital]);
}

// Hospital consent is explicitly opted into by published record readers only,
// never by a mutation, prescription provider, assistant or emergency capability.
export async function patientAccessKind(req, patientId, { scope = "records", allowLab = false, allowHospital = false } = {}) {
  if (!patientId) throw httpError(400, "patientId is required");
  if (req.user?.role === "patient" && req.user.uid === patientId) return "self";
  const [granteeType, granteeId] = clinicalGrantee(req, allowLab && scope === "records");
  if (await hasActiveConsent(patientId, granteeType, granteeId, scope, new Date(), applicable(req))) return granteeType;
  if (allowHospital && scope === "records" && (await hospitalRecordGrants(req, patientId)).length) return "hospital";
  throw httpError(403, "Patient record is not available to you");
}

export async function canReadPatient(req, patientId, options) {
  await patientAccessKind(req, patientId, options);
  return true;
}

/** Use only after the containing chart/clinical route has been authorized. */
export async function mayIncludePrescriptions(req, patientId) {
  if (req.user?.role === "patient") return req.user.uid === patientId;
  return req.user?.role === "doctor" && await hasActiveConsent(patientId, "doctor", req.user.uid, "prescriptions");
}

export function requirePatientAccess(scope, { allowLab = false, fromBody = false } = {}) {
  return async (req, _res, next) => {
    try {
      const patientId = fromBody ? req.body?.patientId : (req.params.patientId || req.params.id);
      if (typeof patientId !== "string" || !patientId.trim()) throw httpError(400, "patientId is required");
      await canReadPatient(req, patientId, { scope, allowLab });
      req.patientId = patientId;
      next();
    } catch (error) {
      next(error);
    }
  };
}

/** Resolve affiliation from current server-owned account and doctor records. */
export async function loadAffiliation(req) {
  if (!req.user?.uid) return;
  const store = getStore();
  const [user, doctor] = await Promise.all([
    store.get("users", req.user.uid),
    req.user.role === "doctor" ? store.get("doctors", req.user.uid) : null,
  ]);
  if (!user || user.role !== req.user.role) throw httpError(401, "Account or session is no longer current");
  req.userRecord = user;
  req.doctorProfile = doctor;
  if (["inactive", "disabled", "pending_verification"].includes(user?.status)) {
    throw httpError(403, "Account is inactive");
  }
  const affiliation = await effectiveAffiliationFor(user, { doctor, session: req.session, allowUnaffiliated: true });
  req.affiliation = affiliation || null;
  if (affiliation) req.user.institutionId = affiliation.institutionId;
  else delete req.user.institutionId;
}