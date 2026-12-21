import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../../src/app.js";
import { createSession } from "../../src/services/session.service.js";
import { getStore } from "../../src/store/index.js";

const api = request(app);
const hospital = "provenance_fixture_hospital";
const foreignHospital = "provenance_fixture_foreign";
const doctor = "provenance_fixture_doctor";
const patient = "provenance_fixture_patient";
const manager = "provenance_fixture_manager";
const care = "provenance_fixture_active_care";
const store = getStore();
const headers = {};

beforeAll(async () => {
  for (const id of [hospital, foreignHospital]) {
    await store.set("institutions", id, { name:"Synthetic hospital", type:"hospital", active:true,
      organizationType:"hospital", organizationStatus:"active" });
  }
  for (const [id, role] of [[doctor, "doctor"], [patient, "patient"], [manager, "hospital_admin"]]) {
    const user = { id, name:"Synthetic " + role, role, status:"active", email:id + "@example.com",
      ...(role !== "patient" && { institutionId:hospital }), organizationAdmin:id === manager };
    await store.set("users", id, user);
    headers[id] = { Authorization:"Bearer " + (await createSession(user, { mfa:true })).accessToken };
  }
  await store.set("patients", patient, { name:"Synthetic patient" });
  await store.set("doctors", doctor, { institutionId:hospital, active:true, verified:true });
  await store.set("consents", "provenance_fixture_consent", { patientId:patient, granteeType:"doctor", granteeId:doctor,
    scope:["prescriptions", "records"], status:"active", grantedAt:new Date() });
  const date = new Date(Date.now() - 60_000);
  await store.set("hospitalEnrollments", "provenance_fixture_enrollment", {
    hospitalId:hospital, patientId:patient, doctorId:doctor, state:"active", patientAgreed:true, createdAt:date,
  });
  await store.set("hospitalCareRelationships", care, { hospitalId:hospital, patientId:patient, doctorId:doctor,
    state:"active", hospitalAttributed:true, createdAt:date });
  await store.set("hospitalCareRelationships", "foreign_fixture_care", { hospitalId:foreignHospital, patientId:patient, doctorId:doctor,
    state:"active", hospitalAttributed:true, createdAt:date });
});

describe("hospital metric evidence capture", () => {
  it("persists the server-authorized hospital at prescription publication without exposing it to the patient", async () => {
    const { body } = await api.post("/api/prescriptions/manual").set(headers[doctor]).send({
      patientId:patient, items:[{ name:"Synthetic medicine label", dosage:"Synthetic reviewed field",
        frequency:"Synthetic schedule", duration:"Synthetic interval" }],
    }).expect(201);
    const stored = await store.get("prescriptions", body.id);
    expect(stored.institutionId).toBe(hospital);
    expect(stored.status).toBe("confirmed");
    expect(body.institutionId).toBeUndefined();
    const patientView = await api.get("/api/prescriptions/" + body.id).set(headers[patient]).expect(200);
    expect(patientView.body.institutionId).toBeUndefined();
  });

  it("attributes only new messages covered by the exact active hospital care relationship and never changes chat access", async () => {
    const { body:thread } = await api.post("/api/messages/conversations").set(headers[patient])
      .send({ patientId:patient, otherUserId:doctor }).expect(201);
    const route = "/api/messages/conversations/" + thread.id + "/messages";
    const first = await api.post(route).set(headers[patient]).send({
      text:"Synthetic question", clientId:"tenant-first",
    }).expect(201);
    const reply = await api.post(route).set(headers[doctor]).send({
      text:"Synthetic reply", clientId:"tenant-reply",
    }).expect(201);
    for (const res of [first, reply]) {
      expect(res.body.institutionId).toBeUndefined();
      expect((await store.get("messages", res.body.id)).institutionId).toBe(hospital);
    }
    await store.update("hospitalCareRelationships", care, { state:"ended", endedAt:new Date() });
    const separate = await api.post(route).set(headers[patient]).send({
      text:"Synthetic follow-up outside institutional care", clientId:"tenant-none",
    }).expect(201);
    expect((await store.get("messages", separate.body.id)).institutionId).toBeUndefined();
    expect((await store.get("messages", first.body.id)).institutionId).toBe(hospital);
  });

  it("serves the fixed, no-store KPI endpoint only to the tenant admin and does not reveal one patient", async () => {
    const route = "/api/hospital-admin/analytics";
    const res = await api.get(route).set(headers[manager]).expect(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body.minimumPatients).toBe(5);
    expect(res.body.patients).toEqual({ registeredTotal:null, new:null, active:null });
    expect(JSON.stringify(res.body)).not.toContain(patient);
    expect(JSON.stringify(res.body)).not.toContain(foreignHospital);
    await api.get(route).set(headers[patient]).expect(403);
    await api.get(route).set(headers[manager]).query({ hospitalId:foreignHospital }).expect(400);
  });
});
