import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang } from '../../../i18n';
import { HospitalDoctorsPage, HospitalPatientsPage } from './index';
import type { CareDoctor } from './care-api';

const requests = vi.hoisted(() => ({adminApi: vi.fn()}));
vi.mock('../../../api/admin', () => requests);

const first: CareDoctor = {
  id: 'synthetic-clinician-a', name: 'Training Doctor A', email: 'doctor-a@example.com',
  specialty: 'Family Medicine', departmentId: 'synthetic-dept', licenseNumber: 'TEST-LICENSE-A',
  verified: true, status: 'active', patientCount: null, lastActiveAt: '2026-06-28T12:00:00Z',
};
const replacement: CareDoctor = {
  ...first, id: 'synthetic-clinician-b', name: 'Training Doctor B', licenseNumber: 'TEST-LICENSE-B',
};
const applicant: CareDoctor = {
  ...first, id: 'synthetic-clinician-c', name: 'Unverified Training Doctor', verified: false,
};
const roster = {
  rosterId: 'a1_' + 'b'.repeat(64), name: 'ليلى Training', ageBand: '30-44',
  doctor: {id: first.id, name: first.name, private: 'Unexpected profile field'},
  lastVisitAt: '2026-06-27', status: 'enrolled',
  records: ['Unexpected clinical record'], patientId: 'Unexpected patient identifier',
};
const options = [first, replacement, applicant];

