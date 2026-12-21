import { Router } from "express";
import { authenticate, requireRole, requireVerifiedDoctor } from "../middleware/auth.js";
import { aiLimiter } from "../middleware/rate-limit.js";
import { httpError } from "../utils/http-error.js";
import { clinicalSummary } from "../services/clinical.service.js";
import {
  dashboardSubject, validateFields, dashboardRecords, dashboardRecord, dashboardProfile, dashboardRecipients, dashboardMedications,
} from "../services/care-dashboard.service.js";

const router = Router();
router.use((_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); });
router.use(authenticate);
const reply = (fn) => async (req, res, next) => {
  try { res.json(await fn(req)); } catch (error) { next(error); }
};
const viewers = [requireRole("doctor", "patient"), requireVerifiedDoctor];
const clinician = [requireRole("doctor"), requireVerifiedDoctor];
router.get("/recipients", clinician, reply(dashboardRecipients));
router.post("/records", viewers, reply(req => dashboardRecords(req, req.body)));
router.post("/record", viewers, reply(req => dashboardRecord(req, req.body)));
router.post("/summary", clinician, aiLimiter, reply(async (req) => {
  const { patientId, language = "en" } = validateFields(req.body, ["patientId", "language"]);
  if (!["en", "ar"].includes(language)) throw httpError(400, "Invalid language.");
  const id = await dashboardSubject(req, patientId);
  return clinicalSummary(req, id, { language });
}));
router.get("/profile", requireRole("patient"), reply(dashboardProfile));
router.get("/medications", requireRole("patient"), reply(dashboardMedications));

export default router;
