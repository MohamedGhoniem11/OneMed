import { Router } from "express";
import { authenticate, requireRole } from "../middleware/auth.js";
import { firstAidLimiter, responderLimiter } from "../middleware/rate-limit.js";
import * as c from "../controllers/emergency.controller.js";
import { streamEmergencyTurn } from "../controllers/emergency-stream.controller.js";
import { patientFirstAid } from "../services/patient-first-aid.service.js";

const router = Router();
router.use((_req, res, next) => {
  res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  next();
});
const patient = [authenticate, requireRole("patient")];

// Patient-only configuration and QR issuance (static paths first).
router.post("/qr", patient, c.createQr);
router.patch("/privacy", patient, c.privacy);
router.get("/mine", patient, c.mine);
router.get("/mine/details", patient, c.details);
router.patch("/mine/details", patient, c.updateDetails);
router.delete("/mine/qr/:id", patient, c.revokeQr);
router.post("/mine/first-aid", patient, patientFirstAid);
router.put("/mine", patient, c.rotate);
router.delete("/mine", patient, c.revoke);

// Public surfaces: rate limited, no auth, no clinical data beyond approved fields.
router.get("/:token", responderLimiter, c.profile);
router.post("/:token/chat", firstAidLimiter, c.chat);
router.post("/:token/chat/stream", firstAidLimiter, streamEmergencyTurn);

export default router;
