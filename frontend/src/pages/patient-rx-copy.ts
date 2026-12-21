import { useTranslation } from 'react-i18next';

const en = {
  title:'Prescriptions', total:'Total prescriptions', pick:'Pick pharmacy', withPharmacy:'With pharmacy', complete:'Completed',
  ready:'Ready to pick a pharmacy', active:'Active with a pharmacy', searchRx:'Search prescriptions', searchPharmacy:'Search pharmacies',
  all:'All', noPrescriptions:'No matching prescriptions.', noPharmacies:'No matching pharmacies.', unavailable:'Pharmacies are unavailable right now.',
  pharmacyLabel:'Select a pharmacy', differentPharmacy:'Choose a different pharmacy', sendChat:'Send & Chat', switchChat:'Switch & Chat',
  chat:'Chat with Pharmacy', browse:'Browse pharmacies', change:'Change pharmacy', neverAssigned:'Awaiting your pharmacy choice',
  chooser:'Select a Pharmacy', chooserSubtitle:'Your Prescription is Ready', chooserBack:'Back to prescriptions',
  useLocation:'Use My Location', waitingLocation:'Waiting for location permission…',
  locationUnavailable:'Could not use your location. You can still choose a pharmacy by name or city.',
  openOnly:'Open now', open:'Open', closed:'Closed', unknown:'Hours unconfirmed', hours:'Hours',
  preferred:'Preferred pharmacy', setPreferred:'Set preferred pharmacy', removePreferred:'Remove preferred pharmacy',
  map:'View on Map', mapShortcut:'Open pharmacy map', doctorUnknown:'Prescribing doctor not available', currentPharmacy:'Current pharmacy', medicineCount:'medicines',
  shareTitle:'Share this prescription?', switchTitle:'Change the pharmacy?', shareMessage:'This pharmacy will receive this prescription. No chat message is sent until you send one.',
  switchMessage:'The former pharmacy will lose access. A new chat opens after the switch. No message is sent automatically.',
  shareConfirm:'Share and open chat', switchConfirm:'Change and open chat', noChat:'The chat could not be opened. Refresh the prescription and try again.',
  orderConflict:'The order has changed or needs review. Refresh it before trying again.',
  orderDenied:'This prescription or order is no longer available.', orderUnavailable:'Could not update this order. Refresh before retrying.',
  orderLocked:'This order can no longer be changed.', orderRefresh:'Refresh order', locationDistance:'km away', noDoctorDate:'Date unavailable',
  inAppOnly:'Chat stays in OneMed. Your location is used only to order this list by distance.',
} as const;

const ar: Record<keyof typeof en,string> = {
  title:'الروشتات', total:'إجمالي الروشتات', pick:'اختيار صيدلية', withPharmacy:'مع صيدلية', complete:'مكتملة',
  ready:'جاهزة لاختيار صيدلية', active:'طلبات نشطة مع صيدلية', searchRx:'البحث في الروشتات', searchPharmacy:'البحث عن صيدلية',
  all:'الكل', noPrescriptions:'لا توجد روشتات مطابقة.', noPharmacies:'لا توجد صيدليات مطابقة.', unavailable:'قائمة الصيدليات غير متاحة حاليًا.',
  pharmacyLabel:'اختر صيدلية', differentPharmacy:'اختر صيدلية أخرى', sendChat:'الإرسال وفتح المحادثة', switchChat:'التغيير وفتح المحادثة',
  chat:'محادثة الصيدلية', browse:'تصفّح الصيدليات', change:'تغيير الصيدلية', neverAssigned:'في انتظار اختيارك للصيدلية',
  chooser:'اختر صيدلية', chooserSubtitle:'الروشتة جاهزة', chooserBack:'العودة إلى الروشتات',
  useLocation:'استخدام موقعي', waitingLocation:'جارٍ انتظار إذن استخدام الموقع…',
  locationUnavailable:'تعذّر استخدام موقعك. ما زال بإمكانك اختيار صيدلية حسب الاسم أو المدينة.',
  openOnly:'مفتوحة الآن', open:'مفتوحة', closed:'مغلقة', unknown:'الساعات غير مؤكدة', hours:'الساعات',
  preferred:'الصيدلية المفضّلة', setPreferred:'إضافة إلى المفضّلة', removePreferred:'إزالة من المفضّلة',
  map:'عرض على الخريطة', mapShortcut:'افتح خريطة الصيدليات', doctorUnknown:'بيانات الطبيب غير متاحة', currentPharmacy:'الصيدلية الحالية', medicineCount:'أدوية',
  shareTitle:'مشاركة هذه الروشتة؟', switchTitle:'تغيير الصيدلية؟', shareMessage:'ستتلقى هذه الصيدلية الروشتة. لن تُرسل أي رسالة حتى ترسلها بنفسك.',
  switchMessage:'ستفقد الصيدلية السابقة إمكانية الوصول. ستفتح محادثة جديدة بعد التغيير، ولن تُرسل أي رسالة تلقائيًا.',
  shareConfirm:'مشاركة وفتح المحادثة', switchConfirm:'تغيير وفتح المحادثة', noChat:'تعذّر فتح المحادثة. حدّث الروشتة وحاول مرة أخرى.',
  orderConflict:'تغيّر الطلب أو يحتاج إلى مراجعة. حدّثه قبل المحاولة مرة أخرى.',
  orderDenied:'لم تعد هذه الروشتة أو هذا الطلب متاحًا.', orderUnavailable:'تعذّر تحديث الطلب. حدّثه قبل المحاولة مرة أخرى.',
  orderLocked:'لم يعد من الممكن تغيير هذا الطلب.', orderRefresh:'تحديث الطلب', locationDistance:'كم تقريبًا', noDoctorDate:'التاريخ غير متاح',
  inAppOnly:'تبقى المحادثة داخل OneMed. يُستخدم موقعك فقط لترتيب هذه القائمة حسب المسافة.',
};

export type PatientRxCopy = Record<keyof typeof en,string>;
export type RxCopyKey = keyof PatientRxCopy;

export function usePatientRxCopy() {
  const {i18n}=useTranslation();
  return {copy:i18n.language.startsWith('ar')?ar:en, language:i18n.language};
}
