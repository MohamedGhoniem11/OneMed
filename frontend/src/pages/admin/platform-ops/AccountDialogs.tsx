import { useCallback, useId, useState, type FormEvent } from 'react';
import { AdminDialog, AdminProblem } from '../shared';
import { useRecoveryCopy } from '../../../auth/recovery-copy';
import type { RecoveryKind } from './api';
import { Empty, Field, Skeleton } from '../../../components/ui';
import { organizationChoices, organizationRole, type Account } from './api';
import { useFacilityCopy } from '../../public-ui/facility-copy';
import { useOpsCopy } from './copy';
import { useOpsCursor, useOpsRead } from './useOpsRead';

export type AccountCommand = 'deactivate' | 'reactivate';
export type AccountGate = 'self' | 'last' | 'tenant' | null;
export function statusGate(account: Account, viewer: string, confirmedPeerAdmins: boolean): AccountGate {
  if (!viewer || viewer === account.id) return 'self';
  if (account.institutionId && (account.role === 'doctor' || account.role === 'hospital_admin')) return 'tenant';
  if (account.role === 'admin' && account.status === 'active' && !confirmedPeerAdmins) return 'last';
  return null;
}

export function AccountDetails({ account, viewer, confirmedPeerAdmins, onClose, onChoose, onAssign, onRecover }: {
  account: Account; viewer: string; confirmedPeerAdmins: boolean; onClose: () => void;
  onChoose: (command: AccountCommand) => void; onAssign: () => void; onRecover: (kind:RecoveryKind) => void;
}) {
  const c=useFacilityCopy();
  const r=useRecoveryCopy();
  const { text: w, roleName, statusName, instant } = useOpsCopy();
  const gate = statusGate(account, viewer, confirmedPeerAdmins);
  const statusCommand = account.status === 'active' ? 'deactivate' : account.status === 'inactive' ? 'reactivate' : null;
  const blockedNote = gate === 'self' ? w.selfProtected : gate === 'last' ? w.lastProtected : gate === 'tenant' ? w.tenantProtected : '';
  return <AdminDialog title={w.view} onClose={onClose}>
    <div className="platform-ops-dialog-body">
      <h3 dir="auto">{account.name || w.missing}</h3>
      <dl className="platform-ops-fields">
        <div><dt>{w.email}</dt><dd><bdi>{account.email || w.missing}</bdi></dd></div>
        <div><dt>{w.role}</dt><dd>{roleName(account.role)}</dd></div>
        {account.workTitle && <div><dt>{c.reviewTitle}</dt><dd dir="auto">{account.workTitle}</dd></div>}
        <div><dt>{w.status}</dt><dd>{statusName(account.status)}</dd></div>
        <div><dt>{w.created}</dt><dd><bdi>{instant(account.createdAt)}</bdi></dd></div>
        <div><dt>{w.lastActive}</dt><dd><bdi>{instant(account.lastLoginAt)}</bdi></dd></div>
        <div><dt>{w.affiliation}</dt><dd>{account.institutionId
          ? (account.organizationAdmin ? w.organizationAdmin : w.member) : w.unassigned}</dd></div>
      </dl>
      {blockedNote && <p className="alert amber">{blockedNote}</p>}
      {gate === 'self' && <p className="muted">{r.selfHelp}</p>}
      <div className="platform-ops-actions">
        {statusCommand && <button type="button" className={statusCommand === 'deactivate' ? 'btn danger' : 'btn outline'}
          disabled={gate !== null} onClick={() => onChoose(statusCommand)}>
          {statusCommand === 'deactivate' ? w.deactivate : w.reactivate}
        </button>}
        {viewer && viewer !== account.id && account.status === 'active' && <>
          <button type="button" className="btn outline" onClick={() => onRecover('reset')}>{r.passwordLink}</button>
          <button type="button" className="btn outline" onClick={() => onRecover('pin')}>{r.pinLink}</button>
        </>}
        {viewer !== account.id && account.status === 'active' && organizationRole(account.role) && !account.organizationAdmin
          && <button type="button" className="btn outline" onClick={onAssign}>{w.assign}</button>}
        <button type="button" className="btn outline" onClick={onClose}>{w.close}</button>
      </div>
    </div>
  </AdminDialog>;
}

