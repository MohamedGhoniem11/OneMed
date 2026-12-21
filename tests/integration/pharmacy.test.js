import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../../src/app.js";
import { isOpen } from "../../src/services/pharmacy.service.js";
import { assignPharmacy, getOrder } from "../../src/services/fulfillment.service.js";
import { createSession } from "../../src/services/session.service.js";
import { getStore } from "../../src/store/index.js";

const api = request(app);
const PATIENT = "plan05_patient";
const OTHER_PATIENT = "plan05_second_synthetic_patient";
const DOCTOR = "plan05_doctor";
const LAB = "plan05_lab_staff";
const HOSPITAL_ADMIN = "plan05_hospital_admin";
const SYSTEM_ADMIN = "plan05_system_admin";
const STAFF_A = "plan05_pharmacy_staff_a";
const STAFF_B = "plan05_pharmacy_staff_b";
const PHARMACY_A = "plan05_pharmacy_a";
const PHARMACY_B = "plan05_pharmacy_b";
const PHARMACY_PENDING = "plan05_pharmacy_pending";
const PHARMACY_SUSPENDED = "plan05_pharmacy_suspended";
const CLINIC = "plan05_clinic";
const sessions = {};
const medicine = { name: "Synthetic item label", dosage: "Fixture dose", frequency: "Fixture schedule", duration: "Fixture duration" };
const privateClinicalNote = "Synthetic clinical detail, not for a pharmacy inbox";
const oldThreadText = "Can your pharmacy fill this synthetic prescription?";
const directory = "/api/fulfillment/pharmacies";
const orders = "/api/pharmacy/orders";
const notifications = "/api/notifications";
const conversations = "/api/messages/conversations";
const as = (id) => ({ Authorization: "Bearer " + sessions[id] });
const orderPath = (id) => "/api/fulfillment/order/" + id;
const assignedPath = (id) => orderPath(id) + "/pharmacy";
const messagePath = (id) => conversations + "/" + id + "/messages";

beforeAll(async () => {
  const store = getStore();
  for (const [id, role, institutionId] of [
    [PATIENT, "patient"], [OTHER_PATIENT, "patient"], [DOCTOR, "doctor", CLINIC],
    [LAB, "lab_staff", CLINIC], [HOSPITAL_ADMIN, "hospital_admin", CLINIC],
    [SYSTEM_ADMIN, "admin"], [STAFF_A, "pharmacy", PHARMACY_A], [STAFF_B, "pharmacy", PHARMACY_B],
  ]) {
    const user = {
      id, role, email: id + "@example.com", name: "Synthetic " + role, status: "active", createdAt: new Date(),
      ...(institutionId ? { institutionId } : {}),
    };
    await store.set("users", id, user);
    sessions[id] = (await createSession(user, { mfa: true })).accessToken;
  }
  for (const id of [CLINIC, PHARMACY_A, PHARMACY_B]) {
    await store.set("institutions", id, {
      id, name: "Synthetic " + id, type: id === CLINIC ? "hospital" : "pharmacy", active: true, verified: true,
    });
  }
  for (const id of [PATIENT, OTHER_PATIENT]) {
    await store.set("patients", id, { id, userId: id, name: "Synthetic patient" });
  }
  await store.set("doctors", DOCTOR, { id: DOCTOR, userId: DOCTOR, institutionId: CLINIC, verified: true });
  await store.set("consents", "plan05_active_grant", {
    patientId: PATIENT, granteeType: "doctor", granteeId: DOCTOR, scope: ["prescriptions", "records"],
    status: "active", grantedAt: new Date(), createdAt: new Date(), expiresAt: new Date(Date.now() + 86_400_000),
  });
  for (const [id, city, status, active, location] of [
    [PHARMACY_A, "Alexandria", "approved", true, { lat: 31.201, lng: 29.921 }],
    [PHARMACY_B, "Cairo", "approved", true, { lat: 30.04, lng: 31.24 }],
    [PHARMACY_PENDING, "Alexandria", "pending", false, { lat: 31.22, lng: 29.91 }],
    [PHARMACY_SUSPENDED, "Cairo", "suspended", false, { lat: 30.05, lng: 31.22 }],
  ]) {
    await store.set("pharmacies", id, {
      id, institutionId: id, name: "Synthetic " + id, city, status, active, location,
      address: "Synthetic address", phone: "01000000000", hours: "Open 24/7",
      // An obsolete synthetic rating must never appear in directory/profile data.
      rating: 4.7, createdAt: new Date(),
    });
  }
});

