import { beforeAll, describe, expect, it } from "vitest";
import { getStore } from "../../src/store/index.js";
import { createTextPdf } from "../../src/services/pdf-report.service.js";
import { extractPdfText } from "../../src/services/pdf.service.js";
import { api, bearer, fixtureAccount, fixtureSession } from "../fixtures/plan08-admin.js";

const route = "/api/analytics/dashboard";
const exportRoute = "/api/reports/dashboard-history";
const patientId = "fixture-dashboard-patient";
const clinicianId = "fixture-dashboard-clinician";
const realId = "fixture-dashboard-source";
let owner, doctor, nonconsentingDoctor;

beforeAll(async () => {
  const store = getStore();
  const patient = await fixtureAccount(patientId, "patient");
  const clinician = await fixtureAccount(clinicianId, "doctor");
  const outside = await fixtureAccount("fixture-dashboard-outside-clinician", "doctor");
  await store.set("doctors", clinician.id, { verified: true, active: true });
  await store.set("doctors", outside.id, { verified: true, active: true });
  await store.set("patients", patient.id, {
    name: "Synthetic Dashboard Patient", dateOfBirth: "1986-06-08", phone: "01234560000",
    allergies: ["Synthetic allergy", { name: "Documented serious allergy", severity: "critical" }],
    chronicDiseases: ["Synthetic condition", { name: "Documented stable condition", status: "stable" }],
  });
  await store.set("consents", "fixture_dashboard_records", {
    patientId, granteeType: "doctor", granteeId: clinicianId, scope: ["records"], status: "active", grantedAt: new Date(),
  });
  await store.set("institutions", "fixture-dashboard-provider", {
    type: "hospital", name: "Synthetic Reporting Institution", active: true, verified: true,
  });
  const shape = { patientId, institutionId: "fixture-dashboard-provider", type: "lab", observedAt: "2026-11-01",
    title: "Synthetic laboratory report", sourceFormat: "manual", reviewed: true, lifecycle: "accessible" };
  await store.set("records", realId, { ...shape, summary: "Synthetic recorded summary", uploadId: "unshared-upload-reference",
    raw: { identifier: "not-projected" }, data: { values: [
      { name: "HbA1c", value: 6.5, unit: "%", referenceLow: 4, referenceHigh: 5.6 },
      { name: "Glucose", value: 107, unit: "mg/dL" },
      { name: "Comparison only", value: 12, unit: "mg/dL", comparator: "<" },
      { name: "Different units", value: 5, unit: "mmol/L", referenceLow: 70, referenceHigh: 100, referenceUnit: "mg/dL" },
    ] },
  });
  await store.set("records", "fixture-dashboard-draft", { ...shape, reviewed: false, title: "HIDDEN DRAFT TITLE", lifecycle: "manual_review" });
  await store.set("records", "fixture-dashboard-archived", { ...shape, lifecycle: "archived", title: "HIDDEN ARCHIVED TITLE" });
  await store.set("records", "fixture-dashboard-undated", { ...shape, observedAt: "2026-11-01T14:15:00", title: "LOCAL TIME WITHOUT ZONE" });
  await store.set("prescriptions", "fixture-dashboard-rx-ignored", {
    patientId, status: "confirmed", orderStatus: "received", createdAt: new Date(),
    items: [{ name: "Prescription orders are not courses" }],
  });
  for (const [id, startDate, endDate, status] of [
    ["active", "2026-09-10", null, "active"],
    ["past", "2026-07-01", "2026-08-01", "past"],
    ["undated", null, null, "past"],
  ]) await store.set("medicationCourses", "fixture-dashboard-" + id, {
    patientId, name: "Synthetic course " + id, documented: true, startDate, endDate, status,
  });
  [owner, doctor, nonconsentingDoctor] = await Promise.all([patient, clinician, outside]
    .map(async account => bearer(await fixtureSession(account))));
});

