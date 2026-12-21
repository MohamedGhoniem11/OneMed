import { documentFieldReview } from "../services/document-text.js";
import { env } from "../config/env.js";
import { extractPdfText } from "../services/pdf.service.js";
import * as ocr from "../services/ocr.service.js";
import * as parser from "../services/prescription.parser.js";
import * as service from "../services/prescription.service.js";
import { auditRequest } from "../services/audit.service.js";
import { httpError } from "../utils/http-error.js";
import { parseLimit } from "../utils/query.js";

export async function extract(req, res, next) {
  try {
    if (!req.file) throw httpError(400, "A prescription image or PDF is required");
    const pdf = req.file.mimetype === "application/pdf" || /\.pdf$/i.test(req.file.originalname);
    const image = /^image\/(png|jpe?g|webp|bmp|tiff?)$/i.test(req.file.mimetype)
      || /\.(png|jpe?g|webp|bmp|tiff?)$/i.test(req.file.originalname);
    if (!pdf && !image) throw httpError(415, "Use an image or PDF for prescription extraction.");
    const { text, confidence, lang } = pdf ? await extractPdfText(req.file.buffer)
      : await ocr.extractText(req.file.buffer);
    if (!text) throw httpError(422, "No readable text. Try a clearer scan or enter medicines manually.");
    const result = parser.parse(text, { confidence });
    const items = result.items.map(({ dose, ...item }) => ({ ...item, dosage: dose }));
    await auditRequest(req, {
      action: "prescription_extracted",
      resourceType: "prescription",
      metadata: { confidence, mode: "local", items: result.items.length },
    });
    const review = documentFieldReview(text, { confidence, threshold: env.ocrConfidenceThreshold });
    res.set("Cache-Control", "no-store").json({
      rawText: text, ...review, ocrConfidence: confidence, lang, items, warnings: result.warnings, mode: "local",
    });
  } catch (err) {
    next(err);
  }
}

// Clinical data and in-app notices commit before the audit event is recorded.
function writeResponse(status, action, invoke, manual = false) {
  return async (req, res, next) => {
    try {
      const prescription = await invoke(req, { institutionId: req.affiliation?.institutionId || null });
      await auditRequest(req, {
        action, resourceType: "prescription", resourceId: prescription.id,
        patientId: prescription.patientId,
        ...(manual ? { metadata: { format: "manual", status: prescription.status, items: prescription.items.length } } : {}),
      });
      res.status(status).json(prescription);
    } catch (error) { next(error); }
  };
}
export const create = writeResponse(201, "prescription_created",
  (req, options) => service.create(req.user.uid, req.body, options));
export const createManual = writeResponse(201, "prescription_created",
  (req, options) => service.createManual(req.user.uid, req.body, options), true);
export const confirm = writeResponse(200, "prescription_confirmed",
  (req, options) => service.confirm(req.params.id, req.user.uid, req.body, options));

function draftInput(req) {
  if (Object.keys(req.query || {}).length || (req.body !== undefined &&
      (!req.body || typeof req.body !== "object" || Array.isArray(req.body) || Object.keys(req.body).length))) {
    throw httpError(400, "Unexpected prescription draft input");
  }
  return req.affiliation?.institutionId || null;
}

export async function getDraft(req, res, next) {
  try {
    const institutionId = draftInput(req);
    const row = await service.getById(req.params.id);
    res.json(await service.viewDraft(row, req.user.uid, institutionId));
  } catch (error) { next(error); }
}

export async function discardDraft(req, res, next) {
  try {
    const institutionId = draftInput(req);
    const row = await service.discardDraft(req.params.id, req.user.uid, { institutionId, sessionId: req.session.id });
    req.patientId = row.patientId;
    await auditRequest(req, { action: "prescription_draft_discarded", resourceType: "prescription",
      resourceId: row.id, patientId: row.patientId }).catch(() => console.error("[audit] prescription discard event failed"));
    res.json({ id: row.id, status: row.status });
  } catch (error) { next(error); }
}

export async function listForPatient(req, res, next) {
  try {
    const patientId = req.params.patientId;
    const patient = req.user.role === "patient";
    const doctorId = patient ? undefined : req.user.uid;
    if (patient && req.user.uid !== patientId) throw httpError(403, "Forbidden");
    if (doctorId) await service.requirePrescriptionConsent(patientId, doctorId);

    const paging = { patientId, limit: parseLimit(req.query.limit), startAfter: req.query.startAfter };
    // Only the direct patient and verified treating clinicians can read a
    // published prescription. A draft remains private to its author.
    res.json(await service.list({ ...paging, publishedOnly: true }));
  } catch (err) {
    next(err);
  }
}

export async function list(req, res, next) {
  try {
    const limit = parseLimit(req.query.limit);
    const isPatient = req.user.role === "patient";
    const patientId = isPatient ? req.user.uid : req.query.patientId;
    const doctorId = isPatient ? undefined : req.user.uid;
    let allowedPatients;
    if (doctorId && patientId) await service.requirePrescriptionConsent(patientId, doctorId);
    else if (doctorId) allowedPatients = await service.authorizedPrescriptionPatients(doctorId);
    res.json(await service.list({
      doctorId, patientId, publishedOnly: isPatient, allowedPatients,
      institutionId: req.affiliation?.institutionId || null, limit, startAfter: req.query.startAfter,
    }));
  } catch (err) {
    next(err);
  }
}

export async function getOne(req, res, next) {
  try {
    const prescription = await service.getById(req.params.id);
    if (!prescription || service.isDiscardedPrescription(prescription)) throw httpError(404, "Prescription not found");

    if (req.user.role === "patient") {
      if (prescription.patientId !== req.user.uid || !service.isPublishedPrescription(prescription)) {
        throw httpError(404, "Prescription not found");
      }
    } else {
      if (prescription.status === "pending") {
        return res.json(await service.viewDraft(prescription, req.user.uid, req.affiliation?.institutionId || null));
      }
      await service.requirePrescriptionConsent(prescription.patientId, req.user.uid);
      if (prescription.doctorId !== req.user.uid && !service.isPublishedPrescription(prescription)) {
        throw httpError(404, "Prescription not found");
      }
    }
    res.json(service.prescriptionView(prescription));
  } catch (err) {
    next(err);
  }
}
