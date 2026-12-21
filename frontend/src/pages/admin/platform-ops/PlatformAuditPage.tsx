import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Download } from 'lucide-react';
import { Empty, Skeleton } from '../../../components/ui';
import { AdminPage, AdminProblem } from '../shared';
import { AuditFiltersForm, actionLabel } from './AuditControls';
import { auditExport, auditPage, EMPTY_AUDIT, type AuditEvent, type AuditFilters } from './api';
import { useOpsCopy } from './copy';
import { useOpsCursor, useOpsRead } from './useOpsRead';

type ExportState = { next?: string; status: 'idle' | 'loading' | 'done' | 'failed' };

function saveCsv(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const release = URL.revokeObjectURL.bind(URL);
  const link = document.createElement('a');
  try {
    link.href = url;
    link.download = 'onemed-platform-audit.csv';
    link.rel = 'noopener noreferrer';
    document.body.append(link);
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => release(url), 1000);
  }
}

function AuditRow({ event }: { event: AuditEvent }) {
  const { text: w, language, roleName, categoryName, instant } = useOpsCopy();
  return <article className="card platform-ops-entry" data-testid="platform-audit-event">
    <div><h2><bdi dir="auto">{actionLabel(event.action, language)}</bdi></h2>
      <span className="muted">{categoryName(event.category)}</span>
    </div>
    <dl className="platform-ops-fields">
      <div><dt>{w.time}</dt><dd><bdi>{instant(event.at)}</bdi></dd></div>
      <div><dt>{w.role}</dt><dd>{roleName(event.actorRole)}</dd></div>
      <div><dt>{w.resource}</dt><dd><bdi>{event.resourceType}</bdi></dd></div>
      <div><dt>{w.http}</dt><dd>{event.statusCode === null ? w.missing : <bdi>{event.statusCode}</bdi>}</dd></div>
    </dl>
  </article>;
}

export function PlatformAuditPage() {
  const { text: w } = useOpsCopy();
  const [security, setSecurity] = useState(false);
  const [draft, setDraft] = useState<AuditFilters>(EMPTY_AUDIT);
  const [applied, setApplied] = useState<AuditFilters>(EMPTY_AUDIT);
  const [dateError, setDateError] = useState(false);
  const [csv, setCsv] = useState<ExportState>({ status: 'idle' });
  const controller = useRef<AbortController>();
  const paging = useOpsCursor();
  const read = useCallback((signal: AbortSignal) => auditPage(applied, paging.cursor, security, signal), [applied, paging.cursor, security]);
  const state = useOpsRead(read);
  const canExport = !security || Boolean(applied.category);

  useEffect(() => () => controller.current?.abort(), []);
  const resetExport = () => {
    controller.current?.abort();
    controller.current = undefined;
    setCsv({ status: 'idle' });
  };
  const setMode = (next: boolean) => {
    if (next === security) return;
    paging.reset();
    resetExport();
    setSecurity(next);
  };
  const clear = () => {
    paging.reset();
    resetExport();
    setDraft(EMPTY_AUDIT);
    setApplied({ ...EMPTY_AUDIT });
    setDateError(false);
  };
  const apply = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (draft.from && draft.until && draft.from >= draft.until) {
      setDateError(true);
      return;
    }
    paging.reset();
    resetExport();
    setApplied({ ...draft });
    setDateError(false);
  };
  const exportCsv = async (next?: string) => {
    if (!canExport || controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    setCsv({ status: 'loading', next });
    try {
      const result = await auditExport(applied, next, abort.signal);
      if (abort.signal.aborted) return;
      saveCsv(result.blob);
      setCsv({ status: 'done', next: result.nextCursor ?? undefined });
    } catch {
      if (!abort.signal.aborted) setCsv({ status: 'failed', next });
    } finally {
      if (controller.current === abort) controller.current = undefined;
    }
  };

  return <AdminPage title={w.auditTitle} description={w.auditDescription}>
    <div className="platform-ops-actions" role="group" aria-label={w.auditTitle}>
      <button type="button" className="btn outline" aria-pressed={!security} onClick={() => setMode(false)}>{w.log}</button>
      <button type="button" className="btn outline" aria-pressed={security} onClick={() => setMode(true)}>{w.security}</button>
    </div>
    <AuditFiltersForm draft={draft} dateError={dateError} onChange={next => { setDraft(next); setDateError(false); }}
      onApply={apply} onClear={clear}/>
    <div className="platform-ops-actions">
      <button type="button" className="btn outline" disabled={!canExport || csv.status === 'loading'}
        onClick={() => void exportCsv()}><Download size={16} aria-hidden="true"/>{w.export}</button>
      {csv.status === 'done' && csv.next &&
        <button type="button" className="btn outline" onClick={() => void exportCsv(csv.next)}>{w.exportNext}</button>}
      {!canExport && <span className="muted">{w.exportCategory}</span>}
      {csv.status === 'done' && <span role="status">{csv.next ? w.exportMore : w.exported}</span>}
      {csv.status === 'loading' && <span role="status">{w.loading}</span>}
    </div>
    {csv.status === 'failed' && <AdminProblem message={w.exportFailed} onRetry={() => void exportCsv(csv.next)}/>}
    {state.loading && <div role="status" aria-busy="true" aria-label={w.loading}><Skeleton lines={3}/></div>}
    {state.failed && <AdminProblem message={w.auditFailure} onRetry={state.reload}/>}
    {state.value && <section className="platform-ops-list" aria-label={security ? w.security : w.log}>
      {state.value.events.map((entry, index) => <AuditRow key={entry.sequence ?? 'event-' + index} event={entry}/>)}
      {!state.value.events.length && <Empty message={w.auditEmpty}/>}
    </section>}
    <div className="platform-ops-actions">
      {paging.hasPrevious && <button type="button" className="btn outline" disabled={state.loading} onClick={paging.previous}>{w.previous}</button>}
      {state.value?.nextCursor && <button type="button" className="btn outline"
        onClick={() => paging.next(state.value!.nextCursor!)}>{w.next}</button>}
    </div>
  </AdminPage>;
}
