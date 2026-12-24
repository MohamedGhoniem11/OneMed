// emergencyQr/{autoId} — token hash only; the raw token is never stored (M4).
export const emergencyQrSchema = {
  collection: "emergencyQr",
  fields: {
    patientId: { type: "string", required: true },
    tokenHash: { type: "string", required: true, min: 32 },
    createdAt: { type: "timestamp", readOnly: true },
    expiresAt: { type: "timestamp" },
    revokedAt: { type: "timestamp", readOnly: true },
    scanCount: { type: "number", readOnly: true },
    lastScanAt: { type: "timestamp", readOnly: true },
  },
};

export const privacyUpdateSchema = {
  fields: {
    showInitials: { type: "boolean" },
    showFullName: { type: "boolean" },
    showBloodType: { type: "boolean" },
    showAllergies: { type: "boolean" },
    showConditions: { type: "boolean" },
    showMedications: { type: "boolean" },
    showContacts: { type: "boolean" },
    showPhysician: { type: "boolean" },
    aiChatbotEnabled: { type: "boolean" },
  },
};

import { emergencyPresetIds } from "../services/public-first-aid.js";

export const emergencyChatSchema = {
  fields: {
    message: { type: "string", min: 1, max: 1000 },
    continuationId: { type: "string", min: 1, max: 24000 },
    preset: { type: "string", enum: emergencyPresetIds },
    language: { type: "string", enum: ["en", "ar"] },
  },
};
