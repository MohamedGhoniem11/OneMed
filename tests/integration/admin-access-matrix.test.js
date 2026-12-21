import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../../src/app.js";
import { ROLES } from "../../src/constants/roles.js";
import { createSession } from "../../src/services/session.service.js";
import { getStore } from "../../src/store/index.js";

const hospitalId = "matrix-hospital";
const labId = "matrix-lab";
const pharmacyId = "matrix-pharmacy";
const tokens = new Map();

beforeAll(async () => {
  const store = getStore();
  const organization = (name, type, organizationType) => ({
    name, type, organizationType, organizationStatus: "active", active: true, verified: true,
    city: "Synthetic city", address: "Synthetic address",
  });
  await store.set("institutions", hospitalId, organization("Synthetic matrix hospital", "hospital", "hospital"));
  await store.set("institutions", labId, organization("Synthetic matrix lab", "laboratory", "lab"));
  await store.set("pharmacies", pharmacyId, {
    ...organization("Synthetic matrix pharmacy", "pharmacy", "pharmacy"),
    institutionId: pharmacyId, status: "approved",
  });
  const institutions = { hospital_admin: hospitalId, lab_staff: labId, pharmacy: pharmacyId };
  for (const role of ROLES) {
    const id = "matrix-" + role;
    const user = await store.set("users", id, {
      role, status: "active", name: "Synthetic matrix " + role, email: id + "@example.com",
      ...(institutions[role] ? { institutionId: institutions[role] } : {}),
      ...(role === "hospital_admin" ? { organizationAdmin: true } : {}),
    });
    if (role === "doctor") await store.set("doctors", id, { verified: true, active: true });
    tokens.set(role, (await createSession(user, { mfa: role === "admin" })).accessToken);
  }
});

// These are standard list, empty-filter search and view actions only.
// All access decisions run through the exact application router.
const hospital = [
  ["get", "/profile"], ["get", "/analytics"], ["get", "/doctors"], ["post", "/doctors/search"],
  ["get", "/patients"], ["post", "/patients/search"], ["get", "/departments"],
  ["get", "/staff"], ["get", "/audit"],
].map(([method, path]) => [method, "/api/hospital-admin" + path]);
const platform = [
  ["get", "/metrics"], ["get", "/integration-health"], ["get", "/integration-permissions/device-push"], ["get", "/organizations"],
  ["get", "/organizations/hospital/" + hospitalId], ["get", "/pharmacies"],
  ["get", "/accounts"], ["post", "/accounts/search"], ["get", "/audit"],
  ["get", "/audit/security"], ["get", "/audit/export"],
].map(([method, path]) => [method, "/api/admin" + path]);

function call(method, path, role, body = {}) {
  const req = request(app)[method](path);
  if (role) req.set("Authorization", "Bearer " + tokens.get(role));
  return method === "post" ? req.send(body) : req;
}

function expectStaticDenial(response, status, reason) {
  expect(response.status).toBe(status);
  expect(response.body).toEqual({ message: reason, requestId: expect.any(String) });
  expect(response.headers["content-disposition"]).toBeUndefined();
}

function checkGroup(name, audience, routes) {
  describe(name, () => {
    it.each(routes)("%s %s only serves its own admin role", async (method, path) => {
      const accepted = await call(method, path, audience);
      expect(accepted.status).toBe(200);
      expect(accepted.headers["cache-control"]).toMatch(/\bno-store\b/);
      expectStaticDenial(await call(method, path), 401, "Missing token");
      for (const role of ROLES) {
        if (role !== audience) expectStaticDenial(await call(method, path, role), 403, "Forbidden");
      }
    });
  });
}

checkGroup("Hospital operational reads", "hospital_admin", hospital);
checkGroup("Platform governance reads", "admin", platform);

it("only lets a system administrator change OneMed's optional push policy", async () => {
  for (const role of [null, ...ROLES.filter(role => role !== "admin")]) {
    const req = request(app).patch("/api/admin/integration-permissions/device-push");
    if (role) req.set("Authorization", "Bearer " + tokens.get(role));
    const response = await req.send({ allowed: true, expectedRevision: 0 });
    expectStaticDenial(response, role ? 403 : 401, role ? "Forbidden" : "Missing token");
    expect(response.headers["cache-control"]).toBe("private, no-store");
  }
});

describe("Administration is not individual clinical access", () => {
  it.each([
    ["get", "/api/records"], ["get", "/api/prescriptions"], ["get", "/api/messages/conversations"],
    ["post", "/api/analytics/dashboard/records"], ["post", "/api/reports/dashboard-history", { format: "pdf" }],
  ])("%s %s is not available to either administrative role", async (method, path, body) => {
    for (const role of ["hospital_admin", "admin"]) {
      expectStaticDenial(await call(method, path, role, body), 403, "Forbidden");
    }
  });
});
