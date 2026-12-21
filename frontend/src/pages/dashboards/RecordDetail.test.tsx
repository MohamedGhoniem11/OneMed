import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach, describe, expect, it, vi} from 'vitest';
import '../../i18n';
import {ApiError} from '../../api/client';
import {DashboardRecordDetail} from './RecordDetail';

const fixture = vi.hoisted(() => ({
  read: vi.fn<(id:string, patientId?:string, signal?:AbortSignal)=>Promise<unknown>>(),
}));
vi.mock('../../api/care-dashboard', () => ({getDashboardRecord: fixture.read}));
vi.mock('../../api/client', () => ({
  ApiError: class extends Error {constructor(public status:number){super('safe synthetic fixture');}},
}));

const record = {id:'fixture-record', date:'2026-12-05T14:00:00Z', type:'lab', title:'Reported fixture result',
  institution:'Synthetic laboratory', values:[{name:'HbA1c',value:6.2,unit:'%',referenceLow:null,referenceHigh:5.7}]};

describe('authorized analytics source detail', () => {
  afterEach(() => {vi.unstubAllGlobals(); fixture.read.mockReset();});
  it('shows the selected source and only the bound that was actually recorded', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    fixture.read.mockResolvedValue({record});
    const host = document.createElement('div');
    const root = createRoot(host);
    try {
      await act(async () => root.render(<DashboardRecordDetail recordId="fixture-record" onClose={vi.fn()} />));
      expect(fixture.read).toHaveBeenCalledWith('fixture-record', undefined, expect.any(AbortSignal));
      expect(host.textContent).toContain('Synthetic laboratory');
      expect(host.textContent).toContain('Upper bound: 5.7');
      expect(host.textContent).not.toContain('Lower bound');
      expect(host.textContent).not.toContain('fixture-record');
    } finally { await act(async () => root.unmount()); }
  });

  it('clears old detail immediately and reports a newly revoked consent without retaining values', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    fixture.read.mockResolvedValueOnce({record}).mockRejectedValueOnce(new ApiError(403, 'Denied'));
    const host = document.createElement('div');
    const root = createRoot(host);
    const notice = vi.fn();
    try {
      await act(async () => root.render(<DashboardRecordDetail recordId="fixture-record" patientId="fixture-patient" onClose={vi.fn()} />));
      const previous = fixture.read.mock.calls[0][2];
      expect(host.textContent).toContain('Reported fixture result');
      await act(async () => root.render(<DashboardRecordDetail recordId="new-record" patientId="fixture-patient" onClose={vi.fn()} onForbidden={notice} />));
      expect(previous?.aborted).toBe(true);
      expect(notice).toHaveBeenCalledTimes(1);
      expect(host.textContent).toContain('You no longer have access');
      expect(host.textContent).not.toContain('Reported fixture result');
    } finally { await act(async () => root.unmount()); }
  });
});
