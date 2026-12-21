import { auditReference } from "./audit-fields.js";
import { httpError } from "../utils/http-error.js";
import { parseLimit } from "../utils/query.js";
import { safeDate } from "./hospital-population.service.js";

export const cleanText = (value) => typeof value === "string" ? value.trim() : "";
export const normalized = (value) => cleanText(value).normalize("NFKC").toLowerCase();

export function ageBand(value, now = new Date()) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !safeDate(value)?.startsWith(value)) {
    return null;
  }
  const year = Number(value.slice(0, 4));
  const asOf = now.toISOString().slice(0, 10);
  const age = Number(asOf.slice(0, 4)) - year - (asOf.slice(5) < value.slice(5) ? 1 : 0);
  if (age < 0 || age > 125) return null;
  return age < 18 ? "0-17" : age < 30 ? "18-29" : age < 45 ? "30-44"
    : age < 60 ? "45-59" : age < 75 ? "60-74" : "75+";
}

export function rosterId(hospitalId, patientId) {
  return auditReference("hospital-roster:" + hospitalId, patientId);
}

export function projectRoster(row, doctor, hospitalId) {
  return {
    rosterId: rosterId(hospitalId, row.patientId),
    name: cleanText(row.user.name) || null,
    ageBand: ageBand(row.patient?.dateOfBirth),
    doctor: doctor ? { id: doctor.id, name: cleanText(doctor.account.name) || null } : null,
    // A visit is already attributable to this roster relation; no reason or event is exposed.
    lastVisitAt: row.lastVisitAt?.slice(0, 10) ?? null,
    status: row.status,
  };
}

export function projectDoctor(row, patients) {
  const patientCount = patients.filter((entry) => entry.doctorId === row.id).length;
  return {
    id: row.id, name: cleanText(row.account.name) || null, email: cleanText(row.account.email) || null,
    specialty: cleanText(row.profile.specialty) || null,
    licenseNumber: cleanText(row.profile.licenseNumber) || null,
    departmentId: row.profile.departmentId ?? null, verified: row.profile.verified === true,
    status: row.active ? "active" : "inactive",
    lastActiveAt: safeDate(row.account.lastLoginAt),
    patientCount: patientCount >= 5 ? patientCount : null,
  };
}

const refFor = (prefix, value) => auditReference(prefix, value);
export function projectPage(rows, query, key, scope) {
  const limit = parseLimit(query.limit, { fallback: 25 });
  const current = query.cursor;
  const cursorOf = (row) => refFor("hospital-page:" + scope, key(row));
  const position = current == null ? -1 : rows.findIndex((row) => cursorOf(row) === current);
  if (current != null && position === -1) throw httpError(400, "The page cursor is no longer current");
  const items = rows.slice(position + 1, position + 1 + limit);
  return { items, nextCursor: position + 1 + items.length < rows.length ? cursorOf(items.at(-1)) : null };
}
