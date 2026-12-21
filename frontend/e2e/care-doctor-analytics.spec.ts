import { test } from '@playwright/test';
import { adminContext, closeDrawerIfOpen, expectPage, fromPortal, login } from './admin-fixtures';
import { expect, expectNoOverflow } from './fixtures';
import { careActors, careLiveRecordTitle } from './care-journey-seed.mjs';
import {
  clinician, doctorAnalytics, doctorHome, expectedThirtyDayStats, observeCareBrowser, pairedSeries,
} from './care-analytics-fixtures';

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

test('doctor analytics shows consented, comparable evidence with exact statistics and isolated summary retry', async (
  { browser, baseURL }, info,
) => {
  test.setTimeout(105_000);
  const { context, page } = await adminContext(browser, baseURL, info);
  const monitor = observeCareBrowser(page);
  const summaryPath = '/api/analytics/dashboard/summary';
  let injected = false;
  try {
    await context.route(url => url.origin === baseURL && url.pathname === summaryPath, route => {
      if (route.request().method() !== 'POST' || injected) return route.continue();
      injected = true;
      return route.fulfill({ status: 503, json: { message: 'Synthetic one-off summary service interruption' } });
    });

    await login(page, clinician!, doctorHome);
    await fromPortal(page, doctorAnalytics);
    await expectPage(page, 'Clinical analytics');

    const patient = page.getByRole('combobox', { name: 'Consented patient', exact: true });
    await expect(patient).toHaveValue('');
    await expect(patient.getByRole('option', { name: careActors.measured.name, exact: true })).toHaveCount(1);
    await expect(patient.getByRole('option', { name: careActors.unconsented.name, exact: true })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'AI clinical summary', exact: true })).toHaveCount(0);
    await patient.selectOption({ label: careActors.measured.name });

    await page.getByRole('combobox', { name: 'Biomarker', exact: true }).selectOption({ label: 'HbA1c (%)' });
    await page.getByRole('combobox', { name: 'Period', exact: true }).selectOption({ label: '30 days' });

    const stats = page.locator('dl[aria-label="Statistics"]');
    const cell = (name: string) => stats.locator('div').filter({ has: page.getByText(name, { exact: true }) }).locator('dd');
    await expect(cell('n')).toHaveText(String(expectedThirtyDayStats.n));
    await expect(cell('Mean')).toHaveText(String(expectedThirtyDayStats.mean));
    await expect(cell('SD')).toHaveText(String(expectedThirtyDayStats.sd));
    const numeric = async (label: string) => Number(((await cell(label).textContent()) || '')
      .match(/[−+\-]?\d+(?:\.\d+)?/)?.[0].replace('−', '-'));
    await expect.poll(() => numeric('Slope/month')).toBeCloseTo(expectedThirtyDayStats.slope, 1);
    await expect.poll(() => numeric('Change %')).toBeCloseTo(expectedThirtyDayStats.change, 1);
    await expect(cell('Min–Max')).toHaveText(expectedThirtyDayStats.interval.join(' – '));

    const comparison = page.locator('section').filter({
      has: page.getByRole('heading', { name: 'Cross-date and institution comparison', exact: true }),
    });
    await comparison.getByRole('button', { name: 'View as table', exact: true }).click();
    const table = comparison.getByRole('table', { name: 'Cross-date and institution comparison', exact: true });
    const rows = table.locator('tbody tr');
    await expect(rows).toHaveCount(pairedSeries(30).length);
    const valueName = (value: number) => new RegExp('^(?:Value )?' + String(value).replaceAll('.', '\\.') + ' %$');
    for (const value of pairedSeries(30)) {
      await expect(table.getByRole('cell', { name: valueName(value) })).toBeVisible();
    }
    await expect(table.getByRole('cell', { name: /52 mmol\/mol/i })).toHaveCount(0);
    const source = rows.filter({ has: page.getByRole('cell', { name: valueName(8) }) });
    await expect(source.getByRole('cell', { name: /Cairo/ })).toBeVisible();
    await expect(source.getByRole('cell', { name: /^(?:Recorded reference range )?4 – 7 %$/ })).toBeVisible();
    await expect(table.getByRole('cell', { name: /Alexandria/ })).toHaveCount(1);
    await source.getByRole('button', { name: 'Open source record', exact: true }).click();
    const detail = page.getByRole('dialog', { name: 'Source record', exact: true });
    await expect(detail.getByRole('heading', { name: careLiveRecordTitle, exact: true })).toBeVisible();
    await expect(detail.getByRole('rowheader', { name: 'HbA1c', exact: true })).toBeVisible();
    await expect(page).toHaveURL(url => url.pathname === doctorAnalytics && !url.search && !url.hash);
    await expectNoOverflow(page);
    await closeDrawerIfOpen(page);

    const summary = page.locator('section').filter({ has: page.getByRole('heading', { name: 'AI clinical summary', exact: true }) });
    const summaryResponse = (status: number) => page.waitForResponse(response =>
      new URL(response.url()).pathname === summaryPath && response.request().method() === 'POST' && response.status() === status);
    const first = summaryResponse(503);
    await summary.getByRole('button', { name: 'Generate', exact: true }).click();
    monitor.expectSingleFixtureFailure(await first, summaryPath);
    const retry = summary.getByRole('button', { name: 'Retry', exact: true });
    await expect(retry).toBeVisible();
    await expect(cell('Mean')).toHaveText(String(expectedThirtyDayStats.mean));
    await expect(table).toBeVisible();
    const recovered = summaryResponse(200);
    await retry.click();
    const outcome = await (await recovered).json();
    expect(Boolean(outcome.dateRange?.from && outcome.dateRange?.to), 'Summary dates come from scoped evidence').toBe(true);
    expect(outcome.evidence?.some((item: { label?: string }) => /HbA1c/i.test(item.label ?? '')),
      'Recovered synthetic clinical summary has authored HbA1c evidence').toBe(true);
    await expect(summary.locator('.chat-sources').filter({ hasText: /^Evidence dates:/ })).toBeVisible();
    await expect(summary.getByText('Sources', { exact: true })).toBeVisible();
    await expect(summary.getByText(/not medical advice|verify against the source records/i)).toBeVisible();
    await expect(summary).not.toContainText(careActors.unconsented.name);
    await expectNoOverflow(page);
    expect(monitor.errors(), 'Unexpected live doctor analytics browser errors').toEqual([]);
  } finally {
    await context.close();
  }
});
