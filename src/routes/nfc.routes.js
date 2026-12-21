import { Router } from "express";
import { authenticate, requireRole, requireVerifiedDoctor } from "../middleware/auth.js";
import { responderLimiter } from "../middleware/rate-limit.js";
import * as c from "../controllers/nfc.controller.js";

const router = Router();
// Static paths before the public token resolver.
router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); res.set("Referrer-Policy", "no-referrer"); next(); });
const owner = [authenticate, requireRole("patient")];
router.post("/identify", authenticate, requireRole("doctor"), requireVerifiedDoctor, c.identify);
router.post("/", owner, c.issue);
router.get("/mine", owner, c.mine);
router.get("/:token", responderLimiter, c.resolve);

export default router;
