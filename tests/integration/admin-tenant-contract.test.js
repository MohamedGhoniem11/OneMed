import { beforeAll, describe, expect, it, vi } from "vitest";
import { getStore } from "../../src/store/index.js";
import {
  api, assertNoStore, bearer, fixtureAccount, fixtureHospital, fixtureSession, login, nextCredential, receiptToken,
} from "../fixtures/plan08-admin.js";

const hospitalPath = "/api/hospital-admin";
const north = "p08_north";
const south = "p08_south";
const enrolledAt = new Date("2026-04-11T12:00:00Z");
let root;
let managerA;
let managerB;
let primary;
let replacement;
let peer;
let ownPatient;
let peerPatient;
let noRelationship;
let a;
let b;
let platform;
let doctorBefore;
let patientBefore;

async function doctorFixture(id, institutionId, name, withPassword = false) {
  const user = await fixtureAccount(id, "doctor", { institutionId, name, withPassword });
  await getStore().set("doctors", id, {
    id, uid: id, institutionId, name, active: true, status: "active", verified: true,
    licenseNumber: id.toUpperCase(), specialty: "General medicine", createdAt: enrolledAt,
  });
  return user;
}

async function enroll(patient, hospitalId, doctorId) {
  await getStore().set("hospitalEnrollments", "p08_enrolled_" + patient.id, {
    hospitalId, patientId: patient.id, patientAgreed: true, state: "active", doctorId,
    createdAt: enrolledAt, updatedAt: enrolledAt,
  });
}

beforeAll(async () => {
  await fixtureHospital(north, "Synthetic North Hospital");
  await fixtureHospital(south, "Synthetic South Hospital");
  root = await fixtureAccount("p08_hospital_system", "admin");
  managerA = await fixtureAccount("p08_hospital_manager_a", "hospital_admin", {
    institutionId: north, organizationAdmin: true, withPassword: true,
  });
  managerB = await fixtureAccount("p08_hospital_manager_b", "hospital_admin", {
    institutionId: south, organizationAdmin: true, withPassword: true,
  });
  primary = await doctorFixture("p08_north_primary", north, "Synthetic North Primary", true);
  replacement = await doctorFixture("p08_north_replacement", north, "Synthetic North Replacement");
  peer = await doctorFixture("p08_south_primary", south, "Synthetic South Physician");
  ownPatient = await fixtureAccount("p08_north_enrollee", "patient", { name: "Synthetic North Patient" });
  peerPatient = await fixtureAccount("p08_south_enrollee", "patient", { name: "Synthetic South Patient" });
  noRelationship = await fixtureAccount("p08_not_enrolled", "patient", {
    institutionId: north, name: "Synthetic Unenrolled Patient",
  });
  await getStore().set("patients", ownPatient.id, {
    id: ownPatient.id, dateOfBirth: "1988-01-06", address: "Synthetic Private Street",
    chronicDiseases: ["Synthetic confidential condition"], primaryPhysicianPhone: "01000000001",
  });
  await getStore().set("records", "p08_north_kept_record", {
    id: "p08_north_kept_record", patientId: ownPatient.id, doctorId: primary.id, institutionId: north,
    title: "Synthetic retained record", lifecycle: "published", type: "lab", observedAt: enrolledAt,
  });
  await enroll(ownPatient, north, primary.id);
  await enroll(peerPatient, south, peer.id);
  [a, b, platform, doctorBefore, patientBefore] = await Promise.all(
    [managerA, managerB, root, primary, ownPatient].map(fixtureSession),
  );
});

