import { adminApi, downloadAdminAudit } from '../../../api/admin';
import type { Role } from '../../../types';

export const ACCOUNT_ROLES = ['patient', 'doctor', 'lab_staff', 'pharmacy', 'hospital_admin', 'admin'] as const;
export const ACCOUNT_STATUSES = ['active', 'inactive', 'pending_verification', 'disabled'] as const;
export type AccountStatus = typeof ACCOUNT_STATUSES[number];
export type AdminOrganizationRole = 'hospital_admin' | 'lab_staff' | 'pharmacy';
export type OrganizationType = 'hospital' | 'lab' | 'pharmacy';

export type Account = {
  id: string; name: string; email: string; role: Role; status: AccountStatus; workTitle?: string;
  institutionId: string | null; organizationAdmin: boolean; createdAt: string | null; lastLoginAt: string | null;
};
export type AccountFilters = { q: string; role: Role | ''; status: AccountStatus | '' };
export type AccountPage = { users: Account[]; nextCursor: string | null };
export type ResetReceipt = { acceptPath: string; expiresAt: string; delivery: 'manual' };
export type OrganizationChoice = {
  id: string; affiliationId: string; type: OrganizationType;
  status: 'active' | 'pending' | 'suspended' | 'removed_soft';
  profile: { name: string; city?: string };
};
export type OrganizationChoices = { organizations: OrganizationChoice[]; nextCursor: string | null };

export const EMPTY_ACCOUNTS: AccountFilters = { q: '', role: '', status: '' };
export const ROLE_ORGANIZATION: Record<AdminOrganizationRole, OrganizationType> = {
  hospital_admin: 'hospital', lab_staff: 'lab', pharmacy: 'pharmacy',
};
export function organizationRole(role: Role): AdminOrganizationRole | null {
  return role === 'hospital_admin' || role === 'lab_staff' || role === 'pharmacy' ? role : null;
}

export function searchAccounts(filters: AccountFilters, cursor: string | undefined, signal: AbortSignal, limit = 20) {
  const { q, role, status } = filters;
  return adminApi<AccountPage>('/admin/accounts/search', {
    method: 'POST', signal,
    body: { ...(q ? { q } : {}), ...(role ? { role } : {}), ...(status ? { status } : {}),
      ...(cursor ? { startAfter: cursor } : {}), limit },
  });
}
export function setAccountStatus(accountId: string, status: 'active' | 'inactive', signal?: AbortSignal) {
  return adminApi<{ user: Account }>('/admin/accounts/status', { method: 'POST', body: { accountId, status }, signal });
}
export type RecoveryKind = 'reset' | 'pin';
export type RecoveryReason = 'forgotten' | 'suspected_compromise' | 'owner_request';
export type RecoveryRequestState = 'pending' | 'resolved' | 'dismissed';
export type RecoveryRequest = { id:string; email:string; kind:'password'|'pin'|'both'; state:RecoveryRequestState; createdAt:string; updatedAt:string; account:Account|null };
export async function listRecoveryRequests(state:RecoveryRequestState,cursor:string|undefined,signal:AbortSignal) {
  const q=new URLSearchParams({state,limit:'20',...(cursor&&{startAfter:cursor})});
  const result=await adminApi<{requests:RecoveryRequest[];nextCursor:string|null}>('/admin/accounts/recovery-requests?'+q,{signal});
  if(!Array.isArray(result.requests))throw new Error('Invalid recovery inbox');
  return result;
}
export async function reviewRecoveryRequest(requestId:string,decision:Exclude<RecoveryRequestState,'pending'>,signal:AbortSignal) {
  const result=await adminApi<{request:RecoveryRequest}>('/admin/accounts/recovery-requests/review',{
    method:'POST',signal,body:{requestId,decision},
  });
  if(result.request?.id!==requestId || result.request.state!==decision)throw new Error('Review not confirmed');
  return result.request;
}
export function issueRecovery(accountId: string, kind: RecoveryKind, reason: RecoveryReason, currentPassword: string, signal: AbortSignal) {
  const route = kind === 'pin' ? '/admin/accounts/pin-reset' : '/admin/accounts/password-reset';
  return adminApi<ResetReceipt>(route, { method:'POST', body:{ accountId, reason, currentPassword }, signal });
}
export function assignAdmin(accountId: string, role: AdminOrganizationRole, organizationId: string, signal?: AbortSignal) {
  return adminApi<{ user: Account }>('/admin/accounts/organization-admin', {
    method: 'POST', body: { accountId, role, organizationId }, signal,
  });
}
export function organizationChoices(role: AdminOrganizationRole, at: string | undefined, signal: AbortSignal) {
  const query = new URLSearchParams({ type: ROLE_ORGANIZATION[role], limit: '25' });
  if (at) query.set('startAfter', at);
  return adminApi<OrganizationChoices>('/admin/organizations?' + query.toString(), { signal });
}

