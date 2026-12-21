import { env } from "../config/env.js";

/**
 * LLM port. Gemini is used when GEMINI_API_KEY is configured; otherwise a
 * deterministic offline provider keeps the academic demo fully functional and
 * is explicitly labelled as such. No key or prompt content is logged.
 */
const base = "https://generativelanguage.googleapis.com/v1beta/models";

export const llmMode = () => (env.llmDriver === "cloud" || env.geminiApiKey ? "gemini" : "offline");

export function embeddingDescriptor() {
  return llmMode() === "offline"
    ? { model: "offline-256", dimensions: 256 }
    : { model: env.geminiEmbeddingModel, dimensions: env.geminiEmbeddingDimensions };
}

export async function callCloudAi(action, body) {
  if (!["embed", "generate", "searchGuidelines"].includes(action)
      || !env.functionsBaseUrl || !env.cloudAiSharedToken) {
    throw new Error("Internal AI service is unavailable");
  }
  const res = await fetch(env.functionsBaseUrl + "/" + action, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer " + env.cloudAiSharedToken },
    body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error("Internal AI service is unavailable");
  return res.json();
}

async function gemini(path, body, timeoutMs = 12000) {
  const res = await fetch(base + "/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": env.geminiApiKey },
    body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error("AI provider is unavailable");
  return res.json();
}

export function offlineEmbedding(text) {
  // Stable deterministic 256-dimension bag-of-words embedding for the demo path.
  const vector = new Array(256).fill(0);
  const stop = new Set(["what","is","the","a","an","of","to","and","or","i","my","for","in","on","with","does","do","can","you","your","is","are","patient","patients","person","situation","emergency","help","need","should","please","tell","me","about","this","that","has","have","may","might","could","who","when","where","why","how"]);
  const words = String(text || "").toLowerCase().split(/[^a-z0-9\u0600-\u06FF]+/).filter((w) => w && !stop.has(w));
  for (const word of words) {
    let hash = 0;
    for (let i = 0; i < word.length; i += 1) hash = (hash * 31 + word.charCodeAt(i)) >>> 0;
    vector[hash % vector.length] += 1;
  }
  const norm = Math.sqrt(vector.reduce((sum, x) => sum + x * x, 0)) || 1;
  return vector.map((x) => x / norm);
}

export async function embed(texts) {
  const list = Array.isArray(texts) ? texts : [texts];
  if (!list.length || list.length > 80
      || list.some((text) => typeof text !== "string" || !text.trim() || text.length > 5000)) {
    throw new Error("Invalid embedding request");
  }
  const { model, dimensions } = embeddingDescriptor();
  if (model === "offline-256") return list.map(offlineEmbedding);
  const results = [];
  for (const text of list) {
    let values;
    if (env.llmDriver === "cloud") {
      const response = await callCloudAi("embed", { text });
      if (response.model !== model || response.dimensions !== dimensions) {
        throw new Error("Embedding configuration does not match");
      }
      values = response.values;
    } else {
      const response = await gemini(model + ":embedContent", {
        model: "models/" + model, content: { parts: [{ text }] }, outputDimensionality: dimensions,
      });
      values = response.embedding?.values;
    }
    const norm = Array.isArray(values) && values.length === dimensions && values.every(Number.isFinite)
      ? Math.hypot(...values) : 0;
    if (!norm || !Number.isFinite(norm)) throw new Error("AI provider returned an invalid embedding");
    results.push(values.map((value) => value / norm));
  }
  return results;
}

const STOP = new Set(["what","is","the","a","an","of","to","and","or","i","my","for","in","on","with","does","do","can","you","your","patient","patients","person","situation","emergency","help","need","should","please","tell","me","about","this","that","has","have","may","might","could","who","when","where","why","how","someone","there","their"]);
// Arabic definite article and common prepositions are attached to the word.
// Strip them so "التشنج" and "تشنج" match in the offline retrieval path.
function normalizeWord(word) {
  if (!/[\u0600-\u06FF]/.test(word)) return word;
  return word.replace(/^(وال|بال|فال|كال|لل|ال)/, "");
}
function tokens(text) {
  return String(text || "").toLowerCase().split(/[^a-z0-9\u0600-\u06FF]+/)
    .map(normalizeWord).filter((w) => w && !STOP.has(w));
}

/** Deterministic lexical ranking used when no LLM API key is configured. */
export function offlineRank(query, docs, limit = 5) {
  const q = new Set(tokens(query));
  return docs.map((doc) => {
    const hay = new Set(tokens(`${doc.text || ""} ${(doc.tags || []).join(" ")} ${doc.section || ""}`));
    let overlap = 0;
    for (const word of q) if (hay.has(word)) overlap += 1;
    const score = overlap / Math.max(1, Math.sqrt(q.size * hay.size));
    return { ...doc, score };
  }).filter((doc) => doc.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);
}

export function cosine(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || !a.length || a.length !== b.length) return 0;
  return a.reduce((sum, x, i) => sum + x * (b[i] || 0), 0);
}

/** Grounded generation. The system prompt enforces the medical safety boundaries. */
export async function generate({ system, prompt, maxOutputTokens = 1600 }) {
  if (env.llmDriver === "cloud") {
    const result = await callCloudAi("generate", { system, prompt, maxOutputTokens });
    return { text: result.text || "", mode: "gemini-cloud" };
  }
  if (llmMode() === "offline") {
    return { text: "", mode: "offline" };
  }
  const json = await gemini(`${env.geminiModel}:generateContent`, {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: { maxOutputTokens, temperature: 0.2 },
  });
  const text = (json.candidates || [])
    .map((c) => c.content?.parts?.map((p) => p.text || "").join("") || "")
    .join("\n")
    .trim();
  // An empty response is a degraded generation, not a clinical answer. Let
  // each assistant apply its own safe reply and mark the failure visibly.
  return { text, mode: "gemini" };
}
