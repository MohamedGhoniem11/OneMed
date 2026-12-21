import { auditRequest } from "../services/audit.service.js";
import * as orders from "../services/fulfillment.service.js";
import { ORDER_STATUSES } from "../constants/pharmacy-order.js";
import { validate } from "../utils/schema.js";
import { parseLimit } from "../utils/query.js";
import { listOrderSchema, orderCancellationSchema, orderIdSchema, orderStatusSchema } from "../schemas/fulfillment.schema.js";
import { getForUser, listPharmacies, pharmacyProfileView, updateProfile } from "../services/pharmacy.service.js";
import { parseDirectoryRequest } from "../schemas/pharmacy.schema.js";
import { httpError } from "../utils/http-error.js";

const send = (fn) => async (req, res, next) => {
  res.set("Cache-Control", "no-store");
  try { res.json(await fn(req)); } catch (error) { next(error); }
};

const idFrom = (req) => validate(orderIdSchema, { prescriptionId: req.params.id }).prescriptionId;
const statusInput = orderStatusSchema(ORDER_STATUSES);
const cancellationInput = orderCancellationSchema(ORDER_STATUSES);
const listInput = listOrderSchema(ORDER_STATUSES);

export const ordersList = send(async (req) => {
  const { status, startAfter } = validate(listInput, req.query);
  const result = await orders.ordersFor(req.user, { status, startAfter, limit: parseLimit(req.query.limit) });
  await auditRequest(req, { action: "pharmacy_orders_read", resourceType: "pharmacy", resourceId: req.user.institutionId });
  return result;
});
export const advance = send(async (req) => {
  const input = validate(statusInput, req.body);
  return { order: await orders.advanceOrder(idFrom(req), req, input) };
});
export const cancel = send(async (req) => {
  const input = validate(cancellationInput, req.body);
  return { order: await orders.cancelOrder(idFrom(req), req, input) };
});

export async function directory(req, res, next) {
  res.set("Cache-Control", "no-store");
  try {
    if (req.user?.role !== "patient") throw httpError(403, "Forbidden");
    const options = parseDirectoryRequest(req.query, {
      latitude: req.get("X-OneMed-Latitude"),
      longitude: req.get("X-OneMed-Longitude"),
    });
    res.json({ pharmacies: await listPharmacies(options) });
  } catch (error) { next(error); }
}

export const profile = send(async (req) => {
  const pharmacy = await getForUser(req.user);
  if (!pharmacy) throw httpError(403, "Pharmacy profile is unavailable");
  return pharmacyProfileView(pharmacy);
});

export const update = send((req) => updateProfile(req.user, req.body));
