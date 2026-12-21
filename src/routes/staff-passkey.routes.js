import { Router } from "express";
import { authenticate } from "../middleware/auth.js";
import { authLimiter } from "../middleware/rate-limit.js";
import { completeStaffPasskeyLogin } from "../services/auth.service.js";
import {
  completeStaffPasskeyEnrollment, staffPasskeyStatus, startStaffPasskeyEnrollment, verifyStaffPasskeyLogin,
} from "../services/staff-passkey.service.js";
import { setRefreshCookie } from "../utils/cookies.js";
import { getStore } from "../store/index.js";

const router = Router();
const noStore = (fn) => async (req, res, next) => {
  res.set("Cache-Control", "no-store");
  try {
    await fn(req, res);
  } catch (error) {
    next(error);
  }
};

router.get("/status", authenticate, noStore(async (req, res) => {
  res.json(await staffPasskeyStatus(await getStore().get("users", req.user.uid), req.session));
}));
router.post("/enroll/options", authLimiter, authenticate, noStore(async (req, res) => {
  res.json(await startStaffPasskeyEnrollment(req.user, req.body?.password, req.get("origin")));
}));
router.post("/enroll/verify", authLimiter, authenticate, noStore(async (req, res) => {
  res.json(await completeStaffPasskeyEnrollment(req.user, req.body ?? {}, req.get("origin")));
}));
router.post("/login/verify", authLimiter, noStore(async (req, res) => {
  const { user, pinVerified, revision } = await verifyStaffPasskeyLogin(req.body ?? {}, req.get("origin"));
  const { refreshToken, ...payload } = await completeStaffPasskeyLogin(user, {
    ip: req.ip ?? "", userAgent: req.get("user-agent") ?? "",
  }, pinVerified, revision);
  setRefreshCookie(res, refreshToken, payload.refreshExpiresAt);
  res.json(payload);
}));

export default router;
