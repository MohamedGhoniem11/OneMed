import { randomUUID } from "node:crypto";
import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";
import { auditRequest } from "./audit.service.js";
import { notify } from "./notification.service.js";
import { getForUser, isApprovedPharmacy } from "./pharmacy.service.js";
import { orderConversation } from "./order-conversation.js";
import { PRESCRIPTION_STATUS } from "../schemas/prescription.schema.js";
import {
  ASSIGNMENT_STATE, ORDER_STATUS, canChangePharmacy, nextOrderStatus,
} from "../constants/pharmacy-order.js";

const RX = "prescriptions";
const ASSIGNMENTS = "pharmacyAssignments";
const PHARMACIES = "pharmacies";
const CONVERSATIONS = "conversations";
const USERS = "users";
const conf = PRESCRIPTION_STATUS.CONFIRMED;
const supportReview = () => httpError(409, "This order needs review. Contact OneMed support.");

const isConfirmed = (rx) => rx?.status === conf;
const isAssigned = (rx) => Boolean(rx?.pharmacyId || rx?.currentAssignmentId || rx?.orderStatus || rx?.conversationId);
const eligibleActor = (actor, role) => actor?.status === "active" && actor.role === role;

function requireRole(user, role) {
  if (user?.role !== role) throw httpError(403, "Forbidden");
}

function requireOwnedPrescription(rx, patientId) {
  if (!rx) throw httpError(404, "Prescription not found");
  if (rx.patientId !== patientId) throw httpError(403, "Forbidden");
  if (!isConfirmed(rx)) throw httpError(409, "Only a confirmed prescription can be fulfilled");
}

function consistentAssignment(rx, assignment) {
  return assignment?.id === rx.currentAssignmentId && assignment.state === ASSIGNMENT_STATE.CURRENT
    && assignment.orderId === rx.id && assignment.patientId === rx.patientId && assignment.pharmacyId === rx.pharmacyId
    && assignment.conversationId === rx.conversationId && assignment.orderStatus === rx.orderStatus;
}

function consistentConversation(rx, thread) {
  return thread?.id === rx.conversationId && thread.role === "pharmacy" && thread.orderId === rx.id
    && thread.assignmentId === rx.currentAssignmentId && thread.patientId === rx.patientId
    && thread.pharmacyId === rx.pharmacyId && !thread.closedAt;
}

function medicinesOf(prescription) {
  const items = Array.isArray(prescription.items) ? prescription.items
    : Array.isArray(prescription.medicines) ? prescription.medicines : [];
  return items.map((medicine) => ({
    name: medicine.name || "",
    dose: medicine.dose || medicine.dosage || "",
    dosage: medicine.dosage || medicine.dose || "",
    frequency: medicine.frequency || "",
    duration: medicine.duration || "",
    instructions: medicine.instructions || "",
  }));
}

/** Never return national identifiers, clinician notes, historical threads or bearer links. */
function orderView(rx, assignment = null, pharmacy = null, { actor = "patient" } = {}) {
  const canSwitch = Boolean(assignment) && canChangePharmacy(rx.orderStatus);
  return {
    id: rx.id,
    status: rx.status,
    orderStatus: rx.orderStatus || null,
    assignmentId: assignment?.id || null,
    conversationId: assignment?.conversationId || null,
    pharmacy: rx.pharmacyId ? { id: rx.pharmacyId, name: pharmacy?.name || rx.pharmacyName || "" } : null,
    date: rx.confirmedAt || rx.date || rx.createdAt || null,
    updatedAt: rx.updatedAt || null,
    items: medicinesOf(rx),
    canChangePharmacy: actor === "patient" && canSwitch,
    canAdvance: actor === "pharmacy" && Boolean(assignment) && Boolean(nextOrderStatus(rx.orderStatus)),
    canCancel: actor === "pharmacy" && canSwitch,
    cancellationReason: assignment?.cancellationReason || null,
  };
}

export async function getOrder(prescriptionId, user) {
  requireRole(user, "patient");
  const store = getStore();
  const rx = await store.get(RX, prescriptionId);
  requireOwnedPrescription(rx, user.uid);
  if (!isAssigned(rx)) return orderView(rx);
  if (!rx.currentAssignmentId || !rx.conversationId || !rx.pharmacyId) throw supportReview();
  const [assignment, thread] = await Promise.all([
    store.get(ASSIGNMENTS, rx.currentAssignmentId), store.get(CONVERSATIONS, rx.conversationId),
  ]);
  if (!consistentAssignment(rx, assignment) || !consistentConversation(rx, thread)) throw supportReview();
  return orderView(rx, assignment);
}

