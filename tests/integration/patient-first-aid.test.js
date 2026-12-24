import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { getStore } from "../../src/store/index.js";
import { createSession } from "../../src/services/session.service.js";
import { createEmergency, createNfc, revokeWearables } from "../../src/services/token.service.js";

const api = request(app);
const privateUrl = "/api/emergency/mine/first-aid";
const consent = { usePrivateProfile: true, language: "en" };
let serial = 0;

async function fixture(chronicDiseases, role = "patient") {
  const id = "patient-private-first-aid-" + ++serial;
  const user = { id, role, email: id + "@example.test", status: "active" };
  await getStore().set("users", id, user);
  if (role === "patient") await getStore().set("patients", id, {
    id, chronicDiseases, dateOfBirth: "1990-01-01", nationalId: "SensitiveSyntheticIdentifier",
    emergencyPrivacy: { showConditions: false, aiChatbotEnabled: true },
  });
  const session = await createSession(user, { mfa: true });
  return { id, auth: "Bearer " + session.accessToken };
}

describe("patient-only first-aid preparation", () => {
  it("requires a live patient session and single-use consent; forbids foreign ID in either input", async () => {
    const owner = await fixture(["Asthma"]);
    const other = await fixture(["Epilepsy"]);
    const doctor = await fixture([], "doctor");
    const qr = await createEmergency({ patientId: owner.id, issuedBy: owner.id });
    await api.post(privateUrl).send(consent).expect(401);
    await api.post(privateUrl).set("Authorization", "Bearer " + qr.token).send(consent).expect(401);
    await api.post(privateUrl).set("Authorization", doctor.auth).send(consent).expect(403);
    const ask = (url = privateUrl) => api.post(url).set("Authorization", owner.auth);
    await ask().send({ ...consent, usePrivateProfile: false }).expect(400);
    await ask().send({ ...consent, patientId: other.id }).expect(400);
    await ask(privateUrl + "?patientId=" + other.id).send(consent).expect(400);
    const reply = await ask().send(consent).expect(200);
    expect(reply.body.topics.map((topic) => topic.title)).toEqual(["Asthma attack preparedness"]);
  });

  it("returns bilingual reference-backed preparation with no raw profile or external calls", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("External call forbidden"));
    const person = await fixture(["السكري من النوع الأول", "Epilepsy?", "Synthetic private detail"]);
    const en = await api.post(privateUrl).set("Authorization", person.auth).send(consent).expect(200);
    const ar = await api.post(privateUrl).set("Authorization", person.auth).send({ ...consent, language: "ar" }).expect(200);
    expect(en.body).toMatchObject({ reviewStatus: "needs_physician_review",
      topics: [{ reference: { url: "https://www.nhs.uk/conditions/low-blood-sugar-hypoglycaemia/" } }] });
    expect(en.body.topics).toHaveLength(1);
    expect(en.body.topics[0].title).toMatch(/low blood sugar/i);
    expect(ar.body.topics[0].title).toContain("هبوط السكر");
    expect(ar.headers["cache-control"]).toBe("no-store");
    expect(ar.headers["referrer-policy"]).toBe("no-referrer");
    expect(JSON.stringify(ar.body)).not.toMatch(/Synthetic|Sensitive|Epilepsy/i);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("keeps private matching invariant in QR/NFC responses, including after private read and public revocation", async () => {
    const a = await fixture(["Epilepsy", "Asthma"]);
    const b = await fixture([]);
    const qr = await createEmergency({ patientId: a.id, issuedBy: a.id });
    const nfc = await createNfc({ patientId: b.id, issuedBy: b.id });
    const publicAsk = (token, body) => api.post("/api/emergency/" + token + "/chat").send(body);
    const hiddenNotes = await api.post(privateUrl).set("Authorization", a.auth).send(consent).expect(200);
    expect(hiddenNotes.body.topics).toHaveLength(2);
    for (const input of [{ preset: "seizure" }, { message: "Do they have epilepsy?" }, { message: "What are their chronic conditions?" }]) {
      const status = input.preset ? 200 : 501;
      const q = await publicAsk(qr.token, input).expect(status);
      const tag = await publicAsk(nfc.token, input).expect(status);
      if (input.preset) expect(q.body).toEqual(tag.body);
      else { expect(q.body).not.toHaveProperty("text"); expect(tag.body).not.toHaveProperty("text"); }
    }
    await revokeWearables(a.id);
    await publicAsk(qr.token, { preset: "seizure" }).expect(404);
    await publicAsk(nfc.token, { preset: "seizure" }).expect(200);
  });
});
