import { useEffect, useId, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { downloadDashboardHistory } from '../../../api/care-dashboard';
import { useAuth } from '../../../auth/AuthContext';
import { usePatientExtraCopy } from './copy';

type Format = 'pdf' | 'fhir';

function Exports() {
  const { w } = usePatientExtraCopy();
  const title = useId();
  const pending = useRef<AbortController>();
  const [busy, setBusy] = useState<Format>();
  const [result, setResult] = useState<'done' | 'failed'>();
  useEffect(() => () => pending.current?.abort(), []);
  const download = async (format: Format) => {
    if (pending.current) return;
    const abort = new AbortController();
    pending.current = abort;
    setBusy(format);
    setResult(undefined);
    try {
      // The patient subject comes from the signed-in session. Do not send a
      // raw subject ID; the report is a deliberate same-origin local download.
      await downloadDashboardHistory(format, undefined, abort.signal);
      if (!abort.signal.aborted) setResult('done');
    } catch {
      if (!abort.signal.aborted) setResult('failed');
    } finally {
      if (pending.current === abort) pending.current = undefined;
      if (!abort.signal.aborted) setBusy(undefined);
    }
  };
  return <section className="card patient-extra-panel" aria-labelledby={title}>
    <h2 id={title}>{w.exportTitle}</h2>
    <p>{w.exportIntro}</p>
    <div className="patient-extra-actions">
      <button type="button" className="btn outline" disabled={Boolean(busy)} aria-busy={busy === 'pdf'}
        onClick={() => { void download('pdf'); }}><Download size={16} aria-hidden="true"/>{w.pdf}</button>
      <button type="button" className="btn outline" disabled={Boolean(busy)} aria-busy={busy === 'fhir'}
        onClick={() => { void download('fhir'); }}><Download size={16} aria-hidden="true"/>{w.fhir}</button>
    </div>
    {busy && <p role="status">{w.loading}</p>}
    {result === 'done' && <p role="status" className="alert green">{w.exportOk}</p>}
    {result === 'failed' && <p role="alert" className="alert red">{w.exportError}</p>}
    <div className="patient-extra-export-notes">
      <p className="hint">{w.pdfNote}</p><p className="hint">{w.candidate}</p>
    </div>
  </section>;
}

export function PatientExportActions() {
  const { session } = useAuth();
  return session?.user.role === 'patient' ? <Exports key={session.user.uid}/> : null;
}
