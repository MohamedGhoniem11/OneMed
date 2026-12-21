import { describe, expect, it } from 'vitest';
import {
  classifyInRange, DAYS_PER_MEAN_MONTH, filterMeasurements, groupMeasurements, measurementLabel,
  measurementsFromRecords, periodBounds, rangeOverview, statistics, type MeasurementRecord,
} from './measurements';

const day = 86_400_000;
const row = (name: string, value: unknown, unit = '%', refs: Record<string,unknown> = {}) => ({ name, value, unit, ...refs });
const record = (id: string, values: unknown[], extra: MeasurementRecord = {}): MeasurementRecord => ({
  id, type:'lab', observedAt:'2026-01-20T11:30:00+02:00', data:{ values }, lifecycle:'accessible',
  source:'lab_upload', institution:'Synthetic Laboratory', institutionId:'synthetic-lab-key', ...extra,
});

describe('comparable recorded measurements', () => {
  it('normalizes exact analyte/unit aliases, retaining the original source and time in UTC', () => {
    const values = measurementsFromRecords([
      record('first', [row('Hemoglobin A1c', '٧٫٨', '٪', { referenceLow:4, referenceHigh:5.6 })]),
      record('old', [row('HbA1C', 7.6)], { observedAt:'2026-01-12', institution:'older-lab', institutionId:'older-lab' }),
    ]);
    expect(values.map(point => point.value)).toEqual([7.6,7.8]);
    expect(values[1]).toMatchObject({
      id:'first:0', recordId:'first', recordedName:'Hemoglobin A1c', name:'HbA1c', biomarker:'hba1c', unit:'%',
      observedAt:'2026-01-20T09:30:00.000Z', source:'lab_upload', institution:'Synthetic Laboratory', institutionId:'synthetic-lab-key',
      referenceLow:4, referenceHigh:5.6, rangeStatus:'above',
    });
    expect(values[0]).toMatchObject({ observedAt:'2026-01-12', institution:null, institutionId:'older-lab' });
    expect(measurementLabel('hba1c', 'ar')).toBe('السكر التراكمي');
    expect(groupMeasurements(values)[0]).toMatchObject({ id:'hba1c:%', biomarker:'hba1c', unit:'%', points:values });
  });

  it('never mixes different units, timing variants, or unknown specimens', () => {
    const points = measurementsFromRecords([record('panel', [
      row('Glucose, Fasting',105,'mg/dL'), row('Fasting blood sugar',107,'mg/dl'),
      row('Fasting glucose',5.9,'mmol/L'), row('Random glucose',110,'mg/dL'), row('Glucose',111,'mg/dL'),
      row('Serum creatinine',1.2,'mg/dL'), row('Creatinine',1.1,'mg/dL'), row('Urine creatinine',105,'mg/dL'),
      row('Fasting plasma glucose',105,'mg/dL'), row('T3',1,'ng/mL'), row('Free T3',1,'ng/mL'), row('Total T3',1,'ng/mL'),
      row('WBC',3400,'/uL'), row('white blood cell count',3.4,'×10³/µL'), row('WBC',3.4,'10^9/L'),
      row('TSH',2.5,'mIU/L'), row('TSH',2.5,'µIU/mL'), row('TSH',2.5,'MIU/L'),
      row('Systolic',120,'mm Hg'), row('Systolic',16,'kPa'), row('Body mass index',25,'kg/m²'),
    ])]);
    const groups = new Map(groupMeasurements(points).map(series => [series.id,series.points.length]));
    expect(groups.get('fasting-glucose:mg/dL')).toBe(2);
    expect(groups.get('fasting-glucose:mmol/L')).toBe(1);
    expect(groups.get('random-glucose:mg/dL')).toBe(1);
    expect(groups.get('glucose:mg/dL')).toBe(1);
    expect(groups.get('creatinine:mg/dL')).toBe(1);
    expect(groups.get('serum-creatinine:mg/dL')).toBe(1);
    expect(groups.get('fasting-plasma-glucose:mg/dL')).toBe(1);
    for (const id of ['t3','free-t3','total-t3']) expect(groups.get(id + ':ng/mL')).toBe(1);
    expect(groups.get('wbc:/µL')).toBe(1);
    expect(groups.get('wbc:10^3/µL')).toBe(1);
    expect(groups.get('wbc:10^9/L')).toBe(1);
    expect(groups.get('tsh:mIU/L')).toBe(1);
    expect(groups.get('tsh:µIU/mL')).toBe(1);
    expect(groups.get('bp-systolic:mmHg')).toBe(1);
    expect(groups.get('bp-systolic:kPa')).toBe(1);
    expect(groups.get('bmi:kg/m²')).toBe(1);
    expect(groups.size).toBe(18);
  });

  it('counts only recorded valid bounds, with no inferred ranges or source flags', () => {
    const points = measurementsFromRecords([record('panel', [
      row('HbA1c',5.6,'%',{ referenceLow:4,referenceHigh:5.6,flag:'high' }),
      row('HbA1c',4,'%',{ referenceLow:5 }), row('HbA1c',6.2,'%',{ referenceHigh:5.6 }),
      row('HbA1c',6.2,'%',{ flag:'normal' }), row('HbA1c',5.6,'%',{ referenceLow:8,referenceHigh:4 }),
      row('HbA1c',5.6,'%',{ referenceLow:0,referenceHigh:10,referenceUnit:'mmol/mol' }),
      row('HbA1c',4.1,'%',{ referenceLow:'not a number',referenceHigh:5.6 }),
    ])]);
    expect(points.map(point => point.rangeStatus)).toEqual(['in-range','below','above','unknown','unknown','unknown','unknown']);
    expect(rangeOverview(points)).toMatchObject({ total:7,eligible:3,inRange:1,outOfRange:2,unknown:4 });
    expect(rangeOverview(points).percentInRange).toBeCloseTo(100 / 3,12);
    expect(rangeOverview([])).toEqual({ total:0,eligible:0,inRange:0,outOfRange:0,unknown:0,percentInRange:null });
    expect(classifyInRange(0,0,1)).toBe('in-range');
    expect(classifyInRange(1,1,1)).toBe('unknown');
    expect(classifyInRange(1,NaN,3)).toBe('unknown');
  });

  it('excludes unconfirmed, censored, nonfinite, missing-unit and non-observation values', () => {
    const points = measurementsFromRecords([
      record('draft', [row('HbA1c',5)], { lifecycle:'manual_review' }),
      record('archived', [row('HbA1c',5)], { status:'archived' }),
      record('not-reviewed', [row('HbA1c',5)], { reviewed:false }),
      record('numeric-invalid', [
        row('HbA1c',NaN), row('HbA1c',Infinity), row('HbA1c','<8'),
        row('HbA1c','8.2 mg'), row('HbA1c','8,2'), row('HbA1c',8,''),
        row('HbA1c',8,'%',{ comparator:'<' }),
      ]),
      record('not-a-date', [row('HbA1c',5)], { observedAt:'2026-02-29',date:'2026-02-28' }),
      record('local-time-ambiguous', [row('HbA1c',5)], { observedAt:'2026-07-06T08:30:00' }),
      record('created-fallback', [row('HbA1c',5)], { observedAt:null, date:'2026-07-06', createdAt:'2026-07-06T00:00:00Z' }),
      record('legacy', [], { observedAt:null, date:'2024-02-29', data:{ hemoglobin:{value:14.5,unit:'g/dl'}, hba1c:6.5 } }),
    ]);
    expect(points.map(point => [point.recordId, point.biomarker, point.value])).toEqual([['legacy','hemoglobin',14.5]]);
  });

  it('does not mix different patient subjects or duplicate transport pages', () => {
    const first = record('a', [row('A1c',4)], { patientId:'fixture-subject-one' });
    const second = record('b', [row('A1c',7)], { patientId:'fixture-subject-two' });
    expect(measurementsFromRecords([first,second])).toEqual([]);
    expect(measurementsFromRecords([first,first])).toHaveLength(1);
    expect(measurementsFromRecords([null as unknown as MeasurementRecord, first])).toHaveLength(1);
  });
});

