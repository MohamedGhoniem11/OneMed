import { emergencyAllergenTerms, emergencyMedicineTerms } from "../data/emergency-profile-terms.js";
import { normalizeAssistantText } from "./ai-policy.service.js";

function normalized(value) {
  return normalizeAssistantText(value).replace(/[ة]/gu, "ه").replace(/[؟?!.,،]+$/u, "")
    .replace(/\s+/gu, " ").trim();
}

function index(rows) {
  return new Map(rows.flatMap(row => [row.en, row.ar, ...row.aliases].map(label => [normalized(label), row])));
}

const vocabulary = { allergies: index(emergencyAllergenTerms), medications: index(emergencyMedicineTerms) };

function labelTerm(field, input) {
  return vocabulary[field].get(normalized(input));
}

// A shared value may have an authored bilingual label. Accept it only if both
// complete halves name the same term. In particular do not interpret free-text
// notes, dosage, formulations, combinations, or incomplete/mismatched pairs.
export function sharedHealthTerm(field, value) {
  if (!vocabulary[field] || typeof value !== "string") return undefined;
  const parts = value.split("/");
  if (parts.length === 1) return labelTerm(field, value);
  if (parts.length !== 2 || parts.filter(label => /\p{Script=Arabic}/u.test(label)).length !== 1
    || parts.filter(label => /\p{Script=Latin}/u.test(label)).length !== 1) return undefined;
  const [a, b] = parts.map(label => labelTerm(field, label));
  return a && a === b ? a : undefined;
}

const enSubj = "(?:this (?:patient|person)|the (?:patient|person)|he|she|they)";
const enObj = "(?:this (?:patient|person)|the (?:patient|person)|him|her|them)";
const enPoss = "(?:this person's|the person's|this patient's|the patient's|his|her|their|the)";
const current = "(?:current |regular )?(?:medications?|medicines?|meds)";
const arMedList = "(?:(?:ال)?(?:ادويه|ادويته|ادويتها|دواء|دوا|دواه|دواها|دواوه|علاج|علاجه|علاجها)" +
  "(?: الحالي(?:ه)?)?(?: (?:المريض(?:ه)?|للمريض(?:ه)?|بتاعه|بتاعها|بتاع(?:ت)? المريض(?:ه)?|اللي (?:بياخد(?:ه|ها)|بتاخد(?:ه|ها)|بياخد|بتاخد)))?)";
const arReaction = "(?:حساسيه|رد فعل تحسسي|تحسس)";
const arCauses = "(?:يسبب(?:له|لها)?|هيسبب(?:له|لها)?|يعمل(?:له|لها)?|هيعمل(?:ه|ها|له|لها)?|تعمل|هتعمل|تسبب|هيجيب)";
const arGive = "(?:(?:اديت|اعطيت|ادي|اعطي|ندي|نعطي|اعطينا|ادينا) (?:المريض(?:ه)?|الشخص|له|لها)|" +
  "(?:اديه|اديها|اديله|اديلها|اديلو|اديت(?:ه|ها)|اعطيت(?:ه|ها)|اعطيه|اعطيها|نديله|نديلها))";
const rule = source => new RegExp("^" + source + "$", "u");

