import request from "supertest";
import { beforeAll, expect, it } from "vitest";
import app from "../../src/app.js";
import { auditReference } from "../../src/services/audit.service.js";
import { createSession } from "../../src/services/session.service.js";
import { getStore } from "../../src/store/index.js";
import { orderConversation } from "../../src/services/order-conversation.js";
import { ASSIGNMENT_STATE, ORDER_STATUS } from "../../src/constants/pharmacy-order.js";

const api = request(app);
const root = "/api/messages/conversations";
const auth = {};
const store = getStore();
const inbox = async (id) => (await api.get(root).set(auth[id]).expect(200)).body.conversations;
const open = async (id, data) => (await api.post(root).set(auth[id]).send(data).expect(201)).body;

beforeAll(async () => {
  const accounts = { p: "patient", other: "patient", d: "doctor", admin: "admin", a: "pharmacy", aPeer: "pharmacy", b: "pharmacy" };
  for (const [id, role] of Object.entries(accounts)) {
    const account = { id, role, status: "active", email: id + "@chat.test", name: "Account " + id };
    if (role === "pharmacy") {
      account.institutionId = id === "aPeer" ? "a" : id;
      if (id === account.institutionId) await store.set("pharmacies", id, { name: id, active: true, status: "approved", institutionId: id });
    }
    await store.set("users", id, account);
    auth[id] = { Authorization: "Bearer " + (await createSession(account)).accessToken };
  }
  await store.set("doctors", "d", { verified: true, active: true });
  await store.set("consents", "consent", { patientId: "p", granteeType: "doctor", granteeId: "d",
    scope: ["records"], status: "active", grantedAt: new Date(), createdAt: new Date() });
  for (const id of ["order1", "order2"]) {
    const assignmentId = id + "-current";
    const now = new Date();
    const c = orderConversation({ patientId: "p", pharmacyId: "a", orderId: id, assignmentId, now });
    await store.set("prescriptions", id, { patientId: "p", patientName: "Account p", pharmacyId: "a",
      currentAssignmentId: assignmentId, conversationId: c.id,
      status: "confirmed", orderStatus: ORDER_STATUS.RECEIVED, updatedAt: now });
    await store.set("pharmacyAssignments", assignmentId, { orderId: id, patientId: "p", pharmacyId: "a",
      conversationId: c.id, state: ASSIGNMENT_STATE.CURRENT, orderStatus: ORDER_STATUS.RECEIVED,
      assignedAt: now, updatedAt: now });
    await store.set("conversations", c.id, c.data);
  }
});

