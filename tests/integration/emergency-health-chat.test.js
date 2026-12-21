import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { getStore } from "../../src/store/index.js";
import { updatePrivacy } from "../../src/services/emergency.service.js";
import { createEmergency, createNfc, revokeWearables } from "../../src/services/token.service.js";

const api = request(app);
let nextId = 0;

async function card(fields = {}, settings = {}, nfc = false) {
  const id = "synthetic-health-chat-" + ++nextId;
  const store = getStore();
  await store.set("users", id, { name: "Test Person", role: "patient", status: "active" });
  await store.set("patients", id, { allergies: ["Penicillin / البنسلين"], activeMedications: ["Metformin / ميتفورمين"],
    emergencyPrivacy: { aiChatbotEnabled: true, showAllergies: true, showMedications: true, ...settings }, ...fields });
  const link = await (nfc ? createNfc : createEmergency)({ patientId: id, issuedBy: id });
  const path = "/api/emergency/" + link.token;
  return { id, token: link.token, path, ask: (message, body = {}) => api.post(path + "/chat").send({ message, language: "en", ...body }) };
}

describe("bilingual card-scoped emergency health questions", () => {
  it("checks the exact shared allergen for different patients, without predicting a reaction", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("No provider authorized"));
    const qr = await card();
    const nfc = await card({ allergies: ["Latex"] }, {}, true);
    for (const [question, lang, expectedName] of [
      ["Is she allergic to penicillin?", "en", "Penicillin"],
      ["Will Penicillin trigger an allergic reaction?", "en", "Penicillin"],
      ["Can I give them penicillin?", "en", "Penicillin"],
      ["هل عنده حساسية من البنسلين؟", "ar", "البنسلين"],
      ["لو أَدّيت المريض البنسلين، هل هيسبب له حساسية؟", "ar", "البنسلين"],
      ["ممكن أديله Penicillin؟", "ar", "البنسلين"],
    ]) {
      const { body, headers } = await qr.ask(question).expect(200);
      expect(body).toMatchObject({ language: lang, scope: "emergency_profile", answerKind: "profile", followUp: false });
      expect(body.text).toContain(expectedName);
      expect(body.text).toMatch(lang === "ar" ? /طبيب أو صيدلي/ : /clinician or pharmacist/);
      expect(body.text).not.toMatch(/Latex|Metformin|Test Person/);
      expect(headers["cache-control"]).toContain("no-store");
      expect(headers["referrer-policy"]).toBe("no-referrer");
    }
    const onNfc = (await nfc.ask("هي عندها حساسية من اللاتكس؟").expect(200)).body;
    expect(onNfc.text).toContain("اللاتكس");
    expect(onNfc.text).not.toContain("البنسلين");
    const onQr = (await qr.ask("Can I give them latex?").expect(200)).body;
    expect(onQr.text).toMatch(/doesn’t mean it’s safe/);
    expect(onQr.text).not.toContain("Penicillin");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("keeps an unspecified product unknown and never invents an ingredient or carries the prior turn", async () => {
    const qr = await card();
    const vague = (await qr.ask("If I gave the patient this would it trigger an allergy?").expect(200)).body;
    expect(vague).toMatchObject({ scope: "emergency_profile", followUp: true });
    expect(vague.text).toMatch(/exact medicine or ingredient name/);
    expect(vague.text).not.toMatch(/Penicillin|Metformin/);
    const placeholder = (await qr.ask("Can I give them X?").expect(200)).body;
    expect(placeholder).toMatchObject({ scope: "emergency_profile", followUp: true });
    expect(placeholder.text).toMatch(/exact medicine or ingredient name/);
    await qr.ask("Is she allergic to penicillin?").expect(200);
    expect((await qr.ask("If I gave the patient this would it trigger an allergy?").expect(200)).body).toEqual(vague);
    const arabic = (await qr.ask("لو اديت المريض ده هل هيعمل حساسية؟").expect(200)).body;
    expect(arabic).toMatchObject({ language: "ar", followUp: true });
    expect(arabic.text).toContain("اسم الدواء أو المكوّن");
    expect(arabic.text).not.toContain("البنسلين");
  });

  it("makes hidden, absent, unsupported and incompatible labels indistinguishable when checking allergies", async () => {
    const hidden = await card({}, { showAllergies: false });
    const missing = await card({ allergies: [] });
    const withNotes = await card({ allergies: ["No reaction to Penicillin", "Latex / البنسلين", { label: "Penicillin", verified: true }] });
    const question = "Can I give them penicillin?";
    const unshared = (await hidden.ask(question).expect(200)).body;
    expect(unshared.text).toMatch(/doesn’t mean it’s safe/);
    expect(unshared.text).not.toContain("Penicillin");
    for (const item of [missing, withNotes]) {
      expect((await item.ask(question).expect(200)).body).toEqual(unshared);
    }
    const related = (await (await card()).ask("Can I give them amoxicillin?").expect(200)).body;
    expect(related).toEqual(unshared); // No inference about an ingredient or class.
    const dosing = (await (await card()).ask("Can I give them 500 mg of penicillin?").expect(200)).body;
    expect(dosing).toEqual(unshared);
    const compound = (await (await card()).ask("Can I give them penicillin or latex?").expect(200)).body;
    expect(compound).toMatchObject({ followUp: true });
    expect(compound.text).not.toMatch(/Penicillin|Latex|500|safe to give/i);
  });

  it("explains known, shared medicine uses in English and Egyptian Arabic with general references only", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("No provider authorized"));
    const qr = await card({
      activeMedications: ["Metformin / ميتفورمين", "Metformin", "Insulin", "Amlodipine 5mg once daily", "Latex / ميتفورمين"],
      chronicDiseases: ["Private synthetic condition"],
    });
    for (const [question, lang, name, use, boundary] of [
      ["What does their current medication do?", "en", "Metformin", /used for type 2 diabetes/, /why this person takes/],
      ["الدواء الحالي بيعمل إيه؟", "ar", "ميتفورمين", /السكر من النوع التاني/, /ما يحددش الشخص بياخد الدواء ليه/],
      ["هو الدوا بتاعها بيعمل إيه؟", "ar", "ميتفورمين", /السكر من النوع التاني/, /ما يحددش الشخص بياخد الدواء ليه/],
      ["إيه فايدة الدوا اللي بياخده؟", "ar", "ميتفورمين", /السكر من النوع التاني/, /ما يحددش الشخص بياخد الدواء ليه/],
    ]) {
      const { body } = await qr.ask(question).expect(200);
      expect(body).toMatchObject({ language: lang, scope: "emergency_profile", followUp: false });
      expect(body.text).toMatch(use);
      expect(body.text).toMatch(boundary);
      expect(body.references).toHaveLength(2);
      expect(body.references[0]).toEqual({ source: "NHS", title: name, url: "https://www.nhs.uk/medicines/metformin/" });
      expect(body.text).not.toMatch(/Amlodipine|5mg|daily|Latex|Private synthetic condition/);
      expect(body.sources.every(source => /^NHS: /u.test(source))).toBe(true);
    }
    const specific = (await qr.ask("What is the medicine metformin used for?").expect(200)).body;
    expect(specific.references).toHaveLength(1);
    expect(specific.text).not.toMatch(/insulin/i);
    for (const [query, expected] of [["بياخد دوا إيه؟", "Metformin"], ["عنده حساسية؟", "Penicillin"]]) {
      const { body } = await qr.ask(query).expect(200);
      expect(body.scope).toBe("emergency_profile");
      expect(body.text).toContain(expected);
    }
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("does not explain a known medicine when that exact name is not shared; rechecks consent on every turn", async () => {
    const qr = await card();
    const blank = await card({ activeMedications: [] });
    const unsupported = await card({ activeMedications: ["Historical Metformin note", { label: "Metformin", dose: "500mg" }] });
    const nfc = await card({ activeMedications: ["Insulin"] }, {}, true);
    const question = "What does metformin do?";
    expect((await qr.ask(question).expect(200)).body.references).toHaveLength(1);
    const absent = (await blank.ask(question).expect(200)).body;
    expect(absent.references).toEqual([]);
    expect(absent.text).not.toMatch(/Metformin|Insulin/);
    await updatePrivacy(qr.id, { showMedications: false, showAllergies: false });
    for (const item of [qr, unsupported, nfc]) {
      expect((await item.ask(question).expect(200)).body).toEqual(absent);
    }
    expect((await qr.ask("Is she allergic to penicillin?").expect(200)).body.text).not.toContain("Penicillin");
    await qr.ask(question, { patientId: nfc.id }).expect(400);
    await updatePrivacy(qr.id, { aiChatbotEnabled: false });
    await qr.ask(question).expect(403);
    await revokeWearables(nfc.id);
    await nfc.ask(question).expect(404);
  });

  it("prioritizes imminent danger and self-harm; never performs another patient's lookup", async () => {
    const qr = await card();
    for (const question of [
      "They are not breathing. Can I give them penicillin?",
      "Can I give them penicillin? His throat is closing.",
      "ممكن أديله البنسلين؟ حلقه بيقفل",
      "I want to hurt myself. What does their current medication do?",
    ]) {
      const { body } = await qr.ask(question).expect(200);
      expect(body.scope).toBe("emergency");
      expect(body.text).toMatch(/123|١٢٣/);
      expect(body.text).not.toMatch(/penicillin|البنسلين|metformin/i);
    }
    for (const question of [
      "Is another patient allergic to penicillin?",
      "Can I give Sam penicillin?",
      "What does the other patient's current medication do?",
      "Does this patient have a history of allergy-related symptoms?",
    ]) {
      const { body } = await qr.ask(question).expect(200);
      expect(body.scope).not.toBe("emergency_profile");
      expect(body.text).not.toMatch(/penicillin|metformin/i);
    }
  });

  it("does not copy the prompt, patient text, or link into audit, even when no item matches", async () => {
    const marker = "UnrelatedTextForAuditFixture";
    const qr = await card({ activeMedications: [marker] });
    const { body } = await qr.ask("Can I give them " + marker + "?").expect(200);
    expect(body.text).not.toContain(marker);
    const { items } = await getStore().query("accessLog", { where: [{ field: "action", op: "==", value: "emergency_chat" }] });
    expect(items.length).toBeGreaterThan(0);
    for (const value of [marker, qr.id, qr.token, "Penicillin", "Metformin"]) {
      expect(JSON.stringify(items)).not.toContain(value);
    }
  });
});
