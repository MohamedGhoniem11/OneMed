import React, { act, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from '../types';

const fixture: Session = {
  token: 'test-access', expiresAt: '2035-01-01T00:00:00.000Z',
  user: { uid: 'test-user', role: 'patient', name: 'Fixture', email: 'fixture@example.com', phone: '' },
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const denied = () => json({ message: 'Sign in again.' }, 401);

describe('Definitive browser session expiry', () => {
  const fetcher = vi.fn<typeof fetch>();
  let api: typeof import('../api/client');
  let auth: typeof import('./AuthContext');
  let node: HTMLElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(async () => {
    vi.resetModules();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubEnv('VITE_API_MODE', 'api');
    vi.stubEnv('VITE_API_URL', '/api');
    vi.stubGlobal('fetch', fetcher.mockReset());
    localStorage.clear();
    api = await import('../api/client');
    auth = await import('./AuthContext');
    api.saveSession(fixture);
    node = document.createElement('div');
    document.body.append(node);
    root = createRoot(node);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    node.remove();
    localStorage.clear();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  async function render() {
    function Observer() {
      const { session, expired } = auth.useAuth();
      return <p>{session ? 'Signed in' : expired ? 'Expired' : 'Signed out'}</p>;
    }
    await act(async () => root.render(<StrictMode><auth.AuthProvider><Observer/></auth.AuthProvider></StrictMode>));
  }
  const read = () => api.careDashboardJson('profile');
  const refreshCalls = () => fetcher.mock.calls.filter(([url]) => url === '/api/auth/refresh');

  it('clears a live tab immediately on a definitive refresh 401, with only one refresh for two pending reads', async () => {
    fetcher.mockImplementation(async url => url === '/api/auth/refresh' ?
      new Promise(resolve => { respond = resolve; }) : denied());
    let respond!: (response: Response) => void;
    await render();
    expect(node.textContent).toBe('Signed in');
    await act(async () => {
      const reads = Promise.allSettled([read(), read()]);
      await vi.waitFor(() => expect(refreshCalls()).toHaveLength(1));
      await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3));
      respond(denied());
      expect((await reads).every(result => result.status === 'rejected')).toBe(true);
    });
    expect(api.getSession()).toBeNull();
    expect(node.textContent).toBe('Expired');
    expect(refreshCalls()).toHaveLength(1);
  });

  it('ends a confirmed password-change session immediately without a logout call or expiry warning', async () => {
    await render();
    fetcher.mockResolvedValueOnce(json({ signInAgain:true }));
    await act(async () => {
      await expect(api.changeMyPassword('old synthetic password','new synthetic password')).resolves.toBe(true);
    });
    expect(api.getSession()).toBeNull();
    expect(node.textContent).toBe('Signed out');
    expect(fetcher).toHaveBeenCalledExactlyOnceWith('/api/auth/change-password', expect.objectContaining({
      method:'POST', cache:'no-store', credentials:'include',
      headers:expect.objectContaining({Authorization:'Bearer test-access'}),
      body:JSON.stringify({currentPassword:'old synthetic password',newPassword:'new synthetic password'}),
    }));
  });

  it.each([
    [403, { message:'Current password was not accepted.' }, 403],
    [503, {}, 503],
    [200, { signInAgain:false }, 502],
    [200, null, 502],
  ])('does not retire a browser session on an unconfirmed password result (%s)', async (status, body, expected) => {
    fetcher.mockResolvedValueOnce(json(body,status));
    await expect(api.changeMyPassword('old synthetic password','new synthetic password')).rejects.toMatchObject({ status:expected });
    expect(api.getSession()).toEqual(fixture);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('leaves a replacement account alone if a password-change reply arrives after switching users', async () => {
    let respond!: (response: Response) => void;
    fetcher.mockImplementationOnce(async ()=>new Promise(resolve=>{ respond=resolve; }));
    const changing=api.changeMyPassword('old synthetic password','new synthetic password');
    const replacement={...fixture,token:'different-account',user:{...fixture.user,uid:'other-user'}};
    api.saveSession(replacement);
    respond(json({signInAgain:true}));
    await expect(changing).resolves.toBe(false);
    expect(api.getSession()).toEqual(replacement);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('notices a stored deadline across strict initialization without calling the API', async () => {
    api.saveSession({ ...fixture, expiresAt: '2001-01-01T00:00:00Z' });
    await render();
    expect(api.getSession()).toBeNull();
    expect(node.textContent).toBe('Expired');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([403, 503, 'offline'] as const)('does not expire a session when the refresh result is %s', async status => {
    fetcher.mockResolvedValueOnce(denied());
    if (status === 'offline') fetcher.mockRejectedValueOnce(new TypeError('Network unavailable'));
    else fetcher.mockResolvedValueOnce(json({}, status));
    await render();
    await act(async () => { await expect(read()).rejects.toMatchObject({ status: 401 }); });
    expect(api.getSession()).toEqual(fixture);
    expect(node.textContent).toBe('Signed in');
    expect(refreshCalls()).toHaveLength(1);
  });

  it.each([401, 200])('leaves a new sign-in alone when an earlier request returns %s', async status => {
    fetcher.mockResolvedValueOnce(denied());
    let respond!: (response: Response) => void;
    fetcher.mockImplementationOnce(async () => new Promise(resolve => { respond = resolve; }));
    const readResult = read().catch(error => error);
    await vi.waitFor(() => expect(refreshCalls()).toHaveLength(1));
    const replacement = { ...fixture, token: 'new-session-access' };
    api.saveSession(replacement);
    respond(status === 401 ? denied() : json({ accessToken: 'stale-reply' }));
    await expect(readResult).resolves.toMatchObject({ status: 401 });
    expect(api.getSession()).toEqual(replacement);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('retries the same authorized read once after genuine refresh success', async () => {
    fetcher.mockResolvedValueOnce(denied()).mockResolvedValueOnce(json({ accessToken: 'updated-access' }))
      .mockResolvedValueOnce(json({ received: true }));
    await expect(read()).resolves.toEqual({ received: true });
    expect(refreshCalls()).toHaveLength(1);
    expect(fetcher.mock.calls.map(([, req]) => new Headers(req?.headers).get('Authorization')))
      .toEqual(['Bearer test-access', null, 'Bearer updated-access']);
    expect(api.getSession()?.token).toBe('updated-access');
  });
});
