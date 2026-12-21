import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang } from '../../../i18n';
import type { DashboardProfile, DashboardRecords, MedicationCourse } from '../../../api/care-dashboard';
import { makePatientSource } from '../patient/data';
import { PatientExtras, PatientExportActions } from './index';
import { courseSegments, documentedDay } from './model';

const api = vi.hoisted(() => ({
  getDashboardRecords: vi.fn(), getDashboardProfile: vi.fn(),
  getDashboardMedications: vi.fn(), downloadDashboardHistory: vi.fn(),
}));
vi.mock('../../../api/care-dashboard', () => api);
vi.mock('../../../auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { uid: 'fixture-owner', role: 'patient' } } }) }));

const now = Date.parse('2026-12-20T13:00:00Z');
const ongoing: MedicationCourse = {
  id: 'course-active', name: 'Fixture ongoing', dose: 'Recorded fixture dose', startDate: '2026-11-10', endDate: null, status: 'active',
};
const past: MedicationCourse = {
  id: 'course-past', name: 'Fixture past', startDate: '2026-10-01', endDate: '2026-10-03', status: 'past',
};
const profile: DashboardProfile = {
  adult: true,
  conditions: [{ name: 'Fixture condition', status: 'stable' }, { name: 'Fixture without status' }],
  allergies: [{ name: 'Fixture critical', severity: 'critical' }, { name: 'An allergy with no structured severity' }],
};
const timeline: DashboardRecords = {
  complete: false, records: [
    { id: 'source-imaging', date: '2026-12-18T11:00:00Z', type: 'imaging', title: 'Fixture imaging note', institution: 'Fixture lab', modality: 'CT', values: [] },
    { id: 'source-visit', date: '2026-12-17', type: 'visit', title: 'Fixture visit', institution: '', values: [] },
    { id: 'source-undated', date: '', type: 'imaging', title: 'Fixture unsorted', institution: '', values: [] },
  ],
};

describe('documented patient extra widgets', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(async () => {
    vi.resetAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    await act(async () => { setLang('en'); });
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    api.getDashboardProfile.mockResolvedValue(profile);
    api.getDashboardRecords.mockResolvedValue(timeline);
    api.getDashboardMedications.mockResolvedValue({ courses: [ongoing, past], undatedCount: 2 });
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    await act(async () => { setLang('en'); });
    vi.unstubAllGlobals();
  });

  async function render(node: ReactNode) {
    await act(async () => root.render(<MemoryRouter>{node}</MemoryRouter>));
  }
  async function click(name: string, target: ParentNode = host) {
    const button = [...target.querySelectorAll('button')].find(el => el.textContent?.trim() === name);
    expect(button, name).toBeDefined();
    await act(async () => button!.click());
  }
  const props = () => ({
    now, onOpenRecord: vi.fn(), profileSource: makePatientSource<DashboardProfile>(api.getDashboardProfile),
    recordsSource: makePatientSource<DashboardRecords>((signal) => api.getDashboardRecords(undefined, signal)),
  });

  it('uses exact dates, clips only the graphic period and never assigns an end or course duration to recorded open-ended status', () => {
    const broken = { ...past, id: 'broken', startDate: '2026-11-31', endDate: '2026-12-01' };
    const undated = { ...past, id: 'undated', endDate: null };
    const { segments, incomplete } = courseSegments([ongoing, past, broken, undated], now);
    expect(incomplete).toBe(2);
    expect(documentedDay('2026-02-29')).toBeNull();
    expect(segments[0]).toMatchObject({
      id: ongoing.id, end: null, days: null, right: Date.parse('2026-12-20'),
    });
    expect(segments[1]).toMatchObject({ id: past.id, end: Date.parse('2026-10-03'), days: 3 });
    const clipped = courseSegments([ongoing, past], now, Date.parse('2026-11-20T13:00:00Z'));
    expect(clipped.segments).toHaveLength(1);
    expect(clipped.segments[0]).toMatchObject({ id: ongoing.id, start: Date.parse('2026-11-10'), left: Date.parse('2026-11-20') });
  });

  it('renders a horizontal timeline with both documented statuses, no made-up dates, and equivalent table details', async () => {
    await render(<PatientExtras {...props()}/>);
    expect(host.querySelector('[data-testid="medication-gantt-scroll"]')?.textContent).toContain('Active in the record');
    expect(host.querySelector('[data-testid="medication-gantt-scroll"]')?.textContent).toContain('Past in the record');
    expect(host.textContent).toContain('incomplete for 2 medication entries');
    expect(host.textContent).toContain('not record an end date, treatment length, or adherence');
    await click('View medication table');
    const rows = [...host.querySelectorAll('tbody tr')];
    const open = rows.find(row => row.textContent?.includes(ongoing.name));
    expect(open?.textContent).toContain('Not recorded');
    expect(open?.textContent).not.toContain('calendar days');
    expect(rows.find(row => row.textContent?.includes(past.name))?.textContent).toContain('3 calendar days');
  });

  it('uses explicit severity, opens the authorized source by in-memory selection, and contains a failed medication request', async () => {
    const input = props();
    api.getDashboardMedications.mockRejectedValueOnce(new Error('synthetic unavailable'));
    await render(<PatientExtras {...input}/>);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Could not load medication courses.');
    expect(host.textContent).toContain('Critical (recorded)');
    const neutral = [...host.querySelectorAll('li')].find(row => row.textContent?.includes(profile.allergies[1].name));
    expect(neutral?.textContent).toContain('Not recorded');
    expect(neutral?.querySelector('.badge.red')).toBeNull();
    const image = [...host.querySelectorAll('article')].find(row => row.textContent?.includes('Fixture imaging note'))!;
    expect(image.textContent).toContain('CT');
    expect(host.textContent).toContain('Imaging and visits with no recorded date');
    const before = window.location.href;
    await click('Open source record', image);
    expect(input.onOpenRecord).toHaveBeenCalledExactlyOnceWith('source-imaging');
    expect(window.location.href).toBe(before);
    await click('Retry');
    expect(api.getDashboardMedications).toHaveBeenCalledTimes(2);
    expect(api.getDashboardProfile).toHaveBeenCalledTimes(1);
    expect(api.getDashboardRecords).toHaveBeenCalledTimes(1);
  });

  it('only downloads after an explicit format action, does not submit a patient ID, and keeps failures local', async () => {
    api.downloadDashboardHistory.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('fixture unavailable'));
    await render(<PatientExportActions/>);
    expect(api.downloadDashboardHistory).not.toHaveBeenCalled();
    await click('Download history PDF');
    expect(api.downloadDashboardHistory).toHaveBeenNthCalledWith(1, 'pdf', undefined, expect.any(AbortSignal));
    expect(host.getAttribute('role')).toBeNull();
    expect(host.querySelector('[role="status"]')?.textContent).toContain('Download started.');
    await click('Download history FHIR JSON');
    expect(api.downloadDashboardHistory).toHaveBeenNthCalledWith(2, 'fhir', undefined, expect.any(AbortSignal));
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Could not download this report.');
  });
});
