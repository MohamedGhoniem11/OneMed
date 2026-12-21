import { useCallback, useEffect, useRef, useState } from 'react';
import { Empty, Field, Skeleton } from '../../../components/ui';
import { TemporaryActivationInput } from '../../public-ui/FacilityFields';
import { useFacilityCopy } from '../../public-ui/facility-copy';
import { Organizations, staffProblem, StaffDetailsForm } from '../../public-ui/StaffRequest';
import { decideStaffRequest, inviteStaff, staffRequests, staffRoles,
  type Invitation, type StaffRequest, type StaffRole, type StaffState } from '../../public-ui/staff-registration-api';
import { staffRoleKey, useStaffCopy } from '../../public-ui/staff-registration-copy';
import { AdminDialog, AdminProblem, AdminReceipt, trustedAccountLink } from '../shared';
import { useOpsCursor, useOpsRead } from './useOpsRead';
import { useOpsCopy } from './copy';

type Dialog = { mode: 'invite' } | { mode: 'review' | 'decline'; request: StaffRequest } | { mode: 'receipt'; receipt: Invitation };
const statuses: StaffState[] = ['pending', 'approved', 'declined'];

export function StaffRegistrationPanel() {
  const { copy } = useStaffCopy();
  const [open, setOpen] = useState(false);
  return <section className="staff-admin-panel">
    <button type="button" className="btn outline" aria-expanded={open} onClick={() => setOpen(v => !v)}>
      {open ? copy.closeRequests : copy.openRequests}
    </button>
    {open && <Requests />}
  </section>;
}

