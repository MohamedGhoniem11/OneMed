import { useId, useState, type FormEvent } from 'react';
import { ConfirmDialog, Field } from '../../../components/ui';
import { AdminDialog, AdminPage, AdminProblem } from '../shared';
import { createHospitalDepartment, getHospitalProfile, listHospitalDepartments, removeHospitalDepartment,
  updateHospitalDepartment, type Department, type DepartmentPatch } from './api';
import { useOperationsCopy, type OperationsCopy } from './copy';
import { OperationData, OperationPager } from './OperationParts';
import { errorStatus, useOperationList, useOperationRead } from './useOperations';

const fetchDepartments = async (cursor: string | undefined, signal: AbortSignal) => {
  const { departments, nextCursor } = await listHospitalDepartments(cursor, signal);
  return { rows: departments, nextCursor };
};

export function HospitalDepartmentsPage() {
  const { copy, rtl } = useOperationsCopy();
  const profile = useOperationRead(getHospitalProfile);
  const list = useOperationList(fetchDepartments);
  const [editor, setEditor] = useState<Department | 'new' | null>(null);
  const [removing, setRemoving] = useState<Department | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const canEdit = profile.value?.permissionFlags.manageDepartments === true;
  function complete(message: string) {
    setEditor(null); setRemoving(null); setProblem(''); setNotice(message); list.refresh();
  }
  async function remove() {
    if (!removing || !canEdit || busy) return;
    setBusy(true);
    setProblem(''); setNotice('');
    try {
      await removeHospitalDepartment(removing.id);
      complete(copy.departmentRemoved);
    } catch (error) {
      setRemoving(null);
      setProblem(errorStatus(error) === 409 ? copy.departmentConflict : copy.updateError);
    } finally { setBusy(false); }
  }
  return <AdminPage sheetDialogs title={copy.departments} description={copy.departmentHelp}
    actions={canEdit ? <button type="button" className="btn primary" onClick={() => setEditor('new')}>{copy.addDepartment}</button> : null}>
    <div className="hospital-op">
      {profile.failed && <AdminProblem message={copy.permissionsUnverified} onRetry={profile.refresh}/>}
      {profile.value && !canEdit && <p className="muted">{copy.permissionMissing}</p>}
      <section className="admin-panel" aria-label={copy.departmentList}>
        <h2>{copy.departmentList}</h2>
        {notice && <p role="status">{notice}</p>}
        {problem && <AdminProblem message={problem} onRetry={() => { setProblem(''); list.refresh(); }}/>}
        {list.page && !list.page.rows.length && !list.busy && <p className="muted">{copy.noDepartments}</p>}
        {!!list.page?.rows.length && <ul className="hospital-op-rows">
          {list.page.rows.map(row => <li key={row.id}>
            <dl className="hospital-op-data">
              <OperationData label={copy.departmentName}><strong>{rtl ? row.nameAr || row.name : row.name}</strong></OperationData>
              {!rtl && row.nameAr && <OperationData label={copy.departmentNameAr}>{row.nameAr}</OperationData>}
            </dl>
            {canEdit && <div className="hospital-op-row-actions">
              <button type="button" className="btn outline" onClick={() => setEditor(row)}>{copy.edit}</button>
              <button type="button" className="btn outline hospital-op-remove" onClick={() => setRemoving(row)}>{copy.remove}</button>
            </div>}
          </li>)}
        </ul>}
        <OperationPager next={list.page?.nextCursor} busy={list.busy} failed={list.failed} hasPage={!!list.page}
          copy={copy} more={list.more} retry={list.retry}/>
      </section>
    </div>
    {editor && canEdit && <DepartmentEditor editing={editor === 'new' ? null : editor} copy={copy}
      onClose={() => setEditor(null)} onSaved={() => complete(copy.departmentSaved)}/>}
    {removing && <ConfirmDialog title={copy.removeDepartment} confirmLabel={copy.remove}
      message={removing.name + '. ' + copy.removeDeptMessage}
      busy={busy || !canEdit} onClose={() => { if (!busy) setRemoving(null); }} onConfirm={() => void remove()}/>}
  </AdminPage>;
}

function DepartmentEditor({ editing, copy, onClose, onSaved }: {
  editing: Department | null; copy: OperationsCopy; onClose: () => void; onSaved: () => void;
}) {
  const [form, setForm] = useState<DepartmentPatch>({ name: editing?.name ?? '', nameAr: editing?.nameAr ?? '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [missing, setMissing] = useState(false);
  const formId = useId();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const name = form.name.trim();
    if (!name) { setMissing(true); return; }
    setBusy(true); setError('');
    const body = { name, nameAr: form.nameAr?.trim() || '' };
    try {
      if (editing) await updateHospitalDepartment(editing.id, body);
      else await createHospitalDepartment(body);
      onSaved();
    } catch (failure) {
      setError(errorStatus(failure) === 409 ? copy.departmentConflict : copy.updateError);
    } finally { setBusy(false); }
  }
  return <AdminDialog title={editing ? copy.departmentEdit : copy.addDepartment} preventClose={busy} onClose={onClose} footer={<>
    <button type="button" className="btn outline" disabled={busy} onClick={onClose}>{copy.cancel}</button>
    <button type="submit" form={formId} className="btn primary" disabled={busy}>{editing ? copy.save : copy.departmentCreate}</button>
  </>}>
    <form id={formId} className="hospital-op-form" onSubmit={event => void submit(event)} noValidate>
      <Field label={copy.departmentName} error={missing ? copy.departmentNameMissing : undefined}>
        <input className="input" dir="auto" required maxLength={100} value={form.name}
          onChange={e => { setMissing(false); setForm({ ...form, name: e.target.value }); }}/>
      </Field>
      <Field label={copy.departmentNameAr}>
        <input className="input" dir="rtl" lang="ar" maxLength={100} value={form.nameAr}
          onChange={e => setForm({ ...form, nameAr: e.target.value })}/>
      </Field>
      {error && <AdminProblem message={error}/>}
    </form>
  </AdminDialog>;
}
