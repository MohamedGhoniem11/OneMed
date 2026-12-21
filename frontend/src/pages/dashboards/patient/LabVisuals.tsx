import { useState, type KeyboardEvent } from 'react';
import type { MeasurementPoint, MeasurementSeries } from '../measurements';
import { dateLabel, numberLabel, type PatientLabels } from './copy';
import { knownInstitution, measurementSource, sharedReference } from './model';
import { PlotPicker, usePlotPicker } from '../PlotPicker';

const BOX={left:54,right:410,top:16,bottom:153};
const COLORS=['#075e54','#2e5890','#8e4e15','#68458e','#51647c'];
const badPoint = (point:MeasurementPoint) => point.rangeStatus==='above'||point.rangeStatus==='below';
const statusFor = (point:MeasurementPoint,c:PatientLabels) =>
  point.rangeStatus==='above'?c.above:point.rangeStatus==='below'?c.below:point.rangeStatus==='in-range'?c.within:c.unknown;

function scale(values:number[], includeZero:boolean) {
  const low=Math.min(...(includeZero?[0,...values]:values)), high=Math.max(...(includeZero?[0,...values]:values));
  const span=high-low || Math.max(Math.abs(high)*.08,1);
  const min=low===high?low-span/2:low-span*.07;
  const max=low===high?high+span/2:high+span*.07;
  return { y:(n:number)=>BOX.bottom-(n-min)/(max-min)*(BOX.bottom-BOX.top), ticks:[low,(low+high)/2,high]
    .filter((n,i,all)=>all.indexOf(n)===i) };
}

function Axis({ticks,y,c,unit}: {ticks:number[];y:(n:number)=>number;c:PatientLabels;unit:string}) {
  return <g aria-hidden="true">
    {ticks.map(n=><g key={n}><line className="care-patient-gridline" x1={BOX.left} x2={BOX.right} y1={y(n)} y2={y(n)}/>
      <text x={BOX.left-6} y={y(n)+4} textAnchor="end">{numberLabel(n,c)}</text></g>)}
    <text x={BOX.left} y={188}>{c.date}</text>
    {unit && <text x={BOX.right} y={188} textAnchor="end">{unit}</text>}
  </g>;
}

function keySelect(event:KeyboardEvent, activate:()=>void) {
  if (event.key==='Enter'||event.key===' ') { event.preventDefault(); activate(); }
}

function labelOf(point:MeasurementPoint,c:PatientLabels) {
  const reading=[numberLabel(point.value,c),point.unit].filter(Boolean).join(' ');
  return [dateLabel(point.time,c),reading,statusFor(point,c)].join(' · ');
}

function pointInteraction(compact:boolean, point:MeasurementPoint, c:PatientLabels, select:(id:string)=>void) {
  if (compact) return {};
  const activate=()=>select(point.id);
  return {role:'button', tabIndex:0, 'aria-label':labelOf(point,c),
    onMouseEnter:activate,onFocus:activate,onClick:activate,onKeyDown:(event:KeyboardEvent)=>keySelect(event,activate)};
}

function ReadingPicker({ points,active,c,onSelect }: {
  points:MeasurementPoint[]; active:MeasurementPoint; c:PatientLabels; onSelect:(id:string)=>void;
}) {
  return <PlotPicker label={c.pickReading} value={active.id} onChange={onSelect}
    entries={points.map(point=>({id:point.id,label:labelOf(point,c)+' · '+measurementSource(point,c)}))}/>;
}

function ReadingDetails({ point,c,showRanges,onOpenRecord }: {
  point:MeasurementPoint;c:PatientLabels;showRanges:boolean;onOpenRecord:(id:string)=>void;
}) {
  const low=point.referenceLow, high=point.referenceHigh;
  return <div className="care-patient-tooltip" aria-live="polite">
    <div><strong><bdi>{labelOf(point,c)}</bdi></strong>
      <p className="care-patient-note"><bdi>{measurementSource(point,c)}</bdi>
        {showRanges && <> · {c.limits}: <bdi>{low===null||high===null?c.unavailable:numberLabel(low,c)+' – '+numberLabel(high,c)}</bdi></>}
      </p></div>
    <button className="btn outline" type="button" onClick={()=>onOpenRecord(point.recordId)}>{c.open}</button>
  </div>;
}

export function ReadingTable({ points, c, showRanges,onOpenRecord }:{
  points:MeasurementPoint[];c:PatientLabels;showRanges:boolean;onOpenRecord:(id:string)=>void;
}) {
  return <div className="care-patient-table-wrap"><table className="care-patient-table" role="table" aria-label={c.measurement}>
    <thead role="rowgroup"><tr role="row">
      {[c.date,c.value,c.source,c.status,...(showRanges?[c.limits]:[]),c.open].map(heading=>
        <th key={heading} role="columnheader" scope="col">{heading}</th>)}
    </tr></thead>
    <tbody role="rowgroup">{points.map(point=><tr role="row" key={point.id}>
      <th role="rowheader" scope="row"><bdi>{dateLabel(point.time,c)}</bdi></th>
      <td role="cell" data-label={c.value}><bdi>{numberLabel(point.value,c)} {point.unit}</bdi></td>
      <td role="cell" data-label={c.source}><bdi>{measurementSource(point,c)}</bdi></td>
      <td role="cell" data-label={c.status} className={badPoint(point)?'care-patient-outside':undefined}>{statusFor(point,c)}</td>
      {showRanges && <td role="cell" data-label={c.limits}><bdi>{point.referenceLow===null||point.referenceHigh===null
        ?c.unavailable:`${numberLabel(point.referenceLow,c)} – ${numberLabel(point.referenceHigh,c)}`}</bdi></td>}
      <td role="cell" className="care-patient-table-actions"><button type="button" className="btn outline" onClick={()=>onOpenRecord(point.recordId)}>{c.open}</button></td>
    </tr>)}</tbody>
  </table></div>;
}

