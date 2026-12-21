import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { clinicalCopy } from '../../clinical/clinical-source-copy';
import { CalendarDays, FileImage, Scan, ScanLine } from 'lucide-react';
import { getDashboardRecords, type DashboardProfile, type DashboardRecords } from '../../../api/care-dashboard';
import { useAuth } from '../../../auth/AuthContext';
import { Badge, Empty } from '../../../components/ui';
import { MedicationTimeline } from './MedicationTimeline';
import { usePatientExtraCopy } from './copy';
import { timelineRows, type TimelineRow } from './model';
import { ExtraPanel } from './sections';
import { useExtraRead } from './useExtraRead';
import { usePatientRead, type PatientReadSource } from '../patient/data';

type Props = {
  from?: number; now: number; onOpenRecord: (id: string) => void;
  profileSource: PatientReadSource<DashboardProfile>;
  recordsSource?: PatientReadSource<DashboardRecords>;
};
const loadRecords = (signal: AbortSignal) => getDashboardRecords(undefined, signal);

function RecordedConditions({ source }: { source: PatientReadSource<DashboardProfile> }) {
  const { w } = usePatientExtraCopy();
  const state = usePatientRead(source);
  const { i18n } = useTranslation();
  const c = clinicalCopy(i18n.language);
  const conditions = state.data?.conditions ?? [];
  const allergies = state.data?.allergies ?? [];
  return <ExtraPanel title={w.conditions} loading={state.status === 'loading'} failed={state.status === 'error'}
    failureMessage={w.profileError} retry={state.retry}>
    <p className="muted">{w.conditionNote}</p>
    <div className="patient-extra-facts">
      <div><h3>{w.condition}</h3>
        {conditions.length ? <ul className="patient-extra-tags">{conditions.map((item, i) => <li key={i}>
          <bdi>{item.name}</bdi><Badge tone={item.status === 'stable' ? 'green' : item.status === 'monitor' ? 'amber' : 'gray'}>
            {item.status === 'stable' ? w.stable : item.status === 'monitor' ? w.monitor : w.unknown}
          </Badge>
        </li>)}</ul> : <Empty message={w.noConditions}/>}
      </div>
      <div><h3>{w.allergy}</h3>
        <p className="muted">{c.allergyUnknown}</p>
        {allergies.length ? <ul className="patient-extra-tags">{allergies.map((item, i) => <li key={i}>
          <bdi>{item.name}</bdi><Badge tone={item.severity === 'critical' ? 'red' : 'gray'}>
            {item.severity === 'critical' ? w.critical : item.severity === 'other' ? w.other : w.unknown}
          </Badge>
        </li>)}</ul> : <Empty message={w.noAllergies}/>}
      </div>
    </div>
    <Link className="btn sm outline" to="/app/patient/settings#reported-health">{c.clinicalEditor}</Link>
  </ExtraPanel>;
}

function TimelineItem({ row, onOpenRecord }: { row: TimelineRow; onOpenRecord: Props['onOpenRecord'] }) {
  const { w, showDate } = usePatientExtraCopy();
  const modality = typeof row.modality === 'string' && row.modality.trim() ? row.modality.trim() : undefined;
  const code = modality?.toUpperCase();
  const Icon = row.type === 'visit' ? CalendarDays : code === 'CT' || code === 'MR' || code === 'MRI'
    ? Scan : code === 'US' || code === 'ULTRASOUND' ? ScanLine : FileImage;
  return <li className="patient-extra-event">
    <span className="patient-extra-event-icon" aria-hidden="true"><Icon size={19}/></span>
    <article className="patient-extra-event-content">
      <div>
        <div className="patient-extra-event-meta">
          <Badge tone="blue">{row.type === 'visit' ? w.visit : w.imaging}</Badge>
          {row.type === 'imaging' && <bdi>{modality || w.noModality}</bdi>}
          {row.at !== null
            ? <time dateTime={new Date(row.at).toISOString()}>{showDate(row.at)}</time>
            : <span>{w.unknown}</span>}
        </div>
        <h3><bdi>{row.title || w.unnamed}</bdi></h3>
        {row.institution && <p className="muted"><bdi>{row.institution}</bdi></p>}
      </div>
      <button type="button" className="btn outline" onClick={() => onOpenRecord(row.id)}>{w.openRecord}</button>
    </article>
  </li>;
}

type TimelineState = { value?: DashboardRecords | null; loading: boolean; failed: boolean; retry: () => void };
function StudyTimeline({ from, now, onOpenRecord, state }: Props & { state: TimelineState }) {
  const { w } = usePatientExtraCopy();
  const { events, undated } = timelineRows(state.value?.records ?? [], now, from);
  return <ExtraPanel title={w.timeline} loading={state.loading} failed={state.failed}
    failureMessage={w.timelineError} retry={state.retry}>
    {state.value?.complete === false && <p className="alert amber" role="status">{w.partial}</p>}
    {events.length ? <ol className="patient-extra-event-list">
      {events.map(row => <TimelineItem key={row.id} row={row} onOpenRecord={onOpenRecord}/>)}
    </ol> : <Empty message={w.noTimeline}/>}
    {undated.length > 0 && <>
      <h3>{w.unknownTimeline}</h3>
      <ul className="patient-extra-event-list">
        {undated.map(row => <TimelineItem key={row.id} row={row} onOpenRecord={onOpenRecord}/>)}
      </ul>
    </>}
  </ExtraPanel>;
}

function SharedTimeline(props: Props & { recordsSource: PatientReadSource<DashboardRecords> }) {
  const state = usePatientRead(props.recordsSource);
  return <StudyTimeline {...props} state={{ value: state.data, loading: state.status === 'loading',
    failed: state.status === 'error', retry: state.retry }}/>;
}

function IndependentTimeline(props: Props) {
  const state = useExtraRead(loadRecords);
  return <StudyTimeline {...props} state={state}/>;
}

function Extras(props: Props) {
  return <div className="patient-extra-stack">
    <MedicationTimeline from={props.from} now={props.now}/>
    <RecordedConditions source={props.profileSource}/>
    {props.recordsSource ? <SharedTimeline {...props} recordsSource={props.recordsSource}/> : <IndependentTimeline {...props}/>}
  </div>;
}

export function PatientExtras(props: Props) {
  const { session } = useAuth();
  return session?.user.role === 'patient' ? <Extras key={session.user.uid} {...props}/> : null;
}
