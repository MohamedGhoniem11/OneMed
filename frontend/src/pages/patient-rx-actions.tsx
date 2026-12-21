import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as api from '../api/client';
import type { FulfillmentOrder, PharmacyDirectoryEntry } from '../types';
import type { RxCopyKey } from './patient-rx-copy';

export const prescriptionPath = '/app/patient/prescriptions';
export const pharmacyPath = (id:string) => prescriptionPath+'/'+encodeURIComponent(id)+'/pharmacies';

export function orderChatPath(conversationId:string, prefill=false) {
  const query = new URLSearchParams({conversation:conversationId});
  if (prefill) query.set('availability','1');
  return '/app/patient/messages?'+query.toString();
}

export function orderIssue(error:unknown): RxCopyKey {
  const status = error && typeof error==='object' && 'status' in error ? error.status : null;
  if (status===409 || status===400) return 'orderConflict';
  if (status===401 || status===403 || status===404 || status===410) return 'orderDenied';
  return 'orderUnavailable';
}

type Selection = { id:string; pharmacy:PharmacyDirectoryEntry; assignmentId:string|null };

export function usePatientRxActions(refresh:()=>void) {
  const navigate = useNavigate();
  const [selection,setSelection] = useState<Selection|null>(null);
  const [busy,setBusy] = useState(false);
  const [issue,setIssue] = useState<{id:string; key:RxCopyKey}|null>(null);
  const pending = useRef(false);
  const alive = useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;}},[]);

  function begin(next:Selection) {
    if (pending.current) return;
    setIssue(null);
    setSelection(next);
  }

  async function perform(id:string, fresh:boolean, run:()=>Promise<FulfillmentOrder>) {
    if (pending.current) return;
    pending.current=true;
    setBusy(true);
    setIssue(null);
    try {
      const order=await run();
      if (!alive.current) return;
      if (!order.conversationId) {
        setIssue({id,key:'noChat'});
        return;
      }
      navigate(orderChatPath(order.conversationId,fresh));
    } catch (error) {
      if (alive.current) setIssue({id,key:orderIssue(error)});
    } finally {
      pending.current=false;
      if (alive.current) {setBusy(false);setSelection(null);refresh();}
    }
  }

  function confirm() {
    if (!selection) return;
    const {id,pharmacy,assignmentId}=selection;
    void perform(id,true,()=>assignmentId
      ? api.switchPharmacy(id,pharmacy.id,assignmentId)
      : api.choosePharmacy(id,pharmacy.id));
  }

  function openChat(id:string) {
    void perform(id,false,()=>api.getFulfillmentOrder(id));
  }

  return {selection,busy,issue,begin,confirm,openChat,close:()=>{if(!pending.current)setSelection(null);}};
}
