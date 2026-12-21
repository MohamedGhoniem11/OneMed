import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";
import { canReadPatient, mayIncludePrescriptions } from "../middleware/consent.js";
import { valuesOf, dateOf, isPublishedRecord } from "../utils/clinical-values.js";
import { auditRequest, listAudit, verifyChain } from "./audit.service.js";
import { clinicalSummary } from "./clinical.service.js";
import { populationAnalytics } from "./analytics.service.js";
import { createTextPdf } from "./pdf-report.service.js";
import { chartText, explicitlyPublished, recordedDay, recordedObservationDate, recordedValues } from "../utils/recorded-dashboard-data.js";

const REPORT_ACCESS = Object.freeze({
  history: ["patient", "doctor"],
  labs: ["patient", "doctor"],
  "clinical-summary": ["doctor"],
  audit: ["admin"],
  population: ["hospital_admin", "admin"],
});
export const REPORT_TYPES = Object.freeze(Object.keys(REPORT_ACCESS));

function csvEscape(value) {
  let text = value === null || value === undefined ? "" : String(value);
  // Prevent spreadsheet formula execution from user-controlled clinical text.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(rows) {
  if (!Array.isArray(rows) || !rows.length) return "";
  const headers = Object.keys(rows[0]);
  return [headers.join(","), ...rows.map((row) => headers.map((h) => csvEscape(row[h])).join(","))].join("\r\n");
}

function nameOf(patient, user) {
  return patient?.name || patient?.fullName || user?.name || patient?.id || "Unknown patient";
}

async function patientScope(req, patientId) {
  if (typeof patientId !== "string" || !patientId.trim()) throw httpError(400, "patientId is required");
  await canReadPatient(req, patientId, { scope: "records" });
  const patient = await getStore().get("patients", patientId);
  if (!patient) throw httpError(404, "Patient not found");
  req.patientId = patientId;
  const user = await getStore().get("users", patientId);
  return { patient, user, name: nameOf(patient, user) };
}

const patientReference = () => ({ reference: "Patient/patient" });
const legacyTests = Object.freeze({
  hba1c: "HbA1c", ldl: "LDL", hdl: "HDL", triglycerides: "Triglycerides", glucose: "Glucose",
  systolic: "Systolic", diastolic: "Diastolic", pulse: "Heart Rate", hemoglobin: "Hemoglobin",
  wbc: "WBC", platelets: "Platelets", creatinine: "Creatinine",
});

function fhirPatient(patient, user) {
  const name = chartText(patient.name || patient.fullName || user?.name);
  const birthDate = recordedDay(patient.dateOfBirth || patient.dob);
  const gender = ["male", "female", "other", "unknown"].includes(patient.gender) ? patient.gender : "";
  return {
    resourceType: "Patient", id: "patient",
    ...(name ? { name: [{ text: name }] } : {}),
    ...(gender ? { gender } : {}), ...(birthDate ? { birthDate } : {}),
  };
}

function fhirMeasurements(record, includeLegacy) {
  const recorded = recordedValues(record);
  if (recorded.length || !includeLegacy || !record.data || Array.isArray(record.data)) return recorded;
  // Retained (actual) scalars from known legacy keys; never impute unit or bounds.
  return Object.entries(record.data).flatMap(([key, value]) =>
    Object.hasOwn(legacyTests, key) && typeof value === "number" && Number.isFinite(value)
      ? [{ name: legacyTests[key], value, unit: "", referenceLow: null, referenceHigh: null }] : []);
}

function fhirObservationGroups(records, includeLegacy = true) {
  return records.map((record, row) => fhirMeasurements(record, includeLegacy).map((v, index) => {
    const unit = v.unit ? { unit: v.unit } : {};
    const date = recordedObservationDate(record);
    return {
      resourceType: "Observation", id: "obs-" + row + "-" + index, status: "final",
      code: { text: v.name }, subject: patientReference(), ...(date ? { effectiveDateTime: date } : {}),
      valueQuantity: { value: v.value, ...unit },
      ...(v.referenceLow !== null || v.referenceHigh !== null ? { referenceRange: [{
        ...(v.referenceLow !== null ? { low: { value: v.referenceLow, ...unit } } : {}),
        ...(v.referenceHigh !== null ? { high: { value: v.referenceHigh, ...unit } } : {}),
      }] } : {}),
    };
  }));
}

function recordedLabels(values) {
  return Array.isArray(values) ? values.map(item => chartText(typeof item === "string" ? item : item?.name)).filter(Boolean) : [];
}

