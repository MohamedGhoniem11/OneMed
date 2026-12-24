import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { emergencyChatStream, type ResponderLanguage, type ResponderNotice, type ResponderReply } from '../api/emergency-stream';

type Turn = Omit<ResponderReply,'continuationId'> & {role:'user' | 'assistant'};
const STREAM_IDLE_MS = 45_000;
const STREAM_TOTAL_MS = 120_000;
export function accessChanged(error: unknown) {
  return !!error && typeof error === 'object' && 'status' in error && [401,403,404,409,410].includes(Number(error.status));
}

/** The active dialog owns all conversation state. Nothing is put in storage, the URL, analytics or a service worker. */
export function useResponderThread(token: string, language: ResponderLanguage, onAccessChange: () => void) {
  const {t} = useTranslation();
  const [turns,setTurns] = useState<Turn[]>([]);
  const [partial,setPartial] = useState('');
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState<ResponderNotice | null>(null);
  const active = useRef<AbortController | null>(null);
  const last = useRef<{question:string} | null>(null);
  // Only the latest successful server-issued handle belongs to this open dialog.
  const continuationId = useRef<string | undefined>(undefined);
  useEffect(() => () => {
    active.current?.abort(); active.current = null; last.current = null; continuationId.current = undefined;
  }, [token]);

  async function send(text: string, retry = false) {
    const question = text.trim();
    if (!question || question.length > 1000 || active.current) return;
    const request = new AbortController();
    active.current = request;
    let idle: number | undefined;
    const tick = () => {
      if (active.current !== request || request.signal.aborted) return;
      window.clearTimeout(idle);
      idle = window.setTimeout(() => request.abort(), STREAM_IDLE_MS);
    };
    tick();
    const deadline = window.setTimeout(() => request.abort(), STREAM_TOTAL_MS);
    last.current = {question};
    setNotice(null); setPartial(''); setBusy(true);
    setTurns(old => retry ? old.slice(0,-1) : [...old.slice(-40), {text:question,role:'user'}]);
    try {
      const result = await emergencyChatStream(token, question, language, {signal:request.signal, continuationId:continuationId.current, onActivity:tick,
        onNotice: note => { if (active.current === request && !request.signal.aborted) setNotice(note); },
        onChunk: segment => { if (active.current === request && !request.signal.aborted) {setNotice(null);setPartial(old => old + segment);} }});
      if (active.current !== request) return;
      if (request.signal.aborted) throw new Error('Timed out');
      const {continuationId:next, ...reply} = result;
      if (!reply.error && !reply.retryable && next) continuationId.current = next;
      setTurns(old => [...old, {...reply,role:'assistant'}]);
    } catch (error) {
      if (active.current !== request) return;
      if (accessChanged(error)) {
        reset(); onAccessChange(); return;
      }
      const status = error && typeof error === 'object' && 'status' in error ? Number(error.status) : 0;
      // Configuration/provider outages may be fixed while the responder stays here.
      const retryable = status === 501 || (error && typeof error === 'object' && 'retryable' in error
        ? error.retryable === true : !status || status === 408 || status === 429 || status >= 500);
      setTurns(old => [...old, {role:'assistant',text:'',retryable,
        error:t(status === 501 ? 'emergencyAiNotConfigured' : retryable ? 'assistantTemporarilyUnavailable' : 'assistantRequestRejected')}]);
    } finally {
      window.clearTimeout(idle); window.clearTimeout(deadline);
      if (active.current === request) { active.current = null; setNotice(null); setPartial(''); setBusy(false); }
    }
  }
  function retryLast() {
    if (last.current && turns[turns.length-1]?.retryable) void send(last.current.question,true);
  }
  function pause() {
    if (!active.current) return;
    active.current.abort(); active.current = null;
    setTurns(old => old[old.length-1]?.role === 'user' ? old.slice(0,-1) : old);
    last.current = null; setNotice(null); setPartial(''); setBusy(false);
  }
  function reset() {
    active.current?.abort(); active.current = null;
    last.current = null; continuationId.current = undefined; setBusy(false); setTurns([]); setPartial(''); setNotice(null);
  }
  return {turns,partial,notice,busy,send,retryLast,pause,reset};
}
