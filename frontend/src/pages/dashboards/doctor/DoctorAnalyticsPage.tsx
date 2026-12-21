import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { downloadDashboardHistory, getDashboardRecipients, getDashboardRecords, getDashboardSummary } from '../../../api/care-dashboard';
import { AssistantMetadata } from '../../../components/AssistantFeedback';
import { Badge, Card, Empty, Field, PageHead, Skeleton } from '../../../components/ui';
import { filterMeasurements, groupMeasurements, measurementLabel, measurementsFromRecords, statistics, type MeasurementPeriod } from '../measurements';
import { Comparison } from './Comparison';
import { consentDenied, useDoctorAction, useDoctorRead } from './doctor-hooks';
import { formatMeasurement, useDoctorCopy, type DoctorCopy } from './doctor-copy';
import { downloadComparison } from './doctor-export';
import './doctor-analytics.css';

const Detail=lazy(()=>import('../RecordDetail').then(module=>({default:module.DashboardRecordDetail})));
const periods: Array<[MeasurementPeriod,keyof DoctorCopy]> = [['all','allTime'],['30d','last30'],['90d','last90'],['1y','lastYear']];

function Problem({message,retry,copy}:{message:string; retry?:()=>void; copy:DoctorCopy}) {
  return <div className="alert red" role="alert">{message}{' '}
    {retry&&<button type="button" className="btn outline" onClick={retry}>{copy.retry}</button>}
  </div>;
}
function Loading({copy}:{copy:DoctorCopy}) {
  return <div role="status" aria-busy="true"><span className="sr-only">{copy.loading}</span><Skeleton lines={3}/></div>;
}

function ClinicalSummary({patientId,onDenied}:{patientId:string; onDenied:()=>void}) {
  const {copy,language}=useDoctorCopy();
  const request=useDoctorAction(signal=>getDashboardSummary(patientId,language,signal),onDenied);
  const result=request.result;
  const issue=request.error ? copy.summaryIssue : result?.error;
  return <Card title={copy.summary} action={
    <button type="button" className="btn primary" disabled={request.busy} onClick={()=>void request.run()}>{copy.generate}</button>}>
    {request.busy&&<div role="status" aria-busy="true"><p>{copy.summaryBusy}</p><Skeleton lines={3}/></div>}
    {!request.busy&&!issue&&!result&&<p className="muted">{copy.summaryPrompt}</p>}
    {result&&<>
      {result.text&&<p className="doctor-analytics-summary" dir="auto">{result.text}</p>}
      <AssistantMetadata clinical reply={{...result,disclaimer:result.disclaimer||copy.summaryDisclaimer}}/>
    </>}
    {issue&&<Problem copy={copy} message={issue} retry={request.error||result?.retryable?()=>void request.run():undefined}/>}
  </Card>;
}

function HistoryExport({patientId,onDenied}:{patientId:string; onDenied:()=>void}) {
  const {copy}=useDoctorCopy();
  const pdf=useDoctorAction(signal=>downloadDashboardHistory('pdf',patientId,signal),onDenied);
  return <div className="doctor-analytics-actions">
    <button type="button" className="btn outline" disabled={pdf.busy} onClick={()=>void pdf.run()}>
      {pdf.busy?copy.exportBusy:copy.exportPdf}
    </button>
    {pdf.error != null&&<Problem copy={copy} message={copy.exportError} retry={()=>void pdf.run()}/>}
  </div>;
}