export function LabLine({ series,c,showRanges,onOpenRecord }: {
  series:MeasurementSeries;c:PatientLabels;showRanges:boolean;onOpenRecord:(id:string)=>void;
}) {
  const [focused,setFocused] = useState<string|null>(null);
  const compact=usePlotPicker();
  const points=series.points;
  if (!points.length) return <p className="care-patient-note">{c.empty}</p>;
  const first=points[0].time,last=points[points.length-1].time;
  const x=(time:number)=>first===last?(BOX.left+BOX.right)/2:BOX.left+(time-first)/(last-first)*(BOX.right-BOX.left);
  const band=showRanges?sharedReference(points):null;
  const {y,ticks}=scale([...points.map(point=>point.value),...(band??[])],false);
  const active=points.find(point=>point.id===focused)??points[points.length-1];
  const dateTicks = first===last?[first]:[first,last];
  return <>
    <svg className="care-patient-chart" viewBox="0 0 426 200" role={compact?'img':'group'} aria-label={c.trends} style={{direction:'ltr'}}>
      {band && <rect x={BOX.left} width={BOX.right-BOX.left} y={y(band[1])} height={y(band[0])-y(band[1])}
        fill="#d9f2e5" aria-hidden="true" data-testid="lab-reference-band"/>}
      <Axis {...{ticks,y,c,unit:series.unit}}/>
      <polyline points={points.map(point=>`${x(point.time)},${y(point.value)}`).join(' ')}
        fill="none" stroke={COLORS[0]} strokeWidth="2.7" aria-hidden="true"/>
      {points.map(point=><circle key={point.id} className={compact?undefined:'care-patient-point'} cx={x(point.time)} cy={y(point.value)}
        r={point.id===active.id?6:4.2} fill={badPoint(point)?'#a72626':'#076556'} stroke="#fff"
        strokeWidth="1.1" {...pointInteraction(compact,point,c,setFocused)}/>)}
      {dateTicks.map((time,index)=><text key={time} x={x(time)} y={174} textAnchor={dateTicks.length===1?'middle':index?'end':'start'}>{dateLabel(time,c)}</text>)}
    </svg>
    {showRanges && <p className="care-patient-note">{band?c.limits:c.mixed}</p>}
    {compact && <ReadingPicker points={points} active={active} c={c} onSelect={setFocused}/>}
    <ReadingDetails point={active} {...{c,showRanges,onOpenRecord}}/>
  </>;
}

export function ComparisonBars({ series,c,showRanges,onOpenRecord }: {
  series:MeasurementSeries;c:PatientLabels;showRanges:boolean;onOpenRecord:(id:string)=>void;
}) {
  const [focused,setFocused]=useState<string|null>(null);
  const compact=usePlotPicker();
  const points=series.points.slice(-10);
  if (!points.length) return <p className="care-patient-note">{c.empty}</p>;
  const dateKey=(point:MeasurementPoint)=>new Date(point.time).toISOString().slice(0,10);
  const source=(point:MeasurementPoint)=>knownInstitution(point)??c.unavailable;
  const dates=[...new Set(points.map(dateKey))];
  const names=[...new Set(points.map(source))];
  const {y,ticks}=scale(points.map(point=>point.value),true);
  const step=(BOX.right-BOX.left)/dates.length;
  const baseline=y(0);
  const active=points.find(point=>point.id===focused)??points[points.length-1];
  return <>
    <svg className="care-patient-chart" viewBox="0 0 426 200" role={compact?'img':'group'} aria-label={c.comparison} style={{direction:'ltr'}}>
      <Axis {...{ticks,y,c,unit:series.unit}}/>
      {dates.map((date,d)=>{
        const readings=points.filter(point=>dateKey(point)===date);
        const offset=BOX.left+step*d, width=step*.82/readings.length;
        return <g key={date}>
          {readings.map((point,i)=><rect key={point.id} className={compact?undefined:'care-patient-point'} x={offset+step*.09+i*width}
            y={Math.min(baseline,y(point.value))} width={Math.max(1,width-2)} height={Math.abs(baseline-y(point.value))||1}
            fill={COLORS[names.indexOf(source(point))%COLORS.length]} stroke={point.id===active.id||badPoint(point)?'#842122':'transparent'}
            strokeWidth={point.id===active.id?2:1} {...pointInteraction(compact,point,c,setFocused)}/>)}
          {(dates.length<4||d===0||d===dates.length-1)&&
            <text x={offset+step/2} y={174} textAnchor="middle">{dateLabel(date,c)}</text>}
        </g>;
      })}
    </svg>
    <ul className="care-patient-legend">{names.map((name,i)=><li key={name}><i aria-hidden="true" style={{background:COLORS[i%COLORS.length]}}/><bdi>{name}</bdi></li>)}</ul>
    {compact && <ReadingPicker points={points} active={active} c={c} onSelect={setFocused}/>}
    <ReadingDetails point={active} {...{c,showRanges,onOpenRecord}}/>
  </>;
}
