import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight, BarChart3, Bell, Download, QrCode, Trash2 } from 'lucide-react';
import * as api from '../api/client';
import { downloadDashboardHistory } from '../api/care-dashboard';
import { useAuth } from '../auth/AuthContext';
import type { Patient, MedicalRecord, Prescription, Notification, Institution, User, EmergencyContact } from '../types';
import { Badge, Card, ConfirmDialog, DataTable, Empty, Field, Modal, PageHead, SkeletonCards, Stat, StatStrip, StatusBadge, useToast } from '../components/ui';
import { BilingualNameFields, nameErrors, type NameDraft } from '../components/BilingualNameFields';
import { nameForLocale, normalizeFullName } from '../../../shared/person-names.js';
import { PatientConsentTable } from './PatientConsentTable';
import './patient-portal.css';

const RECORD_COLORS = { lab:'blue', imaging:'blue', prescription:'blue', note:'gray', visit:'blue', vitals:'blue' } as const;

/** Mirror navigation icons with the active direction, not the record's data. */
function ForwardArrow() {
  const { i18n } = useTranslation();
  return <ArrowRight size={15} aria-hidden="true" className={i18n.dir() === 'rtl' ? 'patient-icon-rtl' : undefined}/>;
}

export function PatientDashboard() {
  const { session } = useAuth(); const { t, i18n } = useTranslation();
  const [patient,setPatient] = useState<Patient|null>(null); const [records,setRecords] = useState<MedicalRecord[]>([]); const [rx,setRx] = useState<Prescription[]>([]); const [loading,setLoading]=useState(true);
  useEffect(()=>{ Promise.all([
    api.getPatient(session!.user.uid).then(setPatient),
    api.listRecords().then(a=>setRecords(a.sort((x,y)=>String(y.date).localeCompare(String(x.date))))),
    api.list<Prescription>('prescriptions',r=>r.patientId===session!.user.uid).then(setRx),
  ]).catch(()=>{}).finally(()=>setLoading(false)); },[]);
  return <div className="patient-portal-page">
    <PageHead title={`${t('welcomeBack')}, ${(nameForLocale(session?.user, i18n.language) || patient?.name || '').split(' ')[0]}`} subtitle={`${t('dashboard')} - ${new Date().toLocaleDateString()}`}
      actions={<Link className="btn primary" to="/app/patient/analytics"><BarChart3 size={16} aria-hidden="true"/>{t('analytics')}</Link>}/>
    {loading ? <SkeletonCards/> : <>
      <div className="patient-home-stats"><StatStrip label={t('overview')}>
        <Stat label={t('records')} value={records.length} sub={`${records.filter(r=>r.type==='lab').length} ${t('lab')}`}/>
        <Stat label={t('prescriptions')} value={rx.length}/>
        <Stat label={t('bloodGroup')} value={patient?.bloodGroup||'-'}/>
      </StatStrip></div>
      <div className="grid cols-2 patient-home-layout">
        <Card title={t('clinicalTimeline')} action={<Link className="btn sm outline" to="/app/patient/records">{t('viewAll')}</Link>} pad={false}>
          <div className="card-body"><div className="timeline">{records.slice(0,5).map(r=>
            <div className="timeline-item patient-timeline-row" key={r.id}>
              <div><div className="patient-timeline-title"><Badge tone={RECORD_COLORS[r.type]}>{t(r.type)}</Badge><strong dir="auto">{r.title}</strong></div>
                <p className="patient-timeline-meta"><bdi>{r.institution}</bdi> · <bdi>{new Date(r.date).toLocaleDateString()}</bdi></p>
              </div>
              <Link className="btn sm outline" to={`/app/patient/records?record=${r.id}`}>{t('view')}</Link>
            </div>)}</div>{!records.length && <Empty/>}</div>
        </Card>
        <div className="patient-home-side">
          <Card title={t('allergies')}><p>{(patient?.allergies||[]).join(', ')||'-'}</p>
            <div className="patient-condition-note"><strong>{t('chronicConditions')}:</strong> {(patient?.chronicDiseases||[]).join(', ')||'-'}</div></Card>
          <Card title={t('prescriptions')}>{rx.map(r=><div key={r.id} className="patient-preview-row">
            <div><strong dir="auto">{(r.medicines||[]).map(m=>m.name).join(', ')}</strong>
              <p className="patient-timeline-meta"><bdi>{r.doctorName}</bdi> · <bdi>{new Date(r.date).toLocaleDateString()}</bdi></p></div>
            <StatusBadge status={r.orderStatus||r.status}/>
          </div>)}{!rx.length&&<Empty/>}</Card>
          <Card title={t('emergencyQr')}><p className="muted">{t('wearableIntro')}</p>
            <Link className="btn outline" to="/app/patient/emergency"><QrCode size={16} aria-hidden="true"/>{t('configure')}</Link></Card>
        </div>
      </div>
    </>}
  </div>;
}

