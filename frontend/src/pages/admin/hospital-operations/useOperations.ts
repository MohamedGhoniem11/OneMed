import { useCallback, useEffect, useRef, useState } from 'react';

type Fetcher<T> = (signal: AbortSignal) => Promise<T>;

/** Old-filter and post-unmount responses cannot fill a different widget. */
export function useOperationRead<T>(fetcher: Fetcher<T>) {
  const [snapshot, setSnapshot] = useState<{ source: Fetcher<T>; value: T | null; failed: boolean }>();
  const [refreshId, setRefreshId] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setSnapshot({ source: fetcher, value: null, failed: false });
    void fetcher(controller.signal).then(value => {
      if (!controller.signal.aborted) setSnapshot({ source: fetcher, value, failed: false });
    }).catch(() => {
      if (!controller.signal.aborted) setSnapshot({ source: fetcher, value: null, failed: true });
    });
    return () => controller.abort();
  }, [fetcher, refreshId]);
  const current = snapshot?.source === fetcher ? snapshot : null;
  return { value: current?.value ?? null, failed: current?.failed ?? false,
    busy: !current || (!current.value && !current.failed), refresh: () => setRefreshId(value => value + 1) };
}

type ListPage<Row, Meta> = { rows: Row[]; nextCursor: string | null; meta?: Meta };
type PageFetcher<Row, Meta> = (cursor: string | undefined, signal: AbortSignal) => Promise<ListPage<Row, Meta>>;

export function useOperationList<Row, Meta = undefined>(fetcher: PageFetcher<Row, Meta>) {
  const request = useRef<AbortController | null>(null);
  const [state, setState] = useState<{ source: PageFetcher<Row, Meta>; page: ListPage<Row, Meta> | null;
    failed: boolean; busy: boolean }>();
  const next = useCallback((cursor?: string) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setState(prev => ({ source: fetcher, page: cursor && prev?.source === fetcher ? prev.page : null,
      failed: false, busy: true }));
    void fetcher(cursor, controller.signal).then(incoming => {
      if (controller.signal.aborted) return;
      setState(prev => {
        const prior = cursor && prev?.source === fetcher ? prev.page : null;
        return { source: fetcher, page: {
          rows: [...(prior?.rows ?? []), ...incoming.rows],
          meta: incoming.meta ?? prior?.meta,
          nextCursor: incoming.nextCursor === cursor ? null : incoming.nextCursor,
        }, failed: false, busy: false };
      });
    }).catch(() => {
      if (!controller.signal.aborted) setState(prev => ({ source: fetcher,
        page: cursor && prev?.source === fetcher ? prev.page : null, failed: true, busy: false }));
    });
  }, [fetcher]);
  useEffect(() => {
    next();
    return () => { request.current?.abort(); request.current = null; };
  }, [next]);
  const current = state?.source === fetcher ? state : null;
  return { page: current?.page ?? null, failed: current?.failed ?? false, busy: current?.busy ?? true,
    more: () => { if (current?.page?.nextCursor && !current.busy) next(current.page.nextCursor); },
    retry: () => next(current?.page?.nextCursor ?? undefined), refresh: () => next() };
}

export function errorStatus(error: unknown): number {
  return error && typeof error === 'object' && 'status' in error && typeof error.status === 'number' ? error.status : 0;
}
