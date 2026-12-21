import { useId, useState, type ReactNode } from 'react';
import { Skeleton } from '../../../components/ui';
import { groupMeasurements, type MeasurementPoint } from '../measurements';
import { friendlyMeasurement, type PatientLabels } from './copy';
import { usePatientRead, type PatientReadSource } from './data';
import { comparableSeries, plainTrend } from './model';

import { LabLine, ComparisonBars, ReadingTable } from './LabVisuals';

export function Loading({c}:{c:PatientLabels}) {
  return <div role="status" aria-busy="true"><span className="sr-only">{c.loading}</span><Skeleton lines={3}/></div>;
}

export function SectionRead<T>({source,title,c,children,testId,wide=false}:{
  source:PatientReadSource<T>;title:string;c:PatientLabels;children:(data:T)=>ReactNode;testId?:string;wide?:boolean;
}) {
  const id=useId();
  const read=usePatientRead(source);
  return <section className={`care-patient-panel${wide?' care-patient-wide':''}`} aria-labelledby={id} data-testid={testId}>
    <h2 id={id}>{title}</h2>
    {read.status==='loading' && <Loading c={c}/>}
    {read.status==='error' && <div role="alert" className="care-patient-alert">{c.error}
      <button type="button" className="btn outline" onClick={read.retry}>{c.retry}</button>
    </div>}
    {read.status==='ready' && children(read.data)}
  </section>;
}

export function PartialNotice({c}:{c:PatientLabels}) {
  return <p className="care-patient-note">{c.partial}</p>;
}

export function MeasurementWidget({points,selected,onChange,onOpenRecord,c,showRanges,comparison=false,complete}:{
  points:MeasurementPoint[];selected:string|null;onChange:(id:string)=>void;onOpenRecord:(id:string)=>void;
  c:PatientLabels;showRanges:boolean;comparison?:boolean;complete:boolean;
}) {
  const [table,setTable]=useState(false);
  const list=groupMeasurements(points).filter(row=>row.biomarker!=='bp-systolic'&&row.biomarker!=='bp-diastolic');
  const series=comparableSeries(list,selected);
  return <>
    {!complete && <PartialNotice c={c}/>}
    <p className="care-patient-note">{comparison?c.compareHelp:c.labHelp}</p>
    {!series ? <p>{c.empty}</p> : <>
      <div className="care-patient-tools">
        {!comparison ? <label>{c.measurement}<select className="input" value={series.id} onChange={event=>onChange(event.target.value)}>
          {list.map(row=><option key={row.id} value={row.id}>{friendlyMeasurement(row.biomarker,row.name,c)} ({row.unit})</option>)}
        </select></label> : <strong>{friendlyMeasurement(series.biomarker,series.name,c)} <bdi>({series.unit})</bdi></strong>}
        <button type="button" className="btn outline" onClick={()=>setTable(!table)}>{table?c.graph:c.tabular}</button>
      </div>
      {!comparison && complete && <p className="care-patient-note">{plainTrend(series.points,c)}</p>}
        {table ? <ReadingTable key={series.id} points={comparison?series.points.slice(-10):series.points}
          {...{c,showRanges,onOpenRecord}}/>
          : comparison ? <ComparisonBars key={series.id} {...{series,c,showRanges,onOpenRecord}}/>
            : <LabLine key={series.id} {...{series,c,showRanges,onOpenRecord}}/>}
    </>}
  </>;
}
