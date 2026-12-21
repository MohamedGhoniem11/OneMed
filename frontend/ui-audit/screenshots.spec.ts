import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { SYNTHETIC } from '../../scripts/seed.mjs';
import { portals, publicPages, type Role } from './routes';
import { responsiveGeometry } from './geometry';

// This opt-in browser audit leaves only deliberately selected viewport PNGs
// and redacted manifests. In particular, never serialize page URLs wholesale,
// storage state, DOM snapshots, browser errors or requests.
const origin = 'http://127.0.0.1:4173';
const root = fileURLToPath(new URL('../../', import.meta.url));
const phase = process.env.ONEMED_UI_PHASE as 'before' | 'after';
const mobileMatrix = process.env.ONEMED_UI_MOBILE_MATRIX === '1';
const labelRefresh = process.env.ONEMED_UI_LABEL_REFRESH === '1';
const parentRun = process.env.ONEMED_UI_PARENT_RUN;
if (labelRefresh && (!mobileMatrix || phase !== 'after' || !parentRun || !/^[\dTZ:.-]+-\d+$/.test(parentRun))) {
  throw new Error('Visible-label refresh requires a completed parent mobile after run.');
}
const fixturePatient = 'user_patient_1';
const axeSetting = process.env.ONEMED_UI_AXE || '';
const onlyStates = process.env.ONEMED_UI_STATES_ONLY === '1';
const refreshDoctorHome = process.env.ONEMED_UI_REFRESH_DOCTOR_HOME === '1';
const roles = new Set((process.env.ONEMED_UI_ROLE || '').split(',').filter(Boolean));
const stateRole = process.env.ONEMED_UI_STATES_FILTER;
const knownRoles = new Set(['public', ...portals.map(portal=>portal.role)]);
if (mobileMatrix && (refreshDoctorHome || onlyStates || roles.size || stateRole)) throw new Error('The responsive matrix cannot omit role or route groups.');
const expectedMatrixRoutes = new Set([
  ...publicPages.map(page => page.route), ...portals.flatMap(portal => portal.pages.map(page => page.route)),
  '/app', '/app/notifications', '/emergency/:token', '/nfc/:token', '/qr/:token',
]);
if (refreshDoctorHome && (phase!=='after' || onlyStates || roles.size)) throw new Error('Doctor home refresh requires the final manifest and no other filters.');
if ((roles.size && (Array.from(roles).some(role=>!knownRoles.has(role)) || onlyStates)) || (stateRole && (!onlyStates || !knownRoles.has(stateRole)))) throw new Error('Invalid UI audit role filter.');
const coreAudits = new Set(['landing','login','register','overview','records','emergency-studio','inbox','ingestion','organizations']);
const legacyBearerRoutes = new Set(['/qr/:token']);
type RuleResult = { id:string; impact:string|null; nodes:number };
const routeAliases:Record<string,string> = {
  '/app/hospital/connections':'/app/hospital/settings',
  '/app/hospital/analytics':'/app/hospital',
  '/app/admin/institutions':'/app/admin/organizations?type=hospital',
  '/app/admin/pharmacies':'/app/admin/organizations?type=pharmacy',
  '/app/admin/population':'/app/admin',
  '/app/admin/reports':'/app/admin',
  '/f/:token':'/prescription-link-retired',
};
type Diagnostics = { appErrors:number; blockedExternal:number; viewportOverflowPx:number };
type Capture = {
  role:string; id:string; route:string; resolvedRoute:string; file?:string;
  outcome:'captured' | 'skipped'; reason?:string; diagnostics?:Diagnostics; keyboard?:{ focusInside:boolean; escapeCloses:boolean; restoreFocus:boolean; footerVisible:boolean; bodyScrollContained:boolean; bottomFieldReachable:boolean }
    | { nativeSkipTab:boolean; skipVisible:boolean; mainFocused:boolean; callFocused:boolean };
  renderTiming?:{ lcpMs:number|null; layoutShiftCount:number|null };
  axe?:{ violations:RuleResult[]; incomplete:RuleResult[]; failed?:boolean };
  responsive?:Awaited<ReturnType<typeof responsiveGeometry>>;
};

function ownContext(browser:Browser, options:Parameters<Browser['newContext']>[0]) {
  return browser.newContext({ ...options, baseURL:origin, serviceWorkers:'block', reducedMotion:'reduce',
    acceptDownloads:false, locale:'en-US' });
}

async function openPage(context:BrowserContext) {
  const page = await context.newPage();
  page.setDefaultTimeout(6_000);
  const pending = new Set<object>();
  const outside = new Set<string>();
  let errors = 0;
  let blocked = 0;
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    outside.add(url.href);
    blocked++;
    return route.abort('blockedbyclient');
  });
  page.on('pageerror', () => { errors++; });
  page.on('console', msg => {
    if (msg.type() === 'error' && !outside.has(msg.location().url)) errors++;
  });
  page.on('request', req => {
    if (new URL(req.url()).origin === origin && new URL(req.url()).pathname.startsWith('/api/')) pending.add(req);
  });
  page.on('requestfinished', req => pending.delete(req));
  page.on('requestfailed', req => pending.delete(req));
  return { page, pending, reset() { errors = 0; blocked = 0; }, counters() { return { errors, blocked }; } };
}

type AuditPage = Awaited<ReturnType<typeof openPage>>;

