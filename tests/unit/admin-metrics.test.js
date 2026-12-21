import { describe, expect, it, vi } from "vitest";
import { auditReference } from "../../src/services/audit-fields.js";
import { readMetricRows } from "../../src/services/admin-metric-helpers.js";
import { integrationHealth, platformMetrics } from "../../src/services/admin-metrics.service.js";

const now = new Date("2026-12-20T14:00:00Z");
const day = (date, clock = "10:00:00") => "2026-12-" + date + "T" + clock + "Z";
const patients = Array.from({ length: 15 }, (_, i) => ({ id: "patient-fixture-" + i, role: "patient",
  status: "active", createdAt: day("05"), email: "ignored-synthetic-field@example.com" }));
const pharmacy = {
  id: "pharmacy-example", institutionId: "pharmacy-org-example", organizationType: "pharmacy",
  organizationStatus: "active", status: "suspended", name: "Synthetic pharmacy", createdAt: day("01"),
};
const staff = { id: "staff-example", role: "pharmacy", institutionId: pharmacy.institutionId, createdAt: day("01") };
const event = (id, action, at, details = {}) => ({ id, version: 2, action, createdAt: at, ...details });

function fixture() {
  const uploads = patients.slice(0, 5).map(({ id }, i) => ({
    id: "upload-" + i, patientId: id, createdAt: day("18"), originalFilename: "ignored-synthetic-document",
  }));
  uploads.push({ ...uploads[0], id: "second-file-same-patient" });
  uploads.push(...uploads.slice(1, 5).map((row) => ({
    ...row, id: row.id + "-sparse", createdAt: day("19"),
  })));
  const prescriptions = patients.map(({ id }, i) => ({
    id: "rx-" + i, patientId: id, status: "confirmed", confirmedAt: day("07"),
    ...(i < 5 ? {} : { pharmacyId: pharmacy.id, currentAssignmentId: "assignment-" + i }),
    items: [{ name: "ignored-synthetic-medicine" }],
  }));
  const pharmacyAssignments = prescriptions.slice(5).map((row, i) => ({
    id: row.currentAssignmentId, orderId: row.id, patientId: row.patientId, pharmacyId: pharmacy.id,
    state: "current", orderStatus: i < 5 ? "received" : "completed", assignedAt: day("08"), conversationId: "thread-" + i,
  }));
  const conversations = pharmacyAssignments.map((row) => ({
    id: row.conversationId, orderId: row.orderId, pharmacyId: row.pharmacyId,
    role: "pharmacy", assignmentId: row.id, patientId: row.patientId,
  }));
  const messages = conversations.flatMap((row, i) => [
    { id: "request-" + i, conversationId: row.id, senderId: row.patientId, sentAt: day("09"), text: "ignored-synthetic-request" },
    { id: "reply-" + i, conversationId: row.id, senderId: staff.id, sentAt: day("09", "10:02:30"), text: "ignored-synthetic-reply" },
    { id: "earlier-" + i, conversationId: row.id, senderId: staff.id, sentAt: day("09", "09:20:00") },
  ]);
  const accessLog = patients.map((user, i) => event("login-" + i, "login_success",
    day(i < 5 ? "20" : i < 10 ? "16" : "02"),
    { actorId: auditReference("actor", user.id), actorRole: user.role }));
  accessLog.push(
    event("request-403", "get_admin_metrics", day("19"), { metadata: { method: "GET", path: "/api/admin/metrics", status: 403 } }),
    event("request-500", "get_admin_metrics", day("19"), { metadata: { method: "GET", path: "/api/admin/metrics", status: 500 } }),
    event("failed-login", "login_failed", day("19"), { metadata: { email: "ignored-synthetic-audit@example.com" } }),
    ...patients.slice(0, 5).map((p, i) => event("nfc-view-" + i, "emergency_page_viewed", day("19"), {
      patientId: auditReference("patient", p.id), metadata: { source: "nfc_link" },
    })),
    ...patients.slice(0, 4).map((p, i) => event("qr-view-" + i, "emergency_page_viewed", day("19"), {
      patientId: auditReference("patient", p.id), metadata: { source: "qr_link" },
    })),
    ...patients.slice(0, 5).map((p, i) => event("first-aid-" + i, "emergency_chat", day("19"), {
      patientId: auditReference("patient", p.id), metadata: { unanswered: i === 0 },
    })),
  );
  return {
    institutions: [
      { id: "hospital-example", type: "hospital", organizationStatus: "active", active: false, createdAt: day("01") },
      { id: "lab-example", type: "laboratory", organizationType: "lab", organizationStatus: "pending",
        active: true, createdAt: day("07"), name: "Synthetic lab" },
      { id: "old-hospital", type: "hospital", organizationStatus: "removed_soft", active: true },
      { id: "legacy-clinic", type: "clinic", active: true },
    ],
    pharmacies: [pharmacy], users: [...patients, staff], uploads, prescriptions, pharmacyAssignments, conversations, messages,
    accessLog, authSessions: [
      { id: "revoked", userId: patients[0].id, role: "patient", revokedAt: day("17"), refreshTokenHash: "ignored-synthetic-hash" },
    ],
  };
}

