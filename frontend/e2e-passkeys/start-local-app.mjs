import { randomBytes } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ORIGIN, OTHER_ORIGIN, STAFF, POLICY_ADMIN } from './fixture.mjs';

if (!process.send) throw new Error('This fixture must be started by the isolated Playwright suite.');
const root = realpathSync(tmpdir());
const dataDir = mkdtempSync(join(root, 'onemed-staff-passkey-'));
const frontend = fileURLToPath(new URL('../', import.meta.url));
const { hostname, port } = new URL(ORIGIN);

process.on('exit', () => {
  const target = realpathSync(dataDir);
  if (dirname(target) === root && basename(target).startsWith('onemed-staff-passkey-')) {
    rmSync(target, { recursive: true, force: true });
  }
});

// The runner passes only OS variables. No provider settings or .env are
// loaded; the actual Express app and browser code use this synthetic fixture.
Object.assign(process.env, {
  NODE_ENV: 'development', HOST: hostname, PORT: port,
  PERSISTENCE: 'local', AUTH_PROVIDER: 'local', LOCAL_DATA_DIR: dataDir,
  STORAGE_DRIVER: 'local', UPLOAD_DIR: join(dataDir, 'uploads'), LLM_DRIVER: 'direct',
  MFA_ENABLED: 'true', AUTH_OTP_DEV_DELIVERY: 'false', FIREBASE_PHONE_AUTH: 'false',
  AUTH_JWT_SECRET: randomBytes(32).toString('hex'), AUTH_COOKIE_SECURE: 'false',
  RATE_LIMIT_DISABLED: 'false', AUTH_RATE_LIMIT_MAX: '36',
  DOTENV_CONFIG_PATH: devNull, PUBLIC_BASE_URL: ORIGIN,
  // CORS permits the second loopback origin to expose the stricter RP binding.
  CORS_ORIGINS: [ORIGIN, OTHER_ORIGIN].join(','),
});

const [
  { default: app }, { getIdp }, { getStore }, { createServer }, { default: react },
] = await Promise.all([
  import('../../src/app.js'), import('../../src/auth/index.js'), import('../../src/store/index.js'),
  import('vite'), import('@vitejs/plugin-react'),
]);
await getIdp().createUser({ uid: STAFF.id, displayName: STAFF.name, email: STAFF.email, password: STAFF.password });
await getIdp().setCustomUserClaims(STAFF.id, { role: 'doctor' });
await getStore().set('users', STAFF.id, {
  id: STAFF.id, name: STAFF.name, email: STAFF.email, role: 'doctor', status: 'active',
});
await getStore().set('doctors', STAFF.id, {
  id: STAFF.id, userId: STAFF.id, specialty: 'Family medicine', active: true, verified: true,
});

await getIdp().createUser({ uid: POLICY_ADMIN.id, displayName: POLICY_ADMIN.name, email: POLICY_ADMIN.email, password: POLICY_ADMIN.password });
await getIdp().setCustomUserClaims(POLICY_ADMIN.id, { role: 'admin' });
await getStore().set('users', POLICY_ADMIN.id, {
  name: POLICY_ADMIN.name, email: POLICY_ADMIN.email, role: 'admin', status: 'active',
});

const vite = await createServer({
  root: frontend, configFile: false, envDir: false, cacheDir: join(dataDir, 'vite'),
  server: { host: hostname, port: Number(port), strictPort: true, hmr: false },
  plugins: [react(), {
    name: 'onemed-synthetic-passkey-api',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (/^\/api(?:\/|\?|$)/u.test(req.url ?? '')) app(req, res);
        else next();
      });
    },
  }],
});
async function stop() {
  await vite.close();
  if (process.connected) process.disconnect();
}
process.once('disconnect', () => { void vite.close(); });
process.once('message', (message) => { if (message === 'stop') void stop(); });
await vite.listen();
process.send('ready');
