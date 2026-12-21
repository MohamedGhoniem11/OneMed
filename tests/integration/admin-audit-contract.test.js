import { beforeAll, describe, expect, it } from "vitest";
import { appendAudit } from "../../src/services/audit.service.js";
import { getStore } from "../../src/store/index.js";
import { api, assertNoStore, bearer, fixtureAccount, fixtureSession } from "../fixtures/plan08-admin.js";

let auth;
let patientAuth;
beforeAll(async () => {
  const admin = await fixtureAccount("p08_audit_admin", "admin");
  const patient = await fixtureAccount("p08_audit_patient", "patient");
  auth = bearer(await fixtureSession(admin));
  patientAuth = bearer(await fixtureSession(patient));
  await appendAudit({
    actorId: patient.id, patientId: patient.id, action: "login_failed", resourceType: "auth",
    resourceId: "fixture_resource", metadata: { email: patient.email, displayNote: "Synthetic private note" },
  });
  await appendAudit({ actorRole: "admin", actorId: admin.id, action: "user_activated", resourceType: "user" });
});

describe("Plan 08 privacy-limited platform audit", () => {
  it("filters by class/action, omits clinical identifiers, and exports the matching CSV view", async () => {
    const query = { action: "login_failed", category: "failed_login", limit: 10 };
    const data = await api.get("/api/admin/audit/security").set(auth).query(query).expect(200);
    assertNoStore(data);
    const original = (await getStore().query("accessLog", { where: [{ field: "action", op: "==", value: "login_failed" }], limit: 1 })).items[0];
    expect(data.body.events).toEqual([expect.objectContaining({ action: "login_failed", sequence: original.seq })]);
    expect(data.body.events[0]).not.toHaveProperty("patientId");
    expect(data.body.events[0]).not.toHaveProperty("resourceId");
    expect(data.text).not.toContain("fixture_resource");
    expect(data.text).not.toContain("Synthetic private note");
    const exportResult = await api.get("/api/admin/audit/export").set(auth).query(query).expect(200);
    assertNoStore(exportResult);
    expect(exportResult.headers["content-disposition"]).toContain("onemed-platform-audit.csv");
    expect(exportResult.headers["content-type"]).toContain("text/csv");
    expect(exportResult.text).toContain("login_failed");
    expect(exportResult.text).not.toContain("example.com");
  });

  it("validates windows and pagination, and does not let patient sessions view or export audit", async () => {
    await api.get("/api/admin/audit").set(patientAuth).expect(403);
    await api.get("/api/admin/audit/export").set(patientAuth).expect(403);
    await api.get("/api/admin/audit").set(auth).query({ from: "2026-06-31" }).expect(400);
    const filtered = await api.get("/api/admin/audit").set(auth).query({ actorRole: "admin", limit: 1 }).expect(200);
    expect(filtered.body.events).toHaveLength(1);
    expect(filtered.body.nextCursor).not.toBeNull();
    const next = await api.get("/api/admin/audit").set(auth).query({
      actorRole: "admin", limit: 1, startAfter: filtered.body.nextCursor,
    }).expect(200);
    expect(next.body.events).toHaveLength(1);
    expect(next.body.events[0].sequence).toBeLessThan(filtered.body.events[0].sequence);
  });
});
