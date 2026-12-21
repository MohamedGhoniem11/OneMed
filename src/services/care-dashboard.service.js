import { getStore } from "../store/index.js";
import { canReadPatient, patientAccessKind, authorizedPatientIds, loadAffiliation } from "../middleware/consent.js";
import { hospitalReadable } from "./hospital-consent.service.js";
import { httpError } from "../utils/http-error.js";
import { chartText, explicitlyPublished, recordedDay, recordedObservationDate, recordedValues } from "../utils/recorded-dashboard-data.js";

const limit = 100;
const recordCap = 1000;
const eq = (field, value) => ({ field, op: "==", value });
const types = new Set(["lab", "vitals", "imaging", "visit", "note", "prescription"]);

const notFound = () => httpError(404, "Record not available.");
const byDate = (left, right) => left.date.localeCompare(right.date) || left.id.localeCompare(right.id);
const refId = (id) => typeof id === "string" && /^[a-zA-Z0-9_-]{1,160}$/.test(id);

export function validateFields(body, keys) {
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some((key) => !keys.includes(key))) {
    throw httpError(400, "Invalid dashboard request.");
  }
  return body;
}

export async function dashboardSubject(req, requested, { allowHospital = false } = {}) {
  const own = req.user.role === "patient";
  if (own && requested !== undefined) throw httpError(400, "The patient account is resolved from the session.");
  const patientId = own ? req.user.uid : requested;
  if (!refId(patientId)) throw httpError(400, "A consented patient reference is required.");
  await canReadPatient(req, patientId, { scope: "records", allowHospital });
  req.patientId = patientId;
  return patientId;
}

async function patientFor(req) {
  const id = await dashboardSubject(req);
  const patient = await getStore().get("patients", id);
  if (!patient) throw httpError(404, "Patient profile unavailable.");
  return patient;
}

async function institutionNames(store, rows) {
  const ids = [...new Set(rows.map(row => row.institutionId).filter(refId))];
  const result = new Map();
  for (let start = 0; start < ids.length; start += limit) {
    for (const row of await store.getMany("institutions", ids.slice(start, start + limit))) {
      if (row) result.set(row.id, chartText(row.name));
    }
  }
  return result;
}

function projectRecord(row, names, detail = false) {
  const date = recordedObservationDate(row);
  if (!date || !refId(row.id)) return null;
  const normalized = row.type === "vital" ? "vitals" : row.type;
  const type = types.has(normalized) ? normalized : "other";
  const modality = type === "imaging" ? chartText(row.modality ?? row.data?.dicom?.modality, 32) : "";
  const summary = detail ? chartText(row.summary, 800) : "";
  const sourceFormat = detail ? chartText(row.sourceFormat, 32) : "";
  return {
    id: row.id, date, type, title: chartText(row.title),
    institution: chartText(row.institutionName ?? row.institution) || names.get(row.institutionId) || "",
    values: recordedValues(row),
    ...(modality ? { modality } : {}), ...(summary ? { summary } : {}), ...(sourceFormat ? { sourceFormat } : {}),
  };
}

async function scopedRows(store, collection, patientId, maximum) {
  let cursor;
  let scanned = 0;
  const rows = [];
  do {
    const page = await store.query(collection, {
      where: [eq("patientId", patientId)], orderBy: [{ field: "__id__", direction: "asc" }],
      limit: Math.min(limit, maximum - scanned), startAfter: cursor,
    });
    rows.push(...page.items);
    scanned += page.items.length;
    if (page.nextCursor && page.nextCursor === cursor) throw httpError(503, "Dashboard data is temporarily unavailable.");
    cursor = page.nextCursor;
  } while (cursor && scanned < maximum);
  return { rows, complete: !cursor };
}

export async function dashboardRecords(req, payload) {
  const { patientId: requested } = validateFields(payload, ["patientId"]);
  const patientId = await dashboardSubject(req, requested, { allowHospital: true });
  const store = getStore();
  const { rows, complete } = await scopedRows(store, "records", patientId, recordCap);
  const published = rows.filter(explicitlyPublished);
  const names = await institutionNames(store, published);
  // Recheck current account, clinician and grant before returning a multi-page read.
  await loadAffiliation(req);
  const access = await patientAccessKind(req, patientId, { scope: "records", allowHospital: true });
  const visible = access === "hospital" ? published.filter(hospitalReadable) : published;
  return { records: visible.map(row => projectRecord(row, names)).filter(Boolean).sort(byDate), complete };
}

