import { randomUUID } from "node:crypto";
import { httpError } from "../utils/http-error.js";
import { getStore } from "../store/index.js";
import { revokeUserSessions } from "./session.service.js";
import {
  CARE, ENROLLMENTS, eligibleDoctor, isAttributedCare, isEnrollment,
  loadHospitalPopulation, scopedRows, safeDate,
} from "./hospital-population.service.js";
import { hospitalMutation, requireAvailable, requireCapacity, requireFlag } from "./hospital-mutation.js";
import { rosterId } from "./hospital-projections.js";

const MAX_ROWS_PER_CHANGE = 220;

export async function pendingHospitalInvites(hospitalId) {
  const now = Date.now();
  return (await scopedRows("accountInvites", "organizationId", hospitalId))
    .filter((row) => row.pointer && (
      row.state === "pending" && new Date(row.expiresAt).valueOf() > now
      || row.state === "claimed" && new Date(row.claimedUntil).valueOf() > now
    ));
}

function ownedDoctor(hospitalId, user, profile) {
  requireAvailable(user?.role === "doctor" && user.institutionId === hospitalId
    && profile?.institutionId === hospitalId, "Doctor not found");
}

function replacement(hospitalId, doctor, profile) {
  ownedDoctor(hospitalId, doctor, profile);
  if (!eligibleDoctor(hospitalId, doctor, profile)) {
    throw httpError(409, "Select an active hospital doctor with verified credentials");
  }
}

function planRelations(refs, enrollments, care, replacementId) {
  const rows = [...enrollments.map((row) => [ENROLLMENTS, row]), ...care.map((row) => [CARE, row])];
  // A care transfer retains the original row and also writes the new scope row.
  if (rows.length > MAX_ROWS_PER_CHANGE) throw httpError(409, "Resolve patient assignments individually before deactivation");
  rows.forEach(([collection, row], idx) => {
    refs["relation" + idx] = [collection, row.id];
    if (collection === CARE && replacementId) refs["successor" + idx] = [CARE, randomUUID()];
  });
  return rows;
}

function relationChanges(rows, current, hospitalId, doctorId, now) {
  const patches = {};
  rows.forEach(([collection, prior], idx) => {
    const key = "relation" + idx;
    const row = current[key];
    if (row?.hospitalId !== hospitalId || row.patientId !== prior.patientId || row.doctorId !== prior.doctorId
        || !(collection === CARE ? isAttributedCare(row) : isEnrollment(row))) {
      throw httpError(409, "A patient assignment changed. Refresh and try again");
    }
    if (row.doctorId === doctorId) return;
    if (collection === ENROLLMENTS) {
      patches[key] = { doctorId, updatedAt: now };
    } else {
      const successor = "successor" + idx;
      if (doctorId && current[successor]) throw httpError(409, "A successor assignment already exists");
      patches[key] = { state: "ended", endedAt: now, updatedAt: now, disposition: doctorId ? "reassigned" : "unassigned" };
      if (doctorId) {
        patches[successor] = {
          hospitalId, patientId: row.patientId, doctorId, state: "active", hospitalAttributed: true,
          createdAt: now, updatedAt: now, priorRelationshipId: row.id,
          ...(safeDate(row.lastVisitAt) ? { lastVisitAt: new Date(row.lastVisitAt) } : {}),
        };
      }
    }
  });
  return patches;
}

function addReplacement(refs, doctorId) {
  if (doctorId) {
    refs.newUser = ["users", doctorId];
    refs.newDoctor = ["doctors", doctorId];
  }
}

export async function assignRoster(context, reference, doctorId) {
  const { hospitalId } = context;
  const { patients } = await loadHospitalPopulation(hospitalId);
  const row = requireAvailable(patients.find((item) => rosterId(hospitalId, item.patientId) === reference), "Roster entry not found");
  if (doctorId === null && row.status !== "enrolled") {
    throw httpError(409, "An active care relationship requires a replacement doctor");
  }
  const refs = { patient: ["users", row.patientId] };
  addReplacement(refs, doctorId);
  const rows = planRelations(refs, row.relationships.filter((item) => item.collection === ENROLLMENTS),
    row.relationships.filter((item) => item.collection === CARE), doctorId);
  await hospitalMutation(context, refs, (current) => {
    if (current.patient?.role !== "patient" || current.patient.status !== "active") {
      throw httpError(404, "Roster entry not found");
    }
    if (doctorId) replacement(hospitalId, current.newUser, current.newDoctor);
    return relationChanges(rows, current, hospitalId, doctorId, new Date());
  });
  return { assigned: Boolean(doctorId) };
}

