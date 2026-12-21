import { useCallback, useId, useRef, useState, type FormEvent } from 'react';
import { Field, Modal } from '../../../components/ui';
import { createOrganization, editOrganization, searchCandidates, type Organization, type OrganizationType } from './api';
import { profileDraft, updatedProfile, type ProfileDraft, type ProfileField } from './model';
import { useFacilityCopy } from '../../public-ui/facility-copy';
import { useOrgCopy } from './copy';
import { usePages } from './usePages';
import { MutationNotice } from './MutationNotice';

type Choice = Awaited<ReturnType<typeof searchCandidates>>['accounts'][number];

function CandidatePicker({ type, selected, onSelect }: {
  type: OrganizationType; selected?: Choice; onSelect: (choice: Choice | undefined) => void;
}) {
  const { copy } = useOrgCopy();
  const [search, setSearch] = useState('');
  const [submitted, setSubmitted] = useState({ q: '', version: 0 });
  const request = useCallback(async (cursor: string | undefined, signal: AbortSignal) => {
    const page = await searchCandidates(type, submitted.q, cursor, signal);
    return { items: page.accounts, nextCursor: page.nextCursor };
  }, [type, submitted]);
  const list = usePages(type + ':' + submitted.version, request);
  const options = selected && !list.items.some(option => option.id === selected.id) ? [selected, ...list.items] : list.items;
  const find = () => setSubmitted(before => ({ q: search, version: before.version + 1 }));
  return <fieldset className="orgs-fieldset">
    <legend>{copy.managed}</legend>
    <p className="muted">{copy.candidateHint}</p>
    <div className="orgs-account-search">
      <Field label={copy.adminSearch}>
        <input className="input" type="search" maxLength={120} value={search} dir="auto" onChange={e => setSearch(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); find(); } }} />
      </Field>
      <button className="btn outline" type="button" onClick={find}>{copy.find}</button>
    </div>
    <Field label={copy.choose}>
      <select className="input" required value={selected?.id ?? ''}
        onChange={e => onSelect(options.find(account => account.id === e.target.value))}>
        <option value="">{copy.choose}</option>
        {options.map(account => <option key={account.id} value={account.id}>
          {[account.name, account.email].filter(Boolean).join(' · ')}
        </option>)}
      </select>
    </Field>
    {list.busy && <p role="status">{copy.loadingMore}</p>}
    {list.error && <div className="alert red" role="alert">{copy.loadError}{' '}
      <button className="btn sm outline" type="button" onClick={list.retry}>{copy.retry}</button>
    </div>}
    {list.ready && !list.error && !list.items.length && <p className="muted">{copy.noCandidates}</p>}
    {list.nextCursor && !list.error && <button type="button" className="btn sm outline" disabled={list.busy} onClick={list.more}>{copy.more}</button>}
  </fieldset>;
}

export function ProfileDialog({ type, organization, onClose, onSaved, onReload }: {
  type: OrganizationType; organization?: Organization; onClose: () => void;
  onSaved: (organization: Organization) => void; onReload: () => void;
}) {
  const { copy } = useOrgCopy();
  const facilityCopy=useFacilityCopy();
  const formId = useId();
  const [draft, setDraft] = useState(() => profileDraft(organization));
  const [selected, setSelected] = useState<Choice>();
  const [warning, setWarning] = useState('');
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const set = (key: keyof ProfileDraft, value: string) => setDraft(before => ({ ...before, [key]: value }));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    setWarning('');
    setError(undefined);
    const update = updatedProfile(type, draft, organization);
    if ('error' in update) { setWarning(copy[update.error]); return; }
    if (organization && !Object.keys(update.value).length) { setWarning(copy.nothingChanged); return; }
    const { name, city, address } = update.value;
    if (!organization && (!name || !city || !address || !selected)) { setWarning(copy.required); return; }
    saving.current = true;
    setBusy(true);
    try {
      const result = organization ? await editOrganization(organization, update.value)
        : await createOrganization(type, { ...update.value, name: name!, city: city!, address: address! }, selected!.id);
      onSaved(result.organization);
    } catch (reason) { setError(reason); }
    finally { saving.current = false; setBusy(false); }
  }

  const fields: [ProfileField, string, number, string?][] = [
    ['name', copy.name, 120], ['nameAr', facilityCopy.arName, 120], ['city', copy.city, 60], ['address', copy.address, 200], ['licenseNumber', copy.license, 48],
    ['email', copy.email, 120, 'email'], ['phone', copy.phone, 32, 'tel'],
    ...(type === 'pharmacy' ? [['hours', copy.hours, 100] as [ProfileField, string, number]] : []),
  ];
  const close = () => { if (!saving.current) onClose(); };
  return <Modal className="orgs-structured-dialog" title={organization ? copy.edit + ': ' + organization.profile.name : copy.create} onClose={close} footer={<>
    <button className="btn outline" type="button" disabled={busy} onClick={close}>{copy.cancel}</button>
    <button className="btn primary" type="submit" form={formId} disabled={busy || (!organization && !selected)} aria-busy={busy}>
      {organization ? copy.save : copy.create}
    </button>
  </>}>
    <form id={formId} className="orgs-form" onSubmit={event => void submit(event)}>
      <p>{organization ? copy.editHelp : copy.createHelp}</p>
      <div className="orgs-form-grid">
        {fields.map(([key, label, max, inputType = 'text']) => <Field key={key} label={label}>
          <input className="input" type={inputType} value={draft[key]} onChange={e => set(key, e.target.value)} maxLength={max}
            required={['name', 'city', 'address'].includes(key) && (!organization || !!organization.profile[key])}
            disabled={busy} dir="auto" />
        </Field>)}
        {type === 'pharmacy' && <>
          <Field label={copy.latitude} hint={copy.coordinatesHint}>
            <input className="input" inputMode="decimal" value={draft.lat} onChange={e => set('lat', e.target.value)} disabled={busy} dir="ltr" />
          </Field>
          <Field label={copy.longitude}>
            <input className="input" inputMode="decimal" value={draft.lng} onChange={e => set('lng', e.target.value)} disabled={busy} dir="ltr" />
          </Field>
        </>}
      </div>
      {!organization && <CandidatePicker type={type} selected={selected} onSelect={setSelected} />}
      {warning && <p className="alert red" role="alert">{warning}</p>}
      <MutationNotice error={error} onReload={onReload} />
    </form>
  </Modal>;
}
