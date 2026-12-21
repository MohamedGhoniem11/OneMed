import { AssistantFailure, AssistantMetadata } from '../components/AssistantFeedback';
import { ClinicalSummaryPanel } from '../components/ClinicalSummaryPanel';
import { useAssistantThread } from '../hooks/useAssistantThread';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useNavigationType, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import QRCode from 'qrcode';
import { Archive, Bot, Clock, Download, Info, Plus, Printer, QrCode, RotateCcw, ScanLine, Sparkles } from 'lucide-react';
import * as api from '../api/client';
import { useAuth } from '../auth/AuthContext';
import type { Patient, MedicalRecord, Prescription, Consent } from '../types';
import { Badge, Card, ConfirmDialog, DataTable, Empty, Field, IdentityStrip, Modal, PageHead, SkeletonCards, Stat, StatStrip, Tabs, useToast } from '../components/ui';
import { nameForLocale } from '../../../shared/person-names.js';
import { DoctorLatestVitals } from './DoctorLatestVitals';
import { DoctorPrescriptionPage } from './prescriptions/DoctorPrescriptionPage';
import { SourceRecordDialog } from './clinical/SourceRecordDialog';
import { clinicalCopy, ownTextList, recordedAllergyFindings, recordClarificationTypes } from './clinical/clinical-source-copy';
import { takeRosterSearch } from '../components/roster-search-intent';
import './doctor-portal.css';

function recordedAllergyNames(values:unknown) {
  return (Array.isArray(values)?values:[]).flatMap((value:unknown)=>{
    const name=typeof value==='string'?value
      : value && typeof value==='object' && 'name' in value && typeof value.name==='string' ? value.name : '';
    return name.trim()?[name.trim()]:[];
  });
}

