import { useEffect, useRef, useState } from 'react';
import { Badge } from '../../../components/ui';
import { AdminDialog, AdminProblem } from '../shared';
import { readDevicePush, saveDevicePush, type DevicePushPermission } from './api';
import { useOpsRead } from './useOpsRead';
import { useOpsCopy } from './copy';

const copy = {
  en: {
    heading: 'Permission in OneMed', title: 'Device notifications', allowed: 'Allowed in OneMed', blocked: 'Blocked in OneMed',
    scope: 'Allow registered devices to receive a generic OneMed alert. Names, clinical details and message text stay out of the alert. The in-app inbox works either way.',
    allow: 'Allow device notifications', block: 'Block device notifications', refresh: 'Refresh permission',
    unknown: 'Could not read the current permission.', loading: 'Reading permission…',
    allowDetail: 'This permits new device registrations. It does not enroll anyone, send a test message or grant Firebase access. The project administrator must configure the sender separately.',
    blockDetail: 'New registrations and future sends will be blocked. A notification already sent cannot be recalled. If you allow this again, devices must register again.',
    cancel: 'Cancel', confirm: 'Confirm change', saved: 'OneMed permission saved. No provider role was changed.',
    failed: 'Change not confirmed. Check the refreshed permission before trying again.',
  },
  ar: {
    heading: 'الإذن داخل ون ميد', title: 'إشعارات الأجهزة', allowed: 'مسموح داخل ون ميد', blocked: 'محظور داخل ون ميد',
    scope: 'اسمح للأجهزة المسجّلة بتلقّي تنبيه عام من ون ميد. لا يتضمّن التنبيه أسماء أو بيانات طبية أو نصوص رسائل. يظل صندوق الوارد داخل التطبيق متاحًا في الحالتين.',
    allow: 'السماح بإشعارات الأجهزة', block: 'حظر إشعارات الأجهزة', refresh: 'تحديث الإذن',
    unknown: 'تعذّرت قراءة الإذن الحالي.', loading: 'جارٍ قراءة الإذن…',
    allowDetail: 'يتيح هذا تسجيل أجهزة جديدة، لكنه لا يسجّل أي شخص ولا يرسل رسالة تجريبية ولا يمنح صلاحيات في Firebase. على مسؤول المشروع إعداد جهة الإرسال بشكل منفصل.',
    blockDetail: 'سيُمنع تسجيل أجهزة جديدة وإرسال إشعارات لاحقة. لا يمكن استرجاع تنبيه سبق إرساله. إذا سمحت بالإشعارات مجددًا، فعلى الأجهزة التسجيل من جديد.',
    cancel: 'إلغاء', confirm: 'تأكيد التغيير', saved: 'حُفظ الإذن في ون ميد. لم تتغير أي صلاحية لدى مزوّد الخدمة.',
    failed: 'لم يتأكد حفظ التغيير. راجع الإذن المحدّث قبل إعادة المحاولة.',
  },
};

