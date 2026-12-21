import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bars, Trend } from './Charts';
import { localizedCode, text, utcLabel, useDashboardCopy } from './copy';
import { fields, hospitalSource, rowsWith } from './data';
import type { HospitalKpis } from './types';
import { DashboardMeta, DashboardShell, DashboardWidget, Metrics, TextTable } from './widgets';

const field = fields<HospitalKpis>();
const generatedAt = field('generatedAt', value=>typeof value === 'string');
const snapshot = (data:HospitalKpis) => ({ at:generatedAt(data), start:data.windows?.periodStart });
const patients = field('patients');
const doctors = field('doctors');
const workload = field('doctors', value=>rowsWith(value.workload,'doctorId','name'));
const monthlyRecords = field('records', value=>rowsWith(value.byMonth,'month'));
const recordTypes = field('records', value=>rowsWith(value.byType,'type'));
const weeklyRx = field('prescriptions', value=>rowsWith(value.byWeek,'week'));
const rxStatuses = field('prescriptions', value=>rowsWith(value.byStatus,'status'));
const messaging = field('messaging');
const coverage = field('coverage');
const displayedConditions = new Set(['asthma','diabetes','hypertension']);
const mix = field('mix', value=>rowsWith(value.ageBands,'band') && rowsWith(value.sex,'sex') && rowsWith(value.conditions,'condition'));
const attention = field('attention', value=>rowsWith(value.pendingInvitations,'createdAt','expiresAt')
  && rowsWith(value.doctorsWithoutRecentActivity,'doctorId','name'));

