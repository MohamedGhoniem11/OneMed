import { knownMeasurement, type BiomarkerId } from './measurement-catalog';
export { measurementLabel } from './measurement-catalog';
export type { BiomarkerId } from './measurement-catalog';

export type MeasurementPeriod = 'all' | '30d' | '90d' | '1y';
export type RangeStatus = 'in-range' | 'below' | 'above' | 'unknown';
type Bounds = { referenceLow: number | null; referenceHigh: number | null };

// Accept typed client documents and raw API rows without trusting their runtime shape.
export interface MeasurementRecord {
  id?: unknown; patientId?: unknown; type?: unknown; observedAt?: unknown; date?: unknown; createdAt?: unknown;
  lifecycle?: unknown; status?: unknown; reviewed?: unknown; data?: unknown; values?: unknown;
  source?: unknown; sourceFormat?: unknown; institution?: unknown; institutionId?: unknown;
}
export interface MeasurementPoint extends Bounds {
  id: string; recordId: string; observedAt: string; time: number;
  biomarker: BiomarkerId; name: string; recordedName: string; unit: string; value: number;
  source: string | null; institution: string | null; institutionId: string | null; rangeStatus: RangeStatus;
}
export interface MeasurementSeries {
  id: string; biomarker: BiomarkerId; name: string; unit: string; points: MeasurementPoint[];
}
interface Sample { time:number; value:number }

const DAY = 86_400_000;
export const DAYS_PER_MEAN_MONTH = 365.2425 / 12;
const noBounds: Bounds = { referenceLow: null, referenceHigh: null };
const asObject = (value: unknown): Record<string,unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string,unknown> : null;
const text = (value: unknown): string | null => typeof value === 'string' ? value.trim() || null : null;

function number(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const decimal = value.normalize('NFKC').trim()
    .replace(/[\u0660-\u0669\u06F0-\u06F9]/g, digit => String(digit.charCodeAt(0) < 0x06F0
      ? digit.charCodeAt(0) - 0x0660 : digit.charCodeAt(0) - 0x06F0))
    .replace(/\u066B/g, '.');
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(decimal)) return null;
  const result = Number(decimal);
  return Number.isFinite(result) ? result : null;
}

// Date-only clinical dates are UTC days; zoned instants are normalized to UTC.
// Reject implicit local timestamps, fallback upload times and impossible dates.
function observation(raw: unknown): { time:number; observedAt:string } | null {
  if (raw instanceof Date) {
    const time = raw.getTime();
    return Number.isFinite(time) ? { time, observedAt:raw.toISOString() } : null;
  }
  if (typeof raw !== 'string') return null;
  const input = raw.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d))?$/.exec(input);
  if (!match) return null;
  const [, year, month, day] = match.map((part, index) => index === 0 ? NaN : Number(part));
  const days = [31,(year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)) ? 29 : 28,31,30,31,30,31,31,30,31,30,31];
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > days[month - 1]) return null;
  const time = Date.parse(input);
  return Number.isFinite(time) ? { time, observedAt: input.length === 10 ? input : new Date(time).toISOString() } : null;
}

function recordedTime(record: MeasurementRecord) {
  if (record.observedAt != null) return observation(record.observedAt);
  const legacyDate = observation(record.date);
  return legacyDate && legacyDate.time !== observation(record.createdAt)?.time ? legacyDate : null;
}

function values(record: MeasurementRecord): readonly unknown[] {
  const data = asObject(record.data);
  if (Array.isArray(data?.values)) return data.values;
  if (Array.isArray(record.values) && record.values.some(row => text(asObject(row)?.unit))) return record.values;
  // Legacy scalar data has no unit metadata and cannot be made comparable.
  return data ? Object.entries(data).flatMap(([name, raw]) => {
    const value = asObject(raw);
    return value && text(value.unit) ? [{ ...value, name: text(value.name) ?? name }] : [];
  }) : [];
}

function readBounds(row: Record<string,unknown>, recordedName: string, unit: string): Bounds {
  const low = number(row.referenceLow);
  const high = number(row.referenceHigh);
  const referenceUnit = text(row.referenceUnit);
  if ((row.referenceLow != null && low === null) || (row.referenceHigh != null && high === null)
      || (low !== null && high !== null && low >= high)
      || (referenceUnit && knownMeasurement(recordedName, referenceUnit)?.unit !== unit)) return noBounds;
  return { referenceLow: low, referenceHigh: high };
}

export function classifyInRange(value: number, low: number | null, high: number | null): RangeStatus {
  if (!Number.isFinite(value) || (low === null && high === null)
      || (low !== null && !Number.isFinite(low)) || (high !== null && !Number.isFinite(high))
      || (low !== null && high !== null && low >= high)) return 'unknown';
  if (low !== null && value < low) return 'below';
  if (high !== null && value > high) return 'above';
  return 'in-range';
}

