import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang } from '../../../i18n';
import type { Account } from './api';
import { PlatformAuditPage, PlatformIntegrationsPage, PlatformUsersPage } from './index';

const api = vi.hoisted(() => ({ adminApi: vi.fn(), downloadAdminAudit: vi.fn() }));
vi.mock('../../../api/admin', () => api);
vi.mock('../../../auth/AuthContext', () => ({ useAuth: () => ({
  session: { user: { uid: 'viewer-admin', role: 'admin' } },
}) }));

const patient: Account = {
  id: 'synthetic-account', name: 'Name Fixture مريم', email: 'fixture-patient@example.com',
  role: 'patient', status: 'active', institutionId: null, organizationAdmin: false,
  createdAt: null, lastLoginAt: '2026-12-20T10:00:00Z',
};
const self: Account = { ...patient, id: 'viewer-admin', name: 'Viewer admin', role: 'admin' };
const target: Account = { ...patient, id: 'other-admin', name: 'Other admin', role: 'admin' };
const receiptToken = 'f'.repeat(43);

describe('Plan 09 platform operations', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(async () => {
    vi.resetAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    await act(async () => { setLang('en'); });
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    await act(async () => { setLang('en'); });
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const render = async (node: React.ReactNode) => {
    await act(async () => root.render(node));
  };
  function button(name: string, parent: ParentNode = host) {
    const match = [...parent.querySelectorAll('button')].find(button => button.textContent?.trim() === name);
    expect(match, name).toBeDefined();
    return match!;
  }
  async function click(name: string, parent?: ParentNode) { await act(async () => button(name, parent).click()); }
  const field = <T extends HTMLInputElement | HTMLSelectElement>(name: string) => {
    const label = [...host.querySelectorAll('label')].find(el => el.textContent === name);
    expect(label, name).toBeDefined();
    return document.getElementById(label!.htmlFor) as T;
  };
  async function enter(input: HTMLInputElement | HTMLSelectElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!;
    await act(async () => {
      setter.call(input, value);
      input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
    });
  }
  function row(name: string) {
    const match = [...host.querySelectorAll('[data-testid="platform-user-row"]')].find(el => el.textContent?.includes(name));
    expect(match, name).toBeDefined();
    return match!;
  }

  it('sends mixed-language account search and continuation only in the POST body and keeps identifiers out of the display', async () => {
    api.adminApi.mockImplementation(async (_path, options) => ({
      users: [patient], nextCursor: options.body.startAfter ? null : 'opaque-private-cursor',
    }));
    await render(<PlatformUsersPage/>);
    await enter(field<HTMLInputElement>('Search accounts'), 'مريم');
    await click('Search');
    await click('Next');
    expect(api.adminApi.mock.calls).toEqual([
      ['/admin/accounts/search', expect.objectContaining({ method: 'POST', body: { limit: 20 } })],
      ['/admin/accounts/search', expect.objectContaining({ method: 'POST', body: { q: 'مريم', limit: 20 } })],
      ['/admin/accounts/search', expect.objectContaining({ method: 'POST', body: { q: 'مريم', startAfter: 'opaque-private-cursor', limit: 20 } })],
    ]);
    expect(row(patient.name).textContent).not.toContain(patient.id);
    expect(row(patient.name).querySelector('h2')?.getAttribute('dir')).toBe('auto');
  });

  it('blocks the current account, and another administrator when an independent active peer check has not confirmed two admins', async () => {
    api.adminApi.mockImplementation(async (_path, options) => ({
      users: options.body.role === 'admin' ? [self] : [self, target], nextCursor: null,
    }));
    await render(<PlatformUsersPage/>);
    await click('View account', row(self.name));
    expect(button('Deactivate account').disabled).toBe(true);
    expect(host.querySelector('dialog')?.textContent).toContain('You cannot change your own role or status');
    await click('Close', host.querySelector('dialog')!);
    await click('View account', row(target.name));
    expect(button('Deactivate account').disabled).toBe(true);
    expect(host.querySelector('dialog')?.textContent).toContain('another active system administrator is confirmed');
    expect(api.adminApi.mock.lastCall).toEqual(['/admin/accounts/search', expect.objectContaining({
      method: 'POST', body: { role: 'admin', status: 'active', limit: 2 },
    })]);
  });

  it('requires explicit confirmation for a manual reset, keeps the receipt ephemeral, and uses only the body account identifier', async () => {
    api.adminApi.mockImplementation(async path => path === '/admin/accounts/password-reset'
      ? { acceptPath: '/reset-password#token=' + receiptToken, expiresAt: '2099-01-01T12:00:00Z', delivery: 'manual' }
      : { users: [patient], nextCursor: null });
    await render(<PlatformUsersPage/>);
    await click('View account', row(patient.name));
    await click('Create password reset link');
    expect(host.querySelector('dialog')?.textContent).toContain('No email is sent');
    expect(api.adminApi.mock.calls.filter(([path]) => path === '/admin/accounts/password-reset')).toHaveLength(0);
    expect(button('Create password reset link').disabled).toBe(true);
    await enter(field<HTMLSelectElement>('Reason for recovery'),'owner_request');
    await enter(field<HTMLInputElement>('Your administrator password'),'Synthetic-Operator-Proof');
    await click('Create password reset link');
    expect(api.adminApi.mock.lastCall).toEqual(['/admin/accounts/password-reset', expect.objectContaining({
      method: 'POST', body: { accountId: patient.id, reason:'owner_request', currentPassword:'Synthetic-Operator-Proof' },
    })]);
    const input = host.querySelector<HTMLInputElement>('dialog input[readonly]');
    expect(input?.value).toBe(window.location.origin + '/reset-password#token=' + receiptToken);
    expect(location.href).not.toContain(receiptToken);
    expect(host.innerHTML).not.toContain('Synthetic-Operator-Proof');
    expect(JSON.stringify(localStorage)).not.toContain(receiptToken);
    expect(JSON.stringify(sessionStorage)).not.toContain(receiptToken);
    await click('Done');
    expect(host.querySelector('dialog')).toBeNull();
  });

  it('allows a different active system admin to recover their PIN, but never shows recovery actions on self', async () => {
    api.adminApi.mockImplementation(async path => path.endsWith('/pin-reset')
      ? { acceptPath:'/reset-pin#token=' + receiptToken, expiresAt:'2099-01-01T12:00:00Z', delivery:'manual' }
      : {users:[self,target],nextCursor:null});
    await render(<PlatformUsersPage/>);
    await click('View account',row(self.name));
    expect(host.querySelector('dialog')?.textContent).not.toContain('Create PIN reset link');
    await click('Close',host.querySelector('dialog')!);
    await click('View account',row(target.name));
    await click('Create PIN reset link');
    await enter(field<HTMLSelectElement>('Reason for recovery'),'forgotten');
    await enter(field<HTMLInputElement>('Your administrator password'),'Synthetic-Operator-Proof');
    await click('Create PIN reset link');
    expect(api.adminApi.mock.lastCall).toEqual(['/admin/accounts/pin-reset',expect.objectContaining({
      method:'POST',body:{accountId:target.id,reason:'forgotten',currentPassword:'Synthetic-Operator-Proof'},
    })]);
    expect(host.querySelector('dialog')?.textContent).toContain('PIN reset link ready');
    expect(host.querySelector<HTMLInputElement>('dialog input[readonly]')?.value)
      .toBe(window.location.origin + '/reset-pin#token=' + receiptToken);
    await act(async () => {window.dispatchEvent(new Event('pagehide'));});
    expect(host.querySelector('dialog')).toBeNull();
  });

  it('never presents an unsafe or mismatched recovery receipt', async () => {
    api.adminApi.mockImplementation(async path => path.endsWith('/pin-reset')
      ? { acceptPath:'/reset-password#token=' + receiptToken, expiresAt:'2099-01-01T12:00:00Z', delivery:'manual' }
      : {users:[patient],nextCursor:null});
    await render(<PlatformUsersPage/>);
    await click('View account',row(patient.name)); await click('Create PIN reset link');
    await enter(field<HTMLSelectElement>('Reason for recovery'),'forgotten');
    await enter(field<HTMLInputElement>('Your administrator password'),'Synthetic-Operator-Proof');
    await click('Create PIN reset link');
    expect(host.querySelector('[role=alert]')?.textContent).toContain('not confirmed');
    expect(host.querySelector('dialog input[readonly]')).toBeNull();
    expect(host.innerHTML).not.toContain(receiptToken);
    expect(field<HTMLInputElement>('Your administrator password').value).toBe('');
  });

  it('does not export the whole audit from security view and downloads only a selected category using the vetted server Blob', async () => {
    api.adminApi.mockResolvedValue({ events: [], nextCursor: null });
    const clickDownload = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const makeURL = vi.fn(() => 'blob:fixture-only');
    const cleanup = vi.fn();
    class SyntheticURL extends URL {
      static createObjectURL = makeURL;
      static revokeObjectURL = cleanup;
    }
    vi.stubGlobal('URL', SyntheticURL);
    api.downloadAdminAudit.mockResolvedValue({ blob: new Blob(['sequence,at'], { type: 'text/csv' }), nextCursor: 'csv-cursor' });
    await render(<PlatformAuditPage/>);
    await click('Security events');
    expect(button('Download CSV').disabled).toBe(true);
    expect(api.adminApi.mock.lastCall?.[0]).toMatch(/^\/admin\/audit\/security\?/);
    await enter(field<HTMLSelectElement>('Event category'), 'restricted');
    await click('Apply filters');
    await click('Download CSV');
    expect(api.downloadAdminAudit.mock.lastCall?.[0]).toBe('/admin/audit/export?limit=500&category=restricted');
    expect(makeURL).toHaveBeenCalledTimes(1);
    expect(clickDownload).toHaveBeenCalledTimes(1);
    expect(button('Download next CSV')).toBeDefined();
  });

  it('keeps provider-looking status unverified in a configuration-only response', async () => {
    api.adminApi.mockImplementation(async path => path.endsWith('/device-push') ? { allowed: false, revision: 0 } : ({
      generatedAt: '2026-12-20T12:00:00Z', mode: 'configuration-only', verified: false,
      services: [
        { name: 'Cloud Functions', state: 'Missing', verified: false },
        { name: 'Gemini generation', state: 'Working', verified: false },
        { name: 'Firestore', state: 'Declared', verified: false },
      ],
    }));
    await render(<PlatformIntegrationsPage/>);
    expect(host.textContent).toContain('Configuration only');
    expect(host.textContent).toContain('Missing configuration');
    expect(host.textContent).toContain('Not checked');
    expect(host.textContent).not.toContain('Working');
    expect(host.textContent).toContain('Settings supplied · not tested');
    expect(api.adminApi.mock.calls.map(([path]) => path).sort()).toEqual(['/admin/integration-health', '/admin/integration-permissions/device-push']);
  });

  it('separates the provider checklist from an explicit, revision-checked app change; cancel does not write', async () => {
    const path = '/admin/integration-permissions/device-push';
    let permission = { allowed: false, revision: 0 };
    api.adminApi.mockImplementation(async (p, options) => {
      if (p !== path) return { services: [] };
      if (options.method === 'PATCH') permission = { allowed: options.body.allowed, revision: permission.revision + 1 };
      return permission;
    });
    await render(<PlatformIntegrationsPage/>);
    expect(host.querySelectorAll('details')).toHaveLength(7);
    expect(host.querySelector('a[href="https://console.cloud.google.com/iam-admin/iam"]')?.getAttribute('rel')).toContain('noreferrer');
    expect(host.querySelectorAll('input, textarea, select')).toHaveLength(0);
    await click('Allow device notifications');
    expect(host.querySelector('dialog')?.textContent).toContain('does not enroll anyone');
    await click('Cancel');
    expect(api.adminApi.mock.calls.some(([, options]) => options.method === 'PATCH')).toBe(false);
    await click('Allow device notifications');
    await click('Confirm change', host.querySelector('dialog')!);
    expect(api.adminApi.mock.calls).toContainEqual([path, expect.objectContaining({
      method: 'PATCH', body: { allowed: true, expectedRevision: 0 },
    })]);
    expect(host.textContent).toContain('Allowed in OneMed');
    await act(async () => { setLang('ar'); });
    expect(host.textContent).toContain('قائمة إعداد صلاحيات المزوّد');
    expect(host.textContent).toContain('مسموح داخل ون ميد');
    await click('حظر إشعارات الأجهزة');
    await click('تأكيد التغيير', host.querySelector('dialog')!);
    expect(host.textContent).toContain('محظور داخل ون ميد');
    expect(api.adminApi.mock.calls).toContainEqual([path, expect.objectContaining({
      method: 'PATCH', body: { allowed: false, expectedRevision: 1 },
    })]);
  });

  it('never reports a failed or stale save as a permission grant and refreshes server state', async () => {
    let reads = 0;
    api.adminApi.mockImplementation(async (path, options) => {
      if (!path.endsWith('/device-push')) return { services: [] };
      if (options.method === 'PATCH') throw Error('synthetic conflict');
      reads++;
      return { allowed: false, revision: 2 };
    });
    await render(<PlatformIntegrationsPage/>);
    await click('Allow device notifications');
    await click('Confirm change', host.querySelector('dialog')!);
    expect(reads).toBe(2);
    expect(host.textContent).toContain('Change not confirmed');
    expect(host.textContent).toContain('Blocked in OneMed');
    expect(host.textContent).not.toContain('OneMed permission saved');
  });
});
