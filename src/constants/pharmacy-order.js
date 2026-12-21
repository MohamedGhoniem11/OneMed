export const ORDER_STATUS = Object.freeze({
  RECEIVED: "received",
  VERIFYING: "verifying",
  PREPARING: "preparing",
  READY: "ready",
  HANDED_OVER: "handed_over",
  COMPLETED: "completed",
  CANCELLED: "cancelled",
});

const FLOW = [
  ORDER_STATUS.RECEIVED, ORDER_STATUS.VERIFYING, ORDER_STATUS.PREPARING,
  ORDER_STATUS.READY, ORDER_STATUS.HANDED_OVER, ORDER_STATUS.COMPLETED,
];
export const ORDER_STATUSES = Object.freeze([...FLOW, ORDER_STATUS.CANCELLED]);

export const ASSIGNMENT_STATE = Object.freeze({ CURRENT: "current", SUPERSEDED: "superseded" });

export function canChangePharmacy(status) {
  const i = FLOW.indexOf(status);
  return i >= 0 && i < FLOW.indexOf(ORDER_STATUS.HANDED_OVER);
}

export function nextOrderStatus(status) {
  const i = FLOW.indexOf(status);
  return i < 0 ? null : FLOW[i + 1] || null;
}
