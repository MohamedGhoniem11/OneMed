import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../../api/client';

export const isDenied = (error: unknown): boolean =>
  error instanceof ApiError && [401, 403, 404, 410].includes(error.status);
const onlineNow = () => typeof navigator === 'undefined' || navigator.onLine;

export function useConnection() {
  const [online, setOnline] = useState(onlineNow);
  useEffect(() => {
    const change = () => setOnline(onlineNow());
    window.addEventListener('online', change);
    window.addEventListener('offline', change);
    return () => {
      window.removeEventListener('online', change);
      window.removeEventListener('offline', change);
    };
  }, []);
  return online;
}

/** One in-flight check per foreground resource; scope/role changes ignore old responses. */
export function useRefresh<T>(load: () => Promise<T>, interval = 15000) {
  const online = useConnection();
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const [denied, setDenied] = useState(false);
  const runner = useRef<(() => void) | null>(null);
  const pending = useRef<{ load: () => Promise<T>; promise: Promise<T> }>();
  const refresh = useCallback(() => runner.current?.(), []);

  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    let busy = false;
    let queued = false;
    let stoppedByDenial = false;
    setData(undefined);
    setError('');
    setDenied(false);

    async function run() {
      if (!active || !onlineNow() || document.hidden) return;
      if (busy) { queued = true; return; }
      busy = true;
      window.clearTimeout(timer);
      let task = pending.current;
      if (!task || task.load !== load) {
        task = { load, promise: Promise.resolve().then(load) };
        pending.current = task;
      }
      try {
        const result = await task.promise;
        if (active) { setData(result); setError(''); setDenied(false); }
      } catch (reason) {
        if (active) {
          const expired = isDenied(reason);
          stoppedByDenial = expired;
          if (expired) setData(undefined);
          setDenied(expired);
          setError(reason instanceof Error ? reason.message : 'Updates unavailable');
        }
      } finally {
        if (pending.current === task) pending.current = undefined;
        busy = false;
        if (active && !stoppedByDenial && onlineNow() && !document.hidden) {
          if (queued) { queued = false; timer = window.setTimeout(run, 0); }
          else if (interval > 0) timer = window.setTimeout(run, interval);
        }
      }
    }

    const resume = () => {
      window.clearTimeout(timer);
      if (!stoppedByDenial && !document.hidden) void run();
    };
    runner.current = () => { stoppedByDenial = false; void run(); };
    void run();
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', resume);
    window.addEventListener('offline', resume);
    return () => {
      active = false;
      runner.current = null;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', resume);
      window.removeEventListener('offline', resume);
    };
  }, [load, interval]);
  return { data, error, denied, refresh, online };
}
