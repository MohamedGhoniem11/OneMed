import { type Page } from '@playwright/test';
import { SYNTHETIC } from '../../scripts/seed.mjs';
import { expect, expectNoOverflow, test } from './fixtures';
import { fromPortal } from './admin-fixtures';

const roles = [
  { role: 'patient', home: '/app/patient', title: /Welcome back/i, nav: 'Medical Records', next: '/app/patient/records', nextTitle: /^Medical Records$/i },
  { role: 'doctor', home: '/app/doctor', title: /Good Morning/i, nav: 'Patients', next: '/app/doctor/patients', nextTitle: /^Patients$/i },
  { role: 'lab_staff', home: '/app/lab', title: /Lab Data Ingestion/i, nav: 'Medical Records', next: '/app/lab/history', nextTitle: /Lab Data Ingestion/i },
  { role: 'pharmacy', home: '/app/pharmacy', title: /Prescription Inbox/i, nav: 'Settings', next: '/app/pharmacy/profile', nextTitle: /^Settings$/i },
  { role: 'hospital_admin', home: '/app/hospital', title: /^Hospital overview$/i, nav: 'Staff', next: '/app/hospital/staff', nextTitle: /^Hospital staff$/i },
  { role: 'admin', home: '/app/admin', title: /^Platform overview$/i, nav: 'Users', next: '/app/admin/users', nextTitle: /^Platform users$/i },
] as const;

type Portal = typeof roles[number];

const patient = roles[0];
const navigation = (page: Page) => page.getByRole('navigation', { name: 'Primary navigation' });
const mainHeading = (page: Page, name: RegExp) => page.getByRole('main').getByRole('heading', { name, level: 1 });
const recordsRequest = (url: URL) => url.pathname === '/api/records';

async function login(page: Page, portal: Portal = patient) {
  const account = SYNTHETIC.users.find((user: { role: string }) => user.role === portal.role);
  if (!account) throw new Error(`Synthetic seed account for ${portal.role} is missing`);
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill(account.email);
  await page.getByLabel('Password', { exact: true }).fill(account.password);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${portal.home}$`));
  await expect(mainHeading(page, portal.title)).toBeVisible();
}

for (const portal of roles) {
  test(`${portal.role} logs in and opens a main portal page without overflow`, async ({ page }) => {
    await login(page, portal);
    await expectNoOverflow(page);
    if (portal.role === 'hospital_admin' || portal.role === 'admin') await fromPortal(page, portal.next);
    else await navigation(page).getByRole('link', { name: portal.nav, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${portal.next}$`));
    await expect(mainHeading(page, portal.nextTitle)).toBeVisible();
    await expectNoOverflow(page);
    await page.getByRole('button',{name:/Account menu/}).click();
    await page.getByRole('dialog').getByRole('link',{name:'Settings',exact:true}).click();
    await expect(page.getByRole('region',{name:'Password',exact:true})
      .getByRole('button',{name:'Change password',exact:true})).toBeVisible();
  });
}

test('loading skeleton appears while dashboard records are pending', async ({ page }) => {
  let resume!: () => void;
  const release = new Promise<void>(resolve => { resume = resolve; });
  await page.route(recordsRequest, async route => {
    await release;
    await route.continue();
  });
  try {
    await login(page);
    await expect(page.locator('.skeleton-card').first()).toBeVisible();
  } finally {
    resume();
  }
  await expect(page.locator('.skeleton-card')).toHaveCount(0);
  await expect(mainHeading(page, patient.title)).toBeVisible();
});

test('network failures do not blank the page', async ({ page }, testInfo) => {
  testInfo.annotations.push({ type: 'records-request-aborted' });
  const failedRequest = page.waitForEvent('requestfailed', request => recordsRequest(new URL(request.url())));
  await page.route(recordsRequest, route => route.abort());
  await login(page);
  await failedRequest;
  await expect(page.locator('.skeleton-card')).toHaveCount(0);
  await expect(mainHeading(page, patient.title)).toBeVisible();
});

test('expired session returns to login', async ({ page }) => {
  await login(page);
  await expect(page.locator('.skeleton-card')).toHaveCount(0);
  await page.evaluate(() => {
    const session = JSON.parse(localStorage.getItem('onemed.session') || '{}');
    session.expiresAt = new Date(Date.now() - 1000).toISOString();
    localStorage.setItem('onemed.session', JSON.stringify(session));
  });
  await page.goto('/app/patient/records');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText('Your session ended. Sign in again to continue.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Log in', exact: true })).toBeVisible();
});
