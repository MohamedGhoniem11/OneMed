import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { getDashboardMedications } from '../../../api/care-dashboard';
import { Badge, DataTable, Empty } from '../../../components/ui';
import { usePatientExtraCopy } from './copy';
import { courseSegments, DAY_MS, type CourseSegment } from './model';
import { ExtraPanel } from './sections';
import { useExtraRead } from './useExtraRead';

type Labels = ReturnType<typeof usePatientExtraCopy>;
const ISO_FIRST = 252;
const ISO_LAST = 882;
const ACTIVE = 'active';

function MedicationChart({ rows, copy }: { rows: CourseSegment[]; copy: Labels }) {
  const { w, showDate } = copy;
  const hint=useId();
  const first = Math.min(...rows.map(row => row.left));
  const last = Math.max(...rows.map(row => row.right));
  const x = (day: number) => ISO_FIRST + (day - first) / (last + DAY_MS - first) * (ISO_LAST - ISO_FIRST);
  const span = (last - first) / DAY_MS;
  const ticks = [...new Set(Array.from({ length: Math.min(5, span + 1) }, (_, i) =>
    first + Math.round(i * span / Math.max(1, Math.min(4, span))) * DAY_MS))];
  const active = rows.filter(row => row.status === ACTIVE);
  const past = rows.filter(row => row.status === 'past');
  let y = 50;
  const groups = [
    { rows: active, label: w.active },
    { rows: past, label: w.past },
  ].filter(group => group.rows.length).map(group => {
    const heading = y;
    y += 18;
    const lanes = group.rows.map(row => {
      const lane = y;
      y += 32;
      return { row, lane };
    });
    y += 12;
    return { heading, label: group.label, lanes };
  });
  return <>
    <p className="hint patient-extra-scroll-hint" id={hint}>{w.scrollTimeline}</p>
    <div className="patient-extra-gantt-scroll" role="region" aria-label={w.medications} aria-describedby={hint} tabIndex={0}
      data-testid="medication-gantt-scroll" dir="ltr">
      <svg viewBox={'0 0 922 ' + y} className="patient-extra-gantt" role="img" aria-label={w.medications}>
        <line x1={ISO_FIRST} x2={ISO_LAST} y1="28" y2="28" className="patient-extra-axis"/>
        {ticks.map((day, i) => <g key={day}>
          <text x={x(day)} y="15" className="patient-extra-tick" textAnchor={i === 0 ? "start" : i === ticks.length - 1 ? "end" : "middle"}>{showDate(day)}</text>
          <line x1={x(day)} x2={x(day)} y1="29" y2={y - 6} className="patient-extra-gridline"/>
        </g>)}
        {groups.map(({ heading, label, lanes }) => <g key={label}>
          <text x="14" y={heading} className="patient-extra-heading">{label}</text>
          {lanes.map(({ row, lane }) => <g key={row.id}>
            <title>{row.name} · {showDate(row.start)} · {showDate(row.end)}</title>
            <text x="14" y={lane + 13} className="patient-extra-lane-label">
              {row.name.length > 27 ? row.name.slice(0, 26) + '…' : row.name}
            </text>
            <rect x={x(row.left)} y={lane} rx="4" height="17" width={Math.max(1, x(row.right + DAY_MS) - x(row.left))}
              className={'patient-extra-course' + (row.end === null ? ' is-open' : '') +
                (row.status === ACTIVE ? ' is-active' : ' is-past')} />
          </g>)}
        </g>)}
      </svg>
    </div>
    <div className="patient-extra-legend">
      <span><i className="patient-extra-swatch is-active" aria-hidden="true"/>{w.active}</span>
      <span><i className="patient-extra-swatch is-past" aria-hidden="true"/>{w.past}</span>
      {rows.some(row => row.end === null) && <span><i className="patient-extra-swatch is-open" aria-hidden="true"/>{w.open}</span>}
    </div>
  </>;
}

function CourseTable({ rows, copy }: { rows: CourseSegment[]; copy: Labels }) {
  const { w, showDate, countText } = copy;
  return <DataTable className="patient-extra-course-table" caption={w.medications} responsive="stack">
    <thead role="rowgroup"><tr role="row">
      {[w.medicine, w.dose, w.recordedStatus, w.start, w.end, w.span].map(h=>
        <th key={h} role="columnheader" scope="col">{h}</th>)}
    </tr></thead>
    <tbody role="rowgroup">{rows.map(row => <tr role="row" key={row.id}>
      <th role="rowheader" scope="row"><bdi>{row.name}</bdi></th>
      <td role="cell" data-label={w.dose}><bdi>{row.dose || w.unknown}</bdi></td>
      <td role="cell" data-label={w.recordedStatus}><span><Badge tone={row.status === ACTIVE ? 'green' : 'gray'}>{row.status === ACTIVE ? w.active : w.past}</Badge></span></td>
      <td role="cell" data-label={w.start}><bdi>{showDate(row.start)}</bdi></td>
      <td role="cell" data-label={w.end}><bdi>{showDate(row.end)}</bdi></td>
      <td role="cell" data-label={w.span}>{row.days === null ? w.unknown : countText(w.days, row.days)}</td>
    </tr>)}</tbody>
  </DataTable>;
}

export function MedicationTimeline({ from, now }: { from?: number; now: number }) {
  const copy = usePatientExtraCopy();
  const { w } = copy;
  const state = useExtraRead(getDashboardMedications);
  const [table, setTable] = useState(false);
  const meds = state.value;
  const { segments, incomplete } = courseSegments(meds?.courses ?? [], now, from);
  const serverUndated = meds?.undatedCount ?? 0;
  const undated = incomplete + (Number.isSafeInteger(serverUndated) && serverUndated > 0 ? serverUndated : 0);
  const hasOpen = segments.some(row => row.end === null);
  return <ExtraPanel title={w.medications} loading={state.loading} failed={state.failed}
    failureMessage={w.medError} retry={state.retry}>
    <p className="muted">{w.medicationIntro}</p>
    {meds?.complete === false && <p className="alert amber" role="status">{w.medicationPartial}</p>}
    {!segments.length ? <Empty message={w.noCourse}/> : <>
      <div className="patient-extra-actions">
        <button type="button" className="btn outline" onClick={() => setTable(!table)}>
          {table ? w.chart : w.table}
        </button>
      </div>
      {table ? <CourseTable rows={segments} copy={copy}/> : <MedicationChart rows={segments} copy={copy}/>}
      <p className="hint">{table ? w.inclusive : w.periodNote}</p>
      {hasOpen && <p className="hint">{w.openNote}</p>}
    </>}
    {undated > 0 && <p className="alert amber" role="status">{copy.countText(w.unplotted, undated)}</p>}
    <Link to="/app/patient/prescriptions" className="btn outline">{w.prescriptions}</Link>
  </ExtraPanel>;
}
