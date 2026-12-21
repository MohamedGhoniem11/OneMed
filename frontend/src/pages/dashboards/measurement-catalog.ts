// One analyte and one recorded unit per series. These are exact spelling
// equivalences, not clinical conversions or inferred reference ranges.
type Unit = readonly [canonical: string, ...spellings: string[]];

const PERCENT: Unit = ['%', '٪', 'percent'];
const MGD: Unit = ['mg/dL', 'mg/dl', 'mg per dL'];
const MML: Unit = ['mmol/L', 'mmol/l'];
const UMM: Unit = ['µmol/L', 'µmol/l', 'umol/L', 'umol/l'];
const GDL: Unit = ['g/dL', 'g/dl'];
const GL: Unit = ['g/L', 'g/l'];
const PRESSURE: Unit[] = [['mmHg', 'mm Hg', 'mm hg', 'mmhg'], ['kPa', 'kpa']];
const COUNT: Unit = ['/µL', '/µl', '/uL', '/ul', 'cells/µL', 'cells/uL', 'cell/µL', 'cell/uL'];
const COUNT_THOUSAND: Unit = ['10^3/µL', '10^3/uL', '×10^3/µL', '×10^3/uL', 'x10^3/µL', 'x10^3/uL', 'K/µL', 'K/uL'];
const COUNT_MILLION: Unit = ['10^6/µL', '10^6/uL', '×10^6/µL', '×10^6/uL', 'x10^6/µL', 'x10^6/uL', 'M/µL', 'M/uL'];
const COUNT_BILLION_L: Unit = ['10^9/L', '10^9/l', '×10^9/L', 'x10^9/L'];
const COUNT_TRILLION_L: Unit = ['10^12/L', '10^12/l', '×10^12/L', 'x10^12/L'];
const THYROID: Unit[] = [['ng/dL', 'ng/dl'], ['ng/mL', 'ng/ml'], ['pg/mL', 'pg/ml'],
  ['pmol/L', 'pmol/l'], ['nmol/L', 'nmol/l'], ['µg/dL', 'µg/dl', 'ug/dL', 'ug/dl']];

