import { useTranslation } from 'react-i18next';
import type { AccountStatus, AuditRole, SecurityClass } from './api';

const en = {
  usersTitle: 'Platform users', usersDescription: 'Find accounts and manage approved access without opening clinical records.',
  search: 'Search', searchAccounts: 'Search accounts', searchHint: 'Enter a name or email address.',
  allRoles: 'All roles', allStatuses: 'All statuses', role: 'Role', status: 'Status', view: 'View account',
  email: 'Account email', created: 'Account created', lastActive: 'Last sign-in', affiliation: 'Organization assignment',
  organizationAdmin: 'Organization admin', member: 'Organization member', unassigned: 'Not assigned',
  missing: 'Not available', loading: 'Loading…', previous: 'Previous', next: 'Next', cancel: 'Cancel',
  close: 'Close', apply: 'Apply filters', clear: 'Clear filters', retry: 'Retry', done: 'Saved.',
  emptyAccounts: 'No matching accounts on this page.', accountFailure: 'Could not load platform accounts.',
  updateFailure: 'Could not confirm the change. Refresh the account list before trying again.',
  selfProtected: 'You cannot change your own role or status here.',
  lastProtected: 'Deactivation is unavailable unless another active system administrator is confirmed.',
  tenantProtected: 'Use the hospital’s staff workflow for affiliated hospital personnel.',
  deactivate: 'Deactivate account', reactivate: 'Reactivate account', reset: 'Create password reset link',
  assign: 'Assign organization admin', chooseOrganization: 'Choose organization', noOrganizations: 'No eligible organizations on this page.',
  orgFailure: 'Could not load eligible organizations.', assignHelp: 'Give this matching staff account organization administrator access. This does not grant clinical access.',
  deactivateDetail: 'This blocks sign-in and revokes existing sessions. Clinical history and audit records are kept.',
  reactivateDetail: 'This restores eligible account access. Previously revoked sessions stay invalid.',
  resetDetail: 'Create a one-time link to share privately with this account holder. A new link replaces the previous pending one. No email is sent.',
  auditTitle: 'Audit and security', auditDescription: 'Review redacted platform events and export the current filters.',
  log: 'Audit log', security: 'Security events', action: 'Action', allActions: 'All actions',
  eventType: 'Event category', allEvents: 'All categories', time: 'Time (UTC)', http: 'HTTP status', resource: 'Resource',
  firstDate: 'From date (UTC)', lastDate: 'Before date (UTC)', badDates: 'The start date must be before the end date.',
  auditFailure: 'Could not load audit events.', auditEmpty: 'No matching events on this page.',
  export: 'Download CSV', exportNext: 'Download next CSV', exported: 'CSV download started.',
  exportFailed: 'Could not download the CSV. Try again.', exportCategory: 'Choose a security category to export only its events.',
  exportMore: 'More rows are available in another CSV.', auditFilterNote: 'Date boundaries use UTC. The end date is excluded.',
  integrationsTitle: 'Integration status', integrationsDescription: 'View configuration evidence for platform services. No credentials or live probes are exposed.',
  configOnly: 'Configuration only', configDetail: 'No live connection checks were run. These statuses do not establish service availability.',
  checked: 'Configuration read', refresh: 'Refresh configuration', integrationFailure: 'Could not load integration configuration status.',
  integrationEmpty: 'No integration statuses are available.', notChecked: 'Not checked', missingConfig: 'Missing configuration',
  disabledConfig: 'Disabled', working: 'Working', failing: 'Failing',
};
type Copy = Record<keyof typeof en, string>;
const ar: Copy = {
  usersTitle: 'مستخدمو المنصة', usersDescription: 'ابحث عن الحسابات وأدر الوصول المصرّح به دون فتح السجلات السريرية.',
  search: 'بحث', searchAccounts: 'ابحث عن حساب', searchHint: 'أدخل اسماً أو بريداً إلكترونياً.',
  allRoles: 'كل الأدوار', allStatuses: 'كل الحالات', role: 'الدور', status: 'الحالة', view: 'عرض الحساب',
  email: 'بريد الحساب', created: 'تاريخ إنشاء الحساب', lastActive: 'آخر تسجيل دخول', affiliation: 'الجهة المرتبطة',
  organizationAdmin: 'مسؤول الجهة', member: 'عضو في الجهة', unassigned: 'غير مسند',
  missing: 'غير متاح', loading: 'جارٍ التحميل…', previous: 'السابق', next: 'التالي', cancel: 'إلغاء',
  close: 'إغلاق', apply: 'تطبيق الفلاتر', clear: 'مسح الفلاتر', retry: 'إعادة المحاولة', done: 'تم الحفظ.',
  emptyAccounts: 'لا توجد حسابات مطابقة في هذه الصفحة.', accountFailure: 'تعذّر تحميل حسابات المنصة.',
  updateFailure: 'تعذّر تأكيد التغيير. حدّث قائمة الحسابات قبل إعادة المحاولة.',
  selfProtected: 'لا يمكنك تغيير دورك أو حالة حسابك هنا.',
  lastProtected: 'لا يتاح التعطيل إلا بعد التأكد من وجود مسؤول آخر نشط للمنصة.',
  tenantProtected: 'استخدم إجراءات شؤون العاملين بالمستشفى للحسابات الطبية التابعة له.',
  deactivate: 'تعطيل الحساب', reactivate: 'إعادة تفعيل الحساب', reset: 'إنشاء رابط لإعادة ضبط كلمة المرور',
  assign: 'تعيين مسؤول للجهة', chooseOrganization: 'اختر الجهة', noOrganizations: 'لا توجد جهات مؤهلة في هذه الصفحة.',
  orgFailure: 'تعذّر تحميل الجهات المؤهلة.', assignHelp: 'امنح الحساب المطابق صلاحية إدارة الجهة. لا يمنح هذا وصولاً سريرياً.',
  deactivateDetail: 'يمنع تسجيل الدخول ويُنهي الجلسات الحالية. تظل السجلات السريرية وسجلات التدقيق محفوظة.',
  reactivateDetail: 'يعيد الوصول المصرّح به للحساب. تظل الجلسات المنتهية غير صالحة.',
  resetDetail: 'أنشئ رابطاً لمرة واحدة لمشاركته بشكل خاص مع صاحب الحساب. يحل الرابط الجديد محل الرابط المعلّق السابق. لن يُرسل بريد إلكتروني.',
  auditTitle: 'التدقيق والأمان', auditDescription: 'راجع الأحداث المنقّحة للمنصة وصدّر النتائج وفق الفلاتر الحالية.',
  log: 'سجل التدقيق', security: 'أحداث الأمان', action: 'الإجراء', allActions: 'كل الإجراءات',
  eventType: 'فئة الحدث', allEvents: 'كل الفئات', time: 'الوقت (UTC)', http: 'حالة HTTP', resource: 'المورد',
  firstDate: 'من تاريخ (UTC)', lastDate: 'قبل تاريخ (UTC)', badDates: 'يجب أن يسبق تاريخ البداية تاريخ النهاية.',
  auditFailure: 'تعذّر تحميل أحداث التدقيق.', auditEmpty: 'لا توجد أحداث مطابقة في هذه الصفحة.',
  export: 'تنزيل CSV', exportNext: 'تنزيل CSV التالي', exported: 'بدأ تنزيل CSV.',
  exportFailed: 'تعذّر تنزيل CSV. حاول مجدداً.', exportCategory: 'اختر فئة أمنية لتصدير أحداثها فقط.',
  exportMore: 'تتوفر صفوف إضافية في ملف CSV آخر.', auditFilterNote: 'التواريخ حسب UTC، ولا يشمل البحث تاريخ النهاية.',
  integrationsTitle: 'حالة التكاملات', integrationsDescription: 'اطّلع على إعداد خدمات المنصة دون عرض بيانات الاعتماد أو تشغيل اختبارات مباشرة.',
  configOnly: 'الإعدادات فقط', configDetail: 'لم تُختبر الاتصالات المباشرة. لا تثبت هذه الحالات توفر الخدمات.',
  checked: 'وقت قراءة الإعدادات', refresh: 'تحديث الإعدادات', integrationFailure: 'تعذّر تحميل حالة إعداد التكاملات.',
  integrationEmpty: 'لا تتوفر حالات للتكاملات.', notChecked: 'لم يُفحص', missingConfig: 'إعدادات ناقصة',
  disabledConfig: 'معطّل', working: 'يعمل', failing: 'لا يعمل',
};

