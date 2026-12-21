import { ApiError } from '../../../api/client';
import { useOrgCopy } from './copy';

export function MutationNotice({ error, onReload }: { error: unknown; onReload?: () => void }) {
  const { copy } = useOrgCopy();
  if (!error) return null;
  const conflict = error instanceof ApiError && error.status === 409;
  return <div className="alert red orgs-mutation-error" role="alert">
    <strong>{copy.error}</strong>
    <span dir="auto">{conflict ? copy.conflict : error instanceof ApiError ? error.message : ''}</span>
    {conflict && error instanceof ApiError && <span dir="auto">{error.message}</span>}
    {conflict && onReload && <button type="button" className="btn sm outline" onClick={onReload}>{copy.refresh}</button>}
  </div>;
}
