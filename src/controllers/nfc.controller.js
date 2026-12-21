import { httpError } from "../utils/http-error.js";
import { auditRequest } from "../services/audit.service.js";
import { hasActiveConsent } from "../services/consent.service.js";
import { createNfc, emergencyLinks, resolveEmergency, resolveNfc } from "../services/token.service.js";

const send = (fn, status = 200) => async (req, res, next) => {
  try { res.status(status).json(await fn(req)); } catch (error) { next(error); }
};

export const issue = send(async (req) => {
  if (req.body && (Array.isArray(req.body) || typeof req.body !== "object" || Object.keys(req.body).length)) {
    throw httpError(400, "No tag details are needed to issue an NFC link.");
  }
  const patientId = req.user.uid;
  const result = await createNfc({ patientId, issuedBy: patientId });
  await auditRequest(req, { action: "nfc_issued", resourceType: "nfc", resourceId: result.record.id, patientId });
  return { token: result.token, url: result.url, createdAt: result.record.createdAt,
    expiresAt: result.record.expiresAt, activeCount: result.status.activeCount, status: result.status };
}, 201);

export const resolve = send(async (req) => {
  const result = await resolveNfc(req.params.token);
  await auditRequest(req, {
    action: "nfc_scanned", resourceType: "nfc", resourceId: result.record.id, patientId: result.patientId,
    actorId: null, actorRole: "public", metadata: { source: "nfc_link" },
  });
  return { valid: true };
});

// Only a verified doctor with current records consent may use a wearable
// to open the private chart. Nothing is resolved to an ID on public scans.
export const identify = send(async (req) => {
  const options = { countScan: false };
  const { patientId, record } = await resolveEmergency(req.body?.token, options);
  const allowed = await hasActiveConsent(patientId, "doctor", req.user.uid, "records");
  await auditRequest(req, {
    action: "nfc_identification", resourceType: "nfc", resourceId: record.id, patientId,
    metadata: { allowed, source: "clinician" },
  });
  if (!allowed) throw httpError(403, "Patient consent is required");
  await resolveEmergency(req.body?.token, options);
  return { patientId };
});

export const mine = send(async (req) => {
  const { nfc } = await emergencyLinks(req.user.uid);
  return nfc ? { issued: true, ...nfc } : { issued: false };
});