async function waitForScreen(audit:AuditPage) {
  await audit.page.locator('main, h1, h2, [role=main]').first().waitFor({ state:'visible' });
  let quiet = 0;
  for (let i = 0; i < 35; i++) {
    await new Promise(resolve => setTimeout(resolve, 100));
    if (!audit.pending.size && !(await audit.page.locator('.skeleton:visible, .skeleton-card:visible, [role=status][aria-busy=true]:visible').count())) {
      if (++quiet === 3) break;
    } else quiet = 0;
  }
  await audit.page.evaluate(async () => { await Promise.race([document.fonts.ready, new Promise(resolve => setTimeout(resolve, 300))]); });
}

async function login(page:Page, role:Role, uid?:string) {
  const user = SYNTHETIC.users.find((row:{ role:string; uid:string }) => row.role === role && (!uid || row.uid === uid));
  if (!user || !user.email.endsWith('@example.com')) return false;
  try {
    await page.goto('/login', { waitUntil:'domcontentloaded' });
    await page.getByLabel('Email', { exact:true }).fill(user.email);
    await page.getByLabel('Password', { exact:true }).fill(user.password);
    await page.getByRole('button', { name:'Log in', exact:true }).click();
    await page.waitForURL(url => url.pathname === portals.find(portal => portal.role === role)?.home);
    return true;
  } catch {
    return false;
  }
}

async function ownerRequest(owner:Page, endpoint:string, method:'POST'|'PATCH', data:Record<string,unknown>) {
  const session = await owner.evaluate(() => JSON.parse(localStorage.getItem('onemed.session') || 'null')?.token);
  if (typeof session !== 'string' || !session) return null;
  return owner.request.fetch(endpoint, { method, data, headers:{ Authorization:'Bearer ' + session } });
}

async function issue(owner:Page, endpoint:string, expectedPrefix:string, data:Record<string,unknown>) {
  try {
    const response = await ownerRequest(owner, endpoint, 'POST', data);
    if (!response) return null;
    if (!response.ok()) return null;
    const issued = await response.json();
    const link = new URL(issued.url);
    if (link.origin !== origin || !link.pathname.startsWith(expectedPrefix) || link.search || link.hash
      || typeof issued.token !== 'string' || link.pathname !== expectedPrefix + issued.token) return null;
    return { link, bearer:issued.token as string };
  } catch {
    return null;
  }
}

function noCredentialsInScreenshot(page:Page, bearer?:string) {
  return page.evaluate(value => {
    const tokenNodes = value ? Array.from(document.querySelectorAll('body *')).filter(node =>
      Array.from(node.childNodes).some(child => child.nodeType === Node.TEXT_NODE && child.textContent?.includes(value))) : [];
    // The legacy consent screen renders the capability as text. Redact before
    // rendering any screenshot (including full-page extra), or refuse capture.
    for (const node of tokenNodes) node.setAttribute('data-audit-credential-mask', '');
    for (const node of document.querySelectorAll('main input, main td, main span, main bdi')) {
      const idValue = node instanceof HTMLInputElement ? node.value : node.childElementCount === 0 ? node.textContent || '' : '';
      if (/\b\d{10,14}\b/.test(idValue)) node.setAttribute('data-audit-private-text', '');
    }
    if (value && Array.from(document.querySelectorAll('input,textarea')).some(node =>
      (node as HTMLInputElement).value.includes(value))) return false;
    if (Array.from(document.querySelectorAll('input[type=password]')).some(node =>
      (node as HTMLInputElement).value !== '')) return false;
    return !document.querySelector('canvas[aria-label*="QR" i], img[alt*="QR code" i][src^="data:"]');
  }, bearer);
}

type AxeRunner = { run: (options:unknown) => Promise<{
  violations:Array<{ id:string; impact:string|null; nodes:unknown[] }>;
  incomplete:Array<{ id:string; impact:string|null; nodes:unknown[] }>;
}> };

