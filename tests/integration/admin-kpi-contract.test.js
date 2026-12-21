import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AUDIT_VERSION, auditReference } from "../../src/services/audit-fields.js";
import { getStore } from "../../src/store/index.js";
import { api, assertNoStore, bearer, fixtureAccount, fixtureHospital, fixtureSession } from "../fixtures/plan08-admin.js";

const A = "p08_metrics_a";
const B = "p08_metrics_b";
const oldDate = "2026-08-01T08:00:00.000Z";
const newDate = "2026-12-01T08:00:00.000Z";
const inMonth = "2026-12-10T10:00:00.000Z";
const past = "2026-09-05T10:00:00.000Z";
const now = "2026-12-15T12:00:00.000Z";
const future = "2026-12-26T10:00:00.000Z";
const hospitalAnalytics = "/api/hospital-admin/analytics";
const platformMetrics = "/api/admin/metrics";
const north = Array.from({ length: 12 }, (_, i) => "p08_kpi_n" + i);
const south = [north[0], ...Array.from({ length: 5 }, (_, i) => "p08_kpi_s" + i)];
const people = [...new Set([...north, ...south])];
const records = [];
const prescriptions = [];
const assignments = [];
const uploads = [];
const logins = [];
const clinicianReplies = [];
const pharmacyReplies = [];
const groupSize = rows => new Set(rows.map(row => row.patientId)).size;
const utc = value => new Date(value).toISOString();
const addedMinutes = (source, minutes) => utc(Date.parse(source) + 60_000 * minutes);
let northSession, southSession, systemSession, ordinarySession;

async function insert(collection, rows) {
  for (const row of rows) await getStore().set(collection, row.id, row);
}

function record(id, patientId, institutionId, observedAt, type = "lab", lifecycle = "accessible") {
  return { id, patientId, institutionId, observedAt, lifecycle, type, reviewed: true };
}

