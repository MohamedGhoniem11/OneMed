import { Router } from "express";
import { ROLES } from "../constants/roles.js";
import { authenticate, requireRole } from "../middleware/auth.js";
import { authLimiter } from "../middleware/rate-limit.js";
import { getStore } from "../store/index.js";
import { accountSummary, changeManagedAccount, issueStaffInvite } from "../services/admin-accounts.service.js";
import { httpError } from "../utils/http-error.js";
import { issueAccountRecovery } from "../services/account-recovery.service.js";
import { listRecoveryRequests, reviewRecoveryRequest } from "../services/recovery-requests.service.js";
import { parseLimit } from "../utils/query.js";

const router = Router();
router.use(authenticate, requireRole("admin"));
router.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

const action = (run) => (req, res, next) => Promise.resolve().then(() => run(req, res)).catch(next);

async function listAccounts(input, res, { search = false } = {}) {
  const allowed = new Set(["role", "status", "limit", ...(search ? ["q", "startAfter"] : [])]);
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some(key => !allowed.has(key))) {
    throw httpError(400, "Invalid account search filters");
  }
  const { role, status, q, startAfter } = input;
  if ((role !== undefined && !ROLES.includes(role)) ||
      (status !== undefined && !["active", "inactive", "pending_verification", "disabled"].includes(status)) ||
      (q !== undefined && (typeof q !== "string" || q.length > 120)) ||
      (startAfter !== undefined && (typeof startAfter !== "string" || !/^[a-zA-Z0-9_-]{1,160}$/.test(startAfter)))) {
    throw httpError(400, "Invalid account search filters");
  }
  const where = [];
  if (role) where.push({ field: "role", op: "==", value: role });
  if (status) where.push({ field: "status", op: "==", value: status });
  const term = (q ?? "").trim().toLowerCase();
  const limit = parseLimit(input.limit);
  const users = [];
  let cursor = startAfter ?? null;
  // Bound read work per response even for low-selectivity searches; a non-null
  // cursor may therefore be returned with a short or empty filtered page.
  for (let page = 0; page < 8; page++) {
    const result = await getStore().query("users", { where, limit: term ? 100 : limit, startAfter: cursor });
    for (const row of result.items) {
      const match = !term || [row.name, row.email].some(value => typeof value === "string" && value.toLowerCase().includes(term));
      if (match) users.push(accountSummary(row));
      if (users.length === limit) {
        const hasMore = row.id !== result.items.at(-1)?.id || Boolean(result.nextCursor);
        return res.json({ users, nextCursor: hasMore ? row.id : null });
      }
    }
    cursor = result.nextCursor;
    if (!cursor) break;
  }
  return res.json({ users, nextCursor: cursor });
}

router.get("/", action((req, res) => listAccounts(req.query, res)));
router.post("/search", action((req, res) => {
  if (Object.keys(req.query).length) throw httpError(400, "Search terms must be provided in the request body");
  return listAccounts(req.body, res, { search: true });
}));

router.post("/invites", authLimiter, action(async (req, res) => {
  const role = req.body?.role;
  if (!["hospital_admin", "lab_staff", "pharmacy"].includes(role)) throw httpError(400, "Select a non-clinical organization role");
  const invite = await issueStaffInvite({ ...req.body, actor: req.user });
  res.status(201).json(invite);
}));

function command(req, extraFields = []) {
  const fields = ["accountId", ...extraFields];
  if (Object.keys(req.query).length || !req.body || typeof req.body !== "object" ||
      Array.isArray(req.body) || Object.keys(req.body).some(key => !fields.includes(key)) ||
      typeof req.body.accountId !== "string" || !/^[\w-]{1,160}$/.test(req.body.accountId)) {
    throw httpError(400, "Provide a valid account reference in the request body");
  }
  return req.body;
}

for (const kind of ["password", "pin"]) {
  router.post("/" + kind + "-reset", authLimiter, action(async (req, res) => {
    const input = command(req, ["currentPassword", "reason"]);
    res.status(201).json(await issueAccountRecovery(kind, req.userRecord, req.session, input));
  }));
}

router.get("/recovery-requests", action(async (req, res) => {
  res.json(await listRecoveryRequests(req.query));
}));
router.post("/recovery-requests/review", authLimiter, action(async (req, res) => {
  if (Object.keys(req.query).length) throw httpError(400, "Recovery details must be sent in the request body.");
  res.json(await reviewRecoveryRequest(req.userRecord, req.session, req.body));
}));

router.post("/status", action(async (req, res) => {
  const { accountId, status } = command(req, ["status"]);
  if (!["active", "inactive"].includes(status)) throw httpError(400, "Status must be active or inactive");
  const user = await changeManagedAccount(req.user.uid, accountId, { status });
  res.json({ user });
}));

router.post("/organization-admin", action(async (req, res) => {
  const { accountId, organizationId, role } = command(req, ["organizationId", "role"]);
  if (!["hospital_admin", "lab_staff", "pharmacy"].includes(role) ||
      typeof organizationId !== "string" || !/^[\w-]{1,160}$/.test(organizationId)) {
    throw httpError(400, "Select an organization and matching role");
  }
  const user = await changeManagedAccount(req.user.uid, accountId, { organizationId, expectedRole: role });
  res.json({ user });
}));

export default router;
