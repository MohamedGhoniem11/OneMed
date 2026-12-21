import { fork, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { generate } from 'otplib';
import { ORIGIN, OTHER_ORIGIN, STAFF } from './fixture.mjs';

const LOGIN = '/api/auth/login';
const MFA = '/api/auth/mfa';
const PASSKEY = '/api/auth/passkeys';
const credentials = { email: STAFF.email, password: STAFF.password };
const postResponse = (page: Page, path: string) => page.waitForResponse(response =>
  response.request().method() === 'POST' && new URL(response.url()).pathname === path);

let app: ChildProcess;
test.beforeAll(async () => {
  const osKeys = /^(?:path|systemroot|windir|comspec|temp|tmp|tmpdir|home|userprofile|appdata|localappdata|lang|lc_[a-z]+)$/i;
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => osKeys.test(key)));
  app = fork(fileURLToPath(new URL('./start-local-app.mjs', import.meta.url)), {
    env, execArgv: [],
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });
  await Promise.race([
    once(app, 'message').then(([signal]) => { if (signal !== 'ready') throw new Error('Unexpected fixture response'); }),
    once(app, 'exit').then(([code]) => { throw new Error('Synthetic fixture stopped before readiness: ' + code); }),
  ]);
});

test.afterAll(async () => {
  if (!app?.connected) return;
  const stopped = once(app, 'exit');
  app.send('stop');
  const [code] = await stopped;
  expect(code).toBe(0);
});

async function submitPassword(page: Page) {
  const form = page.locator('form.auth-body');
  await form.getByLabel('Email', { exact: true }).fill(credentials.email);
  await form.getByLabel('Password', { exact: true }).fill(credentials.password);
  const result = postResponse(page, LOGIN);
  await form.getByRole('button', { name: /sign in|log in/i }).click();
  const response = await result;
  expect(response.status()).toBe(200);
  return response.json();
}

