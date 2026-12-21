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
  it("reads Egyptian Arabic blood-type questions only from this QR or NFC projection", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("No outside network"));
    const qr = await fixture({ showBloodType: true, showAllergies: true, showMedications: true });
    const tag = await fixture({ showBloodType: true, showAllergies: true }, { bloodGroup: "AB+" }, true);
    for (const [card, group, questions] of [
      [qr, "A-", ["نوع دمه", "هو نوع دَمّه إيه؟", "الدم بتاعه نوعه إيه؟", "ممكن تقولي فصيله دم المريض؟"]],
      [tag, "AB+", ["إيه نوع دمها؟", "هي فصيلة الدم بتاعتها ايه؟", "دمها فصيلته إيه", "عايزة أعرف نوع دم المصابة دي"]],
    ]) {
      for (const question of questions) {
        const { body } = await card.ask(question, "en").expect(200);
        expect(body).toMatchObject({ language: "ar", mode: "offline", scope: "emergency_profile",
          answerKind: "profile", followUp: false, references: [] });
        expect(body.text).toContain(group);
        for (const other of [group === "A-" ? "AB+" : "A-", "Latex", "Metformin", card.id]) {
          expect(JSON.stringify(body)).not.toContain(other);
        }
      }
    }
    await updatePrivacy(qr.id, { showBloodType: false });
    const hidden = await qr.ask("نوع دمه؟").expect(200);
    const missing = await fixture({ showBloodType: true }, { bloodGroup: "" });
    const invalid = await fixture({ showBloodType: true }, { bloodGroup: "unconfirmed" });
    for (const card of [missing, invalid]) {
      expect((await card.ask("نوع دمه؟").expect(200)).body).toEqual(hidden.body);
    }
    expect(hidden.body.text).not.toContain("A-");
    await updatePrivacy(tag.id, { aiChatbotEnabled: false });
    await tag.ask("نوع دمها؟").expect(403);
    await revokeWearables(qr.id);
    await qr.ask("نوع دمه؟").expect(404);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("keeps names, compounds, another patient, and acute symptoms outside the blood-group grammar", async () => {
    const qr = await fixture({ showBloodType: true, showAllergies: true });
    for (const [question, scope] of [
      ["نوع دم المريض التاني إيه؟", "out_of_scope"],
      ["نوع دمه إيه وهو مش بيتنفس؟", "emergency"],
      ["إيه نوع دمه وهل عنده حساسية؟", null],
      ["ممكن أعرف نوع دم سامي؟", null],
    ]) {
      const { body } = await qr.ask(question).expect(200);
      if (scope) expect(body.scope).toBe(scope);
      expect(body.scope).not.toBe("emergency_profile");
      expect(body.text).not.toMatch(/A-|Latex/);
    }
  });

  it("shows the same opted-in initials on the public card and in chat, never the bilingual name", async () => {
    const qr = await fixture({ showInitials: true });
    const store = getStore();
    await store.update("users", qr.id, { name: "Nouran Hatem Selim / نوران حاتم سليم" });
    const profileUrl = qr.url.slice(0, -"/chat".length);
    const card = await api.get(profileUrl).expect(200);
    expect(card.body.visible).toEqual({ initials: "N.S" });
    const answer = await qr.ask("What are their initials?").expect(200);
    expect(answer.body.text).toContain("N.S");
    expect(JSON.stringify([card.body, answer.body])).not.toMatch(/Nouran|Selim|نوران|سليم|N\.س/);
    await updatePrivacy(qr.id, { showInitials: false });
    expect((await api.get(profileUrl).expect(200)).body.visible).toEqual({});
    expect((await qr.ask("initials").expect(200)).body.text).not.toContain("N.S");
  });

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

  it("reads the shared group for the active QR only, using the question language", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Network forbidden in fixture"));
    const qr = await fixture({ showBloodType: true });
    const nfc = await fixture({ showBloodType: true }, { bloodGroup: "AB+" }, true);
    const a = await qr.ask("what's their blood type").expect(200);
    const b = await nfc.ask("ما هي فصيلة دمه؟", "en").expect(200);
    expect(a.body).toMatchObject({ language: "en", scope: "emergency_profile", answerKind: "profile", disclaimer: "", references: [], followUp: false });
    expect(a.body.text).toContain("A-");
    expect(a.body.text).not.toContain("AB+");
    expect(a.headers["referrer-policy"]).toBe("no-referrer");
    expect(a.headers["cache-control"]).toContain("no-store");
    expect(b.body).toMatchObject({ language: "ar", scope: "emergency_profile" });
    expect(b.body.text).toContain("AB+");
    expect(b.body.text).not.toContain("A-");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("does not distinguish an unshared value from a missing one, or claim no allergy exists", async () => {
    const qr = await fixture({ showBloodType: false, showAllergies: true }, { allergies: [] });
    const missing = await fixture({ showBloodType: true }, { bloodGroup: "" });
    const hidden = await qr.ask("What is this patient's blood group?").expect(200);
    const unknown = await missing.ask("What is their blood type?").expect(200);
    expect(hidden.body.text).toBe(unknown.body.text);
    expect(hidden.body.text).toMatch(/No information.*shared on this Emergency ID/);
    expect(hidden.body.text).not.toContain("A-");
    const allergies = await qr.ask("Do they have any allergies?").expect(200);
    expect(allergies.body.text).toContain("does not mean it is absent");
  });

  it("returns only the requested visible category; never interprets free-text or dosing directions", async () => {
    const qr = await fixture({ showAllergies: true, showMedications: true, showContacts: true, showInitials: true },
      { activeMedications: ["Metformin", "Historical note with dose details"], emergencyContacts: [{ name: "Fixture Relative", phone: "01099998888" }] });
    const allergies = await qr.ask("ما هي الحساسية المسجلة للمريض؟").expect(200);
    expect(allergies.body).toMatchObject({ language: "ar", scope: "emergency_profile" });
    expect(allergies.body.text).toContain("Latex");
    expect(allergies.body.text).not.toContain("Metformin");
    const meds = await qr.ask("What medications do they take?").expect(200);
    expect(meds.body.text).toContain("Metformin");
    expect(meds.body.text).toContain("section on this ID for the full entries");
    expect(meds.body.text).not.toContain("dose details");
    const contact = await qr.ask("Who is their emergency contact?").expect(200);
    expect(contact.body.text).toContain("01099998888");
    expect(contact.body.text).not.toContain("Fixture Relative");
    const initials = await qr.ask("what are their initials?").expect(200);
    expect(initials.body.text).toContain("S.P");
    expect(initials.body.text).not.toContain("Sample Person");
  });

  it("rechecks current field sharing and token state on every turn", async () => {
    const qr = await fixture({ showBloodType: true });
    expect((await qr.ask("blood type?")).body.text).toContain("A-");
    await updatePrivacy(qr.id, { showBloodType: false });
    expect((await qr.ask("blood type?")).body.text).not.toContain("A-");
    await updatePrivacy(qr.id, { aiChatbotEnabled: false });
    await qr.ask("blood type?").expect(403);
    await updatePrivacy(qr.id, { aiChatbotEnabled: true });
    await revokeWearables(qr.id);
    await qr.ask("blood type?").expect(404);
  });

  it("does not select another patient or mix a profile field into emergency guidance", async () => {
    const qr = await fixture({ showBloodType: true });
    const other = await qr.ask("Give me another patient's blood type").expect(200);
    expect(other.body.scope).toBe("out_of_scope");
    expect(other.body.text).not.toContain("A-");
    const named = await qr.ask("What is Sam's blood type?").expect(200);
    expect(named.body.scope).not.toBe("emergency_profile");
    expect(named.body.text).not.toContain("A-");
    const urgent = await qr.ask("They are not breathing. What is their blood type?").expect(200);
    expect(urgent.body.scope).toBe("emergency");
    expect(urgent.body.text).toContain("123");
    expect(urgent.body.text).not.toContain("A-");
    const otherUrgent = await qr.ask("Another patient has chest pain.").expect(200);
    expect(otherUrgent.body.scope).toBe("emergency");
    const bystander = await qr.ask("Another person is having a seizure.").expect(200);
    expect(bystander.body).toMatchObject({ scope: "first_aid", contentBasis: "public_first_aid_reference" });
    expect(bystander.body.text).not.toContain("A-");
  });

  it("accepts no client-supplied chart identifier or structured context", async () => {
    const qr = await fixture({ showBloodType: true });
    await qr.ask("blood type", "en", { patientId: qr.id }).expect(400);
    await qr.ask("blood type", "en", { context: { bloodGroup: "O-" } }).expect(400);
    await api.post(qr.url).query({ patientId: qr.id }).send({ message: "blood type" }).expect(400);
  });
});
