import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";
import { effectiveAffiliationFor } from "./organization-policy.service.js";

const COLLECTION = "doctors";

export async function getProfile(uid) {
  const doctor = await getStore().get(COLLECTION, uid);
  if (!doctor) throw httpError(404, "Doctor profile not found");
  return doctor;
}

async function changeOwnProfile(uid, data, { create = false } = {}) {
  const store = getStore();
  const [, doctor] = await store.patchTogether([["users", uid], [COLLECTION, uid]], (user, previous) => {
    if (!previous && !create) throw httpError(404, "Doctor profile not found, create it first with PUT /api/doctors/me");
    if (user?.role !== "doctor" || ["inactive", "disabled", "pending_verification"].includes(user.status)) {
      throw httpError(403, "An active doctor account is required");
    }
    const { institutionId, licenseNumber, ...visibleProfile } = data;
    const registeredInstitution = previous?.institutionId ?? user.institutionId;
    if (institutionId !== undefined && institutionId !== registeredInstitution) {
      throw httpError(403, "Only an administrator can change a doctor's affiliation");
    }
    if (licenseNumber !== undefined && (previous?.licenseNumber || previous?.verified === true)
        && licenseNumber !== previous.licenseNumber) {
      throw httpError(403, "Only an administrator can change a recorded doctor license");
    }
    const now = new Date();
    return [null, {
      ...visibleProfile,
      ...(previous?.licenseNumber == null && licenseNumber !== undefined ? { licenseNumber } : {}),
      ...(previous ? {} : {
        ...(registeredInstitution ? { institutionId: registeredInstitution } : {}),
        verified: false, createdAt: now,
      }),
      updatedAt: now,
    }];
  });
  return doctor;
}

export function saveProfile(uid, data) {
  return changeOwnProfile(uid, data, { create: true });
}

export function updateProfile(uid, data) {
  return changeOwnProfile(uid, data);
}

async function visibleInDirectory(profile, user) {
  if (!profile || profile.verified !== true || profile.active === false || user?.role !== "doctor"
      || ["inactive", "disabled", "pending_verification"].includes(user.status)) return false;
  try {
    await effectiveAffiliationFor(user, { doctor: profile, allowUnaffiliated: true });
    return true;
  } catch (error) {
    if (error?.status === 403 || error?.status === 401) return false;
    throw error;
  }
}

export async function getOne(id, { privileged = false } = {}) {
  const store = getStore();
  const [doctor, user] = await Promise.all([store.get(COLLECTION, id), store.get("users", id)]);
  if (!doctor || (!privileged && !await visibleInDirectory(doctor, user))) throw httpError(404, "Doctor not found");
  return { ...doctor, name: user?.name ?? null, id };
}

export async function list({ specialty, city, verified, limit = 20, startAfter, privileged = false }) {
  const where = [];
  if (specialty) where.push({ field: "specialty", op: "==", value: specialty });
  if (city) where.push({ field: "city", op: "==", value: city });
  if (verified !== undefined) where.push({ field: "verified", op: "==", value: verified });

  const store = getStore();
  const eligible = [];
  let cursor = startAfter;
  do {
    const { items, nextCursor } = await store.query(COLLECTION, {
      where, orderBy: [{ field: "__id__", direction: "asc" }], limit, startAfter: cursor,
    });
    const users = await store.getMany("users", items.map((doctor) => doctor.id));
    const checks = privileged ? items.map(() => true)
      : await Promise.all(items.map((doctor, index) => visibleInDirectory(doctor, users[index])));
    eligible.push(...items.flatMap((doctor, index) => checks[index]
      ? [{ ...doctor, name: users[index]?.name ?? null }] : []));
    cursor = nextCursor;
  } while (cursor && eligible.length <= limit);

  const doctors = eligible.slice(0, limit);
  return {
    doctors,
    nextCursor: eligible.length > limit ? doctors.at(-1)?.id ?? null : null,
  };
}

export async function setVerified(id, verified) {
  const existing = await getStore().get(COLLECTION, id);
  if (!existing) throw httpError(404, "Doctor not found");
  return getStore().update(COLLECTION, id, { verified, updatedAt: new Date() });
}
