import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as api from '../../api/client';
import type { Message } from '../../types';
import { useKeyboardViewport } from '../../hooks/useKeyboardViewport';
import { availabilityDraft, disjointLatest, mergeMessages } from './model';
import { isDenied, useRefresh } from './refresh';

type History = { messages: Message[]; nextCursor?: string | null };
type Attempt = { text: string; clientId: string };
async function threadRequest<T>(action: (signal: AbortSignal) => Promise<T>, request = new AbortController()) {
  const timeout = window.setTimeout(() => request.abort(), 12_000);
  try { return await action(request.signal); }
  finally { window.clearTimeout(timeout); }
}
export type ThreadMeta = {
  id: string; otherName?: string; orderId?: string; orderStatus?: string; medicines?: string[];
};

export function useThreadSession(thread: ThreadMeta, refreshInbox: () => void, availability: boolean, arabic: boolean) {
  const load = useCallback(() => threadRequest(signal => api.listMessages(thread.id, undefined, signal)), [thread.id]);
  const state = useRefresh(load, 4000);
  const [history, setHistory] = useState<History>();
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pageError, setPageError] = useState(false);
  const [prefillError, setPrefillError] = useState(false);
  const [prefillRetry, bumpPrefillRetry] = useState(0);
  const [paging, setPaging] = useState(false);
  const [revoked, setRevoked] = useState(false);
  const [latest, setLatest] = useState<History>();
  const log = useRef<HTMLDivElement>(null);
  const shell = useRef<HTMLElement>(null);
  const alive = useRef(false);
  const historyRef = useRef<History>();
  const bottom = useRef(true);
  const prepend = useRef<number>();
  const outgoing = useRef<Attempt>();
  const sendRequest = useRef<AbortController>();
  const seen = useRef<string>();
  const marking = useRef(false);
  const paginating = useRef(false);
  const sendingNow = useRef(false);
  const prefilled = useRef(false);
  const blocked = useRef(false);
  const denied = state.denied || revoked;
  const writable = !denied && state.data?.writable === true;

  useEffect(() => { alive.current = true; return () => { alive.current = false; sendRequest.current?.abort(); }; }, []);
  const replace = useCallback((next: History | undefined) => {
    historyRef.current = next;
    setHistory(next);
  }, []);
  const revoke = useCallback(() => {
    blocked.current = true;
    sendRequest.current?.abort();
    setRevoked(true);
    replace(undefined);
    setLatest(undefined);
    setDraft('');
    outgoing.current = undefined;
  }, [replace]);
  useEffect(() => { if (state.denied) revoke(); }, [state.denied, revoke]);

  useEffect(() => {
    if (!state.data || denied) return;
    const old = historyRef.current;
    if (old && disjointLatest(old, state.data)) {
      if (!bottom.current) { setLatest(state.data); return; }
      replace(state.data);
    } else replace(mergeMessages(old, state.data));
  }, [state.data, denied, replace]);

  useEffect(() => {
    const id = state.data?.lastId;
    if (!id || id === seen.current || marking.current || denied || !state.online || !bottom.current || document.hidden) return;
    seen.current = id;
    marking.current = true;
    void api.markThreadRead(thread.id, id)
      .then(() => { if (alive.current && !blocked.current) refreshInbox(); })
      .catch((error: unknown) => {
        if (!alive.current) return;
        if (isDenied(error)) revoke();
        else { seen.current = undefined; setPageError(true); }
      })
      .finally(() => { marking.current = false; });
  }, [state.data, denied, state.online, thread.id, refreshInbox, revoke]);

  useEffect(() => {
    if (!availability || prefilled.current || !thread.orderId || !writable) return;
    let ignore = false;
    setPrefillError(false);
    void api.getFulfillmentOrder(thread.orderId).then(order => {
      if (ignore || !alive.current || blocked.current) return;
      if (order.conversationId !== thread.id) { revoke(); return; }
      prefilled.current = true;
      setDraft(text => text.length ? text : availabilityDraft(order.items, arabic));
    }).catch((error: unknown) => {
      if (ignore || !alive.current || blocked.current) return;
      if (isDenied(error)) revoke();
      else setPrefillError(true);
    });
    return () => { ignore = true; };
  }, [availability, thread.orderId, thread.id, writable, arabic, prefillRetry, revoke]);

  useLayoutEffect(() => {
    const node = log.current;
    if (!node) return;
    if (prepend.current !== undefined) {
      node.scrollTop += node.scrollHeight - prepend.current;
      prepend.current = undefined;
    } else if (bottom.current) node.scrollTop = node.scrollHeight;
  }, [history]);

  const keepLatestInView = useCallback(() => {
    const node = log.current;
    if (bottom.current && node) node.scrollTop = node.scrollHeight;
  }, []);
  useKeyboardViewport(shell, keepLatestInView);

  const older = async () => {
    const cursor = historyRef.current?.nextCursor;
    if (!cursor || paginating.current || !state.online || blocked.current) return;
    setPageError(false);
    setPaging(true);
    paginating.current = true;
    try {
      const page = await threadRequest(signal => api.listMessages(thread.id, cursor, signal));
      if (!alive.current || blocked.current) return;
      prepend.current = log.current?.scrollHeight;
      replace(mergeMessages(historyRef.current, page, true));
    } catch (error) {
      if (!alive.current || blocked.current) return;
      if (isDenied(error)) revoke();
      else setPageError(true);
    } finally {
      paginating.current = false;
      if (alive.current) setPaging(false);
    }
  };

  const send = async (retry = false) => {
    const text = retry ? outgoing.current?.text : draft.trim();
    if (!text || blocked.current || !writable || !state.online || sendingNow.current) return;
    if (outgoing.current?.text !== text) outgoing.current = { text, clientId: crypto.randomUUID() };
    const attempt = outgoing.current;
    const request = new AbortController();
    sendRequest.current = request;
    sendingNow.current = true;
    setSending(true);
    setFailed(false);
    try {
      const message = await threadRequest(signal => api.sendMessage(thread.id, text, attempt.clientId, signal), request);
      if (!alive.current || blocked.current) return;
      outgoing.current = undefined;
      setDraft(current => current.trim() === text ? '' : current);
      bottom.current = true;
      replace(mergeMessages(historyRef.current, { messages: [message] }));
      state.refresh();
      refreshInbox();
    } catch (error) {
      if (!alive.current || blocked.current) return;
      if (isDenied(error)) revoke();
      else { setFailed(true); state.refresh(); }
    } finally {
      sendRequest.current = undefined;
      sendingNow.current = false;
      if (alive.current) setSending(false);
    }
  };

  const jump = () => {
    bottom.current = true;
    if (latest) { replace(latest); setLatest(undefined); }
    state.refresh();
  };

  return {
    state, history, draft, log, shell, bottom, denied, writable, sending, failed, pageError, paging, latest,
    prefillError, retryPrefill: () => bumpPrefillRetry(n => n + 1),
    older, send, jump,
    edit: setDraft,
  };
}
