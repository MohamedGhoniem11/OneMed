import { useState } from 'react';
import { rangeOverview, type MeasurementPoint } from '../measurements';
import { numberLabel, type PatientLabels } from './copy';

export function RangeOverview({ points,c }: {points:MeasurementPoint[];c:PatientLabels}) {
  const [table,setTable] = useState(false);
  const stats = rangeOverview(points);
  const percent=stats.percentInRange;
  const shownPercent=percent===null ? '' : new Intl.NumberFormat(c.locale, {
    style:'percent', maximumFractionDigits:1,
  }).format(percent / 100);
  const rows = [[c.within,stats.inRange,'in'],[c.outside,stats.outOfRange,'out'],[c.unknown,stats.unknown,'unknown']] as const;
  return <div data-testid="range-overview">
    <p className="care-patient-note">{c.rangeHelp}</p>
    {percent===null
      ? <p>{c.noneComparable}</p>
      : <div className="care-patient-range">
        {!table && <svg viewBox="0 0 132 132" className="care-patient-ring" aria-hidden="true">
          <circle className="care-patient-ring-out" cx="66" cy="66" r="52" fill="none" strokeWidth="14"/>
          {percent>0 && <circle className="care-patient-ring-in" cx="66" cy="66" r="52" fill="none" strokeWidth="14"
            transform="rotate(-90 66 66)" pathLength="100" strokeDasharray={`${percent} 100`}/>}
          <text className="care-patient-ring-number" x="66" y="74" textAnchor="middle" lang={c.locale} style={{direction:'ltr'}}>{shownPercent}</text>
        </svg>}
        <div><strong data-testid="range-overview-count">{numberLabel(stats.inRange,c)} {c.of} {numberLabel(stats.eligible,c)}</strong>
          <p className="care-patient-note">{c.within}</p></div>
      </div>}
    <button type="button" className="btn outline" onClick={()=>setTable(!table)}>{table?c.graph:c.tabular}</button>
    {table ? <div className="care-patient-table-wrap"><table className="care-patient-table">
      <thead><tr><th scope="col">{c.status}</th><th scope="col">{c.count}</th></tr></thead>
      <tbody>{rows.map(([label,count])=><tr key={label}><th scope="row">{label}</th><td><bdi>{numberLabel(count,c)}</bdi></td></tr>)}</tbody>
    </table></div> : <ul className="care-patient-legend">
      {rows.map(([label,count,tone])=><li className={`care-patient-range-${tone}`} key={label}><i aria-hidden="true"/>{label}: <bdi>{numberLabel(count,c)}</bdi></li>)}
    </ul>}
  </div>;
}
