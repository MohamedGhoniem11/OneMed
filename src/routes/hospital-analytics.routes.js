import { Router } from "express";
import { authenticate, requireRole } from "../middleware/auth.js";
import { hospitalAnalytics } from "../services/hospital-analytics.service.js";
import { httpError } from "../utils/http-error.js";

const router = Router();
router.get("/", authenticate, requireRole("hospital_admin"), async (req, res, next) => {
  try {
    if (Object.keys(req.query).length) throw httpError(400, "Hospital analytics uses fixed reporting windows");
    res.set("Cache-Control", "no-store").json(await hospitalAnalytics(req));
  } catch (error) {
    next(error);
  }
});

export default router;
