import { useTranslation } from 'react-i18next';
const en = {
  identity: 'Account holder', identityHint: 'Use the staff member’s own name here, not the facility name. Each person signs in with a separate account.',
  facility: 'Workplace', existing: 'I work at a listed facility', newFacility: 'My facility is not listed',
  existingHint: 'Choose the workplace or branch you represent. This requests access; it does not grant it.',
  newHint: 'Enter the registered facility details separately. An administrator must verify the facility and your authority before it can operate.',
  enName: 'Facility name in English', arName: 'Facility name in Arabic', city: 'Facility city', address: 'Branch address', license: 'Facility license number', hours: 'Branch opening hours (optional)',
  hoursHint: 'Examples: 24/7 or 09:00 - 20:00.', title: 'Job title or responsibility (optional)',
  labTitle: 'For example, laboratory supervisor or sample reception.', pharmacyTitle: 'For example, duty pharmacist or fulfillment coordinator.', hospitalTitle: 'For example, hospital operations or admissions administrator.',
  reviewTitle: 'Job title or responsibility', missing: 'Enter all required facility details.', roleOnly: 'Organization authority is assigned by an administrator, never by a job title.',
  trOptional: 'Set a temporary activation password (optional)', trAdmin: 'Temporary activation password', trHint: '12–100 characters. Give this to the verified recipient privately, separately from the one-time link. They must set a different personal password to activate the account within 24 hours.',
  trUser: 'Temporary password from your administrator (if provided)', trUserHint: 'Only required if your administrator issued one. Do not use it as your new password.',
  trBad: 'Check the temporary password and choose a different personal password.', trMissing: 'Enter the temporary password from your administrator.',
  match: 'Match a verified existing facility', create: 'Create as a pending facility', resolve: 'Verify the submitted facility details, then choose how to process this request.',
  pending: 'A newly created facility stays pending. After its first contact accepts the invitation, approve the facility separately in Organizations.',
  adminExisting: 'Use an existing facility', adminNew: 'Register an unlisted facility', pendingStatus: 'Pending',
  reissue: 'To replace a lost first-contact invitation, select the pending facility and enter the same verified contact email.',
  waiting: 'Waiting for the first contact to accept their invitation. Facility approval is not yet available.',
  same: 'Choose an existing organization or the new pending facility option.', clinic:'Practice or clinic name (optional)', clinician:'Professional contact for sign-in and practice information. Personal next-of-kin details are not required.',
};
const ar: typeof en = {
  identity: 'صاحب الحساب', identityHint: 'اكتب اسم الشخص الذي سيستخدم الحساب، وليس اسم المنشأة. لكل شخص حساب مستقل.',
  facility: 'جهة العمل', existing: 'أعمل في منشأة مُدرجة', newFacility: 'منشأتي غير مُدرجة',
  existingHint: 'اختر المنشأة أو الفرع الذي تمثله. اختيارك طلب للانضمام وليس تصريحًا بالدخول.',
  newHint: 'أدخل بيانات المنشأة المسجلة بشكل مستقل. يجب على المسؤول التحقق من المنشأة ومن صفتك قبل تفعيلها.',
  enName: 'اسم المنشأة بالإنجليزية', arName: 'اسم المنشأة بالعربية', city: 'مدينة المنشأة', address: 'عنوان الفرع', license: 'رقم ترخيص المنشأة', hours: 'ساعات عمل الفرع (اختياري)',
  hoursHint: 'مثال: 24/7 أو 09:00 - 20:00.', title: 'المسمى الوظيفي أو المسؤولية (اختياري)',
  labTitle:'مثال: مشرف المعمل أو مسؤول استقبال العينات.', pharmacyTitle:'مثال: صيدلي المناوبة أو منسق الصرف.', hospitalTitle:'مثال: مدير التشغيل أو مسؤول القبول بالمستشفى.',
  reviewTitle:'المسمى الوظيفي أو المسؤولية', missing:'أكمل بيانات المنشأة المطلوبة.', roleOnly:'يمنح المسؤول الصلاحيات؛ المسمى الوظيفي وحده لا يمنحها.',
  trOptional:'تعيين كلمة مرور مؤقتة للتفعيل (اختياري)', trAdmin:'كلمة مرور التفعيل المؤقتة', trHint:'من 12 إلى 100 محرف. أعطها للمستلم بعد التحقق منه عبر وسيلة منفصلة عن رابط الدعوة. عليه اختيار كلمة مرور شخصية مختلفة وتفعيل الحساب خلال 24 ساعة.',
  trUser:'كلمة المرور المؤقتة من المسؤول (إن وُجدت)', trUserHint:'تُطلب فقط إذا أعطاك المسؤول كلمة مرور مؤقتة. لا تستخدمها ككلمة مرورك الجديدة.',
  trBad:'تحقق من كلمة المرور المؤقتة واختر كلمة مرور شخصية مختلفة.', trMissing:'أدخل كلمة المرور المؤقتة التي أعطاها لك المسؤول.',
  match:'الربط بمنشأة مُدرجة بعد التحقق', create:'إنشاء منشأة بانتظار الموافقة', resolve:'تحقق من بيانات المنشأة المقدمة، ثم اختر طريقة معالجة الطلب.',
  pending:'تبقى المنشأة الجديدة معلّقة. بعد قبول المسؤول الأول للدعوة، يجب اعتماد المنشأة بشكل مستقل من صفحة المنشآت.',
  adminExisting:'استخدام منشأة موجودة', adminNew:'تسجيل منشأة غير مدرجة', pendingStatus:'قيد الاعتماد',
  reissue:'لإعادة إصدار دعوة المسؤول الأول، اختر المنشأة قيد الاعتماد وأدخل البريد الإلكتروني نفسه بعد التحقق منه.',
  waiting:'في انتظار قبول المسؤول الأول للدعوة. لا يمكن اعتماد المنشأة بعد.',
  same:'اختر منشأة مُدرجة أو أنشئ منشأة بانتظار الموافقة.', clinic:'اسم العيادة أو جهة الممارسة (اختياري)', clinician:'بيانات تواصل مهنية للحساب والعيادة. لا تُطلب بيانات أحد أفراد العائلة.',
};
export function useFacilityCopy() {
  const { i18n } = useTranslation();
  return (i18n.resolvedLanguage || i18n.language || 'en').startsWith('ar') ? ar : en;
}
