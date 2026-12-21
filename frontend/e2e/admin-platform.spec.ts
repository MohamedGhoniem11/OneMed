import { test, type Page } from '@playwright/test';
import { expect, expectNoOverflow } from './fixtures';
import { adminContext, expectPage, fromPortal, login, observeAdminBrowser, scenario } from './admin-fixtures';

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

const home = '/app/admin';
const organizations = home + '/organizations';
const patientPrescriptions = '/app/patient/prescriptions';

test('platform pages show exact seeded governance counts and isolate a failed integration widget', async (
  { browser, baseURL }, info,
) => {
  test.setTimeout(110_000);
  const fixture = scenario(info.project.name);
  const admin = await adminContext(browser, baseURL, info);
  const monitor = observeAdminBrowser(admin.page);
  const healthPath = '/api/admin/integration-health';
  try {
    let failures = 0;
    await admin.context.route(url => url.origin === baseURL && url.pathname === healthPath, route => {
      if (failures++) return route.continue();
      return route.fulfill({ status: 503, json: { message: 'Synthetic temporary integration evidence failure' } });
    });
    const firstRead = admin.page.waitForResponse(response =>
      new URL(response.url()).pathname === healthPath && response.status() === 503);
    await login(admin.page, fixture.system, home);
    monitor.knownWidgetFixture(await firstRead);
    await expectPage(admin.page, 'Platform overview');
    const integration = admin.page.getByTestId('widget-platform-integrations');
    const orgs = admin.page.getByRole('region', { name: 'Organizations by type and status', exact: true });
    const retry = integration.getByRole('button', { name: 'Retry', exact: true });
    await expect(retry).toBeVisible();
    await orgs.getByRole('button', { name: 'View as table', exact: true }).click();
    const hospital = orgs.getByRole('row').filter({ has: admin.page.getByRole('rowheader', { name: 'Hospitals', exact: true }) });
    const active = hospital.locator('th,td').nth(1);
    await expect(active).toHaveText(String(fixture.activeHospitals));
    const recovered = admin.page.waitForResponse(response =>
      new URL(response.url()).pathname === healthPath && response.ok());
    await retry.click();
    await recovered;
    await expect(integration.getByText('Firebase Auth', { exact: true })).toBeVisible();
    await expect(retry).toHaveCount(0);
    await expect(active).toHaveText(String(fixture.activeHospitals));
    await expectNoOverflow(admin.page);

    for (const [route, heading] of [
      [organizations, 'Organizations'], [home + '/users', 'Platform users'],
      [home + '/audit', 'Audit and security'], [home + '/integrations', 'Integration status'],
    ]) {
      await fromPortal(admin.page, route);
      await expectPage(admin.page, heading);
      if (route === home + '/users') {
        await admin.page.getByLabel('Role', { exact: true }).selectOption('admin');
        await admin.page.getByLabel('Status', { exact: true }).selectOption('active');
        const accountSearch = admin.page.getByRole('main').getByRole('button', { name: 'Search', exact: true });
        await Promise.all([
          admin.page.waitForResponse(response =>
            new URL(response.url()).pathname === '/api/admin/accounts/search' &&
            response.request().method() === 'POST' &&
            response.request().postDataJSON()?.role === 'admin' && response.ok()),
          accountSearch.click(),
        ]);
        const rows = admin.page.getByTestId('platform-user-row');
        await expect(rows).toHaveCount(1);
        await expect(rows.first().getByRole('heading', { name: fixture.system.name, exact: true })).toBeVisible();
        await rows.first().getByRole('button', { name: 'View account', exact: true }).click();
        const account = admin.page.getByRole('dialog', { name: 'View account', exact: true });
        await expect(account.getByText('You cannot change your own role or status here.', { exact: true })).toBeVisible();
        await expect(account.getByRole('button', { name: 'Deactivate account', exact: true })).toBeDisabled();
        await expect(account.getByRole('button', { name: 'Create password reset link', exact: true })).toHaveCount(0);
        await expect(account.getByRole('button', { name: 'Assign organization admin', exact: true })).toHaveCount(0);
        await account.getByRole('button', { name: 'Close', exact: true }).last().click();
      }
      if (route === home + '/audit') {
        await expect(admin.page.getByRole('region', { name: 'Audit log', exact: true })).toBeVisible();
        await expect(admin.page.getByRole('button', { name: 'Download CSV', exact: true })).toBeEnabled();
        await admin.page.getByRole('button', { name: 'Security events', exact: true }).click();
        await expect(admin.page.getByRole('region', { name: 'Security events', exact: true })).toBeVisible();
        await expect(admin.page.getByRole('button', { name: 'Download CSV', exact: true })).toBeDisabled();
      }
      if (route === home + '/integrations') {
        await expect(admin.page.getByText('Configuration only', { exact: true })).toBeVisible();
        await expect(admin.page.getByText('Firebase Auth', { exact: true })).toBeVisible();
        const setup = admin.page.getByRole('region', { name: 'Provider permission checklist' });
        await setup.getByText('Push delivery', { exact: true }).click();
        await expect(setup.getByRole('link', { name: 'Provider guide: Push delivery' })).toBeVisible();
        // All viewport projects share one policy. Mutate only from one project;
        // the other viewports exercise the actual responsive setup page.
        if (info.project.name === 'desktop') {
          const panel = admin.page.getByRole('region', { name: 'Permission in OneMed' });
          const allow = panel.getByRole('button', { name: 'Allow device notifications', exact: true });
          await allow.click();
          await admin.page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
          await expect(panel.getByText('Blocked in OneMed', { exact: true })).toBeVisible();
          await allow.click();
          const confirm = () => Promise.all([
            admin.page.waitForResponse(r => new URL(r.url()).pathname === '/api/admin/integration-permissions/device-push'
              && r.request().method() === 'PATCH' && r.ok()),
            admin.page.getByRole('dialog').getByRole('button', { name: 'Confirm change', exact: true }).click(),
          ]);
          await confirm();
          await expect(panel.getByText('Allowed in OneMed', { exact: true })).toBeVisible();
          await admin.page.reload();
          await panel.getByRole('button', { name: 'Block device notifications', exact: true }).click();
          await confirm();
          await expect(panel.getByText('Blocked in OneMed', { exact: true })).toBeVisible();
        }
      }
      await expectNoOverflow(admin.page);
    }
    expect(monitor.errors(), 'Only the single confirmed integration fixture failure is expected').toEqual([]);
  } finally {
    await admin.context.close();
  }
});