function PatientMeasurements({patientId,onDenied}:{patientId:string; onDenied:()=>void}) {
  const {copy,locale,language}=useDoctorCopy();
  const load=useCallback((signal:AbortSignal)=>getDashboardRecords(patientId,signal),[patientId]);
  const readings=useDoctorRead(load,patientId);
  const [period,setPeriod]=useState<MeasurementPeriod>('all');
  const [biomarker,setBiomarker]=useState('');
  const [source,setSource]=useState('');
  const [sourceRecord,setSourceRecord]=useState<string|null>(null);
  const series=useMemo(()=>groupMeasurements(measurementsFromRecords(readings.result?.records ?? [])),[readings.result]);
  // Prefer the available HbA1c series on first view; never invent a series.
  const active=series.find(item=>item.id===biomarker) ?? series.find(item=>item.biomarker==='hba1c') ?? series[0];
  const sources=[...new Set(active?.points.map(point=>point.institution).filter((item):item is string=>Boolean(item)) ?? [])];
  const institution=sources.includes(source)?source:'';
  const points=filterMeasurements(active?.points ?? [],period).filter(point=>!institution||point.institution===institution);
  const strip=statistics(points);
  const pick=sourceRecord&&points.some(point=>point.recordId===sourceRecord)?sourceRecord:null;
  const restricted=consentDenied(readings.error);
  const exported=useDoctorAction(async signal=>{
    if (!active) return;
    const latest=await getDashboardRecords(patientId,signal);
    const selected=groupMeasurements(measurementsFromRecords(latest.records)).find(item=>item.id===active.id);
    const rows=filterMeasurements(selected?.points ?? [],period).filter(point=>!institution||point.institution===institution);
    if (signal.aborted) return;
    if (!rows.length) throw new Error('The selected observations are no longer available');
    downloadComparison(rows);
  },onDenied);
  useEffect(()=>{if(restricted) onDenied();},[restricted,onDenied]);

  if (restricted) return null;
  if (readings.state==='busy') return <Card title={copy.statistics}><Loading copy={copy}/></Card>;
  if (readings.state==='failed') return <Card title={copy.statistics}>
    <Problem copy={copy} retry={readings.retry} message={copy.recordsIssue}/>
  </Card>;
  if (!active) return <Card title={copy.statistics}>
    <Empty message={copy.noRecords}/>
    {readings.result?.complete===false&&<p className="muted">{copy.partial}</p>}
  </Card>;

  const label=measurementLabel(active.biomarker,language);
  const display=(value:number|null,computed=false)=>value===null?copy.missing:formatMeasurement(value,locale,computed);
  const rows=[
    [copy.n,display(strip.n)], [copy.mean,display(strip.mean,true)], [copy.sd,display(strip.sd,true)],
    [copy.slope,display(strip.slopePerMonth,true)],
    [copy.change,strip.percentChange==null?copy.missing:display(strip.percentChange,true)+'%'],
    [copy.bounds,strip.min==null||strip.max==null?copy.missing:display(strip.min)+' – '+display(strip.max)],
  ];
  return <>
    <Card title={copy.statistics} action={<button type="button" className="btn outline" onClick={readings.retry}>{copy.reload}</button>}>
      <div className="doctor-analytics-filters">
        <Field label={copy.biomarker}>
          <select className="input" value={active.id} onChange={event=>{setBiomarker(event.target.value);setSource('');setSourceRecord(null);}}>
            {series.map(item=><option dir="auto" key={item.id} value={item.id}>{measurementLabel(item.biomarker,language)} ({item.unit})</option>)}
          </select>
        </Field>
        <Field label={copy.period}>
          <select className="input" value={period} onChange={event=>{setPeriod(event.target.value as MeasurementPeriod);setSourceRecord(null);}}>
            {periods.map(([value,key])=><option key={value} value={value}>{copy[key]}</option>)}
          </select>
        </Field>
        <Field label={copy.institution}>
          <select className="input" value={institution} onChange={event=>{setSource(event.target.value);setSourceRecord(null);}}>
            <option value="">{copy.allSources}</option>{sources.map(item=><option key={item} value={item} dir="auto">{item}</option>)}
          </select>
        </Field>
      </div>
      <p><Badge tone="blue"><bdi>{label}{active.unit?' · '+active.unit:''}</bdi></Badge></p>
      <dl className="doctor-analytics-statistics" aria-label={copy.statistics}>
        {rows.map(([name,value])=><div key={name}><dt>{name}</dt><dd><bdi>{value}</bdi></dd></div>)}
      </dl>
      <p className="muted">{copy.sampleNote}</p>
      {readings.result?.complete===false&&<p role="status" className="muted">{copy.partial}</p>}
      {points.length>0&&<>
        <button type="button" className="btn outline" disabled={exported.busy} onClick={()=>void exported.run()}>
          {exported.busy?copy.exportBusy:copy.comparisonExport}
        </button>
        <p className="hint">{copy.comparisonExportHint}</p>
        {exported.error != null&&<Problem copy={copy} message={copy.exportError} retry={()=>void exported.run()}/>}
      </>}
    </Card>
    <Comparison points={points} label={label} unit={active.unit} copy={copy} locale={locale} onSource={setSourceRecord}/>
    {pick&&<Suspense fallback={<p role="status">{copy.loading}</p>}>
      <Detail recordId={pick} patientId={patientId} onClose={()=>setSourceRecord(null)} onForbidden={onDenied}/>
    </Suspense>}
  </>;
}

export function DoctorAnalyticsPage() {
  const {copy,language}=useDoctorCopy();
  const [pid,setPid]=useState('');
  const [denied,setDenied]=useState(false);
  const patients=useDoctorRead(getDashboardRecipients,'doctor-consented-list');
  const selected=patients.result?.patients.some(item=>item.id===pid)?pid:'';
  const refreshPatients=patients.retry;
  const disallow=useCallback(()=>{
    setDenied(true);
    setPid('');
    refreshPatients();
  },[refreshPatients]);
  useEffect(()=>{
    const onRestore=(event:PageTransitionEvent)=>{
      if(event.persisted){setPid('');refreshPatients();}
    };
    window.addEventListener('pageshow',onRestore);
    return ()=>window.removeEventListener('pageshow',onRestore);
  },[refreshPatients]);
  return <div className="doctor-analytics">
    <PageHead title={copy.title} subtitle={copy.subtitle}/>
    <Card>
      {denied&&<Problem copy={copy} message={copy.accessChanged}/>}
      {patients.state==='busy'?<Loading copy={copy}/> : patients.state==='failed'?
        <Problem copy={copy} message={copy.pickerIssue} retry={refreshPatients}/> :
        !patients.result?.patients.length?<Empty message={copy.noPatients}/>:
        <><Field label={copy.patient}>
          <select className="input" value={selected} onChange={event=>{setDenied(false);setPid(event.target.value);}}>
            <option value="">{copy.choose}</option>
            {patients.result.patients.map(patient=><option key={patient.id} value={patient.id} dir="auto">{patient.name}</option>)}
          </select>
        </Field>{patients.result.complete===false&&<p className="hint">{copy.partialPicker}</p>}</>}
    </Card>
    {selected&&<>
      <HistoryExport key={'export:'+selected} patientId={selected} onDenied={disallow}/>
      <PatientMeasurements key={'measurements:'+selected} patientId={selected} onDenied={disallow}/>
      <ClinicalSummary key={'summary:'+selected+':'+language} patientId={selected} onDenied={disallow}/>
    </>}
  </div>;
}
