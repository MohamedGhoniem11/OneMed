import { pathToFileURL } from "node:url";

export const guidelineEmbeddingText = (chunk, { labelsOnly = false } = {}) =>
  [chunk.title, chunk.section, ...(labelsOnly ? [] : [chunk.text]), ...(chunk.tags || [])]
    .filter(Boolean).join("\n");

export async function prepareGuidelineRows(chunks, descriptor, embedDocuments, { labelsOnly = false } = {}) {
  if (!Array.isArray(chunks) || !chunks.length || chunks.length > 80
      || !descriptor?.model || !Number.isInteger(descriptor.dimensions)
      || descriptor.dimensions < 1 || descriptor.dimensions > 3072
      || new Set(chunks.map((chunk) => chunk.id)).size !== chunks.length
      || chunks.some((chunk) => !chunk.id || !chunk.text || !["en", "ar"].includes(chunk.language)
        || chunk.scope !== "public-first-aid" || chunk.reviewStatus !== "needs_physician_review")) {
    throw new Error("Invalid curated guideline set");
  }
  const vectors = await embedDocuments(chunks.map((chunk) => guidelineEmbeddingText(chunk, { labelsOnly })));
  if (!Array.isArray(vectors) || vectors.length !== chunks.length
      || vectors.some((vector) => !Array.isArray(vector) || vector.length !== descriptor.dimensions
        || !vector.every(Number.isFinite) || !vector.some((value) => value !== 0))) {
    throw new Error("Invalid guideline embedding batch");
  }
  return chunks.map((chunk, index) => ({
    ...chunk, embedding: vectors[index], embeddingModel: descriptor.model, embeddingDimensions: descriptor.dimensions,
    embeddingPurpose: labelsOnly ? "topic-labels" : "local-review",
  }));
}

async function main(args) {
  const live = args.length === 1 && args[0] === "--live-embeddings";
  if (args.length && !live) throw new Error("Invalid option");
  if (live && process.env.ONEMED_LIVE_EMBEDDINGS !== "approved-staging") throw new Error("Live opt-in is required");
  const [{ env }, { getStore }, llm, corpus] = await Promise.all([
    import("../src/config/env.js"), import("../src/store/index.js"),
    import("../src/services/llm.service.js"), import("../src/data/first-aid-guidelines.js"),
  ]);
  if (env.isProduction || env.persistence !== "local" || env.authProvider !== "local" || env.storageDriver !== "local") {
    throw new Error("Only an isolated local store can be populated by this command");
  }
  if (live && llm.llmMode() === "offline") throw new Error("The explicitly approved staging provider is not configured");
  const descriptor = live ? llm.embeddingDescriptor() : { model: "offline-256", dimensions: 256 };
  const embedDocuments = live ? llm.embed : async (items) => items.map(llm.offlineEmbedding);
  const rows = await prepareGuidelineRows(corpus.FIRST_AID_GUIDELINES, descriptor, embedDocuments, { labelsOnly: live });
  const store = getStore();
  for (const row of rows) {
    await store.set("guidelineChunks", row.id, row);
  }
  console.log(JSON.stringify({
    chunks: rows.length, model: descriptor.model, dimensions: descriptor.dimensions,
    mode: live ? "approved-staging-topic-labels-only" : "offline", reviewStatus: "needs_physician_review",
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main(process.argv.slice(2));
  } catch {
    console.error("Guideline embedding did not finish. Use a local store with npm run seed:guidelines; approved staging model use requires the explicit --live-embeddings option.");
    process.exitCode = 1;
  }
}
