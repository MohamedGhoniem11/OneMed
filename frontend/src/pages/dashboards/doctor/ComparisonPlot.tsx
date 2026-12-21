import { useId, useState, type KeyboardEvent } from 'react';
import { PlotPicker, usePlotPicker } from '../PlotPicker';
import type { MeasurementPoint } from '../measurements';
import { describeRange, formatDate, formatMeasurement, outsideRange, rangeText, type DoctorCopy } from './doctor-copy';

const colors=['#11685d','#2a588b','#885720','#67418b','#9a3f53','#436671','#5a641a','#785b41'];

export function ComparisonPlot({points,label,unit,copy,locale,onSource}:{
  points:MeasurementPoint[]; label:string; unit:string; copy:DoctorCopy; locale:string; onSource:(id:string)=>void;
}) {
  const [focused,setFocused] = useState<string|null>(null);
  const compact=usePlotPicker();
  const instructions=useId();
  const sequence=[...points].sort((a,b)=>a.time-b.time);
  const days=[...new Set(sequence.map(point=>new Date(point.time).toISOString().slice(0,10)))].slice(-12);
  const dateSet=new Set(days);
  const plotted=sequence.filter(point=>dateSet.has(new Date(point.time).toISOString().slice(0,10))).slice(-40);
  const byDay=new Map<string,MeasurementPoint[]>();
  for (const point of plotted) {
    const day=new Date(point.time).toISOString().slice(0,10);
    byDay.set(day,[...(byDay.get(day)??[]),point]);
  }
  const groups=[...byDay.entries()];
  const sources=[...new Set(plotted.map(point=>point.institution || copy.unknownSource))];
  if (!plotted.length) return null;
  const sourceColor=(point:MeasurementPoint)=>colors[sources.indexOf(point.institution || copy.unknownSource)%colors.length];
  const chartWidth=Math.max(620,72+plotted.length*24+groups.length*13);
  const left=78, right=chartWidth-18, top=35, bottom=196;
  const scale=Math.max(1,...plotted.map(point=>Math.abs(point.value)));
  const minimum=Math.min(0,...plotted.map(point=>point.value/scale));
  const maximum=Math.max(0,...plotted.map(point=>point.value/scale));
  const span=maximum-minimum;
  const y=(value:number)=>span===0?bottom:(bottom-(bottom-top)*(value/scale-minimum)/span);
  const formatTick=(value:number)=>new Intl.NumberFormat(locale,{maximumFractionDigits:2,notation:'compact'}).format(value);
  const ticks=span===0?[0]:[...new Set([minimum,minimum+span*.25,minimum+span*.5,minimum+span*.75,maximum].map(value=>value*scale))];
  const weight=plotted.length+groups.length*.48;
  const gap=(right-left)/weight;
  let position=0;
  const describe=(point:MeasurementPoint)=>[
    formatDate(point.observedAt,locale),point.institution||copy.unknownSource,
    formatMeasurement(point.value,locale)+(unit?' '+unit:''),describeRange(point,copy,locale),rangeText(point,copy),
  ];
  const current=plotted.find(point=>point.id===focused) ?? (compact ? plotted[plotted.length-1] : undefined);
  return <figure className="doctor-analytics-plot">
    <figcaption>{label}{unit?' ('+unit+')':''}{' · '}{copy.chartDate}</figcaption>
    <p className="muted" id={instructions}>{compact?copy.plotSwipe:copy.plotDetail}</p>
    {plotted.length<points.length&&<p className="muted">{copy.chartWindow}</p>}
    <div className="doctor-analytics-plot-scroll" role="region" aria-label={copy.cross} aria-describedby={instructions} tabIndex={0}>
      <svg viewBox={`0 0 ${chartWidth} 236`} width={chartWidth} height="236"
        role={compact?'img':'group'} aria-label={label+' · '+copy.cross} className="doctor-analytics-svg">
        {ticks.map(tick=><g key={tick} aria-hidden="true">
          <line x1={left} x2={right} y1={y(tick)} y2={y(tick)} stroke="#cfd9e6"/>
          <text x={left-7} textAnchor="end" y={y(tick)+4}>{formatTick(tick)}</text>
        </g>)}
        <text x={8} y={16} aria-hidden="true">{unit||copy.value}</text>
        <line x1={left} x2={right} y1={y(0)} y2={y(0)} stroke="#7c91a8" aria-hidden="true"/>
        {groups.map(([day,observations],groupIndex)=>{
          const start=position;
          position+=observations.length+.48;
          return <g key={day}>
            {observations.map((point,index)=>{
              const barHeight=Math.max(2,Math.abs(y(point.value)-y(0)));
              const x=left+(start+index+.08)*gap+2;
              const barWidth=Math.min(42,gap*.73);
              const description=describe(point).join(' · ');
              return <g key={point.id} data-point-selected={compact && current?.id===point.id ? 'true' : undefined}
                {...(compact?{}:{role:'button',tabIndex:0,className:'doctor-analytics-bar',
                  'aria-label':copy.sourceRecord+': '+description,
                  onPointerEnter:()=>setFocused(point.id),onPointerLeave:()=>setFocused(null),
                  onFocus:()=>setFocused(point.id),onBlur:()=>setFocused(null),
                  onKeyDown:(event:KeyboardEvent)=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();onSource(point.recordId);}},
                  onClick:()=>onSource(point.recordId)})}>
                <title>{description}</title>
                <rect x={x} width={barWidth} y={Math.min(y(point.value),y(0))} height={barHeight} rx={2}
                  fill={sourceColor(point)} stroke={outsideRange(point)?'#a62534':undefined} strokeWidth={outsideRange(point)?2.5:0}/>
              </g>;
            })}
            {(groups.length<7||groupIndex%2===0||groupIndex===groups.length-1) &&
              <text x={left+(start+observations.length/2)*gap} textAnchor="middle" y={217} aria-hidden="true">
                {formatDate(day,locale,true)}
              </text>}
          </g>;
        })}
      </svg>
    </div>
    <ul className="doctor-analytics-legend" aria-label={copy.plotLegend}>
      {sources.map((source,index)=><li key={source}>
        <svg width="12" height="12" aria-hidden="true"><rect width="12" height="12" rx="2" fill={colors[index%colors.length]}/></svg>
        <bdi>{source}</bdi>
      </li>)}
    </ul>
    {compact && current && <div className="doctor-analytics-point-controls">
      <PlotPicker label={copy.pickReading} value={current.id} onChange={setFocused}
        entries={plotted.map(point=>{
          const [date,institution,value]=describe(point);
          return {id:point.id,label:[date,value,institution].join(' · ')};
        })}/>
      <button className="btn outline" type="button" onClick={()=>onSource(current.recordId)}>{copy.sourceRecord}</button>
    </div>}
    <p className="doctor-analytics-plot-focus" role="status">{current?<bdi>{describe(current).join(' · ')}</bdi>:'–'}</p>
  </figure>;
}
