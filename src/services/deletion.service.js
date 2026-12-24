/**
 * Approved synthetic-only purge. The caller owns target/identity authorization;
 * this service owns ordering, resumability, minimal evidence and failure state.
 */
const PATIENT_ROWS = [
  "records", "recordDrafts", "recordClarifications", "medicationCourses", "prescriptions", "pharmacyAssignments", "consents",
  "hospitalEnrollments", "hospitalCareRelationships", "emergencyQr", "nfcTokens", "connectionTokens", "fulfillmentLinks", "emergencyOverrides",
];
const ACCOUNT_ROWS = ["authSessions", "deviceTokens", "otpChallenges", "notifications"];
const PAGE_SIZE = 100;
export const DELETION_AUDIT_TYPE = "deletion_request";

const eq = (field, value) => ({ field, op: "==", value });

async function clearRows(store, collection, terms, remove) {
  // Re-read the first page after deletion. A cursor to an already removed row
  // is not portable across the two stores.
  for (;;) {
    const { items } = await store.query(collection, { where: terms, limit: PAGE_SIZE });
    if (items.length === 0) return;
    for (const row of items) {
      if (remove) await remove(row);
      await store.delete(collection, row.id);
    }
  }
}

async function hasCompletionEvent(store, resourceRef) {
  const { items } = await store.query("accessLog", {
    where: [eq("action", "deletion_completed"), eq("resourceType", DELETION_AUDIT_TYPE), eq("resourceId", resourceRef)],
    limit: 1,
  });
  return items.length > 0;
}

function completedFields(now) {
  return {
    patientId: null, reason: null, status: "completed", completedAt: now,
    retainedEvidence: "append_only_access_audit",
  };
}

export async function purgeSyntheticRequest({
  store, requestId, expectedPatientId, expectedEmail, deleteOriginal, removeIdentity, appendAudit, auditResourceRef, now = new Date(),
}) {
  if (typeof requestId !== "string" || !requestId || !expectedPatientId || !expectedEmail) {
    throw new Error("A request and confirmed synthetic subject are required.");
  }
  const request = await store.get("deletionRequests", requestId);
  if (request?.status === "completed" && request.patientId == null) return { status: "already_completed" };
  const dueAt = request?.dueAt == null ? NaN : new Date(request.dueAt).getTime();
  if (!request || !["pending", "processing"].includes(request.status)
      || request.patientId !== expectedPatientId || !Number.isFinite(dueAt) || dueAt > now.getTime()) {
    throw new Error("The confirmed erasure request is not eligible.");
  }

  const resourceRef = auditResourceRef(requestId);
  if (typeof resourceRef !== "string" || !resourceRef) throw new Error("A valid audit reference is required.");

  const patientId = expectedPatientId;
  const [profile, user] = await Promise.all([store.get("patients", patientId), store.get("users", patientId)]);
  // A missing profile/account is only expected when resuming an already verified
  // erasure after the previous invocation partially succeeded.
  if (request.status === "pending" && (!profile || !user)) {
    throw new Error("The synthetic patient account could not be confirmed.");
  }
  if (user && (user.role !== "patient" || user.email !== expectedEmail)) {
    throw new Error("The synthetic patient account could not be confirmed.");
  }
  if (request.status === "pending") {
    await store.update("deletionRequests", requestId, { status: "processing", reason: null, startedAt: now });
  }
  if (user) await store.update("users", patientId, { status: "inactive" });

  for (const collection of ACCOUNT_ROWS) {
    await clearRows(store, collection, [eq("userId", patientId)]);
  }
  await clearRows(store, "accountPasswordResets", [eq("targetId", patientId)]);
  await clearRows(store, "accountRecoveryRequests", [eq("email", expectedEmail.trim().toLowerCase())]);
  await store.delete("authLoginPins", patientId);
  await store.delete("authPasswordChangeAttempts", patientId);
  await store.delete("authPinRecoveryAttempts", patientId);
  await store.delete("authAdminRecoveryAttempts", patientId);
  await store.delete("userMfa", patientId);
  await store.delete("authStaffPasskeys", patientId);
  await store.delete("authStaffPasskeyChallenges", patientId);
  await store.delete("wearableAccess", patientId);
  try {
    await removeIdentity(patientId);
  } catch (error) {
    if (error?.code !== "auth/user-not-found") throw error;
  }

  // Keep upload metadata until object removal is confirmed, and leave thread
  // parents in place until their child messages have been removed.
  await clearRows(store, "uploads", [eq("patientId", patientId)], deleteOriginal);
  for (const field of ["patientId", "otherUserId"]) {
    await clearRows(store, "conversations", [eq(field, patientId)], async (row) => {
      await clearRows(store, "messages", [eq("conversationId", row.id)]);
    });
  }
  await clearRows(store, "messages", [eq("senderId", patientId)]);
  await clearRows(store, "notifications", [eq("subjectPatientId", patientId)]);
  await clearRows(store, "aiIssues", [eq("reportedBy", patientId)]);
  for (const collection of PATIENT_ROWS) {
    await clearRows(store, collection, [eq("patientId", patientId)]);
  }
  await store.delete("patients", patientId);
  await store.delete("users", patientId);

  // Keep the append-only audit chain intact. Record a receipt keyed to the
  // opaque request id, not the patient or any stored deletion narrative.
  if (!await hasCompletionEvent(store, resourceRef)) {
    await appendAudit({
      action: "deletion_completed", resourceType: DELETION_AUDIT_TYPE, resourceId: requestId, actorRole: "system",
    });
  }
  await clearRows(store, "deletionRequests", [eq("patientId", patientId), { field: "__id__", op: "!=", value: requestId }]);
  await store.update("deletionRequests", requestId, completedFields(now));
  return { status: "completed" };
}