function Requests() {
  const { t, copy, language } = useStaffCopy();
  const { text: words } = useOpsCopy();
  const c = useFacilityCopy();
  const [choice,choose]=useState<''|'match'|'create'>('');
  const [knownOrg,setOrg]=useState('');
  const [temp,setTemp]=useState('');
  const [useTemp,setUseTemp]=useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [status, setStatus] = useState<StaffState>('pending');
  const [role, setRole] = useState<StaffRole>('lab_staff');
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [inviting, setInviting] = useState(false);
  const write = useRef<AbortController>();
  const paging = useOpsCursor();
  const read = useCallback((signal: AbortSignal) => staffRequests(status, paging.cursor, signal), [status, paging.cursor]);
  const state = useOpsRead(read);
  useEffect(() => () => write.current?.abort(), []);
  const date = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' });
  const show = (next: Dialog | null) => { setProblem(''); setReason(''); choose(''); setOrg(''); setTemp(''); setUseTemp(false); setDialog(next); };
  const validate = (value: Invitation) => {
    if (!trustedAccountLink(value.acceptPath, window.location.origin, 'invite') || !(Date.parse(value.expiresAt) > Date.now())) {
      throw new Error('Invalid invitation response');
    }
    return value;
  };
  async function decide(action: 'approve' | 'decline', request: StaffRequest) {
    if (write.current || request.status !== 'pending') return;
    const attempt = new AbortController();
    write.current = attempt;
    setBusy(true);
    setProblem('');
    setNotice('');
    try {
      if (action === 'approve') {
        const proposed = !request.organizationId && request.facility;
        if (proposed && (!choice || choice === 'match' && !knownOrg)) { setProblem(c.same); return; }
        if (useTemp && (temp.length<12 || temp.trim()!==temp)) { setProblem(c.trHint); return; }
        const receipt = validate(await decideStaffRequest(request.id, 'approve', attempt.signal,
          { ...(proposed && (choice === 'create' ? { createFacility:true } : { organizationId:knownOrg })), ...(useTemp && {temporaryPassword:temp}) }));
        if (!attempt.signal.aborted) show({ mode: 'receipt', receipt });
      } else {
        const value = await decideStaffRequest(request.id, 'decline', attempt.signal, reason.replace(/\s+/g, ' ').trim());
        if (value.status !== 'declined') throw new Error('Decline not confirmed');
        if (!attempt.signal.aborted) show(null);
      }
      if (!attempt.signal.aborted) {
        setNotice(copy.decisionDone);
        paging.reset();
        state.reload();
      }
    } catch (error) {
      if (!attempt.signal.aborted) setProblem(staffProblem(error, copy));
    } finally {
      if (write.current === attempt) write.current = undefined;
      if (!attempt.signal.aborted) setBusy(false);
    }
  }
  return <>
    <h2>{copy.requestsTitle}</h2>
    <p>{copy.requestsLead}</p>
    <button type="button" className="btn primary" onClick={() => show({ mode: 'invite' })}>{copy.direct}</button>
    <Field label={copy.filter}>
      <select className="input" value={status} onChange={event => {
        paging.reset(); setStatus(event.target.value as StaffState);
      }}>{statuses.map(value => <option key={value} value={value}>{copy[value]}</option>)}</select>
    </Field>
    <p role="status" className="hint">{notice}</p>
    {state.loading && <div role="status" aria-label={t('loading')}><Skeleton lines={3} /></div>}
    {state.failed && <AdminProblem message={copy.generalFailed} onRetry={state.reload} />}
    {state.value && !state.loading && !state.failed && <>
      {state.value.items.length === 0 && <Empty message={copy.noRequests} />}
      <div className="platform-ops-list">{state.value.items.map(request => <article className="card" key={request.id}>
        <div><bdi lang="en" dir="ltr">{request.nameEn}</bdi> / <bdi lang="ar" dir="rtl">{request.nameAr}</bdi></div>
        <p><bdi dir="ltr">{request.email}</bdi></p>
        <p>{t(staffRoleKey[request.role])} · <bdi>{request.organizationName || request.organizationId}</bdi></p>
        <button type="button" className="btn outline" onClick={() => show({ mode: 'review', request })}>{copy.review}</button>
      </article>)}</div>
      <div className="platform-ops-actions">
        {paging.hasPrevious && <button type="button" className="btn outline" onClick={paging.previous}>{words.previous}</button>}
        {state.value.nextCursor && <button type="button" className="btn outline"
          onClick={() => paging.next(state.value!.nextCursor!)}>{copy.more}</button>}
      </div>
    </>}
    {dialog?.mode === 'invite' && <AdminDialog title={copy.direct} description={copy.directLead} preventClose={inviting}
      onClose={() => { if (!inviting) show(null); }}>
      <Field label={t('role')}>
        <select className="input" value={role} disabled={inviting} onChange={e => setRole(e.target.value as StaffRole)}>
          {staffRoles.map(value => <option key={value} value={value}>{t(staffRoleKey[value])}</option>)}
        </select>
      </Field>
      <StaffDetailsForm key={role} role={role} admin submitLabel={copy.direct} onSend={async (draft, signal) => {
        setInviting(true);
        try { return validate(await inviteStaff(draft, signal)); }
        finally { if (!signal.aborted) setInviting(false); }
      }} onSuccess={value => { if ('acceptPath' in value) show({ mode: 'receipt', receipt: value }); }} />
    </AdminDialog>}
    {dialog?.mode === 'receipt' && <AdminReceipt kind="invite" receipt={dialog.receipt} onClose={() => show(null)} />}
    {(dialog?.mode === 'review' || dialog?.mode === 'decline') && <AdminDialog
      title={dialog.mode === 'decline' ? copy.decline : copy.review} preventClose={busy}
      description={dialog.request.status !== 'pending' ? undefined : dialog.mode === 'decline' ? copy.declineLead : copy.approveLead}
      onClose={() => { if (!busy) show(null); }}>
      <dl className="confirm-list">
        <dt>{t('fullNameEnglish')}</dt><dd><bdi lang="en" dir="ltr">{dialog.request.nameEn}</bdi></dd>
        <dt>{t('fullNameArabic')}</dt><dd><bdi lang="ar" dir="rtl">{dialog.request.nameAr}</bdi></dd>
        <dt>{t('email')}</dt><dd><bdi dir="ltr">{dialog.request.email}</bdi></dd>
        <dt>{t('role')}</dt><dd>{t(staffRoleKey[dialog.request.role])}</dd>
        <dt>{copy.organization}</dt><dd><bdi>{dialog.request.organizationName || dialog.request.organizationId}</bdi></dd>
        {dialog.request.workTitle && <><dt>{c.reviewTitle}</dt><dd dir="auto">{dialog.request.workTitle}</dd></>}
        {dialog.request.facility && <>
          <dt>{c.arName}</dt><dd dir="rtl">{dialog.request.facility.nameAr}</dd><dt>{c.enName}</dt><dd dir="ltr">{dialog.request.facility.nameEn}</dd>
          <dt>{c.city}</dt><dd dir="auto">{dialog.request.facility.city}</dd><dt>{c.address}</dt><dd dir="auto">{dialog.request.facility.address}</dd>
          <dt>{c.license}</dt><dd dir="auto">{dialog.request.facility.licenseNumber}</dd>
          {dialog.request.facility.hours && <><dt>{c.hours}</dt><dd>{dialog.request.facility.hours}</dd></>}
        </>}
        <dt>{copy.filter}</dt><dd>{copy[dialog.request.status]}</dd>
        {Number.isFinite(Date.parse(dialog.request.createdAt)) && <>
          <dt>{copy.createdAt}</dt><dd>{date.format(new Date(dialog.request.createdAt))}</dd>
        </>}
        {dialog.request.reason && <><dt>{copy.reason}</dt><dd><bdi>{dialog.request.reason}</bdi></dd></>}
      </dl>
      {dialog.mode==='review' && dialog.request.status==='pending' && <>
        {!dialog.request.organizationId && dialog.request.facility && <fieldset className="staff-request-fields" disabled={busy}>
          <legend>{c.resolve}</legend>
          <label><input type="radio" name="staff-resolution" checked={choice==='match'} onChange={()=>choose('match')}/> {c.match}</label>
          <label><input type="radio" name="staff-resolution" checked={choice==='create'} onChange={()=>choose('create')}/> {c.create}</label>
          {choice==='match' && <Organizations role={dialog.request.role} value={knownOrg} onChange={setOrg} disabled={busy}/>}
          {choice==='create' && <p className="hint">{c.pending}</p>}
        </fieldset>}
        <TemporaryActivationInput value={temp} set={setTemp} onToggle={setUseTemp}/>
      </>}
      {dialog.mode === 'decline' && <Field label={copy.reason}>
        <textarea className="input" dir="auto" maxLength={500} disabled={busy} rows={3} value={reason} onChange={e => setReason(e.target.value)} />
      </Field>}
      {problem && <AdminProblem message={problem} />}
      {dialog.request.status === 'pending' && <div className="admin-toolbar admin-dialog-actions">
        {dialog.mode === 'review' ? <>
          <button type="button" disabled={busy} className="btn primary" onClick={() => void decide('approve', dialog.request)}>
            {busy ? t('loading') : copy.approve}
          </button>
          <button type="button" disabled={busy} className="btn outline" onClick={() => show({ mode: 'decline', request: dialog.request })}>{copy.decline}</button>
        </> : <>
          <button type="button" disabled={busy} className="btn primary" onClick={() => void decide('decline', dialog.request)}>
            {busy ? t('loading') : copy.decline}
          </button>
          <button type="button" disabled={busy} className="btn outline" onClick={() => show({ mode: 'review', request: dialog.request })}>{t('cancel')}</button>
        </>}
      </div>}
    </AdminDialog>}
  </>;
}
