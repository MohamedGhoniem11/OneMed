// Typed search terms are private, in-memory only, and expire even if navigation fails.
export const doctorRosterPath = '/app/doctor/patients';
type Entry = { pathname:string; key:string };
let pending: { owner:string; fromKey:string; query:string } | null = null;
let timeout: ReturnType<typeof setTimeout> | null = null;

export function clearRosterSearch() {
  pending = null;
  if (timeout !== null) clearTimeout(timeout);
  timeout = null;
}

export function queueRosterSearch(owner:string, from:Entry, input:string) {
  clearRosterSearch();
  const query=input.trim();
  if (!query) return;
  pending={owner,fromKey:from.key,query};
  timeout=setTimeout(clearRosterSearch,10_000);
}

export function discardUnrelatedRosterSearch(owner:string|undefined, location:Entry) {
  if (pending && (pending.owner!==owner || pending.fromKey!==location.key && location.pathname!==doctorRosterPath)) {
    clearRosterSearch();
  }
}

export function takeRosterSearch(owner:string, location:Entry, pushed:boolean) {
  discardUnrelatedRosterSearch(owner,location);
  if (!pending || pending.fromKey===location.key || location.pathname!==doctorRosterPath) return null;
  const result=pushed?pending.query:null;
  clearRosterSearch();
  return result;
}
