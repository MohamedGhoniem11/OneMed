import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../../src/app.js";
import { createSession } from "../../src/services/session.service.js";
import { getStore } from "../../src/store/index.js";

const api = request(app);
const bearer = (token) => ({ Authorization: `Bearer ${token}` });
const PATIENT = "user_m6_patient";
const DOCTOR = "user_m6_doctor";
const STRANGER = "user_m6_stranger";
const ADMIN = "user_m6_admin";
const HOSPITAL = "user_m6_hospital";

let patientToken, doctorToken, strangerToken, adminToken, hospitalToken;

beforeAll(async () => {
  const store = getStore();
  for (const user of [
    { id: PATIENT, role: "patient" },
    { id: DOCTOR, role: "doctor" },
    { id: STRANGER, role: "doctor" },
    { id: ADMIN, role: "admin" },
    { id: HOSPITAL, role: "hospital_admin" },
  ]) {
    await store.set("users", user.id, { ...user, email: `${user.id}@m6.test`, name: `M6 ${user.role}`, status: "active", institutionId: user.id === HOSPITAL ? "inst_m6" : undefined, createdAt: new Date() });
  }
  await store.set("patients", PATIENT, {
    id: PATIENT, name: "M6 Analytics Patient", nationalId: "29001010107777", gender: "female",
    bloodGroup: "A+", city: "Alexandria", allergies: ["Penicillin"],
    chronicDiseases: ["Diabetes Mellitus"], dateOfBirth: "1985-05-05", createdAt: new Date(),
  });
  await store.set("records", "rec_m6_1", {
    id: "rec_m6_1", patientId: PATIENT, type: "lab", title: "HbA1c", institutionId: "inst_m6",
    data: { hba1c: 7.2, ldl: 130, hdl: 45 }, status: "abnormal", observedAt: "2026-01-15T09:00:00Z", reviewed: true, createdAt: new Date(),
  });
  await store.set("records", "rec_m6_2", {
    id: "rec_m6_2", patientId: PATIENT, type: "vital", title: "Blood pressure", institutionId: "inst_m6",
    data: { systolic: 138, diastolic: 88 }, status: "abnormal", observedAt: "2026-02-15T09:00:00Z", reviewed: true, createdAt: new Date(),
  });
  await store.set("institutions", "inst_m6", { name: "Synthetic Hospital", type: "hospital", active: true, verified: true });
  await store.set("doctors", DOCTOR, { id: DOCTOR, verified: true });
  await store.set("consents", "consent_m6", {
    patientId: PATIENT, granteeType: "doctor", granteeId: DOCTOR,
    scope: ["records"], status: "active", grantedAt: new Date(), createdAt: new Date(),
  });

  const sessions = await Promise.all([
    createSession({ id: PATIENT, role: "patient", email: `${PATIENT}@m6.test` }),
    createSession({ id: DOCTOR, role: "doctor", email: `${DOCTOR}@m6.test` }, { mfa: true }),
    createSession({ id: STRANGER, role: "doctor", email: `${STRANGER}@m6.test` }, { mfa: true }),
    createSession({ id: ADMIN, role: "admin", email: `${ADMIN}@m6.test` }, { mfa: true }),
    createSession({ id: HOSPITAL, role: "hospital_admin", email: `${HOSPITAL}@m6.test` }, { mfa: true }),
  ]);
  [patientToken, doctorToken, strangerToken, adminToken, hospitalToken] = sessions.map((s) => s.accessToken);
});

