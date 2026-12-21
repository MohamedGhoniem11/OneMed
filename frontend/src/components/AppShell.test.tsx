import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { DoctorPatients } from '../pages/doctor';
import { clearRosterSearch, discardUnrelatedRosterSearch, queueRosterSearch, takeRosterSearch } from './roster-search-intent';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from './AppShell';
import { ToastProvider } from './ui';
import type { Role, Session } from '../types';

const fakes = vi.hoisted(() => ({
  session: null as Session | null,
  myEmergencyLink: vi.fn<() => Promise<string | null>>(),
  listNotifications: vi.fn(async () => []),
  searchPatients: vi.fn(async () => [
    {id:'synthetic-a',name:'Synthetic Alpha',allergies:[]}, {id:'synthetic-b',name:'Synthetic Beta',allergies:[]},
  ]),
}));
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({ session: fakes.session, logout: async () => {} }),
}));
vi.mock('../api/client', () => ({
  API_MODE: 'api',
  SESSION_EXPIRED_EVENT:'fixture:session-expired',
  authenticatorSettings:async()=>({recommendPin:false}),
  searchPatients:fakes.searchPatients,
  list:async()=>[],
  listNotifications: fakes.listNotifications,
  myEmergencyLink: fakes.myEmergencyLink,
}));

function ActiveSearch() {
  const {pathname,search,state}=useLocation();
  return <><output data-testid="active-location-search">{search}</output>
    <output data-testid="active-location-path">{pathname}</output>
    <output data-testid="active-location-state">{JSON.stringify(state)}</output></>;
}

