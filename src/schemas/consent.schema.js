export const CONSENT_SCOPES = Object.freeze([
  "demographics",
  "records",
  "prescriptions",
  "emergency",
]);

export const HOSPITAL_RECORDS_POLICY = "assigned_hospital_records_v1";

// consents/{autoId} — append-style grant records; revocation updates status.
export const consentSchema = {
  collection: "consents",
  fields: {
    patientId: { type: "string", required: true },
    granteeType: { type: "string", required: true, enum: ["doctor", "institution"] },
    granteeId: { type: "string", required: true },
    scope: {
      type: "array",
      required: true,
      min: 1,
      of: { type: "string", enum: [...CONSENT_SCOPES] },
    },
    purpose: { type: "string", max: 300 },
    granteeName: { type: "string", readOnly: true },
    granteeKind: { type: "string", readOnly: true },
    accessPolicy: { type: "string", readOnly: true },
    status: { type: "string", readOnly: true }, // active | revoked | expired
    grantedAt: { type: "timestamp", readOnly: true },
    expiresAt: { type: "timestamp" },
    revokedAt: { type: "timestamp", readOnly: true },
    createdAt: { type: "timestamp", readOnly: true },
    updatedAt: { type: "timestamp", readOnly: true },
  },
};

export const recipientSearchSchema = { fields: {
  granteeType: { type: "string", required: true, enum: ["doctor", "institution"] },
  query: { type: "string", required: true, min: 2, max: 80 },
} };

export const consentGrantSchema = {
  fields: {
    granteeType: { type: "string", required: true, enum: ["doctor", "institution"] },
    granteeId: { type: "string", required: true, max: 160 },
    scope: {
      type: "array",
      required: true,
      min: 1, max: CONSENT_SCOPES.length,
      of: { type: "string", required: true, enum: [...CONSENT_SCOPES] },
    },
    purpose: { type: "string", max: 300 },
    expiresAt: {
      type: "string", max: 40,
      pattern: /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/,
      message: "expiresAt must be an ISO-8601 timestamp",
    },
  },
};
