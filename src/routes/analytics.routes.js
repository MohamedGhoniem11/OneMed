import { Router } from "express";
import { authenticate, requirePermission, requireRole } from "../middleware/auth.js";
import { aiLimiter } from "../middleware/rate-limit.js";
import * as c from "../controllers/analytics.controller.js";

const router = Router();
router.use(authenticate);

router.post("/clinical/:patientId/chat", requireRole("doctor"), requirePermission("analytics:read"), aiLimiter, c.chat);
router.get("/clinical/:patientId/summary", requireRole("doctor"), requirePermission("analytics:read"), aiLimiter, c.summary);
router.get("/patient/:patientId", requirePermission("analytics:read"), c.patient);
router.get("/population", requirePermission("analytics:population"), c.population);
router.get("/credits", requirePermission("credits:read"), c.creditBalance);
router.get("/credits/ledger", requirePermission("credits:read"), c.creditLedger);

export default router;