export const SECURITY_CLASSES = [
  'failed_login', 'restricted', 'rate_limited', 'account_change', 'session_change', 'mfa_change',
] as const;
export type SecurityClass = typeof SECURITY_CLASSES[number];
export type AuditRole = Role | 'system' | 'public';
export type AuditEvent = {
  sequence: number | null; at: string | null; action: string; category: SecurityClass | null;
  resourceType: string; actorRole: AuditRole | null; actorRef: string | null;
  organizationRef: string | null; statusCode: number | null;
};
export type AuditFilters = { action: string; actorRole: AuditRole | ''; category: SecurityClass | ''; from: string; until: string };
export type AuditPage = { events: AuditEvent[]; nextCursor: string | null };
export const EMPTY_AUDIT: AuditFilters = { action: '', actorRole: '', category: '', from: '', until: '' };

export const AUDIT_ACTION_OPTIONS = [
  'login_pin_enabled','login_pin_changed','login_pin_disabled','staff_passkey_enrolled','authenticator_policy_changed',
  'login_success','login_failed','logout','mfa_enabled','user_activated','user_deactivated','user_role_changed',
  'organization_created','organization_status_changed','organization_permissions_updated','organization_admin_assigned',
  'hospital_doctor_invited','hospital_doctor_deactivated','hospital_roster_reassigned',
  'password_reset_issued','password_reset_completed','password_reset_unconfirmed','pin_reset_issued','pin_reset_completed','recovery_request_resolved','recovery_request_dismissed','account_invite_issued','account_invite_accepted',
  'integration_push_allowed','integration_push_blocked',
] as const;

function auditPath(filters: AuditFilters, cursor: string | undefined, mode: 'audit' | 'security' | 'export') {
  const params = new URLSearchParams({ limit: mode === 'export' ? '500' : '30' });
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  if (cursor) params.set('startAfter', cursor);
  return '/admin/audit' + (mode === 'audit' ? '' : '/' + mode) + '?' + params.toString();
}
export function auditPage(filters: AuditFilters, cursor: string | undefined, security: boolean, signal: AbortSignal) {
  return adminApi<AuditPage>(auditPath(filters, cursor, security ? 'security' : 'audit'), { signal });
}
export function auditExport(filters: AuditFilters, cursor: string | undefined, signal: AbortSignal) {
  return downloadAdminAudit(auditPath(filters, cursor, 'export'), signal);
}

export type DevicePushPermission = { allowed: boolean; revision: number };
const pushPath = '/admin/integration-permissions/device-push';
function permission(value: DevicePushPermission): DevicePushPermission {
  if (typeof value?.allowed !== 'boolean' || !Number.isSafeInteger(value.revision) || value.revision < 0 ||
      (value.revision === 0 && value.allowed)) throw new Error('Invalid permission response');
  return { allowed: value.allowed, revision: value.revision };
}
export async function readDevicePush(signal: AbortSignal) {
  return permission(await adminApi<DevicePushPermission>(pushPath, { signal }));
}
export async function saveDevicePush(allowed: boolean, expectedRevision: number, signal: AbortSignal) {
  const saved = permission(await adminApi<DevicePushPermission>(pushPath, {
    method: 'PATCH', body: { allowed, expectedRevision }, signal,
  }));
  if (saved.allowed !== allowed || saved.revision !== expectedRevision + 1) throw new Error('Unconfirmed permission');
  return saved;
}

export type IntegrationState = 'Missing' | 'Disabled' | 'Unknown' | 'Declared' | 'Working' | 'Failing';
export type IntegrationHealth = {
  generatedAt: string; mode: string; verified: boolean;
  services: { name: string; state: IntegrationState; verified: boolean }[];
};
export function integrationHealth(signal: AbortSignal) {
  return adminApi<IntegrationHealth>('/admin/integration-health', { signal });
}
