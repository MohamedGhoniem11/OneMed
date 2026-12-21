// Explicit read-back of this capability's public Emergency ID, never a chart query.
// This module accepts only the public projection; it has no store, AI or network dependency.
import { normalizeAssistantText } from "./ai-policy.service.js";
import { sharedHealthTerm } from "./emergency-profile-health.js";

function normalize(value) {
  return normalizeAssistantText(value).replace(/[’']/g, "'").replace(/\bwhat's\b/g, "what is")
    .replace(/[.,!?؟،؛]+$/gu, "").replace(/\s+/gu, " ").trim();
}
const aliases = {
  bloodGroup: ["blood type", "blood group", "bloodtype", "فصيلة الدم", "فصيلة دم", "فصيلة دمه", "فصيلة دمها", "زمرة الدم", "زمرة دمه", "زمرة دمها", "نوع الدم", "نوع دمه", "نوع دمها"],
  allergies: ["allergies", "allergy list", "known allergies", "sensitivities", "allergens", "الحساسية", "الحساسيات", "حساسية", "الحساسية المسجلة", "أنواع الحساسية", "حساسيته", "حساسيتها"],
  chronicConditions: ["conditions", "medical conditions", "chronic conditions", "الأمراض المزمنة", "أمراضه المزمنة", "أمراضها المزمنة", "الحالات المزمنة"],
  medications: ["medicines", "medications", "medication list", "current medications", "الأدوية", "الأدوية المسجلة", "أدويته", "أدويتها", "الأدوية الحالية"],
  emergencyContacts: ["emergency contact", "emergency contacts", "emergency contact number", "جهة اتصال الطوارئ", "جهات اتصال الطوارئ", "جهة الاتصال في الطوارئ", "رقم اتصال الطوارئ"],
  primaryPhysician: ["physician", "doctor", "primary physician", "primary doctor", "الطبيب المعالج", "طبيبه المعالج", "طبيبها المعالج"],
  initials: ["initials", "الأحرف الأولى", "الأحرف الأولى من الاسم"],
};
const exact = new Map(Object.entries(aliases).flatMap(([field, words]) =>
  words.map((word) => [normalize(word), field])));
const egyptian = new Map(Object.entries({
  allergies: ["عنده حساسية؟", "عندها حساسية؟", "هو عنده حساسية", "هي عندها حساسية", "إيه اللي عنده حساسية منه", "إيه اللي عندها حساسية منه", "الحساسية عنده إيه", "الحساسية عندها إيه"],
  medications: ["بياخد إيه", "بتاخد إيه", "بياخد أدوية إيه", "بتاخد أدوية إيه", "بياخد دوا إيه", "بتاخد دوا إيه", "إيه الأدوية اللي بياخدها", "إيه الأدوية اللي بتاخدها", "أدويته الحالية", "أدويتها الحالية"],
}).flatMap(([field, phrases]) => phrases.map(phrase => [normalize(phrase), field])));

// Egyptian Arabic puts "what?" on either side of the noun and can attach the
// patient pronoun to "blood" or "type". Match the entire remaining noun phrase;
// never remove arbitrary words (names, symptoms, a second field or a second person).
function isArabicBloodGroupQuestion(q) {
  const core = q.replace(/ة/gu, "ه")
    .replace(/^(?:لو سمحت(?:ي)?|من فضلك)[،,]?\s+/u, "")
    .replace(/^(?:ممكن (?:اعرف|تقول(?:ي| ?لي))|عا(?:يز|وز)ه? اعرف|قول(?:ي| ?لي))\s+/u, "")
    .replace(/^(?:هو|هي)\s+/u, "")
    .replace(/^(?:ايه|ما|ايش|شو)(?: هو| هي)?\s+/u, "")
    .replace(/[،,]?\s+(?:لو سمحت(?:ي)?|من فضلك)$/u, "")
    .replace(/\s+ايه$/u, "");
  return /^(?:نوع|فصيله|زمره) (?:دمها?|الدم(?: بتاعت?ها?)?|دم (?:المريض|المصاب)ه?(?: د[هي])?)$/u.test(core)
    || /^(?:دمها?|الدم بتاعت?ها?) (?:نوعه|فصيلته|زمرته)$/u.test(core);
}

// No names, IDs, arbitrary predicates, compound questions or search terms are accepted.
export function emergencyProfileField(message) {
  const q = normalize(message);
  if (!q || q.length > 180) return null;
  if (isArabicBloodGroupQuestion(q)) return "bloodGroup";
  if (egyptian.has(q)) return egyptian.get(q);
  const en = q.replace(/^(?:please\s+)?(?:what (?:is|are)|which (?:is|are)|who (?:is|are)|tell me|show(?: me)?|list|does (?:this patient|he|she) have(?: any)?|do they have(?: any)?)\s+/u, "")
    .replace(/^(?:(?:this|the) (?:patient|person)'s|their|his|her|the)\s+/u, "")
    .replace(/ (?:on (?:this|the) (?:emergency (?:id|page)|medical id)|for this patient)$/u, "");
  if (exact.has(en)) return exact.get(en);
  const enPossessive = /^what (blood type|blood group|allergies|chronic conditions|medications|medicines) (?:does (?:this patient|he|she)|do they) (?:have|take)$/u.exec(q);
  if (enPossessive) return exact.get(enPossessive[1]);
  const ar = q.replace(/^(?:(?:ما|ايه|ايش|شو)(?: هي| هو)?|اعرض(?: لي)?|اذكر(?: لي)?|هل لديه(?:ا)?|هل عنده(?:ا)?)\s+/u, "")
    .replace(/ (?:(?:ل?هذا|ل?هذه) المريض[هة]?|للمريض[هة]?|المريض[هة]?|لهذ[اه] الشخص|عنده[ا]?|لديه[ا]?|المسجل[هة]? في (?:بطاقته|بطاقتها|البطاقة))$/u, "");
  return exact.get(ar) ?? null;
}

export function refersToAnotherPatient(message) {
  const q = normalize(message);
  if (/\b(?:change|switch|list|search|find|show) (?:all )?(?:patients?|profiles?)\b/u.test(q)) return true;
  const other = /\b(?:another|other|different|second|all|every) (?:patient|patients|person|people)\b/u.test(q)
    || /(?:مريض[هة]?|مصاب[هة]?|شخص|حد|واحد[هة]?)\s+(?:ال)?(?:اخر[يى]?|[تث]ان[يى][هة]?)(?!\p{L})|(?:كل|جميع)\s+المرض[ىي]/u.test(q);
  // "Another person is having a seizure" is first aid, not a lookup.
  return other && (/\b(?:blood (?:type|group)|allergies|chronic conditions|medications?|medicines?|records?|history|profiles?|emergency contacts?|physician|doctor|initials|diagnos(?:is|es)|charts?|identif(?:y|ier)|details|look up|search for)\b/u.test(q)
    || /فصيل|زمر[ةه]|نوع (?:ال)?دم|دم(?:ها?)? نوعه|سجل|ملف|بطاق[ةه]|بيانات|تشخيص|ادوي[ةه]|اتصال|حساسي[ةه]|امراض مزمن/u.test(q));
}

export function wrongPageReply(language) {
  return {
    mode: "policy", scope: "out_of_scope", answerKind: "boundary", followUp: false, disclaimer: "",
    text: language === "ar"
      ? "لا يمكنني البحث عن أشخاص أو فتح بطاقة أخرى. يمكنني قراءة المعلومات التي شاركها صاحب بطاقة الطوارئ المفتوحة فقط."
      : "I can only read information shared on the Emergency ID open here. I cannot look up another person or open a different record.",
  };
}

const nouns = {
  bloodGroup: ["blood type", "فصيلة الدم"],
  allergies: ["allergies", "الحساسية"],
  chronicConditions: ["chronic conditions", "الأمراض المزمنة"],
  medications: ["medications", "الأدوية"],
  emergencyContacts: ["emergency contacts", "جهات اتصال الطوارئ"],
  primaryPhysician: ["physician details", "بيانات الطبيب المعالج"],
  initials: ["initials", "الأحرف الأولى من الاسم"],
};

// Free-text notes, patient-written directions, doses and unfamiliar phrases
// are not chat instructions. Only known simple labels may be quoted as data;
// other entries remain available exactly as shared in the existing ID card.
const quotable = new Set([
  "Asthma", "Diabetes", "Type 1 diabetes", "Type 2 diabetes", "Hypertension", "Epilepsy", "COPD",
  "الربو", "السكري", "ضغط الدم المرتفع", "ارتفاع ضغط الدم", "الصرع",
].map(value => value.toLowerCase()));

export function emergencyProfileReply(field, visible, language) {
  const ar = language === "ar", label = nouns[field][ar ? 1 : 0], value = visible[field];
  const unavailable = ar
    ? `لا تتوفر معلومات عن «${label}» في بطاقة الطوارئ المفتوحة. لا يعني ذلك عدم وجودها.`
    : `No information about ${label} is shared on this Emergency ID. That does not mean it is absent.`;
  let text = unavailable;
  if (field === "bloodGroup" && value) {
    text = ar ? `فصيلة الدم المعروضة في بطاقة الطوارئ هذه: ${value}. هذا سجل مشترك، وليس تأكيداً مخبرياً لنقل الدم.`
      : `Blood type shared on this Emergency ID: ${value}. This entry is not a lab confirmation for transfusion.`;
  } else if (field === "initials" && value) {
    text = ar ? `الأحرف الأولى المعروضة في هذه البطاقة: ${value}.` : `Initials shared on this Emergency ID: ${value}.`;
  } else if (["allergies", "medications", "chronicConditions"].includes(field) && Array.isArray(value) && value.length) {
    const labels = value.filter((v) => typeof v === "string" && (field === "chronicConditions"
      ? quotable.has(v.toLowerCase()) : sharedHealthTerm(field, v)));
    const other = value.length - labels.length;
    const listed = labels.map((v) => ar ? `«${v}»` : `“${v}”`).join(ar ? "، " : ", ");
    const count = new Intl.NumberFormat(ar ? "ar-EG" : "en").format(value.length);
    const more = ar ? `راجع قسم «${label}» في البطاقة للاطلاع على النص الكامل كما تمت مشاركته.`
      : `Read the ${label} section on this ID for the full entries as shared.`;
    text = (ar ? `«${label}» بحسب بطاقة الطوارئ المفتوحة: ` : `On this Emergency ID, ${label}: `) +
      (listed || (ar ? `عدد البنود المشتركة: ${count}` : `${count} shared ${value.length === 1 ? "entry" : "entries"}`)) +
      (other ? ". " + more : ".");
    if (field === "medications") text += ar ? " هذه قائمة مسجلة وليست تعليمات لإعطاء دواء." : " This is a recorded list, not advice to give a medicine.";
  } else if (field === "emergencyContacts" && value?.length) {
    const phones = value.map((contact) => contact.phone).filter(Boolean);
    text = phones.length
      ? (ar ? "أرقام جهات الاتصال المعروضة في بطاقة الطوارئ هذه: " : "Emergency contact numbers shared on this ID: ") + phones.join(ar ? "، " : ", ") + "."
      : (ar ? "تتوفر بيانات اتصال في قسم جهات اتصال الطوارئ في هذه البطاقة؛ لا يوجد رقم مشترك." : "A contact is listed in the Emergency Contacts section on this ID; no phone number is shared.");
  } else if (field === "primaryPhysician" && (value || visible.primaryPhysicianPhone)) {
    text = ar ? "راجع قسم الطبيب المعالج في بطاقة الطوارئ هذه." : "See the physician section on this Emergency ID.";
    if (visible.primaryPhysicianPhone) text += ar ? ` رقم الهاتف المشترك: ${visible.primaryPhysicianPhone}.` : ` Shared phone: ${visible.primaryPhysicianPhone}.`;
  }
  return { text, mode: "offline", scope: "emergency_profile", answerKind: "profile", followUp: false, disclaimer: "" };
}
