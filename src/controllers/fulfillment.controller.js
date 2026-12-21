import * as service from "../services/fulfillment.service.js";
import { validate } from "../utils/schema.js";
import {
  orderIdSchema, selectPharmacySchema, changePharmacySchema,
} from "../schemas/fulfillment.schema.js";

const send = (fn, status = 200) => async (req, res, next) => {
  try {
    res.set("Cache-Control", "private, no-store");
    res.status(status).json(await fn(req));
  } catch (error) { next(error); }
};

const orderId = (req) => validate(orderIdSchema, req.params).prescriptionId;

export const getOrder = send(async (req) => {
  const order = await service.getOrder(orderId(req), req.user);
  req.patientId = req.user.uid;
  return { order };
});

export const select = send(async (req) => {
  const { pharmacyId } = validate(selectPharmacySchema, req.body);
  return { order: await service.assignPharmacy(orderId(req), pharmacyId, req) };
}, 201);

export const change = send(async (req) => {
  const { pharmacyId, expectedAssignmentId } = validate(changePharmacySchema, req.body);
  return { order: await service.assignPharmacy(orderId(req), pharmacyId, req, { expectedAssignmentId }) };
});

export const preferred = send((req) => service.preferred(req.user.uid));
export const setPreferred = send((req) => {
  const pharmacyId = req.body?.pharmacyId === null ? null : validate(selectPharmacySchema, req.body).pharmacyId;
  return service.setPreferred(pharmacyId, req);
});

export function retired(req, res) {
  res.set("Cache-Control", "no-store").status(410).json({
    message: "This fulfillment link has been retired. Sign in to view your prescriptions.",
    requestId: req.id,
  });
}
