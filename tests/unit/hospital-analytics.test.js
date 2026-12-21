import { beforeAll, describe, expect, it } from "vitest";
import { hospitalAnalytics, legacyHospitalPopulation } from "../../src/services/hospital-analytics.service.js";
import { getStore } from "../../src/store/index.js";

const AS_OF = new Date("2026-12-15T12:00:00.000Z");
const A = "kpi_fixture_hospital_a";
const B = "kpi_fixture_hospital_b";
const doctor = "kpi_fixture_doctor_a";
const inactive = "kpi_fixture_inactive_doctor";
const SUBJECTS = Array.from({ length:12 }, (_, i) => "kpi_fixture_patient_" + i);
const at = (date, time = "00:00") => new Date(`${date}T${time}:00Z`);
const requestFor = (hospital = A) => ({
  user:{ uid:`${hospital}_manager`, role:"hospital_admin" },
  // Authorization must derive the current canonical membership instead.
  affiliation:{ institutionId:hospital === A ? B : A, type:"hospital", active:true },
});
const input = [];
function add(collection, id, row) { input.push([collection, id, row]); }

beforeAll(async () => {
  for (const id of [A, B]) {
    add("institutions", id, { name:id, type:"hospital", organizationType:"hospital", organizationStatus:"active", active:true });
    add("users", `${id}_manager`, { role:"hospital_admin", institutionId:id, status:"active", organizationAdmin:true });
  }
  add("users", doctor, { role:"doctor", institutionId:A, status:"active", name:"Synthetic doctor" });
  add("doctors", doctor, { institutionId:A, active:true, verified:true });
  add("users", inactive, { role:"doctor", institutionId:A, status:"active", name:"Synthetic inactive worklist doctor" });
  add("doctors", inactive, { institutionId:A, active:true, verified:true });
  add("users", `${A}_disabled_doctor`, { role:"doctor", institutionId:A, status:"inactive", name:"Synthetic disabled doctor" });
  add("doctors", `${A}_disabled_doctor`, { institutionId:A, active:false, verified:true });
  add("users", "unauthorized_manager", { role:"hospital_admin", institutionId:A, status:"active", organizationAdmin:false });
  add("users", "ordinary_patient", { role:"patient", status:"active" });
  add("accountInvites", "pending_dated", { organizationId:A, role:"doctor", state:"pending",
    createdAt:at("2026-12-10"), expiresAt:at("2026-12-17"), recipientEmail:"sensitive-invite-fixture@example.com" });
  add("accountInvites", "expired", { organizationId:A, role:"doctor", state:"pending",
    createdAt:at("2026-12-01"), expiresAt:at("2026-12-15","12:00") });
  add("accountInvites", "claimed", { organizationId:A, role:"doctor", state:"claimed",
    createdAt:at("2026-12-11"), expiresAt:at("2026-12-20") });
  add("accountInvites", "foreign_invite", { organizationId:B, role:"doctor", state:"pending",
    createdAt:at("2026-12-11"), expiresAt:at("2026-12-20") });

  for (const [i, patientId] of SUBJECTS.entries()) {
    const recent = i < 6;
    add("users", patientId, { role:"patient", name:"Sensitive synthetic name", status:"active" });
    add("patients", patientId, { dateOfBirth:recent ? "1996-10-01" : "1950-01-01",
      gender:recent ? "female" : "male", chronicDiseases:recent ? ["Diabetes mellitus", "rare-secret-condition"] : [] });
    add("hospitalEnrollments", "eligible_" + i, { hospitalId:A, patientId,
      doctorId:recent ? doctor : null, state:"active", patientAgreed:true,
      createdAt:at(recent ? "2026-11-25" : "2026-07-01") });
    add("records", "foreign_record_" + i, { institutionId:B, patientId, type:"visit", lifecycle:"accessible",
      observedAt:at("2026-12-08") });
    if (!recent) continue;
    // Duplicate agreed relations do not increase the census or move enrollment forward.
    add("hospitalCareRelationships", "care_" + i, { hospitalId:A, patientId, doctorId:doctor, state:"active",
      hospitalAttributed:true, createdAt:at("2026-12-01") });
    for (const [j, [type, date]] of [["lab","2026-11-28"],["lab","2026-12-04"],["visit","2026-12-04"]].entries()) {
      add("records", `present_${i}_${j}`, { institutionId:A, patientId, type, lifecycle:"accessible", uploadedBy:doctor,
        observedAt:at(date), summary:"sensitive-raw-record-fixture" });
    }
    for (const [j, status] of [null,"ready","handed_over","cancelled"].entries()) {
      add("prescriptions", `issued_${i}_${j}`, { institutionId:A, patientId, doctorId:doctor,
        status:"confirmed", confirmedAt:at("2026-12-08"), orderStatus:status, ...(status && { pharmacyId:"fixture-shop" }) });
    }
    add("prescriptions", "draft_" + i, { institutionId:A, patientId, doctorId:doctor,
      status:"pending", confirmedAt:at("2026-12-08") });
    add("prescriptions", "no_attribution_" + i, { patientId, doctorId:doctor,
      status:"confirmed", confirmedAt:at("2026-12-08") });
    const conversationId = "conversation_" + i;
    add("conversations", conversationId, { role:"doctor", patientId, otherUserId:doctor });
    for (const [j, [senderId, time, institutionId]] of [
      [patientId, "08:00", A], [patientId, "08:10", A], [doctor, "08:30", A],
      [doctor, "08:45", A], [patientId, "09:00", A], [doctor, "09:30", B],
    ].entries()) {
      add("messages", `message_${i}_${j}`, { conversationId, institutionId, senderId, sentAt:at("2026-12-03", time), type:"text",
        text:"sensitive-patient-message-fixture" });
    }
    add("consents", "direct_" + i, { patientId, granteeType:"institution", granteeId:A, scope:["records"], status:"active",
      grantedAt:at("2026-11-25"), expiresAt:at("2026-12-16") });
    const state = { patientId, schemaVersion:3, epoch:"fixture-epoch-" + i };
    const slot = { id:"emergency_" + i, createdAt:at("2026-11-25"), expiresAt:at("2026-12-16") };
    add("wearableAccess", patientId, { ...state, qr:slot });
    add("emergencyQr", slot.id, { ...state, ...slot });
  }
  for (const [id, lifecycle, date] of [
    ["before_roster","accessible","2026-11-01"], ["archived","archived","2026-12-04"],
    ["under_review","manual_review","2026-12-04"], ["after_now","accessible","2026-12-16"],
  ]) {
    add("records", id, { institutionId:A, patientId:SUBJECTS[0], type:"lab", lifecycle, observedAt:at(date) });
  }
  for (let i = 0; i < 6; i += 1) {
    const patientId = "ineligible_name_fixture_" + i;
    add("users", patientId, { role:"patient", status:"active" });
    add("patients", patientId, { gender:"male", dateOfBirth:"2000-01-01" });
    add("hospitalEnrollments", "not_agreed_" + i, { hospitalId:A, patientId, state:"active", patientAgreed:false,
      createdAt:at("2026-08-01") });
    add("records", "not_rostered_" + i, { institutionId:A, patientId, type:"lab", lifecycle:"accessible", observedAt:at("2026-12-04") });
  }
  add("consents", "another_tenant", { patientId:SUBJECTS[6], granteeType:"institution", granteeId:B,
    scope:["records"], status:"active", grantedAt:at("2026-08-01"), expiresAt:at("2026-12-16") });
  add("consents", "not_data_sharing", { patientId:SUBJECTS[6], granteeType:"institution", granteeId:A,
    scope:["prescriptions"], status:"active", grantedAt:at("2026-08-01"), expiresAt:at("2026-12-16") });
  add("consents", "expired_other", { patientId:SUBJECTS[7], granteeType:"institution", granteeId:A,
    scope:["records"], status:"active", grantedAt:at("2026-08-01"), expiresAt:at("2026-12-15","12:00") });
  const store = getStore();
  for (const [collection, id, row] of input) await store.set(collection, id, row);
});

