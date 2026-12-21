import { DocumentReview, ExtractionProgress, extractionFailure } from '../components/DocumentReview';
import React, { useEffect, useState } from 'react';
import { latestObservationDay, validObservationDate } from '../../../shared/clinical-observation-date.js';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Plus, Upload } from 'lucide-react';
import * as api from '../api/client';
import { useAuth } from '../auth/AuthContext';
import type { MedicalRecord, Patient } from '../types';
import { Card, ConfirmDialog, Empty, Field, Input, PageHead, Select, Tabs, useToast } from '../components/ui';
import { LabHeldDrafts } from './LabHeldDrafts';
import { LabRecordsTable } from './LabRecordsTable';
import { SourceRecordDialog } from './clinical/SourceRecordDialog';
import './lab-design.css';

type LabRow = { test:string; value:string; unit:string; ref:string; confidence:number|null };
const ALLOWED_UPLOAD = /\.(pdf|png|jpe?g|webp|bmp|tiff?|csv|json|fhir|dcm|dicom|txt)$/i;
const MAX_UPLOAD = 50 * 1024 * 1024;

export function LabPortal({ initialTab = 'upload' }: { initialTab?: 'upload' | 'records' }) {
  const { t, i18n } = useTranslation(); const {toast}=useToast(); const {session}=useAuth();
  const [tab,setTab]=useState<string>(initialTab); const [patientId,setPatientId]=useState(''); const [patients,setPatients]=useState<Patient[]>([]);
  const [rows,setRows] = useState<LabRow[]>([]); const [rowErrors,setRowErrors]=useState<string[]>([]);
  const [uploadError,setUploadError]=useState<{key:string;retryable:boolean}|null>(null);
  const [history,setHistory]=useState<MedicalRecord[]>([]); const [file,setFile]=useState<File|null>(null); const [observedAt,setObservedAt]=useState('');
  const [manualDate,setManualDate]=useState(''); const [batchDate,setBatchDate]=useState('');
  const [batch,setBatch]=useState(''); const [manual,setManual]=useState({test:'',value:'',unit:'',ref:''});
  const [pending,setPending]=useState<MedicalRecord[]>([]); const [busy,setBusy]=useState(false); const [reviewing,setReviewing]=useState<MedicalRecord|null>(null);
  const [selected,setSelected]=useState<MedicalRecord|null>(null);
  const [archiveQuery,setArchiveQuery]=useState(''); const [archiveType,setArchiveType]=useState('all');
  const [archived,setArchived]=useState<MedicalRecord[]>([]); const [lifecycleTarget,setLifecycleTarget]=useState<MedicalRecord|null>(null);
  const load=()=>Promise.all([api.listRecords().then(setHistory), api.pendingRecords().then(setPending), api.listArchivedRecords().then(setArchived)]);
  useEffect(()=>{ void api.searchPatients('').then(setPatients).catch(e=>toast(e.message,true)); void load().catch(e=>toast(e.message,true)); },[]);

  const err = (key:string, fallback:string) => t(key, { defaultValue: fallback });
  const parseRange = (ref:string) => {
    const parts = ref.trim().match(/^(-?\d+(?:\.\d+)?)\s*[-–]\s*(-?\d+(?:\.\d+)?)$/)?.slice(1).map(Number) || [];
    return parts.length===2 && parts.every(Number.isFinite) && parts[0] < parts[1] ? { low:parts[0], high:parts[1] } : null;
  };
  const validate = (items:LabRow[]) => {
    const problems:string[] = [];
    items.forEach((r,i)=>{
      if (r.test.trim().length < 2) problems.push(err('invalidTestName', `Row ${i+1}: enter a test name of at least 2 characters.`));
      else if (!Number.isFinite(Number(r.value)) || r.value.trim()==='') problems.push(`${r.test}: ${err('invalidNumericValue','value must be a number.')}`);
      else if (!r.unit.trim()) problems.push(`${r.test}: ${err('invalidUnit','unit is required (e.g. mg/dL).')}`);
      else if (r.ref.trim() && !parseRange(r.ref)) problems.push(`${r.test}: ${err('invalidReference','reference range must be "low - high" with low below high.')}`);
    });
    return problems;
  };
  const toValues = (items:LabRow[]) => items.map(r=>{
    const range = parseRange(r.ref); const value = Number(r.value);
    return { name:r.test.trim(), value, unit:r.unit.trim(), referenceLow:range?.low, referenceHigh:range?.high };
  });
  const savePanel = async (title:string, items:LabRow[], observation:string, recordId?:string) => {
    if (recordId) return api.reviewRecord(recordId, toValues(items), t('verifiedByLab'), observation);
    return api.createManualRecord({ patientId, institutionId:session!.user.institutionId, type:'lab', title,
      observedAt:observation, data:{ values: toValues(items) } });
  };
  const pickFile = (f:File|undefined) => {
    if (!f || busy) return;
    setFile(null); setUploadError(null); setRowErrors([]);
    if (!ALLOWED_UPLOAD.test(f.name)) { setUploadError({key:'ocrUnsupported',retryable:false}); return; }
    if (!f.size || f.size > MAX_UPLOAD) { setUploadError({key:f.size?'ocrLimit':'ocrEmpty',retryable:false}); return; }
    setFile(f); setReviewing(null); setRows([]);
  };
  const ar = i18n.dir()==='rtl';
  const observationLabel = ar?'تاريخ إجراء الفحص':'Observation date';
  const dateHint = ar?'أدخل التاريخ الفعلي لإجراء الفحص، وليس تاريخ إدخال البيانات. لا تستخدم تاريخاً مستقبلياً.':'Enter the actual test date, not the date of data entry. Future dates are not valid.';
  const dateError = ar?'أدخل تاريخ فحص صحيحاً، اليوم أو قبله.':'Enter a valid observation date on or before today.';
  const dateInput = (value:string, change:(v:string)=>void) => <Field label={observationLabel} hint={dateHint}>
    <input className="input" type="date" required value={value} max={latestObservationDay()} disabled={busy}
      onChange={event=>change(event.target.value)}/></Field>;
  const startReview = (record:MedicalRecord) => {
    setPatientId(record.patientId);
    setReviewing(record);
    const extractedDate=record.data?.fields?.date;
    const structured=['fhir','json','dicom'].includes(record.sourceFormat||'');
    const suppliedDate=extractedDate?.match(/^\d{4}-\d{2}-\d{2}$/)?.[0] || (structured ? record.observedAt?.slice(0,10) : '');
    setObservedAt(validObservationDate(suppliedDate)?suppliedDate!:'');
    const values=record.values || [];
    setRows(values.map(v=>({test:v.name,value:String(v.value??''),unit:v.unit||'',
      ref:v.referenceLow!=null&&v.referenceHigh!=null ? v.referenceLow+' - '+v.referenceHigh : '',
      confidence:record.confidence??null })));
    setRowErrors([]);
    setFile(null);
    setTab('verify');
  };
  const upload = async () => {
    if (busy) return;
    if (!patientId || !file) return toast(t('fieldRequired'),true);
    setBusy(true); setUploadError(null); setRowErrors([]);
    try {
      const record = await api.ingestRecord(file, patientId, session!.user.institutionId);
      startReview(record);
      void load().catch(e=>toast(e.message,true));
    } catch(failure) {
      const result=extractionFailure(failure);
      setUploadError(result);
      if (!result.retryable) setFile(null);
    } finally { setBusy(false); }
  };
  const imaging=reviewing?.sourceFormat==='dicom';
  const confirm = async () => {
    if (!patientId) return toast(t('fieldRequired'),true);
    if (!rows.length && !imaging) return toast(t('addValuesOrFile'),true);
    const observation = reviewing ? observedAt : batchDate;
    if (!validObservationDate(observation)) { setRowErrors([dateError]); return; }
    const problems = validate(rows); setRowErrors(problems);
    if (problems.length) return toast(err('fixErrors','Fix the highlighted values before confirming.'),true);
    setBusy(true);
    try {
      await savePanel(t('uploadedLabPanel'), rows, observation, reviewing?.id);
      setRows([]); setRowErrors([]); setReviewing(null);setPatientId('');setBatchDate('');setObservedAt(''); await load(); setTab('records'); toast(t('saved'));
    } catch(e:any) { toast(e.message,true); } finally { setBusy(false); }
  };
  const importBatch = async () => {
    if (!validObservationDate(batchDate)) { setRowErrors([dateError]); return; }
    if (!patientId) return toast(t('fieldRequired'),true);
    const lines = batch.trim().split(/\r?\n/).filter(Boolean);
    const data = lines[0]?.toLowerCase().startsWith('patientid') ? lines.slice(1) : lines;
    const parsed:LabRow[] = []; const rejected:string[] = [];
    data.forEach((line,i)=>{
      try {
        let raw:any;
        if (line.trim().startsWith('{')) raw = JSON.parse(line);
        else { const [test,value,unit,ref=''] = line.split(',').map(s=>s.trim()); raw = {test,value,unit,ref}; }
        const row:LabRow = { test:String(raw.test||raw.name||''), value:String(raw.value??''),
          unit:String(raw.unit||''), ref:String(raw.ref||raw.reference||''), confidence:null };
        const problems = validate([row]);
        if (problems.length) rejected.push(`Row ${i+1}: ${problems[0]}`); else parsed.push(row);
      } catch { rejected.push(`Row ${i+1}: invalid format`); }
    });
    if (!parsed.length) { setRowErrors(rejected); return toast(t('noValidRows'),true); }
    if(rejected.length) { setRowErrors(rejected); return; }
    setReviewing(null);setRows(parsed);setRowErrors([]);setTab('verify');
  };
  const saveManual = async () => {
    if (!patientId || !validObservationDate(manualDate)) { setRowErrors([!patientId ? t('fieldRequired') : dateError]); return; }
    const row:LabRow = {...manual, confidence:null}; const problems = validate([row]);
    if (problems.length) { setRowErrors(problems); return toast(problems[0],true); }
    setBusy(true);
    try { await savePanel(row.test, [row], manualDate); setManualDate('');setManual({test:'',value:'',unit:'',ref:''}); setRowErrors([]);
      toast(t('saved')); await load(); setTab('records');
    } catch(e:any) { toast(e.message,true); } finally { setBusy(false); }
  };
  const archive = history.filter(r=>(archiveType==='all'||r.type===archiveType)
    && (!archiveQuery||`${r.title} ${r.patientId}`.toLowerCase().includes(archiveQuery.toLowerCase())));
  const patientName = (id:string)=>patients.find(p=>p.id===id)?.name||id;

  const tabs = [
      {id:'upload',label:t('upload')},{id:'batch',label:t('batchImport')},{id:'manual',label:t('manualEntry')},
      {id:'verify',label:`${t('dataVerification')}${pending.length?` (${pending.length})`:''}`},
      {id:'records',label:t('records')},
      {id:'archived',label:`${t('archived',{defaultValue:'Archived'})}${archived.length?` (${archived.length})`:''}`},
    ];
  const panels = <>
    {rowErrors.length>0 && <div className="alert red" role="alert">{rowErrors.map((e,i)=><div key={i}>{e}</div>)}</div>}
    {tab!=='records' && tab!=='archived' &&
    <div className="grid cols-2 lab-workflow">
      <div className="grid lab-inputs">
        <Card title={t('targetPatient')} className="lab-target"><Field label={t('patient')} hint={!patientId?t('fieldRequired'):undefined}>
          <Select required disabled={busy||(tab==='verify' && !!reviewing)} value={patientId}
            onChange={e=>{setPatientId(e.target.value);setFile(null);setUploadError(null);setReviewing(null);setRows([]);setObservedAt('');setManualDate('');setBatchDate('');setManual({test:'',value:'',unit:'',ref:''});setBatch('');setRowErrors([]);}}>
            <option value="">{t('noPatientSelected')}</option>
            {patients.map(p=><option key={p.id} value={p.id} dir="auto">{p.name}{p.nationalId ? ' · ' + p.nationalId : ''}</option>)}
          </Select></Field></Card>
        {tab==='upload' && <Card title={t('fileUpload')}><div className="lab-dropzone" onDragOver={e=>e.preventDefault()}
          onDrop={e=>{e.preventDefault();pickFile(e.dataTransfer.files?.[0]);}}>
          <div className="lab-dropzone-heading"><Upload size={24} aria-hidden="true"/><strong>{t('dragDrop')}</strong></div>
          <p className="hint">{t('uploadHint')}</p>
          <Field label={t('browseFiles')}><Input key={patientId} type="file" disabled={busy}
            accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.json,.fhir,.dcm,.dicom,.txt" onChange={e=>pickFile(e.target.files?.[0])}/></Field>
          {file && <div className="alert green"><bdi>{file.name}</bdi> · <bdi>{(file.size/1024).toFixed(1)} KB</bdi></div>}
          </div><button type="button" className="btn primary lab-workflow-action" disabled={busy||!file||!patientId} onClick={()=>void upload()}>
            {t(uploadError?.retryable?'retry':'upload')}</button>{busy && <ExtractionProgress/>}
          {uploadError && <p className="alert red" role="alert">{t(uploadError.key)}</p>}</Card>}
        {tab==='batch' && <Card title={t('batchImport')}>{dateInput(batchDate,setBatchDate)}<Field label={t('batchImportLabel')} hint="test,value,unit,reference">
          <textarea className="input" rows={8} value={batch} onChange={e=>setBatch(e.target.value)}
            placeholder={'Hemoglobin,14.2,g/dL,13.8-17.2'}/></Field>
          <button type="button" className="btn primary lab-workflow-action" disabled={busy||!patientId||!validObservationDate(batchDate)||!batch.trim()} onClick={()=>void importBatch()}>{t('importBatch')}</button></Card>}
        {tab==='manual' && <Card title={t('manualEntry')}>{dateInput(manualDate,setManualDate)}<Field label={t('testName')}><input className="input" value={manual.test} onChange={e=>setManual({...manual,test:e.target.value})}/></Field>
          <Field label={t('value')}><input className="input" inputMode="decimal" value={manual.value} onChange={e=>setManual({...manual,value:e.target.value})}/></Field>
          <Field label={t('unit')}><input className="input" value={manual.unit} onChange={e=>setManual({...manual,unit:e.target.value})}/></Field>
          <Field label={t('referenceRange')} hint="13.8 - 17.2"><input className="input" value={manual.ref} onChange={e=>setManual({...manual,ref:e.target.value})}/></Field>
          <button type="button" className="btn primary lab-workflow-action" disabled={busy||!patientId||!validObservationDate(manualDate)} onClick={()=>void saveManual()}>{t('saveEntry')}</button></Card>}
      </div>
      {tab==='verify' ? <Card title={t('dataVerification')}>
        <div className="grid">
          {reviewing && <>
            <DocumentReview fields={reviewing.data?.fields||reviewing.data?.dicom} fieldStatus={reviewing.data?.fieldStatus} confidence={reviewing.confidence} patient={patientName(reviewing.patientId)}/>
            {reviewing.originalFilename && <button className="btn outline" onClick={()=>void api.downloadOriginal(reviewing.id,reviewing.originalFilename!).catch(e=>toast(e.message,true))}>
              {t('sourceDocument')} · <bdi>{reviewing.originalFilename}</bdi>
            </button>}
            {imaging && <p>{reviewing.title} · {reviewing.summary}</p>}
            <Field label={t('date')} hint={!observedAt?t('ocrDateRequired'):undefined}><input className="input" required type="date" max={latestObservationDay()} value={observedAt} onChange={e=>setObservedAt(e.target.value)}/></Field>
          </>}
          {!reviewing && dateInput(batchDate,setBatchDate)}
          {rows.map((row,i)=><fieldset key={i} className="grid lab-extracted-row" disabled={busy}>
            <legend>{t('testName')} {i+1}</legend>
            {(['test','value','unit','ref'] as const).map(key=>
              <Field key={key} label={t(key==='ref'?'referenceRange':key==='test'?'testName':key)}
                hint={!!reviewing && (row.confidence==null||row.confidence<80||(key!=='ref'&&!row[key])) ? t('ocrReviewNeeded') : undefined}>
                <input dir="auto" className="input" inputMode={key==='value'?'decimal':'text'} value={row[key]}
                  onChange={e=>{const value=e.target.value;setRows(a=>a.map((r,j)=>j===i?{...r,[key]:value}:r));}}/>
              </Field>)}
            <button className="btn danger" onClick={()=>{if(window.confirm(t('delete')+' '+row.test+'?')) setRows(a=>a.filter((_,j)=>j!==i));}}>{t('delete')}</button>
          </fieldset>)}
          {!imaging && !rows.length && <Empty message={t(reviewing?'ocrDocumentDraftNoValues':'extractionHint')}/>}
          <div className="lab-review-actions">{!imaging && <button className="btn outline" disabled={busy} onClick={()=>setRows(a=>[...a,{test:'',unit:'',value:'',ref:'',confidence:null}])}><Plus size={16}/>{ar?'إضافة نتيجة':'Add result'}</button>}
          <button className="btn primary" disabled={busy||!patientId||(!rows.length&&!imaging)||!validObservationDate(reviewing?observedAt:batchDate)} onClick={()=>void confirm()}>
            <CheckCircle2 size={16}/> {t('confirmLinkPatient')}
          </button>
          <button className="btn outline" disabled={busy} onClick={()=>{if(window.confirm(t('clearData'))){setReviewing(null);setRows([]);setRowErrors([]);}}}>{t('clearData')}</button></div>
        </div>
      </Card> : <LabHeldDrafts pending={pending} busy={busy} setBusy={setBusy} patientName={patientName} onReview={startReview}
        reload={()=>{setPending([]);return load();}}/>}
    </div>}
    {tab==='records' && <Card title={t('records')} pad={false}>
      <div className="lab-archive-filters">
        <Field label={ar ? 'البحث في السجلات' : 'Search records'}>
          <Input type="search" dir="auto" value={archiveQuery} onChange={e=>setArchiveQuery(e.target.value)}/>
        </Field>
        <Field label={ar ? 'نوع السجل' : 'Record type'}>
          <Select value={archiveType} onChange={e=>setArchiveType(e.target.value)}>
            {['all','lab','vitals','imaging','visit','note'].map(x=><option key={x} value={x}>{t(x==='all'?'all':x)}</option>)}
          </Select>
        </Field>
      </div>
      <LabRecordsTable records={archive} patientName={patientName} onAction={setLifecycleTarget} onOpen={setSelected}/>
    </Card>}
    {tab==='archived' && <Card title={t('archived',{defaultValue:'Archived records'})} pad={false}>
      <LabRecordsTable records={archived} archived patientName={patientName} onAction={setLifecycleTarget}/>
      <p className="disclaimer lab-archive-note">{t('archiveHint',{defaultValue:'Authorized clinicians can still view and restore archived records; audit events are retained.'})}</p>
    </Card>}
  </>;

  return <section className="lab-workspace">
    <PageHead title={t('labIngestionTitle')} subtitle={t('labIngestionSubtitle')}/>
    <Tabs tabs={tabs} active={tab} onChange={next=>{if(!busy) setTab(next);}}>{panels}</Tabs>
    {selected && <SourceRecordDialog record={selected} onClose={()=>setSelected(null)}/>}
    {lifecycleTarget && <ConfirmDialog variant={lifecycleTarget.lifecycle==='archived'?'primary':'danger'}
      title={lifecycleTarget.lifecycle==='archived'?t('restore',{defaultValue:'Restore'}):t('archive',{defaultValue:'Archive'})}
      message={t('recordLifecycleConfirm',{defaultValue:`${lifecycleTarget.lifecycle==='archived'?'Restore':'Archive'} "${lifecycleTarget.title}"? Authorized clinicians keep access and the action is audited.`})}
      confirmLabel={lifecycleTarget.lifecycle==='archived'?t('restore',{defaultValue:'Restore'}):t('archive',{defaultValue:'Archive'})}
      onClose={()=>setLifecycleTarget(null)} busy={busy}
      onConfirm={()=>void (async()=>{setBusy(true);try{
        if(lifecycleTarget.lifecycle==='archived') await api.restoreRecord(lifecycleTarget.id); else await api.archiveRecord(lifecycleTarget.id);
        setLifecycleTarget(null);toast(t('saved'));await load();
      }catch(e:any){toast(e.message,true);}finally{setBusy(false);}})()}/>}
  </section>;
}

export { PharmacyPortal } from './PharmacyInbox';
export { PharmacyProfile } from './PharmacyProfile';
