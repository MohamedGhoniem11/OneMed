import { randomInt, randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

// Synthetic-only journey: do not persist a capability URL or either browser's session.
test.use({ trace:'off', screenshot:'off', video:'off', serviceWorkers:'block' });

test('patient chooses a bilingual emergency name and can stop sharing it on an already issued QR', async ({page, browser, request, baseURL}, info) => {
  test.setTimeout(90_000);
  if (!baseURL || !['127.0.0.1','localhost'].includes(new URL(baseURL).hostname)) throw new Error('Local fixture origin required');
  const suffix = randomUUID(), email = 'card-name-' + suffix + '@example.invalid';
  const password = 'Fixture-' + randomUUID();
  const en = 'Nour El Salmi', ar = 'نور السالمي';
  const registration = await request.post('/api/auth/register', {data:{
    nameEn:en,nameAr:ar,role:'patient',email,password,phone:'01000000000',
    emergencyContact:{name:'Synthetic contact',phone:'01000000001',relationship:'family'},
    patient:{nationalId:'2900101' + String(randomInt(1_000_000, 10_000_000)),dateOfBirth:'1990-01-01',gender:'female',city:'Fixture City'},
  }});
  expect(registration.status()).toBe(201);
  await page.goto('/login');
  await page.getByLabel('Email',{exact:true}).fill(email);
  await page.getByLabel('Password',{exact:true}).fill(password);
  await page.getByRole('button',{name:'Log in',exact:true}).click();
  await expect(page).toHaveURL(/\/app\/patient$/);
  await page.goto('/app/patient/emergency');
  const choice = page.getByRole('combobox',{name:'Name on your emergency ID'});
  await expect(choice).toHaveValue('hidden');
  const preview = page.getByRole('region',{name:'Responder preview',exact:true});
  await expect(preview.locator('.medical-id__shared-name')).toHaveCount(0);
  await page.getByRole('button',{name:'Create emergency link',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:'Create emergency link',exact:true}).click();
  const href = await page.getByRole('textbox',{name:'Emergency link',exact:true}).inputValue();
  if (new URL(href).origin !== new URL(baseURL).origin) throw new Error('A local fixture must not issue an external URL');
  const { userAgent, viewport, isMobile, hasTouch, deviceScaleFactor } = info.project.use;
  const session = await browser.newContext({baseURL,userAgent,viewport,isMobile,hasTouch,deviceScaleFactor,serviceWorkers:'block'});
  const publicPage = await session.newPage();
  try {
    // Use the actual issued link without printing its value in the test step or report.
    await publicPage.goto('/');
    await publicPage.evaluate(url => { window.setTimeout(() => location.assign(url),0); }, href);
    await expect(publicPage.getByRole('heading',{name:'Emergency Medical ID',exact:true})).toBeVisible();
    await expect(publicPage.getByText(en,{exact:true})).toHaveCount(0);
    await choice.selectOption('full');
    await expect(preview.getByText(en,{exact:true})).toBeVisible();
    await expect(preview.getByText(ar,{exact:true})).toBeVisible();
    await publicPage.reload();
    const names = publicPage.locator('.medical-id__shared-name bdi');
    await expect(names).toHaveText([en,ar]);
    await expect(names.first()).toHaveAttribute('dir','ltr');
    await expect(names.last()).toHaveAttribute('dir','rtl');
    await publicPage.getByRole('button',{name:'العربية',exact:true}).click();
    await expect(names).toHaveText([ar,en]);
    await expect(names.first()).toHaveAttribute('lang','ar');
    await expect(publicPage.getByText('اسم المريض',{exact:true})).toBeVisible();
    await expect(publicPage.locator('.medical-id__initials')).toHaveCount(0);
    expect(await publicPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await choice.selectOption('initials');
    await expect(preview.getByText('N.S',{exact:true})).toBeVisible();
    await publicPage.reload();
    await expect(publicPage.getByText('N.S',{exact:true})).toBeVisible();
    await expect(names).toHaveCount(0);
    await choice.selectOption('hidden');
    await expect(preview.getByText('N.S',{exact:true})).toHaveCount(0);
    await expect(preview).toHaveAttribute('aria-busy','false');
    await publicPage.reload();
    await expect(publicPage.getByRole('heading',{level:1})).toBeVisible();
    await expect(publicPage.locator('.medical-id__initials, .medical-id__shared-name')).toHaveCount(0);
  } finally { await session.close(); }
});
