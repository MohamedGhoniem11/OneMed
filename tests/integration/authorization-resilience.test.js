import request from "supertest";
import { expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { env } from "../../src/config/env.js";
import { createSession } from "../../src/services/session.service.js";
import { getStore } from "../../src/store/index.js";

it("reports a session-store outage as a safe server error instead of signing the user out", async () => {
  const store = getStore();
  const user = { id: "synthetic-resilient-account", email: "resilient@example.com", name: "Synthetic Patient", role: "patient", status: "active" };
  await store.set("users", user.id, user);
  const { accessToken } = await createSession(user);
  const asUser = { Authorization: "Bearer " + accessToken };
  await request(app).get("/api/users/me").set(asUser).expect(200);
  const actualGet = store.get.bind(store);
  const recover = vi.spyOn(store, "get").mockImplementation((collection, ...args) => {
    if (collection === "authSessions") throw new Error("synthetic internal storage detail");
    return actualGet(collection, ...args);
  });
  try {
    const { body } = await request(app).get("/api/users/me").set(asUser).expect(500);
    expect(body).toEqual({ message: "Internal Server Error", requestId: expect.any(String) });
  } finally {
    recover.mockRestore();
  }
  await request(app).get("/api/users/me").set(asUser).expect(200);
});

it("requires a new sign-in when an account's role changes before its next refresh", async () => {
  const store = getStore();
  const user = { id: "synthetic-role-transition", email: "changing@example.com", name: "Synthetic Account", role: "patient", status: "active" };
  await store.set("users", user.id, user);
  const { refreshToken, session } = await createSession(user);
  await store.update("users", user.id, { role: "lab_staff" });
  const { body } = await request(app).post("/api/auth/refresh")
    .set("Cookie", [env.authCookieName + "=" + refreshToken]).expect(401);
  expect(body.accessToken).toBeUndefined();
  expect((await store.get("authSessions", session.id)).revokedAt).toBeTruthy();
});
