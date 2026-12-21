import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../i18n';
import { DoctorLandingGate } from './DoctorLandingGate';

const fixture = vi.hoisted(() => ({ readiness: vi.fn<() => Promise<boolean>>() }));
vi.mock('../api/client', () => ({ getDoctorWorkspaceReadiness: fixture.readiness }));
vi.mock('./AuthContext', () => ({ useAuth: () => ({ session: { user: { uid: 'synthetic-doctor', role: 'doctor' } } }) }));

describe('invited doctor handoff', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('never mounts clinical activity for a signed-in doctor awaiting verification', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    fixture.readiness.mockResolvedValue(false);
    const host = document.createElement('div');
    const root = createRoot(host);
    const Child = vi.fn(() => <p>Clinical workspace</p>);
    try {
      await act(async () => root.render(<MemoryRouter><DoctorLandingGate><Child/></DoctorLandingGate></MemoryRouter>));
      expect(host.querySelector('h1')?.textContent).toBe('Professional verification pending');
      expect(Child).not.toHaveBeenCalled();
      expect(host.querySelector('a[href="/app/doctor/settings"]')).not.toBeNull();
    } finally { await act(async () => root.unmount()); }
  });

  it('unlocks rendering of the existing workspace after a verified recheck', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    fixture.readiness.mockReset().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const host = document.createElement('div');
    const root = createRoot(host);
    try {
      await act(async () => root.render(<MemoryRouter><DoctorLandingGate><p>Clinical workspace</p></DoctorLandingGate></MemoryRouter>));
      await act(async () => host.querySelector('button')?.click());
      expect(host.textContent).toBe('Clinical workspace');
    } finally { await act(async () => root.unmount()); }
  });
});
