import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../../src/app.js";
import { createSession } from "../../src/services/session.service.js";
import { getStore } from "../../src/store/index.js";

const api = request(app);
const roles = {
  patient: { id: "clinical-patient", role: "patient" },
  doctor: { id: "clinical-doctor", role: "doctor" },
  unverified: { id: "unverified-doctor", role: "doctor" },
  otherPatient: { id: "other-patient", role: "patient" },
  lab: { id: "first-lab-technician", role: "lab_staff", institutionId: "lab-east" },
  hospital: { id: "hospital-operator", role: "hospital_admin", institutionId: "hospital-east" },
  admin: { id: "system-operator", role: "admin" },
  pharmacy: { id: "pharmacy-operator", role: "pharmacy" },
};
const token = {};
const patientId = roles.patient.id;
const recordId = "synthetic-lab-panel";
const now = new Date();
const yesterday = new Date(now.getTime() - 86_400_000);
const tomorrow = new Date(now.getTime() + 86_400_000);
const valid = {
  patientId, scope: ["records"], status: "active",
  grantedAt: yesterday, createdAt: yesterday, expiresAt: tomorrow,
};

beforeAll(async () => {
  const store = getStore();
  for (const [key, role] of Object.entries(roles)) {
    const user = { ...role, name: key, email: key + "@example.com", status: "active" };
    await store.set("users", user.id, user);
    token[key] = (await createSession(user, { mfa: true })).accessToken;
  }
  for (const person of [roles.patient, roles.otherPatient]) {
    await store.set("patients", person.id, {
      name: person.id, dateOfBirth: "1990-01-01", allergies: ["Synthetic allergy"],
      nationalId: "29001010101010", updatedAt: yesterday,
    });
  }
  for (const org of [
    { id: "lab-east", type: "laboratory" },
    { id: "lab-west", type: "laboratory" },
    { id: "hospital-east", type: "hospital" },
  ]) {
    await store.set("institutions", org.id, { ...org, active: true, verified: true });
  }
  await store.set("doctors", roles.doctor.id, { verified: true });
  await store.set("doctors", roles.unverified.id, { verified: false });
  for (const doctor of [roles.doctor, roles.unverified]) {
    await store.set("consents", doctor.id, { ...valid, granteeType: "doctor", granteeId: doctor.id });
  }
  await store.set("consents", "lab-consent", { ...valid, granteeType: "institution", granteeId: "lab-east" });
  await store.set("consents", "hospital-consent", { ...valid, granteeType: "institution", granteeId: "hospital-east" });
  await store.set("consents", "expired-records-consent", {
    ...valid, patientId: roles.otherPatient.id, granteeType: "doctor", granteeId: roles.doctor.id, expiresAt: yesterday,
  });
  const base = {
    patientId, type: "lab", title: "Synthetic Panel",
    data: { values: [{ name: "Hemoglobin", value: 13.5, unit: "g/dL" }] },
    status: "normal", lifecycle: "accessible", observedAt: yesterday,
  };
  await store.set("records", recordId, { ...base, institutionId: "lab-east" });
  await store.set("records", "second-lab-panel", { ...base, institutionId: "lab-west" });
  await store.set("records", "clinic-note", { ...base, type: "note", institutionId: "hospital-east" });
  await store.set("records", "quality-review-panel", { ...base, status: "needs_review", lifecycle: "manual_review", institutionId: "lab-east" });
  await store.set("prescriptions", "confirmed-prescription", {
    patientId, doctorId: roles.doctor.id, status: "confirmed", createdAt: yesterday,
    items: [{ name: "Example Prescribed Item", dosage: "Example dose" }],
  });
  await store.set("prescriptions", "draft-prescription", { patientId, doctorId: roles.doctor.id, status: "draft", createdAt: yesterday });
});

const withRole = (method, path, role) => api[method](path).set("Authorization", "Bearer " + token[role]);

