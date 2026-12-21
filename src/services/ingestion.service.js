import { randomUUID } from "node:crypto";
import { isOwnLabDraft } from "./lab-draft-lifecycle.service.js";
import { validObservationDate } from "../../shared/clinical-observation-date.js";
import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";
import { validate } from "../utils/schema.js";
import { env } from "../config/env.js";
import { manualRecordSchema, recordSchema, reviewSchema } from "../schemas/record.schema.js";
import { auditRequest } from "./audit.service.js";
import { extractText as ocrText } from "./ocr.service.js";
import { extractPdfText } from "./pdf.service.js";
import { unambiguousDocumentDate } from "./document-text.js";
import { normalizeCsv, normalizeDicom, normalizeJson, normalizeOcrText, normalizeType, toNumber, flagFor } from "./normalization.service.js";
import { saveEncrypted, sha256 } from "./file-storage.service.js";
import { authorizedPatientIds, authorizedPatientGroups, patientAccessKind, requireLabInstitution } from "../middleware/consent.js";
import { hospitalReadable, hospitalRecordView } from "./hospital-consent.service.js";
import { isPublishedRecord } from "../utils/clinical-values.js";
import { can } from "../constants/permissions.js";
import { awardForUpload } from "./credit.service.js";
import { notify } from "./notification.service.js";
import { effectiveOrganizationStatus, organizationType } from "./organization-policy.service.js";

const RECORDS = "records";
const DRAFTS = "recordDrafts";
const PATIENTS = "patients";
const LAB_RESULT_TYPES = ["lab", "imaging"];
const REVIEW_DATE_FORMATS = new Set(["ocr", "pdf", "pdf_ocr", "text"]);
const draftSchema = {
  ...recordSchema, fields: { ...recordSchema.fields, observedAt: { type: "timestamp" } },
};

function clinicalInstitution(req, suppliedId) {
  const institutionId = req.user.role === "lab_staff"
    ? requireLabInstitution(req)
    : req.affiliation?.institutionId || null;
  if (suppliedId && suppliedId !== institutionId) throw httpError(403, "Institution is outside your affiliation");
  return institutionId;
}

function organizationWriteRef(req) {
  return req.affiliation?.institutionId ? [["institutions", req.affiliation.institutionId]] : [];
}

function requireCurrentCareOrganization(req, row) {
  if (req.affiliation?.institutionId && effectiveOrganizationStatus(row, organizationType(row)) !== "active") {
    throw httpError(403, "Institution is inactive");
  }
}

function checkLabResultType(req, type) {
  if (req.user.role === "lab_staff" && !LAB_RESULT_TYPES.includes(type)) {
    throw httpError(403, "Lab staff may only process laboratory or imaging results");
  }
}

function limitedToLab(req, record, institutionId = null) {
  return req.user.role !== "lab_staff"
    || (record.institutionId === institutionId && LAB_RESULT_TYPES.includes(record.type));
}

function canReviewDraft(req, record) {
  if (req.user.role === "lab_staff") return true; // caller also checks tenant and current consent
  const institutionId = req.affiliation?.institutionId;
  return req.user.role === "doctor" && (record.uploadedBy === req.user.uid
    || (institutionId && record.institutionId === institutionId));
}

async function authorizeClinicalRecord(req, record, { allowHospital = false } = {}) {
  const institutionId = req.user.role === "lab_staff" ? requireLabInstitution(req) : null;
  if (!limitedToLab(req, record, institutionId)) throw httpError(403, "Record is outside your laboratory scope");
  return patientAccessKind(req, record.patientId, { allowLab: true, allowHospital });
}

async function requirePatient(patientId) {
  if (!patientId) throw httpError(400, "patientId is required");
  const patient = await getStore().get(PATIENTS, patientId);
  if (!patient) throw httpError(404, "Patient not found");
  return patient;
}

function withStatus(values) {
  if (values.some((v) => ["high", "low", "abnormal"].includes(v.flag))) return "abnormal";
  if (values.length && values.every(v => v.flag === "normal")) return "normal";
  return "unknown";
}

function normalizeManualValues(values = []) {
  return values.map((v) => {
    const value = toNumber(v.value);
    if (!v.name || value === null) throw httpError(400, "Every value needs a name and a number");
    const low = v.referenceLow ?? null;
    const high = v.referenceHigh ?? null;
    if (low != null && high != null && low >= high) throw httpError(400, "Invalid reference range");
    return {
      name: String(v.name).trim(),
      value,
      unit: v.unit ?? null,
      referenceLow: low,
      referenceHigh: high,
      flag: low == null && high == null ? (v.flag || null) : flagFor(value, low, high),
    };
  });
}

