import { verifyAccessToken, touchSession } from "../services/session.service.js";
import { loadAffiliation } from "./consent.js";
import { can } from "../constants/permissions.js";
import { httpError } from "../utils/http-error.js";

/**
 * Authenticate a OneMed access token and confirm its server-side session is
 * still live. Firebase/local IdP tokens are only exchanged at /api/auth/login;
 * every API call after that uses the 15-minute OneMed token.
 */
export const authenticate = async (req, res, next) => {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : null;
  if (!token) {
    return res.status(401).json({ message: "Missing token", requestId: req.id });
  }

  try {
    const decoded = verifyAccessToken(token);
    const session = await touchSession(decoded.sessionId, decoded.uid);
    if (session.role !== decoded.role) {
      return res.status(401).json({ message: "Session role changed; sign in again", requestId: req.id });
    }
    req.user = {
      uid: decoded.uid,
      email: decoded.email,
      role: decoded.role,
      sessionId: decoded.sessionId,
      mfa: decoded.mfa,
    };
    req.session = session;
    await loadAffiliation(req);
    next();
  } catch (error) {
    if (error?.status === 401) return next(httpError(401, "Invalid or expired token"));
    if (error?.status === 403) {
      const reason = ["Account is inactive", "Institution is inactive", "Institution affiliation is inconsistent"]
        .includes(error.message) ? error.message : "Forbidden";
      return next(httpError(403, reason));
    }
    return next(httpError(500, "Authentication could not be completed"));
  }
};

export const requireRole =
  (...roles) =>
  (req, res, next) =>
    roles.includes(req.user?.role)
      ? next()
      : res.status(403).json({ message: "Forbidden", requestId: req.id });

/** Clinical routes run this only after authenticated affiliation is resolved. */
export const requireVerifiedDoctor = (req, _res, next) => {
  if (req.user?.role !== "doctor") return next();
  const profile = req.doctorProfile;
  if (req.userRecord?.status !== "active" || profile?.verified !== true || profile.active === false || profile.disabled === true
      || (req.affiliation?.institutionId && req.affiliation.active !== true)) {
    return next(httpError(403, "An active, verified doctor profile is required"));
  }
  return next();
};

/** Capability-based guard; the matrix lives in constants/permissions.js. */
export const requirePermission =
  (permission) =>
  (req, res, next) =>
    can(req.user?.role, permission)
      ? next()
      : res.status(403).json({ message: "Forbidden", requestId: req.id });
