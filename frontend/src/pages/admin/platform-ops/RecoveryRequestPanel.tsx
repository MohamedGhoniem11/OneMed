import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useRecoveryRequestCopy } from '../../../auth/recovery-request-copy';
import { useRecoveryCopy } from '../../../auth/recovery-copy';
import { Badge, Empty, Field, Skeleton } from '../../../components/ui';
import { AdminDialog, AdminProblem, AdminReceipt } from '../shared';
import { type Account, type RecoveryKind, type ResetReceipt, type RecoveryRequest, type RecoveryRequestState, listRecoveryRequests, reviewRecoveryRequest } from './api';
import { CredentialRecoveryDialog } from './CredentialRecoveryDialog';
import { useOpsCopy } from './copy';
import { useOpsCursor, useOpsRead } from './useOpsRead';
import './recovery-requests.css';

const states:RecoveryRequestState[]=['pending','resolved','dismissed'];
type Dialog={stage:'review';request:RecoveryRequest}
  | {stage:'issue';request:RecoveryRequest;account:Account;kind:RecoveryKind}
  | {stage:'receipt';receipt:ResetReceipt;request:RecoveryRequest;kind:RecoveryKind}
  | {stage:'confirm';request:RecoveryRequest;decision:Exclude<RecoveryRequestState,'pending'>};

