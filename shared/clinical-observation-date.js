// Date-only observations use the Egyptian clinical calendar, not the time a form was submitted.
const cairoDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" });
export function latestObservationDay(now = new Date()) {
  const parts = Object.fromEntries(cairoDate.formatToParts(now).map(p => [p.type, p.value]));
  return [parts.year, parts.month, parts.day].join("-");
}
const inputDate = /^(\d{4})-(\d{2})-(\d{2})(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d))?$/;
export function validObservationDate(value, now = new Date()) {
  if (value instanceof Date) return Number.isFinite(value.valueOf()) && value <= now;
  if (typeof value !== "string" || !inputDate.test(value)) return false;
  const day = value.slice(0, 10);
  const midnight = new Date(day + "T00:00:00Z");
  if (day.startsWith("0000-") || !Number.isFinite(midnight.valueOf()) || midnight.toISOString().slice(0, 10) !== day) return false;
  return value.length === 10 ? day <= latestObservationDay(now) : Number.isFinite(Date.parse(value)) && Date.parse(value) <= now.valueOf();
}
