// Suggestions for the reviewer, never patient matching or automatic publication.
export function cleanDocumentText(text) {
  return String(text || "").normalize("NFKC")
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\u200b\u200c\ufeff]|\u200d/g, "")
    .replace(/[\u0660-\u0669]/g, (d) => d.charCodeAt(0) - 1632)
    .replace(/[\u06f0-\u06f9]/g, (d) => d.charCodeAt(0) - 1776)
    .replace(/\u066b/g, ".");
}

const NAME_LABEL = /^(?:patient(?: name)?|name|(?:اسم )?المريض(?:ة)?)[ :\t-]+/iu;
const ANY_NAME_LABEL = /(?:\bpatient(?: name)?\b|\bname\b|(?:اسم )?المريض(?:ة)?)[ :\t-]+/iu;
const DATE_LABEL = /(?:\bdate\b|التاريخ|تاريخ)[ :\t-]+/iu;
const BIRTH_LABEL = /(?:\bdob\b|\bbirth\b|الميلاد)/iu;

export function unambiguousDocumentDate(value) {
  if (!/^\d{1,4}([./-])\d{1,2}\1\d{1,4}$/.test(value || "")) return null;
  const [a, b, c] = value.split(/[./-]/);
  const [year, month, day] = a.length === 4 ? [a, b, c]
    : c.length === 4 && Number(a) > 12 ? [c, b, a]
    : c.length === 4 && Number(b) > 12 ? [c, a, b] : [];
  if (!year || day.length > 2 || Number(year) < 1) return null;
  const iso = [year, month.padStart(2, "0"), day.padStart(2, "0")].join("-");
  const date = new Date(iso + "T00:00:00.000Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : null;
}

export function documentFieldReview(text, { confidence = null, threshold = 80 } = {}) {
  const names = new Map();
  const dates = new Set();
  let sawName = false;
  let sawDate = false;
  for (const source of cleanDocumentText(text).split(/\r?\n/)) {
    const line = source.trim();
    if (ANY_NAME_LABEL.test(line)) sawName = true;
    if (NAME_LABEL.test(line)) {
      const name = line.replace(NAME_LABEL, "").split(DATE_LABEL)[0].trim();
      // Do not turn an unreadable fragment into a patient's name.
      if (name.length <= 100 && (name.match(/\p{L}/gu) || []).length >= 2 && !/\d/.test(name)) {
        names.set(name.toLowerCase().replace(/\s+/g, " "), name);
      }
    }
    if (!BIRTH_LABEL.test(line) && DATE_LABEL.test(line)) {
      sawDate = true;
      const raw = line.split(DATE_LABEL)[1]?.match(/^\d{1,4}[./-]\d{1,2}[./-]\d{1,4}(?!\d)/)?.[0];
      const date = unambiguousDocumentDate(raw);
      // Preserve a failed parse as disagreement rather than picking one header.
      dates.add(date);
    }
  }
  const patientName = names.size === 1 ? names.values().next().value : null;
  const date = dates.size === 1 ? dates.values().next().value : null;
  const assess = (value, seen) => value
    ? (Number.isFinite(confidence) && confidence < threshold ? "uncertain" : "detected")
    : seen ? "uncertain" : "missing";
  return {
    fields: { patientName, date },
    fieldStatus: { patientName: assess(patientName, sawName), date: assess(date, sawDate) },
  };
}

export function documentFields(text) {
  return documentFieldReview(text).fields;
}
