import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../../../api/client';

export const consentDenied = (error:unknown) => error instanceof ApiError && [401,403,404].includes(error.status);

type Read<T> = { key:unknown; state:'busy'|'done'|'failed'; result?:T; error?:unknown };

export function useDoctorRead<T>(load:(signal:AbortSignal)=>Promise<T>, key:unknown) {
  const [attempt,retry] = useState(0);
  const [read,setRead] = useState<Read<T>>({key,state:'busy'});
  useEffect(()=>{
    const controller = new AbortController();
    setRead({key,state:'busy'});
    void load(controller.signal).then(result=>{
      if(!controller.signal.aborted) setRead({key,state:'done',result});
    }).catch((error:unknown)=>{
      if(!controller.signal.aborted) setRead({key,state:'failed',error});
    });
    return ()=>controller.abort();
  },[load,key,attempt]);
  return {...(read.key===key?read:{key,state:'busy' as const}), retry:useCallback(()=>retry(x=>x+1),[])};
}

export function useDoctorAction<T>(load:(signal:AbortSignal)=>Promise<T>, onDenied:()=>void) {
  const [state,setState] = useState<{busy:boolean; result?:T; error?:unknown}>({busy:false});
  const running=useRef<AbortController|null>(null);
  useEffect(()=>()=>running.current?.abort(),[]);
  const run = async () => {
    if (running.current) return;
    const controller = new AbortController();
    running.current = controller;
    setState({busy:true});
    try {
      const result = await load(controller.signal);
      if (!controller.signal.aborted) setState({busy:false,result});
    } catch (error) {
      if (controller.signal.aborted) return;
      if (consentDenied(error)) onDenied();
      else setState({busy:false,error});
    } finally {
      if (running.current===controller) running.current=null;
    }
  };
  return {...state,run};
}
