import { useEffect, useId, useRef, useState } from 'react';
import { Field, Drawer } from '../../../components/ui';
import { AdminProblem } from '../shared';
import { assignPatient, type CarePatient, type CareDoctor } from './care-api';
import { ageLabel, careDate, careProblem, Details, listStatus } from './CarePresentation';
import { useCareCopy } from './care-copy';
import { useCareAction } from './care-hooks';

export function PatientDetails({patient, doctors, choicesBusy, choicesFailed, retryChoices, onClose, onChanged}: {
  patient: CarePatient; doctors: CareDoctor[]; choicesBusy: boolean; choicesFailed: boolean; retryChoices: () => void;
  onClose: () => void; onChanged: () => void;
}) {
  const {copy, locale} = useCareCopy();
  const [editing, setEditing] = useState(false);
  const [doctorId, setDoctorId] = useState(patient.doctor?.id ?? '');
  const formId = useId();
  const status = useRef<HTMLParagraphElement>(null);
  const changeAssignment = useRef<HTMLButtonElement>(null);
  const restoreAssignmentFocus = useRef(false);
  const action = useCareAction();
  const eligible = doctors.filter(row => row.verified && row.status === 'active');
  const valid = doctorId ? eligible.some(row => row.id === doctorId) : patient.status === 'enrolled';
  const changed = doctorId !== (patient.doctor?.id ?? '');
  useEffect(() => {
    if (editing) status.current?.focus();
    else if (restoreAssignmentFocus.current) {
      restoreAssignmentFocus.current = false;
      changeAssignment.current?.focus();
    }
  }, [editing]);

  return <Drawer title={patient.name ?? copy.patients} onClose={() => { if (!action.busy) onClose(); }} className="hospital-care-drawer"
    footer={editing ? <>
      <button type="button" className="btn outline" disabled={action.busy} onClick={() => {
        restoreAssignmentFocus.current = true;
        setDoctorId(patient.doctor?.id ?? ''); action.clear(); setEditing(false);
      }}>{copy.cancel}</button>
      <button type="submit" form={formId} className="btn primary" disabled={action.busy || !valid || !changed} aria-busy={action.busy}>
        {action.busy ? copy.saving : copy.saveAssignment}
      </button>
    </> : undefined}>
    <Details items={[
      {label: copy.status, value: listStatus(copy, patient.status)},
      {label: copy.ageBand, value: ageLabel(patient.ageBand, copy, locale)},
      {label: copy.assignment, value: <bdi>{patient.doctor ? patient.doctor.name ?? copy.none : copy.unassigned}</bdi>},
      {label: copy.lastVisit, value: careDate(patient.lastVisitAt, copy, locale)},
    ]}/>
    <p ref={status} tabIndex={-1}>{copy.rosterPrivacy}</p>
    {!editing ?
      <button type="button" className="btn outline" ref={changeAssignment} onClick={() => setEditing(true)}>{copy.changeAssignment}</button>
      : <form id={formId} onSubmit={event => {
        event.preventDefault();
        if (valid && changed) void action.run(opts => assignPatient(patient.rosterId, doctorId || null, opts), onChanged);
      }}>
        {choicesBusy && <p role="status">{copy.loading}</p>}
        {choicesFailed && <AdminProblem message={copy.replacementError} onRetry={retryChoices}/>}
        {patient.status === 'in_care' && !choicesBusy && !choicesFailed && eligible.every(row => row.id === patient.doctor?.id) &&
          <p>{copy.noneEligible}</p>}
        <Field label={copy.replacement}>
          <select className="input" value={doctorId} onChange={event => setDoctorId(event.target.value)} disabled={action.busy}
            required={patient.status === 'in_care'}>
            {patient.status === 'enrolled'
              ? <option value="">{copy.unassigned}</option>
              : <option value="" disabled>{copy.pickDoctor}</option>}
            {patient.doctor?.id && !eligible.some(row => row.id === patient.doctor?.id) &&
              <option value={patient.doctor.id} dir="auto">{patient.doctor.name ?? copy.none}</option>}
            {eligible.map(row => <option key={row.id} value={row.id} dir="auto">{row.name || copy.none}</option>)}
          </select>
        </Field>
        {action.problem != null && <AdminProblem message={careProblem(action.problem, copy, copy.assignmentConflict)}/>}
      </form>}
  </Drawer>;
}