describe("private care dashboard read and export contract", () => {
  it("serves recorded numeric values only, with source names and honest recorded bounds and date precision", async () => {
    const { body, headers } = await api.post(route + "/records").set(owner).send({}).expect(200);
    expect(headers["cache-control"]).toMatch(/private, no-store/);
    expect(body).toEqual({ complete: true, records: [{
      id: realId, date: "2026-11-01", type: "lab", title: "Synthetic laboratory report",
      institution: "Synthetic Reporting Institution", values: [
        { name: "HbA1c", value: 6.5, unit: "%", referenceLow: 4, referenceHigh: 5.6 },
        { name: "Glucose", value: 107, unit: "mg/dL", referenceLow: null, referenceHigh: null },
        { name: "Different units", value: 5, unit: "mmol/L", referenceLow: null, referenceHigh: null },
      ],
    }] });
    const detail = await api.post(route + "/record").set(doctor).send({ patientId, recordId: realId }).expect(200);
    expect(detail.body.record).toMatchObject({ id: realId, summary: "Synthetic recorded summary", sourceFormat: "manual" });
    expect(detail.body.record).not.toHaveProperty("patientId");
    expect(detail.body.record).not.toHaveProperty("uploadId");
    expect(detail.body.record).not.toHaveProperty("raw");
    await api.post(route + "/record").set(owner).send({ recordId: "fixture-dashboard-draft" }).expect(404);
  });

  it("offers only the current consented patient to the clinician and scopes stored-evidence summary", async () => {
    const allowed = await api.get(route + "/recipients").set(doctor).expect(200);
    expect(allowed.body).toEqual({ complete: true, patients: [{ id: patientId, name: "Synthetic Dashboard Patient" }] });
    expect((await api.get(route + "/recipients").set(nonconsentingDoctor).expect(200)).body.patients).toEqual([]);
    await api.get(route + "/recipients").set(owner).expect(403);
    await api.post(route + "/records").set(nonconsentingDoctor).send({ patientId }).expect(403);
    const summary = await api.post(route + "/summary").set(doctor).send({ patientId, language: "en" }).expect(200);
    expect(summary.body.text).toContain("HbA1c");
    expect(summary.body.dateRange).toHaveProperty("from");
    expect(summary.body.disclaimer).toBeTruthy();
  });

  it("projects adult status and documented clinical labels without DOB, Rx-derived dates or personal details", async () => {
    const profile = await api.get(route + "/profile").set(owner).expect(200);
    expect(profile.body).toEqual({
      adult: true,
      conditions: [{ name: "Synthetic condition" }, { name: "Documented stable condition", status: "stable" }],
      allergies: [{ name: "Synthetic allergy" }, { name: "Documented serious allergy", severity: "critical" }],
    });
    const meds = await api.get(route + "/medications").set(owner).expect(200);
    expect(meds.body).toEqual({ complete: true, undatedCount: 1, courses: [
      { id: "fixture-dashboard-past", status: "past", name: "Synthetic course past", startDate: "2026-07-01", endDate: "2026-08-01" },
      { id: "fixture-dashboard-active", status: "active", name: "Synthetic course active", startDate: "2026-09-10", endDate: null },
    ] });
    await api.get(route + "/medications").set(doctor).expect(403);
  });

  it("finishes long reports as multiple real PDF pages", async () => {
    const buffer = await createTextPdf("Synthetic pagination fixture", Array.from({ length: 125 }, (_row, index) =>
      "Fictional record " + (index + 1) + ": " + "Documented training text. ".repeat(6)));
    expect(buffer.subarray(0, 5).toString()).toBe("%PDF-");
    expect(buffer.toString("latin1").match(/\/Type \/Page\b/g)?.length).toBeGreaterThan(1);
  });

  it("delivers private PDF and FHIR files for authorized scopes without invented values or active condition status", async () => {
    const pdf = await api.post(exportRoute).set(owner).send({ format: "pdf" }).expect(200);
    expect(pdf.headers["content-type"]).toContain("application/pdf");
    expect(pdf.headers["content-disposition"]).toBe('attachment; filename="history.pdf"');
    expect(pdf.body.subarray(0, 5).toString()).toBe("%PDF-");
    const { text } = await extractPdfText(pdf.body);
    expect(text).toContain("Confidential");
    expect(text).not.toMatch(/Academic demo|Synthetic showcase/i);
    const fhir = await api.post(exportRoute).set(doctor).send({ format: "fhir", patientId }).expect(200);
    expect(fhir.headers["cache-control"]).toBe("private, no-store");
    expect(fhir.headers["content-type"]).toContain("application/fhir+json");
    expect(fhir.headers["content-disposition"]).toBe('attachment; filename="history.fhir.json"');
    expect(fhir.body.type).toBe("collection");
    const resources = fhir.body.entry.map(entry => entry.resource);
    expect(resources.find(resource => resource.resourceType === "Patient")).not.toHaveProperty("telecom");
    expect(resources.filter(resource => resource.resourceType === "Condition").every(resource => !resource.clinicalStatus)).toBe(true);
    expect(resources.find(resource => resource.code?.text === "Glucose")).not.toHaveProperty("referenceRange");
    expect(resources.find(resource => resource.code?.text === "HbA1c").referenceRange[0].high).toEqual({ value: 5.6, unit: "%" });
    expect(resources.some(resource => resource.code?.text === "Comparison only")).toBe(false);
    await api.post(exportRoute).set(nonconsentingDoctor).send({ format: "fhir", patientId }).expect(403);
    await api.get("/api/reports/history?format=fhir").set(owner).expect(200);
  });
});
