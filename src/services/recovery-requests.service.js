import { createHash, createHmac, randomBytes } from "node:crypto";
import { ipKeyGenerator } from "express-rate-limit";
import { getJwtSecret } from "../auth/jwt-secret.js";
import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";
import { parseLimit } from "../utils/query.js";
import { accountSummary } from "./admin-accounts.service.js";
import { appendAudit } from "./audit.service.js";
import { MFA_POLICY_REF, MFA_RECORD, assertCurrent, policyFor } from "./mfa-policy.service.js";

const REQUESTS = "accountRecoveryRequests";
const LIMITS = "accountRecoveryRequestBudgets";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const STATUS_LIFETIME = 14 * DAY;
const KINDS = new Set(["password", "pin", "both"]);
const STATES = new Set(["pending", "resolved", "dismissed"]);
const ID_PATTERN = /^\d{13}-[0-9a-f]{64}$/;
const missingCode = () => httpError(404, "This request reference is unavailable.");
const limited = () => httpError(429, "Too many requests. Try again later.");

function bodyFields(input, accepted) {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some(key => !accepted.includes(key))) throw httpError(400, "Invalid recovery request.");
}

function emailAddress(input) {
  if (typeof input !== "string" || input.length > 254 || Array.from(input).some(char => char.codePointAt(0) < 32 || char.codePointAt(0) === 127)) {
    throw httpError(400, "Enter your account email address.");
  }
  const email = input.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/u.test(email)) throw httpError(400, "Enter your account email address.");
  return email;
}

function keyed(family, value) {
  // The persisted rate-limit keys must not include raw IP addresses or email
  // addresses (or trivially brute-forcible unsalted hashes of those values).
  return createHmac("sha256", getJwtSecret()).update("onemed/recovery-request-budget/v1\0" + family + "\0" + value).digest("hex");
}

function reserve(row, now, limit, window) {
  const inWindow = row?.until > now;
  const count = inWindow ? row.count : 0;
  if (count >= limit) throw limited();
  const until = inWindow ? row.until : now + window;
  return { count: count + 1, until, expiresAt: new Date(until + DAY) };
}

function codeRef(statusCode) {
  if (typeof statusCode !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(statusCode)) throw missingCode();
  const bytes = Buffer.from(statusCode, "base64url");
  if (bytes.length !== 32 || bytes.toString("base64url") !== statusCode) throw missingCode();
  const timestamp = bytes.readUIntBE(0, 6);
  if (timestamp > Date.now() + 120_000 || !(timestamp > Date.now() - STATUS_LIFETIME)) throw missingCode();
  // Prefix by creation time for a FIFO query using just the state single-field
  // index and implicit document-ID tie break. Only the hash is stored, not the
  // status capability itself (26 random bytes / 208 bits of entropy).
  const key = createHash("sha256").update(statusCode).digest("hex");
  return [REQUESTS, String(timestamp).padStart(13, "0") + "-" + key];
}

function newCode(now) {
  const bytes = randomBytes(32);
  bytes.writeUIntBE(now, 0, 6);
  return bytes.toString("base64url");
}

export async function submitRecoveryRequest(input, ip) {
  bodyFields(input, ["email", "kind"]);
  const email = emailAddress(input.email);
  if (!KINDS.has(input.kind)) throw httpError(400, "Choose password, PIN or both.");
  const now = Date.now(), statusCode = newCode(now);
  const network = ipKeyGenerator(typeof ip === "string" && ip.length <= 120 ? ip : "unknown");
  // The same admission rules apply to every email, including addresses absent
  // from OneMed. Do not look up any account or contact the identity provider here.
  const refs = [codeRef(statusCode), [LIMITS, "global-hour"], [LIMITS, "global-day"],
    [LIMITS, "ip-" + keyed("ip", network)], [LIMITS, "email-" + keyed("email", email)]];
  await getStore().patchTogether(refs, (existing, hourly, daily, ipRow, address) => {
    if (existing) throw httpError(503, "Request could not be received.");
    return [{ email, kind: input.kind, state: "pending", createdAt: new Date(now), updatedAt: new Date(now),
      expiresAt: new Date(now + STATUS_LIFETIME) },
    reserve(hourly, now, 120, HOUR), reserve(daily, now, 500, DAY),
    reserve(ipRow, now, 12, HOUR), reserve(address, now, 3, DAY)];
  });
  return { accepted: true, statusCode };
}

