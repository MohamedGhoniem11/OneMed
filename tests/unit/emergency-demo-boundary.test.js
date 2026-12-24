// Pure wiring tests only. No real Firebase project, credentials or network.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const config = vi.hoisted(() => ({}));
vi.mock("../../src/config/env.js", () => ({ env: config }));
import { approvedMainDemo } from "../../src/services/emergency-gemini.js";

const project = "invented-demo-project";
const hosts = ["K_SERVICE","VERCEL","AWS_LAMBDA_FUNCTION_NAME","FUNCTION_TARGET","GAE_ENV"];
beforeEach(() => {
  Object.assign(config, {
    nodeEnv:"development", host:"localhost", persistence:"firestore",
    authProvider:"firebase", firebaseProjectId:project,
  });
  vi.stubEnv("EMERGENCY_AI_SYNTHETIC_DEMO", "1");
  vi.stubEnv("EMERGENCY_AI_SYNTHETIC_FIREBASE_PROJECT", project);
  for (const key of hosts) vi.stubEnv(key, "");
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("approved main-build synthetic demo boundary", () => {
  it("is available to the named local synthetic development project", () => {
    expect(approvedMainDemo()).toBe(true);
  });
  it.each([
    ["explicit demo opt-in unset", "EMERGENCY_AI_SYNTHETIC_DEMO", ""],
    ["explicit project unset", "EMERGENCY_AI_SYNTHETIC_FIREBASE_PROJECT", ""],
    ["different assigned project", "EMERGENCY_AI_SYNTHETIC_FIREBASE_PROJECT", "other-project"]
  ])("does not enable Gemini: %s", (_label,key,value) => {
    vi.stubEnv(key,value); expect(approvedMainDemo()).toBe(false);
  });
  it.each([
    ["nodeEnv","production"], ["nodeEnv","test"], ["host","0.0.0.0"],
    ["persistence","local"], ["authProvider","local"]
  ])("does not enable the main demo for %s=%s", (key,value) => {
    config[key]=value; expect(approvedMainDemo()).toBe(false);
  });
  it.each(hosts)("does not enable the main demo on managed host %s", key => {
    vi.stubEnv(key, "test-host-marker"); expect(approvedMainDemo()).toBe(false);
  });
});
