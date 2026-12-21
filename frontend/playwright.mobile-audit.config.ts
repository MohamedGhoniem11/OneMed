import { defineConfig, devices } from '@playwright/test';
import standard from './playwright.config';

if (process.env.ONEMED_UI_MOBILE_MATRIX !== '1' || !['before','after'].includes(process.env.ONEMED_UI_PHASE ?? '')) {
  throw new Error('Use the explicit synthetic mobile-audit runner.');
}

const iphone = devices['iPhone 13'];
const prebuilt = process.env.ONEMED_UI_MOBILE_PREBUILT === '1';
export default defineConfig({
  ...standard,
  ...(Array.isArray(standard.webServer) ? { webServer:standard.webServer.map((server,index) =>
    index === 1 ? { ...server, ...(prebuilt ? { command:'npm run preview -- --host 127.0.0.1' } : {}), stdout:'pipe' } : server) } : {}),
  testDir: './ui-audit',
  testMatch: 'screenshots.spec.ts',
  timeout: 360_000,
  fullyParallel: true,
  workers: 2,
  reporter: 'list',
  outputDir: './test-results/mobile-audit-private',
  use: { ...standard.use, trace:'off', screenshot:'off', video:'off' },
  projects: [
    { name:'phone-320', use:{ ...iphone, viewport:{ width:320, height:568 }, deviceScaleFactor:1 } },
    { name:'phone-360', use:{ ...devices['Pixel 5'], viewport:{ width:360, height:640 }, deviceScaleFactor:1 } },
    { name:'phone-390', use:{ ...iphone, viewport:{ width:390, height:844 }, deviceScaleFactor:1 } },
    { name:'tablet-768', use:{ ...devices['iPad (gen 7)'], viewport:{ width:768, height:1024 }, deviceScaleFactor:1 } },
    { name:'desktop-1440', use:{ ...devices['Desktop Chrome'], viewport:{ width:1440, height:900 }, deviceScaleFactor:1 } },
    { name:'phone-landscape', use:{ ...devices['iPhone 13 landscape'], viewport:{ width:844, height:390 }, deviceScaleFactor:1 } },
  ],
});