export function DoctorDashboard() {
  const { session } = useAuth(); const { t, i18n } = useTranslation(); const nav = useNavigate(); const {toast}=useToast();
  const [patients,setPatients]=useState<Patient[]|null>(null); const [rx,setRx]=useState<Prescription[]|null>(null); const [q,setQ]=useState(''); const [loading,setLoading]=useState(true);
  useEffect(()=>{ Promise.all([api.searchPatients('').then(setPatients), api.list<Prescription>('prescriptions',x=>x.doctorId===session!.user.uid).then(setRx)]).catch((e:any)=>toast(e.message,true)).finally(()=>setLoading(false)); },[]);
  const filtered=(patients??[]).filter(p=>`${p.name} ${p.nationalId} ${p.phone}`.toLowerCase().includes(q.toLowerCase()));
  const drafts=rx?.filter(r=>r.status==='pending'&&(r.extractionStatus==='pending'||r.extractionStatus==='extracted'));
  const search=t('doctorRosterSearch');
  return <div className="doctor-portal-page">
    <PageHead title={t('goodMorning',{name:nameForLocale(session!.user, i18n.language).split(' ').slice(-1)[0]})}
      subtitle={`${t('dashboard')} - ${new Date().toLocaleDateString()}`} />
    <div className="doctor-tool-row">
      <label className="doctor-route-search"><span>{search}</span>
        <input className="input" type="search" dir="auto" autoComplete="off" enterKeyHint="search" value={q} onChange={e=>setQ(e.target.value)}/>
      </label>
      <button className="btn outline" onClick={()=>nav('/app/doctor/qr?tab=nfc')}><ScanLine size={16} aria-hidden="true"/>{t('nfcScanner')}</button>
      <button className="btn outline" onClick={()=>nav('/app/doctor/qr?tab=qr')}><QrCode size={16} aria-hidden="true"/>{t('qrGenerator')}</button>
      <Link className="btn navy" to="/app/doctor/prescriptions"><Plus size={16} aria-hidden="true"/>{clinicalCopy(i18n.language).createPrescription}</Link>
    </div>
    {loading?<SkeletonCards/>:<div className="grid cols-2 doctor-portal-columns">
      <Card title={t('patientsShown')} action={<Link className="btn sm outline" to="/app/doctor/patients">{t('viewAll')}</Link>} pad={false}>
        {filtered.length>0?<DataTable caption={t('patientsShown')} responsive="stack" className="doctor-roster-table">
          <thead role="rowgroup"><tr role="row">{['patient','nationalId','action'].map(key=><th key={key} scope="col" role="columnheader">{t(key)}</th>)}</tr></thead>
          <tbody role="rowgroup">{filtered.map(p=><tr key={p.id} role="row">
            <td role="cell" data-label={t('patient')}><div><strong dir="auto">{p.name}</strong><p className="doctor-row-context">{t(p.gender==='male'?'maleShort':p.gender==='female'?'femaleShort':'notRecorded')} · <bdi>{p.city}</bdi></p></div></td>
            <td role="cell" data-label={t('nationalId')}><bdi>{p.nationalId}</bdi></td>
            <td role="cell" data-label={t('action')}><span><Link className="btn sm primary" to={`/app/doctor/patients/${p.id}`}>{t('view')}</Link></span></td>
          </tr>)}</tbody>
        </DataTable>:<Empty message={patients===null?t('viewerPatientsUnavailable'):undefined}/>}
      </Card>
      <div className="doctor-portal-side">
        <Card title={t('quickStats')} className="doctor-overview-metrics"><StatStrip>
          <Stat label={t('patientsShown')} value={patients?.length??t('notRecorded')}/><Stat label={t('viewerDraftsShown')} value={drafts?.length??t('notRecorded')}/>
        </StatStrip></Card>
        <Card title={t('viewerDraftsShown')}>
          {drafts?.map(r=><div key={r.id} className="doctor-minor-record">
            <strong dir="auto">{(r.medicines||[]).map(m=>m.name).join(', ')}</strong>
            <p className="doctor-row-context"><bdi>{r.patientName}</bdi> · {t('reviewAndSign')}</p>
            <Link className="btn sm outline" to={`/app/doctor/prescriptions?draft=${encodeURIComponent(r.id)}`}>{t('review')}</Link>
          </div>)}
          {!drafts?.length&&<Empty message={t(drafts?'viewerNoDraftsShown':'viewerDraftsUnavailable')}/>}
        </Card>
        <Card title={t('aiAssistant')}><p className="muted">{t('clinicalSummary')} {t('summarySuffix')}</p>
          {patients?.[0]?<Link className="btn outline" to={`/app/doctor/patients/${patients[0].id}`}><Sparkles size={16} aria-hidden="true"/>{t('view')}</Link>:<Empty message={t('noPatientAvailable')}/>}
        </Card>
      </div>
    </div>}
  </div>;
}

export function DoctorPatients() {
  const {session}=useAuth();
  return session?.user.role==='doctor'?<DoctorPatientRoster key={session.user.uid} owner={session.user.uid}/>:null;
}