function scopedAt(hospitalId, patientIds, prefix) {
  return records.filter(row => row.institutionId === hospitalId && patientIds.includes(row.patientId)
    && row.lifecycle === "accessible" && row.observedAt.startsWith(prefix));
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(now));
  await fixtureHospital(A, "Synthetic KPI North");
  await fixtureHospital(B, "Synthetic KPI South");
  await insert("institutions", [
    { id: "p08_kpi_registered_lab", type: "laboratory", organizationType: "lab",
      organizationStatus: "pending", name: "Synthetic Pending Lab", active: false, verified: false, createdAt: newDate },
    { id: "p08_kpi_retained_hospital", type: "hospital", organizationType: "hospital",
      organizationStatus: "removed_soft", name: "Synthetic Retained Hospital", active: false, verified: false, createdAt: oldDate },
  ]);
  const managerA = await fixtureAccount("p08_kpi_admin_a", "hospital_admin", { institutionId: A, organizationAdmin: true });
  const managerB = await fixtureAccount("p08_kpi_admin_b", "hospital_admin", { institutionId: B, organizationAdmin: true });
  const system = await fixtureAccount("p08_kpi_admin_platform", "admin");
  const clinician = await fixtureAccount("p08_kpi_clinician", "doctor", { institutionId: A });
  const pharmacyId = "p08_kpi_pharmacy";
  const dispenser = await fixtureAccount("p08_kpi_desk", "pharmacy", { institutionId: pharmacyId });
  await insert("doctors", [{ id: clinician.id, institutionId: A, active: true, status: "active", verified: true }]);
  await insert("pharmacies", [{ id: pharmacyId, institutionId: pharmacyId, name: "Synthetic KPI Pharmacy",
    status: "approved", active: true, createdAt: oldDate }]);
  for (const [i, id] of people.entries()) {
    await fixtureAccount(id, "patient", { name: "Synthetic KPI Person " + i });
    const conditions = i < 6 ? ["asthma"] : [];
    if (i === 0) conditions.push("diabetes");
    await insert("patients", [{ id, dateOfBirth: i < 6 ? "1996-01-01" : "1950-01-01",
      gender: i < 6 ? "female" : "male", chronicDiseases: conditions }]);
    const createdAt = i < 5 ? "2026-12-15T08:00:00.000Z"
      : i < 10 ? "2026-12-12T08:00:00.000Z" : inMonth.replace("12-10", "12-02");
    logins.push({ id: "p08_access_" + i, action: "login_success", actorRole: "patient",
      actorId: auditReference("actor", id), version: AUDIT_VERSION, createdAt });
  }
  await insert("accessLog", logins);
  const enrollments = [
    ...north.map((patientId, i) => ({ id: "p08_enr_n" + i, hospitalId: A, patientId,
      patientAgreed: true, state: "active", doctorId: clinician.id, createdAt: i < 6 ? newDate : oldDate })),
    ...south.map((patientId, i) => ({ id: "p08_enr_s" + i, hospitalId: B, patientId,
      patientAgreed: true, state: "active", doctorId: null, createdAt: oldDate })),
  ];
  await insert("hospitalEnrollments", enrollments);
  await insert("consents", north.slice(0, 6).map((patientId, i) => ({ id: "p08_kpi_consent_" + i,
    patientId, granteeId: A, granteeType: "institution", status: "active", scope: ["records"],
    grantedAt: newDate, expiresAt: future })));
  for (const [i, patientId] of north.slice(0, 6).entries()) {
    const capability = { id: "p08_kpi_wearable_" + i, patientId, schemaVersion: 3,
      epoch: "synthetic-kpi-" + i, createdAt: newDate, expiresAt: future };
    await insert("emergencyQr", [capability]);
    await insert("wearableAccess", [{ id: patientId, patientId, schemaVersion: 3, epoch: capability.epoch,
      qr: { id: capability.id, createdAt: newDate, expiresAt: future } }]);
  }

  records.push(...north.slice(0, 6).map((patientId, i) => record("p08_r_n" + i, patientId, A, inMonth)));
  records.push(record("p08_r_dup", north[0], A, inMonth),
    record("p08_r_visit", north[0], A, inMonth, "visit"));
  records.push(...[6, 7, 6, 7].map((i, n) => record("p08_r_early" + n, north[i], A, past)));
  records.push(...south.map((patientId, i) => record("p08_r_s" + i, patientId, B, inMonth)));
  records.push(record("p08_r_other_enrollment", south[1], A, inMonth),
    record("p08_r_old_relation", north[2], A, past),
    record("p08_r_archived", north[3], A, inMonth, "lab", "archived"));
  await insert("records", records);

  prescriptions.push(...north.slice(0, 6).map((patientId, i) => ({ id: "p08_rx_n" + i, patientId,
    institutionId: A, doctorId: clinician.id, status: "confirmed", confirmedAt: inMonth })));
  prescriptions.push({ id: "p08_rx_draft", patientId: north[2], institutionId: A, doctorId: clinician.id,
    status: "draft", confirmedAt: inMonth });
  const threads = [], messages = [];
  for (const [i, patientId] of north.slice(0, 6).entries()) {
    const conversationId = "p08_doctor_thread_" + i;
    const first = inMonth;
    const reply = addedMinutes(first, 10 + 2 * i);
    clinicianReplies.push({ first, reply });
    threads.push({ id: conversationId, role: "doctor", patientId, otherUserId: clinician.id, institutionId: A });
    messages.push(
      { id: conversationId + "_1", conversationId, senderId: patientId, institutionId: A, type: "text", sentAt: first },
      { id: conversationId + "_2", conversationId, senderId: patientId, institutionId: A, type: "text", sentAt: addedMinutes(first, 1) },
      { id: conversationId + "_3", conversationId, senderId: clinician.id, institutionId: A, type: "text", sentAt: reply },
    );
  }
  for (const [i, patientId] of [...south.slice(0, 5), ...south.slice(0, 5)].entries()) {
    const orderId = "p08_rx_pharm_" + i;
    const assignmentId = "p08_rx_assign_" + i;
    const conversationId = "p08_pharmacy_thread_" + i;
    const orderStatus = i < 5 ? "received" : "completed";
    prescriptions.push({ id: orderId, patientId, institutionId: B, status: "confirmed",
      confirmedAt: inMonth, pharmacyId, currentAssignmentId: assignmentId });
    assignments.push({ id: assignmentId, orderId, patientId, pharmacyId, state: "current",
      orderStatus, assignedAt: inMonth, conversationId });
    threads.push({ id: conversationId, role: "pharmacy", orderId, assignmentId, pharmacyId, patientId });
    const first = inMonth;
    const reply = addedMinutes(first, 8 + i);
    pharmacyReplies.push({ first, reply });
    messages.push(
      { id: conversationId + "_1", conversationId, senderId: patientId, sentAt: first },
      { id: conversationId + "_2", conversationId, senderId: dispenser.id, sentAt: reply },
    );
  }
  await insert("prescriptions", prescriptions);
  await insert("pharmacyAssignments", assignments);
  await insert("conversations", threads);
  await insert("messages", messages);
  uploads.push(...[...north.slice(0, 6), north[0]].map((patientId, i) =>
    ({ id: "p08_kpi_upload_busy_" + i, patientId, createdAt: inMonth })));
  uploads.push(...Array.from({ length: 8 }, (_, i) =>
    ({ id: "p08_kpi_upload_small_" + i, patientId: north[i % 2], createdAt: addedMinutes(inMonth, 1440) })));
  await insert("uploads", uploads);

  [northSession, southSession, systemSession, ordinarySession] = await Promise.all(
    [managerA, managerB, system, { id: north[0], role: "patient", email: north[0] + "@example.com" }].map(fixtureSession),
  );
});