function lifecycleSteps(normalized, hasUpload) {
  const steps = ["validating"];
  if (hasUpload && ["ocr", "pdf", "pdf_ocr", "image"].includes(normalized.sourceFormat)) steps.push("ocr_processing");
  steps.push("normalizing");
  if (hasUpload) steps.push("encrypted");
  steps.push("stored");
  steps.push(normalized.needsReview ? "manual_review" : "accessible");
  const at = new Date();
  return steps.map((step) => ({ step, at }));
}

async function persistNormalized({ req, patientId, normalized, meta = {} }) {
  const history = lifecycleSteps(normalized, Boolean(meta.uploadId));
  const body = {
    lifecycleHistory: history,
    patientId,
    institutionId: req.affiliation?.institutionId || null,
    type: normalized.type,
    title: normalized.title,
    summary: normalized.summary || "",
    data: normalized.data || { values: [] },
    status: normalized.status || "unknown",
    lifecycle: normalized.needsReview ? "manual_review" : "accessible",
    source: req.user?.role === "lab_staff" ? "lab_upload" : "clinic",
    sourceFormat: normalized.sourceFormat || "manual",
    uploadId: meta.uploadId || null,
    originalFilename: meta.originalFilename || null,
    checksum: meta.checksum || null,
    confidence: normalized.confidence ?? null,
    reviewed: !normalized.needsReview,
    observedAt: normalized.observedAt ?? null,
  };
  const clean = validate(normalized.needsReview ? draftSchema : recordSchema, body);
  const organization = organizationWriteRef(req);
  const [record] = await getStore().patchTogether(
    [[normalized.needsReview ? DRAFTS : RECORDS, randomUUID()], ...organization],
    (_current, currentOrganization) => {
      requireCurrentCareOrganization(req, currentOrganization);
      return [{ ...clean, uploadedBy: req.user?.uid || null, createdAt: new Date(), updatedAt: new Date() },
        ...organization.map(() => null)];
    },
  );
  if (!normalized.needsReview) await notifyVerified(req, record);
  await auditRequest(req, {
    action: "record_ingested",
    resourceType: "record",
    resourceId: record.id,
    patientId,
    metadata: {
      format: normalized.sourceFormat || "manual",
      confidence: normalized.confidence ?? null,
      needsReview: Boolean(normalized.needsReview),
      checksum: meta.checksum || null,
    },
  });
  return record;
}

async function notifyVerified(req, record) {
  const { patientId } = record;
  await awardForUpload(req.user, { resourceId: record.id });
  await notify({ userId: patientId, title: "OneMed update", body: "Open OneMed to view it.", type: "lab" });
  if (req.user?.uid) await notify({ userId: req.user.uid, title: "OneMed update", body: "Open OneMed to view it.", type: "upload" });
}

/** Manual entry: staff types the values, so no review gate is needed. */
export async function ingestManual(req) {
  const body = validate(manualRecordSchema, req.body);
  if (!validObservationDate(body.observedAt)) throw httpError(400, "Enter a valid observation date on or before today.");
  clinicalInstitution(req, body.institutionId);
  await requirePatient(req.patientId);
  checkLabResultType(req, body.type);
  const values = normalizeManualValues(body.data?.values || []);
  if (!values.length) throw httpError(400, "At least one measured value is required");
  const normalized = {
    type: normalizeType(body.type),
    title: body.title,
    summary: values.map((v) => `${v.name}: ${v.value}${v.unit ? ` ${v.unit}` : ""}`).slice(0, 8).join("; "),
    observedAt: body.observedAt,
    data: { values },
    status: withStatus(values),
    confidence: 100,
    needsReview: false,
    sourceFormat: "manual",
  };
  return persistNormalized({ req, patientId: req.patientId, normalized });
}

function detectFormat(file) {
  const name = String(file.originalname || "").toLowerCase();
  const mime = String(file.mimetype || "").toLowerCase();
  if (/^image\/(png|jpe?g|webp|bmp|tiff?)$/.test(mime) || /\.(png|jpe?g|webp|bmp|tiff?)$/.test(name)) return "image";
  if (name.endsWith(".pdf") || mime === "application/pdf") return "pdf";
  if (/\.(dcm|dicom)$/.test(name) || mime === "application/dicom") return "dicom";
  if (name.endsWith(".csv") || mime === "text/csv") return "csv";
  if (name.endsWith(".json") || mime.includes("json") || name.endsWith(".fhir")) return "json";
  if (name.endsWith(".txt") || mime.startsWith("text/")) return "text";
  throw httpError(415, "Unsupported file type. Use PDF, image, CSV, JSON/FHIR, DICOM or text.");
}

