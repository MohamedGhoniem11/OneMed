import { useCallback, useState } from 'react';
import { Field } from '../../../components/ui';
import { AdminPage } from '../shared';
import { listHospitalAudit } from './api';
import { operationDate, useOperationsCopy, type OperationsCopy } from './copy';
import { OperationData, OperationPager } from './OperationParts';
import { useOperationList } from './useOperations';

type Action = keyof OperationsCopy['actionNames'];
function actionLabel(action: string, copy: OperationsCopy) {
  return Object.prototype.hasOwnProperty.call(copy.actionNames, action) ? copy.actionNames[action as Action] : copy.otherAction;
}

export function HospitalAuditPage() {
  const { copy, locale } = useOperationsCopy();
  const [action, setAction] = useState<Action | ''>('');
  const fetchAudit = useCallback(async (cursor: string | undefined, signal: AbortSignal) => {
    const { events, nextCursor } = await listHospitalAudit(action || undefined, cursor, signal);
    return { rows: events, nextCursor };
  }, [action]);
  const list = useOperationList(fetchAudit);
  const roles: Record<string, string> = {
    hospital_admin: copy.hospitalAdmin, admin: copy.systemAdmin, doctor: copy.doctor, pharmacy: copy.pharmacy,
    lab_staff: copy.labStaff, patient: copy.patient, system: copy.system, public: copy.publicRole,
  };
  return <AdminPage sheetDialogs title={copy.audit} description={copy.auditHelp}>
    <div className="hospital-op">
      <section className="admin-panel" aria-label={copy.history}>
        <h2>{copy.history}</h2>
        <div className="admin-toolbar">
          <Field label={copy.auditAction}>
            <select className="input" value={action} onChange={e => {
              const value = e.target.value;
              setAction(Object.prototype.hasOwnProperty.call(copy.actionNames, value) ? value as Action : '');
            }}>
              <option value="">{copy.allActions}</option>
              {Object.entries(copy.actionNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </Field>
        </div>
        {list.page && !list.page.rows.length && <p className="muted">{copy.noAudit}</p>}
        {!!list.page?.rows.length && <ol className="hospital-op-rows">
          {list.page.rows.map((row, index) => <li key={index}>
            <dl className="hospital-op-data hospital-op-audit-row">
              <OperationData label={copy.auditAction}><strong>{actionLabel(row.action, copy)}</strong></OperationData>
              <OperationData label={copy.actorRole}>
                {row.actorRole && Object.prototype.hasOwnProperty.call(roles, row.actorRole) ? roles[row.actorRole] : copy.withheld}
              </OperationData>
              <OperationData label={copy.date}>{operationDate(row.createdAt, locale) || copy.withheld}</OperationData>
              {row.status === 'active' || row.status === 'inactive'
                ? <OperationData label={copy.status}>{copy[row.status]}</OperationData> : null}
            </dl>
          </li>)}
        </ol>}
        <OperationPager next={list.page?.nextCursor} busy={list.busy} failed={list.failed} hasPage={!!list.page}
          copy={copy} more={list.more} retry={list.retry}/>
      </section>
    </div>
  </AdminPage>;
}
