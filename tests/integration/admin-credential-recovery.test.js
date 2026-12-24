import { createHash } from "node:crypto";
import { describe, it, expect, vi } from "vitest";
import { getIdp } from "../../src/auth/index.js";
import { PASSWORD_CHANGE_RECOVERY_REQUIRED } from "../../src/constants/auth.js";
import { ROLES } from "../../src/constants/roles.js";
import { getStore } from "../../src/store/index.js";
import { api, assertNoStore, bearer, credential, fixtureAccount, fixtureHospital,
  login, nextCredential, receiptToken } from "../fixtures/plan08-admin.js";

const store = getStore(), idp = getIdp();
const lostPin = "083791";
const replacementPin = "438219";
let created = 0;
async function make(role) {
  const id = "credential-recovery-" + role + "-" + (++created), org = id + "-org";
  const fields = { withPassword: true };
  if (role === "hospital_admin") {
    await fixtureHospital(org, "Synthetic recovery facility");
    Object.assign(fields, { institutionId: org, organizationAdmin: true });
  }
  if (role === "lab_staff") {
    await store.set("institutions", org, { organizationType: "lab", type: "laboratory", organizationStatus: "active", active: true });
    fields.institutionId = org;
  }
  if (role === "pharmacy") {
    await store.set("pharmacies", org, { organizationType: "pharmacy", institutionId: org, status: "approved", active: true });
    fields.institutionId = org;
  }
  return fixtureAccount(id, role, fields);
}
async function as(user) {
  const response = await login(user).expect(200);
  return response.body.accessToken;
}
const issue = (session, target, kind = "password", extra = {}) => api.post("/api/admin/accounts/" + kind + "-reset")
  .set(bearer(session)).send({ accountId: target.id, currentPassword: credential, reason: "forgotten", ...extra });
const redeem = (token, kind = "password", secret = nextCredential) => api.post("/api/auth/complete-" + kind + "-reset")
  .send({ token, ...(kind === "password" ? { password: secret } : { currentPassword: secret }) });
const verify = (challenge, value = lostPin) => api.post("/api/auth/pin/verify").send({ pinToken: challenge, pin: value });
const profile = session => api.get("/api/users/me").set(bearer(session));
const refresh = response => api.post("/api/auth/refresh").set("Cookie",
  response.headers["set-cookie"].find(cookie => cookie.startsWith("onemed_rt=")).split(";")[0]);
const enroll = (session, currentPassword = credential, pin = lostPin) => api.post("/api/auth/pin")
  .set(bearer(session)).send({ action: "enable", pin, currentPassword });
const docKey = token => createHash("sha256").update(token).digest("hex");
const receipt = async (admin, target, kind = "password") => {
  const response = await issue(admin, target, kind).expect(201);
  assertNoStore(response);
  expect(response.body.delivery).toBe("manual");
  expect(Object.keys(response.body).sort()).toEqual(["acceptPath", "delivery", "expiresAt"]);
  expect(response.body.acceptPath.startsWith("/reset-" + kind + "#token=")).toBe(true);
  const remaining = new Date(response.body.expiresAt).getTime() - Date.now();
  expect(remaining).toBeGreaterThan(0);
  expect(remaining).toBeLessThanOrEqual(30 * 60_000);
  return receiptToken(response.body);
};

