import * as service from "../services/user.service.js";
import { isValidPhone, normalizePhone } from "../utils/validators.js";
import { bilingualNameSchema } from "../schemas/user.schema.js";
import { validate } from "../utils/schema.js";
import { httpError } from "../utils/http-error.js";
import { ROLES } from "../constants/roles.js";
import { parseLimit } from "../utils/query.js";
import { appendAudit } from "../services/audit.service.js";
import { revokeUserSessions } from "../services/session.service.js";
import { getStore } from "../store/index.js";
import { accountSummary, changeManagedAccount } from "../services/admin-accounts.service.js";

// Only these fields can be changed by the user/admin profile endpoints.
function parseProfile(body, { allowEmptyPhone = false } = {}) {
  const { name, phone } = body || {};
  const data = {};

  if (body?.nameEn !== undefined || body?.nameAr !== undefined) {
    Object.assign(data, validate(bilingualNameSchema, body));
    data.name = data.nameEn;
  } else if (name !== undefined) {
    if (typeof name !== "string" || !name.trim()) throw httpError(400, "name is invalid");
    data.name = name.trim();
  }

  if (phone !== undefined) {
    if (allowEmptyPhone && phone === "") data.phone = "";
    else {
      if (!isValidPhone(phone)) throw httpError(400, "phone number is invalid (example: 01012345678)");
      data.phone = normalizePhone(phone);
    }
  }

  if (Object.keys(data).length === 0) {
    throw httpError(400, "nothing to update (allowed: nameEn and nameAr, or phone, or legacy name)");
  }

  return data;
}

const notFound = (req, res) =>
  res.status(404).json({ message: "User not found", requestId: req.id });

function operationalUser(row) {
  if (!row) return null;
  return { ...accountSummary(row), uid: row.id, phone: row.role === "patient" ? "" : row.phone ?? "" };
}
function ownUser(row) {
  if (!row) return null;
  const { passwordResetId: _reset, credentialEpoch: _epoch, credentialUpdatePending: _pending, credentialUpdatedAt: _changed, ...profile } = row;
  return profile;
}

export const me = async (req, res, next) => {
  try {
    const user = await service.getById(req.user.uid);
    user ? res.json(ownUser(user)) : notFound(req, res);
  } catch (e) {
    next(e);
  }
};

export const updateMe = async (req, res, next) => {
  try {
    const user = await service.updateProfile(req.user.uid, parseProfile(req.body, { allowEmptyPhone: req.user.role !== 'patient' }));
    user ? res.json(ownUser(user)) : notFound(req, res);
  } catch (e) {
    next(e);
  }
};

export const getAll = async (req, res, next) => {
  try {
    if (req.user.role === "hospital_admin" && !req.user.institutionId) {
      throw httpError(403, "No institution is linked to this account");
    }
    const { users, nextCursor } = await service.getAll({
        limit: parseLimit(req.query.limit),
        startAfter: req.query.startAfter,
        institutionId: req.user.role === "hospital_admin" ? req.user.institutionId : undefined,
      });
    res.json({ users: users.map(operationalUser), nextCursor });
  } catch (e) {
    next(e);
  }
};

export const getOne = async (req, res, next) => {
  try {
    const user = await service.getById(req.params.id);
    user ? res.json(operationalUser(user)) : notFound(req, res);
  } catch (e) {
    next(e);
  }
};

export const updateOne = async (req, res, next) => {
  try {
    const user = await service.updateProfile(req.params.id, parseProfile(req.body));
    user ? res.json(operationalUser(user)) : notFound(req, res);
  } catch (e) {
    next(e);
  }
};

export const setRole = async (req, res, next) => {
  try {
    const { role } = req.body || {};
    if (!ROLES.includes(role)) {
      return res.status(400).json({
        message: `role must be one of: ${ROLES.join(", ")}`,
        requestId: req.id,
      });
    }
    res.json(await changeManagedAccount(req.user.uid, req.params.id, { role }));
  } catch (e) {
    next(e);
  }
};

/** Deactivation is the default staff offboarding action: access is revoked but
 * records, prescriptions and audit entries keep their original actor UID. */
export const setStatus = async (req, res, next) => {
  try {
    const status = String(req.body?.status || "");
    if (!["active", "inactive"].includes(status)) throw httpError(400, "status must be active or inactive");
    res.json(await changeManagedAccount(req.user.uid, req.params.id, { status }));
  } catch (e) {
    next(e);
  }
};

export const remove = async (req, res, next) => {
  try {
    if (req.params.id === req.user.uid) {
      return res.status(400).json({ message: "You cannot delete your own account here", requestId: req.id });
    }
    const target = await service.getById(req.params.id);
    if (!target) return notFound(req, res);
    // Hard delete is an erasure operation, not a routine offboarding action.
    const { items } = await getStore().query("deletionRequests", {
      where: [
        { field: "patientId", op: "==", value: req.params.id },
        { field: "status", op: "==", value: "completed" },
      ],
      limit: 1,
    });
    if (!items.length) throw httpError(409, "Hard delete requires a completed erasure request; deactivate the account instead");
    if (target.role !== "patient" || target.status !== "inactive") {
      throw httpError(409, "Routine offboarding is not an erasure operation");
    }
    const removed = await service.remove(req.params.id);
    if (!removed) return notFound(req, res);
    await revokeUserSessions(req.params.id, "user_deleted").catch(() => {});
    await appendAudit({
      actorId: req.user.uid,
      actorRole: req.user.role,
      action: "user_deleted",
      resourceType: "user",
      resourceId: req.params.id,
    }).catch(() => console.error("[audit] user delete failed"));
    res.status(204).send();
  } catch (e) {
    next(e);
  }
};
