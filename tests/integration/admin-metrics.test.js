import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../../src/app.js";
import { createSession } from "../../src/services/session.service.js";
import { getStore } from "../../src/store/index.js";

const headers = {};
beforeAll(async () => {
  const store = getStore();
  for (const role of ["admin", "patient"]) {
    const id = "metrics-test-" + role;
    const user = { id, role, status: "active", email: id + "@example.com" };
    await store.set("users", id, user);
    headers[role] = "Bearer " + (await createSession(user, { mfa: role === "admin" })).accessToken;
  }
});

describe("system-admin metrics routes", () => {
  it("only searches synthetic account identity in a POST body and returns a minimal result", async () => {
    const q = "Synthetic account name marker";
    await getStore().set("users", "metrics-search-fixture", {
      role: "patient", status: "active", name: q, email: "search-fixture@example.com",
      phone: "ignored-private-field", nationalId: "ignored-private-field", medicalNotes: "ignored-private-field",
    });
    const found = await request(app).post("/api/admin/accounts/search")
      .set("Authorization", headers.admin).send({ q, role: "patient", limit: 5 }).expect(200);
    expect(found.body.users).toHaveLength(1);
    expect(found.body.users[0]).toMatchObject({ name: q, role: "patient", status: "active" });
    expect(JSON.stringify(found.body)).not.toContain("ignored-private-field");
    expect(found.headers["cache-control"]).toBe("no-store");
    const rejected = await request(app).get("/api/admin/accounts").set("Authorization", headers.admin).query({ q }).expect(400);
    expect(JSON.stringify(rejected.body)).not.toContain(q);
    const rejectedCursor = await request(app).get("/api/admin/accounts").set("Authorization", headers.admin)
      .query({ startAfter: "metrics-search-fixture" }).expect(400);
    expect(JSON.stringify(rejectedCursor.body)).not.toContain("metrics-search-fixture");
    await request(app).post("/api/admin/accounts/search").set("Authorization", headers.admin)
      .send({ startAfter: "metrics-search-fixture" }).expect(200);
    await request(app).post("/api/admin/accounts/search")
      .set("Authorization", headers.admin).query({ q }).send({}).expect(400);
    await request(app).post("/api/admin/accounts/search")
      .set("Authorization", headers.patient).send({ q }).expect(403);
  });

  it("manages account status and compatible organization assignment using only body references", async () => {
    const store = getStore();
    const patient = "metrics-status-target";
    const candidate = "metrics-assignment-account";
    const organizationId = "metrics-assignment-hospital";
    await store.set("users", patient, { role: "patient", status: "active", email: "status-target@example.com" });
    await store.set("users", candidate, { role: "hospital_admin", status: "active", email: "staff-target@example.com" });
    await store.set("institutions", organizationId, {
      type: "hospital", organizationType: "hospital", organizationStatus: "active", active: true,
    });
    const { body: disabled } = await request(app).post("/api/admin/accounts/status")
      .set("Authorization", headers.admin).send({ accountId: patient, status: "inactive" }).expect(200);
    expect(disabled.user).toMatchObject({ id: patient, role: "patient", status: "inactive" });
    await request(app).post("/api/admin/accounts/status").set("Authorization", headers.admin)
      .send({ accountId: "metrics-test-admin", status: "inactive" }).expect(400);
    await request(app).post("/api/admin/accounts/password-reset").set("Authorization", headers.admin)
      .send({}).expect(400);
    const { body: assigned } = await request(app).post("/api/admin/accounts/organization-admin")
      .set("Authorization", headers.admin).send({ accountId: candidate, organizationId, role: "hospital_admin" }).expect(200);
    expect(assigned.user).toMatchObject({ id: candidate, institutionId: organizationId, organizationAdmin: true });
  });

  it.each(["metrics", "integration-health"])("keeps %s private to system administrators and disables caching", async (leaf) => {
    const url = "/api/admin/" + leaf;
    await request(app).get(url).expect(401);
    await request(app).get(url).set("Authorization", headers.patient).expect(403);
    await request(app).get(url).query({ period: "30" }).set("Authorization", headers.admin).expect(400);
    const { body, headers: responseHeaders } = await request(app).get(url).set("Authorization", headers.admin).expect(200);
    expect(responseHeaders["cache-control"]).toBe("private, no-store");
    expect(JSON.stringify(body)).not.toContain("metrics-test-patient");
    if (leaf === "metrics") expect(body).toMatchObject({ minimumPatients: 5 });
    else expect(body).toMatchObject({ verified: false, mode: "configuration-only" });
  });
});