const manual = () => api.post("/api/prescriptions/manual").set(as(DOCTOR)).send({
  patientId: PATIENT, diagnosis: privateClinicalNote, notes: privateClinicalNote, items: [medicine],
});
const choose = (id, pharmacyId, actor = PATIENT) => {
  const action = api.post(assignedPath(id)).send({ pharmacyId });
  return actor ? action.set(as(actor)) : action;
};
const change = (id, pharmacyId, expectedAssignmentId) =>
  api.patch(assignedPath(id)).set(as(PATIENT)).send({ pharmacyId, expectedAssignmentId });
const move = (order, actor = STAFF_A) => api.patch(orders + "/" + order.id + "/status").set(as(actor)).send({
  assignmentId: order.assignmentId, expectedStatus: order.orderStatus,
});
const inbox = async (actor, params = {}) => (await api.get(orders).query(params).set(as(actor)).expect(200)).body.orders;
const threads = async (actor) => (await api.get(conversations).set(as(actor)).expect(200)).body.conversations;
const alerts = async (actor) => (await api.get(notifications).set(as(actor)).expect(200)).body.items;

async function makeOrder(pharmacyId = PHARMACY_A) {
  const { body: rx } = await manual().expect(201);
  const { body: selected } = await choose(rx.id, pharmacyId).expect(201);
  return selected.order;
}

function expectMinimizedOrder(order) {
  expect(order).toEqual(expect.objectContaining({ id: expect.any(String), status: "confirmed", items: expect.any(Array) }));
  for (const field of ["patientId", "patientName", "diagnosis", "notes", "phone", "linkToken", "linkExpiresAt", "whatsappUrl"]) {
    expect(order).not.toHaveProperty(field);
  }
  expect(JSON.stringify(order)).not.toContain(privateClinicalNote);
}

