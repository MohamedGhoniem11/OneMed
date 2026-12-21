import { Router } from "express";
import { authenticate, requirePermission, requireRole, requireVerifiedDoctor } from "../middleware/auth.js";
import { upload } from "../middleware/upload.js";
import { ocrLimiter } from "../middleware/rate-limit.js";
import * as c from "../controllers/prescription.controller.js";

const router = Router();
router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
router.use(authenticate);

router.post("/extract", requireRole("doctor"), requireVerifiedDoctor, ocrLimiter, upload.single("image"), c.extract);
router.post("/manual", requireRole("doctor"), requireVerifiedDoctor, c.createManual);
router.post("/", requireRole("doctor"), requireVerifiedDoctor, c.create);
router.post("/:id/confirm", requireRole("doctor"), requireVerifiedDoctor, c.confirm);
router.get("/", requirePermission("prescriptions:read"), requireVerifiedDoctor, c.list);
router.get("/patient/:patientId", requirePermission("prescriptions:read"), requireVerifiedDoctor, c.listForPatient);
router.get("/:id/draft", requireRole("doctor"), requireVerifiedDoctor, c.getDraft);
router.delete("/:id/draft", requireRole("doctor"), requireVerifiedDoctor, c.discardDraft);
router.get("/:id", requirePermission("prescriptions:read"), requireVerifiedDoctor, c.getOne);

export default router;
