import { describe, it, expect, beforeEach, vi } from "vitest";
import { createHash } from "node:crypto";
import { ROLES } from "../../src/constants/roles.js";
import { getStore } from "../../src/store/index.js";
import { getIdp } from "../../src/auth/index.js";
import { submitRecoveryRequest } from "../../src/services/recovery-requests.service.js";
import { api, bearer, fixtureAccount, fixtureSession, credential, login } from "../fixtures/plan08-admin.js";

const store = getStore();
const REQUESTS = "accountRecoveryRequests", BUDGETS = "accountRecoveryRequestBudgets";
const publicPath = "/api/auth/recovery-requests", adminPath = "/api/admin/accounts/recovery-requests";
const request = (email, kind = "password") => api.post(publicPath).send({ email, kind });
const status = statusCode => api.post(publicPath + "/status").send({ statusCode });
const list = (token, query = {}) => api.get(adminPath).set(bearer(token)).query(query);
const review = (token, requestId, decision) => api.post(adminPath + "/review").set(bearer(token)).send({ requestId, decision });
const idFor = statusCode => String(Buffer.from(statusCode, "base64url").readUIntBE(0, 6)).padStart(13, "0") + "-" + createHash("sha256").update(statusCode).digest("hex");
let sequence = 0;
async function fixture(role) {
  return fixtureAccount("recovery-request-" + role + "-" + (++sequence), role, { withPassword: true });
}
beforeEach(async () => {
  for (const name of [REQUESTS, BUDGETS]) {
    for (const row of (await store.query(name, { limit: 500 })).items) await store.delete(name, row.id);
  }
});

