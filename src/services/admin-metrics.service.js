import { getStore } from "../store/index.js";
import { env as runtimeConfig } from "../config/env.js";
import { AUDIT_VERSION, isAuditReference } from "./audit-fields.js";
import { fixedWindows, identifiers, MIN_PATIENTS, patientCount, ratio, readMetricRows, within } from "./admin-metric-helpers.js";
import { organizationMetrics, userMetrics } from "./admin-governance-metrics.js";
import { prescriptionMetrics, recordMetrics } from "./admin-care-metrics.js";

const ORGANIZATION_FIELDS = [
  "id", "type", "name", "active", "verified", "status", "organizationType", "organizationStatus", "institutionId", "createdAt",
];
const FIELDS = {
  institutions: ORGANIZATION_FIELDS,
  pharmacies: ORGANIZATION_FIELDS,
  users: ["id", "uid", "role", "status", "institutionId", "createdAt"],
  accessLog: ["id", "version", "actorId", "actorRole", "patientId", "action", "createdAt", "metadata"],
  uploads: ["id", "patientId", "createdAt"],
  prescriptions: ["id", "status", "patientId", "confirmedAt", "pharmacyId", "currentAssignmentId"],
  pharmacyAssignments: ["id", "state", "patientId", "pharmacyId", "orderId", "orderStatus", "assignedAt", "conversationId"],
  conversations: ["id", "role", "orderId", "assignmentId", "pharmacyId", "patientId"],
  messages: ["id", "conversationId", "senderId", "sentAt"],
  authSessions: ["id", "userId", "role", "revokedAt"],
};
const METHODS = new Set(["GET", "POST", "PATCH", "PUT", "DELETE"]);

function cleanAudit(entry) {
  const metadata = entry.metadata;
  return {
    ...entry,
    patientId: isAuditReference(entry.patientId) ? entry.patientId : null,
    actorId: isAuditReference(entry.actorId) ? entry.actorId : null,
    metadata: {
      source: metadata?.source,
      unanswered: metadata?.unanswered,
      status: METHODS.has(metadata?.method) && typeof metadata?.path === "string" &&
        metadata.path.startsWith("/api") && Number.isInteger(metadata.status) &&
        metadata.status >= 100 && metadata.status <= 599 ? metadata.status : null,
    },
  };
}

function observedOutcome(rows, action) {
  const events = rows?.filter((e) => e.action === action && e.patientId);
  const observed = events?.filter((e) => typeof e.metadata.unanswered === "boolean");
  const yes = observed?.filter((e) => e.metadata.unanswered);
  const no = observed?.filter((e) => !e.metadata.unanswered);
  return {
    auditedResponses: events ? patientCount(events) : null,
    unansweredRate: observed?.length === events?.length && yes && no &&
      patientCount(yes) !== null && patientCount(no) !== null ? ratio(yes.length, observed.length) : null,
    errorRate: null, refusalRate: null, latencyMs: null,
  };
}

function activityMetrics(audit, sessions, windows) {
  const events = audit?.filter((e) => within(e.createdAt, windows.from, windows.to));
  const requests = events?.filter((e) => e.metadata.status !== null);
  const actionCount = (action) => events ? events.filter((e) => e.action === action).length : null;
  const patientEventCount = (action, source) => events ? patientCount(events.filter((e) =>
    e.action === action && e.patientId && (source === undefined || e.metadata.source === source))) : null;
  const revoked = sessions?.filter((row) => within(row.revokedAt, windows.from, windows.to));
  const patientRevocations = revoked?.filter((row) => row.role === "patient");
  return {
    ai: {
      doctor: observedOutcome(events, "doctor_ai_query"),
      publicEmergency: observedOutcome(events, "emergency_chat"),
    },
    emergency: {
      issuedQr: patientEventCount("emergency_qr_created"),
      issuedNfc: patientEventCount("nfc_issued"),
      qrViews: patientEventCount("emergency_page_viewed", "qr_link"),
      nfcViews: patientEventCount("emergency_page_viewed", "nfc_link"),
    },
    security: {
      failedLogins: actionCount("login_failed"),
      lockouts: null,
      forbidden: requests ? requests.filter((entry) => entry.metadata.status === 403).length : null,
      revokedSessions: revoked && (!patientRevocations.length ||
        identifiers(patientRevocations, "userId").size >= MIN_PATIENTS) ? revoked.length : null,
      auditEvents: events?.length ?? null,
    },
    api: {
      auditedRequests: requests?.length ?? null,
      serverErrorRate: requests ? ratio(requests.filter((entry) => entry.metadata.status >= 500).length, requests.length) : null,
      p95LatencyMs: null,
    },
  };
}

export async function platformMetrics({ store = getStore(), now = new Date() } = {}) {
  const windows = fixedWindows(now);
  const sources = Object.entries(FIELDS);
  const pairs = await Promise.all(sources.map(async ([name, fields]) => {
    try {
      const rows = await readMetricRows(store, name, fields, { clean: name === "accessLog" ? cleanAudit : null });
      return [name, rows];
    } catch {
      // An inaccessible/oversized source must never yield a partial count.
      return [name, null];
    }
  }));
  const records = Object.fromEntries(pairs);
  const audit = records.accessLog?.filter((entry) => entry.version === AUDIT_VERSION);
  return {
    generatedAt: now.toISOString(), minimumPatients: MIN_PATIENTS,
    window: { from: new Date(windows.from).toISOString(), to: now.toISOString() },
    unavailableSources: pairs.filter(([, rows]) => rows === null).map(([name]) => name),
    organizations: organizationMetrics({ ...records, windows }),
    users: userMetrics({ users: records.users, audit, windows }),
    records: recordMetrics(records.uploads, windows),
    prescriptions: prescriptionMetrics({ ...records, assignments: records.pharmacyAssignments, windows }),
    ...activityMetrics(audit, records.authSessions, windows),
  };
}

// Deliberately independent of the live-smoke runner. Never open a credential
// file, initialize an SDK, contact a provider, or return configuration values.
export async function integrationHealth({ config = runtimeConfig, now = new Date() } = {}) {
  const declared = value => value ? "Declared" : "Missing";
  const firebase = config.hasServiceAccountFile || config.hasInlineServiceAccount;
  const cloud = config.llmDriver === "cloud";
  // The API server cannot see the credentials installed on a remote AI function.
  const gemini = cloud ? "Unknown" : declared(config.geminiApiKey);
  const entries = [
    ["Gemini generation", gemini], ["Gemini embeddings", gemini],
    ["Cloud Functions", cloud ? declared(config.functionsBaseUrl && config.cloudAiSharedToken) : "Disabled"],
    ["Firestore", config.persistence === "local" ? "Disabled" : config.firestoreEmulatorHost ? "Unknown" : declared(firebase)],
    ["Firebase Auth", config.authProvider === "local" ? "Disabled" : config.firebaseAuthEmulatorHost ? "Unknown"
      : declared(firebase && config.firebaseApiKey)],
    ["Firebase Storage", config.storageDriver === "local" ? "Disabled" : declared(firebase && config.firebaseStorageBucket)],
    ["Firebase Cloud Messaging", config.hasEmulator || config.persistence === "local" || config.authProvider === "local"
      ? "Disabled" : declared(firebase && config.firebaseProjectId)],
    ["Firebase Phone Auth", config.firebasePhoneAuth ? declared(config.firebaseApiKey) : "Disabled"],
  ];
  return { generatedAt: now.toISOString(), mode: "configuration-only", verified: false,
    services: entries.map(([name, state]) => ({ name, state, verified: false })) };
}
