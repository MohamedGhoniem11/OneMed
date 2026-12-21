import { adminApi } from '../../../api/admin';

const BASE = '/hospital-admin';
const PAGE_SIZE = 25;
export const AGE_BANDS = ['0-17', '18-29', '30-44', '45-59', '60-74', '75+', 'unknown'] as const;
export type AgeBand = typeof AGE_BANDS[number];
export type PatientStatus = 'enrolled' | 'in_care';
export type DoctorStatus = 'active' | 'inactive';

export interface CareDoctor {
  id: string;
  name: string | null;
  email: string | null;
  specialty: string | null;
  departmentId: string | null;
  licenseNumber: string | null;
  verified: boolean;
  status: DoctorStatus;
  patientCount: number | null;
  lastActiveAt: string | null;
}
export interface CarePatient {
  rosterId: string;
  name: string | null;
  ageBand: AgeBand | null;
  doctor: { id: string; name: string | null } | null;
  lastVisitAt: string | null;
  status: PatientStatus;
}
export type CareDepartment = { id: string; name: string; nameAr: string | null };
export type DoctorFilters = { q?: string; status?: DoctorStatus; departmentId?: string; specialty?: string };
export type PatientFilters = { q?: string; status?: PatientStatus; ageBand?: AgeBand; doctorId?: string };
export type Page<T> = { rows: T[]; nextCursor: string | null };
export type CareWriteOptions = { signal?: AbortSignal };
export type ManualReceipt = { inviteId: string; acceptPath: string; expiresAt: string; delivery: 'manual' };
export type DoctorInviteInput = { name: string; email: string; specialty: string; licenseNumber: string; departmentId?: string };
export type DoctorPatch = { specialty?: string; departmentId?: string | null };
export type Disposition = { resolvePatients: 'unassigned' } | { resolvePatients: 'reassign'; doctorId: string };

export async function listDoctors(filters: DoctorFilters, cursor?: string, signal?: AbortSignal): Promise<Page<CareDoctor>> {
  const { doctors, nextCursor } = await adminApi<{doctors: CareDoctor[]; nextCursor: string | null}>(BASE + '/doctors/search', {
    method: 'POST', body: {...filters, cursor, limit: PAGE_SIZE}, signal,
  });
  return { rows: doctors, nextCursor };
}

export async function listPatients(filters: PatientFilters, cursor?: string, signal?: AbortSignal): Promise<Page<CarePatient>> {
  const { patients, nextCursor } = await adminApi<{patients: CarePatient[]; nextCursor: string | null}>(BASE + '/patients/search', {
    method: 'POST', body: {...filters, cursor, limit: PAGE_SIZE}, signal,
  });
  // Deliberately copy the administrative DTO, not unexpected clinical/profile fields.
  return { rows: patients.map(row => ({
    rosterId: row.rosterId, name: row.name, ageBand: row.ageBand, lastVisitAt: row.lastVisitAt,
    status: row.status, doctor: row.doctor ? {id: row.doctor.id, name: row.doctor.name} : null,
  })), nextCursor };
}

async function collect<T>(load: (cursor?: string) => Promise<Page<T>>, signal?: AbortSignal): Promise<T[]> {
  const results: T[] = [];
  const used = new Set<string>();
  let cursor: string | undefined;
  do {
    if (signal?.aborted) throw new DOMException('Request cancelled', 'AbortError');
    const page = await load(cursor);
    results.push(...page.rows);
    cursor = page.nextCursor ?? undefined;
    if (cursor && used.has(cursor)) throw new Error('Repeated resource page');
    if (cursor) used.add(cursor);
  } while (cursor);
  return results;
}

export function departments(signal?: AbortSignal): Promise<CareDepartment[]> {
  return collect(async cursor => {
    const query = new URLSearchParams({ limit: '100' });
    if (cursor) query.set('cursor', cursor);
    const page = await adminApi<{departments: CareDepartment[]; nextCursor: string | null}>(
      BASE + '/departments?' + query, {signal},
    );
    return {rows: page.departments, nextCursor: page.nextCursor};
  }, signal);
}

export async function activeDoctors(signal?: AbortSignal): Promise<CareDoctor[]> {
  return collect(cursor => listDoctors({status: 'active'}, cursor, signal), signal);
}

export function capabilities(signal?: AbortSignal) {
  return adminApi<{permissionFlags?: {inviteDoctors?: boolean}}>(BASE + '/profile', {signal});
}

export function inviteDoctor(body: DoctorInviteInput, options?: CareWriteOptions) {
  return adminApi<ManualReceipt>(BASE + '/doctors/invites', {method: 'POST', body, ...options});
}

const doctorPath = (id: string) => BASE + '/doctors/' + encodeURIComponent(id);
export function editDoctor(id: string, body: DoctorPatch, options?: CareWriteOptions) {
  return adminApi<Pick<CareDoctor, 'id' | 'departmentId' | 'specialty'>>(doctorPath(id), {method: 'PATCH', body, ...options});
}
export function deactivateDoctor(id: string, body: Disposition, options?: CareWriteOptions) {
  return adminApi<{status: 'inactive'}>(doctorPath(id) + '/deactivate', {method: 'POST', body, ...options});
}
export function reactivateDoctor(id: string, options?: CareWriteOptions) {
  return adminApi<{status: 'active'}>(doctorPath(id) + '/reactivate', {method: 'POST', body: {}, ...options});
}
export function assignPatient(rosterId: string, doctorId: string | null, options?: CareWriteOptions) {
  return adminApi<{assigned: boolean}>(BASE + '/patients/assignment', {method: 'PATCH', body: {rosterId, doctorId}, ...options});
}
