import { Router } from "express";
import { authenticate, requireRole } from "../middleware/auth.js";
import { httpError } from "../utils/http-error.js";
import { appendAudit } from "../services/audit.service.js";
import { effectiveOrganizationStatus } from "../services/organization-policy.service.js";
import { onlyFields } from "../schemas/organization.schema.js";
import {
  createOrganization, listOrganizations, searchOrganizations, getOrganization, organizationView, editOrganization,
  editOrganizationPermissions, setOrganizationStatus,
} from "../services/organization.service.js";

const router = Router();
router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
router.use(authenticate, requireRole("admin"));

const reply = (fn, status = 200) => async (req, res, next) => {
  try { res.status(status).json(await fn(req)); } catch (error) { next(error); }
};

const orgAudit = (req, action, row, type, metadata) => appendAudit({
  action, actorId: req.user.uid, actorRole: req.user.role,
  resourceType: type === "pharmacy" ? "pharmacy" : "institution",
  resourceId: row?.id, tenantId: row ? (type === "pharmacy" ? row.institutionId || row.id : row.id) : null,
  metadata,
});

router.get("/organizations", reply(async (req) => {
  const page = await listOrganizations(req.query);
  await orgAudit(req, "organization_registry_viewed");
  return page;
}));
router.post("/organizations/search", reply(async (req) => {
  const page = await searchOrganizations(req.body);
  await orgAudit(req, "organization_registry_viewed");
  return page;
}));
router.post("/organizations", reply(async (req) => {
  const { organization, revoked } = await createOrganization(req.body);
  const type = organization.organizationType;
  await orgAudit(req, "organization_created", organization, type, { status: "pending", sessionsRevoked: revoked });
  return { organization: organizationView(organization, type) };
}, 201));
router.get("/organizations/:type/:id", reply(async (req) => {
  const { type, id } = req.params;
  const org = await getOrganization(type, id);
  await orgAudit(req, "organization_registry_viewed", org, type);
  return { organization: organizationView(org, type) };
}));
router.patch("/organizations/:type/:id", reply(async (req) => {
  const { type, id } = req.params;
  const org = await editOrganization(type, id, req.body);
  await orgAudit(req, "organization_profile_updated", org, type);
  return { organization: organizationView(org, type) };
}));
router.patch("/organizations/:type/:id/permissions", reply(async (req) => {
  const { type, id } = req.params;
  const org = await editOrganizationPermissions(type, id, req.body);
  const { flags, limits } = req.body;
  await orgAudit(req, "organization_permissions_updated", org, type, { ...flags, ...limits });
  return { organization: organizationView(org, type) };
}));
router.patch("/organizations/:type/:id/status", reply(async (req) => {
  const { type, id } = req.params;
  const result = await setOrganizationStatus(type, id, req.body);
  await orgAudit(req, "organization_status_changed", result.row, type, {
    from: req.body.expectedStatus, to: req.body.status, sessionsRevoked: result.sessionsRevoked, count: result.notifications,
  });
  return { organization: organizationView(result.row, type) };
}));

// Compatibility paths serve the same authority until the dashboards migrate.
function legacyPharmacy(row) {
  const { profile, status, id, createdAt, updatedAt } = row;
  return {
    id, ...profile, status: status === "active" ? "approved" : status === "removed_soft" ? "inactive" : status,
    active: status === "active", createdAt, updatedAt,
  };
}
router.get("/pharmacies", reply(async (req) => {
  const page = await listOrganizations({ type: "pharmacy", limit: req.query.limit ?? 100, startAfter: req.query.startAfter });
  await orgAudit(req, "organization_registry_viewed");
  return { pharmacies: page.organizations.map(legacyPharmacy), nextCursor: page.nextCursor };
}));
async function legacyStatus(req, status, action) {
  const row = await getOrganization("pharmacy", req.params.id);
  const { row: updated, sessionsRevoked, notifications } = await setOrganizationStatus("pharmacy", row.id, {
    status, expectedStatus: effectiveOrganizationStatus(row, "pharmacy"),
  });
  await orgAudit(req, action, updated, "pharmacy", { status, sessionsRevoked, count: notifications });
  return legacyPharmacy(organizationView(updated, "pharmacy"));
}
router.patch("/pharmacies/:id/approve", reply((req) => legacyStatus(req, "active", "pharmacy_approved")));
router.patch("/pharmacies/:id/status", reply((req) => {
  const { status } = onlyFields(req.body, ["status"]);
  if (!["approved", "suspended", "inactive"].includes(status)) throw httpError(400, "Invalid pharmacy status");
  // Legacy inactive was a suspension, never a verified removal/transfer.
  return legacyStatus(req, status === "approved" ? "active" : "suspended", "pharmacy_status_changed");
}));
export default router;