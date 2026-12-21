import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../../../api/client';
import type { Page } from './care-api';

type Stored<T> = { epoch: unknown; rows: T[] | null; cursor: string | null; busy: boolean; failed: boolean; denied: boolean };
const denied = (error: unknown) => error instanceof ApiError && [401, 403, 404].includes(error.status);
const empty = <T,>(epoch: unknown): Stored<T> => ({
  epoch, rows: null, cursor: null, busy: true, failed: false, denied: false,
});

export function useCarePages<F, T>(
  filters: F, load: (filters: F, cursor?: string, signal?: AbortSignal) => Promise<Page<T>>, itemKey: (row: T) => string,
) {
  const [state, setState] = useState<Stored<T>>(() => empty(filters));
  const [job, schedule] = useState<{ cursor?: string }>({});
  const [failedCursor, setFailedCursor] = useState<string>();
  const current = state.epoch === filters ? state : empty<T>(filters);
  const refresh = useCallback(() => schedule({}), []);

  useEffect(() => {
    const controller = new AbortController();
    const cursor = job.cursor;
    setState(prior => cursor && prior.epoch === filters
      ? {...prior, busy: true, failed: false}
      : empty(filters));
    void load(filters, cursor, controller.signal).then(page => {
      if (controller.signal.aborted) return;
      if (page.nextCursor && page.nextCursor === cursor) throw new Error('Repeated page reference');
      setFailedCursor(undefined);
      setState(prior => {
        const rows = new Map((cursor && prior.epoch === filters ? prior.rows ?? [] : []).map(row => [itemKey(row), row]));
        for (const row of page.rows) rows.set(itemKey(row), row);
        return {epoch: filters, rows: [...rows.values()], cursor: page.nextCursor, busy: false, failed: false, denied: false};
      });
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      setFailedCursor(denied(error) ? undefined : cursor);
      setState(prior => ({
        ...(denied(error) ? empty<T>(filters) : prior),
        epoch: filters, busy: false, failed: true, denied: denied(error),
      }));
    });
    return () => controller.abort();
  }, [filters, itemKey, job, load]);

  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setState(empty(filters));
      refresh();
    };
    window.addEventListener('pageshow', restored);
    return () => window.removeEventListener('pageshow', restored);
  }, [filters, refresh]);

  return {
    ...current,
    refresh,
    applyFilters: () => schedule({}),
    retry: () => schedule({cursor: failedCursor}),
    more: () => { if (!current.busy && current.cursor) schedule({cursor: current.cursor}); },
  };
}

export function useCareResource<T>(load: (signal?: AbortSignal) => Promise<T>, enabled = true) {
  const [version, retry] = useState(0);
  const [state, setState] = useState<{data?: T; failed: boolean; busy: boolean}>({ failed: false, busy: enabled });
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setState({failed: false, busy: true});
    void load(controller.signal).then(data => {
      if (!controller.signal.aborted) setState({data, failed: false, busy: false});
    }).catch(() => {
      if (!controller.signal.aborted) setState({failed: true, busy: false});
    });
    return () => controller.abort();
  }, [enabled, load, version]);
  return {...state, retry: () => retry(n => n + 1)};
}

export function useCareAction() {
  const inFlight = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<unknown>(null);
  useEffect(() => () => inFlight.current?.abort(), []);
  async function run<T>(write: (options: {signal: AbortSignal}) => Promise<T>, onSuccess: (result: T) => void) {
    if (inFlight.current) return;
    const controller = new AbortController();
    inFlight.current = controller;
    setBusy(true);
    setProblem(null);
    try {
      const result = await write({signal: controller.signal});
      if (!controller.signal.aborted) onSuccess(result);
    } catch (error) {
      if (!controller.signal.aborted) setProblem(error);
    } finally {
      if (!controller.signal.aborted) {
        inFlight.current = null;
        setBusy(false);
      }
    }
  }
  return {run, busy, problem, clear: () => setProblem(null)};
}
