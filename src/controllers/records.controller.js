import { setLabDraftWithdrawal } from "../services/lab-draft-lifecycle.service.js";
import * as service from "../services/ingestion.service.js";
import { readEncrypted } from "../services/file-storage.service.js";
import { auditRequest } from "../services/audit.service.js";
import { parseLimit } from "../utils/query.js";

const send = (fn, status = 200) => async (req, res, next) => {
  try { res.status(status).json(await fn(req, res)); } catch (error) { next(error); }
};

export const list = send((req) =>
  service.listVisibleRecords(req, {
    type: req.query.type,
    patientId: req.query.patientId,
    lifecycle: req.query.lifecycle,
    limit: parseLimit(req.query.limit),
    startAfter: typeof req.query.startAfter === "string" ? req.query.startAfter : undefined,
  }),
);

export const withdrawnDrafts = send((req, res) => { res.set("Cache-Control", "private, no-store"); return service.pendingReview(req, { withdrawn: true }); });
export const withdrawDraft = send((req, res) => { res.set("Cache-Control", "private, no-store"); return setLabDraftWithdrawal(req, req.params.id, false); });
export const restoreDraft = send((req, res) => { res.set("Cache-Control", "private, no-store"); return setLabDraftWithdrawal(req, req.params.id, true); });

export const pending = send((req) => service.pendingReview(req));

export const getOne = send(async (req) => {
  const record = await service.getVisibleRecord(req, req.params.id, { allowHospital: true });
  req.patientId = record.patientId;
  return record;
});

export const ingestFile = send(async (req) => {
  const result = await service.ingestFile(req);
  return { ...result, status: result.record.status, lifecycle: result.record.lifecycle };
}, 201);

export const createManual = send(async (req) => {
  const record = await service.ingestManual(req);
  return { record, status: record.status, lifecycle: record.lifecycle };
}, 201);

export const review = send((req) => service.reviewRecord(req));

export const archive = send(async (req) => {
  const record = await service.archiveRecord(req, req.params.id);
  await auditRequest(req, {
    action: "record_archived", resourceType: "record", resourceId: record.id, patientId: record.patientId,
  });
  return { ok: true, id: record.id, lifecycle: record.lifecycle };
});

export const restore = send(async (req) => {
  const record = await service.restoreRecord(req, req.params.id);
  await auditRequest(req, {
    action: "record_restored", resourceType: "record", resourceId: record.id, patientId: record.patientId,
  });
  return { ok: true, id: record.id, lifecycle: record.lifecycle };
});

export async function downloadOriginal(req, res, next) {
  try {
    const record = await service.getVisibleRecord(req, req.params.id);
    if (!record.uploadId) return res.status(404).json({ message: "No original file for this record", requestId: req.id });
    req.patientId = record.patientId;
    const { metadata, buffer } = await readEncrypted(record.uploadId);
    await auditRequest(req, {
      action: "record_downloaded",
      resourceType: "record",
      resourceId: record.id,
      patientId: record.patientId,
      metadata: { filename: metadata.filename, bytes: buffer.length },
    });
    res.setHeader("Content-Type", metadata.mimeType || "application/octet-stream");
    res.setHeader("Content-Disposition", `attachment; filename="${metadata.filename}"`);
    return res.send(buffer);
  } catch (error) {
    return next(error);
  }
}