describe('UTC windows and descriptive statistics', () => {
  it('sets inclusive time windows, excluding future values and clamping a UTC leap date', () => {
    const asOf = new Date('2024-02-29T12:00:00Z');
    const to = asOf.getTime();
    expect(periodBounds('1y',asOf)).toEqual({ from:Date.parse('2023-02-28T12:00:00Z'),to });
    for (const elapsed of [30,90] as const) {
      const at = to - elapsed * day;
      const inputs = [{time:at-1,value:1},{time:at,value:2},{time:to,value:3},{time:to+1,value:4}];
      expect(filterMeasurements(inputs,elapsed === 30 ? '30d' : '90d',asOf).map(item => item.value)).toEqual([2,3]);
      expect(filterMeasurements(inputs,'all',asOf).map(item => item.value)).toEqual([1,2,3]);
    }
    expect(filterMeasurements([{time:to,value:3}],'all',new Date(NaN))).toEqual([]);
  });

  it('matches hand-calculated sample SD and irregular elapsed-date slope', () => {
    const t = Date.parse('2026-01-20T00:00:00Z');
    const points = [{ time:t + 40 * day,value:4 }, { time:t,value:2 }, { time:t + 10 * day,value:4 }];
    const result = statistics(points);
    expect(result).toMatchObject({ n:3,min:2,max:4,change:2,percentChange:100 });
    expect(result.mean).toBeCloseTo(10 / 3,12);
    expect(result.sd).toBeCloseTo(Math.sqrt(4/3),12);
    // Centered cross-product is 100/3 and elapsed-day sum of squares is 2600/3.
    expect(result.slopePerMonth).toBeCloseTo(DAYS_PER_MEAN_MONTH / 26,12);
  });

  it('leaves empty, zero-baseline, simultaneous and ambiguous statistics unknown as appropriate', () => {
    expect(statistics([])).toEqual({ n:0,mean:null,sd:null,min:null,max:null,change:null,percentChange:null,slopePerMonth:null });
    expect(statistics([{ time:1,value:0 }])).toMatchObject({ n:1,mean:0,sd:null,change:null,slopePerMonth:null });
    expect(statistics([{ time:1,value:0 },{ time:2,value:2 }])).toMatchObject({ change:2,percentChange:null });
    expect(statistics([{ time:1,value:2 },{ time:1,value:3 }])).toMatchObject({ n:2,change:null,slopePerMonth:null });
    expect(statistics([{ time:1,value:2 },{ time:1,value:3 },{ time:2,value:4 }])).toMatchObject({ change:null,percentChange:null });
    expect(statistics([{ time:1,value:1.7 },{ time:2,value:1.7 },{ time:3,value:1.7 }])).toMatchObject({
      mean:1.7,sd:0,slopePerMonth:0,change:0,percentChange:0,
    });
  });
});
