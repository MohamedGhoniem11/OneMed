import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

const portal = process.env.ONEMED_PORTAL_PERF;
// Only a short follow-up diagnostic may reuse an already verified after dist.
// The ordinary full after case always builds fresh and runs the build budget.
const diagnostic = process.env.ONEMED_PORTAL_PERF_DIAGNOSTIC;
const useExistingAfterArtifact = portal === 'after'
  && (diagnostic === 'cls' || diagnostic === 'geometry')
  && process.env.ONEMED_PORTAL_PERF_PREBUILT === '1';
if (portal && portal !== 'before' && portal !== 'after') throw new Error('Choose an explicit portal measurement phase.');
if (portal === 'before' && process.env.ONEMED_PORTAL_PERF_ARCHIVED !== 'fa02c84') {
  throw new Error('Before requires the verified fa02c84 production asset snapshot.');
}
if (!portal && process.env.ONEMED_UI_PERF !== '1') {
  throw new Error('Set ONEMED_UI_PERF=1 for the landing sample or ONEMED_PORTAL_PERF for the Plan 12 matrix.');
}

export default defineConfig({
  ...base,
  ...((portal==='before' || useExistingAfterArtifact) && Array.isArray(base.webServer) ? {
    webServer:base.webServer.map((server,index)=>index===1
      ? {...server,command:'npm run preview -- --host 127.0.0.1'} : server),
  } : {}),
  testDir:'./ui-audit',
  testMatch:portal?'portals.performance.ts':'landing.performance.ts',
  timeout:portal?180_000:75_000,
  workers:1,
  reporter:'list',
  outputDir:'./test-results/ui-performance',
  use:{ ...base.use, trace:'off', screenshot:'off', video:'off' },
  projects:portal
    ? [{name:'chromium-mobile-slow4g',use:{...devices['Pixel 7'],viewport:{width:390,height:844},deviceScaleFactor:1}}]
    : [
      {name:'chromium-desktop',use:{...devices['Desktop Chrome'],viewport:{width:1440,height:900}}},
      {name:'chromium-mobile',use:{...devices['Pixel 7'],viewport:{width:390,height:844},deviceScaleFactor:1}},
    ],
});