export function PatientRecords() {
  const { t } = useTranslation(); const {toast}=useToast();
  const [params,setParams]=useSearchParams(); const [records,setRecords] = useState<MedicalRecord[]>([]); const [institutions,setInstitutions]=useState<Institution[]>([]);
  const [type,setType] = useState('all'); const [q,setQ] = useState('');
  useEffect(()=>{ api.listRecords().then(a=>setRecords(a.sort((x,y)=>String(y.date).localeCompare(String(x.date))))).catch((e:any)=>toast(e.message,true));
    void api.list<Institution>('institutions').then(setInstitutions).catch(()=>{}); },[]);
  const filtered = records.filter(r=>(type==='all'||r.type===type) && (!q||`${r.title} ${r.institution}`.toLowerCase().includes(q.toLowerCase())));
  const selected = records.find(r=>r.id===params.get('record'))||null;
  return <div className="patient-portal-page">
    <PageHead title={t('records')} subtitle={t('clinicalTimeline')} actions={<button className="btn outline" onClick={()=>window.print()}><Download size={16} aria-hidden="true"/>{t('printRecord')}</button>}/>
    <Card pad={false}>
      <div className="patient-record-controls">
        <label className="patient-record-search"><span>{t('search')}</span>
          <input className="input" type="search" dir="auto" autoComplete="off" enterKeyHint="search" value={q} onChange={e=>setQ(e.target.value)}/>
        </label>
        <div className="tabs">{['all','lab','imaging','prescription','note','visit','vitals'].map(x=><button type="button" key={x}
          className={`tab ${type===x?'active':''}`} aria-pressed={type===x} onClick={()=>setType(x)}>{t(x)}</button>)}</div>
      </div>
      {filtered.length > 0 ? <DataTable caption={t('records')} responsive="stack" className="patient-record-table">
        <thead role="rowgroup"><tr role="row">{['date','type','name','institution','confidenceLabel','status','action'].map(key=>
          <th key={key} scope="col" role="columnheader">{t(key)}</th>)}</tr></thead>
        <tbody role="rowgroup">{filtered.map(r=><tr role="row" key={r.id}>
          <td role="cell" data-label={t('date')}><bdi>{new Date(r.date).toLocaleDateString()}</bdi></td>
          <td role="cell" data-label={t('type')}><span><Badge tone={RECORD_COLORS[r.type]}>{t(r.type)}</Badge></span></td>
          <td role="cell" className="patient-record-primary" data-label={t('name')}><div><strong dir="auto">{r.title}</strong><p className="patient-record-description" dir="auto">{r.summary}</p></div></td>
          <td role="cell" className="patient-record-source" data-label={t('institution')}><bdi>{institutions.find(i=>i.id===r.institution)?.name||r.institution||'-'}</bdi></td>
          <td role="cell" data-label={t('confidenceLabel')}><bdi>{r.confidence?`${r.confidence}%`:'-'}</bdi></td>
          <td role="cell" data-label={t('status')}><span><StatusBadge status={r.status||'accessible'}/></span></td>
          <td role="cell" data-label={t('action')}><span><button className="btn sm outline" onClick={()=>setParams({record:r.id})}>{t('view')}</button></span></td>
        </tr>)}</tbody>
      </DataTable>:<Empty/>}
    </Card>
    {selected && <Modal title={selected.title} onClose={()=>setParams({})} footer={<button className="btn outline" onClick={()=>setParams({})}>{t('close')}</button>}>
      <div className="patient-panel-meta"><Badge tone={RECORD_COLORS[selected.type]}>{t(selected.type)}</Badge><StatusBadge status={selected.status||'accessible'}/>
        {selected.confidence!=null&&<Badge tone="blue">{selected.confidence}%</Badge>}</div>
      <p className="muted">{new Date(selected.date).toLocaleString()} · <bdi>{institutions.find(i=>i.id===selected.institution)?.name||selected.institution||'-'}</bdi></p>
      {selected.summary&&<p dir="auto">{selected.summary}</p>}
      {selected.values?.length ? <DataTable caption={selected.title} responsive="stack">
        <thead role="rowgroup"><tr role="row">{['name','value','referenceRange','status'].map(key=><th key={key} scope="col" role="columnheader">{t(key)}</th>)}</tr></thead>
        <tbody role="rowgroup">{selected.values.map(v=><tr role="row" key={v.name}>
          <td role="cell" data-label={t('name')}><bdi>{v.name}</bdi></td><td role="cell" data-label={t('value')}><strong><bdi>{v.value} {v.unit}</bdi></strong></td>
          <td role="cell" data-label={t('referenceRange')}><bdi>{v.referenceLow!=null?`${v.referenceLow} - ${v.referenceHigh}`:'-'}</bdi></td>
          <td role="cell" data-label={t('status')}><span><Badge tone={v.flag==='high'?'red':v.flag==='low'?'amber':v.flag==='normal'?'green':'gray'}>
            {t(v.flag==='high'||v.flag==='low'||v.flag==='normal'?v.flag:'notRecorded')}
          </Badge></span></td>
        </tr>)}</tbody>
      </DataTable>:<Empty message={t('noRecords')}/>}
    </Modal>}
  </div>;
}

