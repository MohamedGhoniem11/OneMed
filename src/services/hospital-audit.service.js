import { getStore } from "../store/index.js";
import { parseLimit } from "../utils/query.js";
import { httpError } from "../utils/http-error.js";
import { auditRole, auditReference, eventMetadata } from "./audit-fields.js";
import { HOSPITAL_AUDIT_EVENTS } from "./hospital-audit-events.js";
import { safeDate } from "./hospital-population.service.js";

export async function hospitalAudit(context, query) {
  const store = getStore();
  const tenantId = auditReference("tenant", context.hospitalId);
  const actions = query.action ? [query.action] : HOSPITAL_AUDIT_EVENTS;
  if (query.cursor) {
    const row = await store.get("accessLog", query.cursor);
    if (row?.tenantId !== tenantId || !actions.includes(row.action)) {
      throw httpError(400, "The page cursor is no longer current");
    }
  }
  const { items, nextCursor } = await store.query("accessLog", {
    where: [
      { field: "tenantId", op: "==", value: tenantId },
      { field: "action", op: "in", value: actions },
    ],
    orderBy: [{ field: "seq", direction: "desc" }],
    limit: parseLimit(query.limit, { fallback: 25 }), startAfter: query.cursor,
  });
  return {
    events: items.map((row) => ({
      action: row.action, actorRole: auditRole(row.actorRole), createdAt: safeDate(row.createdAt),
      status: eventMetadata(row.metadata)?.status ?? null,
    })),
    nextCursor,
  };
}
