import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import request from "supertest";
import { describe, expect, it } from "vitest";
import app from "../../src/app.js";

function importConfig(overrides) {
  const code = 'try { await import("./src/config/env.js") } catch (error) { console.error(error.message); process.exitCode = 1; }';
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
    timeout: 6000,
  });
}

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
