import { randomInt, randomUUID } from 'node:crypto';
import { expect, expectNoOverflow, test } from './fixtures';

// Never alter a shared seeded login. Each project gets a unique synthetic patient.
test('a patient can enable a PIN in Settings, use it in Arabic, and turn it off', async ({ page, request, baseURL }) => {
  const origin = new URL(baseURL!);
  expect(['127.0.0.1', 'localhost']).toContain(origin.hostname);
  const email = 'pin-' + randomUUID() + '@synthetic.example';
  const password = 'Synthetic-Patient!Only';
  const pin = '07392815';
  const register = await request.post('/api/auth/register', {data:{
    nameEn:'Synthetic PIN Patient', nameAr:'مريض تجريبي', email,password,role:'patient',phone:'01000000001',
    emergencyContact:{name:'Synthetic Contact',phone:'01000000002',relationship:'family'},
    patient:{nationalId:'2900101'+String(randomInt(0,10_000_000)).padStart(7,'0'),
      dateOfBirth:'1990-01-01',gender:'female',city:'Alexandria'},
  }});
  expect(register.status()).toBe(201);
  expect((await register.json()).requiresOtp).toBe(false);
  async function enterPassword() {
    await page.locator('input[name="email"]').fill(email);
    await page.locator('input[name="password"]').fill(password);
    await page.locator('form button[type="submit"], form button.btn.primary').first().click();
  }
  async function confirmPatientDashboard(submit: () => Promise<void>, timeline: string) {
    // A route change alone doesn't prove the new session can read protected
    // data. Let those requests finish before interacting with another page.
    const endpoints = [/^\/api\/patients\/[^/]+$/, /^\/api\/records$/, /^\/api\/prescriptions$/, /^\/api\/notifications$/];
    const [completed] = await Promise.all([
      Promise.all(endpoints.map(path => page.waitForEvent('requestfinished', req => {
        const url = new URL(req.url());
        return req.method() === 'GET' && url.origin === origin.origin && path.test(url.pathname);
      }))),
      submit(),
    ]);
    for (const [index, req] of completed.entries()) {
      expect((await req.response())?.status(), `Protected dashboard read: ${endpoints[index]}`).toBe(200);
    }
    await expect(page).toHaveURL(/\/app\/patient$/);
    await expect(page.getByRole('heading', { name: timeline, exact: true })).toBeVisible();
  }

  async function openSettings(accountMenu: string, settings: string) {
    await page.getByRole('button', { name: accountMenu }).click();
    await page.getByRole('dialog').getByRole('link', { name: settings, exact: true }).click();
    await expect(page).toHaveURL(/\/app\/patient\/settings$/);
  }

  await page.goto('/login');
  await confirmPatientDashboard(enterPassword, 'Clinical Timeline');
  await openSettings('Account menu', 'Settings');
  await page.getByRole('button',{name:'Set up PIN'}).click();
  await page.getByLabel('Current password').fill(password);
  await page.getByLabel('New PIN',{exact:true}).fill(pin);
  await page.getByLabel('Confirm new PIN').fill(pin);
  await page.getByRole('button',{name:'Set up PIN'}).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByRole('button',{name:'العربية'}).click();
  await enterPassword();
  const field=page.locator('input[name="loginPin"]');
  await expect(field).toBeVisible();
  await expect(field).toHaveAttribute('type','password');
  await expect(field).toHaveAttribute('inputmode','numeric');
  await expect(page.locator('html')).toHaveAttribute('dir','rtl');
  await expectNoOverflow(page);
  await field.fill('٠٧٣٩٢٨١٥');
  await confirmPatientDashboard(() => page.getByRole('button',{name:'متابعة',exact:true}).click(), 'الجدول الزمني السريري');
  await openSettings('قائمة الحساب', 'الإعدادات');
  await page.getByRole('button',{name:'إيقاف الرمز السري'}).click();
  await page.locator('input[name="currentPassword"]').fill(password);
  await page.getByRole('button',{name:'إيقاف الرمز السري'}).click();
  await expect(page).toHaveURL(/\/login$/);
  await confirmPatientDashboard(enterPassword, 'الجدول الزمني السريري');
});
