import { useEffect, useState } from 'react';
import { adminApi } from '../../../api/admin';
import type { HospitalKpis, IntegrationEvidence, PlatformKpis } from './types';

type Status<T> = { kind:'loading'|'error' } | { kind:'ready'; value:T; refreshedAt?:string };

export type Source<T> = { read:(force?:boolean)=>Promise<T> };

// Scope the cache to this mounted dashboard; it never writes to browser storage
// or merges values inside a widget across snapshots. All initial widget reads
// share a request; a retry subscribes only that widget to a fresh read.
export function sourceFor<T>(load:()=>Promise<T>):Source<T> {
  let pending:Promise<T>|undefined;
  let snapshot:T|undefined;
  return { read(force = false) {
    if (pending) return pending;
    if (!force && snapshot !== undefined) return Promise.resolve(snapshot);
    pending = Promise.resolve().then(load).then(value => {
      if (!value || typeof value !== 'object') throw new Error('Invalid dashboard response');
      snapshot = value;
      return value;
    }).finally(() => { pending = undefined; });
    return pending;
  } };
}

export const hospitalSource = () => sourceFor(() => adminApi<HospitalKpis>('/hospital-admin/analytics'));
export const platformSource = () => sourceFor(() => adminApi<PlatformKpis>('/admin/metrics'));
export const integrationsSource = () => sourceFor(() => adminApi<IntegrationEvidence>('/admin/integration-health'));

export function dashboardObject(value:unknown):value is Record<PropertyKey,unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function rowsWith(value:unknown, ...stringKeys:string[]) {
  return Array.isArray(value) && value.every(row => dashboardObject(row)
    && stringKeys.every(key => typeof row[key] === 'string'));
}

export function fields<T>() {
  return <K extends keyof T>(key:K, valid?:(value:NonNullable<T[K]>)=>boolean) => (data:T):T[K] => {
    const value = data[key];
    if (!Object.prototype.hasOwnProperty.call(data,key) || value === undefined
        || (value !== null && !(valid ? valid(value) : dashboardObject(value)))) {
      throw new Error('Invalid dashboard metric');
    }
    return value;
  };
}

export function useWidget<S,T>(source:Source<S>, select:(source:S)=>T) {
  const [attempt,setAttempt] = useState(0);
  const [state,setState] = useState<Status<T>>({kind:'loading'});
  useEffect(() => {
    let live = true;
    void source.read(attempt > 0).then(payload => {
      const value = select(payload);
      const refreshedAt = attempt > 0 && dashboardObject(payload) && typeof payload.generatedAt === 'string'
        ? payload.generatedAt : undefined;
      if (live) setState({kind:'ready',value,refreshedAt});
    }).catch(() => { if (live) setState({kind:'error'}); });
    return () => { live = false; };
  },[source,select,attempt]);
  const retry = () => { setState({kind:'loading'}); setAttempt(n=>n+1); };
  return { state, retry };
}
