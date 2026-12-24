import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../../../api/client';
import { useRecoveryCopy } from '../../../auth/recovery-copy';
import { SecretInput } from '../../../components/SecretInput';
import { Field } from '../../../components/ui';
import { AdminDialog, AdminProblem, trustedAccountLink } from '../shared';
import { issueRecovery, type Account, type RecoveryKind, type RecoveryReason, type ResetReceipt } from './api';
import { useOpsCopy } from './copy';

export function CredentialRecoveryDialog({ account, kind, onClose, onReceipt }: {
  account: Account; kind: RecoveryKind; onClose: () => void; onReceipt: (r: ResetReceipt) => void;
}) {
  const c = useRecoveryCopy();
  const { text:w, roleName } = useOpsCopy();
  const passwordReset = kind === 'reset';
  const title = passwordReset ? c.passwordLink : c.pinLink;
  const formId = useId();
  const [reason, setReason] = useState<RecoveryReason | ''>('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [closed, setClosed] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => {
    const hide = () => { pending.current?.abort(); onClose(); };
    window.addEventListener('pagehide', hide);
    return () => { window.removeEventListener('pagehide', hide); };
  }, [onClose]);
  useEffect(() => () => pending.current?.abort(), []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!reason || !password || pending.current || closed) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true); setError('');
    try {
      const result = await issueRecovery(account.id, kind, reason, password, controller.signal);
      if (controller.signal.aborted) return;
      if (result.delivery !== 'manual' || !trustedAccountLink(result.acceptPath,window.location.origin,kind)
          || !(Date.parse(result.expiresAt) > Date.now())) throw new Error('Unconfirmed receipt');
      setPassword('');
      onReceipt(result);
    } catch (err) {
      if (controller.signal.aborted) return;
      setPassword('');
      const status = err instanceof ApiError ? err.status : 0;
      const incorrect = status === 403 && err instanceof ApiError && err.message === 'Current password was not accepted.';
      const retryable = incorrect || status === 429;
      setClosed(!retryable);
      setError(incorrect ? c.incorrect : status === 429 ? c.limited : status === 401 || status === 403 ? c.signedOut
        : status === 409 || status === 400 ? c.ineligible : c.failed);
    } finally {
      if (!controller.signal.aborted) { pending.current = null; setBusy(false); }
    }
  }
  return <AdminDialog title={title} preventClose={busy} onClose={onClose} footer={<>
    <button type="button" className="btn outline" disabled={busy} onClick={onClose}>{w.cancel}</button>
    <button type="submit" form={formId} className="btn primary" disabled={!password || !reason || busy || closed}
      aria-busy={busy}>{title}</button>
  </>}>
    <form id={formId} className="platform-ops-dialog-body" onSubmit={submit}>
      <div><strong>{c.account}</strong><div><bdi>{account.name || w.missing}</bdi> · {roleName(account.role)}</div>
        {account.email && <bdi>{account.email}</bdi>}</div>
      <p>{passwordReset ? c.passwordHelp : c.pinHelp}</p><p className="muted">{c.effect}</p>
      <Field label={c.reason}><select name="recoveryReason" className="input" required disabled={busy || closed}
        value={reason} onChange={e => setReason(e.target.value as RecoveryReason | '')}>
        <option value="">{c.selectReason}</option><option value="forgotten">{c.forgotten}</option>
        <option value="suspected_compromise">{c.suspected}</option><option value="owner_request">{c.requested}</option>
      </select></Field>
      <Field label={c.operatorPassword}><SecretInput name="operatorPassword" autoComplete="current-password" dir="ltr"
        className="input" disabled={busy || closed} maxLength={128} required value={password}
        onChange={e => setPassword(e.target.value)}/></Field>
      {error && <AdminProblem message={error}/>}
    </form>
  </AdminDialog>;
}
