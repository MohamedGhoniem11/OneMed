import { changePassword } from "../services/password-change.service.js";
import { clearRefreshCookie } from "../utils/cookies.js";
import { httpError } from "../utils/http-error.js";

export async function changeOwnPassword(req, res, next) {
  try {
    const body = req.body;
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        Object.keys(body).length !== 2 || !Object.hasOwn(body, "currentPassword") || !Object.hasOwn(body, "newPassword") ||
        Object.keys(req.query || {}).length) {
      throw httpError(400, "Provide the current and new passwords only.");
    }
    const result = await changePassword(req.userRecord, req.session, body);
    clearRefreshCookie(res);
    res.json(result);
  } catch (error) {
    next(error);
  }
}
