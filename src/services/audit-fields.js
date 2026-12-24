import crypto from "node:crypto";
import { getJwtSecret } from "../auth/jwt-secret.js";
import { ROLES } from "../constants/roles.js";
import { HOSPITAL_AUDIT_EVENTS } from "./hospital-audit-events.js";

export const AUDIT_VERSION = 2;

const roles = new Set([...ROLES, "system", "public"]);
const eventTypes = new Set([
  "ai", "analytics", "audit", "auth", "connection", "consent", "conversation", "doctor",
  "deletion_request", "emergency", "institution", "nfc", "notification", "patient", "pharmacy", "prescription",
  "record", "report", "user", "integration",
]);
const eventActions = new Set([
  ...HOSPITAL_AUDIT_EVENTS,
  "account_invite_accepted", "account_invite_issued", "password_changed", "password_reset_completed", "password_reset_issued",
  "password_reset_unconfirmed", "pin_reset_issued", "pin_reset_completed", "recovery_request_resolved", "recovery_request_dismissed",
  "organization_admin_assigned", "user_role_changed", "integration_push_allowed", "integration_push_blocked",
  "account_registered", "ai_issue_reported", "connection_qr_created", "consent_granted",
  "consent_revoked", "conversation_hidden", "conversation_opened", "deletion_completed",
  "deletion_requested", "doctor_ai_query", "doctor_unverified", "doctor_verified", "email_verified",
  "emergency_chat", "emergency_links_revoked", "emergency_override", "emergency_page_viewed",
  "emergency_details_updated", "emergency_privacy_updated", "emergency_qr_created", "fulfillment_link_opened", "inbox_read",
  "institution_activated", "institution_created", "institution_deactivated",
  "institution_unverified", "institution_verified", "login_failed", "login_mfa_challenge",
  "login_pin_enabled", "login_pin_changed", "login_pin_disabled", "staff_passkey_enrolled", "authenticator_policy_changed",
  "login_success", "logout", "message_sent", "messages_read", "messages_seen", "mfa_enabled",
  "mfa_setup_required", "mfa_setup_started", "nfc_identification", "nfc_issued", "nfc_scanned",
  "organization_created", "organization_permissions_updated", "organization_profile_updated", "organization_registry_viewed",
  "organization_status_changed", "notification_removed", "order_cancelled", "order_status_changed", "otp_resent", "pharmacy_approved",
  "pharmacy_changed", "pharmacy_orders_read", "pharmacy_selected", "pharmacy_status_changed", "preferred_pharmacy_changed",
  "prescription_confirmed", "prescription_created", "prescription_draft_discarded", "prescription_extracted", "record_archived",
  "private_first_aid_viewed",
  "lab_draft_withdrawn", "lab_draft_restored", "record_clarification_added", "record_downloaded", "record_ingested", "record_restored", "record_reviewed", "report_generated",
  "session_refreshed", "staff_account_created", "staff_email_verified", "user_activated",
  "user_deactivated", "user_deleted",
]);

const flags = [
  "active", "allowed", "degraded", "mfa", "verified", "showName", "showBloodType", "showBloodGroup",
  "showAllergies", "showChronicConditions", "showConditions", "showMedications", "showEmergencyContacts",
  "showContacts", "aiChatbotEnabled", "unanswered", "manageStaff", "inviteDoctors", "manageDepartments",
];
const counts = ["bytes", "count", "items", "scanCount", "sessionsRevoked", "ttlMinutes", "values"];
const states = [
  "active", "inactive", "pending", "pending_email", "pending_phone", "approved", "rejected", "suspended",
  "confirmed", "received", "verifying", "preparing", "ready", "handed_over", "completed", "cancelled",
  "expired", "accessible", "needs_review", "published", "removed_soft",
];
const labels = {
  reason: ["owner_request", "forgotten", "suspected_compromise"],
  from: states,
  to: states,
  status: states,
  role: ROLES,
  format: ["csv", "dicom", "fhir", "image", "jpg", "jpeg", "json", "manual", "pdf", "png", "text", "tsv"],
  mode: ["direct", "cloud", "local", "offline", "fallback", "policy", "gemini", "gemini-cloud"],
  source: ["connection_qr", "patient_direct", "qr_link", "nfc_link", "clinician"],
  language: ["en", "ar"],
};
const consentScopes = ["demographics", "records", "prescriptions", "clinical", "reports", "emergency"];

let auditKey;
export function auditReference(kind, value) {
  if (typeof value !== "string" || !value || value.length > 256) return null;
  auditKey ??= crypto.hkdfSync("sha256", getJwtSecret(), "", "onemed/audit-reference/v1", 32);
  // Domain separation prevents correlating an account's references across different resource classes.
  return "a1_" + crypto.createHmac("sha256", auditKey).update(kind + "\0" + value).digest("hex");
}

export function auditRole(value) {
  return roles.has(value) ? value : null;
}

export function auditEventType(value) {
  return eventTypes.has(value) ? value : "api";
}

export function auditEventAction(value) {
  return eventActions.has(value) ? value : "audit_event";
}

export function eventMetadata(input) {
  if (!input || typeof input !== "object") return null;
  const clean = {};
  for (const key of flags) if (typeof input[key] === "boolean") clean[key] = input[key];
  for (const key of counts) {
    if (Number.isSafeInteger(input[key]) && input[key] >= 0 && input[key] <= 2 ** 31 - 1) clean[key] = input[key];
  }
  for (const key of ["maxStaff", "maxDoctors", "maxDepartments"]) {
    const value = input[key];
    if (value === null || (Number.isSafeInteger(value) && value >= 1 && value <= 100000)) clean[key] = value;
  }
  for (const [key, choices] of Object.entries(labels)) {
    if (choices.includes(input[key])) clean[key] = input[key];
  }
  if (Array.isArray(input.scope)) clean.scope = consentScopes.filter((key) => input.scope.includes(key));
  return Object.keys(clean).length ? clean : null;
}

export function isAuditReference(value) {
  return typeof value === "string" && /^a1_[0-9a-f]{64}$/.test(value);
}
