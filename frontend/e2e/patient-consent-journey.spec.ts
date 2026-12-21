import { randomUUID } from 'node:crypto';
import { SYNTHETIC } from '../../scripts/seed.mjs';
import { expect, expectNoOverflow, test } from './fixtures';

// The standard harness starts a fresh synthetic local API and refuses to reuse another server.
test('an owner chooses, confirms, reloads and revokes doctor and hospital grants', async ({page,baseURL},info)=>{
  expect(baseURL).toBe('http://127.0.0.1:4173');
  const features=await page.request.get('/api/auth/capabilities');
  expect(features.ok()).toBe(true);
  expect(await features.json()).toMatchObject({mfaEnabled:false});
  const id=randomUUID();
  const serial=9300000+(['desktop','tablet','mobile'].indexOf(info.project.name)+1)*100+info.repeatEachIndex*3+info.retry;
  const email=`consent-${id}@example.invalid`, password=`Test-only!${id}`;
  test.setTimeout(65_000);
  await test.step('create a bilingual owner through real registration', async () => {
    await page.goto('/register');
    const en=page.getByLabel('Full Name (English)',{exact:true});
    const ar=page.getByLabel('Full Name (Arabic)',{exact:true});
    await expect(en).toHaveAttribute('dir','ltr');
    await expect(ar).toHaveAttribute('dir','rtl');
    await en.fill('Synthetic Consent Owner');
    await ar.fill('Not Arabic');
    await page.getByLabel('Email',{exact:true}).fill(email);
    await page.getByLabel('Phone Number',{exact:true}).fill('01000000000');
    await page.getByLabel('Password',{exact:true}).fill(password);
    const next=page.getByRole('button',{name:'Continue',exact:true});
    await next.click();
    await expect(ar).toBeFocused();
    await expect(ar).toHaveAttribute('aria-invalid','true');
    await ar.fill('حساب تجريبي');
    await page.locator('.public-locale').click();
    await expect(page.getByLabel('الاسم الكامل (بالإنجليزية)',{exact:true})).toHaveValue('Synthetic Consent Owner');
    await expect(page.getByLabel('الاسم الكامل (بالعربية)',{exact:true})).toHaveValue('حساب تجريبي');
    await page.locator('.public-locale').click();
    await next.click();
    await page.getByLabel('Full Name (Arabic)',{exact:true}).fill('قريب تجريبي');
    await page.getByLabel('Phone Number',{exact:true}).fill('01000000001');
    await page.getByLabel('Relationship',{exact:true}).selectOption('Sibling');
    await next.click();
    await page.getByLabel('National ID',{exact:true}).fill('2900101'+serial);
    await page.getByLabel('Date of Birth',{exact:true}).fill('1990-01-01');
    await page.getByLabel('Gender',{exact:true}).selectOption('female');
    await page.getByLabel('City',{exact:true}).fill('Synthetic City');
    await next.click();
    const review=page.locator('.confirm-list');
    await expect(review.locator('bdi[lang="en"]')).toHaveText('Synthetic Consent Owner');
    await expect(review.locator('bdi[lang="ar"]')).toHaveText('حساب تجريبي');
    await page.getByRole('button',{name:'Confirm',exact:true}).click();
    await expect(page).toHaveURL(/\/login$/);
  });
  await page.getByLabel('Email',{exact:true}).fill(email);
  await page.getByLabel('Password',{exact:true}).fill(password);
  await page.getByRole('button',{name:'Log in',exact:true}).click();
  await expect(page).toHaveURL(/\/app\/patient$/);
  const ar=info.project.name==='mobile';
  if (ar) await page.evaluate(()=>localStorage.setItem('onemed.lang','ar'));
  await page.goto('/app/patient/consents');
  await expect(page.locator('.avatar-btn')).toHaveAttribute('aria-label',ar ? /حساب تجريبي/ : /Synthetic Consent Owner/);
  const l={
    open:ar?'موافقة جديدة':'New consent',type:ar?'نوع المستلِم':'Recipient type',query:ar?'البحث بالاسم':'Search by name',
    search:ar?'البحث عن مستلِم':'Find recipient',review:ar?'مراجعة الموافقة':'Review consent',confirm:ar?'منح الموافقة':'Give consent',
    purpose:ar?'الغرض من الوصول':'Purpose of access',ends:ar?'موعد انتهاء الوصول':'When access ends',
    records:ar?'السجلات الطبية':'Medical records',rx:ar?'الوصفات الطبية':'Prescriptions',
  };
  const doctor=SYNTHETIC.users.find((u:{role:string})=>u.role==='doctor')!;
  const hospital=SYNTHETIC.institutions.find((o:{type:string;verified:boolean})=>o.type==='hospital' && o.verified)!;
  let writes=0;
  page.on('request',r=>{if(new URL(r.url()).pathname==='/api/consents' && r.method()==='POST') writes++;});
  for (const [index,recipient] of [
    {type:'doctor',name:doctor.name,id:doctor.uid,scope:'prescriptions'},
    {type:'institution',name:hospital.name,id:hospital.id,scope:'records'},
  ].entries()){
    const purpose='Synthetic '+info.project.name+' '+recipient.type+' review';
    await page.getByRole('button',{name:l.open,exact:true}).click();
    await page.getByLabel(l.type,{exact:true}).selectOption(recipient.type);
    await page.getByLabel(l.query,{exact:true}).fill(recipient.name);
    await page.getByRole('button',{name:l.search,exact:true}).click();
    const result=page.getByRole('radio',{name:new RegExp(recipient.name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'))});
    await expect(result).not.toBeChecked();
    await result.check();
    const perms=page.getByRole('checkbox');
    await expect(perms).toHaveCount(recipient.type==='doctor'?2:1);
    await expect(perms.first()).not.toBeChecked();
    if(recipient.type==='institution') await expect(page.locator('.consent-policy')).toContainText(ar?'المكلّفين حاليًا برعايتك':'currently assigned to your care');
    await page.locator('input[type=checkbox][value="'+recipient.scope+'"]').check();
    await page.getByLabel(l.purpose,{exact:true}).fill(purpose);
    await page.getByLabel(l.ends,{exact:true}).fill('2095-04-12T14:30');
    await page.getByRole('button',{name:l.review}).click();
    const dialog=page.getByRole('dialog');
    await expect(dialog.locator('.patient-scope-list')).toHaveText(recipient.type==='doctor'?l.rx:l.records);
    await expect(dialog).toContainText(recipient.name);
    await expect(dialog).toContainText(purpose);
    expect(writes).toBe(index);
    await expectNoOverflow(page);
    await dialog.locator('.modal-foot .outline').click();
    expect(writes).toBe(index);
    await page.getByRole('button',{name:l.review}).click();
    const resultPosted=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/consents' && r.request().method()==='POST');
    await dialog.getByRole('button',{name:l.confirm,exact:true}).click();
    const response=await resultPosted;
    expect(response.status()).toBe(201);
    expect(response.request().postDataJSON()).toMatchObject({granteeId:recipient.id,granteeType:recipient.type,scope:[recipient.scope],purpose});
    await expect(dialog).toHaveCount(0);
    await page.reload();
    const row=page.getByRole('row').filter({hasText:purpose});
    await expect(row).toContainText(recipient.name);
    await row.getByRole('button').click();
    await expect(dialog).toContainText(recipient.name);
    await expect(dialog.locator('.patient-scope-list')).toHaveText(recipient.type==='doctor'?l.rx:l.records);
    const revoked=page.waitForResponse(r=>/\/api\/consents\/[^/]+\/revoke$/.test(new URL(r.url()).pathname));
    await dialog.locator('.modal-foot .danger').click();
    expect((await revoked).status()).toBe(200);
    await expect(dialog).toHaveCount(0);
    await expect(row.locator('.badge')).toHaveText(ar ? /ملغ|ألغ/ : /revoked/i);
    await expectNoOverflow(page);
  }
});
