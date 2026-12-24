import { SecretInput } from '../components/SecretInput';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { MAX_REPLACEMENT_PASSWORD, validReplacementPassword } from '../../../shared/password-policy.js';
import { ApiError, changeMyPassword } from '../api/client';
import { Field, useToast } from '../components/ui';
import { usePasswordChangeCopy } from './password-change-copy';
import './password-change-settings.css';

const empty = { current:'', next:'', confirm:'' };
type Values = typeof empty;
type Copy = ReturnType<typeof usePasswordChangeCopy>;
type Errors = Partial<Record<keyof Values, keyof Copy>>;
type Failure = 'expired' | 'conflict' | 'limited' | 'rejected' | 'uncertain';

export function PasswordChangeSettings() {
  const c = usePasswordChangeCopy();
  const { toast } = useToast();
  const headingId = useId();
  const formId = useId();
  const warningId = useId();
  const form = useRef<HTMLFormElement>(null);
  const launch = useRef<HTMLButtonElement>(null);
  const focusLaunch = useRef(false);
  const focusInvalid = useRef(false);
  const pending = useRef(false);
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Values>(empty);
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) form.current?.querySelector('input')?.focus();
    else if (focusLaunch.current) {
      launch.current?.focus();
      focusLaunch.current = false;
    }
  }, [open]);

  useEffect(() => {
    if (!busy && focusInvalid.current) {
      focusInvalid.current = false;
      form.current?.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus();
    }
  }, [busy, errors]);

  function edit(key: keyof Values, value: string) {
    setValues(previous => ({ ...previous, [key]:value }));
    setErrors(previous => ({ ...previous, [key]:undefined, ...(key === 'next' && { confirm:undefined }) }));
    setFailure(null);
  }

  function close() {
    if (pending.current) return;
    setValues(empty);
    setErrors({});
    setFailure(null);
    focusLaunch.current = true;
    setOpen(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    setFailure(null);
    const found: Errors = {};
    if (!values.current) found.current = 'required';
    if (!validReplacementPassword(values.next)) found.next = 'policy';
    else if (values.next !== values.next.trim()) found.next = 'spaces';
    else if (values.next === values.current) found.next = 'different';
    if (values.next !== values.confirm) found.confirm = 'mismatch';
    if (Object.keys(found).length) {
      focusInvalid.current = true;
      setErrors(found);
      return;
    }
    setErrors({});

    pending.current = true;
    setBusy(true);
    try {
      // No account ID or confirmation field leaves the browser. A confirmed
      // change retires the local session; the settings route's auth guard
      // returns the user to sign-in without making another logout request.
      if (await changeMyPassword(values.current, values.next)) toast(c.saved);
    } catch (reason) {
      if (!(reason instanceof ApiError)) setFailure('uncertain');
      else if (reason.status === 403 && reason.message === 'Current password was not accepted.') {
        focusInvalid.current = true;
        setErrors({ current:'incorrect' });
      } else {
        const issue = reason.status === 401 ? 'expired' : reason.status === 409 ? 'conflict'
          : reason.status === 429 ? 'limited' : reason.status === 400 ? 'rejected' : 'uncertain';
        setFailure(issue);
      }
    } finally {
      setValues(empty);
      pending.current = false;
      setBusy(false);
    }
  }

  const fields = [
    { key:'current', label:c.current, autoComplete:'current-password' },
    { key:'next', label:c.next, autoComplete:'new-password', hint:c.hint },
    { key:'confirm', label:c.confirm, autoComplete:'new-password' },
  ] as const;
  return <section className="card card--headed password-change-settings" aria-labelledby={headingId}>
    <div className="card-head"><h2 id={headingId}>{c.title}</h2></div>
    <div className="card-body">
      <p>{c.description}</p>
      {!open && <button ref={launch} type="button" className="btn outline" aria-controls={formId}
        onClick={()=>setOpen(true)}>{c.open}</button>}
      <div id={formId} hidden={!open}>
        {open && <form ref={form} noValidate aria-describedby={warningId} onSubmit={submit}>
          {fields.map(({ key, label, autoComplete, ...extra }) => {
            const error = errors[key];
            return <Field key={key} label={label} hint={'hint' in extra ? extra.hint : undefined} error={error ? c[error] : undefined}>
              <SecretInput className={error ? 'input invalid' : 'input'} name={'password-change-' + key} dir="ltr"
                autoComplete={autoComplete} spellCheck={false} autoCapitalize="none" maxLength={MAX_REPLACEMENT_PASSWORD}
                required readOnly={busy} value={values[key]} onChange={e=>edit(key,e.target.value)}/>
            </Field>;
          })}
          <p className="muted" id={warningId}>{c.warning}</p>
          {failure && <p className="alert red" role="alert">{c[failure]}</p>}
          <div className="password-change-actions">
            <button type="submit" className="btn primary" disabled={busy} aria-busy={busy}>{busy ? c.saving : c.save}</button>
            <button type="button" className="btn outline" disabled={busy} onClick={close}>{c.cancel}</button>
          </div>
        </form>}
      </div>
    </div>
  </section>;
}