function snapshot(collections) {
  return {
    async query(name, { limit, startAfter }) {
      const rows = collections[name] ?? [];
      if (rows instanceof Error) throw rows;
      const sorted = [...rows].sort((a, b) => a.id.localeCompare(b.id));
      const start = startAfter ? sorted.findIndex((row) => row.id === startAfter) + 1 : 0;
      const items = sorted.slice(start, start + limit);
      return { items, nextCursor: start + limit < sorted.length ? items.at(-1).id : null };
    },
  };
}

describe("system dashboard metrics", () => {
  it("computes canonical organization, account, upload, assignment, reply and event metrics from raw invented inputs", async () => {
    const result = await platformMetrics({ store: snapshot(fixture()), now });
    expect(result.window).toEqual({ from: "2026-11-21T00:00:00.000Z", to: now.toISOString() });
    expect(result.organizations.byTypeAndStatus).toMatchObject({
      hospital: { active: 1, removed_soft: 1 }, lab: { pending: 1 }, pharmacy: { active: 1, suspended: 0 },
    });
    expect(result.organizations.pendingApprovals).toEqual([
      { id: "lab-example", type: "lab", name: "Synthetic lab", createdAt: day("07").replace("Z", ".000Z"), ageDays: 13 },
    ]);
    expect(result.organizations.newByMonth.at(-1)).toEqual({ month: "2026-12", count: 3 });
    expect(result.users.byRole).toMatchObject({ patient: 15, pharmacy: 1 });
    expect(result.users.active).toEqual({ daily: 5, weekly: 10, monthly: 15 });
    expect(result.users.registrationsByMonth.at(-1)).toEqual({ month: "2026-12", count: 16 });
    expect(result.records.uploadsByDay.slice(-3)).toEqual([
      { day: "2026-12-18", count: 6 }, { day: "2026-12-19", count: null }, { day: "2026-12-20", count: 0 },
    ]);
    expect(result.prescriptions).toMatchObject({
      issued: 15, assigned: 10, fulfilled: 5, assignmentRate: 2 / 3, fulfillmentRate: 1 / 2,
      averagePharmacyFirstResponseMs: 150_000, topPharmacies: [{ id: pharmacy.id, name: pharmacy.name, assignments: 10 }],
    });
    expect(result.emergency).toEqual({ issuedQr: 0, issuedNfc: 0, qrViews: null, nfcViews: 5 });
    expect(result.ai.publicEmergency).toMatchObject({ auditedResponses: 5, unansweredRate: null, errorRate: null, latencyMs: null });
    expect(result.security).toMatchObject({ failedLogins: 1, forbidden: 1, lockouts: null, revokedSessions: null });
    expect(result.api).toEqual({ auditedRequests: 2, serverErrorRate: 0.5, p95LatencyMs: null });
    expect(JSON.stringify(result)).not.toMatch(/patient-fixture|ignored-synthetic|assignment-\d|thread-\d|a1_/);
  });

  it("withholds complementary cells instead of backfilling missing timestamps or partial reads", async () => {
    const inputs = fixture();
    inputs.prescriptions[0].confirmedAt = null;
    inputs.accessLog.splice(0, 1);
    inputs.uploads = new Error("driver contains an unreportable connection error");
    const result = await platformMetrics({ store: snapshot(inputs), now });
    expect(result.unavailableSources).toContain("uploads");
    expect(result.records).toEqual({ uploadsByDay: null, ocrSuccessRate: null, fieldCorrectionRate: null });
    expect(result.users.active).toEqual({ daily: null, weekly: null, monthly: null });
    expect(result.prescriptions).toMatchObject({
      issued: null, assigned: null, fulfilled: null, assignmentRate: null, fulfillmentRate: null,
    });
    expect(result.organizations.byTypeAndStatus.pharmacy.active).toBe(1);
    expect(JSON.stringify(result)).not.toContain("unreportable connection error");
  });

  it("never returns partial pages when a source exceeds the documented scan bound", async () => {
    const rows = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(await readMetricRows(snapshot({ sample: rows }), "sample", ["id"], { limit: 2 })).toBeNull();
    expect(await readMetricRows(snapshot({ sample: rows }), "sample", ["id"], { limit: 3 })).toEqual(rows);
  });

  it("reports only nonlive configuration statuses, never a connection result or configuration value", async () => {
    const fetcher = vi.fn(() => { throw new Error("Network unexpected"); });
    vi.stubGlobal("fetch", fetcher);
    try {
      const health = await integrationHealth({
        now, config: { geminiApiKey: "synthetic-fixture-placeholder", functionsBaseUrl: "https://synthetic.example" },
      });
      expect(health).toMatchObject({ mode: "configuration-only", verified: false });
      expect(health.services).toHaveLength(8);
      expect(health.services[0]).toEqual({ name: "Gemini generation", state: "Declared", verified: false });
      expect(health.services).toContainEqual({ name: "Firestore", state: "Missing", verified: false });
      expect(JSON.stringify(health)).not.toMatch(/synthetic|GEMINI_API_KEY|reason/);
      expect(fetcher).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