describe("clinical resource policy", () => {
  it("returns the signed-in patient's profile without modifying it", async () => {
    const store = getStore();
    const before = await store.get("patients", patientId);
    const response = await withRole("get", "/api/patients/me", "patient").expect(200);
    expect(response.body.id).toBe(patientId);
    expect(await store.get("patients", patientId)).toEqual(before);
    await withRole("get", "/api/patients/me", "lab").expect(403);
  });

  it.each(["patient", "doctor", "lab"])("allows valid clinical record reads for %s", async (role) => {
    const result = await withRole("get", "/api/records/" + recordId, role).expect(200);
    expect(result.body.id).toBe(recordId);
  });

  it.each(["otherPatient", "unverified", "hospital", "admin", "pharmacy"])(
    "does not give routine record access to %s", async (role) => {
      await withRole("get", "/api/records/" + recordId, role).expect(403);
    },
  );

  it("scopes laboratory results and patient matching to the active lab, excluding full charts", async () => {
    const response = await withRole("get", "/api/records", "lab").expect(200);
    expect(response.body.items.map(({ id }) => id)).toEqual([recordId]);

    const search = await withRole("get", "/api/patients/search", "lab").expect(200);
    expect(search.body.patients).toEqual([{ id: patientId, name: patientId }]);
    await withRole("get", "/api/patients/" + patientId, "lab").expect(403);
    await withRole("get", "/api/reports/history?format=json&patientId=" + patientId, "lab").expect(403);
  });

  it("shows patients published records and confirmed prescriptions through their profile", async () => {
    const records = await withRole("get", "/api/patients/" + patientId + "/records", "patient").expect(200);
    expect(records.body.records.map(({ id }) => id).sort()).toEqual(["clinic-note", "second-lab-panel", recordId].sort());
    const prescriptions = await withRole("get", "/api/patients/" + patientId + "/prescriptions", "patient").expect(200);
    expect(prescriptions.body.prescriptions.map(({ id }) => id)).toEqual(["confirmed-prescription"]);
  });

  it("requires current doctor verification and consent for patient analytics and exports", async () => {
    const clinical = await withRole("get", "/api/analytics/patient/" + patientId, "doctor").expect(200);
    expect(clinical.body.medications).toEqual([]);
    await withRole("get", "/api/patients/" + patientId + "/prescriptions", "doctor").expect(403);
    await withRole("get", "/api/analytics/patient/" + patientId, "unverified").expect(403);
    await withRole("get", "/api/analytics/patient/" + roles.otherPatient.id, "doctor").expect(403);
    await withRole("get", "/api/reports/labs?format=csv&patientId=" + patientId, "doctor").expect(200);
    await withRole("get", "/api/reports/labs?format=csv&patientId=" + patientId, "hospital").expect(403);
    await withRole("get", "/api/reports/labs?format=csv&patientId=" + patientId, "admin").expect(403);
    await withRole("get", "/api/reports/population?format=json", "hospital").expect(200);
    await withRole("get", "/api/reports/audit?format=csv", "admin").expect(200);
  });

  it("returns current consents only to their patient or verified clinician", async () => {
    const patient = await withRole("get", "/api/consents", "patient").expect(200);
    expect(patient.body.consents.every((grant) => grant.patientId === patientId)).toBe(true);
    const doctor = await withRole("get", "/api/consents/grantee", "doctor").expect(200);
    expect(doctor.body.consents.map(({ patientId: id }) => id)).toEqual([patientId]);
    await withRole("get", "/api/consents/grantee", "unverified").expect(403);
    await withRole("get", "/api/consents/grantee", "hospital").expect(403);
    await withRole("post", "/api/consents/" + roles.doctor.id + "/revoke", "admin").expect(403);
    expect((await getStore().get("consents", roles.doctor.id)).status).toBe("active");
  });

  it("applies exact owner-granted array scopes only until the owner revokes the grant", async () => {
    const owner = roles.otherPatient.id;
    const id = "separate-consent-release-fixture";
    await getStore().set("records", id, {
      patientId: owner, institutionId: "lab-east", type: "lab", title: "Synthetic scoped result",
      status: "normal", lifecycle: "accessible", observedAt: yesterday, data: { values: [] },
    });

    await api.get("/api/consents/mine").expect(401);
    await withRole("get", "/api/consents/mine", "doctor").expect(403);
    const own = await withRole("get", "/api/consents/mine", "otherPatient").expect(200);
    expect(own.body.consents).toMatchObject([{ scope: ["records"], status: "active", expiresAt: yesterday.toISOString() }]);
    await withRole("get", "/api/records/" + id, "doctor").expect(403);

    const selected = { granteeType: "doctor", granteeId: roles.doctor.id, scope: ["records", "demographics"],
      purpose: "Synthetic scope contract", expiresAt: tomorrow.toISOString() };
    const granted = await withRole("post", "/api/consents", "otherPatient").send(selected).expect(201);
    expect(granted.body.consent).toMatchObject({ ...selected, status: "active", patientId: owner });
    await withRole("get", "/api/records/" + id, "doctor").expect(200);
    await withRole("get", "/api/patients/" + owner + "/prescriptions", "doctor").expect(403);

    const revoked = await withRole("post", "/api/consents/" + granted.body.consent.id + "/revoke", "otherPatient").expect(200);
    expect(revoked.body.consent).toMatchObject({ ...selected, status: "revoked" });
    await withRole("get", "/api/records/" + id, "doctor").expect(403);
    await withRole("get", "/api/records/" + id, "otherPatient").expect(200);
  });
  it("requires a current account and current role for each existing session", async () => {
    const store = getStore();
    const user = { id: "temporary-patient", role: "patient", name: "Synthetic Patient", email: "temporary@example.com", status: "active" };
    await store.set("users", user.id, user);
    const session = await createSession(user);
    const headers = { Authorization: "Bearer " + session.accessToken };
    await api.get("/api/users/me").set(headers).expect(200);
    await store.update("users", user.id, { role: "doctor" });
    await api.get("/api/users/me").set(headers).expect(401);
    await store.delete("users", user.id);
    await api.get("/api/users/me").set(headers).expect(401);
  });

  it("queues only own-patient erasure requests without retaining narrative details", async () => {
    await withRole("post", "/api/patients/" + patientId + "/deletion", "admin").expect(403);
    const first = await withRole("post", "/api/patients/" + patientId + "/deletion", "patient")
      .send({ reason: "Synthetic test rationale" }).expect(201);
    const repeated = await withRole("post", "/api/patients/" + patientId + "/deletion", "patient").expect(201);
    expect(first.body.status).toBe("pending");
    expect(repeated.body.id).toBe(first.body.id);
    expect(first.body.reason).toBeUndefined();
    expect(await getStore().get("patients", patientId)).not.toBeNull();
  });
});
