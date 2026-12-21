import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";
import { legacyHospitalPopulation } from "./hospital-analytics.service.js";
import { canReadPatient, mayIncludePrescriptions } from "../middleware/consent.js";
import { valuesOf, dateOf, isPublishedRecord } from "../utils/clinical-values.js";

const RECORDS = "records";
const PRESCRIPTIONS = "prescriptions";

function observationDate(record) {
  const value = dateOf(record);
  const date = value && new Date(value);
  return date && Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

export async function patientAnalytics(req, patientId) {
  if (!["doctor", "patient"].includes(req.user.role)) throw httpError(403, "Aggregate analytics only");
  await canReadPatient(req, patientId, { scope: "records" });
  req.patientId = patientId;
  const store = getStore();
  const where = [{ field: "patientId", op: "==", value: patientId }];
  const includePrescriptions = await mayIncludePrescriptions(req, patientId);
  const [patient, recordsPage, prescriptionsPage] = await Promise.all([
    store.get("patients", patientId),
    store.query(RECORDS, { where }),
    includePrescriptions ? store.query(PRESCRIPTIONS, {
      where: [...where, { field: "status", op: "==", value: "confirmed" }],
    }) : { items: [] },
  ]);
  if (!patient) throw httpError(404, "Patient not found");
  const records = recordsPage.items.filter(isPublishedRecord).map((r) => ({
    id: r.id, date: observationDate(r), type: r.type, title: r.title,
    values: valuesOf(r).filter((v) => typeof v.name === "string" && Number.isFinite(v.value)),
  })).sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  const latest = new Map();
  let abnormalCount = 0;
  for (const record of records) {
    for (const v of record.values) {
      if (record.date) latest.set(v.name, v);
      if (["high", "low", "abnormal", "critical"].includes(v.flag)) abnormalCount++;
    }
  }
  const indicators = {
    hba1c: latest.get("HbA1c"), glucose: latest.get("Glucose, Fasting") ?? latest.get("Glucose"),
    systolic: latest.get("Systolic"), diastolic: latest.get("Diastolic"),
    ldl: latest.get("LDL"), totalCholesterol: latest.get("Total Cholesterol"),
    hdl: latest.get("HDL"), creatinine: latest.get("Creatinine"),
  };
  const medications = prescriptionsPage.items.flatMap((rx) => (rx.items || rx.medicines || []).map((m) => ({
      name: m.name, dosage: m.dose || m.dosage || "", frequency: m.frequency || "",
      date: rx.createdAt, status: rx.orderStatus || rx.status,
    })));
  return {
    patientId, generatedAt: new Date().toISOString(), records, recordCount: records.length,
    indicators, abnormalCount, medications,
    conditions: patient.chronicDiseases || patient.chronic_conditions || [],
    allergies: patient.allergies || [],
  };
}

const MIN_GROUP = 5;

// Publish monthly workload only. No raw user-entered city, diagnosis or test
// strings, or overlapping all-time totals that disclose a hidden remainder.
export async function populationAnalytics(req) {
  if (req.user.role === "hospital_admin") return legacyHospitalPopulation(req);
  if (req.user.role !== "admin") throw httpError(403, "Population analytics are restricted");
  const groups = new Map();
  const { items } = await getStore().query(RECORDS);
  for (const record of items) {
    if (!record.patientId || !isPublishedRecord(record)) continue;
    const month = observationDate(record)?.slice(0, 7);
    if (!month) continue;
    if (!groups.has(month)) groups.set(month, { patients: new Set(), records: 0 });
    const group = groups.get(month);
    group.patients.add(record.patientId);
    group.records++;
  }
  const months = [...groups].filter(([, group]) => group.patients.size >= MIN_GROUP)
    .map(([month, group]) => ({ month, patients: group.patients.size, records: group.records }))
    .sort((a, b) => a.month.localeCompare(b.month));
  return { generatedAt: new Date().toISOString(), minimumPatients: MIN_GROUP, months };
}
