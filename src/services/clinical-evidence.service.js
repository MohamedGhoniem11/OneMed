import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";
import { canReadPatient, loadAffiliation, mayIncludePrescriptions } from "../middleware/consent.js";
import { generate, llmMode } from "./llm.service.js";
import { normalizedWords } from "./guideline-retrieval.service.js";

const MAX_RECORDS = 30;
const MAX_EVIDENCE = 80;
const KNOWN_LABELS = {
  hba1c: "HbA1c", glucose: "Glucose", glucose_fasting: "Fasting glucose",
  systolic: "Systolic", diastolic: "Diastolic", ldl: "LDL", hdl: "HDL",
  total_cholesterol: "Total cholesterol", hemoglobin: "Hemoglobin",
  creatinine: "Creatinine", wbc: "WBC", platelet_count: "Platelet count",
};

const TEXT = {
  en: {
    header: "Recorded chart evidence",
    empty: "There is not enough published chart information to answer that.",
    clarify: "Which recorded lab value, allergy, prescription list or date range do you want to review?",
    retry: "The AI service is temporarily unavailable. The recorded evidence below is still available. Please retry.",
    disclaimer: "Decision-support only. Not medical advice. The treating doctor remains responsible for clinical decisions.",
    dates: "Evidence dates", unknownDate: "Date not recorded",
    allergy: "Recorded allergy", measurement: "Published measurement", prescription: "Confirmed prescription",
    profileSource: "Patient profile (reported information)", recordSource: "Published clinical record",
    prescriptionSource: "Confirmed prescription",
    recordedFlag: "recorded flag",
    flags: { high: "high", low: "low", abnormal: "abnormal", critical: "critical" },
  },
  ar: {
    header: "البيانات المسجّلة في الملف الطبي",
    empty: "لا توجد معلومات منشورة كافية في الملف الطبي للإجابة.",
    clarify: "ما نتيجة التحليل أو الحساسية أو قائمة الوصفات أو الفترة التي تريد مراجعتها؟",
    retry: "تعذّر الاتصال بخدمة الذكاء الاصطناعي. البيانات المسجّلة ما زالت متاحة. يرجى إعادة المحاولة.",
    disclaimer: "هذا لدعم القرار فقط وليس نصيحة طبية. يظل الطبيب المعالج مسؤولًا عن القرارات السريرية.",
    dates: "تواريخ البيانات", unknownDate: "التاريخ غير مسجّل",
    allergy: "حساسية مسجّلة", measurement: "قياس منشور", prescription: "وصفة مؤكّدة",
    profileSource: "ملف المريض (معلومات أبلغ عنها المريض)", recordSource: "سجل طبي منشور",
    prescriptionSource: "وصفة مؤكّدة",
    recordedFlag: "العلامة المسجّلة",
    flags: { high: "مرتفع", low: "منخفض", abnormal: "غير طبيعي", critical: "حرج" },
  },
};

export function clinicalLanguage(message, hint) {
  return /\p{Script=Arabic}/u.test(typeof message === "string" ? message : "")
    || String(hint || "").toLowerCase().startsWith("ar") || hint === "mixed" ? "ar" : "en";
}

export const clinicalCopy = (language) => TEXT[language === "ar" ? "ar" : "en"];

function cleanText(value, limit = 100) {
  return typeof value === "string" ? value.replace(/[\p{C}<>\r\n]/gu, " ").trim().slice(0, limit) : "";
}

function dateOnly(value) {
  if (!value || (typeof value !== "string" && !(value instanceof Date))) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : null;
}

function storedNumber(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^-?\d+(?:\.\d+)?$/.test(value.trim()) && Number.isFinite(Number(value))) return value.trim();
  return null;
}

function storedMeasurements(record) {
  const arrays = Array.isArray(record.values) ? record.values : record.data?.values;
  const rows = Array.isArray(arrays) ? arrays : Object.entries(record.data || {})
    .map(([key, value]) => ({
      ...(value && typeof value === "object" ? value : { value }),
      name: Object.hasOwn(KNOWN_LABELS, key) ? KNOWN_LABELS[key] : key,
    }));
  return rows.flatMap((row) => {
    const label = cleanText(row?.name);
    const value = storedNumber(row?.value);
    if (!label || value === null) return [];
    return [{
      type: "measurement", label, value, unit: cleanText(row?.unit, 32),
      flag: ["high", "low", "abnormal", "critical"].includes(row?.flag) ? row.flag : null,
      date: dateOnly(record.observedAt),
    }];
  }).slice(0, 6);
}

