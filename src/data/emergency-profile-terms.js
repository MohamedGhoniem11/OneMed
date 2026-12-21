/** Small, local vocabulary for reading a shared Emergency ID. Synonyms mean
 * the same label, not a similar ingredient, drug class, brand or formulation.
 * Descriptions are general education, not indications verified for a patient.
 */
const term = (en, ar, ...aliases) => ({ en, ar, aliases });
const medicine = (name, en, ar, slug) => ({
  ...name, description: { en, ar }, reference: "https://www.nhs.uk/medicines/" + slug,
});

export const emergencyAllergenTerms = [
  term("Penicillin", "البنسلين", "Penicillins", "بنسلين", "بينيسيلين"),
  term("Amoxicillin", "أموكسيسيلين", "Amoxycillin", "الأموكسيسيلين"),
  term("Latex", "اللاتكس", "لاتكس"),
  term("Peanuts", "الفول السوداني", "Peanut", "فول سوداني"),
  term("Tree nuts", "المكسرات الشجرية", "Tree nut", "مكسرات شجرية"),
  term("Nuts", "المكسرات", "مكسرات"),
  term("Pollen", "حبوب اللقاح"),
  term("Eggs", "البيض", "Egg", "بيض"),
  term("Milk", "الحليب", "حليب", "لبن", "اللبن"),
  term("Shellfish", "المحاريات", "محاريات"),
  term("Fish", "السمك", "سمك", "الأسماك", "أسماك"),
  term("Dust", "الغبار", "غبار", "التراب"),
  term("Bee stings", "لسعات النحل", "Bee sting", "لسعة نحل", "لسعة النحل"),
  term("Aspirin", "الأسبرين", "أسبرين", "أسبيرين", "الأسبيرين"),
  term("Sulfa", "السلفا", "Sulfa drugs", "سلفا"),
  term("Paracetamol", "الباراسيتامول", "Acetaminophen", "باراسيتامول", "أسيتامينوفين"),
];

export const emergencyMedicineTerms = [
  medicine(term("Metformin", "ميتفورمين", "الميتفورمين", "متفورمين"),
    "Metformin helps lower blood sugar and is commonly used for type 2 diabetes.",
    "الميتفورمين بيساعد على خفض سكر الدم، وبيُستخدم عادةً لعلاج السكر من النوع التاني.",
    "metformin/"),
  medicine(term("Insulin", "الإنسولين", "إنسولين", "أنسولين", "الأنسولين"),
    "Insulin helps manage blood sugar in people with diabetes.",
    "الإنسولين بيساعد الناس المصابين بالسكر على تنظيم مستوى السكر في الدم.",
    "insulin/"),
  medicine(term("Salbutamol", "سالبوتامول", "Albuterol", "سالبيوتامول", "السالبوتامول"),
    "Inhaled salbutamol relaxes muscles around the airways to ease breathing symptoms.",
    "السالبوتامول لما يُستنشق بيرخي العضلات حوالين مجرى التنفس، وده بيساعد على تخفيف صعوبة التنفس.",
    "salbutamol-inhaler/about-salbutamol-inhalers/"),
  medicine(term("Paracetamol", "باراسيتامول", "Acetaminophen", "الباراسيتامول", "أسيتامينوفين"),
    "Paracetamol is generally used to ease pain or lower a high temperature.",
    "الباراسيتامول بيُستخدم عمومًا لتخفيف الألم أو خفض الحرارة العالية.",
    "paracetamol-for-adults/"),
  medicine(term("Levetiracetam", "ليفيتيراسيتام", "ليفوتيراسيتام", "الليفيتيراسيتام"),
    "Levetiracetam is used to prevent seizures in people with epilepsy.",
    "الليفيتيراسيتام دواء بيُستخدم للوقاية من النوبات عند ناس عندهم صرع.",
    "levetiracetam/"),
  medicine(term("Aspirin", "أسبرين", "أسبيرين", "الأسبرين", "الأسبيرين"),
    "Aspirin can be used for pain or to reduce the chance of blood clots, depending on its use.",
    "الأسبرين ممكن يُستخدم لتخفيف الألم أو تقليل احتمال تكوّن الجلطات، حسب استخدامه.",
    "aspirin/"),
  medicine(term("Amlodipine", "أملوديبين", "الأملوديبين", "أملودبين"),
    "Amlodipine is used to treat high blood pressure or prevent chest pain from angina.",
    "الأملوديبين بيُستخدم لعلاج ضغط الدم العالي أو للوقاية من ألم الصدر الناتج عن الذبحة الصدرية.",
    "amlodipine/"),
];