export async function preferred(patientId) {
  const patient = await getStore().get("patients", patientId);
  return { pharmacyId: patient?.preferredPharmacyId || null };
}

export async function setPreferred(pharmacyId, req) {
  requireRole(req.user, "patient");
  const store = getStore();
  if (pharmacyId !== null && !isApprovedPharmacy(await store.get(PHARMACIES, pharmacyId))) {
    throw httpError(400, "Pharmacy is not available");
  }
  await store.update("patients", req.user.uid, { preferredPharmacyId: pharmacyId });
  await auditRequest(req, {
    action: "preferred_pharmacy_changed", resourceType: "pharmacy",
    resourceId: pharmacyId, patientId: req.user.uid,
  });
  return { pharmacyId };
}

export async function notifyPharmacy(pharmacy, title, type) {
  if (!pharmacy?.institutionId || !isApprovedPharmacy(pharmacy)) return;
  const { items } = await getStore().query(USERS, {
    where: [
      { field: "institutionId", op: "==", value: pharmacy.institutionId },
      { field: "role", op: "==", value: "pharmacy" },
      { field: "status", op: "==", value: "active" },
    ],
  });
  await Promise.all(items.map((user) => notify({
    userId: user.id, title, body: "Check your OneMed inbox.", type, inAppOnly: true,
  })));
}

async function notifyPatient(userId, title) {
  await notify({
    userId, title, body: "Open OneMed to view your order.", type: "order", inAppOnly: true,
  });
}

function checkSelection(rx, pharmacyId, expectedAssignmentId, switching) {
  if (isAssigned(rx) && (!rx.currentAssignmentId || !rx.conversationId || !rx.pharmacyId || !rx.orderStatus)) {
    throw supportReview();
  }
  if (!switching) {
    if (isAssigned(rx)) throw httpError(409, "A pharmacy is already assigned");
    return;
  }
  if (rx.currentAssignmentId !== expectedAssignmentId || !canChangePharmacy(rx.orderStatus)) {
    throw httpError(409, "The order cannot be changed in its current state. Refresh the order.");
  }
  if (rx.pharmacyId === pharmacyId) throw httpError(400, "Choose a different pharmacy");
}

export async function assignPharmacy(prescriptionId, pharmacyId, req, { expectedAssignmentId } = {}) {
  requireRole(req.user, "patient");
  const store = getStore();
  const switching = expectedAssignmentId !== undefined;
  const initial = await store.get(RX, prescriptionId);
  requireOwnedPrescription(initial, req.user.uid);
  checkSelection(initial, pharmacyId, expectedAssignmentId, switching);

  const now = new Date();
  const assignmentId = randomUUID();
  const thread = orderConversation({ patientId: req.user.uid, pharmacyId, orderId: prescriptionId, assignmentId, now });
  const refs = [
    [RX, prescriptionId], [PHARMACIES, pharmacyId], [USERS, req.user.uid],
    [ASSIGNMENTS, assignmentId], [CONVERSATIONS, thread.id],
  ];
  if (switching) refs.push([ASSIGNMENTS, initial.currentAssignmentId], [CONVERSATIONS, initial.conversationId]);

  const [rx, pharmacy, , assignment] = await store.patchTogether(refs, (current, target, patient, newAssignment, newThread, previous, previousThread) => {
    requireOwnedPrescription(current, req.user.uid);
    if (!eligibleActor(patient, "patient")) throw httpError(403, "Forbidden");
    checkSelection(current, pharmacyId, expectedAssignmentId, switching);
    if (switching && (!consistentAssignment(current, previous) || !consistentConversation(current, previousThread))) {
      throw supportReview();
    }
    if (!isApprovedPharmacy(target)) throw httpError(400, "Pharmacy is not available");
    if (newAssignment || newThread) throw httpError(409, "An assignment already exists. Refresh the order.");

    return [
      {
        pharmacyId, pharmacyName: target.name, currentAssignmentId: assignmentId, conversationId: thread.id,
        previousPharmacyId: switching ? current.pharmacyId : null,
        orderStatus: ORDER_STATUS.RECEIVED, updatedAt: now,
      },
      null,
      null,
      {
        orderId: prescriptionId, patientId: req.user.uid, pharmacyId, conversationId: thread.id,
        state: ASSIGNMENT_STATE.CURRENT, orderStatus: ORDER_STATUS.RECEIVED, assignedAt: now, updatedAt: now,
      },
      thread.data,
      ...(switching ? [
        { state: ASSIGNMENT_STATE.SUPERSEDED, supersededAt: now, updatedAt: now },
        { closedAt: now, updatedAt: now },
      ] : []),
    ];
  });

  req.patientId = rx.patientId;
  await auditRequest(req, {
    action: switching ? "pharmacy_changed" : "pharmacy_selected",
    resourceType: "prescription", resourceId: prescriptionId, patientId: rx.patientId,
    metadata: { from: initial.orderStatus || null, to: rx.orderStatus },
  });
  await Promise.all([
    notifyPharmacy(pharmacy, "New OneMed order", "order"),
    notifyPatient(rx.patientId, switching ? "Your order assignment changed" : "Your order was assigned"),
  ]);
  return orderView(rx, assignment, pharmacy);
}

