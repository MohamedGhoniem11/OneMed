import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FulfillmentPage } from './fulfillment';

let currentRole: string | null = null;
let host: HTMLDivElement;
let root: Root;

vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({ session: currentRole ? { user: { role: currentRole } } : null }),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { language: 'en' } }) }));
vi.mock('../i18n', () => ({ setLang: vi.fn() }));

beforeEach(() => {
  currentRole = null;
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function showNotice() {
  await act(async () => root.render(<MemoryRouter><FulfillmentPage /></MemoryRouter>));
  return host.querySelector('main a.btn.primary');
}

describe('retired public fulfillment page', () => {
  it('explains the retirement and offers sign-in rather than a public order preview', async () => {
    const link = await showNotice();
    expect(host.querySelector('h1')?.textContent).toBe('This prescription link has expired');
    expect(link?.getAttribute('href')).toBe('/login');
  });

  it('opens the signed-in patient prescription list without retaining a link credential', async () => {
    currentRole = 'patient';
    const link = await showNotice();
    expect(link?.getAttribute('href')).toBe('/app/patient/prescriptions');
  });

  it('does not point a clinician at the patient pharmacy picker', async () => {
    currentRole = 'doctor';
    const link = await showNotice();
    expect(link?.getAttribute('href')).toBe('/app');
  });
});
