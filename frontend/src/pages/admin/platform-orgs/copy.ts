import { useTranslation } from 'react-i18next';
import type { Flag, Limit, OrganizationStatus, OrganizationType } from './api';
import type { Transition } from './model';

type Text = {
  title: string; subtitle: string; typeGroup: string; viewGroup: string; kinds: Record<OrganizationType, string>; status: Record<OrganizationStatus, string>;
  action: Record<Transition, string>; pendingTitle: string; pendingHelp: string; list: string; listHelp: string;
  searchLabel: string; searchButton: string; clearSearch: string; readyForReview: string; allStatuses: string; statusFilter: string; noPending: string; noOrganizations: string; loading: string;
  loadError: string; loadingMore: string; more: string; retry: string; cancel: string; refresh: string;
  create: string; edit: string; permissions: string; save: string; savePermissions: string; saved: string;
  managed: string; choose: string; adminSearch: string; find: string; noCandidates: string; selected: string;
  candidateHint: string; createHelp: string; editHelp: string; permissionHelp: string; nothingChanged: string;
  name: string; city: string; address: string; license: string; email: string; phone: string; hours: string;
  latitude: string; longitude: string; coordinatesHint: string; required: string; coordinates: string;
  created: string; unknownDate: string; error: string; conflict: string; started: string; effectsPending: string;
  flags: Record<Flag, [string, string]>; limits: Record<Limit, string>; limitsHint: string; invalidLimits: string;
  impact: Record<Transition, string>; pharmacySuspension: string; blocked: Record<OrganizationType, string>;
};

const en: Text = {
  typeGroup: 'Organization type', viewGroup: 'Organization view',
  searchLabel: 'Search by name, city or address', searchButton: 'Search organizations', clearSearch: 'Clear search',
  readyForReview: 'Ready for approval review.',
  title: 'Organizations', subtitle: 'Manage which hospitals, labs and pharmacies can operate in OneMed.',
  kinds: { hospital: 'Hospitals', lab: 'Labs', pharmacy: 'Pharmacies' },
  status: { pending: 'Pending', active: 'Active', suspended: 'Suspended', removed_soft: 'Removed' },
  action: { approve: 'Approve', reject: 'Reject', suspend: 'Suspend', reactivate: 'Reactivate', remove: 'Remove', retryEffects: 'Retry background updates' },
  pendingTitle: 'Pending approvals', pendingHelp: 'Review new organizations before they can operate.',
  list: 'Organization directory', listHelp: 'Review each organization’s profile, permissions and current status.',
  allStatuses: 'All statuses', statusFilter: 'Status filter', noPending: 'No organizations are waiting for approval.',
  noOrganizations: 'No organizations match this view.', loading: 'Loading organizations…', loadError: 'Could not load this list.',
  loadingMore: 'Loading more…', more: 'Load more', retry: 'Retry', cancel: 'Cancel', refresh: 'Reload current status',
  create: 'Create organization', edit: 'Edit', permissions: 'Permissions', save: 'Save profile', savePermissions: 'Save permissions',
  saved: 'Saved.', managed: 'First organization admin', choose: 'Choose an eligible account', adminSearch: 'Find an account by name or email',
  find: 'Find accounts', noCandidates: 'No eligible accounts on this page. Search again or load more if available.',
  selected: 'Selected', candidateHint: 'Choose an active account with the required role and no existing organization. Only eligible accounts appear here.',
  createHelp: 'The organization starts pending. The first admin cannot operate it until approval.',
  editHelp: 'These are business details, not individual staff or patient information.',
  permissionHelp: 'These settings apply only inside this organization. Changes are recorded in the audit log.',
  nothingChanged: 'No changes to save.', name: 'Organization name', city: 'City', address: 'Business address',
  license: 'License number', email: 'Business email', phone: 'Business phone', hours: 'Operating hours',
  latitude: 'Business latitude', longitude: 'Business longitude', coordinatesHint: 'Optional. These are the pharmacy’s business coordinates, not an individual’s location. Clear both fields to remove the map pin.',
  required: 'Name, city and address are required.', coordinates: 'Enter a valid latitude and longitude together.',
  created: 'Created', unknownDate: 'Date unavailable', error: 'Could not save the change.',
  conflict: 'The organization or account state may have changed. Review the message and reload before trying again.',
  started: 'Change saved.', effectsPending: 'Some session or notification updates are incomplete. Access rules already reflect the saved status.',
  flags: {
    manageStaff: ['Manage staff', 'Allows authorized organization managers to manage eligible staff in their own organization.'],
    inviteDoctors: ['Invite doctors', 'Allows authorized hospital admins to invite doctors. It does not verify a license or grant chart access.'],
    manageDepartments: ['Manage departments', 'Allows authorized hospital admins to create, edit and remove empty departments.'],
  },
  limits: { maxStaff: 'Maximum staff', maxDoctors: 'Maximum doctors', maxDepartments: 'Maximum departments' },
  limitsHint: 'Enter a whole number from 1 to 100,000. Leave blank for no configured limit.', invalidLimits: 'Enter a whole number from 1 to 100,000, or leave blank.',
  impact: {
    approve: 'Eligible staff can access the organization once it is active. Optional permissions will not be enabled automatically.',
    reject: 'Rejecting permanently removes this pending organization from operation. Its saved record and audit history are retained.',
    suspend: 'Staff access and current sessions stop. Existing records and audit history are retained, and patients keep access to their own information.',
    reactivate: 'Eligible staff can sign in again. Old sessions are not restored, and existing orders or care assignments are not moved.',
    remove: 'This is permanent soft removal, not data deletion. Staff cannot access the organization; its records and audit history are retained.',
    retryEffects: 'Retry only the outstanding session and notice updates. The organization will keep its current access status.',
  },
  pharmacySuspension: 'The pharmacy disappears from patient selection. Patients with active orders are notified in OneMed and can change pharmacy before handover.',
  blocked: { hospital: 'Removal is blocked while eligible patients are still on the roster.',
    lab: 'Removal is blocked while laboratory work is awaiting review.',
    pharmacy: 'Removal is blocked while there are active orders.' },
};

