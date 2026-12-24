import type { AssistantReply } from '../types';

export type ResponderLanguage = 'ar' | 'en';
export interface ResponderReply extends AssistantReply {
  language?: ResponderLanguage;
  /** Carried in memory only; never render, log or persist it. */
  continuationId?: string;
  references?: {source: string; title: string; url: string}[];
}
export type ResponderNotice = {text:string;language?:ResponderLanguage};
export class ResponderStreamError extends Error {
  constructor(readonly status: number, readonly retryable = status === 408 || status === 429 || (status >= 500 && status !== 501)) {
    super('The first-aid response was not completed.');
  }
}
const invalid = () => new ResponderStreamError(502);
const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const bounded = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const MAX_TEXT = 16_384;
const continuation = (v: unknown): v is string => bounded(v,24_000) && /^[\x21-\x7e]+$/.test(v);
const MAX_WIRE = 160_000;
const MAX_LINE = 65_536;
function finalReply(value: unknown): ResponderReply {
  if (!isRecord(value) || !bounded(value.text, MAX_TEXT) || !value.text.trim()) throw invalid();
  const result: ResponderReply = {text:value.text};
  if (value.continuationId !== undefined) {
    if (!continuation(value.continuationId)) throw invalid();
    result.continuationId = value.continuationId;
  }
  if (value.language === 'ar' || value.language === 'en') result.language = value.language;
  if (value.retryable === true) result.retryable = true;
  if (value.followUp === true) result.followUp = true;
  if (['High','Moderate','Low','Knowledge Gap'].includes(String(value.confidence))) result.confidence = value.confidence as AssistantReply['confidence'];
  if (bounded(value.error,1200)) result.error=value.error;
  for (const field of ['mode','scope','reviewStatus','disclaimer'] as const) {
    const v = value[field]; if (bounded(v, 1200)) result[field] = v;
  }
  if (Array.isArray(value.sources)) result.sources = value.sources.slice(0,8).filter((v): v is string => bounded(v,400));
  if (Array.isArray(value.references)) result.references = value.references.slice(0,8).flatMap(v =>
    isRecord(v) && bounded(v.source,120) && bounded(v.title,350) && bounded(v.url,800)
      ? [{source:v.source,title:v.title,url:v.url}] : []);
  return result;
}

/** Only the current message, locale and optional server-issued continuation. No client roles, card or browser transcript. */
export async function emergencyChatStream(token: string, message: string, language: ResponderLanguage,
  options: {signal: AbortSignal; continuationId?: string; onChunk: (text: string) => void; onNotice?: (notice:ResponderNotice) => void; onActivity?: () => void}): Promise<ResponderReply> {
  const base = (import.meta.env.VITE_API_URL as string) || '/api';
  const handle = options.continuationId;
  if (handle !== undefined && !continuation(handle)) throw invalid();
  const res = await fetch(base + '/emergency/' + encodeURIComponent(token) + '/chat/stream', {
    method:'POST', credentials:'omit', redirect:'error', referrerPolicy:'no-referrer', cache:'no-store',
    headers:{'Content-Type':'application/json', Accept:'application/x-ndjson'}, signal:options.signal,
    body:JSON.stringify({message,language,...(handle === undefined ? {} : {continuationId:handle})}),
  });
  return readEmergencyStream(res, options.onChunk, options.onNotice, options.onActivity);
}

export async function readEmergencyStream(res: Response, onChunk: (text: string) => void, onNotice?: (notice:ResponderNotice) => void, onActivity?: () => void): Promise<ResponderReply> {
  if (!res.ok) throw new ResponderStreamError(res.status);
  if (!res.body || res.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/x-ndjson') throw invalid();
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8', {fatal:true});
  let carry = '', written = 0, bytes = 0, frames = 0, answer: ResponderReply | undefined;
  let statusSeen = false;
  const readLine = (line: string) => {
    if (!line.trim()) return;
    if (answer || line.length > MAX_LINE || ++frames > 2048) throw invalid();
    let v: unknown;
    try { v = JSON.parse(line); } catch { throw invalid(); }
    if (!isRecord(v)) throw invalid();
    if (v.type === 'status' && v.stage === 'checking' && !statusSeen && !written) {
      statusSeen = true; onActivity?.();
      if (v.immediate !== undefined) {
        if (!bounded(v.immediate,600)) throw invalid();
        if (v.immediate.trim()) onNotice?.({text:v.immediate,language:v.language === 'ar' || v.language === 'en' ? v.language : undefined});
      }
      return;
    }
    if (v.type === 'error') {
      if (typeof v.status !== 'number' || !Number.isInteger(v.status) || v.status < 400 || v.status > 599) throw invalid();
      throw new ResponderStreamError(v.status, v.retryable === true);
    }
    if (v.type === 'chunk' && bounded(v.text, MAX_TEXT) && (written += v.text.length) <= MAX_TEXT) {
      if (v.text) { onActivity?.(); onChunk(v.text); }
      return;
    }
    if (v.type === 'done') { answer = finalReply(v.answer); return; }
    throw invalid();
  };
  try {
    for (;;) {
      const {value,done} = await reader.read();
      if (value && (bytes += value.byteLength) > MAX_WIRE) throw invalid();
      carry += decoder.decode(value, {stream:!done});
      let pos;
      while ((pos = carry.indexOf('\n')) >= 0) {
        readLine(carry.slice(0,pos)); carry = carry.slice(pos + 1);
      }
      if (carry.length > MAX_LINE) throw invalid();
      if (done) {
        if (carry) readLine(carry);
        if (!answer) throw invalid();
        return answer;
      }
    }
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  } finally { reader.releaseLock(); }
}
