import * as service from "../services/institution.service.js";
import { httpError } from "../utils/http-error.js";
import { auditRequest } from "../services/audit.service.js";
import { effectiveOrganizationStatus, organizationType } from "../services/organization-policy.service.js";
import { createOrganization, setOrganizationStatus } from "../services/organization.service.js";
import { onlyFields } from "../schemas/organization.schema.js";

const statusOf = (row) => effectiveOrganizationStatus(row, organizationType(row));
function publicInstitution(row) {
  const { id, name, type, city, address, contactEmail, contactPhone, active, verified } = row;
  return { id, name, type, city, address, contactEmail, contactPhone, active, verified };
}

export async function list(req, res, next) {
  try {
    const { type, city, startAfter } = req.query;
    if (req.user.role === "hospital_admin") {
      const own = req.affiliation?.institutionId ? await service.get(req.affiliation.institutionId) : null;
      const matches = own && statusOf(own) === "active" && (!type || own.type === type) && (!city || own.city === city);
      return res.json({ institutions: matches ? [publicInstitution(own)] : [], nextCursor: null });
    }
    const admin = req.user.role === "admin";
    const page = await service.list({
      type, city, active: admin && req.query.active === "all" ? undefined
        : !admin || req.query.active === undefined ? true : req.query.active === "true",
      limit: req.query.limit, startAfter,
    });
    const institutions = admin ? page.items : page.items.filter(row => statusOf(row) === "active").map(publicInstitution);
    return res.json({ institutions, nextCursor: page.nextCursor });
  } catch (err) { next(err); }
}

export async function get(req, res, next) {
  try {
    if (req.user.role === "hospital_admin" && req.affiliation?.institutionId !== req.params.id) {
      throw httpError(403, "Institution is outside your affiliation");
    }
    const institution = await service.get(req.params.id);
    if (!institution || (req.user.role !== "admin" && statusOf(institution) !== "active")) {
      throw httpError(404, "Institution not found");
    }
    res.json(req.user.role === "admin" ? institution : publicInstitution(institution));
  } catch (err) { next(err); }
}

export async function create(req, res, next) {
  try {
    const { type, name, city, address, contactEmail, contactPhone, licenseNumber, firstAdminUserId } = onlyFields(req.body,
      ["type", "name", "city", "address", "contactEmail", "contactPhone", "licenseNumber", "firstAdminUserId"]);
    if (!["hospital", "laboratory"].includes(type)) throw httpError(400, "Use the organization registry to create an eligible organization");
    const { organization, revoked } = await createOrganization({ type: type === "laboratory" ? "lab" : type,
      profile: { name, city, address, email: contactEmail, phone: contactPhone, licenseNumber }, firstAdminUserId });
    await auditRequest(req, { action: "institution_created", resourceType: "institution", resourceId: organization.id,
      metadata: { status: "pending", sessionsRevoked: revoked } });
    res.status(201).json(organization);
  } catch (err) { next(err); }
}

async function applyLegacyStatus(req, field) {
  const body = onlyFields(req.body, [field]);
  if (typeof body[field] !== "boolean") throw httpError(400, field + " must be true or false");
  const institution = await service.get(req.params.id);
  if (!institution) throw httpError(404, "Institution not found");
  const type = organizationType(institution);
  if (!["hospital", "lab"].includes(type)) throw httpError(409, "This legacy institution is read-only");
  const current = statusOf(institution);
  if (field === "active" && body.active && current === "pending") {
    throw httpError(409, "Approve this pending organization through the registry");
  }
  const target = body[field] ? "active" : current === "pending" ? "pending" : "suspended";
  const result = await setOrganizationStatus(type, institution.id, { status: target, expectedStatus: current });
  await auditRequest(req, {
    action: field === "active" ? (body.active ? "institution_activated" : "institution_deactivated")
      : (body.verified ? "institution_verified" : "institution_unverified"),
    resourceType: "institution", resourceId: institution.id,
    metadata: { status: target, sessionsRevoked: result.sessionsRevoked },
  });
  return result.row;
}

export async function setActive(req, res, next) {
  try { res.json(await applyLegacyStatus(req, "active")); } catch (err) { next(err); }
}

export async function verify(req, res, next) {
  try { res.json(await applyLegacyStatus(req, "verified")); } catch (err) { next(err); }
}