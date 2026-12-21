import { useEffect, useRef, useState } from 'react';
import { normalizeFullName } from '../../../../shared/person-names.js';
import { ApiError } from '../../api/client';
import { BilingualNameFields, nameErrors } from '../../components/BilingualNameFields';
import { Field } from '../../components/ui';
import { blankFacility, FacilityFields, TemporaryActivationInput } from './FacilityFields';
import { useFacilityCopy } from './facility-copy';
import { staffOrganizations, isReceipt, readStaffDecision, submitStaffRequest,
  type StaffDecision, type StaffInput, type StaffOrganization, type StaffReceipt, type StaffRole } from './staff-registration-api';
import { useStaffCopy, type StaffCopy } from './staff-registration-copy';
import './staff-registration.css';

export function staffProblem(error: unknown, copy: StaffCopy) {
  return error instanceof ApiError && error.status === 429 ? copy.limited
    : error instanceof ApiError && [400, 403, 409, 422].includes(error.status) ? copy.blocked : copy.generalFailed;
}

export function Organizations({ role, value, onChange, disabled, error, manage=false }: {
  manage?: boolean;
  role: StaffRole; value: string; onChange: (id: string) => void; disabled: boolean; error?: string;
}) {
  const { t, copy, language } = useStaffCopy();
  const info = useFacilityCopy();
  const [items, setItems] = useState<StaffOrganization[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [cursor, setCursor] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    setFailed(false);
    setLoading(true);
    staffOrganizations(role, request.signal, cursor, manage).then(page => {
      if (request.signal.aborted) return;
      setItems(current => [...new Map([...(cursor ? current : []), ...page.items].map(item => [item.id, item])).values()]);
      setNext(page.nextCursor);
    }).catch(() => { if (!request.signal.aborted) setFailed(true); })
      .finally(() => { if (!request.signal.aborted) setLoading(false); });
    return () => request.abort();
  }, [role, cursor, attempt, manage]);
  return <div>
    <Field label={copy.organization} error={error} hint={manage ? info.reissue : info.existingHint}>
      <select className="input" required disabled={disabled || loading && !items.length} value={value} onChange={e => onChange(e.target.value)}>
        <option value="">{copy.selectOrganization}</option>
        {items.map(item => <option key={item.id} value={item.id}>{(language.startsWith('ar') ? item.nameAr : item.nameEn) || item.name}{item.city ? ' · ' + item.city : ''}{item.pending ? ' (' + info.pendingStatus + ')' : ''}</option>)}
      </select>
    </Field>
    {loading && <p className="hint" role="status">{t('loading')}</p>}
    {failed && <div role="alert"><p>{copy.organizationFailed}</p>
      <button className="btn outline" type="button" onClick={() => setAttempt(a => a + 1)}>{t('adminTryAgain')}</button>
    </div>}
    {!loading && !failed && !items.length && <p className="hint">{copy.emptyOrganizations}</p>}
    {next && !failed && <button type="button" className="btn outline" disabled={loading || disabled}
      onClick={() => setCursor(next)}>{copy.more}</button>}
  </div>;
}

