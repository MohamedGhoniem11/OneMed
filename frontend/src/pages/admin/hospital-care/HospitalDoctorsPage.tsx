import { useEffect, useState } from 'react';
import { Field, useToast } from '../../../components/ui';
import { AdminPage, AdminProblem, AdminReceipt } from '../shared';
import { capabilities, departments, listDoctors, type CareDoctor, type DoctorFilters, type DoctorStatus, type ManualReceipt } from './care-api';
import { useCareCopy } from './care-copy';
import { useCarePages, useCareResource } from './care-hooks';
import { CareList, DepartmentField, deptLabel, listStatus, viewLabel } from './CarePresentation';
import { DoctorDetails } from './DoctorDetails';
import { DoctorInvite } from './DoctorInvite';
import './hospital-care.css';

const keyOf = (row: CareDoctor) => row.id;
const EMPTY_FILTERS: DoctorFilters = {};

export function HospitalDoctorsPage() {
  const {copy, locale, arabic} = useCareCopy();
  const {toast} = useToast();
  const [filters, setFilters] = useState<DoctorFilters>(EMPTY_FILTERS);
  const [draft, setDraft] = useState({q: '', status: '', specialty: '', departmentId: ''});
  const [selected, select] = useState<CareDoctor | null>(null);
  const [inviting, setInviting] = useState(false);
  const [receipt, setReceipt] = useState<ManualReceipt | null>(null);
  const list = useCarePages(filters, listDoctors, keyOf);
  const depts = useCareResource(departments);
  const profile = useCareResource(capabilities);
  const namedDepartments = new Map(depts.data?.map(row => [row.id, deptLabel(row, arabic)]));
  const canInvite = !list.denied && profile.data?.permissionFlags?.inviteDoctors === true;
  useEffect(() => {
    if (!list.denied) return;
    select(null);
    setInviting(false);
    setReceipt(null);
  }, [list.denied]);
  const change = (key: keyof typeof draft, value: string) => setDraft(prior => ({...prior, [key]: value}));
  const apply = () => {
    setFilters({
      ...(draft.q.trim() ? {q: draft.q.trim()} : {}), ...(draft.specialty.trim() ? {specialty: draft.specialty.trim()} : {}),
      ...(draft.status ? {status: draft.status as DoctorStatus} : {}), ...(draft.departmentId ? {departmentId: draft.departmentId} : {}),
    });
    list.applyFilters();
  };
  const clear = () => {
    setDraft({q: '', status: '', specialty: '', departmentId: ''});
    setFilters(EMPTY_FILTERS);
    list.applyFilters();
  };
  return <AdminPage sheetDialogs title={copy.doctors} description={copy.doctorLead} actions={canInvite &&
    <button type="button" className="btn primary" onClick={() => setInviting(true)}>{copy.add}</button>}>
    {profile.failed && <AdminProblem message={copy.capabilityError} onRetry={profile.retry}/>}
    {depts.failed && <AdminProblem message={copy.departmentError} onRetry={depts.retry}/>}
    {profile.data && !profile.data.permissionFlags?.inviteDoctors && <p className="hint">{copy.inviteOff}</p>}
    <form className="admin-panel hospital-care-filters" onSubmit={event => {event.preventDefault(); apply();}}>
      <Field label={copy.doctorSearch}><input type="search" className="input" dir="auto" autoComplete="off" maxLength={120}
        value={draft.q} onChange={event => change('q', event.target.value)}/></Field>
      <Field label={copy.status}><select className="input" value={draft.status} onChange={event => change('status', event.target.value)}>
        <option value="">{copy.all}</option><option value="active">{copy.active}</option><option value="inactive">{copy.inactive}</option>
      </select></Field>
      <DepartmentField copy={copy} arabic={arabic} entries={depts.data ?? []} value={draft.departmentId}
        disabled={depts.busy || depts.failed} emptyLabel={copy.all} onChange={value => change('departmentId', value)}/>
      <Field label={copy.specialty}><input type="search" className="input" dir="auto" autoComplete="off" maxLength={80}
        value={draft.specialty} onChange={event => change('specialty', event.target.value)}/></Field>
      <div className="hospital-care-submit">
        <button type="submit" className="btn primary">{copy.search}</button>
        <button type="button" className="btn outline" onClick={clear}>{copy.clear}</button>
      </div>
    </form>
    <p className="hint">{copy.privacyCount}</p>
    <CareList label={copy.doctors} copy={copy} locale={locale}
      headers={[copy.name, copy.status, copy.specialty, copy.department, copy.workload, copy.view]}
      rows={list.rows?.map(row => ({ key: row.id, cells: [
        <strong><bdi>{row.name || copy.none}</bdi></strong>, listStatus(copy, row.status),
        <bdi>{row.specialty || copy.none}</bdi>,
        <bdi>{row.departmentId ? namedDepartments.get(row.departmentId) || copy.none : copy.noDepartment}</bdi>,
        row.patientCount == null ? copy.notShown : <bdi>{new Intl.NumberFormat(locale).format(row.patientCount)}</bdi>,
        <button type="button" className="btn outline" aria-label={viewLabel(copy, row.name)} onClick={() => select(row)}>{copy.view}</button>,
      ]})) ?? null}
      hasMore={Boolean(list.cursor)} busy={list.busy} failed={list.failed} denied={list.denied} empty={copy.missingDoctors}
      error={copy.listDoctorsError} more={list.more} retry={list.retry}/>
    {selected && !list.denied && <DoctorDetails key={selected.id} doctor={selected} departments={depts.data ?? []} allowReactivation={canInvite}
      onClose={() => select(null)} onChanged={() => { select(null); list.refresh(); toast(copy.applied); }}/>}
    {inviting && canInvite && <DoctorInvite departments={depts.data ?? []} onClose={() => setInviting(false)}
      onIssued={value => {setInviting(false); setReceipt(value);}}/>}
    {receipt && !list.denied && <AdminReceipt kind="invite" receipt={receipt} onClose={() => setReceipt(null)}/>}
  </AdminPage>;
}
