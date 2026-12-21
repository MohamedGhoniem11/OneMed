import { useTranslation } from 'react-i18next';
import type { MeasurementPoint } from '../measurements';

const en = {
  title:'Clinical analytics', subtitle:'Review authorized, published measurements and their recorded reference ranges.',
  patient:'Consented patient', choose:'Select a patient', noPatients:'No patients have granted current access to clinical records.',
  pickerIssue:'The consented patient list could not be loaded.', partialPicker:'This list may not include every consented patient.', accessChanged:'Access to this patient has changed. Select a patient again.',
  loading:'Loading', retry:'Retry', reload:'Refresh measurements', biomarker:'Biomarker', period:'Period', institution:'Source institution',
  allTime:'All', last30:'30 days', last90:'90 days', lastYear:'1 year', allSources:'All source institutions',
  noPoints:'No comparable measurements are available for the selected period and institution.',
  noRecords:'There are no published measurements recorded for this patient.',
  recordsIssue:'The measurement section could not be loaded.', partial:'These statistics use only the authorized records loaded. More records may exist.',
  statistics:'Statistics', n:'n', mean:'Mean', sd:'SD', slope:'Slope/month', change:'Change %', bounds:'Min–Max',
  sampleNote:'SD is the sample standard deviation. Slope uses elapsed time; change compares the first and last values. Across labs these are descriptive measurements, not proof of an equivalent assay or clinical change.',
  cross:'Cross-date and institution comparison', chartNote:'Bars retain individual observations by recorded date and source. Out-of-range values use the reference bounds recorded with that observation.',
  chartWindow:'The chart shows the most recent observations. The table includes all matching observations loaded.',
  chartDate:'Observation date (UTC)', table:'View as table', chart:'View chart', value:'Value', reference:'Recorded reference range',
  rangeFlag:'Range status', sourceRecord:'Open source record', missing:'Not recorded', unknownSource:'Institution not recorded',
  below:'Below recorded range', above:'Above recorded range', within:'Within recorded range', unknown:'No complete recorded range',
  chartLoading:'Loading chart', chartIssue:'The chart could not be displayed. The observations are available in the table.',
  plotLegend:'Source institutions', plotDetail:'Focus or point to an observation for details. Activate it to open the authorized source record.',
  pickReading:'Select a plotted reading', plotSwipe:'Scroll sideways to see more dates. Select a reading for details or open its source.',
  summary:'AI clinical summary', generate:'Generate', summaryBusy:'Preparing summary', summaryPrompt:'Generate a summary of the latest available chart evidence. This does not use the chart filters.',
  summaryIssue:'The clinical summary could not be loaded.', summaryDisclaimer:'Decision support only. Verify against the source records.',
  exportPdf:'Download history PDF', exportBusy:'Preparing report', exportError:'The report could not be downloaded. Retry to check current access.',
  comparisonExport:'Export measurement data', comparisonExportHint:'Exports only matching measured values and recorded reference data, without patient names or IDs.',
} as const;

