import { isPublishedRecord } from "./clinical-values.js";

export const chartText = (value, max = 120) => typeof value === "string" ? value.trim().slice(0, max) : "";
export const explicitlyPublished = (record) => record?.reviewed === true && isPublishedRecord(record);

export function recordedDay(input) {
  const text = input instanceof Date && Number.isFinite(input.getTime()) ? input.toISOString() : input;
  const date = typeof text === "string" ? text.match(/^(\d{4}-\d{2}-\d{2})(?:$|T)/)?.[1] : null;
  const stamp = date && new Date(date + "T00:00:00.000Z");
  return stamp && Number.isFinite(stamp.getTime()) && stamp.toISOString().slice(0, 10) === date ? date : null;
}

export function recordedObservationDate(record) {
  for (const value of [record?.observedAt, record?.date, record?.collectedAt]) {
    const day = recordedDay(value);
    if (!day) continue;
    if (value === day) return day;
    // A datetime without an offset cannot be assigned the server machine's timezone.
    if (!(value instanceof Date) && !/T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) continue;
    const time = new Date(value);
    if (Number.isFinite(time.getTime())) return time.toISOString();
  }
  return null;
}

export function recordedValues(record) {
  const series = Array.isArray(record?.values) ? record.values
    : Array.isArray(record?.data?.values) ? record.data.values
      : record?.data && typeof record.data === "object" ? Object.entries(record.data).flatMap(([key, item]) =>
        item && typeof item === "object" && !Array.isArray(item) && Object.hasOwn(item, "value")
          ? [{ ...item, name: item.name ?? key }] : []) : [];
  return series.flatMap((value) => {
    const name = chartText(value?.name);
    if (!name || typeof value.value !== "number" || !Number.isFinite(value.value) || value.censored === true
        || [value.comparator, value.operator].some(marker => marker != null && marker !== "" && marker !== "=")) return [];
    const low = value.referenceLow ?? value.low;
    const high = value.referenceHigh ?? value.high;
    const unit = chartText(value.unit, 60);
    const ordered = !(Number.isFinite(low) && Number.isFinite(high) && low > high);
    const compatible = [value.referenceUnit, value.referenceLowUnit, value.referenceHighUnit]
      .every(referenceUnit => !referenceUnit || (unit && chartText(referenceUnit, 60) === unit));
    return [{
      name, value: value.value, unit,
      referenceLow: ordered && compatible && Number.isFinite(low) ? low : null,
      referenceHigh: ordered && compatible && Number.isFinite(high) ? high : null,
    }];
  });
}