export function StaffDetailsForm({ role, onSend, onSuccess, submitLabel, admin = false }: {
  admin?: boolean;
  role: StaffRole;
  onSend: (draft: StaffInput, signal: AbortSignal) => Promise<StaffReceipt | { acceptPath: string; expiresAt: string }>;
  onSuccess: (receipt: StaffReceipt | { acceptPath: string; expiresAt: string }) => void;
  submitLabel: string;
}) {
  const { t, copy } = useStaffCopy();
  const [form, setForm] = useState({ nameEn: '', nameAr: '', email: '', workTitle: '', organizationId: '' });
  const [unlisted, setUnlisted] = useState(false);
  const [facility, setFacility] = useState(blankFacility);
  const [temporaryPassword,setTemp] = useState('');
  const c = useFacilityCopy();
  const [errors, setErrors] = useState<Record<string,string>>({});
  const [busy, setBusy] = useState(false);
  const fields = useRef<HTMLFormElement>(null);
  const write = useRef<AbortController>();
  useEffect(() => () => write.current?.abort(), []);
  useEffect(() => { fields.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(); }, [errors]);
  const set = (key: keyof typeof form, value: string) => setForm(draft => ({ ...draft, [key]: value }));
  return <form ref={fields} noValidate onSubmit={async event => {
    event.preventDefault();
    if (write.current) return;
    const found = nameErrors(form, t);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) found.email = t('invalidEmail');
    if (!unlisted && !form.organizationId) found.organization = copy.selectOrganization;
    if (unlisted && Object.keys(blankFacility).some(k=>!facility[k as keyof typeof blankFacility]?.trim())) found.form=c.missing;
    if (admin && fields.current?.querySelector('input[name=temporaryPassword]') && (temporaryPassword.length<12 || temporaryPassword.trim()!==temporaryPassword)) found.form=c.trHint;
    setErrors(found);
    if (Object.keys(found).length) return;
    const attempt = new AbortController();
    write.current = attempt;
    setBusy(true);
    try {
      const receipt = await onSend({
        role, ...(unlisted ? {facility:Object.fromEntries(Object.entries(facility).filter(([,value])=>value.trim())) as typeof facility} : { organizationId: form.organizationId }),
        ...(form.workTitle.trim() && {workTitle:form.workTitle.trim()}), ...(admin && temporaryPassword && {temporaryPassword}), email: form.email.trim(),
        nameEn: normalizeFullName(form.nameEn), nameAr: normalizeFullName(form.nameAr),
      }, attempt.signal);
      if (!attempt.signal.aborted) onSuccess(receipt);
    } catch (error) {
      if (!attempt.signal.aborted) setErrors({ form: staffProblem(error, copy) });
    } finally {
      if (write.current === attempt) write.current = undefined;
      if (!attempt.signal.aborted) setBusy(false);
    }
  }}>
    {errors.form && <p className="alert red" role="alert">{errors.form}</p>}
    <fieldset className="staff-request-fields" disabled={busy}>
      <legend>{c.identity}</legend>
      <BilingualNameFields values={form} errors={errors} onChange={set} hint={c.identityHint} />
      <Field label={t('email')} error={errors.email}>
        <input className="input" dir="ltr" type="email" name="staff-email" autoComplete="email"
          maxLength={254} required value={form.email} onChange={e => set('email', e.target.value)} />
      </Field>
      <Field label={c.title} hint={c[role === 'lab_staff' ? 'labTitle' : role === 'pharmacy' ? 'pharmacyTitle' : 'hospitalTitle']}>
        <input className="input" dir="auto" name="staff-work-title" maxLength={80} value={form.workTitle} onChange={e=>set('workTitle',e.target.value)}/>
      </Field>
      <fieldset className="staff-facility-toggle"><legend>{c.facility}</legend>
        <label><input type="radio" name="staff-facility-mode" checked={!unlisted} onChange={()=>setUnlisted(false)}/> {admin ? c.adminExisting : c.existing}</label>
        <label><input type="radio" name="staff-facility-mode" checked={unlisted} onChange={()=>setUnlisted(true)}/> {admin ? c.adminNew : c.newFacility}</label>
      </fieldset>
      {unlisted ? <FacilityFields role={role} value={facility} set={setFacility}/> :
        <Organizations manage={admin} role={role} value={form.organizationId} disabled={busy} error={errors.organization} onChange={id => set('organizationId', id)} />}
      {admin && <TemporaryActivationInput value={temporaryPassword} set={setTemp}/>}
      <div className="form-actions"><button type="submit" className="btn primary" disabled={busy} aria-busy={busy}>
        {busy ? t('loading') : submitLabel}
      </button></div>
    </fieldset>
  </form>;
}