async function parseFile(file) {
  const format = detectFormat(file);
  if (format === "image") {
    const ocr = await ocrText(file.buffer);
    if (!ocr.text) throw httpError(422, "No readable text. Try a clearer image or enter the values manually.");
    return normalizeOcrText(ocr.text, { confidence: ocr.confidence, sourceFormat: "ocr" });
  }
  if (format === "pdf") {
    const result = await extractPdfText(file.buffer);
    if (!result.text) throw httpError(422, "No readable text. Try a clearer PDF or enter the values manually.");
    return normalizeOcrText(result.text, result);
  }
  if (format === "dicom") return normalizeDicom(file.buffer);
  const text = file.buffer.toString("utf8");
  if (format === "csv") return normalizeCsv(text);
  if (format === "json") {
    try { return normalizeJson(text); }
    catch (error) {
      if (error?.status) throw error;
      throw httpError(400, "Invalid JSON/FHIR document.");
    }
  }
  return normalizeOcrText(text, { confidence: 100, sourceFormat: "text" });
}

/** File ingestion: validates, checksums, normalizes, encrypts and links. */
export async function ingestFile(req) {
  const file = req.file;
  if (!file) throw httpError(400, "A file is required (multipart field: file)");
  if (!file.buffer?.length) throw httpError(400, "The document is empty.");
  if (file.size > env.uploadMaxBytes) throw httpError(413, "The document exceeds the upload size limit.");
  const patientId = req.patientId;
  const institutionId = clinicalInstitution(req, req.body?.institutionId);
  await requirePatient(patientId);

  const checksum = sha256(file.buffer);
  const parsed = await parseFile(file);
  checkLabResultType(req, parsed.type);
  const normalized = { ...parsed, needsReview: true, status: "needs_review" };
  const upload = await saveEncrypted({
    buffer: file.buffer,
    patientId,
    filename: file.originalname,
    mimeType: file.mimetype,
    uploadedBy: req.user?.uid,
    institutionId,
    checksum,
    format: normalized.sourceFormat,
  });
  const record = await persistNormalized({
    req,
    patientId,
    normalized,
    meta: { uploadId: upload.id, originalFilename: file.originalname, checksum },
  });
  const warnings = ["Verify patient, date and extracted fields before publication."];
  if (normalized.data?.fieldStatus?.date !== undefined && normalized.data.fieldStatus.date !== "detected") {
    warnings.push("A clear observation date was not found. Enter the verified date before publication.");
  }
  if (normalized.data?.unparsedRows) warnings.push("Some possible result rows could not be read. Compare with the original.");
  return { record, upload, warnings };
}

/** New uploads are kept out of all clinical queries until a writer confirms.
 * Older installations also have unverified rows in records itself. */
