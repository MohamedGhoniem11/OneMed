import { useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Info } from 'lucide-react';
import { Skeleton } from '../../../components/ui';
import { localNumber, utcLabel, type Labels } from './copy';
import { useWidget, type Source } from './data';

export type Range = 3|6|12|30;
export type DisplayControls = { range:Range; compare:boolean };

export function DashboardShell({ title, description, c, children, compact = false }: {
  title:string; description:string; c:Labels; children:(controls:DisplayControls)=>ReactNode; compact?:boolean;
}) {
  const [range,setRange] = useState<Range>(30);
  const [compare,setCompare] = useState(false);
  return <div className={compact ? 'admin-page admin-dash admin-dash--compact' : 'admin-page admin-dash'}>
    <header className="admin-dash-head">
      <div><span className="admin-dash-eyebrow"><Activity size={15} aria-hidden="true"/>OneMed</span>
        <h1>{title}</h1><p>{description}</p></div>
      <div className="admin-dash-controls">
        <label>{c.range}<select className="input" value={range} onChange={event=>setRange(Number(event.target.value) as Range)}>
          <option value={30}>{c.all}</option><option value={3}>{c.last3}</option><option value={6}>{c.last6}</option><option value={12}>{c.last12}</option>
        </select></label>
        <label className="admin-dash-check"><input type="checkbox" checked={compare} onChange={event=>setCompare(event.target.checked)}/>{c.comparison}</label>
      </div>
    </header>
    <p className="admin-dash-privacy"><Info size={17} aria-hidden="true"/>{c.protected}</p>
    {children({range,compare})}
  </div>;
}

export type Snapshot = { at:string; start?:string };
export function DashboardMeta<S>({ source, select, c }: { source:Source<S>; select:(s:S)=>Snapshot; c:Labels }) {
  const { state,retry } = useWidget(source,select);
  return <div className="admin-dash-meta">
    {state.kind === 'loading' && <span role="status">{c.loading}</span>}
    {state.kind === 'error' && <><span role="status">{c.error}</span> <button type="button" className="btn sm outline" onClick={retry}>{c.retry}</button></>}
    {state.kind === 'ready' && <span>{c.asOf} <time dateTime={state.value.at} dir="auto">{utcLabel(state.value.at,c)}</time> ({c.utc})
      {state.value.start && <> · {c.windowStart} <time dateTime={state.value.start} dir="auto">{utcLabel(state.value.start,c)}</time></>}</span>}
  </div>;
}

export function DashboardWidget<S,T>({ source, select, title, hint, evidence, c, testId, wide=false, link, children }: {
  source:Source<S>; select:(source:S)=>T; title:string; hint:string; evidence:string; c:Labels; testId?:string;
  wide?:boolean; link?:{ to:string; label:string }; children:(value:NonNullable<T>)=>ReactNode;
}) {
  const id = useId();
  const {state,retry} = useWidget(source,select);
  return <section className={`admin-panel admin-dash-widget${wide?' admin-dash-wide':''}`} aria-labelledby={id} data-testid={testId}>
    <header className="admin-dash-widget-head"><h2 id={id}>{title}</h2>
      {link && <Link className="admin-dash-link" to={link.to}>{link.label}</Link>}
    </header>
    {state.kind === 'loading' && <div role="status"><span className="sr-only">{c.loading}</span><Skeleton lines={3}/></div>}
    {state.kind === 'error' && <div className="admin-dash-error" role="alert">
      <span>{c.error}</span><button type="button" className="btn outline" onClick={retry}>{c.retry}</button>
    </div>}
    {state.kind === 'ready' && <>
      {state.refreshedAt && <p className="admin-dash-note">{c.asOf} <time dateTime={state.refreshedAt}>{utcLabel(state.refreshedAt,c)}</time> ({c.utc})</p>}
      {state.value == null ? <p className="admin-dash-note">{c.withheld}</p> : children(state.value)}
    </>}
    <details className="admin-dash-definition">
      <summary>{c.definition}</summary><p>{hint}</p><p className="admin-dash-note">{c.source}: <bdi>{evidence}</bdi></p>
    </details>
  </section>;
}

export type MetricItem = { label:string; value:unknown; unit?:string; testId?:string };
export function Metrics({ items,c }: { items:MetricItem[]; c:Labels }) {
  return <dl className="admin-dash-metrics">{items.map(({label,value,unit,testId}) =>
    <div key={label}><dt>{label}</dt><dd data-testid={testId}><bdi>{localNumber(value,c,unit)}</bdi></dd></div>)}
  </dl>;
}

export function TextTable({ headers, rows, c }: { headers:string[]; rows:ReactNode[][]; c:Labels }) {
  if (!rows.length) return <p className="admin-dash-note">{c.empty}</p>;
  return <div className="admin-dash-table-wrap"><table className="admin-dash-table" role="table">
    <thead role="rowgroup"><tr role="row">{headers.map(text=><th role="columnheader" scope="col" key={text}>{text}</th>)}</tr></thead>
    <tbody role="rowgroup">{rows.map((row,index)=><tr role="row" key={index}>{row.map((item,col)=>
      col === 0 ? <th role="rowheader" scope="row" data-label={headers[col]} key={col}>{item}</th>
        : <td role="cell" data-label={headers[col]} key={col}>{item}</td>)}</tr>)}</tbody>
  </table></div>;
}