async function runAxe(page:Page):Promise<NonNullable<Capture['axe']>> {
  try {
    const asset = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
    const content = await readFile(asset, 'utf8');
    await page.addScriptTag({ content });
    return await page.evaluate(async () => {
      const runner = (window as Window & { axe?:AxeRunner }).axe;
      if (!runner) return { violations:[], incomplete:[], failed:true };
      const outcome = await runner.run({ runOnly:{ type:'tag',
        values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'] } });
      const compact = (rows:typeof outcome.violations) => rows.map(({ id, impact, nodes }) =>
        ({ id, impact, nodes:nodes.length }));
      return { violations:compact(outcome.violations), incomplete:compact(outcome.incomplete) };
    });
  } catch {
    return { violations:[], incomplete:[], failed:true };
  }
}

async function reportManualReviewShapes(page:Page, label:string) {
  try {
    const asset = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
    if (!(await page.evaluate(() => Boolean((window as Window & { axe?:AxeRunner }).axe)))) {
      await page.addScriptTag({ content:await readFile(asset, 'utf8') });
    }
    const grouped = await page.evaluate(async ()=>{
      const runner = (window as Window & { axe?:AxeRunner }).axe;
      if (!runner) return null;
      const report = await runner.run({ runOnly:{ type:'rule', values:['color-contrast','label-content-name-mismatch'] } });
      const fixed = [
        ['account', '.avatar-btn'], ['rail-brand', '.rail-brand'], ['rail-control', '.rail-link'],
        ['language', '.lang-btn'], ['mobile-dock', '.tabbar-link'], ['print-only', '.print-only'],
        ['clinical-timeline', '.timeline, .timeline-item'], ['status-pill', '.badge'],
        ['clinical-table', '.tbl, .table-wrap'], ['stat', '.stat'],
        ['chart', '.doctor-analytics-plot, svg'], ['helper-copy', '.muted, .hint, .disclaimer'],
        ['other-control', 'button, select, label, input, a'], ['main', 'main'], ['shell-other', '.app-shell'],
      ];
      const counts:Record<string,Record<string,number>> = {};
      for (const rule of report.incomplete) {
        const bucket = counts[rule.id] ??= {};
        for (const item of rule.nodes as Array<{ target?:unknown[] }>) {
          let found:Element|null = null;
          try {
            const selector = item.target?.[0];
            if (typeof selector === 'string') found=document.querySelector(selector);
          } catch { /* A closed root is only recorded as unclassified. */ }
          const key = fixed.find(([,selector])=>found?.closest(selector))?.[0] ?? 'unclassified';
          bucket[key] = (bucket[key] || 0) + 1;
        }
      }
      return counts;
    });
    // Deliberately fixed category names and frequencies; no text or axe target selectors.
    console.log(label+' manual-review class buckets: '+JSON.stringify(grouped));
  } catch {
    console.log(label+' manual-review class buckets not available.');
  }
}
test('capture real OneMed routes with disposable synthetic data', async ({ browser }, info) => {
  const viewportName = info.project.name.replace(/-capture$/,'');
  const { viewport, userAgent, deviceScaleFactor, hasTouch, isMobile } = info.project.use;
  if (!viewport) throw new Error('Audit viewport missing.');
  const outputBase = process.env.ONEMED_UI_BASELINE_MANIFEST_DIR;
  if (outputBase && (!onlyStates || phase !== 'before' || !/[\\/]reports[\\/]ui[\\/]before[\\/]?$/.test(outputBase))) throw new Error('External evidence path is only for a pinned baseline snapshot.');
  const output = mobileMatrix ? join(root, 'reports', 'ui', 'mobile', labelRefresh ? 'labels-after' : phase, viewportName)
    : outputBase ? join(outputBase, viewportName) : roles.size
    ? join(root, 'reports', 'ui', 'review', 'partial', phase, viewportName) : join(root, 'reports', 'ui', phase, viewportName);
  const options = { viewport, userAgent, deviceScaleFactor, hasTouch, isMobile };
  let captures:Capture[] = [];
  const manifestPath = join(output, 'manifest.json');
  const builtIndex = mobileMatrix ? createHash('sha256').update(await readFile(join(root,'frontend','dist','index.html'))).digest('hex') : undefined;
  const pinned = process.env.ONEMED_UI_PINNED_REVISION;
  if (pinned && (!outputBase || !/^[a-f0-9]{7,40}$/.test(pinned))) throw new Error('Invalid pinned audit source.');
  const revision = pinned || execFileSync('git', ['rev-parse','--short','HEAD'], { cwd:root, encoding:'utf8' }).trim();
  const sourceEdited = !pinned && Boolean(execFileSync('git', ['status','--porcelain','--','frontend/src'], { cwd:root, encoding:'utf8' }).trim());
  if (phase === 'before' && sourceEdited) throw new Error('Refusing to overwrite baseline evidence with changed app source.');
  await mkdir(output, { recursive:true });
  if (phase==='before' || onlyStates || refreshDoctorHome) {
    const priorText = await readFile(manifestPath,'utf8').catch((error:NodeJS.ErrnoException)=>{
      if (error.code==='ENOENT') return null;
      throw error;
    });
    const prior = priorText ? JSON.parse(priorText) : null;
    if (prior && prior.revision!==revision) throw new Error('Refusing to replace evidence from another source revision.');
    if (onlyStates || refreshDoctorHome) {
      if (!prior) throw new Error('Supplemental captures require a matching full manifest.');
      captures = prior.captures;
    }
  }
  const setCapture = (next:Capture) => {
    const index = captures.findIndex(row=>row.id===next.id && row.role===next.role);
    if (index === -1) captures.push(next);
    else captures[index] = next;
  };
  const stamp = () => writeFile(manifestPath, JSON.stringify({
    phase, revision, sourceEdited, viewport, browser:info.project.use.defaultBrowserType ?? info.project.use.browserName,
    dataset:'discarded local synthetic fixtures only; external traffic blocked',
    axeMode:axeSetting || 'disabled', ...(mobileMatrix ? { expectedRoutePatterns:expectedMatrixRoutes.size, responsiveRun:process.env.ONEMED_UI_RESPONSIVE_RUN || null, buildIndexSha256:builtIndex, ...(labelRefresh ? { target:'visible-labels-and-hospital-touch', parentRun } : {}) } : {}),
    captures,
  }, null, 2) + '\n');
  async function skip(role:string, id:string, route:string, reason:string) {
    setCapture({ id, role, route, resolvedRoute:routeAliases[route] ?? route, outcome:'skipped', reason });
    await stamp();
  }
  async function capture(audit:AuditPage, role:string, id:string, route:string, path = route,
    { bearer, ready, action, fullPage, keyboardReview }: { bearer?:string; ready?:RegExp; action?:(page:Page)=>Promise<void>; fullPage?:boolean; keyboardReview?:(page:Page)=>Promise<Capture['keyboard']> } = {}) {
    audit.reset();
    const canonical = route === '/app'
      ? portals.find(portal => portal.role === role)?.home ?? route
      : routeAliases[route] ?? route;
    const { page } = audit;
    try {
      if (new URL(path, origin).origin !== origin) return await skip(role, id, route, 'Not on the dedicated loopback preview.');
      await page.goto(path, { waitUntil:'domcontentloaded', timeout:10_000 });
      await page.waitForURL(url => {
        if (routeAliases[route] || route === '/app') return url.pathname + url.search === canonical;
        return url.pathname === new URL(path, origin).pathname;
      });
      await waitForScreen(audit);
      if (route === '/app/hospital/patients') await page.getByRole('table',{ name:'Patient roster', exact:true }).waitFor();
      if (ready) await page.getByRole('heading', { name:ready }).first().waitFor({ state:'visible' });
      if (action) { await action(page); await waitForScreen(audit); }
      if (!(await noCredentialsInScreenshot(page, bearer))) return await skip(role, id, route, 'Credential safeguard rejected capture.');
      const file = role + '/' + id + '.png';
      const target = join(output, role, id + '.png');
      await mkdir(dirname(target), { recursive:true });
      if (route === '/app/hospital/patients') {
        // Redact on the actual roster text nodes so masks behind a modal
        // cannot paint over unrelated controls in the foreground sheet.
        const mark = (nodes:Element[]) => nodes.forEach(node=>node.setAttribute('data-audit-private-text',''));
        await page.locator('table tbody td:first-child strong, table tbody td:first-child bdi').evaluateAll(mark);
        await page.getByRole('dialog').getByRole('heading').first().evaluateAll(mark);
      }
      await page.screenshot({ path:target, animations:'disabled', caret:'hide', scale:'css', fullPage,
        style:'[data-audit-private-text]{background:#52677d!important;border-radius:2px!important}' +
          '[data-audit-private-text],[data-audit-private-text] *{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important}',
        mask:[page.locator('[data-audit-credential-mask]')], maskColor:'#52677d' });
      const { errors, blocked } = audit.counters();
      const responsive = mobileMatrix ? await responsiveGeometry(page) : undefined;
      const viewportOverflowPx = responsive?.appWidthOverflow ?? await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth));
      const shouldAudit = !(phase==='before' && legacyBearerRoutes.has(route)) && !fullPage && (axeSetting === 'all' || (axeSetting === '1' && coreAudits.has(id)));
      const axe = shouldAudit ? await runAxe(page) : undefined;
      const keyboard = keyboardReview ? await keyboardReview(page) : undefined;
      const renderTiming = role==='public' && id==='landing' ? await page.evaluate(()=>
        (window as Window & { auditRenderTiming?:Capture['renderTiming'] }).auditRenderTiming) : undefined;
      setCapture({ id, role, route, resolvedRoute:canonical, file, outcome:'captured',
        diagnostics:{ appErrors:errors, blockedExternal:blocked, viewportOverflowPx }, ...(axe ? { axe } : {}), ...(keyboard ? { keyboard } : {}), ...(renderTiming ? { renderTiming } : {}), ...(responsive ? { responsive } : {}) });
      await stamp();
    } catch {
      await skip(role, id, route, 'Known synthetic screen did not settle or render safely.');
    }
  }

  if (labelRefresh) {
    const selected: Array<{ role:Role; id:string; route:string; from?:string; rtl?:boolean; action?:(page:Page)=>Promise<void> }> = [
      { role:'patient', id:'messages', route:'/app/patient/messages' },
      { role:'patient', id:'messages-thread', route:'/app/patient/messages', action:async page => {
        await page.getByRole('button', { name:/^Dr\. Karim Hassan/ }).first().click();
        await page.getByRole('log', { name:'Messages' }).getByText(/Thank you, doctor/i).waitFor();
      } },
      { role:'doctor', id:'messages', route:'/app/doctor/messages' },
      { role:'pharmacy', id:'inbox', route:'/app/pharmacy' },
      { role:'pharmacy', id:'alias-app', route:'/app' },
      { role:'pharmacy', id:'messages', route:'/app/pharmacy/messages' },
      { role:'pharmacy', id:'order-chat-thread', route:'/app/pharmacy/messages', from:'/app/pharmacy', action:async page => {
        await page.getByRole('link', { name:/^Order chat/i }).first().click();
        await page.waitForURL(url => url.pathname === '/app/pharmacy/messages');
        await page.getByRole('log', { name:'Messages', exact:true }).waitFor();
        await page.waitForFunction(() => !document.querySelector('.thread-log[aria-busy="true"]'));
      } },
      { role:'pharmacy', id:'overview-ar', route:'/app/pharmacy', rtl:true },
      { role:'hospital_admin', id:'overview', route:'/app/hospital' },
      { role:'hospital_admin', id:'alias-analytics', route:'/app/hospital/analytics' },
      { role:'hospital_admin', id:'alias-app', route:'/app' },
      { role:'hospital_admin', id:'records-chart', route:'/app/hospital', action:async page => {
        await page.getByRole('region',{name:'Records and visits by month',exact:true}).scrollIntoViewIfNeeded();
      } },
      { role:'hospital_admin', id:'records-table', route:'/app/hospital', action:async page => {
        const panel = page.getByRole('region',{name:'Records and visits by month',exact:true});
        await panel.getByRole('button',{name:'View as table',exact:true}).click();
        await panel.getByRole('table').getByRole('row').last().scrollIntoViewIfNeeded();
      } },
      { role:'hospital_admin', id:'attention-touch', route:'/app/hospital', action:async page => {
        await page.locator('.admin-dash-attention a[href="/app/hospital/doctors"]').scrollIntoViewIfNeeded();
      } },
      { role:'hospital_admin', id:'overview-ar', route:'/app/hospital', rtl:true },
    ];
    for (const role of ['patient','doctor','pharmacy','hospital_admin'] as const) {
      const context = await ownContext(browser, options);
      try {
        const audit = await openPage(context);
        const ready = await login(audit.page, role);
        for (const row of selected.filter(item=>item.role===role)) {
          if (!ready) { await skip(role, row.id, row.route, 'Disposable local fixture login unavailable.'); continue; }
          if (row.rtl) await context.addInitScript(() => localStorage.setItem('onemed.lang', 'ar'));
          await capture(audit, role, row.id, row.route, row.from ?? row.route, { action:async page => {
            if (row.action) await row.action(page);
            if (role === 'hospital_admin') {
              const box = await page.locator('.admin-dash-attention a[href="/app/hospital/doctors"]').boundingBox();
              if (!box || box.width < 44 || box.height < 44) throw new Error('Hospital attention link touch rectangle is under its measured floor.');
            }
          } });
        }
      } finally { await context.close(); }
    }
    const failed = captures.filter(row => {
      const responsive = row.responsive;
      if (row.outcome !== 'captured' || row.diagnostics?.appErrors || row.diagnostics?.viewportOverflowPx || !responsive
        || responsive.dockCaptions.clipped || responsive.dockCaptions.wrapped) return true;
      if (row.role === 'hospital_admin') return false;
      const field = responsive.inputs[row.id.includes('thread') ? 'textarea' : 'search'];
      return !field?.count || field.visibleLabel !== field.count || field.named !== field.count
        || (responsive.touchProfile && field.below16);
    }).length;
    if (failed || captures.length !== selected.length) throw new Error('Visible-label refresh did not verify all affected states; see the redacted manifest.');
    console.log(viewportName + ': ' + captures.length + ' affected states verified for visible labels and Hospital link hit area; original whole-route evidence unchanged.');
    return;
  }

  const publicContext = await ownContext(browser, options);
  try {
    await publicContext.addInitScript(() => {
      const timing = { lcpMs:null as number|null, layoutShiftCount:null as number|null };
      (window as Window & { auditRenderTiming?:typeof timing }).auditRenderTiming = timing;
      if (typeof PerformanceObserver === 'undefined') return;
      if (PerformanceObserver.supportedEntryTypes.includes('largest-contentful-paint')) {
        new PerformanceObserver(events => {
          const candidates = events.getEntries();
          if (candidates.length) timing.lcpMs = Math.round(candidates[candidates.length-1].startTime);
        }).observe({ type:'largest-contentful-paint', buffered:true });
      }
      if (PerformanceObserver.supportedEntryTypes.includes('layout-shift')) {
        timing.layoutShiftCount = 0;
        new PerformanceObserver(events => {
          timing.layoutShiftCount = (timing.layoutShiftCount || 0) +
            events.getEntries().filter(row=>!(row as PerformanceEntry & { hadRecentInput?:boolean }).hadRecentInput).length;
        }).observe({ type:'layout-shift', buffered:true });
      }
    });
    if (!onlyStates && !refreshDoctorHome && (!roles.size || roles.has('public'))) {
    const publicAudit = await openPage(publicContext);
    for (const row of publicPages) await capture(publicAudit, 'public', row.id, row.route, row.navigate);
    await capture(publicAudit, 'public', 'landing-full', '/', '/', { fullPage:true });
    const arabicContext = await ownContext(browser, options);
    try {
      await arabicContext.addInitScript(() => localStorage.setItem('onemed.lang', 'ar'));
      const arabic = await openPage(arabicContext);
      const localized = mobileMatrix ? publicPages : publicPages.slice(0, 3);
      for (const row of localized) await capture(arabic, 'public', row.id + '-ar', row.route, row.navigate);
    } finally { await arabicContext.close(); }
    }
  } finally { await publicContext.close(); }

  for (const portal of portals) {
    if (refreshDoctorHome && portal.role !== 'doctor') continue;
    if (roles.size && !roles.has(portal.role)) continue;
    if (stateRole && stateRole !== portal.role) continue;
    if (onlyStates && !['patient','doctor','hospital_admin','admin','lab_staff'].includes(portal.role)) continue;
    const context = await ownContext(browser, options);
    try {
      const audit = await openPage(context);
      const signedIn = await login(audit.page, portal.role);
      const routes = [
        ...portal.pages, { id:'alias-app', route:'/app' }, { id:'shared-notifications', route:'/app/notifications' },
      ];
      const chosen = refreshDoctorHome ? routes.filter(row=>row.id==='overview'||row.id==='alias-app')
        : onlyStates ? routes.filter(row=>portal.role==='patient'&&row.id==='alias-app') : routes;
      for (const row of chosen) {
        if (signedIn) await capture(audit, portal.role, row.id, row.route, 'navigate' in row ? row.navigate : undefined,
          refreshDoctorHome ? { action:async page=>{
            await page.getByRole('heading',{name:/^Good Morning/i}).waitFor();
            if (await page.getByText('System Online',{exact:true}).count()) throw new Error('Unsupported health badge still displayed.');
          }} : undefined);
        else await skip(portal.role, row.id, row.route, 'Disposable local fixture login unavailable.');
      }
      if (refreshDoctorHome) {
        if (signedIn) {
          await reportManualReviewShapes(audit.page, viewportName+'/doctor-home');
          await audit.page.goto('/app/doctor/patients/'+fixturePatient, {waitUntil:'domcontentloaded'});
          await waitForScreen(audit);
          await reportManualReviewShapes(audit.page, viewportName+'/doctor-viewer');
        }
        continue;
      }
      if (!onlyStates && portal.role === 'patient' && signedIn
        && (viewportName === 'mobile' || (mobileMatrix && await audit.page.getByRole('navigation', { name:'Primary navigation' })
          .getByRole('button', { name:'More', exact:true }).isVisible()))) {
        await capture(audit, 'patient', 'navigation-more', portal.home, portal.home, { action:async page => {
          await page.getByRole('navigation', { name:'Primary navigation' }).getByRole('button', { name:'More', exact:true }).click();
          await page.getByRole('dialog', { name:'More', exact:true }).waitFor();
        } });
      }
      if (!signedIn) continue;
      if (mobileMatrix && portal.role === 'pharmacy') {
        await capture(audit, 'pharmacy', 'order-chat-thread', '/app/pharmacy/messages', portal.home, { action:async page => {
          await page.getByRole('link', { name:/^Order chat/i }).first().click();
          await page.waitForURL(url => url.pathname === '/app/pharmacy/messages');
          await page.getByRole('log', { name:'Messages', exact:true }).waitFor();
          await page.waitForFunction(() => !document.querySelector('.thread-log[aria-busy="true"]'));
        } });
      }
      if (mobileMatrix && portal.role === 'hospital_admin') {
        await capture(audit, 'hospital_admin', 'records-chart', portal.home, portal.home, { action:async page => {
          await page.getByRole('region',{name:'Records and visits by month',exact:true}).scrollIntoViewIfNeeded();
        } });
      }
      if (mobileMatrix && portal.role === 'admin') {
        await capture(audit, 'admin', 'organizations-chart', portal.home, portal.home, { action:async page => {
          await page.getByRole('region',{name:'New organizations by month',exact:true}).scrollIntoViewIfNeeded();
        } });
      }
      if (portal.role === 'patient') await capture(audit, 'patient', 'messages-thread', '/app/patient/messages', '/app/patient/messages', { action:async page => {
        await page.getByRole('button', { name:/^Dr\. Karim Hassan/ }).first().click();
        await page.getByRole('log', { name:'Messages' }).getByText(/Thank you, doctor/i).waitFor();
      } });
      if (portal.role === 'patient') await capture(audit, 'patient', 'consents-rights-dialog', '/app/patient/consents', '/app/patient/consents', { action:async page => {
        await page.getByRole('button', { name:'Request deletion', exact:true }).click();
        await page.getByRole('dialog', { name:'Request data deletion', exact:true }).waitFor();
      } });
      if (portal.role === 'lab_staff') await capture(audit, 'lab_staff', 'history-records', '/app/lab/history', '/app/lab/history', { action:async page => {
        await page.getByRole('main').getByRole('tab', { name:/^(Medical )?Records$/i }).click();
        await page.getByRole('main').getByRole('table').first().waitFor();
      } });
      if (portal.role === 'lab_staff' && !onlyStates) await capture(audit, 'lab_staff', 'history-record-action', '/app/lab/history', '/app/lab/history', { action:async page => {
        const main = page.getByRole('main');
        await main.getByRole('tab', { name:/^(Medical )?Records$/i }).click();
        await main.getByRole('button', { name:'Archive', exact:true }).first().scrollIntoViewIfNeeded();
      } });
      if (portal.role === 'doctor') await capture(audit, 'doctor', 'analytics-populated', '/app/doctor/analytics', '/app/doctor/analytics', { action:async page => {
        await page.getByLabel('Consented patient', { exact:true }).selectOption(fixturePatient);
        await page.getByRole('region', { name:'Cross-date and institution comparison', exact:true }).waitFor();
      } });
      if (portal.role === 'doctor' && !onlyStates) await capture(audit, 'doctor', 'analytics-populated-chart-detail', '/app/doctor/analytics', '/app/doctor/analytics', { action:async page => {
        await page.getByLabel('Consented patient', { exact:true }).selectOption(fixturePatient);
        await page.getByRole('region', { name:'Cross-date and institution comparison', exact:true }).scrollIntoViewIfNeeded();
      } });
      if (portal.role === 'doctor' && !onlyStates) await capture(audit, 'doctor', 'analytics-populated-table', '/app/doctor/analytics', '/app/doctor/analytics', { action:async page => {
        await page.getByLabel('Consented patient', { exact:true }).selectOption(fixturePatient);
        await page.getByRole('button',{ name:'View as table', exact:true }).click();
        await page.getByRole('table',{name:'Cross-date and institution comparison',exact:true}).scrollIntoViewIfNeeded();
      } });
      if (portal.role === 'hospital_admin') await capture(audit, 'hospital_admin', 'records-table', portal.home, portal.home, { action:async page => {
        const panel = page.getByRole('region', { name:'Records and visits by month', exact:true });
        await panel.getByRole('button', { name:'View as table', exact:true }).click();
        await panel.getByRole('table').getByRole('row').last().scrollIntoViewIfNeeded();
      } });
      if (portal.role === 'hospital_admin' && !onlyStates) {
        await capture(audit, 'hospital_admin', 'patient-roster-assignment', '/app/hospital/patients', '/app/hospital/patients', { action:async page => {
          await page.getByRole('button', { name:/^View details:/i }).first().click();
          const drawer = page.getByRole('dialog');
          await drawer.getByRole('button',{name:'Change assignment',exact:true}).click();
          await drawer.getByRole('combobox',{name:'Replacement doctor',exact:true}).waitFor();
          // No changes or saves: observe the default authorized form only.
        } });
        await capture(audit, 'hospital_admin', 'doctor-invitation-form', '/app/hospital/doctors', '/app/hospital/doctors', { action:async page => {
          await page.getByRole('button',{name:'Add doctor',exact:true}).click();
          await page.getByRole('dialog',{name:'Add doctor',exact:true}).getByLabel('Full name',{exact:true}).waitFor();
          // Empty form only; never submit or render a credential link.
        } });
      }
      if (portal.role === 'admin') {
        const trigger = audit.page.getByRole('button', { name:/^Permissions for /i }).first();
        const surface = audit.page.getByRole('dialog', { name:/^Permissions: /i });
        await capture(audit, 'admin', 'organization-permissions', '/app/admin/organizations', '/app/admin/organizations', {
          action:async () => { await trigger.focus(); await audit.page.keyboard.press('Enter'); await surface.waitFor(); },
          keyboardReview:async page => {
            const focusInside = await surface.evaluate(node => node.contains(document.activeElement));
            const controls = [
              surface.getByRole('button',{name:'Cancel',exact:true}),
              surface.getByRole('button',{name:'Save permissions',exact:true}),
            ];
            const footerVisible = (await Promise.all(controls.map(control => control.evaluate(node => {
              const box = node.getBoundingClientRect();
              return box.height>0 && box.top>=0 && box.bottom<=document.documentElement.clientHeight+1;
            })))).every(Boolean);
            const { bodyScrollContained, bottomFieldReachable } = await surface.locator('.modal-body').evaluate(body=>{
              const overflow = getComputedStyle(body).overflowY;
              const bodyScrollContained = overflow==='auto' || overflow==='scroll';
              const savedScroll = body.scrollTop;
              body.scrollTop = body.scrollHeight;
              const field = body.querySelector('input:last-of-type');
              const fields = body.querySelectorAll('input');
              const last = fields[fields.length-1] || field;
              const rect = last?.getBoundingClientRect();
              const box = body.getBoundingClientRect();
              const bottomFieldReachable = !!rect && rect.top>=box.top-1 && rect.bottom<=box.bottom+1;
              body.scrollTop = savedScroll;
              return { bodyScrollContained, bottomFieldReachable };
            });
            await page.keyboard.press('Escape');
            const escapeCloses = await surface.waitFor({ state:'hidden', timeout:2000 }).then(() => true, () => false);
            const restoreFocus = escapeCloses && await trigger.evaluate(node => document.activeElement === node);
            return { focusInside, escapeCloses, restoreFocus, footerVisible, bodyScrollContained, bottomFieldReachable };
          },
        });
      }
      if (mobileMatrix && signedIn) {
        await context.addInitScript(() => localStorage.setItem('onemed.lang','ar'));
        await capture(audit, portal.role, 'overview-ar', portal.home, portal.home, { action:async page => {
          await page.waitForFunction(() => document.documentElement.dir === 'rtl');
        } });
      }
    } finally { await context.close(); }
  }

  if (refreshDoctorHome) {
    await stamp();
    const updated = captures.filter(row=>row.role==='doctor'&&(row.id==='overview'||row.id==='alias-app'));
    if (updated.length!==2 || updated.some(row=>row.outcome!=='captured')) throw new Error('Final clinician home refresh did not capture both intended routes.');
    return;
  }
  if ((roles.size && !roles.has('public')) || (stateRole && stateRole !== 'public')) {
    await stamp();
    if (!captures.some(row=>row.outcome==='captured')) throw new Error('No screen could be captured; see redacted manifest.');
    return;
  }
  const issuer = await ownContext(browser, options);
  const responder = await ownContext(browser, options);
  try {
    const { page:owner } = await openPage(issuer);
    const publicAudit = await openPage(responder);
    // Each Plan 12 wave starts a new disposable API. Its two projects use different owners.
    const firstInWave = ['phone-320','phone-390','desktop-1440'].includes(viewportName);
    const subject = (mobileMatrix ? firstInWave : viewportName === 'desktop') ? 'user_patient_3' : 'user_patient_5';
    if (await login(owner, 'patient', subject)) {
      const activeLinks = new Map<string, NonNullable<Awaited<ReturnType<typeof issue>>>>();
      if (!onlyStates) for (const row of [
        { id:'emergency-qr', route:'/emergency/:token', prefix:'/emergency/', endpoint:'/api/emergency/qr' },
        { id:'emergency-nfc', route:'/nfc/:token', prefix:'/nfc/', endpoint:'/api/nfc' },
      ]) {
        const issued = await issue(owner, row.endpoint, row.prefix, {});
        if (issued) activeLinks.set(row.prefix, issued);
        if (issued) await capture(publicAudit, 'public', row.id, row.route, issued.link.href,
          { bearer:issued.bearer, ready:/^Emergency Medical ID$/i, action:async page => {
            await page.locator('main a[href="tel:123"]').waitFor();
            if (await page.getByText('Blood type',{exact:true}).count() ||
              await page.getByRole('heading',{ name:/^Shared allergy information$/i }).count() ||
              await page.getByRole('button',{name:/First-Aid AI/i}).count()) throw new Error('Default scope is not minimal.');
          }, keyboardReview:row.id==='emergency-qr' ? async page => {
            const skip = page.getByRole('link',{name:'Skip to main content',exact:true});
            const traversal = browser.browserType().name()==='webkit' ? 'Alt+Tab' : 'Tab';
            await page.keyboard.press(traversal);
            const nativeSkipTab = await skip.evaluate(node=>document.activeElement===node);
            if (!nativeSkipTab) await skip.focus();
            const skipVisible = await skip.evaluate(node=>{
              const rect=node.getBoundingClientRect();
              return rect.top>=0 && rect.left>=0 && rect.height>0 && rect.bottom<=document.documentElement.clientHeight;
            });
            await page.keyboard.press('Enter');
            const mainFocused = await page.locator('main#emergency-content').evaluate(node=>document.activeElement===node);
            await page.keyboard.press(traversal);
            // Never press Enter or click Call; measure tab focus only.
            const callFocused = await page.locator('main a[href="tel:123"]').evaluate(node=>document.activeElement===node);
            return { nativeSkipTab, skipVisible, mainFocused, callFocused };
          } : undefined });
        else await skip('public', row.id, row.route, 'Synthetic emergency link issuance unavailable.');
      }
      const configured = await ownerRequest(owner, '/api/emergency/privacy', 'PATCH', { showBloodType:true, showAllergies:true }).catch(() => null);
      const subjectProfile = SYNTHETIC.patients.find((row:{ uid:string })=>row.uid===subject);
      const expectedBlood = subjectProfile?.bloodGroup;
      const expectedAllergy = subjectProfile?.allergies?.[0];
      for(const state of [
        { id:'emergency-fields', route:'/emergency/:token', prefix:'/emergency/', endpoint:'/api/emergency/qr' },
        ...(onlyStates ? [] : [{ id:'emergency-nfc-fields', route:'/nfc/:token', prefix:'/nfc/', endpoint:'/api/nfc' }]),
      ]) {
        const expanded = configured?.ok() && expectedBlood && expectedAllergy
          ? (activeLinks.get(state.prefix) ?? await issue(owner, state.endpoint, state.prefix, {})) : null;
        if (expanded) {
          const observed = async (page:Page) => {
            await page.locator('main a[href="tel:123"]').waitFor();
            await page.getByText(expectedBlood,{exact:true}).first().waitFor();
            await page.getByText(expectedAllergy,{exact:true}).first().waitFor();
          };
          await capture(publicAudit, 'public', state.id, state.route, expanded.link.href,
            { bearer:expanded.bearer, ready:/^Emergency Medical ID$/i, action:async page => {
              await page.getByRole('heading', { name:/critical allergies/i }).waitFor();
              await observed(page);
            } });
          await capture(publicAudit, 'public', state.id + '-ar', state.route, expanded.link.href,
            { bearer:expanded.bearer, ready:/^Emergency Medical ID$/i, action:async page => {
              await page.getByRole('button', { name:'العربية', exact:true }).click();
              await page.locator('main').getByRole('heading',{name:'بطاقة الطوارئ الطبية',exact:true}).waitFor();
              await page.waitForFunction(() => document.documentElement.dir === 'rtl');
              await observed(page);
            } });
        } else {
          await skip('public', state.id, state.route, 'Synthetic opt-in link unavailable.');
          await skip('public', state.id + '-ar', state.route, 'Synthetic opt-in link unavailable.');
        }
      }
    } else if (!onlyStates) {
      await skip('public', 'emergency-qr', '/emergency/:token', 'Synthetic link owner login unavailable.');
      await skip('public', 'emergency-nfc', '/nfc/:token', 'Synthetic link owner login unavailable.');
    }
    if (onlyStates) { await stamp(); return; }
    const doctorIssuer = await ownContext(browser, options);
    try {
      const { page:doctor } = await openPage(doctorIssuer);
      const issued = await login(doctor, 'doctor')
        ? await issue(doctor, '/api/connect/qr', '/qr/', { patientId:fixturePatient, scope:['records'], purpose:'Synthetic consultation' })
        : null;
      if (issued) await capture(publicAudit, 'public', 'consent-qr', '/qr/:token', issued.link.href,
        { bearer:issued.bearer, action:async page => {
          await page.getByRole('button', { name:/grant consent/i }).waitFor();
        } });
      else await skip('public', 'consent-qr', '/qr/:token', 'Synthetic connection link issuance unavailable.');
    } finally { await doctorIssuer.close(); }
  } finally { await Promise.all([issuer.close(), responder.close()]); }
  await stamp();
  const count = captures.filter(row => row.outcome === 'captured').length;
  console.log(viewportName + ': ' + count + ' captured; ' + (captures.length-count) + ' skipped with manifest reason.');
  if (!count) throw new Error('No audited screenshots resulted; see redacted manifest.');
  if (mobileMatrix) {
    const actual = new Set(captures.filter(row=>row.outcome === 'captured').map(row=>row.route));
    const missing = Array.from(expectedMatrixRoutes).filter(pattern=>!actual.has(pattern)).length;
    const runtime = captures.filter(row=>row.diagnostics?.appErrors).length;
    const overflow = captures.filter(row=>row.diagnostics?.viewportOverflowPx).length;
    const noGeometry = captures.filter(row=>row.outcome === 'captured' && !row.responsive).length;
    const dockCaptionFailures = captures.filter(row=>row.responsive &&
      (row.responsive.dockCaptions.clipped || row.responsive.dockCaptions.wrapped)).length;
    const skipped = captures.length - count;
    if (missing || runtime || overflow || noGeometry || dockCaptionFailures || skipped) throw new Error(
      'Responsive evidence contains failures: ' + JSON.stringify({ missing, runtime, overflow, noGeometry, dockCaptionFailures, skipped })
      + '. See the redacted manifest for stable role/route labels.');
  }
});
