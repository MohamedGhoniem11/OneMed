import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { generate, generateSecret } from "otplib";
import app from "../../src/app.js";
import { getIdp } from "../../src/auth/index.js";
import { PASSWORD_CHANGE_RECOVERY_REQUIRED, requiresMfa } from "../../src/constants/auth.js";
import { ROLES } from "../../src/constants/roles.js";
import { getStore } from "../../src/store/index.js";

vi.hoisted(() => { process.env.MFA_ENABLED = "true"; });

const api = request(app);
const store = getStore();
const idp = getIdp();
const route = "/api/auth/change-password";
const oldPassword = "Fixture previous passphrase";
const newPassword = "Fixture replacement passphrase";
const alternate = "Another fixture replacement";
const pin = "426817";
const bearer = token => ({ Authorization: "Bearer " + token });
let sequence = 0;

async function account(role = "patient") {
  const id = "pw-change-fixture-" + ++sequence;
  const email = id + "@example.invalid";
  const row = { id, email, role, name: "Synthetic Password Tester", status: "active", createdAt: new Date() };
  if (role === "lab_staff") {
    row.institutionId = id + "-lab";
    await store.set("institutions", row.institutionId, {
      type: "laboratory", organizationType: "lab", organizationStatus: "active", active: true,
    });
  }
  if (role === "pharmacy") {
    row.institutionId = id + "-institution";
    await store.set("pharmacies", id + "-pharmacy", {
      institutionId: row.institutionId, organizationType: "pharmacy", status: "approved", active: true,
    });
  }
  if (role === "hospital_admin") {
    row.institutionId = id + "-hospital";
    row.organizationAdmin = true;
    await store.set("institutions", row.institutionId, {
      type: "hospital", organizationType: "hospital", organizationStatus: "active", active: true,
    });
  }
  const secret = requiresMfa(role) ? generateSecret() : null;
  if (secret) {
    row.mfaEnabled = true;
    await store.set("userMfa", id, { userId: id, enabled: true, secret });
  }
  await idp.createUser({ uid: id, email, password: oldPassword, displayName: row.name });
  await idp.setCustomUserClaims(id, { role });
  await store.set("users", id, row);
  return { ...row, secret };
}

const passwordLogin = ({ email }, password = oldPassword) => api.post("/api/auth/login").send({ email, password });
const totp = async (subject, mfaToken) => api.post("/api/auth/mfa/verify")
  .send({ mfaToken, code: await generate({ secret: subject.secret }) });
const refreshCookie = result => result.headers["set-cookie"]?.find(cookie => cookie.startsWith("onemed_rt="))?.split(";")[0];

async function signIn(subject, password = oldPassword, needsPin = false) {
  let response = await passwordLogin(subject, password).expect(200);
  if (needsPin) {
    expect(response.body.pinRequired).toBe(true);
    response = await api.post("/api/auth/pin/verify").send({ pin, pinToken: response.body.pinToken }).expect(200);
  }
  if (subject.secret) {
    expect(response.body.mfaRequired).toBe(true);
    response = await totp(subject, response.body.mfaToken);
    expect(response.status).toBe(200);
  }
  expect(typeof response.body.accessToken).toBe("string");
  const refresh = refreshCookie(response);
  expect(Boolean(refresh)).toBe(true);
  return { access: response.body.accessToken, refresh };
}

const change = (session, current = oldPassword, next = newPassword) => api.post(route)
  .set(bearer(session.access)).send({ currentPassword: current, newPassword: next });
const profile = session => api.get("/api/users/me").set(bearer(session.access));
const refresh = session => api.post("/api/auth/refresh").set("Cookie", session.refresh);
const issueReset = (operator, subject) => api.post("/api/admin/accounts/password-reset")
  .set(bearer(operator.access)).send({ accountId: subject.id, currentPassword: oldPassword, reason: "owner_request" });
const completeReset = (receipt, password = alternate) => api.post("/api/auth/complete-password-reset")
  .send({ token: receipt.body.acceptPath.split("#token=")[1], password });

function deferred() {
  let release;
  const ready = new Promise(resolve => { release = resolve; });
  return { ready, release };
}

