import { lazy, Suspense, useEffect, useState } from 'react';
import { useAuth } from '../../../auth/AuthContext';
import { PageHead } from '../../../components/ui';
import { filterMeasurements, periodBounds } from '../measurements';
import { usePatientLabels, type PatientLabels } from './copy';
import { patientProfileSource, patientRecordsSource, usePatientRead } from './data';
import { periods, recordsInPeriod, type DashboardPeriod } from './model';
import { RangeOverview } from './RangeOverview';
import { Loading, MeasurementWidget, PartialNotice, SectionRead } from './widgets';
import { BloodPressure } from '../blood-pressure/BloodPressure';
import './patient-loading.css';

const VisitFrequency=lazy(()=>import('./VisitFrequency'));
const PatientExtras=lazy(()=>import('../patient-extra').then(module=>({default:module.PatientExtras})));
const PatientExportActions=lazy(()=>import('../patient-extra').then(module=>({default:module.PatientExportActions})));
const DashboardRecordDetail=lazy(()=>import('../RecordDetail').then(module=>({default:module.DashboardRecordDetail})));

export function PatientAnalyticsPage() {
  const {session}=useAuth();
  const {labels}=usePatientLabels();
  return session?.user.role==='patient' ? <PatientView key={session.user.uid} c={labels}/> : null;
}

function PatientView({c}:{c:PatientLabels}) {
  const [period,setPeriod]=useState<DashboardPeriod>('all');
  const [showRanges,setShowRanges]=useState(false);
  const [selected,setSelected]=useState<string|null>(null);
  const [recordId,setRecordId]=useState<string|null>(null);
  const [now]=useState(()=>Date.now());
  const [source]=useState(patientRecordsSource);
  const [profileSource]=useState(patientProfileSource);
  const profile=usePatientRead(profileSource);
  const firstRead=usePatientRead(source);
  const waitingForRecords=firstRead.status==='loading';
  useEffect(()=>()=>{source.abort();profileSource.abort();},[source,profileSource]);
  const onOpenRecord=(id:string)=>setRecordId(id);
  const {from}=periodBounds(period,now);
  const since=from??undefined;
  return <div className="care-patient-page">
    <PageHead title={c.title} subtitle={c.subtitle}/>
    <div className="care-patient-toolbar">
      <fieldset className="care-patient-period"><legend>{c.period}</legend>
        {periods.map(key=><label key={key}><input type="radio" name="patient-analytics-period" value={key}
          checked={period===key} onChange={()=>setPeriod(key)}/>{c[key]}</label>)}
      </fieldset>
      <label className="care-patient-switch"><input type="checkbox" checked={showRanges}
        onChange={event=>setShowRanges(event.target.checked)}/>{c.toggle}</label>
    </div>
    <details className="care-patient-help"><summary>{c.educational}</summary><p>{c.educationalText}</p>
      <ul>
        <li><a href="https://medlineplus.gov/lab-tests/how-to-understand-your-lab-results/"
          target="_blank" rel="noopener noreferrer">{c.learnLab}</a></li>
        <li><a href="https://www.niddk.nih.gov/health-information/diagnostic-tests/a1c-test"
          target="_blank" rel="noopener noreferrer">{c.learnA1c}</a></li>
      </ul>
    </details>
    {/* All sections share one scoped records request. Do not paint under-sized widget
        titles and push them below the fold as the same response expands each card. */}
    {waitingForRecords && <section className="care-patient-panel care-analytics-start" aria-label={c.title}><Loading c={c}/></section>}
    <div className="care-analytics-content" hidden={waitingForRecords}>
    <div className="care-patient-layout">
      <SectionRead source={source} title={c.range} c={c} testId="patient-range-section">
        {data=>data.complete?<RangeOverview points={filterMeasurements(data.points,period,now)} c={c}/>:<PartialNotice c={c}/>}
      </SectionRead>
      <SectionRead source={source} title={c.pressure} c={c} testId="patient-bp-section">
        {data=><>
          {!data.complete && <PartialNotice c={c}/>}
          <BloodPressure records={recordsInPeriod(data.records,since,now)}
            adult={profile.data?.adult===true} {...{showRanges,onOpenRecord}}/>
          {profile.status==='error' && <div className="care-patient-alert" role="alert">{c.ageError}
            <button type="button" className="btn outline" onClick={profile.retry}>{c.retry}</button>
          </div>}
        </>}
      </SectionRead>
      <SectionRead source={source} title={c.trends} c={c} testId="patient-lab-section">
        {data=><MeasurementWidget points={filterMeasurements(data.points,period,now)} complete={data.complete}
          onChange={setSelected} {...{selected,c,showRanges,onOpenRecord}}/>}
      </SectionRead>
      <SectionRead source={source} title={c.comparison} c={c} testId="patient-comparison-section">
        {data=><MeasurementWidget points={filterMeasurements(data.points,period,now)} complete={data.complete}
          onChange={setSelected} comparison {...{selected,c,showRanges,onOpenRecord}}/>}
      </SectionRead>
      <SectionRead source={source} title={c.visits} c={c} wide testId="patient-visit-frequency-section">
        {data=>data.complete?<Suspense fallback={<Loading c={c}/>}>
          <VisitFrequency records={recordsInPeriod(data.records,since,now)} c={c}/>
        </Suspense>:<PartialNotice c={c}/>}
      </SectionRead>
    </div>
    <Suspense fallback={<Loading c={c}/>}><PatientExtras from={since} recordsSource={source} {...{now,onOpenRecord,profileSource}}/></Suspense>
    <Suspense fallback={<Loading c={c}/>}><PatientExportActions/></Suspense>
    </div>
    {recordId && <Suspense fallback={<Loading c={c}/>}><DashboardRecordDetail
      key={recordId} recordId={recordId} onClose={()=>setRecordId(null)}/></Suspense>}
  </div>;
}