function Receipt({ value, onCheck }: { value: StaffReceipt; onCheck: () => void }) {
  const { copy, language } = useStaffCopy();
  const field = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [notice, setNotice] = useState('');
  useEffect(() => { heading.current?.focus(); }, []);
  const expires = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value.expiresAt));
  return <>
    <h2 ref={heading} tabIndex={-1}>{copy.submitted}</h2>
    <p>{copy.keepReceipt}</p>
    <p className="hint">{copy.expires.replace('{{date}}', expires)}</p>
    <Field label={copy.receipt}><input ref={field} dir="ltr" className="input" readOnly value={value.receipt} autoComplete="off" spellCheck={false} /></Field>
    <button className="btn outline" type="button" onClick={async () => {
      try { await navigator.clipboard.writeText(value.receipt); setNotice(copy.copied); }
      catch { field.current?.focus(); field.current?.select(); setNotice(copy.copyManually); }
    }}>{copy.copyReceipt}</button>{' '}
    <button className="btn primary" type="button" onClick={onCheck}>{copy.check}</button>
    <p className="hint" role="status">{notice}</p>
  </>;
}

export function StaffRequestForm({ role }: { role: StaffRole }) {
  const { copy } = useStaffCopy();
  const [receipt, setReceipt] = useState<StaffReceipt | null>(null);
  const [check, setCheck] = useState(false);
  return <section className="auth-body staff-request">
    {receipt ? <Receipt value={receipt} onCheck={() => setCheck(true)} /> : <>
      <h2>{copy.requestTitle}</h2>
      <p>{copy.requestLead}</p>
      <StaffDetailsForm role={role} submitLabel={copy.submit} onSend={submitStaffRequest}
        onSuccess={value => { if ('receipt' in value) setReceipt(value); }} />
    </>}
    {receipt && check && <StaffStatusForm initial={receipt.receipt} />}
  </section>;
}

function StaffStatusForm({ initial = '' }: { initial?: string }) {
  const { t, copy } = useStaffCopy();
  const [receipt, setReceipt] = useState(initial);
  const [decision, setDecision] = useState<StaffDecision>();
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const write = useRef<AbortController>();
  useEffect(() => () => write.current?.abort(), []);
  return <form noValidate onSubmit={async event => {
    event.preventDefault();
    if (write.current) return;
    setDecision(undefined);
    setProblem('');
    if (!isReceipt(receipt.trim())) { setProblem(copy.invalidReceipt); return; }
    const request = new AbortController();
    write.current = request;
    setBusy(true);
    try {
      const result = await readStaffDecision(receipt.trim(), request.signal);
      if (!request.signal.aborted) setDecision(result);
    } catch (error) {
      if (!request.signal.aborted) setProblem(error instanceof ApiError && [404, 410].includes(error.status)
        ? copy.noDecision : staffProblem(error, copy));
    } finally {
      if (write.current === request) write.current = undefined;
      if (!request.signal.aborted) setBusy(false);
    }
  }}>
    <p>{copy.checkLead}</p>
    <Field label={copy.receipt} error={problem || undefined}>
      <input className="input" name="request-receipt" dir="ltr" required autoComplete="off" autoCapitalize="none" spellCheck={false}
        maxLength={48} disabled={busy} value={receipt} onChange={event => {
          setReceipt(event.target.value); setProblem(''); setDecision(undefined);
        }} />
    </Field>
    <button type="submit" className="btn primary" disabled={busy} aria-busy={busy}>{busy ? t('loading') : copy.checkNow}</button>

    {decision && <div role="status" className="alert">
      <strong>{copy[decision.status]}</strong>
      <p>{copy[decision.status === 'pending' ? 'pendingLead' : decision.status === 'approved' ? 'approvedLead' : 'declinedLead']}</p>
      {decision.status === 'declined' && decision.reason && <p><strong>{copy.reason}: </strong><bdi>{decision.reason}</bdi></p>}
    </div>}
  </form>;
}

export function StaffStatus() {
  const { copy } = useStaffCopy();
  const [open, setOpen] = useState(false);
  return <details className="auth-body staff-status" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{copy.check}</summary>
    {open && <StaffStatusForm />}
  </details>;
}