async function historyReport(req, patientId, { dashboard = false } = {}) {
  const { patient, user, name } = await patientScope(req, patientId);
  const recordsPage = await getStore().query("records", {
    where: [{ field: "patientId", op: "==", value: patientId }],
    orderBy: [{ field: "observedAt", direction: "desc" }],
    limit: 500,
  });
  const includePrescriptions = await mayIncludePrescriptions(req, patientId);
  const { items: prescriptions } = includePrescriptions ? await getStore().query("prescriptions", {
    where: [
      { field: "patientId", op: "==", value: patientId },
      { field: "status", op: "==", value: "confirmed" },
    ],
    limit: 200,
  }) : { items: [] };
  const records = recordsPage.items.filter(dashboard ? explicitlyPublished : isPublishedRecord);
  const shouldInclude = dashboard ? recordedValues : valuesOf;
  const lines = [
    `Patient: ${name}`,
    `Blood group: ${patient.bloodGroup || "not recorded"}`,
    `Allergies: ${recordedLabels(patient.allergies).join(", ") || "none recorded"}`,
    `Conditions: ${recordedLabels(patient.chronicDiseases || patient.chronic_conditions).join(", ") || "none recorded"}`,
    "",
    `Clinical history (${Math.min(records.length, 40)} records shown)`,
    ...records.slice(0, 40).map((r) => `${String((dashboard ? recordedObservationDate(r) : dateOf(r)) || "").slice(0, 10)} ${r.title || r.type}: ${r.summary || shouldInclude(r).map((v) => `${v.name}=${v.value} ${v.unit || ""}`.trim()).join(", ")}`),
    "",
    `Prescriptions (${Math.min(prescriptions.length, 20)} shown)`,
    ...prescriptions.slice(0, 20).map((rx) => `${String(rx.createdAt || "").slice(0, 10)} ${rx.status}: ${(rx.items || rx.medicines || []).map((m) => m.name).join(", ")}`),
    "Generated by OneMed. Not a substitute for clinical judgement.",
  ];
  const supplemental = [
    ...recordedLabels(patient.allergies).map((label, i) => ({
      resourceType: "AllergyIntolerance", id: "allergy-" + i, code: { text: label }, patient: patientReference(),
    })),
    ...recordedLabels(patient.chronicDiseases || patient.chronic_conditions).map((label, i) => ({
      resourceType: "Condition", id: "condition-" + i, code: { text: label }, subject: patientReference(),
    })),
    ...recordedLabels(includePrescriptions ? patient.activeMedications : []).map((label, i) => ({
      resourceType: "MedicationStatement", id: "medication-" + i, status: "unknown",
      medicationCodeableConcept: { text: label }, subject: patientReference(),
    })),
  ];

  const fhir = {
    resourceType: "Bundle",
    type: "collection",
    meta: { source: "onemed" },
    entry: [fhirPatient(patient, user), ...fhirObservationGroups(records.filter(explicitlyPublished), !dashboard).flat(),
      ...supplemental].map((resource) => ({ resource })),
  };
  return {
    title: `Patient Medical History Report - ${name}`,
    lines,
    fhir,
    csv: toCsv(records.map((r) => ({
      date: dateOf(r) || "", type: r.type, title: r.title || "", summary: r.summary || "",
      institution: r.institutionId || "", status: r.status || "",
      values: valuesOf(r).map((v) => `${v.name}=${v.value}${v.unit}`).join("; "),
    }))),
  };
}

async function labsReport(req, patientId, institutionId) {
  const { patient, user, name } = await patientScope(req, patientId);
  const where = [{ field: "patientId", op: "==", value: patientId }];
  if (institutionId) where.push({ field: "institutionId", op: "==", value: institutionId });
  const page = await getStore().query("records", { where });
  const items = page.items.filter((record) => record.type === "lab" && isPublishedRecord(record));
  const rows = items.flatMap((r) => valuesOf(r).map((v) => ({
    date: String(dateOf(r) || "").slice(0, 10),
    lab: r.institutionId || "unknown",
    test: v.name,
    value: v.value,
    unit: v.unit,
    range: `${v.referenceLow ?? ""}-${v.referenceHigh ?? ""}`,
    interpretation: v.flag || "",
    technician: r.uploadedBy || "",
  })));
  const lines = [
    `Lab Results Report - ${name}`,
    `Accredited institution(s): ${[...new Set(items.map((r) => r.institutionId).filter(Boolean))].join(", ") || "not recorded"}`,
    `Patient ID: ${patientId}`,
    "",
    ...rows.slice(0, 45).map((row) => `${row.date} ${row.test}: ${row.value} ${row.unit} (${row.range}) ${row.interpretation} - ${row.lab}`),
    "Verified results only. Interpret with clinical context.",
  ];
  const reportRecords = items.filter(explicitlyPublished).slice(0, 40);
  const observations = fhirObservationGroups(reportRecords);
  const fhir = {
    resourceType: "Bundle",
    type: "collection",
    entry: [
      { resource: fhirPatient(patient, user) },
      ...reportRecords.map((r, i) => ({
        resource: {
          resourceType: "DiagnosticReport",
          id: "report-" + i,
          status: "final",
          code: { text: r.title || "Laboratory report" },
          subject: patientReference(),
          effectiveDateTime: recordedObservationDate(r) || undefined,
          result: observations[i].map(o => ({ reference: "Observation/" + o.id })),
          conclusion: r.summary || undefined,
        },
      })),
      ...observations.flat().map((resource) => ({ resource })),
    ],
  };
  return { title: `Lab Results Report - ${name}`, lines, fhir, csv: toCsv(rows) };
}

