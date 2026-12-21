import { test, type Page } from '@playwright/test';
import { SYNTHETIC } from '../../scripts/seed.mjs';
import { adminContext, closeDrawerIfOpen, expectPage, fromPortal, login } from './admin-fixtures';
import { clinician, doctorAnalytics, doctorHome, observeCareBrowser, patientAnalytics, patientHome } from './care-analytics-fixtures';
import { releaseLabActors, releaseLabFacts as facts } from './care-journey-seed.mjs';
import { expect, expectNoOverflow } from './fixtures';

const labHome = '/app/lab';
const patientRecords = '/app/patient/records';
const laboratory = SYNTHETIC.users.find((profile: { uid: string }) => profile.uid === 'user_lab_staff');

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

function statisticsCount(page: Page) {
  return page.locator('dl[aria-label="Statistics"]').locator('div')
    .filter({ has: page.getByText('n', { exact: true }) }).locator('dd');
}

test('lab upload stays private pending review, then updates the patient and consented clinician dashboards', async (
  { browser, baseURL }, info,
) => {
  test.setTimeout(115_000);
  const subject = releaseLabActors[info.project.name];
  if (!laboratory || !clinician || !subject) throw new Error('Isolated lab browser actors missing.');
  const lab = await adminContext(browser, baseURL, info);
  const patient = await adminContext(browser, baseURL, info);
  const doctor = await adminContext(browser, baseURL, info);
  const actors = [lab, patient, doctor];
  const diagnostics = actors.map(actor => observeCareBrowser(actor.page));
  const observedAt = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
  const draftPath = '/api/records/ingest';
  try {
    await login(lab.page, laboratory, labHome);
    await expectPage(lab.page, 'Lab Data Ingestion');
    const upload = lab.page.getByRole('tabpanel');
    await upload.getByLabel('Patient', { exact: true }).selectOption({ label: subject.name });
    await upload.getByLabel('Browse Files', { exact: true }).setInputFiles({
      name: 'synthetic-release-lab.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ type: 'lab', title: facts.title, observedAt, values: [{
        name: facts.name, value: facts.extractedValue, unit: facts.unit,
        referenceLow: facts.low, referenceHigh: facts.high,
      }] })),
    });
    const [incoming] = await Promise.all([
      lab.page.waitForResponse(response => new URL(response.url()).pathname === draftPath && response.request().method() === 'POST'),
      upload.getByRole('button', { name: 'Upload', exact: true }).click(),
    ]);
    expect(incoming.status()).toBe(201);
    const { record } = await incoming.json();
    expect(record?.lifecycle).toBe('manual_review');
    expect(typeof record?.id).toBe('string');
    expect(record?.reviewed).toBe(false);
    const review = lab.page.getByRole('tabpanel');
    await expect(review.getByRole('heading', { name: 'Data Verification', exact: true })).toBeVisible();
    await expect(review.getByLabel('Value', { exact: true })).toHaveValue(String(facts.extractedValue));

    await login(patient.page, subject, patientHome);
    await fromPortal(patient.page, '/app/patient/consents');
    await expectPage(patient.page, 'Data Privacy & Consents');
    const consents = patient.page.getByRole('table', { name: 'Consents', exact: true });
    for (const grantee of ['Doctor', 'Institution']) {
      const grant = consents.getByRole('row').filter({
        has: patient.page.getByText(grantee, { exact: true }),
      });
      // Check the whole visible permission list, not the server's internal scope key.
      await expect(grant.locator('.patient-scope-list li')).toHaveText(
        grantee === 'Doctor' ? ['Demographics', 'Medical records'] : ['Medical records'],
      );
      await expect(grant.getByText('Active', { exact: true })).toBeVisible();
      await expect(grant.getByRole('button', { name: 'Revoke', exact: true })).toBeVisible();
    }
    await fromPortal(patient.page, patientRecords);
    await expect(patient.page.getByText(facts.initialTitle, { exact: true })).toBeVisible();
    await expect(patient.page.getByText(facts.title, { exact: true })).toHaveCount(0);
    await fromPortal(patient.page, patientAnalytics);
    await expect(patient.page.getByTestId('range-overview-count')).toHaveText('0 of 1');

    await login(doctor.page, clinician, doctorHome);
    await fromPortal(doctor.page, doctorAnalytics);
    await expectPage(doctor.page, 'Clinical analytics');
    const pick = doctor.page.getByRole('combobox', { name: 'Consented patient', exact: true });
    await pick.selectOption({ label: subject.name });
    await expect(statisticsCount(doctor.page)).toHaveText('1');

    await review.getByLabel('Date', { exact: true }).fill(observedAt);
    await review.getByLabel('Value', { exact: true }).fill(String(facts.verifiedValue));
    const refresh = lab.page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.pathname === '/api/records' && !url.searchParams.has('lifecycle')
        && response.request().method() === 'GET';
    }, { timeout: 15_000 });
    const [published, listing] = await Promise.all([
      lab.page.waitForResponse(response => (
        new URL(response.url()).pathname === '/api/records/' + record.id + '/review'
        && response.request().method() === 'PATCH'
      )),
      refresh,
      review.getByRole('button', { name: 'Confirm & Link to Patient', exact: true }).click(),
    ]);
    expect(published.status()).toBe(200);
    expect(listing.status()).toBe(200);
    // Prove this ordinary entry point in addition to the publication request;
    // the browser may stay on Verification until its concurrent lists settle.
    const recordsTab = lab.page.getByRole('tab', { name: 'Medical Records', exact: true });
    await expect.poll(async () => {
      const selected = await recordsTab.getAttribute('aria-selected');
      if (selected !== 'true') await recordsTab.click();
      return recordsTab.getAttribute('aria-selected');
    }).toBe('true');
    const ownLabRow = lab.page.getByRole('tabpanel').getByRole('row').filter({
      has: lab.page.getByText(subject.name, { exact: true }),
    });
    await expect(ownLabRow.getByText(facts.title, { exact: true })).toBeVisible();
    await expectNoOverflow(lab.page);

    await fromPortal(patient.page, patientRecords);
    const publishedRow = patient.page.getByRole('row').filter({
      has: patient.page.getByText(facts.title, { exact: true }),
    });
    await expect(publishedRow).toContainText(facts.name + ': ' + facts.verifiedValue + ' ' + facts.unit);
    await expect(publishedRow).not.toContainText(String(facts.extractedValue));
    await fromPortal(patient.page, patientAnalytics);
    await expect(patient.page.getByTestId('range-overview-count')).toHaveText('1 of 2');
    const trend = patient.page.getByTestId('patient-lab-section');
    await trend.getByRole('button', { name: 'View as table', exact: true }).click();
    await expect(trend.getByRole('table').locator('td[data-label="Value"]')
      .getByText(facts.verifiedValue + ' ' + facts.unit, { exact: true })).toBeVisible();
    await expectNoOverflow(patient.page);

    // Reopen the same authorized chart without assuming cross-session push.
    await pick.selectOption({ value: '' });
    await pick.selectOption({ label: subject.name });
    await expect(statisticsCount(doctor.page)).toHaveText('2');
    const comparison = doctor.page.locator('section').filter({
      has: doctor.page.getByRole('heading', { name: 'Cross-date and institution comparison', exact: true }),
    });
    await comparison.getByRole('button', { name: 'View as table', exact: true }).click();
    const after = comparison.getByRole('table').getByRole('row').filter({
      has: doctor.page.getByRole('cell', { name: /^(?:Value )?6\.4 %$/ }),
    });
    await expect(after).toHaveCount(1);
    await after.getByRole('button', { name: 'Open source record', exact: true }).click();
    const source = doctor.page.getByRole('dialog', { name: 'Source record', exact: true });
    await expect(source.getByText(facts.title, { exact: true })).toBeVisible();
    await closeDrawerIfOpen(doctor.page);
    await expectNoOverflow(doctor.page);

    for (const diagnostic of diagnostics) expect(diagnostic.errors()).toEqual([]);
  } finally {
    await Promise.all(actors.map(actor => actor.context.close()));
  }
});
