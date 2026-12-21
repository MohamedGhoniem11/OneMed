import { expect, it } from "vitest";
import {
  ASSIGNMENT_STATE, ORDER_STATUS, ORDER_STATUSES, canChangePharmacy, nextOrderStatus,
} from "../../src/constants/pharmacy-order.js";

it("advances only through the documented handover and completion sequence", () => {
  const seen = [];
  let status = ORDER_STATUS.RECEIVED;
  while (status !== null) {
    seen.push(status);
    status = nextOrderStatus(status);
  }
  expect(seen).toEqual([
    ORDER_STATUS.RECEIVED, ORDER_STATUS.VERIFYING, ORDER_STATUS.PREPARING,
    ORDER_STATUS.READY, ORDER_STATUS.HANDED_OVER, ORDER_STATUS.COMPLETED,
  ]);
  expect(ORDER_STATUSES).toEqual([...seen, ORDER_STATUS.CANCELLED]);
  expect(nextOrderStatus(ORDER_STATUS.CANCELLED)).toBeNull();
  expect(nextOrderStatus(null)).toBeNull();
});

it("allows changes only before handover and distinguishes old from current assignments", () => {
  expect(ORDER_STATUSES.filter(canChangePharmacy)).toEqual([
    ORDER_STATUS.RECEIVED, ORDER_STATUS.VERIFYING, ORDER_STATUS.PREPARING, ORDER_STATUS.READY,
  ]);
  expect(canChangePharmacy(null)).toBe(false);
  expect(ASSIGNMENT_STATE.CURRENT).not.toBe(ASSIGNMENT_STATE.SUPERSEDED);
});