describe("M6 clinical AI, analytics, reports and credits", () => {
  it("produces a grounded clinical summary with sources, confidence and disclaimer", async () => {
    const res = await api.get(`/api/analytics/clinical/${PATIENT}/summary`).set(bearer(doctorToken)).expect(200);
    expect(res.body.disclaimer).toMatch(/not medical advice/i);
    expect(res.body.text).toContain("HbA1c: 7.2");
    expect(res.body.text).not.toContain("M6 Analytics Patient");
    expect(res.body.dateRange).toEqual({ from: "2026-01-15", to: "2026-02-15" });
    expect(["High", "Moderate", "Low"]).toContain(res.body.confidence);
    expect(Array.isArray(res.body.sources)).toBe(true);
  });

  it("enforces role and consent on clinical summaries and analytics", async () => {
    await api.get(`/api/analytics/clinical/${PATIENT}/summary`).set(bearer(patientToken)).expect(403);
    await api.get(`/api/analytics/clinical/${PATIENT}/summary`).set(bearer(doctorToken)).expect(200);
    await api.get(`/api/analytics/clinical/${PATIENT}/summary`).set(bearer(strangerToken)).expect(403);
    await api.get(`/api/analytics/patient/${PATIENT}`).set(bearer(strangerToken)).expect(403);
  });

  it("counts flagged measurements from published records and keeps their dates", async () => {
    const res = await api.get(`/api/analytics/patient/${PATIENT}`).set(bearer(patientToken)).expect(200);
    expect(res.body.patientId).toBe(PATIENT);
    expect(res.body.recordCount).toBe(2);
    expect(res.body.indicators.hba1c.value).toBe(7.2);
    expect(res.body.indicators.hba1c.flag).toBe("high");
    expect(res.body.healthScore).toBeUndefined();
    expect(res.body.abnormalCount).toBe(4);
    expect(res.body.records.map((r) => r.id)).toEqual(["rec_m6_1", "rec_m6_2"]);
    expect(res.body.records[1].values.map((v) => v.value)).toEqual([138, 88]);
    expect(res.body.records[1].date).toBe("2026-02-15T09:00:00.000Z");
    expect(res.body.medications).toBeDefined();
  });

  it("exposes de-identified population analytics only to hospitals/admins", async () => {
    const res = await api.get("/api/analytics/population").set(bearer(hospitalToken)).expect(200);
    expect(res.body.months).toEqual([]);
    expect(res.body.minimumPatients).toBe(5);
    await api.get(`/api/analytics/patient/${PATIENT}`).set(bearer(adminToken)).expect(403);
    const raw = JSON.stringify(res.body);
    expect(raw).not.toContain("29001010107777");
    expect(raw).not.toContain("M6 Analytics Patient");
    await api.get("/api/analytics/population").set(bearer(patientToken)).expect(403);
  });

  it("generates PDF and FHIR patient history, denying unauthorized access", async () => {
    const pdf = await api.get(`/api/reports/history?patientId=${PATIENT}&format=pdf`).set(bearer(patientToken)).expect(200);
    expect(pdf.headers["content-type"]).toContain("application/pdf");
    expect(pdf.body.slice(0, 5).toString()).toBe("%PDF-");
    const fhir = await api.get(`/api/reports/history?patientId=${PATIENT}&format=fhir`).set(bearer(doctorToken)).expect(200);
    expect(fhir.body.resourceType).toBe("Bundle");
    expect(fhir.body.entry.some((e) => e.resource.resourceType === "Patient")).toBe(true);
    expect(fhir.body.entry.some((e) => e.resource.resourceType === "Observation")).toBe(true);
    await api.get(`/api/reports/history?patientId=${PATIENT}`).set(bearer(strangerToken)).expect(403);
  });

  it("generates lab, clinical, audit and population reports in CSV/JSON", async () => {
    const labs = await api.get(`/api/reports/labs?patientId=${PATIENT}&format=csv`).set(bearer(patientToken)).expect(200);
    expect(labs.text).toContain("HbA1c");
    expect(labs.text).toContain("test,value,unit");
    const clinical = await api.get(`/api/reports/clinical-summary?patientId=${PATIENT}&format=json`).set(bearer(doctorToken)).expect(200);
    expect(clinical.body.disclaimer || clinical.body.text).toBeTruthy();
    const population = await api.get("/api/reports/population?format=json").set(bearer(hospitalToken)).expect(200);
    expect(population.body.generatedAt).toBeTruthy();
    await api.get("/api/reports/audit?format=csv").set(bearer(adminToken)).expect(200);
    await api.get("/api/reports/audit?format=csv").set(bearer(patientToken)).expect(403);
  });

  it("awards contribution credits on verified uploads and exposes the balance", async () => {
    const csv = "test,value,unit\nhba1c,6.9,%";
    const draft = await api.post("/api/records/ingest").set(bearer(doctorToken))
      .field("patientId", PATIENT)
      .attach("file", Buffer.from(csv), { filename: "credits.csv", contentType: "text/csv" })
      .expect(201);
    await api.patch("/api/records/" + draft.body.record.id + "/review").set(bearer(doctorToken))
      .send({ observedAt: "2025-12-03", values: [{ name: "hba1c", value: 6.9, unit: "%" }] }).expect(200);
    const res = await api.get("/api/analytics/credits").set(bearer(doctorToken)).expect(200);
    expect(res.body.balance).toBeGreaterThanOrEqual(10);
  });

  it("suppresses small monthly groups by unique patient and scopes hospital exports", async () => {
    const store = getStore();
    for (let i = 0; i < 7; i++) {
      await store.set("records", `cohort_${i}`, {
        patientId: `person_${Math.min(4, i)}`, institutionId: i === 4 || i === 5 ? "external" : "inst_m6",
        observedAt: "2025-10-10", type: "lab", lifecycle: i === 6 ? "archived" : "accessible",
      });
    }
    const admin = await api.get("/api/analytics/population").set(bearer(adminToken)).expect(200);
    expect(admin.body.months).toEqual([{ month: "2025-10", patients: 5, records: 6 }]);
    const restricted = await api.get("/api/reports/population?format=json").set(bearer(hospitalToken)).expect(200);
    expect(restricted.body.months).toEqual([]);
    const csv = await api.get("/api/reports/population?format=csv").set(bearer(adminToken)).expect(200);
    expect(csv.text).toContain("2025-10,5,6");
    expect(csv.text).not.toContain("person_");
  });

  it("excludes hidden records from dashboard and lab export and avoids incompatible ranges", async () => {
    for (const lifecycle of ["manual_review", "archived", "deleted", "accessible"]) {
      await getStore().set("records", lifecycle, {
        patientId: PATIENT, type: "lab", observedAt: "2026-09-30", lifecycle,
        values: [{ name: "Glucose", value: lifecycle === "accessible" ? 5 : 12345, unit: "mmol/L" }],
      });
    }
    const analytics = await api.get(`/api/analytics/patient/${PATIENT}`).set(bearer(patientToken)).expect(200);
    expect(analytics.body.indicators.glucose.value).toBe(5);
    expect(analytics.body.indicators.glucose.flag).toBeUndefined();
    expect(JSON.stringify(analytics.body.records)).not.toContain("12345");
    const labs = await api.get(`/api/reports/labs?patientId=${PATIENT}&format=csv`).set(bearer(patientToken)).expect(200);
    expect(labs.text).toContain("Glucose,5,mmol/L");
    expect(labs.text).not.toContain("12345");
  });
});
