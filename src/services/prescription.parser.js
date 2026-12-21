import { cleanDocumentText } from "./document-text.js";
import { env } from "../config/env.js";

const HEADER =
  /^(?:dr\.?|doctor|clinic|hospital|center|centre|date|patient|name|diagnosis|address|phone|tel|rx|prescription|age|sex|gender|signature|notes?)\b/i;
const BULLET = /^\s*(?:\d{1,2}\s*[).:-]|[-•*·])\s*/;

const DOSE = /\b\d+(?:[.,]\d+)?\s*(?:mg|mcg|µg|ug|g|ml|cc|iu|units?|%|مجم|ملغ|ميكروغرام|مل|جم|وحدة)(?!\p{L})/iu;
const FREQ_X = /\b\d+\s*[x×]\s*\d+\b/i;
const FREQ_WORD =
  /\b(?:once daily|twice daily|three times daily|once a day|twice a day|every\s+\d+\s*(?:h|hr|hrs|hours?)|once|twice|thrice|daily|od|bd|bid|tds|tid|qid|qds|qhs|nocte|prn)\b/i;
const FREQ_AR = /(?:مرة|مرتين|ثلاث\s*مرات|يوميا|يومياً)/;
const DURATION = /\b\d+\s*(?:days?|weeks?|wks?|months?|d)\b/i;
const DURATION_AR = /لمدة\s*\d+/;

function earliestMatch(text, patterns) {
  let best = null;
  for (const re of patterns) {
    const m = re.exec(text);
    if (m && (best === null || m.index < best.index)) {
      best = { index: m.index, value: m[0].trim() };
    }
  }
  return best;
}

function cleanName(raw) {
  return raw
    .replace(/[\s\-–—:,.()]+$/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function parseLine(line) {
  const text = cleanDocumentText(line).replace(BULLET, "").trim();
  if (!text || text.length < 3 || !/[A-Za-z\u0600-\u06FF]/.test(text)) return null;

  const dose = earliestMatch(text, [DOSE]);
  const frequency = earliestMatch(text, [FREQ_X, FREQ_WORD, FREQ_AR]);
  const duration = earliestMatch(text, [DURATION, DURATION_AR]);

  const boundaries = [dose, frequency, duration]
    .filter(Boolean)
    .map((m) => m.index);
  const cut = boundaries.length ? Math.min(...boundaries) : text.length;
  const name = cleanName(text.slice(0, cut));

  if (!name) return null;

  const doseBefore = dose ? text.slice(0, dose.index).trimEnd() : "";
  const doseAfter = dose ? text.slice(dose.index + dose.value.length) : "";
  const unclearDose = !dose || /\d[.,\-\u2013\u2014]$/.test(doseBefore)
    || /^\s*[/\-\u2013\u2014]\s*\d/.test(doseAfter)
    || /^\d{1,3},\d{3}(?=\s|\p{L})/u.test(dose.value);
  return {
    name,
    dose: unclearDose ? "" : dose.value,
    frequency: frequency?.value || "",
    duration: duration?.value || "",
    notes: text,
    needsReview: unclearDose,
  };
}

export function parse(rawText, { confidence = null } = {}) {
  const items = [];
  const warnings = [];

  const lines = cleanDocumentText(rawText)
    .split(/\r?\n/)
    .map((l) => l.replace(/\u00a0/g, " ").trim())
    .filter(Boolean);

  const lowConfidence = Number.isFinite(confidence) && confidence < env.ocrConfidenceThreshold;
  for (const line of lines) {
    if (HEADER.test(line) || /^(?:(?:اسم )?المريض|التاريخ|تاريخ|وصفة|الطبيب|عيادة)/.test(line)) continue;
    const item = parseLine(line);
    if (!item) continue;
    items.push({ ...item, needsReview: item.needsReview || lowConfidence });
    if (item.needsReview) warnings.push("A dosage was missing or unclear. Verify it on the original.");
  }

  if (items.length === 0) warnings.push("No medicine lines detected in the document.");
  if (lowConfidence) {
    warnings.push(`Low OCR confidence (${confidence}%) - please verify the extracted text.`);
  }

  return { items, warnings };
}
