import { Router } from "express";
import { authenticate, requireRole } from "../middleware/auth.js";
import * as c from "../controllers/pharmacy.controller.js";

const router = Router();
router.use(authenticate, requireRole("pharmacy"));

router.get("/orders", c.ordersList);
router.patch("/orders/:id/status", c.advance);
router.post("/orders/:id/cancel", c.cancel);
router.get("/profile", c.profile);
router.patch("/profile", c.update);

export default router;
