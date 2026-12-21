import { ASSIGNMENT_STATE, ORDER_STATUS, ORDER_STATUSES } from "../constants/pharmacy-order.js";
import { MIN_PATIENTS, identifiers, patientCount, ratio, time, utcDay, within } from "./admin-metric-helpers.js";

export function recordMetrics(uploads, windows) {
  const groups = new Map(windows.days.map((day) => [day, []]));
  for (const row of uploads || []) {
    if (typeof row.patientId === "string" && row.patientId && within(row.createdAt, windows.from, windows.to)) {
      groups.get(utcDay(time(row.createdAt)))?.push(row);
    }
  }
  return {
    uploadsByDay: uploads ? [...groups].map(([day, rows]) => ({ day, count: patientCount(rows) })) : null,
    ocrSuccessRate: null,
    fieldCorrectionRate: null,
  };
}

function matchesAssignment(rx, assignment) {
  return assignment && assignment.id === rx.currentAssignmentId &&
    assignment.orderId === rx.id && assignment.patientId === rx.patientId &&
    assignment.pharmacyId === rx.pharmacyId && assignment.state === ASSIGNMENT_STATE.CURRENT &&
    ORDER_STATUSES.includes(assignment.orderStatus);
}

function knownThreads(assignments, conversations) {
  const byId = new Map(conversations.map((row) => [row.id, row]));
  return new Map(assignments.flatMap((a) => {
    const thread = byId.get(a.conversationId);
    if (thread?.role !== "pharmacy" || thread.assignmentId !== a.id || thread.orderId !== a.orderId ||
        thread.patientId !== a.patientId || thread.pharmacyId !== a.pharmacyId) return [];
    return [[thread.id, { thread, assignment: a }]];
  }));
}

function pharmacyResponse({ assignments, conversations, messages, users, pharmacies, windows }) {
  if (!(conversations && messages && users && pharmacies)) return null;
  const threads = knownThreads(assignments, conversations);
  const staff = new Map(users.filter((u) => u.role === "pharmacy").map((u) => [u.uid || u.id, u.institutionId]));
  const byPharmacy = new Map(pharmacies.map((p) => [p.id, p]));
  const firstPatient = new Map();
  const replies = new Map();
  for (const row of messages) {
    const current = threads.get(row.conversationId);
    if (!current || row.senderId !== current.thread.patientId) continue;
    const at = time(row.sentAt);
    if (at === null || at > windows.to) continue;
    if (at < (firstPatient.get(row.conversationId) ?? Infinity)) firstPatient.set(row.conversationId, at);
  }
  for (const row of messages) {
    const current = threads.get(row.conversationId);
    const start = firstPatient.get(row.conversationId);
    if (!current || start === undefined || start < windows.from) continue;
    const pharmacy = byPharmacy.get(current.thread.pharmacyId);
    const organization = staff.get(row.senderId);
    if (!pharmacy || !organization || ![pharmacy.id, pharmacy.institutionId].includes(organization)) continue;
    const at = time(row.sentAt);
    if (at === null || at < start || at > windows.to || at >= (replies.get(row.conversationId)?.at ?? Infinity)) continue;
    replies.set(row.conversationId, { patientId: current.thread.patientId, at, elapsed: at - start });
  }
  if (identifiers([...replies.values()]).size < MIN_PATIENTS) return null;
  return Math.round([...replies.values()].reduce((sum, pair) => sum + pair.elapsed, 0) / replies.size);
}

function rankPharmacies(assignments, pharmacies, windows) {
  if (!pharmacies) return null;
  const byId = new Map(pharmacies.map((p) => [p.id, p]));
  const groups = new Map();
  for (const assignment of assignments) {
    if (!byId.has(assignment.pharmacyId) || !within(assignment.assignedAt, windows.from, windows.to)) continue;
    if (!groups.has(assignment.pharmacyId)) groups.set(assignment.pharmacyId, []);
    groups.get(assignment.pharmacyId).push(assignment);
  }
  const ranked = [...groups].map(([id, rows]) => ({
    id, name: String(byId.get(id).name ?? "").trim().slice(0, 100), assignments: patientCount(rows),
  }));
  // Do not let a published cohort total and visible ranking reveal its small
  // residual pharmacy cell when only one such cell exists.
  if (ranked.some((row) => row.assignments === null)) return [];
  return ranked.sort((a, b) => (b.assignments - a.assignments) || a.id.localeCompare(b.id)).slice(0, 10);
}

export function prescriptionMetrics({ prescriptions, assignments, conversations, messages, users, pharmacies, windows }) {
  const metrics = { issued: null, assigned: null, fulfilled: null, assignmentRate: null, fulfillmentRate: null,
    averagePharmacyFirstResponseMs: null, topPharmacies: null };
  if (!prescriptions || !assignments) return metrics;
  const byId = new Map(assignments.map((row) => [row.id, row]));
  const published = prescriptions.filter((row) => row.status === "confirmed" && typeof row.patientId === "string" && row.patientId && time(row.confirmedAt) !== null);
  const eligibleAssignments = published.flatMap((row) => {
    const assignment = byId.get(row.currentAssignmentId);
    return matchesAssignment(row, assignment) ? [assignment] : [];
  });
  const issued = published.filter((row) => within(row.confirmedAt, windows.from, windows.to));
  const stages = [[], [], []];
  for (const rx of issued) {
    const a = byId.get(rx.currentAssignmentId);
    if (!matchesAssignment(rx, a)) stages[0].push(rx);
    else stages[a.orderStatus === ORDER_STATUS.COMPLETED ? 2 : 1].push(rx);
  }
  if (stages.every((stage) => patientCount(stage) !== null)) {
    metrics.issued = issued.length;
    metrics.assigned = stages[1].length + stages[2].length;
    metrics.fulfilled = stages[2].length;
    metrics.assignmentRate = ratio(metrics.assigned, metrics.issued);
    metrics.fulfillmentRate = ratio(metrics.fulfilled, metrics.assigned);
  }
  metrics.averagePharmacyFirstResponseMs = pharmacyResponse({
    assignments: eligibleAssignments, conversations, messages, users, pharmacies, windows,
  });
  metrics.topPharmacies = rankPharmacies(eligibleAssignments, pharmacies, windows);
  return metrics;
}
