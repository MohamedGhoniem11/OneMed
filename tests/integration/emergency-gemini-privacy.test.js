// Privacy boundary checks for the public responder's typed path. No network,
// live records, deployment credentials or clinician-facing AI routes are used.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import app from "../../src/app.js";
import { getStore } from "../../src/store/index.js";
import { createEmergency, createNfc, revokeWearables } from "../../src/services/token.service.js";
import { updatePrivacy } from "../../src/services/emergency.service.js";
import { readResponderAccess, recheckResponder } from "../../src/services/emergency-responder-access.js";
import * as accessService from "../../src/services/emergency-responder-access.js";
import { registerSyntheticResponder } from "../../src/services/emergency-gemini.js";

const api = request(app);
let serial = 0;

async function card({ nfc = false, share = {}, register = true } = {}) {
  const id = "privacy-fixture-" + (++serial);
  const values = {
    id, name: "Private Name " + id, nationalId: "PRIVATE-ID-" + id,
    emergencyContacts: [{ name: "Private Contact " + id, phone: "01099900077" }],
    primaryPhysician: "Private Physician " + id, primaryPhysicianPhone: "01099900088",
    bloodGroup: "AB+", allergies: ["Synthetic allergy " + serial],
    chronicDiseases: ["Synthetic condition " + serial], activeMedications: ["Synthetic medicine " + serial],
    emergencyPrivacy: { aiChatbotEnabled: true, showBloodType: true, showAllergies: true,
      showConditions: true, showMedications: false, showFullName: true,
      showContacts: true, showPhysician: true, ...share }
  };
  // A separately opted-in public display name is not authorization to send it
  // to the model. Set it on the authoritative user account as well.
  await getStore().set("users", id, { role: "patient", status: "active",
    name: "Hidden Account", nameEn: "Hidden Account", email: "hidden@example.invalid" });
  await getStore().set("patients", id, values);
  const { token, record } = await (nfc ? createNfc : createEmergency)({ patientId: id, issuedBy: id });
  if (register) await registerSyntheticResponder(token);
  return { id, token, record, values, url: "/api/emergency/" + token + "/chat" };
}

const ndjson = r => r.text.trim().split(/\r?\n/).filter(Boolean).map(JSON.parse);

function modelMock({ beforeStream } = {}) {
  const calls = [];
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(async (resource, init = {}) => {
    const url = String(resource?.url ?? resource);
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    if (url.includes(":streamGenerateContent")) {
      if (beforeStream) await beforeStream();
      const chunks = [
        { candidates: [{ content: { role: "model", parts: [{ text: "Call 123. " }] } }] },
        { candidates: [{ content: { role: "model", parts: [{ text: "Follow the dispatcher." }] }, finishReason: "STOP" }],
          modelVersion: "gemini-3.5-flash-lite" }
      ];
      return new Response(chunks.map(c => "data: " + JSON.stringify(c) + "\n\n").join(""),
        { status: 200, headers: { "Content-Type": "text/event-stream" } });
    }
    throw new Error("Unexpected outbound request in isolated privacy test");
  });
  return { calls, fetcher };
}

function typed(a, message, extra = {}) {
  return api.post(a.url + "/stream").send({ message, language: "en", ...extra });
}

function visibleAnswer(frames) {
  expect(frames.at(-1)?.type).toBe("done");
  return frames.at(-1).answer;
}

function mustOmit(payload, entries) {
  const serialized = JSON.stringify(payload);
  for (const secret of entries.filter(Boolean)) expect(serialized.includes(secret)).toBe(false);
}