describe("platform-admin-assisted account recovery", () => {
  it.each(ROLES)("recovers an active %s with no automatic login or change to another account or independent factors", async role => {
    const operator = await make("admin"), admin = await as(operator), owner = await make(role);
    const initial = await as(owner);
    await enroll(initial).expect(200);
    const pinStart = await login(owner).expect(200);
    const ownerSession = await verify(pinStart.body.pinToken).expect(200);
    const pending = (await login(owner).expect(200)).body.pinToken;
    const freshPwd = await receipt(admin, owner);
    await profile(ownerSession.body.accessToken).expect(200);
    const pinVerifier = await store.get("authLoginPins", owner.id);
    const completed = await redeem(freshPwd).expect(200);
    assertNoStore(completed);
    expect(completed.body).toEqual({ reset: true, next: "login" });
    expect(completed.headers["set-cookie"]).toBeUndefined();
    await redeem(freshPwd).expect(410);
    await refresh(ownerSession).expect(401);
    await profile(ownerSession.body.accessToken).expect(401);
    await login(owner).expect(401);
    await verify(pending).expect(401);
    expect(await store.get("authLoginPins", owner.id)).toEqual(pinVerifier);
    const pinAgain = (await login(owner, nextCredential).expect(200)).body;
    expect(pinAgain.pinRequired).toBe(true);
    const verified = await verify(pinAgain.pinToken).expect(200);
    const authenticated = verified.body.accessToken;
    const frozen = (await login(owner, nextCredential).expect(200)).body.pinToken;
    const lost = await receipt(admin, owner, "pin");
    await redeem(lost, "pin", "Not the owner password").expect(403);
    await profile(authenticated).expect(200);
    const racing = await Promise.all([redeem(lost, "pin", nextCredential), redeem(lost, "pin", nextCredential)]);
    expect(racing.map(result => result.status).sort()).toEqual([200, 410]);
    const removed = racing.find(result => result.status === 200);
    expect(removed.body).toEqual({ reset: true, next: "login" });
    expect(removed.headers["set-cookie"]).toBeUndefined();
    await redeem(lost, "pin", nextCredential).expect(410);
    expect(await store.get("authLoginPins", owner.id)).toMatchObject({ hash: null, salt: null, nonce: null });
    await refresh(verified).expect(401);
    await profile(authenticated).expect(401);
    await verify(frozen).expect(401);
    const after = (await login(owner, nextCredential).expect(200)).body;
    expect(after.user).toMatchObject({ id: owner.id, role, status: "active" });
    await enroll(after.accessToken, nextCredential, replacementPin).expect(200);
    await verify((await login(owner, nextCredential).expect(200)).body.pinToken, replacementPin).expect(200);
    await profile(admin).expect(200);
  });

  it("permits a central admin only, never self, and never accepts query credentials, extra fields, free text, or inactive targets", async () => {
    const operator = await make("admin"), admin = await as(operator), owner = await make("patient");
    for (const role of ROLES.filter(role => role !== "admin")) await issue(await as(await make(role)), owner).expect(403);
    await api.post("/api/admin/accounts/password-reset").send({}).expect(401);
    await issue(admin, operator).expect(400);
    await issue(admin, owner, "password", { reason: "a private note" }).expect(400);
    await issue(admin, owner, "password", { password: credential }).expect(400);
    await issue(admin, owner).query({ q: "opaque" }).expect(400);
    await issue(admin, owner, "password", { currentPassword: "" }).expect(400);
    await issue(admin, owner, "pin").expect(409);
    const one = await receipt(admin, owner);
    await redeem(one).query({ accountId: owner.id }).expect(400);
    await api.post("/api/auth/complete-password-reset").send({ token: one, password: nextCredential, accountId: operator.id }).expect(400);
    await redeem(one, "password", " " + nextCredential).expect(400);
    await redeem(one, "pin", credential).expect(410);
    await store.update("users", owner.id, { status: "inactive" });
    await issue(admin, owner).expect(409);
    await redeem(one).expect(410);
    await profile(admin).expect(200);
  });

  it("expires and supersedes either kind of link; disabling the issuer or changing the target affiliation invalidates a receipt", async () => {
    const operator = await make("admin"), admin = await as(operator), owner = await make("patient");
    await enroll(await as(owner)).expect(200);
    const first = await receipt(admin, owner);
    const second = await receipt(admin, owner, "pin");
    await redeem(first).expect(410);
    const stored = await store.get("accountPasswordResets", docKey(second));
    expect(stored).toMatchObject({ kind: "pin", reason: "forgotten", state: "pending" });
    expect(JSON.stringify(stored)).not.toContain(second);
    await store.update("accountPasswordResets", docKey(second), { expiresAt: new Date(Date.now() - 5000) });
    await redeem(second, "pin", credential).expect(410);
    const third = await receipt(admin, owner);
    await store.update("users", owner.id, { affiliationChangedAt: new Date() });
    await redeem(third).expect(410);
    const fourth = await receipt(admin, owner);
    await store.update("users", operator.id, { status: "inactive" });
    await redeem(fourth).expect(410);
  });

  it("limits operator reauthentication across sessions and PIN owner proof even when a new receipt is issued", async () => {
    const operator = await make("admin"), admin = await as(operator), phone = await as(operator), owner = await make("patient");
    await enroll(await as(owner)).expect(200);
    const pin = await receipt(admin, owner, "pin");
    for (let i = 0; i < 5; i++) await redeem(pin, "pin", "Incorrect synthetic").expect(403);
    await redeem(pin, "pin", credential).expect(429);
    const other = await receipt(admin, owner, "pin");
    await redeem(other, "pin", credential).expect(429);
    for (let i = 0; i < 5; i++) await issue(i % 2 ? admin : phone, owner, "password", { currentPassword: "Incorrect synthetic" }).expect(403);
    await issue(admin, owner).expect(429);
    expect((await login(owner).expect(200)).body.pinRequired).toBe(true);
  });

  it("never creates a reset with reauthentication from a session revoked while the provider was verifying it", async () => {
    const operator = await make("admin"), owner = await make("patient");
    const session = await login(operator).expect(200), live = session.body.accessToken;
    const cookie = session.headers["set-cookie"][0].split(";")[0];
    const original = idp.signInWithPassword.bind(idp);
    vi.spyOn(idp, "signInWithPassword").mockImplementationOnce(async (...args) => {
      const result = await original(...args);
      await api.post("/api/auth/logout").set("Cookie", cookie).expect(200);
      return result;
    });
    await issue(live, owner).expect(401);
    expect((await store.get("users", owner.id)).passwordResetId).toBeUndefined();
  });

  it("serializes two redemptions and reciprocal privileged resets, even if the provider outcome is uncertain", async () => {
    const a = await make("admin"), b = await make("admin"), A = await as(a), B = await as(b);
    const toB = await receipt(A, b), toA = await receipt(B, a);
    const completed = await Promise.all([redeem(toB), redeem(toB)]);
    expect(completed.map(r => r.status).sort()).toEqual([200, 410]);
    await redeem(toA).expect(410);
    await profile(A).expect(200);
    await profile(B).expect(401);
    const toB2 = await receipt(A, b);
    vi.spyOn(idp, "updateUser").mockRejectedValueOnce(new Error("Synthetic provider write status unknown"));
    // A different chosen value ensures provider verification cannot confirm it.
    await redeem(toB2, "password", "Different synthetic replacement").expect(503);
    expect((await store.get("users", b.id)).credentialUpdatePending).toBe(PASSWORD_CHANGE_RECOVERY_REQUIRED);
    await login(b, nextCredential).expect(403);
    await profile(A).expect(200);
    await redeem(toB2).expect(410);
    const resumed = await receipt(A, b);
    await redeem(resumed, "password", "Verified synthetic replacement").expect(200);
    await login(b, "Verified synthetic replacement").expect(200);
  });

  it("does not disclose receipts/passwords/PIN values or provider exception text in audit, account lists or errors", async () => {
    const operator = await make("admin"), admin = await as(operator), owner = await make("patient");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(idp, "signInWithPassword").mockRejectedValueOnce(new Error("Synthetic unknown provider error with " + credential));
    const error = await issue(admin, owner).expect(503);
    const one = await receipt(admin, owner);
    const before = await api.post("/api/admin/accounts/search").set(bearer(admin)).send({ q: owner.email }).expect(200);
    await redeem(one).expect(200);
    const audits = (await store.query("accessLog", { limit: 500 })).items;
    expect(audits.some(row => row.action === "password_reset_issued" && row.metadata?.reason === "forgotten")).toBe(true);
    const notices = (await store.query("notifications", { where: [{ field: "userId", op: "==", value: owner.id }] })).items;
    expect(notices.map(note => note.body)).toEqual(expect.arrayContaining([
      expect.stringContaining("A password reset link was issued"), expect.stringContaining("Your account password was reset"),
    ]));
    const evidence = JSON.stringify([error.body, log.mock.calls, before.body, audits, notices]);
    for (const value of [one, credential, nextCredential, lostPin, "Synthetic unknown provider error", "passwordResetId", "credentialEpoch"]) {
      expect(evidence).not.toContain(value);
    }
  });

  it("fails closed for missing or pre-reauthentication receipts and never changes the target's passkey enrollment", async () => {
    const operator = await make("admin"), admin = await as(operator), owner = await make("admin");
    await redeem("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA").expect(410);
    await enroll(await as(owner)).expect(200);
    const marker = { entries: [{ id: "synthetic-enrolled-key", counter: 8 }] };
    await store.set("authStaffPasskeys", owner.id, marker);
    await store.update("users", owner.id, { staffPasskeyCount: 1 });
    const old = await receipt(admin, owner);
    await store.update("accountPasswordResets", docKey(old), { version: 1 });
    await redeem(old).expect(410);
    const pin = await receipt(admin, owner, "pin");
    await redeem(pin, "pin", credential).expect(200);
    expect(await store.get("authStaffPasskeys", owner.id)).toMatchObject(marker);
    expect(await store.get("users", owner.id)).toMatchObject({ staffPasskeyCount: 1, loginPinEnabled: false });
  });
});