export function RecoveryRequestPanel({viewer}:{viewer:string}) {
  const c=useRecoveryRequestCopy();
  const [open,setOpen]=useState(false);
  const id=useId();
  return <section className="recovery-admin-panel">
    <button className="btn outline" type="button" aria-expanded={open} aria-controls={id} onClick={()=>setOpen(v=>!v)}>
      {open?c.close:c.open}
    </button>
    <div id={id} hidden={!open}>{open && <Inbox viewer={viewer}/>}</div>
  </section>;
}
function Inbox({viewer}:{viewer:string}) {
  const c=useRecoveryRequestCopy();const r=useRecoveryCopy();const {text:w,roleName,statusName,instant}=useOpsCopy();
  const heading=useId();
  const [state,setState]=useState<RecoveryRequestState>('pending');
  const paging=useOpsCursor();
  const read=useCallback((signal:AbortSignal)=>listRecoveryRequests(state,paging.cursor,signal),[state,paging.cursor]);
  const remote=useOpsRead(read);
  const [dialog,setDialog]=useState<Dialog|null>(null);
  const [verified,setVerified]=useState(false);
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  const [notice,setNotice]=useState('');
  const writing=useRef<AbortController|null>(null);
  useEffect(()=>()=>writing.current?.abort(),[]);
  const close=()=>{if(!writing.current){setDialog(null);setVerified(false);setFailed(false);}};
  const show=(request:RecoveryRequest)=>{setVerified(false);setFailed(false);setDialog({stage:'review',request});};
  async function decide() {
    if(dialog?.stage!=='confirm'||writing.current||failed) return;
    const attempt=new AbortController();writing.current=attempt;
    setBusy(true);
    try {
      await reviewRecoveryRequest(dialog.request.id,dialog.decision,attempt.signal);
      if(attempt.signal.aborted)return;
      setDialog(null);setNotice(c.updated);paging.reset();remote.reload();
    } catch {
      if(!attempt.signal.aborted){setFailed(true);remote.reload();}
    } finally {
      if(!attempt.signal.aborted){writing.current=null;setBusy(false);}
    }
  }
  function issue(request:RecoveryRequest,kind:RecoveryKind) {
    const account=request.account;
    if(request.state==='pending'&&account?.status==='active'&&account.id!==viewer&&verified){
      setDialog({stage:'issue',request,account,kind});setVerified(false);
    }
  }
  const fmt=(request:RecoveryRequest)=>c[request.kind];
  return <div className="admin-panel recovery-inbox" aria-labelledby={heading}>
    <h2 id={heading}>{c.inbox}</h2><p className="muted">{c.intro}</p>
    <div className="recovery-inbox-controls">
      <Field label={c.filter}><select className="input" value={state} onChange={e=>{paging.reset();setState(e.target.value as RecoveryRequestState);setNotice('');}}>
        {states.map(s=><option key={s} value={s}>{c[s]}</option>)}
      </select></Field>
      <button type="button" className="btn outline" onClick={()=>{paging.reset();remote.reload();setNotice('');}}>{c.refresh}</button>
    </div>
    <div role="status">{notice}</div>
    {remote.loading && <div role="status" aria-label={w.loading}><Skeleton lines={3}/></div>}
    {remote.failed && <AdminProblem message={c.readFailure} onRetry={remote.reload}/>}
    {remote.value && <section className="platform-ops-list" aria-label={c.inbox}>
      {remote.value.requests.length===0 && <Empty message={c.empty}/>}
      {remote.value.requests.map(request=><article className="platform-ops-entry card" key={request.id} data-testid="recovery-request-row">
        <div><h3 dir="auto"><bdi>{request.email}</bdi></h3><p className="muted">{fmt(request)}</p></div>
        <div><Badge tone={request.state==='pending'?'amber':request.state==='resolved'?'green':'gray'}>{c[request.state]}</Badge>
          <p className="muted">{instant(request.createdAt)}</p></div>
        <button type="button" className="btn outline" onClick={()=>show(request)}>{c.review}</button>
      </article>)}
    </section>}
    <div className="platform-ops-actions">
      {paging.hasPrevious&&<button className="btn outline" type="button" disabled={remote.loading} onClick={paging.previous}>{w.previous}</button>}
      {remote.value?.nextCursor&&<button className="btn outline" type="button" onClick={()=>paging.next(remote.value!.nextCursor!)}>{w.next}</button>}
    </div>
    {dialog?.stage==='review'&&<AdminDialog title={c.review} onClose={close}>
      <div className="platform-ops-dialog-body">
        <dl className="platform-ops-fields">
          <div><dt>{c.enteredEmail}</dt><dd><bdi>{dialog.request.email}</bdi></dd></div>
          <div><dt>{c.filter}</dt><dd>{c[dialog.request.state]}</dd></div>
          <div><dt>{c.submitted}</dt><dd>{instant(dialog.request.createdAt)}</dd></div>
          <div><dt>{c.kind}</dt><dd>{fmt(dialog.request)}</dd></div>
        </dl>
        {dialog.request.account?<div><strong>{c.matched}</strong><p dir="auto">{dialog.request.account.name||w.missing}</p>
          <p><bdi>{dialog.request.account.email}</bdi></p>
          <p>{roleName(dialog.request.account.role)} · {statusName(dialog.request.account.status)}</p></div>:<p className="alert amber">{c.noMatch}</p>}
        {dialog.request.state==='pending'&&<>
          <p>{c.contact}</p><p className="muted">{c.issueHelp}</p>
          {dialog.request.kind==='both'&&<p className="alert amber">{c.bothHelp}</p>}
          {dialog.request.account?.id===viewer?<p className="alert amber">{c.self}</p>:dialog.request.account?.status==='active'?
            <><label className="recovery-verification"><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/><span>{c.verify}</span></label>
              <div className="platform-ops-actions">
                {dialog.request.kind!=='pin'&&<button type="button" disabled={!verified} className="btn primary" onClick={()=>issue(dialog.request,'reset')}>{r.passwordLink}</button>}
                {dialog.request.kind!=='password'&&<button type="button" disabled={!verified} className="btn outline" onClick={()=>issue(dialog.request,'pin')}>{r.pinLink}</button>}
              </div></>:dialog.request.account?<p className="alert amber">{c.inactive}</p>:null}
          <div className="platform-ops-actions">
            <button type="button" className="btn outline" onClick={()=>setDialog({stage:'confirm',request:dialog.request,decision:'resolved'})}>{c.handle}</button>
            <button type="button" className="btn outline" onClick={()=>setDialog({stage:'confirm',request:dialog.request,decision:'dismissed'})}>{c.dismiss}</button>
          </div>
        </>}
      </div>
    </AdminDialog>}
    {dialog?.stage==='issue'&&<CredentialRecoveryDialog account={dialog.account} kind={dialog.kind}
      onClose={()=>show(dialog.request)} onReceipt={receipt=>setDialog({stage:'receipt',request:dialog.request,kind:dialog.kind,receipt})}/>}
    {dialog?.stage==='receipt'&&<AdminReceipt kind={dialog.kind} receipt={dialog.receipt} onClose={()=>show(dialog.request)}/>}
    {dialog?.stage==='confirm'&&<AdminDialog title={dialog.decision==='resolved'?c.handle:c.dismiss} onClose={close} preventClose={busy}
      footer={<><button type="button" className="btn outline" disabled={busy} onClick={()=>show(dialog.request)}>{c.cancel}</button>
        <button type="button" className="btn primary" disabled={busy||failed} onClick={()=>void decide()}>{c.confirm}</button></>}>
      <p>{dialog.decision==='resolved'?c.handleConfirm:c.dismissConfirm}</p>{failed&&<AdminProblem message={c.reviewFailed}/>}
    </AdminDialog>}
  </div>;
}