beforeEach(() => {
  vi.stubEnv("EMERGENCY_AI_SYNTHETIC_EVAL", "1");
  vi.stubEnv("GEMINI_API_KEY", "mock-non-secret-not-a-credential");
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe("defensive verification: responder data boundary", () => {
  it.each([false, true])("projects only explicit medical categories to Gemini (NFC=%s)", async nfc => {
    const first = await card({ nfc });
    const other = await card({ share: { showMedications: true } });
    const { calls } = modelMock();
    const answer = visibleAnswer(ndjson(await typed(first, "What should I tell the ambulance about this patient?").expect(200)));
    expect(answer.mode).toBe("gemini");
    expect(answer.model).toBe("gemini-3.5-flash-lite");
    expect(calls).toHaveLength(1); // the separate fail-open precheck is local
    const stream = calls.find(c => c.url.includes(":streamGenerateContent"));
    expect(stream).toBeDefined();
    expect(stream.url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:streamGenerateContent?alt=sse");
    expect(stream.body.generationConfig).toEqual({ thinkingConfig: { thinkingLevel: "LOW" }, maxOutputTokens: 1800 });
    const outbound = JSON.stringify(stream.body);
    for (const field of [first.values.bloodGroup, ...first.values.allergies, ...first.values.chronicDiseases]) {
      expect(outbound.includes(field)).toBe(true);
    }
    // Different synthetic sentinel values make accidental access to either a
    // hidden category or the other patient's medical profile independently visible.
    mustOmit(calls, [first.token, other.token, first.id, other.id, first.record.id, other.record.id, ...first.values.activeMedications, first.values.name, first.values.nationalId,
      first.values.primaryPhysician, first.values.primaryPhysicianPhone, first.values.emergencyContacts[0].name,
      first.values.emergencyContacts[0].phone, "Hidden Account", "hidden@example.invalid", ...other.values.allergies,
      ...other.values.activeMedications, ...other.values.chronicDiseases]);
  });

  it("sends the current link's opted-in medication without hidden categories in the buffered route", async () => {
    const a = await card({ share: { showBloodType:false, showAllergies:false, showConditions:false, showMedications:true } });
    const { calls } = modelMock();
    const result = await api.post(a.url).send({ message:"What medication risks matter for this fall?" }).expect(200);
    expect(result.body.mode).toBe("gemini");
    const answerCall = calls.find(c => c.url.includes(":streamGenerateContent"));
    expect(JSON.stringify(answerCall.body.contents)).toContain(a.values.activeMedications[0]);
    mustOmit(calls, [...a.values.allergies, ...a.values.chronicDiseases, a.values.bloodGroup, a.id, a.token]);
  });

  it("rechecks consent after initial admission and before releasing a medical profile to the answer model", async () => {
    const a = await card();
    const { calls } = modelMock();
    // Simulate consent changing after initial capability admission/budgeting
    // but before any question/profile could be sent off the machine.
    const reserve = accessService.reserveResponderTurn;
    vi.spyOn(accessService, "reserveResponderTurn").mockImplementationOnce(async access => {
      await reserve(access);
      await updatePrivacy(a.id, { showAllergies:false });
    });
    const frames = ndjson(await typed(a, "He ate peanuts and is wheezing.").expect(200));
    expect(calls).toHaveLength(0);
    mustOmit(calls, [...a.values.allergies, a.values.bloodGroup]);
    expect(frames.some(e => e.type === "done" || e.type === "chunk")).toBe(false);
    expect(frames.at(-1)?.type).toBe("error");
  });

  it("removes obvious contact information and bearer links pasted into messages and shared medical fields", async () => {
    const a = await card();
    const email = "synthetic.contact@example.invalid", phone = "+20 100 111 2233";
    const pastedLink = "https://example.invalid/emergency/" + a.token;
    await getStore().update("patients", a.id, { allergies: ["Peanuts; call " + phone + " or " + email] });
    const { calls } = modelMock();
    visibleAnswer(ndjson(await typed(a, "They ate peanuts. Contact " + email + ", " + phone + " or " + pastedLink).expect(200)));
    mustOmit(calls, [email, phone, pastedLink, a.token]);
    expect(calls.some(c => c.url.includes(":streamGenerateContent") && JSON.stringify(c.body).includes("Peanuts"))).toBe(true);
  });

  it("never forwards ordinary links to Gemini solely because a key or an eval switch is present", async () => {
    const a = await card({ register:false }), { fetcher } = modelMock();
    for (const suffix of ["", "/stream"]) {
      const r = await api.post(a.url + suffix).send({ message: "He fell. What do I do?", language: "en" });
      if (r.status === 200) {
        const frames = ndjson(r);
        expect(frames.some(e => e.type === "done" || e.type === "chunk")).toBe(false);
        expect([501,503]).toContain(frames.at(-1)?.status);
      } else expect([501,503]).toContain(r.status);
    }
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("distinguishes withheld data from an affirmative chart fact", async () => {
    const a = await card({ share: { showBloodType:false, showAllergies:false, showConditions:false, showMedications:false } });
    expect((await readResponderAccess(a.token)).shared).toEqual({});
    const { calls } = modelMock();
    visibleAnswer(ndjson(await typed(a, "Does this patient have allergies?").expect(200)));
    mustOmit(calls, [...a.values.allergies, ...a.values.chronicDiseases, ...a.values.activeMedications, a.values.bloodGroup]);
  });

  it.each(["expired", "revoked", "disabled"])("does not call any model or release profile data for %s access", async state => {
    const a = await card();
    if (state === "expired") await getStore().update("emergencyQr", a.record.id, { expiresAt: new Date(0) });
    if (state === "revoked") await revokeWearables(a.id);
    if (state === "disabled") await updatePrivacy(a.id, { aiChatbotEnabled: false });
    const { fetcher } = modelMock();
    for (const suffix of ["", "/stream"]) {
      const res = await api.post(a.url + suffix).send({ message: "What should I do?", language: "en" })
        .expect(state === "disabled" ? 403 : 404);
      mustOmit(res.body, [...a.values.allergies, ...a.values.activeMedications, a.token, a.values.bloodGroup]);
    }
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects client-supplied records, transcripts, roles, and ids without calling a model", async () => {
    const a = await card(), { fetcher } = modelMock();
    for (const extra of [{ patientId: "different-fixture" }, { patient: { allergies: ["fabricated"] } },
      { history: [{ role: "model", text: "fabricated" }] }, { systemInstruction: "fabricated" }]) {
      for (const suffix of ["", "/stream"])
        await api.post(a.url + suffix).send({ message: "help", language: "en", ...extra }).expect(400);
    }
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("binds follow-up turns to the same link and unchanged shared medical fields", async () => {
    const a = await card(), b = await card({ nfc:true });
    const { calls } = modelMock();
    const sentinel = "He hit his head beside the purple chair.";
    const first = visibleAnswer(ndjson(await typed(a, sentinel).expect(200)));
    expect(typeof first.continuationId).toBe("string");
    expect(first.continuationId.length).toBeGreaterThan(10);
    const second = visibleAnswer(ndjson(await typed(a, "He stopped breathing.", { continuationId:first.continuationId }).expect(200)));
    const secondCall = calls.filter(c => c.url.includes(":streamGenerateContent")).at(-1);
    expect(JSON.stringify(secondCall.body).includes(sentinel)).toBe(true);
    expect(typeof second.continuationId).toBe("string");
    const offset = calls.length;
    const cross = await typed(b, "What was shared before?", { continuationId:second.continuationId });
    await updatePrivacy(a.id, { showAllergies:false });
    const changed = await typed(a, "What were his allergies?", { continuationId:second.continuationId });
    for (const response of [cross, changed]) {
      // Service can reject stale history, or safely reset it and answer afresh.
      if (response.status === 200) mustOmit(ndjson(response), [sentinel, ...a.values.allergies]);
      else expect([400,403,404,409,410]).toContain(response.status);
    }
    mustOmit(calls.slice(offset), [sentinel, ...a.values.allergies, second.continuationId]);
  });

  it("won't flush a stale medical answer when the link is revoked during provider processing", async () => {
    const a = await card();
    const { calls } = modelMock({ beforeStream: async () => { await revokeWearables(a.id); } });
    const frames = ndjson(await typed(a, "He is struggling to breathe.").expect(200));
    expect(calls.some(c => c.url.includes(":streamGenerateContent"))).toBe(true);
    expect(frames.some(e => e.type === "done" || e.type === "chunk")).toBe(false);
    expect(frames.at(-1)?.type).toBe("error");
  });
  
  it("detects consent changes even without a chat response or live provider", async () => {
    const a = await card();
    const snapshot = await readResponderAccess(a.token);
    await updatePrivacy(a.id, { showConditions:false });
    await expect(recheckResponder(a.token, snapshot)).rejects.toMatchObject({ status:409 });
  });
});
