import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";
import { ASSIGNMENT_STATE, ORDER_STATUSES, canChangePharmacy } from "../constants/pharmacy-order.js";
import { PRESCRIPTION_STATUS } from "../schemas/prescription.schema.js";
import { consentInternals, findActiveConsent } from "./consent.service.js";
import { effectiveOrganizationStatus, organizationType } from "./organization-policy.service.js";
import { isApprovedPharmacy } from "./pharmacy.service.js";
import { CARE, isAttributedCare } from "./hospital-population.service.js";

export const eq = (field, value) => ({ field, op: "==", value });
export const safeChatId = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{1,160}$/.test(value);
const denied = () => httpError(403, "Conversation no longer available");

export const activeAccount = (user, role) => user?.role === role && user.status === "active";
export const openPharmacy = isApprovedPharmacy;
const activeGrant = (grant, patientId, doctorId) => grant?.patientId === patientId
  && grant.granteeType === "doctor" && grant.granteeId === doctorId
  && grant.scope?.includes("records") && consentInternals.isActive(grant);

function provenHospitalCare(care, c, institutionId) {
  return isAttributedCare(care) && care.hospitalId === institutionId && care.patientId === c.patientId
    && care.doctorId === c.otherUserId && !care.endedAt && care.createdAt
    && new Date(care.createdAt).getTime() <= Date.now();
}

async function doctorScope(c, store, attributeHospitalCare) {
  const [profile, grant] = await Promise.all([
    store.get("doctors", c.otherUserId), findActiveConsent(c.patientId, "doctor", c.otherUserId, "records"),
  ]);
  if (!grant || profile?.verified !== true) throw denied();
  const institutionId = profile.institutionId ?? null;
  // Optional measurement only: an ordinary clinical chat remains available
  // even when no explicit hospital-attributed care row can be proven.
  const care = attributeHospitalCare && institutionId ? await store.query(CARE, { where: [
    eq("hospitalId", institutionId), eq("patientId", c.patientId), eq("doctorId", c.otherUserId),
    eq("state", "active"), eq("hospitalAttributed", true),
  ], limit:10 }).then(({ items }) => items.find((item) => provenHospitalCare(item, c, institutionId)))
    .catch(() => null) : null;
  return {
    refs: [["users", c.patientId], ["users", c.otherUserId], ["doctors", c.otherUserId], ["consents", grant.id],
      ...(institutionId ? [["institutions", institutionId]] : []), ...(care ? [[CARE, care.id]] : [])],
    verify(thread, [patient, doctor, currentProfile, result, institution, currentCare]) {
      if (!activeAccount(patient, "patient") || !activeAccount(doctor, "doctor")
          || currentProfile?.verified !== true || currentProfile.active === false
          || currentProfile.disabled === true || (currentProfile.institutionId ?? null) !== institutionId
          || (doctor.institutionId && doctor.institutionId !== institutionId)
          || (institutionId && effectiveOrganizationStatus(institution, organizationType(institution)) !== "active")
          || !activeGrant(result, c.patientId, c.otherUserId)) throw denied();
      // The exact care row is rechecked in the same transaction as the write.
      const hospitalId = doctor.institutionId === institutionId && organizationType(institution) === "hospital"
        && provenHospitalCare(currentCare, c, institutionId) ? institutionId : null;
      return { patient, doctor, writable: true, hospitalId };
    },
  };
}

function pharmacyScope(c, user, conversationId) {
  if (!safeChatId(c.orderId) || !safeChatId(c.assignmentId) || !safeChatId(c.pharmacyId)) throw denied();
  return {
    refs: [["users", c.patientId], ["prescriptions", c.orderId], ["pharmacies", c.pharmacyId],
      ["pharmacyAssignments", c.assignmentId], ...(user.role === "pharmacy" ? [["users", user.uid]] : [])],
    verify(thread, [patient, order, pharmacy, assignment, staff]) {
      if (!activeAccount(patient, "patient") || !openPharmacy(pharmacy)
          || (user.role === "pharmacy" && (!activeAccount(staff, "pharmacy")
            || !pharmacy.institutionId || staff.institutionId !== pharmacy.institutionId))
          || order?.status !== PRESCRIPTION_STATUS.CONFIRMED || order.patientId !== c.patientId || order.pharmacyId !== c.pharmacyId
          || order.currentAssignmentId !== c.assignmentId || order.conversationId !== conversationId
          || assignment?.state !== ASSIGNMENT_STATE.CURRENT || assignment.orderId !== c.orderId
          || assignment.patientId !== c.patientId || assignment.pharmacyId !== c.pharmacyId
          || assignment.conversationId !== conversationId || assignment.orderStatus !== order.orderStatus
          || !ORDER_STATUSES.includes(order.orderStatus) || thread.closedAt) throw denied();
      return { patient, order, pharmacy, writable: canChangePharmacy(order.orderStatus) };
    },
  };
}

function sameScope(current, original) {
  return current && ["role", "patientId", "otherUserId", "pharmacyId", "orderId", "assignmentId"]
    .every((key) => current[key] === original[key]);
}

export async function authorizedThread(c, user, { allowHidden = false, id = c?.id, attributeHospitalCare = false } = {}) {
  if (!c || (!allowHidden && c.hiddenFor?.includes(user.uid))) throw httpError(404, "Conversation not found");
  const patient = user.role === "patient" && user.uid === c.patientId;
  const doctor = user.role === "doctor" && user.uid === c.otherUserId;
  let scope;
  const store = getStore();
  if (c.role === "doctor" && (patient || doctor)) scope = await doctorScope(c, store, attributeHospitalCare);
  if (c.role === "pharmacy" && (patient || user.role === "pharmacy")) scope = pharmacyScope(c, user, id);
  if (!scope) throw denied();

  const check = (thread, documents) => {
    if (!sameScope(thread, c)) throw denied();
    if (!allowHidden && thread.hiddenFor?.includes(user.uid)) throw httpError(404, "Conversation not found");
    return scope.verify(thread, documents);
  };

  return {
    refs: scope.refs, check,
    async read() {
      const refs = [["conversations", id], ...scope.refs];
      const [current, ...docs] = await store.patchTogether(refs, () => refs.map(() => null));
      return { thread: current, ...check(current, docs) };
    },
  };
}
