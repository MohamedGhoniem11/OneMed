import {randomInt,randomUUID} from 'node:crypto';
import {test,expect} from '@playwright/test';
import {login,scenario} from './admin-fixtures';
import {expectNoOverflow} from './fixtures';
test.use({trace:'off',screenshot:'off',video:'off'});

test('forgotten PIN request goes from sign in to private admin inbox and status lookup',async({page:owner,browser,request,baseURL},info)=>{
  test.setTimeout(135000);
  expect(['127.0.0.1','localhost']).toContain(new URL(baseURL!).hostname);
  const email='request-'+randomUUID()+'@synthetic.example',password='FixtureRecovery!'+randomUUID(),pin='06439821';
  const registered=await request.post('/api/auth/register',{data:{email,password,role:'patient',
    nameEn:'Recovery Request Test',nameAr:'مريض تجريبي',phone:'01000000001',
    emergencyContact:{name:'Fixture Contact',phone:'01000000002',relationship:'family'},
    patient:{nationalId:'2900101'+String(randomInt(0,10000000)).padStart(7,'0'),dateOfBirth:'1990-01-01',gender:'female',city:'Alexandria'}}});
  expect(registered.status()).toBe(201);
  const context=await browser.newContext({baseURL,viewport:info.project.use.viewport,isMobile:info.project.use.isMobile,
    userAgent:info.project.use.userAgent,hasTouch:info.project.use.hasTouch,serviceWorkers:'block'});
  const operator=await context.newPage();
  try {
    await login(owner,{email,password},'/app/patient');
    await owner.goto('/app/patient/settings');
    await owner.getByRole('button',{name:'Set up PIN',exact:true}).click();
    await owner.locator('[name=currentPassword]').fill(password);await owner.locator('[name=newPin]').fill(pin);await owner.locator('[name=confirmPin]').fill(pin);
    await owner.getByRole('button',{name:'Set up PIN',exact:true}).click();
    await expect(owner).toHaveURL(/\/login$/);
    await owner.locator('[name=email]').fill(email);await owner.locator('[name=password]').fill(password);
    await owner.getByRole('button',{name:'Log in',exact:true}).click();
    await expect(owner.locator('[name=loginPin]')).toBeVisible();
    await owner.getByRole('link',{name:'Forgot your password or PIN?',exact:true}).click();
    await expect(owner).toHaveURL(/\/request-account-recovery$/);
    const ar=info.project.name==='mobile';if(ar)await owner.getByRole('button',{name:'العربية',exact:true}).click();
    await owner.locator('[name=recoveryEmail]').fill(email);
    await owner.locator('[name=recoveryKind]').selectOption('pin');
    await owner.getByRole('button',{name:ar?'إرسال طلب الاسترداد':'Send recovery request',exact:true}).click();
    await expect(owner.getByRole('heading',{name:ar?'تم استلام الطلب':'Request received',exact:true})).toBeVisible();
    const code=await owner.locator('input[readonly]').inputValue();
    expect(/^[A-Za-z0-9_-]{43}$/.test(code)).toBe(true);
    expect(await owner.evaluate(s=>!(JSON.stringify(localStorage)+JSON.stringify(sessionStorage)+location.href).includes(s),code)).toBe(true);
    await owner.getByRole('button',{name:ar?'التحقق من الحالة':'Check status',exact:true}).click();
    await expect(owner.getByText(ar?'تم استلام الطلب وهو في انتظار المراجعة.':'Received — waiting for review.',{exact:true})).toBeVisible();
    await expectNoOverflow(owner);
    const fixture=scenario(info.project.name);
    await login(operator,fixture.system,'/app/admin');
    await operator.goto('/app/admin/users');
    await operator.getByRole('button',{name:'Review recovery requests',exact:true}).click();
    const row=operator.getByTestId('recovery-request-row').filter({hasText:email});
    await expect(row).toBeVisible();await row.getByRole('button',{name:'Review request',exact:true}).click();
    const review=operator.getByRole('dialog',{name:'Review request',exact:true});
    await expect(review.getByText('Matching OneMed account (verify identity separately)',{exact:true})).toBeVisible();
    await expect(review.getByRole('button',{name:'Create PIN reset link',exact:true})).toBeDisabled();
    await review.getByRole('checkbox').check();await review.getByRole('button',{name:'Create PIN reset link',exact:true}).click();
    const issue=operator.getByRole('dialog',{name:'Create PIN reset link',exact:true});
    await issue.getByLabel('Reason for recovery',{exact:true}).selectOption('forgotten');
    await issue.getByLabel('Your administrator password',{exact:true}).fill(fixture.system.password);
    await issue.getByRole('button',{name:'Create PIN reset link',exact:true}).click();
    const receipt=operator.getByRole('dialog').locator('input[readonly]');await expect(receipt).toBeVisible();
    const link=await receipt.inputValue();expect(new URL(link).pathname).toBe('/reset-pin');
    await operator.getByRole('button',{name:'Done',exact:true}).click();
    // Only the verified account holder gets the manually transferred link.
    await owner.goto(link);
    await owner.locator('[name=ownerPassword]').fill(password);await owner.locator('form button[type=submit]').click();
    await expect(owner.getByRole('heading',{name:ar?'تمت إزالة رمز الدخول القديم':'Old PIN removed',exact:true})).toBeVisible();
    await review.getByRole('button',{name:'Mark as handled',exact:true}).click();
    await operator.getByRole('dialog').getByRole('button',{name:'Confirm',exact:true}).click();
    await expect(operator.getByText('Request status updated.',{exact:true})).toBeVisible();
    await expect(row).toHaveCount(0);
    await operator.getByLabel('Request status',{exact:true}).selectOption('resolved');await expect(row).toBeVisible();
    await owner.goto('/request-account-recovery');await owner.locator('[name=recoveryStatusCode]').fill(code);
    await owner.getByRole('button',{name:ar?'التحقق من الحالة':'Check status',exact:true}).click();
    await expect(owner.getByText(ar?/أغلق المسؤول الطلب/:/The request has been closed by the administrator/)).toBeVisible();
    expect(await owner.locator('a[href^="/reset-"]').count()).toBe(0);
  }finally{await context.close();}
});
