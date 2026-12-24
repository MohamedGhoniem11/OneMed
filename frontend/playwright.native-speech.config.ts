import { defineConfig, devices } from '@playwright/test';
const origin='http://127.0.0.1:4196';
export default defineConfig({
  testDir:'./e2e', testMatch:'native-emergency-speech.spec.ts',
  workers:2, retries:0, timeout:40000, use:{baseURL:origin,trace:'off',video:'off',screenshot:'off',serviceWorkers:'block'},
  reporter:'list', outputDir:'test-results/native-speech',
  webServer:{command:'node node_modules/vite/bin/vite.js build --outDir test-results/native-speech-site && node node_modules/vite/bin/vite.js preview --outDir test-results/native-speech-site --host 127.0.0.1 --port 4196 --strictPort',url:origin,reuseExistingServer:false,timeout:45000,
    env:{VITE_API_MODE:'api',VITE_API_URL:'/api'}},
  projects:[{name:'desktop',use:{...devices['Desktop Chrome']}},{name:'android',use:{...devices['Pixel 7']}},
    {name:'ios-webkit',use:{...devices['iPhone 13']}}],
});