export async function ordersFor(user, { status, limit, startAfter } = {}) {
  requireRole(user, "pharmacy");
  const pharmacy = await getForUser(user);
  if (!pharmacy) throw httpError(403, "Pharmacy not available");
  const store = getStore();
  const where = [
    { field: "pharmacyId", op: "==", value: pharmacy.id },
    { field: "state", op: "==", value: ASSIGNMENT_STATE.CURRENT },
    ...(status ? [{ field: "orderStatus", op: "==", value: status }] : []),
  ];
  if (startAfter) {
    const cursor = await store.get(ASSIGNMENTS, startAfter);
    if (cursor?.pharmacyId !== pharmacy.id || cursor.state !== ASSIGNMENT_STATE.CURRENT
        || (status && cursor.orderStatus !== status)) throw httpError(400, "Invalid order cursor; refresh the inbox");
  }
  // Page authoritative assignments, not legacy pointerless prescriptions,
  // and recheck each current prescription before projecting medicines.
  const page = await store.query(ASSIGNMENTS, {
    where,
    orderBy: [{ field: "updatedAt", direction: "desc" }],
    limit,
    startAfter,
  });
  const candidates = page.items.filter((assignment) => typeof assignment.orderId === "string" && assignment.orderId);
  const prescriptions = await store.getMany(RX, candidates.map((assignment) => assignment.orderId));
  const orders = candidates.flatMap((assignment, i) => {
    const rx = prescriptions[i];
    return isConfirmed(rx) && consistentAssignment(rx, assignment)
      ? [orderView(rx, assignment, pharmacy, { actor: "pharmacy" })] : [];
  });
  return { orders, nextCursor: page.nextCursor };
}

async function moveOrder(id, req, { assignmentId, expectedStatus, reason }, cancel) {
  requireRole(req.user, "pharmacy");
  const pharmacy = await getForUser(req.user);
  if (!pharmacy) throw httpError(403, "Pharmacy not available");
  const now = new Date();
  const [rx, activePharmacy, , assignment] = await getStore().patchTogether([
    [RX, id], [PHARMACIES, pharmacy.id], [USERS, req.user.uid], [ASSIGNMENTS, assignmentId],
  ], (current, target, actor, orderAssignment) => {
    if (!current) throw httpError(404, "Prescription not found");
    if (!isConfirmed(current) || current.pharmacyId !== pharmacy.id
        || !isApprovedPharmacy(target) || !eligibleActor(actor, "pharmacy")
        || !actor.institutionId || actor.institutionId !== target.institutionId) {
      throw httpError(403, "Forbidden");
    }
    if (!current.currentAssignmentId || !current.conversationId) throw supportReview();
    if (current.currentAssignmentId !== assignmentId || current.orderStatus !== expectedStatus) {
      throw httpError(409, "The order has changed. Refresh the inbox.");
    }
    if (!consistentAssignment(current, orderAssignment)) throw supportReview();

    const next = cancel
      ? canChangePharmacy(current.orderStatus) && ORDER_STATUS.CANCELLED
      : nextOrderStatus(current.orderStatus);
    if (!next) throw httpError(409, "The order cannot advance or be cancelled in its current state.");
    return [
      { orderStatus: next, previousOrderStatus: current.orderStatus, updatedAt: now },
      null,
      null,
      { orderStatus: next, updatedAt: now, ...(cancel ? { cancellationReason: reason, cancelledAt: now } : {}) },
    ];
  });
  req.patientId = rx.patientId;
  await auditRequest(req, {
    action: cancel ? "order_cancelled" : "order_status_changed", resourceType: "prescription",
    resourceId: id, patientId: rx.patientId, metadata: { from: expectedStatus, to: rx.orderStatus },
  });
  await notifyPatient(rx.patientId, "Your order status changed");
  return orderView(rx, assignment, activePharmacy, { actor: "pharmacy" });
}

export const advanceOrder = (id, req, data) => moveOrder(id, req, data, false);
export const cancelOrder = (id, req, data) => moveOrder(id, req, data, true);
