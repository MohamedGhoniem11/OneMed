import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { getStore } from "../../src/store/index.js";
import { createEmergency, createNfc, revokeWearables } from "../../src/services/token.service.js";
import { updatePrivacy } from "../../src/services/emergency.service.js";

const api = request(app);
let count = 0;
async function fixture(settings, extra = {}, tag = false) {
  const id = "profile-readback-fixture-" + ++count;
  await getStore().set("users", id, { id, name: "Sample Person", role: "patient", status: "active" });
  await getStore().set("patients", id, { id, bloodGroup: "A-", allergies: ["Latex"], activeMedications: ["Metformin"],
    emergencyPrivacy: { aiChatbotEnabled: true, ...settings }, ...extra });
  const wearable = await (tag ? createNfc : createEmergency)({ patientId: id, issuedBy: id });
  return { id, ask: (message, language = "en", fields = {}) =>
    api.post("/api/emergency/" + wearable.token + "/chat").send({ message, language, ...fields }),
  url: "/api/emergency/" + wearable.token + "/chat" };
}

describe("current-page emergency profile read-back", () => {
  it("returns a direct preset for an active card without handing a question to a model", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Network forbidden in fixture"));
    const qr = await fixture({ showBloodType: true });
    const tag = await fixture({ showBloodType: true }, { bloodGroup: "AB+" }, true);
    const staticAnswer = await api.post(qr.url).send({ preset: "collapse", language: "en" }).expect(200);
    expect(staticAnswer.body).toMatchObject({ mode: "preset", language: "en", scope: "emergency",
      contentBasis: "public_first_aid_reference", reviewStatus: "needs_physician_review" });
    expect(staticAnswer.body.text).toMatch(/CPR|chest compressions/i);
    expect(staticAnswer.headers["cache-control"]).toContain("no-store");
    const blood = await api.post(tag.url).send({ preset: "blood-type", language: "ar" }).expect(200);
    expect(blood.body).toMatchObject({ mode: "preset", language: "ar", scope: "emergency_profile" });
    expect(blood.body.text).toContain("AB+");
    expect(blood.body.text).not.toContain("A-");
    await updatePrivacy(tag.id, { showBloodType: false });
    const hidden = await api.post(tag.url).send({ preset: "blood-type" }).expect(200);
    expect(hidden.body.text).not.toContain("AB+");
    await updatePrivacy(tag.id, { aiChatbotEnabled: false });
    await api.post(tag.url).send({ preset: "seizure" }).expect(403);
    await revokeWearables(qr.id);
    await api.post(qr.url).send({ preset: "collapse" }).expect(404);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects unsupported IDs and mixed preset/free-text requests", async () => {
    const qr = await fixture({ showBloodType: true });
    for (const body of [{ preset: "unknown" }, { preset: "" }, {}, { message: " " },
      { preset: "blood-type", message: "blood type" }, { preset: "blood-type", patientId: qr.id }]) {
      await api.post(qr.url).send(body).expect(400);
    }
  });

  it("returns only the explicitly requested preset, and rechecks field sharing", async () => {
    const qr = await fixture({ showBloodType:true, showAllergies:true });
    const hidden = await fixture({ showBloodType:false });
    const missing = await fixture({ showBloodType:true }, { bloodGroup:"" });
    const preset = c => api.post(c.url).send({preset:"blood-type"});
    expect((await preset(qr).expect(200)).body.text).toContain("A-");
    await updatePrivacy(qr.id, {showBloodType:false});
    expect((await preset(qr).expect(200)).body.text).toBe((await preset(hidden).expect(200)).body.text);
    expect((await preset(hidden).expect(200)).body.text).toBe((await preset(missing).expect(200)).body.text);
    await updatePrivacy(qr.id,{aiChatbotEnabled:false});
    await preset(qr).expect(403);
  });

  it("accepts no client-supplied chart identifier or structured context", async () => {
    const qr = await fixture({ showBloodType: true });
    await qr.ask("blood type", "en", { patientId: qr.id }).expect(400);
    await qr.ask("blood type", "en", { context: { bloodGroup: "O-" } }).expect(400);
    await api.post(qr.url).query({ patientId: qr.id }).send({ message: "blood type" }).expect(400);
  });
});
