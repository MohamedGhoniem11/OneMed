import { FIRST_AID_GUIDELINES } from "../data/first-aid-guidelines.js";
import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";
import { auditRequest } from "./audit.service.js";
import { resolveEmergency } from "./token.service.js";
import { EMERGENCY_PRIVACY_KEYS, privacyOf, projectEmergency } from "./emergency-projection.js";
import { retrieveGuidelines } from "./guideline-retrieval.service.js";
import { assistantLanguage, classify, emergencyNumber, policyFor, safeReply } from "./ai-policy.service.js";

import { publicFirstAidPreset, publicFirstAidReply } from "./public-first-aid.js";
import { emergencyProfileField, emergencyProfileReply, refersToAnotherPatient, wrongPageReply } from "./emergency-profile-chat.js";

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

export async function preview(patient) {
  // Newly registered profiles keep the person's display name on the private
  // account record; use it only for opted-in initials, through the same builder.
  if (privacyOf(patient).showInitials && !patient.name && !patient.fullName) {
    const user = await getStore().get("users", patient.id);
    return projectEmergency({ ...patient, name: user?.name });
  }
  return projectEmergency(patient);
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
  const { settings, ...visible } = await preview(patient);
  return { ...visible, settings: { aiChatbotEnabled: settings.aiChatbotEnabled } };
}

function referenceFor(topic, language) {
  const candidates = FIRST_AID_GUIDELINES.filter((row) => row.scope === "public-first-aid" && row.topic === topic);
  return candidates.find((row) => row.language === language) ?? candidates.find((row) => row.language === "en");
}

function trustedReference(article) {
  return { title: article.title, source: article.source, section: article.section, url: article.url };
}

function matchesReviewedCopy(article, result, language) {
  // A mutable retrieval row cannot approve or replace the audited bundled copy.
  return article.language === language && article.reviewStatus === "physician_reviewed"
    && result.hits?.some((hit) => hit.id === article.id && hit.text === article.text);
}

function policyResponse(decision, language) {
  const kind = decision.scope === "emergency" ? (decision.reason === "self_harm" ? "selfHarm" : "emergency")
    : decision.scope === "out_of_scope" ? "firstAidOutOfScope" : "unclear";
  return { text: safeReply(kind, language), mode: "policy", scope: decision.scope, followUp: decision.followUp };
}

async function firstAidResponse(message, language, scope) {
  let result;
  try {
    // Local topic matching only. Neither the raw message nor patient data may
    // go to any external embedding or generation provider on this route.
    result = await retrieveGuidelines(message, { language, scope, limit: 3, allowExternalEmbedding: false });
  } catch {
    result = { degraded: true };
  }

  const article = referenceFor(result.topic, language);
  if (result.degraded) {
    return {
      text: safeReply("knowledgeGap", language), mode: "fallback", scope: "first_aid",
      followUp: true, error: safeReply("unavailable", language), retryable: true,
    };
  }
  if (!article) {
    return { text: safeReply("knowledgeGap", language), mode: "offline", scope: "first_aid", followUp: true };
  }

  const reviewed = matchesReviewedCopy(article, result, language);
  const dispatcher = safeReply("dispatcher", language);
  return {
    text: reviewed ? dispatcher + "\n\n" + article.text : dispatcher,
    sources: [article.source + " — " + article.section],
    references: [trustedReference(article)],
    reviewStatus: reviewed ? "physician_reviewed" : "needs_physician_review",
    mode: "offline", scope: "first_aid", followUp: false,
  };
}

/** Public capability-scoped first-aid navigation, not clinical advice. */
export async function chat(token, message, { req, language: preferred = "en", preset } = {}) {
  const language = preset ? preferred : assistantLanguage(message, preferred);
  const { patient, record, source } = await resolvePatient(token, { countScan: false });
  if (privacyOf(patient).aiChatbotEnabled === false) {
    throw httpError(403, safeReply("chatDisabled", language));
  }

  let reply;
  if (preset) {
    const direct = preset === "blood-type"
      ? emergencyProfileReply("bloodGroup", projectEmergency(patient).visible, language)
      : publicFirstAidPreset(preset, language, emergencyNumber);
    if (!direct) throw httpError(400, "Unsupported first-aid preset");
    reply = { ...direct, mode: "preset" };
  } else {
    reply = await replyToQuestion(patient, message, language, req);
  }
  const response = {
    confidence: "Knowledge Gap",
    sources: [], references: [], language, emergencyNumber,
    disclaimer: safeReply("disclaimer", language),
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

async function replyToQuestion(patient, message, language, req) {
  const policy = policyFor(req, "public-first-aid");
  const decision = classify(message, policy.id);
  // Only an exact, single-field question can read this fresh projection.
  // A name, client-supplied identifier, or ambiguous/compound prompt never
  // selects a patient, and neither a record nor a prompt goes to a model.
  const field = emergencyProfileField(message);
  let reply;
  if (decision.reason === "self_harm") {
    reply = policyResponse(decision, language);
  } else if (field) {
    // Initials can require the same account-name resolution as the visible
    // card; other fields need no extra read of even this patient's account.
    const { visible } = field === "initials" ? await preview(patient) : projectEmergency(patient);
    reply = emergencyProfileReply(field, visible, language);
  } else {
    const guidance = publicFirstAidReply(message, language, emergencyNumber);
    if (guidance?.scope === "emergency") reply = guidance;
    else if (refersToAnotherPatient(message) && (decision.scope !== "emergency" ||
      // "Emergency contact/ID" can describe a field, not a medical emergency.
      classify(message.replace(/emergency (?:contacts?|IDs?|profiles?|pages?|cards?)/giu, "profile")
        .replace(/(?:اتصال|بطاقة|جهات اتصال)\s+الطوارئ/gu, "البطاقة"), policy.id).scope !== "emergency")) {
      reply = wrongPageReply(language);
    }
    else if (decision.scope === "emergency" || decision.scope === "out_of_scope") reply = policyResponse(decision, language);
    else if (guidance) reply = guidance;
    else if (decision.scope === "first_aid") reply = await firstAidResponse(message, language, policy.id);
    else reply = policyResponse(decision, language);
  }
  return reply;
}

export async function updatePrivacy(patientId, settings) {
  const [patient] = await getStore().patchTogether([[PATIENTS, patientId]], (current) => {
    if (!current) throw httpError(404, "Patient not found");
    const next = privacyOf(current);
    for (const key of EMERGENCY_PRIVACY_KEYS) {
      if (typeof settings[key] === "boolean") next[key] = settings[key];
    }
    return [{ emergencyPrivacy: next, updatedAt: new Date() }];
  });
  return patient;
}
