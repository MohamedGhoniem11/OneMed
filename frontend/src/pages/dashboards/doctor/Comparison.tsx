import React, { lazy, Suspense, useState, type ErrorInfo, type ReactNode } from 'react';
import type { MeasurementPoint } from '../measurements';
import { Card, DataTable } from '../../../components/ui';
import { describeRange, formatDate, formatMeasurement, outsideRange, rangeText, type DoctorCopy } from './doctor-copy';

const Chart=lazy(()=>import('./ComparisonPlot').then(module=>({default:module.ComparisonPlot})));

class PlotBoundary extends React.Component<{ fallback:ReactNode; children:ReactNode },{failed:boolean}> {
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  componentDidCatch(_error:Error,_details:ErrorInfo){/* Render the accessible table without emitting patient data. */}
  render(){return this.state.failed?this.props.fallback:this.props.children;}
}

export function ObservationTable({points, copy, locale, onSource}:{
  points:MeasurementPoint[]; copy:DoctorCopy; locale:string; onSource:(id:string)=>void;
}) {
  return <DataTable className="doctor-analytics-table" caption={copy.cross} responsive="stack">
    <thead role="rowgroup"><tr role="row">
      {[copy.chartDate,copy.institution,copy.value,copy.reference,copy.rangeFlag,copy.sourceRecord]
        .map(heading=><th role="columnheader" scope="col" key={heading}>{heading}</th>)}
    </tr></thead>
    <tbody role="rowgroup">{points.map(point=><tr key={point.id} role="row">
      <td role="cell" data-label={copy.chartDate}><time dateTime={point.observedAt}>{formatDate(point.observedAt,locale)}</time></td>
      <td role="cell" data-label={copy.institution}><bdi>{point.institution || copy.unknownSource}</bdi></td>
      <td role="cell" data-label={copy.value}><strong className={outsideRange(point)?'doctor-analytics-outside':undefined}><bdi>{formatMeasurement(point.value,locale)}{point.unit?' '+point.unit:''}</bdi></strong></td>
      <td role="cell" data-label={copy.reference}><bdi>{describeRange(point,copy,locale)}</bdi></td>
      <td role="cell" data-label={copy.rangeFlag}>{rangeText(point,copy)}</td>
      <td role="cell" data-label={copy.sourceRecord}><span><button type="button" className="btn outline" onClick={()=>onSource(point.recordId)}>{copy.sourceRecord}</button></span></td>
    </tr>)}</tbody>
  </DataTable>;
}

export function Comparison({points, label, unit, copy, locale, onSource}:{
  points:MeasurementPoint[]; label:string; unit:string; copy:DoctorCopy; locale:string; onSource:(id:string)=>void;
}) {
  const [table,setTable] = useState(false);
  const tableContent=<ObservationTable points={points} copy={copy} locale={locale} onSource={onSource}/>;
  return <Card title={copy.cross} action={points.length>0&&
    <button type="button" className="btn outline" onClick={()=>setTable(value=>!value)}>{table?copy.chart:copy.table}</button>}>
    <p className="muted">{copy.chartNote}</p>
    {points.length===0 ? <p>{copy.noPoints}</p> : table ? tableContent : <PlotBoundary fallback={<>
      <p role="status">{copy.chartIssue}</p>{tableContent}
    </>}>
      <Suspense fallback={<p role="status">{copy.chartLoading}</p>}>
        <Chart points={points} label={label} unit={unit} copy={copy} locale={locale} onSource={onSource}/>
      </Suspense>
    </PlotBoundary>}
  </Card>;
}
