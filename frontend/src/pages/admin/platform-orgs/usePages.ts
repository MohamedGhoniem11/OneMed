import { useCallback, useEffect, useRef, useState } from 'react';

type Page<T> = { items: T[]; nextCursor: string | null };
type State<T> = Page<T> & { key: string; busy: boolean; error: boolean; ready: boolean };

export function usePages<T extends { id: string }>(
  key: string, load: (cursor: string | undefined, signal: AbortSignal) => Promise<Page<T>>,
) {
  const [state, setState] = useState<State<T>>();
  const current = state?.key === key ? state : undefined;
  const active = useRef<AbortController | null>(null);
  const request = useCallback((cursor?: string) => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setState(before => ({
      key, ready: !!cursor, busy: true, error: false,
      items: cursor && before?.key === key ? before.items : [], nextCursor: cursor ?? null,
    }));
    void load(cursor, controller.signal).then(page => {
      if (controller.signal.aborted) return;
      setState(before => {
        const items = new Map((cursor && before?.key === key ? before.items : []).map(row => [row.id, row]));
        for (const row of page.items) items.set(row.id, row);
        const stalled = page.nextCursor === cursor;
        return { key, items: [...items.values()], nextCursor: stalled ? null : page.nextCursor,
          ready: true, busy: false, error: stalled };
      });
    }).catch(() => {
      if (!controller.signal.aborted) setState(before => ({
        key, items: before?.key === key ? before.items : [], nextCursor: cursor ?? null,
        ready: !!cursor, busy: false, error: true,
      }));
    });
  }, [key, load]);
  useEffect(() => {
    request();
    return () => active.current?.abort();
  }, [request]);
  return {
    items: current?.items ?? [], ready: current?.ready === true, busy: current?.busy ?? true,
    error: current?.error ?? false, nextCursor: current?.nextCursor ?? null,
    retry: () => request(current?.nextCursor ?? undefined),
    more: () => { if (current?.nextCursor && !current.busy) request(current.nextCursor); },
  };
}
