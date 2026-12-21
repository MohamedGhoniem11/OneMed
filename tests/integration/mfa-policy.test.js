import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { generate, generateSecret } from "otplib";
import app from "../../src/app.js";
import { getIdp } from "../../src/auth/index.js";
import { getStore } from "../../src/store/index.js";

vi.hoisted(() => { process.env.MFA_ENABLED = "true"; });

const api = request(app);
const store = getStore();
const pass = "Fixture-long-password-123";
const base = "/api/auth";
const routes = "/authenticator";
const bearer = response => ({ Authorization: "Bearer " + response.body.accessToken });
async function create(role, label, extra = {}) {
  const email = label + "@example.invalid";
  const { uid } = await getIdp().createUser({ email, password: pass, displayName: "Synthetic User" });
  await store.set("users", uid, { name: "Synthetic User", email, role, status: "active", ...extra });
  return { email, uid };
}
const signIn = (email) => api.post(base + "/login").send({ email, password: pass }).expect(200);
const view = response => api.get(base + routes).set(bearer(response)).expect(200);
const change = (response, body) => api.post(base + routes).set(bearer(response)).send({ currentPassword: pass, ...body });
const verify = (mfaToken, code) => api.post(base + "/mfa/verify").send({ mfaToken, code });

describe("OneMed authenticator policy and opt-in", () => {
  it("protects unaffected accounts, applies admin OFF, prevents stale proofs on re-enable, and allows fresh enrollment", async () => {
    const admin = await create("admin", "mfa-admin", { mfaEnabled: true });
    const secret = generateSecret();
    await store.set("userMfa", admin.uid, { userId: admin.uid, secret, enabled: true });
    const demo = await create("doctor", "mfa-demo", { legacyMfaOptOut: true, mfaEnabled: true });
    await store.set("userMfa", demo.uid, { userId: demo.uid, secret: generateSecret(), enabled: true });
    const formerStaff = await create("doctor", "mfa-migrated", { mfaEnabled: true, staffPasskeyCount: 1 });
    const { body: demoLogin } = await signIn(demo.email);
    expect(demoLogin).toHaveProperty("accessToken");
    const demoSession = { body: demoLogin };
    expect((await view(demoSession)).body).toMatchObject({ mode: "legacy", enrolled: false, canEnroll: true, recommendPin: true });
    await change(demoSession, { enabled: false, revision: null }).expect(403);
    const challenge = await signIn(admin.email);
    const staleChallenge = await signIn(admin.email);
    expect(challenge.body).toHaveProperty("mfaToken");
    const good = await generate({ secret });
    const adminSession = await verify(challenge.body.mfaToken, good).expect(200);
    await verify(challenge.body.mfaToken, good).expect(401);
    await change(adminSession, { enabled: false, revision: null, currentPassword: "wrong" }).expect(403);
    const { body: off } = await change(adminSession, { enabled: false, revision: null }).expect(200);
    expect(off.mode).toBe("disabled");
    await api.get(base + routes).set(bearer(adminSession)).expect(401);
    await verify(staleChallenge.body.mfaToken, good).expect(401);
    const offSession = await signIn(admin.email);
    expect(offSession.body).toHaveProperty("accessToken");
    expect((await view(offSession)).body).toMatchObject({ enrolled: false, recommendPin: true });
    const mutedPasskey = await signIn(formerStaff.email);
    expect(mutedPasskey.body).toHaveProperty("accessToken");
    expect((await view(mutedPasskey)).body.passkeyEnabled).toBe(false);
    const newPin = "246813";
    await api.post(base + "/pin").set(bearer(demoSession)).send({ action: "enable", currentPassword: pass, pin: newPin }).expect(200);
    const pendingPin = await signIn(demo.email);
    expect(pendingPin.body).toHaveProperty("pinToken");
    const pinSession = await api.post(base + "/pin/verify").send({ pinToken: pendingPin.body.pinToken, pin: newPin }).expect(200);
    expect(pinSession.body).toHaveProperty("accessToken");
    const { body: on } = await change(offSession, { enabled: true, revision: off.revision }).expect(200);
    expect(on).toMatchObject({ mode: "optional" });
    expect(on.revision).not.toBe(off.revision);
    await change(offSession, { enabled: false, revision: off.revision }).expect(409);
    await verify(staleChallenge.body.mfaToken, good).expect(401);
    const optional = await signIn(admin.email);
    expect(optional.body).toHaveProperty("accessToken");
    expect((await view(optional)).body).toMatchObject({ enrolled: false, canEnroll: true });
    const optionalPasskey = await signIn(formerStaff.email);
    expect(optionalPasskey.body).toHaveProperty("accessToken");
    expect((await view(optionalPasskey)).body.passkeyEnabled).toBe(false);
    const { body: setup } = await api.post(base + routes + "/setup").set(bearer(optional)).send({ currentPassword: pass }).expect(200);
    const otherSession = await signIn(admin.email);
    const newCode = await generate({ secret: setup.secret });
    await api.post(base + routes + "/enable").set(bearer(otherSession)).send({ code: newCode }).expect(401);
    await api.post(base + routes + "/enable").set(bearer(optional)).send({ code: newCode }).expect(200);
    const fresh = await signIn(admin.email);
    expect(fresh.body).not.toHaveProperty("accessToken");
    expect(fresh.body).toHaveProperty("mfaToken");
    const verified = await verify(fresh.body.mfaToken, newCode).expect(200);
    expect((await view(verified)).body).toMatchObject({ enrolled: true, recommendPin: false });
    const after = await signIn(demo.email);
    expect(after.body).toHaveProperty("pinToken");
    const pinOnly = await api.post(base + "/pin/verify").send({ pinToken: after.body.pinToken, pin: newPin }).expect(200);
    const pending = await api.post(base + routes + "/setup").set(bearer(pinOnly)).send({ currentPassword: pass }).expect(200);
    const race = await Promise.all([change(verified, { enabled: false, revision: on.revision }),
      change(verified, { enabled: false, revision: on.revision })]);
    expect(race.filter(response => response.status === 200)).toHaveLength(1);
    expect(race.filter(response => [401, 409].includes(response.status))).toHaveLength(1);
    await api.post(base + routes + "/enable").set(bearer(pinOnly))
      .send({ code: await generate({ secret: pending.body.secret }) }).expect(401);
    const event = (await store.query("accessLog", { where: [{ field: "action", op: "==",
      value: "authenticator_policy_changed" }] })).items;
    expect(event.map(row => row.metadata.mfa).sort()).toEqual([false, false, true]);
  });
});
