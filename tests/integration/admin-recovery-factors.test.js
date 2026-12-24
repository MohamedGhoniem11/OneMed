import { describe, expect, it, vi } from "vitest";
import { generate, generateSecret } from "otplib";
import { getStore } from "../../src/store/index.js";
import { api, bearer, credential, fixtureAccount, fixtureSession, login, receiptToken } from "../fixtures/plan08-admin.js";

vi.hoisted(() => { process.env.MFA_ENABLED = "true"; });
const store = getStore(), pin = "176409";

describe("PIN recovery does not bypass a separate staff authenticator or passkey", () => {
  it.each(["totp", "passkey"])("requires the enrolled %s at the next sign-in and rejects old challenges", async mode => {
    const owner = await fixtureAccount("staff-pin-recovery-" + mode, "doctor", { withPassword: true, mfaEnabled: true });
    const operator = await fixtureAccount("issuer-pin-recovery-" + mode, "admin", { withPassword: true });
    const admin = await fixtureSession(operator), live = await fixtureSession(owner);
    const secret = generateSecret();
    await store.set("userMfa", owner.id, { enabled: true, secret });
    await api.post("/api/auth/pin").set(bearer(live)).send({ action: "enable", currentPassword: credential, pin }).expect(200);
    const key = { id: Buffer.from("synthetic-recovery-key").toString("base64url"), counter: 0, transports: ["internal"] };
    if (mode === "passkey") {
      await store.set("authStaffPasskeys", owner.id, { entries: [key] });
      await store.update("users", owner.id, { staffPasskeyCount: 1 });
    }
    const pre = (await login(owner).expect(200)).body;
    expect(pre.pinRequired).toBe(true);
    const prior = await api.post("/api/auth/pin/verify").send({ pinToken: pre.pinToken, pin }).expect(200);
    const factorBefore = await store.get("userMfa", owner.id);
    const keyBefore = await store.get("authStaffPasskeys", owner.id);
    const { body: receipt } = await api.post("/api/admin/accounts/pin-reset").set(bearer(admin))
      .send({ accountId: owner.id, currentPassword: credential, reason: "owner_request" }).expect(201);
    await api.post("/api/auth/complete-pin-reset").send({ token: receiptToken(receipt), currentPassword: credential }).expect(200);
    expect(await store.get("userMfa", owner.id)).toEqual(factorBefore);
    expect(await store.get("authStaffPasskeys", owner.id)).toEqual(keyBefore);
    const after = (await login(owner).expect(200)).body;
    expect(after.pinRequired).not.toBe(true);
    expect(after.accessToken).toBeUndefined();
    if (mode === "passkey") {
      expect(after.passkeyRequired).toBe(true);
      expect(after.passkeyOptions.allowCredentials).toContainEqual(expect.objectContaining({ id: key.id }));
    } else {
      expect(after.mfaRequired).toBe(true);
      await api.post("/api/auth/mfa/verify").send({ mfaToken: prior.body.mfaToken, code: await generate({ secret }) }).expect(401);
      const ok = await api.post("/api/auth/mfa/verify").send({ mfaToken: after.mfaToken, code: await generate({ secret }) }).expect(200);
      expect(typeof ok.body.accessToken).toBe("string");
    }
  });
});
