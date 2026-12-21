import crypto from "node:crypto";
import { getStore } from "../store/index.js";
import { parseLimit } from "../utils/query.js";
import {
  AUDIT_VERSION, auditEventAction, auditEventType, auditReference, auditRole, eventMetadata, isAuditReference,
} from "./audit-fields.js";

export { auditReference } from "./audit-fields.js";

const COLLECTION = "accessLog";
const GENESIS = "GENESIS";
const MAX_CHAIN_PAGE = 500;
const wearableActions = ["emergency_page_viewed", "nfc_scanned", "nfc_identification", "emergency_override"];

function canonical(value) {
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") {
    const keys = Object.keys(value).filter((key) => value[key] !== undefined).sort();
    return "{" + keys.map((key) => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
  }
  return JSON.stringify(value ?? null);
}

function hashEntry(prevHash, payload) {
  return crypto.createHash("sha256").update(prevHash + "\n" + canonical(payload)).digest("hex");
}

function requestAction({ method, path }) {
  return (method.toLowerCase() + "_" + path.replace(/^\/api\/?/, "").replace(/[^a-z0-9]+/gi, "_"))
    .replace(/_+$/, "").toLowerCase().slice(0, 80);
}

function cleanRequest(input) {
  if (!input || !["GET", "POST", "PATCH", "PUT", "DELETE"].includes(input.method) ||
      typeof input.path !== "string" || !/^\/api(?:\/(?:[a-z][a-z0-9-]*|:[A-Za-z][A-Za-z0-9]*))*\/?$/.test(input.path) ||
      input.path.length > 140 || !Number.isInteger(input.status) || input.status < 100 || input.status > 599) {
    return null;
  }
  return { method: input.method, path: input.path, status: input.status };
}

function safeFields(entry, request) {
  const resourceType = auditEventType(entry.resourceType);
  const safeRequest = cleanRequest(request);
  return {
    version: AUDIT_VERSION, actorId: auditReference("actor", entry.actorId),
    actorRole: auditRole(entry.actorRole),
    action: safeRequest ? requestAction(safeRequest) : auditEventAction(entry.action),
    resourceType, resourceId: auditReference("resource:" + resourceType, entry.resourceId),
    patientId: auditReference("patient", entry.patientId),
    tenantId: auditReference("tenant", entry.tenantId),
    metadata: safeRequest ?? eventMetadata(entry.metadata),
  };
}

// Sequential appends preserve the chain in a single process. Multi-writer
// Firestore atomicity is an existing deployment constraint, not implied here.
let appendQueue = Promise.resolve();

async function appendNow(store, entry) {
  const { items } = await store.query(COLLECTION, {
    orderBy: [{ field: "seq", direction: "desc" }],
    limit: 1,
  });
  const previous = items[0] ?? null;
  const seq = (previous?.seq ?? 0) + 1;
  const prevHash = previous?.hash ?? GENESIS;
  const payload = { seq, ...entry, createdAt: new Date() };
  return store.add(COLLECTION, { ...payload, prevHash, hash: hashEntry(prevHash, payload) });
}

async function enqueueAudit(entry, request) {
  const store = getStore();
  const safe = safeFields(entry, request);
  const task = appendQueue.then(() => appendNow(store, safe));
  appendQueue = task.catch(() => {});
  return task;
}

export function appendAudit(entry) {
  if (!entry?.action) throw new Error("Audit entry requires an action");
  return enqueueAudit(entry);
}

/** Only audit middleware calls this with Express's registered route template. */
export function appendRequestAudit(entry, request) {
  return enqueueAudit(entry, request);
}

export function auditRequest(req, entry) {
  return appendAudit({
    ...entry,
    actorId: Object.hasOwn(entry, "actorId") ? entry.actorId : req.user?.uid,
    actorRole: Object.hasOwn(entry, "actorRole") ? entry.actorRole : req.user?.role,
    tenantId: req.affiliation?.institutionId,
  });
}