function DoctorPatientRoster({owner}:{owner:string}) {
  const {t}=useTranslation(); const nav=useNavigate(); const {toast}=useToast();
  const location=useLocation(); const navigation=useNavigationType();
  const [patients,setPatients]=useState<Patient[]>([]); const [q,setQ]=useState(''); const [consents,setConsents]=useState<Consent[]>([]);
  useEffect(()=>{
    const query=takeRosterSearch(owner,location,navigation==='PUSH');
    if (query!==null) setQ(query);
  },[owner,location.key,location.pathname,navigation]);
  useEffect(()=>{ api.searchPatients('').then(setPatients).catch((e:any)=>toast(e.message,true)); api.list<Consent>('consents').then(setConsents).catch(()=>{}); },[]);
  const allowed=patients.filter(p=>q===''||`${p.name} ${p.nationalId} ${p.phone}`.toLowerCase().includes(q.toLowerCase()));
  const search=t('doctorRosterSearch');
  return <div className="doctor-portal-page">
    <PageHead title={t('patients')} subtitle={t('patientsSubtitle')}/>
    <Card pad={false}>
      <div className="doctor-tool-row doctor-roster-controls">
        <label className="doctor-route-search"><span>{search}</span>
          <input className="input" type="search" dir="auto" autoComplete="off" enterKeyHint="search" value={q} onChange={e=>setQ(e.target.value)}/>
        </label>
        <button className="btn outline" onClick={()=>nav('/app/doctor/qr')}><ScanLine size={16} aria-hidden="true"/>NFC / QR</button>
      </div>
      {allowed.length>0?<DataTable caption={t('patients')} responsive="stack" className="doctor-roster-table">
        <thead role="rowgroup"><tr role="row">{['name','nationalId','bloodGroup','allergies','consents','action'].map(key=><th key={key} scope="col" role="columnheader">{t(key)}</th>)}</tr></thead>
        <tbody role="rowgroup">{allowed.map(p=>{
          const allergies=recordedAllergyNames(p.allergies);
          const count=consents.filter(c=>c.patientId===p.id&&c.active).length;
          return <tr key={p.id} role="row">
            <td role="cell" data-label={t('name')}><div><strong dir="auto">{p.name}</strong><p className="doctor-row-context"><bdi>{p.dateOfBirth}</bdi> · <bdi>{p.phone}</bdi></p></div></td>
            <td role="cell" data-label={t('nationalId')}><bdi>{p.nationalId}</bdi></td>
            <td role="cell" data-label={t('bloodGroup')}><span><Badge tone="blue">{p.bloodGroup}</Badge></span></td>
            <td role="cell" data-label={t('allergies')}><bdi className={allergies.length?'doctor-allergy-label':undefined}>{allergies.join(', ')||'-'}</bdi></td>
            <td role="cell" data-label={t('consents')}><span><Badge tone={count>0?'green':'gray'}>{count}</Badge></span></td>
            <td role="cell" data-label={t('action')}><span><Link className="btn sm primary" to={`/app/doctor/patients/${p.id}`}>{t('view')}</Link></span></td>
          </tr>;
        })}</tbody>
      </DataTable>:<Empty/>}
    </Card>
  </div>;
}

export function PatientViewer() {
  const { id='' } = useParams();
  return <PatientChart key={id} id={id}/>;
}

