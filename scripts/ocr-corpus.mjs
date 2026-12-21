// Generate and measure only invented fixture documents with the production local readers.
import { createCanvas } from "@napi-rs/canvas";
import PDFDocument from "pdfkit";
import { access, mkdtemp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { extractText, terminateOcr } from "../src/services/ocr.service.js";
import { extractPdfText } from "../src/services/pdf.service.js";
import { cleanDocumentText, documentFields } from "../src/services/document-text.js";
import { normalizeOcrText } from "../src/services/normalization.service.js";
import { parse } from "../src/services/prescription.parser.js";

export async function requireLocalLanguages() {
  const cache = process.env.TESSERACT_CACHE_PATH || join(tmpdir(), "onemed-tesseract");
  const langs = new Set(["ara", "eng", ...(process.env.TESSERACT_LANG || "ara+eng").split("+")]);
  try {
    await Promise.all([...langs].map((language) => access(join(cache, language + ".traineddata"))));
  } catch {
    throw new Error("OCR accuracy requires cached Arabic and English model files; the benchmark does not download them.");
  }
}

function scan(lines, style = "scan") {
  const width = style === "poor" ? 600 : 1440;
  const canvas = createCanvas(width, width / 2);
  const ctx = canvas.getContext("2d");
  ctx.scale(width / 1440, width / 1440);
  ctx.fillStyle = style === "poor" ? "#ddd" : "#fff";
  ctx.fillRect(0, 0, 1440, 720);
  if (style === "phone") {
    const gradient = ctx.createLinearGradient(0, 0, 1440, 720);
    gradient.addColorStop(0, "#d0c8be");
    gradient.addColorStop(1, "#ffffff");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 1440, 720);
    ctx.rotate(0.025);
  }
  ctx.fillStyle = style === "poor" ? "#686868" : "#111";
  ctx.font = "52px Arial";
  lines.forEach((line, i) => ctx.fillText(line, 90, 140 + i * 120));
  return canvas.toBuffer("image/jpeg", style === "poor" ? 25 : 90);
}

async function pdf(pages) {
  const doc = new PDFDocument({ size: [576, 288], margin: 0, autoFirstPage: false });
  const chunks = [];
  doc.on("data", (chunk) => chunks.push(chunk));
  const result = new Promise((resolve, reject) => {
    doc.once("end", () => resolve(Buffer.concat(chunks)));
    doc.once("error", reject);
  });
  for (const page of pages) {
    doc.addPage();
    if (Buffer.isBuffer(page)) doc.image(page, 0, 0, { width: 576 });
    else {
      if (page.image) doc.image(page.image, 0, 0, { width: 576 });
      (page.header || page).forEach((line, i) => doc.fontSize(21).text(line, 36, 42 + 48 * i));
    }
  }
  doc.end();
  return result;
}

const canonical = ["clean", "scan", "phone", "poor", "multipage", "arabic"];
const holdouts = ["arabic-scan", "overlay"];
const comparable = (value) => cleanDocumentText(value).toLowerCase().replace(/\s+/g, "");

function sample(kind, style) {
  const ar = style.startsWith("arabic");
  const mixed = style === "phone";
  const patient = ar || mixed ? "سارة علي" : "Mona Salem";
  const date = "2026-04-15";
  const lab = kind === "lab";
  const rows = lab
    ? (ar ? [["سكر", "95", "مجم/دل"], ["كولي", "82", "مجم/دل"]]
      : [["Glucose", "95", "mg/dL"], ["Hemoglobin", "14.2", "g/dL"]])
    : (ar ? [["باراسيتامول", "500 مجم"], ["أوميبرازول", "20 مجم"]]
      : [["Paracetamol", "500 mg"], ["Omeprazole", "20 mg"]]);
  const lines = [
    (ar || mixed ? "المريض: " : "Patient: ") + patient,
    (ar ? "التاريخ: " : "Date: ") + date, ...rows.map((row) => row.join(" ")),
  ];
  return { patient, date, rows, lines, lab, lang: ar ? "Arabic" : mixed ? "mixed" : "English" };
}

function medium(style, lines) {
  if (style === "clean") return pdf([lines]);
  if (style === "scan" || style === "arabic-scan") return pdf([scan(lines)]);
  if (style === "multipage") return pdf([lines.slice(0, 3), scan(lines.slice(3))]);
  if (style === "overlay") return pdf([{ header: lines.slice(0, 2), image: scan(["", "", ...lines.slice(2)]) }]);
  return scan(lines, style);
}

function score(want, result, totals) {
  const fields = documentFields(result.text);
  const actual = want.lab ? normalizeOcrText(result.text).data.values.map((v) => [v.name, v.value, v.unit])
    : parse(result.text).items.map((v) => [v.name, v.dose]);
  const missed = [];
  let count = 0;
  const check = (key, expected, observed) => {
    const stat = totals[key] ??= { correct: 0, total: 0 };
    stat.total++;
    count++;
    if (comparable(expected) === comparable(observed)) stat.correct++;
    else missed.push(key);
  };
  check("patient", want.patient, fields.patientName);
  check("date", want.date, fields.date);
  const keys = want.lab ? ["test", "value", "unit"] : ["medicine", "dose"];
  want.rows.forEach((row, i) => row.forEach((value, j) => check(keys[j], value, actual[i]?.[j])));
  return { correct: count - missed.length, count, extra: Math.max(0, actual.length - want.rows.length), missed };
}

export async function runCorpus() {
  await requireLocalLanguages();
  const folder = await mkdtemp(join(tmpdir(), "onemed-synthetic-ocr-"));
  const totals = {};
  let checked = 0, matched = 0, baselineMatches = 0, extraRows = 0, failed = 0;
  console.log("\nSynthetic field benchmark  |  language  |  exact fields  |  extra rows  |  local ms");
  try {
    for (const kind of ["prescription", "lab"]) {
      for (const style of [...canonical, ...holdouts]) {
        const want = sample(kind, style);
        const isPdf = !["phone", "poor", "arabic"].includes(style);
        const file = kind + "-" + style + (isPdf ? ".pdf" : ".jpg");
        const buffer = await medium(style, want.lines);
        await writeFile(join(folder, file), buffer, { flag: "wx", mode: 0o600 });
        const start = performance.now();
        let result;
        try {
          result = await (isPdf ? extractPdfText(buffer) : extractText(buffer));
        } catch {
          failed++;
          result = { text: "" };
        }
        const { correct, count, extra, missed } = score(want, result, totals);
        checked += count;
        matched += correct;
        if (canonical.includes(style)) baselineMatches += correct;
        extraRows += extra;
        console.log([file, want.lang, correct + "/" + count, extra, Math.round(performance.now() - start)].join(" | ")
          + (missed.length ? " | unmatched: " + missed.join(", ") : ""));
      }
    }
  } finally {
    await terminateOcr();
  }
  console.table(totals);
  console.log(matched + "/" + checked + " exact fields across 16 forms; canonical 12: " + baselineMatches + "/84; "
    + extraRows + " extra rows; " + failed + " read failures.");
  console.log("Generated fixture folder:", folder);
  return { matched, checked, baselineMatches, extraRows, failed };
}

const directRun = process.argv[1]?.replace(/\\/g, "/").endsWith("/scripts/ocr-corpus.mjs");
if (directRun) {
  const result = await runCorpus();
  if (result.baselineMatches < 83 || result.extraRows || result.failed) process.exitCode = 1;
}