export async function deactivateDoctor(context, doctorId, disposition, nextDoctorId) {
  const { hospitalId } = context;
  const store = getStore();
  const [user, profile, allEnrollments, allCare] = await Promise.all([
    store.get("users", doctorId), store.get("doctors", doctorId),
    scopedRows(ENROLLMENTS, "hospitalId", hospitalId), scopedRows(CARE, "hospitalId", hospitalId),
  ]);
  ownedDoctor(hospitalId, user, profile);
  if (user.status !== "active" && user.hospitalDeactivatedBy === hospitalId && user.sessionRevocationPending === true) {
    return finishRevocation(hospitalId, doctorId);
  }
  if (user.status !== "active") throw httpError(409, "Doctor is not active");
  if (doctorId === nextDoctorId) throw httpError(400, "Select a different doctor");
  const enrollments = allEnrollments.filter((row) => isEnrollment(row) && row.doctorId === doctorId);
  const care = allCare.filter((row) => isAttributedCare(row) && row.doctorId === doctorId);
  const independentlyEnrolled = new Set(allEnrollments.filter(isEnrollment).map((row) => row.patientId));
  if (disposition === "unassigned" && care.some((row) => !independentlyEnrolled.has(row.patientId))) {
    throw httpError(409, "Patients whose only active relationship is with this doctor require a replacement");
  }
  const refs = { user: ["users", doctorId], doctor: ["doctors", doctorId] };
  addReplacement(refs, nextDoctorId);
  const rows = planRelations(refs, enrollments, care, nextDoctorId);
  await hospitalMutation(context, refs, (current) => {
    ownedDoctor(hospitalId, current.user, current.doctor);
    if (current.user.status !== "active") throw httpError(409, "Doctor is not active");
    if (nextDoctorId) replacement(hospitalId, current.newUser, current.newDoctor);
    const now = new Date();
    return {
      ...relationChanges(rows, current, hospitalId, nextDoctorId, now),
      user: inactiveAccount(hospitalId, now),
      doctor: { active: false, updatedAt: now },
    };
  });
  return finishRevocation(hospitalId, doctorId);
}

export const inactiveAccount = (hospitalId, now) => ({
  status: "inactive", hospitalDeactivatedBy: hospitalId, sessionInvalidBefore: now,
  sessionRevocationPending: true, updatedAt: now,
});

export async function finishRevocation(hospitalId, uid) {
  const store = getStore();
  const target = await store.get("users", uid);
  if (target?.hospitalDeactivatedBy !== hospitalId || target.status !== "inactive") {
    throw httpError(409, "Account state changed. Refresh and try again");
  }
  const cutoff = target.sessionInvalidBefore;
  const sessionsRevoked = await revokeUserSessions(uid, "hospital_deactivation", { before: cutoff });
  await store.patchTogether([["users", uid]], (user) => [
    user?.hospitalDeactivatedBy === hospitalId && user.status === "inactive" && user.sessionRevocationPending === true
      && user.sessionInvalidBefore === cutoff ? { sessionRevocationPending: false } : null,
  ]);
  return { status: "inactive", sessionsRevoked };
}
export async function reactivateDoctor(context, doctorId) {
  const { hospitalId, institution } = context;
  requireFlag(institution, "inviteDoctors");
  const [members, pending] = await Promise.all([
    scopedRows("users", "institutionId", hospitalId), pendingHospitalInvites(hospitalId),
  ]);
  const occupied = members.filter((row) => row.role === "doctor" && (row.status === "active" || row.status == null)).length
    + pending.filter((row) => row.role === "doctor").length;
  await hospitalMutation(context, { user: ["users", doctorId], doctor: ["doctors", doctorId] }, (current) => {
    ownedDoctor(hospitalId, current.user, current.doctor);
    if (current.user.status !== "inactive" || current.user.hospitalDeactivatedBy !== hospitalId
        || current.user.sessionRevocationPending !== false) {
      throw httpError(409, "Doctor cannot be reactivated here");
    }
    requireCapacity(current.hospital, "maxDoctors", occupied);
    const now = new Date();
    return {
      user: { status: "active", hospitalDeactivatedBy: null, updatedAt: now },
      doctor: { active: true, updatedAt: now },
    };
  }, { flag: "inviteDoctors" });
  return { status: "active" };
}
