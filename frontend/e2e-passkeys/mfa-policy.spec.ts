import { fork, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { generate } from 'otplib';
import { ORIGIN, POLICY_ADMIN } from './fixture.mjs';

const login = '/api/auth/login';
const mfa = '/api/auth/mfa';
const auth = '/api/auth/authenticator';
const credentials = { email: POLICY_ADMIN.email, password: POLICY_ADMIN.password };

let app: ChildProcess;
test.beforeAll(async () => {
  const osKeys = /^(?:path|systemroot|windir|comspec|temp|tmp|tmpdir|home|userprofile|appdata|localappdata|lang|lc_[a-z]+)$/i;
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => osKeys.test(key)));
  app = fork(fileURLToPath(new URL('./start-local-app.mjs', import.meta.url)), {
    env, execArgv: [], stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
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
  const result = waitPost(page, login);
  await form.getByRole('button', { name: /sign in|log in/i }).click();
  const response = await result;
  expect(response.status()).toBe(200);
  return response.json();
}
const waitPost = (page: Page, path: string) => page.waitForResponse(response =>
  response.request().method() === 'POST' && new URL(response.url()).pathname === path);

test('admin toggles MFA, sees the PIN choice and explicitly enrolls a new authenticator', async ({ page, context, request }) => {
  await context.route(url => url.origin !== ORIGIN, route => route.abort());
  const failures: string[] = [];
  page.on('pageerror', error => failures.push(error.message));
  const loginResponse = await request.post(login, { data: credentials });
  const { setupToken } = await loginResponse.json();
  const setup = await request.post(mfa + '/setup', { data: { setupToken } });
  const { secret } = await setup.json();
  expect(typeof secret).toBe('string');
  const activated = await request.post(mfa + '/enable', { data: { setupToken, code: await generate({ secret }) } });
  expect(activated.status()).toBe(200);
  await page.goto('/login');
  expect((await submitPassword(page)).mfaRequired).toBe(true);
  await page.locator('input[name="verificationCode"]').fill(await generate({ secret }));
  await page.locator('form.auth-body').getByRole('button', { name: /verify/i }).click();
  await expect(page).toHaveURL(/\/app\/admin$/);
  await page.goto('/app/settings');

  const policy = page.locator('section.card').filter({ has: page.getByRole('heading', { name: 'Organization-wide sign-in policy' }) });
  await policy.getByRole('button', { name: 'Disable MFA for everyone' }).click();
  await expect(policy.getByText(/Old enrollments will not reactivate/)).toBeVisible();
  await policy.getByLabel('Current password').fill(credentials.password);
  const turnedOff = waitPost(page, auth);
  await policy.getByRole('button', { name: 'Save policy' }).click();
  expect((await (await turnedOff).json()).mode).toBe('disabled');
  await expect(page).toHaveURL(/\/login$/);
  expect((await submitPassword(page)).accessToken).toBeTruthy();
  await expect(page.getByRole('link', { name: 'Set up a sign-in PIN' })).toBeVisible();
  await page.getByRole('button', { name: 'Continue without a PIN' }).click();
  await expect(page.getByRole('link', { name: 'Set up a sign-in PIN' })).toHaveCount(0);
  await page.goto('/app/settings');
  await expect(policy.getByText('MFA is disabled by your administrator.')).toBeVisible();

  await policy.getByRole('button', { name: 'Allow optional MFA' }).click();
  await expect(policy.getByText(/enrollments will not carry over/)).toBeVisible();
  await policy.getByLabel('Current password').fill(credentials.password);
  const turnedOn = waitPost(page, auth);
  await policy.getByRole('button', { name: 'Save policy' }).click();
  expect((await (await turnedOn).json()).mode).toBe('optional');

  const panel = page.locator('section.card').filter({ has: page.getByRole('heading', { name: 'Authenticator MFA' }) });
  await panel.getByRole('button', { name: 'Set up authenticator' }).click();
  await panel.getByLabel('Current password').fill(credentials.password);
  await panel.getByRole('button', { name: 'Set up authenticator' }).click();
  await expect(panel.getByText(/Open your authenticator app/)).toBeVisible();
  const replacement = (await panel.locator('code').textContent())?.trim() ?? '';
  expect(replacement).not.toBe(secret);
  await panel.getByLabel('Six-digit code').fill(await generate({ secret: replacement }));
  const enrolled = waitPost(page, auth + '/enable');
  await panel.getByRole('button', { name: 'Verify and enable MFA' }).click();
  expect((await enrolled).status()).toBe(200);
  await expect(page).toHaveURL(/\/login$/);
  expect((await submitPassword(page)).mfaRequired).toBe(true);
  await page.locator('input[name="verificationCode"]').fill(await generate({ secret: replacement }));
  await page.locator('form.auth-body').getByRole('button', { name: /verify/i }).click();
  await expect(page).toHaveURL(/\/app\/admin$/);
  expect(failures).toEqual([]);
});
