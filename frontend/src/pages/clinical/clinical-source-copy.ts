export const clinicalSourceCopy = {
  en: {
    allergyEditable: 'Patient-editable allergy list',
    allergyRecorded: 'Other recorded allergy findings',
    allergyUnknown: 'Clinical verification is not recorded here.',
    allergyCorrection: 'Ask the source clinician to correct a recorded finding.',
    clinicalEditor: 'Edit your allergy and medication list',
    clinicalEditorTitle: 'Your reported health information',
    reportedMedications: 'Patient-reported medication list',
    reportedMedicationsNote: 'Information reported on the patient profile. It is not a prescription or proof of current use.',
    history: 'Confirmed prescription history',
    historyNote: 'Previously issued prescriptions. They do not show what the patient is taking now.',
    historyUnavailable: 'Prescription history is not available with this access.',
    historyMore: 'Load older prescriptions',
    createPrescription: 'Prescriptions',
    openRecord: 'Open source record',
    clarifications: 'Record clarifications',
    clarificationNote: 'Clarifications are separate from the original result. They do not change measurements, prescriptions, or the original document and are not included in the exported report.',
    noClarifications: 'No clarifications recorded.',
    clarificationText: 'Clarification',
    clarificationHint: 'Add context about this record. Do not include information about other patients.',
    clarificationAdded: 'Clarification added.',
    clarificationPost: 'Publish clarification',
    clarificationLoad: 'Could not load clarifications.',
    clarificationSave: 'Could not confirm publication. Try again without changing the text to avoid a duplicate.',
    clarificationForbidden: 'You no longer have access to clarifications for this record.',
    loadOlder: 'Load older clarifications',
    authorDoctor: 'Doctor',
    authorLab: 'Lab staff',
  },
  ar: {
    allergyEditable: 'قائمة الحساسية التي يمكن للمريض تعديلها',
    allergyRecorded: 'ملاحظات حساسية أخرى مسجّلة',
    allergyUnknown: 'لا يتوفر هنا تحقق سريري من هذه البيانات.',
    allergyCorrection: 'اطلب من الطبيب أو الجهة التي سجلت المعلومة تصحيحها.',
    clinicalEditor: 'تعديل قائمة الحساسية والأدوية',
    clinicalEditorTitle: 'المعلومات الصحية التي سجّلتها',
    reportedMedications: 'قائمة الأدوية المسجّلة من المريض',
    reportedMedicationsNote: 'هذه معلومات من ملف المريض، وليست وصفة أو تأكيدًا للأدوية التي يتناولها حاليًا.',
    history: 'سجل الوصفات المؤكدة',
    historyNote: 'وصفات صدرت سابقًا. لا يحدد هذا السجل الأدوية التي يتناولها المريض الآن.',
    historyUnavailable: 'سجل الوصفات غير متاح بالصلاحية الحالية.',
    historyMore: 'تحميل الوصفات الأقدم',
    createPrescription: 'الوصفات الطبية',
    openRecord: 'فتح السجل الأصلي',
    clarifications: 'توضيحات السجل',
    clarificationNote: 'التوضيحات منفصلة عن النتيجة الأصلية. لا تغيّر القياسات أو الوصفات أو المستند الأصلي، ولا تظهر في التقرير المُصدّر.',
    noClarifications: 'لا توجد توضيحات مسجّلة.',
    clarificationText: 'التوضيح',
    clarificationHint: 'أضف سياقًا لهذا السجل. لا تكتب معلومات عن مرضى آخرين.',
    clarificationAdded: 'تمت إضافة التوضيح.',
    clarificationPost: 'نشر التوضيح',
    clarificationLoad: 'تعذّر تحميل التوضيحات.',
    clarificationSave: 'تعذّر تأكيد النشر. أعد المحاولة بالنص نفسه لتجنب التكرار.',
    clarificationForbidden: 'لم تعد تملك صلاحية عرض توضيحات هذا السجل.',
    loadOlder: 'تحميل التوضيحات الأقدم',
    authorDoctor: 'طبيب',
    authorLab: 'موظف معمل',
  },
};

export const clinicalCopy = (language?: string) => clinicalSourceCopy[language?.startsWith('ar') ? 'ar' : 'en'];
export const recordClarificationTypes = ['lab', 'imaging', 'note', 'visit', 'vitals', 'vital'];
export const ownTextList = (values: unknown) => Array.isArray(values)
  ? values.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
  : [];
export const recordedAllergyFindings = (values: unknown) => Array.isArray(values) ? values.flatMap(item =>
  item && typeof item === 'object' && 'name' in item && typeof item.name === 'string' && item.name.trim()
    ? [item.name.trim()] : []) : [];
