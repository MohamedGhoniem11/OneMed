import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminRequest } from '../../../api/admin';
import { setLang } from '../../../i18n';
import { HospitalAuditPage, HospitalDepartmentsPage, HospitalProfilePage, HospitalStaffPage } from './index';
import type { HospitalProfile } from './api';

const api = vi.hoisted(() => vi.fn<(path: string, options?: AdminRequest) => Promise<unknown>>());
vi.mock('../../../api/admin', () => ({ adminApi: api }));
vi.mock('../../../auth/AuthContext', () => ({
  useAuth: () => ({ session: { user: { uid: 'fixture-viewer', role: 'hospital_admin' } } }),
}));

const profile: HospitalProfile = {
  name:'Training Hospital', nameAr:'مستشفى التدريب', city:'Cairo', address:'Training address',
  email:null, phone:null, website:null,
  permissionFlags:{ manageDepartments:true, manageStaff:true, inviteDoctors:false }, limits:{ maxStaff:10 },
};
const department = { id:'department-training', name:'Training Department', nameAr:null };
const staff = [
  { id:'fixture-viewer', name:'Current manager', email:'manager@example.com', status:'active', lastActiveAt:null },
  { id:'fixture-other', name:'Other manager', email:'other@example.com', status:'active', lastActiveAt:null },
];
const inviteSuffix = '/accept-invite#token=' + 'G'.repeat(43);

