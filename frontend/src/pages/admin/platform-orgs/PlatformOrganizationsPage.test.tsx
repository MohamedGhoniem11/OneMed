import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang } from '../../../i18n';
import { PlatformOrganizationsPage } from './PlatformOrganizationsPage';
import { availableTransitions, profileDraft, updatedProfile } from './model';
import type { Organization } from './api';

const mock = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('../../../api/admin', () => ({ adminApi: mock.send }));

const base: Organization = {
  id: 'fixture-pharmacy', affiliationId: 'fixture-pharmacy', type: 'pharmacy', status: 'pending',
  profile: { name: 'Fixture Pharmacy', city: 'Fixture City', address: 'Fixture Address' },
  permissionFlags: { manageStaff: false }, limits: { maxStaff: 8 },
  createdAt: '2026-11-01T00:00:00.000Z', updatedAt: null, effectsPending: false,
};
const apiPath = '/admin/organizations';

describe('platform organization UI', () => {
  let host: HTMLElement;
  let root: Root;
  let organization: Organization;
  let failNonPending: boolean;

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    await act(async () => setLang('en'));
    organization = { ...base };
    failNonPending = false;
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    mock.send.mockReset();
    mock.send.mockImplementation(async (path: string, options: { method?: string; body?: Record<string, unknown> }) => {
      if (path.startsWith(apiPath + '?')) {
        const pending = new URLSearchParams(path.split('?')[1]).get('status') === 'pending';
        if (!pending && failNonPending) throw new Error('fixture failed directory only');
        return { organizations: !pending || organization.status === 'pending' ? [organization] : [], nextCursor: null };
      }
      if (path === apiPath + '/search') return { organizations: [organization], nextCursor: null };
      if (path.endsWith('/status')) {
        organization = { ...organization, status: options.body?.status as Organization['status'] };
        return { organization };
      }
      if (path.endsWith('/permissions')) {
        organization = { ...organization, permissionFlags: { ...organization.permissionFlags, ...options.body?.flags as object },
          limits: { ...organization.limits, ...options.body?.limits as object } };
        return { organization };
      }
      if (path === '/admin/accounts/search') return {
        users: [
          { id: 'eligible', role: 'pharmacy', status: 'active', name: 'Available Account', email: 'available@example.com' },
          { id: 'affiliated', role: 'pharmacy', status: 'active', institutionId: 'fixture-other', name: 'Affiliated Account' },
          { id: 'wrong-role', role: 'patient', status: 'active', name: 'Wrong Role' },
        ], nextCursor: null,
      };
      if (path === apiPath && options.method === 'POST') return { organization: base };
      throw new Error('unexpected mocked route');
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  async function show() {
    await act(async () => root.render(
      <MemoryRouter initialEntries={['/app/admin/organizations?type=pharmacy']}>
        <PlatformOrganizationsPage />
      </MemoryRouter>,
    ));
  }
  function button(label: string, within: ParentNode = host) {
    const node = [...within.querySelectorAll<HTMLButtonElement>('button')].find(element =>
      (element.getAttribute('aria-label') ?? element.textContent?.trim()) === label);
    if (!node) throw new Error('Button not found: ' + label);
    return node;
  }
  const press = (label: string, within?: ParentNode) => act(async () => button(label, within).click());
  const dialog = () => host.querySelector<HTMLElement>('[role=dialog]')!;
  const field = <T extends HTMLInputElement | HTMLSelectElement>(name: string) => {
    const label = [...dialog().querySelectorAll('label')].find(item => item.textContent === name);
    return label ? document.getElementById(label.htmlFor) as T : null;
  };
  async function enter(name: string, value: string) {
    const input = field<HTMLInputElement>(name)!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => { setter.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); });
  }

  it('keeps pending approvals usable when the directory widget fails and confirms approval before submitting', async () => {
    failNonPending = true;
    await show();
    expect(host.querySelector('[aria-labelledby=orgs-directory] [role=alert]')?.textContent).toContain('Could not load');
    await press('Pending approvals');
    expect(host.querySelector('[aria-labelledby=orgs-directory]')).toBeNull();
    expect(host.querySelectorAll('.orgs-record')).toHaveLength(1);
    await press('Approve Fixture Pharmacy');
    expect(dialog().textContent).toContain('Optional permissions will not be enabled automatically');
    expect(mock.send.mock.calls.some(([path]) => path.endsWith('/status'))).toBe(false);
    await press('Approve', dialog());
    expect(mock.send).toHaveBeenCalledWith(apiPath + '/pharmacy/fixture-pharmacy/status', {
      method: 'PATCH', body: { expectedStatus: 'pending', status: 'active' },
    });
    expect(host.querySelector('[aria-labelledby=orgs-pending]')?.textContent).toContain('No organizations are waiting');
    await press('Organization directory');
    expect(host.querySelector('[aria-labelledby=orgs-directory] [role=alert]')).not.toBeNull();
  });

  it('searches in a private POST body and clears the term on request', async () => {
    await show();
    const input = host.querySelector<HTMLInputElement>('input[type=search]')!;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      set.call(input, '  المعمل  ');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(mock.send).toHaveBeenCalledWith(apiPath + '/search', expect.objectContaining({
      method: 'POST', body: { type: 'pharmacy', status: undefined, q: 'المعمل', startAfter: undefined, limit: 20 },
    }));
    await press('Clear search');
    expect(input.value).toBe('');
    expect(mock.send).toHaveBeenLastCalledWith(apiPath + '?type=pharmacy&limit=20', expect.anything());
  });

  it('edits only allowed changed pharmacy permissions and deliberately clears the configured limit', async () => {
    organization = { ...organization, status: 'active' };
    await show();
    await press('Permissions for Fixture Pharmacy');
    expect(dialog().textContent).toContain('recorded in the audit log');
    expect(field('Invite doctors')).toBeNull();
    const staffToggle = field<HTMLInputElement>('Manage staff')!;
    expect(staffToggle.labels![0].classList.contains('orgs-permission-toggle')).toBe(true);
    expect(document.getElementById(staffToggle.getAttribute('aria-describedby')!)?.textContent).toContain('in their own organization');
    await act(async () => staffToggle.labels![0].click());
    expect(staffToggle.checked).toBe(true);
    await enter('Maximum staff', '');
    await press('Save permissions', dialog());
    expect(mock.send).toHaveBeenCalledWith(apiPath + '/pharmacy/fixture-pharmacy/permissions', {
      method: 'PATCH', body: { flags: { manageStaff: true }, limits: { maxStaff: null } },
    });
  });

  it('chooses a compatible unaffiliated first admin using a private search body, not URL parameters', async () => {
    await show();
    await press('Create organization');
    expect(dialog().textContent).toContain('Available Account');
    expect(dialog().textContent).not.toContain('Affiliated Account');
    expect(dialog().textContent).not.toContain('Wrong Role');
    await enter('Find an account by name or email', 'available@example.com');
    await press('Find accounts', dialog());
    expect(mock.send).toHaveBeenCalledWith('/admin/accounts/search', expect.objectContaining({
      method: 'POST', body: { role: 'pharmacy', status: 'active', limit: 25, q: 'available@example.com', startAfter: undefined },
    }));
    await enter('Organization name', 'Fixture New Pharmacy');
    await enter('City', 'Fixture City');
    await enter('Business address', 'Fixture address');
    const select = field<HTMLSelectElement>('Choose an eligible account')!;
    await act(async () => { select.value = 'eligible'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    await act(async () => dialog().querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(mock.send).toHaveBeenCalledWith(apiPath, {
      method: 'POST', body: {
        type: 'pharmacy', firstAdminUserId: 'eligible',
        profile: { name: 'Fixture New Pharmacy', city: 'Fixture City', address: 'Fixture address' },
      },
    });
    expect(mock.send.mock.calls.every(([path]) => !path.includes('available@example.com'))).toBe(true);
  });

  it('clears an outdated pharmacy map pin only when both coordinates are removed', async () => {
    organization = { ...base, status: 'active', profile: { ...base.profile, location: { lat: 30, lng: 31 } } };
    const path = apiPath + '/pharmacy/' + base.id;
    const previous = mock.send.getMockImplementation()!;
    mock.send.mockImplementation(async (url, options) => {
      if (url === path && options?.method === 'PATCH') {
        organization = { ...organization, profile: { ...organization.profile, location: null } };
        return { organization };
      }
      return previous(url, options);
    });
    await show();
    await press('Edit Fixture Pharmacy');
    await enter('Business latitude', '');
    await press('Save profile', dialog());
    expect(dialog().querySelector('[role=alert]')?.textContent).toContain('together');
    expect(mock.send.mock.calls.some(([url, opt]) => url === path && opt?.method === 'PATCH')).toBe(false);
    await enter('Business longitude', '');
    await press('Save profile', dialog());
    expect(mock.send).toHaveBeenCalledWith(path, { method: 'PATCH', body: { location: null } });
  });

  it('shows suspension consequences and allows cancelling without a request', async () => {
    organization = { ...organization, status: 'active' };
    await show();
    await press('Suspend Fixture Pharmacy');
    expect(dialog().textContent).toContain('Staff access and current sessions stop');
    expect(dialog().textContent).toContain('can change pharmacy before handover');
    await press('Cancel', dialog());
    expect(host.querySelector('[role=dialog]')).toBeNull();
    expect(mock.send.mock.calls.some(([path]) => path.endsWith('/status'))).toBe(false);
  });
});

describe('organization form logic', () => {
  it('uses only a current-state retry if effects are still pending', () => {
    expect(availableTransitions({ ...base, status: 'suspended', effectsPending: true })).toEqual(['retryEffects']);
    expect(availableTransitions({ ...base, status: 'removed_soft' })).toEqual([]);
  });

  it('preserves zero coordinates and refuses sending a partial pair', () => {
    const draft = { ...profileDraft(base), lat: '0', lng: '17' };
    expect(updatedProfile('pharmacy', draft, base)).toEqual({ value: { location: { lat: 0, lng: 17 } } });
    expect(updatedProfile('pharmacy', { ...draft, lng: '' }, base)).toEqual({ error: 'coordinates' });
  });
});