export function PatientConsents() {
  const { session } = useAuth(); const { t } = useTranslation(); const [confirmDelete,setConfirmDelete]=useState(false); const {toast}=useToast();
  if (session?.user.role!=='patient') return null;
  return <div className="patient-portal-page">
    <PageHead title={t('dataPrivacy')} subtitle={t('consentsSubtitle')}/>
    <PatientConsentTable key={session.user.uid}/>
    <Card title={t('yourDataRights')}><p className="muted">{t('dataRightsText')}</p><div className="patient-rights-actions">
      <button className="btn outline" onClick={()=>void downloadDashboardHistory('fhir').then(()=>toast(t('saved'))).catch((e:any)=>toast(e.message,true))}><Download size={16} aria-hidden="true"/>{t('download')} JSON</button>
      <button className="btn danger" onClick={()=>setConfirmDelete(true)}><Trash2 size={16} aria-hidden="true"/>{t('requestDeletion')}</button></div></Card>
    {confirmDelete && <Modal title={t('requestDataDeletion')} onClose={()=>setConfirmDelete(false)} footer={<><button className="btn outline" onClick={()=>setConfirmDelete(false)}>{t('cancel')}</button><button className="btn danger" onClick={()=>void (async()=>{try{await api.requestDeletion(session!.user.uid,t('patientRequest'));toast(t('deletionRecorded'));setConfirmDelete(false);}catch(e:any){toast(e.message,true);}})()}>{t('confirmDeletion')}</button></>}><p>{t('deletionConfirmText')}</p></Modal>}
  </div>;
}

export { PatientEmergencyConfig } from './wearable';
export { Messages as PatientMessages } from './messages';

export function PatientNotifications({ userId }: { userId?: string }) {
  const { session } = useAuth(); const { t } = useTranslation(); const {toast}=useToast(); const [list,setList]=useState<Notification[]>([]); const [removing,setRemoving]=useState<Notification|null>(null);
  const [phase,setPhase] = useState<'loading'|'ready'|'error'>('loading');
  const target = userId || session!.user.uid;
  const load = ()=>api.listNotifications().then(a=>{
    setList(a.sort((x:any,y:any)=>String(y.createdAt).localeCompare(String(x.createdAt))));
    setPhase('ready');
  }).catch(()=>setPhase('error'));
  useEffect(()=>{setPhase('loading');void load();},[target]);
  return <div className="patient-portal-page">
    <PageHead title={t('notifications')} subtitle={t('notificationsSubtitle')} actions={<button className="btn outline" onClick={async()=>{await api.markNotificationsRead();toast(t('saved'));void load();}}>{t('markAllRead')}</button>}/>
    <Card>
      {phase==='loading' && <div role="status" aria-busy="true"><span className="sr-only">{t('loading')}</span><SkeletonCards count={1}/></div>}
      {phase==='error' && <div className="alert red patient-panel-meta" role="alert">
        <span>{t('patientNotificationsProblem')}</span><button className="btn outline" type="button" onClick={()=>{setPhase('loading');void load();}}>{t('retry')}</button>
      </div>}
      {phase==='ready' && list.map(n=><div key={n.id} className="patient-notice-row">
      <span className="avatar"><Bell size={16} aria-hidden="true"/></span>
      <div className="patient-notice-copy"><strong dir="auto">{n.title}</strong><div dir="auto">{n.body}</div>
        <p className="patient-notification-time"><bdi>{new Date(n.createdAt).toLocaleString()}</bdi></p></div>
      <div className="patient-notice-actions">{!n.read&&<Badge tone="blue">{t('new')}</Badge>}
        <button className="btn sm outline" aria-label={`${t('delete')} ${n.title}`} onClick={()=>setRemoving(n)}><Trash2 size={14} aria-hidden="true"/></button>
      </div>
    </div>)}{phase==='ready'&&!list.length&&<Empty message={t('patientNotificationsEmpty')}/>}</Card>
    {removing && <ConfirmDialog title={t('delete')} message={t('removeNotificationConfirm',{defaultValue:`Remove the notification "${removing.title}"?`})}
      onClose={()=>setRemoving(null)} onConfirm={()=>void (async()=>{try{await api.deleteNotification(removing.id);setRemoving(null);setList(a=>a.filter(x=>x.id!==removing.id));toast(t('saved'));}catch(e:any){toast(e.message,true);}})()}/>}
  </div>;
}

