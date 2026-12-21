import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";
import { auditReference } from "./audit-fields.js";

export const DEVICE_PUSH = Object.freeze(["integrationPermissions", "device-push"]);
const CHANGES = "integrationPermissionChanges";

// Missing means never granted. An unreadable or malformed policy is not a grant.
export function devicePushView(row) {
  if (!row) return { allowed: false, revision: 0 };
  if (typeof row.allowed !== "boolean" || !Number.isSafeInteger(row.revision) || row.revision < 1) {
    throw httpError(503, "Integration permission is unavailable");
  }
  return { allowed: row.allowed, revision: row.revision };
}

export async function readDevicePush(store = getStore()) {
  return devicePushView(await store.get(...DEVICE_PUSH));
}

export async function updateDevicePush(actorId, body, store = getStore()) {
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some(key => !["allowed", "expectedRevision"].includes(key)) ||
      typeof body.allowed !== "boolean" || !Number.isSafeInteger(body.expectedRevision) ||
      body.expectedRevision < 0 || body.expectedRevision >= Number.MAX_SAFE_INTEGER) {
    throw httpError(400, "Send only the permission and its current revision");
  }

  const { allowed, expectedRevision } = body;
  const revision = expectedRevision + 1;
  const changedAt = new Date();
  const actorRef = auditReference("actor", actorId);
  if (!actorRef) throw httpError(403, "Forbidden");
  const [updated] = await store.patchTogether([
    DEVICE_PUSH, [CHANGES, "device-push-" + revision], ["users", actorId],
  ], (row, receipt, actor) => {
    if (actor?.role !== "admin" || actor.status !== "active") throw httpError(403, "Forbidden");
    const previous = devicePushView(row);
    if (previous.revision !== expectedRevision || receipt) {
      throw httpError(409, "The permission has changed. Refresh before trying again");
    }
    if (previous.allowed === allowed) throw httpError(409, "This permission already has that value");
    // The immutable revision receipt and policy commit together. This record
    // survives even if projecting the action to the usual audit log fails.
    return [{ allowed, revision }, {
      permission: "device-push", revision, previouslyAllowed: previous.allowed, allowed,
      actorRef, changedAt,
    }, null];
  });
  return devicePushView(updated);
}
