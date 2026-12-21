import type { APIRequestContext, BrowserContext, Page } from '@playwright/test';
import { SYNTHETIC } from '../../scripts/seed.mjs';

export const origin = 'http://127.0.0.1:4173';
export type Role = 'patient'|'doctor'|'lab_staff'|'pharmacy'|'hospital_admin'|'admin';
type Session = { token:string; expiresAt:string; user:{ uid:string; role:Role } };

export async function signIn(request:APIRequestContext, role:Role, uid?:string):Promise<Session> {
  const account = SYNTHETIC.users.find((row:{role:string;uid:string})=>row.role===role && (!uid || row.uid===uid));
  if (!account || !account.email.endsWith('@example.com')) throw new Error('Known synthetic sign-in fixture missing.');
  const response = await request.post(origin+'/api/auth/login',{data:{email:account.email,password:account.password},maxRedirects:0});
  if (!response.ok()) throw new Error('Local synthetic sign-in failed: '+response.status());
  const auth = await response.json();
  if (typeof auth?.accessToken!=='string' || auth.user?.uid!==account.uid || auth.user?.role!==role
      || !Number.isFinite(Date.parse(auth.refreshExpiresAt))) throw new Error('Unexpected synthetic sign-in shape.');
  return {token:auth.accessToken, expiresAt:auth.refreshExpiresAt, user:auth.user};
}
export async function applySession(context:BrowserContext, session:Session) {
  // An actual local login has already succeeded. This in-memory adapter
  // starts authenticated navigations cold without prefetching login bundles.
  await context.addInitScript(({ base, session })=>{
    if (location.origin===base) localStorage.setItem('onemed.session', JSON.stringify(session));
  }, {base:origin, session});
}
export async function responderLink(request:APIRequestContext, session:Session) {
  // One legitimate owner-initiated QR capability for a known synthetic actor.
  const response = await request.post(origin+'/api/emergency/qr',{data:{},maxRedirects:0,
    headers:{authorization:'Bearer '+session.token}});
  if (!response.ok()) throw new Error('Local synthetic emergency QR issuance failed: '+response.status());
  const {url} = await response.json();
  let resolved:URL;
  try { resolved = new URL(url); } catch { throw new Error('Invalid responder URL shape.'); }
  if (resolved.origin!==origin || !/^\/emergency\/om_em_v3_[a-zA-Z0-9_-]+$/.test(resolved.pathname)
    || resolved.search || resolved.hash) throw new Error('Unexpected local responder URL.');
  return resolved.href;
}
export type Scenario = { id:string; role?:Role; route:string; heading:RegExp; interaction:string;
  ready?:(page:Page)=>Promise<void>; act:(page:Page)=>Promise<void> };
