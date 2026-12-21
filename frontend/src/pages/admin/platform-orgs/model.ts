import type { Flag, Limit, Organization, OrganizationStatus, OrganizationType, ProfileUpdate } from './api';

export const scopeFields: Record<OrganizationType, { flags: Flag[]; limits: Limit[] }> = {
  hospital: { flags: ['manageStaff', 'inviteDoctors', 'manageDepartments'], limits: ['maxStaff', 'maxDoctors', 'maxDepartments'] },
  lab: { flags: ['manageStaff'], limits: ['maxStaff'] },
  pharmacy: { flags: ['manageStaff'], limits: ['maxStaff'] },
};

export type Transition = 'approve' | 'reject' | 'suspend' | 'reactivate' | 'remove' | 'retryEffects';
export const targetOf: Record<Exclude<Transition, 'retryEffects'>, OrganizationStatus> = {
  approve: 'active', reject: 'removed_soft', suspend: 'suspended', reactivate: 'active', remove: 'removed_soft',
};

export function availableTransitions(org: Organization): Transition[] {
  if (org.effectsPending) return ['retryEffects'];
  switch (org.status) {
    case 'pending': return org.awaitingFirstContact ? ['reject'] : ['approve', 'reject'];
    case 'active': return ['suspend'];
    case 'suspended': return ['reactivate', 'remove'];
    case 'removed_soft': return [];
  }
}

const profileFields = ['name', 'nameAr', 'city', 'address', 'licenseNumber', 'email', 'phone', 'hours'] as const;
export type ProfileField = typeof profileFields[number];
export type ProfileDraft = Record<ProfileField | 'lat' | 'lng', string>;

export function profileDraft(org?: Organization): ProfileDraft {
  return {
    name: org?.profile.nameEn || org?.profile.name || '', nameAr: org?.profile.nameAr || '', city: org?.profile.city ?? '', address: org?.profile.address ?? '',
    licenseNumber: org?.profile.licenseNumber ?? '', email: org?.profile.email ?? '',
    phone: org?.profile.phone ?? '', hours: org?.profile.hours ?? '',
    lat: org?.profile.location ? String(org.profile.location.lat) : '',
    lng: org?.profile.location ? String(org.profile.location.lng) : '',
  };
}

type UpdateResult = { value: ProfileUpdate } | { error: 'required' | 'coordinates' };
export function updatedProfile(type: OrganizationType, draft: ProfileDraft, previous?: Organization): UpdateResult {
  const result: ProfileUpdate = {};
  const original = previous && profileDraft(previous);
  for (const key of profileFields) {
    if (key === 'hours' && type !== 'pharmacy') continue;
    const value = draft[key].trim();
    if (original && value === original[key]) continue;
    if (!value && (key === 'name' || key === 'city' || key === 'address')) return { error: 'required' };
    if (value || previous) result[key] = value;
  }
  if (type !== 'pharmacy') return { value: result };
  const latitude = draft.lat.trim(), longitude = draft.lng.trim();
  if (!latitude && !longitude && previous?.profile.location) result.location = null;
  if (latitude || longitude) {
    const lat = Number(latitude), lng = Number(longitude);
    if (!latitude || !longitude || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return { error: 'coordinates' };
    }
    if (previous?.profile.location?.lat !== lat || previous.profile.location.lng !== lng) result.location = { lat, lng };
  }
  return { value: result };
}
