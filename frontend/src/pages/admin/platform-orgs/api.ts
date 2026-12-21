import { adminApi } from '../../../api/admin';

export const organizationTypes = ['hospital', 'lab', 'pharmacy'] as const;
export const organizationStatuses = ['pending', 'active', 'suspended', 'removed_soft'] as const;
export type OrganizationType = typeof organizationTypes[number];
export type OrganizationStatus = typeof organizationStatuses[number];
export type Flag = 'manageStaff' | 'inviteDoctors' | 'manageDepartments';
export type Limit = 'maxStaff' | 'maxDoctors' | 'maxDepartments';
export type Flags = Partial<Record<Flag, boolean>>;
export type Limits = Partial<Record<Limit, number | null>>;
export type OrganizationProfile = {
  name: string; nameEn?: string; nameAr?: string; city: string; address: string; licenseNumber?: string; email?: string;
  phone?: string; hours?: string; location?: { lat: number; lng: number } | null;
};
export type Organization = {
  id: string; affiliationId: string; type: OrganizationType; status: OrganizationStatus; profile: OrganizationProfile;
  awaitingFirstContact?: boolean; permissionFlags: Flags; limits: Limits; createdAt: string | null; updatedAt: string | null; effectsPending: boolean;
};
export type ProfileUpdate = Partial<OrganizationProfile>;
export type ProfileCreate = ProfileUpdate & Pick<OrganizationProfile, 'name' | 'city' | 'address'>;
type OrganizationsPage = { organizations: Organization[]; nextCursor: string | null };
type OrganizationResult = { organization: Organization };
type CandidateRole = 'hospital_admin' | 'lab_staff' | 'pharmacy';
type Candidate = { id: string; role: CandidateRole; status: string; name: string; email: string;
  institutionId?: string | null; organizationAdmin?: boolean };
type CandidatePage = { users: Candidate[]; nextCursor: string | null };

const registry = '/admin/organizations';
const recordPath = ({ type, id }: Pick<Organization, 'type' | 'id'>) => registry + '/' + type + '/' + encodeURIComponent(id);
const roles: Record<OrganizationType, CandidateRole> = { hospital: 'hospital_admin', lab: 'lab_staff', pharmacy: 'pharmacy' };

export function listOrganizations(type: OrganizationType, status?: OrganizationStatus, startAfter?: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ type, limit: '20' });
  if (status) params.set('status', status);
  if (startAfter) params.set('startAfter', startAfter);
  return adminApi<OrganizationsPage>(registry + '?' + params, { signal });
}

export function searchOrganizationDirectory(type: OrganizationType, status: OrganizationStatus | undefined, q: string, startAfter?: string, signal?: AbortSignal) {
  return adminApi<OrganizationsPage>(registry + '/search', {
    method: 'POST', signal, body: { type, status, q, startAfter, limit: 20 },
  });
}

export function searchCandidates(type: OrganizationType, q: string, startAfter?: string, signal?: AbortSignal) {
  const role = roles[type];
  return adminApi<CandidatePage>('/admin/accounts/search', {
    method: 'POST', signal, body: { role, status: 'active', q: q.trim(), limit: 25, startAfter },
  }).then(page => ({
    nextCursor: page.nextCursor,
    accounts: page.users.filter(account => account.role === role && account.status === 'active'
      && !account.institutionId && account.organizationAdmin !== true && Boolean(account.name || account.email)),
  }));
}

export function createOrganization(type: OrganizationType, profile: ProfileCreate, firstAdminUserId: string) {
  return adminApi<OrganizationResult>(registry, { method: 'POST', body: { type, profile, firstAdminUserId } });
}
export function editOrganization(organization: Organization, profile: ProfileUpdate) {
  return adminApi<OrganizationResult>(recordPath(organization), { method: 'PATCH', body: profile });
}
export function editPermissions(organization: Organization, flags: Flags, limits: Limits) {
  return adminApi<OrganizationResult>(recordPath(organization) + '/permissions', { method: 'PATCH', body: { flags, limits } });
}
export function changeOrganizationStatus(organization: Organization, status: OrganizationStatus) {
  return adminApi<OrganizationResult>(recordPath(organization) + '/status', {
    method: 'PATCH', body: { expectedStatus: organization.status, status },
  });
}
