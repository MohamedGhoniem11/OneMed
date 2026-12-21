import { useId, useState, type FormEvent } from 'react';
import { Badge, Field } from '../../../components/ui';
import { AdminDialog, AdminPage, AdminProblem } from '../shared';
import { getHospitalProfile, updateHospitalProfile, type HospitalFlag, type HospitalLimit, type HospitalProfile,
  type ProfileField, type ProfilePatch } from './api';
import { useOperationsCopy, type OperationsCopy } from './copy';
import { OperationData, OperationLoading } from './OperationParts';
import { useOperationRead } from './useOperations';

const inputs = {
  name: { label:'hospitalName', max:120, type:'text' }, nameAr: { label:'profileAr', max:120, type:'text' },
  city: { label:'city', max:100, type:'text' }, address: { label:'address', max:220, type:'text' },
  phone: { label:'phone', max:35, type:'tel' }, email: { label:'email', max:160, type:'email' },
  website: { label:'website', max:250, type:'url' },
} as const;
const fields = Object.keys(inputs) as ProfileField[];
const flags: HospitalFlag[] = ['manageDepartments', 'manageStaff', 'inviteDoctors'];
const limits: HospitalLimit[] = ['maxDepartments', 'maxDoctors', 'maxStaff'];

export function HospitalProfilePage() {
  const { copy, locale } = useOperationsCopy();
  const read = useOperationRead(getHospitalProfile);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState<HospitalProfile | null>(null);
  const profile = saved ?? read.value;
  return <AdminPage sheetDialogs title={copy.profile} description={copy.profileHelp}
    actions={profile && <button type="button" className="btn primary" onClick={() => setEditing(true)}>{copy.editProfile}</button>}>
    <div className="hospital-op">
      {saved && <p role="status">{copy.saved}</p>}
      {!profile && read.busy && <OperationLoading copy={copy}/>}
      {!profile && read.failed && <AdminProblem message={copy.readError} onRetry={read.refresh}/>}
      {profile && <>
        <section className="admin-panel" aria-label={copy.profileSection}>
          <h2>{copy.profileSection}</h2>
          <dl className="hospital-op-data hospital-op-profile-data hospital-op-public-details">
            {fields.map(key => <OperationData key={key} label={copy[inputs[key].label]}>
              <bdi dir="auto">{profile[key] || copy.notProvided}</bdi>
            </OperationData>)}
          </dl>
        </section>
        <section className="admin-panel hospital-op-readonly" aria-label={copy.capabilities}>
          <h2>{copy.capabilities}</h2><p className="muted">{copy.capHelp}</p>
          <dl className="hospital-op-data hospital-op-profile-data">
            {flags.map(flag => <OperationData key={flag} label={copy[flag]}>
              <Badge tone={profile.permissionFlags[flag] === true ? 'green' : 'gray'}>
                {profile.permissionFlags[flag] === true ? copy.enabled : copy.disabled}
              </Badge>
            </OperationData>)}
            {limits.map(limit => <OperationData key={limit} label={copy[limit]}>
              {typeof profile.limits[limit] === 'number' ? profile.limits[limit].toLocaleString(locale) : copy.noLimit}
            </OperationData>)}
          </dl>
        </section>
      </>}
    </div>
    {editing && profile && <ProfileEditor profile={profile} copy={copy} onClose={(verify) => { setEditing(false); if (verify) { setSaved(null); read.refresh(); } }}
      onSaved={next => { setSaved(next); setEditing(false); }}/>}
  </AdminPage>;
}

function valid(key: ProfileField, value: string) {
  if ([...value].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127) || value.length > inputs[key].max) return false;
  if (!value) return key !== 'name' && key !== 'city';
  if (key === 'phone') return /^\+?[\d\p{Nd} ().-]{7,34}$/u.test(value);
  if (key === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  if (key === 'website') {
    try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password; }
    catch { return false; }
  }
  return true;
}
function ProfileEditor({ profile, copy, onClose, onSaved }: {
  profile:HospitalProfile; copy:OperationsCopy; onClose:(verify?:boolean)=>void; onSaved:(next:HospitalProfile)=>void;
}) {
  const [values, setValues] = useState<ProfilePatch>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [invalid, setInvalid] = useState<ProfileField | null>(null);
  const body: ProfilePatch = {};
  for (const key of fields) {
    const next = values[key]?.trim();
    if (next !== undefined && next !== (profile[key] ?? '')) body[key] = next;
  }
  const altered = Object.keys(body).length > 0;
  const formId = useId();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !altered) return;
    const invalidField = fields.find(key => body[key] !== undefined && !valid(key, body[key]!));
    if (invalidField) { setInvalid(invalidField); return; }
    setBusy(true); setProblem('');
    try { onSaved(await updateHospitalProfile(body)); }
    catch { setProblem(copy.updateError); }
    finally { setBusy(false); }
  }
  return <AdminDialog title={copy.editProfile} preventClose={busy} onClose={() => onClose(Boolean(problem))} footer={<>
    <button type="button" className="btn outline" onClick={() => onClose(Boolean(problem))} disabled={busy}>{copy.cancel}</button>
    <button type="submit" form={formId} className="btn primary" disabled={busy || !altered}>{copy.saveProfile}</button>
  </>}>
    <form id={formId} className="hospital-op-form" onSubmit={e => void submit(e)} noValidate>
      {fields.map(key => {
        const field = inputs[key];
        return <Field key={key} label={copy[field.label]} error={invalid === key ? copy.profileInvalid : undefined}>
          <input className="input" type={field.type} maxLength={field.max} value={values[key] ?? profile[key] ?? ''}
            dir={key === 'nameAr' ? 'rtl' : field.type === 'text' ? 'auto' : 'ltr'}
            lang={key === 'nameAr' ? 'ar' : undefined}
            onChange={e => { setInvalid(null); setValues({ ...values, [key]: e.target.value }); }}/>
        </Field>;
      })}
      {problem && <AdminProblem message={problem}/>}
    </form>
  </AdminDialog>;
}
