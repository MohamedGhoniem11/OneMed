import { Router } from "express";
import { authenticate, requireRole } from "../middleware/auth.js";
import { integrationHealth, platformMetrics } from "../services/admin-metrics.service.js";
import { httpError } from "../utils/http-error.js";
import { readDevicePush, updateDevicePush } from "../services/integration-permissions.service.js";
import { auditRequest } from "../services/audit.service.js";

const router = Router();
const admin = [authenticate, requireRole("admin")];

function aggregate(read) {
  return async (req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    try {
      if (Object.keys(req.query).length) throw httpError(400, "This endpoint does not accept query parameters");
      res.json(await read());
    } catch (error) {
      next(error);
    }
  };
}

router.get("/metrics", admin, aggregate(platformMetrics));
router.get("/integration-health", admin, aggregate(integrationHealth));

// Never accept credentials, destinations, provider roles, user IDs or scopes here.
const noStore = (_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); };
router.get("/integration-permissions/device-push", noStore, admin, aggregate(readDevicePush));
router.patch("/integration-permissions/device-push", noStore, admin, async (req, res, next) => {
  try {
    if (Object.keys(req.query).length) throw httpError(400, "This endpoint does not accept query parameters");
    const policy = await updateDevicePush(req.user.uid, req.body);
    await auditRequest(req, {
      action: policy.allowed ? "integration_push_allowed" : "integration_push_blocked",
      resourceType: "integration", resourceId: "device-push", metadata: { allowed: policy.allowed },
    });
    res.json(policy);
  } catch (error) { next(error); }
});

export default router;