export async function reviewRecord(req) {
  const id = req.params.id;
  const store = getStore();
  const draft = await store.get(DRAFTS, id);
  const record = draft || await store.get(RECORDS, id);
  if (!record) throw httpError(404, "Record not found");
  await authorizeClinicalRecord(req, record);
  if (!canReviewDraft(req, record)) throw httpError(403, "Record review is outside your clinical scope");
  const body = validate(reviewSchema, req.body);
  const imaging = record.sourceFormat === "dicom";
  if (!imaging && !body.values.length) throw httpError(400, "At least one measured value is required");
  const values = normalizeManualValues(body.values);
  const selectedDate = body.observedAt || record.observedAt;
  if (!selectedDate && REVIEW_DATE_FORMATS.has(record.sourceFormat)) {
    throw httpError(400, "Enter the verified observation date before publishing.");
  }
  const datePart = typeof selectedDate === "string" ? selectedDate.match(/^\d{4}-\d{2}-\d{2}(?=$|T)/)?.[0] : null;
  const observedAt = new Date(selectedDate);
  if (!validObservationDate(selectedDate) || !Number.isFinite(observedAt.getTime())
      || (typeof selectedDate === "string" && (!datePart || !unambiguousDocumentDate(datePart)))) {
    throw httpError(400, "Invalid observation date.");
  }
  const organization = organizationWriteRef(req);
  const [updated] = await store.patchTogether([[RECORDS, id], [DRAFTS, id], ...organization],
    (published, pending, currentOrganization) => {
    requireCurrentCareOrganization(req, currentOrganization);
    const current = pending || published;
    if (!current || current.patientId !== record.patientId || current.institutionId !== record.institutionId
      || current.type !== record.type || current.uploadedBy !== record.uploadedBy || (pending && published)
      || current.status !== "needs_review" || ["deleted", "archived"].includes(current.lifecycle)) {
      throw httpError(409, "Only records awaiting review can be verified");
    }
    return [{
      ...current, observedAt, createdAt: new Date(current.createdAt),
      data: imaging ? { values, dicom: current.data.dicom } : { values },
      summary: imaging ? current.summary : values.map((v) => `${v.name}: ${v.value}${v.unit ? ` ${v.unit}` : ""}`).slice(0, 8).join("; "),
      status: withStatus(values),
      lifecycle: "accessible",
      lifecycleHistory: [...(current.lifecycleHistory || []).slice(-19), { step: "accessible", at: new Date() }],
      reviewed: true,
      reviewedBy: req.user.uid,
      reviewNote: body.note || null,
      updatedAt: new Date(),
    }, pending ? { status: "published" } : null, ...organization.map(() => null)];
  });
  await auditRequest(req, {
    action: "record_reviewed", resourceType: "record", resourceId: id,
    patientId: record.patientId, metadata: { values: values.length },
  });
  if (draft) await store.delete(DRAFTS, id);
  await notifyVerified(req, updated);
  return updated;
}

function patientConditions(patientIds) {
  // Keep Firestore disjunctions small and filter by permitted patients in the
  // data query, not by truncating a global list and then checking permissions.
  const conditions = [];
  for (let i = 0; i < patientIds.length; i += 10) {
    const ids = patientIds.slice(i, i + 10);
    conditions.push(ids.length === 1
      ? { field: "patientId", op: "==", value: ids[0] }
      : { field: "patientId", op: "in", value: ids });
  }
  return conditions;
}

export async function listVisibleRecords(req, { type, patientId, limit = 30, lifecycle, startAfter } = {}) {
  const institutionId = req.user.role === "lab_staff" ? requireLabInstitution(req) : null;
  // Hospital permission is a separate read-only pathway for published results.
  const allowHospital = lifecycle !== "archived";
  let patientIds;
  let hospitalOnly;
  if (patientId !== undefined) {
    if (typeof patientId !== "string" || !patientId.trim()) throw httpError(400, "patientId is invalid");
    const access = await patientAccessKind(req, patientId, { allowLab: true, allowHospital });
    req.patientId = patientId;
    patientIds = [patientId];
    hospitalOnly = new Set(access === "hospital" ? [patientId] : []);
  } else {
    const { direct, hospital } = await authorizedPatientGroups(req, { allowLab: true, allowHospital });
    patientIds = [...new Set([...direct, ...hospital])];
    hospitalOnly = new Set([...hospital].filter(id => !direct.has(id)));
  }
  if (!patientIds.length || (req.user.role === "patient" && lifecycle === "archived")) {
    return { items: [], nextCursor: null };
  }

  const conditions = patientConditions(patientIds);
  if (startAfter && conditions.length === 1) {
    const cursor = await getStore().get(RECORDS, startAfter);
    const cursorVisible = cursor && patientIds.includes(cursor.patientId)
      && (!hospitalOnly.has(cursor.patientId) || hospitalReadable(cursor))
      && limitedToLab(req, cursor, institutionId)
      && (!type || cursor.type === normalizeType(type))
      && (lifecycle === "archived" ? cursor.lifecycle === "archived" : isPublishedRecord(cursor));
    if (!cursorVisible) throw httpError(400, "Invalid records cursor");
  }
  const where = [
    ...(institutionId ? [{ field: "institutionId", op: "==", value: institutionId }] : []),
    ...(type ? [{ field: "type", op: "==", value: normalizeType(type) }] : []),
    ...(lifecycle === "archived" ? [{ field: "lifecycle", op: "==", value: "archived" }] : []),
  ];
  const pages = await Promise.all(conditions.map((condition) => getStore().query(RECORDS, {
    where: [condition, ...where],
    orderBy: [{ field: "observedAt", direction: "desc" }],
    limit: limit + 1,
    startAfter: conditions.length === 1 ? startAfter : undefined,
  })));
  const visible = pages.flatMap((page) => page.items).filter((record) => {
    if (!limitedToLab(req, record, institutionId)) return false;
    if (hospitalOnly.has(record.patientId)) return hospitalReadable(record);
    if (lifecycle === "archived") return record.lifecycle === "archived";
    return isPublishedRecord(record);
  }).sort((a, b) => new Date(b.observedAt) - new Date(a.observedAt));
  const items = visible.slice(0, limit).map(row => hospitalOnly.has(row.patientId) ? hospitalRecordView(row) : row);
  return { items, nextCursor: conditions.length === 1 && visible.length > limit ? items.at(-1).id : null };
}

