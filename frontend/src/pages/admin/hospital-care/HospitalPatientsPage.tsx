import { useEffect, useState } from 'react';
import { Field, useToast } from '../../../components/ui';
import { AdminPage, AdminProblem } from '../shared';
import { activeDoctors, AGE_BANDS, listPatients, type AgeBand, type CarePatient, type PatientFilters, type PatientStatus } from './care-api';
import { ageLabel, CareList, careDate, listStatus, viewLabel } from './CarePresentation';
import { useCarePages, useCareResource } from './care-hooks';
import { useCareCopy } from './care-copy';
import { PatientDetails } from './PatientDetails';
import './hospital-care.css';

const keyOf = (row: CarePatient) => row.rosterId;
const EMPTY_FILTERS: PatientFilters = {};
const emptyDraft = {q: '', status: '', ageBand: '', doctorId: ''};

export function HospitalPatientsPage() {
  const {copy, locale} = useCareCopy();
  const {toast} = useToast();
  const [selected, select] = useState<CarePatient | null>(null);
  const [filters, setFilters] = useState<PatientFilters>(EMPTY_FILTERS);
  const [draft, setDraft] = useState(emptyDraft);
  const list = useCarePages(filters, listPatients, keyOf);
  const doctors = useCareResource(activeDoctors);
  const eligible = (doctors.data ?? []).filter(row => row.verified);
  const change = (key: keyof typeof draft, value: string) => setDraft(prior => ({...prior, [key]: value}));
  useEffect(() => { if (list.denied) select(null); }, [list.denied]);

  const apply = () => {
    setFilters({
      ...(draft.q.trim() ? {q: draft.q.trim()} : {}), ...(draft.status ? {status: draft.status as PatientStatus} : {}),
      ...(draft.ageBand ? {ageBand: draft.ageBand as AgeBand} : {}), ...(draft.doctorId ? {doctorId: draft.doctorId} : {}),
    });
    list.applyFilters();
  };
  const clear = () => {
    setFilters(EMPTY_FILTERS);
    setDraft(emptyDraft);
    list.applyFilters();
  };
  return <AdminPage sheetDialogs title={copy.patients} description={copy.patientLead}>
    {doctors.failed && <AdminProblem message={copy.doctorsFilterError} onRetry={doctors.retry}/>}
    <form className="admin-panel hospital-care-filters" onSubmit={event => {event.preventDefault(); apply();}}>
      <Field label={copy.patientSearch}><input type="search" className="input" dir="auto" autoComplete="off" maxLength={120}
        value={draft.q} onChange={event => change('q', event.target.value)}/></Field>
      <Field label={copy.status}><select className="input" value={draft.status} onChange={event => change('status', event.target.value)}>
        <option value="">{copy.all}</option><option value="enrolled">{copy.enrolled}</option><option value="in_care">{copy.in_care}</option>
      </select></Field>
      <Field label={copy.ageBand}><select className="input" value={draft.ageBand} onChange={event => change('ageBand', event.target.value)}>
        <option value="">{copy.all}</option>{AGE_BANDS.map(age => <option dir="ltr" key={age} value={age}>{
          age === 'unknown' ? copy.none : age.replace(/\d+/g, value => new Intl.NumberFormat(locale, {useGrouping: false}).format(Number(value)))
        }</option>)}
      </select></Field>
      <Field label={copy.assignment}><select className="input" value={draft.doctorId} onChange={event => change('doctorId', event.target.value)}>
        <option value="">{copy.all}</option><option value="unassigned">{copy.unassigned}</option>
        {eligible.map(row => <option key={row.id} value={row.id} dir="auto">{row.name || copy.none}</option>)}
      </select></Field>
      <div className="hospital-care-submit">
        <button type="submit" className="btn primary">{copy.search}</button>
        <button type="button" className="btn outline" onClick={clear}>{copy.clear}</button>
      </div>
    </form>
    <CareList label={copy.patients} copy={copy} locale={locale} protectSmall
      headers={[copy.name, copy.status, copy.ageBand, copy.assignment, copy.lastVisit, copy.view]}
      rows={list.rows?.map(row => ({key: row.rosterId, cells: [
        <strong><bdi>{row.name ?? copy.none}</bdi></strong>, listStatus(copy, row.status),
        ageLabel(row.ageBand, copy, locale), <bdi>{row.doctor ? row.doctor.name ?? copy.none : copy.unassigned}</bdi>,
        careDate(row.lastVisitAt, copy, locale),
        <button type="button" className="btn outline" aria-label={viewLabel(copy, row.name)} onClick={() => select(row)}>{copy.view}</button>,
      ]})) ?? null}
      hasMore={Boolean(list.cursor)} busy={list.busy} failed={list.failed} denied={list.denied} empty={copy.missingPatients}
      error={copy.listPatientsError} more={list.more} retry={list.retry}/>
    {selected && !list.denied && <PatientDetails key={selected.rosterId} patient={selected} doctors={eligible}
      choicesBusy={doctors.busy} choicesFailed={doctors.failed} retryChoices={doctors.retry}
      onClose={() => select(null)} onChanged={() => {select(null); list.refresh(); toast(copy.applied);}}/>}
  </AdminPage>;
}
