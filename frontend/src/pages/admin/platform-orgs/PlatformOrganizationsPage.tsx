import { useCallback, useState } from 'react';
import { Building2, FlaskConical, Plus, Store } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { Badge, Empty, Field, Skeleton } from '../../../components/ui';
import { AdminPage } from '../shared';
import {
  listOrganizations, organizationStatuses, organizationTypes, type Organization, type OrganizationStatus, type OrganizationType,
} from './api';
import { useOrgCopy } from './copy';
import { usePages } from './usePages';
import { availableTransitions, type Transition } from './model';
import { ProfileDialog } from './ProfileDialog';
import { PermissionDialog } from './PermissionDialog';
import { LifecycleDialog } from './LifecycleDialog';
import './organizations.css';

type Surface = { kind: 'create' } | { kind: 'edit' | 'permissions'; org: Organization }
  | { kind: 'transition'; org: Organization; action: Transition };
type Open = (surface: Surface) => void;

const icons = { hospital: Building2, lab: FlaskConical, pharmacy: Store };
const tones = { pending: 'amber', active: 'green', suspended: 'red', removed_soft: 'gray' } as const;

function OrganizationCard({ org, pendingQueue, open }: { org: Organization; pendingQueue: boolean; open: Open }) {
  const { copy, language } = useOrgCopy();
  const Icon = icons[org.type];
  const date = org.createdAt ? new Date(org.createdAt) : null;
  const dateLabel = date && Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeZone: 'UTC' }).format(date)
    : copy.unknownDate;
  const row = !pendingQueue && org.status === 'pending' ? [] : availableTransitions(org);
  const name = org.profile.name || copy.name;
  return <li className="orgs-record">
    <div className="orgs-record-summary">
      <span className="orgs-icon" aria-hidden="true"><Icon size={20} /></span>
      <div className="orgs-record-details">
        <h3 dir="auto">{name}</h3>
        {(org.profile.city || org.profile.address) && <p dir="auto">{[org.profile.city, org.profile.address].filter(Boolean).join(' · ')}</p>}
        <p className="muted">{copy.created}: <bdi>{dateLabel}</bdi></p>
      </div>
      <Badge tone={tones[org.status]}>{copy.status[org.status]}</Badge>
    </div>
    {org.effectsPending && <p role="status" className="alert amber">{copy.effectsPending}</p>}
    <div className="orgs-row-actions">
      {!pendingQueue && org.status !== 'removed_soft' && <>
        <button className="btn sm outline" type="button" aria-label={copy.edit + ' ' + name} onClick={() => open({ kind: 'edit', org })}>{copy.edit}</button>
        <button className="btn sm outline" type="button" aria-label={copy.permissions + (language === 'en' ? ' for ' : ': ') + name}
          onClick={() => open({ kind: 'permissions', org })}>{copy.permissions}</button>
      </>}
      {row.map(action => <button key={action} className={'btn sm ' + (action === 'approve' ? 'primary' : 'outline')}
        type="button" aria-label={copy.action[action] + ' ' + name} onClick={() => open({ kind: 'transition', org, action })}>
        {copy.action[action]}
      </button>)}
    </div>
  </li>;
}