afterAll(() => vi.useRealTimers());

describe("Plan 08 metrics match independently enumerated synthetic raw activity", () => {
  it("computes hospital-only trends, coverage, published Rx and first-response time, suppressing small cells", async () => {
    const northResponse = await api.get(hospitalAnalytics).set(bearer(northSession)).expect(200);
    const southResponse = await api.get(hospitalAnalytics).set(bearer(southSession)).expect(200);
    assertNoStore(northResponse);
    const N = northResponse.body;
    const S = southResponse.body;
    const ownDecember = scopedAt(A, north, "2026-12");
    const otherDecember = scopedAt(B, south, "2026-12");
    expect(N.minimumPatients).toBe(5);
    expect(N.patients).toEqual({ registeredTotal: north.length, new: 6, active: groupSize(ownDecember) });
    expect(S.patients.registeredTotal).toBe(south.length);
    expect(N.records.byMonth.find(row => row.month === "2026-12")).toEqual({
      month: "2026-12", patients: groupSize(ownDecember), records: ownDecember.length, visits: null,
    });
    expect(S.records.byMonth.find(row => row.month === "2026-12")).toEqual({
      month: "2026-12", patients: groupSize(otherDecember), records: otherDecember.length, visits: null,
    });
    expect(N.records.byMonth.find(row => row.month === "2026-09")).toMatchObject({ patients: null, records: null });
    expect(N.records.byType.find(row => row.type === "visit")?.count).toBeNull();
    expect(N.records.byType.find(row => row.type === "lab")?.count).toBeNull();
    const issued = prescriptions.filter(row => row.institutionId === A && row.status === "confirmed");
    expect(N.prescriptions.byStatus.find(row => row.status === "issued")?.count).toBe(issued.length);
    expect(N.prescriptions.byWeek.find(row => row.week === "2026-12-07")?.count).toBe(issued.length);
    const elapsed = clinicianReplies.map(({ first, reply }) => (Date.parse(reply) - Date.parse(first)) / 60_000);
    expect(N.messaging.meanFirstResponseMinutes).toBe(elapsed.reduce((a, b) => a + b, 0) / elapsed.length);
    expect(N.coverage.consent).toEqual({ patients: 6, total: north.length, percent: 50 });
    expect(N.coverage.emergency).toEqual({ patients: 6, total: north.length, percent: 50 });
    expect(N.mix.conditions).toEqual([{ condition: "asthma", count: 6 }]);
    await api.get(hospitalAnalytics).set(bearer(ordinarySession)).expect(403);
    await api.get(hospitalAnalytics).set(bearer(systemSession)).expect(403);
  });

  it("computes platform counts and funnel from canonical sources without exposing small upload cohorts", async () => {
    const platform = await api.get(platformMetrics).set(bearer(systemSession)).expect(200);
    assertNoStore(platform);
    const P = platform.body;
    expect(P.minimumPatients).toBe(5);
    expect(P.organizations.byTypeAndStatus.hospital).toMatchObject({ active: 2, removed_soft: 1 });
    expect(P.organizations.byTypeAndStatus.lab.pending).toBe(1);
    expect(P.organizations.pendingApprovals.map(row => row.name)).toEqual(["Synthetic Pending Lab"]);
    expect(P.users.active).toEqual({
      daily: logins.filter(row => row.createdAt.startsWith("2026-12-15")).length,
      weekly: logins.filter(row => row.createdAt >= "2026-12-09").length,
      monthly: logins.length,
    });
    const high = uploads.filter(row => row.createdAt.startsWith("2026-12-10"));
    expect(groupSize(high)).toBeGreaterThanOrEqual(5);
    expect(P.records.uploadsByDay.find(row => row.day === "2026-12-10")?.count).toBe(high.length);
    const low = uploads.filter(row => row.createdAt.startsWith("2026-12-11"));
    expect(low.length).toBeGreaterThan(5);
    expect(groupSize(low)).toBeLessThan(5);
    expect(P.records.uploadsByDay.find(row => row.day === "2026-12-11")?.count).toBeNull();

    const issued = prescriptions.filter(row => row.status === "confirmed").length;
    const completed = assignments.filter(row => row.orderStatus === "completed").length;
    const responses = pharmacyReplies.map(({ first, reply }) => Date.parse(reply) - Date.parse(first));
    expect(P.prescriptions).toMatchObject({
      issued, assigned: assignments.length, fulfilled: completed,
      assignmentRate: assignments.length / issued, fulfillmentRate: completed / assignments.length,
      averagePharmacyFirstResponseMs: responses.reduce((a, b) => a + b, 0) / responses.length,
      topPharmacies: [{ name: "Synthetic KPI Pharmacy", assignments: assignments.length }],
    });
    await api.get(platformMetrics).set(bearer(northSession)).expect(403);
  });
});
