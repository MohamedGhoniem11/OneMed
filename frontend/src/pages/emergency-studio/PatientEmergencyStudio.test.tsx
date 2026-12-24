import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmergencyLinkReceipt, EmergencyPrivacyChoices, EmergencyStudioSnapshot } from '../../api/client';
import { setLang } from '../../i18n';
import { PatientEmergencyStudio } from './PatientEmergencyStudio';

const mock = vi.hoisted(() => ({
  get: vi.fn(), change: vi.fn(), patch: vi.fn(), qr: vi.fn(), uid: 'studio-owner',
  supported: false, details: vi.fn(), saveDetails: vi.fn(), revokeQr: vi.fn(),
}));
vi.mock('../../api/client', () => ({
  emergencySettings: mock.get, changeEmergencyLink: mock.change, updateEmergencyPrivacy: mock.patch,
  readOwnEmergencyDetails: mock.details, saveOwnEmergencyDetails: mock.saveDetails, revokeOwnEmergencyQr: mock.revokeQr,
}));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ session: { user: { role: 'patient', uid: mock.uid } } }),
}));
vi.mock('./PatientFirstAidPanel', () => ({ PatientFirstAidPanel: () => null }));
vi.mock('qrcode', () => ({ default: { toDataURL: mock.qr } }));
vi.mock('./NfcWriter', () => ({
  canWriteNfc: () => mock.supported,
  NfcWriter: ({ url }: {url: string | null}) => url ? <span>Ready to write</span> : <span>QR fallback</span>,
}));

const defaults: EmergencyPrivacyChoices = { showFullName: false, showInitials: false, showBloodType: false, showAllergies: false,
  showConditions: false, showMedications: false, showContacts: false, showPhysician: false, aiChatbotEnabled: false };
const date = (offset: number) => new Date(Date.now() + offset).toISOString();
const snapshot = (data: Partial<EmergencyStudioSnapshot> = {}): EmergencyStudioSnapshot => ({
  visible: {}, settings: { ...defaults }, emergencyNumber: '123', language: 'en',
  access: [], activeCount: 0, tagCount: 0, expiresAt: null, nfc: null, qr: null, ...data,
});
function receipt(kind: 'qr' | 'nfc'): EmergencyLinkReceipt {
  const stamp = { createdAt: date(0), expiresAt: date(3600_000) };
  return { ...stamp, url: 'https://onemed.example.com/' + (kind === 'qr' ? 'emergency/' : 'nfc/') + 'synthetic-link',
    status: { activeCount: 1, tagCount: Number(kind === 'nfc'), expiresAt: stamp.expiresAt,
      qr: kind === 'qr' ? stamp : null, nfc: kind === 'nfc' ? stamp : null } };
}

