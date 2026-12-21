/** Educational adult categories from the 2025 AHA/ACC BP guideline. */
export const ADULT_BP_REFERENCE = Object.freeze({
  source: '2025 AHA/ACC adult blood pressure guideline',
  url: 'https://professional.heart.org/en/science-news/2025-high-blood-pressure-guideline/top-things-to-know',
  readerUrl: 'https://www.heart.org/en/health-topics/high-blood-pressure/understanding-blood-pressure-readings',
  systolicElevated: 120, systolicStage1: 130, systolicStage2: 140,
  diastolicStage1: 80, diastolicStage2: 90,
  systolicVeryHigh: 180, diastolicVeryHigh: 120,
});

export type BpCategory = 'normal' | 'elevated' | 'stage1' | 'stage2' | 'veryHigh';
type Value = { name?: unknown; value?: unknown; unit?: unknown };
type BpSource = { id: string; date: string; values?: readonly Value[] };
export type BpReading = {
  recordId: string; at: number; systolic: number | null; diastolic: number | null;
};

const normalize = (value: unknown) => typeof value === 'string'
  ? value.trim().normalize('NFKC').toLowerCase().replace(/[^a-z\p{Script=Arabic}]+/gu, '') : '';
const names = {
  systolic: new Set(['systolic', 'systolicbp', 'bpsystolic', 'systolicbloodpressure', 'bloodpressuresystolic', 'sbp', 'الضغطالانقباضي']),
  diastolic: new Set(['diastolic', 'diastolicbp', 'bpdiastolic', 'diastolicbloodpressure', 'bloodpressurediastolic', 'dbp', 'الضغطالانبساطي']),
} as const;

function measured(rows: readonly Value[], group: 'systolic' | 'diastolic'): number | null {
  const candidates = new Set<number>();
  for (const row of rows) {
    if (!row || !names[group].has(normalize(row.name)) || normalize(row.unit) !== 'mmhg' ||
      typeof row.value !== 'number' || !Number.isFinite(row.value) || row.value <= 0) continue;
    candidates.add(row.value);
  }
  return candidates.size === 1 ? candidates.values().next().value ?? null : null;
}

/** Values from distinct records are never joined into a single BP reading. */
export function bloodPressureReadings(rows: readonly BpSource[]): BpReading[] {
  return rows.flatMap(record => {
    const at = Date.parse(record.date);
    if (!Number.isFinite(at) || !Array.isArray(record.values)) return [];
    const systolic = measured(record.values, 'systolic');
    const diastolic = measured(record.values, 'diastolic');
    return systolic == null && diastolic == null ? [] : [{ recordId: record.id, at, systolic, diastolic }];
  }).sort((a,b) => a.at - b.at || a.recordId.localeCompare(b.recordId));
}

export function adultBpCategory(systolic: number | null, diastolic: number | null): BpCategory | null {
  const g = ADULT_BP_REFERENCE;
  const valid = (v: number | null): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
  const sys = valid(systolic) ? systolic : null;
  const dia = valid(diastolic) ? diastolic : null;
  if ((sys !== null && sys > g.systolicVeryHigh) || (dia !== null && dia > g.diastolicVeryHigh)) return 'veryHigh';
  if (sys === null || dia === null) return null;
  if (sys >= g.systolicStage2 || dia >= g.diastolicStage2) return 'stage2';
  if (sys >= g.systolicStage1 || dia >= g.diastolicStage1) return 'stage1';
  return sys >= g.systolicElevated ? 'elevated' : 'normal';
}

export function bpBands(axis: 'systolic' | 'diastolic', bottom: number, top: number) {
  const g = ADULT_BP_REFERENCE;
  const rows: Array<{ key: BpCategory; start: number; stop: number }> = axis === 'systolic'
    ? [{ key: 'normal', start: bottom, stop: g.systolicElevated },
      { key: 'elevated', start: g.systolicElevated, stop: g.systolicStage1 },
      { key: 'stage1', start: g.systolicStage1, stop: g.systolicStage2 },
      { key: 'stage2', start: g.systolicStage2, stop: g.systolicVeryHigh },
      { key: 'veryHigh', start: g.systolicVeryHigh, stop: top }]
    : [{ key: 'normal', start: bottom, stop: g.diastolicStage1 },
      { key: 'stage1', start: g.diastolicStage1, stop: g.diastolicStage2 },
      { key: 'stage2', start: g.diastolicStage2, stop: g.diastolicVeryHigh },
      { key: 'veryHigh', start: g.diastolicVeryHigh, stop: top }];
  return rows.map(row => ({ ...row, start: Math.max(bottom, row.start), stop: Math.min(top, row.stop) }))
    .filter(row => row.stop > row.start);
}
