import { useEffect, useId, useRef, useState } from 'react';
import { Badge, Field, Drawer } from '../../../components/ui';
import { AdminProblem } from '../shared';
import { activeDoctors, deactivateDoctor, editDoctor, reactivateDoctor, type CareDepartment, type CareDoctor } from './care-api';
import { useCareAction, useCareResource } from './care-hooks';
import { careDate, careProblem, DepartmentField, deptLabel, Details, listStatus } from './CarePresentation';
import { useCareCopy } from './care-copy';

type Mode = 'details' | 'edit' | 'deactivate' | 'reactivate';
export function DoctorDetails({doctor, departments, allowReactivation, onClose, onChanged}: {
  doctor: CareDoctor; departments: CareDepartment[]; allowReactivation: boolean; onClose: () => void; onChanged: () => void;
}) {
  const {copy, locale, arabic} = useCareCopy();
  const action = useCareAction();
  const [mode, setMode] = useState<Mode>('details');
  const heading = useRef<HTMLParagraphElement>(null);
  const formId = 'hospital-doctor-form-' + useId();
  const [specialty, setSpecialty] = useState(doctor.specialty ?? '');
  const [departmentId, setDepartment] = useState(doctor.departmentId ?? '');
  const [disposition, setDisposition] = useState<'reassign' | 'unassigned' | ''>('');
  const [replacement, setReplacement] = useState('');
  const options = useCareResource(activeDoctors, mode === 'deactivate');
  const replacements = (options.data ?? []).filter(row => row.id !== doctor.id && row.verified);
  const dep = departments.find(row => row.id === doctor.departmentId);
  const hasOriginal = departments.some(row => row.id === doctor.departmentId);
  const title = mode === 'details' ? doctor.name || copy.doctors
    : mode === 'edit' ? copy.edit : mode === 'deactivate' ? copy.deactivateTitle : copy.reactivateTitle;
  const close = () => { if (!action.busy) onClose(); };
  const switchTo = (next: Mode) => {
    action.clear();
    setMode(next);
  };
  useEffect(() => { if (mode !== 'details') heading.current?.focus({preventScroll:true}); }, [mode]);

  const problem = action.problem != null && <AdminProblem message={careProblem(action.problem, copy,
    mode === 'deactivate' ? copy.assignmentConflict : undefined)}/>;
  const controls = (label: string, disabled = false, danger = false) => <>
    <button type="button" className="btn outline" disabled={action.busy} onClick={() => switchTo('details')}>{copy.cancel}</button>
    <button type="submit" form={formId} className={danger ? 'btn danger' : 'btn primary'} disabled={action.busy || disabled} aria-busy={action.busy}>
      {action.busy ? copy.saving : label}
    </button>
  </>;
  const footer = mode === 'edit' ? controls(copy.save, !specialty.trim())
    : mode === 'deactivate' ? controls(copy.confirmDeactivation,
      !disposition || (disposition === 'reassign' && !replacements.some(row => row.id === replacement)), true)
    : mode === 'reactivate' ? controls(copy.confirmReactivation, !allowReactivation) : undefined;
  return <Drawer title={title} onClose={close} className="hospital-care-drawer" footer={footer}>
    {mode === 'details' && <>
      <Details items={[
        {label: copy.status, value: listStatus(copy, doctor.status)},
        {label: copy.email, value: <bdi>{doctor.email || copy.none}</bdi>},
        {label: copy.specialty, value: <bdi>{doctor.specialty || copy.none}</bdi>},
        {label: copy.department, value: <bdi>{dep ? deptLabel(dep, arabic) : doctor.departmentId ? copy.none : copy.noDepartment}</bdi>},
        {label: copy.license, value: <bdi>{doctor.licenseNumber || copy.none}</bdi>},
        {label: copy.lastLogin, value: careDate(doctor.lastActiveAt, copy, locale)},
        {label: copy.workload, value: doctor.patientCount == null ? copy.notShown : new Intl.NumberFormat(locale).format(doctor.patientCount)},
      ]}/>
      <p className="hint">{copy.privacyCount}</p>
      <Badge tone={doctor.verified ? 'green' : 'amber'}>{doctor.verified ? copy.verified : copy.unverified}</Badge>
      <div className="hospital-care-actions">
        <button type="button" className="btn outline" onClick={() => switchTo('edit')}>{copy.edit}</button>
        {doctor.status === 'active' && <button type="button" className="btn danger" onClick={() => switchTo('deactivate')}>{copy.deactivate}</button>}
        {doctor.status === 'inactive' && allowReactivation &&
          <button type="button" className="btn primary" onClick={() => switchTo('reactivate')}>{copy.reactivate}</button>}
      </div>
    </>}
    {mode === 'edit' && <form id={formId} onSubmit={event => {
      event.preventDefault();
      if (!specialty.trim()) return;
      const patch = {specialty: specialty.trim(), ...(departmentId !== (doctor.departmentId ?? '')
        ? {departmentId: departmentId || null} : {})};
      void action.run(opts => editDoctor(doctor.id, patch, opts), onChanged);
    }}>
      <p ref={heading} tabIndex={-1}><bdi>{doctor.name ?? copy.none}</bdi></p>
      <Field label={copy.specialty}><input className="input" dir="auto" value={specialty} required maxLength={80}
        onChange={event => setSpecialty(event.target.value)} disabled={action.busy}/></Field>
      {(!doctor.departmentId || hasOriginal) && <DepartmentField copy={copy} arabic={arabic} entries={departments}
        value={departmentId} emptyLabel={copy.noDepartment} disabled={action.busy} onChange={setDepartment}/>}
      {problem}
    </form>}
    {mode === 'deactivate' && <form id={formId} onSubmit={event => {
      event.preventDefault();
      if (disposition === '') return;
      if (disposition === 'unassigned') {
        void action.run(opts => deactivateDoctor(doctor.id, {resolvePatients: 'unassigned'}, opts), onChanged);
      } else if (replacements.some(row => row.id === replacement)) {
        void action.run(opts => deactivateDoctor(doctor.id, {resolvePatients: 'reassign', doctorId: replacement}, opts), onChanged);
      }
    }}>
      <p ref={heading} tabIndex={-1}>{copy.deactivateIntro}</p>
      <p>{copy.careOnly}</p>
      <fieldset className="hospital-care-choices" disabled={action.busy}>
        <legend>{copy.disposition}</legend>
        <label><input type="radio" name="disposition" checked={disposition === 'reassign'} onChange={() => setDisposition('reassign')}/>{copy.reassign}</label>
        <label><input type="radio" name="disposition" checked={disposition === 'unassigned'} onChange={() => setDisposition('unassigned')}/>{copy.unassign}</label>
      </fieldset>
      {disposition === 'reassign' && <>
        {options.failed && <AdminProblem message={copy.replacementError} onRetry={options.retry}/>}
        {options.busy && <p role="status">{copy.loading}</p>}
        {!options.busy && !options.failed && replacements.length === 0 && <p>{copy.noneEligible}</p>}
        <Field label={copy.replacement}>
          <select className="input" value={replacement} disabled={action.busy || !replacements.length}
            onChange={event => setReplacement(event.target.value)} required>
            <option value="">{copy.pickDoctor}</option>
            {replacements.map(row => <option key={row.id} value={row.id} dir="auto">{row.name || copy.none}</option>)}
          </select>
        </Field>
      </>}
      {problem}
    </form>}
    {mode === 'reactivate' && <form id={formId} onSubmit={event => {
      event.preventDefault();
      if (allowReactivation) void action.run(opts => reactivateDoctor(doctor.id, opts), onChanged);
    }}>
      <p ref={heading} tabIndex={-1}>{copy.reactivationIntro}</p>
      {problem}
    </form>}
  </Drawer>;
}
