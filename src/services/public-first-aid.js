import { publicFirstAidCards } from "../data/public-first-aid-cards.js";

// A deliberate allowlist: the responder gets static general aid, not a diagnosis.
// Never query patient data, retrieve arbitrary documents or send questions to a model.
const normal = (value) => typeof value !== "string" ? "" : value.normalize("NFKC")
  .toLowerCase().replace(/[\u0640\p{M}]/gu, "").replace(/[أإآٱ]/g, "ا")
  .replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/[‘’]/g, "'")
  .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660))
  .replace(/\s+/g, " ").trim();

const child = /\b(?:baby|babies|infants?|toddler|children|child|newborn|schoolchild)\b|(?:^|[^\p{L}])(?:ال|لل|ل|و)?(?:طفل[هة]?|رضيع[هة]?|الاطفال|رضع|مولود)(?!\p{L})/u;
const looksYoung = (t) => child.test(t) || /\b\d{1,2}[- ]?(?:month|week|day)s?[- ]old\b|(?:رضيع|طفل|مولود)\s+عمره/.test(t)
  || [...t.matchAll(/\b(\d{1,2})[- ]?(?:years?[- ]old|y[ .]?o)\b|عمر[هة]ا?\s+(\d{1,2})\s+(?:سن[هة]|سنوات|اعوام)/g)].some(m => Number(m[1] ?? m[2]) < 18);