it("binds order chats to the current pharmacy and keeps notifications private", async () => {
  const c = await open("a", { orderId: "order1" });
  const second = await open("p", { orderId: "order2" });
  expect(c.id).not.toBe(second.id);
  expect(c.otherName).toBe("Account p");
  expect((await open("p", { orderId: "order1" })).id).toBe(c.id);
  const firstPage = (await api.get(root).query({ limit: 1 }).set(auth.a).expect(200)).body;
  expect(firstPage.conversations).toHaveLength(1);
  const nextPage = (await api.get(root).query({ limit: 1, before: firstPage.nextCursor }).set(auth.a).expect(200)).body;
  expect(nextPage.conversations).toHaveLength(1);
  expect(nextPage.conversations[0].id).not.toBe(firstPage.conversations[0].id);
  const path = root + "/" + c.id + "/messages";
  for (const id of ["other", "d", "b", "admin"]) {
    await api.get(path).set(auth[id]).expect(403);
    await api.post(root).set(auth[id]).send({ orderId: "order1" }).expect(403);
  }
  const body = { text: "موعد الاستلام 4 PM", clientId: "stable" };
  await api.post(path).set(auth.p).send(body).expect(201);
  await api.post(path).set(auth.p).send(body).expect(201);
  expect((await inbox("a")).find((item) => item.id === c.id).unread).toBe(1);
  const page = (await api.get(path).set(auth.a).expect(200)).body;
  expect(page.messages).toHaveLength(1);
  expect(page.messages[0].senderId).toBe("peer:");
  expect(page.patientId).toBeUndefined();
  const notes = (await api.get("/api/notifications").set(auth.a).expect(200)).body.items;
  expect(notes).toHaveLength(1);
  expect(notes[0].body).not.toContain(body.text);
  await api.patch(root + "/" + c.id + "/read").set(auth.a).send({ lastId: page.lastId }).expect(200);
  expect((await inbox("a")).find((item) => item.id === c.id).unread).toBe(0);
  expect((await inbox("aPeer")).find((item) => item.id === c.id).unread).toBe(1);
  await api.patch(root + "/" + c.id + "/hide").set(auth.aPeer).send({}).expect(200);
  expect((await inbox("aPeer")).some((item) => item.id === c.id)).toBe(false);
  expect((await inbox("a")).some((item) => item.id === c.id)).toBe(true);
  expect((await open("aPeer", { orderId: "order1" })).id).toBe(c.id);

  await api.post(path).set(auth.p).send({ text: "Is the order ready?", clientId: "follow-up" }).expect(201);
  await api.patch(root + "/" + c.id + "/read").set(auth.a).send({ lastId: page.lastId }).expect(200);
  expect((await inbox("a")).find((item) => item.id === c.id).unread).toBe(1);
  expect((await inbox("aPeer")).find((item) => item.id === c.id).unread).toBe(2);
  const audit = (await store.query("accessLog", { limit: 500 })).items;
  expect(JSON.stringify(audit)).not.toContain(body.text);
  expect(JSON.stringify(audit)).not.toContain("Is the order ready?");
  await store.update("pharmacies", "a", { status: "suspended" });
  await api.get(path).set(auth.a).expect(403);
  await api.post(path).set(auth.p).send(body).expect(403);
});

it("rechecks consent, ignores client names and paginates ties without gaps", async () => {
  const data = { patientId: "p", otherUserId: "d", otherName: "Fake" };
  await api.post(root).set(auth.d).send({ ...data, patientId: "other" }).expect(403);
  const c = await open("p", data);
  expect(c.otherName).toBe("Account d");
  const path = root + "/" + c.id + "/messages";
  for (let i = 0; i < 31; i++) {
    await store.set("messages", "msg" + i, { conversationId: c.id, text: String(i), senderId: "d", sentAt: "2026-01-05" });
  }
  const page = (await api.get(path).set(auth.p).expect(200)).body;
  expect(page.messages).toHaveLength(30);
  const older = (await api.get(path).query({ before: page.nextCursor }).set(auth.p).expect(200)).body;
  expect(new Set([...older.messages, ...page.messages].map((m) => m.id)).size).toBe(31);
  await api.post(path).set(auth.d).send({ text: " " }).expect(400);
  await api.post(path).set(auth.d).send({ text: "valid" }).expect(201);
  const logs = (await store.query("accessLog")).items;
  expect(logs.some((l) => l.action === "messages_read" && l.resourceId === auditReference("resource:conversation", c.id) && l.actorId === auditReference("actor", "p"))).toBe(true);
  await store.update("consents", "consent", { status: "revoked" });
  await api.get(path).set(auth.d).expect(403);
  await api.post(path).set(auth.p).send({ text: "test" }).expect(403);
  expect(await inbox("d")).toHaveLength(0);
});

it("keeps a finished current thread readable but denies new sends", async () => {
  await store.update("pharmacies", "a", { status: "approved" });
  const thread = await open("a", { orderId: "order2" });
  const path = root + "/" + thread.id + "/messages";
  await api.post(path).set(auth.a).send({ text: "Your order is ready." }).expect(201);

  await store.patchTogether([["prescriptions", thread.orderId], ["pharmacyAssignments", thread.assignmentId]], () =>
    [{ orderStatus: ORDER_STATUS.COMPLETED }, { orderStatus: ORDER_STATUS.COMPLETED }]);
  const history = (await api.get(path).set(auth.p).expect(200)).body;
  expect(history.writable).toBe(false);
  expect(history.messages).toHaveLength(1);
  expect(history.messages[0].text).toBe("Your order is ready.");
  await api.post(path).set(auth.p).send({ text: "Thank you." }).expect(409);
});
