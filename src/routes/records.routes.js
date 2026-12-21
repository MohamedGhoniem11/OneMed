import { Router } from "express";
import { authenticate, requireRole, requirePermission, requireVerifiedDoctor } from "../middleware/auth.js";
import { requirePatientAccess } from "../middleware/consent.js";
import { ocrLimiter } from "../middleware/rate-limit.js";
import { upload } from "../middleware/upload.js";
import * as c from "../controllers/records.controller.js";
import { appendClarification, readClarifications } from "../services/record-clarifications.service.js";

const router = Router();
router.use(authenticate);

// Static paths first: Express matches in declaration order.
router.get("/pending", requirePermission("records:write"), requireVerifiedDoctor, c.pending);
router.get("/withdrawn-drafts", requireRole("lab_staff"), c.withdrawnDrafts);
router.post("/:id/withdraw-draft", requireRole("lab_staff"), c.withdrawDraft);
router.post("/:id/restore-draft", requireRole("lab_staff"), c.restoreDraft);
router.post("/manual", requirePermission("records:write"), requireVerifiedDoctor, requirePatientAccess("records", { allowLab: true, fromBody: true }), c.createManual);
// Multer must parse the multipart body before consent middleware can read patientId.
router.post("/ingest", requirePermission("records:write"), requireVerifiedDoctor, ocrLimiter, upload.single("file"), requirePatientAccess("records", { allowLab: true, fromBody: true }), c.ingestFile);

router.get("/", requirePermission("records:read"), c.list);
router.get("/:id", requirePermission("records:read"), c.getOne);
router.get("/:id/clarifications", requirePermission("records:read"), async (req, res, next) => {
  res.set("Cache-Control", "no-store");
  try { res.json(await readClarifications(req, req.params.id, req.query.cursor)); } catch (error) { next(error); }
});
router.post("/:id/clarifications", requirePermission("records:write"), requireVerifiedDoctor, async (req, res, next) => {
  res.set("Cache-Control", "no-store");
  try {
    const { item, added } = await appendClarification(req, req.params.id, req.body);
    res.status(added ? 201 : 200).json({ item });
  } catch (error) { next(error); }
});
router.get("/:id/original", requirePermission("records:read"), c.downloadOriginal);
router.patch("/:id/review", requirePermission("records:write"), requireVerifiedDoctor, c.review);
// Archive/restore: documented lifecycle states, restricted to records writers
// with patient consent. Patients cannot modify clinical records.
router.post("/:id/archive", requirePermission("records:write"), c.archive);
router.post("/:id/restore", requirePermission("records:write"), c.restore);

export default router;