describe('hospital-only administrative care screens', () => {
  let root: Root;
  let host: HTMLDivElement;
  let failDepartments: boolean;
  const token = 'c'.repeat(43);
  const receipt = {
    inviteId: 'synthetic-invite-id', acceptPath: '/accept-invite#token=' + token, expiresAt: '2026-08-01T08:00:00Z', delivery: 'manual',
  };

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.resetAllMocks();
    await act(async () => setLang('en'));
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    failDepartments = false;
    requests.adminApi.mockImplementation(async (path: string, request?: {body?: {cursor?: string}}) => {
      if (path === '/hospital-admin/profile') return {permissionFlags: {inviteDoctors: true}};
      if (path.startsWith('/hospital-admin/departments?')) {
        if (failDepartments) throw new Error('Synthetic department read failure');
        return {departments: [{id: 'synthetic-dept', name: 'Family Care', nameAr: 'طب الأسرة'}], nextCursor: null};
      }
      if (path === '/hospital-admin/doctors/search') return {doctors: options, nextCursor: null};
      if (path === '/hospital-admin/doctors/invites') return receipt;
      if (path === '/hospital-admin/doctors/' + first.id + '/deactivate') return {status: 'inactive'};
      if (path === '/hospital-admin/patients/search') return request?.body?.cursor
        ? {patients: [], nextCursor: null} : {patients: [roster], nextCursor: 'opaque-page'};
      if (path === '/hospital-admin/patients/assignment') return {assigned: true};
      throw new Error('Unexpected synthetic request');
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  async function click(label: string, parent: ParentNode = host) {
    const button = [...parent.querySelectorAll('button')].find(node => node.textContent?.trim() === label || node.getAttribute('aria-label') === label);
    expect(button, label).toBeDefined();
    expect(button?.disabled, label).toBe(false);
    await act(async () => button!.click());
  }

  function field(label: string, parent: ParentNode = host): HTMLInputElement | HTMLSelectElement {
    const matching = [...parent.querySelectorAll('label')].find(node => node.textContent?.trim() === label);
    const control = matching?.control;
    if (!(control instanceof HTMLInputElement) && !(control instanceof HTMLSelectElement)) throw new Error('No field: ' + label);
    return control;
  }

  async function write(label: string, value: string, parent: ParentNode = host) {
    const input = field(label, parent);
    const proto = input instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLSelectElement.prototype;
    await act(async () => {
      Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event(input instanceof HTMLInputElement ? 'input' : 'change', {bubbles: true}));
    });
  }

  it('shows its doctor list despite an independent department failure and supports retry', async () => {
    failDepartments = true;
    await act(async () => root.render(<HospitalDoctorsPage/>));
    expect(host.textContent).toContain('Departments could not be loaded');
    expect(host.textContent).toContain(first.name);
    expect(host.textContent).toContain('Not shown');
    expect(host.textContent).not.toContain(first.email);
    failDepartments = false;
    await click('Try again');
    expect(host.textContent).toContain('Family Care');
  });

  it('requires explicit doctor deactivation disposition and offers only verified same-hospital replacements', async () => {
    await act(async () => root.render(<HospitalDoctorsPage/>));
    await click('View details: ' + first.name);
    await click('Deactivate', host.querySelector('[role=dialog]')!);
    const dialog = host.querySelector('[role=dialog]')!;
    expect(dialog.textContent).toContain('Existing records and audit history are kept');
    const confirm = [...dialog.querySelectorAll('button')].find(node => node.textContent === 'Confirm deactivation');
    expect(confirm?.disabled).toBe(true);
    expect(confirm?.closest('.modal-foot')).not.toBeNull();
    expect(confirm?.form).toBe(dialog.querySelector('form'));
    const radio = [...dialog.querySelectorAll('label')].find(node => node.textContent === 'Reassign to another doctor')?.querySelector('input');
    await act(async () => radio!.click());
    const select = field('Replacement doctor', dialog) as HTMLSelectElement;
    expect([...select.options].map(row => row.value)).toEqual(['', replacement.id]);
    expect(requests.adminApi.mock.calls.some(([path]) => path.endsWith('/deactivate'))).toBe(false);
    await write('Replacement doctor', replacement.id, dialog);
    await click('Confirm deactivation', dialog);
    expect(requests.adminApi).toHaveBeenCalledWith('/hospital-admin/doctors/' + first.id + '/deactivate',
      expect.objectContaining({method: 'POST', body: {resolvePatients: 'reassign', doctorId: replacement.id}}));
  });

  it('issues a manual invitation only after a valid form and keeps the receipt out of the address and storage', async () => {
    await act(async () => root.render(<HospitalDoctorsPage/>));
    const startingUrl = window.location.href;
    await click('Add doctor');
    const dialog = host.querySelector('dialog')!;
    expect(requests.adminApi.mock.calls.some(([path]) => path.endsWith('/invites'))).toBe(false);
    await write('Full name', 'New Training Doctor', dialog);
    await write('Email address', 'new-doctor@example.com', dialog);
    await write('Specialty', 'General Practice', dialog);
    await write('License number', 'TEST-NEW-LICENSE', dialog);
    await click('Create invitation', dialog);
    expect(requests.adminApi).toHaveBeenCalledWith('/hospital-admin/doctors/invites',
      expect.objectContaining({method:'POST', body:{
        name:'New Training Doctor', email:'new-doctor@example.com', specialty:'General Practice', licenseNumber:'TEST-NEW-LICENSE',
      }}));
    expect(host.querySelector('dialog')?.textContent).toContain('Invitation ready');
    expect(window.location.href).toBe(startingUrl);
    expect(JSON.stringify({...localStorage, ...sessionStorage})).not.toContain(token);
    await click('Done', host.querySelector('dialog')!);
    expect(host.querySelector('dialog')).toBeNull();
  });

  it('keeps patient search/paging and assignment within JSON, displaying only privacy-limited fields', async () => {
    await act(async () => root.render(<HospitalPatientsPage/>));
    const startingUrl = window.location.href;
    expect(host.textContent).toContain('Rows loaded: Not shown');
    expect(host.textContent).not.toContain('Unexpected');
    const before = requests.adminApi.mock.calls.length;
    await write('Search patients', 'ليلى Training');
    expect(requests.adminApi.mock.calls.length).toBe(before);
    await click('Apply filters');
    await click('Load more');
    const calls = requests.adminApi.mock.calls.filter(([path]) => path.includes('/patients'));
    expect(calls.map(([path]) => path)).toEqual(Array(calls.length).fill('/hospital-admin/patients/search'));
    expect(calls[calls.length - 1][1]).toMatchObject({method: 'POST', body: {q: 'ليلى Training', cursor:'opaque-page'}});
    await click('View details: ' + roster.name);
    const dialog = host.querySelector('[role=dialog]')!;
    expect(dialog.textContent).toContain('30-44');
    expect(dialog.textContent).toContain('does not grant access to medical records');
    expect(dialog.textContent).not.toContain('Unexpected');
    await click('Change assignment', dialog);
    const save = [...dialog.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === 'Save assignment')!;
    expect(save.closest('.modal-foot')).not.toBeNull();
    expect(save.form?.querySelector('select')).not.toBeNull();
    await click('Cancel', dialog);
    expect(document.activeElement?.textContent).toBe('Change assignment');
    expect(requests.adminApi.mock.calls.some(([path]) => path.endsWith('/assignment'))).toBe(false);
    await click('Change assignment', dialog);
    await write('Replacement doctor', replacement.id, dialog);
    await click('Save assignment', dialog);
    expect(requests.adminApi).toHaveBeenCalledWith('/hospital-admin/patients/assignment',
      expect.objectContaining({method: 'PATCH', body: {rosterId: roster.rosterId, doctorId: replacement.id}}));
    expect(window.location.href).toBe(startingUrl);
  });

  it('renders Arabic labels and preserves bidirectional patient names', async () => {
    await act(async () => setLang('ar'));
    await act(async () => root.render(<HospitalPatientsPage/>));
    expect(host.querySelector('h1')?.textContent).toBe('سجل المرضى');
    expect([...host.querySelectorAll('bdi')].some(node => node.textContent === roster.name)).toBe(true);
  });
});
