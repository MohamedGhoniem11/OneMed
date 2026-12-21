import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../../auth/AuthContext';
import { Empty, Skeleton, useToast } from '../../../components/ui';
import { AdminPage, AdminProblem, AdminReceipt, trustedAccountLink } from '../shared';
import {
  assignAdmin, EMPTY_ACCOUNTS, issueReset, organizationRole, searchAccounts, setAccountStatus,
  type Account, type AccountFilters, type ResetReceipt,
} from './api';
import { AccountFilterForm, AccountRow } from './AccountList';
import { AccountConfirmation, AccountDetails, OrganizationAssignment, statusGate, type AccountCommand } from './AccountDialogs';
import { useOpsCopy } from './copy';
import { useOpsCursor, useOpsRead } from './useOpsRead';
import { StaffRegistrationPanel } from './StaffRegistrationPanel';

type Dialog = { kind: 'detail' | 'assign'; account: Account }
  | { kind: 'confirm'; account: Account; command: AccountCommand }
  | { kind: 'receipt'; receipt: ResetReceipt };

function Accounts({ viewer }: { viewer: string }) {
  const { text: w } = useOpsCopy();
  const { toast } = useToast();
  const [draft, setDraft] = useState<AccountFilters>(EMPTY_ACCOUNTS);
  const [applied, setApplied] = useState<AccountFilters>(EMPTY_ACCOUNTS);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const write = useRef<AbortController>();
  useEffect(() => () => write.current?.abort(), []);
  const paging = useOpsCursor();
  const read = useCallback((signal: AbortSignal) => searchAccounts(applied, paging.cursor, signal), [applied, paging.cursor]);
  const state = useOpsRead(read);
  const current = dialog && dialog.kind !== 'receipt' ? dialog.account : null;
  const needsPeer = Boolean(current && current.role === 'admin' && current.status === 'active' && current.id !== viewer);
  const checkPeers = useCallback(async (signal: AbortSignal) => {
    if (!needsPeer) return false;
    const result = await searchAccounts({ q: '', role: 'admin', status: 'active' }, undefined, signal, 2);
    const qualifying = result.users.filter(user => user.role === 'admin' && user.status === 'active' && user.id);
    return new Set(qualifying.map(user => user.id)).size >= 2;
  }, [needsPeer]);
  const peers = useOpsRead(checkPeers);
  const confirmed = !peers.failed && peers.value === true;

  const open = (next: Dialog | null) => {
    if (write.current) return;
    setFailed(false);
    setDialog(next);
  };
  const close = () => open(null);
  const mutate = async (organizationId?: string) => {
    if (!current || write.current || !dialog || !viewer || current.id === viewer || failed) return;
    if (dialog.kind !== 'confirm' && dialog.kind !== 'assign') return;
    if (dialog.kind === 'confirm' && dialog.command !== 'reset' && statusGate(current, viewer, confirmed)) return;
    if (dialog.kind === 'confirm' && dialog.command === 'reset' &&
        (current.role === 'admin' || current.status !== 'active')) return;
    if (dialog.kind === 'assign' && (current.status !== 'active' || current.organizationAdmin)) return;
    const abort = new AbortController();
    write.current = abort;
    setBusy(true);
    setFailed(false);
    try {
      if (dialog.kind === 'confirm' && dialog.command === 'reset') {
        const receipt = await issueReset(current.id, abort.signal);
        if (abort.signal.aborted) return;
        if (!trustedAccountLink(receipt.acceptPath, window.location.origin, "reset") ||
            !(Date.parse(receipt.expiresAt) > Date.now())) throw new Error('Invalid reset receipt');
        setDialog({ kind: 'receipt', receipt });
        return;
      }
      if (dialog.kind === 'confirm') {
        await setAccountStatus(current.id, dialog.command === 'deactivate' ? 'inactive' : 'active', abort.signal);
      } else {
        const role = organizationRole(current.role);
        if (!role || !organizationId) return;
        await assignAdmin(current.id, role, organizationId, abort.signal);
      }
      if (abort.signal.aborted) return;
      toast(w.done);
      paging.reset();
      setDialog(null);
      state.reload();
    } catch {
      if (!abort.signal.aborted) {
        setFailed(true);
        state.reload();
      }
    } finally {
      if (write.current === abort) write.current = undefined;
      if (!abort.signal.aborted) setBusy(false);
    }
  };
  return <AdminPage sheetDialogs title={w.usersTitle} description={w.usersDescription}>
    <StaffRegistrationPanel />
    <AccountFilterForm draft={draft} onChange={setDraft} onSubmit={event => {
      event.preventDefault();
      paging.reset();
      setApplied({ ...draft, q: draft.q.trim() });
    }} onClear={() => { paging.reset(); setDraft(EMPTY_ACCOUNTS); setApplied({ ...EMPTY_ACCOUNTS }); }}/>
    {state.loading && <div role="status" aria-busy="true" aria-label={w.loading}><Skeleton lines={3}/></div>}
    {state.failed && <AdminProblem message={w.accountFailure} onRetry={state.reload}/>}
    {state.value && <section className="platform-ops-list" aria-label={w.usersTitle}>
      {state.value.users.map(account => <AccountRow key={account.id} account={account}
        onView={() => open({ kind: 'detail', account })}/>)}
      {state.value.users.length === 0 && <Empty message={w.emptyAccounts}/>}
    </section>}
    <div className="platform-ops-actions">
      {paging.hasPrevious && <button type="button" className="btn outline" disabled={state.loading} onClick={paging.previous}>{w.previous}</button>}
      {state.value?.nextCursor && <button type="button" className="btn outline"
        onClick={() => paging.next(state.value!.nextCursor!)}>{w.next}</button>}
    </div>
    {dialog?.kind === 'detail' && <AccountDetails account={dialog.account} viewer={viewer} confirmedPeerAdmins={confirmed}
      onClose={close} onChoose={command => open({ kind: 'confirm', account: dialog.account, command })}
      onAssign={() => open({ kind: 'assign', account: dialog.account })}/>}
    {dialog?.kind === 'confirm' && <AccountConfirmation command={dialog.command} busy={busy} failed={failed}
      onCancel={close} onConfirm={() => void mutate()}/>}
    {dialog?.kind === 'assign' && <OrganizationAssignment account={dialog.account} busy={busy} failed={failed}
      onCancel={close} onConfirm={id => void mutate(id)}/>}
    {dialog?.kind === 'receipt' && <AdminReceipt receipt={dialog.receipt} kind="reset" onClose={close}/>}
  </AdminPage>;
}

export function PlatformUsersPage() {
  const { session } = useAuth();
  const viewer = session?.user.uid ?? '';
  if (session?.user.role !== 'admin') return null;
  return <Accounts key={viewer} viewer={viewer}/>;
}
