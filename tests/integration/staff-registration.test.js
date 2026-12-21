import { beforeAll, describe, expect, it } from "vitest";
import { getIdp } from "../../src/auth/index.js";
import { getStore } from "../../src/store/index.js";
import { api, assertNoStore, bearer, fixtureAccount, fixtureHospital, fixtureSession, receiptToken } from "../fixtures/plan08-admin.js";

const path = "/api/staff-registration";
const adminPath = "/api/admin/staff-registration/requests";
const base = { role: "hospital_admin", organizationId: "application_hospital", email: "fictional-applicant@example.test",
  nameEn: "Nada Samir", nameAr: "\u0646\u062f\u0649 \u0633\u0645\u064a\u0631" };
const password = "Synthetic-fixture.2026!";
let staff;
let admin;

beforeAll(async () => {
  const org = await fixtureHospital(base.organizationId, "Synthetic hospital");
  await getStore().update("institutions", org.id, { limits: { maxStaff: 20 } });
  await getStore().set("institutions", "application_lab", {
    type: "laboratory", name: "Synthetic lab", organizationType: "lab", organizationStatus: "active",
  });
  await getStore().set("pharmacies", "application_pharmacy", {
    name: "Synthetic pharmacy", organizationType: "pharmacy", organizationStatus: "active",
  });
  await getStore().set("institutions", "application_private_hospital", {
    type: "hospital", name: "Inactive synthetic hospital", organizationType: "hospital", organizationStatus: "suspended",
  });
  admin = bearer(await fixtureSession(await fixtureAccount("application_platform_admin", "admin")));
  staff = bearer(await fixtureSession(await fixtureAccount("application_hospital_admin", "hospital_admin", {
    institutionId: org.id, organizationAdmin: true,
  })));
});

const submit = (details = {}) => api.post(path + "/requests").send({ ...base, ...details });
const lookup = (receipt) => api.post(path + "/status").send({ receipt });
const find = async (email) => {
  const { body } = await api.get(adminPath).set(admin).expect(200);
  return body.items.find(item => item.email === email);
};

describe("Staff registration applications", () => {
  it("projects only the matching active organization directory and rejects bad fields or privileged roles", async () => {
    const directory = await api.get(path + "/organizations?role=hospital_admin").expect(200);
    assertNoStore(directory);
    expect(directory.body.items).toContainEqual({ id: base.organizationId, name: "Synthetic hospital", city: "Synthetic City" });
    expect(directory.body.items.some(row => row.id === "application_private_hospital")).toBe(false);
    expect(directory.body.items.some(row => row.id === "application_lab")).toBe(false);
    await api.get(path + "/organizations?role=admin").expect(400);
    await submit({ organizationId: "application_lab" }).expect(400);
    await submit({ role: "admin" }).expect(400);
    await submit({ role: "doctor" }).expect(400);
    await submit({ password }).expect(400);
    await submit({ nameAr: "Mixed English" }).expect(400);
  });

  it("keeps an application private and creates the correct bilingual account only on invite acceptance", async () => {
    const request = await submit().expect(201);
    assertNoStore(request);
    expect(Object.keys(request.body).sort()).toEqual(["expiresAt", "receipt"]);
    const { receipt } = request.body;
    expect(receipt).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await getStore().get("staffRegistrationReceipts", receipt)).toBeNull();
    expect(await getIdp().getUserByEmail(base.email)).toBeFalsy();
    const pending = await lookup(receipt).expect(200);
    assertNoStore(pending);
    expect(pending.body).toEqual({ status: "pending", reason: null });
    await lookup("a".repeat(43)).expect(410);
    await api.post(path + "/status?receipt=" + receipt).send({}).expect(400);
    await api.get(adminPath).expect(401);
    await api.get(adminPath).set(staff).expect(403);
    const row = await find(base.email);
    expect(row).toMatchObject({ email: base.email, nameEn: base.nameEn, nameAr: base.nameAr });
    await api.post(adminPath + "/" + row.id + "/approve").set(staff).send({}).expect(403);
    const approve = () => api.post(adminPath + "/" + row.id + "/approve").set(admin).send({});
    const outcomes = await Promise.all([approve(), approve()]);
    expect(outcomes.map(response => response.status).sort()).toEqual([201, 409]);
    const approved = outcomes.find(response => response.status === 201);
    assertNoStore(approved);
    expect((await lookup(receipt).expect(200)).body).toEqual({ status: "approved", reason: null });
    expect(await getIdp().getUserByEmail(base.email)).toBeFalsy();
    await api.post("/api/auth/accept-invite").send({ token: receipt, password }).expect(410);
    const token = receiptToken(approved.body);
    const accept = () => api.post("/api/auth/accept-invite").send({ token, password });
    await accept().expect(200);
    await accept().expect(410);
    const user = await getIdp().getUserByEmail(base.email);
    expect(await getStore().get("users", user.uid)).toMatchObject({
      role: base.role, institutionId: base.organizationId, nameEn: base.nameEn, nameAr: base.nameAr, emailVerified: false,
    });
  });

  it("shows only the applicant's decline reason and does not allow reversing a decision", async () => {
    const email = "declined-fictional@example.test";
    const { body } = await submit({ role: "lab_staff", organizationId: "application_lab", email }).expect(201);
    const row = await find(email);
    const reason = "Organization could not verify this request.";
    await api.post(adminPath + "/" + row.id + "/decline").set(admin).send({ reason: "x".repeat(501) }).expect(400);
    await api.post(adminPath + "/" + row.id + "/decline").set(admin).send({ reason }).expect(200);
    expect((await lookup(body.receipt).expect(200)).body).toEqual({ status: "declined", reason });
    await api.post(adminPath + "/" + row.id + "/approve").set(admin).send({}).expect(409);
    expect(await getIdp().getUserByEmail(email)).toBeFalsy();
  });

  it("supports an authorized direct platform invitation and blocks failed approvals from changing state", async () => {
    const org = await fixtureHospital("application_suspension_race", "May become unavailable");
    const email = "suspension-fictional@example.test";
    const { body } = await submit({ email, organizationId: org.id }).expect(201);
    const row = await find(email);
    await getStore().update("institutions", org.id, { organizationStatus: "pending" });
    await api.post(adminPath + "/" + row.id + "/approve").set(admin).send({}).expect(403);
    expect((await lookup(body.receipt).expect(200)).body.status).toBe("pending");

    const pharmacyInvite = { ...base, role: "pharmacy", organizationId: "application_pharmacy", email: "manual-direct@example.test" };
    const direct = () => api.post("/api/admin/accounts/invites").set(admin);
    await direct().send({ ...pharmacyInvite, role: "admin" }).expect(400);
    const invite = await direct().send(pharmacyInvite).expect(201);
    await api.post("/api/auth/accept-invite").send({ token: receiptToken(invite.body), password }).expect(200);
    const pharmacy = await getIdp().getUserByEmail(pharmacyInvite.email);
    expect(await getStore().get("users", pharmacy.uid)).toMatchObject({ role: "pharmacy", nameAr: base.nameAr });
  });
});