export async function dashboardRecord(req, payload) {
  const { recordId, patientId: selected } = validateFields(payload, ["recordId", "patientId"]);
  if (!refId(recordId)) throw httpError(400, "A record reference is required.");
  const own = req.user.role === "patient";
  const scoped = own || selected !== undefined ? await dashboardSubject(req, selected, { allowHospital: true }) : null;
  const store = getStore();
  const row = await store.get("records", recordId);
  if (!explicitlyPublished(row) || (scoped && row.patientId !== scoped)) throw notFound();
  const patientId = scoped ?? await dashboardSubject(req, row.patientId, { allowHospital: hospitalReadable(row) });
  const names = await institutionNames(store, [row]);
  const record = projectRecord(row, names, true);
  if (!record) throw notFound();
  await loadAffiliation(req);
  await canReadPatient(req, patientId, { scope: "records", allowHospital: hospitalReadable(row) });
  return { record };
}

export async function dashboardRecipients(req) {
  const ids = [...await authorizedPatientIds(req, { allowHospital: true })].filter(refId).sort();
  const selected = ids.slice(0, limit);
  const store = getStore();
  const [profiles, users] = await Promise.all([store.getMany("patients", selected), store.getMany("users", selected)]);
  const accounts = new Map(users.filter(Boolean).map(user => [user.id, user]));
  // Eligibility can change while profiles are loading. Return names only for current grants.
  await loadAffiliation(req);
  const current = await authorizedPatientIds(req, { allowHospital: true });
  const patients = profiles.flatMap(patient => {
    if (!patient || !current.has(patient.id)) return [];
    const account = accounts.get(patient.id);
    if (account?.role !== "patient" || account.status !== "active") return [];
    const name = chartText(patient.name) || chartText(patient.fullName) || chartText(account.name);
    return name ? [{ id: patient.id, name }] : [];
  }).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return { patients, complete: ids.length <= limit && current.size <= limit };
}

function patientItems(value, state, accepted) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 50).flatMap(item => {
    const name = chartText(typeof item === "string" ? item : item?.name);
    if (!name) return [];
    return [{ name, ...(accepted.includes(item?.[state]) ? { [state]: item[state] } : {}) }];
  });
}

export async function dashboardProfile(req) {
  const patient = await patientFor(req);
  const birth = recordedDay(patient.dateOfBirth || patient.dob);
  const today = new Date().toISOString().slice(0, 10);
  let adult = null;
  if (birth && birth <= today) {
    const birthday = Number(today.slice(0, 4)) - Number(birth.slice(0, 4));
    adult = birthday - Number(today.slice(5) < birth.slice(5)) >= 18;
  }
  return {
    adult,
    conditions: patientItems(patient.chronicDiseases || patient.chronic_conditions, "status", ["stable", "monitor"]),
    allergies: patientItems(patient.allergies, "severity", ["critical", "other"]),
  };
}

export async function dashboardMedications(req) {
  const patient = await patientFor(req);
  const { rows, complete } = await scopedRows(getStore(), "medicationCourses", patient.id, recordCap);
  let undatedCount = 0;
  const courses = rows.flatMap(row => {
    if (row.documented !== true) return [];
    const { id, status } = row;
    const name = chartText(row.name);
    if (!name || !refId(id)) return [];
    const startDate = recordedDay(row.startDate);
    const endDate = recordedDay(row.endDate);
    if (!startDate || (row.endDate != null && !endDate) || (endDate && endDate < startDate)
        || (status === "past" && !endDate) || !["active", "past"].includes(status)) {
      undatedCount += 1;
      return [];
    }
    const dose = chartText(row.dose, 80);
    return [{ id, name, startDate, endDate, status, ...(dose ? { dose } : {}) }];
  }).sort((a, b) => a.startDate.localeCompare(b.startDate) || a.id.localeCompare(b.id));
  return { courses, undatedCount, complete };
}
