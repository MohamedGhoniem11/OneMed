import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../i18n';
import { HospitalOverviewPage } from './admin/dashboards';

const api = vi.hoisted(() => ({
  adminApi: vi.fn(async (_path: string) => ({
    generatedAt: '2026-12-20T12:00:00.000Z', minimumPatients: 5,
    patients: { registeredTotal: 19, new: null, active: null },
    doctors: { total: 3, active: 2, pendingInvitations: 0, workload: [] },
    records: { byMonth: [], byType: [] },
    prescriptions: { byWeek: [], byStatus: [] },
    messaging: { meanFirstResponseMinutes: null, unanswered: null },
    coverage: {}, mix: {}, attention: {},
  })),
}));
vi.mock('../api/admin', () => api);
vi.mock('../api/client', () => ({ listRecords: vi.fn(() => { throw Error('Raw charts are not permitted here'); }) }));

describe('hospital overview privacy boundary', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('loads only authorized aggregates and links to the minimized administrative roster', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    const root = createRoot(host);
    try {
      await act(async () => root.render(<MemoryRouter><HospitalOverviewPage/></MemoryRouter>));
      expect(api.adminApi.mock.calls.every(([path]) => path === '/hospital-admin/analytics')).toBe(true);
      expect(api.adminApi).toHaveBeenCalled();
      expect(host.querySelector('h1')?.textContent).toBe('Hospital overview');
      expect(host.querySelector('[data-testid="metric-hospital-roster"]')?.textContent).toContain('19');
      expect(host.querySelector('a[href="/app/hospital/patients"]')).not.toBeNull();
      expect(host.querySelector('a[href^="/app/doctor"], a[href^="/app/patient/records"]')).toBeNull();
    } finally {
      await act(async () => root.unmount());
    }
  });
});
