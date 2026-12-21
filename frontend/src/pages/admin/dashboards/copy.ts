import { useTranslation } from 'react-i18next';

const shared = {
  en: {
    table:'View as table', chart:'View as chart', retry:'Retry', loading:'Loading metric…',
    error:'This metric could not load.', unavailable:'Not available', empty:'No entries to show.',
    withheld:'No eligible measured values to show.', definition:'How this is measured',
    source:'Source', protected:'Hidden or unavailable values are not zero. Patient-derived groups below five and identifying remainders are withheld.',
    partial:'Current period is partial.', comparison:'Show equivalent previous periods',
    comparable:'A comparison is shown only where both values are available and the periods are complete.',
    noComparison:'There are not enough comparable complete values for the previous period.',
    range:'Trend range', last3:'Last 3 periods', last6:'Last 6 periods', last12:'Last 12 periods', all:'All available periods',
    trendChart:'Trend chart', chartHelp:'Scroll sideways to see the whole chart. The table shows exact values.',
    previous:'Previous', previousPeriod:'Previous period', period:'Period', measure:'Measure', value:'Value', count:'Count',
    record:'record', records:'Records', visits:'Visits', prescriptions:'Prescriptions', patients:'Patients',
    locales:'en-GB', asOf:'As of', windowStart:'Recent window starts', utc:'UTC', minutes:'min', registrations:'Registrations',
    statuses:'Statuses', staff:'Staff', doctors:'Doctors', remaining:'No recent measured hospital work',
    active:'Active', inactive:'Inactive', unknown:'Unknown', pending:'Pending', suspended:'Suspended',
    removed_soft:'Removed', hospital:'Hospitals', lab:'Labs', pharmacy:'Pharmacies', name:'Name',
    issued:'Issued', with_pharmacy:'With pharmacy', fulfilled:'Fulfilled', cancelled:'Cancelled',
    patient:'Patient', doctor:'Doctor', lab_staff:'Lab staff', hospital_admin:'Hospital admin', admin:'System admin',
    female:'Female', male:'Male', diabetes:'Diabetes', asthma:'Asthma', hypertension:'Hypertension',
    vital:'Vitals', imaging:'Imaging', note:'Notes', visit:'Visit', prescription:'Prescription', other:'Other',
    Missing:'Not configured', Disabled:'Disabled', Unknown:'Unknown', patientsCount:'Patients in cohort',
  },
  ar: {
    table:'عرض كجدول', chart:'عرض كرسم بياني', retry:'إعادة المحاولة', loading:'جارٍ تحميل المؤشر…',
    error:'تعذّر تحميل هذا المؤشر.', unavailable:'غير متاح', empty:'لا توجد عناصر للعرض.',
    withheld:'لا توجد قيم قابلة للعرض.', definition:'طريقة احتساب المؤشر',
    source:'المصدر', protected:'القيم المخفية أو غير المتاحة ليست صفرًا. تُخفى الفئات التي تضم أقل من خمسة مرضى وكذلك القيم التي قد تكشفها.',
    partial:'الفترة الحالية غير مكتملة.', comparison:'عرض الفترات السابقة المكافئة',
    comparable:'تظهر المقارنة فقط عندما تتوفر القيمتان وتكون الفترتان مكتملتين.',
    noComparison:'لا تتوفر قيم مكتملة كافية للمقارنة مع الفترة السابقة.',
    range:'نطاق الرسم البياني', last3:'آخر ٣ فترات', last6:'آخر ٦ فترات', last12:'آخر ١٢ فترة', all:'كل الفترات المتاحة',
    trendChart:'المخطط الزمني', chartHelp:'مرِّر أفقيًا لرؤية المخطط كاملًا. يعرض الجدول القيم الدقيقة.',
    previous:'السابق', previousPeriod:'الفترة السابقة', period:'الفترة', measure:'المؤشر', value:'القيمة', count:'العدد',
    record:'سجل', records:'السجلات', visits:'الزيارات', prescriptions:'الوصفات', patients:'المرضى',
    locales:'ar-EG', asOf:'حتى', windowStart:'تبدأ الفترة الأخيرة في', utc:'بتوقيت UTC', minutes:'دقيقة', registrations:'التسجيلات',
    statuses:'الحالات', staff:'الموظفون', doctors:'الأطباء', remaining:'لا يوجد عمل حديث موثّق بالمستشفى',
    active:'نشط', inactive:'غير نشط', unknown:'غير معروف', pending:'قيد الانتظار', suspended:'موقوف',
    removed_soft:'مزال', hospital:'المستشفيات', lab:'المختبرات', pharmacy:'الصيدليات', name:'الاسم',
    issued:'صادرة', with_pharmacy:'لدى الصيدلية', fulfilled:'منفّذة', cancelled:'ملغاة',
    patient:'مريض', doctor:'طبيب', lab_staff:'موظف مختبر', hospital_admin:'مدير مستشفى', admin:'مسؤول النظام',
    female:'أنثى', male:'ذكر', diabetes:'السكري', asthma:'الربو', hypertension:'ارتفاع ضغط الدم',
    vital:'القياسات الحيوية', imaging:'التصوير', note:'الملاحظات', visit:'زيارة', prescription:'وصفة', other:'أخرى',
    Missing:'غير مهيّأ', Disabled:'معطّل', Unknown:'غير معروف', patientsCount:'المرضى في المجموعة',
  },
} as const;

export type Language = keyof typeof shared;
export type Labels = typeof shared[Language];
export function useDashboardCopy() {
  const { i18n } = useTranslation();
  const lang:Language = i18n.language.startsWith('ar') ? 'ar' : 'en';
  return { lang, c:shared[lang] };
}

export function localizedCode(key:string, labels:Labels) {
  return Object.prototype.hasOwnProperty.call(labels,key) ? labels[key as keyof Labels] : key;
}

export function localNumber(value:unknown,c:Labels,unit='') {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return c.unavailable;
  const formatted = new Intl.NumberFormat(c.locales,{maximumFractionDigits:1}).format(value);
  return unit === '%' ? formatted + '%' : formatted + (unit ? ' ' + unit : '');
}

export function utcLabel(value:unknown,c:Labels) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}(-\d{2}(T[^ ]+Z)?)?$/.test(value)) return c.unavailable;
  const date = new Date(value.length === 7 ? value + '-01' : value);
  if (!Number.isFinite(date.getTime())) return c.unavailable;
  return new Intl.DateTimeFormat(c.locales, {timeZone:'UTC',year:'numeric',month:'short',
    ...(value.length > 7 && {day:'numeric'}), ...(value.includes('T') && {hour:'2-digit',minute:'2-digit'})}).format(date);
}

export const text = (lang:Language,en:string,ar:string) => lang === 'ar' ? ar : en;
