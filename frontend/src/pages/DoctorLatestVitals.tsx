import { useTranslation } from 'react-i18next';
import { Card } from '../components/ui';
import type { MedicalRecord } from '../types';
import { filterMeasurements, measurementsFromRecords, type MeasurementPoint } from './dashboards/measurements';

const groups = [
  { label: 'bloodPressure', keys: ['bp-systolic', 'bp-diastolic'] },
  { label: 'heartRate', keys: ['heart-rate'] },
  { label: 'temperature', keys: ['body-temperature'] },
  { label: 'spo2', keys: ['spo2'] },
];

type Latest =
  | { kind: 'missing' }
  | { kind: 'multiple'; time: number }
  | { kind: 'recorded'; time: number; points: MeasurementPoint[] };

function latest(points: readonly MeasurementPoint[], keys: readonly string[]): Latest {
  // Use measured observation time, not the order received or upload time.
  const matches = points.filter(point => keys.includes(point.biomarker));
  if (!matches.length) return { kind: 'missing' };
  const time = matches[matches.length - 1].time;
  const readings = matches.filter(point => point.time === time);
  if (new Set(readings.map(point => point.recordId)).size !== 1
      || new Set(readings.map(point => point.biomarker)).size !== readings.length
      || new Set(readings.map(point => point.unit)).size !== 1) {
    // Do not infer an order inside the source date, or blend incomplete BP pairs.
    return { kind: 'multiple', time };
  }
  return { kind:'recorded', time, points:readings };
}

export function DoctorLatestVitals({ records }: { records: readonly MedicalRecord[] }) {
  const {t,i18n}=useTranslation();
  const points=filterMeasurements(measurementsFromRecords(records),'all');
  const number=new Intl.NumberFormat(i18n.language,{ maximumSignificantDigits:16 });
  const chronology=new Intl.DateTimeFormat(i18n.language,{ dateStyle:'medium',timeZone:'UTC' });

  return <Card title={t('latestVitals')} className="doctor-latest-vitals">
    <p className="doctor-row-context">{t('viewerVitalsScope')}</p>
    <dl className="grid cols-2 doctor-vital-list">
      {groups.map(({label,keys})=>{
        const reading=latest(points,keys);
        const point=reading.kind==='recorded' ? reading.points[0] : null;
        const title=point ? records.find(record=>record.id===point.recordId)?.title : '';
        const formatted=reading.kind==='recorded'
          ? keys.flatMap(key=>reading.points.filter(item=>item.biomarker===key).map(item=>number.format(item.value))).join(' / ')
          : '';
        return <div key={label} className="card stat" data-vital={label}>
          <dt className="label">{t(label)}</dt>
          <dd>
            {point && <strong className="value"><bdi>{formatted} {point.unit}</bdi></strong>}
            {reading.kind==='missing' && <span className="muted">{t('notRecorded')}</span>}
            {reading.kind==='multiple' && <span className="muted">{t('viewerVitalsMultiple')}</span>}
            {point && label==='bloodPressure' && reading.kind==='recorded' && reading.points.length===1 &&
              <span className="hint">{t(point.biomarker==='bp-systolic'?'viewerSystolicOnly':'viewerDiastolicOnly')}</span>}
            {reading.kind!=='missing' && <span className="doctor-vital-source">
              <time dateTime={point?.observedAt??new Date(reading.time).toISOString()}>{chronology.format(reading.time)}</time>
              {title && <bdi>{title}</bdi>}
              {point?.institution && point.institution!==title && <bdi>{point.institution}</bdi>}
            </span>}
          </dd>
        </div>;
      })}
    </dl>
  </Card>;
}
