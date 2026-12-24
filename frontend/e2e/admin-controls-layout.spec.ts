import { test, expect, type Locator, type Page } from '@playwright/test';
import { adminContext, login, scenario } from './admin-fixtures';
import { expectNoOverflow } from './fixtures';

// Use only the disposable local administrator seeded by the Playwright fixture.
test.use({ trace: 'off', screenshot: 'off', video: 'off' });
const copy = {
  en: { directory: 'Organization directory', pending: 'Pending approvals', status: 'Status filter',
    accounts: 'Search accounts', placeholder: 'Name or email address', start: 'From date (UTC)', end: 'Before date (UTC)',
    apply: 'Apply filters', dateNote: 'Date boundaries use UTC. The end date is excluded.' },
  ar: { directory: 'دليل المؤسسات', pending: 'طلبات الموافقة', status: 'تصفية حسب الحالة',
    accounts: 'ابحث عن حساب', placeholder: 'الاسم أو البريد الإلكتروني', start: 'من تاريخ (UTC)', end: 'قبل تاريخ (UTC)',
    apply: 'تطبيق الفلاتر', dateNote: 'التواريخ حسب UTC، ولا يشمل البحث تاريخ النهاية.' },
};

// Coordinates relative to the page, not to a browser viewport that can move when a phone scrolls to a control.
async function positions(page: Page) {
  return page.locator('.orgs-toolbar button, .orgs-account-search .input, .orgs-account-search button').evaluateAll(elements => {
    const result: number[] = [];
    for (const element of elements) {
      const r = element.getBoundingClientRect();
      const parent = element.closest('.orgs-page')!.getBoundingClientRect();
      result.push(r.x - parent.x, r.y - parent.y, r.width, r.height);
    }
    return result;
  });
}
function assertStable(first: number[], next: number[]) {
  expect(next).toHaveLength(first.length);
  expect(Math.max(...next.map((v,i) => Math.abs(v-first[i]))), 'maximum control movement in CSS pixels').toBeLessThanOrEqual(1);
}
async function assertRow(controls: Locator) {
  const spread = await controls.evaluateAll(nodes => {
    const edges = nodes.map(node => node.getBoundingClientRect().bottom);
    return Math.max(...edges) - Math.min(...edges);
  });
  expect(spread, 'desktop form controls must share a baseline').toBeLessThanOrEqual(1);
}

for (const lang of ['en','ar'] as const) {
  test('stable admin tabs, filters, and date feedback: ' + lang, async ({ browser, baseURL }, info) => {
    test.setTimeout(100_000);
    const w=copy[lang];
    const { page, context }=await adminContext(browser,baseURL,info);
    try {
      await login(page,scenario(info.project.name).system,'/app/admin');
      await page.evaluate(value => localStorage.setItem('onemed.lang', value), lang);
      await page.goto('/app/admin/organizations?type=hospital&status=active');
      await expect(page.locator('html')).toHaveAttribute('dir', lang === 'en' ? 'ltr' : 'rtl');
      const filter=page.getByLabel(w.status,{exact:true});
      await expect(filter).toBeEnabled();
      await expect(filter).toHaveValue('active');
      await expect(page.getByRole('region',{name:w.directory,exact:true})).toHaveAttribute('aria-busy','false');
      await page.evaluate(async () => { await document.fonts.ready; });
      const directory=await positions(page);
      await page.getByRole('button',{name:w.pending,exact:true}).click();
      await expect(page.getByRole('region',{name:w.pending,exact:true})).toHaveAttribute('aria-busy','false');
      await expect(filter).toBeDisabled();
      await expect(filter).toHaveValue('pending');
      assertStable(directory,await positions(page));
      await expectNoOverflow(page);
      await page.getByRole('button',{name:w.directory,exact:true}).click();
      await expect(filter).toBeEnabled();
      await expect(filter).toHaveValue('active');
      assertStable(directory,await positions(page));

      await page.goto('/app/admin/users');
      const search=page.getByRole('searchbox',{name:w.accounts,exact:true});
      await expect(search).toHaveAttribute('placeholder',w.placeholder);
      await expect(page.locator('.platform-ops-filter-row--accounts .hint')).toHaveCount(0);
      if(info.project.name === 'desktop') await assertRow(page.locator('.platform-ops-filter-row--accounts :is(.input,button)'));
      await expectNoOverflow(page);

      await page.goto('/app/admin/audit');
      const from=page.getByLabel(w.start,{exact:true});
      const end=page.getByLabel(w.end,{exact:true});
      const apply=page.getByRole('button',{name:w.apply,exact:true});
      await expect(from).toHaveAccessibleDescription(w.dateNote);
      await expect(end).toHaveAccessibleDescription(w.dateNote);
      await expect(page.locator('.platform-ops-filter-row--audit .hint')).toHaveCount(0);
      if(info.project.name === 'desktop') await assertRow(page.locator('.platform-ops-filter-row--audit .input'));
      await from.fill('2026-01-16');
      await end.fill('2026-01-15');
      await apply.click();
      await expect(end).toHaveAttribute('aria-invalid','true');
      await expect(page.locator('.platform-ops-form [role=alert]')).toBeVisible();
      if(info.project.name === 'desktop') await assertRow(page.locator('.platform-ops-filter-row--audit .input'));
      await end.fill('2026-01-17');
      await Promise.all([page.waitForResponse(r => {
        const url=new URL(r.url());
        return url.pathname === '/api/admin/audit' && url.searchParams.get('from') === '2026-01-16' &&
          url.searchParams.get('until') === '2026-01-17' && r.ok();
      }), apply.click()]);
      await expectNoOverflow(page);
    } finally { await context.close(); }
  });
}
