import { useId, type ReactNode } from 'react';
import { Skeleton } from '../../../components/ui';
import { usePatientExtraCopy } from './copy';

export function ExtraPanel({ title, loading, failed, failureMessage, retry, children }: {
  title: string; loading: boolean; failed: boolean; failureMessage: string; retry: () => void; children: ReactNode;
}) {
  const id = useId();
  const { w } = usePatientExtraCopy();
  return <section className="card patient-extra-panel" aria-labelledby={id}>
    <h2 id={id}>{title}</h2>
    {loading && <div role="status" aria-busy="true" aria-label={w.loading}><Skeleton lines={3}/></div>}
    {failed && <div className="alert red" role="alert">
      <p>{failureMessage}</p><button type="button" className="btn outline" onClick={retry}>{w.retry}</button>
    </div>}
    {!loading && !failed && children}
  </section>;
}
