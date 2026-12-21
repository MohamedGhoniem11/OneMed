import { randomUUID } from "node:crypto";
import { httpError } from "../utils/http-error.js";
import { getStore } from "../store/index.js";
import { DEPARTMENTS, loadHospitalPopulation, scopedRows, safeDate } from "./hospital-population.service.js";
import { hospitalMutation, managerFor, requireAvailable, requireCapacity } from "./hospital-mutation.js";
import { pendingHospitalInvites, finishRevocation, inactiveAccount } from "./hospital-assignment.service.js";
import { normalized, projectDoctor, projectPage, projectRoster } from "./hospital-projections.js";

const byId = (left, right) => left.id.localeCompare(right.id);
const nonempty = (row, field) => typeof row[field] === "string" && row[field].trim() ? row[field] : null;

export function visibleHospital(row) {
  const fields = ["name", "nameAr", "city", "address", "phone", "email", "website"];
  const visible = Object.fromEntries(fields.map((field) => [field, nonempty(row, field)]));
  visible.name = nonempty(row, "nameEn") ?? visible.name;
  if (Object.hasOwn(row, "contactPhone")) visible.phone = nonempty(row, "contactPhone");
  if (Object.hasOwn(row, "contactEmail")) visible.email = nonempty(row, "contactEmail");
  return { id: row.id, ...visible, permissionFlags: row.permissionFlags ?? {}, limits: row.limits ?? {} };
}

export async function editHospital(context, patch) {
  const { phone, email, ...ordinary } = patch;
  const contacts = {
    ...(phone !== undefined ? { contactPhone: phone } : {}),
    ...(email !== undefined ? { contactEmail: email } : {}),
  };
  const english = ordinary.name === undefined ? {} : { nameEn: ordinary.name };
  const result = await hospitalMutation(context, {}, () => ({ hospital: { ...ordinary, ...english, ...contacts, updatedAt: new Date() } }));
  return visibleHospital(result.hospital);
}

export async function doctors(context, query) {
  const state = await loadHospitalPopulation(context.hospitalId);
  const items = state.doctors.map((row) => projectDoctor(row, state.patients)).filter((row) =>
    (!query.status || row.status === query.status) && (!query.departmentId || row.departmentId === query.departmentId)
    && (!query.specialty || normalized(row.specialty) === normalized(query.specialty))
    && (!query.q || [row.name, row.email, row.specialty].some((field) => normalized(field).includes(normalized(query.q))))
  ).sort(byId);
  const page = projectPage(items, query, (row) => row.id, context.hospitalId + ":doctors");
  return { doctors: page.items, nextCursor: page.nextCursor };
}

export async function patients(context, query) {
  const state = await loadHospitalPopulation(context.hospitalId);
  const doctorsById = new Map(state.doctors.map((row) => [row.id, row]));
  const items = state.patients.map((row) => projectRoster(row, doctorsById.get(row.doctorId), context.hospitalId))
    .filter((row) => (!query.status || row.status === query.status)
      && (!query.doctorId || (row.doctor?.id ?? "unassigned") === query.doctorId)
      && (!query.ageBand || (row.ageBand ?? "unknown") === query.ageBand)
      && (!query.q || normalized(row.name).includes(normalized(query.q))))
    .sort((a, b) => a.rosterId.localeCompare(b.rosterId));
  const page = projectPage(items, query, (row) => row.rosterId, context.hospitalId + ":patients");
  return { patients: page.items, nextCursor: page.nextCursor };
}

export function ownDepartment(row, hospitalId) {
  return requireAvailable(row?.hospitalId === hospitalId && row.active === true, "Department not found");
}

export async function editDoctor(context, id, patch) {
  const refs = { user: ["users", id], doctor: ["doctors", id] };
  if (patch.departmentId) refs.department = [DEPARTMENTS, patch.departmentId];
  const result = await hospitalMutation(context, refs, ({ user, doctor, department }) => {
    requireAvailable(user?.role === "doctor" && user.institutionId === context.hospitalId
      && doctor?.institutionId === context.hospitalId, "Doctor not found");
    if (patch.departmentId) ownDepartment(department, context.hospitalId);
    return { doctor: { ...patch, updatedAt: new Date() } };
  });
  return {
    id: result.doctor.id, departmentId: result.doctor.departmentId ?? null,
    specialty: result.doctor.specialty ?? null,
  };
}

function visibleDepartment(row) {
  return { id: row.id, name: row.name, nameAr: row.nameAr ?? null };
}

export async function departments(context, query) {
  const list = (await scopedRows(DEPARTMENTS, "hospitalId", context.hospitalId))
    .filter((row) => row.active === true).map(visibleDepartment).sort(byId);
  const page = projectPage(list, query, (row) => row.id, context.hospitalId + ":departments");
  return { departments: page.items, nextCursor: page.nextCursor };
}

