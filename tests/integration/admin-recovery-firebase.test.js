import { afterEach, describe, expect, it, vi } from "vitest";
import { getStore } from "../../src/store/index.js";
import { PASSWORD_CHANGE_RECOVERY_REQUIRED } from "../../src/constants/auth.js";
import { api, bearer, credential, fixtureSession, login, nextCredential, receiptToken } from "../fixtures/plan08-admin.js";

// The production Firebase IdP adapter runs; only its SDK and HTTP boundaries are
// replaced. No Firebase project, storage credentials, real emails or outbound network.
const fake = vi.hoisted(() => {
  process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:1";
  process.env.FIREBASE_API_KEY = "synthetic-firebase-emulator-configuration";
  return { identities: new Map(), mode: "ok" };
});
vi.mock("../../src/config/firebase.js", () => ({
  getFirebaseApp: () => { throw Error("No external app in this test"); },
  getDb: () => { throw Error("No external database in this test"); },
  getStorageBucket: () => { throw Error("No external storage in this test"); },
  getAuth: () => ({
    updateUser: async (uid, patch) => {
      expect(Object.keys(patch)).toEqual(["password"]);
      const row = fake.identities.get(uid);
      if (!row || fake.mode === "not-written") throw Error("Synthetic provider unavailable");
      row.password = patch.password;
      if (fake.mode === "reply-lost") throw Error("Synthetic response lost");
      return { uid };
    },
    verifyIdToken: async token => {
      const row = fake.identities.get(token);
      if (!row) throw Error("Synthetic provider rejected this identity");
      return { uid: row.id, role: row.role, email: row.email };
    },
  }),
}));
vi.mock("../../src/auth/index.js", async () => {
  const { createFirebaseIdp } = await import("../../src/auth/firebase.idp.js");
  const idp = createFirebaseIdp();
  return { getIdp: () => idp };
});
afterEach(() => { fake.identities.clear(); fake.mode = "ok"; vi.unstubAllGlobals(); });

describe("Firebase recovery transport contract without a live Firebase project", () => {
  it("uses the exact authenticated Firebase UID, confirms a lost acknowledgement and keeps uncertain writes blocked", async () => {
    const store = getStore();
    const operator = { id: "fixture-recovery-fb-admin", email: "operator@fixture.example", role: "admin", status: "active" };
    const target = { id: "fixture-recovery-fb-patient", email: "owner@fixture.example", role: "patient", status: "active" };
    for (const user of [operator, target]) {
      fake.identities.set(user.id, { ...user, password: credential });
      await store.set("users", user.id, user);
    }
    const transport = vi.fn(async (url, options) => {
      const parsed = new URL(url);
      expect(parsed.origin).toBe("http://127.0.0.1:1"); // fetch is stubbed; no socket is opened
      expect(parsed.pathname).toBe("/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword");
      const body = JSON.parse(options.body);
      const row = [...fake.identities.values()].find(entry => entry.email === body.email && entry.password === body.password);
      return row ? Response.json({ idToken: row.id, expiresIn: "3600" }) :
        Response.json({ error: { message: "INVALID_LOGIN_CREDENTIALS" } }, { status: 400 });
    });
    vi.stubGlobal("fetch", transport);
    const admin = await fixtureSession(operator);
    const start = () => api.post("/api/admin/accounts/password-reset").set(bearer(admin))
      .send({ accountId: target.id, currentPassword: credential, reason: "forgotten" }).expect(201);
    const finish = (token, password) => api.post("/api/auth/complete-password-reset").send({ token, password });
    const before = await fixtureSession(target);
    fake.mode = "reply-lost";
    const receipt = receiptToken((await start()).body);
    await finish(receipt, nextCredential).expect(200);
    expect(fake.identities.get(operator.id).password).toBe(credential);
    await login(target).expect(401);
    await login(target, nextCredential).expect(200);
    await api.get("/api/users/me").set(bearer(before)).expect(401);
    fake.mode = "not-written";
    const uncertain = receiptToken((await start()).body);
    await finish(uncertain, "Unacknowledged fixture update").expect(503);
    expect((await store.get("users", target.id)).credentialUpdatePending).toBe(PASSWORD_CHANGE_RECOVERY_REQUIRED);
    await login(target, nextCredential).expect(403);
    await finish(uncertain, "Unacknowledged fixture update").expect(410);
    expect(transport.mock.calls.length).toBeGreaterThanOrEqual(7);
  });
});