async function browsePatientDirectory(page: Page) {
  if (new URL(page.url()).pathname !== patientPrescriptions) {
    await fromPortal(page, patientPrescriptions);
  }
  const menuResponse = page.waitForResponse(response =>
    new URL(response.url()).pathname === '/api/fulfillment/pharmacies' && response.ok());
  const unassigned = page.getByTestId('prescription-card').filter({ hasText: 'Amlodipine' });
  await unassigned.getByRole('link', { name: 'Browse pharmacies', exact: true }).click();
  await menuResponse;
  await expect(page.getByRole('heading', { name: 'Select a Pharmacy', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'MediCare Plus Pharmacy', exact: true })).toBeVisible();
}

test('approval and permission edits are real, then suspension removes the pharmacy from a normal patient menu', async (
  { browser, baseURL }, info,
) => {
  test.setTimeout(135_000);
  const fixture = scenario(info.project.name);
  const admin = await adminContext(browser, baseURL, info);
  const patient = await adminContext(browser, baseURL, info);
  const adminErrors = observeAdminBrowser(admin.page);
  const patientErrors = observeAdminBrowser(patient.page);
  const name = fixture.pharmacy.name;
  try {
    await login(admin.page, fixture.system, home);
    await login(patient.page, fixture.patient, '/app/patient');
    await browsePatientDirectory(patient.page);
    const partnerCard = patient.page.getByRole('heading', { name, exact: true });
    await expect(partnerCard).toHaveCount(0);

    await fromPortal(admin.page, organizations);
    const pharmacyTab = admin.page.getByRole('button', { name: 'Pharmacies', exact: true });
    const approvalsTab = admin.page.getByRole('button', { name: 'Pending approvals', exact: true });
    const touch = await admin.page.evaluate(() => navigator.maxTouchPoints > 0);
    if (touch) await pharmacyTab.tap();
    else await pharmacyTab.click();
    await expect(pharmacyTab).toHaveAttribute('aria-pressed', 'true');
    if (touch) await approvalsTab.tap();
    else await approvalsTab.click();
    await expect(approvalsTab).toHaveAttribute('aria-pressed', 'true');
    await expect(pharmacyTab).toHaveAttribute('aria-pressed', 'true');
    const queue = admin.page.getByRole('region', { name: 'Pending approvals', exact: true });
    await queue.getByRole('button', { name: 'Approve ' + name, exact: true }).click();
    const approval = admin.page.getByRole('dialog', { name: 'Approve: ' + name, exact: true });
    await expect(approval.getByText(/once it is active/i)).toBeVisible();
    await approval.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(approval).toHaveCount(0);
    await admin.page.getByRole('button', { name: 'Organization directory', exact: true }).click();
    const registry = admin.page.getByRole('region', { name: 'Organization directory', exact: true });
    const suspend = registry.getByRole('button', { name: 'Suspend ' + name, exact: true });
    await expect(suspend).toBeVisible();
    await browsePatientDirectory(patient.page);
    await expect(partnerCard).toBeVisible();

    const permissions = registry.getByRole('button', { name: 'Permissions for ' + name, exact: true });
    await permissions.click();
    const editor = admin.page.getByRole('dialog', { name: 'Permissions: ' + name, exact: true });
    const canManage = editor.getByRole('checkbox', { name: 'Manage staff', exact: true });
    await expect(canManage).not.toBeChecked();
    await canManage.check();
    await editor.getByLabel('Maximum staff', { exact: true }).fill('7');
    await editor.getByRole('button', { name: 'Save permissions', exact: true }).click();
    await expect(editor).toHaveCount(0);
    await permissions.click();
    await expect(canManage).toBeChecked();
    await expect(editor.getByLabel('Maximum staff', { exact: true })).toHaveValue('7');
    await editor.getByRole('button', { name: 'Cancel', exact: true }).click();

    await suspend.click();
    const suspension = admin.page.getByRole('dialog', { name: 'Suspend: ' + name, exact: true });
    await expect(suspension.getByText(/disappears from patient selection/i)).toBeVisible();
    await suspension.getByRole('button', { name: 'Suspend', exact: true }).click();
    await expect(suspension).toHaveCount(0);
    await expect(registry.getByRole('button', { name: 'Reactivate ' + name, exact: true })).toBeVisible();
    await browsePatientDirectory(patient.page);
    await expect(partnerCard).toHaveCount(0);
    await expectNoOverflow(patient.page);
    await expectNoOverflow(admin.page);
    expect(adminErrors.errors(), 'Platform lifecycle browser errors').toEqual([]);
    expect(patientErrors.errors(), 'Patient directory browser errors').toEqual([]);
  } finally {
    await Promise.all([admin.context.close(), patient.context.close()]);
  }
});
