import { useCallback, useEffect, useState } from 'react';

type Remote<T> = { value?: T; failed: boolean; loading: boolean };
export function useOpsRead<T>(read: (signal: AbortSignal) => Promise<T>) {
  const [rev, setRev] = useState(0);
  const [result, setResult] = useState<{ read: typeof read; rev: number; value?: T; failed: boolean }>();
  const reload = useCallback(() => setRev(n => n + 1), []);
  useEffect(() => {
    const abort = new AbortController();
    void Promise.resolve().then(() => {
      if (!abort.signal.aborted) return read(abort.signal);
    }).then(value => {
      if (!abort.signal.aborted) setResult({ read, rev, value, failed: false });
    }).catch(() => {
      if (!abort.signal.aborted) setResult({ read, rev, failed: true });
    });
    return () => abort.abort();
  }, [read, rev]);
  const usable = result?.read === read && result.rev === rev;
  const state: Remote<T> = usable
    ? { value: result.value, failed: result.failed, loading: false }
    : { value: undefined, failed: false, loading: true };
  return { ...state, reload };
}

export function useOpsCursor() {
  const [history, setHistory] = useState<Array<string | undefined>>([undefined]);
  const cursor = history[history.length - 1];
  const reset = () => setHistory([undefined]);
  const previous = () => setHistory(current => current.length > 1 ? current.slice(0, -1) : current);
  const next = (nextCursor: string) => setHistory(current =>
    current.includes(nextCursor) ? current : [...current, nextCursor]);
  return { cursor, hasPrevious: history.length > 1, reset, previous, next };
}
