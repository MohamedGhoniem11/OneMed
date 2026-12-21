import { Router } from "express";
import * as c from "../controllers/institution.controller.js";
import { authenticate, requirePermission, requireRole } from "../middleware/auth.js";

const router = Router();
router.use(authenticate);
router.get("/", requirePermission("institutions:read"), c.list);
router.get("/:id", requirePermission("institutions:read"), c.get);
router.post("/", requireRole("admin"), c.create);
router.patch("/:id/verify", requireRole("admin"), c.verify);
router.patch("/:id/active", requireRole("admin"), c.setActive);

export default router;