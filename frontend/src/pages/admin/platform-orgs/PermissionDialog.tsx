import { useId, useRef, useState, type FormEvent } from 'react';
import { Field, Modal } from '../../../components/ui';
import { editPermissions, type Flags, type Limit, type Limits, type Organization } from './api';
import { scopeFields } from './model';
import { useOrgCopy } from './copy';
import { MutationNotice } from './MutationNotice';

export function PermissionDialog({ organization, onClose, onSaved, onReload }: {
  organization: Organization; onClose: () => void; onSaved: (organization: Organization) => void; onReload: () => void;
}) {
  const { copy } = useOrgCopy();
  const rules = scopeFields[organization.type];
  const form = useId();
  const [flags, setFlags] = useState<Flags>(organization.permissionFlags);
  const [limitText, setLimitText] = useState<Partial<Record<Limit, string>>>(() =>
    Object.fromEntries(rules.limits.map(key => [key, String(organization.limits[key] ?? '')])));
  const [warning, setWarning] = useState('');
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    setWarning('');
    setError(undefined);
    const limits: Limits = {};
    const changed: Flags = {};
    for (const key of rules.flags) {
      const checked = flags[key] === true;
      if (checked !== (organization.permissionFlags[key] === true)) changed[key] = checked;
    }
    for (const key of rules.limits) {
      const text = (limitText[key] ?? '').trim().replace(/[\u0660-\u0669\u06f0-\u06f9]/g,
        digit => String(digit.charCodeAt(0) & 0x0f));
      const value = text ? Number(text) : null;
      if (value !== null && (!/^\d+$/.test(text) || !Number.isSafeInteger(value) || value < 1 || value > 100000)) {
        setWarning(copy.invalidLimits);
        return;
      }
      if (value !== (organization.limits[key] ?? null)) limits[key] = value;
    }
    if (!Object.keys(changed).length && !Object.keys(limits).length) { setWarning(copy.nothingChanged); return; }
    saving.current = true;
    setBusy(true);
    try { onSaved((await editPermissions(organization, changed, limits)).organization); }
    catch (reason) { setError(reason); }
    finally { saving.current = false; setBusy(false); }
  }

  const close = () => { if (!saving.current) onClose(); };
  return <Modal className="orgs-structured-dialog" title={copy.permissions + ': ' + organization.profile.name} onClose={close} footer={<>
    <button type="button" className="btn outline" onClick={close} disabled={busy}>{copy.cancel}</button>
    <button type="submit" form={form} className="btn primary" disabled={busy} aria-busy={busy}>{copy.savePermissions}</button>
  </>}>
    <form id={form} className="orgs-form" onSubmit={event => void submit(event)}>
      <p>{copy.permissionHelp}</p>
      {rules.flags.map(key => {
        const id = form + '-' + key;
        return <div className="orgs-permission-option" key={key}>
          <label className="orgs-permission-toggle" htmlFor={id}>
            <span>{copy.flags[key][0]}</span>
            <input id={id} type="checkbox" checked={flags[key] === true} disabled={busy} aria-describedby={id + '-hint'}
              onChange={e => setFlags(previous => ({ ...previous, [key]: e.target.checked }))} />
          </label>
          <p id={id + '-hint'} className="hint">{copy.flags[key][1]}</p>
        </div>;
      })}
      <p className="muted">{copy.limitsHint}</p>
      <div className="orgs-form-grid">
        {rules.limits.map(key => <Field key={key} label={copy.limits[key]}>
          <input className="input" inputMode="numeric" maxLength={6} disabled={busy} value={limitText[key] ?? ''}
            onChange={e => setLimitText(previous => ({ ...previous, [key]: e.target.value }))} />
        </Field>)}
      </div>
      {warning && <p className="alert red" role="alert">{warning}</p>}
      <MutationNotice error={error} onReload={onReload} />
    </form>
  </Modal>;
}
