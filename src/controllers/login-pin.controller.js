import { verifyLoginPin } from "../services/auth.service.js";
import { changeLoginPin } from "../services/login-pin.service.js";
import { clearRefreshCookie, setRefreshCookie } from "../utils/cookies.js";
import { httpError } from "../utils/http-error.js";

function readPin(value) {
  if (typeof value !== "string" || !/^[0-9]{6,12}$/.test(value)) {
    throw httpError(400, "Enter a sign-in PIN containing 6 to 12 digits.");
  }
  return value;
}

export function getPin(req, res) {
  res.set("Cache-Control", "no-store").json({ enabled: req.userRecord.loginPinEnabled === true });
}

export async function setPin(req, res, next) {
  res.set("Cache-Control", "no-store");
  try {
    const { action, currentPassword, pin } = req.body || {};
    if (!["enable", "change", "disable"].includes(action) || typeof currentPassword !== "string" ||
        !currentPassword.length || currentPassword.length > 128) throw httpError(400, "Invalid PIN settings request.");
    const result = await changeLoginPin(req.userRecord, req.session, {
      action, currentPassword, ...(action === "disable" ? {} : { pin: readPin(pin) }),
    });
    clearRefreshCookie(res);
    res.json(result);
  } catch (err) { next(err); }
}

export async function verifyPin(req, res, next) {
  res.set("Cache-Control", "no-store");
  try {
    const { pinToken, pin } = req.body || {};
    if (typeof pinToken !== "string" || pinToken.length < 20 || pinToken.length > 4096) {
      throw httpError(400, "A sign-in challenge is required.");
    }
    const { refreshToken, ...body } = await verifyLoginPin({ pinToken, pin: readPin(pin) },
      { ip: req.ip ?? "", userAgent: req.get("user-agent") ?? "" });
    if (refreshToken) setRefreshCookie(res, refreshToken, body.refreshExpiresAt);
    res.json(body);
  } catch (err) { next(err); }
}
