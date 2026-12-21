import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const origin = 'http://127.0.0.1:4173';
const sampleCount = 5;
const results = fileURLToPath(new URL('../../reports/ui/review/', import.meta.url));

type Shift = { startTime:number; value:number };
type Vitals = { lcpMs:number|null; cls:number };
type TimingWindow = Window & { readLandingAudit?:()=>Vitals };

function median(values:number[]) {
  const ordered = [...values].sort((a,b)=>a-b);
  return ordered[Math.floor(ordered.length / 2)];
}

// Browser-side observers only. No change to the app, third-party endpoint,
// persisted browser state, accounts, or actual production traffic.
test('measure five cold anonymous landing loads in the local production build', async ({ browser }, info) => {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = info.project.use;
  const samples:Vitals[] = [];
  for (let i=0; i<sampleCount; i++) {
    const context = await browser.newContext({
      baseURL:origin, viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, serviceWorkers:'block', locale:'en-US',
    });
    try {
      const page = await context.newPage();
      await page.route('**/*', route => new URL(route.request().url()).origin===origin
        ? route.continue() : route.abort('blockedbyclient'));
      const cdp = await context.newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.setCacheDisabled',{ cacheDisabled:true });
      await page.addInitScript(() => {
        let latestLcp:number|null = null;
        const shifts:Shift[] = [];
        const readLcp = (rows:PerformanceEntry[]) => {
          if (rows.length) latestLcp = rows[rows.length-1].startTime;
        };
        const readShifts = (rows:PerformanceEntry[]) => {
          for (const raw of rows) {
            const shift = raw as PerformanceEntry & { value:number; hadRecentInput:boolean };
            if (!shift.hadRecentInput) shifts.push({ startTime:shift.startTime, value:shift.value });
          }
        };
        const lcp = new PerformanceObserver(list=>readLcp(list.getEntries()));
        const layouts = new PerformanceObserver(list=>readShifts(list.getEntries()));
        lcp.observe({ type:'largest-contentful-paint', buffered:true });
        layouts.observe({ type:'layout-shift', buffered:true });
        (window as TimingWindow).readLandingAudit = () => {
          readLcp(lcp.takeRecords());
          readShifts(layouts.takeRecords());
          let max = 0, total = 0, start = 0, last = 0;
          shifts.sort((a,b)=>a.startTime-b.startTime).forEach((shift,index)=>{
            if (!index || shift.startTime-last > 1000 || shift.startTime-start > 5000) {
              start = shift.startTime;
              total = 0;
            }
            total += shift.value;
            last = shift.startTime;
            max = Math.max(max,total);
          });
          return { lcpMs:latestLcp === null ? null : Math.round(latestLcp), cls:Number(max.toFixed(5)) };
        };
      });
      await page.goto('/', { waitUntil:'load' });
      await expect(page.getByRole('heading',{level:1}).first()).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      // Record late font/layout candidates before finalizing the bounded local run.
      await page.waitForTimeout(1000);
      const sample = await page.evaluate(() => (window as TimingWindow).readLandingAudit?.());
      expect(sample?.lcpMs, 'A real Chromium LCP candidate must be observed').not.toBeNull();
      expect(sample).toBeDefined();
      if (!sample || sample.lcpMs===null) throw new Error('No landed performance timing on the fixed local route.');
      samples.push(sample);
    } finally {
      await context.close();
    }
  }
  const lcpValues = samples.map(sample=>sample.lcpMs as number);
  const clsValues = samples.map(sample=>sample.cls);
  const summarize = (values:number[]) => ({
    median:median(values), min:Math.min(...values), max:Math.max(...values),
  });
  const result = {
    project:info.project.name, viewport, browserVersion:browser.version(), samples,
    mode:'built local preview; synthetic loopback API; anonymous English; no network or CPU throttling',
    cache:'fresh Chromium context per sample, HTTP cache disabled, service workers and external requests blocked',
    observation:'captured after load/fonts plus 1000 ms, without user interaction',
    lcpMs:summarize(lcpValues), cls:summarize(clsValues),
  };
  await mkdir(results,{recursive:true});
  await writeFile(join(results,`landing-performance-${info.project.name}.json`), JSON.stringify(result,null,2)+'\n');
  console.log(info.project.name+': '+JSON.stringify({ n:samples.length, lcpMs:result.lcpMs, cls:result.cls }));
});
