import { validReplacementPassword } from '../../../../shared/password-policy.js';
import { useRecoveryCopy } from '../../auth/recovery-copy';
import { SecretInput } from '../../components/SecretInput';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ApiError, completeAccountLink } from '../../api/client';
import { Field } from '../../components/ui';
import { useFacilityCopy } from '../public-ui/facility-copy';
import { PublicFrame } from '../public-ui/PublicFrame';
import { captureAccountEntry, dropAccountEntry, getAccountEntry, type CredentialKind } from './account-entry';

export function AccountCredentialPage({ kind }: { kind: CredentialKind }) {
  const { t } = useTranslation();
  const invite = kind === 'invite';
  const pin = kind === 'pin';
  const r = useRecoveryCopy();
  const c=useFacilityCopy();
  const [temporary,setTemporary]=useState('');
  const [token, setToken] = useState(() => getAccountEntry(kind));
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const live = useRef(false);
  const generation = useRef(0);
  const [formVersion,setFormVersion] = useState(0);
  const outcome = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    live.current = true;
    const resetFields = () => {
      generation.current++; working.current = false; setBusy(false); setDone(false); setError('');
      setPassword(''); setConfirm(''); setTemporary('');
    };
    const replaceLink = () => { resetFields(); setFormVersion(value => value+1); setToken(captureAccountEntry(kind)); };
    const leave = () => { resetFields(); dropAccountEntry(kind); setToken(null); };
    if (window.location.hash || window.location.search) replaceLink();
    window.addEventListener('hashchange',replaceLink);
    window.addEventListener('pagehide', leave);
    const path = window.location.pathname;
    return () => {
      live.current = false; generation.current++;
      window.removeEventListener('hashchange',replaceLink);
      window.removeEventListener('pagehide', leave);
      if (window.location.pathname !== path) dropAccountEntry(kind);
    };
  }, [kind]);
  useEffect(() => { if (done) outcome.current?.focus(); }, [done]);

  function forget() {
    dropAccountEntry(kind);
    setToken(null);
    setPassword('');
    setConfirm('');
    setTemporary('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || working.current) return;
    setError('');
    if (invite && temporary && temporary === password) { setError(c.trBad); return; }
    if (pin && !password) return;
    if (!pin && password !== confirm) { setError(t('adminPasswordMismatch')); return; }
    if (!pin && !validReplacementPassword(password)) {
      setError(t('adminPasswordLength'));
      return;
    }
    const attempt = generation.current;
    working.current = true;
    setBusy(true);
    try {
      if (invite && temporary) await completeAccountLink(kind, token, password, temporary);
      else await completeAccountLink(kind, token, password);
      if (live.current && attempt === generation.current) { forget(); setDone(true); }
    } catch (failure) {
      if (!live.current || attempt !== generation.current) return;
      if (!invite) { setPassword(''); setConfirm(''); }
      if (failure instanceof ApiError && failure.status === 410) {
        forget();
        setError(t('adminCredentialClosed'));
      } else if (failure instanceof ApiError && failure.status === 429) {
        setError(r.limited);
      } else if (failure instanceof ApiError && failure.status === 409) {
        forget(); setError(r.conflict);
      } else if (pin && failure instanceof ApiError && failure.status === 403) {
        setError(r.incorrect);
      } else if (failure instanceof ApiError && failure.status === 400 && !pin) {
        setError(invite && failure.message.includes('Temporary password required') ? c.trMissing : t('adminPasswordLength'));
      } else if (invite && failure instanceof ApiError && failure.status === 403) {
        setTemporary(''); setError(c.trBad);
      } else {
        if (!invite) forget();
        setError(t('adminCredentialUncertain'));
      }
    } finally {
      if (live.current && attempt === generation.current) { working.current = false; setBusy(false); }
    }
  }

  return <PublicFrame>
    <section className="public-container public-entry" aria-labelledby="credential-title">
      <div className="public-entry__card">
        <header className="public-entry__heading">
          <h1 id="credential-title" tabIndex={-1} ref={outcome}>
            {pin ? (done ? r.removed : r.pinTitle) : t(done ? 'adminCredentialSaved' : invite ? 'adminSetPassword' : 'adminResetPassword')}
          </h1>
        </header>
        <div className="auth-body">
          {done ? <p role="status">{pin ? r.removedNext : t('adminCredentialSignIn')}</p>
            : token ? <form key={formVersion} onSubmit={submit} aria-busy={busy}>
              <p className="muted">{pin ? r.pinOwnerHelp : t(invite ? 'adminAcceptInstructions' : 'adminResetInstructions')}</p>
              {invite && <Field label={c.trUser} hint={c.trUserHint}><SecretInput name="activation-password" className="input" dir="ltr" autoComplete="off"
                maxLength={100} disabled={busy} value={temporary} onChange={e=>setTemporary(e.target.value)}/></Field>}
              {pin ? <Field label={r.ownerPassword}><SecretInput name="ownerPassword" dir="ltr" className="input"
                maxLength={128} required autoComplete="current-password" disabled={busy}
                value={password} onChange={e => setPassword(e.target.value)}/></Field> : <>
              <Field label={t('adminNewPassword')} hint={t('adminPasswordLength')}>
                <SecretInput className="input" name="new-password" autoComplete="new-password" required
                  minLength={12} maxLength={100} value={password} onChange={event => setPassword(event.target.value)} disabled={busy} />
              </Field>
              <Field label={t('adminConfirmPassword')}>
                <SecretInput className="input" name="confirm-password" autoComplete="new-password" required
                  maxLength={100} value={confirm} onChange={event => setConfirm(event.target.value)} disabled={busy} />
              </Field>
              </>}
              {error && <p role="alert" className="error">{error}</p>}
              <button className="btn primary" type="submit" disabled={busy} aria-busy={busy}>
                {!busy && pin ? r.remove : t(busy ? 'adminCredentialSaving' : invite ? 'adminAcceptInvitation' : 'adminSaveNewPassword')}
              </button>
            </form> : <p role="alert">{error || t('adminCredentialClosed')}</p>}
          {(!token || !busy) && <p><Link className={done ? 'btn primary' : 'btn outline'} to="/login" onClick={forget}>
            {t('adminGoSignIn')}
          </Link></p>}
        </div>
      </div>
    </section>
  </PublicFrame>;
}