function PatientChart({id}: {id:string}) {
  const { t, i18n } = useTranslation(); const {toast}=useToast();
  const [patient,setPatient]=useState<Patient|null>(null); const [records,setRecords]=useState<MedicalRecord[]>([]); const [type,setType]=useState('all');
  const [selected,setSelected]=useState<MedicalRecord|null>(null);
  const [prescriptions,setPrescriptions]=useState<Prescription[]>([]);
  const [rxCursor,setRxCursor]=useState<string|null>(null);
  const [rxBusy,setRxBusy]=useState(true);
  const [rxUnavailable,setRxUnavailable]=useState(false);
  const [archived,setArchived]=useState<MedicalRecord[]>([]); const [restoring,setRestoring]=useState<MedicalRecord|null>(null);
  const [aiOpen,setAiOpen]=useState(false); const [msg,setMsg]=useState('');
  const {turns:chat,busy:chatBusy,send:ask,retryLast} = useAssistantThread(question=>api.doctorChat(id,question,i18n.language));
  const [override,setOverride]=useState(false); const [reason,setReason]=useState(''); const [overrideResult,setOverrideResult]=useState<any>(null);
  useEffect(()=>{ api.getPatient(id).then(setPatient).catch(()=>{}); api.listRecords(id).then(a=>setRecords(a.sort((x,y)=>String(y.date).localeCompare(String(x.date))))).catch((e:any)=>toast(e.message,true));
    void api.listArchivedRecords(id).then(setArchived).catch(()=>{});
  },[id]);
  useEffect(()=>{
    const controller = new AbortController();
    void api.list<Consent>('consents').then(grants=>{
      if (controller.signal.aborted) return null;
      if (!grants.some(grant=>grant.patientId===id && grant.active &&
          (Array.isArray(grant.scope) ? grant.scope.includes('prescriptions') : grant.scope==='prescriptions'))) {
        setRxUnavailable(true);
        return null;
      }
      return api.listPublishedPrescriptionsForPatient(id,controller.signal);
    }).then(page=>{
      if (!page) return;
      if (!controller.signal.aborted) { setPrescriptions(page.prescriptions); setRxCursor(page.nextCursor); }
    }).catch(()=>{ if (!controller.signal.aborted) setRxUnavailable(true); })
      .finally(()=>{ if (!controller.signal.aborted) setRxBusy(false); });
    return ()=>controller.abort();
  },[id]);
  async function loadEarlierPrescriptions() {
    if (!rxCursor || rxBusy) return;
    setRxBusy(true);
    try {
      const page = await api.listPublishedPrescriptionsForPatient(id,undefined,rxCursor);
      setPrescriptions(previous=>[...new Map([...previous,...page.prescriptions].map(item=>[item.id,item])).values()]);
      setRxCursor(page.nextCursor);
    } catch {
      // Consent can be revoked while the chart is open; remove earlier copies.
      setPrescriptions([]);setRxCursor(null);setRxUnavailable(true);
    } finally { setRxBusy(false); }
  }
  const contact = patient?.emergencyContact;
  const fmt = (v:string) => {
    const date=v?new Date(v):null;
    return date&&Number.isFinite(date.getTime())?new Intl.DateTimeFormat(i18n.language||'en',{dateStyle:'medium',timeStyle:'short'}).format(date):t('notRecorded');
  };
  const filtered = records.filter(r=>type==='all'||r.type===type);
  const send = () => {
    if (!msg.trim() || chatBusy) return;
    void ask(msg);
    setMsg('');
  };
  const c = clinicalCopy(i18n.language);
  const patientAllergies = ownTextList(patient?.allergies);
  const findings = recordedAllergyFindings(patient?.allergies);
  const reportedMedications = ownTextList(patient?.activeMedications);
  const recordedGender=patient?.gender==='male'||patient?.gender==='female'?patient.gender:null;
  return <div className="doctor-portal-page">
    <div className="page-head doctor-chart-head no-print">
      <div><IdentityStrip name={patient?.name||'…'} id={patient?.nationalId} blood={patient?.bloodGroup}
        meta={<><bdi>{patient?.dateOfBirth||'-'}</bdi> · {t(recordedGender??'notRecorded')}</>}/></div>
      <div className="doctor-route-actions no-print">
        <button className="btn outline" onClick={()=>window.print()}><Printer size={16} aria-hidden="true"/> {t('printRecord')}</button>
        <Link className="btn primary" to="/app/doctor/prescriptions"><Plus size={16} aria-hidden="true"/>{clinicalCopy(i18n.language).createPrescription}</Link>
      </div>
    </div>
    <div className="print-only"><h1>{patient?.name}</h1><p>{t('idLabel')} {patient?.nationalId} · {t('bloodLabel')} {patient?.bloodGroup}</p></div>
    {!!(patientAllergies.length + findings.length) && <div className="alert blue">
      <Info size={18} aria-hidden="true"/>
      <div><strong>{t('viewerRecordedAllergies')}:</strong>
        {!!patientAllergies.length && <p>{c.allergyEditable}: <bdi>{patientAllergies.join(', ')}</bdi></p>}
        {!!findings.length && <p>{c.allergyRecorded}: <bdi>{findings.join(', ')}</bdi></p>}
        <p className="muted">{c.allergyUnknown}</p>
      </div>
    </div>}
    {override && <div className="alert amber">{t('overrideActiveNotice', {reason})}</div>}
    <div className="grid cols-2 doctor-portal-columns">
      <Card title={t('clinicalTimeline')} className="doctor-chart-card" pad={false}>
        <div className="doctor-route-record-filters no-print" role="group" aria-label={t('type')}><div className="tabs">
          {['all','lab','prescription','imaging','note','vitals'].map(x=><button type="button" key={x}
            className={`tab ${type===x?'active':''}`} aria-pressed={type===x} onClick={()=>setType(x)}>{t(x)}</button>)}
        </div></div>
        <div className="card-body"><div className="timeline">{filtered.map(r=><div className="timeline-item" key={r.id}>
          <Badge tone={r.type==='lab'||r.type==='imaging'||r.type==='prescription'?'blue':'gray'}>{t(r.type)}</Badge> <strong dir="auto">{r.title}</strong>
          <p className="doctor-row-context"><bdi>{r.institution}</bdi> · <bdi>{fmt(r.date)}</bdi></p>
          {r.values?.map(v=><div key={v.name} className="doctor-chart-fact" data-outside={v.flag==='high'||undefined}>
            <bdi>{v.name}</bdi>: <strong><bdi>{v.value} {v.unit}</bdi></strong>
            <span className="muted"> <bdi>({v.referenceLow}-{v.referenceHigh})</bdi></span>
          </div>)}
          {r.summary && <p className="doctor-lab-summary" dir="auto">{r.summary}</p>}
          {recordClarificationTypes.includes(r.type) && <button type="button" className="btn sm outline no-print" onClick={()=>setSelected(r)}>{c.openRecord}</button>}
        </div>)}</div>
          {!filtered.length&&<Empty/>}
          {filtered.length>0&&<p className="doctor-row-context doctor-chart-foot">{t('historyFooter')}</p>}
        </div>
      </Card>
      <div className="doctor-portal-side">
        <Card title={c.reportedMedications}>
          <p className="muted">{c.reportedMedicationsNote}</p>
          {reportedMedications.length ? reportedMedications.map((name,index)=><div key={index} className="doctor-minor-record"><bdi>{name}</bdi></div>)
            : <Empty message={t('notRecorded')}/>}
        </Card>
        <Card title={c.history}>
          <p className="muted">{c.historyNote}</p>
          {rxUnavailable ? <p role="status">{c.historyUnavailable}</p> : <>
            {prescriptions.map(rx=><div key={rx.id} className="doctor-minor-record">
              <bdi>{rx.medicines.map(item=>item.name).join(', ') || t('notRecorded')}</bdi>
              <p className="muted"><bdi>{fmt(rx.date)}</bdi></p>
            </div>)}
            {!rxBusy && !prescriptions.length && <Empty message={t('notRecorded')}/>}
            {rxBusy && <p role="status">{t('loading')}</p>}
            {rxCursor && <button type="button" className="btn sm outline" disabled={rxBusy}
              onClick={()=>void loadEarlierPrescriptions()}>{c.historyMore}</button>}
          </>}
        </Card>
        <DoctorLatestVitals records={records}/>
        <Card title={t('emergencyContact')}><div className="doctor-chart-contact"><div><strong>{contact?.name||t('notRecorded')}</strong><p className="doctor-row-context">{contact?.relationship||'-'}</p></div>{contact?.phone && <a className="btn sm outline" href={`tel:${contact.phone}`}>{t('call')}</a>}</div></Card>
        <ClinicalSummaryPanel patientId={id} title={t('clinicalSummary')}/>
        <Card title={t('analytics')}><Link className="btn outline" to="/app/doctor/analytics">{t('clinicalAnalytics')}</Link></Card>
      </div>
    </div>
    <Card title={t('archived',{defaultValue:'Archived records'})}>
      {archived.length ? <div className="grid cols-2">{archived.map(r=><div key={r.id} className="doctor-chart-archived">
        <div><Archive size={14}/> <strong>{r.title}</strong><div style={{fontSize:12,color:'var(--muted)'}}>{fmt(r.date)} · {r.institution}</div></div>
        <button className="btn sm outline" onClick={()=>setRestoring(r)}><RotateCcw size={14}/> {t('restore',{defaultValue:'Restore'})}</button></div>)}</div>
        : <Empty message={t('noneRecorded')}/>}
    </Card>
    {selected && <SourceRecordDialog record={selected} onClose={()=>setSelected(null)}/>}
    {restoring && <ConfirmDialog variant="primary" title={t('restore',{defaultValue:'Restore record'})}
      message={t('recordRestoreConfirm',{defaultValue:`Restore "${restoring.title}" to the active clinical timeline? This is audited.`})}
      confirmLabel={t('restore',{defaultValue:'Restore'})}
      onClose={()=>setRestoring(null)}
      onConfirm={()=>void (async()=>{try{await api.restoreRecord(restoring.id);setRestoring(null);toast(t('saved'));
        setArchived(a=>a.filter(x=>x.id!==restoring.id));setRecords(a=>[restoring,...a]);
      }catch(e:any){toast(e.message,true);}})()}/>}
    {overrideResult && <div className="alert amber"><strong>{t('overrideActiveUntil', {time:new Date(overrideResult.expiresAt).toLocaleTimeString()})}</strong><div>{t('bloodGroup')}: {overrideResult.critical?.bloodGroup||'-'} · {t('allergies')}: {recordedAllergyNames(overrideResult.critical?.allergies).join(', ')||t('none')}</div></div>}
    <div className="doctor-route-actions"><button className="btn outline" onClick={()=>setAiOpen(true)}><Bot size={16}/> {t('aiAssistant')}</button><button className="btn outline" onClick={()=>setOverride(true)}>{t('emergencyOverride')}</button></div>
    {aiOpen && <Modal title={t('aiAssistant')} onClose={()=>setAiOpen(false)}><div className="alert blue">{t('aiDisclaimer')}</div>
      <div className="disclaimer" style={{marginBottom:8}}>{t('scopedTo', {name:patient?.name||t('thisPatient')})}</div>
      <div className="chat-log" aria-live="polite">
        {chatBusy && <p role="status">{t('assistantWorking')}</p>}
        {chat.map((c,i)=><div key={i} className={`msg ${c.role==='user'?'me':''}`}>
        {c.text && <div dir="auto" style={{whiteSpace:'pre-wrap'}}>{c.text}</div>}
        {c.role==='assistant' && <AssistantMetadata reply={c} clinical/>}
        {c.error && <AssistantFailure message={c.error} retry={c.retryable && i===chat.length-1 ? retryLast : undefined} busy={chatBusy}/>}
        {c.role==='assistant' && c.text && <button className="btn sm outline" style={{marginTop:8}} onClick={()=>void api.reportIssue({kind:'doctor_chat',message:t('reportIssueReason'),source:'doctor-chat'}).then(()=>toast(t('issueLogged'))).catch((e:any)=>toast(e.message,true))}>{t('reportIssue')}</button>}
      </div>)}</div>
      <div className="doctor-assistant-entry">
        <Field label={t('askAboutPatient')}><input className="input" dir="auto" enterKeyHint="send" autoComplete="off" value={msg}
          onChange={e=>setMsg(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)void send();}}/></Field>
        <button className="btn primary" disabled={chatBusy||!msg.trim()} onClick={send}>{t('send')}</button>
      </div></Modal>}
    {override && <Modal title={t('emergencyOverride')} onClose={()=>setOverride(false)} footer={<><button className="btn outline" onClick={()=>setOverride(false)}>{t('cancel')}</button><button className="btn danger" onClick={async()=>{ if(reason.trim().length<10) return toast(t('justificationRequired'),true); try { const r=await api.emergencyOverride(id,reason); setOverrideResult(r); toast(t('overrideLogged')); setOverride(false); setReason(''); } catch(e:any) { toast(e.message,true); } }}>{t('confirm')}</button></>}><Field label={t('writtenJustification')}><textarea className="input" dir="auto" rows={3} value={reason} onChange={e=>setReason(e.target.value)} placeholder={t('justificationPlaceholder')}/></Field><p className="disclaimer">{t('overrideDisclaimer')}</p></Modal>}
  </div>;
}

