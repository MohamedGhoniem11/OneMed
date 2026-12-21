import { adminJson, ApiError } from '../../api/client';

export const staffRoles = ['lab_staff', 'pharmacy', 'hospital_admin'] as const;
export type StaffRole = typeof staffRoles[number];
export function isStaffRole(role: string): role is StaffRole {
  return staffRoles.some(value => value === role);
}
export type Facility = { nameEn: string; nameAr: string; city: string; address: string; licenseNumber: string; hours?: string };
export type StaffInput = { role: StaffRole; nameEn: string; nameAr: string; email: string; organizationId?: string; facility?: Facility; workTitle?: string; temporaryPassword?: string };
export type StaffState = 'pending' | 'approved' | 'declined';
export type StaffDecision = { status: StaffState; reason: string | null };
export type StaffRequest = StaffInput & StaffDecision & { id: string; createdAt: string; organizationName?: string };
export type StaffPage = { items: StaffRequest[]; nextCursor: string | null };
export type StaffOrganization = { id: string; name: string; nameEn?: string; nameAr?: string; city?: string; pending?: boolean };
export type StaffReceipt = { receipt: string; expiresAt: string };
export type Invitation = { acceptPath: string; expiresAt: string };
const base = (import.meta.env.VITE_API_URL as string) || '/api';
const publicPath = '/staff-registration';
const adminPath = '/admin/staff-registration/requests';
export const isReceipt = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9_-]{43}$/.test(value);
const staffStates: readonly StaffState[] = ['pending', 'approved', 'declined'];

async function publicJson<T>(path: string, signal: AbortSignal, body?: object) {
  const response = await fetch(base + publicPath + path, {
    signal, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
    ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new ApiError(response.status, 'Staff registration request failed');
  return await response.json() as T;
}
export async function staffOrganizations(role: StaffRole, signal: AbortSignal, cursor?: string, manage = false) {
  type Page = { items: StaffOrganization[]; nextCursor?: string | null };
  const path='/organizations?' + new URLSearchParams({ role, ...(cursor && { cursor }) });
  const result = manage ? await adminJson<Page>('/admin/staff-registration'+path,{signal}) : await publicJson<Page>(path, signal);
  return { items: result.items, nextCursor: result.nextCursor ?? null };
}
export async function submitStaffRequest(body: StaffInput, signal: AbortSignal) {
  const result = await publicJson<StaffReceipt>('/requests', signal, body);
  if (!isReceipt(result.receipt) || !Number.isFinite(Date.parse(result.expiresAt))) throw new ApiError(502, 'Invalid receipt');
  return result;
}
export async function readStaffDecision(receipt: string, signal: AbortSignal) {
  const result = await publicJson<StaffDecision>('/status', signal, { receipt });
  if (!staffStates.includes(result.status)) throw new ApiError(502, 'Invalid decision');
  return result;
}
export function staffRequests(status: StaffState, cursor: string | undefined, signal: AbortSignal) {
  return adminJson<StaffPage>(adminPath + '?' + new URLSearchParams({ status, ...(cursor && { cursor }) }), { signal });
}
export type Approval = { organizationId?: string; createFacility?: boolean; temporaryPassword?: string };
export function decideStaffRequest(id: string, action: 'approve', signal: AbortSignal, options?: Approval): Promise<Invitation>;
export function decideStaffRequest(id: string, action: 'decline', signal: AbortSignal, reason: string): Promise<StaffDecision>;
export function decideStaffRequest(id: string, action: 'approve' | 'decline', signal: AbortSignal, resolution?: string | Approval) {
  return adminJson<Invitation | StaffDecision>(adminPath + '/' + encodeURIComponent(id) + '/' + action,
    { method: 'POST', body: typeof resolution === 'string' ? { reason: resolution } : resolution || {}, signal });
}
export function inviteStaff(input: StaffInput, signal: AbortSignal) {
  if (input.facility) return adminJson<Invitation>('/admin/staff-registration/facility-invites', { method:'POST', body:input, signal });
  return adminJson<Invitation>('/admin/accounts/invites', {
    method: 'POST', body: { ...input, name: input.nameEn }, signal,
  });
}
