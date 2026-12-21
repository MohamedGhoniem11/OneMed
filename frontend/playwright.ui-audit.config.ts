import { defineConfig, devices } from '@playwright/test';
import standard from './playwright.config';

// Opt-in only. This configuration never adds cases to the regular regression.
if (!['before', 'after'].includes(process.env.ONEMED_UI_PHASE ?? '')) {
  throw new Error('Set ONEMED_UI_PHASE to before or after for the synthetic UI audit.');
}

const includeNav = process.env.ONEMED_UI_VERIFY_NAV === '1';
const refreshDoctorHome = process.env.ONEMED_UI_REFRESH_DOCTOR_HOME === '1';
const refreshTargets = process.env.ONEMED_UI_REFRESH_WITH_REGRESSIONS === '1';
if (refreshTargets && !refreshDoctorHome) throw new Error('Targeted regression sharing requires clinician-home refresh.');
const desktop = { ...devices['Desktop Chrome'], viewport:{ width:1440, height:900 }, deviceScaleFactor:1 };
const mobile = { ...devices['iPhone 13'], viewport:{ width:390, height:844 }, deviceScaleFactor:1 };
const tablet = { ...devices['iPad (gen 7)'] };
const screenshots = 'ui-audit/screenshots.spec.ts';
const admin = 'e2e/admin-platform.spec.ts';
const targetCases = [admin, 'e2e/care-doctor-analytics.spec.ts', 'e2e/pharmacy-journey.spec.ts'];

export default defineConfig({
  ...standard,
  ...(refreshDoctorHome && Array.isArray(standard.webServer) ? {
    webServer:standard.webServer.map((server,index)=>index===1
      ? {...server,command:'npm run preview -- --host 127.0.0.1'} : server),
  } : {}),
  testDir: includeNav || refreshTargets ? '.' : './ui-audit',
  ...(includeNav ? { testMatch:[screenshots,'e2e/design-navigation.spec.ts'] } : {}),
  ...(refreshTargets ? { testMatch:[screenshots,...targetCases] } : {}),
  timeout: 240_000,
  fullyParallel: true,
  workers: 2,
  reporter: 'list',
  outputDir: './test-results/ui-audit-private',
  use: { ...standard.use, trace: 'off', screenshot: 'off', video: 'off' },
  projects: refreshTargets ? [
    // Take immutable-seed photos before the synthetic order journey mutates state.
    { name:'desktop', use:desktop, testMatch:screenshots },
    { name:'mobile-capture', use:mobile, testMatch:screenshots },
    { name:'tablet', use:tablet, testMatch:admin, dependencies:['desktop','mobile-capture'] },
    { name:'mobile', use:mobile, testMatch:targetCases, dependencies:['desktop','mobile-capture'] },
  ] : [
    { name:'desktop', use:desktop },
    { name:'mobile', use:mobile },
    ...(includeNav ? [{ name:'tablet', use:tablet, testMatch:'e2e/design-navigation.spec.ts' }] : []),
  ],
});
