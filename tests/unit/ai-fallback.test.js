import { beforeAll, describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.GEMINI_API_KEY = "test-only-key"; });

vi.mock("../../src/services/llm.service.js", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, generate: vi.fn(), embed: vi.fn() };
});

import { doctorChat } from "../../src/services/doctor-chat.service.js";
import { clinicalSummary } from "../../src/services/clinical.service.js";
import { generate, embed } from "../../src/services/llm.service.js";
import { getStore } from "../../src/store/index.js";

const P = "fallback_patient";
const D = "fallback_doctor";
const req = () => ({ user: { uid: D, role: "doctor" }, ip: "127.0.0.1", get: () => "" });

beforeAll(async () => {
  const store = getStore();
  await store.set("users", P, { role: "patient", email: "patient@example.com", status: "active" });
  await store.set("users", D, { role: "doctor", email: "doctor@example.com", status: "active" });
  await store.set("doctors", D, { verified: true });
  await store.set("patients", P, {
    name: "Synthetic Patient", activeMedications: ["Unconfirmed medicine"],
    allergies: ["Synthetic Allergy"], privateNote: "Not eligible for export",
  });
  await store.set("consents", "fallback-consent", {
    patientId: P, granteeId: D, granteeType: "doctor", status: "active",
    scope: ["records"], grantedAt: new Date(), expiresAt: new Date(Date.now() + 60_000),
  });
  await store.set("records", "fallback_rec", {
    patientId: P, type: "lab", title: "Internal HbA1c panel",
    data: { values: [{ name: "HbA1c", value: 7.1, unit: "%" }] },
    status: "normal", lifecycle: "accessible", reviewed: true, observedAt: "2026-03-01", createdAt: new Date(),
  });
  await store.set("records", "fallback_private_record", {
    patientId: P, type: "lab", data: { hba1c: 88 }, status: "needs_review", lifecycle: "manual_review",
    reviewed: false, observedAt: "2026-04-01",
  });
});

describe("Clinical AI failure and provenance", () => {
  it("labels provider failure as fallback with localized retry and unchanged recorded values", async () => {
    vi.mocked(generate).mockRejectedValueOnce(new Error("Synthetic provider unavailable"));
    const res = await doctorChat(req(), P, "HbA1c trend", "ar");
    expect(res).toMatchObject({ mode: "fallback", retryable: true, dateRange: { from: "2026-03-01", to: "2026-03-01" } });
    expect(res.error).toContain("تعذّر الاتصال");
    expect(res.text).toContain("HbA1c: 7.1 %");
    expect(res.text).not.toContain("88");
    expect(res.disclaimer).toContain("الطبيب المعالج");
  });

  it("sends only generic evidence keys and renders the original exact facts and sources", async () => {
    vi.mocked(generate).mockResolvedValueOnce({ mode: "gemini", text: '["e2","e1"]' });
    const res = await clinicalSummary(req(), P);
    expect(res).toMatchObject({ mode: "gemini", dateRange: { from: "2026-03-01", to: "2026-03-01" } });
    expect(res.text).toContain("Synthetic Allergy");
    expect(res.text).not.toContain("Unconfirmed medicine");
    expect(res.evidence[0]).toMatchObject({ type: "measurement", label: "HbA1c", value: 7.1, unit: "%" });
    const args = vi.mocked(generate).mock.calls.at(-1)[0];
    expect(JSON.parse(args.prompt)).toEqual({
      catalog: [{ key: "e1", kind: "allergy" }, { key: "e2", kind: "measurement" }],
    });
    expect(JSON.stringify(args)).not.toContain("Synthetic Patient");
    expect(JSON.stringify(args)).not.toContain("7.1");
    expect(JSON.stringify(args)).not.toContain("2026-03-01");
    expect(vi.mocked(embed)).not.toHaveBeenCalled();
  });

  it("returns a visible fallback when the model returns no selection", async () => {
    vi.mocked(generate).mockResolvedValueOnce({ mode: "gemini", text: "" });
    const res = await clinicalSummary(req(), P);
    expect(res.mode).toBe("fallback");
    expect(res.retryable).toBe(true);
    expect(res.text).toContain("HbA1c: 7.1");
  });

  it("does not load chart data or call the provider after treatment consent has expired", async () => {
    const store = getStore();
    await store.update("consents", "fallback-consent", { expiresAt: new Date(Date.now() - 10_000) });
    vi.mocked(generate).mockClear();
    const get = vi.spyOn(store, "get");
    try {
      await expect(clinicalSummary(req(), P)).rejects.toMatchObject({ status: 403 });
      expect(get.mock.calls.some(([collection]) => collection === "patients")).toBe(false);
      expect(generate).not.toHaveBeenCalled();
    } finally {
      get.mockRestore();
    }
  });
});