test('an existing staff member migrates from TOTP to a real browser passkey', async ({ page, context, request }) => {
  const browserErrors: string[] = [];
  page.on('pageerror', error => browserErrors.push(error.message));
  await context.route(url => url.origin !== ORIGIN, route => route.abort());
  const device = await context.newCDPSession(page);
  await device.send('WebAuthn.enable', { enableUI: false });
  await device.send('WebAuthn.addVirtualAuthenticator', { options: {
    protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true,
    isUserVerified: true, automaticPresenceSimulation: true,
  } });

  const secret = await test.step('Set up the legacy authenticator for this fictional account', async () => {
    const login = await request.post(LOGIN, { data: credentials });
    expect(login.status()).toBe(200);
    const { mfaSetupRequired, setupToken } = await login.json();
    expect(mfaSetupRequired).toBe(true);
    const setup = await request.post(MFA + '/setup', { data: { setupToken } });
    expect(setup.status()).toBe(200);
    const { secret } = await setup.json();
    expect(typeof secret).toBe('string');
    const enable = await request.post(MFA + '/enable', { data: { setupToken, code: await generate({ secret }) } });
    expect(enable.status()).toBe(200);
    return secret;
  });
  const old = await test.step('Sign in with the old authenticator through the login page', async () => {
    await page.goto('/login');
    const challenge = await submitPassword(page);
    expect(challenge.mfaRequired).toBe(true);
    expect(challenge.accessToken).toBeUndefined();
    await page.locator('input[name="verificationCode"]').fill(await generate({ secret }));
    const verify = postResponse(page, MFA + '/verify');
    await page.locator('form.auth-body').getByRole('button', { name: /verify/i }).click();
    const response = await verify;
    expect(response.status()).toBe(200);
    await expect(page).toHaveURL(/\/app\/doctor$/);
    // Open an independent old session so the UI's own logout cannot account
    // for its revocation. This request context has its own refresh cookie.
    const second = await request.post(LOGIN, { data: credentials });
    expect(second.status()).toBe(200);
    const { mfaToken } = await second.json();
    const other = await request.post(MFA + '/verify', { data: { mfaToken, code: await generate({ secret }) } });
    expect(other.status()).toBe(200);
    expect(Boolean(other.headers()['set-cookie'])).toBe(true);
    const { accessToken } = await other.json();
    const before = await request.get('/api/users/me', { headers: { Authorization: 'Bearer ' + accessToken } });
    expect(before.status()).toBe(200);

    // Keep an unused, already-issued TOTP challenge as well as the two sessions.
    const open = await request.post(LOGIN, { data: credentials });
    expect(open.status()).toBe(200);
    const pending = await open.json();
    expect(pending.mfaRequired).toBe(true);
    return { access: accessToken as string, mfaToken: pending.mfaToken as string };
  });

  await test.step('Enroll using Settings and the virtual authenticator', async () => {
    await page.goto('/app/doctor/settings');
    const panel = page.getByRole('region', { name: 'Staff passkeys' });
    await expect(panel.getByText('Passkeys enrolled: 0')).toBeVisible();
    await panel.getByLabel('Current password').fill(STAFF.password);
    const verify = postResponse(page, PASSKEY + '/enroll/verify');
    await panel.getByRole('button', { name: 'Add a passkey' }).click();
    const response = await verify;
    expect(response.status()).toBe(200);
    expect((await response.json()).signInAgain).toBe(true);
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByText('Passkey saved. Sign in again with your new passkey.')).toBeVisible();
  });

  await test.step('Require a passkey and reject the retired TOTP and invalid verification', async () => {
    const oldSession = await request.get('/api/users/me', { headers: { Authorization: 'Bearer ' + old.access } });
    expect(oldSession.status()).toBe(401);
    const oldRefresh = await request.post('/api/auth/refresh');
    expect(oldRefresh.status()).toBe(401);
    const totp = await request.post(MFA + '/verify', { data: {
      mfaToken: old.mfaToken, code: await generate({ secret }),
    } });
    expect(totp.status()).toBe(403);
    expect((await totp.json()).message).toMatch(/use your passkey/i);
    const started = await request.post(LOGIN, { data: credentials });
    expect(started.status()).toBe(200);
    const challenge = await started.json();
    expect(challenge.passkeyRequired).toBe(true);
    expect(challenge.mfaRequired).toBeUndefined();
    expect(challenge.accessToken).toBeUndefined();
    const proof = { ticket: challenge.passkeyTicket, response: {} };
    const wrongOrigin = await request.post(PASSKEY + '/login/verify', { headers: { Origin: OTHER_ORIGIN }, data: proof });
    expect(wrongOrigin.status()).toBe(403);
    expect((await wrongOrigin.json()).message).toMatch(/configured address/i);
    const invalid = await request.post(PASSKEY + '/login/verify', { headers: { Origin: ORIGIN }, data: proof });
    expect(invalid.status()).toBe(401);
  });

  const assertion = await test.step('Sign in with the same browser authenticator instead of a TOTP code', async () => {
    const challenge = await submitPassword(page);
    expect(challenge.passkeyRequired).toBe(true);
    await expect(page.locator('input[name="verificationCode"]')).toHaveCount(0);
    const result = postResponse(page, PASSKEY + '/login/verify');
    await page.getByRole('button', { name: 'Use your passkey' }).click();
    const response = await result;
    expect(response.status()).toBe(200);
    const active = await response.json();
    expect(active.user.uid).toBe(STAFF.id);
    const profile = await request.get('/api/users/me', { headers: { Authorization: 'Bearer ' + active.accessToken } });
    expect(profile.status()).toBe(200);
    await expect(page).toHaveURL(/\/app\/doctor$/);
    await page.goto('/app/doctor/settings');
    await expect(page.getByText('Passkeys enrolled: 1')).toBeVisible();
    return response.request().postDataJSON();
  });

  await test.step('Do not accept a completed assertion again (even under a fresh ticket)', async () => {
    const headers = { Origin: ORIGIN };
    const replay = await request.post(PASSKEY + '/login/verify', { headers, data: assertion });
    expect(replay.status()).toBe(401);
    const fresh = await request.post(LOGIN, { data: credentials });
    expect(fresh.status()).toBe(200);
    const { passkeyTicket } = await fresh.json();
    const stale = await request.post(PASSKEY + '/login/verify', {
      headers, data: { ticket: passkeyTicket, response: assertion.response },
    });
    expect(stale.status()).toBe(401);
  });
  expect(browserErrors).toEqual([]);
});
