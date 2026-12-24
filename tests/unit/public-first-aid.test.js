import { describe, expect, it } from "vitest";
import { publicFirstAidPreset, emergencyPresetIds } from "../../src/services/public-first-aid.js";

describe("static emergency quick answers", () => {
  it.each(emergencyPresetIds.filter(id => id !== "blood-type"))("%s has bilingual sourced preset text", id => {
    for (const language of ["en", "ar"]) {
      const result = publicFirstAidPreset(id, language, "123");
      expect(result).toMatchObject({ mode: "offline", contentBasis: "public_first_aid_reference", reviewStatus: "needs_physician_review", followUp: false });
      expect(result.text).toContain(language === "ar" ? "١٢٣" : "123");
      expect(result.references.length).toBeGreaterThan(0);
      for (const reference of result.references) expect(new URL(reference.url).protocol).toBe("https:");
    }
  });
  it("accepts only preset identifiers and local emergency numbers", () => {
    expect(publicFirstAidPreset("what is happening", "en", "123")).toBeNull();
    expect(publicFirstAidPreset("collapse", "en", "999").text).toContain("999");
    expect(() => publicFirstAidPreset("collapse", "en", "bad")).toThrow(TypeError);
  });
});
