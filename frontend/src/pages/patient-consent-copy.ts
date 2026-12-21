import type { ConsentScope, GranteeKind } from '../api/patient-consent-model';

const en = {
  newTitle:'Share access', newIntro:'Choose who can access your information, what they can access and when access ends.',
  open:'New consent', close:'Close new consent', history:'Your consents', more:'Show more consents', empty:'You haven’t granted access yet.',
  type:'Recipient type', typePlaceholder:'Choose a recipient type', nameSearch:'Search by name', searchHint:'Enter 2 to 80 characters, then choose a recipient from the results.',
  search:'Find recipient', searching:'Searching for recipients…', searchError:'Could not search the directory. Try again.', noMatches:'No eligible recipients found. Try a different name.',
  choose:'Choose a recipient', ambiguous:'These details match more than one recipient. Choose another identifiable result or ask the clinician for a scoped request.',
  serverOnly:'Sign in to the OneMed server to search for recipients and give new consent.',
  scope:'Information to share', scopeHint:'Nothing is selected in advance. Choose at least one permission.',
  purpose:'Purpose of access', purposeHint:'Describe why you’re sharing access, without adding medical details.',
  expiry:'When access ends', expiryHint:'Enter a future date and time in your device’s local time zone.',
  expiredDraft:'The end time must be in the future. Choose a new time and review again.',
  review:'Review consent', confirm:'Give consent', newReview:'Review new consent', confirmIntro:'Check the recipient, permissions and end time before you give access.',
  granted:'Consent granted.', recipient:'Recipient', permissions:'Permissions',
  doctorNotice:'This grant is for this doctor only. Medical records and prescriptions are separate permissions.',
  hospitalNotice:'Only active, verified doctors currently assigned to your care at this hospital can use this grant to view your published medical records. It does not give administrators or other staff access, or authorize prescribing or messaging.',
  laboratoryNotice:'Only staff at this laboratory can use this grant to work with results from their own laboratory. They do not get access to your full medical record.',
  legacyInstitution:'This is an earlier institution grant. Do not assume it gives staff access to your whole record. To set up access with current limits, use New consent.',
  prescriptionHint:'Includes viewing prescriptions and issuing prescriptions for you.', emergencyNote:'This does not change what your public Emergency ID shows.',
  unavailable:'Could not load your consents.', updateFailed:'The consent change could not be confirmed. Check the refreshed list before trying again.',
  renewed:'Consent granted until the original expiry.', revoked:'Consent revoked.',
  revoke:'Revoke consent', grant:'Grant consent again',
  revokeNotice:'Revoke only this grant? Other grants for the same recipient still apply.',
  grantNotice:'Grant the same recipient these permissions for the same purpose until the original expiry?',
  noAction:'No action available', noExpiry:'No expiry recorded', request:'You can also review a new scoped request from your clinician.',
  scopes:{ demographics:'Demographics', records:'Medical records', prescriptions:'Prescriptions', emergency:'Emergency information' },
  kinds:{ doctor:'Doctor', hospital:'Hospital', laboratory:'Laboratory' },
};
const ar: typeof en = {
  newTitle:'مشاركة البيانات', newIntro:'اختر من يمكنه الوصول إلى بياناتك، وحدد ما يمكنه الاطلاع عليه وموعد انتهاء الوصول.',
  open:'موافقة جديدة', close:'إغلاق نموذج الموافقة', history:'موافقاتي', more:'عرض المزيد من الموافقات', empty:'لم تمنح أي جهة حق الوصول بعد.',
  type:'نوع المستلِم', typePlaceholder:'اختر نوع المستلِم', nameSearch:'البحث بالاسم', searchHint:'أدخل اسمًا من حرفين إلى ٨٠ حرفًا، ثم اختر المستلِم من النتائج.',
  search:'البحث عن مستلِم', searching:'جارٍ البحث عن المستلِمين…', searchError:'تعذّر البحث في الدليل. حاول مجددًا.', noMatches:'لم نجد مستلِمًا مؤهلًا بهذا الاسم. جرّب اسمًا آخر.',
  choose:'اختر المستلِم', ambiguous:'تتطابق هذه التفاصيل مع أكثر من مستلِم. اختر نتيجة يمكن تمييزها أو اطلب من الطبيب إرسال طلب وصول محدد.',
  serverOnly:'سجّل الدخول إلى خادم ون ميد للبحث عن مستلِم ومنحه موافقة جديدة.',
  scope:'البيانات التي تريد مشاركتها', scopeHint:'لا توجد صلاحيات محددة مسبقًا. اختر صلاحية واحدة على الأقل.',
  purpose:'الغرض من الوصول', purposeHint:'اكتب سبب مشاركة بياناتك دون إضافة تفاصيل طبية.',
  expiry:'موعد انتهاء الوصول', expiryHint:'أدخل تاريخًا ووقتًا في المستقبل بالتوقيت المحلي لجهازك.',
  expiredDraft:'يجب أن يكون موعد انتهاء الوصول في المستقبل. اختر موعدًا جديدًا ثم راجع الموافقة.',
  review:'مراجعة الموافقة', confirm:'منح الموافقة', newReview:'مراجعة الموافقة الجديدة', confirmIntro:'تحقّق من المستلِم والصلاحيات وموعد انتهاء الوصول قبل منح الموافقة.',
  granted:'تم منح الموافقة.', recipient:'المستلِم', permissions:'الصلاحيات',
  doctorNotice:'هذه الموافقة مخصّصة لهذا الطبيب وحده. الوصول إلى السجلات الطبية والوصول إلى الوصفات الطبية صلاحيتان منفصلتان.',
  hospitalNotice:'تتيح هذه الموافقة الاطلاع على سجلاتك الطبية المنشورة فقط للأطباء الموثّقين ذوي الحسابات النشطة والمكلّفين حاليًا برعايتك في هذا المستشفى. ولا تمنح الإداريين أو غيرهم من العاملين حق الوصول، ولا تسمح بإصدار الوصفات أو المراسلة.',
  laboratoryNotice:'هذه الموافقة مخصّصة للعاملين في هذا المختبر فقط، وتتيح لهم التعامل مع النتائج الصادرة عن مختبرهم وحده. ولا تتيح لهم الاطلاع على سجلك الطبي الكامل.',
  legacyInstitution:'هذه موافقة سابقة لمؤسسة، ولا تعني بالضرورة أن موظفيها يستطيعون الاطلاع على سجلك الكامل. لتحديد الوصول وفق القيود الحالية، اختر «موافقة جديدة».',
  prescriptionHint:'يشمل ذلك الاطلاع على وصفاتك الطبية وإصدار وصفات لك.', emergencyNote:'لا يغيّر ذلك ما يظهر في بطاقة الطوارئ العامة.',
  unavailable:'تعذّر تحميل موافقاتك.', updateFailed:'تعذّر تأكيد التغيير. تحقّق من قائمة الموافقات المحدّثة قبل المحاولة مجددًا.',
  renewed:'مُنحت الموافقة حتى موعد الانتهاء الأصلي.', revoked:'أُلغيت الموافقة.',
  revoke:'إلغاء الموافقة', grant:'إعادة منح الموافقة',
  revokeNotice:'هل تريد إلغاء هذه الموافقة وحدها؟ تظل الموافقات الأخرى للمستلِم نفسه سارية.',
  grantNotice:'هل تريد منح المستلِم نفسه الصلاحيات نفسها للغرض نفسه حتى موعد الانتهاء الأصلي؟',
  noAction:'لا يوجد إجراء متاح', noExpiry:'لا يوجد موعد انتهاء مسجّل', request:'يمكنك أيضًا مراجعة طلب وصول جديد محدد الصلاحيات من طبيبك.',
  scopes:{ demographics:'البيانات الشخصية', records:'السجلات الطبية', prescriptions:'الوصفات الطبية', emergency:'معلومات الطوارئ' },
  kinds:{ doctor:'طبيب', hospital:'مستشفى', laboratory:'مختبر' },
};
export type ConsentCopy = typeof en;
export const consentCopy = (language:string) => language.startsWith('ar') ? ar : en;
export const scopeLabel = (copy: ConsentCopy, key: string) =>
  Object.prototype.hasOwnProperty.call(copy.scopes,key) ? copy.scopes[key as ConsentScope] : key;
export const recipientNotice = (copy: ConsentCopy, kind?: GranteeKind) =>
  kind === 'doctor' ? copy.doctorNotice : kind === 'hospital' ? copy.hospitalNotice :
  kind === 'laboratory' ? copy.laboratoryNotice : copy.legacyInstitution;
