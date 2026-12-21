import { useId, useState } from 'react';
import { localNumber, utcLabel, type Labels } from './copy';
import { TextTable, type DisplayControls } from './widgets';
import type { Count } from './types';

type Row = { key:string; label:string; values:Count[] };
type Period = { when:string; values:Count[] };
const palette = ['#07675b','#295591','#954a12','#69488b','#53617a'];
const previousPalette = ['#07675b','#295591','#954a12'];
const numeric = (value:unknown):value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

function Plot({ rows, names, unit, c, previous }: {
  rows:Row[]; names:string[]; unit:string; c:Labels; previous:string[];
}) {
  const bounds={ left:52, right:408, top:14, bottom:155 };
  const max = Math.max(1,...rows.flatMap(row=>row.values.filter(numeric)));
  const x = (index:number) => bounds.left + (bounds.right-bounds.left)*(rows.length===1 ? .5 : index/(rows.length-1));
  const y = (value:number) => bounds.bottom - (bounds.bottom-bounds.top)*value/max;
  const tickLabels = rows.length < 5 ? rows.map((_,i)=>i) : [0,Math.round((rows.length-1)/2),rows.length-1];
  const ticks = [0,max/2,max].filter(tick=>max>=2 || tick !== max/2);
  const hintId = useId();
  return <div className="admin-dash-plot">
    <p className="admin-dash-note admin-dash-plot-hint" id={hintId}>{c.chartHelp}</p>
    <div className="admin-dash-plot-scroll" tabIndex={0} role="region" aria-label={c.trendChart + ': ' + names.join(' / ')}
      aria-describedby={hintId} dir="ltr">
      <svg viewBox="0 0 425 188" aria-hidden="true" focusable="false">
        {ticks.map(tick=><g key={tick}><line x1={bounds.left} x2={bounds.right} y1={y(tick)} y2={y(tick)} className="admin-dash-gridline"/>
          <text x={bounds.left-6} y={y(tick)+4} textAnchor="end">{localNumber(tick,c,unit)}</text></g>)}
        {names.map((name,series)=>{
          const prior = previous.includes(name);
          const color = prior ? previousPalette[(series-(names.length-previous.length))%previousPalette.length] : palette[series%palette.length];
          return <g key={name} stroke={color} fill={color}>
            {rows.map((row,index)=>{
              const value = row.values[series];
              const priorValue = rows[index-1]?.values[series];
              return numeric(value) && <g key={row.key}>
                {numeric(priorValue) && <line x1={x(index-1)} x2={x(index)} y1={y(priorValue)} y2={y(value)}
                  strokeWidth={2.5} strokeDasharray={prior ? '6 4' : undefined}/>}
                <circle cx={x(index)} cy={y(value)} r={prior ? 2 : 3}/>
              </g>;
            })}
          </g>;
        })}
        {tickLabels.map((index,i)=><text key={index} x={x(index)} y={179}
          textAnchor={i===0?'start':i===tickLabels.length-1?'end':'middle'}>{rows[index].label}</text>)}
      </svg>
    </div>
    <ul className="admin-dash-legend">{names.map((name,index)=>{
      const prior = previous.includes(name);
      const color = prior ? previousPalette[(index-(names.length-previous.length))%previousPalette.length] : palette[index%palette.length];
      return <li key={name}><i style={{backgroundColor:color}} className={prior?'is-prior':undefined}/>{name}</li>;
    })}</ul>
  </div>;
}