function isPublished(record) {
  return record?.reviewed === true && record.status !== "needs_review"
    && (record.lifecycle == null || record.lifecycle === "accessible");
}

export async function authorizeClinicalAssistant(req, patientId) {
  if (req.user?.role !== "doctor") throw httpError(403, "Doctor role required for this assistant");
  if (typeof patientId !== "string" || !patientId.trim()) throw httpError(400, "patientId is required");
  // Re-resolve the actual clinician and affiliation so non-HTTP callers and
  // long-running provider requests do not carry a stale permission decision.
  await loadAffiliation(req);
  await canReadPatient(req, patientId, { scope: "records" });
  req.patientId = patientId;
}

export async function readClinicalEvidence(req, patientId, { includeRx = true } = {}) {
  await authorizeClinicalAssistant(req, patientId);
  const store = getStore();
  const hasRx = includeRx && await mayIncludePrescriptions(req, patientId);
  const patientFilter = [{ field: "patientId", op: "==", value: patientId }];
  const [patient, records, prescriptions] = await Promise.all([
    store.get("patients", patientId),
    store.query("records", {
      where: patientFilter, orderBy: [{ field: "observedAt", direction: "desc" }], limit: MAX_RECORDS,
    }),
    hasRx ? store.query("prescriptions", {
      where: [...patientFilter, { field: "status", op: "==", value: "confirmed" }],
      orderBy: [{ field: "createdAt", direction: "desc" }], limit: 12,
    }) : { items: [] },
  ]);
  if (!patient) throw httpError(404, "Patient not found");

  const allergyNames = Array.isArray(patient.allergies) ? patient.allergies.map((value) => cleanText(value)).filter(Boolean) : [];
  const allergies = [...new Set(allergyNames)].slice(0, 6)
    .map((label) => ({ type: "allergy", label, date: null }));
  const measurements = records.items.filter(isPublished).flatMap(storedMeasurements).slice(0, MAX_EVIDENCE);
  const medications = prescriptions.items.filter((rx) => rx.status === "confirmed")
    .flatMap((rx) => {
      const list = Array.isArray(rx.items) ? rx.items : Array.isArray(rx.medicines) ? rx.medicines : [];
      return list.map((m) => ({
        type: "prescription", label: cleanText(m?.name || m?.medicine_name),
        date: dateOnly(rx.confirmedAt) || dateOnly(rx.createdAt),
      })).filter(({ label }) => label);
    }).slice(0, 10);
  return [...allergies, ...measurements, ...medications];
}

const LAB_ALIASES = [
  ["hba1c|a1c|السكر التراكمي|سكر تراكمي", ["hba1c"]],
  ["blood pressure|ضغط الدم|ضغط", ["systolic", "diastolic"]],
  ["glucose|blood sugar|سكر الدم|سكر صايم", ["glucose"]],
  ["hemoglobin|haemoglobin|هيموجلوبين|هيموغلوبين", ["hemoglobin", "haemoglobin"]],
  ["cholesterol|كوليسترول", ["cholesterol", "ldl", "hdl"]],
  ["ldl", ["ldl"]], ["hdl", ["hdl"]], ["creatinine|كرياتينين", ["creatinine"]],
  ["calcium|كالسيوم", ["calcium"]],
];
const CATEGORY_ALIASES = [
  ["allergy", "allergy|allergies|allergic|حساسية|الحساسية"],
  ["prescription", "prescriptions|prescription|medications|medicines|medicine list|الأدوية|ادوية|وصفة|وصفات|العلاج المسجل"],
  ["measurement", "lab|labs|test result|test results|measurements|observations|trend|vitals|تحاليل|تحليل|نتايج|نتائج|قياسات"],
];
const MATCH_SUMMARY = "summary|summarise|summarize|overview|timeline|chart|history|ملخص|لخص|سجل|مراجعة الملف";

