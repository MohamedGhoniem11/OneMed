export const MIN_PATIENTS = 5;
export const METRIC_ROW_LIMIT = 4000;
export const DAY = 86_400_000;
const PAGE_SIZE = 500;

export function time(value) {
  if (!(value instanceof Date) && typeof value !== "string") return null;
  const result = new Date(value).getTime();
  return Number.isFinite(result) ? result : null;
}

export function within(value, from, to) {
  const at = time(value);
  return at !== null && at >= from && at <= to;
}

export function utcDay(timestamp) {
  return new Date(timestamp).toISOString().slice(0, 10);
}

export function fixedWindows(now) {
  const to = now.getTime();
  const startOfDay = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const days = Array.from({ length: 30 }, (_item, i) => utcDay(startOfDay - (29 - i) * DAY));
  const months = Array.from({ length: 12 }, (_item, i) =>
    utcDay(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (11 - i), 1)).slice(0, 7));
  return { to, startOfDay, from: startOfDay - 29 * DAY, days, months };
}

export function identifiers(rows, key = "patientId") {
  return new Set(rows.map((row) => row[key]).filter((value) => typeof value === "string" && value.length));
}

export function patientCount(rows, key = "patientId") {
  const size = identifiers(rows, key).size;
  return rows.length === 0 || size >= MIN_PATIENTS ? rows.length : null;
}

export function accountMixCount(rows, ref = "id", role = "role") {
  const patients = rows.filter((row) => row[role] === "patient");
  if (patients.length && identifiers(patients, ref).size < MIN_PATIENTS) return null;
  return rows.length;
}

export function ratio(numerator, denominator) {
  return denominator ? numerator / denominator : null;
}

export async function readMetricRows(store, name, fields, { limit = METRIC_ROW_LIMIT, clean = null } = {}) {
  const result = [];
  const seen = new Set();
  let cursor = null;
  while (result.length < limit) {
    const page = await store.query(name, {
      orderBy: [{ field: "__id__", direction: "asc" }],
      startAfter: cursor,
      limit: Math.min(PAGE_SIZE, limit - result.length),
    });
    if (page.items.length > limit - result.length) return null;
    for (const row of page.items) {
      if (!row.id || seen.has(row.id)) return null;
      seen.add(row.id);
      const selected = Object.fromEntries(fields.map((key) => [key, row[key]]));
      result.push(clean ? clean(selected) : selected);
    }
    if (!page.nextCursor) return result;
    if (page.nextCursor === cursor || !page.items.length) return null;
    cursor = page.nextCursor;
  }
  return null;
}
