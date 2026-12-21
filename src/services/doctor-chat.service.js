import { httpError } from "../utils/http-error.js";
import { auditRequest } from "./audit.service.js";
import { classify, policyFor, safeReply } from "./ai-policy.service.js";
import { mayIncludePrescriptions } from "../middleware/consent.js";
import { retrieveGuidelines } from "./guideline-retrieval.service.js";
import {
  authorizeClinicalAssistant, clinicalCopy, clinicalIntent, clinicalLanguage, orderEvidence,
  presentClinicalEvidence, readClinicalEvidence, selectEvidence,
} from "./clinical-evidence.service.js";

const ASSISTANT = "doctor-navigation";

async function recordOutcome(req, patientId, response, language) {
  await auditRequest(req, {
    action: "doctor_ai_query", resourceType: "ai", resourceId: patientId, patientId,
    metadata: { scope: response.scope, mode: response.mode, confidence: response.confidence, language },
  });
  return { role: "assistant", ...response };
}

export async function doctorChat(req, patientId, message, hint = "en") {
  if (typeof message !== "string" || !message.trim() || message.length > 1000) {
    throw httpError(400, "A message of 1 to 1000 characters is required");
  }
  if (!policyFor(req, ASSISTANT)) throw httpError(403, "Doctor role required for this assistant");
  const language = clinicalLanguage(message, hint);
  const copy = clinicalCopy(language);
  const decision = classify(message, ASSISTANT);
  const intent = clinicalIntent(message);
  const unclear = decision.scope === "unclear"
    || (decision.scope === "record_query" && !intent.overview && !intent.categories.length);

  if (decision.scope !== "record_query" || unclear) {
    await authorizeClinicalAssistant(req, patientId);
    const scope = unclear ? "unclear" : decision.scope;
    const replyKind = scope === "emergency" ? (decision.reason === "self_harm" ? "selfHarm" : "emergency")
      : scope === "bounded" ? "doctorBoundary" : "doctorOutOfScope";
    return recordOutcome(req, patientId, {
      text: unclear ? copy.clarify : safeReply(replyKind, language),
      confidence: "Knowledge Gap", sources: [], evidence: [], dateRange: { from: null, to: null },
      disclaimer: copy.disclaimer, mode: "policy", scope,
      followUp: unclear ? true : null, isKnowledgeGap: scope !== "emergency",
    }, language);
  }

  const chart = await readClinicalEvidence(req, patientId, {
    includeRx: intent.overview || intent.categories.includes("prescription"),
  });
  const rows = selectEvidence(chart, intent);
  const [ordered, references] = rows.length ? await Promise.all([
    orderEvidence(rows),
    retrieveGuidelines(message, { language, scope: ASSISTANT, allowExternalEmbedding: true }),
  ]) : [{ evidence: [], mode: "recorded", degraded: false }, { hits: [], degraded: false }];

  // Revocation or a practitioner status change while waiting must take effect
  // before returning any chart data. Reference text is not used as chart data.
  await authorizeClinicalAssistant(req, patientId);
  const permitted = await mayIncludePrescriptions(req, patientId)
    ? ordered.evidence : ordered.evidence.filter((fact) => fact.type !== "prescription");
  const grounded = presentClinicalEvidence(permitted, language);
  const degraded = ordered.degraded || references.degraded;
  const guidelineSources = permitted.length ? references.hits.map((hit) => hit.source + " — " + hit.section) : [];
  return recordOutcome(req, patientId, {
    ...grounded,
    text: permitted.length ? grounded.text : grounded.text + " " + copy.clarify,
    sources: [...new Set([...grounded.sources, ...guidelineSources])],
    scope: "record_query",
    confidence: permitted.length > 1 ? "Moderate" : permitted.length ? "Low" : "Knowledge Gap",
    disclaimer: copy.disclaimer,
    mode: degraded ? "fallback" : ordered.mode,
    isKnowledgeGap: !permitted.length,
    followUp: !permitted.length,
    ...(degraded ? { error: copy.retry, retryable: true } : {}),
  }, language);
}