export function AccountConfirmation({ command, busy, failed, onCancel, onConfirm }: {
  command: AccountCommand; busy: boolean; failed: boolean; onCancel: () => void; onConfirm: () => void;
}) {
  const { text: w } = useOpsCopy();
  const title = w[command];
  return <AdminDialog title={title} onClose={onCancel} preventClose={busy} footer={<>
    <button type="button" className="btn outline" onClick={onCancel} disabled={busy}>{w.cancel}</button>
    <button type="button" className={command === 'deactivate' ? 'btn danger' : 'btn primary'}
      onClick={onConfirm} disabled={busy || failed} aria-busy={busy}>{title}</button>
  </>}>
    <div className="platform-ops-dialog-body">
      <p>{command === 'deactivate' ? w.deactivateDetail : w.reactivateDetail}</p>
      {failed && <AdminProblem message={w.updateFailure}/>}
    </div>
  </AdminDialog>;
}

export function OrganizationAssignment({ account, busy, failed, onCancel, onConfirm }: {
  account: Account; busy: boolean; failed: boolean; onCancel: () => void; onConfirm: (organizationId: string) => void;
}) {
  const { text: w } = useOpsCopy();
  const formId = useId();
  const paging = useOpsCursor();
  const [selected, setSelected] = useState('');
  const role = organizationRole(account.role);
  const read = useCallback((signal: AbortSignal) => role
    ? organizationChoices(role, paging.cursor, signal) : Promise.resolve({ organizations: [], nextCursor: null }),
  [role, paging.cursor]);
  const state = useOpsRead(read);
  const choices = (state.value?.organizations ?? []).filter(org =>
    (org.status === 'pending' || org.status === 'active') &&
    (!account.institutionId || account.institutionId === org.affiliationId));
  const move = (run: () => void) => { setSelected(''); run(); };
  const allowed = choices.some(org => org.id === selected);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (allowed && !busy && !failed) onConfirm(selected);
  };
  return <AdminDialog title={w.assign} onClose={onCancel} preventClose={busy} footer={<>
    <button type="button" className="btn outline" onClick={onCancel} disabled={busy}>{w.cancel}</button>
    <button type="submit" form={formId} className="btn primary" disabled={!allowed || busy || failed} aria-busy={busy}>{w.assign}</button>
  </>}>
    <form id={formId} className="platform-ops-dialog-body" onSubmit={submit}>
      <p>{w.assignHelp}</p>
      {failed && <AdminProblem message={w.updateFailure}/>}
      {state.failed && <AdminProblem message={w.orgFailure} onRetry={state.reload}/>}
      {state.loading && <div role="status" aria-busy="true" aria-label={w.loading}><Skeleton lines={2}/></div>}
      {state.value && choices.length === 0 && <Empty message={w.noOrganizations}/>}
      {choices.length > 0 && <Field label={w.chooseOrganization}>
        <select className="input" value={selected} disabled={busy || failed} onChange={e => setSelected(e.target.value)}>
          <option value="">{w.chooseOrganization}</option>
          {choices.map(org => <option key={org.id} value={org.id} dir="auto">
            {org.profile.name}{org.profile.city ? ' · ' + org.profile.city : ''}
          </option>)}
        </select>
      </Field>}
      <div className="platform-ops-actions">
        {paging.hasPrevious && <button type="button" className="btn outline" disabled={busy} onClick={() => move(paging.previous)}>{w.previous}</button>}
        {state.value?.nextCursor && <button type="button" className="btn outline" disabled={busy}
          onClick={() => move(() => paging.next(state.value!.nextCursor!))}>{w.next}</button>}
      </div>
    </form>
  </AdminDialog>;
}
