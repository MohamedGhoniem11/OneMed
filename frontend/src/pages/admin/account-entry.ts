export type CredentialKind = 'invite' | 'reset';
type CredentialEntry = { kind: CredentialKind; token: string | null };

/** On a direct link, remove the fragment before booting the SPA or rendering links. */
export function readAccountEntry(location: Pick<Location, 'pathname' | 'hash' | 'search'>,
  history: Pick<History, 'replaceState' | 'state'>): CredentialEntry | null {
  const path = location.pathname.replace(/\/$/, '');
  const kind = path === '/accept-invite' ? 'invite' : path === '/reset-password' ? 'reset' : null;
  if (!kind) return null;
  const match = !location.search && /^#token=([A-Za-z0-9_-]{43})$/.exec(location.hash);
  if (location.hash || location.search) history.replaceState(history.state, '', path);
  return { kind, token: match ? match[1] : null };
}

let entry = typeof window === 'undefined' ? null : readAccountEntry(window.location, window.history);
export function getAccountEntry(kind: CredentialKind): string | null {
  return entry?.kind === kind ? entry.token : null;
}
export function dropAccountEntry(kind: CredentialKind) {
  if (entry?.kind === kind) entry = null;
}