export function measurementsFromRecords(records: readonly MeasurementRecord[]): MeasurementPoint[] {
  const validRecords = records.filter(record => record && typeof record === "object" && !Array.isArray(record));
  const subjects = new Set(validRecords.map(row => text(row.patientId)).filter(Boolean));
  if (subjects.size > 1) return []; // Never blend two people's readings in a care chart.
  const points: MeasurementPoint[] = [];
  const seen = new Set<string>();
  for (const record of validRecords) {
    const recordId = text(record.id);
    const when = recordedTime(record);
    const type = text(record.type)?.toLowerCase();
    if (!recordId || !when || !type || !['lab','vital','vitals'].includes(type) || seen.has(recordId)
        || record.reviewed === false || (record.lifecycle != null && record.lifecycle !== 'accessible')
        || ['needs_review','manual_review','archived','pending','quarantined'].includes(text(record.status) ?? '')) continue;
    seen.add(recordId);
    const institutionId = text(record.institutionId);
    const institutionName = text(record.institution);
    for (const [index, raw] of values(record).entries()) {
      const row = asObject(raw);
      if (!row || row.comparator != null && row.comparator !== '') continue;
      const recordedName = text(row.name);
      const unit = text(row.unit);
      const amount = number(row.value);
      if (!recordedName || !unit || amount === null) continue;
      const known = knownMeasurement(recordedName, unit);
      if (!known) continue;
      const bounds = readBounds(row, recordedName, known.unit);
      points.push({
        id:recordId + ':' + index, recordId, recordedName, value:amount, ...known, ...when, ...bounds,
        institution:institutionName !== institutionId ? institutionName : null, institutionId,
        source:text(row.source) ?? text(record.source) ?? text(record.sourceFormat),
        rangeStatus:classifyInRange(amount, bounds.referenceLow, bounds.referenceHigh),
      });
    }
  }
  return points.sort((a,b) => a.time - b.time || a.id.localeCompare(b.id));
}

export function groupMeasurements(points: readonly MeasurementPoint[]): MeasurementSeries[] {
  const ordered = [...points].sort((a,b) => a.time - b.time || a.id.localeCompare(b.id));
  const series = new Map<string, MeasurementSeries>();
  for (const point of ordered) {
    const id = point.biomarker + ':' + point.unit;
    const existing = series.get(id);
    if (existing) existing.points.push(point);
    else series.set(id, { id, biomarker:point.biomarker, name:point.name, unit:point.unit, points:[point] });
  }
  return [...series.values()].sort((a,b) => a.id.localeCompare(b.id, 'en'));
}

export function periodBounds(period: MeasurementPeriod, asOf: Date | number = Date.now()) {
  const now = new Date(asOf instanceof Date ? asOf.getTime() : asOf);
  const to = now.getTime();
  let from: number | null = null;
  if (period === '30d' || period === '90d') from = to - (period === '30d' ? 30 : 90) * DAY;
  else if (period === '1y') {
    const day = now.getUTCDate();
    now.setUTCDate(1);
    now.setUTCFullYear(now.getUTCFullYear() - 1);
    const endOfMonth = new Date(now);
    endOfMonth.setUTCMonth(endOfMonth.getUTCMonth() + 1, 0);
    now.setUTCDate(Math.min(day, endOfMonth.getUTCDate()));
    from = now.getTime();
  }
  return { from, to };
}
export function filterMeasurements<T extends Sample>(points: readonly T[], period: MeasurementPeriod,
  asOf?: Date | number): T[] {
  const { from, to } = periodBounds(period, asOf);
  return points.filter(point => Number.isFinite(point.time) && point.time <= to && (from === null || point.time >= from));
}

const finite = (value: number) => Number.isFinite(value) ? value : null;

export function statistics(input: readonly Sample[]) {
  const points = input.filter(x => Number.isFinite(x.time) && Number.isFinite(x.value)).sort((a,b) => a.time - b.time);
  const n = points.length;
  const empty = { n, mean:null, sd:null, slopePerMonth:null, change:null, percentChange:null, min:null, max:null };
  if (!n) return empty;
  const first = points[0], last = points[n - 1];
  const toMonth = (point: Sample) => (point.time - first.time) / (DAYS_PER_MEAN_MONTH * DAY);
  let mean = 0, timeMean = 0, xx = 0, xy = 0, yy = 0, min = first.value, max = first.value;
  let comparable = first.time !== last.time;
  for (const [index, point] of points.entries()) {
    const time = toMonth(point);
    const dx = time - timeMean, dy = point.value - mean;
    timeMean += dx / (index + 1);
    mean += dy / (index + 1);
    xx += dx * (time - timeMean); xy += dx * (point.value - mean); yy += dy * (point.value - mean);
    min = Math.min(min, point.value); max = Math.max(max, point.value);
    if ((point.time === first.time && point.value !== first.value)
        || (point.time === last.time && point.value !== last.value)) comparable = false;
  }
  const change = comparable ? finite(last.value - first.value) : null;
  return {
    n, mean:finite(mean), min, max, change,
    sd:n > 1 ? finite(Math.sqrt(yy / (n - 1))) : null,
    slopePerMonth:xx > 0 ? finite(xy / xx) : null,
    percentChange:change !== null && first.value !== 0 ? finite(change / first.value * 100) : null,
  };
}

export function rangeOverview(points: readonly MeasurementPoint[]) {
  let inRange = 0, outOfRange = 0;
  for (const point of points) {
    if (point.rangeStatus === 'in-range') inRange += 1;
    else if (point.rangeStatus === 'above' || point.rangeStatus === 'below') outOfRange += 1;
  }
  const eligible = inRange + outOfRange;
  return { total:points.length, eligible, inRange, outOfRange, unknown:points.length - eligible,
    percentInRange:eligible ? inRange / eligible * 100 : null };
}
