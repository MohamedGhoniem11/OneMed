import { useId, useCallback, useState, type FormEvent } from 'react';
import { Badge, ConfirmDialog, Field } from '../../../components/ui';
import { useAuth } from '../../../auth/AuthContext';
import { AdminDialog, AdminPage, AdminProblem, AdminReceipt } from '../shared';
import { deactivateHospitalStaff, getHospitalProfile, inviteHospitalStaff, listHospitalStaff, reactivateHospitalStaff,
  type ManualInvite, type StaffRow, type Status } from './api';
import { operationDate, useOperationsCopy, type OperationsCopy } from './copy';
import { OperationData, OperationPager } from './OperationParts';
import { useFacilityCopy } from '../../public-ui/facility-copy';
import { errorStatus, useOperationList, useOperationRead } from './useOperations';

export function HospitalStaffPage() {
  const { session } = useAuth();
  if (!session) return null;
  return <StaffPage key={session.user.uid} viewer={session.user.uid}/>;
}
function StaffPage({ viewer }: {viewer:string}) {
  const { copy, locale } = useOperationsCopy();
  const facilityCopy = useFacilityCopy();
  const profile = useOperationRead(getHospitalProfile);
  const [status, setStatus] = useState<Status | ''>('');
  const fetchStaff = useCallback(async (cursor: string | undefined, signal: AbortSignal) => {
    const { staff, pendingInvites, nextCursor } = await listHospitalStaff(status || undefined, cursor, signal);
    return { rows: staff, nextCursor, meta: pendingInvites };
  }, [status]);
  const list = useOperationList(fetchStaff);
  const [inviting, askInvite] = useState(false);
  const [receipt, setReceipt] = useState<ManualInvite | null>(null);
  const [target, setTarget] = useState<StaffRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const canEdit = profile.value?.permissionFlags.manageStaff === true;
  const inviteDone = (result: ManualInvite) => {
    askInvite(false); setReceipt(result); list.refresh();
  };
  const restoring = target?.status === 'inactive';
  async function changeAccess() {
    if (!target || target.id === viewer || !canEdit || busy) return;
    if (restoring && !target.canReactivate) return;
    setBusy(true); setProblem(''); setNotice('');
    try {
      if (restoring) await reactivateHospitalStaff(target.id);
      else await deactivateHospitalStaff(target.id);
      setNotice(restoring ? copy.reactivated : copy.deactivated);
      list.refresh();
    } catch (error) {
      setProblem(errorStatus(error) === 409 ? (restoring ? copy.reactivateConflict : copy.deactivateConflict) : copy.updateError);
    } finally { setBusy(false); setTarget(null); }
  }
  return <AdminPage sheetDialogs title={copy.staff} description={copy.staffHelp}
    actions={canEdit ? <button type="button" className="btn primary" onClick={() => askInvite(true)}>{copy.invite}</button> : null}>
    <div className="hospital-op">
      {profile.failed && <AdminProblem message={copy.permissionsUnverified} onRetry={profile.refresh}/>}
      {profile.value && !canEdit && <p className="muted">{copy.permissionMissing}</p>}
      <section className="admin-panel" aria-label={copy.staffList}>
        <h2>{copy.staffList}</h2>
        <div className="admin-toolbar">
          <Field label={copy.staffStatus}>
            <select className="input" value={status} onChange={e => {
              const value = e.target.value;
              setStatus(value === 'active' || value === 'inactive' ? value : '');
            }}>
              <option value="">{copy.allStatuses}</option><option value="active">{copy.active}</option>
              <option value="inactive">{copy.inactive}</option>
            </select>
          </Field>
        </div>
        {notice && <p role="status">{notice}</p>}
        {problem && <AdminProblem message={problem} onRetry={() => { setProblem(''); list.refresh(); }}/>}
        {list.page && !list.page.rows.length && <p className="muted">{copy.noStaff}</p>}
        {!!list.page?.rows.length && <ul className="hospital-op-rows">
          {list.page.rows.map(row => <li key={row.id}>
            <dl className="hospital-op-data">
              <OperationData label={copy.name}><strong dir="auto">{row.name || copy.notProvided}</strong> {row.id === viewer && <Badge tone="gray">{copy.yourAccount}</Badge>}</OperationData>
              {row.workTitle && <OperationData label={facilityCopy.reviewTitle}><bdi>{row.workTitle}</bdi></OperationData>}
              <OperationData label={copy.email}>{row.email || copy.notProvided}</OperationData>
              <OperationData label={copy.status}><Badge tone={row.status === 'active' ? 'green' : 'gray'}>{copy[row.status]}</Badge></OperationData>
              <OperationData label={copy.lastActive}>{operationDate(row.lastActiveAt, locale) || copy.withheld}</OperationData>
            </dl>
            {canEdit && row.id !== viewer && (row.status === 'active' || row.canReactivate) && <div className="hospital-op-row-actions">
              <button type="button" className={row.status === 'active' ? 'btn danger' : 'btn outline'} onClick={() => setTarget(row)}>
                {row.status === 'active' ? copy.deactivate : copy.reactivate}
              </button>
            </div>}
          </li>)}
        </ul>}
        <OperationPager next={list.page?.nextCursor} busy={list.busy} failed={list.failed} hasPage={!!list.page}
          copy={copy} more={list.more} retry={list.retry}/>
      </section>
      <section className="admin-panel" aria-label={copy.pending}>
        <h2>{copy.pending}</h2>
        {list.page && (list.page.meta?.length ? <ul className="hospital-op-rows">{list.page.meta.map(row => <li key={row.id}>
          <dl className="hospital-op-data">
            <OperationData label={copy.name}>{row.name || copy.notProvided}</OperationData>
            <OperationData label={copy.email}>{row.email || copy.notProvided}</OperationData>
            <OperationData label={copy.expires}>{operationDate(row.expiresAt, locale) || copy.withheld}</OperationData>
          </dl>
        </li>)}</ul> : <p className="muted">{copy.noPending}</p>)}
        {!list.page && <OperationPager busy={list.busy} failed={list.failed} hasPage={false}
          copy={copy} more={list.more} retry={list.retry}/>}
      </section>
    </div>
    {inviting && canEdit && <StaffInvite copy={copy} onClose={(verify) => { askInvite(false); if (verify) list.refresh(); }} onSaved={inviteDone}/>}
    {receipt && <AdminReceipt receipt={receipt} kind="invite" onClose={() => setReceipt(null)}/>}
    {target && <ConfirmDialog variant={restoring ? 'primary' : 'danger'} title={restoring ? copy.reactivateTitle : copy.deactivateTitle} confirmLabel={restoring ? copy.reactivate : copy.deactivate}
      message={(target.name ? target.name + '. ' : '') + (restoring ? copy.reactivateHelp : copy.deactivateHelp)}
      busy={busy || !canEdit} onConfirm={() => void changeAccess()} onClose={() => { if (!busy) setTarget(null); }}/>}
  </AdminPage>;
}