describe("patient-owned prescription fulfillment", () => {
  it("lists only active approved pharmacies to patients and uses optional location without persisting it", async () => {
    await api.get(directory).expect(401);
    for (const id of [DOCTOR, LAB, HOSPITAL_ADMIN, SYSTEM_ADMIN, STAFF_A]) {
      await api.get(directory).set(as(id)).expect(403);
    }
    const before = await getStore().get("patients", PATIENT);
    const { body } = await api.get(directory).set(as(PATIENT)).expect(200);
    expect(body.pharmacies.map((pharmacy) => pharmacy.id).sort()).toEqual([PHARMACY_A, PHARMACY_B]);
    for (const item of body.pharmacies) {
      expect(item).toEqual(expect.objectContaining({ city: expect.any(String), hours: "24/7", open: true }));
      expect(item.distanceKm == null).toBe(true);
      expect(item).not.toHaveProperty("rating");
      expect(item).not.toHaveProperty("whatsapp");
    }
    const filtered = await api.get(directory).query({ city: "Alexandria" }).set(as(PATIENT)).expect(200);
    expect(filtered.body.pharmacies.map((item) => item.id)).toEqual([PHARMACY_A]);
    await api.get(directory).set(as(PATIENT)).set("X-OneMed-Latitude", "31.23456").expect(400);
    const located = await api.get(directory).set(as(PATIENT))
      .set("X-OneMed-Latitude", "31.23456").set("X-OneMed-Longitude", "29.92345").expect(200);
    expect(located.body.pharmacies[0].id).toBe(PHARMACY_A);
    expect(located.body.pharmacies[0].distanceKm).toBeLessThan(located.body.pharmacies[1].distanceKm);
    expect((await getStore().get("patients", PATIENT)).location).toEqual(before.location);
    const trail = await getStore().query("accessLog", { limit: 100 });
    expect(JSON.stringify(trail.items)).not.toContain("31.23456");
    expect(JSON.stringify(trail.items)).not.toContain("29.92345");
  });

  it("keeps doctor-reviewed prescription publication and retires public fulfillment links without leaking data", async () => {
    const { body: draft } = await api.post("/api/prescriptions").set(as(DOCTOR))
      .send({ patientId: PATIENT, items: [medicine] }).expect(201);
    expect(draft.status).toBe("pending");
    expect(draft).not.toHaveProperty("linkToken");
    const { body: published } = await api.post("/api/prescriptions/" + draft.id + "/confirm").set(as(DOCTOR))
      .send({ confirmed: true, items: [medicine] }).expect(200);
    expect(published).toEqual(expect.objectContaining({ status: "confirmed", extractionStatus: "confirmed" }));
    expect(published).not.toHaveProperty("linkToken");
    expect(published).not.toHaveProperty("linkExpiresAt");
    const { body: read } = await api.get(orderPath(draft.id)).set(as(PATIENT)).expect(200);
    expect(read.order).toEqual(expect.objectContaining({ orderStatus: null, pharmacy: null, assignmentId: null }));
    const retired = "/api/fulfillment/retired-contract-fixture";
    const oldRead = await api.get(retired).expect(410);
    const oldChoose = await api.post(retired + "/select").set(as(PATIENT)).send({ pharmacyId: PHARMACY_A }).expect(410);
    for (const res of [oldRead, oldChoose]) {
      expect(Object.keys(res.body).sort()).toEqual(["message", "requestId"]);
    }
  });

  it("lets only the owner assign a published manual prescription, creating one current order and chat", async () => {
    const { body: rx } = await manual().expect(201);
    expect(rx).toEqual(expect.objectContaining({ status: "confirmed", source: "manual", pharmacyId: null, orderStatus: null }));
    expect(rx).not.toHaveProperty("linkToken");
    await choose(rx.id, PHARMACY_A, null).expect(401);
    await choose(rx.id, PHARMACY_A, DOCTOR).expect(403);
    await api.get(orderPath(rx.id)).set(as(STAFF_A)).expect(403);
    const before = await alerts(STAFF_A);
    const { body } = await choose(rx.id, PHARMACY_A).expect(201);
    expect(body).not.toHaveProperty("whatsappUrl");
    expectMinimizedOrder(body.order);
    expect(body.order).toEqual(expect.objectContaining({
      orderStatus: "received", pharmacy: { id: PHARMACY_A, name: "Synthetic " + PHARMACY_A },
      assignmentId: expect.any(String), conversationId: expect.any(String), canChangePharmacy: true,
    }));
    await choose(rx.id, PHARMACY_B).expect(409);
    expect((await inbox(STAFF_A)).map((row) => row.id)).toContain(rx.id);
    expect((await inbox(STAFF_B)).map((row) => row.id)).not.toContain(rx.id);
    expect((await threads(PATIENT)).map((row) => row.id)).toContain(body.order.conversationId);
    expect((await threads(STAFF_A)).map((row) => row.id)).toContain(body.order.conversationId);
    const delivered = (await alerts(STAFF_A)).filter((item) => !before.some((prior) => prior.id === item.id));
    expect(delivered.some((item) => item.type === "order")).toBe(true);
    expect(JSON.stringify(delivered)).not.toContain(medicine.name);
    expect(JSON.stringify(delivered)).not.toContain(privateClinicalNote);
  });

  it("enforces the owning-patient policy without changing the named synthetic order", async () => {
    const owned = await makeOrder();
    const unrelated = { uid: OTHER_PATIENT, role: "patient" };
    await expect(getOrder(owned.id, unrelated)).rejects.toMatchObject({ status: 403 });
    await expect(assignPharmacy(owned.id, PHARMACY_B, { user: unrelated }, {
      expectedAssignmentId: owned.assignmentId,
    })).rejects.toMatchObject({ status: 403 });
    const allowed = await getOrder(owned.id, { uid: PATIENT, role: "patient" });
    expect(allowed).toEqual(expect.objectContaining({
      assignmentId: owned.assignmentId, conversationId: owned.conversationId, pharmacy: owned.pharmacy,
    }));
  });

  it("keeps one holder and one active conversation when the patient makes two simultaneous choices", async () => {
    const { body: rx } = await manual().expect(201);
    const results = await Promise.all([choose(rx.id, PHARMACY_A), choose(rx.id, PHARMACY_B)]);
    expect(results.map((res) => res.status).sort((a, b) => a - b)).toEqual([201, 409]);
    const successful = results.find((res) => res.status === 201).body.order;
    const { body: current } = await api.get(orderPath(rx.id)).set(as(PATIENT)).expect(200);
    expect(current.order).toEqual(expect.objectContaining({
      pharmacy: successful.pharmacy, assignmentId: successful.assignmentId, conversationId: successful.conversationId,
    }));
    const winner = successful.pharmacy.id === PHARMACY_A ? STAFF_A : STAFF_B;
    const other = winner === STAFF_A ? STAFF_B : STAFF_A;
    expect((await inbox(winner)).filter((row) => row.id === rx.id)).toHaveLength(1);
    expect((await inbox(other)).filter((row) => row.id === rx.id)).toHaveLength(0);
    expect((await threads(PATIENT)).filter((row) => row.orderId === rx.id).map((row) => row.id))
      .toEqual([successful.conversationId]);
    const query = { where: [{ field: "orderId", op: "==", value: rx.id }] };
    const store = getStore();
    expect((await store.query("pharmacyAssignments", query)).items.map((row) => row.id)).toEqual([successful.assignmentId]);
    expect((await store.query("conversations", query)).items.map((row) => row.id)).toEqual([successful.conversationId]);
  });

  it("switches before handover, revokes the former ordinary thread, and creates a clean thread on return", async () => {
    const initial = await makeOrder();
    const progressed = (await move(initial).expect(200)).body.order;
    expect(progressed.orderStatus).toBe("verifying");
    await api.post(messagePath(initial.conversationId)).set(as(PATIENT)).send({ text: oldThreadText }).expect(201);
    const formerThread = await api.get(messagePath(initial.conversationId)).set(as(STAFF_A)).expect(200);
    expect(formerThread.body.messages.map((row) => row.text)).toContain(oldThreadText);

    await change(initial.id, PHARMACY_A, initial.assignmentId).expect(400);
    await change(initial.id, PHARMACY_SUSPENDED, initial.assignmentId).expect(400);
    const patientAlerts = await alerts(PATIENT);
    const newPharmacyAlerts = await alerts(STAFF_B);
    const { body } = await change(initial.id, PHARMACY_B, initial.assignmentId).expect(200);
    const switched = body.order;
    expect(switched.orderStatus).toBe("received");
    expect(switched.assignmentId).not.toBe(initial.assignmentId);
    expect(switched.conversationId).not.toBe(initial.conversationId);
    expectMinimizedOrder(switched);
    expect((await inbox(STAFF_A)).map((row) => row.id)).not.toContain(initial.id);
    expect((await inbox(STAFF_B)).map((row) => row.id)).toContain(initial.id);
    expect((await threads(STAFF_A)).map((row) => row.id)).not.toContain(initial.conversationId);
    await api.get(messagePath(initial.conversationId)).set(as(STAFF_A)).expect(403);
    const fresh = await api.get(messagePath(switched.conversationId)).set(as(STAFF_B)).expect(200);
    expect(fresh.body.messages).toEqual([]);
    const store = getStore();
    const archived = await store.get("pharmacyAssignments", initial.assignmentId);
    expect(archived).toEqual(expect.objectContaining({
      state: "superseded", pharmacyId: PHARMACY_A, orderStatus: "verifying", conversationId: initial.conversationId,
    }));
    expect((await store.get("prescriptions", initial.id)).previousPharmacyId).toBe(PHARMACY_A);

    const patientNew = (await alerts(PATIENT)).filter((item) => !patientAlerts.some((prior) => prior.id === item.id));
    const pharmacyNew = (await alerts(STAFF_B)).filter((item) => !newPharmacyAlerts.some((prior) => prior.id === item.id));
    for (const delivered of [patientNew, pharmacyNew]) {
      expect(delivered.some((item) => item.type === "order")).toBe(true);
      expect(JSON.stringify(delivered)).not.toContain(medicine.name);
      expect(JSON.stringify(delivered)).not.toContain(oldThreadText);
    }
    const trail = await getStore().query("accessLog", {
      where: [{ field: "action", op: "==", value: "pharmacy_changed" }], limit: 20,
    });
    expect(trail.items.length).toBeGreaterThan(0);
    expect(JSON.stringify(trail.items)).not.toContain(oldThreadText);

    await change(initial.id, PHARMACY_A, initial.assignmentId).expect(409);
    const returned = (await change(initial.id, PHARMACY_A, switched.assignmentId).expect(200)).body.order;
    expect(returned.assignmentId).not.toBe(initial.assignmentId);
    expect(returned.assignmentId).not.toBe(switched.assignmentId);
    expect(returned.conversationId).not.toBe(initial.conversationId);
    expect(returned.conversationId).not.toBe(switched.conversationId);
    const reopened = await api.get(messagePath(returned.conversationId)).set(as(STAFF_A)).expect(200);
    expect(reopened.body.messages).toEqual([]);
    await api.get(messagePath(initial.conversationId)).set(as(STAFF_A)).expect(403);
  });

  it("enforces assignment and expected-state guards, and stops reassigning or cancelling at handover", async () => {
    let current = await makeOrder();
    const initial = current;
    await move(initial, STAFF_B).expect(403);
    current = (await move(current).expect(200)).body.order;
    expect(current.orderStatus).toBe("verifying");
    await move(initial).expect(409);
    for (const next of ["preparing", "ready", "handed_over"]) {
      current = (await move(current).expect(200)).body.order;
      expect(current.orderStatus).toBe(next);
      expectMinimizedOrder(current);
    }
    await change(current.id, PHARMACY_B, current.assignmentId).expect(409);
    await api.post(orders + "/" + current.id + "/cancel").set(as(STAFF_A)).send({
      assignmentId: current.assignmentId, expectedStatus: "handed_over", reason: "Synthetic late cancellation",
    }).expect(409);
    current = (await move(current).expect(200)).body.order;
    expect(current.orderStatus).toBe("completed");
    await change(current.id, PHARMACY_B, current.assignmentId).expect(409);
    await move(current).expect(409);
  });

  it("requires a reason to cancel and keeps terminal orders out of an active filtered inbox", async () => {
    const current = await makeOrder();
    const other = await makeOrder();
    await makeOrder();
    const cancel = (reason) => api.post(orders + "/" + current.id + "/cancel").set(as(STAFF_A)).send({
      assignmentId: current.assignmentId, expectedStatus: current.orderStatus, ...(reason ? { reason } : {}),
    });
    await cancel().expect(400);
    const stopped = (await cancel("Synthetic cancellation reason").expect(200)).body.order;
    expect(stopped.orderStatus).toBe("cancelled");
    await change(current.id, PHARMACY_B, current.assignmentId).expect(409);
    await move(stopped).expect(409);
    const received = await inbox(STAFF_A, { status: "received" });
    expect(received.every((row) => row.orderStatus === "received")).toBe(true);
    expect(received.map((row) => row.id)).toContain(other.id);
    expect(received.map((row) => row.id)).not.toContain(current.id);
    const cancelled = await inbox(STAFF_A, { status: "cancelled" });
    expect(cancelled.map((row) => row.id)).toContain(current.id);
    const page = (await api.get(orders).query({ status: "received", limit: 1 }).set(as(STAFF_A)).expect(200)).body;
    expect(page.orders).toHaveLength(1);
    expect(page.nextCursor).toEqual(expect.any(String));
    expect(page.nextCursor.length).toBeGreaterThan(0);
    const nextPage = (await api.get(orders).query({
      status: "received", limit: 1, startAfter: page.nextCursor,
    }).set(as(STAFF_A)).expect(200)).body;
    expect(nextPage.orders).toHaveLength(1);
    expect(nextPage.orders[0].id).not.toBe(page.orders[0].id);
    const audit = await getStore().query("accessLog", {
      where: [{ field: "action", op: "==", value: "order_cancelled" }], limit: 20,
    });
    expect(audit.items.length).toBeGreaterThan(0);
    expect(JSON.stringify(audit.items)).not.toContain("Synthetic cancellation reason");
    await api.get(orders).set(as(PATIENT)).expect(403);
    await api.get(orders).expect(401);
    await api.get(conversations).expect(401);
  });

  it("maintains patient-doctor messages from an active care relationship", async () => {
    const { body: thread } = await api.post(conversations).set(as(PATIENT))
      .send({ patientId: PATIENT, otherUserId: DOCTOR }).expect(201);
    const text = "Synthetic follow-up about an existing appointment.";
    await api.post(messagePath(thread.id)).set(as(PATIENT)).send({ text }).expect(201);
    const clinician = await api.get(messagePath(thread.id)).set(as(DOCTOR)).expect(200);
    expect(clinician.body.messages.map((row) => row.text)).toContain(text);
    expect((await alerts(DOCTOR)).some((item) => item.type === "message")).toBe(true);
  });

  it("keeps the patient's saved preference from routing a later prescription automatically", async () => {
    const preferred = "/api/fulfillment/preferred/current";
    await api.patch(preferred).set(as(DOCTOR)).send({ pharmacyId: PHARMACY_A }).expect(403);
    await api.patch(preferred).set(as(PATIENT)).send({ pharmacyId: PHARMACY_A }).expect(200);
    const saved = await api.get(preferred).set(as(PATIENT)).expect(200);
    expect(saved.body.pharmacyId).toBe(PHARMACY_A);
    try {
      const { body: rx } = await manual().expect(201);
      const { body: current } = await api.get(orderPath(rx.id)).set(as(PATIENT)).expect(200);
      expect(current.order).toEqual(expect.objectContaining({ orderStatus: null, pharmacy: null, assignmentId: null }));
      const { body: selected } = await choose(rx.id, PHARMACY_B).expect(201);
      expect(selected.order.pharmacy.id).toBe(PHARMACY_B);
    } finally {
      await api.patch(preferred).set(as(PATIENT)).send({ pharmacyId: null }).expect(200);
    }
  });

  it("lets pharmacy staff manage their own office hours without ratings or external contact links", async () => {
    const profile = "/api/pharmacy/profile";
    const before = await api.get(profile).set(as(STAFF_A)).expect(200);
    expect(before.body.id).toBe(PHARMACY_A);
    try {
      const after = await api.patch(profile).set(as(STAFF_A)).send({ hours: "09:00 - 22:00" }).expect(200);
      expect(after.body).toEqual(expect.objectContaining({ id: PHARMACY_A, hours: "09:00 - 22:00" }));
      expect(after.body).not.toHaveProperty("rating");
      expect(after.body).not.toHaveProperty("whatsapp");
      expect(after.body).not.toHaveProperty("institutionId");
    } finally {
      await api.patch(profile).set(as(STAFF_A)).send({ hours: "24/7" }).expect(200);
    }
  });

  it("uses Cairo hours, handles overnight closing and never invents unknown hours", () => {
    const midnight = new Date("2026-01-05T22:00:00Z");
    expect(isOpen("Open 24/7", midnight)).toBe(true);
    expect(isOpen("8:00 - 22:00", midnight)).toBe(false);
    expect(isOpen("21:00 - 04:00", midnight)).toBe(true);
    expect(isOpen("By appointment", midnight)).toBeNull();
  });
});
