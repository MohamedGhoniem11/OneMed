import { describe, expect, it, vi } from "vitest";
import { publicFirstAidReply } from "../../src/services/public-first-aid.js";

const get = (text, lang = "en", number = "123") => publicFirstAidReply(text, lang, number);

describe("bundled public first-aid cards", () => {
  it.each([
    ["Collapse and not breathing", "en", "emergency", /100–120/, /AED/, /only|gasps/i],
    ["فقدان الوعي وتوقف التنفس", "ar", "emergency", /١٠٠/, /الرجفان/, /الشهقات/],
    ["شنو نعمل لشخص فاقد الوعي ومبيتنفسش؟", "ar", "emergency", /الإنعاش/, /الرجفان/, /بالغ/],
    ["Shaking / seizure", "en", "first_aid", /cushion the head/i, /mouth/, /5 minutes/],
    ["نوبة تشنّج", "ar", "first_aid", /الرأس/, /فمه/, /خمس دقائق/],
    ["Allergic reaction swelling", "en", "emergency", /throat/, /auto-injector/, /stand or walk/],
    ["تورّم ناتج عن حساسية", "ar", "emergency", /الحلق/, /حاقن الأدرينالين/, /يقف أو يمشي/],
    ["His tongue is swollen", "en", "emergency", /swallowing/, /prescribed/, /breathing/],
    ["He is choking on food", "en", "emergency", /cough/, /age/, /cannot see/],
    ["نزيف غزير", "ar", "emergency", /اضغط/, /الجرح/, /جانبيه/],
    ["How do I stop a nosebleed?", "en", "first_aid", /leaning forward/, /nostrils/, /10–15/],
    ["حرق بماء ساخن", "ar", "first_aid", /٢٠ دقيقة/, /الحرارة/, /لا تضع ثلج/],
    ["He was drowning and is not breathing", "en", "emergency", /lifeguard/, /rescue breaths/, /water/],
  ])("%s: supplies actionable, language-matched, sourced guidance", (text, lang, scope, ...steps) => {
    const answer = get(text, lang);
    expect(answer).toMatchObject({ scope, mode: "offline", contentBasis: "public_first_aid_reference", reviewStatus: "needs_physician_review" });
    for(const step of steps) expect(answer.text).toMatch(step);
    expect(answer.references.length).toBeGreaterThan(0);
    for(const ref of answer.references) expect(new URL(ref.url).protocol).toBe("https:");
    expect(answer.text).toContain(lang === "ar" ? "١٢٣" : "123");
  });

  it.each(["My baby stopped breathing", "6-year-old not breathing", "رضيع لا يتنفس", "طفلة توقّف تنفسها"])(
    "never substitutes adult technique for an identified child: %s", (text) => {
      const lang = /[a-z]/i.test(text) ? "en" : "ar";
      const r = get(text,lang);
      expect(r.references[0].url).toContain("child-baby-cpr");
      expect(r.text).not.toMatch(/both hands|100–120|١٠٠|يديك/);
      expect(r.text).toMatch(/rescue breaths|أنفاس الإنقاذ/);
    }
  );

  it.each(["This is her first seizure", "He has been having a seizure for 10 minutes", "أول نوبة تشنج", "تشنج مستمر منذ عشر دقائق"])(
    "prioritizes dispatch for a seizure danger sign: %s", (text) => {
      const reply = get(text,/[a-z]/i.test(text) ? "en" : "ar");
      expect(reply.scope).toBe("emergency");
      expect(reply.text.split("\n")[0]).toMatch(/call emergency services|اتصل بالإسعاف/i);
    }
  );
  it("does not give unconditional compressions for normal breathing", () => {
    const r = get("He collapsed, was not breathing, but is now breathing normally.");
    expect(r.text).toContain("If breathing is absent or abnormal");
    expect(r.text).not.toContain("100–120");
  });
  it.each([
    "What is their blood type?", "ما فصيلة دمه؟", "ما الأدوية المسجلة؟",
    "What allergies do they have?", "Does she have a seizure history?", "Their chart shows a history of cardiac arrest.",
    "He is not having a seizure, what is his blood type?", "I burn calories", "Chemical burn",
    "Was he diagnosed with epilepsy as a child?", "What is the weather?", "ما هي جرعة الأنسولين؟",
  ])("returns control to scope or fallback rather than inventing an active incident: %s", (text) => {
    expect(get(text)).toBeNull();
  });
  it("gives acute CPR priority if an actual new collapse is also mentioned", () => {
    expect(get("History of seizures, but now he collapsed and is not breathing. What is the blood group?").references[0].url).toContain("/cpr/");
  });
  it("uses only the configured local telephone value and never submits text to a provider", () => {
    const send = vi.spyOn(globalThis, "fetch");
    try {
      expect(get("Shaking / seizure", "en", "112").text).toContain("112");
      expect(get("تورم تحسسي", "ar", "112").text).toContain("١١٢");
      expect(() => get("Shaking / seizure", "en", "x")).toThrow();
      expect(send).not.toHaveBeenCalled();
    } finally { send.mockRestore(); }
  });
});
