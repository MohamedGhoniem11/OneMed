import { beforeAll, describe, expect, it } from "vitest";
import { getStore } from "../../src/store/index.js";
import { api, bearer, fixtureAccount, fixtureSession, login } from "../fixtures/plan08-admin.js";

const registry = "/api/admin/organizations";
const profile = (name) => ({ name, city: "Synthetic City", address: "Synthetic business address", licenseNumber: "FIXTURE-LICENSE" });
const path = (type, id) => registry + "/" + type + "/" + id;
let admin;

beforeAll(async () => { admin = bearer(await fixtureSession(await fixtureAccount("fixture-organization-admin", "admin"))); });

const transition = (type, id, expectedStatus, status) => api.patch(path(type, id) + "/status")
  .set(admin).send({ expectedStatus, status });

async function create(type, firstAdminUserId, fields = {}) {
  const { body } = await api.post(registry).set(admin).send({
    type, firstAdminUserId, profile: { ...profile("Synthetic " + type), ...fields },
  }).expect(201);
  return body.organization;
}

describe("canonical organization registry and lifecycle", () => {
  it("atomically delegates a pending laboratory to an existing compatible and unaffiliated manager", async () => {
    const candidate = await fixtureAccount("fixture-lab-manager", "lab_staff", { withPassword: true });
    const ordinary = bearer(await fixtureSession(await fixtureAccount("fixture-org-role-boundary", "patient")));
    await api.get(registry).set(ordinary).expect(403);
    const laboratory = await create("lab", candidate.id);
    expect(laboratory).toMatchObject({ type: "lab", status: "pending", permissionFlags: { manageStaff: false } });
    expect(await getStore().get("users", candidate.id)).toMatchObject({
      role: "lab_staff", institutionId: laboratory.id, organizationAdmin: true,
    });
    await login(candidate).expect(403);
    await api.post(registry).set(admin).send({
      type: "lab", profile: profile("Synthetic other lab"), firstAdminUserId: candidate.id,
    }).expect(409);

    const approved = await transition("lab", laboratory.id, "pending", "active").expect(200);
    expect(approved.body.organization.status).toBe("active");
    await login(candidate).expect(200);
    const edited = await api.patch(path("lab", laboratory.id)).set(admin).send({ city: "Updated Synthetic City" }).expect(200);
    expect(edited.body.organization.profile.city).toBe("Updated Synthetic City");
    const limits = await api.patch(path("lab", laboratory.id) + "/permissions")
      .set(admin).send({ flags: { manageStaff: true }, limits: { maxStaff: 4 } }).expect(200);
    expect(limits.body.organization).toMatchObject({ permissionFlags: { manageStaff: true }, limits: { maxStaff: 4 } });
    await transition("lab", laboratory.id, "pending", "suspended").expect(409);
    const list = await api.get(registry).set(admin).query({ type: "lab", status: "active", limit: 1 }).expect(200);
    expect(list.body.organizations.map(row => row.id)).toContain(laboratory.id);
  });

  it("does not soft-remove an active hospital until its consenting roster is resolved", async () => {
    const candidate = await fixtureAccount("fixture-org-hospital-manager", "hospital_admin");
    const hospital = await create("hospital", candidate.id);
    await transition("hospital", hospital.id, "pending", "active").expect(200);
    const store = getStore();
    await store.set("hospitalEnrollments", "fixture-org-active-enrollment", {
      hospitalId: hospital.id, patientId: "fixture-org-roster-patient", patientAgreed: true, state: "active",
    });
    await transition("hospital", hospital.id, "active", "removed_soft").expect(409);
    await transition("hospital", hospital.id, "active", "suspended").expect(200);
    await transition("hospital", hospital.id, "suspended", "removed_soft").expect(409);
    await store.update("hospitalEnrollments", "fixture-org-active-enrollment", { state: "ended" });

    const removed = await transition("hospital", hospital.id, "suspended", "removed_soft").expect(200);
    expect(removed.body.organization.status).toBe("removed_soft");
    expect((await store.get("institutions", hospital.id)).active).toBe(false);
    expect((await store.get("hospitalEnrollments", "fixture-org-active-enrollment")).state).toBe("ended");
    await transition("hospital", hospital.id, "removed_soft", "active").expect(409);
  });

  it("suspends an active pharmacy, blocks staff, preserves the patient's order and sends a generic notice before a switch", async () => {
    const staff = await fixtureAccount("fixture-org-pharmacy-manager", "pharmacy", { withPassword: true });
    const secondStaff = await fixtureAccount("fixture-org-pharmacy-other-manager", "pharmacy");
    const patient = await fixtureAccount("fixture-org-pharmacy-patient", "patient");
    const store = getStore();
    await store.set("patients", patient.id, { userId: patient.id, name: patient.name });
    const a = await create("pharmacy", staff.id, { hours: "24/7" });
    const b = await create("pharmacy", secondStaff.id);
    await transition("pharmacy", a.id, "pending", "active").expect(200);
    await transition("pharmacy", b.id, "pending", "active").expect(200);
    const aStaff = bearer(await fixtureSession(await store.get("users", staff.id)));
    const patientAuth = bearer(await fixtureSession(patient));
    await api.get("/api/pharmacy/orders").set(aStaff).expect(200);
    const order = "fixture-org-pharmacy-order";
    await store.set("prescriptions", order, {
      patientId: patient.id, status: "confirmed", items: [{ name: "Synthetic item" }], createdAt: new Date(),
      pharmacyId: null, orderStatus: null, currentAssignmentId: null, conversationId: null,
    });
    const orderRoute = "/api/fulfillment/order/" + order;
    const selected = await api.post(orderRoute + "/pharmacy").set(patientAuth).send({ pharmacyId: a.id }).expect(201);
    await transition("pharmacy", a.id, "active", "suspended").expect(200);
    await login(staff).expect(403);
    await api.get("/api/pharmacy/orders").set(aStaff).expect(401);
    await transition("pharmacy", a.id, "suspended", "removed_soft").expect(409);
    const directory = await api.get("/api/fulfillment/pharmacies").set(patientAuth).expect(200);
    expect(directory.body.pharmacies.map(row => row.id)).toContain(b.id);
    expect(directory.body.pharmacies.map(row => row.id)).not.toContain(a.id);
    const noticePage = await api.get("/api/notifications").set(patientAuth).expect(200);
    const notices = noticePage.body.items.filter(item => item.title === "Pharmacy unavailable");
    expect(notices).toHaveLength(1);
    expect(notices[0].body).toContain("choose an available pharmacy");
    expect(notices[0].body).not.toContain("Synthetic item");

    const status = await api.get(orderRoute).set(patientAuth).expect(200);
    expect(status.body.order).toMatchObject({ orderStatus: "received", canChangePharmacy: true });
    const switched = await api.patch(orderRoute + "/pharmacy").set(patientAuth)
      .send({ pharmacyId: b.id, expectedAssignmentId: selected.body.order.assignmentId }).expect(200);
    expect(switched.body.order.pharmacy.id).toBe(b.id);
    const removed = await transition("pharmacy", a.id, "suspended", "removed_soft").expect(200);
    expect(removed.body.organization.status).toBe("removed_soft");
    const legacy = await api.get("/api/admin/pharmacies").set(admin).expect(200);
    expect(legacy.body.pharmacies.find(row => row.id === a.id)).toMatchObject({ status: "inactive", active: false });
  });
});
