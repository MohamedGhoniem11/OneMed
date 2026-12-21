export const DAY_MS = 86_400_000;

export type DocumentedCourse = {
  id: string;
  name: string;
  dose?: string;
  startDate: string;
  endDate: string | null;
  status: 'active' | 'past';
};
export type CourseSegment = {
  id: string; name: string; dose?: string; status: 'active' | 'past';
  start: number; end: number | null; left: number; right: number; days: number | null;
};
export type TimelineInput = {
  id: string;
  type: string;
  title?: string | null;
  date?: string | null;
  observedAt?: string | null;
  institution?: string | null;
  institutionName?: string | null;
  modality?: string | null;
  bodyRegion?: string | null;
};

export function utcDay(value: number): number {
  return Math.floor(value / DAY_MS) * DAY_MS;
}

export function documentedDay(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const ms = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value ? ms : null;
}

export function courseSegments(courses: readonly DocumentedCourse[], now: number, from?: number) {
  const first = from === undefined ? -Infinity : utcDay(from);
  const last = utcDay(now);
  const segments: CourseSegment[] = [];
  let incomplete = 0;
  for (const course of courses) {
    const start = documentedDay(course.startDate);
    const end = course.endDate === null ? null : documentedDay(course.endDate);
    if (!course.id || typeof course.name !== "string" || !course.name.trim() || start === null || (end !== null && end < start) ||
        (course.endDate !== null && end === null) || (course.status === 'past' && end === null) ||
        (course.status !== 'active' && course.status !== 'past')) {
      incomplete++;
      continue;
    }
    // A missing end is still missing. The visible active segment ending at
    // the snapshot is not persisted, labeled as an end date or used as days.
    const left = Math.max(start, first);
    const right = Math.min(end ?? last, last);
    if (left > right) continue;
    segments.push({
      id: course.id, name: course.name, dose: course.dose, status: course.status, start, end,
      left, right, days: end === null ? null : (end - start) / DAY_MS + 1,
    });
  }
  segments.sort((a, b) => Number(b.status === 'active') - Number(a.status === 'active') ||
    a.start - b.start || a.id.localeCompare(b.id));
  return { segments, incomplete };
}

export function recordedTime(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return documentedDay(value);
  if (!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) || documentedDay(value.slice(0, 10)) === null) return null;
  const at = Date.parse(value);
  return Number.isFinite(at) ? at : null;
}

export type TimelineRow = TimelineInput & { at: number | null };
export function timelineRows(records: readonly TimelineInput[], now: number, from?: number) {
  const events: TimelineRow[] = [];
  const undated: TimelineRow[] = [];
  for (const record of records) {
    if (!record.id || (record.type !== 'imaging' && record.type !== 'visit')) continue;
    const at = recordedTime(record.observedAt ?? record.date);
    if (at === null) undated.push({ ...record, at: null });
    else if (at <= now && (from === undefined || at >= from)) events.push({ ...record, at });
  }
  events.sort((a, b) => (b.at ?? 0) - (a.at ?? 0) || a.id.localeCompare(b.id));
  return { events, undated };
}