export function PatientSettings() {
  const { session, setUser } = useAuth(); const { t } = useTranslation(); const {toast}=useToast();
  const [form,setForm]=useState<NameDraft & Pick<User, 'name'|'email'|'phone'> & { emergencyContact?:Partial<EmergencyContact> }>({...session!.user, nameEn:session!.user.nameEn ?? '', nameAr:session!.user.nameAr ?? ''});
  const [errors,setErrors]=useState<Record<string,string>>({});
  const [saving,setSaving]=useState(false);
  const bilingual=Boolean(session!.user.nameEn && session!.user.nameAr);
  const changedNames=form.nameEn !== (session!.user.nameEn ?? '') || form.nameAr !== (session!.user.nameAr ?? '');
  const changedPhone=form.phone !== session!.user.phone;
  const needsNames=bilingual || changedNames;
  async function saveProfile() {
    if (saving || (!changedNames && !changedPhone)) return;
    const found=changedNames ? nameErrors(form,t) : {};
    setErrors(found);
    if(Object.keys(found).length) return;
    const pair=changedNames ? {nameEn:normalizeFullName(form.nameEn),nameAr:normalizeFullName(form.nameAr)} : {};
    setSaving(true);
    try {
      const saved=await api.updateMyProfile({...pair,...(changedPhone && {phone:form.phone})});
      const names={name:saved.name, nameEn:saved.nameEn, nameAr:saved.nameAr};
      // Do not cache unrelated fields from /users/me or unsubmitted emergency-contact edits.
      setUser({...session!.user,...names,phone:saved.phone});
      setForm(f=>({...f,...names, nameEn:names.nameEn ?? '', nameAr:names.nameAr ?? '', phone:saved.phone}));
      toast(t('saved'));
    } catch(e:any) { toast(e.message,true); }
    finally { setSaving(false); }
  }
  return <div className="patient-portal-page">
    <PageHead title={t('profile')} subtitle={t('clinicalIdentity')}/>
    <div className="grid cols-2 patient-settings-layout">
      <Card title={t('personalInformation')}>
        <form noValidate onSubmit={e=>{e.preventDefault();void saveProfile();}}>
        {!bilingual && <p className="field"><strong>{t('currentNameOnFile')}</strong><bdi>{session!.user.name}</bdi></p>}
        <BilingualNameFields values={form} errors={errors} required={needsNames}
          hint={bilingual ? undefined : t('legacyNameHint')} onChange={(key,value)=>setForm(f=>({...f,[key]:value}))}/>
        <Field label={t('phoneNumber')}><input className="input" type="tel" inputMode="tel" dir="ltr" autoComplete="tel" value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})}/></Field>
        <Field label={t('email')}><input className="input" type="email" dir="ltr" value={form.email} disabled/></Field>
        <button type="submit" className="btn primary" disabled={saving || (!changedNames && !changedPhone)} aria-busy={saving}>{t('save')}</button>
        </form>
      </Card>
      <Card title={t('emergencyContact')}>
        <Field label={t('name')}><input className="input" dir="auto" autoComplete="section-emergency name" value={form.emergencyContact?.name||''} onChange={e=>setForm({...form,emergencyContact:{...form.emergencyContact,name:e.target.value}})}/></Field>
        <Field label={t('phoneNumber')}><input className="input" type="tel" inputMode="tel" dir="ltr" autoComplete="section-emergency tel" value={form.emergencyContact?.phone||''} onChange={e=>setForm({...form,emergencyContact:{...form.emergencyContact,phone:e.target.value}})}/></Field>
        <Field label={t('relationship')}><input className="input" dir="auto" value={form.emergencyContact?.relationship||''} onChange={e=>setForm({...form,emergencyContact:{...form.emergencyContact,relationship:e.target.value}})}/></Field>
        <button className="btn primary" onClick={async()=>{try{await api.updateEmergencyContact(form.emergencyContact);toast(t('saved'));}catch(e:any){toast(e.message,true);}}}>{t('save')}</button>
      </Card>
    </div>
    <div className="grid cols-3 patient-settings-shortcuts">
      <Card title={t('dataPrivacy')}><p>{t('consentsDesc')}</p><Link className="btn sm outline" to="/app/patient/consents">{t('consents')} <ForwardArrow/></Link></Card>
      <Card title={t('notificationPreferences')}><p>{t('notificationsDesc')}</p><Link className="btn sm outline" to="/app/patient/notifications">{t('notifications')} <ForwardArrow/></Link></Card>
      <Card title={t('emergencyQr')}><p>{t('badgeDesc')}</p><Link className="btn sm outline" to="/app/patient/emergency">{t('configure')} <ForwardArrow/></Link></Card>
    </div>
  </div>;
}