export function HospitalOverviewPage() {
  const {c,lang} = useDashboardCopy();
  const [source] = useState(hospitalSource);
  const t = (en:string,ar:string) => text(lang,en,ar);
  const doctorLink = { to:'/app/hospital/doctors', label:t('Open doctors','عرض الأطباء') };
  const rosterLink = { to:'/app/hospital/patients', label:t('Open roster','عرض قائمة المرضى') };
  const issued = t('Confirmed prescriptions','الوصفات المؤكدة');
  const countRows = <D extends {count:number|null}>(rows:D[]|null|undefined, key:(row:D)=>string) =>
    (rows ?? []).map(row=>({ key:key(row), label:localizedCode(key(row),c), values:[row.count] }));
  return <DashboardShell compact c={c} title={t('Hospital overview','نظرة عامة على المستشفى')}
    description={t('Operational and care activity for your hospital. Trend selection changes the displayed server periods, not the underlying cohort.',
      'نشاط التشغيل والرعاية في مستشفاك. يغيّر اختيار النطاق الفترات المعروضة ولا يغيّر مجموعة المرضى.')}>
    {controls=><>
      <DashboardMeta source={source} select={snapshot} c={c}/>
      <div className="admin-dash-layout">
        <DashboardWidget source={source} select={patients} c={c} title={t('Current patient roster','قائمة المرضى الحالية')}
          testId="widget-hospital-roster" link={rosterLink} evidence="hospitalEnrollments · hospitalCareRelationships"
          hint={t('Distinct patients with agreed enrollment or active, hospital-attributed care. New means eligibility began in the last 30 days. Activity means an attributed record, prescription or message in the last 90 days.',
            'مرضى مميزون بتسجيل متفق عليه أو علاقة رعاية نشطة منسوبة للمستشفى. الجدد هم من بدأ استحقاقهم خلال آخر ٣٠ يومًا؛ والنشطون لديهم سجل أو وصفة أو رسالة منسوبة خلال ٩٠ يومًا.')}>
          {data=><Metrics c={c} items={[
            { label:t('Registered patients','المرضى المسجلون'), value:data.registeredTotal, testId:'metric-hospital-roster' },
            { label:t('New · 30 days','جدد · ٣٠ يومًا'), value:data.new },
            { label:t('Active · 90 days','نشطون · ٩٠ يومًا'), value:data.active },
          ]}/>}
        </DashboardWidget>
        <DashboardWidget source={source} select={doctors} c={c} title={t('Doctor staffing','طاقم الأطباء')} link={doctorLink}
          evidence="users · doctors · accountInvites"
          hint={t('Current affiliated doctor accounts and profiles. Pending invitations have not expired or been accepted.',
            'حسابات وملفات الأطباء المنتسبين حاليًا. الدعوات المعلّقة لم تنته صلاحيتها ولم تُقبل بعد.')}>
          {data=><Metrics c={c} items={[
            {label:t('Total doctors','إجمالي الأطباء'),value:data.total},{label:t('Active doctors','الأطباء النشطون'),value:data.active},
            {label:t('Pending invitations','الدعوات المعلّقة'),value:data.pendingInvitations},
          ]}/>}
        </DashboardWidget>
        <DashboardWidget source={source} select={monthlyRecords} c={c} wide testId="widget-hospital-records"
          title={t('Records and visits by month','السجلات والزيارات حسب الشهر')} evidence="records.observedAt"
          hint={t('Counts hospital-attributed published records and visit-type records in each UTC month for the current eligible roster. A visit here is a published visit record, not an appointment.',
            'يحصي السجلات المنشورة المنسوبة للمستشفى وسجلات الزيارات لكل شهر بتوقيت UTC للمرضى المؤهلين حاليًا. الزيارة هنا سجل منشور وليست موعدًا.')}>
          {data=><Trend c={c} controls={controls} names={[c.records,c.visits]} rows={(data.byMonth??[])
            .map(row=>({ when:row.month,values:[row.records,row.visits] }))}/>}
        </DashboardWidget>
        <DashboardWidget source={source} select={weeklyRx} c={c} title={t('Prescriptions issued by week','الوصفات الصادرة حسب الأسبوع')}
          evidence="prescriptions.confirmedAt"
          hint={t('Confirmed hospital prescriptions, grouped by the UTC week starting Monday. Drafts and unattributed prescriptions are excluded.',
            'وصفات المستشفى المؤكدة بحسب الأسبوع الذي يبدأ الاثنين بتوقيت UTC. لا تُحسب المسودات أو الوصفات غير المنسوبة.')}>
          {data=><Trend c={c} controls={controls} names={[issued]} rows={(data.byWeek??[]).map(row=>({ when:row.week,values:[row.count] }))}/>}
        </DashboardWidget>
        <DashboardWidget source={source} select={rxStatuses} c={c} title={t('Prescription status · 30 days','حالات الوصفات · ٣٠ يومًا')}
          evidence="prescriptions.confirmedAt · orderStatus"
          hint={t('Recent confirmed prescriptions grouped by current status. Fulfilled here includes handover and completion; unknown means unsupported or conflicting legacy state.',
            'الوصفات المؤكدة مؤخرًا حسب حالتها الحالية. المنفّذة تشمل المُسلّمة والمكتملة؛ وغير المعروفة تعني حالة قديمة متعارضة أو غير مدعومة.')}>
          {data=><Bars c={c} names={[c.prescriptions]} rows={countRows(data.byStatus,row=>row.status)}/>}
        </DashboardWidget>
        <DashboardWidget source={source} select={recordTypes} c={c} title={t('Records by type · 30 days','السجلات حسب النوع · ٣٠ يومًا')}
          evidence="records.type · observedAt"
          hint={t('Published records grouped by recorded type in the latest 30 elapsed days. Unknown types appear as Other.',
            'السجلات المنشورة حسب النوع الموجود خلال آخر ٣٠ يومًا. الأنواع غير المعروفة تندرج تحت «أخرى».')}>
          {data=><Bars c={c} names={[c.records]} rows={countRows(data.byType,row=>row.type)}/>}
        </DashboardWidget>
        <DashboardWidget source={source} select={workload} c={c} title={t('Doctor workload','عبء العمل لدى الأطباء')}
          evidence="hospitalEnrollments · prescriptions · attributed activity" link={doctorLink}
          hint={t('Current roster assignments and prescriptions issued in 30 days. Latest work day is only shown with at least five distinct patients on that UTC day.',
            'التعيينات الحالية والوصفات الصادرة خلال ٣٠ يومًا. يُعرض آخر يوم نشاط فقط إذا شمل خمسة مرضى مميزين على الأقل في ذلك اليوم بتوقيت UTC.')}>
          {data=><>
            <Bars c={c} names={[c.patients,c.prescriptions]} rows={(data.workload??[]).map(row=>({
              key:row.doctorId,label:row.name||c.unknown,values:[row.patients,row.prescriptions],
            }))}/>
            <details className="admin-dash-secondary"><summary>{t('Latest measured work dates','أحدث تواريخ العمل الموثّقة')}</summary>
              <TextTable c={c} headers={[c.name,t('Last work day · UTC','آخر يوم عمل · UTC')]} rows={(data.workload??[]).map(row=>
                [row.name||c.unknown,utcLabel(row.lastActiveAt,c)])}/>
            </details>
          </>}
        </DashboardWidget>
        <DashboardWidget source={source} select={mix} c={c} title={t('Patient mix','توزيع مجموعة المرضى')} evidence="patients.dateOfBirth · gender · chronicDiseases"
          hint={t('Age at the UTC snapshot, recorded sex and a controlled condition catalogue. No individual values or free text are shown.',
            'العمر عند وقت القياس بتوقيت UTC والنوع المسجل وقائمة حالات محددة. لا تظهر قيم فردية أو نصوص مفتوحة.')}>
          {data=><>
            <Bars c={c} names={[c.patients]} rows={countRows(data.ageBands,row=>row.band)}/>
            <details className="admin-dash-secondary"><summary>{t('Recorded sex and eligible conditions','النوع المسجل والحالات القابلة للعرض')}</summary>
              <Bars c={c} names={[c.patients]} rows={countRows(data.sex,row=>row.sex)}/>
              <Bars c={c} names={[c.patients]} rows={countRows(data.conditions.filter(row=>displayedConditions.has(row.condition)),row=>row.condition)}/>
            </details>
          </>}
        </DashboardWidget>
        <DashboardWidget source={source} select={coverage} c={c} title={t('Consent and emergency adoption','الموافقات وتفعيل بطاقة الطوارئ')}
          evidence="consents · wearableAccess · emergencyQr · nfcTokens"
          hint={t('Shares of the eligible roster with active records consent granted directly to the hospital, or with a current unexpired v3 emergency link. Both the measured group and its remainder must qualify.',
            'نسب المرضى المؤهلين ممن منحوا المستشفى موافقة سجلات سارية مباشرة أو لديهم رابط طوارئ سارٍ من الإصدار الثالث. يجب أن تستوفي المجموعة وبقيتها شرط الخصوصية.')}>
          {data=><Metrics c={c} items={[
            { label:t('Records consent','الموافقة على مشاركة السجلات'), value:data.consent?.percent, unit:'%' },
            { label:t('Active emergency link','رابط طوارئ سارٍ'), value:data.emergency?.percent, unit:'%' },
          ]}/>}
        </DashboardWidget>
        <DashboardWidget source={source} select={messaging} c={c} title={t('Doctor response · 30 days','ردود الأطباء · ٣٠ يومًا')}
          evidence="messages.institutionId · sentAt"
          hint={t('The first patient message starts a sequence; the next doctor reply ends it. Mean time is measured in minutes across eligible hospital-attributed sequences.',
            'تبدأ السلسلة بأول رسالة للمريض وتنتهي بأول رد من الطبيب. المتوسط بالدقائق للسلاسل المؤهلة المنسوبة للمستشفى.')}>
          {data=><Metrics c={c} items={[
            { label:t('Mean first reply','متوسط وقت أول رد'),value:data.meanFirstResponseMinutes,unit:c.minutes },
            { label:t('Unanswered sequences','سلاسل بدون رد'),value:data.unanswered },
          ]}/>}
        </DashboardWidget>
        <DashboardWidget source={source} select={attention} c={c} title={t('Needs attention','يحتاج إلى متابعة')} wide
          evidence="accountInvites · hospital-attributed activity"
          hint={t('Up to ten pending invitations and ten active doctors without recorded work in 30 days. Unanswered sequences are protected aggregates, not a chat inbox.',
            'حتى عشر دعوات معلقة وعشرة أطباء نشطين دون عمل مسجل خلال ٣٠ يومًا. الرسائل دون رد مجاميع محمية وليست صندوق محادثات.')}>
          {data=><div className="admin-dash-attention">
            <div><h3>{t('Pending invitations','الدعوات المعلّقة')}</h3>
              <TextTable c={c} headers={[t('Created · UTC','أُنشئت · UTC'),t('Expires · UTC','تنتهي · UTC')]}
                rows={(data.pendingInvitations??[]).map(row=>[utcLabel(row.createdAt,c),utcLabel(row.expiresAt,c)])}/></div>
            <div><h3>{c.remaining}</h3>
              <TextTable c={c} headers={[c.name]} rows={(data.doctorsWithoutRecentActivity??[]).map(row=>[row.name||c.unknown])}/>
              <Link className="admin-dash-link" to={doctorLink.to}>{doctorLink.label}</Link></div>
            <Metrics c={c} items={[{ label:t('Unanswered sequences','سلاسل بدون رد'),value:data.unansweredMessages }]}/>
          </div>}
        </DashboardWidget>
      </div>
    </>}
  </DashboardShell>;
}
