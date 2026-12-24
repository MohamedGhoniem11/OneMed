import { responderReferenceNotes } from "../data/emergency-responder-notes.v1.js";
import { emergencyPromptVersion } from "./emergency-system.v1.js";
import { scopePrecheck } from "./emergency-scope-precheck.js";
import { httpError } from "../utils/http-error.js";
import { auditRequest } from "./audit.service.js";
import { publicFirstAidCards } from "../data/public-first-aid-cards.js";
import { readResponderAccess, recheckResponder, reserveResponderTurn } from "./emergency-responder-access.js";
import { readResponderHistory, sealResponderHistory } from "./emergency-responder-history.js";
import { requireResponderGeminiAccess, geminiAnswerDeltas, RESPONDER_MODEL } from "./emergency-gemini.js";

const supportingNotes = Object.entries(publicFirstAidCards).map(([topic,card]) => ({
  topic, steps:card.en("123"),
})).concat(responderReferenceNotes);

// Never serialize the complete profile. Remove obvious direct identifiers pasted
// into an observation or free-text allergy, condition or medicine field.
export function withoutIdentifiers(text) {
  return text
    .replace(/\b(?:https?:\/\/|www\.)\S+/giu, "[link removed]")
    .replace(/\b(?:om_(?:em|nfc)_v3_|om_conn_)[A-Za-z0-9_-]+/gu, "[link removed]")
    .replace(/[\p{L}\d.!#$%&'*+/=?^_{}|~-]+@[\p{L}\d.-]+\.[\p{L}]{2,}/gu, "[email removed]")
    .replace(/(?:\+?[\p{Nd}][ ()-]*){9,}[\p{Nd}]/gu, "[phone removed]");
}
function safeShared(projection) {
  const clean = {};
  for (const key of ["bloodGroup","allergies","chronicConditions","medications"]) {
    if (!Object.hasOwn(projection,key)) continue;
    const value = projection[key];
    if (typeof value === "string") clean[key] = withoutIdentifiers(value);
    else if (Array.isArray(value)) clean[key] = value.filter(s => typeof s === "string").map(withoutIdentifiers);
  }
  return clean;
}
const redirects = {
  en:"That's outside this emergency. What's happening with the patient right now?",
  ar:"ده خارج نطاق الطوارئ دي. إيه اللي بيحصل للمصاب دلوقتي؟",
};

export async function runEmergencyTypedTurn(token, message, {req, language = "en", continuationId,
  signal = new AbortController().signal, onReady, onChunk} = {}) {
  const access = await readResponderAccess(token);
  const history = readResponderHistory(continuationId, access);
  await reserveResponderTurn(access);
  signal.throwIfAborted();
  onReady?.();
  requireResponderGeminiAccess(token);
  const question = withoutIdentifiers(message.trim());
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(52000)]);
  const verify = async () => {
    if (deadline.aborted) throw httpError(503, "Emergency assistant timed out.");
    await recheckResponder(token, access);
    if (deadline.aborted) throw httpError(503, "Emergency assistant timed out.");
  };
  const outLanguage = scopePrecheck(question, history.length > 0);
  const mode = outLanguage ? "scope" : "gemini";
  const emit = async (text) => {
    // Recheck before every release, including after provider I/O: stop on change.
    await verify();
    if (onChunk) await onChunk(text);
  };
  let answer = "";
  if (outLanguage) {
    answer = redirects[outLanguage];
    await emit(answer);
  } else {
    await verify();
    const stream = geminiAnswerDeltas({question,language,history,shared:safeShared(access.shared),
      references:supportingNotes, signal:deadline});
    for await (const delta of stream) {
      if (onChunk) await emit(delta);
      answer += delta;
    }
  }
  if (!answer.trim()) throw httpError(503, "Emergency assistant unavailable.");
  const replyLanguage = outLanguage || (/\p{Script=Arabic}/u.test(answer) ? "ar" : "en");
  if (req) await auditRequest(req,{action:"emergency_chat",resourceType:"emergency",resourceId:access.linkId,
    patientId:access.patientId,actorId:null,actorRole:"public",
    metadata:{source:access.source,mode:mode === "scope" ? "policy" : "gemini",language:replyLanguage}});
  await verify();
  return { text:answer, mode, ...(mode === "gemini" ? {model:RESPONDER_MODEL,promptVersion:emergencyPromptVersion}:{}),
    scope:mode === "scope" ? "out_of_scope" : "emergency", language:replyLanguage, emergencyNumber:"123",
    continuationId:sealResponderHistory(history, access, question, withoutIdentifiers(answer)) };
}
