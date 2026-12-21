import { test } from '@playwright/test';
import { adminContext, closeDrawerIfOpen, expectPage, fromPortal, login } from './admin-fixtures';
import { expect, expectNoOverflow } from './fixtures';
import { careActors, careAlternate, careRange, careTrendFacts } from './care-journey-seed.mjs';
import {
  doctorAnalytics, observeCareBrowser, pairedSeries, patientAnalytics, patientHome,
  readDownload, verifyFhir, verifyPdf,
} from './care-analytics-fixtures';

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

test('patient analytics checks raw dated readings, confines medication scrolling, and exports private history', async (
  { browser, baseURL }, info,
) => {
  test.setTimeout(120_000);
  const { context, page } = await adminContext(browser, baseURL, info);
  const monitor = observeCareBrowser(page);
  const medicationPath = '/api/analytics/dashboard/medications';
  const historyPath = '/api/reports/dashboard-history';
  let injected = false;
  try {
    await context.route(url => url.origin === baseURL && url.pathname === medicationPath, route => {
      if (route.request().method() !== 'GET' || injected) return route.continue();
      injected = true;
      return route.fulfill({ status: 503, json: { message: 'Synthetic one-off medication read interruption' } });
    });
    await login(page, careActors.measured, patientHome);
    const medicationFailure = page.waitForResponse(response =>
      new URL(response.url()).pathname === medicationPath && response.status() === 503);
    await fromPortal(page, patientAnalytics);
    monitor.expectSingleFixtureFailure(await medicationFailure, medicationPath);
    await expectPage(page, 'Patient analytics');
    await expect(page.getByRole('heading', { name: /health score/i })).toHaveCount(0);

    const meds = page.getByRole('region', { name: 'Medication timeline', exact: true })
      .filter({ has: page.getByRole('heading', { name: 'Medication timeline', exact: true }) });
    const retry = meds.getByRole('button', { name: 'Retry', exact: true });
    await expect(meds.getByRole('alert')).toContainText('Could not load medication courses.');
    await expect(retry).toBeVisible();

    const pickPeriod = (name: string) => page.getByRole('radio', { name, exact: true }).check();
    const ranges = page.getByRole('checkbox', { name: 'Show reference ranges', exact: true });
    const lab = page.getByTestId('patient-lab-section');
    const pickMeasurement = lab.getByRole('combobox', { name: 'Choose a measurement', exact: true });
    const percentOption = pickMeasurement.getByRole('option', { name: /\(%\)$/ });
    const otherOption = pickMeasurement.getByRole('option', { name: /\(mmol\/mol\)$/ });
    const ring = page.getByTestId('range-overview-count');

    await expect(ranges).not.toBeChecked();
    await pickPeriod('30 days');
    await expect(percentOption).toHaveCount(1);
    await expect(otherOption).toHaveCount(1);
    await pickMeasurement.selectOption({ label: (await percentOption.textContent())!.trim() });
    const values = pairedSeries(30);
    const within = values.filter(value => value >= careRange.low && value <= careRange.high).length;
    await expect(ring).toHaveText(within + ' of ' + values.length);
    await expect(lab.getByTestId('lab-reference-band')).toHaveCount(0);
    await ranges.check();
    await expect(lab.getByTestId('lab-reference-band')).toBeVisible();
    await lab.getByRole('button', { name: 'View as table', exact: true }).click();
    const table = lab.getByRole('table');
    await expect(table.getByRole('columnheader', { name: 'Recorded limits', exact: true })).toBeVisible();
    const rows = table.locator('tbody tr');
    const valueCells = table.locator('td[data-label="Value"]');
    await expect(rows).toHaveCount(values.length);
    for (const value of values) {
      await expect(valueCells.getByText(value + ' %', { exact: true })).toBeVisible();
    }
    await expect(valueCells.getByText('52 mmol/mol', { exact: true })).toHaveCount(0);

    const recovered = page.waitForResponse(response =>
      new URL(response.url()).pathname === medicationPath && response.ok());
    await retry.click();
    await recovered;
    await expect(retry).toHaveCount(0);
    await expect(ring).toHaveText(within + ' of ' + values.length);
    await expect(rows).toHaveCount(values.length);

    for (const [period, days] of [['90 days', 90], ['1 year', 365], ['All', Infinity]] as const) {
      await pickPeriod(period);
      await expect(rows).toHaveCount(pairedSeries(days).length);
    }
    await expect(rows).toHaveCount(careTrendFacts.length);
    const comparison = page.getByTestId('patient-comparison-section');
    await comparison.getByRole('button', { name: 'View as table', exact: true }).click();
    await expect(comparison.locator('tbody tr')).toHaveCount(careTrendFacts.length);
    await pickMeasurement.selectOption({ label: (await otherOption.textContent())!.trim() });
    await expect(rows).toHaveCount(1);
    await expect(valueCells.getByText(careAlternate.value + ' ' + careAlternate.unit, { exact: true })).toBeVisible();
    await expect(comparison.locator('tbody tr')).toHaveCount(1);

    const bp = page.getByTestId('patient-bp-section');
    await expect(bp.getByRole('link', { name: '2025 AHA/ACC adult categories', exact: true })).toBeVisible();
    await bp.getByRole('button', { name: 'View as table', exact: true }).click();
    const bpTable = bp.getByRole('table', { name: 'Blood pressure tracker', exact: true });
    await expect(bpTable.getByRole('columnheader', { name: 'Systolic (mm Hg)', exact: true })).toBeVisible();
    await expect(bpTable.locator('td[data-label="Systolic"]').getByText('118', { exact: true })).toBeVisible();
    await expect(bpTable.locator('td[data-label="Diastolic"]').getByText('75', { exact: true })).toBeVisible();

    const viewport = meds.getByTestId('medication-gantt-scroll');
    await expect(viewport).toBeVisible();
    if (info.project.name === 'mobile') {
      const view = await viewport.evaluate(element => ({
        scrollable: element.scrollWidth > element.clientWidth,
        overflow: getComputedStyle(element).overflowX,
      }));
      expect(view.scrollable, 'Only the medication chart needs horizontal scrolling on this phone').toBe(true);
      expect(['auto', 'scroll']).toContain(view.overflow);
    }
    await expectNoOverflow(page);
    await meds.getByRole('button', { name: 'View medication table', exact: true }).click();
    const courses = meds.getByRole('table');
    await expect(courses.getByRole('rowheader', { name: 'Synthetic medication 1', exact: true })).toBeVisible();
    await expect(courses.getByRole('rowheader', { name: 'Synthetic medication 2', exact: true })).toBeVisible();
    await expect(courses.getByText('Active in the record', { exact: true })).toBeVisible();
    await expect(courses.getByText('Past in the record', { exact: true })).toBeVisible();

    const conditions = page.getByRole('region', { name: 'Conditions and allergies', exact: true });
    await expect(conditions.getByText('Synthetic monitored condition', { exact: true })).toBeVisible();
    await expect(conditions.getByText('To monitor (recorded)', { exact: true })).toBeVisible();
    await expect(conditions.getByText('Critical (recorded)', { exact: true })).toBeVisible();
    const visits = page.getByTestId('patient-visit-frequency-section');
    await visits.getByRole('combobox', { name: 'Group records by', exact: true }).selectOption({ label: 'Visit institution' });
    await visits.getByRole('button', { name: 'View as table', exact: true }).click();
    await expect(visits.getByRole('table').getByRole('columnheader', { name: /Alexandria/ })).toBeVisible();

    const timeline = page.getByRole('region', { name: 'Imaging and visits timeline', exact: true });
    const image = timeline.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Synthetic care imaging', exact: true }) });
    await expect(image.getByText('MRI', { exact: true })).toBeVisible();
    await image.getByRole('button', { name: 'Open source record', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Source record', exact: true })
      .getByRole('heading', { name: 'Synthetic care imaging', exact: true })).toBeVisible();
    await expect(page).toHaveURL(url => url.pathname === patientAnalytics && !url.search && !url.hash);
    await closeDrawerIfOpen(page);

    for (const [format, label, filename, mime, verify] of [
      ['pdf', 'Download history PDF', 'onemed-history.pdf', 'application/pdf', verifyPdf],
      ['fhir', 'Download history FHIR JSON', 'onemed-history.fhir.json', 'application/fhir+json', verifyFhir],
    ] as const) {
      const response = page.waitForResponse(value => new URL(value.url()).pathname === historyPath &&
        value.request().method() === 'POST');
      const file = page.waitForEvent('download');
      await page.getByRole('button', { name: label, exact: true }).click();
      const actual = await response;
      expect(actual.ok()).toBe(true);
      expect(actual.headers()['content-type']).toContain(mime);
      expect(actual.headers()['cache-control']).toMatch(/no-store/i);
      expect(actual.request().postDataJSON()).toEqual({ format });
      await verify(await readDownload(await file, filename));
    }

    const denied = await context.newPage();
    const deniedMonitor = observeCareBrowser(denied);
    await denied.goto(doctorAnalytics);
    await expect(denied.getByRole('heading', { name: 'Access not allowed', exact: true })).toBeVisible();
    await expect(denied.getByRole('heading', { name: 'Clinical analytics', exact: true })).toHaveCount(0);
    expect(deniedMonitor.errors(), 'Wrong-role analytics page browser errors').toEqual([]);
    await expectNoOverflow(page);
    expect(monitor.errors(), 'Unexpected live patient analytics browser errors').toEqual([]);
  } finally {
    await context.close();
  }
});
