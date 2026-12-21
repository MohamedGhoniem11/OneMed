import { useCallback, useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { MessageCircle, Pill, Search, Store } from 'lucide-react';
import * as api from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { MedicineRows, OrderProgress } from '../components/PrescriptionDetails';
import { ConfirmDialog, Empty, PageHead, StatusBadge } from '../components/ui';
import type { PharmacyDirectoryEntry, Prescription } from '../types';
import { LoadState, useRefresh } from './messages';
import { usePatientRxCopy } from './patient-rx-copy';
import { pharmacyPath, usePatientRxActions } from './patient-rx-actions';
import './patient-pharmacy.css';

type Filter='all'|'pick'|'withPharmacy'|'complete';
type Actions=ReturnType<typeof usePatientRxActions>;
type Directory=ReturnType<typeof useRefresh<PharmacyDirectoryEntry[]>>;
const terminal=(rx:Prescription)=>rx.orderStatus==='completed'||rx.orderStatus==='cancelled';
const canPick=(rx:Prescription)=>rx.status==='confirmed'&&!rx.pharmacyId&&!rx.orderStatus;
const hasActiveOrder=(rx:Prescription)=>Boolean(rx.pharmacyId&&rx.orderStatus&&!terminal(rx));
const loadDirectory=()=>api.pharmacyDirectory();

async function loadPrescriptions() {
  const result:Prescription[]=[];
  const used = new Set<string>();
  let startAfter:string|undefined;
  do {
    const page=await api.listPrescriptions({limit:100,startAfter});
    result.push(...page.prescriptions);
    startAfter=page.nextCursor||undefined;
    if(startAfter) {
      if(used.has(startAfter)) throw new Error('The prescription list could not be read.');
      used.add(startAfter);
    }
  } while(startAfter);
  return result;
}

function PharmacyOptions({rxId,directory,actions,assignmentId,currentPharmacyId}:{
  rxId:string;directory:Directory;actions:Actions;assignmentId:string|null;currentPharmacyId?:string;
}) {
  const {copy}=usePatientRxCopy();
  const id=useId();
  const [value,select]=useState('');
  const choices=directory.data?.filter(p=>p.id!==currentPharmacyId)||[];
  const selected=choices.find(p=>p.id===value);
  const openText=(p:PharmacyDirectoryEntry)=>p.open===true?copy.open:p.open===false?copy.closed:copy.unknown;
  return <div className="rx-inline-choice">
    <div className="rx-inline-select">
      <label htmlFor={id}>{assignmentId?copy.differentPharmacy:copy.pharmacyLabel}</label>
      <select id={id} className="input" value={value} disabled={actions.busy||!directory.online||!directory.data} onChange={event=>select(event.target.value)}>
        <option value="">{assignmentId?copy.differentPharmacy:copy.pharmacyLabel}</option>
        {choices.map(p=><option key={p.id} value={p.id}>{[p.name,p.city,openText(p)].filter(Boolean).join(' · ')}</option>)}
      </select>
    </div>
    {directory.data && !choices.length && <small>{copy.noPharmacies}</small>}
    <button type="button" className="btn primary" disabled={!selected||actions.busy||!directory.online}
      onClick={()=>{if(selected)actions.begin({id:rxId,pharmacy:selected,assignmentId});}}>
      <MessageCircle size={16} aria-hidden="true"/> {assignmentId?copy.switchChat:copy.sendChat}
    </button>
  </div>;
}

function ChangePharmacy({rx,directory,actions}: {rx:Prescription;directory:Directory;actions:Actions}) {
  const {copy}=usePatientRxCopy();
  const load=useCallback(()=>api.getFulfillmentOrder(rx.id),[rx.id]);
  const state=useRefresh(load,0);
  const current=state.data;
  const issue=actions.issue?.id===rx.id?actions.issue:undefined;
  useEffect(()=>{if(issue)state.refresh();},[issue,state.refresh]);
  return <>
    <LoadState {...state} error={state.error?copy.orderUnavailable:''}/>
    {current && !state.error && (current.canChangePharmacy&&current.assignmentId ?
      <PharmacyOptions rxId={rx.id} directory={directory} actions={actions}
        assignmentId={current.assignmentId} currentPharmacyId={current.pharmacy?.id}/> :
      <p className="muted">{copy.orderLocked}</p>)}
    {actions.issue?.id===rx.id && <button type="button" className="btn sm outline" onClick={state.refresh} disabled={actions.busy}>{copy.orderRefresh}</button>}
  </>;
}

function PrescriptionCard({rx,directory,actions}: {rx:Prescription;directory:Directory;actions:Actions}) {
  const {copy,language}=usePatientRxCopy();
  const [changing,setChanging]=useState(false);
  const dateValid=Number.isFinite(Date.parse(rx.date));
  const assigned=Boolean(rx.pharmacyId);
  const medCount=new Intl.NumberFormat(language).format(rx.medicines.length);
  return <article className="rx-patient-card" data-testid="prescription-card">
    <header className="rx-patient-card-head">
      <span className="rx-card-icon" aria-hidden="true"><Pill size={20}/></span>
      <div><h2 dir="auto">{rx.doctorName||copy.doctorUnknown}</h2>
        <p className="muted">{dateValid?<time dateTime={rx.date}>{new Date(rx.date).toLocaleDateString(language)}</time>:copy.noDoctorDate} · {medCount} {copy.medicineCount}</p>
      </div>
      <StatusBadge status={rx.orderStatus||rx.status}/>
    </header>
    <MedicineRows items={rx.medicines}/>
    {assigned && <>
      {rx.pharmacyName && <p className="rx-current-pharmacy"><Store size={16} aria-hidden="true"/> <bdi dir="auto">{rx.pharmacyName}</bdi></p>}
      <OrderProgress status={rx.orderStatus}/>
      <div className="rx-card-actions">
        <button type="button" className="btn primary" disabled={actions.busy||!directory.online} onClick={()=>actions.openChat(rx.id)}>
          <MessageCircle size={16} aria-hidden="true"/> {copy.chat}
        </button>
        {!terminal(rx) && rx.orderStatus!=='handed_over' && <button type="button" className="btn outline" aria-expanded={changing}
          onClick={()=>setChanging(value=>!value)} disabled={actions.busy||!directory.online}>{copy.change}</button>}
      </div>
      {changing && <ChangePharmacy key={rx.pharmacyId} rx={rx} directory={directory} actions={actions}/>}
    </>}
    {canPick(rx) && <>
      <p className="muted">{copy.neverAssigned}</p>
      <PharmacyOptions rxId={rx.id} directory={directory} actions={actions} assignmentId={null}/>
      <Link className="btn sm outline" to={pharmacyPath(rx.id)}>{copy.browse}</Link>
    </>}
    {actions.issue?.id===rx.id && <p role="alert" className="alert red">{copy[actions.issue.key]}</p>}
  </article>;
}

function PatientRxList() {
  const {copy,language}=usePatientRxCopy();
  const [query,setQuery]=useState('');
  const [filter,setFilter]=useState<Filter>('all');
  const list=useRefresh(loadPrescriptions,30000);
  const directory=useRefresh(loadDirectory,0);
  const actions=usePatientRxActions(list.refresh);
  const rx=list.data||[];
  const ownsData=Boolean(list.data);
  const matches=rx.filter(r=>[r.doctorName,r.pharmacyName,...r.medicines.map(m=>m.name)].join(' ').toLocaleLowerCase(language)
    .includes(query.trim().toLocaleLowerCase(language)));
  const filters=[
    {id:'all',label:copy.all,rows:matches},
    {id:'pick',label:copy.pick,rows:matches.filter(canPick)},
    {id:'withPharmacy',label:copy.withPharmacy,rows:matches.filter(hasActiveOrder)},
    {id:'complete',label:copy.complete,rows:matches.filter(r=>r.orderStatus==='completed')},
  ] as const;
  const filtered=filters.find(x=>x.id===filter)?.rows||[];
  const count=(value:number)=>ownsData?new Intl.NumberFormat(language).format(value):'–';
  const pending=actions.selection;
  const switching=Boolean(pending?.assignmentId);
  return <section className="rx-patient-page">
    <PageHead title={copy.title}/>
    <div className="rx-summary-strip">
      <div><strong>{count(rx.length)}</strong><span>{copy.total}</span></div>
      <div><strong>{count(rx.filter(canPick).length)}</strong><span>{copy.ready}</span></div>
      <div><strong>{count(rx.filter(hasActiveOrder).length)}</strong><span>{copy.active}</span></div>
    </div>
    <div className="rx-filter-toolbar">
      <label className="rx-search">
        <span>{copy.searchRx}</span>
        <span className="rx-search-field"><Search size={17} aria-hidden="true"/>
          <input type="search" className="input" value={query} onChange={e=>setQuery(e.target.value)}
            autoComplete="off" enterKeyHint="search" dir="auto"/>
        </span>
      </label>
      <div className="rx-pills">
        {filters.map(item=><button key={item.id} type="button" className="btn sm outline" aria-pressed={filter===item.id} onClick={()=>setFilter(item.id)}>
          {item.label} <bdi>{count(item.rows.length)}</bdi>
        </button>)}
      </div>
    </div>
    <LoadState {...list}/>
    {list.data && (rx.some(canPick)||rx.some(hasActiveOrder)) && <LoadState {...directory} error={directory.error?copy.unavailable:''}/>}
    <div className="rx-patient-list">
      {filtered.map(item=><PrescriptionCard key={item.id} rx={item} directory={directory} actions={actions}/>)}
    </div>
    {list.data && !filtered.length && <Empty message={copy.noPrescriptions}/>}
    {pending && <ConfirmDialog title={switching?copy.switchTitle:copy.shareTitle}
      variant="primary" message={pending.pharmacy.name+' — '+(switching?copy.switchMessage:copy.shareMessage)}
      confirmLabel={switching?copy.switchConfirm:copy.shareConfirm} busy={actions.busy} onClose={actions.close} onConfirm={actions.confirm}/>}
  </section>;
}

export function PatientPrescriptions() {
  const {session}=useAuth();
  return session?.user.role==='patient'?<PatientRxList key={session.user.uid}/>:null;
}
