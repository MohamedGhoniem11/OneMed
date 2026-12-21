import { describe, expect, it, vi } from "vitest";
import { runLiveSmoke } from "../../scripts/live-smoke.mjs";

const settings = {
  GEMINI_API_KEY: "synthetic-test-fixture",
  FUNCTIONS_BASE_URL: "https://example-staging.cloudfunctions.net",
  CLOUD_AI_SHARED_TOKEN: "synthetic-function-auth-for-tests-only",
  FIREBASE_PROJECT_ID: "example-staging",
  LIVE_SMOKE_FIREBASE_PROJECT_ID: "example-staging",
  FIREBASE_SERVICE_ACCOUNT_JSON: "unread-by-this-fake",
  FIREBASE_STORAGE_BUCKET: "example-staging.firebasestorage.app",
};
const state = (reports, name) => reports.find((report) => report.name === name).state;

describe("opt-in external integration checks", () => {
  it("reports blank settings and never opens an external service by default", async () => {
    const fetcher = vi.fn();
    const openFirebase = vi.fn();
    const empty = await runLiveSmoke({ env: {}, fetcher, openFirebase });
    expect(empty.filter(({ state: result }) => result === "Missing")).toHaveLength(7);
    const configured = await runLiveSmoke({ env: settings, fetcher, openFirebase });
    expect(configured.every(({ state: result }) => result === "Disabled")).toBe(true);
    expect(fetcher).not.toHaveBeenCalled();
    expect(openFirebase).not.toHaveBeenCalled();
  });

  it("sends only fixed nonclinical probes, verifies response shapes and closes Firebase", async () => {
    const fetcher = vi.fn(async (destination) => {
      const body = destination.endsWith(":generateContent") ? { candidates: [{ content: { parts: [{ text: "OK" }] } }] }
        : destination.endsWith(":embedContent") ? { embedding: { values: [1] } } : { values: [1] };
      return { ok: true, json: async () => body };
    });
    const firebase = {
      readFirestore: vi.fn(),
      readAuth: vi.fn(),
      readBucket: vi.fn(),
      validateMessage: vi.fn(),
      close: vi.fn(),
    };
    const openFirebase = vi.fn(async () => firebase);
    const reports = await runLiveSmoke({ env: settings, live: true, fetcher, openFirebase });
    expect(reports.filter(({ state: result }) => result === "Working")).toHaveLength(7);
    expect(state(reports, "Firebase Phone Auth")).toBe("Disabled");
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(fetcher.mock.calls.every(([, options]) => options.redirect === "error")).toBe(true);
    expect(fetcher).toHaveBeenCalledWith("https://example-staging.cloudfunctions.net/embed", expect.objectContaining({
      body: JSON.stringify({ text: "OneMed staging connectivity check." }),
      headers: { "content-type": "application/json", authorization: "Bearer " + settings.CLOUD_AI_SHARED_TOKEN },
    }));
    expect(fetcher.mock.calls.some(([url]) => url.includes(settings.GEMINI_API_KEY))).toBe(false);
    expect(openFirebase).toHaveBeenCalledExactlyOnceWith(settings, "example-staging");
    expect(firebase.readFirestore).toHaveBeenCalledOnce();
    expect(firebase.readAuth).toHaveBeenCalledOnce();
    expect(firebase.readBucket).toHaveBeenCalledExactlyOnceWith(settings.FIREBASE_STORAGE_BUCKET);
    expect(firebase.validateMessage).toHaveBeenCalledOnce();
    expect(firebase.close).toHaveBeenCalledOnce();
  });

  it.each([
    "https://127.0.0.1",
    "https://metadata.google.internal",
    "https://192.168.1.1",
    "http://example-staging.cloudfunctions.net",
    "https://example-staging.cloudfunctions.net.evil.test",
    "https://credentials@example-staging.cloudfunctions.net",
    "https://example-staging.cloudfunctions.net?credential=synthetic-test-fixture",
  ])("never sends a request to an invalid Functions destination", async (base) => {
    const fetcher = vi.fn();
    const reports = await runLiveSmoke({ env: { FUNCTIONS_BASE_URL: base }, live: true, fetcher });
    expect(state(reports, "Cloud Functions")).toBe("Failing");
    expect(JSON.stringify(reports)).not.toContain(base);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("keeps one failed provider separate and does not leak exceptions, responses or model input", async () => {
    const fetcher = vi.fn(async (url) => {
      if (url.endsWith(":generateContent")) throw new Error("provider failure with synthetic-test-fixture");
      return { ok: true, json: async () => ({ embedding: { values: [1] } }) };
    });
    const reports = await runLiveSmoke({
      env: { GEMINI_API_KEY: "synthetic-test-fixture" }, live: true, fetcher,
    });
    expect(state(reports, "Gemini generation")).toBe("Failing");
    expect(state(reports, "Gemini embeddings")).toBe("Working");
    expect(JSON.stringify(reports)).not.toMatch(/provider failure|synthetic-test-fixture/);
  });

  it("blocks Firebase when the project is unconfirmed, mismatched or configured for emulators", async () => {
    const openFirebase = vi.fn();
    for (const [overrides, expected] of [
      [{ LIVE_SMOKE_FIREBASE_PROJECT_ID: "" }, "Disabled"],
      [{ LIVE_SMOKE_FIREBASE_PROJECT_ID: "different-staging" }, "Failing"],
      [{ FIRESTORE_EMULATOR_HOST: "localhost:8080" }, "Disabled"],
    ]) {
      const reports = await runLiveSmoke({
        env: {
          FIREBASE_PROJECT_ID: settings.FIREBASE_PROJECT_ID,
          LIVE_SMOKE_FIREBASE_PROJECT_ID: settings.LIVE_SMOKE_FIREBASE_PROJECT_ID,
          FIREBASE_SERVICE_ACCOUNT_JSON: settings.FIREBASE_SERVICE_ACCOUNT_JSON,
          ...overrides,
        },
        live: true, openFirebase,
      });
      expect(state(reports, "Firestore")).toBe(expected);
    }
    expect(openFirebase).not.toHaveBeenCalled();
  });
});
