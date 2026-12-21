import { useState } from 'react';
import { Bars, Trend } from './Charts';
import { localNumber, localizedCode, text, utcLabel, useDashboardCopy } from './copy';
import { dashboardObject, fields, integrationsSource, platformSource, rowsWith } from './data';
import type { Count, IntegrationEvidence, OrgStatus, OrgType, PlatformKpis } from './types';
import { DashboardMeta, DashboardShell, DashboardWidget, Metrics, TextTable } from './widgets';

const field = fields<PlatformKpis>();
const generatedAt = field('generatedAt', value=>typeof value === 'string');
const snapshot = (data:PlatformKpis) => ({ at:generatedAt(data), start:data.window?.from });
const organizations = field('organizations', value=>rowsWith(value.pendingApprovals,'id','name','type'));
const organizationStatus = field('organizations', value=>dashboardObject(value.byTypeAndStatus));
const organizationTrend = field('organizations', value=>rowsWith(value.newByMonth,'month'));
const userActive = field('users', value=>dashboardObject(value.active));
const userRoles = field('users', value=>dashboardObject(value.byRole));
const userTrend = field('users', value=>rowsWith(value.registrationsByMonth,'month'));
const records = field('records', value=>value.uploadsByDay === null || rowsWith(value.uploadsByDay,'day'));
const prescriptions = field('prescriptions');
const pharmacyActivity = field('prescriptions', value=>value.topPharmacies === null || rowsWith(value.topPharmacies,'id','name'));
const ai = field('ai');
const emergency = field('emergency');
const security = field('security');
const api = field('api');
const serviceRows = fields<IntegrationEvidence>()('services', value=>rowsWith(value,'name','state'));
const types:OrgType[] = ['hospital','lab','pharmacy'];
const states:OrgStatus[] = ['active','pending','suspended','removed_soft','unknown'];
const statusColor:Record<OrgStatus,string> = {
  active:'var(--status-ok)', pending:'var(--status-caution)', suspended:'var(--status-danger)',
  removed_soft:'var(--status-neutral)', unknown:'var(--status-info)',
};
const ratioPercent = (value:Count|undefined) => typeof value === 'number' && value >= 0 && value <= 1 ? value*100 : null;

