import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const provider = vi.hoisted(() => ({
  llmDriver: "direct",
  geminiApiKey: "fixture-key-only",
  geminiModel: "fixture-generation-model",
  geminiEmbeddingModel: "fixture-embedding-model",
  geminiEmbeddingDimensions: 128,
  functionsBaseUrl: "https://one-med-fixture.cloudfunctions.net",
  cloudAiSharedToken: "fixture-internal-token-not-a-secret",
}));
vi.mock("../../src/config/env.js", () => ({ env: provider }));

import { embed, embeddingDescriptor } from "../../src/services/llm.service.js";

const response = (data) => ({ ok: true, json: async () => data });
const vector = () => [2, ...Array(127).fill(0)];

beforeEach(() => { provider.llmDriver = "direct"; provider.geminiApiKey = "fixture-key-only"; });
afterEach(() => vi.unstubAllGlobals());

describe("embedding provider adapter", () => {
  it("uses matching configured dimensions, no query credential, and a normalized output", async () => {
    const fetcher = vi.fn(async () => response({ embedding: { values: vector() } }));
    vi.stubGlobal("fetch", fetcher);
    const [embedded] = await embed(["synthetic public guideline label"]);
    expect(embedded).toHaveLength(128);
    expect(embedded[0]).toBe(1);
    const [url, options] = fetcher.mock.calls[0];
    expect(new URL(url).search).toBe("");
    expect(options.headers["x-goog-api-key"]).toBe(provider.geminiApiKey);
    expect(options.redirect).toBe("error");
    expect(JSON.parse(options.body).outputDimensionality).toBe(128);
  });

  it("uses a server bearer and rejects a mismatched function embedding identity", async () => {
    provider.llmDriver = "cloud";
    const fetcher = vi.fn(async () => response({ model: "unrelated-vector-model", dimensions: 128, values: vector() }));
    vi.stubGlobal("fetch", fetcher);
    await expect(embed("public synthetic guideline label")).rejects.toThrow("Embedding configuration does not match");
    expect(fetcher).toHaveBeenCalledWith(provider.functionsBaseUrl + "/embed", expect.objectContaining({
      redirect: "error", headers: { "content-type": "application/json", authorization: "Bearer " + provider.cloudAiSharedToken },
    }));
  });

  it("does not contact a provider in the offline profile", async () => {
    provider.geminiApiKey = "";
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    expect(embeddingDescriptor()).toEqual({ model: "offline-256", dimensions: 256 });
    const [values] = await embed("public synthetic guideline label");
    expect(values).toHaveLength(256);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
