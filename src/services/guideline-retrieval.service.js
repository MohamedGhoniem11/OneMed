import { getStore } from "../store/index.js";
import { cosine, embed, embeddingDescriptor, llmMode } from "./llm.service.js";

const TOPICS = [
  ["cpr", "CPR resuscitation not breathing", "cpr|resuscitation|cardiac arrest|not breathing|chest compressions|إنعاش|انعاش|توقف التنفس|مش بيتنفس|ضغط الصدر"],
  ["choking", "Choking airway obstruction", "choking|choke|food stuck|اختناق|شرقة|شرق|مخنوق|لقمة واقفة"],
  ["severe-bleeding", "Severe bleeding", "severe bleeding|heavy bleeding|bleeding|blood loss|نزيف|بينزف|نزف|دم كتير"],
  ["burns", "Burns", "burns|burn|burned|scald|حرق|حروق|اتحرق|محروق"],
  ["seizure", "Seizure", "seizure|convulsion|convulsions|epilepsy|shaking on the floor|تشنج|تشنجات|صرع|نوبة صرع"],
  ["stroke", "Stroke", "stroke|face droop|slurred speech|سكتة دماغية|جلطة دماغية|جلطة المخ|ميل الوجه"],
  ["heart-attack", "Heart attack", "heart attack|chest pain|نوبة قلبية|ألم الصدر|وجع الصدر|جلطة قلبية"],
  ["fainting", "Fainting and unresponsiveness", "fainting|fainted|faint|unresponsive|unconscious|collapse|اغماء|إغماء|مغمى|فاقد الوعي|فقد الوعي"],
  ["severe-allergic-reaction", "Severe allergic reaction", "anaphylaxis|severe allergy|allergic reaction|تورم الحلق|حساسية شديدة|حساسية مفرطة|تحسس شديد"],
  ["fractures", "Fracture", "fracture|fractures|broken bone|كسر|كسور|اتكسر"],
  ["poisoning", "Poisoning", "poisoning|poison|overdose|تسمم|سم|جرعة زائدة"],
  ["diabetic-emergency", "Diabetic emergency", "diabetic emergency|low blood sugar|hypoglycemia|hypoglycaemia|هبوط السكر|انخفاض السكر|نقص السكر"],
  ["heat-stroke", "Heat stroke", "heat stroke|heatstroke|ضربة شمس|ضربة الشمس|ضربة حرارة|الإجهاد الحراري"],
  ["drowning", "Drowning", "drowning|drowned|غرق|بيغرق|غريق"],
  ["nosebleed", "Nosebleed", "nosebleed|nose bleed|bleeding nose|nose bleeding|nose is bleeding|رعاف|للرعاف|نزيف الأنف|لنزيف الأنف|نزيف من الأنف|دم من الأنف|نزيف من المناخير"],
];

export function normalizedWords(value) {
  return String(value ?? "").normalize("NFKC").toLowerCase()
    .replace(/\p{M}/gu, "").replace(/\u0640/gu, "")
    .replace(/[أإآٱ]/gu, "ا").replace(/ى/gu, "ي").replace(/ة/gu, "ه")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/(^| )(?:وال|بال|لل|ال)(?=[\p{Script=Arabic}]{3})/gu, "$1").trim();
}

function topicFor(text) {
  const source = " " + normalizedWords(text) + " ";
  let best = null;
  let score = 0;
  for (const [topic, label, aliases] of TOPICS) {
    for (const name of aliases.split("|")) {
      const phrase = normalizedWords(name);
      if (source.includes(" " + phrase + " ") && phrase.length > score) {
        best = { topic, label };
        score = phrase.length;
      }
    }
  }
  return best;
}

const STOP = new Set("a about an are can did do for from has have how i is it me my of on or please that the this to was what when where which who will with you your patient recorded medical في ما ماذا من عن علي هل هذا هذه عند انا هو هي كيف يعني".split(" "));
const words = (value) => new Set(normalizedWords(value).split(" ").filter((s) => s.length > 1 && !STOP.has(s)));
const languageFor = (language) => language === "mixed" || String(language).toLowerCase().startsWith("ar") ? "ar" : "en";
const isReviewed = (value) => ["reviewed", "approved", "physician_reviewed"].includes(value);

