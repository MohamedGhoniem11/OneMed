import * as service from "../services/consent.service.js";
import { auditRequest } from "../services/audit.service.js";
import { hospitalRecordGrants } from "../services/hospital-consent.service.js";
import { searchRecipients as directory } from "../services/consent-recipient.service.js";
import { validate } from "../utils/schema.js";
import { consentGrantSchema, recipientSearchSchema } from "../schemas/consent.schema.js";
import { httpError } from "../utils/http-error.js";

function clean(schema, body) {
  if (!body || typeof body !== "object" || Array.isArray(body)
      || Object.keys(body).some(key => !Object.hasOwn(schema.fields, key))) {
    throw httpError(400, "Unsupported consent fields");
  }
  return validate(schema, body);
}

export async function searchRecipients(req, res, next) {
  try {
    if (req.userRecord?.status !== "active") throw httpError(403, "Active patient required");
    const query = clean(recipientSearchSchema, req.body);
    res.json({ recipients: await directory(query) });
  } catch (err) { next(err); }
}

export async function listMine(req, res, next) {
  try {
    const patientId = req.user.uid;
    req.patientId = patientId;
    const consents = await service.patientHistory(patientId);
    res.json({ consents });
  } catch (err) {
    next(err);
  }
}

export async function grant(req, res, next) {
  try {
    const data = clean(consentGrantSchema, req.body);
    if (!data.purpose) throw httpError(400, "A purpose is required for direct consent");
    const patientId = req.user.uid;
    req.patientId = patientId;
    const consent = await service.grant(patientId, data);
    await auditRequest(req, {
      action: "consent_granted",
      resourceType: "consent",
      resourceId: consent.id,
      patientId,
      metadata: { source: "patient_direct", scope: consent.scope },
    });
    res.status(201).json({ consent });
  } catch (err) {
    next(err);
  }
}

export async function revoke(req, res, next) {
  try {
    const { reason } = clean({ fields: { reason: { type: "string", max: 300 } } }, req.body ?? {});
    const { consent, changed } = await service.revoke(req.user.uid, req.params.id, reason);
    req.patientId = req.user.uid;
    if (changed) await auditRequest(req, {
      action: "consent_revoked",
      resourceType: "consent",
      resourceId: consent.id,
      patientId: consent.patientId,
    });
    res.json({ consent });
  } catch (err) {
    next(err);
  }
}

export async function listForGrantee(req, res, next) {
  try {
    const [direct, delegated] = await Promise.all([service.findActiveForGrantee("doctor", req.user.uid), hospitalRecordGrants(req)]);
    const consents = [...direct, ...delegated];
    res.json({
      consents: consents.map((consent) => ({
        id: consent.id,
        patientId: consent.patientId,
        scope: consent.scope,
        purpose: consent.purpose,
        grantedAt: consent.grantedAt,
        expiresAt: consent.expiresAt,
      })),
    });
  } catch (err) {
    next(err);
  }
}