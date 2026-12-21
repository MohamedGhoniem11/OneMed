import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import request from "supertest";
import { describe, expect, it } from "vitest";
import app from "../../src/app.js";

function importConfig(overrides, code = 'try { await import("./src/config/env.js") } catch (error) { console.error(error.message); process.exitCode = 1; }') {
  return spawnSync(process.execPath, ["--input-type=module", "--eval", code], {
    cwd: fileURLToPath(new URL("../..", import.meta.url)),
    env: {
      ...process.env, NODE_ENV: "test", PERSISTENCE: "local", AUTH_PROVIDER: "local",
      STORAGE_DRIVER: "local", LLM_DRIVER: "direct", FUNCTIONS_BASE_URL: "",
      PUBLIC_BASE_URL: "", FIREBASE_SERVICE_ACCOUNT_JSON: "", GOOGLE_APPLICATION_CREDENTIALS: "",
      FIRESTORE_EMULATOR_HOST: "", FIREBASE_AUTH_EMULATOR_HOST: "",
      ...overrides,
    },
    encoding: "utf8",
    timeout: 12000,
  });
}

const production = {
  NODE_ENV: "production",
  VERCEL: "1",
  MFA_ENABLED: "true",
  FIREBASE_PHONE_AUTH: "true",
  AUTH_COOKIE_SECURE: "true",
  AUTH_PROVIDER: "firebase",
  PERSISTENCE: "firestore",
  STORAGE_DRIVER: "firebase",
  FIREBASE_PROJECT_ID: "fixture-onemed",
  FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({ project_id: "fixture-onemed" }),
  FIREBASE_API_KEY: "fixture-firebase-key",
  FIREBASE_STORAGE_BUCKET: "fixture-onemed.example",
  RATE_LIMIT_DISABLED: "false",
  CORS_ORIGINS: "https://onemed.example",
  PUBLIC_BASE_URL: "https://onemed.example",
  FUNCTIONS_BASE_URL: "",
  CLOUD_AI_SHARED_TOKEN: "",
  GEMINI_API_KEY: "fixture-gemini-key",
};

describe("hosted AI configuration", () => {
  it.each(["", "direct"])("boots the Vercel health route and uses direct Gemini with driver %j", (driver) => {
    const result = importConfig({ ...production, LLM_DRIVER: driver,
      // Stale cloud settings cannot block direct deployments or be forwarded.
      FUNCTIONS_BASE_URL: driver ? "not-a-url" : "" }, `
      import assert from "node:assert/strict";
      import request from "supertest";
      const { env } = await import("./src/config/env.js");
      const { default: handler } = await import("./api/index.js");
      const { generate } = await import("./src/services/llm.service.js");
      assert.equal(env.llmDriver, "direct");
      assert.equal(env.functionsBaseUrl, "");
      const health = await request(handler).get("/api/health").expect(200);
      assert.deepEqual(health.body, { status: "ok" });
      let calls = 0;
      globalThis.fetch = async (url, request) => {
        calls++;
        assert.equal(new URL(url).hostname, "generativelanguage.googleapis.com");
        assert.equal(request.headers["x-goog-api-key"], "fixture-gemini-key");
        assert.equal(request.headers.authorization, undefined);
        return Response.json({ candidates: [{ content: { parts: [{ text: "fixture" }] } }] });
      };
      assert.deepEqual(await generate({ system: "fixture", prompt: "fixture" }), { text: "fixture", mode: "gemini" });
      assert.equal(calls, 1);
    `);
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
  }, 15000);

  it("requires the direct Gemini key in production, not the cloud secret", () => {
    const result = importConfig({ ...production, GEMINI_API_KEY: "" });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("GEMINI_API_KEY");
    expect(result.stderr).not.toContain("CLOUD_AI_SHARED_TOKEN");
  });

  it("retains the managed URL and shared token guards when cloud is explicitly selected", () => {
    const cloud = { ...production, LLM_DRIVER: "cloud", GEMINI_API_KEY: "",
      FUNCTIONS_BASE_URL: "https://us-central1-fixture-onemed.cloudfunctions.net" };
    const missing = importConfig(cloud);
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain("CLOUD_AI_SHARED_TOKEN");
    expect(importConfig({ ...cloud, CLOUD_AI_SHARED_TOKEN: "x".repeat(32) }).status).toBe(0);
    const unsafe = importConfig({ ...cloud, FUNCTIONS_BASE_URL: "https://unrelated.example",
      CLOUD_AI_SHARED_TOKEN: "x".repeat(32) });
    expect(unsafe.status).toBe(1);
    expect(unsafe.stderr).toContain("managed Cloud Functions or Cloud Run HTTPS URL");
  });

  it("still blocks disabling MFA or rate limiting in a hosted build", () => {
    const noMfa = importConfig({ ...production, MFA_ENABLED: "false" });
    expect(noMfa.status).toBe(1);
    expect(noMfa.stderr).toContain("MFA_ENABLED=true");
    const noRateLimit = importConfig({ ...production, RATE_LIMIT_DISABLED: "true" });
    expect(noRateLimit.status).toBe(1);
    expect(noRateLimit.stderr).toContain("RATE_LIMIT_DISABLED must be false");
  });
});

describe("HTTP and startup configuration", () => {
  it("offers a cheap no-cache liveness route while preserving the old root contract", async () => {
    const health = await request(app).get("/api/health").expect(200);
    expect(health.body).toEqual({ status: "ok" });
    expect(health.headers["cache-control"]).toBe("no-store");
    expect(health.headers["x-content-type-options"]).toBe("nosniff");
    expect(health.headers["referrer-policy"]).toBe("no-referrer");
    const legacy = await request(app).get("/").expect(200);
    expect(legacy.body).toMatchObject({ status: "ok", persistence: "local", authProvider: "local" });
  });

  it("allows an explicit frontend origin and rejects an unconfigured origin consistently", async () => {
    const known = await request(app).get("/api/health").set("Origin", "http://localhost:5173").expect(200);
    expect(known.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
    const unwanted = await request(app).get("/api/health").set("Origin", "https://another.example").expect(403);
    expect(unwanted.headers["access-control-allow-origin"]).toBeUndefined();
    expect(unwanted.body).toEqual({
      message: "Origin is not allowed by CORS", requestId: unwanted.headers["x-request-id"],
    });
  });

  it.each([
    ["PORT", { PORT: "example-value" }],
    ["NODE_ENV", { NODE_ENV: "example-value" }],
    ["AUTH_COOKIE_SAMESITE", { AUTH_COOKIE_SAMESITE: "example-value" }],
    ["AUTH_COOKIE_SECURE", { AUTH_COOKIE_SECURE: "example-value" }],
    ["JSON_BODY_LIMIT", { JSON_BODY_LIMIT: "example-value" }],
    ["CORS_ORIGINS", { CORS_ORIGINS: "https://example-value.example/site" }],
    ["CORS_ORIGINS", { CORS_ORIGINS: "*" }],
    ["CORS_ORIGINS", { CORS_ORIGINS: "", NODE_ENV: "production", MFA_ENABLED: "true" }],
    ["FUNCTIONS_BASE_URL", { LLM_DRIVER: "cloud", FUNCTIONS_BASE_URL: "" }],
  ])("fails safely when %s is invalid or required but missing", (name, overrides) => {
    const result = importConfig(overrides);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(name);
    expect(result.stderr).not.toContain("example-value");
  });
});
