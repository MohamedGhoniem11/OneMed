import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AssistantReply, ChatTurn } from '../types';

export function isRetryableAssistantError(error: unknown) {
  const status = error && typeof error === 'object' && 'status' in error ? error.status : undefined;
  return typeof status !== 'number' || status === 408 || status === 429 || status >= 500;
}

// Callers mount this hook within a patient/token-keyed component.
export function useAssistantThread(ask: (text: string) => Promise<AssistantReply>) {
  const {t} = useTranslation();
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [busy, setBusy] = useState(false);
  const running = useRef<symbol | null>(null);
  const retryQuestion = useRef('');
  useEffect(() => () => { running.current = null; }, []);

  async function send(text: string, retry = false) {
    const question = text.trim();
    if (!question || running.current) return;
    const ticket = Symbol();
    running.current = ticket;
    retryQuestion.current = question;
    setBusy(true);
    if (!retry) setTurns(previous => [...previous, {role:'user', text:question}]);
    try {
      const answer = await ask(question);
      if (running.current === ticket) {
        setTurns(previous => [...(retry ? previous.slice(0,-1) : previous), {...answer, role:'assistant'}]);
      }
    } catch (error) {
      if (running.current === ticket) {
        const retryable = isRetryableAssistantError(error);
        const accessLost = error && typeof error === 'object' && 'status' in error && [401,403].includes(Number(error.status));
        setTurns(previous => [...(accessLost ? [] : retry ? previous.slice(0,-1) : previous), {
          role:'assistant', text:'', error:t(retryable?'assistantTemporarilyUnavailable':'assistantRequestRejected'), retryable,
        }]);
      }
    } finally {
      if (running.current === ticket) {
        running.current = null;
        setBusy(false);
      }
    }
  }

  function retryLast() {
    if (turns[turns.length-1]?.retryable) void send(retryQuestion.current, true);
  }

  function reset() {
    running.current = null;
    retryQuestion.current = '';
    setBusy(false);
    setTurns([]);
  }

  return { turns, busy, send, retryLast, reset };
}
