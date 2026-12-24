import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

// Focused tests only: adding Android coverage here doesn't alter the main all-role CI matrix.
export default defineConfig({
  ...base,
  testMatch:['**/emergency-interface.spec.ts','**/emergency-responder-rebuild.spec.ts'],
  projects:[
    ...(base.projects ?? []).filter(p => p.name === 'desktop' || p.name === 'mobile'),
    {name:'android',use:{...devices['Pixel 7']}},
  ],
});
