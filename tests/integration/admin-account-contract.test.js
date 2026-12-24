import { beforeAll, describe, expect, it } from "vitest";
import { getStore } from "../../src/store/index.js";
import {
  api, assertNoStore, bearer, credential, fixtureAccount, fixtureSession, login, nextCredential, receiptToken,
} from "../fixtures/plan08-admin.js";

let first;
let second;
let patient;
let firstSession;
let secondSession;

beforeAll(async () => {
  first = await fixtureAccount("p08_sys_first", "admin", { withPassword: true });
  second = await fixtureAccount("p08_sys_second", "admin");
  patient = await fixtureAccount("p08_sys_patient", "patient", { withPassword: true });
  firstSession = await fixtureSession(first);
  secondSession = await fixtureSession(second);
});

describe("Plan 08 platform account workflows", () => {
  it("keeps self role and status changes outside ordinary admin account management", async () => {
    const original = await getStore().get("users", first.id);
    await api.get("/api/admin/accounts").set(bearer(firstSession)).expect(200);
    await api.patch("/api/users/" + first.id + "/role")
      .set(bearer(firstSession)).send({ role: "patient" }).expect(400);
    await api.post("/api/admin/accounts/status")
      .set(bearer(firstSession)).send({ accountId: first.id, status: "inactive" }).expect(400);
    expect(await getStore().get("users", first.id)).toMatchObject({ role: original.role, status: original.status });
  });

  it("finishes a non-admin's one-time setup link without changing role and ends their earlier session", async () => {
    const signedIn = await login(patient).expect(200);
    const previousSession = signedIn.body.accessToken;
    await api.get("/api/notifications").set(bearer(previousSession)).expect(200);

    const start = () => api.post("/api/admin/accounts/password-reset")
      .set(bearer(firstSession)).send({ accountId: patient.id, currentPassword: credential, reason: "forgotten" }).expect(201);
    const firstReceipt = await start();
    const latestReceipt = await start();
    assertNoStore(firstReceipt);
    assertNoStore(latestReceipt);
    const superseded = receiptToken(firstReceipt.body);
    const current = receiptToken(latestReceipt.body);
    expect(superseded !== current, "Each new receipt has a different opaque value").toBe(true);

    const finish = token => api.post("/api/auth/complete-password-reset").send({ token, password: nextCredential });
    await finish(superseded).expect(410);
    const complete = await finish(current).expect(200);
    assertNoStore(complete);
    await finish(current).expect(410);
    await api.get("/api/notifications").set(bearer(previousSession)).expect(401);
    await login(patient).expect(401);
    const newLogin = await login(patient, nextCredential).expect(200);
    expect(newLogin.body.user.role).toBe("patient");
    expect(await getStore().get("users", patient.id)).toMatchObject({ role: "patient", status: "active" });
  });

  it("retains one active system admin when two permitted administrators finish overlapping status changes", async () => {
    const change = (subject, session) => api.post("/api/admin/accounts/status")
      .set(bearer(session)).send({ accountId: subject.id, status: "inactive" });
    const [a, b] = await Promise.all([change(second, firstSession), change(first, secondSession)]);
    expect([a.status, b.status].filter(status => status === 200)).toHaveLength(1);
    const rejected = [a.status, b.status].find(status => status !== 200);
    expect([401, 403, 409]).toContain(rejected);

    const rows = await Promise.all([first, second].map(account => getStore().get("users", account.id)));
    expect(rows.filter(account => account.role === "admin" && account.status === "active")).toHaveLength(1);
    expect(rows.filter(account => account.role === "admin" && account.status === "inactive")).toHaveLength(1);
    const survivorSession = rows[0].status === "active" ? firstSession : secondSession;
    await api.get("/api/admin/accounts").set(bearer(survivorSession)).expect(200);
  });
});