export function DoctorPrescriptions() {
  const [params, setParams] = useSearchParams();
  const draftId = params.get('draft');
  return <DoctorPrescriptionPage draftId={draftId} onDraftChange={(id) => {
    setParams(id === null ? {} : { draft: id }, { replace: id === null });
  }}/>;
}

export function DoctorQrTools() {
  const { t } = useTranslation(); const {toast}=useToast(); const nav=useNavigate();
  const [params] = useSearchParams();
  const [tab,setTab]=useState(params.get('tab')==='qr'?'qr':'nfc'); const [qr,setQr]=useState(''); const [seconds,setSeconds]=useState(900); const [token,setToken]=useState('');
  const [patients,setPatients]=useState<Patient[]>([]); const [patientId,setPatientId]=useState('');
  useEffect(()=>{ api.searchPatients('').then(a=>{setPatients(a);setPatientId(a[0]?.id||'');}).catch(()=>{}); },[]);
  useEffect(()=>{ if(!qr) return; const t=setInterval(()=>setSeconds(s=>Math.max(0,s-1)),1000); return ()=>clearInterval(t); },[qr]);
  const generate=async()=>{
    if(!patientId) return toast(t('selectPatientFirst'),true);
    try {
      const r=await api.generateConnectionQr(patientId,['records','prescriptions'],t('consultation'));
      setToken(r.token); QRCode.toDataURL(r.url).then(setQr);
      setSeconds(Math.max(1,Math.round((new Date(r.expiresAt).getTime()-Date.now())/1000)));
      toast(t('connectionQrGenerated'));
    } catch(e:any){ toast(e.message,true); }
  };
  const nfcSupported = window.isSecureContext && 'NDEFReader' in window;
  const readNfc = async ()=>{
    if(!nfcSupported) return toast(t('webNfcUnsupported'),true);
    try {
      const reader = new (window as any).NDEFReader();
      const result = await new Promise<any>((resolve,reject)=>{
        reader.onreading = (event:any)=>resolve(event);
        const signal=AbortSignal.timeout(30000);
        signal.onabort=()=>reject(new Error(t('invalidNfcToken')));
        reader.onreadingerror=()=>reject(new Error(t('invalidNfcToken')));
        reader.scan({signal}).catch(reject);
      });
      const raw = new TextDecoder().decode(result.message?.records?.[0]?.data || new Uint8Array());
      const resolved = await api.identifyWearable(raw);
      toast(t('nfcPatientResolved')); nav(`/app/doctor/patients/${resolved.patientId}`);
    } catch(e:any){ toast(e.message,true); }
  };
  return <div className="doctor-portal-page">
    <PageHead title={t('scannerTools')} subtitle={t('scannerSubtitle')}/>
    <Tabs tabs={[{id:'nfc',label:t('nfcScanner')},{id:'qr',label:t('qrGenerator')}]} active={tab} onChange={setTab}/>
    {tab==='nfc'?<div className="grid cols-2 doctor-portal-columns">
      <Card title={t('nfcScanner')}>
        <div className="doctor-scanner-callout">
          <ScanLine size={32} aria-hidden="true"/>
          <Badge tone={nfcSupported?'green':'amber'}>{nfcSupported?t('webNfcAvailable'):t('webNfcUnavailable')}</Badge>
          <p>{t('readPatientId')}</p>
          <p className="doctor-route-note">{t('nfcChromeHint')}</p>
          <button className="btn primary" onClick={()=>void readNfc()}>{t('startNfcScan')}</button>
        </div>
      </Card>
      <Card title={t('supportedTags')}><p>{t('supportedTagsDesc')}</p></Card>
    </div>:<div className="grid cols-2 doctor-portal-columns">
      <Card title={t('connectionQr')}><Field label={t('patient')}><select className="input" value={patientId} onChange={e=>setPatientId(e.target.value)}>
        {patients.map(p=><option key={p.id} value={p.id}>{p.name||p.id}</option>)}</select></Field>
        <button className="btn primary" onClick={()=>void generate()}><QrCode size={16} aria-hidden="true"/>{t('generateQr')}</button>
        {qr&&<div className="doctor-qr-preview">
          <img src={qr} width={210} height={210} alt={t('connectionQrAlt')}/>
          <code dir="ltr" translate="no">{token}</code>
          <div className={`alert ${seconds>0?'blue':'red'}`}><Clock size={16} aria-hidden="true"/>
            {seconds>0?`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')} ${t('remaining')}`:t('expired')}</div>
          <a className="btn outline" href={qr} download="onemed-connection-qr.png"><Download size={16} aria-hidden="true"/>{t('downloadQr')}</a>
        </div>}
      </Card>
      <Card title={t('consents')}><p className="muted">{t('qrConsentHint')}</p><div className="alert blue">{t('scopeDetail')}</div></Card>
    </div>}
  </div>;
}

