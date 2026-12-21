import { useId, useState } from 'react';
import { Field } from '../../../components/ui';
import { AdminDialog, AdminProblem } from '../shared';
import { inviteDoctor, type CareDepartment, type ManualReceipt } from './care-api';
import { useCareAction } from './care-hooks';
import { careProblem, DepartmentField } from './CarePresentation';
import { useCareCopy } from './care-copy';

export function DoctorInvite({departments, onClose, onIssued}: {
  departments: CareDepartment[]; onClose: () => void; onIssued: (result: ManualReceipt) => void;
}) {
  const {copy, arabic} = useCareCopy();
  const formId = useId();
  const action = useCareAction();
  const [data, set] = useState({name: '', email: '', specialty: '', licenseNumber: '', departmentId: ''});
  const field = (key: keyof typeof data, value: string) => set(input => ({...input, [key]: value}));
  const ready = data.name.trim().length > 0 && data.specialty.trim().length > 0 && data.licenseNumber.trim().length >= 3 && data.email.trim().length > 0;
  return <AdminDialog title={copy.add} description={copy.inviteLead} onClose={onClose} preventClose={action.busy} footer={<>
    <button type="button" className="btn outline" onClick={onClose} disabled={action.busy}>{copy.cancel}</button>
    <button type="submit" form={formId} className="btn primary" disabled={action.busy || !ready} aria-busy={action.busy}>
      {action.busy ? copy.inviteSaving : copy.create}
    </button>
  </>}>
    <form id={formId} className="hospital-care-edit" onSubmit={event => {
      event.preventDefault();
      if (!ready) return;
      const body = {name: data.name.trim(), email: data.email.trim(), specialty: data.specialty.trim(),
        licenseNumber: data.licenseNumber.trim(), ...(data.departmentId ? {departmentId: data.departmentId} : {})};
      void action.run(options => inviteDoctor(body, options), onIssued);
    }}>
      <Field label={copy.fullName}><input className="input" dir="auto" autoComplete="off" required maxLength={100}
        value={data.name} onChange={event => field('name', event.target.value)} disabled={action.busy}/></Field>
      <Field label={copy.email}><input className="input" type="email" dir="ltr" autoComplete="off" required maxLength={160}
        value={data.email} onChange={event => field('email', event.target.value)} disabled={action.busy}/></Field>
      <Field label={copy.specialty}><input className="input" dir="auto" required maxLength={80}
        value={data.specialty} onChange={event => field('specialty', event.target.value)} disabled={action.busy}/></Field>
      <Field label={copy.license}><input className="input" dir="auto" required minLength={3} maxLength={40}
        value={data.licenseNumber} onChange={event => field('licenseNumber', event.target.value)} disabled={action.busy}/></Field>
      <DepartmentField copy={copy} entries={departments} arabic={arabic} value={data.departmentId} disabled={action.busy}
        emptyLabel={copy.optional} onChange={value => field('departmentId', value)}/>
      {action.problem != null && <AdminProblem message={careProblem(action.problem, copy, copy.inviteConflict)}/>}
    </form>
  </AdminDialog>;
}