describe("owner-authenticated password change", () => {
  it.each(ROLES)("lets an active %s change the sign-in password", async (role) => {
    const subject = await account(role);
    const session = await signIn(subject);
    await profile(session).expect(200);
    const changed = await change(session).expect(200);
    expect(changed.body).toEqual({ signInAgain: true });
    expect(changed.headers["cache-control"]).toBe("no-store");
    expect(refreshCookie(changed)).toBe("onemed_rt=");
    await refresh(session).expect(401);
    await profile(session).expect(401);
    await passwordLogin(subject).expect(401);
    const next = await signIn(subject, newPassword);
    const profileResponse = await profile(next).expect(200);
    expect(profileResponse.body).toMatchObject({ id: subject.id, role, status: "active" });
    expect(profileResponse.body.credentialUpdatePending).toBeUndefined();
  });

  it("requires authentication and does not allow targets, invalid input, or the existing password", async () => {
    const subject = await account();
    const other = await account();
    const session = await signIn(subject);
    const input = { currentPassword: oldPassword, newPassword };
    await api.post(route).send(input).expect(401);
    for (const body of [{ ...input, userId: other.id }, { ...input, email: other.email }, { ...input, confirmPassword: newPassword },
      { currentPassword: "", newPassword }, { currentPassword: oldPassword, newPassword: 1234 },
      { currentPassword: oldPassword, newPassword: oldPassword }, { currentPassword: oldPassword, newPassword: "short" },
      { currentPassword: oldPassword, newPassword: " " + newPassword }, { currentPassword: oldPassword, newPassword: newPassword + " " },
      { currentPassword: oldPassword, newPassword: "\t" + newPassword }, { currentPassword: oldPassword, newPassword: "a".repeat(101) },
      { currentPassword: oldPassword, newPassword: "漢".repeat(86) }]) {
      await api.post(route).set(bearer(session.access)).send(body).expect(400);
    }
    await api.post(route).set(bearer(session.access)).query({ userId: other.id }).send(input).expect(400);
    const wrong = await change(session, "Not this user's password").expect(403);
    expect(wrong.body.message).toBe("Current password was not accepted.");
    await profile(session).expect(200);
    await passwordLogin(other).expect(200);
    await passwordLogin(other, newPassword).expect(401);
    await store.update("users", subject.id, { status: "disabled" });
    await change(session).expect(403);
  });

  it("reserves a per-account reauthentication budget across sessions before consulting the provider", async () => {
    const subject = await account();
    const a = await signIn(subject);
    const b = await signIn(subject);
    const verify = vi.spyOn(idp, "signInWithPassword");
    for (let index = 0; index < 5; ++index) await change(index % 2 ? a : b, alternate).expect(403);
    await change(b).expect(429);
    expect(verify).toHaveBeenCalledTimes(5);
    await profile(a).expect(200);
  });

  it("invalidates an earlier password-reset link and all previous sessions while leaving unrelated accounts live", async () => {
    const subject = await account();
    const operator = await signIn(await account("admin"));
    const caller = await signIn(subject);
    const otherDevice = await signIn(subject);
    await profile(otherDevice).expect(200);
    const receipt = await issueReset(operator, subject).expect(201);
    await change(caller).expect(200);
    await refresh(otherDevice).expect(401);
    await profile(caller).expect(401);
    await completeReset(receipt).expect(410);
    await profile(operator).expect(200);
    await signIn(subject, newPassword);
  });

  it("preserves existing PIN, authenticator and passkey state and rejects a stale sign-in challenge", async () => {
    const subject = await account("doctor");
    const session = await signIn(subject);
    await api.post("/api/auth/pin").set(bearer(session.access))
      .send({ action: "enable", currentPassword: oldPassword, pin }).expect(200);
    const withPin = await signIn(subject, oldPassword, true);
    const priorPin = (await passwordLogin(subject).expect(200)).body.pinToken;
    // Represent an existing enrolled staff key; do not forge a WebAuthn assertion.
    const passkey = { id: Buffer.from("synthetic-key").toString("base64url"), transports: ["internal"], counter: 0 };
    await store.set("authStaffPasskeys", subject.id, { entries: [passkey] });
    await store.update("users", subject.id, { staffPasskeyCount: 1 });
    const pinRecord = await store.get("authLoginPins", subject.id);
    const mfaRecord = await store.get("userMfa", subject.id);

    await change(withPin).expect(200);
    expect(await store.get("authLoginPins", subject.id)).toEqual(pinRecord);
    expect(await store.get("userMfa", subject.id)).toEqual(mfaRecord);
    expect(await store.get("authStaffPasskeys", subject.id)).toMatchObject({ entries: [passkey] });
    await api.post("/api/auth/pin/verify").send({ pin, pinToken: priorPin }).expect(401);
    const nextPin = (await passwordLogin(subject, newPassword).expect(200)).body;
    expect(nextPin.pinRequired).toBe(true);
    const nextFactor = await api.post("/api/auth/pin/verify").send({ pin, pinToken: nextPin.pinToken }).expect(200);
    expect(nextFactor.body.passkeyRequired).toBe(true);
    expect(nextFactor.body.accessToken).toBeUndefined();
    expect(nextFactor.body.passkeyOptions.allowCredentials).toContainEqual(expect.objectContaining({ id: passkey.id }));
  });

  it("permits only one of two validated current-password proofs to write the next credential", async () => {
    const subject = await account();
    const a = await signIn(subject);
    const b = await signIn(subject);
    const gate = deferred();
    const original = idp.signInWithPassword.bind(idp);
    let arrivals = 0;
    vi.spyOn(idp, "signInWithPassword").mockImplementation(async (email, password) => {
      const proof = await original(email, password);
      if (email === subject.email && password === oldPassword) {
        if (++arrivals === 2) gate.release();
        await gate.ready;
      }
      return proof;
    });
    const mutation = vi.spyOn(idp, "updateUser");
    const results = await Promise.all([change(a), change(b, oldPassword, alternate)]);
    expect(results.map(result => result.status).sort()).toEqual([200, 409]);
    expect(mutation).toHaveBeenCalledTimes(1);
    const [winner, loser] = results[0].status === 200 ? [newPassword, alternate] : [alternate, newPassword];
    await passwordLogin(subject, winner).expect(200);
    await passwordLogin(subject, loser).expect(401);
  });

  it("rechecks session state after verification and never applies a write after sign-out", async () => {
    const subject = await account();
    const session = await signIn(subject);
    const entered = deferred(), unblock = deferred();
    const original = idp.signInWithPassword.bind(idp);
    vi.spyOn(idp, "signInWithPassword").mockImplementationOnce(async (email, password) => {
      const result = await original(email, password);
      entered.release();
      await unblock.ready;
      return result;
    });
    const mutate = vi.spyOn(idp, "updateUser");
    const pending = change(session).then(res => res);
    try {
      await Promise.race([entered.ready, pending.then(() => { throw new Error("Reauthentication did not start"); })]);
      await api.post("/api/auth/logout").set("Cookie", session.refresh).expect(200);
    } finally { unblock.release(); }
    expect((await pending).status).toBe(401);
    expect(mutate).not.toHaveBeenCalled();
    await passwordLogin(subject, newPassword).expect(401);
  });

  it("does not log secrets or modify the account if the configured provider cannot verify", async () => {
    const subject = await account();
    const caller = await signIn(subject);
    const known = await store.get("users", subject.id);
    const logs = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(idp, "signInWithPassword").mockRejectedValueOnce(new Error("Provider details: " + oldPassword + newPassword));
    const failed = await change(caller).expect(503);
    expect(await store.get("users", subject.id)).toEqual(known);
    await profile(caller).expect(200);
    const evidence = JSON.stringify([failed.body, logs.mock.calls, await store.query("accessLog", { limit: 100 })]);
    expect(evidence).not.toContain(oldPassword);
    expect(evidence).not.toContain(newPassword);
    expect(evidence).not.toContain("Provider details");
  });

  it("keeps sign-in and admin reset blocked during an in-flight write, and accepts a provider-confirmed completion", async () => {
    const subject = await account();
    const session = await signIn(subject);
    const otherDevice = await signIn(subject);
    const operator = await signIn(await account("admin"));
    const entered = deferred(), unblock = deferred();
    const original = idp.updateUser.bind(idp);
    vi.spyOn(idp, "updateUser").mockImplementationOnce(async (id, patch) => {
      entered.release();
      await unblock.ready;
      await original(id, patch);
      throw new Error("Synthetic provider acknowledgment lost");
    });
    const pending = change(session).then(res => res);
    try {
      await Promise.race([entered.ready, pending.then(() => { throw new Error("Password update did not start"); })]);
      await passwordLogin(subject).expect(403);
      await profile(otherDevice).expect(401);
      await issueReset(operator, subject).expect(409);
    } finally { unblock.release(); }
    expect((await pending).body).toEqual({ signInAgain: true });
    await passwordLogin(subject, newPassword).expect(200);
    await refresh(otherDevice).expect(401);
  });

  it("quarantines an uncertain write; only a fresh authorized reset can reopen non-admin sign-in", async () => {
    const subject = await account();
    const caller = await signIn(subject);
    const otherDevice = await signIn(subject);
    const operator = await signIn(await account("admin"));
    const oldReset = await issueReset(operator, subject).expect(201);
    vi.spyOn(idp, "updateUser")
      .mockRejectedValueOnce(new Error("Synthetic unknown outcome"))
      .mockRejectedValueOnce(new Error("Synthetic recovery outage"));
    await change(caller).expect(503);
    expect((await store.get("users", subject.id)).credentialUpdatePending).toBe(PASSWORD_CHANGE_RECOVERY_REQUIRED);
    await profile(otherDevice).expect(401);
    await refresh(caller).expect(401);
    await passwordLogin(subject).expect(403);
    await completeReset(oldReset).expect(410);

    const attempt = await issueReset(operator, subject).expect(201);
    await completeReset(attempt).expect(503);
    expect((await store.get("users", subject.id)).credentialUpdatePending).toBe(PASSWORD_CHANGE_RECOVERY_REQUIRED);
    await passwordLogin(subject).expect(403);
    const recovery = await issueReset(operator, subject).expect(201);
    await completeReset(recovery).expect(200);
    await passwordLogin(subject).expect(401);
    await signIn(subject, alternate);
    await refresh(otherDevice).expect(401);
  });

  it("lets a different reauthenticated platform admin recover a privileged account without bypassing its authenticator", async () => {
    const subject = await account("admin");
    const caller = await signIn(subject);
    const otherAdmin = await signIn(await account("admin"));
    vi.spyOn(idp, "updateUser").mockRejectedValueOnce(new Error("Synthetic provider error"));
    await change(caller).expect(503);
    const receipt = await issueReset(otherAdmin, subject).expect(201);
    await profile(caller).expect(401);
    await passwordLogin(subject).expect(403);
    await completeReset(receipt).expect(200);
    expect((await passwordLogin(subject, alternate).expect(200)).body.mfaRequired).toBe(true);
    await signIn(subject, alternate);
  });
});