async function clinicalSummaryReport(req, patientId, language) {
  // Exports contain the same verified evidence and never start a new model call.
  const summary = await clinicalSummary(req, patientId, { language, useModel: false });
  const { name } = await patientScope(req, patientId);
  const lines = [
    `Clinical Summary Report - ${name}`,
    ...summary.text.split("\n"),
    "",
    `Source records: ${summary.sources.join("; ") || "none"}`,
    summary.disclaimer,
  ];
  return {
    title: `Clinical Summary Report - ${name}`,
    lines,
    clipboard: [summary.text, summary.disclaimer].join("\n\n"),
    summary,
    csv: toCsv(summary.evidence.filter((fact) => fact.type === "measurement")
      .map((fact) => ({
        indicator: fact.label, value: fact.value, unit: fact.unit || "", flag: fact.flag || "",
        date: fact.date || "", source: fact.source,
      }))),
  };
}

async function auditReport(req) {
  if (req.user?.role !== "admin") throw httpError(403, "Admin only");
  const { items } = await listAudit({ limit: 100 });
  const chain = await verifyChain();
  const securityEvents = items.filter((log) => /override|failed_login|mfa|ai_issue|deletion/i.test(log.action || ""));
  const rows = items.map((log) => ({
    timestamp: log.createdAt || log.timestamp || "",
    actor: log.actorId || "",
    role: log.actorRole || "",
    action: log.action || "",
    resource: `${log.resourceType || ""}/${log.resourceId || ""}`,
    patient: log.patientId || "",
    status: `hash:${String(log.hash || "missing").slice(0, 8)}`,
  }));
  const lines = [
    "Audit & Compliance Report",
    `Access events: ${items.length}`,
    `Consent audit events: ${items.filter((log) => log.resourceType === "consent").length}`,
    `Erasure request audit events: ${items.filter((log) => log.action === "deletion_requested").length}`,
    `Security events: ${securityEvents.length}`,
    `Hash-chain verification: ${chain.valid ? "PASS" : `FAIL (${chain.reason} at ${chain.brokenAt})`}`,
    `Generated: ${new Date().toISOString()}`,
    "",
    ...rows.slice(0, 45).map((r) => `${String(r.timestamp).slice(0, 19)} ${r.actor} (${r.role}) ${r.action} ${r.resource} - ${r.status}`),
    "This export describes recorded system events. It is not a compliance certification.",
  ];
  return { title: "Audit & Compliance Report", lines, csv: toCsv(rows) };
}

async function populationReport(req) {
  const stats = await populationAnalytics(req);
  const lines = [
    "Published records by month",
    `Generated: ${stats.generatedAt}`,
    `Only months with at least ${stats.minimumPatients} distinct patients are shown.`,
    ...stats.months.map((r) => `${r.month}  ${r.patients} patients  ${r.records} records`),
  ];
  const csv = toCsv(stats.months) || "month,patients,records";
  return { title: "Monthly record volumes", lines, csv, json: stats };
}

/** Builds a report and returns it in the requested format. */
export async function buildReport(req, type, { patientId, format = "pdf", institutionId, language, dashboard = false } = {}) {
  if (!REPORT_TYPES.includes(type)) throw httpError(400, "Unknown report type");
  if (!REPORT_ACCESS[type].includes(req.user?.role)) throw httpError(403, "Forbidden");
  if (typeof format !== "string" || !["pdf", "csv", "json", "fhir", "text", "clipboard"].includes(format.toLowerCase())) {
    throw httpError(400, "Invalid report format");
  }
  let result;
  if (type === "history") result = await historyReport(req, patientId, { dashboard });
  else if (type === "labs") result = await labsReport(req, patientId, institutionId);
  else if (type === "clinical-summary") result = await clinicalSummaryReport(req, patientId, language);
  else if (type === "audit") result = await auditReport(req);
  else result = await populationReport(req);

  await auditRequest(req, {
    action: "report_generated",
    resourceType: "report",
    patientId: req.patientId || null,
    metadata: { type, format },
  });

  const normalized = format.toLowerCase();
  if (normalized === "json") {
    return { contentType: "application/json", filename: `${type}.json`, body: JSON.stringify(result.fhir || result.json || result.summary || result.csv, null, 2) };
  }
  if (normalized === "csv") {
    if (!result.csv) throw httpError(400, "CSV is not available for this report");
    return { contentType: "text/csv; charset=utf-8", filename: `${type}.csv`, body: result.csv };
  }
  if (normalized === "fhir") {
    if (!result.fhir) throw httpError(400, "FHIR is not available for this report");
    return { contentType: "application/fhir+json", filename: `${type}.fhir.json`, body: JSON.stringify(result.fhir, null, 2) };
  }
  if (normalized === "text" || normalized === "clipboard") {
    return { contentType: "text/plain; charset=utf-8", filename: `${type}.txt`, body: result.clipboard || result.lines.join("\n") };
  }
  return { contentType: "application/pdf", filename: `${type}.pdf`, body: await createTextPdf(result.title, result.lines, { subtitle: result.subtitle }) };
}