const recordedAllergy = [
  rule("(?:is|are) " + enSubj + " allergic to (.+)"),
  rule("(?:does (?:he|she|(?:this|the) (?:patient|person))|do they) have (?:an? )?(?:allergy|allergies) to (.+)"),
  rule("(?:has|have) " + enSubj + " ever had (?:an? )?(?:allergy|allergic reaction) to (.+)"),
  /^(?:هل )?(?:(?:المريض(?:ه)?|الشخص|هو|هي) )?(?:عنده|عندها|لديه|لديها) (?:اي )?(?:حساسيه|تحسس) (?:من|ضد|تجاه) (.+)$/u,
];
const possibleReaction = [
  rule("if (?:i|we) (?:gave|give) " + enObj + " (.+?)[,]? (?:would|will|could|can) (?:it|that) (?:trigger|cause|set off) (?:an? )?(?:allergy|allergic reaction)(?: (?:for|in) " + enObj + ")?"),
  rule("(?:will|could|can|would) (.+?) (?:trigger|cause|set off) (?:an? )?(?:allergy|allergic reaction)(?: (?:for|in) " + enObj + ")?"),
  rule("(?:لو|اذا) " + arGive + " (.+?)[،,]? (?:هل )?(?:(?:ده|دا|دي|كده) )?(?:ممكن )?" +
    arCauses + "(?: (?:له|لها))? " + arReaction),
  rule("(?:هل )?(.+?) (?:ممكن )?" + arCauses + "(?: (?:له|لها|للمريض(?:ه)?))? " + arReaction),
];
const giveSomething = [
  rule("(?:is it (?:safe|ok|okay) to|(?:can|could|should|may) (?:i|we)) give " + enObj + " (.+)"),
  rule("(?:is it (?:safe|ok|okay) to|(?:can|could|should|may) (?:i|we)) give (.+) to " + enObj),
  rule("(?:هل )?(?:(?:ينفع|ممكن|اقدر|استطيع|لازم|ينبغي ان|من الامن ان) )?" + arGive + " (.+)"),
];
const allUses = [
  rule("what (?:does|do) " + enPoss + " " + current + " (?:do|treat)"),
  rule("what (?:is|are) " + enPoss + " " + current + " (?:for|used for)"),
  rule("(?:(?:عايز|عاوز|عايزه|عاوزه) اعرف )?(?:(?:هو|هي) )?" + arMedList + " (?:بيعمل|بتعمل|يعمل|تعمل|بتفيد|بيفيد) ايه"),
  rule("(?:(?:ايه|ما(?: هي| هو)?) )?(?:وظيفه|فايده|فائده|استخدام|دور) " + arMedList),
];
const oneUse = [
  /^what (?:does|do) (.+) (?:do|treat)$/u,
  /^what is (.+?) (?:used for|for)$/u,
  /^(?:دوا |دواء |علاج )?(.+?) (?:بيعمل|بتعمل|يعمل|تعمل) (?:ايه|ماذا)$/u,
  /^(?:ايه |ما(?: هي| هو)? )?(?:وظيفه|فايده|فائده|استخدام) (?:دوا |دواء |علاج )?(.+)$/u,
];
const pointer = /^(?:x|this|that|it|this (?:drug|food|medicine|medication|product)|that (?:drug|food|medicine|medication|product)|(?:ده|دا|دي|دول|هذا|هذه)|(?:الدوا|الدواء|العلاج|الاكل|المنتج) (?:ده|دا|دي)|(?:هذا|هذه) (?:الدواء|الدوا|العلاج|الاكل|المنتج))$/u;
const unquote = value => value.replace(/^(?:"(.+)"|“(.+)”|«(.+)»)$/u, (_, a, b, c) => a || b || c);
const extraNames = /[,،;؛+]|\s(?:and|or|او|مع|و|and\/or)\s/u;
const category = /^(?:the medicine|the drug|the medication|medicine|medication|drug|دواء|دوا) /u;

// Each grammar covers one question about this card and is anchored to the
// whole turn. No conversation history, generated extraction or profile lookup.
export function emergencyHealthQuestion(message) {
  const q = normalized(message);
  if (!q || q.length > 220 || /\p{C}/u.test(q)) return null;
  for (const [kind, patterns] of [["recorded-allergy", recordedAllergy], ["reaction", possibleReaction], ["give", giveSomething]]) {
    const target = patterns.map(pattern => pattern.exec(q)?.[1]).find(Boolean);
    if (target) {
      const name = unquote(target);
      return { kind, target: name.replace(category, "").replace(/^the /u, ""),
        needsName: pointer.test(name) || extraNames.test(name) };
    }
  }
  if (allUses.some(pattern => pattern.test(q))) return { kind: "all-medicine-uses" };
  const target = oneUse.map(pattern => pattern.exec(q)?.[1]).find(Boolean);
  if (target) {
    // Avoid treating unrelated "what does ... do?" prompts as medicine questions.
    const name = unquote(target);
    const drugName = name.replace(category, "");
    const medicine = labelTerm("medications", drugName);
    if (medicine || pointer.test(name) || category.test(name)) {
      return { kind: "one-medicine-use", target: drugName, needsName: pointer.test(name) || extraNames.test(name) };
    }
  }
  return null;
}

// Explicit present airway danger takes priority without assuming an allergy.
// These patterns dispatch only; they never choose a drug or a treatment.
export function reportsImmediateAirwayRisk(message) {
  const q = normalized(message);
  return /\b(?:his|her|their|(?:this|the) (?:patient|person)'s) throat (?:is (?:now )?|feels? like (?:it is|it's) )closing\b/u.test(q)
    || /(?<!\p{L})(?:حلقه|حلقها|زوره|زورها|حلق المريض(?:ه)?) (?:بيقفل|بتقفل|بيتقفل)(?!\p{L})/u.test(q);
}

