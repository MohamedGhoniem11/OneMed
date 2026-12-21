import request from "supertest";
import { expect, it } from "vitest";
import app from "../../src/app.js";
import { ASSIGNMENT_STATE, ORDER_STATUS } from "../../src/constants/pharmacy-order.js";
import { createSession } from "../../src/services/session.service.js";
import { getStore } from "../../src/store/index.js";

it("pages current pharmacy assignments even when legacy orders are newer", async () => {
  const store = getStore();
  const pharmacyId = "synthetic-paged-pharmacy";
  const operator = {
    id: "synthetic-pharmacy-operator", status: "active", role: "pharmacy",
    email: "pharmacy-operator@example.com", institutionId: pharmacyId,
  };
  await store.set("users", operator.id, operator);
  await store.set("pharmacies", pharmacyId, { name: "Synthetic Pharmacy", institutionId: pharmacyId, active: true, status: "approved" });
  for (const [id, updatedAt, orderStatus] of [
    ["first-order", "2026-06-01T10:30:00.000Z", ORDER_STATUS.RECEIVED],
    ["second-order", "2026-06-01T10:20:00.000Z", ORDER_STATUS.COMPLETED],
  ]) {
    const assignmentId = id + "-assignment";
    const conversationId = id + "-conversation";
    const patientId = "synthetic-list-patient";
    await store.set("prescriptions", id, {
      patientId, pharmacyId, status: "confirmed", orderStatus, currentAssignmentId: assignmentId, conversationId,
      items: [{ name: "Synthetic Item" }], updatedAt,
    });
    await store.set("pharmacyAssignments", assignmentId, {
      patientId, pharmacyId, orderId: id, conversationId,
      state: ASSIGNMENT_STATE.CURRENT, orderStatus, updatedAt,
    });
  }
  await store.set("prescriptions", "legacy-order", {
    patientId: "synthetic-legacy-patient", pharmacyId, status: "confirmed",
    orderStatus: ORDER_STATUS.RECEIVED, updatedAt: "2026-06-02T10:00:00.000Z",
  });
  const session = await createSession(operator);
  const api = request(app);
  const auth = { Authorization: "Bearer " + session.accessToken };
  const first = await api.get("/api/pharmacy/orders").query({ limit: 1 }).set(auth).expect(200);
  expect(first.body.orders.map(({ id }) => id)).toEqual(["first-order"]);
  expect(first.body.nextCursor).toBe("first-order-assignment");
  expect(first.body.orders[0]).not.toHaveProperty("patientId");

  const second = await api.get("/api/pharmacy/orders")
    .query({ limit: 1, startAfter: first.body.nextCursor }).set(auth).expect(200);
  expect(second.body.orders.map(({ id }) => id)).toEqual(["second-order"]);
  expect(second.body.nextCursor).toBeNull();

  const filtered = await api.get("/api/pharmacy/orders").query({ status: ORDER_STATUS.COMPLETED }).set(auth).expect(200);
  expect(filtered.body.orders.map(({ id }) => id)).toEqual(["second-order"]);
});
