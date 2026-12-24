import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, lookupRecoveryRequest, submitRecoveryRequest, type RecoveryRequestKind } from '../../api/client';
import { Field } from '../../components/ui';
import { useRecoveryRequestCopy } from '../../auth/recovery-request-copy';
import { AuthFrame } from '../public-ui/PublicFrame';

export function RecoveryRequestPage() {
  const c=useRecoveryRequestCopy();
  const [email,setEmail]=useState('');
  const [kind,setKind]=useState<RecoveryRequestKind>('password');
  const [busy,setBusy]=useState(false);
  const [receipt,setReceipt]=useState('');
  const [copied,setCopied]=useState(false);
  const [statusCode,setStatusCode]=useState('');
  const [statusBusy,setStatusBusy]=useState(false);
  const [state,setState]=useState<'received'|'closed'|null>(null);
  const [statusError,setStatusError]=useState<'limited'|'unavailable'|'statusMissing'|null>(null);
  const [error,setError]=useState<'limited'|'unavailable'|null>(null);
  const pending=useRef<AbortController|null>(null);
  const statusPending=useRef<AbortController|null>(null);
  const codeInput=useRef<HTMLInputElement>(null);
  const heading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{
    const leave=()=>{pending.current?.abort(); statusPending.current?.abort();pending.current=null;statusPending.current=null;
      setEmail('');setReceipt('');setCopied(false);setStatusCode('');setState(null);setError(null);setStatusError(null);setBusy(false);setStatusBusy(false);};
    window.addEventListener('pagehide',leave);
    return()=>{pending.current?.abort();statusPending.current?.abort();window.removeEventListener('pagehide',leave);};
  },[]);
  useEffect(()=>{if(receipt)heading.current?.focus();},[receipt]);
  function clearStatus() {
    statusPending.current?.abort();statusPending.current=null;
    setStatusBusy(false);setStatusCode('');setState(null);setStatusError(null);
  }
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(pending.current || !email.trim()) return;
    const attempt=new AbortController(); pending.current=attempt; setBusy(true); setError(null);
    try {
      const code=await submitRecoveryRequest(email.trim(),kind,attempt.signal);
      if(!attempt.signal.aborted) {clearStatus();setEmail('');setReceipt(code);setStatusCode(code);setCopied(false);}
    } catch(err) {
      if(!attempt.signal.aborted) setError(err instanceof ApiError && err.status===429?'limited':'unavailable');
    } finally {
      if(!attempt.signal.aborted){pending.current=null;setBusy(false);}
    }
  }
  async function copy() {
    if(!receipt)return;
    try{await navigator.clipboard.writeText(receipt);setCopied(true);}
    catch{codeInput.current?.focus();codeInput.current?.select();}
  }
  async function lookup(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(statusPending.current)return;
    const code=statusCode.trim();setState(null);setStatusError(null);
    if(!/^[A-Za-z0-9_-]{43}$/.test(code)){setStatusError('statusMissing');return;}
    const attempt=new AbortController();statusPending.current=attempt;setStatusBusy(true);
    try{const result=await lookupRecoveryRequest(code,attempt.signal);if(!attempt.signal.aborted)setState(result);}
    catch(err){if(!attempt.signal.aborted)setStatusError(err instanceof ApiError&&err.status===429?'limited':err instanceof ApiError&&err.status===404?'statusMissing':'unavailable');}
    finally{if(!attempt.signal.aborted){statusPending.current=null;setStatusBusy(false);}}
  }
  return <AuthFrame title={c.title} description={c.lead}>
    <div className="auth-body">
      {receipt?<div>
        <h2 tabIndex={-1} ref={heading}>{c.received}</h2><p role="status">{c.acknowledgment}</p><p className="muted">{c.noAutomatic}</p>
        <Field label={c.code} hint={c.saveCode}><input className="input" readOnly ref={codeInput} value={receipt} dir="ltr" autoComplete="off" spellCheck={false}/></Field>
        <div className="form-actions"><button type="button" className="btn outline" onClick={()=>void copy()}>{c.copyCode}</button>
          <button type="button" className="btn outline" onClick={()=>{clearStatus();setReceipt('');setKind('password');}}>{c.another}</button></div>
        {copied&&<p role="status">{c.copied}</p>}
      </div>:<form onSubmit={submit} aria-busy={busy}>
        <p className="muted">{c.advice}</p>
        <Field label={c.email}><input required className="input" name="recoveryEmail" dir="ltr" type="email" maxLength={254}
          spellCheck={false} autoComplete="email" disabled={busy} value={email} onChange={e=>setEmail(e.target.value)}/></Field>
        <Field label={c.kind}><select className="input" name="recoveryKind" disabled={busy} value={kind}
          onChange={e=>setKind(e.target.value as RecoveryRequestKind)}>
          <option value="password">{c.password}</option><option value="pin">{c.pin}</option><option value="both">{c.both}</option>
        </select></Field>
        {error && <p className="alert red" role="alert">{c[error]}</p>}
        <button type="submit" className="btn primary btn-block" disabled={busy}>{busy?c.sending:c.send}</button>
      </form>}
      <hr/>
      <form aria-busy={statusBusy} onSubmit={lookup}>
        <h2>{c.statusTitle}</h2>
        <Field label={c.statusInput}><input className="input" value={statusCode} name="recoveryStatusCode" dir="ltr" maxLength={43} minLength={43}
          autoComplete="off" spellCheck={false} required disabled={statusBusy} onChange={e=>{setStatusCode(e.target.value);setState(null);setStatusError(null);}}/></Field>
        <div className="form-actions"><button type="submit" className="btn primary" disabled={statusBusy}>{c.check}</button>
          <button type="button" className="btn outline" disabled={statusBusy} onClick={clearStatus}>{c.clearStatus}</button></div>
        {state&&<p role="status" className="alert">{state==='received'?c.statusReceived:c.statusClosed}</p>}
        {statusError&&<p role="alert" className="alert red">{c[statusError]}</p>}
      </form>
      <p><Link className="btn outline" to="/login">{c.back}</Link></p>
    </div>
  </AuthFrame>;
}
