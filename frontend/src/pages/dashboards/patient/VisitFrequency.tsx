import { useState, type KeyboardEvent } from 'react';
import type { DashboardRecord } from '../../../api/care-dashboard';
import { numberLabel, type PatientLabels } from './copy';
import { monthlyFrequency } from './model';
import { PlotPicker, usePlotPicker } from '../PlotPicker';

const COLORS=['#076556','#345d98','#884611','#694787','#485d6d','#555833','#8d3754'];

export default function VisitFrequency({ records,c }: {records:DashboardRecord[];c:PatientLabels}) {
  const [group,setGroup]=useState<'type'|'institution'>('type');
  const [table,setTable]=useState(false);
  const [selected,setSelected]=useState<string|null>(null);
  const compact=usePlotPicker();
  const {rows,labels}=monthlyFrequency(records,group,c);
  const active=rows.find(row=>row.month===selected)??rows[rows.length-1];
  const sum=(values:number[])=>values.reduce((a,b)=>a+b,0);
  const peak=Math.max(1,...rows.map(row=>sum(row.values)));
  const step=356/Math.max(1,rows.length);
  const bar=Math.min(44,Math.max(1,step*.6));
  const onKey=(event:KeyboardEvent,key:string)=>{
    if (event.key==='Enter'||event.key===' ') {event.preventDefault();setSelected(key);}
  };
  return <>
    <p className="care-patient-note">{c.visitHelp}</p>
    <div className="care-patient-tools">
      <label>{c.display}<select className="input" value={group} onChange={event=>{setGroup(event.target.value==='institution'?'institution':'type');setSelected(null);}}>
        <option value="type">{c.byType}</option><option value="institution">{c.byInstitution}</option>
      </select></label>
      {rows.length>0 && <button className="btn outline" type="button" onClick={()=>setTable(!table)}>{table?c.graph:c.tabular}</button>}
    </div>
    {!rows.length ? <p className="care-patient-note">{c.empty}</p> : table ?
      <div className="care-patient-table-wrap"><table className="care-patient-table" role="table" aria-label={c.visits}>
        <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">{c.month}</th>{labels.map(label=><th role="columnheader" scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody role="rowgroup">{rows.map(row=><tr role="row" key={row.month}><th role="rowheader" scope="row"><bdi>{row.label}</bdi></th>
          {row.values.map((n,i)=><td role="cell" key={labels[i]} data-label={labels[i]}><bdi>{numberLabel(n,c)}</bdi></td>)}</tr>)}</tbody>
      </table></div> : <>
      <svg className="care-patient-chart" viewBox="0 0 426 200" role={compact?'img':'group'} aria-label={c.visits} style={{direction:'ltr'}}>
        {[0,peak].map(n=><g key={n}>
          <line className="care-patient-gridline" x1={54} x2={410} y1={154-135*n/peak} y2={154-135*n/peak}/>
          <text x={48} y={158-135*n/peak} textAnchor="end">{numberLabel(n,c)}</text></g>)}
        {rows.map((row,i)=>{
          const x=54+step*(i+.5);
          let total=0;
          return <g key={row.month}>
            <g {...(compact?{}:{className:'care-patient-point',tabIndex:0,role:'button',
              'aria-label':row.label+' · '+numberLabel(sum(row.values),c),
              onFocus:()=>setSelected(row.month),onMouseEnter:()=>setSelected(row.month),onClick:()=>setSelected(row.month),
              onKeyDown:(event:KeyboardEvent)=>onKey(event,row.month)})}>
              {row.values.map((n,j)=>{
                total+=n;
                return n>0?<rect key={labels[j]} x={x-bar/2} y={154-135*total/peak} width={bar} height={135*n/peak}
                  fill={COLORS[j%COLORS.length]} stroke={row.month===active?.month?'#fff':'none'} strokeWidth={.8}/>:null;
              })}
            </g>
            {(rows.length<=3||i===0||i===rows.length-1)&&<text x={x} y={174} textAnchor="middle">{row.label}</text>}
          </g>;
        })}
        <text x={54} y={190}>{c.month}</text><text x={410} y={190} textAnchor="end">{c.count}</text>
      </svg>
      <ul className="care-patient-legend">{labels.map((label,index)=><li key={label}><i aria-hidden="true" style={{background:COLORS[index%COLORS.length]}}/><bdi>{label}</bdi></li>)}</ul>
      {compact && active && <PlotPicker label={c.pickMonth} value={active.month} onChange={setSelected}
        entries={rows.map(row=>({id:row.month,label:row.label+' · '+numberLabel(sum(row.values),c)}))}/>}
      {active && <div className="care-patient-tooltip" aria-live="polite"><strong><bdi>{active.label}</bdi></strong>
        <ul className="care-patient-legend">{active.values.map((n,i)=><li key={labels[i]}>{labels[i]}: <bdi>{numberLabel(n,c)}</bdi></li>)}</ul>
      </div>}
    </>}
  </>;
}
