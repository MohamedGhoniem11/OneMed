import { Router } from "express";
import * as c from "../controllers/auth.controller.js";
import * as pin from "../controllers/login-pin.controller.js";
import { changeOwnPassword } from "../controllers/password-change.controller.js";
import * as s from "../controllers/staff.controller.js";
import { authenticate, requirePermission, requireRole } from "../middleware/auth.js";
import { authLimiter } from "../middleware/rate-limit.js";
import { env } from "../config/env.js";
import { completePasswordReset, completePinReset } from "../services/account-recovery.service.js";
import { recoveryRequestStatus, submitRecoveryRequest } from "../services/recovery-requests.service.js";
import { httpError } from "../utils/http-error.js";
import { acceptStaffInvite } from "../services/admin-accounts.service.js";
import { changeMfaPolicy, getMfaPolicy } from "../services/mfa-policy.service.js";
import { completeAuthenticatorSettings, getAuthenticatorStatus, startAuthenticatorSettings } from "../services/mfa.service.js";
import { notFound } from "../middleware/error.js";

const router = Router();
router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
const requireAuthChallenges = (req, res, next) => env.mfaEnabled ? next() : notFound(req, res);

router.get("/capabilities", (_req, res) => {
  res.set("Cache-Control", "no-store").json({ mfaEnabled: env.mfaEnabled });
});
router.post("/register", authLimiter, c.register);
router.post("/register/verify-otp", requireAuthChallenges, authLimiter, c.verifyRegistrationOtp);
router.post("/register/resend-otp", requireAuthChallenges, authLimiter, c.resendOtp);
const credentialAction = (read) => async (req, res, next) => {
  res.set("Cache-Control", "no-store");
  try {
    res.json(await read(req.body || {}));
  } catch (error) {
    next(error);
  }
};
router.post("/accept-invite", authLimiter, credentialAction(acceptStaffInvite));
function recoveryCompletion(field, complete) {
  return async (req, res, next) => {
    try {
      const body = req.body;
      if (Object.keys(req.query).length || !body || typeof body !== "object" || Array.isArray(body) ||
          Object.keys(body).some(key => key !== "token" && key !== field)) throw httpError(400, "Invalid recovery details.");
      res.json(await complete(body));
    } catch (error) { next(error); }
  };
}
router.post("/complete-password-reset", authLimiter, recoveryCompletion("password", completePasswordReset));
router.post("/complete-pin-reset", authLimiter, recoveryCompletion("currentPassword", completePinReset));
function recoveryRequestAction(run, status) {
  return async (req, res, next) => {
    try {
      if (Object.keys(req.query).length) throw httpError(400, "Recovery details must be sent in the request body.");
      res.status(status).json(await run(req.body, req.ip));
    } catch (error) { next(error); }
  };
}
router.post("/recovery-requests", authLimiter, recoveryRequestAction(submitRecoveryRequest, 202));
router.post("/recovery-requests/status", authLimiter, recoveryRequestAction(recoveryRequestStatus, 200));
router.post("/login", authLimiter, c.login);
router.post("/change-password", authLimiter, authenticate, changeOwnPassword);
router.get("/pin", authenticate, pin.getPin);
router.post("/pin", authenticate, authLimiter, pin.setPin);
router.post("/pin/verify", authLimiter, pin.verifyPin);
router.post("/mfa/verify", authLimiter, async (req, res, next) => {
  try {
    if (!env.mfaEnabled && (await getMfaPolicy()).mode === "disabled") return notFound(req, res);
    return c.verifyMfa(req, res, next);
  } catch (error) { next(error); }
});
const authenticatorSettings = fn => async (req, res, next) => {
  try { res.json(await fn(req.userRecord, req.session, req.body ?? {})); }
  catch (error) { next(error); }
};
router.get("/authenticator", authenticate, authenticatorSettings(getAuthenticatorStatus));
router.post("/authenticator", authLimiter, authenticate, requireRole("admin"), authenticatorSettings(changeMfaPolicy));
router.post("/authenticator/setup", authLimiter, authenticate, authenticatorSettings(startAuthenticatorSettings));
router.post("/authenticator/enable", authLimiter, authenticate, authenticatorSettings(completeAuthenticatorSettings));
router.post("/mfa/setup", requireAuthChallenges, authLimiter, c.setupMfa);
router.post("/mfa/enable", requireAuthChallenges, authLimiter, c.enableMfa);
router.post("/refresh", authLimiter, c.refresh);
router.post("/logout", c.logout);

// Admin-only staff provisioning. The new user verifies by OTP when enabled.
router.post("/staff", authenticate, requirePermission("users:manage"), authLimiter, s.create);
router.post("/staff/verify-otp", requireAuthChallenges, authLimiter, s.verifyOtp);

export default router;