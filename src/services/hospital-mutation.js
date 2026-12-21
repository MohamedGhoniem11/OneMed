import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";
import { HOSPITALS, requireHospitalManager } from "./hospital-population.service.js";

export const requireAvailable = (row, message) => {
  if (!row) throw httpError(404, message);
  return row;
};

export function requireFlag(hospital, flag) {
  if (hospital.permissionFlags?.[flag] !== true) throw httpError(403, "This hospital capability is not enabled");
}

export function requireCapacity(hospital, limit, occupied) {
  const cap = hospital.limits?.[limit];
  if (Number.isSafeInteger(cap) && cap >= 0 && occupied >= cap) {
    throw httpError(409, "The hospital's capacity limit has been reached");
  }
}

export function managerFor(hospital, user) {
  return user?.role === "hospital_admin" && user.institutionId === hospital.id
    && (hospital.organizationStatus === undefined || user.organizationAdmin === true);
}

/** Current trusted membership and tenant revision are checked in every write. */
export async function hospitalMutation(context, refs, compute, { flag } = {}) {
  const bindings = Object.entries({
    hospital: [HOSPITALS, context.hospitalId],
    actor: ["users", context.membership.id],
    ...refs,
  });
  const revision = context.institution.adminRevision ?? 0;
  const records = await getStore().patchTogether(bindings.map(([, ref]) => ref), (...docs) => {
    const current = Object.fromEntries(bindings.map(([key], i) => [key, docs[i]]));
    requireHospitalManager(current.hospital, current.actor);
    if ((current.hospital.adminRevision ?? 0) !== revision) {
      throw httpError(409, "The hospital changed. Refresh and try again");
    }
    if (flag) requireFlag(current.hospital, flag);
    const patches = compute(current);
    return bindings.map(([key]) => key === "hospital"
      ? { ...patches.hospital, adminRevision: revision + 1 }
      : patches[key]);
  });
  return Object.fromEntries(bindings.map(([key], i) => [key, records[i]]));
}
