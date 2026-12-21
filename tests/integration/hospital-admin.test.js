import { beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import app from "../../src/app.js";
import { getStore } from "../../src/store/index.js";
import { createSession } from "../../src/services/session.service.js";

const api = request(app);
const store = getStore();
const EAST = "hospital-admin-east";
const WEST = "hospital-admin-west";
const ADMIN = "east-manager";
const SECOND = "east-manager-2";
const POOR_GRANT = "east-without-delegation";
const WEST_ADMIN = "west-manager";
const DOC = "east-clinician";
const NEXT = "east-clinician-next";
const WEST_DOCTOR = "west-clinician";
const PATIENT = "own-roster-demo";
const RELATION_ONLY = "only-via-care-demo";
const PRIV = "private-practice-demo";
const OUT = "other-roster-demo";
const ACTIVE_DEPT = "east-filled-department";
const OTHER_DEPT = "west-department";
const tokens = {};
const as = (method, path, who = ADMIN) => api[method]("/api/hospital-admin" + path)
  .set("Authorization", "Bearer " + tokens[who]);

async function account(uid, role, institutionId, manager = false) {
  const row = await store.set("users", uid, {
    name: "Synthetic " + uid, email: uid + "@example.com", role, status: "active",
    ...(institutionId ? { institutionId } : {}), ...(manager ? { organizationAdmin: true } : {}),
  });
  tokens[uid] = (await createSession(row)).accessToken;
  return row;
}

async function doctor(uid, hospitalId, departmentId) {
  await account(uid, "doctor", hospitalId);
  await store.set("doctors", uid, {
    institutionId: hospitalId, active: true, verified: true, specialty: "Family Medicine",
    departmentId, licenseNumber: "SYNTHETIC-CLINICIAN-1",
  });
}

function hospital(name) {
  return {
    type: "hospital", name, organizationStatus: "active", active: true, verified: true,
    permissionFlags: { manageDepartments: true, inviteDoctors: true, manageStaff: true },
    limits: { maxDepartments: 2, maxDoctors: 8, maxStaff: 4 },
  };
}

beforeAll(async () => {
  await store.set("institutions", EAST, hospital("Synthetic East"));
  await store.set("institutions", WEST, hospital("Synthetic West"));
  await account(ADMIN, "hospital_admin", EAST, true);
  await account(SECOND, "hospital_admin", EAST, true);
  await account(POOR_GRANT, "hospital_admin", EAST);
  await account(WEST_ADMIN, "hospital_admin", WEST, true);
  await store.set("hospitalDepartments", ACTIVE_DEPT, { hospitalId: EAST, name: "Family Medicine", active: true });
  await store.set("hospitalDepartments", OTHER_DEPT, { hospitalId: WEST, name: "Other Medicine", active: true });
  await doctor(DOC, EAST, ACTIVE_DEPT);
  await doctor(NEXT, EAST, ACTIVE_DEPT);
  await doctor(WEST_DOCTOR, WEST, OTHER_DEPT);
  for (const id of [PATIENT, RELATION_ONLY, PRIV, OUT]) await account(id, "patient");
  await store.set("patients", PATIENT, {
    dateOfBirth: "1994-06-01", chronicDiseases: ["synthetic clinical fact"],
    address: "Synthetic detailed address", emergencyContacts: [{ name: "Synthetic Contact" }], gender: "female",
  });
  await store.set("hospitalEnrollments", "east-direct-enrollment", {
    hospitalId: EAST, patientId: PATIENT, doctorId: DOC, patientAgreed: true, state: "active",
    createdAt: new Date("2025-04-20"), lastVisitAt: new Date("2025-06-18T08:10:00Z"),
  });
  await store.set("hospitalCareRelationships", "east-explicit-care", {
    hospitalId: EAST, patientId: RELATION_ONLY, doctorId: DOC,
    hospitalAttributed: true, state: "active", createdAt: new Date("2025-07-01"),
  });
  await store.set("hospitalCareRelationships", "private-not-attributed", {
    hospitalId: EAST, patientId: PRIV, doctorId: DOC,
    hospitalAttributed: false, state: "active", createdAt: new Date("2025-07-01"),
  });
  await store.set("hospitalEnrollments", "west-direct-enrollment", {
    hospitalId: WEST, patientId: OUT, doctorId: WEST_DOCTOR, patientAgreed: true, state: "active",
  });
});

describe("tenant-owned hospital administration", () => {
  it("projects independently scoped roster rows, hides workload below five, and supports filtered paging", async () => {
    const res = await as("get", "/patients").expect(200);
    expect(res.body.patients).toHaveLength(2);
    const person = res.body.patients.find((row) => row.status === "enrolled");
    expect(person).toEqual({
      rosterId: expect.stringMatching(/^a1_[a-f0-9]{64}$/), name: "Synthetic " + PATIENT, ageBand: "30-44",
      doctor: { id: DOC, name: "Synthetic " + DOC }, lastVisitAt: "2025-06-18", status: "enrolled",
    });
    expect(JSON.stringify(res.body)).not.toMatch(/synthetic clinical fact|private-practice-demo|other-roster-demo|gender|dateOfBirth|detailed address|Emergency Contact/i);
    const first = await as("get", "/patients?limit=1").expect(200);
    const second = await as("get", "/patients?limit=1&cursor=" + first.body.nextCursor).expect(200);
    expect(second.body.patients[0].rosterId).not.toBe(first.body.patients[0].rosterId);
    expect(second.body.nextCursor).toBeNull();
    const west = await as("get", "/patients", WEST_ADMIN).expect(200);
    expect(west.body.patients.map(({ name }) => name)).toEqual(["Synthetic " + OUT]);
    const found = await as("post", "/patients/search").send({ q: "own-roster" }).expect(200);
    expect(found.body.patients.map(({ name }) => name)).toEqual(["Synthetic " + PATIENT]);
    const clinicians = await as("get", "/doctors").expect(200);
    expect(clinicians.body.doctors.every((row) => row.patientCount === null)).toBe(true);
    await as("get", "/patients", POOR_GRANT).expect(403);
  });

  it("handles normal department/profile management, protects occupied units and never changes the other tenant", async () => {
    await as("patch", "/profile").send({ name: "East Updated", email: "east@example.com" }).expect(200);
    expect((await as("get", "/profile")).body.name).toBe("East Updated");
    expect((await as("get", "/profile", WEST_ADMIN)).body.name).toBe("Synthetic West");
    const department = await as("post", "/departments").send({ name: "New Department", nameAr: "قسم تجريبي" }).expect(201);
    await as("patch", "/departments/" + department.body.id).send({ name: "Renamed department" }).expect(200);
    await as("post", "/departments").send({ name: "Over limit" }).expect(409);
    await as("delete", "/departments/" + ACTIVE_DEPT).expect(409);
    await as("delete", "/departments/" + department.body.id).expect(200);
    const other = await as("get", "/departments", WEST_ADMIN).expect(200);
    expect(other.body.departments.map(({ id }) => id)).toEqual([OTHER_DEPT]);
  });

  it("requires explicit care disposition, keeps attribution intact, and restores neither old sessions nor assignments", async () => {
    const before = await as("get", "/patients").expect(200);
    const entry = before.body.patients.find((row) => row.status === "enrolled");
    await as("patch", "/patients/assignment").send({ rosterId: entry.rosterId, doctorId: null }).expect(200);
    expect((await store.get("hospitalEnrollments", "east-direct-enrollment")).doctorId).toBeNull();
    await as("post", "/doctors/" + DOC + "/deactivate").send({ resolvePatients: "unassigned" }).expect(409);
    await as("post", "/doctors/" + DOC + "/deactivate").send({ resolvePatients: "reassign", doctorId: NEXT }).expect(200);
    const oldLink = await store.get("hospitalCareRelationships", "east-explicit-care");
    expect(oldLink).toMatchObject({ state: "ended", doctorId: DOC, disposition: "reassigned" });
    const visible = await as("get", "/patients").expect(200);
    expect(visible.body.patients.find(({ name }) => name === "Synthetic " + RELATION_ONLY).doctor.id).toBe(NEXT);
    expect(visible.body.patients.find(({ name }) => name === "Synthetic " + PATIENT).doctor).toBeNull();
    const readAsPatient = (route) => api.get(route).set("Authorization", "Bearer " + tokens[PATIENT]);
    await readAsPatient("/api/doctors/" + DOC).expect(404);
    expect((await readAsPatient("/api/doctors")).body.doctors.map(({ id }) => id)).not.toContain(DOC);
    await as("post", "/doctors/" + DOC + "/reactivate").send({}).expect(200);
    await api.get("/api/users/me").set("Authorization", "Bearer " + tokens[DOC]).expect(401);
    expect((await readAsPatient("/api/doctors")).body.doctors.map(({ id }) => id)).toContain(DOC);
    expect((await store.get("hospitalCareRelationships", "east-explicit-care")).state).toBe("ended");
  });

  it("protects recorded doctor license and administrative fields; tenant audit contains only operational descriptors", async () => {
    const own = (patch) => api.patch("/api/doctors/me").set("Authorization", "Bearer " + tokens[NEXT]).send(patch);
    await own({ bio: "Synthetic ordinary profile text" }).expect(200);
    await own({ licenseNumber: "ANOTHER-LICENSE" }).expect(403);
    const person = await as("get", "/audit").expect(200);
    expect(person.body.events.some((row) => row.action === "hospital_roster_reassigned")).toBe(true);
    expect(person.body.events.every((row) => Object.keys(row).sort().join(",") === "action,actorRole,createdAt,status")).toBe(true);
    const west = await as("get", "/audit", WEST_ADMIN).expect(200);
    expect(west.body.events.some((row) => row.action === "hospital_roster_reassigned")).toBe(false);
  });
});
