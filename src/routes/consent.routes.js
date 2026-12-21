import { Router } from "express";
import * as c from "../controllers/consent.controller.js";
import { authenticate, requireRole, requireVerifiedDoctor } from "../middleware/auth.js";

const router = Router();
router.use((_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); });
router.use(authenticate);

router.get("/", requireRole("patient"), c.listMine);
router.get("/mine", requireRole("patient"), c.listMine);
router.post("/recipients/search", requireRole("patient"), c.searchRecipients);
router.post("/", requireRole("patient"), c.grant);
router.post("/:id/revoke", requireRole("patient"), c.revoke);
router.get("/grantee", requireRole("doctor"), requireVerifiedDoctor, c.listForGrantee);

export default router;