function lexicalScore(query, row) {
  const tags = Array.isArray(row.tags) ? row.tags.filter((tag) => typeof tag === "string") : [];
  // Rank by curated tags/title, not by unreviewed or long guideline prose.
  const haystack = words([row.topic, row.section, ...tags].join(" "));
  const matches = [...query].filter((word) => haystack.has(word)).length;
  return query.size && haystack.size ? matches / Math.sqrt(query.size * haystack.size) : 0;
}

function reference(row) {
  return {
    id: row.id, topic: row.topic, language: row.language, source: row.source,
    section: row.section, url: row.url, reviewStatus: row.reviewStatus,
  };
}

function hit(row, score) {
  return { ...reference(row), text: row.text, score };
}

function topicMatch(row, known) {
  if (!known || !row.topic) return false;
  return normalizedWords(row.topic) === normalizedWords(known.topic);
}

/** Rank review-approved scoped sources. A user's free text never leaves the server. */
export async function retrieveGuidelines(message, {
  language = "en", scope = "public-first-aid", limit = 5, allowExternalEmbedding = false,
} = {}) {
  const known = topicFor(typeof message === "string" ? message.slice(0, 1000) : "");
  const empty = { hits: [], references: [], topic: known?.topic ?? null, mode: "keyword", degraded: false };
  if (scope !== "public-first-aid" && scope !== "doctor-navigation") return empty;
  const take = Math.min(5, Math.max(1, Number.isInteger(limit) ? limit : 5));
  const targetLanguage = languageFor(language);
  const { items } = await getStore().query("guidelineChunks", {
    where: [{ field: "scope", op: "==", value: scope }],
    limit: 200,
  });
  const query = words(message);
  const lexical = items
    .filter((row) => (row.language === "en" || row.language === "ar") && row.source && row.section)
    .map((row) => ({ row, score: topicMatch(row, known) ? 1 : lexicalScore(query, row) }))
    .filter(({ row, score }) => score > 0 && (scope !== "public-first-aid" || topicMatch(row, known)))
    .sort((a, b) => Number(b.row.language === targetLanguage) - Number(a.row.language === targetLanguage) || b.score - a.score);
  const references = lexical
    .filter(({ row }) => isReviewed(row.reviewStatus) || row.reviewStatus === "needs_physician_review")
    .slice(0, take).map(({ row }) => reference(row));

  // First-aid output stays on the recognized topic; never suggest a neighboring
  // procedure because a vector happened to be close. The public caller can
  // separately verify reference metadata against its bundled source inventory.
  const eligible = items.filter((row) => isReviewed(row.reviewStatus)
    && typeof row.text === "string" && row.text.length > 0 && row.source && row.section
    && ["ar", "en"].includes(row.language)
    && (scope !== "public-first-aid" || topicMatch(row, known)));
  const keywordHits = lexical
    .filter(({ row }) => eligible.includes(row)).slice(0, take)
    .map(({ row, score }) => hit(row, score));
  const fallback = { ...empty, hits: keywordHits, references };
  if (!allowExternalEmbedding || !known || llmMode() !== "gemini") return fallback;

  const { model, dimensions } = embeddingDescriptor();
  const candidates = eligible.filter((row) => row.embeddingModel === model
    && row.embeddingDimensions === dimensions && Array.isArray(row.embedding)
    && row.embedding.length === dimensions && row.embedding.every(Number.isFinite));
  if (!candidates.length) return fallback;
  try {
    // This allowlisted topic label contains no message text or patient fields.
    const [vector] = await embed([known.label]);
    if (!Array.isArray(vector) || vector.length !== dimensions || !vector.every(Number.isFinite)) {
      return { ...fallback, degraded: true };
    }
    const matches = candidates.map((row) => hit(row, cosine(vector, row.embedding)))
      .filter(({ score }) => Number.isFinite(score) && score >= 0.35)
      .sort((a, b) => Number(b.language === targetLanguage) - Number(a.language === targetLanguage) || b.score - a.score)
      .slice(0, take);
    return matches.length ? { ...fallback, mode: "embedding", hits: matches } : fallback;
  } catch {
    return { ...fallback, degraded: true };
  }
}
