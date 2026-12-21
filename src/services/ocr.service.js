import { createWorker } from "tesseract.js";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { env } from "../config/env.js";
import { httpError } from "../utils/http-error.js";
import { cleanDocumentText } from "./document-text.js";

// Tesseract runs locally; only its language resources need preparation.
const DEFAULT_LANG = process.env.TESSERACT_LANG || "ara+eng";
const CACHE_PATH = process.env.TESSERACT_CACHE_PATH || path.join(os.tmpdir(), "onemed-tesseract");
const MAX_PIXELS = 20_000_000;
const MAX_PENDING = 6;
const TIME_LIMIT_MS = 25_000;
const LANGS = ["eng", "ara", "ara+eng", "eng+ara"];
const IMAGE = /^(89504e470d0a1a0a|ffd8ff|52494646........57454250|424d|49492a00|4d4d002a)/;
const unavailable = () => httpError(503, "Document reading is busy or took too long. Retry or enter the values manually.");

let current = null;
let queue = Promise.resolve();
let pending = 0;

export function assertDocumentBytes(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw httpError(400, "The document is empty.");
  if (buffer.length > env.uploadMaxBytes) throw httpError(413, "The document exceeds the upload size limit.");
}

function dimensions(buffer, signature) {
  if (signature.startsWith("89504e470d0a1a0a") && buffer.length >= 24) {
    return [buffer.readUInt32BE(16), buffer.readUInt32BE(20)];
  }
  if (!signature.startsWith("ffd8ff")) return null;
  for (let pos = 2; pos + 4 < buffer.length;) {
    if (buffer[pos++] !== 0xff) break;
    while (buffer[pos] === 0xff) pos++;
    const marker = buffer[pos++];
    if (marker === 0xda || marker === 0xd9 || pos + 2 > buffer.length) break;
    const size = buffer.readUInt16BE(pos);
    if (size < 2 || pos + size > buffer.length) break;
    if (size >= 7 && marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return [buffer.readUInt16BE(pos + 5), buffer.readUInt16BE(pos + 3)];
    }
    pos += size;
  }
  return null;
}

async function buildWorker(lang) {
  await mkdir(CACHE_PATH, { recursive: true });
  return new Promise((resolve, reject) => {
    const options = { cachePath: CACHE_PATH, errorHandler: reject };
    createWorker(lang, 1, options).then(resolve, reject);
  });
}

async function dispose(state) {
  if (!state) return;
  if (current === state) current = null;
  const worker = await state.worker.catch(() => null);
  if (worker) await worker.terminate().catch(() => {});
}

function workerState(lang) {
  if (current?.lang !== lang) {
    void dispose(current);
    current = { lang, worker: buildWorker(lang) };
  }
  return current;
}

function readResult(data, lang) {
  return {
    text: String(data.text || "").trim(),
    confidence: Number.isFinite(data.confidence) ? Math.round(Math.min(100, Math.max(0, data.confidence))) : null,
    lang,
  };
}

function numberTokens(text) {
  return (cleanDocumentText(text).match(/[+-]?\d+(?:[.,]\d+)*/g) || []).join(" ");
}

async function contrastText(worker, buffer, signal, lang) {
  const image = await loadImage(buffer);
  if (signal.aborted || !image.width || !image.height || image.width * image.height > MAX_PIXELS) return null;
  const canvas = createCanvas(image.width, image.height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, image.width, image.height);
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, image.width, image.height);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const gray = 0.299 * pixels.data[i] + 0.587 * pixels.data[i + 1] + 0.114 * pixels.data[i + 2];
    const corrected = (gray - 128) * 1.4 + 155;
    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = corrected;
  }
  ctx.putImageData(pixels, 0, 0);
  if (signal.aborted) return null;
  const { data } = await worker.recognize(canvas.toBuffer("image/png"));
  return readResult(data, lang);
}

async function readImage(buffer, { lang, size, remaining }) {
  let timer;
  let state;
  const stop = new AbortController();
  const work = async () => {
    try {
      state = workerState(lang);
      if (stop.signal.aborted) {
        void dispose(state);
        throw unavailable();
      }
      const worker = await state.worker.catch(() => { throw unavailable(); });
      if (stop.signal.aborted) throw unavailable();
      const { data } = await worker.recognize(buffer);
      const result = readResult(data, lang);
      // For Arabic/mixed low-confidence pages, compare one bounded contrast pass.
      // Do not replace the first pass if the numeric tokens change.
      if (!stop.signal.aborted && size && size[0] * size[1] <= 9_000_000
          && lang.includes("ara") && result.confidence !== null && result.confidence < 90
          && /[\p{Script=Arabic}]/u.test(result.text)) {
        try {
          const alternative = await contrastText(worker, buffer, stop.signal, lang);
          if (alternative?.confidence >= result.confidence + 3
              && numberTokens(alternative.text) === numberTokens(result.text)) return alternative;
        } catch {
          void dispose(state);
        }
      }
      return result;
    } catch (error) {
      void dispose(state);
      if (stop.signal.aborted || error?.status === 503) throw unavailable();
      throw httpError(422, "No readable image. Retry with a clearer image or enter the values manually.");
    }
  };
  try {
    return await Promise.race([
      work(),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          stop.abort();
          void dispose(state);
          reject(unavailable());
        }, remaining);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function extractText(buffer, { lang = DEFAULT_LANG, timeoutMs = TIME_LIMIT_MS } = {}) {
  assertDocumentBytes(buffer);
  if (!LANGS.includes(lang)) throw httpError(400, "Unsupported OCR language.");
  const signature = buffer.subarray(0, 12).toString("hex");
  if (!IMAGE.test(signature)) throw httpError(400, "Use a valid PNG, JPEG, WebP, BMP or TIFF image.");
  const size = dimensions(buffer, signature);
  if (size && (size[0] <= 0 || size[1] <= 0)) throw httpError(400, "The image has invalid dimensions.");
  if (size && size[0] * size[1] > MAX_PIXELS) throw httpError(413, "The image exceeds the supported pixel size.");
  if (pending >= MAX_PENDING) throw unavailable();
  const expires = performance.now() + Math.min(timeoutMs, TIME_LIMIT_MS);
  pending++;
  const job = queue.then(() => {
    const remaining = expires - performance.now();
    if (remaining <= 0) throw unavailable();
    return readImage(buffer, { lang, size, remaining });
  });
  queue = job.catch(() => {});
  try {
    return await job;
  } finally {
    pending--;
  }
}

export async function terminateOcr() {
  await queue;
  await dispose(current);
}

export { DEFAULT_LANG };
