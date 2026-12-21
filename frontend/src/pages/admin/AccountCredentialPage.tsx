import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ApiError, completeAccountLink } from '../../api/client';
import { Field } from '../../components/ui';
import { useFacilityCopy } from '../public-ui/facility-copy';
import { PublicFrame } from '../public-ui/PublicFrame';
import { dropAccountEntry, getAccountEntry, type CredentialKind } from './account-entry';

export function AccountCredentialPage({ kind }: { kind: CredentialKind }) {
  const { t } = useTranslation();
  const invite = kind === 'invite';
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
  const outcome = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    live.current = true;
    const leave = () => { dropAccountEntry(kind); setToken(null); setPassword(''); setConfirm(''); setTemporary(''); };
    window.addEventListener('pagehide', leave);
    return () => { live.current = false; window.removeEventListener('pagehide', leave); };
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
    if (password !== confirm) { setError(t('adminPasswordMismatch')); return; }
    if (password.length < 12 || password.length > 100 || new TextEncoder().encode(password).length > 256 || !password.trim()) {
      setError(t('adminPasswordLength'));
      return;
    }
    working.current = true;
    setBusy(true);
    try {
      if (invite && temporary) await completeAccountLink(kind, token, password, temporary);
      else await completeAccountLink(kind, token, password);
      dropAccountEntry(kind);
      if (live.current) { forget(); setDone(true); }
    } catch (failure) {
      if (!live.current) return;
      if (failure instanceof ApiError && failure.status === 410) {
        forget();
        setError(t('adminCredentialClosed'));
      } else if (failure instanceof ApiError && failure.status === 400) {
        setError(invite && failure.message.includes('Temporary password required') ? c.trMissing : t('adminPasswordLength'));
      } else if (invite && failure instanceof ApiError && failure.status === 403) {
        setTemporary(''); setError(c.trBad);
      } else {
        setError(t('adminCredentialUncertain'));
      }
    } finally {
      working.current = false;
      if (live.current) setBusy(false);
    }
  }

  return <PublicFrame>
    <section className="public-container public-entry" aria-labelledby="credential-title">
      <div className="public-entry__card">
        <header className="public-entry__heading">
          <h1 id="credential-title" tabIndex={-1} ref={outcome}>
            {t(done ? 'adminCredentialSaved' : invite ? 'adminSetPassword' : 'adminResetPassword')}
          </h1>
        </header>
        <div className="auth-body">
          {done ? <p role="status">{t('adminCredentialSignIn')}</p>
            : token ? <form onSubmit={submit} aria-busy={busy}>
              <p className="muted">{t(invite ? 'adminAcceptInstructions' : 'adminResetInstructions')}</p>
              {invite && <Field label={c.trUser} hint={c.trUserHint}><input type="password" name="activation-password" className="input" dir="ltr" autoComplete="off"
                maxLength={100} disabled={busy} value={temporary} onChange={e=>setTemporary(e.target.value)}/></Field>}
              <Field label={t('adminNewPassword')} hint={t('adminPasswordLength')}>
                <input className="input" type="password" name="new-password" autoComplete="new-password" required
                  minLength={12} maxLength={100} value={password} onChange={event => setPassword(event.target.value)} disabled={busy} />
              </Field>
              <Field label={t('adminConfirmPassword')}>
                <input className="input" type="password" name="confirm-password" autoComplete="new-password" required
                  maxLength={100} value={confirm} onChange={event => setConfirm(event.target.value)} disabled={busy} />
              </Field>
              {error && <p role="alert" className="error">{error}</p>}
              <button className="btn primary" type="submit" disabled={busy} aria-busy={busy}>
                {t(busy ? 'adminCredentialSaving' : invite ? 'adminAcceptInvitation' : 'adminSaveNewPassword')}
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
