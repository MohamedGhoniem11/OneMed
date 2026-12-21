// Always seed and boot a disposable, synthetic API; never borrow a running server.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { seedAdminJourneyPharmacies } from './admin-journey-seed.mjs';

const tempRoot = realpathSync(tmpdir());
const dataDir = mkdtempSync(join(tempRoot, 'onemed-playwright-'));
const env = {
  ...process.env,
  NODE_ENV: 'development',
  HOST: '127.0.0.1',
  PORT: '3000',
  PERSISTENCE: 'local',
  AUTH_PROVIDER: 'local',
  STORAGE_DRIVER: 'local',
  LLM_DRIVER: 'direct',
  MFA_ENABLED: 'false',
  AUTH_OTP_DEV_DELIVERY: 'false',
  FIREBASE_PHONE_AUTH: 'false',
  AUTH_COOKIE_SECURE: 'false',
  AUTH_COOKIE_SAMESITE: 'lax',
  AUTH_RATE_LIMIT_MAX: '100', // All viewports share one loopback address.
  RATE_LIMIT_DISABLED: 'false',
  // All synthetic browsers share one loopback IP. Keep limiting enabled,
  // but allow this disposable all-portals run to finish without exhausting it.
  RATE_LIMIT_MAX: '2500',
  CORS_ORIGINS: 'http://127.0.0.1:4173',
  PUBLIC_BASE_URL: 'http://127.0.0.1:4173',
  DOTENV_CONFIG_PATH: join(dataDir, '.unused-env'),
  LOCAL_DATA_DIR: dataDir,
  UPLOAD_DIR: join(dataDir, 'uploads'),
  BACKUP_DIR: join(dataDir, 'backups'),
};

for (const name of [
  'AUTH_COOKIE_DOMAIN', 'AUTH_JWT_SECRET', 'UPLOAD_ENCRYPTION_KEY',
  'GOOGLE_APPLICATION_CREDENTIALS', 'FIREBASE_SERVICE_ACCOUNT_JSON',
  'FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST',
  'FIREBASE_PROJECT_ID', 'FIREBASE_API_KEY', 'FIREBASE_STORAGE_BUCKET',
  'FUNCTIONS_BASE_URL', 'GEMINI_API_KEY',
]) delete env[name];

process.on('exit', () => {
  try {
    const target = realpathSync(dataDir);
    if (dirname(target) === tempRoot && basename(target).startsWith('onemed-playwright-')) {
      rmSync(target, { recursive: true, force: true });
    }
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Could not clean up synthetic Playwright data.');
  }
});

const seed = spawnSync(process.execPath, ['scripts/seed.mjs'], { env, stdio: 'inherit' });
if (seed.error || seed.status !== 0) process.exit(seed.status || 1);

await seedAdminJourneyPharmacies(dataDir);
const care = spawnSync(process.execPath, ['frontend/e2e/care-journey-seed.mjs'], { env, stdio: 'inherit' });
if (care.error || care.status !== 0) process.exit(care.status || 1);

const server = spawn(process.execPath, ['src/server.js'], { env, stdio: 'inherit' });
server.once('error', () => { process.exitCode = 1; });
server.once('exit', (code) => { process.exitCode = code ?? 1; });
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.kill(signal));
}
