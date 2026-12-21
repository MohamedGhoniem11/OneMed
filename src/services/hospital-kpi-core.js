export const MIN_PATIENTS = 5;
export const DAY = 86400000;

export function timestamp(value) {
  if (typeof value !== "string" && !(value instanceof Date)) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

export const iso = (ms) => ms === null ? null : new Date(ms).toISOString();
export const inWindow = (ms, from, to) => ms !== null && ms >= from && ms < to;
const patientIds = (rows) => new Set(rows.map((row) => row.patientId));

export function visibleVolume(rows) {
  return patientIds(rows).size >= MIN_PATIENTS ? rows.length : null;
}

export function visibleCount(ids) {
  return ids.size >= MIN_PATIENTS ? ids.size : null;
}

/** Publish no small cell. If subtracting from a known total would expose even
 * the combined hidden remainder, suppress another eligible cell. */
export function partition(rows, keys, identify, idField) {
  const groups = keys.map((key) => ({ key, rows: rows.filter((row) => identify(row) === key) }));
  const hidden = new Set(groups.filter((group) => visibleVolume(group.rows) === null).map((group) => group.key));
  const remainder = patientIds(groups.filter((group) => hidden.has(group.key)).flatMap((group) => group.rows));
  if (remainder.size > 0 && remainder.size < MIN_PATIENTS) {
    const secondary = groups.find((group) => !hidden.has(group.key)
      && new Set([...remainder, ...patientIds(group.rows)]).size >= MIN_PATIENTS);
    if (secondary) hidden.add(secondary.key);
  }
  return groups.map((group) => ({ [idField]:group.key, count:hidden.has(group.key) ? null : group.rows.length }));
}

export function subsetCount(ids, roster) {
  return ids.size >= MIN_PATIENTS && roster.size - ids.size >= MIN_PATIENTS ? ids.size : null;
}

export function coverage(ids, roster) {
  const count = subsetCount(ids, roster);
  return count === null ? { patients:null, total:null, percent:null }
    : { patients:count, total:roster.size, percent:Math.round(1000 * count / roster.size) / 10 };
}

export function windowsFor(now) {
  const ms = timestamp(now);
  if (ms === null) throw new TypeError("Hospital KPI clock must supply a valid date");
  const date = new Date(ms);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const midnight = Date.UTC(year, month, date.getUTCDate());
  const monday = midnight - ((date.getUTCDay() + 6) % 7) * DAY;
  const to = ms + 1; // timestamps equal to the clock snapshot are included
  const months = Array.from({ length:12 }, (_, index) => {
    const from = Date.UTC(year, month + index - 11, 1);
    return { key:iso(from).slice(0, 7), from, to:index === 11 ? to : Date.UTC(year, month + index - 10, 1) };
  });
  const weeks = Array.from({ length:12 }, (_, index) => {
    const from = monday + (index - 11) * 7 * DAY;
    return { key:iso(from).slice(0, 10), from, to:index === 11 ? to : from + 7 * DAY };
  });
  return { ms, to, period:ms - 30 * DAY, activeSince:ms - 90 * DAY, months, weeks };
}

export function ageBand(dateOfBirth, asOf) {
  if (typeof dateOfBirth !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) return "unknown";
  const dob = timestamp(dateOfBirth);
  if (dob === null || dob > asOf || iso(dob).slice(0, 10) !== dateOfBirth) return "unknown";
  const now = new Date(asOf);
  let age = now.getUTCFullYear() - Number(dateOfBirth.slice(0, 4));
  if (iso(asOf).slice(5, 10) < dateOfBirth.slice(5, 10)) age -= 1;
  if (age > 125) return "unknown";
  if (age < 18) return "0-17";
  if (age < 40) return "18-39";
  if (age < 65) return "40-64";
  return "65+";
}
