// Pure wiring tests only. No real Firebase project, credentials or network.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const config = vi.hoisted(() => ({}));
const firebase = vi.hoisted(() => ({ projectId:"", getApp:vi.fn() }));
vi.mock("../../src/config/env.js", () => ({ env: config }));
vi.mock("../../src/config/firebase.js", () => ({ getFirebaseApp:firebase.getApp }));
import { approvedResponderProject, requireResponderGeminiAccess } from "../../src/services/emergency-gemini.js";

const project = "onemed-8fdcc";
beforeEach(() => {
  Object.assign(config, {
    nodeEnv:"development", host:"localhost", persistence:"firestore",
    authProvider:"firebase", firebaseProjectId:project, isTest:false,
  });
  firebase.projectId=project;
  firebase.getApp.mockReturnValue({options:{projectId:project}});
  vi.stubEnv("GEMINI_API_KEY","synthetic-no-network-key");
});
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

describe("owner-authorized fictional Firebase responder boundary", () => {
  it("is available under ordinary local configuration without any demo settings", () => {
    expect(approvedResponderProject()).toBe(true);
    expect(() => requireResponderGeminiAccess("fixture-not-registered")).not.toThrow();
  });
  it.each(["VERCEL","K_SERVICE","AWS_LAMBDA_FUNCTION_NAME","FUNCTION_TARGET","GAE_ENV"])(
    "is available in normal hosted production under %s", key => {
      config.nodeEnv="production"; config.host="0.0.0.0"; vi.stubEnv(key,"test-managed-host");
      expect(approvedResponderProject()).toBe(true);
    });
  it.each([
    ["nodeEnv","test"], ["persistence","local"], ["authProvider","local"],
    ["firebaseProjectId","unknown-project"], ["firebaseProjectId",""]
  ])("does not enable Gemini for %s=%s", (key,value) => {
    config[key]=value; expect(approvedResponderProject()).toBe(false);
    expect(() => requireResponderGeminiAccess("fixture-not-registered")).toThrow(/unavailable for this Firebase project/);
  });
  it("does not trust a different initialized Firebase app", () => {
    firebase.getApp.mockReturnValue({options:{projectId:"other-project"}});
    expect(approvedResponderProject()).toBe(false);
  });
  it("fails closed if Firebase app initialization is unavailable", () => {
    firebase.getApp.mockImplementation(() => {throw Error("synthetic Firebase initialization error");});
    expect(approvedResponderProject()).toBe(false);
  });
  it("requires the ordinary server-side Gemini key", () => {
    vi.stubEnv("GEMINI_API_KEY","");
    expect(() => requireResponderGeminiAccess("fixture-not-registered")).toThrow(/unavailable/);
  });
});
