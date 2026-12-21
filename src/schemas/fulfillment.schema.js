const id = { type: "string", required: true, max: 160, pattern: /^[A-Za-z0-9_-]+$/, message: "Invalid identifier" };
const pharmacy = { ...id, max: 80 };

export const orderIdSchema = { fields: { prescriptionId: id } };
export const selectPharmacySchema = { fields: { pharmacyId: pharmacy } };
export const changePharmacySchema = { fields: { pharmacyId: pharmacy, expectedAssignmentId: id } };

export function orderStatusSchema(statuses) {
  return {
    fields: {
      assignmentId: id,
      expectedStatus: { type: "string", required: true, enum: statuses },
    },
  };
}

export function orderCancellationSchema(statuses) {
  return {
    fields: {
      ...orderStatusSchema(statuses).fields,
      reason: { type: "string", required: true, min: 3, max: 240 },
    },
  };
}

export function listOrderSchema(statuses) {
  return {
    fields: {
      status: { type: "string", enum: statuses },
      startAfter: { ...id, required: false },
    },
  };
}
