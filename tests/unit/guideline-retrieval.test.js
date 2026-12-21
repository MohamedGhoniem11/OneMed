import { beforeAll, expect, it, vi } from "vitest";

vi.mock("../../src/services/llm.service.js", async (importOriginal) => ({
  ...await importOriginal(),
  llmMode: () => "gemini",
  embeddingDescriptor: () => ({ model: "test-vector-model", dimensions: 3 }),
  embed: vi.fn(async () => [[0, 1, 0]]),
}));

import { retrieveGuidelines } from "../../src/services/guideline-retrieval.service.js";
import { embed } from "../../src/services/llm.service.js";
import { getStore } from "../../src/store/index.js";

beforeAll(async () => {
  const store = getStore();
  const metadata = { source: "Verified source metadata fixture", topic: "seizure", url: "https://example.com/reference" };
  await store.set("guidelineChunks", "approved-english-source", {
    ...metadata, scope: "doctor-navigation", language: "en", section: "Seizure record review",
    tags: ["seizure", "epilepsy"], text: "Approved synthetic metadata only.", reviewStatus: "approved",
    embeddingModel: "test-vector-model", embeddingDimensions: 3, embedding: [1, 0, 0],
  });
  await store.set("guidelineChunks", "pending-arabic-source", {
    ...metadata, scope: "public-first-aid", language: "ar", section: "نوبة صرع",
    tags: ["تشنجات"], text: "Draft synthetic text. Do not surface.", reviewStatus: "needs_physician_review",
  });
  await store.set("guidelineChunks", "pending-arabic-nosebleed", {
    ...metadata, scope: "public-first-aid", topic: "nosebleed", language: "ar", section: "نزيف الأنف",
    text: "Draft synthetic text. Do not surface.", reviewStatus: "needs_physician_review",
  });
  await store.set("guidelineChunks", "pending-arabic-heat-stroke", {
    ...metadata, scope: "public-first-aid", topic: "heat-stroke", language: "ar", section: "ضربة حرارة",
    text: "Draft synthetic text. Do not surface.", reviewStatus: "needs_physician_review",
  });
  await store.set("guidelineChunks", "stale-record-source", {
    ...metadata, scope: "doctor-navigation", language: "ar", section: "نوبة صرع",
    tags: ["تشنجات"], text: "Approved synthetic clinical source.", reviewStatus: "approved",
    embeddingModel: "previous-vector-model", embeddingDimensions: 3, embedding: [0, 1, 0],
  });
});

it("returns only source metadata for a pending Arabic public match and never embeds the public question", async () => {
  vi.mocked(embed).mockClear();
  const result = await retrieveGuidelines("الشخص عنده تشنجات", { language: "ar", scope: "public-first-aid" });
  expect(result.topic).toBe("seizure");
  expect(result.hits).toEqual([]);
  expect(result.references).toMatchObject([{ id: "pending-arabic-source", reviewStatus: "needs_physician_review" }]);
  expect(result.references[0]).not.toHaveProperty("text");
  expect(embed).not.toHaveBeenCalled();
});

it("matches the attached Arabic preposition in a specific nosebleed question without exposing draft text", async () => {
  const options = { language: "ar", scope: "public-first-aid" };
  const result = await retrieveGuidelines("ما الإسعافات الأولية لنزيف الأنف؟", options);
  expect(result).toMatchObject({
    topic: "nosebleed", hits: [], references: [{ id: "pending-arabic-nosebleed", reviewStatus: "needs_physician_review" }],
  });
  expect(result.references[0]).not.toHaveProperty("text");
  const anatomy = await retrieveGuidelines("ما وظيفة الأنف؟", options);
  const unspecified = await retrieveGuidelines("نزيف", options);
  expect(anatomy.topic).toBeNull();
  expect(unspecified.topic).toBe("severe-bleeding");
});

it("matches the corpus's Arabic heat-stroke phrase without exposing draft text", async () => {
  const result = await retrieveGuidelines("ضربة حرارة", { language: "ar", scope: "public-first-aid" });
  expect(result).toMatchObject({
    topic: "heat-stroke", hits: [], references: [{ id: "pending-arabic-heat-stroke", reviewStatus: "needs_physician_review" }],
  });
  expect(result.references[0]).not.toHaveProperty("text");
});

it("uses bilingual lexical ranking if embeddings are weak or stale and embedding sends only a known label", async () => {
  const result = await retrieveGuidelines("تشنجات / seizure review", {
    language: "ar", scope: "doctor-navigation", allowExternalEmbedding: true,
  });
  expect(result.mode).toBe("keyword");
  expect(result.hits.map(({ id }) => id)).toEqual(["stale-record-source", "approved-english-source"]);
  expect(vi.mocked(embed).mock.calls.at(-1)[0]).toEqual(["Seizure"]);
});

it("exposes embed failure as degraded while preserving reviewed lexical sources only", async () => {
  vi.mocked(embed).mockRejectedValueOnce(new Error("Synthetic provider unavailable"));
  const result = await retrieveGuidelines("epilepsy", { scope: "doctor-navigation", allowExternalEmbedding: true });
  expect(result).toMatchObject({ mode: "keyword", degraded: true });
  expect(result.hits.map(({ id }) => id)).toEqual(["approved-english-source", "stale-record-source"]);
});
