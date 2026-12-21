import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../../scripts/live-ai-test.mjs", import.meta.url));

function invoke(args) {
  const env = { ...process.env };
  delete env.ONEMED_LIVE_AI_DOCTOR_SESSION;
  delete env.ONEMED_LIVE_AI_PATIENT_SESSION;
  delete env.ONEMED_LIVE_AI_EMERGENCY_CAPABILITY;
  return spawnSync(process.execPath, [script, ...args], { env, encoding: "utf8", timeout: 10_000 });
}

describe("synthetic staging AI smoke guard", () => {
  it("lists fixed bilingual cases without running any of them", () => {
    const run = invoke(["--list"]);
    expect(run.status).toBe(0);
    const cases = run.stdout.trim().split(/\r?\n/).map(JSON.parse);
    expect(cases).toHaveLength(20);
    expect(new Set(cases.map(sample => sample.id)).size).toBe(20);
    for (const language of ["en", "ar"]) {
      const localized = cases.filter(sample => sample.language === language);
      expect(localized).toHaveLength(10);
      expect(localized.find(sample => sample.portal === "patient-role")?.status).toBe(403);
      expect(localized.filter(sample => sample.portal === "public").map(sample => sample.topic)).toEqual([
        "first_aid", "out_of_scope", "unclear", "emergency",
      ]);
    }
    expect(cases.every(sample => sample.result === "Not run")).toBe(true);
  });

  it("refuses live execution with no reviewed staging configuration", () => {
    const run = invoke(["--run-approved-staging"]);
    expect(run.status).toBe(2);
    expect(run.stderr).toContain("no owner-approved synthetic staging origin is configured");
    expect(run.stdout).toBe("");
  });

  it("does not accept an arbitrary run target from the command line", () => {
    const run = invoke(["--run-approved-staging", "unapproved"]);
    expect(run.status).toBe(2);
    expect(run.stderr).toContain("Usage:");
    expect(run.stdout).toBe("");
  });
});
