import { randomInt, randomUUID } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';
import { login, scenario } from './admin-fixtures';
import { expectNoOverflow } from './fixtures';

// Sessions, one-time links and passwords must never be included in traces or videos.
test.use({ trace:'off', screenshot:'off', video:'off' });

test('a verified platform admin issues private password and PIN links, and the owner completes both', async (
  {page:operator, browser, request, baseURL}, info,
) => {
  test.setTimeout(135_000);
  expect(['127.0.0.1','localhost']).toContain(new URL(baseURL!).hostname);
  const fixture=scenario(info.project.name);
  const email='recovery-'+randomUUID()+'@synthetic.example';
  const password='Fixture-old!'+randomUUID();
  const next='Fixture-new!'+randomUUID();
  const pin='06439821';
  const registered=await request.post('/api/auth/register',{data:{email,password,role:'patient',
    nameEn:'Recovery Test Patient',nameAr:'مريض تجريبي',phone:'01000000001',
    emergencyContact:{name:'Fixture Contact',phone:'01000000002',relationship:'family'},
    patient:{nationalId:'2900101'+String(randomInt(0,10000000)).padStart(7,'0'),dateOfBirth:'1990-01-01',gender:'female',city:'Alexandria'}}});
  expect(registered.status()).toBe(201);
  const ownerContext=await browser.newContext({baseURL,viewport:info.project.use.viewport, isMobile:info.project.use.isMobile,
    userAgent:info.project.use.userAgent,hasTouch:info.project.use.hasTouch,serviceWorkers:'block'});
  const owner=await ownerContext.newPage();
  try {
    await login(owner,{email,password},'/app/patient');
    await owner.goto('/app/patient/settings');
    await owner.getByRole('button',{name:'Set up PIN',exact:true}).click();
    await owner.locator('[name=currentPassword]').fill(password);
    await owner.locator('[name=newPin]').fill(pin);
    await owner.locator('[name=confirmPin]').fill(pin);
    await owner.getByRole('button',{name:'Set up PIN',exact:true}).click();
    await expect(owner).toHaveURL(url => url.pathname === '/login');
    await login(operator,fixture.system,'/app/admin');
    await operator.goto('/app/admin/users');
    await operator.getByLabel('Search accounts',{exact:true}).fill(email);
    await operator.getByRole('main').getByRole('button',{name:'Search',exact:true}).click();
    const row=operator.getByTestId('platform-user-row').filter({hasText:email});
    await expect(row).toHaveCount(1);
    async function issue(kind:'password'|'PIN') {
      const action='Create '+kind+' reset link';
      await row.getByRole('button',{name:'View account',exact:true}).click();
      await operator.getByRole('dialog').getByRole('button',{name:action,exact:true}).click();
      const dialog=operator.getByRole('dialog',{name:action,exact:true});
      const submit=dialog.getByRole('button',{name:action,exact:true});
      await expect(submit).toBeDisabled();
      await dialog.getByLabel('Reason for recovery').selectOption('owner_request');
      const proof=dialog.getByLabel('Your administrator password',{exact:true});
      await proof.fill(fixture.system.password);
      await dialog.getByRole('button',{name:'Show password',exact:true}).click();
      await expect(proof).toHaveAttribute('type','text');
      await dialog.getByRole('button',{name:'Hide password',exact:true}).click();
      await expect(proof).toHaveAttribute('type','password');
      await submit.click();
      const receipt=operator.getByRole('dialog').locator('input[readonly]');
      await expect(receipt).toBeVisible();
      const link=await receipt.inputValue();
      expect(new URL(link).pathname).toBe(kind==='PIN'?'/reset-pin':'/reset-password');
      await operator.getByRole('button',{name:'Done',exact:true}).click();
      await expect(operator.getByRole('dialog')).toHaveCount(0);
      return link;
    }
    async function openLink(page:Page,link:string) {
      // A replacement link can be opened on an already-loaded recovery screen (hash-only navigation).
      await page.goto(new URL(link).pathname);
      await expect(page.locator('main [role=alert]')).toBeVisible();
      await page.goto(link);
      await expect.poll(() => page.evaluate(() => !location.hash && !location.search)).toBe(true);
      const token=new URL(link).hash.slice(7);
      expect(await page.evaluate(s => !(JSON.stringify(localStorage)+JSON.stringify(sessionStorage)).includes(s),token)).toBe(true);
    }
    const passwordLink=await issue('password');
    await openLink(owner,passwordLink);
    await owner.locator('[name=new-password]').fill(next);
    await owner.locator('[name=confirm-password]').fill(next);
    await owner.locator('form button[type=submit]').click();
    await expect(owner.getByRole('heading',{name:'Password saved'})).toBeVisible();
    const old=await request.post('/api/auth/login',{data:{email,password}});
    expect(old.ok()).toBe(false);
    await owner.goto('/login');
    await owner.locator('[name=email]').fill(email); await owner.locator('[name=password]').fill(next);
    await owner.getByRole('button',{name:'Log in',exact:true}).click();
    await owner.locator('[name=loginPin]').fill(pin);
    const [session]=await Promise.all([
      owner.waitForResponse(r=>new URL(r.url()).pathname==='/api/auth/pin/verify' && r.ok()),
      owner.locator('form button.btn.primary').click(),
    ]);
    const token=(await session.json()).accessToken;
    expect(typeof token).toBe('string');
    await expect(owner).toHaveURL(url=>url.pathname==='/app/patient');
    const pinLink=await issue('PIN');
    const valid=()=>request.get('/api/auth/pin',{headers:{Authorization:'Bearer '+token}});
    expect((await valid()).status()).toBe(200);
    await openLink(owner,pinLink);
    const arabic=info.project.name==='mobile';
    if(arabic) await owner.getByRole('button',{name:'العربية'}).click();
    const proof=owner.locator('[name=ownerPassword]');
    await proof.fill(next);
    await owner.getByRole('button',{name:arabic?'إظهار كلمة المرور':'Show password',exact:true}).click();
    await expect(proof).toHaveAttribute('type','text'); await expectNoOverflow(owner);
    await owner.locator('form button[type=submit]').click();
    await expect(owner.getByRole('heading',{name:arabic?'تمت إزالة رمز الدخول القديم':'Old PIN removed',exact:true})).toBeVisible();
    expect((await valid()).status()).toBe(401);
    const replay=await request.post('/api/auth/complete-pin-reset',{data:{token:new URL(pinLink).hash.slice(7),currentPassword:next}});
    expect(replay.status()).toBe(410);
    const signed=await request.post('/api/auth/login',{data:{email,password:next}});
    expect(signed.ok()).toBe(true);
    const body=await signed.json();
    expect(body.pinRequired).not.toBe(true);
    expect(typeof body.accessToken).toBe('string');
  } finally { await ownerContext.close(); }
});
