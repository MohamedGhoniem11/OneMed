import { useId, type FormEvent } from 'react';
import { Badge, Field } from '../../../components/ui';
import { ACCOUNT_ROLES, ACCOUNT_STATUSES, type Account, type AccountFilters } from './api';
import { useOpsCopy } from './copy';

export function AccountFilterForm({ draft, onChange, onSubmit, onClear }: {
  draft: AccountFilters; onChange: (filters: AccountFilters) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void; onClear: () => void;
}) {
  const { text: w, roleName, statusName } = useOpsCopy();
  return <form className="admin-panel platform-ops-form" onSubmit={onSubmit}>
    <div className="platform-ops-filter-row platform-ops-filter-row--accounts">
      <Field label={w.searchAccounts}>
        <input type="search" className="input" dir="auto" autoComplete="off" placeholder={w.searchHint} value={draft.q} maxLength={120}
          onChange={event => onChange({ ...draft, q: event.target.value })}/>
      </Field>
      <Field label={w.role}>
        <select className="input" value={draft.role}
          onChange={event => onChange({ ...draft, role: event.target.value as AccountFilters['role'] })}>
          <option value="">{w.allRoles}</option>
          {ACCOUNT_ROLES.map(role => <option key={role} value={role}>{roleName(role)}</option>)}
        </select>
      </Field>
      <Field label={w.status}>
        <select className="input" value={draft.status}
          onChange={event => onChange({ ...draft, status: event.target.value as AccountFilters['status'] })}>
          <option value="">{w.allStatuses}</option>
          {ACCOUNT_STATUSES.map(status => <option key={status} value={status}>{statusName(status)}</option>)}
        </select>
      </Field>
      <div className="platform-ops-actions">
        <button type="submit" className="btn primary">{w.search}</button>
        <button type="button" className="btn outline" onClick={onClear}>{w.clear}</button>
      </div>
    </div>
  </form>;
}

export function AccountRow({ account, onView }: { account: Account; onView: () => void }) {
  const { text: w, roleName, statusName, instant } = useOpsCopy();
  const nameId = useId();
  return <article className="card platform-ops-entry platform-ops-account" data-testid="platform-user-row">
    <div><h2 id={nameId} dir="auto">{account.name || w.missing}</h2>
      {account.email && <p className="muted"><bdi>{account.email}</bdi></p>}
    </div>
    <dl className="platform-ops-fields">
      <div><dt>{w.role}</dt><dd>{roleName(account.role)}</dd></div>
      <div><dt>{w.status}</dt><dd>
        <Badge tone={account.status === 'active' ? 'green' : account.status === 'pending_verification' ? 'amber' : 'gray'}>
          {statusName(account.status)}
        </Badge>
      </dd></div>
      <div><dt>{w.lastActive}</dt><dd><bdi>{instant(account.lastLoginAt)}</bdi></dd></div>
    </dl>
    <button type="button" className="btn outline" aria-describedby={nameId} onClick={onView}>{w.view}</button>
  </article>;
}
