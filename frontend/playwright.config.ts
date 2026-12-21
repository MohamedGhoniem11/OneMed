import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const frontendRoot = fileURLToPath(new URL('.', import.meta.url));
const browserOrigin = 'http://127.0.0.1:4173';

export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  retries: 0,
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  use: {
    baseURL: browserOrigin,
    // Smoke tests exercise network requests rather than the optional PWA cache.
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'node frontend/e2e/start-local-api.mjs',
      cwd: projectRoot,
      url: 'http://127.0.0.1:3000/',
      reuseExistingServer: false,
      timeout: 90_000,
    },
    {
      command: 'npm run build && npm run preview -- --host 127.0.0.1',
      cwd: frontendRoot,
      env: { VITE_API_MODE: 'api', VITE_API_URL: '/api' },
      url: browserOrigin,
      reuseExistingServer: false,
      timeout: 90_000,
    },
  ],
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'tablet', use: { ...devices['iPad (gen 7)'] } },
    { name: 'mobile', use: { ...devices['iPhone 13'] } },
  ],
});
