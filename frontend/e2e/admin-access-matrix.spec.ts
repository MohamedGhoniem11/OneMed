import { expect, test, type Page } from '@playwright/test';
import { adminContext, login, observeAdminBrowser, scenario } from './admin-fixtures';

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

const hospitalHome = '/app/hospital';
const platformHome = '/app/admin';
const hospital = [
  hospitalHome, hospitalHome + '/doctors', hospitalHome + '/patients', hospitalHome + '/departments',
  hospitalHome + '/staff', hospitalHome + '/audit', hospitalHome + '/settings',
  hospitalHome + '/connections', hospitalHome + '/analytics', hospitalHome + '/missing-page',
];
const platform = [
  platformHome, platformHome + '/organizations', platformHome + '/users', platformHome + '/audit',
  platformHome + '/integrations', platformHome + '/institutions', platformHome + '/pharmacies',
  platformHome + '/population', platformHome + '/reports', platformHome + '/missing-page',
];

function attemptsToLoadProtectedPages(page: Page, prefixes: string[]) {
  let count = 0;
  page.on('request', req => {
    const pathname = new URL(req.url()).pathname;
    if (prefixes.some(prefix => pathname === prefix || pathname.startsWith(prefix + '/'))) count++;
  });
  return () => count;
}

test('anonymous direct entry redirects all hospital and platform paths to sign-in without loading widgets', async (
  { browser, baseURL }, info,
) => {
  test.setTimeout(110_000);
  const { context, page } = await adminContext(browser, baseURL, info);
  const protectedLoads = attemptsToLoadProtectedPages(page, ['/api/hospital-admin', '/api/admin']);
  const monitor = observeAdminBrowser(page);
  try {
    for (const route of [...hospital, ...platform]) {
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      await expect(page, route).toHaveURL(url => url.pathname === '/login');
      await expect(page.getByRole('button', { name: 'Log in', exact: true })).toBeVisible();
    }
    expect(protectedLoads()).toBe(0);
    expect(monitor.errors()).toEqual([]);
  } finally {
    await context.close();
  }
});

test('the opposite administrator role cannot open any restricted admin path and own missing pages are friendly', async (
  { browser, baseURL }, info,
) => {
  test.setTimeout(135_000);
  const fixture = scenario(info.project.name);
  const audiences = [
    { actor: fixture.manager, home: hospitalHome, denied: platform, blockedApi: '/api/admin' },
    { actor: fixture.system, home: platformHome, denied: hospital, blockedApi: '/api/hospital-admin' },
  ];
  for (const audience of audiences) {
    const { context, page } = await adminContext(browser, baseURL, info);
    const protectedLoads = attemptsToLoadProtectedPages(page, [audience.blockedApi]);
    const monitor = observeAdminBrowser(page);
    try {
      await login(page, audience.actor, audience.home);
      await page.goto(audience.home + '/missing-page', { waitUntil: 'domcontentloaded' });
      await expect(page.getByRole('heading', { name: 'Page not found', exact: true })).toBeVisible();
      const back = page.getByRole('link', { name: 'Go to my overview', exact: true });
      await expect(back).toHaveAttribute('href', audience.home);
      for (const route of audience.denied) {
        await page.goto(route, { waitUntil: 'domcontentloaded' });
        await expect(page.getByRole('heading', { name: 'Access not allowed', exact: true }), route).toBeVisible();
        await expect(back).toHaveAttribute('href', audience.home);
        await expect(page.getByRole('navigation', { name: 'Primary navigation', exact: true })).toHaveCount(0);
      }
      expect(protectedLoads()).toBe(0);
      expect(monitor.errors()).toEqual([]);
    } finally {
      await context.close();
    }
  }
});
