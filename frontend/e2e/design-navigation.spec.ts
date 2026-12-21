import type { Locator, Page } from '@playwright/test';
import { SYNTHETIC } from '../../scripts/seed.mjs';
import { login } from './admin-fixtures';
import { expect, expectNoOverflow, test } from './fixtures';

// Only app navigation after synthetic sign-in is in scope; persist no fixture password.
test.use({ trace:'off', screenshot:'off', video:'off', reducedMotion:'reduce' });

const patient = SYNTHETIC.users.find((user:{ role:string }) => user.role === 'patient');
const patientHome = '/app/patient';
const recordsRoute = '/app/patient/records';
const enNav = 'Primary navigation';
const arNav = 'التنقل الرئيسي';
const enRecords = 'Medical Records';
const arRecords = 'السجلات الطبية';

function navigation(page:Page, name:string) {
  return page.getByRole('navigation', { name, exact:true }).filter({ visible:true });
}

async function expectNoRawPaths(container:Locator) {
  expect(await container.innerText()).not.toMatch(/(?:^|\s)\/app(?:\/|\b)/);
}

async function expectKeyboardPalette(page:Page, language:'en'|'ar') {
  const search = language === 'en' ? 'Search' : 'بحث';
  const title = language === 'en' ? 'Quick navigation' : 'التنقل السريع';
  const trigger = page.getByRole('button',{ name:search, exact:true })
    .and(page.locator('button[aria-haspopup=dialog]')).filter({ visible:true });
  await expect(trigger).toBeVisible();
  await expect(trigger).toHaveAttribute('aria-expanded','false');
  await trigger.focus();
  await page.keyboard.press('Enter');
  const palette = page.getByRole('dialog',{ name:title, exact:true });
  await expect(palette).toBeVisible();
  await expect(palette.getByRole('textbox')).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded','true');
  await expectNoRawPaths(palette);
  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();
  await expect(trigger).toHaveAttribute('aria-expanded','false');
  await expect(trigger).toBeFocused();
}

async function expectSingleLineLabels(container:Locator) {
  const labels = container.locator('[data-nav-label]').filter({ visible:true });
  expect(await labels.count(), 'Instrumented visible navigation labels').toBeGreaterThan(0);
  const measurement = await labels.evaluateAll(nodes => nodes.map(node => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const lines = new Set(Array.from(range.getClientRects()).filter(rect=>rect.width > 0 && rect.height > 0)
      .map(rect=>Math.round(rect.top)));
    return { lines:lines.size, overflow:node.scrollWidth > node.clientWidth + 2 };
  }));
  expect(measurement.every(label=>label.lines === 1 && !label.overflow), 'Visible label must fit on one line').toBe(true);
}

async function expectTabletRail(container:Locator, recordsName:string) {
  await expect(container).toHaveClass(/\brail-nav\b/);
  await expect(container.locator('[data-nav-label]').filter({ visible:true })).toHaveCount(0);
  const item = container.getByRole('link',{name:recordsName,exact:true});
  await expect(item).toBeVisible();
  await item.focus();
  await expect(item).toBeFocused();
  const tooltip = item.locator('.rail-tip');
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toHaveText(recordsName);
}

async function expectPhoneTargetsAndSheet(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  const nav = navigation(page, arNav);
  await expect(nav).toHaveClass(/\btabbar\b/);
  await expectSingleLineLabels(nav);
  await expectNoOverflow(page);

  const chrome = page.locator('.topbar :is(.icon-btn, .avatar-btn, .emergency-btn, .back-btn), .tabbar-link')
    .filter({ visible: true });
  const targets = await chrome.evaluateAll(nodes => nodes.map(node => {
    const { width, height } = node.getBoundingClientRect();
    return [width, height];
  }));
  expect(targets.length).toBeGreaterThan(5);
  expect(targets.every(([w,h]) => w >= 44 && h >= 44), 'Shared app and dock controls meet the 44px touch floor').toBe(true);

  const dialogTrigger = page.locator('.shell-search-trigger').filter({ visible: true });
  await dialogTrigger.focus();
  await page.keyboard.press('Enter');
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  const input = sheet.getByRole('textbox');
  await expect(input).toBeFocused();
  expect(await input.evaluate(field => parseFloat(getComputedStyle(field).fontSize))).toBeGreaterThanOrEqual(16);
  expect(await sheet.evaluate(node => {
    const box = node.getBoundingClientRect();
    return box.top >= 0 && box.left >= 0 && box.right <= innerWidth + 1 && Math.abs(box.bottom - innerHeight) <= 2;
  }), 'Search opens as an in-viewport bottom sheet in portrait and landscape').toBe(true);
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(dialogTrigger).toBeFocused();
}

