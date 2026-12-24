import { validObservationDate } from '../../../shared/clinical-observation-date.js';
import { loadDB, saveDB, findUserByEmail, DEMO_PASSWORDS, roleHome } from '../data/demo';
import { currentDevelopmentProfile, developmentSessionKey } from '../development-profile';
import type {
  Role, User, Session, Patient, MedicalRecord, Prescription, Pharmacy, Institution, Consent,
  Message, Notification, AuditEntry, AssistantReply, ChatTurn, ExtractionFieldStatus, Medicine,
  Coordinates, PharmacyDirectoryEntry, PharmacyProfile, PharmacyProfilePatch,
  FulfillmentOrder, PharmacyOrdersPage, OrderCheckpoint, OrderStatus, ManualPrescriptionInput, PrescriptionPage, PrescribingRecipient,
  Thread, ConversationTarget, InboxPage, MessagePage,
} from '../types';
export type { Contact, Thread, MessagePage } from '../types';
import type { EmergencyDetailsData } from '../components/EmergencyDetails';
import { readConsentRecipient, type ConsentRecipient, type GranteeType, type PatientConsentGrant, type PatientConsentRow } from './patient-consent-model';

// Browser fixtures are regression-test-only. Every runnable app, including
// the synthetic showcase, uses its own API and never substitutes browser data.
const isFixtureTest = import.meta.env.MODE === 'test' && !import.meta.env.PROD && !currentDevelopmentProfile;
const requestedMode = import.meta.env.VITE_API_MODE as string | undefined;
export const API_MODE: 'api' | 'demo' = isFixtureTest && (requestedMode ?? 'demo') === 'demo' ? 'demo' : 'api';
const BASE = (import.meta.env.VITE_API_URL as string) || '/api';

export class ApiError extends Error { constructor(public status: number, msg: string) { super(msg); } }

export const SESSION_EXPIRED_EVENT = 'onemed:session-expired';
export const PASSWORD_CHANGED_SESSION_END = 'password-changed';
let refreshInFlight: { token: string; result: Promise<string | null> } | null = null;

async function refreshAccess(token: string): Promise<string | null> {
  // A delayed request may not retry or sign out a replacement session.
  if (getSession()?.token !== token) return null;
  if (refreshInFlight?.token === token) return refreshInFlight.result;
  const attempt = { token, result: (async () => {
    try {
      const res = await fetch(`${BASE}/auth/refresh`, { method: 'POST', credentials: 'include' });
      if (res.status === 401 && getSession()?.token === token) {
        saveSession(null);
        window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
      }
      if (!res.ok) return null;
      const data = await res.json();
      const session = getSession();
      if (typeof data.accessToken !== 'string' || !data.accessToken || session?.token !== token) return null;
      saveSession({ ...session, token: data.accessToken, expiresAt: data.refreshExpiresAt || session.expiresAt });
      return data.accessToken as string;
    } catch { return null; }
  })() };
  refreshInFlight = attempt;
  try { return await attempt.result; }
  finally { if (refreshInFlight === attempt) refreshInFlight = null; }
}