export function IntegrationPermissionPanel() {
  const { language } = useOpsCopy();
  const w = copy[language];
  const state = useOpsRead(readDevicePush);
  const [pending, setPending] = useState<DevicePushPermission | null>(null);
  const [feedback, setFeedback] = useState<'saved' | 'failed' | ''>('');
  const [busy, setBusy] = useState(false);
  const mutation = useRef<AbortController | null>(null);
  useEffect(() => () => mutation.current?.abort(), []);

  const confirm = async () => {
    if (!pending || mutation.current) return;
    const controller = new AbortController();
    mutation.current = controller;
    setBusy(true);
    try {
      await saveDevicePush(!pending.allowed, pending.revision, controller.signal);
      if (!controller.signal.aborted) setFeedback('saved');
    } catch {
      if (!controller.signal.aborted) setFeedback('failed');
    } finally {
      if (!controller.signal.aborted) {
        mutation.current = null;
        setBusy(false);
        setPending(null);
        state.reload();
      }
    }
  };
  const refresh = () => { setFeedback(''); state.reload(); };
  return <section className="admin-panel platform-permission" aria-label={w.heading}>
    <h2>{w.heading}</h2>
    <div className="platform-ops-actions"><h3>{w.title}</h3>
      {state.value && <Badge tone={state.value.allowed ? 'blue' : 'gray'}>{state.value.allowed ? w.allowed : w.blocked}</Badge>}
    </div>
    <p>{w.scope}</p>
    {state.loading && <p role="status" aria-busy="true">{w.loading}</p>}
    {state.failed && <AdminProblem message={w.unknown} onRetry={refresh}/>}
    {feedback && <p role={feedback === 'failed' ? 'alert' : 'status'}>{w[feedback]}</p>}
    {state.value && <div className="platform-ops-actions">
      <button className="btn primary" type="button" onClick={() => { setFeedback(''); setPending(state.value!); }}>
        {state.value.allowed ? w.block : w.allow}
      </button>
      <button className="btn outline" type="button" onClick={refresh}>{w.refresh}</button>
    </div>}
    {pending && <AdminDialog title={pending.allowed ? w.block : w.allow} preventClose={busy}
      onClose={() => setPending(null)} footer={<>
        <button className="btn outline" type="button" onClick={() => setPending(null)} disabled={busy}>{w.cancel}</button>
        <button className="btn primary" type="button" onClick={confirm} disabled={busy} aria-busy={busy}>{w.confirm}</button>
      </>}>
      <p>{pending.allowed ? w.blockDetail : w.allowDetail}</p>
    </AdminDialog>}
  </section>;
}

const steps = [
  {
    en: ['Database access', 'For the OneMed database, give the backend service account the data and transaction permissions it uses (for example, Cloud Datastore User). Keep index deployment separate and client access rules closed.'],
    ar: ['الوصول إلى قاعدة البيانات', 'امنح حساب خدمة الخادم صلاحيات البيانات والمعاملات التي يحتاجها لقاعدة ون ميد، مثل دور Cloud Datastore User. افصل نشر الفهارس وأبقِ وصول تطبيقات العميل المباشر محظورًا.'],
    url: 'https://firebase.google.com/docs/firestore/security/iam',
  }, {
    en: ['Account sign-in', 'Enable Email/Password in Firebase Authentication. The backend needs to read, create, update and delete accounts for its account workflows. Grant these user-management permissions to the runtime identity, not to portal users.'],
    ar: ['تسجيل الدخول إلى الحساب', 'فعّل تسجيل الدخول بالبريد وكلمة المرور في Firebase Authentication. يحتاج الخادم إلى قراءة الحسابات وإنشائها وتعديلها وحذفها لإدارة الحسابات. امنح هذه الصلاحيات لهوية تشغيل الخادم، وليس لمستخدمي البوابة.'],
    url: 'https://firebase.google.com/docs/projects/iam/permissions',
  }, {
    en: ['Phone verification', 'If SMS is needed, enable the Phone provider, review allowed domains and SMS regions, then confirm billing and test numbers in Firebase. This page never sends an SMS or changes MFA.'],
    ar: ['التحقق بالهاتف', 'عند الحاجة إلى رسائل التحقق، فعّل تسجيل الدخول بالهاتف، وراجع النطاقات ومناطق إرسال الرسائل المسموح بها، ثم تحقّق من الفوترة وأرقام الاختبار في Firebase. لا ترسل هذه الصفحة رسائل ولا تغيّر التحقق متعدد العوامل.'],
    url: 'https://firebase.google.com/docs/auth/web/phone-auth',
  }, {
    en: ['Private file storage', 'Select or provision the intended private bucket. For encrypted uploads and reads, grant the backend storage.objects.create and storage.objects.get on that bucket only. Keep public access off; provisioning and billing remain outside OneMed.'],
    ar: ['تخزين الملفات الخاصة', 'اختر حاوية التخزين الخاصة المقصودة أو أنشئها. امنح الخادم storage.objects.create وstorage.objects.get على تلك الحاوية فقط لرفع الملفات المشفرة وقراءتها. لا تفتح الوصول للعامة؛ تُدار التهيئة والفوترة خارج ون ميد.'],
    url: 'https://cloud.google.com/storage/docs/access-control/iam-permissions',
  }, {
    en: ['Push delivery', 'Enable the Firebase Cloud Messaging API in the intended project. The dedicated sender needs cloudmessaging.messages.create. Separately allow device notifications in OneMed and register a device; enabling the app permission alone does not prove delivery.'],
    ar: ['إرسال إشعارات الأجهزة', 'فعّل واجهة Firebase Cloud Messaging في المشروع المقصود. تحتاج هوية الإرسال المخصصة إلى cloudmessaging.messages.create. اسمح بالإشعارات داخل ون ميد بشكل منفصل وسجّل الجهاز؛ الإذن وحده لا يثبت وصول التنبيهات.'],
    url: 'https://firebase.google.com/docs/projects/iam/permissions',
  }, {
    en: ['AI generation and embeddings', 'For direct Gemini calls, keep the credential on the server and restrict it to the Gemini API. In the provider project, verify access to both selected models: one for generation and one for embeddings.'],
    ar: ['توليد النص والتمثيلات المتجهية', 'للاتصال المباشر بـ Gemini، احتفظ ببيانات الاعتماد على الخادم وقيّدها بواجهة Gemini. تحقّق في مشروع المزوّد من إتاحة النموذجين المختارين: أحدهما للتوليد والآخر للتمثيلات المتجهية.'],
    url: 'https://ai.google.dev/gemini-api/docs/api-key',
  }, {
    en: ['Private function calls', 'For cloud AI, have the deployment team configure the functions and their shared secret. IAM-protected second-generation functions also require Cloud Run Invoker on the service and a Google ID token from the caller. The OneMed shared token is not that identity token; do not make the service public to get around this.'],
    ar: ['استدعاء الدوال الخاصة', 'للذكاء الاصطناعي عبر الدوال السحابية، يضبط فريق النشر الدوال وسرّها المشترك. تتطلّب دوال الجيل الثاني المحمية كذلك دور Cloud Run Invoker للخدمة ورمز هوية من Google للجهة المستدعية. سرّ ون ميد المشترك ليس رمز الهوية؛ لا تفتح الخدمة للعامة لتجاوز ذلك.'],
    url: 'https://cloud.google.com/functions/docs/securing/authenticating',
  },
] as const;

