import { expect, test, type Page } from '@playwright/test';
import { adminContext, login, scenario } from './admin-fixtures';
import { expectNoOverflow } from './fixtures';

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

test('an unlisted facility, named first contact and administrator activation password are separate', async ({ page, browser, baseURL }, info) => {
  test.setTimeout(120_000);
  const suffix=info.project.name;
  const name='Delta 24 ' + suffix;
  const email='new-facility-'+suffix+'@onemed.example';
  const initial='Synthetic-Temporary-2026!';
  const personal='Synthetic-Personal-2026!';
  await page.goto('/register');
  const ar=suffix==='mobile';
  if(ar) await page.getByRole('button',{ name:'العربية',exact:true }).click();
  await page.locator('select[name=role]').selectOption('pharmacy');
  await page.locator('input[name=nameEn]:visible').fill('Farida Amin');
  await page.locator('input[name=nameAr]:visible').fill('فريدة أمين');
  await page.locator('input[name=staff-email]').fill(email);
  await page.locator('input[name=staff-work-title]').fill('Duty pharmacist');
  await page.getByRole('radio',{name:ar?/منشأتي غير/: 'My facility is not listed'}).check();
  expect(await page.locator('input[type=password]').count()).toBe(0);
  const fields={nameEn:name,nameAr:'صيدلية دلتا ٢٤',city:'Giza',address:'7 Test Street',licenseNumber:'PW-SYN-'+suffix,hours:'24/7'};
  for(const [key,value] of Object.entries(fields)) await page.locator('[name="facility-'+key+'"]').fill(value);
  await expectNoOverflow(page);
  await page.locator('form').filter({has:page.locator('input[name=staff-email]')}).getByRole('button',{name:ar?'إرسال طلب الوصول':'Send access request'}).click();
  await expect(page.locator('input[readonly]')).toBeVisible();

  const admin=await adminContext(browser,baseURL,info);
  try {
    await login(admin.page,scenario(suffix).system,'/app/admin');
    await admin.page.goto('/app/admin/users');
    await admin.page.getByRole('button',{name:'Review staff requests'}).click();
    const applicant=admin.page.locator('article').filter({hasText:email});
    await applicant.getByRole('button',{name:'Review request'}).click();
    const dialog=admin.page.getByRole('dialog');
    await expect(dialog.getByText('Duty pharmacist',{exact:true})).toBeVisible();
    await expect(dialog.getByText(fields.address,{exact:true})).toBeVisible();
    await dialog.getByRole('radio',{name:'Create as a pending facility'}).check();
    await dialog.getByRole('checkbox',{name:/Set a temporary activation password/}).check();
    await dialog.locator('[name=temporaryPassword]').fill(initial);
    await dialog.getByRole('button',{name:'Approve and create invitation'}).click();
    await expect(admin.page.getByRole('heading',{name:'Invitation ready'})).toBeVisible();
    const oldUrl=await dialog.locator('input[readonly]').inputValue();
    await dialog.getByRole('button',{name:'Done',exact:true}).click();
    await admin.page.getByRole('button',{name:'Create staff invitation'}).click();
    await dialog.getByLabel('Role',{exact:true}).selectOption('pharmacy');
    await dialog.locator('input[name=nameEn]').fill('Farida Amin');
    await dialog.locator('input[name=nameAr]').fill('فريدة أمين');
    await dialog.locator('input[name=staff-email]').fill(email);
    await dialog.locator('input[name=staff-work-title]').fill('Duty pharmacist');
    const branches=dialog.getByLabel('Organization',{exact:true});
    const option=branches.getByRole('option',{name: new RegExp(name+' .*Pending')});
    await expect(option).toHaveCount(1);
    await branches.selectOption((await option.getAttribute('value'))!);
    await dialog.getByRole('checkbox',{name:/Set a temporary activation password/}).check();
    await dialog.locator('[name=temporaryPassword]').fill(initial);
    await dialog.getByRole('button',{name:'Create staff invitation'}).click();
    await expect(admin.page.getByRole('heading',{name:'Invitation ready'})).toBeVisible();
    const url=await dialog.locator('input[readonly]').inputValue();
    expect(url).not.toBe(oldUrl);
    await dialog.getByRole('button',{name:'Done',exact:true}).click();
    await admin.page.goto('/app/admin/organizations?type=pharmacy&view=review');
    const pendingPanel=admin.page.locator('section').filter({has:admin.page.getByRole('heading',{name:'Pending approvals',exact:true})}).last();
    const pending=pendingPanel.locator('li.orgs-record').filter({hasText:name});
    await expect(pending.getByText(/Waiting for the first contact/)).toBeVisible();
    await expect(pending.getByRole('button',{name:'Approve '+name,exact:true})).toHaveCount(0);
    const recipient=await browser.newContext({baseURL,locale:'en-US',serviceWorkers:'block'});
    try {
      const activation=await recipient.newPage();
      await activation.goto(url);
      await activation.locator('[name=new-password]').fill(personal);
      await activation.locator('[name=confirm-password]').fill(personal);
      await activation.getByRole('button',{name:'Accept invitation'}).click();
      await expect(activation.getByText('Enter the temporary password from your administrator.')).toBeVisible();
      await activation.locator('[name=activation-password]').fill(initial);
      await activation.getByRole('button',{name:'Accept invitation'}).click();
      await expect(activation.getByRole('heading',{name:'Password saved'})).toBeVisible();
    } finally { await recipient.close(); }
    await admin.page.reload();
    await pending.getByRole('button',{name:'Approve '+name,exact:true}).click();
    await admin.page.getByRole('dialog').getByRole('button',{name:'Approve',exact:true}).click();
    await expect(pending).toHaveCount(0);
  } finally {await admin.context.close();}
});

