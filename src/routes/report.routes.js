import { Router } from "express";
import { authenticate, requirePermission, requireRole } from "../middleware/auth.js";
import { dashboardHistory, generate } from "../controllers/report.controller.js";

const router = Router();
router.use(authenticate, requirePermission("reports:read"));

router.post("/dashboard-history", requireRole("patient", "doctor"), dashboardHistory);
// Retained existing report consumers; dashboard selectors only use POST bodies.
router.get("/:type", generate);

export default router;
