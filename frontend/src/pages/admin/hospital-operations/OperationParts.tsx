import type { ReactNode } from 'react';
import { AdminProblem } from '../shared';
import { Skeleton } from '../../../components/ui';
import type { OperationsCopy } from './copy';

export function OperationLoading({ copy }: {copy: OperationsCopy}) {
  return <div role="status" aria-busy="true" className="hospital-op-loading">
    <p>{copy.loading}</p><Skeleton lines={3}/>
  </div>;
}

export function OperationPager({ next, busy, failed, hasPage, copy, more, retry }: {
  next?: string | null; busy: boolean; failed: boolean; hasPage: boolean; copy: OperationsCopy;
  more: () => void; retry: () => void;
}) {
  return <>
    {failed && <AdminProblem message={copy.readError} onRetry={retry}/>}
    {busy && (hasPage ? <p role="status">{copy.loading}</p> : <OperationLoading copy={copy}/>)}
    {next && !failed && <button type="button" className="btn outline" disabled={busy} onClick={more}>{copy.loadMore}</button>}
  </>;
}
export function OperationData({ label, children }: {label:string; children:ReactNode}) {
  return <div><dt>{label}</dt><dd><bdi>{children}</bdi></dd></div>;
}
