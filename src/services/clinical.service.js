import { httpError } from "../utils/http-error.js";
import { auditRequest } from "./audit.service.js";
import { mayIncludePrescriptions } from "../middleware/consent.js";
import { policyFor } from "./ai-policy.service.js";
import {
  authorizeClinicalAssistant, clinicalCopy, clinicalLanguage, orderEvidence, presentClinicalEvidence,
  readClinicalEvidence, selectEvidence,
} from "./clinical-evidence.service.js";

/** Render only stored evidence. A model may organize the evidence, not write clinical facts. */
export async function clinicalSummary(req, patientId, { language: hint = "en", useModel = true } = {}) {
  if (!policyFor(req, "clinical-summary")) throw httpError(403, "Doctor role required for clinical summary");
  const language = clinicalLanguage("", hint);
  const copy = clinicalCopy(language);
  const chart = await readClinicalEvidence(req, patientId);
  const rows = selectEvidence(chart, { overview: true, categories: [], measures: [] });
  const ordered = await orderEvidence(rows, { useModel });
  await authorizeClinicalAssistant(req, patientId);
  const permitted = await mayIncludePrescriptions(req, patientId)
    ? ordered.evidence : ordered.evidence.filter((fact) => fact.type !== "prescription");
  const grounded = presentClinicalEvidence(permitted, language);
  const response = {
    ...grounded,
    confidence: permitted.length > 1 ? "Moderate" : permitted.length ? "Low" : "Knowledge Gap",
    mode: ordered.mode,
    isKnowledgeGap: !permitted.length,
    disclaimer: copy.disclaimer,
    ...(ordered.degraded ? { error: copy.retry, retryable: true } : {}),
  };
  await auditRequest(req, {
    action: "doctor_ai_query", resourceType: "ai", resourceId: patientId, patientId,
    metadata: { scope: "clinical_summary", mode: response.mode, confidence: response.confidence, language },
  });
  return response;
}
