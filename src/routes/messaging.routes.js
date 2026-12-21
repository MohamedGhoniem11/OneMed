import { Router } from "express";
import { authenticate, requireRole } from "../middleware/auth.js";
import * as c from "../controllers/messaging.controller.js";

const router = Router();
router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
router.use(authenticate, requireRole("patient", "doctor", "pharmacy"));

router.get("/conversations", c.listConversations);
router.post("/conversations", c.createConversation);
router.get("/conversations/:id/messages", c.listMessages);
router.post("/conversations/:id/messages", c.sendMessage);
router.patch("/conversations/:id/read", c.markRead);
router.patch("/conversations/:id/hide", c.hideConversation);

export default router;