describe('private navigation in AppShell', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    fakes.session = null;
    clearRosterSearch();
    fakes.myEmergencyLink.mockReset();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    clearRosterSearch();
    host.remove();
    vi.unstubAllGlobals();
  });

  async function show(role: Role, uid: string, pathname = '/', roster=false) {
    fakes.session = {
      token: 'fixture',
      expiresAt: '2035-01-01T00:00:00Z',
      user: { uid, role, name: 'Test User', email: 'user@example.com', phone: '' },
    };
    await act(async () => {
      root.render(<MemoryRouter initialEntries={[pathname]}><ToastProvider><AppShell><ActiveSearch/>
        {roster?<Routes><Route path="/app/doctor/patients" element={<DoctorPatients/>}/><Route path="*" element={<p>Portal</p>}/></Routes>:<p>Portal</p>}
      </AppShell></ToastProvider></MemoryRouter>);
    });
  }

  const link = () => host.querySelector('a.emergency-btn')?.getAttribute('href');

  it('does not request a patient-only endpoint in any staff portal', async () => {
    for (const role of ['doctor', 'lab_staff', 'pharmacy', 'hospital_admin', 'admin'] as const) {
      await show(role, role);
      expect(link()).toBeUndefined();
    }
    expect(fakes.myEmergencyLink).not.toHaveBeenCalled();
  });

  it('keeps typed screen searches out of routes and record links for all inline-search roles', async () => {
    for (const role of ['admin', 'hospital_admin', 'patient', 'doctor'] as const) {
      await show(role, role);
      const field = host.querySelector<HTMLInputElement>('input[role="combobox"]')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, 'Synthetic Name');
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(field.value).toBe('Synthetic Name');
      expect(host.querySelector('[data-testid="active-location-search"]')?.textContent).toBe('');
      expect(host.querySelector('a[href*="q="]')).toBeNull();
    }
  });

  it('passes a doctor roster search in memory via either UI, including when already on the roster',async()=>{
    await show('doctor','doctor-owner','/app/doctor',true);
    const type=async(field:HTMLInputElement, query:string)=>{
      await act(async()=>{
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set?.call(field,query);
        field.dispatchEvent(new Event('input',{bubbles:true}));
      });
    };
    const checkPrivateRoute=()=>{
      expect(host.querySelector('[data-testid="active-location-path"]')?.textContent).toBe('/app/doctor/patients');
      expect(host.querySelector('[data-testid="active-location-search"]')?.textContent).toBe('');
      expect(host.querySelector('[data-testid="active-location-state"]')?.textContent).toBe('null');
      expect(host.querySelector('a[href*="Synthetic"]')).toBeNull();
    };
    const search=host.querySelector<HTMLInputElement>('input[role="combobox"]')!;
    await type(search,'Synthetic Alpha');
    expect(host.querySelector('[data-testid="active-location-search"]')?.textContent).toBe('');
    const result=[...host.querySelectorAll<HTMLElement>('[role="option"]')].find(el=>el.textContent==='Search patient roster');
    expect(result).toBeDefined();
    await act(async()=>result!.click());
    checkPrivateRoute();
    expect(host.querySelector<HTMLInputElement>('main input[type="search"]')?.value).toBe('Synthetic Alpha');
    expect(host.querySelector('main tbody')?.textContent).not.toContain('Synthetic Beta');

    await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true})));
    const palette=host.querySelector<HTMLInputElement>('[role="dialog"] input')!;
    await type(palette,'Synthetic Beta');
    await act(async()=>palette.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));
    checkPrivateRoute();
    expect(host.querySelector<HTMLInputElement>('main input[type="search"]')?.value).toBe('Synthetic Beta');
    expect(host.querySelector('main tbody')?.textContent).not.toContain('Synthetic Alpha');
  });

  it('drops a queued roster intent after unrelated navigation, owner change or a history traversal',()=>{
    const before={pathname:'/app/doctor',key:'before'};
    const target={pathname:'/app/doctor/patients',key:'target'};
    queueRosterSearch('doctor-a',before,'Synthetic Alpha');
    discardUnrelatedRosterSearch('doctor-a',{pathname:'/app/doctor/settings',key:'other'});
    expect(takeRosterSearch('doctor-a',target,true)).toBeNull();
    queueRosterSearch('doctor-a',before,'Synthetic Alpha');
    expect(takeRosterSearch('doctor-b',target,true)).toBeNull();
    queueRosterSearch('doctor-a',before,'Synthetic Alpha');
    expect(takeRosterSearch('doctor-a',target,false)).toBeNull();
    expect(takeRosterSearch('doctor-a',target,true)).toBeNull();
  });

  it('offers compact visible labels without shortening accessible destination names', async () => {
    await show('patient', 'patient');
    const records = host.querySelector<HTMLAnchorElement>('.tabbar a[href="/app/patient/records"]')!;
    expect(records.getAttribute('aria-label')).toBe('Medical Records');
    expect(records.querySelector('[data-nav-label]')?.textContent).toBe('Records');
    const rx = host.querySelector<HTMLAnchorElement>('.tabbar a[href="/app/patient/prescriptions"]')!;
    expect(rx.querySelector('[data-nav-label]')?.textContent).toBe('Rx');
    expect(rx.getAttribute('aria-label')).toBe('Rx (Prescriptions)');
    const more = host.querySelector<HTMLButtonElement>('.tabbar button')!;
    expect(more.getAttribute('aria-expanded')).toBe('false');
    await act(async () => more.click());
    const menu = host.querySelector<HTMLElement>('.menu-layer [role="dialog"]')!;
    expect(more.getAttribute('aria-expanded')).toBe('true');
    expect(menu.textContent).not.toContain('/app');
    expect(menu.querySelector('a[href="/app/patient/records"]')?.textContent).toBe('Medical Records');
    await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true})));
    expect(host.querySelector('.menu-layer')).toBeNull();
  });

  it('uses a short bilingual platform audit dock label without shortening its accessible name', async () => {
    await show('admin', 'admin');
    const audit = host.querySelector<HTMLAnchorElement>('.tabbar a[href="/app/admin/audit"]')!;
    const language = host.querySelector<HTMLButtonElement>('.topbar .lang-btn')!;
    expect(audit.querySelector('[data-nav-label]')?.textContent).toBe('Audit');
    expect(audit.getAttribute('aria-label')).toBe('Audit Log');
    await act(async () => language.click());
    try {
      expect(document.documentElement.dir).toBe('rtl');
      expect(audit.querySelector('[data-nav-label]')?.textContent).toBe('التدقيق');
      expect(audit.getAttribute('aria-label')).toBe('سجل التدقيق');
    } finally {
      await act(async () => language.click());
    }
  });

  it('supports choosing a current-role navigation result with the keyboard', async () => {
    await show('hospital_admin', 'hospital-admin');
    const search = host.querySelector<HTMLInputElement>('[role="combobox"]')!;
    await act(async () => search.focus());
    expect(search.getAttribute('aria-expanded')).toBe('true');
    await act(async () => search.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true})));
    const active = document.getElementById(search.getAttribute('aria-activedescendant')!);
    expect(active?.getAttribute('role')).toBe('option');
    expect(active?.getAttribute('aria-selected')).toBe('true');
    expect(active?.textContent).toBe('Overview');
    expect(host.querySelector('#shell-search-results')?.textContent).not.toContain('/app');
    await act(async () => search.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true})));
    expect(search.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(search);
  });

  it('places the only detail Back beside the heading and keeps More and Search reachable', async () => {
    await show('patient', 'patient', '/app/patient/records/synthetic-record');
    const backs = host.querySelectorAll<HTMLAnchorElement>('.back-btn');
    expect(backs).toHaveLength(1);
    expect(backs[0].closest('.topbar')).not.toBeNull();
    expect(backs[0].getAttribute('aria-label')).toBe('Back');
    expect(backs[0].getAttribute('href')).toBe('/app/patient/records');
    const open = host.querySelector<HTMLButtonElement>('.shell-search-trigger')!;
    open.focus();
    await act(async () => open.click());
    const search = host.querySelector<HTMLInputElement>('[role="dialog"] input')!;
    expect(search.labels?.[0]?.textContent).toBe('Find a screen');
    expect(search.getAttribute('enterkeyhint')).toBe('search');
    expect(search.dir).toBe('auto');
    expect(document.activeElement).toBe(search);
    await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true})));
    expect(document.activeElement).toBe(open);
    expect(host.querySelector('.tabbar button')).not.toBeNull();
  });

  it('links patients to private studio controls without fetching or caching a bearer link', async () => {
    await show('patient', 'first');
    expect(link()).toBe('/app/patient/emergency');
    await show('doctor', 'staff');
    expect(link()).toBeUndefined();
    await show('patient', 'second');
    expect(link()).toBe('/app/patient/emergency');
    expect(fakes.myEmergencyLink).not.toHaveBeenCalled();
  });
});
