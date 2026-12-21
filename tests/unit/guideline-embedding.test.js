import { describe, expect, it, vi } from "vitest";
import { FIRST_AID_GUIDELINES } from "../../src/data/first-aid-guidelines.js";
import { prepareGuidelineRows } from "../../scripts/seed-guidelines.mjs";
import { offlineEmbedding } from "../../src/services/llm.service.js";

describe("versioned guideline embeddings", () => {
  it("embeds each bilingual draft using the same deterministic shape without promoting it", async () => {
    const rows = await prepareGuidelineRows(FIRST_AID_GUIDELINES, { model: "offline-256", dimensions: 256 },
      async (texts) => texts.map(offlineEmbedding));
    expect(rows).toHaveLength(30);
    for (const row of rows) {
      expect(row.reviewStatus).toBe("needs_physician_review");
      expect(row.embeddingModel).toBe("offline-256");
      expect(row.embeddingDimensions).toBe(256);
      expect(row.embedding).toHaveLength(256);
      if (row.language === "ar") expect(row.text).toMatch(/[\u0600-\u06FF]/u);
    }
  });

  it("fails the batch on incompatible provider data before preparing records for writes", async () => {
    const fake = vi.fn(async () => [[1]]);
    await expect(prepareGuidelineRows(FIRST_AID_GUIDELINES.slice(0, 1), { model: "fixture-v1", dimensions: 4 },
      fake)).rejects.toThrow("Invalid guideline embedding batch");
    expect(fake).toHaveBeenCalledOnce();
  });
  it("omits all pending clinical prose from the staging embedding payload", async () => {
    const [chunk] = FIRST_AID_GUIDELINES;
    const embed = vi.fn(async () => [[1, 0, 0, 0]]);
    const [row] = await prepareGuidelineRows([chunk], { model: "fixture-v1", dimensions: 4 },
      embed, { labelsOnly: true });
    const [[sent]] = embed.mock.calls;
    expect(sent[0]).toContain(chunk.title);
    expect(sent[0]).not.toContain(chunk.text);
    expect(row.embeddingPurpose).toBe("topic-labels");
    expect(row.reviewStatus).toBe("needs_physician_review");
  });

});
