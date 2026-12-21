import { test, type Page } from '@playwright/test';
import { expect, expectNoOverflow } from './fixtures';
import { adminContext, closeDrawerIfOpen, expectPage, fromPortal, login, observeAdminBrowser, scenario } from './admin-fixtures';

// Manual contexts close before Playwright can capture any invitation DOM.
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

const home = '/app/hospital';
const doctors = home + '/doctors';
const patients = home + '/patients';

function details(page: Page, name: string) {
  return page.getByRole('button', { name: 'View details: ' + name, exact: true });
}

async function searchPatients(page: Page, name: string) {
  await page.getByRole('searchbox', { name: 'Search patients', exact: true }).fill(name);
  await page.getByRole('button', { name: 'Apply filters', exact: true }).click();
  await expect(details(page, name)).toBeVisible();
}

test('hospital pages stay role-scoped and display the published roster count', async ({ browser, baseURL }, info) => {
  test.setTimeout(105_000);
  const fixture = scenario(info.project.name);
  const own = await adminContext(browser, baseURL, info);
  const monitor = observeAdminBrowser(own.page);
  try {
    await login(own.page, fixture.manager, home);
    await expectPage(own.page, 'Hospital overview');
    await expect(own.page.getByTestId('metric-hospital-roster')).toContainText(new RegExp('\\b' + fixture.rosterCount + '\\b'));
    const records = own.page.getByRole('region', { name: 'Records and visits by month', exact: true });
    await expect(records).toBeVisible();
    await records.getByRole('button', { name: 'View as table', exact: true }).click();
    await expect(records.getByRole('table')).toBeVisible();
    await own.page.getByRole('combobox', { name: 'Trend range', exact: true }).selectOption({ label: 'Last 3 periods' });
    const monthRows = records.getByRole('table').getByRole('row');
    await expect(monthRows).toHaveCount(4);
    if (fixture.currentRecords !== null) {
      await expect(monthRows.last().getByRole('cell').first()).toHaveText(String(fixture.currentRecords));
    }
    await expectNoOverflow(own.page);

    for (const [route, heading] of [
      [doctors, 'Doctors'], [patients, 'Patient roster'],
      [home + '/departments', 'Departments'], [home + '/staff', 'Hospital staff'],
      [home + '/audit', 'Hospital audit'], [home + '/settings', 'Hospital profile'],
    ]) {
      await fromPortal(own.page, route);
      await expectPage(own.page, heading);
      if (route === patients) {
        await expect(details(own.page, fixture.affected.name)).toBeVisible();
        await expect(details(own.page, fixture.peerPatient.name)).toHaveCount(0);
      }
      const content = own.page.getByRole('main');
      if (route === home + '/departments') {
        await expect(content.getByText('Internal Medicine', { exact: true })).toBeVisible();
      } else if (route === home + '/staff') {
        await expect(content.getByText('Your account', { exact: true })).toBeVisible();
        await expect(content.getByText(fixture.manager.name, { exact: false })).toBeVisible();
      } else if (route === home + '/audit') {
        await expect(content.getByLabel('Audit action', { exact: true })).toBeVisible();
      } else if (route === home + '/settings') {
        await expect(content.getByRole('button', { name: 'Edit profile', exact: true })).toBeEnabled();
      }
      await expectNoOverflow(own.page);
    }

    const denied = await own.context.newPage();
    const deniedMonitor = observeAdminBrowser(denied);
    await denied.goto('/app/admin/users');
    await expect(denied.getByRole('heading', { name: 'Access not allowed', exact: true })).toBeVisible();
    await expect(denied.getByRole('heading', { name: 'Platform users', exact: true })).toHaveCount(0);
    expect(deniedMonitor.errors(), 'Cross-role route must not request protected content').toEqual([]);

    if (info.project.name === 'desktop') {
      const peer = await adminContext(browser, baseURL, info);
      const peerMonitor = observeAdminBrowser(peer.page);
      try {
        await login(peer.page, fixture.peerManager, home);
        await fromPortal(peer.page, patients);
        await expect(details(peer.page, fixture.peerPatient.name)).toBeVisible();
        await expect(details(peer.page, fixture.affected.name)).toHaveCount(0);
        // Identical safe browser URL; the current actor, not a URL selector,
        // determines which legitimate hospital roster is available.
        const ordinaryPeerRoute = new URL(peer.page.url()).pathname;
        await fromPortal(own.page, ordinaryPeerRoute);
        await expect(details(own.page, fixture.affected.name)).toBeVisible();
        await expect(details(own.page, fixture.peerPatient.name)).toHaveCount(0);
        expect(peerMonitor.errors(), 'Other hospital browser errors').toEqual([]);
      } finally {
        await peer.context.close();
      }
    }
    expect(monitor.errors(), 'Hospital page/browser errors').toEqual([]);
  } finally {
    await own.context.close();
  }
});

