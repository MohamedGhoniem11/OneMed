// Optional real-browser regression. All identities, storage, and API traffic are disposable and local.
import { randomBytes } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../', import.meta.url));
const front = join(root, 'frontend');
const requireFront = createRequire(join(front, 'package.json'));
const temp = await realpath(tmpdir());
const scratch = await mkdtemp(join(temp, 'onemed-ops-smoke-'));
const frontOrigin = 'http://127.0.0.1:4322', apiOrigin = 'http://127.0.0.1:4321';
const pass = 'Fixture.' + randomBytes(15).toString('hex') + '!1';
Object.assign(process.env, {
  NODE_ENV: 'test', HOST: '127.0.0.1', PORT: '4321', PERSISTENCE: 'local', AUTH_PROVIDER: 'local', STORAGE_DRIVER: 'local',
  LLM_DRIVER: 'direct', MFA_ENABLED: 'false', AUTH_OTP_DEV_DELIVERY: 'false', FIREBASE_PHONE_AUTH: 'false',
  AUTH_COOKIE_SECURE: 'false', AUTH_COOKIE_SAMESITE: 'lax', CORS_ORIGINS: frontOrigin, PUBLIC_BASE_URL: frontOrigin,
  LOCAL_DATA_DIR: scratch, UPLOAD_DIR: join(scratch, 'uploads'), BACKUP_DIR: join(scratch, 'backups'),
  DOTENV_CONFIG_PATH: join(scratch, '.no-env'), VITE_API_MODE: 'api', VITE_API_URL: '/api',
  AUTH_JWT_SECRET: randomBytes(48).toString('hex'), UPLOAD_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
});
for (const key of ['FIREBASE_PROJECT_ID', 'GOOGLE_APPLICATION_CREDENTIALS', 'FIREBASE_SERVICE_ACCOUNT_JSON',
  'FIREBASE_API_KEY', 'FIREBASE_STORAGE_BUCKET', 'FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST',
  'GEMINI_API_KEY', 'CLOUD_AI_SHARED_TOKEN', 'FUNCTIONS_BASE_URL']) delete process.env[key];

