import { useTranslation } from 'react-i18next';
import type { StaffRole } from './staff-registration-api';

export const staffRoleKey: Record<StaffRole, string> = { lab_staff: 'labStaff', pharmacy: 'pharmacy', hospital_admin: 'hospitalAdmin' };
const en = {
  requestOnly: 'approval required', systemAdmin: 'System administrator accounts are provisioned separately. Contact your OneMed administrator for access.',
  requestTitle: 'Request staff access', requestLead: 'Enter your work details for an administrator to review. You won’t set a password until your invitation is approved.',
  organization: 'Organization', selectOrganization: 'Select your organization', emptyOrganizations: 'No eligible organizations found.',
  organizationFailed: 'Could not load organizations.', more: 'Load more', submit: 'Send access request',
  submitted: 'Request received', keepReceipt: 'Save this private code now. You’ll need it to check your request later. Don’t share it.',
  receipt: 'Private status code', copyReceipt: 'Copy code', copied: 'Code copied.', copyManually: 'Select and copy the code.',
  check: 'Check request status', checkLead: 'Enter the private code from your access request. The code is case-sensitive.',
  checkNow: 'Check status', invalidReceipt: 'Enter the full private code from your request.',
  noDecision: 'This code was not recognized or has expired.',
  pending: 'Waiting for review', approved: 'Approved', declined: 'Declined', reason: 'Reason for decline',
  pendingLead: 'An administrator hasn’t reviewed this request yet.', approvedLead: 'An administrator will share a one-time invitation through a verified channel. This page does not show the activation link.',
  declinedLead: 'Your request wasn’t approved.', expires: 'Code valid until {{date}}.',
  generalFailed: 'The request could not be confirmed. Check your connection and try again.',
  blocked: 'This request can’t be completed for the selected organization or account. Check the details or contact your administrator.',
  limited: 'Too many attempts. Wait a few minutes and try again.',
  requestsTitle: 'Staff registration requests', requestsLead: 'Review applications or create a one-time invitation for an eligible staff role.',
  openRequests: 'Review staff requests', direct: 'Create staff invitation', noRequests: 'No requests in this view.',
  filter: 'Request status', review: 'Review request', approve: 'Approve and create invitation', decline: 'Decline request',
  declineLead: 'This optional reason will be shown to the applicant. Do not include private details about other people.',
  approveLead: 'Verify the applicant’s identity, organization, and role before you issue an invitation.',
  directLead: 'This gives the applicant a one-time activation link to set their own password. No email is sent.',
  decisionDone: 'Decision saved.', closeRequests: 'Hide requests', createdAt: 'Requested on',
};
const ar: typeof en = {
  requestOnly: 'يتطلب الموافقة', systemAdmin: 'تُنشأ حسابات مديري النظام بطريقة منفصلة. تواصل مع مدير نظام ون ميد لطلب الوصول.',
  requestTitle: 'طلب وصول للكادر', requestLead: 'أدخل بيانات عملك ليراجعها مدير النظام. لن تختار كلمة مرور إلا بعد الموافقة وإصدار دعوتك.',
  organization: 'المؤسسة', selectOrganization: 'اختر مؤسستك', emptyOrganizations: 'لا توجد مؤسسات مؤهلة.',
  organizationFailed: 'تعذر تحميل المؤسسات.', more: 'تحميل المزيد', submit: 'إرسال طلب الوصول',
  submitted: 'تم استلام طلبك', keepReceipt: 'احفظ هذا الرمز الخاص الآن. ستحتاجه لمتابعة طلبك لاحقًا. لا تشاركه.',
  receipt: 'رمز متابعة الطلب الخاص', copyReceipt: 'نسخ الرمز', copied: 'تم نسخ الرمز.', copyManually: 'حدّد الرمز وانسخه.',
  check: 'متابعة حالة الطلب', checkLead: 'أدخل الرمز الخاص بطلب الوصول. يجب إدخال الحروف الكبيرة والصغيرة كما هي.',
  checkNow: 'عرض الحالة', invalidReceipt: 'أدخل الرمز الخاص الكامل من طلبك.',
  noDecision: 'الرمز غير معروف أو منتهي الصلاحية.',
  pending: 'بانتظار المراجعة', approved: 'تمت الموافقة', declined: 'تم الرفض', reason: 'سبب الرفض',
  pendingLead: 'لم يراجع مدير النظام هذا الطلب بعد.', approvedLead: 'سيرسل مدير النظام دعوة للاستخدام مرة واحدة عبر قناة موثوقة. لا يظهر رابط التفعيل هنا.',
  declinedLead: 'لم يُعتمد طلبك.', expires: 'الرمز صالح حتى {{date}}.',
  generalFailed: 'تعذر تأكيد الطلب. تحقق من الاتصال وحاول مجددًا.',
  blocked: 'تعذر إكمال الطلب لهذه المؤسسة أو لهذا الحساب. تحقق من البيانات أو تواصل مع مدير النظام.',
  limited: 'محاولات كثيرة. انتظر بضع دقائق ثم حاول مجددًا.',
  requestsTitle: 'طلبات تسجيل الكادر', requestsLead: 'راجع الطلبات أو أنشئ دعوة للاستخدام مرة واحدة لدور مؤهل.',
  openRequests: 'مراجعة طلبات الكادر', direct: 'إنشاء دعوة للكادر', noRequests: 'لا توجد طلبات في هذه القائمة.',
  filter: 'حالة الطلب', review: 'مراجعة الطلب', approve: 'الموافقة وإنشاء دعوة', decline: 'رفض الطلب',
  declineLead: 'سيظهر هذا السبب الاختياري لمقدّم الطلب. لا تذكر أي بيانات خاصة بأشخاص آخرين.',
  approveLead: 'تحقق من هوية مقدم الطلب ومؤسسته ودوره قبل إصدار الدعوة.',
  directLead: 'يتيح رابط التفعيل للمستخدم تعيين كلمة المرور بنفسه مرة واحدة. لن يُرسل بريد إلكتروني.',
  decisionDone: 'تم حفظ القرار.', closeRequests: 'إخفاء الطلبات', createdAt: 'تاريخ الطلب',
};
export function useStaffCopy() {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage || i18n.language || 'en';
  return { t, language, copy: language.startsWith('ar') ? ar : en };
}
export type StaffCopy = typeof en;
