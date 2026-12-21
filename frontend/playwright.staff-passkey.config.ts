import { defineConfig, devices } from '@playwright/test';
import { ORIGIN } from './e2e-passkeys/fixture.mjs';

// Run from frontend: npm exec -- playwright test --config playwright.staff-passkey.config.ts
// Chromium CDP supplies virtual hardware; the normal iPad/iPhone suite remains unchanged.
export default defineConfig({
  testDir: './e2e-passkeys',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 1,
  retries: 0,
  outputDir: '../reports/staff-passkey-playwright',
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: ORIGIN,
    serviceWorkers: 'block',
    trace: 'off',
  },
});