async function http<T>(path: string, opts: RequestInit = {}, token?: string, retried = false): Promise<T> {
  const isForm = opts.body instanceof FormData;
  const headers: Record<string,string> = { ...(opts.headers as Record<string,string> || {}) };
  if (!isForm) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${path}`, { ...opts, headers, credentials: opts.credentials ?? 'include' });
  const body = await res.json().catch(() => ({}));
  if (res.status === 401 && token && !retried && !opts.signal?.aborted) {
    const next = await refreshAccess(token);
    if (next && getSession()?.token === next && !opts.signal?.aborted) return http<T>(path, opts, next, true);
  }
  if (!res.ok) throw new ApiError(res.status, body.message || body.error || `Request failed (${res.status})`);
  return body as T;
}

/** Live-only transport for the governed admin surfaces. No demo values are substituted. */
export function adminJson<T>(path: string, request: {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'; body?: unknown; signal?: AbortSignal;
}): Promise<T> {
  if (!/^\/(?:admin|hospital-admin)(?:[/?]|$)/.test(path)) {
    return Promise.reject(new ApiError(400, 'Invalid admin request.'));
  }
  const access = getSession()?.token;
  if (!access) return Promise.reject(new ApiError(401, 'Please sign in again.'));
  return http<T>(path, {
    method: request.method ?? 'GET', signal: request.signal, cache: 'no-store',
    ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
  }, access);
}

export async function adminAuditCsv(path: string, signal?: AbortSignal, retried = false): Promise<Response> {
  if (!/^\/admin\/audit\/export(?:\?|$)/.test(path)) throw new ApiError(400, 'Invalid audit export.');
  const access = getSession()?.token;
  if (!access) throw new ApiError(401, 'Please sign in again.');
  const response = await fetch(BASE + path, {
    credentials: 'include', cache: 'no-store', signal,
    headers: { Authorization: 'Bearer ' + access, Accept: 'text/csv' },
  });
  if (response.status === 401 && !retried && !signal?.aborted) {
    const next = await refreshAccess(access);
    if (next && getSession()?.token === next && !signal?.aborted) return adminAuditCsv(path, signal, true);
  }
  if (!response.ok || !response.headers.get('Content-Type')?.toLowerCase().startsWith('text/csv')) {
    throw new ApiError(response.ok ? 502 : response.status, 'The audit export could not be downloaded.');
  }
  return response;
}

export type RecoveryRequestKind = 'password' | 'pin' | 'both';
export async function submitRecoveryRequest(email:string,kind:RecoveryRequestKind,signal:AbortSignal) {
  const result=await http<{accepted?:boolean;statusCode?:string}>('/auth/recovery-requests',{
    method:'POST',body:JSON.stringify({email,kind}),credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal,
  });
  if(result.accepted!==true||typeof result.statusCode!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(result.statusCode))throw new ApiError(502,'Request not confirmed.');
  return result.statusCode;
}
export async function lookupRecoveryRequest(statusCode:string,signal:AbortSignal) {
  const result=await http<{state?:unknown}>('/auth/recovery-requests/status',{
    method:'POST',body:JSON.stringify({statusCode}),credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal,
  });
  if(result.state!=='received'&&result.state!=='closed')throw new ApiError(502,'Status not confirmed.');
  return result.state;
}

export async function completeAccountLink(kind: 'invite' | 'reset' | 'pin', tokenValue: string, password: string, temporaryPassword?: string) {
  const path = kind === 'invite' ? '/auth/accept-invite' : kind === 'pin' ? '/auth/complete-pin-reset' : '/auth/complete-password-reset';
  const body = kind === 'pin' ? { token:tokenValue, currentPassword:password }
    : { token:tokenValue, password, ...(kind === 'invite' && temporaryPassword && { temporaryPassword }) };
  const result = await http<{ accepted?: boolean; reset?: boolean; next?: string }>(path, {
    method: 'POST', body: JSON.stringify(body), credentials: 'omit',
    referrerPolicy: 'no-referrer', cache: 'no-store',
  });
  if ((kind === 'invite' ? result.accepted : result.reset) !== true || (kind !== 'invite' && result.next !== 'login')) {
    throw new ApiError(502, 'Completion could not be confirmed.');
  }
}

type DashboardRoute = 'records' | 'recipients' | 'profile' | 'medications' | 'summary' | 'record';
export function careDashboardJson<T>(route: DashboardRoute, body?: object, signal?: AbortSignal): Promise<T> {
  const access = getSession()?.token;
  if (!access) return Promise.reject(new ApiError(401, 'Please sign in again.'));
  return http<T>('/analytics/dashboard/' + route, {
    signal, cache: 'no-store',
    ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
  }, access);
}

export async function careHistoryFile(format: 'pdf' | 'fhir', subject: { patientId?: string },
  signal?: AbortSignal, retried = false): Promise<Blob> {
  const access = getSession()?.token;
  if (!access) throw new ApiError(401, 'Please sign in again.');
  const response = await fetch(BASE + '/reports/dashboard-history', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + access, 'Content-Type': 'application/json' },
    credentials: 'include', cache: 'no-store', body: JSON.stringify({ format, ...subject }), signal,
  });
  if (response.status === 401 && !retried && !signal?.aborted) {
    const next = await refreshAccess(access);
    if (next && getSession()?.token === next && !signal?.aborted) return careHistoryFile(format, subject, signal, true);
  }
  const type = response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
  const accepted = format === 'pdf' ? type === 'application/pdf' : ['application/fhir+json', 'application/json'].includes(type ?? '');
  if (!response.ok || !accepted) throw new ApiError(response.ok ? 502 : response.status, 'Report could not be downloaded.');
  return response.blob();
}

const wait = (ms = 220) => new Promise(r => setTimeout(r, ms));
const uid = (prefix: string) => `${prefix}_${Math.random().toString(36).slice(2,10)}`;

// The REST API stores clinical values as `data` and timestamps as `observedAt`,
// while the UI/demo model uses `values`/`date`. Normalise at the boundary only.
export function normalizeRecord(r: any): any {
  if (!r) return r;
  const raw = r.values ?? r.data?.values;
  const values = Array.isArray(raw) ? raw : (r.data && typeof r.data === 'object'
    ? Object.entries(r.data).map(([name, value]: any) => ({ name, value, unit: '', flag: '' }))
    : []);
  return { ...r, type: r.type === 'vital' ? 'vitals' : r.type, date: r.date || r.observedAt || r.createdAt, institution: r.institution || r.institutionId || '', values };
}
export function normalizePatient(p: any): any {
  if (!p) return p;
  return { ...p, name: p.name || p.fullName || p.id, date: p.date || p.createdAt };
}
export function normalizePharmacy(p: any): any {
  if (!p) return p;
  return { ...p, lat: p.lat ?? p.location?.lat, lng: p.lng ?? p.location?.lng,
    whatsapp: p.whatsapp || p.whatsappPhone || p.whatsapp_number || '' };
}
const sessionKey = developmentSessionKey(currentDevelopmentProfile);

export function getSession(): Session | null {
  try { const s = localStorage.getItem(sessionKey); return s ? JSON.parse(s) : null; } catch { return null; }
}
export function saveSession(s: Session | null) {
  if (s) localStorage.setItem(sessionKey, JSON.stringify(s)); else localStorage.removeItem(sessionKey);
}

// ---------------- Auth ----------------
import type { PublicKeyCredentialRequestOptionsJSON, PublicKeyCredentialCreationOptionsJSON, RegistrationResponseJSON, AuthenticationResponseJSON } from '@simplewebauthn/browser';

type AuthSessionResponse = { accessToken: string; refreshExpiresAt: string; user: User };
export type LoginResult =
  | { kind: 'session'; session: Session }
  | { kind: 'passkey'; token: string; options: PublicKeyCredentialRequestOptionsJSON }
  | { kind: 'pin'; token: string }
  | { kind: 'mfa'; token: string }
  | { kind: 'mfaSetup'; token: string };
export type RegistrationResult =
  | { requiresOtp: false }
  | { requiresOtp: true; challengeId: string };

function acceptSession(result: AuthSessionResponse): Session {
  if (!result.accessToken || !result.user?.uid || !Number.isFinite(Date.parse(result.refreshExpiresAt))) {
    throw new ApiError(502, 'A valid sign-in session was not received.');
  }
  const session = { token: result.accessToken, user: result.user, expiresAt: result.refreshExpiresAt };
  saveSession(session);
  return session;
}

export async function getDoctorWorkspaceReadiness(): Promise<boolean> {
  const current = getSession();
  if (!current || current.user.role !== 'doctor') throw new ApiError(403, 'Doctor account required.');
  if (API_MODE === 'demo') {
    return loadDB().doctors.some(doctor => doctor.userId === current.user.uid && doctor.verified === true);
  }
  try {
    const profile = await http<{ verified?: boolean; active?: boolean }>('/doctors/me', { cache: 'no-store' }, current.token);
    return profile.verified === true && profile.active !== false;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return false;
    throw error;
  }
}

export async function getAuthCapabilities(): Promise<{ mfaEnabled: boolean }> {
  if (API_MODE === 'demo') return { mfaEnabled: false };
  const result = await http<{ mfaEnabled?: boolean }>('/auth/capabilities', { cache: 'no-store' });
  return { mfaEnabled: result.mfaEnabled === true };
}

type LoginResponse = AuthSessionResponse & {
  passkeyRequired?: boolean; passkeyTicket?: string; passkeyOptions?: PublicKeyCredentialRequestOptionsJSON;
  pinRequired?: boolean; pinToken?: string;
  mfaRequired?: boolean; mfaToken?: string; mfaSetupRequired?: boolean; setupToken?: string;
};

function readLoginResult(r: LoginResponse): LoginResult {
  const challenges = [r.passkeyRequired, r.pinRequired, r.mfaRequired, r.mfaSetupRequired].filter(v => v === true).length;
  if (!challenges) return { kind: 'session', session: acceptSession(r) };
  if (challenges === 1 && !r.accessToken) {
    if (r.passkeyRequired === true && typeof r.passkeyTicket === 'string' && r.passkeyOptions?.challenge) {
      return { kind:'passkey', token:r.passkeyTicket, options:r.passkeyOptions };
    }
    if (r.pinRequired === true && typeof r.pinToken === 'string' && r.pinToken) return { kind:'pin', token:r.pinToken };
    if (r.mfaRequired === true && typeof r.mfaToken === 'string' && r.mfaToken) return { kind:'mfa', token:r.mfaToken };
    if (r.mfaSetupRequired === true && typeof r.setupToken === 'string' && r.setupToken) return { kind:'mfaSetup', token:r.setupToken };
  }
  throw new ApiError(502, 'A valid sign-in challenge was not received.');
}

export async function verifyLoginPin(pinToken: string, pin: string): Promise<LoginResult> {
  if (API_MODE !== 'api') throw new ApiError(503, 'Sign-in PIN service unavailable.');
  return readLoginResult(await http<LoginResponse>('/auth/pin/verify', {
    method: 'POST', cache:'no-store', body: JSON.stringify({ pinToken, pin }),
  }));
}

export async function verifyStaffPasskey(ticket: string, response: AuthenticationResponseJSON): Promise<Session> {
  return acceptSession(await http<AuthSessionResponse>('/auth/passkeys/login/verify', {
    method:'POST', cache:'no-store', body:JSON.stringify({ ticket, response }),
  }));
}

export async function getStaffPasskeyStatus() {
  if (API_MODE !== 'api') return { eligible:false, count:0 };
  return http<{ eligible:boolean; count:number }>('/auth/passkeys/status', { cache:'no-store' }, getSession()?.token);
}

export function staffPasskeyEnrollmentOptions(password: string) {
  return http<{ ticket:string; options:PublicKeyCredentialCreationOptionsJSON }>('/auth/passkeys/enroll/options', {
    method:'POST', cache:'no-store', body:JSON.stringify({ password }),
  }, getSession()?.token);
}

export async function verifyStaffPasskeyEnrollment(ticket: string, response: RegistrationResponseJSON) {
  const result = await http<{ signInAgain:boolean }>('/auth/passkeys/enroll/verify', {
    method:'POST', cache:'no-store', body:JSON.stringify({ ticket, response }),
  }, getSession()?.token);
  if (result.signInAgain !== true) throw new ApiError(502, 'Passkey enrollment was not confirmed.');
}

/** Change only the signed-in account. The server revokes access and refresh sessions. */
export async function changeMyPassword(currentPassword: string, newPassword: string): Promise<boolean> {
  const initiatingSession = getSession();
  if (!initiatingSession?.token) throw new ApiError(401, 'Please sign in again.');
  if (API_MODE !== 'api') throw new ApiError(503, 'Password changes are unavailable.');
  const result = await http<{ signInAgain?: boolean }>('/auth/change-password', {
    method:'POST', cache:'no-store', referrerPolicy:'no-referrer',
    body:JSON.stringify({ currentPassword, newPassword }),
  }, initiatingSession.token);
  if (result?.signInAgain !== true) throw new ApiError(502, 'Password change was not confirmed.');
  // A late response cannot clear a different account subsequently signed in.
  // Check UID rather than the access token, which can rotate during the request.
  if (getSession()?.user.uid !== initiatingSession.user.uid) return false;
  saveSession(null);
  window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT, { detail:PASSWORD_CHANGED_SESSION_END }));
  return true;
}

export type PinAction = 'enable' | 'change' | 'disable';
export async function getLoginPin(signal?: AbortSignal): Promise<boolean> {
  const token = getSession()?.token;
  if (!token || API_MODE !== 'api') throw new ApiError(401, 'Please sign in again.');
  const state = await http<{enabled?:boolean}>('/auth/pin', {cache:'no-store',signal}, token);
  if (typeof state.enabled !== 'boolean') throw new ApiError(502, 'PIN status is unavailable.');
  return state.enabled;
}
export async function setLoginPin(action: PinAction, currentPassword: string, pin?: string): Promise<void> {
  const token = getSession()?.token;
  if (!token || API_MODE !== 'api') throw new ApiError(401, 'Please sign in again.');
  const result = await http<{enabled?:boolean; signInRequired?:boolean}>('/auth/pin', {
    method:'POST', cache:'no-store', body:JSON.stringify({action,currentPassword,...(action === 'disable' ? {} : {pin})}),
  }, token);
  if (result.enabled !== (action !== 'disable') || result.signInRequired !== true) {
    throw new ApiError(502, 'PIN settings were not confirmed.');
  }
}

export async function login(email: string, password: string): Promise<LoginResult> {
  if (API_MODE === 'api') {
    return readLoginResult(await http<LoginResponse>('/auth/login', {
      method: 'POST', cache:'no-store', body: JSON.stringify({ email, password }),
    }));
  }
  await wait();
  const db = loadDB(); const user = findUserByEmail(email);
  // Seeded accounts use DEMO_PASSWORDS; accounts created in this browser keep
  // their demo password on the record so registration -> login works end to end.
  const { demoPassword, ...profile } = (user ?? {}) as User & { demoPassword?: string };
  const expected = demoPassword ?? DEMO_PASSWORDS[user?.uid || ''];
  if (!user || expected !== password || ['disabled', 'pending_verification'].includes(user.status ?? '')) {
    throw new ApiError(401, 'Invalid email or password');
  }
  const session: Session = { token:`demo.jwt.${btoa(user.uid)}`, user:profile, expiresAt:new Date(Date.now()+15*60000).toISOString() };
  saveSession(session);
  db.audit.push({ id:uid('a'), actor:user.uid, actorName:user.name, action:'login', resource:'auth', timestamp:new Date().toISOString(), ip:'127.0.0.1', previousHash:'', hash:'' });
  saveDB(db); return { kind: 'session', session };
}
export async function verifyMfa(mfaToken: string, code: string): Promise<Session> {
  if (API_MODE === 'demo') throw new ApiError(404, 'Not found');
  return acceptSession(await http<AuthSessionResponse>('/auth/mfa/verify', {
    method: 'POST', body: JSON.stringify({ mfaToken, code }),
  }));
}

export async function beginMfaSetup(setupToken: string): Promise<{ secret: string }> {
  if (API_MODE === 'demo') throw new ApiError(404, 'Not found');
  const result = await http<{ secret?: string }>('/auth/mfa/setup', {
    method: 'POST', body: JSON.stringify({ setupToken }),
  });
  if (!result.secret) throw new ApiError(502, 'Authenticator setup information was not received.');
  return { secret: result.secret };
}

export async function enableMfa(setupToken: string, code: string): Promise<void> {
  if (API_MODE === 'demo') throw new ApiError(404, 'Not found');
  const result = await http<{ enabled?: boolean }>('/auth/mfa/enable', {
    method: 'POST', body: JSON.stringify({ setupToken, code }),
  });
  if (result.enabled !== true) throw new ApiError(502, 'Authenticator setup was not confirmed.');
}

export type RegisterPayload = {
  nameEn:string; nameAr:string; email:string; password:string; role:Role; phone:string;
  emergencyContact?:User['emergencyContact'];
  patient?:{nationalId:string;dateOfBirth:string;gender:'male'|'female';bloodGroup?:string;city:string;address?:string;allergies?:string[];chronicDiseases?:string[]};
  doctor?:{specialty:string;licenseNumber:string;city:string;clinicName?:string};
};
export async function register(payload: RegisterPayload): Promise<RegistrationResult> {
  if (API_MODE === 'api') {
    const r = await http<{ requiresOtp?: boolean; challengeId?: string }>('/auth/register', {
      method: 'POST', body: JSON.stringify(payload),
    });
    if (r.requiresOtp === false) return { requiresOtp: false };
    if (r.requiresOtp === true && r.challengeId) return { requiresOtp: true, challengeId: r.challengeId };
    throw new ApiError(502, 'Registration was not confirmed.');
  }
  await wait(); const db = loadDB();
  if (db.users.some(u=>u.email.toLowerCase()===payload.email.toLowerCase())) throw new ApiError(409,'Email already exists');
  const uidValue = uid('user');
  if (payload.role==='patient' && !payload.emergencyContact) throw new ApiError(400, 'An emergency contact is required for a patient.');
  const user: User & { demoPassword?: string } = {
    uid:uidValue, name:payload.nameEn, nameEn:payload.nameEn, nameAr:payload.nameAr, email:payload.email, phone:payload.phone, role:payload.role,
    ...(payload.role==='patient' && payload.emergencyContact && {emergencyContact:payload.emergencyContact}), status:'active',
    demoPassword:payload.password,
  };
  db.users.push(user);
  if (payload.role==='patient') {
    const p = payload.patient;
    if (!p?.city?.trim() || !['male','female'].includes(p.gender)) throw new ApiError(400, 'Patient gender and city are required.');
    db.patients.push({ id:uidValue, userId:uidValue, nationalId:p.nationalId, name:payload.nameEn,
      dateOfBirth:p.dateOfBirth, gender:p.gender, ...(p.bloodGroup && { bloodGroup:p.bloodGroup }), phone:payload.phone,
      address:p.address||'', city:p.city, allergies:p.allergies||[], chronicDiseases:p.chronicDiseases||[],
      emergencyContact:payload.emergencyContact!, primaryPhysician:'-', primaryPhysicianPhone:'-' });
  }
  if (payload.role==='doctor') {
    const d = payload.doctor;
    db.doctors.push({ id:uidValue, userId:uidValue, name:payload.nameEn, specialty:d?.specialty||'', licenseNumber:d?.licenseNumber||'', city:d?.city||'', clinicName:d?.clinicName||'', verified:false });
  }
  saveDB(db);
  return { requiresOtp: false };
}
export async function verifyOtp(challengeId: string, code: string): Promise<void> {
  if (API_MODE === 'demo') throw new ApiError(404, 'Not found');
  const result = await http<{ verified?: boolean }>('/auth/register/verify-otp', {
    method: 'POST', body: JSON.stringify({ challengeId, code }),
  });
  if (result.verified !== true) throw new ApiError(502, 'Registration verification was not confirmed.');
}

export async function logout(): Promise<void> {
  if (API_MODE === 'api') { try { await http('/auth/logout',{method:'POST'}); } catch { /* ignore */ } }
  saveSession(null);
}

// ---------------- Generic data access ----------------
export async function list<T>(collection: keyof ReturnType<typeof loadDB>, filter?: (x:any)=>boolean): Promise<T[]> {
  if (API_MODE === 'api') {
    const map: Record<string,string> = { patients:'/patients', prescriptions:'/prescriptions', pharmacies:'/admin/pharmacies', institutions:'/institutions?active=all', consents:'/consents', users:'/users', records:'/records' };
    const doctorConsentList = collection === 'consents' && getSession()?.user.role === 'doctor';
    const path = doctorConsentList ? '/consents/grantee' : map[collection as string];
    if (!path) return [] as T[];
    const r = await http<any>(path, {}, getSession()?.token);
    const arr = Array.isArray(r) ? r : (r.items || r.patients || r.prescriptions || r.consents || r.users || r.institutions || r.pharmacies || r.auditLog || []);
    let items = arr as any[];
    // The doctor-specific endpoint returns only currently active grants.
    if (doctorConsentList) items = items.map(grant => ({ ...grant, active: true }));
    if (collection === 'prescriptions') items = items.map(normMeds);
    if (collection === 'patients') items = items.map(normalizePatient);
    if (collection === 'pharmacies') items = items.map(normalizePharmacy);
    if (collection === 'records') items = items.map(normalizeRecord);
    return (filter ? items.filter(filter) : items) as T[];
  }
  await wait(80); const db = loadDB(); return (db[collection] as unknown as T[]).filter(filter || (()=>true));
}
export async function getById<T>(collection: keyof ReturnType<typeof loadDB>, id: string): Promise<T | undefined> {
  const all = await list<any>(collection, x => x.id === id || x.uid === id || x.token === id);
  return all[0] as T | undefined;
}
export async function getPatient(id: string): Promise<Patient | null> {
  if (API_MODE === 'api') {
    const p = await http<any>(`/patients/${id}`, {}, token());
    return normalizePatient(p) as Patient;
  }
  return (await getById<Patient>('patients', id)) ?? null;
}
export async function mutate<T>(fn: (db: ReturnType<typeof loadDB>) => T): Promise<T> {
  if (API_MODE !== 'demo') throw new ApiError(503, 'Browser fixtures are unavailable in API mode.');
  const db = loadDB(); const result = fn(db); saveDB(db); await wait(100); return result;
}
// ---------------- Emergency access: authoritative server responses only ----------------
export interface EmergencyPrivacyChoices {
  showFullName: boolean; showInitials: boolean; showBloodType: boolean; showAllergies: boolean; showConditions: boolean;
  showMedications: boolean; showContacts: boolean; showPhysician: boolean; aiChatbotEnabled: boolean;
}
export interface EmergencyPrivacySnapshot {
  visible: EmergencyDetailsData; settings: EmergencyPrivacyChoices; language: string; emergencyNumber: string;
}
export interface EmergencyAccess {
  createdAt: string | null;
  action: 'emergency_page_viewed' | 'nfc_scanned' | 'nfc_identification' | 'emergency_override';
  actorRole: string | null;
  source: 'qr_link' | 'nfc_link' | 'clinician' | 'unknown';
}
export interface EmergencyLinkSlot { createdAt: string; expiresAt: string; id?: string }
interface EmergencyLinkStatus {
  expiresAt: string | null; activeCount: number; tagCount: number;
  qr: EmergencyLinkSlot | null; nfc: EmergencyLinkSlot | null;
}
export interface EmergencyStudioSnapshot extends EmergencyPrivacySnapshot, EmergencyLinkStatus {
  access: EmergencyAccess[]; accessUnavailable?: boolean; qrUrl?: string;
}
export interface EmergencyLinkReceipt extends EmergencyLinkSlot { url: string; status: EmergencyLinkStatus }
export interface PublicEmergencyProfile {
  visible: EmergencyDetailsData; settings: { aiChatbotEnabled?: boolean }; emergencyNumber?: string;
}

export function emergencyProfile(tokenValue: string, signal?: AbortSignal): Promise<PublicEmergencyProfile> {
  return http('/emergency/' + encodeURIComponent(tokenValue), {
    cache: 'no-store', referrerPolicy: 'no-referrer', credentials: 'omit', signal,
  });
}

export function emergencyChat(tokenValue: string, message: string, language = 'en'): Promise<AssistantReply> {
  return http('/emergency/' + encodeURIComponent(tokenValue) + '/chat', {
    cache: 'no-store', referrerPolicy: 'no-referrer', credentials: 'omit',
    method: 'POST', body: JSON.stringify({ message, language }),
  });
}

export type EmergencyPreset = 'collapse' | 'seizure' | 'allergy' | 'choking' | 'bleeding' | 'burn' | 'nosebleed' | 'blood-type';

export function emergencyPreset(tokenValue: string, preset: EmergencyPreset, language: string, signal?: AbortSignal): Promise<AssistantReply> {
  return http('/emergency/' + encodeURIComponent(tokenValue) + '/chat', {
    cache: 'no-store', referrerPolicy: 'no-referrer', credentials: 'omit', signal,
    method: 'POST', body: JSON.stringify({ preset, language }),
  });
}

export function emergencySettings(signal?: AbortSignal): Promise<EmergencyStudioSnapshot> {
  return http('/emergency/mine', { cache: 'no-store', signal }, token());
}

export interface OwnEmergencyDetails {
  bloodGroup: string;
  allergies: string[]; chronicDiseases: string[]; activeMedications: string[];
  emergencyContacts: { name: string; phone: string; relationship: string }[];
  primaryPhysician: string; primaryPhysicianPhone: string;
}

export function readOwnEmergencyDetails(signal?: AbortSignal): Promise<OwnEmergencyDetails> {
  return http('/emergency/mine/details', { cache: 'no-store', signal }, token());
}

export function saveOwnEmergencyDetails(changes: Partial<OwnEmergencyDetails>, signal?: AbortSignal):
  Promise<{ details: OwnEmergencyDetails; projection: EmergencyPrivacySnapshot }> {
  return http('/emergency/mine/details', { cache: 'no-store', method: 'PATCH', body: JSON.stringify(changes), signal }, token());
}

export function revokeOwnEmergencyQr(id: string, signal?: AbortSignal): Promise<EmergencyLinkStatus> {
  return http('/emergency/mine/qr/' + encodeURIComponent(id), { cache: 'no-store', method: 'DELETE', signal }, token());
}

export function changeEmergencyLink(action: 'revoke', signal?: AbortSignal): Promise<{count:number}>;
export function changeEmergencyLink(action: 'create' | 'rotate' | 'nfc', signal?: AbortSignal): Promise<EmergencyLinkReceipt>;
export async function changeEmergencyLink(action: 'create' | 'rotate' | 'revoke' | 'nfc', signal?: AbortSignal) {
  if (action === 'revoke') return http<{count:number}>('/emergency/mine', { cache: 'no-store', method: 'DELETE', signal }, token());
  const path = action === 'create' ? '/emergency/qr' : action === 'nfc' ? '/nfc' : '/emergency/mine';
  const { url, createdAt, expiresAt, status } = await http<EmergencyLinkReceipt>(path, {
    cache: 'no-store', method: action === 'rotate' ? 'PUT' : 'POST', signal,
  }, token());
  return { url, createdAt, expiresAt, status };
}

export function updateEmergencyPrivacy(settings: Partial<EmergencyPrivacyChoices>, signal?: AbortSignal): Promise<EmergencyPrivacySnapshot> {
  return http('/emergency/privacy', {
    cache: 'no-store', method: 'PATCH', body: JSON.stringify(settings), signal,
  }, token());
}

export interface PrivateFirstAidTopic {
  title: string; text: string; reference: { label: string; url: string };
}

export function loadPrivateFirstAid(language: 'ar' | 'en', signal?: AbortSignal): Promise<{ topics: PrivateFirstAidTopic[] }> {
  return http('/emergency/mine/first-aid', {
    cache: 'no-store', referrerPolicy: 'no-referrer', method: 'POST', signal,
    body: JSON.stringify({ usePrivateProfile: true, language }),
  }, token());
}

// ---------------- M2/M3 domain helpers (demo + REST) ----------------
const token = () => getSession()?.token;

function queryString(options: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(options)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  return params.size ? '?' + params : '';
}

// ---------------- Prescriptions and pharmacy ----------------
type MedicineWire = Omit<Medicine, 'dosage'> & { dosage?: string; dose?: string };
type PrescriptionWire = Omit<Prescription, 'medicines' | 'date'> & {
  date?: string; medicines?: MedicineWire[]; items?: MedicineWire[]; extractionConfidence?: number;
};
const normMeds = (p: PrescriptionWire): Prescription => ({
  ...p, date: p.date || p.createdAt || '', confidence: p.confidence ?? p.extractionConfidence,
  medicines: (p.medicines ?? p.items ?? []).map(m => ({ ...m, dosage: m.dosage || m.dose || '' })),
});

export async function listPrescriptions({ limit, startAfter }: { limit?: number; startAfter?: string } = {}): Promise<PrescriptionPage> {
  const page = await http<{ prescriptions: PrescriptionWire[]; nextCursor: string | null }>(
    '/prescriptions' + queryString({ limit, startAfter }), { cache: 'no-store' }, token(),
  );
  return { prescriptions: page.prescriptions.map(normMeds), nextCursor: page.nextCursor };
}

export async function listPublishedPrescriptionsForPatient(patientId: string, signal?: AbortSignal, startAfter?: string): Promise<PrescriptionPage> {
  const page = await http<{ prescriptions: PrescriptionWire[]; nextCursor: string | null }>(
    '/prescriptions/patient/' + encodeURIComponent(patientId) + queryString({ limit: 12, startAfter }),
    { cache: 'no-store', signal }, token(),
  );
  return {
    prescriptions: page.prescriptions.filter(row => row.patientId === patientId && row.status === 'confirmed').map(normMeds),
    nextCursor: page.nextCursor,
  };
}

export async function getPrescription(id: string): Promise<Prescription> {
  return normMeds(await http<PrescriptionWire>('/prescriptions/' + encodeURIComponent(id), { cache: 'no-store' }, token()));
}

export async function getSavedPrescriptionDraft(id: string, signal?: AbortSignal): Promise<Prescription> {
  return normMeds(await http<PrescriptionWire>('/prescriptions/' + encodeURIComponent(id) + '/draft',
    { cache: 'no-store', referrerPolicy: 'no-referrer', signal }, token()));
}

export async function discardSavedPrescriptionDraft(id: string): Promise<{id: string; status: 'discarded'}> {
  return http('/prescriptions/' + encodeURIComponent(id) + '/draft',
    { cache: 'no-store', referrerPolicy: 'no-referrer', method: 'DELETE' }, token());
}

export async function extractPrescription(file: File) {
  if (API_MODE !== 'api') throw new ApiError(503, 'Document extraction requires the OneMed server.');
  const form = new FormData();
  form.append('image', file);
  return http<{ rawText:string; fields:{patientName:string|null;date:string|null}; ocrConfidence:number|null;
    fieldStatus?: ExtractionFieldStatus; items: Medicine[]; warnings:string[] }>(
    '/prescriptions/extract', { method:'POST', body:form, signal:AbortSignal.timeout(120000) }, token());
}

export async function listPrescribingRecipients(): Promise<PrescribingRecipient[]> {
  if (API_MODE !== 'api') throw new ApiError(503, 'Prescription consent requires the OneMed server.');
  const { consents } = await http<{ consents: { patientId: string; scope: string[] }[] }>(
    '/consents/grantee', { cache: 'no-store' }, token(),
  );
  const allowed = new Set(consents
    .filter(grant => Array.isArray(grant.scope) && grant.scope.includes('prescriptions'))
    .map(grant => grant.patientId));
  if (!allowed.size) return [];
  // Do not send private search terms in the URL or substitute an opaque ID for a missing name.
  const { patients } = await http<{ patients: (Omit<PrescribingRecipient, 'name'> & { name: string | null })[] }>(
    '/patients/search?limit=100', { cache: 'no-store' }, token(),
  );
  return patients.flatMap(({ id, name, dateOfBirth }) =>
    allowed.has(id) && name?.trim() ? [{ id, name, dateOfBirth }] : []);
}

export async function createManualPrescription(input: ManualPrescriptionInput): Promise<Prescription> {
  const { patientId, reason, diagnosis, notes } = input;
  const items = input.items.map(({ name, dosage, frequency, duration, instructions }) =>
    ({ name, dosage, frequency, duration, instructions }));
  return normMeds(await http<PrescriptionWire>('/prescriptions/manual', {
    method: 'POST', body: JSON.stringify({ patientId, reason, diagnosis, notes, items }),
  }, token()));
}

export async function createPrescription(payload: ManualPrescriptionInput & { extractionConfidence?: number; extractionStatus?: 'pending' | 'extracted' }) {
  if (API_MODE === 'api') return normMeds(await http<PrescriptionWire>('/prescriptions', { method: 'POST', body: JSON.stringify(payload) }, token()));
  return mutate(db => { const r:any = { id:uid('rx'), doctorId:getSession()?.user.uid, doctorName:getSession()?.user.name,
    ...payload, status:'pending', extractionStatus:'extracted', date:new Date().toISOString() }; db.prescriptions.push(r); return normMeds(r); });
}

export async function confirmPrescription(id: string, items: Medicine[]) {
  if (API_MODE === 'api') return normMeds(await http<PrescriptionWire>('/prescriptions/' + encodeURIComponent(id) + '/confirm', {
    method: 'POST', body: JSON.stringify({ confirmed: true, items }),
  }, token()));
  return mutate(db => {
    const prescription = db.prescriptions.find(rx => rx.id === id);
    if (!prescription) throw new ApiError(404, 'Prescription not found');
    Object.assign(prescription, {
      medicines: items, status: 'confirmed', extractionStatus: 'confirmed', date: new Date().toISOString(),
      pharmacyId: null, pharmacyName: null, orderStatus: null, conversationId: null,
    });
    return normMeds(prescription);
  });
}


export async function pharmacyDirectory({ city, location, signal }: {
  city?: string; location?: Coordinates; signal?: AbortSignal;
} = {}): Promise<PharmacyDirectoryEntry[]> {
  const headers: Record<string, string> = {};
  if (location) {
    headers['X-OneMed-Latitude'] = String(location.lat);
    headers['X-OneMed-Longitude'] = String(location.lng);
  }
  const { pharmacies } = await http<{ pharmacies: PharmacyDirectoryEntry[] }>(
    '/fulfillment/pharmacies' + queryString({ city: city?.trim() }),
    { headers, cache: 'no-store', signal }, token(),
  );
  return pharmacies;
}

function fulfillmentOrderPath(id: string): string {
  return '/fulfillment/order/' + encodeURIComponent(id);
}
async function ordered(path: string, options: RequestInit): Promise<FulfillmentOrder> {
  const { order } = await http<{ order: FulfillmentOrder }>(path, options, token());
  return order;
}
export function getFulfillmentOrder(id: string): Promise<FulfillmentOrder> {
  return ordered(fulfillmentOrderPath(id), { cache: 'no-store' });
}
export function choosePharmacy(id: string, pharmacyId: string): Promise<FulfillmentOrder> {
  return ordered(fulfillmentOrderPath(id) + '/pharmacy', { method: 'POST', body: JSON.stringify({ pharmacyId }) });
}
export function switchPharmacy(id: string, pharmacyId: string, expectedAssignmentId: string): Promise<FulfillmentOrder> {
  return ordered(fulfillmentOrderPath(id) + '/pharmacy', {
    method: 'PATCH', body: JSON.stringify({ pharmacyId, expectedAssignmentId }),
  });
}

export async function preferredPharmacy() {
  return http<{ pharmacyId: string | null }>('/fulfillment/preferred/current', { cache: 'no-store' }, token());
}

export async function setPreferredPharmacy(pharmacyId:string|null) {
  return http<{pharmacyId:string|null}>('/fulfillment/preferred/current', {
    method:'PATCH', body:JSON.stringify({ pharmacyId }),
  }, token());
}


export function listPharmacyOrders(options: { status?: OrderStatus; limit?: number; startAfter?: string } = {}): Promise<PharmacyOrdersPage> {
  return http<PharmacyOrdersPage>('/pharmacy/orders' + queryString(options), { cache: 'no-store' }, token());
}
function pharmacyOrderPath(id: string): string {
  return '/pharmacy/orders/' + encodeURIComponent(id);
}
export function advancePharmacyOrder(id: string, { assignmentId, expectedStatus }: OrderCheckpoint): Promise<FulfillmentOrder> {
  return ordered(pharmacyOrderPath(id) + '/status', {
    method: 'PATCH', body: JSON.stringify({ assignmentId, expectedStatus }),
  });
}
export function cancelPharmacyOrder(id: string, { assignmentId, expectedStatus, reason }: OrderCheckpoint & { reason: string }): Promise<FulfillmentOrder> {
  return ordered(pharmacyOrderPath(id) + '/cancel', {
    method: 'POST', body: JSON.stringify({ assignmentId, expectedStatus, reason }),
  });
}
export function getPharmacyProfile(): Promise<PharmacyProfile> {
  return http<PharmacyProfile>('/pharmacy/profile', { cache: 'no-store' }, token());
}
export function savePharmacyProfile({ address, city, phone, hours, location }: PharmacyProfilePatch): Promise<PharmacyProfile> {
  return http<PharmacyProfile>('/pharmacy/profile', {
    method: 'PATCH', body: JSON.stringify({ address, city, phone, hours, location }),
  }, token());
}



// ---------------- Messaging ----------------
const conversationsPath = '/messages/conversations';
const threadPath = (id: string) => conversationsPath + '/' + encodeURIComponent(id);
export function inbox(options: { before?: string; limit?: number } = {}): Promise<InboxPage> {
  return http<InboxPage>(conversationsPath + queryString(options), { cache: 'no-store' }, token());
}

export function createConversation(target: ConversationTarget): Promise<Thread> {
  const data = 'orderId' in target ? { orderId: target.orderId }
    : { patientId: target.patientId, otherUserId: target.otherUserId };
  return http<Thread>(conversationsPath, { method: 'POST', body: JSON.stringify(data) }, token());
}
export function listMessages(id: string, before?: string, signal?: AbortSignal): Promise<MessagePage> {
  return http<MessagePage>(threadPath(id) + '/messages' + queryString({ before }), { cache: 'no-store', signal }, token());
}
export function markThreadRead(id: string, lastId: string): Promise<{ ok: true }> {
  return http<{ ok: true }>(threadPath(id) + '/read', { method: 'PATCH', body: JSON.stringify({ lastId }) }, token());
}
export function sendMessage(id: string, text: string, clientId: string, signal?: AbortSignal): Promise<Message> {
  return http<Message>(threadPath(id) + '/messages', { method: 'POST', body: JSON.stringify({ text, clientId }), signal }, token());
}
/** Hides the conversation for the signed-in participant only; messages are kept. */
export function hideConversation(id: string): Promise<{ ok: true; id: string }> {
  return http<{ ok: true; id: string }>(threadPath(id) + '/hide', { method: 'PATCH' }, token());
}
export async function listNotifications() {
  if (API_MODE === 'api') { const r=await http<any>('/notifications',{},token()); return r.items||[]; }
  return loadDB().notifications.filter(n=>n.userId===getSession()?.user.uid).sort((a:any,b:any)=>String(b.createdAt).localeCompare(String(a.createdAt)));
}
export async function markNotificationsRead() {
  if (API_MODE === 'api') return http<any>('/notifications/read-all',{method:'POST'},token());
  return mutate(db=>{db.notifications.filter(n=>n.userId===getSession()?.user.uid).forEach(n=>{n.read=true;});return true;});
}

export async function listRecords(patientId?: string, type?: string): Promise<MedicalRecord[]> {
  if (API_MODE === 'api') {
    const params = new URLSearchParams();
    if (patientId) params.set('patientId', patientId);
    if (type) params.set('type', type === 'vitals' ? 'vital' : type);
    const r = await http<{items:any[]}>(`/records${params.size?`?${params}`:''}`, {}, token());
    return r.items.map(normalizeRecord);
  }
  const db = loadDB();
  return db.records.filter(r => (!patientId || r.patientId === patientId) && (!type || r.type === type));
}

export type RecordClarification = {
  id: string; text: string; authorRole: 'doctor' | 'lab_staff';
  authorName?: string; authorNameEn?: string; authorNameAr?: string; createdAt: string;
};
type RecordClarificationPage = { items: RecordClarification[]; nextCursor: string | null; mayAppend: boolean };
const clarificationsRoute = (recordId: string) => '/records/' + encodeURIComponent(recordId) + '/clarifications';
export function getRecordClarifications(recordId: string, cursor?: string, signal?: AbortSignal): Promise<RecordClarificationPage> {
  if (API_MODE !== 'api') return Promise.resolve({ items: [], nextCursor: null, mayAppend: false });
  return http(clarificationsRoute(recordId) + queryString({ cursor }), { cache: 'no-store', signal }, token());
}
export function publishRecordClarification(recordId: string, text: string, clientId: string, signal?: AbortSignal): Promise<{ item: RecordClarification }> {
  if (API_MODE !== 'api') return Promise.reject(new ApiError(503, 'Record clarifications require OneMed.'));
  return http(clarificationsRoute(recordId), { method: 'POST', body: JSON.stringify({ text, clientId }), cache: 'no-store', signal }, token());
}

export async function searchPatients(q: string): Promise<Patient[]> {
  if (API_MODE === 'api') {
    const r = await http<{patients:any[]}>(`/patients/search?q=${encodeURIComponent(q)}`, {}, token());
    return r.patients.map(normalizePatient);
  }
  const db = loadDB(); const needle = q.trim().toLowerCase();
  return db.patients.filter(p => !needle || [p.name,p.nationalId,p.phone,p.id].some(v=>String(v||'').toLowerCase().includes(needle)));
}

export async function ingestRecord(file: File, patientId: string, institutionId?: string) {
  if (API_MODE !== 'api') throw new ApiError(503, 'Document extraction requires the OneMed server.');
  const form = new FormData();
  form.append('file', file);
  form.append('patientId', patientId);
  if (institutionId) form.append('institutionId', institutionId);
  const result = await http<{record:MedicalRecord}>('/records/ingest',
    { method:'POST', body:form, signal:AbortSignal.timeout(120000) }, token());
  return normalizeRecord(result.record) as MedicalRecord;
}

export async function downloadOriginal(id:string, filename:string) {
  const response = await fetch(BASE + '/records/' + encodeURIComponent(id) + '/original',
    { credentials:'include', headers:{ Authorization:'Bearer ' + token() } });
  if (!response.ok) throw new ApiError(response.status, 'Could not retrieve the original document.');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(await response.blob());
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

export async function createManualRecord(payload: any) {
  if (!validObservationDate(payload?.observedAt)) throw new ApiError(400, 'Enter a valid observation date.');
  if (API_MODE === 'api') return http<any>('/records/manual', { method:'POST', body:JSON.stringify(payload) }, token());
  return mutate(db => {
    const rec:any = { id:uid('r'), ...payload, date:payload.observedAt, status:'accessible', confidence:100 };
    db.records.push(rec); return { record:rec, status:'accessible', lifecycle:'accessible' };
  });
}

export async function reviewRecord(id: string, values: any[], note = '', observedAt?:string) {
  if (API_MODE === 'api') return http<any>(`/records/${id}/review`, { method:'PATCH', body:JSON.stringify({ values, note, observedAt }) }, token());
  return mutate(db => { const r:any = db.records.find(x=>x.id===id); if(r){r.status='normal';r.confidence=100;r.reviewed=true;} return r; });
}

export async function withdrawnLabDrafts(): Promise<Pick<MedicalRecord,'id'|'title'|'patientId'>[]> {
  if (API_MODE !== 'api') return [];
  return (await http<{items:Pick<MedicalRecord,'id'|'title'|'patientId'>[]}>('/records/withdrawn-drafts',{cache:'no-store'},token())).items;
}
export async function setLabDraftWithdrawal(id:string, restore:boolean) {
  if (API_MODE !== 'api') throw new ApiError(503, 'Laboratory draft management requires the OneMed server.');
  return http('/records/'+encodeURIComponent(id)+(restore?'/restore-draft':'/withdraw-draft'),{method:'POST',body:'{}',cache:'no-store'},token());
}
export async function pendingRecords(): Promise<MedicalRecord[]> {
  if (API_MODE === 'api') {
    const r = await http<{items:any[]}>('/records/pending', {}, token());
    return r.items.map(normalizeRecord);
  }
  return loadDB().records.filter(r => r.status === 'needs_review' || r.confidence === undefined || (r.confidence ?? 100) < 80);
}

export async function generateConnectionQr(patientId: string, scope: string[], purpose: string) {
  if (API_MODE === 'api') return http<{token:string;url:string;expiresAt:string;scope:string[]}>('/connect/qr', { method:'POST', body:JSON.stringify({ patientId, scope, purpose }) }, token());
  return mutate(db => {
    const tk = `conn-${Math.random().toString(36).slice(2,10)}`;
    db.connectionQrs.push({ token:tk, doctorId:getSession()?.user.uid||'', doctorName:getSession()?.user.name||'', createdAt:new Date().toISOString(), expiresAt:new Date(Date.now()+900000).toISOString() });
    return { token:tk, url:`${location.origin}/qr/${tk}`, expiresAt:new Date(Date.now()+900000).toISOString(), scope };
  });
}

export async function resolveConnection(tokenValue: string) {
  if (API_MODE === 'api') return http<any>(`/connect/${tokenValue}`, { cache:'no-store', referrerPolicy:'no-referrer' });
  const db = loadDB(); const c = db.connectionQrs.find(x=>x.token===tokenValue);
  if (!c || new Date(c.expiresAt).getTime() < Date.now()) throw new ApiError(400, 'Connection QR expired or invalid');
  return { valid:true, doctorName:c.doctorName, scope:['records','prescriptions'], purpose:'QR connection', expiresAt:c.expiresAt, accepted:false };
}

export async function acceptConnection(tokenValue: string) {
  if (API_MODE === 'api') return http<any>(`/connect/${tokenValue}/accept`,
    { method:'POST', cache:'no-store', referrerPolicy:'no-referrer' }, token());
  const db = loadDB(); const c = db.connectionQrs.find(x=>x.token===tokenValue);
  if (!c) throw new ApiError(404,'Connection not found');
  db.consents.push({ id:uid('c'), patientId:getSession()?.user.uid||'', granteeType:'doctor', granteeId:c.doctorId||'', granteeName:c.doctorName||'', scope:'records,prescriptions', purpose:'QR connection', active:true, grantedAt:new Date().toISOString() });
  saveDB(db); return { consent:{ id:uid('c') } };
}

export function identifyWearable(value:string) {
  const url = new URL(value,location.origin);
  const match = url.pathname.match(/^\/(?:nfc\/(om_nfc_v3_[A-Za-z0-9_-]{43})|emergency\/(om_em_v3_[A-Za-z0-9_-]{43}))$/);
  if (url.origin !== location.origin || !match || url.username || url.password || url.search || url.hash) {
    throw new ApiError(400, 'Invalid OneMed wearable link');
  }
  return http<{patientId:string}>('/nfc/identify', {
    cache: 'no-store', method: 'POST', body: JSON.stringify({token:match[1] || match[2]}),
  }, token());
}

export async function emergencyOverride(patientId: string, reason: string, ttlMinutes = 15) {
  if (API_MODE === 'api') return http<any>(`/patients/${patientId}/emergency-override`, { method:'POST', body:JSON.stringify({ reason, ttlMinutes }) }, token());
  await mutate(db => { db.audit.push({ id:uid('a'), actor:getSession()?.user.uid||'', actorName:getSession()?.user.name||'', action:'emergency_override', resource:'patient', patientId, timestamp:new Date().toISOString(), ip:'-', hash:'', previousHash:'' }); return true; });
  const p = loadDB().patients.find(x=>x.id===patientId);
  return { patientId, reason, expiresAt:new Date(Date.now()+ttlMinutes*60000).toISOString(), critical:{ bloodGroup:p?.bloodGroup, allergies:p?.allergies||[], chronicDiseases:p?.chronicDiseases||[] } };
}

export async function searchConsentRecipients(granteeType: GranteeType, text: string, signal?: AbortSignal): Promise<ConsentRecipient[]> {
  const query = text.trim();
  if (!['doctor','institution'].includes(granteeType) || [...query].length < 2 || [...query].length > 80)
    throw new ApiError(400,'Enter 2–80 characters.');
  if (API_MODE !== 'api') throw new ApiError(503,'The consent directory requires the OneMed server.');
  const session = getSession();
  if (!session?.token || session.user.role !== 'patient') throw new ApiError(403,'Patient access is required.');
  const result = await http<{recipients:unknown[]}>('/consents/recipients/search', {
    method:'POST', cache:'no-store', signal, body:JSON.stringify({granteeType,query}),
  },session.token);
  if (!Array.isArray(result?.recipients)) throw new ApiError(502,'The consent directory could not be confirmed.');
  return result.recipients.flatMap(value => {
    const recipient = readConsentRecipient(value,granteeType);
    return recipient ? [recipient] : [];
  });
}

export async function listPatientConsents(signal?: AbortSignal): Promise<PatientConsentRow[]> {
  if (API_MODE === 'api') {
    const session = getSession();
    if (!session?.token || session.user.role !== 'patient') throw new ApiError(403,'Patient access is required.');
    const result = await http<{consents: PatientConsentRow[]}>('/consents/mine', { cache:'no-store', signal }, session.token);
    if (!Array.isArray(result?.consents) || result.consents.some(row =>
      !row || typeof row.id !== 'string' || !row.id || row.patientId !== session.user.uid)) {
      throw new ApiError(502, 'Consent list could not be confirmed.');
    }
    return result.consents;
  }
  const patient = getSession()?.user;
  if (patient?.role !== 'patient') throw new ApiError(403, 'Patient access is required.');
  return loadDB().consents.filter(row => row.patientId === patient.uid).map(row => ({
    ...row, scope:row.scope.split(',').map(scope => scope.trim()).filter(Boolean),
    status:row.active ? 'active' : 'revoked', expiresAt:row.expiresAt ?? null,
  }));
}

export async function grantConsent(data: PatientConsentGrant) {
  if (API_MODE === 'api') {
    const session = getSession();
    if (!session?.token || session.user.role !== 'patient') throw new ApiError(403,'Patient access is required.');
    const result = await http<{consent: PatientConsentRow}>('/consents', {
      method:'POST', body:JSON.stringify(data), cache:'no-store',
    }, session.token);
    const row = result?.consent;
    if (typeof row?.id !== 'string' || !row.id || row.patientId !== session.user.uid || row.status !== 'active' || row.revokedAt
      || row.granteeType !== data.granteeType || row.granteeId !== data.granteeId || row.purpose !== data.purpose
      || !Array.isArray(row.scope) || row.scope.length !== data.scope.length || !data.scope.every(s => row.scope.includes(s))
      || !row.expiresAt || Date.parse(row.expiresAt) !== Date.parse(data.expiresAt)) {
      throw new ApiError(502,'The consent grant could not be confirmed.');
    }
    return result;
  }
  const patient = getSession()?.user;
  if (patient?.role !== 'patient') throw new ApiError(403, 'Patient access is required.');
  return mutate(db => {
    const previous = db.consents.find(row => row.patientId === patient.uid && row.granteeType === data.granteeType && row.granteeId === data.granteeId);
    if (!previous?.granteeName) throw new ApiError(503,'New consent requires the OneMed server.');
    const c = { id:uid('c'), patientId:patient.uid, ...data, granteeName:previous.granteeName, scope:data.scope.join(','),
      active:true, grantedAt:new Date().toISOString() };
    db.consents.push(c);
    return c;
  });
}

export async function revokeConsentApi(id: string, reason = '') {
  if (API_MODE === 'api') {
    const session = getSession();
    if (!session?.token || session.user.role !== 'patient') throw new ApiError(403,'Patient access is required.');
    const result = await http<{consent: PatientConsentRow}>(`/consents/${encodeURIComponent(id)}/revoke`, {
      method:'POST', body:JSON.stringify({ reason }), cache:'no-store',
    },session.token);
    if (result?.consent?.id !== id || result.consent.patientId !== session.user.uid || result.consent.status !== 'revoked') {
      throw new ApiError(502,'Revocation could not be confirmed.');
    }
    return result;
  }
  const patient = getSession()?.user;
  if (patient?.role !== 'patient') throw new ApiError(403, 'Patient access is required.');
  return mutate(db => {
    const c = db.consents.find(row=>row.id===id && row.patientId===patient.uid);
    if (!c) throw new ApiError(404, 'Consent not found.');
    c.active = false;
    return c;
  });
}

export async function chatbot(message: string, patient?: Patient): Promise<ChatTurn> {
  if (API_MODE !== 'demo') throw new ApiError(503, 'Browser fixtures are unavailable in API mode.');
  const db = loadDB(); const lang = localStorage.getItem('onemed.lang') || 'en';
  const q = message.toLowerCase();
  const scored = db.guidelines.filter(g => g.language === lang).map(g => ({ g, score:g.tags.reduce((a,t)=>a+(q.includes(t.toLowerCase())?1:0),0) + (q.includes(g.section.toLowerCase().split(' ')[0])?1:0) })).sort((a,b)=>b.score-a.score);
  const best = scored[0]?.score ? scored[0].g : undefined;
  const conditionContext = patient ? `Patient: ${patient.name} - ${patient.chronicDiseases.join(', ') || 'no chronic conditions'}; allergies: ${patient.allergies.join(', ') || 'none'}; blood group ${patient.bloodGroup || 'not recorded'}. ` : '';
  if (!best) return { role:'assistant', text:lang==='ar'?'لا أستطيع تقديم إرشادات لهذه الحالة. يرجى انتظار الإسعاف.':'I cannot provide guidance for this situation. Please wait for emergency services.', confidence:'Knowledge Gap', sources:[], disclaimer:lang==='ar'?'إرشادات إسعافات أولية فقط - ليست بديلاً عن الرعاية الطبية.':'First-aid guidance only - not a substitute for professional medical care.' };
  const ar = lang === 'ar';
  const text = `${ar?'اتصل بالإسعاف (١٢٣) فوراً إن لم تكن قد فعلت ذلك.':'Call emergency services (123) immediately if you have not already.'}\n\n${conditionContext}${ar?'الإرشادات: ':'Guidance: '}${best.text}`;
  return { role:'assistant', text, confidence:'High', sources:[`${best.source} §${best.section}`], disclaimer:ar?'إرشادات إسعافات أولية فقط - ليست بديلاً عن الرعاية الطبية.':'First-aid guidance only - not a substitute for professional medical care.' };
}
/** Patient-scoped, grounded doctor assistant. Never diagnoses or prescribes. */
export async function doctorChat(patientId: string, message: string, language = 'en'): Promise<AssistantReply> {
  if (API_MODE === 'api') return http<AssistantReply>(`/analytics/clinical/${patientId}/chat`, { method:'POST', body:JSON.stringify({ message, language }) }, token());
  const p = await getPatient(patientId);
  const reply = await chatbot(message, p || undefined);
  return { ...reply, mode:'demo', isKnowledgeGap: reply.confidence === 'Knowledge Gap' };
}

// ---------------- M6 clinical AI / analytics / reports (demo + REST) ----------------
export type ClinicalSummary = AssistantReply & { confidence: NonNullable<AssistantReply['confidence']>; sources: string[] };

function demoValues(r:any):any[] { return Array.isArray(r.values)?r.values:(Array.isArray(r.data?.values)?r.data.values:Object.entries(r.data||{}).map(([name,value]:any)=>({name,value}))); }

export async function clinicalSummary(patientId: string, language: 'en' | 'ar' = 'en'): Promise<ClinicalSummary> {
  if (API_MODE === 'api') return http<ClinicalSummary>(`/analytics/clinical/${encodeURIComponent(patientId)}/summary?language=${language}`,{},token());
  const db = loadDB(); const p:any = db.patients.find(x=>x.id===patientId); const recs = db.records.filter(r=>r.patientId===patientId);
  if (!p) return { text:'', confidence:'Knowledge Gap', sources:[] };
  const abnormal = recs.flatMap(demoValues).filter(v=>v.flag && v.flag!=='normal');
  const text = `${p.name}, ${p.dateOfBirth}, blood group ${p.bloodGroup || 'not recorded'}. Chronic conditions: ${(p.chronicDiseases||[]).join(', ')||'none'}. Critical allergies: ${(p.allergies||[]).join(', ')||'none'}. Recent abnormal results: ${abnormal.map(v=>`${v.name} ${v.value} ${v.unit}`).join('; ')||'none'}. Active medications: ${db.prescriptions.filter(r=>r.patientId===patientId).flatMap((r:any)=>(r.medicines||r.items||[]).map((m:any)=>m.name)).join(', ')||'none recorded'}.\nAI-generated navigation aid only. Not medical advice.`;
  return { text, confidence: recs.length>3?'High':recs.length>1?'Moderate':'Low', sources: recs.slice(0,5).map(r=>r.title), disclaimer:'AI-generated navigation aid only. Not medical advice.', mode:'demo' };
}

export async function populationAnalytics(): Promise<any> {
  if (API_MODE === 'api') return http<any>('/analytics/population',{},token());
  const db = loadDB();
  const cities:Record<string,number> = {}; const conditions:Record<string,number> = {};
  for (const p of db.patients as any[]) { const city=p.city||'unknown'; cities[city]=(cities[city]||0)+1; for(const c of p.chronicDiseases||[]) conditions[c]=(conditions[c]||0)+1; }
  return { generatedAt:new Date().toISOString(), totalPatients:db.patients.length, totalRecords:db.records.length, patientsByCity:cities, conditionCounts:conditions, labAverages:{}, visitsByMonth:{} };
}

export async function auditEntries(): Promise<any[]> {
  if (API_MODE === 'api') { const r=await http<any>('/audit',{},token()); return r.auditLog||[]; }
  return loadDB().audit;
}
export async function verifyAuditChain(): Promise<any> {
  if (API_MODE === 'api') return http<any>('/audit/verify',{},token());
  return { valid:true, count:loadDB().audit.length };
}

// ---------------- Admin / institution management (REST) ----------------
export async function updateMyProfile(patch: { nameEn?: string; nameAr?: string; phone?: string }) {
  if (API_MODE === 'api') return http<any>('/users/me', { method:'PATCH', body:JSON.stringify(patch) }, token());
  return mutate(db => { const u=db.users.find(x=>x.uid===getSession()?.user.uid); if(u) Object.assign(u,patch,patch.nameEn ? {name:patch.nameEn} : {}); return u; });
}
/** Admin edit of an existing user account (REST PATCH / demo fixture). */
export async function updateUserAdmin(id: string, patch: any) {
  if (API_MODE === 'api') return http<any>(`/users/${id}`, { method:'PATCH', body:JSON.stringify(patch) }, token());
  return mutate(db => { const u:any = db.users.find(x=>x.uid===id||(x as any).id===id); if(u) Object.assign(u,patch); return u; });
}
/** Admin role change for an existing user account. */
export async function setUserRoleAdmin(id: string, role: string) {
  if (API_MODE === 'api') return http<any>(`/users/${id}/role`, { method:'PATCH', body:JSON.stringify({ role }) }, token());
  return mutate(db => { const u:any = db.users.find(x=>x.uid===id||(x as any).id===id); if(u) u.role=role; return u; });
}

// ---------------- Lifecycle actions (archive, hide, deactivate) ----------------
export async function listArchivedRecords(patientId?: string): Promise<MedicalRecord[]> {
  if (API_MODE === 'api') {
    const q = new URLSearchParams({ lifecycle:'archived', ...(patientId?{patientId}:{}) });
    const r = await http<{items:any[]}>(`/records?${q}`, {}, token());
    return r.items.map(normalizeRecord);
  }
  return loadDB().records.filter(r => (!patientId||r.patientId===patientId) && r.lifecycle==='archived');
}
export async function archiveRecord(id: string) {
  if (API_MODE === 'api') return http<any>(`/records/${id}/archive`, { method:'POST' }, token());
  return mutate(db => { const r:any = (db.records as any[]).find(x=>x.id===id); if(r) r.lifecycle='archived'; return r; });
}
export async function restoreRecord(id: string) {
  if (API_MODE === 'api') return http<any>(`/records/${id}/restore`, { method:'POST' }, token());
  return mutate(db => { const r:any = (db.records as any[]).find(x=>x.id===id); if(r) r.lifecycle='accessible'; return r; });
}
export async function deleteNotification(id: string) {
  if (API_MODE === 'api') return http<any>(`/notifications/${id}`, { method:'DELETE' }, token());
  return mutate(db => { db.notifications = (db.notifications as any[]).filter(n=>n.id!==id) as any; return true; });
}

export async function setUserStatusAdmin(id: string, status: 'active'|'inactive') {
  if (API_MODE === 'api') return http<any>(`/users/${id}/status`, { method:'PATCH', body:JSON.stringify({ status }) }, token());
  return mutate(db => { const u:any = db.users.find(x=>x.uid===id||(x as any).id===id); if(u) u.status=status; return u; });
}
export async function setInstitutionActive(id: string, active: boolean) {
  if (API_MODE === 'api') return http<any>(`/institutions/${id}/active`, { method:'PATCH', body:JSON.stringify({ active }) }, token());
  return mutate(db => { const i:any = (db.institutions as any[]).find(x=>x.id===id); if(i) i.active=active; return i; });
}
export async function setPharmacyStatus(id: string, status: string) {
  if (API_MODE === 'api') return http<any>(`/admin/pharmacies/${id}/status`, { method:'PATCH', body:JSON.stringify({ status }) }, token());
  return mutate(db => { const p:any = (db.pharmacies as any[]).find(x=>x.id===id); if(p){p.status=status;p.active=status==='approved';} return p; });
}

export async function createStaffAccount(data: any) {
  if (API_MODE === 'api') return http<any>('/auth/staff', { method:'POST', body:JSON.stringify(data) }, token());
  return mutate(db => { const uidValue=uid('user'); db.users.push({ uid:uidValue, ...data, status:'active' }); return { user:{ uid:uidValue, ...data } }; });
}
export async function verifyInstitution(id: string) {
  if (API_MODE === 'api') return http<any>(`/institutions/${id}/verify`, { method:'PATCH', body:JSON.stringify({ verified:true }) }, token());
  return mutate(db => { const i:any=db.institutions.find(x=>x.id===id); if(i){i.verified=true;i.active=true;} return i; });
}
export async function verifyDoctorAccount(id: string) {
  if (API_MODE === 'api') return http<any>(`/doctors/${id}/verify`, { method:'PATCH', body:JSON.stringify({ verified:true }) }, token());
  return mutate(db => { const d:any=(db.doctors as any[]).find(x=>x.uid===id||x.id===id); if(d)d.verified=true; return d; });
}
export async function approvePharmacy(id: string) {
  if (API_MODE === 'api') return http<any>(`/admin/pharmacies/${id}/approve`, { method:'PATCH' }, token());
  return mutate(db => { const p:any=db.pharmacies.find(x=>x.id===id); if(p)p.status='approved'; return p; });
}
export async function createInstitution(data: any) {
  if (API_MODE === 'api') return http<any>('/institutions', { method:'POST', body:JSON.stringify(data) }, token());
  return mutate(db => { const i:any={ id:uid('inst'), ...data, verified:false, active:true }; db.institutions.push(i); return i; });
}
export async function requestDeletion(patientId: string, reason = '') {
  if (API_MODE === 'api') return http<any>(`/patients/${patientId}/deletion`, { method:'POST', body:JSON.stringify({ reason }) }, token());
  return mutate(db => { (db.deletionRequests as any[]).push({ id:uid('del'), patientId, reason, status:'pending', requestedAt:new Date().toISOString(), dueAt:new Date(Date.now()+30*86400000).toISOString() }); return true; });
}
export async function reportIssue(payload: any) {
  if (API_MODE === 'api') return http<any>('/ai/report-issue', { method:'POST', body:JSON.stringify(payload) }, token());
  return true;
}

export async function creditBalance(): Promise<any> {
  if (API_MODE === 'api') { return http<any>('/analytics/credits',{},token()); }
  return { institutionId:'demo', balance:120 };
}

export async function reportText(type: string, opts: { patientId?:string; institutionId?:string } = {}): Promise<string> {
  if (API_MODE === 'api') {
    const params = new URLSearchParams({ format:'text', ...(opts.patientId?{patientId:opts.patientId}:{}) , ...(opts.institutionId?{institutionId:opts.institutionId}:{}) });
    const res = await fetch(`${BASE}/reports/${type}?${params}`, { headers: token()?{Authorization:`Bearer ${token()}`}:{} });
    if (!res.ok) { const e:any = await res.json().catch(()=>({})); throw new ApiError(res.status, e.message||'Report generation failed'); }
    return res.text();
  }
  await wait(200);
  return type==='clinical-summary'?(await clinicalSummary(opts.patientId||'')).text:`OneMed ${type} report preview (demo). Generated ${new Date().toLocaleString()}.`;
}

export async function downloadReport(type: string, opts: { patientId?:string; format?:string; institutionId?:string } = {}): Promise<void> {
  const format = opts.format || 'pdf';
  if (API_MODE === 'api') {
    const params = new URLSearchParams({ format, ...(opts.patientId?{patientId:opts.patientId}:{}) , ...(opts.institutionId?{institutionId:opts.institutionId}:{}) });
    const res = await fetch(`${BASE}/reports/${type}?${params}`, { headers: token()?{Authorization:`Bearer ${token()}`}:{} });
    if (!res.ok) { const e:any = await res.json().catch(()=>({})); throw new ApiError(res.status, e.message||'Report generation failed'); }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href=url; a.download=`onemed-${type}.${format==='fhir'?'fhir.json':format}`; document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url); return;
  }
  await wait(300);
  const summary = type==='clinical-summary'?await clinicalSummary(opts.patientId||''):null;
  const body = summary?.text || `OneMed ${type} report. Generated ${new Date().toLocaleString()}. Patient ${opts.patientId||'-'}.`;
  const blob = new Blob([summary?.text?body:`%PDF-1.4\ndemo report\n${body}`],{type:format==='pdf'?'application/pdf':'text/plain'});
  const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href=url; a.download=`onemed-${type}.${format}`; a.click(); URL.revokeObjectURL(url);
}
export function routeForRole(role: Role) { return roleHome(role); }

export interface AuthenticatorStatus {
  mode: 'legacy' | 'optional' | 'disabled';
  revision: string | null;
  enrolled: boolean;
  canEnroll: boolean;
  passkeyEnabled: boolean;
  recommendPin: boolean;
}
export function authenticatorSettings<T>(suffix = '', body?: unknown, signal?: AbortSignal): Promise<T> {
  const token = getSession()?.token;
  if (!token) return Promise.reject(new ApiError(401, 'Please sign in again.'));
  return http<T>('/auth/authenticator' + suffix, {
    cache: 'no-store', signal, method: body === undefined ? 'GET' : 'POST',
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }, token);
}
