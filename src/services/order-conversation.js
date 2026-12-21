import { randomUUID } from "node:crypto";

/** Build a private, empty thread for one immutable pharmacy assignment. */
export function orderConversation({ id = randomUUID(), patientId, pharmacyId, orderId, assignmentId, now = new Date() }) {
  return {
    id,
    data: {
      role: "pharmacy", patientId, pharmacyId, orderId, assignmentId,
      createdAt: now, updatedAt: now, sentByPatient: 0, sentByStaff: 0,
      receipts: [], hiddenFor: [],
    },
  };
}