const catalog = {
  hba1c: { name:'HbA1c', ar:'السكر التراكمي', aliases:['a1c', 'hemoglobin a1c','haemoglobin a1c',
    'glycated hemoglobin', 'glycated haemoglobin', 'الهيموغلوبين السكري'], units:[PERCENT, ['mmol/mol']] },
  'fasting-glucose': { name:'Fasting glucose', ar:'سكر الدم الصائم', aliases:['glucose fasting','fasting blood glucose',
    'fasting blood sugar','FBS','glucose, fasting','سكر صائم'], units:[MGD,MML] },
  'fasting-plasma-glucose': { name:'Fasting plasma glucose', ar:'سكر البلازما الصائم', aliases:['FPG','glucose fasting plasma'], units:[MGD,MML] },
  'random-glucose': { name:'Random glucose', ar:'سكر الدم العشوائي', aliases:['glucose random','random blood glucose',
    'random blood sugar','RBS','سكر عشوائي'], units:[MGD,MML] },
  glucose: { name:'Glucose', ar:'سكر الدم', aliases:['blood glucose','blood sugar','الجلوكوز'], units:[MGD,MML] },
  'plasma-glucose': { name:'Plasma glucose', ar:'سكر البلازما', aliases:['glucose plasma'], units:[MGD,MML] },
  'serum-glucose': { name:'Serum glucose', ar:'سكر مصل الدم', aliases:['glucose serum'], units:[MGD,MML] },
  'bp-systolic': { name:'Systolic pressure', ar:'ضغط الدم الانقباضي', aliases:['systolic','systolic bp','sbp',
    'bp systolic','systolic blood pressure','blood pressure systolic','الضغط الانقباضي'], units:PRESSURE },
  'bp-diastolic': { name:'Diastolic pressure', ar:'ضغط الدم الانبساطي', aliases:['diastolic','diastolic bp','dbp',
    'bp diastolic','diastolic blood pressure','blood pressure diastolic','الضغط الانبساطي'], units:PRESSURE },
  ldl: { name:'LDL', ar:'الكوليسترول منخفض الكثافة', aliases:['LDL cholesterol','LDL-C'], units:[MGD,MML] },
  hdl: { name:'HDL', ar:'الكوليسترول مرتفع الكثافة', aliases:['HDL cholesterol','HDL-C'], units:[MGD,MML] },
  'total-cholesterol': { name:'Total cholesterol', ar:'الكوليسترول الكلي', aliases:['cholesterol total'], units:[MGD,MML] },
  triglycerides: { name:'Triglycerides', ar:'الدهون الثلاثية', aliases:['TG','serum triglycerides'], units:[MGD,MML] },
  creatinine: { name:'Creatinine', ar:'الكرياتينين', aliases:[], units:[MGD,UMM] },
  'serum-creatinine': { name:'Serum creatinine', ar:'كرياتينين مصل الدم', aliases:['creatinine serum'], units:[MGD,UMM] },
  egfr: { name:'eGFR', ar:'معدل الترشيح الكبيبي المقدّر', aliases:['estimated GFR','estimated glomerular filtration rate'],
    units:[['mL/min/1.73 m²','ml/min/1.73m2','mL/min/1.73m2','ml/min/1.73m^2','mL/min/1.73m^2'],['mL/min','ml/min']] },
  wbc: { name:'White blood cell count', ar:'عدد كريات الدم البيضاء', aliases:['WBC','white blood cells','leukocyte count'],
    units:[COUNT,COUNT_THOUSAND,COUNT_BILLION_L] },
  rbc: { name:'Red blood cell count', ar:'عدد كريات الدم الحمراء', aliases:['RBC','red blood cells','erythrocyte count'],
    units:[COUNT,COUNT_MILLION,COUNT_TRILLION_L] },
  hemoglobin: { name:'Hemoglobin', ar:'الهيموغلوبين', aliases:['Hb','Hgb','haemoglobin'], units:[GDL,GL] },
  platelets: { name:'Platelet count', ar:'عدد الصفائح الدموية', aliases:['platelets','plt','thrombocyte count'],
    units:[COUNT,COUNT_THOUSAND,COUNT_BILLION_L] },
  tsh: { name:'TSH', ar:'الهرمون المنبّه للغدة الدرقية', aliases:['thyroid stimulating hormone','thyrotropin'],
    units:[['mIU/L','mIU/l'],['µIU/mL','µIU/ml','uIU/mL','uIU/ml']] },
  t3: { name:'T3', ar:'الهرمون الدرقي T3', aliases:['triiodothyronine'], units:THYROID },
  'total-t3': { name:'Total T3', ar:'الهرمون الدرقي T3 الكلي', aliases:['total triiodothyronine'], units:THYROID },
  t4: { name:'T4', ar:'الهرمون الدرقي T4', aliases:['thyroxine'], units:THYROID },
  'total-t4': { name:'Total T4', ar:'الهرمون الدرقي T4 الكلي', aliases:['total thyroxine'], units:THYROID },
  'free-t3': { name:'Free T3', ar:'الهرمون الدرقي T3 الحر', aliases:['FT3','free triiodothyronine'], units:THYROID },
  'free-t4': { name:'Free T4', ar:'الهرمون الدرقي T4 الحر', aliases:['FT4','free thyroxine'], units:THYROID },
  bmi: { name:'BMI', ar:'مؤشر كتلة الجسم', aliases:['body mass index'], units:[['kg/m²','kg/m2','kg/m^2']] },
  'heart-rate': { name:'Heart rate', ar:'معدل نبض القلب', aliases:['pulse','pulse rate','HR'],
    units:[['bpm','BPM','beats/min','beats per minute']] },
  'body-temperature': { name:'Body temperature', ar:'درجة حرارة الجسم', aliases:['temperature','temp'],
    units:[['°C','degrees C','Celsius','deg C'],['°F','degrees F','Fahrenheit','deg F']] },
  'oxygen-saturation': { name:'Oxygen saturation', ar:'تشبّع الأكسجين', aliases:[], units:[PERCENT] },
  sao2: { name:'Arterial oxygen saturation', ar:'تشبّع الأكسجين الشرياني', aliases:['SaO2'], units:[PERCENT] },
  spo2: { name:'Pulse oxygen saturation', ar:'تشبّع الأكسجين المقاس بالنبض', aliases:['SpO2','pulse oximetry',
    'pulse oxygen saturation','peripheral oxygen saturation'], units:[PERCENT] },
} satisfies Record<string, { name:string; ar:string; aliases:string[]; units:Unit[] }>;

export type BiomarkerId = keyof typeof catalog;

function nameKey(value: string) {
  return value.normalize('NFKC').toLowerCase().replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[-_,.()/]+/g, ' ').replace(/\s+/g, ' ').trim();
}
function unitKey(value: string) {
  return value.replace(/([⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, digits => '^' + digits.normalize('NFKC'))
    .normalize('NFKC').replace(/μ/g, 'µ').replace(/\s+/gu, '');
}

const knownNames = new Map<string, BiomarkerId>();
const normalUnits = new Map<BiomarkerId, Map<string, string>>();
for (const [id, definition] of Object.entries(catalog) as [BiomarkerId, typeof catalog[BiomarkerId]][]) {
  for (const alias of [definition.name, definition.ar, ...definition.aliases]) knownNames.set(nameKey(alias), id);
  normalUnits.set(id, new Map(definition.units.flatMap(unit => unit.map(alias => [unitKey(alias), unit[0]]))));
}

export function knownMeasurement(name: string, unit: string) {
  const biomarker = knownNames.get(nameKey(name));
  const canonicalUnit = biomarker ? normalUnits.get(biomarker)?.get(unitKey(unit)) : undefined;
  return biomarker && canonicalUnit ? { biomarker, unit:canonicalUnit, name:catalog[biomarker].name } : null;
}
export function measurementLabel(id: BiomarkerId, locale: 'en' | 'ar' = 'en') {
  return locale === 'ar' ? catalog[id].ar : catalog[id].name;
}