function StaffInvite({ copy, onClose, onSaved }: {
  copy:OperationsCopy; onClose:(verify?:boolean)=>void; onSaved:(receipt:ManualInvite)=>void;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [unconfirmed, setUnconfirmed] = useState(false);
  const formId = useId();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || unconfirmed) return;
    const body = { name: name.trim(), email: email.trim().toLowerCase() };
    if (!body.name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) { setProblem(copy.inviteInvalid); return; }
    setBusy(true); setProblem('');
    try { onSaved(await inviteHospitalStaff(body)); }
    catch (error) {
      const status = errorStatus(error);
      setUnconfirmed(!status || status >= 500);
      setProblem(status === 409 ? copy.inviteConflict : copy.inviteProblem);
    } finally { setBusy(false); }
  }
  return <AdminDialog title={copy.invite} description={copy.inviteHelp} preventClose={busy} onClose={() => onClose(unconfirmed)} footer={<>
    <button type="button" className="btn outline" disabled={busy} onClick={() => onClose(unconfirmed)}>{copy.cancel}</button>
    <button type="submit" form={formId} className="btn primary" disabled={busy || unconfirmed}>{copy.invite}</button>
  </>}>
    <form id={formId} className="hospital-op-form" onSubmit={event => void submit(event)} noValidate>
      <Field label={copy.name}>
        <input className="input" dir="auto" required maxLength={100} value={name} onChange={e => setName(e.target.value)}/>
      </Field>
      <Field label={copy.email}>
        <input className="input" type="email" dir="ltr" required maxLength={160} value={email} onChange={e => setEmail(e.target.value)}/>
      </Field>
      {problem && <AdminProblem message={problem}/>}
    </form>
  </AdminDialog>;
}
