// Prescriptions are clinical documents. A patient's pharmacy assignment is separate.
export const PRESCRIPTION_STATUS = Object.freeze({ PENDING: "pending", CONFIRMED: "confirmed", DISCARDED: "discarded" });
export const EXTRACTION_STATUS = Object.freeze({ PENDING: "pending", EXTRACTED: "extracted", CONFIRMED: "confirmed" });

export const medicineSchema = {
  type: "object",
  fields: {
    name: { type: "string", required: true, max: 120 },
    dose: { type: "string", max: 80 },
    dosage: { type: "string", max: 80 },
    frequency: { type: "string", max: 80 },
    duration: { type: "string", max: 80 },
    instructions: { type: "string", max: 300 },
    notes: { type: "string", max: 300 },
    confidence: { type: "number", min: 0, max: 100 },
  },
};

export const prescriptionSchema = {
  collection: "prescriptions",
  fields: {
    patientId: { type: "string", required: true, max: 160, pattern: /^[^/\s]+$/ },
    doctorId: { type: "string", readOnly: true },
    patientName: { readOnly: true, type: "string", max: 100 },
    doctorName: { readOnly: true, type: "string", max: 100 },
    diagnosis: { type: "string", max: 500 },
    items: { type: "array", required: true, min: 1, max: 50, of: medicineSchema },
    notes: { type: "string", max: 1000 },
    extractionStatus: { type: "string", enum: [EXTRACTION_STATUS.PENDING, EXTRACTION_STATUS.EXTRACTED] },
    extractionConfidence: { type: "number", min: 0, max: 100 },
    reason: { type: "string", max: 500 },
    createdAt: { type: "timestamp", readOnly: true },
    updatedAt: { type: "timestamp", readOnly: true },
  },
};

export const confirmSchema = {
  fields: {
    confirmed: { type: "boolean", required: true },
    items: { type: "array", required: true, min: 1, max: 50, of: medicineSchema },
  },
};

const { confidence: _extractionConfidence, ...prescriberFields } = medicineSchema.fields;
export const manualPrescriptionSchema = {
  fields: {
    patientId: prescriptionSchema.fields.patientId,
    diagnosis: prescriptionSchema.fields.diagnosis,
    reason: prescriptionSchema.fields.reason,
    notes: prescriptionSchema.fields.notes,
    items: {
      ...prescriptionSchema.fields.items,
      of: {
        type: "object",
        fields: {
          ...prescriberFields,
          frequency: { ...prescriberFields.frequency, required: true },
          duration: { ...prescriberFields.duration, required: true },
        },
      },
    },
  },
};
