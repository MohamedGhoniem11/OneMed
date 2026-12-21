import { createCanvas } from "@napi-rs/canvas";
import PDFDocument from "pdfkit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createWorker } from "tesseract.js";
import { assertDocumentBytes, extractText, terminateOcr } from "../../src/services/ocr.service.js";
import { extractPdfText } from "../../src/services/pdf.service.js";

vi.mock("tesseract.js", () => ({ createWorker: vi.fn() }));
vi.mock("../../src/config/env.js", () => ({ env: { uploadMaxBytes: 100_000 } }));

const image = () => {
  const canvas = createCanvas(64, 64);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, 64, 64);
  return canvas.toBuffer("image/png");
};

function workerWith(recognize = vi.fn()) {
  const worker = { recognize, terminate: vi.fn().mockResolvedValue(undefined) };
  createWorker.mockResolvedValue(worker);
  return worker;
}

function pages(n) {
  const doc = new PDFDocument({ autoFirstPage: false, size: [144, 96], margin: 0 });
  const data = [];
  doc.on("data", (chunk) => data.push(chunk));
  const output = new Promise((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(data)));
    doc.on("error", reject);
  });
  for (let i = 0; i < n; i++) doc.addPage();
  doc.end();
  return output;
}

afterEach(async () => {
  await terminateOcr();
  vi.resetAllMocks();
});

describe("local document limits and OCR lifecycle", () => {
  it("rejects empty, unsupported and oversized documents before starting OCR", async () => {
    await expect(extractText(Buffer.alloc(0))).rejects.toMatchObject({ status: 400 });
    await expect(extractText(Buffer.from("synthetic text"))).rejects.toMatchObject({ status: 400 });
    expect(() => assertDocumentBytes(Buffer.alloc(100_001))).toThrow(/upload size limit/);
    expect(createWorker).not.toHaveBeenCalled();
  });

  it("does not replace numeric fields when contrast OCR disagrees", async () => {
    const recognize = vi.fn()
      .mockResolvedValueOnce({ data: { confidence: 70, text: "المريض: سارة علي\nGlucose 15 mg/dL" } })
      .mockResolvedValueOnce({ data: { confidence: 96, text: "المريض: سارة علي\nGlucose 51 mg/dL" } });
    workerWith(recognize);
    const result = await extractText(image());
    expect(recognize).toHaveBeenCalledTimes(2);
    expect(result.text).toContain("Glucose 15 mg/dL");
    expect(result.confidence).toBe(70);
  });

  it("returns a retryable deadline and allows the next OCR request", async () => {
    const blockedWorker = workerWith(vi.fn(() => new Promise(() => {})));
    await expect(extractText(image(), { timeoutMs: 25 })).rejects.toMatchObject({ status: 503 });
    await vi.waitFor(() => expect(blockedWorker.terminate).toHaveBeenCalled());
    workerWith(vi.fn().mockResolvedValue({ data: { confidence: 96, text: "Synthetic text" } }));
    await expect(extractText(image())).resolves.toMatchObject({ text: "Synthetic text", confidence: 96 });
  });

  it("does not partially parse a PDF that exceeds the page cap", async () => {
    const pdf = await pages(11);
    // The production page limit is independent of the normal upload byte cap.
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    await expect(extractPdfText(pdf)).rejects.toMatchObject({ status: 413, message: expect.stringContaining("at most 10 pages") });
    expect(createWorker).not.toHaveBeenCalled();
  });
});