describe("unauthenticated recovery help and the central administrator queue", () => {
  it("accepts all six roles and unknown addresses identically, with no identity provider lookup or account modification", async () => {
    const known = await Promise.all(ROLES.map(fixture));
    const getUser = vi.spyOn(getIdp(), "getUserByEmail");
    const signIn = vi.spyOn(getIdp(), "signInWithPassword");
    const mutate = vi.spyOn(getIdp(), "updateUser");
    const storeLookup = vi.spyOn(store, "query");
    const markers = await Promise.all(known.map(row => store.get("users", row.id)));
    const emails = [...known.map(user => user.email), "not-an-account@fixture.example"];
    const receipts = [];
    for (const email of emails) {
      const response = await request(email.toUpperCase() + " ", "both").expect(202);
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(response.body).toEqual({ accepted: true, statusCode: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) });
      receipts.push(response.body.statusCode);
      const result = await status(response.body.statusCode).expect(200);
      expect(result.headers["cache-control"]).toBe("no-store");
      expect(result.body).toEqual({ state: "received" });
    }
    expect(getUser).not.toHaveBeenCalled();
    expect(signIn).not.toHaveBeenCalled();
    expect(mutate).not.toHaveBeenCalled();
    expect(storeLookup.mock.calls.filter(([name]) => name === "users")).toHaveLength(0);
    expect(new Set(receipts).size).toBe(emails.length);
    expect(await Promise.all(known.map(row => store.get("users", row.id)))).toEqual(markers);
    const saved = (await store.query(REQUESTS, { limit: 50 })).items;
    expect(saved).toHaveLength(7);
    expect(saved.map(row => row.email).sort()).toEqual(emails.sort());
    for (const code of receipts) expect(JSON.stringify(saved)).not.toContain(code);
  });

  it("restricts the queue and its account matching to platform admins, including queued requests for peer admins and unknown addresses", async () => {
    const owner = await fixture("admin"), admin = await fixtureSession(await fixture("admin"));
    const code = (await request(owner.email, "pin").expect(202)).body.statusCode;
    const unknown = (await request("unknown@fixture.example").expect(202)).body.statusCode;
    const ownerSession = await fixtureSession(owner);
    await api.get(adminPath).expect(401);
    for (const role of ROLES.filter(role => role !== "admin")) {
      const nonAdmin = await fixtureSession(await fixture(role));
      await list(nonAdmin).expect(403);
      await review(nonAdmin, idFor(code), "resolved").expect(403);
    }
    await list(admin, { q: owner.email }).expect(400);
    const pending = await list(admin).expect(200);
    expect(pending.headers["cache-control"]).toBe("no-store");
    expect(pending.body.requests).toHaveLength(2);
    expect(pending.body.requests).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: idFor(code), email: owner.email, kind: "pin", state: "pending",
        account: expect.objectContaining({ id: owner.id, role: "admin" }) }),
      expect.objectContaining({ id: idFor(unknown), account: null, state: "pending" }),
    ]));
    const evidence = JSON.stringify(pending.body);
    expect(evidence).not.toContain(code);
    expect(evidence).not.toContain(unknown);
    expect(evidence).not.toContain(credential);
    const one = await review(admin, idFor(code), "resolved").expect(200);
    expect(one.body.request).toMatchObject({ id: idFor(code), state: "resolved", account: null });
    await review(admin, idFor(unknown), "dismissed").expect(200);
    expect((await status(code).expect(200)).body).toEqual((await status(unknown).expect(200)).body);
    expect((await status(code).expect(200)).body).toEqual({ state: "closed" });
    expect((await list(ownerSession).expect(200)).body.requests).toHaveLength(0); // owner is also admin
    expect((await list(admin, { state: "resolved" }).expect(200)).body.requests).toHaveLength(1);
    expect((await list(admin, { state: "dismissed" }).expect(200)).body.requests).toHaveLength(1);
    // Review is bookkeeping only, not authentication or recovery.
    expect((await store.get("users", owner.id)).passwordResetId).toBeUndefined();
    await api.get("/api/users/me").set(bearer(ownerSession)).expect(200);
  });

  it("keeps the same generic result for inactive and nonexistent addresses, while rejecting credential inputs and incorrect status references", async () => {
    const inactive = await fixture("patient");
    await store.update("users", inactive.id, { status: "inactive" });
    for (const email of [inactive.email, "absent@fixture.example"]) {
      const response = await request(email).expect(202);
      expect(Object.keys(response.body).sort()).toEqual(["accepted", "statusCode"]);
      expect(response.body.accepted).toBe(true);
    }
    for (const input of [{ email: inactive.email }, { email: "not-a-valid-address", kind: "pin" },
      { email: "a\r\nb@example.com", kind: "pin" }, { email: inactive.email, kind: "password", currentPassword: credential },
      { email: inactive.email, kind: "password", note: "Synthetic sensitive free text" }, { email: inactive.email, kind: "unknown" }]) {
      await api.post(publicPath).send(input).expect(400);
    }
    await api.post(publicPath).query({ email: inactive.email }).send({ email: inactive.email, kind: "pin" }).expect(400);
    const code = (await request("another-absent@fixture.example").expect(202)).body.statusCode;
    const id = idFor(code);
    await status(id).expect(404); // admin-facing document id isn't a bearer.
    await status("A".repeat(43)).expect(404);
    await api.post(publicPath + "/status").query({ statusCode: code }).send({ statusCode: code }).expect(400);
    await api.post(publicPath + "/status").send({ statusCode: code, include: "account" }).expect(400);
    await store.update(REQUESTS, id, { expiresAt: new Date(Date.now() - 5000) });
    await status(code).expect(404);
  });

  it("paginates distinct requests oldest first with only a state index, prevents duplicate admin reviews and rejects ambiguous account matches", async () => {
    const admin = await fixtureSession(await fixture("admin")), owner = await fixture("patient");
    // Deliberately corrupt the users collection to represent two rows with the
    // same email. Never choose one arbitrary account for privileged recovery.
    await store.set("users", "ambiguous-copy", { email: owner.email, role: "doctor", status: "active" });
    for (const [email, kind] of [[owner.email, "both"], ["unmatched@fixture.example", "pin"], ["other@fixture.example", "password"]]) {
      await request(email, kind).expect(202);
    }
    const first = (await list(admin, {limit: 1}).expect(200)).body;
    expect(first.requests).toHaveLength(1);
    expect(first.nextCursor).toBe(first.requests[0].id);
    const second = (await list(admin, {limit: 2, startAfter: first.nextCursor}).expect(200)).body;
    expect(second.requests).toHaveLength(2);
    expect(second.nextCursor).toBeNull();
    const rows = [...first.requests, ...second.requests];
    expect(rows.map(row => row.id)).toEqual(rows.map(row => row.id).sort());
    expect(rows.find(row => row.email === owner.email).account).toBeNull();
    const pending = rows[0];
    const racing = await Promise.all([review(admin, pending.id, "resolved"), review(admin, pending.id, "dismissed")]);
    expect(racing.map(result => result.status).sort()).toEqual([200, 409]);
    await review(admin, pending.id, "pending").expect(400);
    await list(admin, { startAfter: "bad-cursor" }).expect(400);
  });

  it("bounds durable admission by address, IPv6 subnet, and total capacity without checking account existence", async () => {
    const owner = await fixture("patient");
    for (let n = 0; n < 3; n++) {
      const yes = await submitRecoveryRequest({ email: owner.email, kind: "password" }, "203.0.113." + (n + 1));
      expect(yes.accepted).toBe(true);
    }
    await expect(submitRecoveryRequest({ email: owner.email, kind: "both" }, "203.0.113.19")).rejects.toMatchObject({ status: 429 });
    for (let n = 0; n < 3; n++) {
      await submitRecoveryRequest({ email: "missing@fixture.example", kind: "password" }, "203.0.113.40");
    }
    await expect(submitRecoveryRequest({ email: "missing@fixture.example", kind: "pin" }, "203.0.113.41")).rejects.toMatchObject({ status: 429 });
    for (let n = 0; n < 12; n++) {
      await submitRecoveryRequest({ email: "spam-" + n + "@fixture.example", kind: "pin" }, "2001:db8:abcd:1100::" + (n + 1));
    }
    await expect(submitRecoveryRequest({ email: "extra@fixture.example", kind: "pin" }, "2001:db8:abcd:11ff::1")).rejects.toMatchObject({ status: 429 });
    // Simulate the shared persisted admission counter at capacity, no network.
    await store.set(BUDGETS, "global-hour", { until: Date.now() + 100_000, count: 120 });
    await request("new@fixture.example").expect(429);
    const budgets = JSON.stringify((await store.query(BUDGETS, { limit: 500 })).items);
    expect(budgets).not.toContain(owner.email);
    expect(budgets).not.toContain("203.0.113");
    expect(budgets).not.toContain("2001:db8");
  });

  it("cannot turn a public code into credential access; only the separately reauthenticated verified admin can issue a reset", async () => {
    const owner = await fixture("patient"), issuer = await fixture("admin"), admin = await fixtureSession(issuer);
    const old = await login(owner).expect(200);
    const { body } = await request(owner.email, "password").expect(202);
    await api.post("/api/auth/complete-password-reset").send({ token: body.statusCode, password: "Synthetic next password" }).expect(410);
    await api.post("/api/admin/accounts/password-reset").set(bearer(admin))
      .send({ accountId: owner.id, reason: "forgotten", currentPassword: "synthetic wrong" }).expect(403);
    await api.get("/api/users/me").set(bearer(old.body.accessToken)).expect(200);
    await api.post("/api/admin/accounts/password-reset").set(bearer(admin))
      .send({ accountId: owner.id, reason: "forgotten", currentPassword: credential }).expect(201);
    await review(admin, idFor(body.statusCode), "resolved").expect(200);
    expect((await status(body.statusCode).expect(200)).body).toEqual({ state: "closed" });
    await api.get("/api/users/me").set(bearer(old.body.accessToken)).expect(200);
  });
});