export async function departmentChange(context, id, patch, { remove = false } = {}) {
  const { hospitalId } = context;
  const [departments, attached, pending] = await Promise.all([
    scopedRows(DEPARTMENTS, "hospitalId", hospitalId),
    remove ? scopedRows("doctors", "institutionId", hospitalId) : [],
    remove ? pendingHospitalInvites(hospitalId) : [],
  ]);
  const create = id == null;
  const ref = id ?? randomUUID();
  const now = new Date();
  const updated = await hospitalMutation(context, { department: [DEPARTMENTS, ref] }, (current) => {
    const active = departments.filter((row) => row.active === true);
    if (!create) ownDepartment(current.department, hospitalId);
    if (create) {
      if (current.department) throw httpError(409, "Department already exists");
      requireCapacity(current.hospital, "maxDepartments", active.length);
    }
    if (remove && (attached.some((row) => row.departmentId === id) || pending.some((row) => row.profile?.departmentId === id))) {
      throw httpError(409, "Move clinicians and resolve pending invitations before removing this department");
    }
    const name = patch.name ?? current.department?.name;
    if (!remove && active.some((row) => row.id !== id && normalized(row.name) === normalized(name))) {
      throw httpError(409, "A department with this name already exists");
    }
    return { department: remove ? { active: false, removedAt: now, updatedAt: now }
      : create ? { ...patch, hospitalId, active: true, createdAt: now, updatedAt: now } : { ...patch, updatedAt: now } };
  }, { flag: "manageDepartments" });
  return remove ? { deleted: true } : visibleDepartment(updated.department);
}

function canRestoreStaff(hospital, account) {
  const cutoff = safeDate(account?.sessionInvalidBefore);
  const reassigned = safeDate(account?.affiliationChangedAt);
  return managerFor(hospital, account) && account.status === "inactive" && account.hospitalDeactivatedBy === hospital.id
    && account.sessionRevocationPending === false && !!cutoff && (!account.affiliationChangedAt || (reassigned && reassigned <= cutoff))
    && (!account.affiliation?.institutionId || account.affiliation.institutionId === hospital.id)
    && !account.credentialUpdatePending && account.disabled !== true;
}

export async function staff(context, query) {
  const [members, pending] = await Promise.all([
    scopedRows("users", "institutionId", context.hospitalId), pendingHospitalInvites(context.hospitalId),
  ]);
  const rows = members.filter((row) => managerFor(context.institution, row))
    .map((row) => ({
      id: row.id, name: nonempty(row, "name"), email: nonempty(row, "email"),
      ...(context.institution.permissionFlags?.manageStaff === true && canRestoreStaff(context.institution, row) ? { canReactivate: true } : {}),
      status: row.status === "active" ? "active" : "inactive", lastActiveAt: safeDate(row.lastLoginAt),
      ...(row.workTitle && { workTitle: row.workTitle }),
    })).filter((row) => !query.status || row.status === query.status).sort(byId);
  const page = projectPage(rows, query, (row) => row.id, context.hospitalId + ":staff");
  return {
    staff: page.items, nextCursor: page.nextCursor,
    // Only time-bounded manual pending invitations; no bearer, hash or accept URL.
    pendingInvites: pending.filter((row) => row.role === "hospital_admin" && row.state === "pending").slice(0, 25)
      .map((row) => ({ id: row.inviteId, name: nonempty(row, "name"), email: nonempty(row, "recipientEmail"), expiresAt: safeDate(row.expiresAt) })),
  };
}

export async function deactivateStaff(context, uid) {
  const { hospitalId } = context;
  if (uid === context.membership.id) throw httpError(409, "You cannot change your own hospital access");
  const [members, target] = await Promise.all([
    scopedRows("users", "institutionId", hospitalId), getStore().get("users", uid),
  ]);
  requireAvailable(managerFor(context.institution, target), "Staff account not found");
  // The acting manager must still be current in the same atomic mutation.
  if (members.filter((row) => managerFor(context.institution, row) && row.status === "active").length < 2
      && target.status === "active") throw httpError(409, "Keep at least one active hospital administrator");
  if (target.status === "inactive" && target.hospitalDeactivatedBy === hospitalId && target.sessionRevocationPending === true) {
    return finishRevocation(hospitalId, uid);
  }
  await hospitalMutation(context, { user: ["users", uid] }, ({ hospital, user }) => {
    requireAvailable(managerFor(hospital, user), "Staff account not found");
    if (user.status !== "active") throw httpError(409, "Staff account is not active");
    return { user: inactiveAccount(hospitalId, new Date()) };
  }, { flag: "manageStaff" });
  return finishRevocation(hospitalId, uid);
}

export async function reactivateStaff(context, uid) {
  const { hospitalId } = context;
  if (uid === context.membership.id) throw httpError(409, "You cannot change your own hospital access");
  const [members, reservations] = await Promise.all([
    scopedRows("users", "institutionId", hospitalId), pendingHospitalInvites(hospitalId),
  ]);
  // Count the same active non-clinician seats and outstanding offers as registration.
  // The hospital revision guards this count and all grant/capacity changes at commit.
  const occupied = members.filter((row) => row.role !== "doctor" && (row.status === "active" || row.status == null)).length
    + reservations.filter((row) => row.role !== "doctor").length;
  await hospitalMutation(context, { user: ["users", uid] }, ({ hospital, user }) => {
    requireAvailable(managerFor(hospital, user), "Staff account not found");
    if (!canRestoreStaff(hospital, user)) throw httpError(409, "This hospital cannot restore the account");
    requireCapacity(hospital, "maxStaff", occupied);
    // Preserve the prior cutoff and identity factors; only a new sign-in is eligible.
    return { user: { status: "active", hospitalDeactivatedBy: null, passwordResetId: null, updatedAt: new Date() } };
  }, { flag: "manageStaff" });
  return { status: "active" };
}
