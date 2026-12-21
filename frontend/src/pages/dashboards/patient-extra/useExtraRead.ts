import { useCallback, useEffect, useState } from 'react';

type Result<T> = { revision: number; value?: T; failed: boolean };
export function useExtraRead<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<Result<T>>();
  const retry = useCallback(() => setRevision(n => n + 1), []);
  useEffect(() => {
    const abort = new AbortController();
    void Promise.resolve().then(() => {
      if (!abort.signal.aborted) return load(abort.signal);
    }).then(value => {
      if (!abort.signal.aborted) setResult({ revision, value, failed: false });
    }).catch(() => {
      if (!abort.signal.aborted) setResult({ revision, failed: true });
    });
    return () => abort.abort();
  }, [load, revision]);
  const current = result?.revision === revision ? result : undefined;
  return { value: current?.value, loading: !current, failed: current?.failed === true, retry };
}
