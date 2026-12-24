/** Only this module resolves the bearer. No chart queries, user-directory lookups, or raw transcripts. */
import { createHash } from "node:crypto";
import { resolveEmergency } from "./token.service.js";
import { privacyOf, projectEmergency } from "./emergency-projection.js";
import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";

const digest = v => createHash("sha256").update(v).digest("base64url");
const stale = () => httpError(409, "The emergency link or sharing settings changed. Open the Emergency ID again.");
export const allowedResponderFields = Object.freeze(["bloodGroup", "allergies", "chronicConditions", "medications"]);

export async function readResponderAccess(token) {
  let link;
  try { link = await resolveEmergency(token, { countScan: false }); }
  catch (e) { if ([400,403,404,410].includes(e.status)) throw httpError(404,"Emergency link unavailable"); throw e; }
  const {record, patient, patientId, kind} = link;
  if (!privacyOf(patient).aiChatbotEnabled) throw httpError(403, "First-aid chat is not shared on this Emergency ID.");
  const flags=privacyOf(patient), scoped={emergencyPrivacy:{}};
  for (const [flag,key] of [["showBloodType","bloodGroup"],["showAllergies","allergies"],["showConditions","chronicDiseases"],["showMedications","activeMedications"]]) {
    if(flags[flag]) {scoped.emergencyPrivacy[flag]=true; scoped[key]=patient[key];}
  }
  // Do not even project names/initials/contact details for this assistant.
  const {visible} = projectEmergency(scoped);
  const shared = Object.fromEntries(allowedResponderFields.filter(f => Object.hasOwn(visible, f)).map(f=>[f,visible[f]]));
  return { shared, linkId:record.id, patientId, source:kind === "nfc" ? "nfc_link" : "qr_link",
    expiresAt: new Date(record.expiresAt).getTime(), binding:digest("responder-v1|" + token),
    stamp:digest(JSON.stringify({consent:scoped.emergencyPrivacy, shared})) };
}

export async function recheckResponder(token, expected) {
  const active = await readResponderAccess(token);
  if (active.binding !== expected.binding || active.stamp !== expected.stamp || active.patientId !== expected.patientId) throw stale();
  return active;
}

/** A single durable bucket per verified link across serverless replicas. No IP, text or profile in it. */
export async function reserveResponderTurn(access) {
  const now = Date.now();
  // Piggyback on this existing link row: no new collection, TTL policy or orphan bucket.
  const collection=access.source==="nfc_link" ? "nfcTokens":"emergencyQr";
  await getStore().patchTogether([[collection,access.linkId]], current=>{
    if (!current || current.revokedAt || !(new Date(current.expiresAt).getTime()>now)) throw httpError(404,"Emergency link unavailable");
    const bucket=current.responderBudget;
    const live = Number(bucket?.until) > now;
    const count = live ? Number(bucket.count) || 0 : 0;
    if (count >= 30) throw httpError(429,"Too many first-aid questions. Use the quick answers or call 123.");
    return [{responderBudget:{count:count+1, until:live ? bucket.until : now+60000}}];
  });
}