export async function recoveryRequestStatus(input) {
  bodyFields(input, ["statusCode"]);
  const row = await getStore().get(...codeRef(input.statusCode));
  if (!row || !STATES.has(row.state) || !(new Date(row.expiresAt).getTime() > Date.now())) throw missingCode();
  // Both review outcomes return exactly the same public state. A valid
  // status reference is never proof of account ownership or a reset bearer.
  return { state: row.state === "pending" ? "received" : "closed" };
}

function present(row, account = null) {
  return { id: row.id, email: row.email, kind: row.kind, state: row.state,
    createdAt: row.createdAt, updatedAt: row.updatedAt, account };
}

export async function listRecoveryRequests(filters) {
  bodyFields(filters, ["state", "startAfter", "limit"]);
  const state = filters.state ?? "pending";
  if (!STATES.has(state) || (filters.startAfter !== undefined &&
      (typeof filters.startAfter !== "string" || !ID_PATTERN.test(filters.startAfter))) ||
      (filters.limit !== undefined && (typeof filters.limit !== "string" || !/^\d{1,3}$/.test(filters.limit)))) {
    throw httpError(400, "Invalid recovery queue filters.");
  }
  const store = getStore();
  const { items, nextCursor } = await store.query(REQUESTS, {
    where: [{ field: "state", op: "==", value: state }],
    startAfter: filters.startAfter,
    limit: parseLimit(filters.limit, { fallback: 20, max: 50 }),
  });
  // Exactly match a unique normalized account email *only in an authorized
  // platform-admin view*. A match is a directory hint, not verified identity.
  const requests = await Promise.all(items.map(async row => {
    const { items: users } = await store.query("users", { where: [{ field: "email", op: "==", value: row.email }], limit: 2 });
    return present(row, users.length === 1 ? accountSummary(users[0]) : null);
  }));
  return { requests, nextCursor };
}

export async function reviewRecoveryRequest(operator, session, input) {
  bodyFields(input, ["requestId", "decision"]);
  if (typeof input.requestId !== "string" || !ID_PATTERN.test(input.requestId) ||
      !["resolved", "dismissed"].includes(input.decision)) throw httpError(400, "Choose a valid recovery request and outcome.");
  if (!operator?.id || operator.role !== "admin" || !session?.id) throw httpError(403, "Platform administrator required.");
  const [, , , , request] = await getStore().patchTogether([
    ["users", operator.id], ["authSessions", session.id], MFA_POLICY_REF, [MFA_RECORD, operator.id], [REQUESTS, input.requestId],
  ], (current, live, policy, factor, row) => {
    if (current?.role !== "admin" || current.disabled === true) throw httpError(403, "Platform administrator required.");
    assertCurrent(current, operator, live, policyFor(policy), factor);
    if (!row) throw httpError(404, "Recovery request not found.");
    if (row.state !== "pending") throw httpError(409, "This recovery request was already reviewed.");
    return [null, null, null, null, { state: input.decision, updatedAt: new Date(), reviewedBy: operator.id }];
  });
  // Closing an appeal never issues any reset receipt, changes an account,
  // or informs an anonymous caller which account (if any) was matched.
  await appendAudit({ actorId: operator.id, actorRole: "admin", action: "recovery_request_" + input.decision,
    resourceType: "auth", resourceId: input.requestId }).catch(() => console.error("[audit] recovery queue review failed"));
  return { request: present(request) };
}