export async function getVisibleRecord(req, id, { allowHospital = false } = {}) {
  const record = await getStore().get(RECORDS, id)
    || (can(req.user.role, "records:write") && await getStore().get(DRAFTS, id));
  if (!record || record.lifecycle === "deleted") throw httpError(404, "Record not found");
  const access = await authorizeClinicalRecord(req, record, { allowHospital: allowHospital && hospitalReadable(record) });
  if (access === "hospital") return hospitalRecordView(record);
  if (!isPublishedRecord(record)) {
    const archivedForStaff = record.lifecycle === "archived" && req.user.role !== "patient";
    const reviewableDraft = record.status === "needs_review" && canReviewDraft(req, record);
    if (!archivedForStaff && !reviewableDraft) throw httpError(404, "Record not found");
  }
  return record;
}

/**
 * Archiving follows the documented record lifecycle (Fig. 6): authorized staff
 * move older records to cold storage, where consented clinicians can still
 * read and restore them. Patients cannot modify clinical records.
 */
async function requireRecordWriter(req, id) {
  if (!can(req.user?.role, "records:write")) throw httpError(403, "Forbidden");
  const record = await getStore().get(RECORDS, id);
  if (!record || record.lifecycle === "deleted") throw httpError(404, "Record not found");
  await authorizeClinicalRecord(req, record);
  return record;
}

export async function archiveRecord(req, id) {
  const record = await requireRecordWriter(req, id);
  if (record.lifecycle === "archived") throw httpError(409, "Record already archived");
  return getStore().update(RECORDS, id, {
    lifecycle: "archived",
    archivedAt: new Date(),
    archivedBy: req.user.uid,
    lifecycleHistory: [...(record.lifecycleHistory || []).slice(-19), { step: "archived", at: new Date() }],
    updatedAt: new Date(),
  });
}

export async function restoreRecord(req, id) {
  const record = await requireRecordWriter(req, id);
  if (record.lifecycle !== "archived") throw httpError(409, "Record is not archived");
  return getStore().update(RECORDS, id, {
    lifecycle: "accessible",
    archivedAt: null,
    archivedBy: null,
    lifecycleHistory: [...(record.lifecycleHistory || []).slice(-19), { step: "accessible", at: new Date() }],
    updatedAt: new Date(),
  });
}

export async function pendingReview(req, { withdrawn = false } = {}) {
  if (withdrawn) requireLabInstitution(req);
  const institutionId = req.user.role === "lab_staff" ? requireLabInstitution(req) : null;
  const conditions = patientConditions([...await authorizedPatientIds(req, { allowLab: true })]);
  const where = [
    { field: "status", op: "==", value: withdrawn ? "draft_withdrawn" : "needs_review" },
    ...(institutionId ? [{ field: "institutionId", op: "==", value: institutionId }] : []),
  ];
  const queries = conditions.flatMap((condition) => (withdrawn ? [DRAFTS] : [DRAFTS, RECORDS]).map((collection) =>
    getStore().query(collection, { where: [condition, ...where], orderBy: [{ field: "createdAt", direction: "desc" }], limit: 50 })
      .then(page => ({ items: page.items.map(row => ({ ...row, mayWithdrawDraft: collection === DRAFTS && isOwnLabDraft(req, row) })) }))));
  const pages = await Promise.all(queries);
  const items = pages.flatMap((page) => page.items)
    .filter((record) => !["deleted", "archived"].includes(record.lifecycle)
      && limitedToLab(req, record, institutionId) && canReviewDraft(req, record)
      && (!withdrawn || (record.mayWithdrawDraft && record.withdrawnBy === req.user.uid && record.lifecycle === "draft_withdrawn")))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 50);
  if (withdrawn) {
    const allowed = await authorizedPatientIds(req, { allowLab: true });
    return { items: items.filter(row => allowed.has(row.patientId)).map(({ id, title, patientId }) => ({ id, title, patientId })), nextCursor: null };
  }
  return { items, nextCursor: null };
}