describe("Plan 08 hospital operations calculations", () => {
  it("matches independently counted roster, activity, workload, UTC records and prescription cells", async () => {
    const out = await hospitalAnalytics(requestFor(), { now:AS_OF });
    const rawRecords = input.filter(([table, id]) => table === "records" && id.startsWith("present_")).map(([, , row]) => row);
    const rawRx = input.filter(([table, id]) => table === "prescriptions" && id.startsWith("issued_")).map(([, , row]) => row);
    const patientCount = new Set(rawRecords.map(({ patientId }) => patientId)).size;
    const december = rawRecords.filter((row) => row.observedAt.getUTCMonth() === 11);
    const decemberVisitCount = december.filter((row) => row.type === "visit").length;
    expect(out.generatedAt).toBe(AS_OF.toISOString());
    expect(out.windows).toEqual({ periodStart:at("2026-11-15","12:00").toISOString(),
      activeSince:at("2026-09-16","12:00").toISOString(), monthStart:at("2026-01-01").toISOString(),
      weekStart:at("2026-09-28").toISOString(), timezone:"UTC" });
    expect(out.patients).toEqual({ registeredTotal:SUBJECTS.length, new:6, active:patientCount });
    expect(out.doctors).toMatchObject({ total:3, active:2, pendingInvitations:1 });
    expect(out.doctors.workload.find((row) => row.doctorId === doctor)).toEqual({
      doctorId:doctor, name:"Synthetic doctor", active:true, lastActiveAt:"2026-12-08",
      patients:patientCount, prescriptions:rawRx.length,
    });
    expect(out.records.byMonth).toHaveLength(12);
    expect(out.records.byMonth.at(-1)).toEqual({ month:"2026-12", patients:patientCount, records:december.length, visits:decemberVisitCount });
    expect(out.records.byMonth.at(-2)).toEqual({ month:"2026-11", patients:patientCount, records:rawRecords.length - december.length, visits:null });
    expect(out.records.byType.find(({ type }) => type === "lab").count).toBe(rawRecords.length - decemberVisitCount);
    expect(out.prescriptions.byWeek).toHaveLength(12);
    expect(out.prescriptions.byWeek.find(({ week }) => week === "2026-12-07").count).toBe(rawRx.length);
    const rawStatus = new Map([[null,"issued"],["ready","with_pharmacy"],["handed_over","fulfilled"],["cancelled","cancelled"]]);
    for (const [orderStatus, status] of rawStatus.entries()) {
      expect(out.prescriptions.byStatus.find((row) => row.status === status).count)
        .toBe(rawRx.filter((row) => row.orderStatus === orderStatus).length);
    }
    expect(out.attention.pendingInvitations).toEqual([{ createdAt:at("2026-12-10").toISOString(), expiresAt:at("2026-12-17").toISOString() }]);
    expect(out.attention.doctorsWithoutRecentActivity).toEqual([{ doctorId:inactive, name:"Synthetic inactive worklist doctor" }]);
  });

  it("derives message metric, coverages and mix without returning identifiers, raw values or sparse categories", async () => {
    const out = await hospitalAnalytics(requestFor(), { now:AS_OF });
    const observed = input.filter(([table, , row]) => table === "messages" && row.institutionId === A);
    const answeredPairs = SUBJECTS.slice(0, 6).map((_, i) => {
      const thread = observed.filter(([, , row]) => row.conversationId === "conversation_" + i);
      return (thread[2][2].sentAt - thread[0][2].sentAt) / 60000;
    });
    expect(out.messaging).toEqual({ meanFirstResponseMinutes:answeredPairs.reduce((a, b) => a + b) / answeredPairs.length,
      unanswered:answeredPairs.length, sourceStatus:"observed" });
    expect(out.attention.unansweredMessages).toBe(answeredPairs.length);
    expect(out.coverage).toEqual({
      consent:{ patients:6, total:12, percent:50 },
      emergency:{ patients:6, total:12, percent:50 },
    });
    expect(out.mix.ageBands).toEqual([
      { band:"0-17", count:null }, { band:"18-39", count:6 }, { band:"40-64", count:null },
      { band:"65+", count:6 }, { band:"unknown", count:null },
    ]);
    expect(out.mix.sex).toEqual([{ sex:"female", count:6 }, { sex:"male", count:6 }, { sex:"unknown", count:null }]);
    expect(out.mix.conditions).toEqual([{ condition:"diabetes", count:6 }]);
    expect(JSON.stringify(out)).not.toMatch(/sensitive-|kpi_fixture_patient_|conversation_|rare-secret-condition|fixture-shop|recipientEmail/);
  });

  it("checks the canonical admin affiliation and does not include cross-tenant or unattributed work", async () => {
    const another = await hospitalAnalytics(requestFor(B), { now:AS_OF });
    expect(another.patients).toEqual({ registeredTotal:null, new:null, active:null });
    expect(another.records.byMonth.every(({ records }) => records === null)).toBe(true);
    expect(another.doctors).toEqual({ total:0, active:0, pendingInvitations:1, workload:[] });
    expect(another.messaging).toEqual({ meanFirstResponseMinutes:null, unanswered:null, sourceStatus:"unavailable" });
    expect(JSON.stringify(another)).not.toContain(doctor);
    await expect(hospitalAnalytics({ user:{ uid:"unauthorized_manager", role:"hospital_admin" } }, { now:AS_OF }))
      .rejects.toMatchObject({ status:403 });
    await expect(hospitalAnalytics({ user:{ uid:"ordinary_patient", role:"patient" } }, { now:AS_OF }))
      .rejects.toMatchObject({ status:403 });
    const legacy = await legacyHospitalPopulation(requestFor(), { now:AS_OF });
    expect(legacy.months).toEqual([{ month:"2026-11", patients:6, records:6 }, { month:"2026-12", patients:6, records:12 }]);
  });

  it("suppresses repeated events from one distinct patient and protects the hidden remainder of a partition", async () => {
    const store = getStore();
    for (let i = 0; i < 6; i += 1) {
      await store.set("records", "rare_labs_" + i, { institutionId:A, type:"lab", patientId:SUBJECTS[6],
        lifecycle:"accessible", observedAt:at("2026-08-05") });
    }
    await store.set("records", "rare_note", { institutionId:A, type:"note", patientId:SUBJECTS[6],
      lifecycle:"accessible", observedAt:at("2026-12-06") });
    const out = await hospitalAnalytics(requestFor(), { now:AS_OF });
    expect(out.records.byMonth.find(({ month }) => month === "2026-08")).toEqual({
      month:"2026-08", patients:null, records:null, visits:null,
    });
    expect(out.records.byType.find(({ type }) => type === "note").count).toBeNull();
    expect(out.records.byType.find(({ type }) => type === "lab").count).toBeNull();
    expect(out.records.byType.find(({ type }) => type === "visit").count).toBe(6);
  });
});