function matches(text, aliases) {
  return aliases.split("|").some((alias) => text.includes(" " + normalizedWords(alias) + " "));
}

export function clinicalIntent(text) {
  const normalized = " " + normalizedWords(text) + " ";
  const lab = LAB_ALIASES.find(([aliases]) => matches(normalized, aliases));
  const categories = CATEGORY_ALIASES.filter(([, aliases]) => matches(normalized, aliases)).map(([kind]) => kind);
  if (lab && !categories.includes("measurement")) categories.push("measurement");
  const overview = matches(normalized, MATCH_SUMMARY);
  return { overview, categories, measures: lab?.[1] || [] };
}

export function selectEvidence(evidence, intent) {
  const rows = evidence.filter((item) => {
    if (intent.categories.length && !intent.categories.includes(item.type)) return false;
    if (!intent.overview && !intent.categories.length) return false;
    if (item.type === "measurement" && intent.measures.length) {
      const label = normalizedWords(item.label);
      return intent.measures.some((measure) => label.includes(measure));
    }
    return true;
  });
  if (intent.overview && !intent.categories.length) {
    return ["allergy", "measurement", "prescription"].flatMap((kind) => {
      const group = rows.filter((row) => row.type === kind);
      if (kind === "measurement") return [...group].sort((a, b) => Number(Boolean(b.flag)) - Number(Boolean(a.flag))).slice(0, 6);
      return group.slice(0, 4);
    });
  }
  return rows.slice(0, 10);
}

/** Provider may reorder generic keys. It never authors or sees clinical data. */
export async function orderEvidence(evidence, { useModel = true } = {}) {
  if (!useModel || !evidence.length || llmMode() !== "gemini") return { evidence, mode: "recorded", degraded: false };
  const catalog = evidence.map((item, i) => ({ key: "e" + (i + 1), kind: item.type }));
  try {
    const { text, mode } = await generate({
      system: "Order these generic categories for a chart inventory. Return JSON only: an array of all the provided keys exactly once. Do not add any entries.",
      prompt: JSON.stringify({ catalog }),
      maxOutputTokens: 320,
    });
    if (typeof text !== "string" || text.length > 1024) throw new Error("Unexpected selection");
    const selection = JSON.parse(text);
    if (!Array.isArray(selection) || selection.length !== catalog.length
        || new Set(selection).size !== catalog.length
        || !selection.every((id) => catalog.some(({ key }) => key === id))) {
      throw new Error("Unexpected selection");
    }
    return { evidence: selection.map((id) => evidence[Number(id.slice(1)) - 1]), mode, degraded: false };
  } catch {
    return { evidence, mode: "fallback", degraded: true };
  }
}

export function presentClinicalEvidence(items, language) {
  const copy = clinicalCopy(language);
  const evidence = items.map((item) => ({
    ...item,
    source: item.type === "measurement" ? copy.recordSource : item.type === "prescription" ? copy.prescriptionSource : copy.profileSource,
  }));
  const dates = evidence.map((item) => item.date).filter(Boolean).sort();
  const dateRange = { from: dates[0] || null, to: dates.at(-1) || null };
  const sources = [...new Set(evidence.map((item) => item.source + (item.date ? " (" + item.date + ")" : "")))];
  if (!evidence.length) return { text: copy.empty, dateRange, sources, evidence };
  const lines = [copy.header + ":"];
  if (dateRange.from) {
    lines.push(copy.dates + ": " + dateRange.from + (dateRange.to !== dateRange.from ? " – " + dateRange.to : ""));
  } else {
    lines.push(copy.unknownDate + ".");
  }
  for (const fact of evidence) {
    const date = fact.date ? " (" + fact.date + ")" : "";
    const value = fact.value != null ? ": " + fact.value + (fact.unit ? " " + fact.unit : "") : "";
    const flag = fact.flag ? " — " + copy.recordedFlag + ": " + copy.flags[fact.flag] : "";
    lines.push("• " + copy[fact.type] + ": " + fact.label + value + flag + date);
  }
  return { text: lines.join("\n"), dateRange, sources, evidence };
}
