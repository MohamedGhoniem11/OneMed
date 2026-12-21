// conversations/{autoId} + messages/{autoId} (R39).
export const conversationSchema = {
  collection: "conversations",
  fields: {
    patientId: { type: "string", required: true },
    otherUserId: { type: "string" },
    pharmacyId: { type: "string" },
    orderId: { type: "string" },
    assignmentId: { type: "string" },
    role: { type: "string", enum: ["doctor", "pharmacy"] },
    receipts: { type: "array" },
    hiddenFor: { type: "array" },
    sentByPatient: { type: "number" },
    sentByStaff: { type: "number" },
    updatedAt: { type: "timestamp" },
    createdAt: { type: "timestamp", readOnly: true },
  },
};

export const messageSchema = {
  collection: "messages",
  fields: {
    conversationId: { type: "string", required: true },
    senderId: { type: "string", required: true },
    text: { type: "string", required: true, max: 4000 },
    sentAt: { type: "timestamp" },
    type: { type: "string", enum: ["text", "system"] },
    createdAt: { type: "timestamp", readOnly: true },
  },
};
