import request from "supertest";
import { beforeAll, describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { getStore } from "../../src/store/index.js";
import { createSession } from "../../src/services/session.service.js";
import { readDevicePush } from "../../src/services/integration-permissions.service.js";
import { registerToken, sendToUser } from "../../src/services/fcm.service.js";
import { listForUser, notify } from "../../src/services/notification.service.js";

const route = "/api/admin/integration-permissions/device-push";
const store = getStore();
const people = {};
const recipient = "synthetic-permission-patient";
const token = "synthetic-device-registration";
const enroll = () => request(app).post("/api/notifications/device-token").set("Authorization", people.patient)
  .send({ token, platform: "web" });
const edit = body => request(app).patch(route).set("Authorization", people.admin).send(body);

beforeAll(async () => {
  for (const role of ["admin", "patient"]) {
    const id = "synthetic-permission-" + role;
    const user = await store.set("users", id, { role, status: "active", email: id + "@example.com" });
    people[role] = "Bearer " + (await createSession(user, { mfa: role === "admin" })).accessToken;
  }
});

describe("scoped device notification permission", () => {
  it("starts blocked; does not allow a provider credential, role grant, callback URL, or implicit value", async () => {
    const { body, headers } = await request(app).get(route).set("Authorization", people.admin).expect(200);
    expect(body).toEqual({ allowed: false, revision: 0 });
    expect(headers["cache-control"]).toBe("private, no-store");
    await enroll().expect(403);
    const marker = "synthetic-not-to-be-stored";
    for (const extra of ["credentials", "role", "endpoint", "patientId"]) {
      const result = await edit({ allowed: true, expectedRevision: 0, [extra]: marker }).expect(400);
      expect(JSON.stringify(result.body)).not.toContain(marker);
    }
    for (const invalid of [{}, { allowed: true }, { allowed: "true", expectedRevision: 0 },
      { allowed: true, expectedRevision: -1 }, { allowed: false, expectedRevision: 0.5 }]) {
      await edit(invalid).expect(400);
    }
    await edit({ allowed: true, expectedRevision: 0 }).query({ service: "firebase" }).expect(400);
    expect(await readDevicePush()).toEqual(body);
  });

  it("commits only one current revision, audits the actor, and actually enforces consent at enrollment and delivery", async () => {
    const deliver = vi.fn(async messages => ({ delivered: messages.length, configured: true }));
    const [first, second] = await Promise.all([1, 2].map(() => edit({ allowed: true, expectedRevision: 0 })));
    expect([first.status, second.status].sort()).toEqual([200, 409]);
    const permitted = first.status === 200 ? first : second;
    expect(permitted.body).toEqual({ allowed: true, revision: 1 });
    await store.set("deviceTokens", "synthetic-old-enrollment", { userId: recipient, token: "legacy-not-resubscribed" });
    expect((await sendToUser(recipient, { deliver })).delivered).toBe(0);
    expect(deliver).not.toHaveBeenCalled();
    expect((await enroll().expect(200)).body).toEqual({ registered: true });
    await notify({ userId: recipient, title: "Synthetic inbox-only detail", body: "Private message fixture", inAppOnly: true });
    expect((await sendToUser(recipient, { deliver })).delivered).toBe(1);
    expect(deliver).toHaveBeenLastCalledWith([{ token, notification: { title: "OneMed", body: "Open OneMed to see your updates." } }]);

    await edit({ allowed: false, expectedRevision: 0 }).expect(409);
    expect((await edit({ allowed: false, expectedRevision: 1 }).expect(200)).body).toEqual({ allowed: false, revision: 2 });
    await enroll().expect(403);
    expect((await sendToUser(recipient, { deliver })).delivered).toBe(0);
    await notify({ userId: recipient, title: "Synthetic in-app update" });
    expect((await listForUser(recipient)).items.some(n => n.title === "Synthetic in-app update")).toBe(true);
    expect((await edit({ allowed: true, expectedRevision: 2 }).expect(200)).body).toEqual({ allowed: true, revision: 3 });
    expect((await sendToUser(recipient, { deliver })).delivered).toBe(0);
    expect(deliver).toHaveBeenCalledTimes(1);
    await enroll().expect(200);
    await registerToken("synthetic-second-device-user", token, "web");
    expect((await sendToUser(recipient, { deliver })).delivered).toBe(0);
    expect((await sendToUser("synthetic-second-device-user", { deliver })).delivered).toBe(1);

    const receipt = await store.get("integrationPermissionChanges", "device-push-2");
    expect(receipt).toMatchObject({ permission: "device-push", previouslyAllowed: true, allowed: false,
      revision: 2, actorRef: expect.stringMatching(/^a1_[a-f0-9]{64}$/) });
    const { body: audit } = await request(app).get("/api/admin/audit").set("Authorization", people.admin)
      .query({ action: "integration_push_blocked" }).expect(200);
    expect(audit.events).toContainEqual(expect.objectContaining({ actorRef: receipt.actorRef, actorRole: "admin", resourceType: "integration" }));
    expect(JSON.stringify([receipt, audit, permitted.body])).not.toMatch(/synthetic|legacy-not-resubscribed|Private message/);
  });

  it("never dispatches when a policy read fails or when permission changes during token lookup", async () => {
    const deliver = vi.fn();
    const query = vi.fn(async () => ({ items: [{ token }] }));
    for (const row of [null, { allowed: "true", revision: 1 }, { allowed: true, revision: 0 }]) {
      const fake = { get: vi.fn(async () => row), query };
      expect((await sendToUser(recipient, { store: fake, deliver })).delivered).toBe(0);
    }
    const unavailable = { get: vi.fn(async () => { throw Error("synthetic read failure"); }), query };
    expect((await sendToUser(recipient, { store: unavailable, deliver })).delivered).toBe(0);
    expect(query).not.toHaveBeenCalled();
    const changed = { get: vi.fn().mockResolvedValueOnce({ allowed: true, revision: 1 })
      .mockResolvedValueOnce({ allowed: false, revision: 2 }), query };
    expect((await sendToUser(recipient, { store: changed, deliver })).delivered).toBe(0);
    expect(query).toHaveBeenCalledOnce();
    expect(deliver).not.toHaveBeenCalled();
  });
});
