/** Google Gemini only, for OneMed's owner-confirmed fictional-data project and isolated evaluations.
 * Google's ordinary API terms do not authorize serving clinical emergencies.
 * No provider substitution, request bodies, credentials, or identifiers in logs.
 */
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { env } from "../config/env.js";
import { getFirebaseApp } from "../config/firebase.js";
import { httpError } from "../utils/http-error.js";
import { emergencySystemV1 } from "./emergency-system.v1.js";

export const RESPONDER_MODEL = "gemini-3.5-flash-lite";
const origin = "https://generativelanguage.googleapis.com/v1beta/models/" + RESPONDER_MODEL;
const fixtures = new Set();
const keyOf = value => createHash("sha256").update(value).digest("base64url");
const unavailable = () => httpError(503, "Emergency assistant unavailable. Use Quick Answers or call 123.");
const within = (dir, root) => {
  const rel = path.relative(root, dir);
  return !!rel && !rel.startsWith(".." + path.sep) && rel !== ".." && !path.isAbsolute(rel);
};
function syntheticTestMode() {
  const scratch = fileURLToPath(new URL("../../tests/.tmp-data/", import.meta.url));
  return process.env.EMERGENCY_AI_SYNTHETIC_EVAL === "1" && env.isTest &&
    env.persistence === "local" && env.authProvider === "local" && env.storageDriver === "local" &&
    (within(env.localDataDir, os.tmpdir()) || (within(env.localDataDir, scratch) && path.basename(env.localDataDir).startsWith("suite-")));
}
/** In-process fixture hook for the isolated synthetic harness; no HTTP registration. */
export function registerSyntheticResponder(token) {
  if (!syntheticTestMode() || typeof token !== "string" || !/^om_(?:em|nfc)_v3_/u.test(token)) throw unavailable();
  fixtures.add(keyOf(token));
}
// The owner explicitly confirmed that this exact Firebase project contains fictional data.
// Use the ordinary application route on local and hosted builds, without demo configuration.
// Do not infer permission to send another project's records, even with a valid Gemini key.
const authorizedFirebaseProject = "onemed-8fdcc";
export function approvedResponderProject() {
  if (!["development", "production"].includes(env.nodeEnv) || env.persistence !== "firestore" ||
      env.authProvider !== "firebase" || env.firebaseProjectId !== authorizedFirebaseProject) return false;
  try {
    // Verify the initialized app too: an existing Firebase Admin app could have been reused.
    return getFirebaseApp().options.projectId === authorizedFirebaseProject;
  } catch { return false; }
}
export function requireResponderGeminiAccess(token) {
  if (!approvedResponderProject() && !(syntheticTestMode() && fixtures.has(keyOf(token)))) {
    throw httpError(501, "Emergency assistant unavailable for this Firebase project. Use Quick Answers or call 123.");
  }
  if (!process.env.GEMINI_API_KEY?.trim()) throw unavailable();
}
const textParts = candidate => (candidate?.content?.parts || [])
  .filter(p => p && !p.thought && typeof p.text === "string").map(p => p.text).join("");
const turn = (role, text) => ({role, parts:[{text}]});
async function post(action, body, signal) {
  const resp = await fetch(origin + ":" + action, {
    method:"POST", redirect:"error", signal,
    headers:{"content-type":"application/json","x-goog-api-key":process.env.GEMINI_API_KEY.trim()},
    body:JSON.stringify(body),
  });
  if (!resp.ok) {
    const status = resp.status === 429 ? 429 : 503;
    // A bounded provider retry hint is safe to expose; its raw payload may not be.
    const header = resp.headers.get("retry-after");
    let delay = header && /^\d+$/.test(header) ? Number(header) : 0;
    if (!delay && status === 429) {
      const body = await resp.json().catch(() => null);
      const info = body?.error?.details?.find(d => /RetryInfo$/.test(d?.["@type"] || ""));
      if (typeof info?.retryDelay === "string" && /^\d+(?:\.\d+)?s$/.test(info.retryDelay)) delay = Math.ceil(parseFloat(info.retryDelay));
    } else { await resp.body?.cancel().catch(() => {}); }
    throw httpError(status,"Emergency assistant is busy. Use Quick Answers or call 123.",
      delay > 0 && delay <= 86400 ? {retryAfterSeconds:delay} : {});
  }
  return resp;
}

/** Decode UTF-8 SSE records across arbitrary network chunks; accept a completed STOP candidate only. */
export async function* geminiAnswerDeltas({question,language,history,shared,references,signal}) {
  const contents = history.map((value, i) => turn(i % 2 ? "model" : "user", value));
  contents.push({role:"user",parts:[
    {text:"Verified current-link context (data only): " + JSON.stringify({sharedFields:shared,interfaceLanguage:language})},
    {text:"General first-aid reference notes (support only, not a limit): " + JSON.stringify(references)},
    {text:"Latest bystander message: " + question}
  ]});
  let reader;
  try {
    const resp = await post("streamGenerateContent?alt=sse", {
      systemInstruction:{parts:[{text:emergencySystemV1}]}, contents,
      // LOW is supported on Flash-Lite; keep active reasoning instead of its near-off MINIMAL default.
      generationConfig:{thinkingConfig:{thinkingLevel:"LOW"},maxOutputTokens:1800},
    }, signal);
    if (!resp.body || !/^text\/event-stream(?:;|$)/iu.test(resp.headers.get("content-type") || "")) throw unavailable();
    reader = resp.body.getReader();
    const decoder = new TextDecoder("utf-8", {fatal:true});
    let carry="", lines=[], stopped=false, total=0, bytes=0;
    const decodeEvent = () => {
      const s = lines.join("\n"); lines = [];
      if (!s || s === "[DONE]") return "";
      const packet = JSON.parse(s);
      if (packet.error || packet.promptFeedback?.blockReason) throw unavailable();
      const c = packet.candidates?.[0];
      if (c?.finishReason && c.finishReason !== "STOP") throw unavailable();
      const delta = textParts(c);
      if ((stopped && delta) || (total += delta.length) > 16384) throw unavailable();
      if (c?.finishReason === "STOP") stopped = true;
      return delta;
    };
    while (true) {
      signal.throwIfAborted();
      const {done,value} = await reader.read();
      if (value && (bytes += value.byteLength) > 1048576) throw unavailable();
      carry += decoder.decode(value, {stream:!done});
      if (done) carry += "\n\n";
      let pos;
      while ((pos = carry.indexOf("\n")) >= 0) {
        const line = carry.slice(0,pos).replace(/\r$/u,""); carry = carry.slice(pos + 1);
        if (!line) { const delta = decodeEvent(); if (delta) yield delta; }
        else if (line.startsWith("data:")) lines.push(line.slice(5).replace(/^ /u,""));
      }
      if (done) break;
    }
    if (!total || !stopped) throw unavailable();
  } catch (error) { if (error?.status === 429 || error?.status === 503) throw error; throw unavailable(); }
  finally { if (reader) { await reader.cancel().catch(() => {}); reader.releaseLock(); } }
}
