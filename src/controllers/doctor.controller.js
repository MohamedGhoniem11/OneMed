import * as service from "../services/doctor.service.js";
import { httpError } from "../utils/http-error.js";
import { parseLimit } from "../utils/query.js";
import { validate } from "../utils/schema.js";
import { doctorSchema } from "../schemas/doctor.schema.js";
import { auditRequest } from "../services/audit.service.js";

const withoutPrivate = (profile) => Object.fromEntries([
  "id", "name", "specialty", "yearsOfExperience", "clinicName", "clinicAddress",
  "city", "location", "bio", "consultationFee", "verified",
].filter((field) => Object.hasOwn(profile, field)).map((field) => [field, profile[field]]));

function guardDoctorProfile(body) {
  if (body && ["verified", "active", "departmentId"].some((field) => Object.hasOwn(body, field))) {
    throw httpError(403, "Only an administrator can change these doctor profile fields");
  }
}

export async function getMe(req, res, next) {
  try {
    res.json(await service.getProfile(req.user.uid));
  } catch (err) {
    next(err);
  }
}

export async function saveMe(req, res, next) {
  try {
    guardDoctorProfile(req.body);
    const data = validate(doctorSchema, req.body);
    res.json(await service.saveProfile(req.user.uid, data));
  } catch (err) {
    next(err);
  }
}

export async function updateMe(req, res, next) {
  try {
    guardDoctorProfile(req.body);
    const data = validate(doctorSchema, req.body, { partial: true });
    if (Object.keys(data).length === 0) throw httpError(400, "nothing to update");
    res.json(await service.updateProfile(req.user.uid, data));
  } catch (err) {
    next(err);
  }
}

export async function getAll(req, res, next) {
  try {
    const { specialty, city, startAfter } = req.query;
    const limit = parseLimit(req.query.limit);
    const isAdmin = req.user.role === "admin";

    let verified = true;
    if (isAdmin) {
      verified = req.query.verified === undefined ? undefined : req.query.verified === "true";
    }

    const result = await service.list({ specialty, city, verified, limit, startAfter, privileged: isAdmin });

    if (!isAdmin) {
      result.doctors = result.doctors.map((doctor) =>
        doctor.id === req.user.uid ? doctor : withoutPrivate(doctor),
      );
    }
    res.json(result);
  } catch (err) {
    next(err);
  }
}

export async function getOne(req, res, next) {
  try {
    const isOwner = req.user.uid === req.params.id;
    const isAdmin = req.user.role === "admin";
    const doctor = await service.getOne(req.params.id, { privileged: isAdmin || isOwner });

    res.json(isAdmin || isOwner ? doctor : withoutPrivate(doctor));
  } catch (err) {
    next(err);
  }
}

export async function setVerified(req, res, next) {
  try {
    const { verified } = req.body || {};
    if (typeof verified !== "boolean") throw httpError(400, "verified must be true or false");
    const doctor = await service.setVerified(req.params.id, verified);
    await auditRequest(req, {
      action: verified ? "doctor_verified" : "doctor_unverified",
      resourceType: "doctor",
      resourceId: req.params.id,
    });
    res.json(doctor);
  } catch (err) {
    next(err);
  }
}
