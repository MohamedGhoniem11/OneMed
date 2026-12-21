import type { DashboardRecord } from '../../../api/care-dashboard';
import { statistics, type MeasurementPeriod, type MeasurementPoint, type MeasurementSeries } from '../measurements';
import { dateLabel, type PatientLabels } from './copy';

export type DashboardPeriod = MeasurementPeriod;
export const periods:DashboardPeriod[] = ['all','30d','90d','1y'];

export function ownRecordTime(record:DashboardRecord) {
  const raw = record as DashboardRecord & {observedAt?:string|null};
  const value = Object.prototype.hasOwnProperty.call(record,'observedAt') ? raw.observedAt : record.date;
  if (typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(value)) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0,10) !== value.slice(0,10) && value.length===10) return null;
  return ms;
}

export function recordsInPeriod(records:DashboardRecord[], from:number|undefined, now:number) {
  return records.filter(record=>{
    const t = ownRecordTime(record);
    return t!==null && t<=(now) && (from===undefined||t>=from);
  });
}

export function knownInstitution(record:DashboardRecord|MeasurementPoint) {
  const label = record.institution?.trim();
  const id = 'institutionId' in record ? record.institutionId : undefined;
  if (!label || label===id || /^[a-f0-9]{8}-[a-f0-9-]{27}$/i.test(label)
      || /^(inst[_-]|institution[_-]|[a-f0-9]{24,}$)/.test(label)) return null;
  return label;
}

export function measurementSource(point:MeasurementPoint,c:PatientLabels) {
  return knownInstitution(point) ?? (point.source?.trim() || c.unavailable);
}

export function comparableSeries(series:MeasurementSeries[], selected:string|null) {
  const candidates = series.filter(series=>!['bp-systolic','bp-diastolic'].includes(series.biomarker));
  return candidates.find(series=>series.id===selected) ?? candidates.find(series=>series.biomarker==='hba1c') ?? candidates[0];
}

export function sharedReference(points:MeasurementPoint[]) {
  const first = points[0];
  if (!first || first.rangeStatus==='unknown'||first.referenceLow===null||first.referenceHigh===null) return null;
  const low=first.referenceLow, high=first.referenceHigh;
  return points.every(row=>row.referenceLow===low && row.referenceHigh===high && row.rangeStatus!=='unknown') ? [low,high] as const : null;
}

export function plainTrend(points:MeasurementPoint[],c:PatientLabels) {
  const {change}=statistics(points);
  if (change===null) return c.noTrend;
  return change>0?c.higher:change<0?c.lower:c.same;
}

export type FrequencyRow = {month:string; label:string; values:number[]};
type Key = 'lab'|'vital'|'imaging'|'prescription'|'note'|'visit'|'other';
const kinds:Key[] = ['visit','lab','vital','imaging','prescription','note','other'];
const typeOf = (type:string):Key => type==='vitals'?'vital':kinds.includes(type as Key)?type as Key:'other';

export function monthlyFrequency(records:DashboardRecord[], by:'type'|'institution', c:PatientLabels) {
  const eligible = records.filter(row=>by!=='institution'||row.type==='visit');
  const group = (record:DashboardRecord) => by==='type'?typeOf(record.type):knownInstitution(record)??c.unavailable;
  const keys = by==='type' ? kinds.filter(key=>eligible.some(record=>typeOf(record.type)===key))
    : [...new Set(eligible.map(group))].sort((a,b)=>a.localeCompare(b,c.locale));
  const counts = new Map<string,number[]>();
  for (const record of eligible) {
    const observed=ownRecordTime(record);
    if (observed===null) continue;
    const month=new Date(observed).toISOString().slice(0,7);
    const row=counts.get(month)??keys.map(()=>0);
    const index=keys.findIndex(key=>key===group(record));
    if (index>=0) row[index]+=1;
    counts.set(month,row);
  }
  return { labels:keys.map(key=>by==='type'?c[key as Key]:key),rows:[...counts].sort(([a],[b])=>a.localeCompare(b))
    .map(([month,values]):FrequencyRow=>({month,label:dateLabel(month,c,true),values})) };
}
