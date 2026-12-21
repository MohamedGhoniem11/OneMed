import { useTranslation } from 'react-i18next';
import { measurementLabel, type BiomarkerId } from '../measurements';

const labels = {
  en:{
    title:'Patient analytics', subtitle:'Explore the readings and care events recorded in your medical history.',
    period:'Time period', all:'All', '30d':'30 days', '90d':'90 days', '1y':'1 year',
    toggle:'Show reference ranges', tabular:'View as table', graph:'View as chart', empty:'No recorded results for this period.',
    error:'This section could not load.', loading:'Loading section…', retry:'Retry', unavailable:'Not recorded',
    range:'Readings within range', rangeHelp:'Only readings with recorded reference limits and comparable units are counted. This is not a health score or a diagnosis.',
    within:'Within recorded range', outside:'Outside recorded range', unknown:'No comparable recorded range',
    noneComparable:'No readings with comparable recorded reference limits in this period.',
    trends:'Lab value trends', comparison:'Test comparison', visits:'Visit and record frequency',
    labHelp:'Points show original dated readings in one unit at a time. A shaded range is shown only when the selected readings share the same recorded limits.',
    visitHelp:'Counts dated, published records. A visit is a record marked as a visit, not an appointment or a unique encounter across records.',
    compareHelp:'Compares recent readings of the same measurement in the same unit by date and recorded institution. Matching units do not prove tests are identical.',
    measurement:'Choose a measurement', source:'Recorded source', date:'Date (UTC)', month:'Month (UTC)',
    value:'Value', status:'Recorded range status', limits:'Recorded limits', unit:'Unit',
    noTrend:'At least two dated readings in the same unit are needed to describe a trend.',
    higher:'The last recorded value is higher than the first in this period.',
    lower:'The last recorded value is lower than the first in this period.',
    same:'The first and last recorded values are equal in this period.',
    below:'Below the recorded range', above:'Above the recorded range',
    mixed:'Reference limits vary or are missing; see the limits beside each reading in the table.',
    open:'Open source record', display:'Group records by', byType:'Record type', byInstitution:'Visit institution',
    lab:'Lab result', vital:'Vital signs', imaging:'Imaging', prescription:'Prescription', note:'Note', visit:'Visit', other:'Other record',
    count:'Number of records', pressure:'Blood pressure', of:'of', locale:'en-GB',
    pickReading:'Select a plotted reading', pickMonth:'Select a plotted month',
    partial:'The history response is incomplete. Individual results shown here are available, but full-period totals and trends are not reported.',
    ageError:'Adult reference eligibility could not be checked.', educational:'How to read this dashboard', educationalText:'Each chart reports the readings in your record. Check the source and date before comparing results. Different labs can use different methods, even when they report the same unit. A result within a recorded range does not tell you everything about your health.',
    learnLab:'Understanding lab results · MedlinePlus', learnA1c:'About the A1C blood test · NIDDK',
  },
  ar:{
    title:'تحليلات المريض', subtitle:'اطّلع على القياسات وأحداث الرعاية المدوّنة في سجلك الطبي.',
    period:'الفترة الزمنية', all:'الكل', '30d':'٣٠ يومًا', '90d':'٩٠ يومًا', '1y':'سنة واحدة',
    toggle:'إظهار النطاقات المرجعية', tabular:'عرض كجدول', graph:'عرض كرسم بياني', empty:'لا توجد نتائج مسجلة لهذه الفترة.',
    error:'تعذّر تحميل هذا القسم.', loading:'جارٍ تحميل القسم…', retry:'إعادة المحاولة', unavailable:'غير مسجل',
    range:'القراءات داخل النطاق', rangeHelp:'تُحتسب فقط القراءات ذات الحدود المرجعية المسجلة والوحدات القابلة للمقارنة. هذه ليست درجة للصحة أو تشخيصًا.',
    within:'داخل النطاق المسجل', outside:'خارج النطاق المسجل', unknown:'لا يوجد نطاق مسجل قابل للمقارنة',
    noneComparable:'لا توجد قراءات ذات حدود مرجعية مسجلة وقابلة للمقارنة خلال هذه الفترة.',
    trends:'اتجاهات نتائج التحاليل', comparison:'مقارنة التحاليل', visits:'تكرار الزيارات والسجلات',
    labHelp:'تعرض النقاط القراءات المؤرخة بوحدة واحدة في كل مرة. لا يُظلّل النطاق إلا إذا تطابقت الحدود المرجعية المسجلة للقراءات المعروضة.',
    visitHelp:'إحصاء السجلات المنشورة والمؤرخة. يقصد بالزيارة سجل مصنّف كزيارة، وليس موعدًا أو مقابلة تُحصى عبر عدة سجلات.',
    compareHelp:'مقارنة القراءات الأخيرة لنفس القياس وبنفس الوحدة حسب التاريخ والمؤسسة المسجلة. تطابق الوحدات لا يثبت تطابق الاختبارات.',
    measurement:'اختر قياسًا', source:'المصدر المسجل', date:'التاريخ (UTC)', month:'الشهر (UTC)',
    value:'القيمة', status:'الحالة وفق النطاق المسجل', limits:'الحدود المسجلة', unit:'الوحدة',
    noTrend:'يلزم وجود قراءتين مؤرختين على الأقل بنفس الوحدة لوصف الاتجاه.',
    higher:'أحدث قيمة مسجلة أعلى من أول قيمة في هذه الفترة.',
    lower:'أحدث قيمة مسجلة أقل من أول قيمة في هذه الفترة.',
    same:'أول قيمة مسجلة وآخر قيمة متساويتان في هذه الفترة.',
    below:'أقل من النطاق المسجل', above:'أعلى من النطاق المسجل',
    mixed:'تختلف الحدود المرجعية أو بعضها غير مسجل؛ راجع النطاق بجانب كل قراءة في الجدول.',
    open:'فتح السجل المصدر', display:'تجميع السجلات حسب', byType:'نوع السجل', byInstitution:'مؤسسة الزيارة',
    lab:'نتيجة مختبرية', vital:'العلامات الحيوية', imaging:'التصوير', prescription:'وصفة', note:'ملاحظة', visit:'زيارة', other:'سجل آخر',
    count:'عدد السجلات', pressure:'ضغط الدم', of:'من', locale:'ar-EG',
    pickReading:'اختر قراءة من الرسم', pickMonth:'اختر شهرًا من الرسم',
    partial:'استجابة السجل غير مكتملة. تظهر النتائج الفردية المتاحة، لكن لا تُعرض مجاميع الفترة أو اتجاهاتها الكاملة.',
    ageError:'تعذّر التحقق من انطباق نطاقات البالغين.', educational:'كيف تقرأ لوحة التحليلات؟', educationalText:'يعرض كل رسم القراءات الموجودة في سجلك. تحقّق من المصدر والتاريخ قبل المقارنة. قد تستخدم المختبرات طرقًا مختلفة حتى لو كانت وحدة القياس نفسها. وجود نتيجة داخل النطاق المسجل لا يصف حالتك الصحية بالكامل.',
    learnLab:'فهم نتائج المختبر · MedlinePlus', learnA1c:'عن تحليل السكر التراكمي · NIDDK',
  },
} as const;