describe('Emergency Studio', () => {
  let host: HTMLElement;
  let root: Root;
  beforeEach(async () => {
    vi.resetAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    mock.supported = false;
    mock.uid = 'studio-owner';
    mock.get.mockResolvedValue(snapshot());
    mock.qr.mockResolvedValue('data:image/png;base64,c3ludGhldGlj');
    host = document.createElement('main');
    document.body.append(host);
    root = createRoot(host);
    await act(async () => setLang('en'));
  });
  afterEach(async () => {
    await act(async () => { root.unmount(); setLang('en'); });
    host.remove();
    vi.unstubAllGlobals();
  });

  const render = (node: ReactNode = <PatientEmergencyStudio/>) => act(async () => root.render(node));
  const button = (label: string, container: ParentNode = host) =>
    [...container.querySelectorAll<HTMLButtonElement>('button')].find(item => item.textContent?.trim() === label);
  const dialog = () => host.querySelector('[role="dialog"]')!;
  const link = () => host.querySelector<HTMLInputElement>('input[readonly]');
  const preview = () => host.querySelector('[aria-label="Responder preview"]')!;
  const waitSave = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 210)); });
  async function click(label: string, container?: ParentNode) {
    const target = button(label, container);
    expect(target, label).toBeDefined();
    await act(async () => target!.click());
  }
  async function choose(label: string) {
    const target = [...host.querySelectorAll('label')].find(item => item.textContent?.trim() === label);
    expect(target, label).toBeDefined();
    await act(async () => target!.querySelector<HTMLInputElement>('[role="switch"]')!.click());
  }

  it('defaults to hidden identity and seven independent off switches and only shows the authoritative responder projection on save', async () => {
    const response = { ...snapshot(), visible: { allergies: ['Fixture allergy'] }, settings: { ...defaults, showAllergies: true } };
    mock.patch.mockResolvedValue(response);
    await render();
    const switches = [...host.querySelectorAll<HTMLInputElement>('[role="switch"]')];
    expect(switches).toHaveLength(7);
    expect(host.querySelector<HTMLSelectElement>('.studio-name-choice select')?.value).toBe('hidden');
    expect(switches.every(control => !control.checked)).toBe(true);
    expect(preview().textContent).toContain('Call 123');
    expect(preview().querySelector('a[href^="tel:"]')).toBeNull();
    await choose('Allergy information');
    expect(preview().textContent).not.toContain('Fixture allergy');
    await waitSave();
    expect(mock.patch).toHaveBeenCalledExactlyOnceWith({ showAllergies: true }, expect.any(AbortSignal));
    expect(preview().textContent).toContain('Fixture allergy');
    expect(preview().textContent).not.toContain('Blood type');
    expect(host.querySelectorAll('input[role="switch"]:checked')).toHaveLength(1);
  });

  it('requires confirmation for issue and revoke, exposing only the issue receipt to sharing', async () => {
    const qr = receipt('qr');
    mock.change.mockResolvedValueOnce(qr).mockResolvedValueOnce({ count: 1 });
    await render();
    await click('Create emergency link');
    expect(mock.change).not.toHaveBeenCalled();
    await click('Cancel', dialog());
    expect(link()).toBeNull();
    await click('Create emergency link');
    await click('Create emergency link', dialog());
    expect(link()?.value).toBe(qr.url);
    expect(mock.qr).toHaveBeenCalledWith(qr.url, { width: 320, margin: 4 });
    expect(host.querySelector('[download="onemed-emergency.png"]')).not.toBeNull();
    await click('Revoke link');
    expect(link()?.value).toBe(qr.url);
    await click('Revoke link', dialog());
    expect(mock.change).toHaveBeenLastCalledWith('revoke', expect.any(AbortSignal));
    expect(host.textContent).toContain('Not issued');
    expect(link()).toBeNull();
  });

  it('never recovers a previously issued URL from settings or carries a receipt to another session', async () => {
    const qr = receipt('qr');
    mock.get.mockResolvedValueOnce(snapshot()).mockResolvedValueOnce({
      ...snapshot(qr.status), token: 'synthetic-must-not-display', url: qr.url,
    });
    mock.change.mockResolvedValue(qr);
    await render();
    await click('Create emergency link');
    await click('Create emergency link', dialog());
    expect(link()?.value).toBe(qr.url);
    mock.uid = 'other-studio-owner';
    await render();
    expect(host.textContent).toContain('The active QR still works.');
    expect(host.textContent).not.toContain('synthetic-must-not-display');
    expect(link()).toBeNull();
    expect(host.querySelector('[download]')).toBeNull();
  });

  it('loads a confirmed QR from settings and can revoke only that QR', async () => {
    const qr = receipt('qr');
    const nfc = receipt('nfc');
    mock.get.mockResolvedValue(snapshot({ ...qr.status, qr: { ...qr.status.qr!, id: 'synthetic-qr-id' },
      nfc: nfc.status.nfc, activeCount: 2, tagCount: 1, qrUrl: qr.url }));
    mock.revokeQr.mockResolvedValue(nfc.status);
    await render();
    expect(link()?.value).toBe(qr.url);
    await click('Revoke QR only');
    expect(dialog().textContent).toContain('The NFC link will stay active.');
    await click('Revoke QR only', dialog());
    expect(mock.revokeQr).toHaveBeenCalledExactlyOnceWith('synthetic-qr-id', expect.any(AbortSignal));
    expect(link()).toBeNull();
    expect(host.textContent).toContain('NFC link expires');
  });

  it('reads private fields only on opening the editor and sends only modified details', async () => {
    const details = { bloodGroup: 'A-', allergies: ['Fixture private allergy'], activeMedications: [],
      chronicDiseases: [], emergencyContacts: [], primaryPhysician: '', primaryPhysicianPhone: '' };
    mock.details.mockResolvedValue(details);
    mock.saveDetails.mockResolvedValue({ details: { ...details, bloodGroup: 'AB+' } });
    await render();
    expect(mock.details).not.toHaveBeenCalled();
    await click('Edit details');
    expect(host.querySelector('textarea')?.value).toBe('Fixture private allergy');
    expect(host.querySelector('textarea')?.labels?.[0]?.textContent).toBe('Allergies');
    const blood = host.querySelector('select')!;
    await act(async () => {
      blood.value = 'AB+';
      blood.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await click('Save details');
    expect(mock.saveDetails).toHaveBeenCalledExactlyOnceWith({ bloodGroup: 'AB+' }, expect.any(AbortSignal));
    expect(preview().textContent).not.toContain('Fixture private allergy');
    expect(host.textContent).toContain('Emergency information saved.');
  });

  it('hides an uncertain preview, leaves link revocation possible, and only retries after user action', async () => {
    const active = receipt('qr');
    mock.get.mockResolvedValue(snapshot(active.status));
    mock.patch.mockRejectedValueOnce(new Error('Synthetic disconnection')).mockResolvedValueOnce(snapshot({
      visible: { primaryPhysician: 'Fixture physician' }, settings: { ...defaults, showPhysician: true },
    }));
    await render();
    await choose('Primary physician');
    await waitSave();
    expect(host.textContent).toContain('Could not confirm the privacy changes.');
    expect(preview().textContent).not.toContain('Fixture physician');
    expect(button('Regenerate link')?.disabled).toBe(true);
    expect(button('Revoke link')?.disabled).toBe(false);
    expect(mock.patch).toHaveBeenCalledTimes(1);
    await click('Retry');
    await waitSave();
    expect(preview().textContent).toContain('Fixture physician');
    expect(mock.patch).toHaveBeenCalledTimes(2);
  });

  it('tracks separately issued NFC and QR links and clears the old NFC receipt on confirmed QR regeneration', async () => {
    mock.supported = true;
    const qr = receipt('qr');
    const nfc = receipt('nfc');
    nfc.status = { ...nfc.status, qr: qr.status.qr, activeCount: 2 };
    const replacement = { ...receipt('qr'), url: qr.url + '-replacement' };
    mock.change.mockResolvedValueOnce(qr).mockResolvedValueOnce(nfc).mockResolvedValueOnce(replacement);
    await render();
    await click('Create emergency link');
    await click('Create emergency link', dialog());
    await click('Prepare NFC link');
    expect(mock.change).toHaveBeenCalledTimes(1);
    await click('Prepare NFC link', dialog());
    expect(button('Prepare NFC link')).toBeUndefined();
    expect(host.textContent).toContain('Ready to write');
    expect(host.textContent).toContain('NFC link expires');
    expect(link()?.value).toBe(qr.url);
    await click('Regenerate link');
    expect(dialog().textContent).toContain('disables all previous QR and NFC links');
    await click('Regenerate link', dialog());
    expect(link()?.value).toBe(replacement.url);
    expect(host.textContent).not.toContain('Ready to write');
    expect(host.textContent).not.toContain('NFC link expires');
  });

  it('refreshes the server projection and lists coarse access sources without actor identifiers', async () => {
    const fresh = snapshot({ settings: { ...defaults, showBloodType: true }, visible: { bloodGroup: 'B+' },
      access: [{ createdAt: date(0), source: 'qr_link', action: 'emergency_page_viewed', actorRole: 'public' }] });
    mock.get.mockResolvedValueOnce(snapshot()).mockResolvedValueOnce(fresh);
    await render();
    expect(preview().textContent).not.toContain('B+');
    await click('Refresh access history');
    expect(preview().textContent).toContain('B+');
    expect(host.textContent).toContain('QR or shared link');
    expect(host.textContent).not.toContain('Anonymous visitor');
  });

  it('keeps studio privacy and links available when access history cannot be loaded', async () => {
    mock.get.mockResolvedValue(snapshot({ accessUnavailable: true }));
    await render();
    expect(host.textContent).toContain('Access history is unavailable.');
    expect(host.textContent).not.toContain('No accesses recorded yet.');
    expect(button('Create emergency link')?.disabled).toBe(false);
    expect(preview().textContent).toContain('Emergency Medical ID');
  });
});