const roles: Record<AuditRole, [string, string]> = {
  patient:['Patient','مريض'], doctor:['Doctor','طبيب'], lab_staff:['Lab staff','فني معمل'],
  pharmacy:['Pharmacy','صيدلية'], hospital_admin:['Hospital admin','مسؤول مستشفى'],
  admin:['System admin','مسؤول المنصة'], system:['System','النظام'], public:['Public','عام'],
};
const statuses: Record<AccountStatus, [string, string]> = {
  active:['Active','نشط'], inactive:['Inactive','غير نشط'],
  pending_verification:['Pending verification','بانتظار التحقق'], disabled:['Disabled','معطّل'],
};
const categories: Record<SecurityClass, [string, string]> = {
  failed_login:['Failed login','فشل تسجيل الدخول'], restricted:['Restricted request','طلب مقيّد'],
  rate_limited:['Rate limited','تجاوز حد الطلبات'], account_change:['Account change','تعديل الحساب'],
  session_change:['Session change','تغيير الجلسة'], mfa_change:['MFA change','تغيير المصادقة متعددة العوامل'],
};
export function useOpsCopy() {
  const { i18n } = useTranslation();
  const language = i18n.language.startsWith('ar') ? 'ar' : 'en';
  const index = language === 'ar' ? 1 : 0;
  const text = index ? ar : en;
  return {
    text,
    language: language as 'ar' | 'en',
    roleName: (role: AuditRole | null) => roles[role as AuditRole]?.[index] ?? text.missing,
    statusName: (status: AccountStatus) => statuses[status]?.[index] ?? text.missing,
    categoryName: (category: SecurityClass | null) => categories[category as SecurityClass]?.[index] ?? text.missing,
    instant: (value: string | null) => {
      const date = value && new Date(value);
      return date && Number.isFinite(date.getTime())
        ? new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(date)
        : text.missing;
    },
  };
}
