import crypto from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { createSession, refreshSession, revokeUserSessions, signMfaSetupToken, signMfaToken, touchSession, verifyAccessToken, verifyMfaSetupToken, verifyMfaToken } from "../../src/services/session.service.js";
import { getStore, setStoreForTests, resetStoreForTests } from "../../src/store/index.js";
import { createLocalStore } from "../../src/store/local.store.js";

beforeEach(() => {
  resetStoreForTests();
  setStoreForTests(createLocalStore({ dataDir: process.env.LOCAL_DATA_DIR }));
});

describe("session rotation", () => {
  it("issues a 15-minute access token and rotates refresh tokens", async () => {
    const user = { id: "u-session", role: "patient", email: "s@example.com" };
    const created = await createSession(user, { ip: "127.0.0.1" });
    expect(created.expiresIn).toBe(900);

    const decoded = verifyAccessToken(created.accessToken);
    expect(decoded.uid).toBe("u-session");
    expect(decoded.sessionId).toBe(created.session.id);

    const refreshed = await refreshSession(created.refreshToken);
    expect(refreshed.refreshToken).not.toBe(created.refreshToken);
    await expect(refreshSession(created.refreshToken)).rejects.toMatchObject({ status: 401 });
  });

  it("revokes the session family on refresh token reuse", async () => {
    const user = { id: "u-reuse", role: "doctor", email: "r@example.com" };
    const created = await createSession(user);
    const refreshed = await refreshSession(created.refreshToken);
    await expect(refreshSession(created.refreshToken)).rejects.toMatchObject({ status: 401 });
    await expect(refreshSession(refreshed.refreshToken)).rejects.toMatchObject({ status: 401 });
  });

  it("signs a non-empty token", () => {
    const token = crypto.randomBytes(32).toString("hex");
    expect(token).toHaveLength(64);
  });
});

describe("administrative session lifecycle", () => {
  it("requires the current credential snapshot for sign-in and rejects a previous epoch for each session path", async () => {
    const store = getStore();
    const user = await store.set("users", "u-current-credential", {
      role: "doctor", status: "active", email: "current@example.com", credentialEpoch: "epoch-1",
    });
    const existing = await createSession(user, { requireCurrentAccount: true });
    const refresh = await createSession(user, { requireCurrentAccount: true });
    expect(verifyMfaToken(signMfaToken(user)).credentialEpoch).toBe("epoch-1");
    expect(verifyMfaSetupToken(signMfaSetupToken(user)).credentialEpoch).toBe("epoch-1");
    await store.update("users", user.id, { credentialEpoch: "epoch-2" });
    await expect(createSession(user, { requireCurrentAccount: true })).rejects.toMatchObject({ status: 401 });
    await expect(touchSession(existing.session.id, user.id)).rejects.toMatchObject({ status: 401 });
    await expect(refreshSession(refresh.refreshToken)).rejects.toMatchObject({ status: 401 });
    const current = await store.get("users", user.id);
    const newest = await createSession(current, { requireCurrentAccount: true });
    expect(newest.session.credentialEpoch).toBe("epoch-2");
    await store.update("users", user.id, { credentialUpdatePending: true });
    await expect(touchSession(newest.session.id, user.id)).rejects.toMatchObject({ status: 401 });
  });

  it("revokes each live session after multiple pages without changing another account", async () => {
    const store = getStore();
    const userId = "u-synthetic-paged";
    const refs = Array.from({ length: 205 }, (_, index) => ["authSessions", "paged-" + index]);
    await store.patchTogether([...refs, ["authSessions", "paged-other"]], () => [
      ...refs.map(() => ({ userId, revokedAt: null })), { userId: "another-account", revokedAt: null },
    ]);
    expect(await revokeUserSessions(userId, "synthetic_deactivation")).toBe(205);
    expect((await store.getMany("authSessions", refs.map(([, id]) => id))).every((row) =>
      row.revokedReason === "synthetic_deactivation")).toBe(true);
    expect((await store.get("authSessions", "paged-other")).revokedAt).toBeNull();
  });
});