const copy = {
  en: {
    match: name => "This Emergency ID lists an allergy to " + name + ".",
    noMatch: "I can’t find a matching allergy in the information shared on this Emergency ID. That doesn’t mean it’s safe.",
    give: "I can’t tell you whether to give this medicine or product.",
    reaction: "I can’t predict whether it would cause a reaction.",
    name: "What’s the exact medicine or ingredient name on the package?",
    pharmacist: "Check the exact ingredient with a clinician or pharmacist. Do not use this chat to decide what to give.",
    sharedMeds: "This is general information about medicines shared on this Emergency ID:",
    noMeds: "I can only explain medicines that are shared on this Emergency ID and have a reliable general reference. I don’t have a matching explanation here.",
    otherMeds: "For other entries, check the Emergency ID and ask a pharmacist.",
    medicationLimit: "This doesn’t tell you why this person takes the medicine or whether to give it. Ask a clinician or pharmacist about this person’s medicines.",
  },
  ar: {
    match: name => "بطاقة الطوارئ دي بتذكر حساسية من " + name + ".",
    noMatch: "ما لقيتش حساسية مطابقة في المعلومات المشارَكة على بطاقة الطوارئ دي. ده مش معناه إن المنتج آمن.",
    give: "ما أقدرش أقول لك تدي الدواء أو المنتج ده ولا لأ.",
    reaction: "ما أقدرش أتوقع إذا كان هيعمل حساسية.",
    name: "إيه اسم الدواء أو المكوّن بالضبط زي ما هو مكتوب على العبوة؟",
    pharmacist: "اتأكد من المكوّن بالضبط مع طبيب أو صيدلي. ما تعتمدش على الشات عشان تقرر تدي إيه.",
    sharedMeds: "دي معلومات عامة عن الأدوية المشارَكة على بطاقة الطوارئ دي:",
    noMeds: "أقدر أشرح بس الأدوية المشارَكة على بطاقة الطوارئ دي لما يكون ليها مرجع موثوق. مش متاح هنا شرح مطابق.",
    otherMeds: "بالنسبة لباقي الأدوية، ارجع لبطاقة الطوارئ واسأل صيدلي.",
    medicationLimit: "الكلام ده ما يحددش الشخص بياخد الدواء ليه أو ينفع تديه له ولا لأ. اسأل طبيب أو صيدلي عن أدوية الشخص ده.",
  },
};

export function emergencyHealthReply(question, visible, language) {
  const lang = language === "ar" ? "ar" : "en";
  const t = copy[lang];
  const reply = {
    mode: "offline", scope: "emergency_profile", answerKind: "profile", followUp: false, disclaimer: "",
  };
  const values = field => Array.isArray(visible[field]) ? visible[field] : [];
  if (["recorded-allergy", "reaction", "give"].includes(question.kind)) {
    if (question.needsName) {
      return { ...reply, followUp: true, text: [question.kind === "give" ? t.give : t.reaction, t.name, t.pharmacist].join(" ") };
    }
    const named = labelTerm("allergies", question.target);
    const match = named && values("allergies").some(label => sharedHealthTerm("allergies", label) === named);
    const boundary = question.kind === "give" ? t.give : question.kind === "reaction" ? t.reaction : "";
    return { ...reply, text: [match ? t.match(named[lang]) : t.noMatch, boundary, t.pharmacist].filter(Boolean).join(" ") };
  }
  if (question.needsName) return { ...reply, followUp: true, text: t.name + " " + t.medicationLimit };
  const labels = values("medications");
  const supported = [...new Set(labels.map(label => sharedHealthTerm("medications", label)).filter(Boolean))];
  const all = question.kind === "all-medicine-uses";
  const selected = all
    ? supported.slice(0, 4)
    : supported.filter(row => row === labelTerm("medications", question.target));
  if (!selected.length) return { ...reply, text: t.noMeds + " " + t.medicationLimit };
  return {
    ...reply,
    text: [
      t.sharedMeds,
      selected.map(row => row.description[lang]).join("\n"),
      t.medicationLimit,
      all && (supported.length > selected.length || labels.some(label => !sharedHealthTerm("medications", label))) && t.otherMeds,
    ].filter(Boolean).join("\n\n"),
    sources: selected.map(row => "NHS: " + row[lang]),
    references: selected.map(row => ({ source: "NHS", title: row[lang], url: row.reference })),
  };
}
