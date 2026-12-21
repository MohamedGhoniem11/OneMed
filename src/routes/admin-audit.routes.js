import { Router } from "express";
import { authenticate, requireRole } from "../middleware/auth.js";
import { ROLES } from "../constants/roles.js";
import { adminAuditPage, auditCsv, SECURITY_CLASSES } from "../services/admin-audit.service.js";
import { httpError } from "../utils/http-error.js";
import { parseLimit } from "../utils/query.js";

const router = Router();
const admin = [authenticate, requireRole("admin")];
const allowedFilters = new Set(["limit", "startAfter", "actorRole", "action", "category", "from", "until"]);

function date(value) {
  if (value === undefined) return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z)?$/.test(value)) {
    throw httpError(400, "Dates must be ISO UTC dates or times");
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().substring(0, 10) !== value.substring(0, 10)) {
    throw httpError(400, "Invalid audit date");
  }
  return parsed.toISOString();
}

function filters(query, exporting) {
  const { action, actorRole, category, startAfter } = query;
  if (Object.keys(query).some(key => !allowedFilters.has(key)) ||
      (startAfter !== undefined && (typeof startAfter !== "string" || !/^[\w-]{1,160}$/.test(startAfter))) ||
      (action !== undefined && (typeof action !== "string" || !/^[a-z][a-z0-9_]{0,79}$/.test(action))) ||
      (actorRole !== undefined && ![...ROLES, "system", "public"].includes(actorRole)) ||
      (category !== undefined && !SECURITY_CLASSES.has(category))) {
    throw httpError(400, "Invalid audit log filters");
  }
  const from = date(query.from);
  const until = date(query.until);
  if (from && until && from >= until) throw httpError(400, "Audit start must precede the exclusive end");
  return { action, actorRole, category, startAfter, from, until,
    limit: parseLimit(query.limit, { fallback: exporting ? 500 : 30, max: exporting ? 500 : 100 }) };
}

function handle({ exportCsv = false, security = false } = {}) {
  return async (req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    try {
      const page = await adminAuditPage({ ...filters(req.query, exportCsv), security });
      if (!exportCsv) return res.json(page);
      if (page.nextCursor) res.set("X-Next-Cursor", page.nextCursor);
      return res.attachment("onemed-platform-audit.csv").type("text/csv").send(auditCsv(page.events));
    } catch (error) {
      next(error);
    }
  };
}
router.get("/audit/export", admin, handle({ exportCsv: true }));
router.get("/audit/security", admin, handle({ security: true }));
router.get("/audit", admin, handle());

export default router;
