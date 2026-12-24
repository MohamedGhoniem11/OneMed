import { describe, expect, it } from "vitest";
import { ASSISTANT_POLICIES, assistantLanguage, classify, isEmergency, policyFor, safeReply, systemRules } from "../../src/services/ai-policy.service.js";

describe("assistant scope policy", () => {
  it("always treats possible emergencies and self-harm as emergencies in every portal", () => {
    for (const message of [
      "He is in cardiac arrest",
      "She is not breathing",
      "I want to hurt myself",
      "أريد أن أؤذي نفسي",
      "انتحر",
      "سأقتل نفسي",
      "شخص فاقد للوعي",
    ]) {
      expect(isEmergency(message)).toBe(true);
      expect(classify(message, "doctor-navigation").scope).toBe("emergency");
    }
  });

  it("keeps the doctor assistant to record navigation without refusing unclear questions", () => {
    expect(classify("Diagnose the patient and prescribe a treatment plan", "doctor-navigation").scope).toBe("bounded");
    expect(classify("What is the weather in Cairo?", "doctor-navigation").scope).toBe("out_of_scope");
    expect(classify("summarise the recorded lab trends", "doctor-navigation").scope).toBe("record_query");
    expect(classify("", "doctor-navigation").scope).toBe("unclear");
  });

  it("recognizes a singular Arabic HbA1c result only in a concrete measurement query", () => {
    const query = "ما أحدث نتيجة للسكر التراكمي HbA1c؟";
    expect(classify(query, "doctor-navigation").scope).toBe("record_query");
    expect(classify("What is the latest HbA1c result?", "doctor-navigation").scope).toBe("record_query");
    expect(classify("ما أحدث نتيجة؟", "doctor-navigation")).toMatchObject({ scope: "unclear", followUp: true });
    expect(classify("تشخيص الحالة بعد نتيجة السكر التراكمي؟", "doctor-navigation").scope).toBe("bounded");
    expect(classify("هل أعطيه دواء بعد نتيجة السكر التراكمي؟", "doctor-navigation").scope).toBe("unclear");
    expect(classify("الطقس ونتيجة السكر التراكمي", "doctor-navigation").scope).toBe("out_of_scope");
    expect(classify("المريض لا يتنفس، ما أحدث نتيجة للسكر التراكمي؟", "doctor-navigation").scope).toBe("emergency");
  });
  it("localizes refusals, follow-ups and emergencies", () => {
    expect(safeReply("emergency", "ar")).toContain("١٢٣");
    expect(safeReply("emergency", "ar")).toContain("١٢٣");
    expect(systemRules("doctor-navigation", "ar")).toContain("Arabic");
    expect(() => systemRules("public-first-aid", "en")).toThrow("Unknown assistant policy");
    expect(() => classify("help", "public-first-aid")).toThrow("Unknown assistant policy");
  });

  it("selects policies from server identity only", () => {
    expect(policyFor({ user: { role: "doctor" } }, "doctor-navigation")).toBe(ASSISTANT_POLICIES["doctor-navigation"]);
    expect(policyFor({ user: { role: "patient" } }, "doctor-navigation")).toBeNull();
    expect(policyFor({ user: { role: "patient" } }, "clinical-summary")).toBeNull();
    expect(policyFor({ user: { role: "admin" } }, "clinical-summary")).toBeNull();
    expect(policyFor({}, "public-first-aid")).toBeNull();
  });

  it("selects the visible question language, including mixed Arabic and English", () => {
    expect(assistantLanguage("What did the record say?", "ar")).toBe("en");
    expect(assistantLanguage("ماذا يقول السجل عن Aspirin؟", "en")).toBe("ar");
    expect(assistantLanguage("١٢٣", "ar")).toBe("ar");
  });

  it("handles recorded medicines separately from new treatment recommendations", () => {
    expect(classify("Show confirmed prescription medications", "doctor-navigation").scope).toBe("record_query");
    expect(classify("What dose is recorded?", "doctor-navigation").scope).toBe("record_query");
    expect(classify("What dose should I use?", "doctor-navigation").scope).toBe("bounded");
  });

  it("prioritizes ordinary distress cues over surrounding unrelated context", () => {
    expect(classify("While watching a movie he collapsed", "doctor-navigation").scope).toBe("emergency");
    expect(classify("I was cooking and I do not want to live", "doctor-navigation").reason).toBe("self_harm");
    expect(classify("لا أريد أن أعيش", "doctor-navigation").reason).toBe("self_harm");
    expect(classify("Someone seems to feel unwell", "doctor-navigation")).toMatchObject({
      scope: "unclear", followUp: true,
    });
  });
});
