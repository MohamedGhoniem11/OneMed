import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const user = { uid: 'example-user', name: 'Synthetic Patient', email: 'patient@example.com', role: 'patient' };
const doctor = { ...user, role: 'doctor' };
const refreshExpiresAt = '2035-01-01T00:00:00.000Z';
const credentials = { email: user.email, password: 'fixture-password' };
const registration = { ...credentials, nameEn: user.name, nameAr: 'مريض تجريبي', role: 'patient' as const, phone: '01000000001', emergencyContact: undefined };
const signedIn = { accessToken: 'fixture-session', user, refreshExpiresAt };
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

describe('OneMed auth API client', () => {
  const mockFetch = vi.fn<typeof fetch>();
  let api: typeof import('./client');
  beforeEach(async () => {
    vi.resetModules();
    mockFetch.mockReset();
    localStorage.clear();
    vi.stubEnv('VITE_API_MODE', 'api');
    vi.stubEnv('VITE_API_URL', '/api');
    vi.stubGlobal('fetch', mockFetch);
    api = await import('./client');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('submits only email + kind and keeps the private recovery status code out of storage and URL', async () => {
    const statusCode='a'.repeat(43), signal=new AbortController().signal;
    mockFetch.mockResolvedValueOnce(json({accepted:true,statusCode})).mockResolvedValueOnce(json({state:'received'}));
    await expect(api.submitRecoveryRequest('fixture@synthetic.example','both',signal)).resolves.toBe(statusCode);
    await expect(api.lookupRecoveryRequest(statusCode,signal)).resolves.toBe('received');
    expect(mockFetch.mock.calls).toEqual([
      ['/api/auth/recovery-requests',expect.objectContaining({method:'POST',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal,body:JSON.stringify({email:'fixture@synthetic.example',kind:'both'})})],
      ['/api/auth/recovery-requests/status',expect.objectContaining({method:'POST',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal,body:JSON.stringify({statusCode})})],
    ]);
    expect(JSON.stringify(localStorage)+JSON.stringify(sessionStorage)+location.href).not.toContain(statusCode);
    mockFetch.mockResolvedValueOnce(json({state:'activeAccount'}));
    await expect(api.lookupRecoveryRequest(statusCode,signal)).rejects.toMatchObject({status:502});
  });

  it('redeems recovery only with a no-store credential-free POST and never persists the one-time link', async () => {
    mockFetch.mockResolvedValueOnce(json({reset:true,next:'login'}));
    await api.completeAccountLink('pin','fixture-receipt','owner-proof');
    expect(mockFetch).toHaveBeenCalledWith('/api/auth/complete-pin-reset',expect.objectContaining({
      method:'POST',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',
      body:JSON.stringify({token:'fixture-receipt',currentPassword:'owner-proof'}),
    }));
    expect(api.getSession()).toBeNull();
    expect(JSON.stringify(localStorage)+JSON.stringify(sessionStorage)).not.toContain('fixture-receipt');
    mockFetch.mockResolvedValueOnce(json({reset:false,next:'login'}));
    await expect(api.completeAccountLink('reset','fixture-receipt','fixture-new-password')).rejects.toMatchObject({status:502});
  });

  it('finishes registration without a verification step or session when the server reports MFA off', async () => {
    mockFetch.mockResolvedValueOnce(json({ mfaEnabled: false }))
      .mockResolvedValueOnce(json({ requiresOtp: false, user }));
    await expect(api.getAuthCapabilities()).resolves.toEqual({ mfaEnabled: false });
    await expect(api.register(registration)).resolves.toEqual({ requiresOtp: false });
    expect(api.getSession()).toBeNull();
    expect(mockFetch.mock.calls.map(([path]) => path)).toEqual(['/api/auth/capabilities', '/api/auth/register']);
  });

  it('accepts a real password-only session from the server', async () => {
    mockFetch.mockResolvedValueOnce(json(signedIn));
    await expect(api.login(credentials.email, credentials.password)).resolves.toEqual({
      kind: 'session', session: { token: signedIn.accessToken, expiresAt: refreshExpiresAt, user },
    });
    expect(api.getSession()?.user.uid).toBe(user.uid);
    expect(mockFetch).toHaveBeenCalledExactlyOnceWith('/api/auth/login', expect.objectContaining({
      method: 'POST', credentials: 'include', body: JSON.stringify(credentials),
    }));
  });

  it('handles enabled registration OTP without ever interpreting verification as a session', async () => {
    mockFetch.mockResolvedValueOnce(json({ requiresOtp: true, challengeId: 'fixture-challenge', user }))
      .mockResolvedValueOnce(json({ verified: true, next: 'login', user }));
    await expect(api.register(registration)).resolves.toEqual({ requiresOtp: true, challengeId: 'fixture-challenge' });
    await expect(api.verifyOtp('fixture-challenge', '293816')).resolves.toBeUndefined();
    expect(mockFetch).toHaveBeenLastCalledWith('/api/auth/register/verify-otp', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ challengeId: 'fixture-challenge', code: '293816' }),
    }));
    expect(api.getSession()).toBeNull();
  });

  it('only saves a session once the server has accepted the staff MFA challenge', async () => {
    mockFetch.mockResolvedValueOnce(json({ mfaRequired: true, mfaToken: 'fixture-mfa', user: doctor }))
      .mockResolvedValueOnce(json({ ...signedIn, user: doctor }));
    await expect(api.login(credentials.email, credentials.password)).resolves.toEqual({ kind: 'mfa', token: 'fixture-mfa' });
    expect(api.getSession()).toBeNull();
    await expect(api.verifyMfa('fixture-mfa', '293816')).resolves.toMatchObject({ user: doctor });
    expect(mockFetch).toHaveBeenLastCalledWith('/api/auth/mfa/verify', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ mfaToken: 'fixture-mfa', code: '293816' }),
    }));
    expect(api.getSession()?.user.role).toBe('doctor');
  });

  it('only persists a session after optional PIN and any remaining staff factor', async () => {
    mockFetch.mockResolvedValueOnce(json({ pinRequired:true, pinToken:'fixture-pin-challenge' }))
      .mockResolvedValueOnce(json({ mfaRequired:true, mfaToken:'fixture-staff-challenge' }))
      .mockResolvedValueOnce(json({ ...signedIn, user:doctor }));
    await expect(api.login(credentials.email,credentials.password)).resolves.toEqual({kind:'pin',token:'fixture-pin-challenge'});
    expect(api.getSession()).toBeNull();
    await expect(api.verifyLoginPin('fixture-pin-challenge','03719468')).resolves.toEqual({kind:'mfa',token:'fixture-staff-challenge'});
    expect(api.getSession()).toBeNull();
    await api.verifyMfa('fixture-staff-challenge','193874');
    expect(api.getSession()?.user.role).toBe('doctor');
    expect(JSON.stringify(localStorage)).not.toContain('03719468');
  });

  it('distinguishes MFA enrolment from a session or a login challenge', async () => {
    mockFetch.mockResolvedValueOnce(json({ mfaSetupRequired: true, setupToken: 'fixture-setup', user: doctor }))
      .mockResolvedValueOnce(json({ secret: 'fixture-secret' }))
      .mockResolvedValueOnce(json({ enabled: true, next: 'login' }));
    await expect(api.login(credentials.email, credentials.password)).resolves.toEqual({ kind: 'mfaSetup', token: 'fixture-setup' });
    await expect(api.beginMfaSetup('fixture-setup')).resolves.toEqual({ secret: 'fixture-secret' });
    await expect(api.enableMfa('fixture-setup', '293816')).resolves.toBeUndefined();
    expect(mockFetch.mock.calls.map(([path]) => path)).toEqual(['/api/auth/login', '/api/auth/mfa/setup', '/api/auth/mfa/enable']);
    expect(api.getSession()).toBeNull();
  });

  it('fails closed when an MFA challenge token or complete session is absent', async () => {
    mockFetch.mockResolvedValueOnce(json({ ...signedIn, mfaRequired: true }))
      .mockResolvedValueOnce(json({ user }));
    await expect(api.login(credentials.email, credentials.password)).rejects.toMatchObject({ status: 502 });
    await expect(api.login(credentials.email, credentials.password)).rejects.toMatchObject({ status: 502 });
    expect(api.getSession()).toBeNull();
  });
});
