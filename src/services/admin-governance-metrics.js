import { ROLES } from "../constants/roles.js";
import { auditReference, isAuditReference } from "./audit-fields.js";
import { DAY, MIN_PATIENTS, accountMixCount, identifiers, time, within } from "./admin-metric-helpers.js";

import { ORGANIZATION_TYPES, ORGANIZATION_STATUSES, organizationType, effectiveOrganizationStatus } from "./organization-policy.service.js";

const ORGANIZATION_STATES = [...ORGANIZATION_STATUSES, "unknown"];

export function organizationMetrics({ institutions, pharmacies, windows }) {
  if (!institutions || !pharmacies) return null;
  const orgs = [];
  for (const [collection, rows] of [["institutions", institutions], ["pharmacies", pharmacies]]) {
    for (const row of rows) {
      const type = organizationType(row, collection);
      if (!ORGANIZATION_TYPES.includes(type)) continue;
      if ((type === "pharmacy") !== (collection === "pharmacies")) continue;
      orgs.push({ ...row, type, status: effectiveOrganizationStatus(row, type) ?? "unknown" });
    }
  }
  const byTypeAndStatus = Object.fromEntries(ORGANIZATION_TYPES.map((type) =>
    [type, Object.fromEntries(ORGANIZATION_STATES.map((status) => [status, 0]))]));
  const newByMonth = new Map(windows.months.map((month) => [month, 0]));
  const pending = [];
  for (const org of orgs) {
    byTypeAndStatus[org.type][org.status]++;
    const created = time(org.createdAt);
    const eligibleDate = created !== null && created <= windows.to;
    const month = eligibleDate ? new Date(created).toISOString().slice(0, 7) : null;
    if (newByMonth.has(month)) newByMonth.set(month, newByMonth.get(month) + 1);
    if (org.status === "pending") pending.push({
      id: org.id, type: org.type, name: typeof org.name === "string" ? org.name.trim().slice(0, 100) : "",
      createdAt: eligibleDate ? new Date(created).toISOString() : null,
      ageDays: eligibleDate ? Math.floor((windows.to - created) / DAY) : null,
    });
  }
  pending.sort((a, b) => (a.createdAt ?? "~").localeCompare(b.createdAt ?? "~") || a.id.localeCompare(b.id));
  return {
    byTypeAndStatus,
    pendingApprovals: pending.slice(0, 25),
    pendingApprovalCount: pending.length,
    newByMonth: [...newByMonth].map(([month, count]) => ({ month, count })),
  };
}

function activeUsers(users, events, windows) {
  const hidden = { daily: null, weekly: null, monthly: null };
  if (!events || !users) return hidden;
  const byReference = new Map(users.map((user) => [auditReference("actor", user.uid || user.id), user]));
  const latest = new Map();
  for (const entry of events) {
    if (entry.action !== "login_success" || !isAuditReference(entry.actorId)) continue;
    const user = byReference.get(entry.actorId);
    if (!user || !within(entry.createdAt, windows.from, windows.to)) continue;
    const at = time(entry.createdAt);
    if ((latest.get(user.id)?.at ?? -Infinity) < at) latest.set(user.id, { ...user, at });
  }
  const bands = [[], [], []];
  const patientNoLogin = users.filter((user) => user.role === "patient" && !latest.has(user.id));
  for (const row of latest.values()) {
    const band = row.at >= windows.startOfDay ? 0 : row.at >= windows.startOfDay - 6 * DAY ? 1 : 2;
    bands[band].push(row);
  }
  // Trailing aggregates are nested. Withhold all if any dated band or
  // the complementary patient population could identify a small remainder.
  if (bands.some((rows) => accountMixCount(rows) === null) ||
      (patientNoLogin.length > 0 && identifiers(patientNoLogin, "id").size < MIN_PATIENTS)) return hidden;
  return { daily: bands[0].length, weekly: bands[0].length + bands[1].length, monthly: latest.size };
}

export function userMetrics({ users, audit, windows }) {
  if (!users) return null;
  const eligible = users.filter((row) => ROLES.includes(row.role) && !["removed", "removed_soft", "deleted"].includes(row.status));
  const byRole = Object.fromEntries(ROLES.map((role) =>
    [role, accountMixCount(eligible.filter((user) => user.role === role))]));
  const registrations = new Map(windows.months.map((month) => [month, []]));
  const outside = [];
  for (const user of eligible) {
    const created = time(user.createdAt);
    if (created !== null && created > windows.to) continue;
    const key = created === null ? null : new Date(created).toISOString().slice(0, 7);
    if (registrations.has(key)) registrations.get(key).push(user);
    else outside.push(user);
  }
  const registrationsByMonth = [...registrations].map(([month, rows]) => ({ month, count: accountMixCount(rows) }));
  if (registrationsByMonth.some(({ count }) => count === null) || accountMixCount(outside) === null) byRole.patient = null;
  return { byRole, active: activeUsers(eligible, audit, windows), registrationsByMonth };
}