let apiServer, vite, browser;
try {
  const { default: app } = await import('../src/app.js');
  const { getStore } = await import('../src/store/index.js');
  const { getIdp } = await import('../src/auth/index.js');
  const store = getStore(), hospital = 'ops-smoke-hospital', pharmacy = 'ops-smoke-pharmacy';
  const hospitalName = 'Fixture Harbor Hospital', newName = 'Fixture Harbor Medical Center', pharmacyName = 'Fixture Corner Pharmacy';
  await store.set('institutions', hospital, { name: hospitalName, nameEn: hospitalName, nameAr: 'مستشفى الميناء', city: 'Cairo', address: 'Fixture street',
    type: 'hospital', organizationType: 'hospital', organizationStatus: 'active', active: true, verified: true,
    permissionFlags: { manageStaff: true }, limits: { maxStaff: 4 } });
  await store.set('pharmacies', pharmacy, { name: pharmacyName, institutionId: pharmacy, city: 'Cairo', address: 'Fixture street',
    phone: '01012345678', location: { lat: 30, lng: 31 }, active: true, status: 'approved', hours: '24/7' });
  for (const [uid, name, role, institutionId] of [
    ['op-manager', 'Fixture Current Manager', 'hospital_admin', hospital], ['op-other', 'Fixture Second Manager', 'hospital_admin', hospital],
    ['op-system', 'Fixture System Admin', 'admin'], ['op-desk', 'Fixture Desk', 'pharmacy', pharmacy],
  ]) {
    const email = uid + '@onemed.example';
    await getIdp().createUser({ uid, email, password: pass, displayName: name });
    await store.set('users', uid, { uid, name, email, role, status: 'active',
      ...(institutionId && { institutionId, organizationAdmin: true }) });
  }
  apiServer = await new Promise((resolve, reject) => {
    const server = app.listen(4321, '127.0.0.1', () => resolve(server));
    server.once('error', reject);
  });
  const { createServer } = await import(pathToFileURL(requireFront.resolve('vite')).href);
  vite = await createServer({ root: front, envDir: false, cacheDir: join(scratch, 'vite-cache'), logLevel: 'error',
    server: { host: '127.0.0.1', port: 4322, strictPort: true, hmr: false, proxy: { '/api': apiOrigin } } });
  await vite.listen();
  const { chromium, expect } = requireFront('@playwright/test');
  browser = await chromium.launch({ headless: true });
  async function session(uid, home) {
    const ctx = await browser.newContext({ baseURL: frontOrigin, serviceWorkers: 'block' });
    await ctx.route('**/*', route => new URL(route.request().url()).origin === frontOrigin ? route.continue() : route.abort());
    const page = await ctx.newPage();
    page.setDefaultTimeout(30000);
    await page.goto('/login');
    await page.getByLabel('Email', { exact: true }).fill(uid + '@onemed.example');
    await page.getByLabel('Password', { exact: true }).fill(pass);
    await page.getByRole('button', {name:'Log in', exact:true}).click();
    await page.waitForURL(url => url.pathname === home);
    return page;
  }
  const desk = await session('op-desk', '/app/pharmacy');
  await desk.goto('/app/pharmacy/profile');
  const practice = desk.locator('.pharmacy-profile');
  await desk.getByLabel('Phone Number', { exact:true }).fill('');
  await desk.getByLabel('Latitude', { exact:true }).fill('');
  await practice.getByRole('button', {name:'Save changes', exact:true}).click();
  await expect(practice.getByRole('alert')).toContainText('together');
  await desk.getByLabel('Longitude', { exact:true }).fill('');
  await practice.getByRole('button', {name:'Save changes', exact:true}).click();
  await expect(practice.getByRole('button', {name:'Save changes', exact:true})).toBeDisabled();
  await desk.reload();
  await expect(desk.getByLabel('Phone Number', { exact:true })).toHaveValue('');
  await expect(desk.getByLabel('Longitude', { exact:true })).toHaveValue('');
  assert.equal((await store.get('pharmacies', pharmacy)).location, null);
  console.log('PASS pharmacy staff clear public phone and location, with partial-coordinate guard and reload');

  const manager = await session('op-manager', '/app/hospital');
  await manager.goto('/app/hospital/settings');
  await manager.getByRole('button', {name:'Edit profile',exact:true}).click();
  const modal = manager.getByRole('dialog');
  await modal.getByLabel('Hospital name', {exact:true}).fill(newName);
  await modal.getByRole('button', {name:'Save profile', exact:true}).click();
  await expect(modal).toHaveCount(0);
  await manager.goto('/app/hospital/staff');
  const row = manager.locator('li').filter({hasText:'Fixture Second Manager'});
  await row.getByRole('button', {name:'Deactivate access', exact:true}).click();
  await modal.getByRole('button', {name:'Deactivate access', exact:true}).click();
  await row.getByRole('button', {name:'Reactivate access', exact:true}).click();
  await expect(modal).toContainText('Previous sessions will not be restored');
  await modal.getByRole('button', {name:'Reactivate access', exact:true}).click();
  await manager.reload();
  await expect(row.getByRole('button', {name:'Deactivate access', exact:true})).toBeVisible();
  console.log('PASS hospital staff deactivation, confirmation and fresh-access reinstatement');

  const system = await session('op-system', '/app/admin');
  await system.goto('/app/admin/organizations?type=hospital');
  const orgSearch = system.getByLabel('Search by name, city or address', { exact:true });
  await orgSearch.fill('not present');
  await system.getByRole('button', { name:'Search organizations', exact:true }).click();
  await expect(system.getByText('No organizations match this view.')).toBeVisible();
  await orgSearch.fill('CAIRO');
  await system.getByRole('button', { name:'Search organizations', exact:true }).click();
  await expect(system.getByRole('heading', { name:newName, exact:true })).toBeVisible();
  await system.getByRole('button', { name:'Clear search', exact:true }).click();
  await system.getByRole('button', { name:'Pending approvals', exact:true }).click();
  await expect(system.getByText('No organizations are waiting for approval.')).toBeVisible();
  await system.getByRole('button', { name:'Organization directory', exact:true }).click();
  await system.getByRole('button', {name:'Edit ' + newName, exact:true}).click();
  const registry = system.getByRole('dialog');
  await expect(registry.getByLabel('Organization name', {exact:true})).toHaveValue(newName);
  assert(await registry.locator('input').evaluateAll(inputs => inputs.some(input => input.value === 'مستشفى الميناء')));
  assert.equal((await store.get('institutions', hospital)).nameAr, 'مستشفى الميناء');
  await registry.getByRole('button', {name:'Cancel', exact:true}).click();
  console.log('PASS platform registry sees corrected English name and retained Arabic spelling');

  await system.goto('/app/admin/organizations?type=pharmacy');
  const edit = system.getByRole('button', {name:'Edit ' + pharmacyName, exact:true});
  await edit.click();
  await registry.getByLabel('Business latitude', {exact:true}).fill('0');
  await registry.getByLabel('Business longitude', {exact:true}).fill('0');
  await registry.getByRole('button', {name:'Save profile', exact:true}).click();
  await expect(registry).toHaveCount(0);
  await edit.click();
  await registry.getByLabel('Business latitude', {exact:true}).fill('');
  await registry.getByLabel('Business longitude', {exact:true}).fill('');
  await registry.getByRole('button', {name:'Save profile', exact:true}).click();
  await expect(registry).toHaveCount(0);
  await desk.reload();
  await expect(desk.getByLabel('Latitude', {exact:true})).toHaveValue('');
  assert.equal((await store.get('pharmacies', pharmacy)).location, null);
  console.log('PASS system administrator can set a zero pair then withdraw the map pin');
} finally {
  try { await browser?.close(); } finally {
    try { await vite?.close(); } finally {
      if (apiServer) await new Promise(resolve => apiServer.close(resolve));
      const target = await realpath(scratch);
      if (dirname(target) === temp && basename(target).startsWith('onemed-ops-smoke-')) await rm(target, { recursive: true, force: true });
    }
  }
}