async function completeStaffFields(page: Page, email: string) {
  await page.locator('input[name="nameEn"]:visible').fill('Synthetic Applicant');
  await page.locator('input[name="nameAr"]:visible').fill('مقدم تجريبي');
  await page.locator('input[name="staff-email"]:visible').fill(email);
  const org = page.getByLabel('Organization', { exact: true });
  await expect.poll(async () => org.locator('option').count()).toBeGreaterThan(1);
  await org.selectOption({ index: 1 });
}

async function apply(page: Page, email: string) {
  await page.goto('/register');
  await page.getByLabel('Role', { exact: true }).selectOption('lab_staff');
  await expect(page.locator('input[type=password]')).toHaveCount(0);
  await completeStaffFields(page, email);
  await page.getByRole('button', { name: 'Send access request' }).click();
  await expect(page.getByRole('heading', { name: 'Request received' })).toBeVisible();
  const receipt = await page.getByLabel('Private status code', { exact: true }).inputValue();
  expect(receipt).toMatch(/^[a-zA-Z0-9_-]{43}$/);
  expect(page.url()).not.toContain(receipt);
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(receipt);
  return receipt;
}

test('staff request, private status and administrator decisions work on the same local app', async ({ page, browser, baseURL }, info) => {
  test.setTimeout(90_000);
  const declined = 'staff-decline-' + info.project.name + '@onemed.example';
  const approved = 'staff-approve-' + info.project.name + '@onemed.example';
  const direct = 'staff-direct-' + info.project.name + '@onemed.example';
  const receipt = await apply(page, declined);
  await expectNoOverflow(page);
  await page.getByRole('button', { name: 'Check request status', exact: true }).click();
  await page.getByRole('button', { name: 'Check status', exact: true }).click();
  await expect(page.getByText('Waiting for review', { exact: true })).toBeVisible();
  const approvedReceipt = await apply(page, approved);
  const admin = await adminContext(browser, baseURL, info);
  try {
    await login(admin.page, scenario(info.project.name).system, '/app/admin');
    await admin.page.goto('/app/admin/users');
    await admin.page.getByRole('button', { name: 'Review staff requests' }).click();
    for (const [email, action] of [[declined, 'Decline request'], [approved, 'Approve and create invitation']]) {
      const candidate = admin.page.locator('article').filter({ hasText: email });
      await candidate.getByRole('button', { name: 'Review request' }).click();
      const dialog = admin.page.getByRole('dialog');
      await expect(dialog.getByText(email, { exact: true })).toBeVisible();
      await dialog.getByRole('button', { name: action, exact: true }).click();
      if (email === declined) {
        await dialog.getByLabel('Reason for decline', { exact: true }).fill('Verify your workplace email.');
        await dialog.getByRole('button', { name: 'Decline request', exact: true }).click();
        await expect(admin.page.getByText('Decision saved.')).toBeVisible();
      } else {
        await expect(admin.page.getByRole('heading', { name: 'Invitation ready' })).toBeVisible();
        const link = await dialog.locator('input[readonly]').inputValue();
        expect(new URL(link).pathname).toBe('/accept-invite');
        const activated = await admin.context.newPage();
        await activated.goto(link);
        await activated.locator('[name="new-password"]').fill('Synthetic-Activation-Test-2026!');
        await activated.locator('[name="confirm-password"]').fill('Synthetic-Activation-Test-2026!');
        await activated.getByRole('button', { name: 'Accept invitation' }).click();
        await expect(activated.getByRole('heading', { name: 'Password saved' })).toBeVisible();
        await activated.close();
        await dialog.getByRole('button', { name: 'Done', exact: true }).click();
      }
    }
    await admin.page.getByRole('button', { name: 'Create staff invitation' }).click();
    await completeStaffFields(admin.page, direct);
    await admin.page.getByRole('dialog').getByRole('button', { name: 'Create staff invitation' }).click();
    await expect(admin.page.getByRole('heading', { name: 'Invitation ready' })).toBeVisible();
    await expectNoOverflow(admin.page);
  } finally { await admin.context.close(); }
  await page.goto('/register');
  await page.locator('summary').filter({ hasText: 'Check request status' }).click();
  const status = page.getByLabel('Private status code', { exact: true });
  const button = page.getByRole('button', { name: 'Check status', exact: true });
  await status.fill('too-short');
  await button.click();
  await expect(page.getByText('Enter the full private code from your request.')).toBeVisible();
  await status.fill(approvedReceipt);
  await button.click();
  await expect(page.getByText('Approved', { exact: true })).toBeVisible();
  await expect(page.locator('a[href*=accept-invite]')).toHaveCount(0);
  await status.fill(receipt);
  await button.click();
  await expect(page.getByText('Verify your workplace email.')).toBeVisible();
  await page.getByRole('button', { name: 'العربية' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByText('تم الرفض', { exact: true })).toBeVisible();
  await expectNoOverflow(page);
});
