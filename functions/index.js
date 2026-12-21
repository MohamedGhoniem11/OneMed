/**
 * Internal AI endpoints. Only the app server calls these endpoints; browser
 * requests do not carry the internal service credential.
 */
import { onRequest } from "firebase-functions/v2/https";
import { setGlobalOptions } from "firebase-functions/v2";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { internalRequestStatus } from "./internal-request.js";

initializeApp();
setGlobalOptions({ region: "europe-west1", maxInstances: 10, timeoutSeconds: 30 });

const MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const EMBED_MODEL = process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001";
const dimensions = Number(process.env.GEMINI_EMBEDDING_DIMENSIONS || 3072);
const geminiBase = "https://generativelanguage.googleapis.com/v1beta/models/";
const errorText = {
  401: "Internal authentication required", 403: "Use the OneMed API",
  405: "Method not allowed", 503: "AI service is unavailable",
};

function readBody(req, res) {
  const status = internalRequestStatus(req);
  if (status !== 200) {
    res.status(status).json({ message: errorText[status] });
    return null;
  }
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)
      || Buffer.byteLength(JSON.stringify(req.body)) > 120_000) {
    res.status(400).json({ message: "Invalid request body" });
    return null;
  }
  return req.body;
}

async function requestProvider(model, action, body) {
  const key = process.env.GEMINI_API_KEY;
  if (!key || !/^[a-z0-9][a-z0-9._-]*$/i.test(model)) throw new Error("Provider configuration is unavailable");
  const response = await fetch(geminiBase + model + ":" + action, {
    method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error("Provider request failed");
  return response.json();
}

function normalizedVector(values) {
  if (!Number.isInteger(dimensions) || dimensions < 128 || dimensions > 3072
      || !Array.isArray(values) || values.length !== dimensions || !values.every(Number.isFinite)) return null;
  const norm = Math.hypot(...values);
  return norm && Number.isFinite(norm) ? values.map((value) => value / norm) : null;
}

export const generate = onRequest({ cors: false }, async (req, res) => {
  const body = readBody(req, res);
  if (!body) return;
  const { system, prompt, maxOutputTokens = 600 } = body;
  if (typeof system !== "string" || !system.trim() || system.length > 8000
      || typeof prompt !== "string" || !prompt.trim() || prompt.length > 16000
      || !Number.isInteger(maxOutputTokens) || maxOutputTokens < 1 || maxOutputTokens > 2000) {
    res.status(400).json({ message: "Invalid generation request" });
    return;
  }
  try {
    const json = await requestProvider(MODEL, "generateContent", {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { maxOutputTokens, temperature: 0.2 },
    });
    const candidates = Array.isArray(json.candidates) ? json.candidates : [];
    const text = candidates.flatMap((item) => item.content?.parts || [])
      .map((part) => typeof part.text === "string" ? part.text : "").join("\n");
    return res.json({ text, mode: "gemini-cloud" });
  } catch {
    return res.status(502).json({ message: "AI generation is unavailable" });
  }
});

export const embed = onRequest({ cors: false }, async (req, res) => {
  const body = readBody(req, res);
  if (!body) return;
  if (typeof body.text !== "string" || !body.text.trim() || body.text.length > 5000) {
    res.status(400).json({ message: "Invalid embedding request" });
    return;
  }
  try {
    const json = await requestProvider(EMBED_MODEL, "embedContent", {
      model: "models/" + EMBED_MODEL,
      content: { parts: [{ text: body.text }] },
      outputDimensionality: dimensions,
    });
    const values = normalizedVector(json.embedding?.values);
    if (!values) throw new Error("Invalid provider embedding");
    return res.json({ values, model: EMBED_MODEL, dimensions });
  } catch {
    return res.status(502).json({ message: "AI embeddings are unavailable" });
  }
});

/** Small bounded array comparison for the curated corpus; no provider call. */
export const searchGuidelines = onRequest({ cors: false }, async (req, res) => {
  const body = readBody(req, res);
  if (!body) return;
  const query = normalizedVector(body.embedding);
  const limit = body.limit ?? 5;
  if (!query || !Number.isInteger(limit) || limit < 1 || limit > 10) {
    res.status(400).json({ message: "Invalid guideline search" });
    return;
  }
  try {
    const snapshot = await getFirestore().collection("guidelineChunks").limit(500).get();
    const results = [];
    for (const doc of snapshot.docs) {
      const data = doc.data();
      if (data.scope !== "public-first-aid" || data.reviewStatus !== "approved" || data.embeddingModel !== EMBED_MODEL
          || data.embeddingDimensions !== dimensions) continue;
      const embedding = normalizedVector(data.embedding);
      if (!embedding) continue;
      const score = query.reduce((sum, value, i) => sum + value * embedding[i], 0);
      if (score <= 0) continue;
      const { text, source, language, url, section, tags, topic, topics, scope, version, reviewStatus, embeddingModel, embeddingDimensions } = data;
      results.push({ id: doc.id, text, source, language, url, section, tags, topic, topics, scope, version,
        reviewStatus, embeddingModel, embeddingDimensions, score });
    }
    return res.json({ chunks: results.sort((a, b) => b.score - a.score).slice(0, limit) });
  } catch {
    return res.status(502).json({ message: "Guideline search is unavailable" });
  }
});