export { Messages as DoctorMessages } from './messages';

export function DoctorReports() {
  const { t } = useTranslation(); const {toast}=useToast(); const {session}=useAuth();
  const [type,setType]=useState('history'); const [patient,setPatient]=useState(''); const [patients,setPatients]=useState<Patient[]>([]);
  const [out,setOut]=useState(''); const [busy,setBusy]=useState(false);
  const isAdmin = session?.user.role==='admin' || session?.user.role==='hospital_admin';
  useEffect(()=>{ void api.searchPatients('').then(a=>{setPatients(a);setPatient(p=>p||a[0]?.id||'');}).catch(()=>{}); },[]);
  const preview=async()=>{ setBusy(true); try{ setOut(await api.reportText(type,{patientId:patient})); }catch(e:any){ toast(e.message,true); } finally{ setBusy(false); } };
  const download=async(fmt:string)=>{ try{ await api.downloadReport(type,{patientId:patient,format:fmt}); toast(t('reportGenerated')); }catch(e:any){ toast(e.message,true); } };
  const needsPatient = !['audit','population'].includes(type);
  return <div className="doctor-portal-page doctor-route-report">
    <PageHead title={t('reports')} subtitle={t('reportsSubtitle')}/>
    <div className="grid cols-2 doctor-portal-columns">
      <Card title={t('generateReport')}>
        <Field label={t('reportType')}><select className="input" value={type} onChange={e=>{setType(e.target.value);setOut('');}}>
          <option value="history">{t('reportOptionHistory')}</option>
          <option value="labs">{t('reportOptionLabs')}</option>
          <option value="clinical-summary">{t('reportOptionClinical')}</option>
          {isAdmin&&<option value="audit">{t('reportOptionAudit')}</option>}
          {isAdmin&&<option value="population">{t('reportOptionPopulation')}</option>}
        </select></Field>
        {needsPatient&&<Field label={t('patient')}><select className="input" value={patient} onChange={e=>setPatient(e.target.value)}>
          {patients.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select></Field>}
        <button className="btn primary" onClick={()=>void preview()} disabled={busy||(needsPatient&&!patient)}>{t('generatePreview')}</button>
      </Card>
      <Card title={t('output')}>
        {out ? <pre className="doctor-route-report-preview" dir="auto">{out}</pre> : <p className="muted">{t('previewHint')}</p>}
        <div className="doctor-route-actions">
          <button className="btn sm outline" onClick={()=>void download('pdf')} disabled={needsPatient&&!patient}>{t('exportPdf')}</button>
          <button className="btn sm outline" onClick={()=>void download('csv')} disabled={needsPatient&&!patient}>{t('download')} CSV</button>
          <button className="btn sm outline" onClick={()=>void download('json')} disabled={needsPatient&&!patient}>{t('download')} JSON</button>
          {['history','labs'].includes(type)&&<button className="btn sm outline" onClick={()=>void download('fhir')} disabled={!patient}>{t('exportFhir')}</button>}
        </div>
      </Card>
    </div>
  </div>;
}

export function DoctorSettings() {
  const {session}=useAuth();
  const {t, i18n}=useTranslation();
  return <div className="doctor-portal-page">
    <PageHead title={t('settings')} subtitle={t('clinicalIdentity')}/>
    <Card><dl className="doctor-route-identity">
      {session!.user.nameEn && session!.user.nameAr ? <>
        <dt>{t('fullNameEnglish')}</dt><dd lang="en" dir="ltr">{session!.user.nameEn}</dd>
        <dt>{t('fullNameArabic')}</dt><dd lang="ar" dir="rtl">{session!.user.nameAr}</dd>
      </> : <><dt>{t('name')}</dt><dd dir="auto">{nameForLocale(session!.user, i18n.language)}</dd></>}
      <dt>{t('email')}</dt><dd><bdi dir="ltr">{session!.user.email}</bdi></dd>
    </dl></Card>
  </div>;
}
