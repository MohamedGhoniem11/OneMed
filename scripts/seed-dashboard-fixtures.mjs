/** Additive local-only training set, separate from the earlier clinical and administration fixtures.
 * Every measurement, source event and medication timing below is fictional training data,
 * not inferred from dispensing, a patient's health profile, or a treatment recommendation.
 */
export const DASHBOARD_FIXTURE_PATIENT = "user_patient_1";
export const DASHBOARD_FIXTURES_AS_OF = "2026-12-15T12:00:00.000Z";

const ward = "inst_alexandria_main";
const referenceLab = "inst_alexandria_lab";
const clinic = "inst_nasr_clinic";
const measured = (name, value, unit, low, high) => ({
  name, value, unit, referenceLow: low, referenceHigh: high,
  flag: value < low ? "low" : value > high ? "high" : "normal",
});
function record(id, observedAt, type, title, institutionId, details = {}) {
  return ["records", "demo10_" + id, {
    patientId: DASHBOARD_FIXTURE_PATIENT, institutionId, type, title, observedAt, createdAt: observedAt,
    uploadedBy: institutionId === referenceLab ? "user_lab_staff" : "user_doctor_1",
    source: institutionId === referenceLab ? "lab_upload" : "clinic",
    updatedAt: observedAt, reviewed: true, lifecycle: "accessible", status: "normal", ...details,
  }];
}

export function buildDashboardFixtures() {
  const rows = [
    record("visit", "2026-11-27T09:00:00.000Z", "visit", "Synthetic follow-up visit", ward,
      { summary: "Training scenario: routine longitudinal follow-up." }),
    record("imaging", "2026-12-06T09:00:00.000Z", "imaging", "Synthetic ultrasound review", ward,
      { modality: "US", sourceFormat: "manual", summary: "Training metadata only. No original image was stored." }),
    record("note", "2026-12-12T11:00:00.000Z", "note", "Synthetic treatment history note", ward,
      { summary: "Training scenario: medication course dates were documented separately." }),
  ];
  const points = [
    // date, credited lab, HbA1c, fasting glucose, LDL, total cholesterol, Hemoglobin, WBC, RBC, TSH, SYS, DIA
    ["2026-08-22", referenceLab, 6.5, 109, 120, 193, 13.0, 6900, 4.4, 2.4, 123, 81],
    ["2026-11-25", referenceLab, 6.3, 106, 113, 189, 13.6, 7200, 4.6, 2.3, 123, 78],
    ["2026-12-12", clinic, 6.2, 104, 109, 186, 13.4, 7050, 4.5, 2.5, 118, 76],
  ];
  for (const [day, organization, hba1c, glucose, ldl, cholesterol, hemoglobin, wbc, rbc, tsh, systolic, diastolic] of points) {
    const lab = [
      measured("HbA1c", hba1c, "%", 4.0, 5.6),
      measured("Glucose, Fasting", glucose, "mg/dL", 70, 100),
      measured("LDL", ldl, "mg/dL", 0, 100),
      measured("Total Cholesterol", cholesterol, "mg/dL", 0, 200),
      measured("Hemoglobin", hemoglobin, "g/dL", 12, 16),
      measured("WBC", wbc, "cells/µL", 4000, 11000),
      measured("RBC", rbc, "million/µL", 4, 5.4),
      measured("TSH", tsh, "mIU/L", 0.4, 4),
    ];
    rows.push(record("panel_" + day, day + "T09:30:00.000Z", "lab", "Synthetic longitudinal laboratory panel", organization,
      { status: "abnormal", data: { values: lab } }));
    rows.push(record("bp_" + day, day + "T10:00:00.000Z", "vital", "Synthetic blood pressure check", ward,
      { status: systolic > 120 || diastolic > 80 ? "monitor" : "normal", data: { values: [
        measured("Systolic", systolic, "mmHg", 90, 120), measured("Diastolic", diastolic, "mmHg", 60, 80),
      ] } }));
  }
  for (const [id, name, status, startDate, endDate] of [
    ["past", "Synthetic medication course A", "past", "2026-04-01", "2026-06-01"],
    ["active", "Synthetic medication course B", "active", "2026-09-15", null],
    ["undated", "Synthetic undated medication history", "past", null, null],
  ]) rows.push(["medicationCourses", "demo10_course_" + id, {
    patientId: DASHBOARD_FIXTURE_PATIENT, name, status, startDate, endDate, documented: true,
    recordedAt: "2026-12-12T11:00:00.000Z", institutionId: ward,
  }]);
  return rows;
}
