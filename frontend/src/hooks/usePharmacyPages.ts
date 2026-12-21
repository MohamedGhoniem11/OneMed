import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client';

type Page<T> = { rows: T[]; nextCursor: string | null };
type PageState<T> = {
  rows: T[] | null;
  cursor: string | null;
  pending: boolean;
  failure: 'refresh' | 'more' | null;
};
const STALE_ACCESS = new Set([401, 403, 404]);

export function usePharmacyPages<T extends { id: string }>(
  load: (cursor?: string) => Promise<Page<T>>,
  pollMs = 18000,
) {
  const [state, setState] = useState<PageState<T>>({ rows: null, cursor: null, pending: false, failure: null });
  const request = useRef({ generation: 0, busy: false, pages: 1 });
  const fetchPages = useCallback(async (moreFrom?: string) => {
    const job = request.current;
    if (job.busy || !navigator.onLine) return;
    const token = ++job.generation;
    const current = () => token === job.generation;
    job.busy = true;
    setState(prev => ({ ...prev, pending: true, failure: null }));
    try {
      let cursor: string | null = moreFrom ?? null;
      const rows = new Map<string, T>();
      const count = moreFrom ? 1 : job.pages;
      let fetched = 0;
      do {
        const page = await load(cursor ?? undefined);
        for (const row of page.rows) rows.set(row.id, row);
        fetched++;
        cursor = page.nextCursor;
      } while (current() && cursor && fetched < count);
      if (!current()) return;
      job.pages = moreFrom ? job.pages + 1 : fetched;
      setState(prev => {
        const merged = new Map(moreFrom ? prev.rows?.map(row => [row.id, row] as const) : []);
        for (const [key, value] of rows) merged.set(key, value);
        return { rows: [...merged.values()], cursor, pending: true, failure: null };
      });
    } catch (error) {
      if (!current()) return;
      const denied = error instanceof ApiError && STALE_ACCESS.has(error.status);
      if (denied) job.pages = 1;
      setState(prev => ({
        ...prev,
        ...(denied ? { rows: null, cursor: null } : {}),
        failure: moreFrom && !denied ? 'more' : 'refresh',
      }));
    } finally {
      if (current()) {
        job.busy = false;
        setState(prev => ({ ...prev, pending: false }));
      }
    }
  }, [load]);
  useEffect(() => {
    const job = request.current;
    const refreshIfVisible = () => { if (!document.hidden) void fetchPages(); };
    void fetchPages();
    const timer = pollMs ? window.setInterval(refreshIfVisible, pollMs) : undefined;
    document.addEventListener('visibilitychange', refreshIfVisible);
    window.addEventListener('online', refreshIfVisible);
    return () => {
      job.generation++;
      job.busy = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfVisible);
      window.removeEventListener('online', refreshIfVisible);
    };
  }, [fetchPages, pollMs]);

  const refresh = useCallback(() => { void fetchPages(); }, [fetchPages]);
  const invalidate = useCallback((id: string, replacement?: T) => {
    // A mutation supersedes any earlier read; never let that read restore a stale assignment.
    request.current.generation++;
    request.current.busy = false;
    setState(prev => ({
      ...prev, rows: prev.rows?.flatMap(row => row.id !== id ? [row] : replacement ? [replacement] : []) ?? null,
      pending: false,
    }));
    refresh();
  }, [refresh]);

  return {
    ...state,
    refresh,
    invalidate,
    more: () => { if (state.cursor) void fetchPages(state.cursor); },
    retry: () => {
      if (state.failure === 'more' && state.cursor) void fetchPages(state.cursor);
      else refresh();
    },
  };
}
