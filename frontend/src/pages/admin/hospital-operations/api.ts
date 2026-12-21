import { adminApi } from '../../../api/admin';

export type Status = 'active' | 'inactive';
export type ProfileField = 'name' | 'nameAr' | 'city' | 'address' | 'phone' | 'email' | 'website';
export type HospitalFlag = 'manageDepartments' | 'manageStaff' | 'inviteDoctors';
export type HospitalLimit = 'maxDepartments' | 'maxDoctors' | 'maxStaff';
export type HospitalProfile = Record<ProfileField, string | null> & {
  permissionFlags: Partial<Record<HospitalFlag, boolean>>;
  limits: Partial<Record<HospitalLimit, number | null>>;
};
export type ProfilePatch = Partial<Record<ProfileField, string>>;
export type DepartmentPatch = { name: string; nameAr?: string };
export type Department = { id: string; name: string; nameAr: string | null };
export type StaffRow = { workTitle?: string; id: string; name: string | null; email: string | null; status: Status; canReactivate?: boolean; lastActiveAt: string | null };
export type PendingInvite = { id: string; name: string | null; email: string | null; expiresAt: string | null };
export type ManualInvite = { acceptPath: string; expiresAt: string };
export type HospitalAuditEvent = { action: string; actorRole: string | null; createdAt: string | null; status: string | null };

const base = '/hospital-admin';
function query(path: string, fields: Record<string, string | undefined>) {
  const params = new URLSearchParams({ limit: '20' });
  for (const [key, value] of Object.entries(fields)) if (value) params.set(key, value);
  return base + path + '?' + params.toString();
}
const ref = (id: string) => encodeURIComponent(id);

export const getHospitalProfile = (signal?: AbortSignal) => adminApi<HospitalProfile>(base + '/profile', { signal });
export const updateHospitalProfile = (body: ProfilePatch) =>
  adminApi<HospitalProfile>(base + '/profile', { method: 'PATCH', body });

export const listHospitalDepartments = (cursor?: string, signal?: AbortSignal) =>
  adminApi<{ departments: Department[]; nextCursor: string | null }>(query('/departments', { cursor }), { signal });
export const createHospitalDepartment = (body: DepartmentPatch) =>
  adminApi<Department>(base + '/departments', { method: 'POST', body });
export const updateHospitalDepartment = (id: string, body: DepartmentPatch) =>
  adminApi<Department>(base + '/departments/' + ref(id), { method: 'PATCH', body });
export const removeHospitalDepartment = (id: string) =>
  adminApi<{ deleted: boolean }>(base + '/departments/' + ref(id), { method: 'DELETE' });

export const listHospitalStaff = (status?: Status, cursor?: string, signal?: AbortSignal) =>
  adminApi<{ staff: StaffRow[]; pendingInvites: PendingInvite[]; nextCursor: string | null }>(
    query('/staff', { status, cursor }), { signal },
  );
export const inviteHospitalStaff = (body: { name: string; email: string }) =>
  adminApi<ManualInvite>(base + '/staff/invites', { method: 'POST', body });
export const deactivateHospitalStaff = (id: string) =>
  adminApi<{ status: 'inactive'; sessionsRevoked: number }>(
    base + '/staff/' + ref(id) + '/deactivate', { method: 'POST', body: {} },
  );

export const reactivateHospitalStaff = (id: string) =>
  adminApi<{ status: 'active' }>(base + '/staff/' + ref(id) + '/reactivate', { method: 'POST', body: {} });

export const listHospitalAudit = (action?: string, cursor?: string, signal?: AbortSignal) =>
  adminApi<{ events: HospitalAuditEvent[]; nextCursor: string | null }>(query('/audit', { action, cursor }), { signal });