async function allEntries() {
  const store = getStore();
  const entries = [];
  let cursor = null;
  for (;;) {
    const page = await store.query(COLLECTION, {
      orderBy: [{ field: "seq", direction: "asc" }],
      limit: MAX_CHAIN_PAGE,
      startAfter: cursor,
    });
    entries.push(...page.items);
    if (!page.nextCursor) break;
    cursor = page.nextCursor;
  }
  return entries;
}

export async function verifyChain() {
  const entries = await allEntries();
  let prevHash = GENESIS;
  let expectedSeq = 1;
  for (const entry of entries) {
    const { id: _id, hash, prevHash: storedPrev, ...payload } = entry;
    if (entry.seq !== expectedSeq) {
      return { valid: false, count: entries.length, brokenAt: entry.id, reason: "sequence gap" };
    }
    if (storedPrev !== prevHash) {
      return { valid: false, count: entries.length, brokenAt: entry.id, reason: "previous hash mismatch" };
    }
    if (hashEntry(prevHash, payload) !== hash) {
      return { valid: false, count: entries.length, brokenAt: entry.id, reason: "entry hash mismatch" };
    }
    prevHash = hash;
    expectedSeq += 1;
  }
  return { valid: true, count: entries.length, brokenAt: null, reason: null };
}

function referenceForView(entry, kind, field) {
  const value = entry[field];
  if (entry.version === AUDIT_VERSION) return isAuditReference(value) ? value : null;
  return auditReference(kind, value);
}

function safeTimestamp(value) {
  const date = typeof value === "string" || value instanceof Date ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function present(entry) {
  // Do not rewrite legacy entries: their original bytes are still required to
  // verify the chain. Their old dynamic paths and free-form fields never leave
  // the restricted backing store through the viewer or report.
  const request = entry.version === AUDIT_VERSION ? cleanRequest(entry.metadata) : null;
  const type = auditEventType(entry.resourceType);
  return {
    id: entry.id, seq: entry.seq,
    actorId: referenceForView(entry, "actor", "actorId"), actorRole: auditRole(entry.actorRole),
    action: request ? requestAction(request) : auditEventAction(entry.action),
    resourceType: type, resourceId: referenceForView(entry, "resource:" + type, "resourceId"),
    patientId: referenceForView(entry, "patient", "patientId"),
    tenantId: referenceForView(entry, "tenant", "tenantId"),
    metadata: request ?? eventMetadata(entry.metadata),
    createdAt: safeTimestamp(entry.createdAt),
    hash: /^[a-f0-9]{64}$/.test(entry.hash) ? entry.hash : null,
    prevHash: entry.prevHash === GENESIS || /^[a-f0-9]{64}$/.test(entry.prevHash) ? entry.prevHash : null,
  };
}

export async function listAudit({ limit, startAfter } = {}) {
  const page = await getStore().query(COLLECTION, {
    orderBy: [{ field: "seq", direction: "desc" }],
    limit: parseLimit(limit),
    startAfter,
  });
  return { ...page, items: page.items.map(present) };
}

function wearableSource(entry) {
  if (entry.action === "emergency_override" || entry.action === "nfc_identification") return "clinician";
  if (entry.action === "nfc_scanned" || entry.metadata?.source === "nfc_link") return "nfc_link";
  return entry.metadata?.source === "qr_link" ? "qr_link" : "unknown";
}

export async function listWearableAccess(patientId) {
  const store = getStore();
  const auditId = auditReference("patient", patientId);
  if (!auditId) return [];
  const query = (subject) => store.query(COLLECTION, {
    where: [
      { field: "patientId", op: "==", value: subject },
      { field: "action", op: "in", value: wearableActions },
    ],
    orderBy: [{ field: "seq", direction: "desc" }],
    limit: 20,
  });
  const [current, legacy] = await Promise.all([query(auditId), query(patientId)]);
  return [...current.items, ...legacy.items]
    .sort((a, b) => b.seq - a.seq).slice(0, 20)
    .map((entry) => ({
      createdAt: safeTimestamp(entry.createdAt), action: auditEventAction(entry.action),
      actorRole: auditRole(entry.actorRole),
      source: wearableSource(entry),
    }));
}

export const auditInternals = { canonical, hashEntry, GENESIS, COLLECTION };