export function Trend({ rows,names,controls,c,unit='' }: {
  rows:Period[]; names:string[]; controls:DisplayControls; c:Labels; unit?:string;
}) {
  const [table,setTable] = useState(false);
  const {range,compare} = controls;
  const current = rows.slice(-range);
  const prior = rows.slice(Math.max(0,rows.length-2*range),Math.max(0,rows.length-range));
  const comparison = current.map((row,index)=>names.map((_,series)=>{
    // The last current bucket is partial and cannot be compared to a closed bucket.
    const before = prior.length === current.length ? prior[index]?.values[series] : null;
    return index < current.length-1 && numeric(row.values[series]) && numeric(before) ? before : null;
  }));
  const showPrior = compare && comparison.some(values=>values.some(numeric));
  const previous = showPrior ? names.map(name=>name+' ('+c.previous+')') : [];
  const headings = [...names,...previous];
  const plotRows = current.map((row,i)=>({ key:row.when,label:utcLabel(row.when,c),
    values:showPrior ? [...row.values,...comparison[i]] : row.values }));
  if (!plotRows.length) return <p className="admin-dash-note">{c.withheld}</p>;
  const measured = plotRows.some(row=>row.values.some(numeric));
  return <div className="admin-dash-chart">
    <div className="admin-dash-chart-tools"><button type="button" className="btn outline" onClick={()=>setTable(!table)}>{table?c.chart:c.table}</button>
      <p className="admin-dash-note">{c.partial}</p></div>
    {compare && <p className="admin-dash-note">{showPrior?c.comparable:c.noComparison}</p>}
    {table ? <TextTable c={c} headers={[c.period,...names,...(showPrior?[c.previousPeriod,...previous]:[])]} rows={plotRows.map((row,i)=>{
      const heading = i === plotRows.length-1 ? row.label+' ('+c.partial+')' : row.label;
      const currentValues = current[i].values.map(value=>localNumber(value,c,unit));
      const cohort = comparison[i];
      return [heading,...currentValues,...(showPrior
        ? [cohort.some(numeric)?utcLabel(prior[i]?.when,c):c.unavailable,...cohort.map(value=>localNumber(value,c,unit))]
        : [])];
    })}/> : measured ? <Plot rows={plotRows} names={headings} unit={unit} c={c} previous={previous}/>
      : <p className="admin-dash-note">{c.withheld}</p>}
  </div>;
}

export function Bars({ rows,names,c,stack=false,steps=false,unit='',seriesColors }: {
  rows:Row[]; names:string[]; c:Labels; stack?:boolean; steps?:boolean; unit?:string; seriesColors?:readonly string[];
}) {
  const [table,setTable] = useState(false);
  const colorFor = (index:number) => seriesColors?.[index] ?? palette[index%palette.length];
  const max=Math.max(1,...rows.map(row=>{
    const values=row.values.filter(numeric);
    return stack ? values.reduce((sum,n)=>sum+n,0) : Math.max(0,...values);
  }));
  if (!rows.length) return <p className="admin-dash-note">{c.withheld}</p>;
  const measured = rows.some(row=>row.values.some(numeric));
  return <div className="admin-dash-chart">
    <div className="admin-dash-chart-tools"><button type="button" className="btn outline" onClick={()=>setTable(!table)}>{table?c.chart:c.table}</button></div>
    {table ? <TextTable c={c} headers={[c.measure,...names]} rows={rows.map(row=>[row.label,...row.values.map(value=>localNumber(value,c,unit))])}/>
      : measured ? <div className={`admin-dash-bars${steps?' admin-dash-bars--steps':''}`}>
        {rows.map(row=><div className="admin-dash-bar" key={row.key}>
          <strong><bdi>{row.label}</bdi></strong>
          {stack && <div className="admin-dash-stack-track" aria-hidden="true">
            {row.values.map((value,i)=>numeric(value)&&value>0?<i key={i} style={{
              inlineSize:(value/max*100)+'%', backgroundColor:colorFor(i),
            }}/>:null)}
          </div>}
          <div className={`admin-dash-bar-values${stack?' admin-dash-bar-values--stack':''}`}>
            {row.values.map((value,i)=><span className="admin-dash-bar-value" key={i} style={{
              borderColor:colorFor(i),
            }}>
              <bdi>{names.length > 1 ? names[i]+': ' : ''}{localNumber(value,c,unit)}</bdi>
              {!stack && numeric(value) && <i aria-hidden="true" style={{inlineSize:(value/max*100)+'%',backgroundColor:colorFor(i)}}/>}
            </span>)}
          </div>
        </div>)}
      </div> : <p className="admin-dash-note">{c.withheld}</p>}
  </div>;
}