const wait = async (page:Page, label:RegExp) => {
  await page.getByRole('heading',{name:label}).first().waitFor({state:'visible'});
};
const table = async (page:Page, name:string) => {
  const section = page.getByRole('region',{name,exact:true});
  await section.getByRole('button',{name:'View as table',exact:true}).tap();
  await section.getByRole('table').waitFor();
};
const quickNav = async (page:Page) => {
  const trigger=page.getByRole('banner').getByRole('button',{name:'Search',exact:true});
  await trigger.tap();
  await page.getByRole('dialog',{name:'Quick navigation',exact:true}).getByRole('textbox').waitFor();
};
const bp = (page:Page) => page.getByTestId('patient-bp-section');
const bpChart = async (page:Page) => {
  const section=bp(page);
  await section.waitFor({state:'visible'});
  await section.scrollIntoViewIfNeeded();
  const activate=section.getByRole('button',{name:/^(?:Open|Load|Show|View) (?:the )?blood pressure(?: (?:chart|tracker|readings))?$/i});
  if (await activate.first().isVisible()) await activate.first().tap();
  // Both renderers expose the real measured series; don't accept a heading
  // or loading placeholder when chart implementation changes.
  await section.getByRole('img',{name:/Systolic, Diastolic \(mm Hg\)$/i}).waitFor();
};
export const cases:Scenario[] = [
  {id:'landing',route:'/',heading:/A medical record that follows you/i,interaction:'How it works anchor',
    act:async page=>{
      await page.getByRole('link',{name:'How it works',exact:true}).filter({visible:true}).first().tap();
      await page.waitForURL(url=>url.hash==='#how-it-works');
    }},
  {id:'patient-home',role:'patient',route:'/app/patient',heading:/Welcome back/i,interaction:'Open Quick navigation and wait for named input',act:quickNav},
  {id:'patient-analytics-bp',role:'patient',route:'/app/patient/analytics',heading:/^Patient analytics$/i,
    interaction:'Real populated blood pressure chart → values table',
    ready:async page=>{
      await bpChart(page);
      await page.getByTestId('range-overview-count').waitFor();
    },act:async page=>{
      await bp(page).getByRole('button',{name:'View as table',exact:true}).tap();
      await bp(page).getByRole('table').waitFor();
    }},
  {id:'doctor-home',role:'doctor',route:'/app/doctor',heading:/Good Morning/i,interaction:'Open Quick navigation and wait for named input',act:quickNav},
  {id:'doctor-analytics',role:'doctor',route:'/app/doctor/analytics',heading:/^Clinical analytics$/i,
    interaction:'Choose authorized patient, wait for actual comparison, then tap its table toggle',
    ready:async page=>{
      await page.getByLabel('Consented patient',{exact:true}).locator('option[value="user_patient_1"]').waitFor({state:'attached'});
    },act:async page=>{
      await page.getByLabel('Consented patient',{exact:true}).selectOption('user_patient_1');
      await wait(page,/^Cross-date and institution comparison$/i);
      await page.getByRole('button',{name:'View as table',exact:true}).tap();
      await page.getByRole('table',{name:'Cross-date and institution comparison',exact:true}).waitFor();
    }},
  {id:'lab-intake',role:'lab_staff',route:'/app/lab',heading:/Lab Data Ingestion/i,interaction:'Actual Medical Records tab and labeled search',
    act:async page=>{
      await page.getByRole('tab',{name:'Medical Records',exact:true}).tap();
      await page.getByLabel('Search records',{exact:true}).waitFor();
      await page.getByRole('main').getByRole('table').first().waitFor();
    }},
  {id:'pharmacy-inbox',role:'pharmacy',route:'/app/pharmacy',heading:/Prescription Inbox/i,interaction:'In progress order filter',
    ready:async page=>{ await page.getByTestId('pharmacy-order').first().waitFor(); },
    act:async page=>{
      const filter=page.getByRole('button',{name:/^In progress(?:\s+\d+)?$/i});
      await filter.tap();
      await page.locator('button[aria-pressed="true"]').filter({hasText:/In progress/i}).waitFor();
    }},
  {id:'hospital-overview',role:'hospital_admin',route:'/app/hospital',heading:/Hospital overview/i,interaction:'Records and visits by month → actual values table',
    ready:async page=>{ await page.getByTestId('metric-hospital-roster').waitFor(); },
    act:page=>table(page,'Records and visits by month')},
  {id:'platform-overview',role:'admin',route:'/app/admin',heading:/Platform overview/i,interaction:'Organization type/status → actual values table',
    ready:async page=>{ await page.getByTestId('metric-platform-organizations').waitFor(); },
    act:page=>table(page,'Organizations by type and status')},
  {id:'responder',route:'/emergency/:token',heading:/^Emergency Medical ID$/i,interaction:'Switch public responder to Arabic; no call',
    ready:async page=>{ await page.getByRole('link',{name:'Call 123',exact:true}).waitFor(); },
    act:async page=>{
      await page.getByRole('button',{name:'العربية',exact:true}).tap();
      await page.waitForFunction(()=>document.documentElement.dir==='rtl');
    }},
];

export const probes:{role:Role;label:string;path:string;method?:'POST';data?:Record<string,unknown>}[] = [
  {role:'patient',label:'patient dashboard records',path:'/api/analytics/dashboard/records',method:'POST',data:{}},
  {role:'doctor',label:'consented clinician recipients',path:'/api/analytics/dashboard/recipients'},
  {role:'lab_staff',label:'lab authorized records',path:'/api/records'},
  {role:'pharmacy',label:'pharmacy current orders',path:'/api/pharmacy/orders'},
  {role:'hospital_admin',label:'hospital analytics',path:'/api/hospital-admin/analytics'},
  {role:'admin',label:'platform metrics',path:'/api/admin/metrics'},
  {role:'admin',label:'platform integration configuration',path:'/api/admin/integration-health'},
];
