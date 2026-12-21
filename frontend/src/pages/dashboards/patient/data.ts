import { useEffect, useState } from 'react';
import { getDashboardProfile, getDashboardRecords, type DashboardProfile, type DashboardRecords } from '../../../api/care-dashboard';
import { measurementsFromRecords, type MeasurementPoint } from '../measurements';

export type PatientReadSource<T> = {
  read:(fresh?:boolean)=>Promise<T>;
  abort:()=>void;
  subscribeDenied:(onDenied:()=>void)=>()=>void;
};
type Read<T> = {status:'loading'|'error';data:null}|{status:'ready';data:T};
export type PatientRecords = DashboardRecords & { points:MeasurementPoint[] };

export function makePatientSource<T>(load:(signal:AbortSignal)=>Promise<T>):PatientReadSource<T> {
  let data:T|undefined;
  let pending:{promise:Promise<T>;controller:AbortController}|undefined;
  const denialSubscribers = new Set<()=>void>();
  return {
    read(fresh=false) {
      if (pending) return pending.promise;
      if (!fresh && data!==undefined) return Promise.resolve(data);
      const controller=new AbortController();
      const promise=Promise.resolve().then(()=>load(controller.signal)).then(result=>{
        if (!controller.signal.aborted) data=result;
        return result;
      }).catch((error:unknown)=>{
        if (!controller.signal.aborted && error && typeof error==='object' && 'status' in error
            && (error.status===401||error.status===403)) {
          data=undefined;
          for (const notify of denialSubscribers) notify();
        }
        throw error;
      }).finally(()=>{
        if (pending?.controller===controller) pending=undefined;
      });
      pending={promise,controller};
      return promise;
    },
    abort() {
      const active=pending;
      pending=undefined;
      data=undefined;
      active?.controller.abort();
    },
    subscribeDenied(onDenied) {
      denialSubscribers.add(onDenied);
      return ()=>{denialSubscribers.delete(onDenied);};
    },
  };
}

export function usePatientRead<T>(source:PatientReadSource<T>) {
  const [attempt,setAttempt]=useState(0);
  const [read,setRead]=useState<Read<T>>({status:'loading',data:null});
  useEffect(()=>{
    let live=true;
    const fail=()=>{if(live)setRead({status:'error',data:null});};
    const unsubscribe=source.subscribeDenied(fail);
    void source.read(attempt>0).then(data=>{if(live)setRead({status:'ready',data});}).catch(fail);
    return ()=>{live=false;unsubscribe();};
  },[source,attempt]);
  const retry=()=>{setRead({status:'loading',data:null});setAttempt(n=>n+1);};
  return {...read,retry};
}

export const patientRecordsSource=()=>makePatientSource<PatientRecords>(async signal=>{
  const response=await getDashboardRecords(undefined,signal);
  if (!Array.isArray(response?.records)||typeof response.complete!=='boolean'||!response.records.every(record=>
    record && typeof record.id==='string' && typeof record.date==='string' && typeof record.type==='string'
    && typeof record.institution==='string' && Array.isArray(record.values))) throw new Error('Invalid clinical records');
  return {...response,points:measurementsFromRecords(response.records)};
});

export const patientProfileSource=()=>makePatientSource<DashboardProfile>(async signal=>{
  const response=await getDashboardProfile(signal);
  if (!response || (response.adult!==null && typeof response.adult!=='boolean')
      || !Array.isArray(response.conditions)||!Array.isArray(response.allergies)) throw new Error('Invalid clinical profile');
  return response;
});