const ar: Text = {
  typeGroup: 'نوع المؤسسة', viewGroup: 'عرض المؤسسات',
  searchLabel: 'ابحث بالاسم أو المدينة أو العنوان', searchButton: 'بحث عن المنشآت', clearSearch: 'مسح البحث',
  readyForReview: 'المنشأة جاهزة لمراجعة طلب الموافقة.',
  title: 'المؤسسات', subtitle: 'إدارة المستشفيات والمختبرات والصيدليات التي تعمل على ون ميد.',
  kinds: { hospital: 'المستشفيات', lab: 'المختبرات', pharmacy: 'الصيدليات' },
  status: { pending: 'قيد المراجعة', active: 'نشطة', suspended: 'موقوفة', removed_soft: 'مستبعدة' },
  action: { approve: 'موافقة', reject: 'رفض', suspend: 'إيقاف', reactivate: 'إعادة التفعيل', remove: 'استبعاد', retryEffects: 'إعادة محاولة التحديثات' },
  pendingTitle: 'طلبات الموافقة', pendingHelp: 'راجع المؤسسات الجديدة قبل السماح لها بالعمل.',
  list: 'دليل المؤسسات', listHelp: 'راجع بيانات كل مؤسسة وصلاحياتها وحالتها الحالية.',
  allStatuses: 'كل الحالات', statusFilter: 'تصفية حسب الحالة', noPending: 'لا توجد مؤسسات تنتظر الموافقة.',
  noOrganizations: 'لا توجد مؤسسات مطابقة.', loading: 'جار تحميل المؤسسات…', loadError: 'تعذّر تحميل هذه القائمة.',
  loadingMore: 'جار تحميل المزيد…', more: 'تحميل المزيد', retry: 'إعادة المحاولة', cancel: 'إلغاء', refresh: 'تحديث الحالة الحالية',
  create: 'إنشاء مؤسسة', edit: 'تعديل', permissions: 'الصلاحيات', save: 'حفظ البيانات', savePermissions: 'حفظ الصلاحيات',
  saved: 'تم الحفظ.', managed: 'المسؤول الأول للمؤسسة', choose: 'اختر حسابًا مؤهلًا', adminSearch: 'البحث عن حساب بالاسم أو البريد',
  find: 'البحث عن الحسابات', noCandidates: 'لا توجد حسابات مؤهلة في هذه الصفحة. ابحث مجددًا أو حمّل المزيد إن توفر.',
  selected: 'المحدد', candidateHint: 'اختر حسابًا نشطًا بالدور المطلوب وغير مرتبط بمؤسسة أخرى. تظهر الحسابات المؤهلة فقط.',
  createHelp: 'تبدأ المؤسسة قيد المراجعة. لا يمكن للمسؤول الأول تشغيلها قبل الموافقة.',
  editHelp: 'هذه بيانات المؤسسة وليست بيانات موظف أو مريض.',
  permissionHelp: 'تسري هذه الإعدادات داخل هذه المؤسسة فقط. تُحفظ التغييرات في سجل التدقيق.',
  nothingChanged: 'لا توجد تغييرات للحفظ.', name: 'اسم المؤسسة', city: 'المدينة', address: 'عنوان المؤسسة',
  license: 'رقم الترخيص', email: 'البريد الإلكتروني للمؤسسة', phone: 'هاتف المؤسسة', hours: 'ساعات العمل',
  latitude: 'دائرة عرض الصيدلية', longitude: 'خط طول الصيدلية', coordinatesHint: 'اختياري. هذه إحداثيات الصيدلية وليست موقع أي شخص. احذف الإحداثيين لإزالة الموقع من الخريطة.',
  required: 'الاسم والمدينة والعنوان مطلوبة.', coordinates: 'أدخل دائرة عرض وخط طول صالحين معًا.',
  created: 'تاريخ الإنشاء', unknownDate: 'التاريخ غير متوفر', error: 'تعذّر حفظ التغيير.',
  conflict: 'ربما تغيرت حالة المؤسسة أو الحساب. راجع الرسالة وحدّث الحالة قبل إعادة المحاولة.',
  started: 'تم حفظ التغيير.', effectsPending: 'لم تكتمل بعض تحديثات الجلسات أو الإشعارات. تطبق قواعد الوصول الحالة المحفوظة بالفعل.',
  flags: {
    manageStaff: ['إدارة الموظفين', 'يسمح للمسؤولين المخولين بإدارة الموظفين المؤهلين داخل مؤسستهم.'],
    inviteDoctors: ['دعوة الأطباء', 'يسمح لمسؤولي المستشفى المخولين بدعوة أطباء. لا يتحقق من الترخيص ولا يمنح حق الوصول إلى السجل الطبي.'],
    manageDepartments: ['إدارة الأقسام', 'يسمح لمسؤولي المستشفى المخولين بإنشاء الأقسام وتعديلها وإزالة الأقسام الخالية.'],
  },
  limits: { maxStaff: 'الحد الأقصى للموظفين', maxDoctors: 'الحد الأقصى للأطباء', maxDepartments: 'الحد الأقصى للأقسام' },
  limitsHint: 'أدخل عددًا صحيحًا من ١ إلى ١٠٠٬٠٠٠. اترك الحقل فارغًا إذا لم تحدد حدًا.', invalidLimits: 'أدخل عددًا صحيحًا من ١ إلى ١٠٠٬٠٠٠ أو اترك الحقل فارغًا.',
  impact: {
    approve: 'يستطيع الموظفون المؤهلون الوصول بعد التفعيل. لن تُفعّل الصلاحيات الاختيارية تلقائيًا.',
    reject: 'يستبعد الرفض هذه المؤسسة قيد المراجعة من العمل نهائيًا. تُحفظ بياناتها وسجل التدقيق.',
    suspend: 'يتوقف وصول الموظفين وتنتهي جلساتهم الحالية. تُحفظ السجلات وسجل التدقيق ويظل المرضى قادرين على رؤية بياناتهم.',
    reactivate: 'يمكن للموظفين المؤهلين تسجيل الدخول مجددًا. لا تُعاد الجلسات القديمة ولا تتغير تعيينات الرعاية والطلبات.',
    remove: 'هذا استبعاد دائم وليس حذفًا للبيانات. يتوقف وصول الموظفين وتُحفظ السجلات وسجل التدقيق.',
    retryEffects: 'تعاد فقط محاولة تحديث الجلسات والإشعارات غير المكتملة، وتبقى حالة الوصول كما هي.',
  },
  pharmacySuspension: 'لن تظهر الصيدلية ضمن خيارات المرضى. يُشعر أصحاب الطلبات النشطة داخل ون ميد ويمكنهم التبديل قبل التسليم.',
  blocked: { hospital: 'يتوقف الاستبعاد ما دام هناك مرضى مؤهلون في قائمة المستشفى.',
    lab: 'يتوقف الاستبعاد ما دام هناك عمل مختبري ينتظر المراجعة.',
    pharmacy: 'يتوقف الاستبعاد ما دامت هناك طلبات نشطة.' },
};

export function useOrgCopy() {
  const { i18n } = useTranslation();
  const language = i18n.language?.startsWith('ar') ? 'ar' : 'en';
  return { copy: language === 'ar' ? ar : en, language };
}