const cpr = /\b(?:cpr|chest compressions?|cardiac arrest|heart stopped|stopped breathing|not breathing|no breathing|no normal breath(?:s|ing)?|isn't breathing|is not breathing|only gasping|agonal (?:gasps?|breath(?:s|ing)))\b|(?:انعاش (?:القلب|قلبي|رئوي)|توقف (?:القلب|قلب[هة]|التنفس|تنفس[هة])|توقف عن التنفس|(?:لا|مش|ما) (?:يتنفس|بيتنفس)|مبيتنفسش|ما ?بيتنفسش|(?:شهقات|يلهث) فقط)/u;
const collapse = /\b(?:collapsed?|unresponsive|unconscious|passed out|fainted|won't wake up|will not wake up|not responding)\b|(?:فقدان الوعي|فقد الوعي|فاقد(?:ه)? (?:الوعي|للوعي)|اغمي عليه|غير مستجيب|لا يستجيب|مش بيفوق)/u;
const breathingAgain = /\b(?:is (?:now )?breathing normally|(?:now |started )breathing (?:normally|again)|breathing has returned|breathing normally (?:now|again)|awake and breathing|(?:no longer|not) (?:in (?:cardiac )?arrest|gasping|unresponsive|unconscious))\b|(?:عاد(?:ت)? (?:اليه |لديه )?(?:للتنفس|التنفس|تنفسه)|(?:يتنفس|بيتنفس) (?:طبيعيا|بشكل طبيعي|كويس)(?: الان)?|افاق ويرد)/u;
const breathingStillAbnormal = /\b(?:not|isn't|never) breathing normally\b|(?:لا|مش) (?:يتنفس|بيتنفس) (?:طبيعيا|بشكل طبيعي)/u;
const water = /\b(?:drown(?:ed|ing)?|submerged|near[- ]drowning|pulled (?:him|her|them|out) (?:out of |from )?(?:the )?(?:water|pool)|underwater)\b|(?:غريق|يغرق|حاله غرق|بعد الغرق|غرق (?:شخص|الطفل|الرجل|في)|اخرجناه من الماء)/u;
const seizure = /\b(?:seizures?|convuls(?:ions?|ing)|epileptic fit|jerking uncontrollably|shaking (?:and unresponsive|on the floor))\b|(?:تشنج|يتشنج|بيتشنج|بيترعش (?:ومش بيرد|علي الارض)|نوبه صرع|نوبات الصرع)/u;
const seizureRedFlag = /\b(?:first (?:ever )?(?:fit|seizure)|back[- ]to[- ]back|seizures? in (?:a row|water)|not waking|trouble breathing|breathing (?:is )?difficult)\b|(?:اول (?:نوبه|تشنج)|نوبات متتاليه|صعوبه (?:في )?التنفس)/u;
const allergen = /\b(?:allerg(?:ic|y|ies)|anaphyla(?:xis|ctic))\b|(?:حساسي[هة]|تحسس|تحسسي)/u;
const swelling = /\b(?:swell(?:ing|s)?|swollen|puff(?:y|ed))\b|(?:تورم|متورم|انتفاخ|منتفخ|ورم)/u;
const allergicEmergency = /\b(?:anaphyla(?:xis|ctic)|tongue|throat|lips?|breath(?:e|ing|less)|wheez(?:e|ing)|swallow(?:ing)?|faint(?:ed)?)\b|(?:تاق|لسان|حلق|شفا[هةي]|شفت|تنفس|بلع|اختناق|اغماء)/u;
const throatSwelling = /\b(?:tongue|throat|lips?|mouth)\b|(?:لسان|حلق|شفا[هةي]|شفت|فم)/u;
const noseBleed = /\b(?:nose[- ]?bleed|bleeding nose|nose (?:is )?bleeding|blood from (?:my |his |her |their |the )?nose|bleeding from (?:my |his |her |their |the )?nose)\b|(?:رعاف|نزيف (?:من )?(?:ال)?انف|الانف ينزف|دم من (?:ال)?انف|مناخيره بتنزل دم)/u;
const heavyBleed = /\b(?:severe|heavy|massive|uncontrolled|life[- ]threatening) bleeding\b|\b(?:bleeding (?:heavily|profusely)|blood (?:is )?spurting|wound (?:won't|will not) stop bleeding)\b|(?:نزيف (?:غزير|شديد|حاد)|ينزف بغزاره|يتدفق الدم|دم كثير من الجرح)/u;
const heatBurn = /\b(?:scald(?:s|ed)?|thermal burn|hot water burn|burn(?:s|t|ed)? (?:from|with|by) (?:steam|hot|boiling|heat)|steam burn|burnt? skin|burns?)\b|(?:الحروق|حرق (?:بسبب |ب)?(?:ماء|مياه|بخار|نار)|حرق حراري|حروق)/u;
const notHeatBurn = /\b(?:chemical|electri(?:c|cal)|acid|alkali|sunburn|chest|heartburn|pee|urine)\b|(?:كيميائي|كهرب|ماده كاويه|حموضه|التبول)/u;
const choking = /\b(?:choking|airway (?:is )?blocked|(?:food|object) (?:is )?stuck in (?:the |his |her |my |their )?throat)\b|(?:شرق(?:ان|انه)|شرقه|غصه|اختناق (?:بسبب الطعام|بالطعام)|طعام عالق في (?:الحلق|حلقه))/u;
const history = /\b(?:history of|previous seizure|used to|previously|years ago|months ago|no (?:seizure|swelling|history of)|not (?:having a seizure|an allergic reaction)|(?:is|was) (?:it|this) (?:a seizure|an allergy)|does (?:he|she) have|what (?:allergies|conditions) (?:does|do)|list (?:his|her|their) (?:conditions|allergies))\b|(?:تاريخ (?:مرضي|سابق)|هل (?:يعاني|لديه|عنده|عندها)|لا (?:يوجد|توجد|تحدث) (?:تورم|تشنج)|كان مصابا سابقا)/u;
const askingForAid = /\b(?:first[- ]aid|what (?:should|do) (?:i|we) do|how (?:can|do) (?:i|we) help|right now (?:he|she|they) (?:is|has|are)|currently (?:is |has )?(?:seizing|convulsing))\b|(?:اسعاف|ماذا افعل|اعمل ايه|كيف اساعد|يتشنج الان)/u;
const historicalOnly = /\b(?:history of|historical|last year|years? ago|last month|months? ago|as a child|in (?:his|her|their|the) (?:chart|record))\b|(?:تاريخه المرضي|تاريخ مرضي|في السجل|سابقا|العام الماضي|منذ سنوات)/u;
const presentCue = /\b(?:but now|right now|currently|just (?:collapsed|stopped|fell)|(?:and |is |has )now (?:he |she |they )?(?:is |are |has )?(?:not breathing|unresponsive|gasping|seizing|swelling|collaps\w*))\b|(?:لكنه الان|لكنها الان|دلوقتي|يتشنج الان|توقف تنفسه للتو|انهار للتو)/u;
const negatedTopic = /\b(?:(?:not|isn't|is not|no longer) (?:choking|seizing)|(?:not having|never had|not experiencing) (?:a |an )?(?:seizure|allergic reaction)|no (?:seizures?|swelling))\b|(?:لا توجد تشنجات|لا يوجد تورم|ليس لديه تشنج|لا يختنق)/gu;
const directQuestionAboutDosage = /\b(?:dosage|dose|how (?:much|many) (?:medicine|insulin|adrenaline|epinephrine|mg|tablets)|diagnose|prescrib(?:e|ing)|which medicine)\b|(?:جرع[هة]|كم مليغرام|كم مليجرام|شخص المرض|ما الدواء)/u;

function cardFor(t) {
  if (!t) return null;
  // A chart/history question or a treatment request alone is not an observed event.
  // For a possible concurrent acute event, never let such qualifiers delay dispatch.
  if (historicalOnly.test(t) && !presentCue.test(t) && !askingForAid.test(t)) return null;
  t = t.replace(negatedTopic, " ");
  const respiratory = cpr.test(t);
  const collapsed = collapse.test(t);
  const acute = respiratory || collapsed || seizureRedFlag.test(t) || (throatSwelling.test(t) && swelling.test(t));
  if (!acute && (directQuestionAboutDosage.test(t) || (history.test(t) && !askingForAid.test(t)))) return null;
  if (water.test(t)) return "drowning";
  if (respiratory && (!breathingAgain.test(t) || breathingStillAbnormal.test(t))) return looksYoung(t) ? "childCpr" : "cpr";
  // Reported recovery is not an instruction to start chest compressions.
  if (respiratory && breathingAgain.test(t)) return "collapse";
  if ((allergen.test(t) && (swelling.test(t) || allergicEmergency.test(t))) ||
      (swelling.test(t) && throatSwelling.test(t)) || /(?:^|\s)(?:ال)?تاق(?:\s|$)/u.test(t)) return "allergicSwelling";
  if (choking.test(t)) return "choking";
  if (seizure.test(t)) return "seizure";
  if (collapsed) return "collapse";
  if (noseBleed.test(t)) return "nosebleed";
  if (heavyBleed.test(t)) return "heavyBleeding";
  if (heatBurn.test(t) && !notHeatBurn.test(t) && !/\b(?:calories|burns out|burn (?:a |the )?(?:disc|dvd)|carpet burn|friction burn)\b/.test(t)) return "heatBurn";
  return null;
}

// This function accepts no patient object and does not echo the question. Its
// caller enforces token viability, consent, self-harm and privacy boundaries.
export function publicFirstAidReply(message, language = "en", phoneNumber) {
  const text = normal(message);
  const id = cardFor(text);
  if (!id) return null;
  const prolonged = /\b(?:[5-9]|[1-9]\d+)\s*(?:minutes?|mins?)\b|(?:خمس|خمسه|ست|سبع|ثمان|عشر|[5-9]|[1-9]\d+)\s*دقائق/u.test(text);
  const emergencySeizure = id === "seizure" && (seizureRedFlag.test(text) || prolonged);
  return renderFirstAidCard(id, language, phoneNumber, emergencySeizure);
}

const presetCards = Object.freeze({
  collapse: "cpr",
  seizure: "seizure",
  allergy: "allergicSwelling",
  choking: "choking",
  bleeding: "heavyBleeding",
  burn: "heatBurn",
  nosebleed: "nosebleed",
});

export const emergencyPresetIds = Object.freeze([...Object.keys(presetCards), "blood-type"]);

export function publicFirstAidPreset(preset, language, phoneNumber) {
  if (!Object.hasOwn(presetCards, preset)) return null;
  return renderFirstAidCard(presetCards[preset], language, phoneNumber);
}

function renderFirstAidCard(id, language, phoneNumber, emergencySeizure = false) {
  const ar = language === "ar";
  const phone = String(phoneNumber ?? "");
  if (!/^\d{2,6}$/.test(phone)) throw new TypeError("A valid local emergency telephone number is required.");
  const renderedPhone = ar ? phone.replace(/\d/g, d => String.fromCharCode(0x660 + Number(d))) : phone;
  const card = publicFirstAidCards[id];
  const steps = card[ar ? "ar" : "en"](renderedPhone);
  if (emergencySeizure) [steps[0], steps[1]] = [steps[1], steps[0]];
  const references = card.refs.map(s => ({title: ar ? s.ar : s.en, source:s.publisher, section:s.section, url:s.url}));
  return {
    text: steps.join("\n\n"), references, sources: references.map(ref => ref.source + " - " + ref.section),
    mode: "offline", scope: emergencySeizure ? "emergency" : card.scope,
    reviewStatus: "needs_physician_review", contentBasis: "public_first_aid_reference", followUp: false,
    disclaimer: ar ? "إرشادات إسعاف أولي عامة وليست تشخيصًا لحالة المصاب." : "General first-aid guidance, not an assessment of this person."
  };
}
