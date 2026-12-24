import { SecretInput } from '../components/SecretInput';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ApiError, getLoginPin, setLoginPin, type PinAction } from '../api/client';
import { Card, Field, PageHead, useToast } from '../components/ui';
import { useAuth } from './AuthContext';
import { PasswordChangeSettings } from './PasswordChangeSettings';
import { AuthenticatorSettings } from './AuthenticatorSettings';
import { PasskeySettings } from './PasskeySettings';
import { StaffContactSettings } from './StaffContactSettings';
import { pinDigits, usePinCopy } from './pin-copy';

function PinSettings() {
  const c = usePinCopy();
  const { t } = useTranslation();
  const { session, logout } = useAuth();
  const { toast } = useToast();
  const nav = useNavigate();
  const [load, setLoad] = useState(0);
  const [status, setStatus] = useState<'loading'|'unavailable'|'on'|'off'>('loading');
  const [action, setAction] = useState<PinAction|null>(null);
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState<keyof typeof c|null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const uid = session?.user.uid;
  useEffect(() => {
    const ctrl = new AbortController();
    setStatus('loading');
    void getLoginPin(ctrl.signal).then(enabled => {
      if (!ctrl.signal.aborted) setStatus(enabled ? 'on' : 'off');
    }).catch(() => { if (!ctrl.signal.aborted) setStatus('unavailable'); });
    return () => ctrl.abort();
  }, [uid,load]);
  function edit(next: PinAction|null) {
    setAction(next); setError(null); setPin(''); setPassword(''); setConfirmation('');
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!action || pending.current) return;
    setError(null);
    if (action !== 'disable' && !/^[0-9]{6,12}$/.test(pin)) { setError('badPin'); return; }
    if (action !== 'disable' && pin !== confirmation) { setError('mismatch'); return; }
    pending.current = true; setBusy(true);
    try {
      await setLoginPin(action, password, pin);
      edit(null);
      toast(c.saved);
      await logout();
      nav('/login', { replace:true });
    } catch (reason) {
      setPassword('');
      setError(reason instanceof ApiError && reason.status === 429 ? 'limited'
        : reason instanceof ApiError && reason.message === 'Current password was not accepted.' ? 'reauth' : 'failed');
    } finally { pending.current = false; setBusy(false); }
  }
  return <Card title={c.title}>
    <p>{c.description}</p>
    {status === 'loading' ? <p role="status">{t('loading')}</p> : status === 'unavailable' ? <>
      <p role="status">{c.unavailable}</p>
      <button type="button" className="btn outline" onClick={()=>setLoad(n=>n+1)}>{c.retry}</button>
    </> : <>
      <p>{status === 'on' ? c.on : c.off}</p>
      {!action ? <div className="form-actions">
        {status === 'off' ? <button className="btn outline" onClick={()=>edit('enable')}>{c.enable}</button> : <>
          <button className="btn outline" onClick={()=>edit('change')}>{c.change}</button>
          <button className="btn outline" onClick={()=>edit('disable')}>{c.disable}</button>
        </>}
      </div> : <form onSubmit={submit}>
        <Field label={c.current}><SecretInput className="input" name="currentPassword" maxLength={128}
          autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)}/></Field>
        {action !== 'disable' && <>
          <Field label={c.newPin} hint={c.hint}><SecretInput secretKind="pin" dir="ltr" className="input" name="newPin"
            autoComplete="off" inputMode="numeric" minLength={6} maxLength={12} required
            value={pin} onChange={e=>setPin(pinDigits(e.target.value))}/></Field>
          <Field label={c.confirm}><SecretInput secretKind="pin" dir="ltr" className="input" name="confirmPin"
            autoComplete="off" inputMode="numeric" minLength={6} maxLength={12} required
            value={confirmation} onChange={e=>setConfirmation(pinDigits(e.target.value))}/></Field>
        </>}
        <p>{action === 'disable' ? c.disableWarning : c.warning}</p>
        {error && <p className="alert red" role="alert">{c[error]}</p>}
        <div className="form-actions">
          <button className="btn primary" disabled={busy} aria-busy={busy}>{busy ? t('loading') : c[action]}</button>
          <button className="btn outline" type="button" disabled={busy} onClick={()=>edit(null)}>{c.cancel}</button>
        </div>
      </form>}
    </>}
  </Card>;
}

export default function AccountSecuritySettings({ standalone=false }: {standalone?:boolean}) {
  const { t } = useTranslation();
  const { session } = useAuth();
  return <>
    {standalone && <PageHead title={t('settings')}/>}
    {session?.user.role !== 'patient' && <StaffContactSettings key={'contact:' + session?.user.uid}/>}
    <PasswordChangeSettings key={"password:" + session?.user.uid}/>
    <PinSettings key={session?.user.uid}/>
    <AuthenticatorSettings key={"mfa:" + session?.user.uid}/>
    <PasskeySettings/>
  </>;
}
