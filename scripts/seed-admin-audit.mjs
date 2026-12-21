// Local-seed-only fixtures. Never backdate a live audit log or write around
// audit.service from a request path. These rows can only seed an unused log.
import { auditInternals, verifyChain } from "../src/services/audit.service.js";
import { AUDIT_VERSION, auditEventAction, auditEventType, auditReference, auditRole, eventMetadata } from "../src/services/audit-fields.js";

const auditMarker = "demo8_historical_audit_v1";
const refuse = () => Object.assign(new Error("Seed refused: the local audit chain is not valid. Existing data was not reset."), { code: "SEED_REFUSED" });

export async function inspectSeedAudit(store) {
  if (store.kind !== "local") throw refuse();
  const existing = await verifyChain();
  if (!existing.valid) throw refuse();
  return existing.count === 0 && !(await store.get("seedRuns", auditMarker));
}

export async function seedAdminAudit(store, events) {
  if (!(await inspectSeedAudit(store))) return 0;
  let prevHash = auditInternals.GENESIS;
  const ordered = [...events].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const written = ordered.map((event, index) => {
    const resourceType = auditEventType(event.resourceType);
    const payload = {
      seq: index + 1, version: AUDIT_VERSION, createdAt: event.createdAt,
      action: auditEventAction(event.action), resourceType,
      actorRole: auditRole(event.actorRole), actorId: auditReference("actor", event.actorId),
      patientId: auditReference("patient", event.patientId), tenantId: auditReference("tenant", event.tenantId),
      resourceId: event.patientId ? auditReference("resource:" + resourceType, event.id) : null,
      metadata: eventMetadata(event.metadata),
    };
    const hash = auditInternals.hashEntry(prevHash, payload);
    const result = { ...payload, hash, prevHash };
    prevHash = hash;
    return result;
  });
  const refs = written.map((_, index) => [auditInternals.COLLECTION, "demo8_history_" + String(index + 1).padStart(4, "0")]);
  refs.push(["seedRuns", auditMarker]);
  await store.patchTogether(refs, (...existing) => {
    if (existing.some(Boolean)) throw refuse();
    return [...written, { seeded: true, count: written.length }];
  });
  if (!(await verifyChain()).valid) throw refuse();
  return written.length;
}
