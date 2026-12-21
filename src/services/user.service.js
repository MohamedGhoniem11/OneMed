import { getIdp } from "../auth/index.js";
import { normalizeFullName, validFullName } from "../../shared/person-names.js";
import { httpError } from "../utils/http-error.js";
import { getStore } from "../store/index.js";

const COLLECTION = "users";

export const getById = (id) => getStore().get(COLLECTION, id);

export const getAll = async ({ limit = 20, startAfter, institutionId } = {}) => {
  const where = institutionId ? [{ field: "institutionId", op: "==", value: institutionId }] : [];
  const { items, nextCursor } = await getStore().query(COLLECTION, {
    where,
    orderBy: [{ field: "createdAt", direction: "desc" }],
    limit,
    startAfter,
  });
  return { users: items, nextCursor };
};

export const updateProfile = async (id, data) => {
  const existing = await getStore().get(COLLECTION, id);
  if (!existing) return null;

  if (data.name && !data.nameEn && existing.nameEn) {
    // Older clients edit the compatibility display. Keep it and the English spelling in sync.
    if (!validFullName(data.name, "en")) throw httpError(400, "Update both full name spellings");
    const nameEn = normalizeFullName(data.name);
    data = { ...data, name: nameEn, nameEn };
  }
  if (data.name) await getIdp().updateUser(id, { displayName: data.name });
  await getStore().update(COLLECTION, id, { ...data, updatedAt: new Date() });
  return getById(id);
};

export const remove = async (id) => {
  const existing = await getStore().get(COLLECTION, id);
  if (!existing) return false;

  try {
    await getIdp().deleteUser(id);
  } catch (error) {
    if (error.code !== "auth/user-not-found") throw error;
  }
  await getStore().delete(COLLECTION, id);
  return true;
};
