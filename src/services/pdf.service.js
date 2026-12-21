import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import { httpError } from "../utils/http-error.js";
import { assertDocumentBytes, extractText } from "./ocr.service.js";

const IMAGE_OPERATORS = new Set([
  OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject,
  OPS.paintImageXObjectRepeat, OPS.paintInlineImageXObjectGroup,
]);
const MAX_PDF_PAGES = 10;
const MAX_WORK_MS = 45_000;
const timeout = () => httpError(503, "Document reading took too long. Retry, split the document, or enter the values manually.");

async function readScan(page, canvasFactory, expires) {
  const size = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(5, 3000 / Math.max(size.width, size.height)) });
  const bitmap = canvasFactory.create(Math.ceil(viewport.width), Math.ceil(viewport.height));
  let timer;
  const render = page.render({ canvasContext: bitmap.context, viewport });
  try {
    await Promise.race([render.promise, new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(timeout());
        render.cancel();
      }, Math.max(1, expires - performance.now()));
    })]);
    const remaining = expires - performance.now();
    if (remaining <= 0) throw timeout();
    return await extractText(bitmap.canvas.toBuffer("image/png"), { timeoutMs: remaining });
  } finally {
    clearTimeout(timer);
    canvasFactory.destroy(bitmap);
  }
}

async function hasScannedContent(page, text) {
  if (!text) return true;
  // A short selectable header can cover a raster scan on the same page.
  // Keep digital text exact for fuller text layers, and review every result.
  if (text.length > 180) return false;
  const { fnArray } = await page.getOperatorList();
  return fnArray.some((op) => IMAGE_OPERATORS.has(op));
}

export async function extractPdfText(buffer) {
  assertDocumentBytes(buffer);
  if (buffer.subarray(0, 5).toString("latin1") !== "%PDF-") {
    throw httpError(400, "Not a valid PDF file.");
  }
  const task = getDocument({
    data: new Uint8Array(buffer), useSystemFonts: true, disableFontFace: true,
    isEvalSupported: false, maxImageSize: 24000000,
  });
  const expires = performance.now() + MAX_WORK_MS;
  try {
    const doc = await task.promise;
    if (doc.numPages > MAX_PDF_PAGES) throw httpError(413, "Split the PDF into files of at most 10 pages.");
    const pages = [];
    const scores = [];
    for (let i = 1; i <= doc.numPages; i++) {
      if (performance.now() >= expires) throw timeout();
      const page = await doc.getPage(i);
      try {
        const content = await page.getTextContent();
        const text = content.items.map((item) => (item.str || "") + (item.hasEOL ? "\n" : " ")).join("").trim();
        if (!(await hasScannedContent(page, text))) {
          pages.push(text);
          continue;
        }
        const scan = await readScan(page, doc.canvasFactory, expires);
        pages.push(scan.text || text);
        scores.push(scan.confidence ?? 0);
      } finally {
        page.cleanup();
      }
    }
    return {
      text: pages.join("\n").trim(), pages: doc.numPages,
      confidence: scores.length ? Math.min(...scores) : null,
      sourceFormat: scores.length ? "pdf_ocr" : "pdf",
    };
  } catch (error) {
    if (error?.status) throw error;
    throw httpError(422, "Could not read PDF. Try an unlocked PDF or a clear PNG or JPEG.");
  } finally {
    await task.destroy().catch(() => {});
  }
}
