import * as service from "../services/emergency.service.js";
import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";
import { createEmergency, ownerEmergencyLinks, revokeEmergencyQr, revokeWearables, rotateEmergency } from "../services/token.service.js";
import { readEmergencyDetails, saveEmergencyDetails } from "../services/emergency-details.service.js";
import { validate } from "../utils/schema.js";
import { emergencyChatSchema, privacyUpdateSchema } from "../schemas/emergency.schema.js";
import { auditRequest, listWearableAccess } from "../services/audit.service.js";

const send = (fn) => async (req, res, next) => {
  try { res.json(await fn(req)); } catch (error) { next(error); }
};

async function issue(req, rotate = false) {
  const owner = req.user.uid;
  const result = await (rotate ? rotateEmergency : createEmergency)({ patientId: owner, issuedBy: owner });
  if (rotate) {
    await auditRequest(req, { action: "emergency_links_revoked", resourceType: "emergency",
      patientId: owner, metadata: { count: result.replacedCount } });
  }
  await auditRequest(req, {
    action: "emergency_qr_created", resourceType: "emergency", resourceId: result.record.id, patientId: owner,
  });
  return { token: result.token, url: result.url, createdAt: result.record.createdAt,
    expiresAt: result.record.expiresAt, activeCount: result.status.activeCount, status: result.status };
}

export const createQr = send((req) => issue(req));

export const profile = send((req) => service.publicProfile(req.params.token, req));

export const mine = send(async (req) => {
  const patientId = req.user.uid;
  const store = getStore();
  const [patient, current, history] = await Promise.all([
    store.get("patients", patientId),
    ownerEmergencyLinks(patientId),
    listWearableAccess(patientId).then((access) => ({ access })).catch(() => {
      console.error("[audit] wearable history unavailable");
      return { access: [], accessUnavailable: true };
    }),
  ]);
  if (!patient) throw httpError(404, "Patient not found");
  return { ...current, ...await service.preview(patient), ...history };
});

async function disable(req) {
  const count = await revokeWearables(req.user.uid);
  await auditRequest(req, {
    action: "emergency_links_revoked", resourceType: "emergency",
    patientId: req.user.uid, metadata: { count },
  });
  return { count };
}

export const revoke = send(disable);
export const rotate = send((req) => issue(req, true));
export const revokeQr = send(async (req) => {
  const { id } = req.params;
  if (!/^[0-9a-f-]{36}$/u.test(id)) throw httpError(400, "Invalid QR link reference");
  const status = await revokeEmergencyQr(req.user.uid, id);
  await auditRequest(req, { action: "emergency_links_revoked", resourceType: "emergency",
    patientId: req.user.uid, metadata: { count: 1 } });
  return status;
});

export const details = send((req) => readEmergencyDetails(req.user.uid));
export const updateDetails = send(async (req) => {
  const { patient, details, count } = await saveEmergencyDetails(req.user.uid, req.body);
  await auditRequest(req, { action: "emergency_details_updated", resourceType: "patient",
    resourceId: patient.id, patientId: patient.id, metadata: { count } });
  return { details, projection: await service.preview(patient) };
});

export const chat = send(async (req) => {
  const body = validate(emergencyChatSchema, req.body);
  if (Object.keys(req.body).some((key) => !Object.hasOwn(emergencyChatSchema.fields, key))
      || Object.keys(req.query || {}).length) {
    throw httpError(400, "Only a first-aid question and optional language are accepted");
  }
  // Preset requests are IDs only, not alternate text or caller-supplied data.
  if (Object.hasOwn(req.body, "preset") === Object.hasOwn(req.body, "message") || !(body.preset || body.message)) {
    throw httpError(400, "Provide exactly one first-aid preset or question");
  }
  if (Object.hasOwn(req.body,"continuationId") && (body.preset || !body.continuationId)) throw httpError(400, "Invalid emergency continuation");
  const cancel = new AbortController();
  const closed = () => { if (!req.res?.writableEnded) cancel.abort(); };
  req.res?.once("close", closed);
  try {
    return await service.chat(req.params.token, body.message, { req, language: body.language || "en", preset: body.preset,
      continuationId: body.continuationId, signal:cancel.signal });
  } finally { req.res?.off("close", closed); }
});

export const privacy = send(async (req) => {
  const settings = validate(privacyUpdateSchema, req.body);
  if (!Object.keys(settings).length || Object.keys(req.body).some((key) => !Object.hasOwn(privacyUpdateSchema.fields, key))) {
    throw httpError(400, "Provide one or more supported emergency privacy settings");
  }
  const patient = await service.updatePrivacy(req.user.uid, settings);
  await auditRequest(req, {
    action: "emergency_privacy_updated",
    resourceType: "patient",
    resourceId: patient.id,
    patientId: patient.id,
    metadata: { count: Object.keys(settings).length },
  });
  return service.preview(patient);
});
