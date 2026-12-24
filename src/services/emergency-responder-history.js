/** Per-dialog opaque continuation. No chat transcript database, browser storage, or cross-replica cache.
 * Uses the application's existing authenticated encryption primitives and deployment key.
 */
import { encryptBytes, decryptBytes } from "./file-storage.service.js";
import { httpError } from "../utils/http-error.js";

const prefix = "er1";
const MAX_HISTORY_BYTES = 12000;
export const MAX_CONTINUATION = 24000;
const MAX_PAIRS = 8;
const invalid = () => httpError(409, "Emergency conversation changed or expired. Open the Emergency ID again.");

export function readResponderHistory(id, access) {
  if (id === undefined) return [];
  if (typeof id !== "string" || !id.length || id.length > MAX_CONTINUATION) throw invalid();
  try {
    const parts = id.split(".");
    if (parts.length !== 4 || parts[0] !== prefix || !parts.slice(1).every(p => /^[A-Za-z0-9_-]+$/u.test(p))) throw invalid();
    const [iv, tag, ciphertext] = parts.slice(1).map(p => Buffer.from(p, "base64url"));
    if (iv.length !== 12 || tag.length !== 16) throw invalid();
    const info = JSON.parse(decryptBytes({iv, tag, ciphertext}).toString("utf8"));
    if (info.purpose !== "onemed-emergency-dialog-v1" || info.binding !== access.binding ||
        info.stamp !== access.stamp || !Number.isFinite(info.expires) || info.expires <= Date.now() ||
        !Array.isArray(info.turns) || info.turns.length % 2 || info.turns.length > MAX_PAIRS * 2 ||
        !info.turns.every(s => typeof s === "string")) throw invalid();
    return info.turns;
  } catch { throw invalid(); }
}

export function sealResponderHistory(history, access, question, answer) {
  let turns = [...history, question, answer].slice(-MAX_PAIRS * 2);
  while (turns.length > 2 && Buffer.byteLength(JSON.stringify(turns), "utf8") > MAX_HISTORY_BYTES) turns = turns.slice(2);
  // Preserve the latest observations even if an unusually long model answer consumed the budget.
  while (Buffer.byteLength(JSON.stringify(turns), "utf8") > MAX_HISTORY_BYTES) {
    turns[turns.length - 1] = turns.at(-1).slice(0, Math.max(0, Math.floor(turns.at(-1).length * .8)));
  }
  const value = { purpose: "onemed-emergency-dialog-v1", binding: access.binding, stamp: access.stamp,
    expires: Math.min(Date.now() + 15 * 60000, access.expiresAt), turns };
  const {iv, tag, ciphertext} = encryptBytes(Buffer.from(JSON.stringify(value)));
  return [prefix, ...[iv,tag,ciphertext].map(b => b.toString("base64url"))].join(".");
}
