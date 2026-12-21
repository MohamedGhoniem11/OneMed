import { useRef, useState } from 'react';
import { Modal } from '../../../components/ui';
import { changeOrganizationStatus, type Organization } from './api';
import { targetOf, type Transition } from './model';
import { useOrgCopy } from './copy';
import { MutationNotice } from './MutationNotice';

export function LifecycleDialog({ organization, action, onClose, onSaved, onReload }: {
  organization: Organization; action: Transition; onClose: () => void;
  onSaved: (organization: Organization) => void; onReload: () => void;
}) {
  const { copy } = useOrgCopy();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const label = copy.action[action];
  const destructive = action === 'reject' || action === 'remove' || action === 'suspend';

  async function confirm() {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const state = action === 'retryEffects' ? organization.status : targetOf[action];
      const result = await changeOrganizationStatus(organization, state);
      onSaved(result.organization);
    } catch (reason) { setError(reason); }
    finally { saving.current = false; setBusy(false); }
  }

  const close = () => { if (!saving.current) onClose(); };
  return <Modal className="orgs-structured-dialog" title={label + ': ' + organization.profile.name} onClose={close} footer={<>
    <button className="btn outline" type="button" onClick={close} disabled={busy}>{copy.cancel}</button>
    <button className={'btn ' + (destructive ? 'danger' : 'primary')} type="button" disabled={busy} aria-busy={busy}
      onClick={() => void confirm()}>{label}</button>
  </>}>
    <div className="orgs-form">
      <p>{copy.impact[action]}</p>
      {action === 'suspend' && organization.type === 'pharmacy' && <p>{copy.pharmacySuspension}</p>}
      {(action === 'remove' || action === 'reject') && <p>{copy.blocked[organization.type]}</p>}
      <MutationNotice error={error} onReload={onReload} />
    </div>
  </Modal>;
}