describe('Hospital operations pages', () => {
  let host: HTMLElement;
  let root: Root;
  const defaultRead = (path: string) => {
    if (path.includes('/profile')) return profile;
    if (path.includes('/departments')) return { departments:[department], nextCursor:null };
    if (path.includes('/staff')) return { staff, pendingInvites:[], nextCursor:null };
    if (path.includes('/audit')) return { events:[], nextCursor:null };
    throw new Error('Unexpected fixture path');
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('main');
    document.body.append(host);
    root = createRoot(host);
    api.mockImplementation(async path => defaultRead(path));
    await act(async () => setLang('en'));
  });
  afterEach(async () => {
    await act(async () => { root.unmount(); setLang('en'); });
    host.remove();
    vi.unstubAllGlobals();
  });

  const render = (element: ReactNode) => act(async () => root.render(element));
  const activeDialog = () => host.querySelector<HTMLElement>('dialog[open], [role="dialog"]')!;
  const btn = (label: string, scope: ParentNode = host) =>
    [...scope.querySelectorAll<HTMLButtonElement>('button')].find(element => element.textContent?.trim() === label);
  async function click(label: string, scope?: ParentNode) {
    const target = btn(label, scope);
    expect(target, label).toBeDefined();
    await act(async () => target!.click());
  }
  async function field(label: string, value: string, scope: ParentNode = host) {
    const target = [...scope.querySelectorAll('label')].find(element => element.textContent?.trim() === label);
    expect(target, label).toBeDefined();
    const input = document.getElementById(target!.htmlFor)!;
    const select = input instanceof HTMLSelectElement;
    const set = Object.getOwnPropertyDescriptor(select ? HTMLSelectElement.prototype : HTMLInputElement.prototype, 'value')!.set!;
    set.call(input, value);
    await act(async () => input.dispatchEvent(new Event(select ? 'change' : 'input', { bubbles:true })));
  }

  it('continues to show the department list if the independent permission read fails', async () => {
    let failed = false;
    api.mockImplementation(async path => {
      if (path.includes('/profile') && !failed) { failed = true; throw new Error('fixture unavailable'); }
      return defaultRead(path);
    });
    await render(<HospitalDepartmentsPage/>);
    expect(host.textContent).toContain('Training Department');
    expect(host.textContent).toContain('Could not verify hospital permissions.');
    expect(btn('Add department')).toBeUndefined();
    await click('Try again');
    expect(btn('Add department')).toBeDefined();
  });

  it('creates and edits departments with scoped routes and only ordinary name fields', async () => {
    api.mockImplementation(async (path, options) => options?.method ? department : defaultRead(path));
    await render(<HospitalDepartmentsPage/>);
    await click('Add department');
    await field('Department name', ' New training room ', activeDialog());
    await field('Arabic name (optional)', 'قسم تدريبي', activeDialog());
    await click('Create department', activeDialog());
    expect(api).toHaveBeenCalledWith('/hospital-admin/departments', {
      method:'POST', body:{ name:'New training room', nameAr:'قسم تدريبي' },
    });

    await click('Edit');
    await field('Department name', 'Renamed training room', activeDialog());
    await click('Save changes', activeDialog());
    expect(api).toHaveBeenCalledWith('/hospital-admin/departments/department-training', {
      method:'PATCH', body:{ name:'Renamed training room', nameAr:'' },
    });
  });

  it('requires confirmation before removal and retains a department refused as nonempty', async () => {
    api.mockImplementation(async (path, options) => {
      if (options?.method === 'DELETE') throw { status:409 };
      return defaultRead(path);
    });
    await render(<HospitalDepartmentsPage/>);
    await click('Remove');
    expect(activeDialog().textContent).toContain('no doctors or pending invitations');
    expect(api.mock.calls.some(([, options]) => options?.method === 'DELETE')).toBe(false);
    await click('Remove', activeDialog());
    expect(api).toHaveBeenCalledWith('/hospital-admin/departments/department-training', { method:'DELETE' });
    expect(host.textContent).toContain('Training Department');
    expect(host.textContent).toContain('This conflicts with an existing department');
  });

  it('shows a manual invitation only from the successful receipt and keeps self deactivation unavailable', async () => {
    api.mockImplementation(async (path, options) => options?.method === 'POST'
      ? (path.endsWith('/invites') ? { acceptPath:inviteSuffix, expiresAt:new Date(Date.now() + 3600_000).toISOString() }
        : { status:'inactive', sessionsRevoked:2 })
      : defaultRead(path));
    await render(<HospitalStaffPage/>);
    const rows = [...host.querySelectorAll('li')];
    const own = rows.find(row => row.textContent?.includes('Current manager'))!;
    expect(own.textContent).toContain('Your account');
    expect(btn('Deactivate access', own)).toBeUndefined();
    await click('Invite hospital administrator');
    await field('Name', 'Training staff', activeDialog());
    await field('Email', 'TRAINING@example.com', activeDialog());
    await click('Invite hospital administrator', activeDialog());
    expect(api).toHaveBeenCalledWith('/hospital-admin/staff/invites', {
      method:'POST', body:{ name:'Training staff', email:'training@example.com' },
    });
    expect(activeDialog().querySelector<HTMLInputElement>('input[readonly]')?.value.endsWith(inviteSuffix)).toBe(true);
    await click('Done', activeDialog());
    expect(host.querySelector('input[readonly]')).toBeNull();
    expect((JSON.stringify(localStorage) + JSON.stringify(sessionStorage)).includes(inviteSuffix)).toBe(false);
    await click('Deactivate access');
    expect(activeDialog().textContent).toContain('revokes their current sessions');
    expect(api.mock.calls.some(([path]) => path.endsWith('/deactivate'))).toBe(false);
    await click('Deactivate access', activeDialog());
    expect(api).toHaveBeenCalledWith('/hospital-admin/staff/fixture-other/deactivate', { method:'POST', body:{} });
  });

  it('confirms restoring only eligible hospital-offboarded staff; a central hold has no action', async () => {
    const returned = { ...staff[1], status: 'inactive', canReactivate: true };
    const held = { ...staff[1], id: 'fixture-held', name: 'Held manager', status: 'inactive' };
    api.mockImplementation(async (path, options) => {
      if (path.endsWith('/reactivate')) { returned.status = 'active'; returned.canReactivate = false; return { status: 'active' }; }
      if (path.includes('/staff') && !options?.method) return { staff: [staff[0], held, returned], pendingInvites: [], nextCursor: null };
      return defaultRead(path);
    });
    await render(<HospitalStaffPage/>);
    expect(host.querySelectorAll('li button')).toHaveLength(1);
    await click('Reactivate access');
    expect(activeDialog().textContent).toContain('Previous sessions will not be restored');
    expect(api.mock.calls.some(([path]) => path.endsWith('/reactivate'))).toBe(false);
    await click('Reactivate access', activeDialog());
    expect(api).toHaveBeenCalledWith('/hospital-admin/staff/fixture-other/reactivate', { method: 'POST', body: {} });
    expect(host.textContent).toContain('Staff access reactivated.');
    expect(btn('Reactivate access')).toBeUndefined();
  });

  it('filters and pages only the own hospital redacted audit DTO', async () => {
    api.mockImplementation(async path => {
      if (!path.includes('action=hospital_department_created')) return defaultRead(path);
      return { events:[{ action:'hospital_department_created', actorRole:'hospital_admin', createdAt:'2026-12-20T10:00:00Z',
        status:null, patientId:'Not displayed fixture identity' }], nextCursor:path.includes('cursor=') ? null : 'opaque_page' };
    });
    await render(<HospitalAuditPage/>);
    await field('Audit action', 'hospital_department_created');
    expect(host.textContent).toContain('Department created');
    expect(host.textContent).not.toContain('Not displayed fixture identity');
    await click('Load more');
    const [path] = api.mock.calls[api.mock.calls.length - 1];
    const next = new URL(path,'https://fixture.example.com');
    expect(next.pathname).toBe('/hospital-admin/audit');
    expect([...next.searchParams.entries()]).toEqual([
      ['limit','20'],['action','hospital_department_created'],['cursor','opaque_page'],
    ]);
  });

  it('patches only changed ordinary profile fields and renders permissions as read-only', async () => {
    api.mockImplementation(async (_path, options) => options?.method === 'PATCH'
      ? { ...profile, website:'https://training.example.com', city:'Giza' } : profile);
    await render(<HospitalProfilePage/>);
    expect(host.textContent).toContain('Hospital permissions and limits');
    expect(host.querySelector('[role="switch"]')).toBeNull();
    await click('Edit profile');
    await field('Website', 'http://training.example.com', activeDialog());
    await click('Save profile', activeDialog());
    expect(activeDialog().textContent).toContain('HTTPS website');
    expect(api.mock.calls.some(([, options]) => options?.method === 'PATCH')).toBe(false);
    await field('Website', 'https://training.example.com', activeDialog());
    await field('City', 'Giza', activeDialog());
    await click('Save profile', activeDialog());
    expect(api).toHaveBeenCalledWith('/hospital-admin/profile', {
      method:'PATCH', body:{ city:'Giza', website:'https://training.example.com' },
    });
    expect(host.textContent).toContain('Profile saved.');
    expect(host.textContent).toContain('Giza');
  });
});