function OrganizationPanel({ type, status, pendingQueue = false, version, open }: {
  type: OrganizationType; status?: OrganizationStatus; pendingQueue?: boolean; version: number; open: Open;
}) {
  const { copy } = useOrgCopy();
  const load = useCallback(async (cursor: string | undefined, signal: AbortSignal) => {
    const page = await listOrganizations(type, status, cursor, signal);
    return { items: page.organizations, nextCursor: page.nextCursor };
  }, [type, status]);
  const data = usePages([type, status ?? 'all', version].join(':'), load);
  const heading = pendingQueue ? 'orgs-pending' : 'orgs-directory';
  return <section className={pendingQueue ? 'admin-panel orgs-panel orgs-panel--approval' : 'admin-panel orgs-panel'} aria-labelledby={heading} aria-busy={data.busy}>
    <header className="orgs-section-header">
      <h2 id={heading}>{pendingQueue ? copy.pendingTitle : copy.list}</h2>
      <p className="muted">{pendingQueue ? copy.pendingHelp : copy.listHelp}</p>
    </header>
    {data.busy && !data.ready && <div role="status" aria-label={copy.loading}><Skeleton lines={3} /></div>}
    {data.error && <div className="alert red orgs-panel-alert" role="alert">
      <span>{copy.loadError}</span><button className="btn sm outline" type="button" onClick={data.retry}>{copy.retry}</button>
    </div>}
    {data.ready && !data.error && !data.items.length && <Empty message={pendingQueue ? copy.noPending : copy.noOrganizations} />}
    {!!data.items.length && <ul className="admin-card-list orgs-items">
      {data.items.map(org => <OrganizationCard key={org.id} org={org} pendingQueue={pendingQueue} open={open} />)}
    </ul>}
    {data.nextCursor && !data.error && <button className="btn sm outline orgs-more" type="button" disabled={data.busy} onClick={data.more}>
      {data.busy ? copy.loadingMore : copy.more}
    </button>}
  </section>;
}

export function PlatformOrganizationsPage() {
  const { copy } = useOrgCopy();
  const [params, setParams] = useSearchParams();
  const [surface, setSurface] = useState<Surface>();
  const [version, increment] = useState(0);
  const [notice, setNotice] = useState('');
  const type = organizationTypes.find(value => value === params.get('type')) ?? 'hospital';
  const selectedStatus = organizationStatuses.find(value => value === params.get('status'));

  function navigate(nextType: OrganizationType, status?: OrganizationStatus) {
    setSurface(undefined);
    setNotice('');
    setParams(status ? { type: nextType, status } : { type: nextType }, { replace: true });
  }
  function close() { setSurface(undefined); }
  function reload() {
    close();
    increment(value => value + 1);
  }
  function saved(org: Organization) {
    setNotice(org.effectsPending ? copy.effectsPending : copy.saved);
    reload();
  }

  return <AdminPage className="orgs-page" title={copy.title} description={copy.subtitle} actions={
    <button type="button" className="btn primary" onClick={() => setSurface({ kind: 'create' })}>
      <Plus size={17} aria-hidden="true" /> {copy.create}
    </button>
  }>
    <div className="admin-toolbar orgs-toolbar">
      <div className="tabs orgs-tabs">
        {organizationTypes.map(value => <button type="button" key={value} className={'tab' + (type === value ? ' active' : '')}
          aria-pressed={type === value} onClick={() => navigate(value, selectedStatus)}>{copy.kinds[value]}</button>)}
      </div>
      <Field label={copy.statusFilter}>
        <select className="input" value={selectedStatus ?? ''} onChange={e => navigate(type, organizationStatuses.find(s => s === e.target.value))}>
          <option value="">{copy.allStatuses}</option>
          {organizationStatuses.map(item => <option key={item} value={item}>{copy.status[item]}</option>)}
        </select>
      </Field>
    </div>
    {notice && <p className="orgs-notice" role="status">{notice}</p>}
    <OrganizationPanel type={type} status="pending" pendingQueue version={version} open={setSurface} />
    <OrganizationPanel type={type} status={selectedStatus} version={version} open={setSurface} />
    {surface?.kind === 'create' && <ProfileDialog type={type} onClose={close} onSaved={saved} onReload={reload} />}
    {surface?.kind === 'edit' && <ProfileDialog type={surface.org.type} organization={surface.org} onClose={close} onSaved={saved} onReload={reload} />}
    {surface?.kind === 'permissions' && <PermissionDialog organization={surface.org} onClose={close} onSaved={saved} onReload={reload} />}
    {surface?.kind === 'transition' && <LifecycleDialog organization={surface.org} action={surface.action}
      onClose={close} onSaved={saved} onReload={reload} />}
  </AdminPage>;
}