test('hospital doctor invitation is accepted and an existing doctor is reassigned before deactivation', async (
  { browser, baseURL }, info,
) => {
  test.setTimeout(150_000);
  const fixture = scenario(info.project.name);
  const owner = await adminContext(browser, baseURL, info);
  const recipient = await adminContext(browser, baseURL, info);
  const ownerErrors = observeAdminBrowser(owner.page);
  const recipientErrors = observeAdminBrowser(recipient.page);
  const newEmail = 'browser.invited.' + info.project.name + '@example.com';
  const newPassword = 'Synthetic!AdminBrowser-' + info.project.name;
  const newName = 'Browser Invited Doctor ' + info.project.name;
  let opaque: string | undefined;
  try {
    await owner.page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (value: string) => { Reflect.set(window, '__oneMedSyntheticClipboard', value); } },
      });
    });
    await login(owner.page, fixture.manager, home);
    await fromPortal(owner.page, doctors);
    await owner.page.getByRole('button', { name: 'Add doctor', exact: true }).click();
    const invite = owner.page.getByRole('dialog');
    await invite.getByLabel('Full name', { exact: true }).fill(newName);
    await invite.getByLabel('Email address', { exact: true }).fill(newEmail);
    await invite.getByLabel('Specialty', { exact: true }).fill('General practice');
    await invite.getByLabel('License number', { exact: true }).fill('PW-ADMIN9-' + info.project.name.toUpperCase());
    await invite.getByRole('button', { name: 'Create invitation', exact: true }).click();
    await expect(owner.page.getByRole('heading', { name: 'Invitation ready', exact: true })).toBeVisible();
    await owner.page.getByRole('button', { name: 'Copy invitation link', exact: true }).click();
    await expect.poll(() => owner.page.evaluate(() => Boolean(Reflect.get(window, '__oneMedSyntheticClipboard')))).toBe(true);
    const copied = String(await owner.page.evaluate(() => Reflect.get(window, '__oneMedSyntheticClipboard')));
    const origin = new URL(owner.page.url()).origin;
    expect(URL.canParse(copied, origin), 'A private invitation was copied').toBe(true);
    const issued = new URL(copied, origin);
    opaque = new URLSearchParams(issued.hash.slice(1)).get('token') ?? undefined;
    expect(issued.origin === origin && issued.pathname === '/accept-invite' && !issued.search && Boolean(opaque),
      'The one-time value exists only in the same-origin invitation fragment').toBe(true);
    await owner.page.getByRole('button', { name: 'Done', exact: true }).click();
    await owner.page.evaluate(() => { Reflect.deleteProperty(window, '__oneMedSyntheticClipboard'); });

    await recipient.page.evaluate(url => { window.setTimeout(() => window.location.replace(url), 0); }, issued.href);
    await expectPage(recipient.page, 'Set your password');
    expect(new URL(recipient.page.url()).hash === '', 'Invitation fragment cleared before form use').toBe(true);
    await recipient.page.getByLabel('New password', { exact: true }).fill(newPassword);
    await recipient.page.getByLabel('Confirm password', { exact: true }).fill(newPassword);
    await recipient.page.getByRole('button', { name: 'Accept invitation', exact: true }).click();
    await recipient.page.getByRole('link', { name: 'Sign in', exact: true }).click();
    await login(recipient.page, { email: newEmail, password: newPassword }, '/app/doctor');
    await expectPage(recipient.page, 'Professional verification pending');

    // The invite does not verify professional standing. Use a different
    // already verified doctor and same-hospital replacement for disposition.
    await details(owner.page, fixture.doctor.name).click();
    await owner.page.getByRole('dialog').getByRole('button', { name: 'Deactivate', exact: true }).click();
    await expect(owner.page.getByText(/signed out and cannot sign in while inactive/i)).toBeVisible();
    const confirm = owner.page.getByRole('button', { name: 'Confirm deactivation', exact: true });
    await expect(confirm).toBeDisabled();
    await owner.page.getByRole('radio', { name: 'Reassign to another doctor', exact: true }).check();
    await owner.page.getByLabel('Replacement doctor', { exact: true }).selectOption(fixture.replacement.uid);
    await confirm.click();
    await expect(owner.page.getByRole('dialog')).toHaveCount(0);

    await fromPortal(owner.page, patients);
    await searchPatients(owner.page, fixture.affected.name);
    await details(owner.page, fixture.affected.name).click();
    const placement = owner.page.getByRole('dialog');
    await expect(placement.getByText(fixture.replacement.name, { exact: true })).toBeVisible();
    await expect(placement.getByText(/only hospital roster information/i)).toBeVisible();
    await expect(placement.getByText('Hypertension', { exact: true })).toHaveCount(0);
    await expectNoOverflow(owner.page);
    await closeDrawerIfOpen(owner.page);

    await fromPortal(owner.page, doctors);
    await owner.page.getByLabel('Status', { exact: true }).selectOption({ label: 'Inactive' });
    await owner.page.getByRole('button', { name: 'Apply filters', exact: true }).click();
    await details(owner.page, fixture.doctor.name).click();
    await owner.page.getByRole('dialog').getByRole('button', { name: 'Reactivate', exact: true }).click();
    await expect(owner.page.getByText(/previous sessions and patient assignments are not restored/i)).toBeVisible();
    await owner.page.getByRole('button', { name: 'Confirm reactivation', exact: true }).click();
    await expect(owner.page.getByRole('dialog')).toHaveCount(0);
    await expect(details(owner.page, fixture.doctor.name)).toHaveCount(0);
    await expectNoOverflow(owner.page);

    expect(ownerErrors.errors(opaque), 'Hospital lifecycle browser errors').toEqual([]);
    expect(recipientErrors.errors(opaque), 'Invitation recipient browser errors').toEqual([]);
  } finally {
    await Promise.all([owner.context.close(), recipient.context.close()]);
  }
});
