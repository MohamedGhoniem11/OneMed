export const CONSENT_SCOPES = ['demographics', 'records', 'prescriptions', 'emergency'] as const;
export type ConsentScope = typeof CONSENT_SCOPES[number];
export type ConsentStatus = 'active' | 'revoked' | 'expired' | 'unknown';
export type GranteeType = 'doctor' | 'institution';
export type GranteeKind = 'doctor' | 'hospital' | 'laboratory';

export interface ConsentRecipient {
  granteeType: GranteeType;
  granteeId: string;
  kind: GranteeKind;
  name: string;
  detail?: string;
  scopes: ConsentScope[];
}

export interface PatientConsentRow {
  id: string;
  patientId: string;
  granteeType: GranteeType;
  granteeId: string;
  granteeName?: string;
  granteeKind?: GranteeKind;
  scope: string[];
  purpose: string;
  status: ConsentStatus;
  expiresAt: string | null;
  revokedAt?: string | null;
}

export interface PatientConsentGrant {
  granteeType: GranteeType;
  granteeId: string;
  scope: ConsentScope[];
  purpose: string;
  expiresAt: string;
}

export function isGrantableScope(kind: GranteeKind, scope: unknown): scope is ConsentScope {
  return scope === 'records' || (kind === 'doctor' && scope === 'prescriptions');
}

// A directory hit must identify who receives access and say which scopes the server permits.
// Unknown kinds and scopes never become selectable.
export function readConsentRecipient(value: unknown, expected: GranteeType): ConsentRecipient | undefined {
  if (!value || typeof value !== 'object') return;
  const r = value as Record<string, unknown>;
  if (r.granteeType !== expected || typeof r.granteeId !== 'string' || !r.granteeId.trim()
    || typeof r.name !== 'string' || !r.name.trim() || !Array.isArray(r.scopes)) return;
  const kind = r.kind;
  if (kind !== 'doctor' && kind !== 'hospital' && kind !== 'laboratory') return;
  if ((kind === 'doctor') !== (expected === 'doctor')) return;
  const scopes = CONSENT_SCOPES.filter(scope => isGrantableScope(kind,scope) && (r.scopes as unknown[]).includes(scope));
  if (!scopes.length) return;
  return { granteeType:expected, granteeId:r.granteeId, name:r.name.trim(), kind, scopes,
    ...(typeof r.detail === 'string' && r.detail.trim() ? { detail:r.detail.trim() } : {}) };
}

export function consentExpiry(row: Pick<PatientConsentRow, 'expiresAt'>) {
  const time = typeof row.expiresAt === 'string' ? Date.parse(row.expiresAt) : NaN;
  return Number.isFinite(time) ? time : undefined;
}

export function consentStatus(row: PatientConsentRow, now: number): ConsentStatus {
  if (row.revokedAt || row.status === 'revoked') return 'revoked';
  if (row.status === 'expired') return 'expired';
  if (row.status !== 'active') return 'unknown';
  if (row.expiresAt == null) return 'active';
  const expiry = consentExpiry(row);
  return expiry === undefined ? 'unknown' : expiry <= now ? 'expired' : 'active';
}

export function localConsentExpiry(value: string, now: number): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || date.getTime() <= now) return;
  // Don't silently normalize invalid dates or a local time skipped by a daylight-saving change.
  const pad = (n: number) => String(n).padStart(2,'0');
  if (`${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}` !== value) return;
  return date.toISOString();
}

export function priorConsentGrant(row: PatientConsentRow, rows: PatientConsentRow[], now: number): PatientConsentGrant | undefined {
  const expiry = consentExpiry(row);
  const scopes = row.scope;
  const kind = row.granteeType === 'doctor' ? 'doctor' : row.granteeKind;
  // Old institution entries without a known policy must be set up and reviewed as NEW grants.
  if (row.status !== 'revoked' || expiry === undefined || expiry <= now
    || !['doctor','institution'].includes(row.granteeType) || !row.granteeId?.trim() || !row.granteeName?.trim()
    || !kind || (row.granteeType === 'institution' && kind !== 'hospital' && kind !== 'laboratory')
    || (row.granteeType === 'doctor' && row.granteeKind && row.granteeKind !== 'doctor')
    || typeof row.purpose !== 'string' || !row.purpose.trim() || row.purpose.length > 300
    || !Array.isArray(scopes) || scopes.length === 0 || new Set(scopes).size !== scopes.length
    || !scopes.every((s): s is ConsentScope => kind==='doctor'
      ? CONSENT_SCOPES.some(known=>known===s) : isGrantableScope(kind,s))) return;

  // Don't append a duplicate when the same purpose and all of these scopes are already active.
  if (rows.some(current => current.granteeType === row.granteeType && current.granteeId === row.granteeId
    && current.purpose === row.purpose && consentStatus(current, now) === 'active'
    && Array.isArray(current.scope) && scopes.every(scope => current.scope.includes(scope)))) return;

  return { granteeType:row.granteeType, granteeId:row.granteeId, scope:[...scopes], purpose:row.purpose,
    expiresAt:new Date(expiry).toISOString() };
}