describe("Plan 08 hospital administration with two independent authorized tenants", () => {
  it("lists just each tenant's eligible roster, keeps it minimal and scopes legitimate staff changes", async () => {
    const doctorsA = await api.get(hospitalPath + "/doctors").set(bearer(a)).expect(200);
    const doctorsB = await api.get(hospitalPath + "/doctors").set(bearer(b)).expect(200);
    expect(doctorsA.body.doctors.map(row => row.id).sort()).toEqual([primary.id, replacement.id].sort());
    expect(doctorsB.body.doctors.map(row => row.id)).toEqual([peer.id]);

    const rosterA = await api.get(hospitalPath + "/patients").set(bearer(a)).expect(200);
    const rosterB = await api.get(hospitalPath + "/patients").set(bearer(b)).expect(200);
    expect(rosterA.body.patients.map(row => row.name)).toEqual([ownPatient.name]);
    expect(rosterB.body.patients.map(row => row.name)).toEqual([peerPatient.name]);
    expect(rosterA.body.patients.some(row => row.name === noRelationship.name)).toBe(false);
    const row = rosterA.body.patients[0];
    expect(Object.keys(row).sort()).toEqual(["ageBand", "doctor", "lastVisitAt", "name", "rosterId", "status"]);
    expect(row).toMatchObject({ doctor: { id: primary.id, name: primary.name }, status: "enrolled" });
    expect(row.rosterId === ownPatient.id, "Roster reference is not the patient identifier").toBe(false);

    await api.get(hospitalPath + "/profile").set(bearer(patientBefore)).expect(403);
    await api.get("/api/admin/accounts").set(bearer(a)).expect(403);
    await api.patch(hospitalPath + "/doctors/" + peer.id)
      .set(bearer(a)).send({ specialty: "Synthetic change not allowed here" }).expect(404);
    expect(await getStore().get("doctors", peer.id)).toMatchObject({ specialty: "General medicine" });
  });

  it("requires disposition for active patients, preserves records and does not restore revoked doctor sessions", async () => {
    await api.get("/api/notifications").set(bearer(doctorBefore)).expect(200);
    const action = hospitalPath + "/doctors/" + primary.id;
    await api.post(action + "/deactivate").set(bearer(a)).send({}).expect(400);
    await api.post(action + "/deactivate").set(bearer(a))
      .send({ resolvePatients: "reassign", doctorId: replacement.id }).expect(200);
    const roster = await api.get(hospitalPath + "/patients").set(bearer(a)).expect(200);
    expect(roster.body.patients[0]).toMatchObject({
      name: ownPatient.name, doctor: { id: replacement.id }, status: "enrolled",
    });
    expect(await getStore().get("records", "p08_north_kept_record")).toMatchObject({
      patientId: ownPatient.id, doctorId: primary.id, institutionId: north,
    });
    const noSession = await api.get("/api/notifications").set(bearer(doctorBefore));
    expect([401, 403]).toContain(noSession.status);
    await login(primary).expect(403);
    await api.post(action + "/reactivate").set(bearer(a)).send({}).expect(200);
    await login(primary).expect(200);
    await api.get("/api/notifications").set(bearer(doctorBefore)).expect(401);
  });

  it("lets the doctor set their own password once, without OTP or granting verification", async () => {
    const invitee = { email: "p08_new_doctor@example.com" };
    const issue = await api.post(hospitalPath + "/doctors/invites").set(bearer(a)).send({
      ...invitee, name: "Synthetic Invited Doctor", specialty: "General medicine",
      licenseNumber: "P08-DOCTOR-INVITED",
    }).expect(201);
    assertNoStore(issue);
    const token = receiptToken(issue.body);
    const accept = () => api.post("/api/auth/accept-invite").send({ token, password: nextCredential });
    const accepted = await accept().expect(200);
    assertNoStore(accepted);
    await accept().expect(410);
    const loginResult = await login(invitee, nextCredential).expect(200);
    expect(loginResult.body.user.role).toBe("doctor");
    expect(Boolean(loginResult.body.accessToken)).toBe(true);
    expect(loginResult.body.requiresOtp).toBeUndefined();
    const id = loginResult.body.user.uid;
    expect(await getStore().get("users", id)).toMatchObject({ role: "doctor", institutionId: north });
    const profile = await getStore().get("doctors", id);
    expect(profile).toMatchObject({ institutionId: north, licenseNumber: "P08-DOCTOR-INVITED" });
    expect(profile.verified === true).toBe(false);
  });

  it("returns the same unavailable outcome once the ordinary invitation has expired", async () => {
    const issue = await api.post(hospitalPath + "/doctors/invites").set(bearer(a)).send({
      email: "p08_expired_doctor@example.com", name: "Synthetic Expired Invitation",
      specialty: "General medicine", licenseNumber: "P08-DOCTOR-EXPIRY",
    }).expect(201);
    const token = receiptToken(issue.body);
    const later = Date.parse(issue.body.expiresAt) + 1000;
    expect(Number.isFinite(later), "Invite has a real expiry").toBe(true);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(later);
      await api.post("/api/auth/accept-invite").send({ token, password: nextCredential }).expect(410);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reserves the last doctor seat at invitation issue and preserves the explicitly selected department", async () => {
    const orgId = "p08_single_doctor_seat";
    const org = await fixtureHospital(orgId, "Synthetic One-Seat Hospital");
    await getStore().update("institutions", orgId, { limits: { ...org.limits, maxDoctors: 1 } });
    const manager = await fixtureAccount("p08_single_seat_manager", "hospital_admin", {
      institutionId: orgId, organizationAdmin: true,
    });
    const session = await fixtureSession(manager);
    const department = await api.post(hospitalPath + "/departments").set(bearer(session))
      .send({ name: "Synthetic Department" }).expect(201);
    expect(department.body.name).toBe("Synthetic Department");
    expect(await getStore().get("hospitalDepartments", department.body.id)).toMatchObject({
      hospitalId: orgId, active: true,
    });

    const invite = (email, name, licenseNumber) => api.post(hospitalPath + "/doctors/invites")
      .set(bearer(session)).send({
        email, name, licenseNumber, specialty: "General medicine", departmentId: department.body.id,
      });
    const email = "p08_only_seat@example.com";
    const booked = await invite(email, "Synthetic First Seat", "P08-DOCTOR-ONE-SEAT").expect(201);
    await invite("p08_waiting_seat@example.com", "Synthetic Second Seat", "P08-DOCTOR-WAIT-LIST").expect(409);
    await api.post("/api/auth/accept-invite")
      .send({ token: receiptToken(booked.body), password: nextCredential }).expect(200);
    const signedIn = await login({ email }, nextCredential).expect(200);
    const doctorId = signedIn.body.user.uid;
    expect(await getStore().get("doctors", doctorId)).toMatchObject({
      institutionId: orgId, departmentId: department.body.id,
    });
    const matching = await api.get(hospitalPath + "/doctors").query({ departmentId: department.body.id })
      .set(bearer(session)).expect(200);
    expect(matching.body.doctors.map(row => row.id)).toEqual([doctorId]);
  });

  it("suspends only the selected hospital's work while the other manager and patient remain signed in", async () => {
    await api.get(hospitalPath + "/profile").set(bearer(a)).expect(200);
    await api.get(hospitalPath + "/profile").set(bearer(b)).expect(200);
    await api.get("/api/notifications").set(bearer(patientBefore)).expect(200);
    const lifecycle = "/api/admin/organizations/hospital/" + north + "/status";
    await api.patch(lifecycle).set(bearer(platform))
      .send({ status: "suspended", expectedStatus: "active" }).expect(200);

    const managerDenied = await api.get(hospitalPath + "/profile").set(bearer(a));
    expect([401, 403]).toContain(managerDenied.status);
    await login(managerA).expect(403);
    await api.get(hospitalPath + "/profile").set(bearer(b)).expect(200);
    await api.get("/api/notifications").set(bearer(patientBefore)).expect(200);

    await api.patch(lifecycle).set(bearer(platform))
      .send({ status: "active", expectedStatus: "suspended" }).expect(200);
    await login(managerA).expect(200);
    const oldSession = await api.get(hospitalPath + "/profile").set(bearer(a));
    expect([401, 403]).toContain(oldSession.status);
  });
});