export function PlatformOverviewPage() {
  const {c,lang} = useDashboardCopy();
  const [source] = useState(platformSource);
  const [integration] = useState(integrationsSource);
  const t = (en:string,ar:string) => text(lang,en,ar);
  const orgLink = { to:'/app/admin/organizations', label:t('Open organizations','عرض المؤسسات') };
  const accountsLink = { to:'/app/admin/users', label:t('Open users','عرض المستخدمين') };
  const auditLink = { to:'/app/admin/audit', label:t('Open audit','عرض سجل التدقيق') };
  const bars = (rows:Array<[string,Count|undefined]>) => rows.map(([key,value])=>({key,label:key,values:[value ?? null]}));
  return <DashboardShell compact c={c} title={t('Platform overview','نظرة عامة على المنصة')}
    description={t('Governance, service evidence and activity from measured platform records. The trend selector uses server-returned UTC periods.',
      'الحوكمة وأدلة حالة الخدمات والنشاط من سجلات المنصة المقاسة. يستخدم محدد الرسم فترات UTC التي يعيدها الخادم.')}>
    {controls=><>
      <DashboardMeta source={source} select={snapshot} c={c}/>
      <div className="admin-dash-layout">
        <DashboardWidget source={source} select={organizations} c={c} title={t('Organization approvals','موافقات المؤسسات')}
          link={{to:'/app/admin/organizations?status=pending',label:t('Review pending approvals','مراجعة الموافقات المعلّقة')}}
          evidence="institutions · pharmacies"
          hint={t('Exact pending registry count and the oldest 25 pending entries. Ages are elapsed UTC days since the recorded creation time.',
            'عدد المؤسسات المنتظرة حسب السجل وأقدم ٢٥ إدخالًا. العمر بالأيام المنقضية بتوقيت UTC منذ وقت الإنشاء المسجل.')}>
          {data=><><Metrics c={c} items={[{ label:t('Pending organizations','المؤسسات المعلّقة'), value:data.pendingApprovalCount,
            testId:'metric-platform-organizations' }]}/>
            <details className="admin-dash-secondary"><summary>{t('Oldest pending entries','أقدم الإدخالات المعلّقة')}</summary>
              <TextTable c={c} headers={[c.name,t('Type','النوع'),t('Age · days','العمر · أيام')]} rows={(data.pendingApprovals??[]).map(row=>
                [row.name||c.unknown,localizedCode(row.type,c),localNumber(row.ageDays,c)])}/></details>
          </>}
        </DashboardWidget>
        <DashboardWidget source={source} select={userActive} c={c} title={t('Account sign-in activity','نشاط تسجيل الدخول')}
          testId="widget-platform-activity" link={accountsLink} evidence="users · accessLog.login_success"
          hint={t('Distinct retained accounts with recorded successful sign-ins today, in 7 UTC days, and in 30 UTC days. These windows overlap and must not be added.',
            'حسابات محفوظة مميزة نجحت في تسجيل الدخول اليوم أو خلال ٧ أو ٣٠ يومًا بتوقيت UTC. تتداخل الفترات ولا تُجمع.')}>
          {data=><Bars c={c} names={[t('Accounts','الحسابات')]} rows={bars([
            [t('Today · UTC','اليوم · UTC'),data.active?.daily], [t('Last 7 days','آخر ٧ أيام'),data.active?.weekly],
            [t('Last 30 days','آخر ٣٠ يومًا'),data.active?.monthly],
          ])}/>}
        </DashboardWidget>
        <DashboardWidget source={source} select={organizationStatus} c={c} title={t('Organizations by type and status','المؤسسات حسب النوع والحالة')}
          link={orgLink} evidence="institutions · pharmacies"
          hint={t('Current registry entries grouped by organization type and lifecycle status. Legacy clinics are not counted as hospitals.',
            'إدخالات السجل الحالية حسب نوع المؤسسة وحالتها. لا تُحسب العيادات القديمة ضمن المستشفيات.')}>
          {data=><Bars c={c} stack names={states.map(key=>localizedCode(key,c))} seriesColors={states.map(key=>statusColor[key])} rows={types.map(type=>({
            key:type,label:localizedCode(type,c),values:states.map(status=>data.byTypeAndStatus?.[type]?.[status]??null),
          }))}/>}
        </DashboardWidget>
        <DashboardWidget source={source} select={organizationTrend} c={c} title={t('New organizations by month','المؤسسات الجديدة حسب الشهر')}
          link={orgLink} evidence="institutions.createdAt · pharmacies.createdAt"
          hint={t('Registry entries with valid creation dates by UTC month. Current month is partial.',
            'إدخالات السجل ذات تواريخ إنشاء صالحة لكل شهر بتوقيت UTC. الشهر الحالي غير مكتمل.')}>
          {data=><Trend c={c} controls={controls} names={[t('Organizations','المؤسسات')]} rows={(data.newByMonth??[]).map(row=>({when:row.month,values:[row.count]}))}/>}
        </DashboardWidget>
        <DashboardWidget source={source} select={userTrend} c={c} title={t('Registrations by month','التسجيلات حسب الشهر')}
          link={accountsLink} evidence="users.createdAt"
          hint={t('Retained accounts created in each UTC month. The current month is partial and privacy-protected cells are withheld.',
            'الحسابات المحفوظة التي أُنشئت في كل شهر بتوقيت UTC. الشهر الحالي غير مكتمل وتُخفى الخانات المحمية.')}>
          {data=><Trend c={c} controls={controls} names={[c.registrations]} rows={(data.registrationsByMonth??[]).map(row=>({when:row.month,values:[row.count]}))}/>}
        </DashboardWidget>
        <DashboardWidget source={source} select={userRoles} c={c} title={t('Accounts by role','الحسابات حسب الدور')}
          link={accountsLink} evidence="users.role · status"
          hint={t('Known-role accounts that are not removed or deleted. Counts are not inferred from sign-ins.',
            'الحسابات ذات أدوار معروفة والتي لم تُزل أو تُحذف. لا تُستنتج الأعداد من عمليات الدخول.')}>
          {data=><Bars c={c} names={[t('Accounts','الحسابات')]} rows={bars(Object.entries(data.byRole??{})
            .map(([key,value])=>[localizedCode(key,c),value]))}/>}
        </DashboardWidget>
        <DashboardWidget source={source} select={prescriptions} c={c} title={t('Prescription fulfillment · 30 days','تنفيذ الوصفات · ٣٠ يومًا')}
          evidence="prescriptions · pharmacyAssignments"
          hint={t('Recent confirmed prescriptions, those with a matching current assignment, and those completed. Rates use assigned ÷ confirmed and completed ÷ assigned. Hidden stages are never reconstructed.',
            'الوصفات المؤكدة حديثًا، والمُحالة بتعيين سارٍ مطابق، والمكتملة. النسب هي المحالة ÷ المؤكدة والمكتملة ÷ المحالة. لا تُستنتج المراحل المخفية.')}>
          {data=><><Bars c={c} steps names={[c.prescriptions]} rows={bars([
            [c.issued,data.issued], [t('Assigned','محالة'),data.assigned], [t('Completed','مكتملة'),data.fulfilled],
          ])}/>
            <Metrics c={c} items={[
              {label:t('Assignment rate','نسبة الإحالة'),value:ratioPercent(data.assignmentRate),unit:'%'},
              {label:t('Completion among assigned','اكتمال المحالة'),value:ratioPercent(data.fulfillmentRate),unit:'%'},
            ]}/>
          </>}
        </DashboardWidget>
        <DashboardWidget source={source} select={pharmacyActivity} c={c} title={t('Pharmacy activity · 30 days','نشاط الصيدليات · ٣٠ يومًا')}
          link={{to:'/app/admin/organizations?type=pharmacy',label:t('Open pharmacy registry','عرض سجل الصيدليات')}}
          evidence="pharmacyAssignments · conversations · messages"
          hint={t('Top eligible pharmacies by verified current assignments. Reply time is first patient message to first eligible pharmacy staff reply; it is displayed in minutes from the measured milliseconds.',
            'أبرز الصيدليات المؤهلة حسب التعيينات السارية المتحققة. زمن الرد هو من أول رسالة للمريض إلى أول رد مؤهل، ويُعرض بالدقائق بعد تحويل القيمة المقاسة بالمللي ثانية.')}>
          {data=><><Metrics c={c} items={[{label:t('Mean first reply','متوسط أول رد'),
            value:typeof data.averagePharmacyFirstResponseMs==='number'? data.averagePharmacyFirstResponseMs/60000 : null,unit:c.minutes}]}/>
            <Bars c={c} names={[t('Assignments','التعيينات')]} rows={(data.topPharmacies??[]).map(row=>({
              key:row.id,label:row.name||c.unknown,values:[row.assignments],
            }))}/></>}
        </DashboardWidget>
        <DashboardWidget source={source} select={records} c={c} title={t('Encrypted uploads by day','الملفات المشفّرة المرفوعة حسب اليوم')}
          evidence="uploads.createdAt"
          hint={t('Retained encrypted-original upload metadata by UTC day. Uploads are not published records or OCR successes.',
            'بيانات التعريف للمستندات الأصلية المشفرة المحفوظة حسب اليوم بتوقيت UTC. الرفع ليس نشرًا للسجل أو نجاحًا لاستخراج النص.')}>
          {data=><><Trend c={c} controls={controls} names={[t('Uploads','الملفات المرفوعة')]}
            rows={(data.uploadsByDay??[]).map(row=>({when:row.day,values:[row.count]}))}/>
            <p className="admin-dash-note">{t('OCR success and field corrections are not measured.','لا يُقاس نجاح استخراج النص أو تصحيح الحقول.')}</p></>}
        </DashboardWidget>
        <DashboardWidget source={source} select={ai} c={c} title={t('Audited assistant responses','ردود المساعد الموثّقة')}
          evidence="accessLog · doctor_ai_query · emergency_chat"
          hint={t('Recent audited patient-scoped assistant outcomes, not provider request totals. Follow-up shares use explicit audit flags when measurable; this is not a refusal rate.',
            'نتائج مساعد حديثة موثّقة مرتبطة بمرضى، وليست إجمالي طلبات المزوّد. نسب المتابعة تعتمد على علامات تدقيق صريحة عند توفرها، وليست نسبة رفض.')}>
          {data=><TextTable c={c} headers={[t('Portal','البوابة'),t('Audited responses','الردود الموثّقة'),t('Follow-up flag','علامة المتابعة')]}
            rows={([[t('Doctor','الطبيب'),data.doctor],[t('Public first aid','الإسعافات الأولية العامة'),data.publicEmergency]] as const)
              .map(([label,stats])=>[label,localNumber(stats?.auditedResponses,c),localNumber(ratioPercent(stats?.unansweredRate),c,'%')])}/>}
        </DashboardWidget>
        <DashboardWidget source={source} select={security} c={c} title={t('Observed security events · 30 days','أحداث الأمان المرصودة · ٣٠ يومًا')}
          link={auditLink} evidence="accessLog · authSessions.revokedAt"
          hint={t('Recorded failed sign-ins, 403 responses, dated session revocations and audit events. Actual identity-provider lockout is not measured.',
            'محاولات الدخول الفاشلة، واستجابات ٤٠٣، وإلغاء الجلسات المؤرخ، وأحداث التدقيق المسجلة. لا يُقاس قفل الحساب لدى مزوّد الهوية.')}>
          {data=><Metrics c={c} items={[
            {label:t('Failed sign-ins','محاولات الدخول الفاشلة'),value:data.failedLogins},
            {label:t('Forbidden responses','استجابات الرفض'),value:data.forbidden},
            {label:t('Revoked sessions','الجلسات الملغاة'),value:data.revokedSessions},
            {label:t('Audit events','أحداث التدقيق'),value:data.auditEvents},
          ]}/>}
        </DashboardWidget>
        <DashboardWidget source={source} select={api} c={c} title={t('Audited API results · 30 days','نتائج API الموثّقة · ٣٠ يومًا')}
          link={auditLink} evidence="accessLog.metadata.status"
          hint={t('Observed recorded requests and share of 5xx results among them. No latency percentile or uptime promise.',
            'الطلبات المسجلة المرصودة ونسبة نتائج 5xx من بينها. لا يُقاس مئين زمن الاستجابة ولا تُقدم ضمانات التوافر.')}>
          {data=><Metrics c={c} items={[
            { label:t('Audited requests','الطلبات الموثّقة'),value:data.auditedRequests },
            { label:t('Server error share','نسبة أخطاء الخادم'),value:ratioPercent(data.serverErrorRate),unit:'%' },
          ]}/>}
        </DashboardWidget>
        <DashboardWidget source={source} select={emergency} c={c} title={t('Observed emergency link use','الاستخدام المرصود لروابط الطوارئ')}
          evidence="accessLog · QR/NFC issuance and successful public views"
          hint={t('Recent audited link issuance and successful page views. A page view does not prove a physical NFC tap.',
            'أحداث إصدار الروابط وعرض الصفحات الناجح الموثّقة حديثًا. عرض الصفحة لا يثبت لمس وسم NFC فعليًا.')}>
          {data=><Metrics c={c} items={[
            {label:t('QR links issued','روابط QR الصادرة'),value:data.issuedQr},{label:t('NFC links issued','روابط NFC الصادرة'),value:data.issuedNfc},
            {label:t('QR page views','مشاهدات صفحات QR'),value:data.qrViews},{label:t('NFC page views','مشاهدات صفحات NFC'),value:data.nfcViews},
          ]}/>}
        </DashboardWidget>
        <DashboardWidget source={integration} select={serviceRows} c={c} title={t('Integration configuration','تهيئة التكاملات')}
          testId="widget-platform-integrations" link={{to:'/app/admin/integrations',label:t('Open integrations','عرض التكاملات')}}
          evidence="admin/integration-health · nonlive configuration check"
          hint={t('Configuration evidence only. No services were contacted, and no endpoint is marked working.',
            'دليل تهيئة فقط. لم تُفحص الخدمات عبر الشبكة ولا توصف أي خدمة بأنها تعمل.')}>
          {data=><TextTable c={c} headers={[t('Service','الخدمة'),t('Configuration','التهيئة')]}
            rows={(data??[]).map(row=>[<bdi key={row.name}>{row.name}</bdi>,
              row.state==='Declared'?t('Settings supplied · not tested','الإعدادات متوفرة، ولم تُختبَر'):
              row.state==='Missing'||row.state==='Disabled'?localizedCode(row.state,c):c.Unknown])}/>}
        </DashboardWidget>
      </div>
    </>}
  </DashboardShell>;
}