export type PatientLabels = typeof labels.en | typeof labels.ar;
export function usePatientLabels() {
  const {i18n} = useTranslation();
  const lang = i18n.language.startsWith('ar')?'ar':'en';
  return { labels:labels[lang], lang };
}
export const numberLabel = (value:number, c:PatientLabels) => new Intl.NumberFormat(c.locale,{maximumSignificantDigits:12}).format(value);
export function dateLabel(value:string|number, c:PatientLabels, month = false) {
  const date = new Date(typeof value==='string'&&value.length===7?value+'-01':value);
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat(c.locale,
    {timeZone:'UTC',year:'numeric',month:'short',...(month?{}:{day:'numeric'})}).format(date) : c.unavailable;
}

const friendly:Record<string, [string,string]> = {
  hba1c:['Blood sugar over time (HbA1c)','معدل سكر الدم التراكمي (HbA1c)'],
  'fasting-glucose':['Fasting blood sugar','سكر الدم الصائم'],
  'random-glucose':['Random blood sugar','سكر الدم العشوائي'],
  glucose:['Blood sugar','سكر الدم'],
  ldl:['LDL cholesterol','كوليسترول LDL'],
  hdl:['HDL cholesterol','كوليسترول HDL'],
  'total-cholesterol':['Total cholesterol','الكوليسترول الكلي'],
  triglycerides:['Triglycerides','الدهون الثلاثية'],
  creatinine:['Creatinine (kidney test)','الكرياتينين (اختبار الكلى)'],
  egfr:['Estimated kidney filtration (eGFR)','معدل ترشيح الكلى المقدّر (eGFR)'],
  hemoglobin:['Haemoglobin','الهيموغلوبين'],
  wbc:['White blood cells','كريات الدم البيضاء'],
  rbc:['Red blood cells','كريات الدم الحمراء'],
  platelets:['Platelets','الصفائح الدموية'],
  tsh:['Thyroid-stimulating hormone (TSH)','الهرمون المحفز للغدة الدرقية (TSH)'],
  'bmi':['Body mass index (BMI)','مؤشر كتلة الجسم (BMI)'],
};
export function friendlyMeasurement(biomarker:BiomarkerId,name:string,c:PatientLabels) {
  return friendly[biomarker]?.[c.locale==='ar-EG'?1:0] ?? (c.locale==='ar-EG'?measurementLabel(biomarker,'ar'):name);
}
