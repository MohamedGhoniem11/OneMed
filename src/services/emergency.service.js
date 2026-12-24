import { runEmergencyTypedTurn } from "./emergency-responder-ai.js";
import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";
import { auditRequest } from "./audit.service.js";
import { resolveEmergency } from "./token.service.js";
import { EMERGENCY_PRIVACY_KEYS, privacyOf, projectEmergency } from "./emergency-projection.js";
import { env } from "../config/env.js";
const emergencyNumber = env.emergencyNumber;

import { publicFirstAidPreset } from "./public-first-aid.js";
import { emergencyBloodTypePreset } from "./emergency-profile-chat.js";

const PATIENTS = "patients";

async function resolvePatient(token, options) {
  let result;
  try { result = await resolveEmergency(token, options); }
  catch (error) {
    if ([400, 403, 404, 410].includes(error?.status)) throw httpError(error.status, "Emergency link unavailable");
    throw error;
  }
  if (!result.patient) throw httpError(404, "Emergency link unavailable");
  return { ...result, source: result.kind === "nfc" ? "nfc_link" : "qr_link" };
}

async function identityForCard(patient) {
  const { showFullName, showInitials } = privacyOf(patient);
  if (!showFullName && !showInitials) return null;
  const user = await getStore().get("users", patient.id);
  if (user?.role !== "patient") return null;
  // Only return display spellings. No intakes, charts, contacts or credential fields.
  return { role: user.role, nameEn: user.nameEn, nameAr: user.nameAr, name: showInitials ? user.name : undefined };
}

export async function preview(patient) {
  return projectEmergency(patient, await identityForCard(patient));
}

/** Public view and patient preview share an allowlisted visible DTO. */
export async function publicProfile(token, req) {
  const { patient, record, source } = await resolvePatient(token);
  if (req) {
    await auditRequest(req, {
      action: "emergency_page_viewed", resourceType: "emergency", resourceId: record.id,
      patientId: patient.id, actorId: null, actorRole: "public",
      metadata: { source, scanCount: record.scanCount },
    });
  }
  const flags = privacyOf(patient);
  // Do not reveal a previously authorized identity if consent or this exact QR/NFC
  // was revoked during the audit. The final read verifies both and obtains just the
  // account's display spellings from that same snapshot, without counting a second scan.
  const current = flags.showFullName || flags.showInitials
    ? await resolvePatient(token, { countScan: false, forPublicCard: true }) : { patient };
  if (current.patient.id !== patient.id) throw httpError(404, "Emergency link unavailable");
  const { settings, ...visible } = projectEmergency(current.patient, current.cardIdentity);
  return { ...visible, settings: { aiChatbotEnabled: settings.aiChatbotEnabled } };
}

/** Quick answers never depend on model availability. */
export async function chat(token, message, { req, language = "en", preset, continuationId, signal } = {}) {
  if (!preset) return runEmergencyTypedTurn(token, message, { req, language, continuationId, signal });
  const { patient, record, source } = await resolvePatient(token, { countScan: false });
  if (privacyOf(patient).aiChatbotEnabled === false) {
    throw httpError(403, ({
      en: "The patient has disabled the first-aid chat.",
      ar: "عطّل المريض محادثة الإسعافات الأولية.",
    })[language === "ar" ? "ar" : "en"]);
  }

  const direct = preset === "blood-type"
    ? emergencyBloodTypePreset(projectEmergency(patient).visible, language)
    : publicFirstAidPreset(preset, language, emergencyNumber);
  if (!direct) throw httpError(400, "Unsupported first-aid preset");
  const reply = { ...direct, mode: "preset" };
  const response = {
    confidence: "Knowledge Gap",
    sources: [], references: [], language, emergencyNumber,
    ...reply,
  };

  if (req) {
    // Only operational flags; do not log a preset, question, answer, or condition.
    await auditRequest(req, {
      action: "emergency_chat", resourceType: "emergency", resourceId: record.id, patientId: patient.id,
      actorId: null, actorRole: "public",
      metadata: { source, mode: response.mode, language, degraded: response.retryable === true,
        unanswered: response.followUp === true, count: response.sources.length },
    });
  }
  return response;
}

export async function updatePrivacy(patientId, settings) {
  if (settings.showFullName && settings.showInitials) throw httpError(400, "Choose one emergency name visibility setting");
  const [patient] = await getStore().patchTogether([[PATIENTS, patientId]], (current) => {
    if (!current) throw httpError(404, "Patient not found");
    const next = privacyOf(current);
    for (const key of EMERGENCY_PRIVACY_KEYS) {
      if (typeof settings[key] === "boolean") next[key] = settings[key];
    }
    if (settings.showFullName === true) next.showInitials = false;
    // An older client's explicit initials/hidden choice must never leave full name on.
    if (typeof settings.showInitials === "boolean" && settings.showFullName === undefined) next.showFullName = false;
    return [{ emergencyPrivacy: next, updatedAt: new Date() }];
  });
  return patient;
}
