import { randomInt, randomUUID } from 'node:crypto';
import { expect, expectNoOverflow, test } from './fixtures';

test.use({ trace:'off', screenshot:'off', video:'off' });

const en = {
  email:'Email', password:'Password', login:'Log in', settings:'Settings', account:'Account menu',
  heading:'Password', open:'Change password', current:'Current password', next:'New password',
  confirm:'Confirm new password', save:'Update password', success:'Password changed. Sign in with your new password.',
};
const ar = {
  email:'البريد الإلكتروني', password:'كلمة المرور', login:'تسجيل الدخول', settings:'الإعدادات', account:'قائمة الحساب',
  heading:'كلمة المرور', open:'تغيير كلمة المرور', current:'كلمة المرور الحالية', next:'كلمة المرور الجديدة',
  confirm:'تأكيد كلمة المرور الجديدة', save:'تحديث كلمة المرور', success:'تم تغيير كلمة المرور. سجّل الدخول بكلمة المرور الجديدة.',
};

// Always rotate a fresh synthetic login, never an account shared by another test.
test('changes a password through Settings and signs back in using only the new password', async ({page,request,baseURL}, info) => {
  test.setTimeout(65_000);
  expect(new URL(baseURL!).hostname).toBe('127.0.0.1');
  const email='password-change-'+randomUUID()+'@example.invalid';
  const original='Original synthetic pw only!';
  const replacement='Updated synthetic pw only!';
  const account=await request.post('/api/auth/register',{data:{
    nameEn:'Synthetic Password Owner', nameAr:'حساب تجريبي', email, password:original,
    role:'patient', phone:'01000000000',
    emergencyContact:{name:'Synthetic Contact',phone:'01000000001',relationship:'Other'},
    patient:{nationalId:'2900101'+String(randomInt(0,10_000_000)).padStart(7,'0'),
      city:'Synthetic City',dateOfBirth:'1990-01-01',gender:'female'},
  }});
  expect(account.status()).toBe(201);
  expect(await account.json()).toMatchObject({requiresOtp:false});
  const arabic=info.project.name==='mobile', c=arabic ? ar : en;
  await page.goto('/login');
  if (arabic) await page.locator('.public-locale').click();
  async function signIn(password: string) {
    await page.getByLabel(c.email,{exact:true}).fill(email);
    await page.getByLabel(c.password,{exact:true}).fill(password);
    await page.getByRole('button',{name:c.login,exact:true}).click();
    await expect(page).toHaveURL(/\/app\/patient$/);
  }
  await signIn(original);
  await page.getByRole('button',{name:new RegExp(c.account)}).click();
  await page.getByRole('dialog').getByRole('link',{name:c.settings,exact:true}).click();
  await expect(page).toHaveURL(/\/app\/patient\/settings$/);
  const card=page.getByRole('region',{name:c.heading,exact:true});
  await card.getByRole('button',{name:c.open,exact:true}).click();
  const field=(name: string)=>card.getByLabel(name,{exact:true});
  await expect(field(c.current)).toHaveAttribute('autocomplete','current-password');
  await expect(field(c.next)).toHaveAttribute('autocomplete','new-password');
  await expect(field(c.confirm)).toHaveAttribute('type','password');
  await expect(page.locator('html')).toHaveAttribute('dir',arabic ? 'rtl' : 'ltr');
  await expectNoOverflow(page);
  await field(c.current).fill(original);
  await field(c.next).fill(replacement);
  await field(c.confirm).fill('Deliberately different password!');
  await card.getByRole('button',{name:c.save,exact:true}).click();
  await expect(field(c.confirm)).toHaveAttribute('aria-invalid','true');
  await expect(field(c.confirm)).toBeFocused();
  await field(c.confirm).fill(replacement);
  const result=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/auth/change-password');
  await card.getByRole('button',{name:c.save,exact:true}).click();
  expect((await result).status()).toBe(200);
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText(c.success,{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>localStorage.getItem('onemed.session'))).toBeNull();

  const old=await request.post('/api/auth/login',{data:{email,password:original}});
  expect(old.status()).toBe(401);
  await signIn(replacement);
});