const ar: Record<keyof typeof en,string> = {
  pickReading:'اختر قراءة من الرسم', plotSwipe:'مرّر أفقيًا لعرض تواريخ أخرى. اختر قراءة لعرض تفاصيلها أو فتح سجلّها الأصلي.',
  title:'التحليلات السريرية', subtitle:'راجع القياسات المنشورة التي لديك صلاحية الاطلاع عليها ونطاقاتها المرجعية المسجّلة.',
  patient:'المريض الذي وافق على المشاركة', choose:'اختر مريضًا', noPatients:'لا توجد موافقة سارية من أي مريض على الاطلاع على سجله السريري.',
  pickerIssue:'تعذّر تحميل قائمة المرضى الذين وافقوا على المشاركة.', partialPicker:'قد لا تشمل هذه القائمة جميع المرضى الذين وافقوا على المشاركة.', accessChanged:'تغيّرت صلاحية الوصول لهذا المريض. اختر مريضًا مرة أخرى.',
  loading:'جارٍ التحميل', retry:'إعادة المحاولة', reload:'تحديث القياسات', biomarker:'المؤشر الحيوي', period:'الفترة', institution:'المؤسسة المصدر',
  allTime:'الكل', last30:'٣٠ يومًا', last90:'٩٠ يومًا', lastYear:'سنة واحدة', allSources:'كل المؤسسات المصدر',
  noPoints:'لا تتوفر قياسات قابلة للمقارنة في الفترة والمؤسسة المحددتين.',
  noRecords:'لا توجد قياسات منشورة مسجّلة لهذا المريض.',
  recordsIssue:'تعذّر تحميل قسم القياسات.', partial:'تعتمد الإحصاءات على السجلات المصرح بها التي تم تحميلها. قد توجد سجلات أخرى.',
  statistics:'الإحصاءات', n:'العدد', mean:'المتوسط', sd:'الانحراف المعياري', slope:'الميل/شهر', change:'التغير ٪', bounds:'الأدنى–الأعلى',
  sampleNote:'الانحراف المعياري محسوب للعينة. يعتمد الميل على الزمن المنقضي، ويقارن التغير القيمتين الأولى والأخيرة. عند اختلاف المختبرات، تصف هذه القيم النتائج ولا تثبت تكافؤ طرق القياس أو حدوث تغير سريري.',
  cross:'مقارنة القياسات حسب التاريخ والمؤسسة', chartNote:'يمثّل كل عمود قياسًا منفردًا حسب تاريخه ومصدره. يحدد النطاق المرجعي المسجّل مع القياس ما إذا كان خارجه.',
  chartWindow:'يعرض الرسم أحدث القياسات. يتضمن الجدول كل القياسات المطابقة التي تم تحميلها.',
  chartDate:'تاريخ القياس (UTC)', table:'العرض كجدول', chart:'العرض كرسم', value:'القيمة', reference:'النطاق المرجعي المسجّل',
  rangeFlag:'حالة النطاق', sourceRecord:'فتح السجل المصدر', missing:'غير مسجّل', unknownSource:'المؤسسة غير مسجّلة',
  below:'أقل من النطاق المسجّل', above:'أعلى من النطاق المسجّل', within:'ضمن النطاق المسجّل', unknown:'لا يوجد نطاق مرجعي كامل',
  chartLoading:'جارٍ تحميل الرسم', chartIssue:'تعذّر عرض الرسم. يمكنك قراءة القياسات في الجدول.',
  plotLegend:'المؤسسات المصدر', plotDetail:'انتقل إلى أحد القياسات لقراءة تفاصيله، أو اختره لفتح السجل المصدر إذا كانت لديك الصلاحية.',
  summary:'الملخص السريري بالذكاء الاصطناعي', generate:'إنشاء', summaryBusy:'جارٍ إعداد الملخص',
  summaryPrompt:'أنشئ ملخصًا لأحدث البيانات المسجّلة المتاحة. لا يتأثر الملخص بعوامل تصفية الرسم.',
  summaryIssue:'تعذّر تحميل الملخص السريري.', summaryDisclaimer:'لدعم القرار فقط. تحقّق من السجلات المصدر.',
  exportPdf:'تنزيل السجل بصيغة PDF', exportBusy:'جارٍ إعداد التقرير', exportError:'تعذّر تنزيل التقرير. أعد المحاولة للتحقق من الصلاحية الحالية.',
  comparisonExport:'تصدير بيانات القياسات', comparisonExportHint:'يصدّر القياسات المطابقة وبياناتها المرجعية فقط، دون أسماء المرضى أو معرّفاتهم.',
};

export type DoctorCopy = Record<keyof typeof en,string>;
export function useDoctorCopy() {
  const {i18n}=useTranslation();
  const arabic=(i18n.resolvedLanguage ?? i18n.language ?? 'en').startsWith('ar');
  return {copy:arabic?ar:en, locale:arabic?'ar-EG':'en-GB', language:arabic?'ar' as const:'en' as const};
}

export function formatMeasurement(value:number, locale:string, computed=false) {
  return new Intl.NumberFormat(locale,(!computed&&value!==0&&Math.abs(value)<1e-9)
    ? {notation:'scientific',maximumSignificantDigits:12}
    : {maximumFractionDigits:computed?2:10}).format(value);
}
export function formatDate(value:string, locale:string, short=false) {
  return new Intl.DateTimeFormat(locale,{dateStyle:short?'short':'medium',timeZone:'UTC'}).format(new Date(value));
}
export function describeRange(point:MeasurementPoint, copy:DoctorCopy, locale:string) {
  const low=point.referenceLow == null ? '' : formatMeasurement(point.referenceLow,locale);
  const high=point.referenceHigh == null ? '' : formatMeasurement(point.referenceHigh,locale);
  if (!low&&!high) return copy.missing;
  return (low&&high?low+' – '+high:low?'≥ '+low:'≤ '+high)+(point.unit?' '+point.unit:'');
}
export const outsideRange = (point:MeasurementPoint) => point.rangeStatus==='below'||point.rangeStatus==='above';
export const rangeText = (point:MeasurementPoint, copy:DoctorCopy) => copy[point.rangeStatus==='in-range'?'within':point.rangeStatus];
