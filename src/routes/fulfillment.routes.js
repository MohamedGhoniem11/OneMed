import { Router } from "express";
import { authenticate, requireRole } from "../middleware/auth.js";
import { authLimiter } from "../middleware/rate-limit.js";
import { directory } from "../controllers/pharmacy.controller.js";
import * as c from "../controllers/fulfillment.controller.js";

const router = Router();
const patientOnly = [authenticate, requireRole("patient")];

router.get("/pharmacies", ...patientOnly, directory);
router.get("/order/:prescriptionId", ...patientOnly, c.getOrder);
router.post("/order/:prescriptionId/pharmacy", ...patientOnly, authLimiter, c.select);
router.patch("/order/:prescriptionId/pharmacy", ...patientOnly, authLimiter, c.change);

// Optional preference is not an assignment or default.
router.get("/preferred/current", ...patientOnly, c.preferred);
router.patch("/preferred/current", ...patientOnly, c.setPreferred);

// Never validate legacy links or expose prescription content.
router.get("/:token", c.retired);
router.post("/:token/select", c.retired);

export default router;