test('patient shell is keyboard-operable and changes Arabic direction without changing role navigation', async ({ page, browserName }, info) => {
  if (!patient) throw new Error('Missing local synthetic patient fixture.');
  await login(page, patient, patientHome);

  await page.goto(patientHome);
  const skip = page.getByRole('link', { name:'Skip to main content', exact:true });
  await expect(skip).toHaveAttribute('href','#main-content');
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
  if (browserName === 'webkit' && !(await skip.evaluate(node=>node===document.activeElement))) {
    // WebKit emulates Safari's keyboard-link traversal preference separately
    // from page affordances. Check keyboard activation explicitly and don't
    // report native sequential traversal as verified in this browser profile.
    info.annotations.push({ type:'keyboard-traversal-not-verified', description:'WebKit did not reach the skip link from the initial Tab sequence.' });
    console.log('WebKit: native skip-link traversal not verified; testing keyboard activation from explicit focus.');
    expect(await skip.evaluate(node=>(node as HTMLElement).tabIndex)).toBe(0);
    await skip.focus();
  }
  await expect(skip).toBeFocused();
  const skipTarget = await skip.boundingBox();
  expect(Math.min(skipTarget?.width ?? 0, skipTarget?.height ?? 0), 'Focused skip target is at least 44px on each axis').toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();

  const nav = navigation(page, enNav);
  await expect(nav).toBeVisible();
  await expect(nav).toHaveClass(info.project.name==='mobile' ? /\btabbar\b/ : /\brail-nav\b/);
  await expect(nav.locator('[aria-current=page]')).toHaveCount(1);
  await expect(nav.getByRole('link', { name:'Dashboard', exact:true })).toHaveAttribute('aria-current','page');
  await expect(nav.getByRole('link', { name:/^Platform (users|overview)$/i })).toHaveCount(0);
  await expectNoRawPaths(nav);
  if (info.project.name==='tablet') await expectTabletRail(nav,enRecords);
  else await expectSingleLineLabels(nav);

  const more = nav.getByRole('button', { name:'More', exact:true });
  const compact = info.project.name==='mobile';
  if (compact) await expect(more).toBeVisible();
  else await expect(more).toBeHidden();
  if (compact) {
    await expect(more).toHaveAttribute('aria-haspopup','dialog');
    await expect(more).toHaveAttribute('aria-expanded','false');
    await more.focus();
    await page.keyboard.press('Enter');

    const menu = page.getByRole('dialog', { name:'More', exact:true });
    await expect(menu).toBeVisible();
    await expect(more).toHaveAttribute('aria-expanded','true');
    await expect.poll(()=>menu.evaluate(node=>node.contains(document.activeElement))).toBe(true);
    await expectNoRawPaths(menu);
    await page.keyboard.press('Tab');
    await expect.poll(()=>menu.evaluate(node=>node.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(more).toBeFocused();
    await expect(more).toHaveAttribute('aria-expanded','false');
    await expectKeyboardPalette(page,'en');
    const clearsDock = await page.locator('.toast-stack').evaluate(stack=>{
      const dock = document.querySelector('.tabbar');
      return Boolean(dock && stack.getBoundingClientRect().bottom <= dock.getBoundingClientRect().top + 1);
    });
    expect(clearsDock, 'Mobile toast stack must clear its dock').toBe(true);
  }

  const recordLink = nav.getByRole('link', { name:enRecords, exact:true });
  await recordLink.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(url=>url.pathname===recordsRoute);
  await expect(recordLink).toHaveAttribute('aria-current','page');
  await expect(nav.locator('[aria-current=page]')).toHaveCount(1);
  await expectNoOverflow(page);

  const account = page.getByRole('button',{ name:/\bAccount menu\b/i }).filter({ visible:true });
  await expect(account).toBeVisible();
  await account.focus();
  await page.keyboard.press('Enter');
  const accountMenu = page.getByRole('dialog',{ name:patient.name, exact:true });
  await expect(accountMenu.getByRole('link',{ name:'Settings', exact:true })).toBeVisible();
  await expectNoRawPaths(accountMenu);
  const language = accountMenu.getByRole('button',{ name:/^Language\s+(?:العربية|Arabic)$/i });
  await language.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(accountMenu).toBeHidden();
  await expect(page.getByRole('button',{ name:/قائمة الحساب/ }).filter({ visible:true })).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('lang','ar');
  await expect(page.locator('html')).toHaveAttribute('dir','rtl');
  await expect(page).toHaveURL(url=>url.pathname===recordsRoute);

  const rtl = navigation(page, arNav);
  await expect(rtl).toBeVisible();
  await expect(rtl).toHaveClass(info.project.name==='mobile' ? /\btabbar\b/ : /\brail-nav\b/);
  await expect(rtl.getByRole('link',{ name:arRecords, exact:true })).toHaveAttribute('aria-current','page');
  await expect(rtl.locator('[aria-current=page]')).toHaveCount(1);
  await expectNoRawPaths(rtl);
  if (info.project.name==='tablet') await expectTabletRail(rtl,arRecords);
  else await expectSingleLineLabels(rtl);
  if (compact) {
    await expectKeyboardPalette(page,'ar');
    for (const [width,height] of [[320,640],[360,640],[844,390]]) {
      await expectPhoneTargetsAndSheet(page,width,height);
    }
    await page.setViewportSize({ width:320, height:640 });
    // Authorized synthetic detail, without selecting or sharing with any pharmacy.
    await page.goto('/app/patient/prescriptions/rx_demo_unassigned/pharmacies');
    const back = page.locator('.topbar .back-btn');
    await expect(back).toHaveAttribute('aria-label','رجوع');
    await expect(page.locator('.page-content .back-btn')).toHaveCount(0);
    const detailTitle = page.locator('.topbar-title');
    expect(await detailTitle.evaluate(title => title.scrollWidth <= title.clientWidth + 1)).toBe(true);
    await expectNoOverflow(page);
    await back.click();
    await expect(page).toHaveURL(url=>url.pathname==='/app/patient/prescriptions');
  }
  await expectNoOverflow(page);
});

test('populated clinician analytics keeps the authorized dashboard inside the viewport', async ({ page }) => {
  const doctor = SYNTHETIC.users.find((user:{ role:string }) => user.role === 'doctor');
  if (!doctor) throw new Error('Missing local verified clinician fixture.');
  await login(page, doctor, '/app/doctor');
  await page.goto('/app/doctor/analytics');
  await page.getByLabel('Consented patient', { exact:true }).selectOption('user_patient_1');
  await expect(page.getByRole('region',{ name:'Cross-date and institution comparison', exact:true })).toBeVisible();
  await expectNoOverflow(page);
});

test('lab record controls stay labelled and the existing Records tab can be used with the keyboard', async ({ page }) => {
  const lab = SYNTHETIC.users.find((user:{ role:string }) => user.role === 'lab_staff');
  if (!lab) throw new Error('Missing local lab staff fixture.');
  await login(page, lab, '/app/lab');
  await navigation(page,enNav).getByRole('link',{ name:'Medical Records', exact:true }).click();
  await expect(page).toHaveURL(url=>url.pathname==='/app/lab/history');

  const main = page.getByRole('main');
  const records = main.getByRole('tab',{ name:'Medical Records', exact:true });
  const archived = main.getByRole('tab',{ name:/^Archived(?:\s*\(\d+\))?$/i });
  await expect(records).toHaveAttribute('aria-selected','true');
  await records.focus();
  await expect(records).toBeFocused();
  await expect(main.getByLabel('Search records', { exact:true })).toBeVisible();
  await expect(main.getByRole('combobox',{name:'Record type',exact:true})).toBeVisible();
  await expect(main.getByRole('table').first().getByRole('row').nth(1)).toBeVisible();
  const archiveButton = main.getByRole('button',{name:'Archive',exact:true}).first();
  await expect(archiveButton).toBeVisible();
  const archiveLabelLines = await archiveButton.evaluate(button=>{
    const lines = new Set<number>();
    const walker = document.createTreeWalker(button,NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      if (!walker.currentNode.textContent?.trim()) continue;
      const span = document.createRange();
      span.selectNodeContents(walker.currentNode);
      for (const rect of span.getClientRects()) if (rect.width > 0 && rect.height > 0) lines.add(Math.round(rect.top));
    }
    return lines.size;
  });
  expect(archiveLabelLines, 'Visible Archive label must not split across lines').toBe(1);
  await expectNoOverflow(page);

  await page.keyboard.press('ArrowRight');
  await expect(archived).toBeFocused();
  await expect(archived).toHaveAttribute('aria-selected','true');
  await page.keyboard.press('ArrowLeft');
  await expect(records).toBeFocused();
  await expect(records).toHaveAttribute('aria-selected','true');

  await page.reload();
  await expect(records).toHaveAttribute('aria-selected','true');
  await expect(main.getByLabel('Search records', { exact:true })).toBeVisible();
});