export function ProviderPermissionGuide() {
  const { language } = useOpsCopy();
  const ar = language === 'ar';
  const title = ar ? 'قائمة إعداد صلاحيات المزوّد' : 'Provider permission checklist';
  const guide = ar ? 'دليل المزوّد' : 'Provider guide';
  return <section className="admin-panel platform-provider-guide" aria-label={title}>
    <h2>{title}</h2>
    <p>{ar
      ? 'يتولى مسؤول مشروع Firebase أو Google Cloud هذه الخطوات خارج ون ميد. اختر الخدمة التي تستخدمها فقط. لا تلصق مفاتيح أو ملفات حساب الخدمة هنا. لا تمنح حساب التشغيل دور المالك أو المحرر.'
      : 'Your Firebase or Google Cloud project administrator handles these steps outside OneMed. Open only the services you use. Never paste keys or service-account files here or grant the runtime Owner or Editor access.'}</p>
    <div className="platform-ops-actions">
      <a className="btn outline" href="https://console.firebase.google.com/" target="_blank" rel="noopener noreferrer">
        {ar ? 'فتح لوحة Firebase' : 'Open Firebase console'}<span aria-hidden="true"> ↗</span>
      </a>
      <a className="btn outline" href="https://console.cloud.google.com/iam-admin/iam" target="_blank" rel="noopener noreferrer">
        {ar ? 'فتح صلاحيات Google Cloud' : 'Open Google Cloud IAM'}<span aria-hidden="true"> ↗</span>
      </a>
    </div>
    {steps.map(step => <details key={step.en[0]}>
      <summary>{step[language][0]}</summary>
      <p dir="auto">{step[language][1]}</p>
      <a href={step.url} target="_blank" rel="noopener noreferrer" aria-label={guide + ': ' + step[language][0]}>
        {guide}<span aria-hidden="true"> ↗</span>
      </a>
    </details>)}
  </section>;
}
