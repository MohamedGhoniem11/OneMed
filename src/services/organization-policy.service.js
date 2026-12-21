import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";

export const ORGANIZATION_TYPES = Object.freeze(["hospital", "lab", "pharmacy"]);
export const ORGANIZATION_STATUSES = Object.freeze(["pending", "active", "suspended", "removed_soft"]);

const roleFor = { hospital: "hospital_admin", lab: "lab_staff", pharmacy: "pharmacy" };
const allowedFor = { hospital_admin: ["hospital"], lab_staff: ["lab"], pharmacy: ["pharmacy"], doctor: ["hospital", "clinic"] };
const eq = (field, value) => ({ field, op: "==", value });

export const eligibleOrganizationRole = (type) => roleFor[type] || null;
export const legacyInstitutionType = (type) => type === "lab" ? "laboratory" : type;

export function organizationDocument(type, id) {
  if (!ORGANIZATION_TYPES.includes(type)) throw httpError(400, "Invalid organization type");
  if (typeof id !== "string" || !/^[^/\s]{1,160}$/.test(id)) throw httpError(400, "Invalid organization reference");
  return [type === "pharmacy" ? "pharmacies" : "institutions", id];
}

export function organizationType(row, collection = "institutions") {
  if (!row) return null;
  const shape = collection === "pharmacies" ? "pharmacy" : row.type === "laboratory" ? "lab" : row.type;
  if (row.organizationType !== undefined && row.organizationType !== shape) return null;
  return shape || null;
}

export function effectiveOrganizationStatus(row, type) {
  if (!row || (row.organizationType !== undefined && row.organizationType !== type)) return null;
  if (row.organizationStatus !== undefined) {
    return ORGANIZATION_STATUSES.includes(row.organizationStatus) ? row.organizationStatus : null;
  }
  if (type === "pharmacy") {
    if (row.status === "approved" && row.active === true) return "active";
    return row.status === "pending" ? "pending" : "suspended";
  }
  return row.active === true ? "active" : row.status === "pending" ? "pending" : "suspended";
}

export async function loadOrganization(institutionId, role) {
  if (!allowedFor[role] || typeof institutionId !== "string" || !institutionId) return null;
  const store = getStore();
  const collection = role === "pharmacy" ? "pharmacies" : "institutions";
  let row;
  if (role === "pharmacy") {
    const { items } = await store.query(collection, { where: [eq("institutionId", institutionId)], limit: 2 });
    if (items.length !== 1) return null;
    [row] = items;
  } else {
    row = await store.get(collection, institutionId);
  }
  const type = organizationType(row, collection);
  if (!allowedFor[role].includes(type)) return null;
  return { row, type, id: row.id, ref: [collection, row.id], active: effectiveOrganizationStatus(row, type) === "active" };
}

function requireNewerSession(session, cutoffs) {
  if (session && cutoffs.some(value => value && !(new Date(session.createdAt).getTime() > new Date(value).getTime()))) {
    throw httpError(401, "Organization access changed; sign in again");
  }
}

export async function effectiveAffiliationFor(user, { doctor, session, allowUnaffiliated = false } = {}) {
  requireNewerSession(session, [user?.sessionInvalidBefore, user?.affiliationChangedAt]);
  const role = user?.role;
  if (!allowedFor[role]) return null; // Patients retain their own data after an organization is suspended.
  if (role === "doctor" && doctor === undefined) doctor = await getStore().get("doctors", user.id);
  if (doctor?.active === false || doctor?.disabled === true) throw httpError(403, "Account is inactive");
  if (doctor?.institutionId && user.institutionId && doctor.institutionId !== user.institutionId) {
    throw httpError(403, "Institution affiliation is inconsistent");
  }
  const institutionId = doctor?.institutionId || user.institutionId;
  if (!institutionId) {
    if (role === "doctor" || allowUnaffiliated) return null;
    throw httpError(403, "Institution is inactive");
  }
  const org = await loadOrganization(institutionId, role);
  if (!org?.active) throw httpError(403, "Institution is inactive");
  if (role === "hospital_admin" && org.row.organizationStatus !== undefined && user.organizationAdmin !== true) {
    throw httpError(403, "Institution affiliation is inconsistent");
  }
  requireNewerSession(session, [org.row.sessionInvalidBefore]);
  return { institutionId, kind: role, type: legacyInstitutionType(org.type), active: true, verified: org.row.verified === true };
}
