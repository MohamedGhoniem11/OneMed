import type { Browser, Page, Response, TestInfo } from '@playwright/test';
import { SYNTHETIC } from '../../scripts/seed.mjs';
import { buildAdminFixtures, ORGANIZATION_FIXTURE_HOSPITALS } from '../../scripts/seed-admin-fixtures.mjs';
import { adminJourneyPharmacies } from './admin-journey-seed.mjs';
import { expect, expectNoOverflow } from './fixtures';

type TestProject = keyof typeof adminJourneyPharmacies;
type Actor = { uid: string; name: string; email: string; password: string; role: string; institutionId?: string };
type RowData = { hospitalId?: string; patientId?: string; doctorId?: string; patientAgreed?: boolean; state?: string;
  institutionId?: string; observedAt?: string; type?: string; lifecycle?: string; reviewed?: boolean };

const doc = buildAdminFixtures();
const allActors = [...SYNTHETIC.users, ...doc.users] as Actor[];
const enrollmentRows = (doc.rows as [string, string, RowData][])
  .filter(([kind, , row]) => kind === 'hospitalEnrollments' && row.state === 'active' && row.patientAgreed)
  .map(([, , row]) => row);
const ids = { desktop: 'alx', tablet: 'cai', mobile: 'giz' } as const;

function actor(uid: string) {
  const found = allActors.find(row => row.uid === uid);
  if (!found) throw new Error('Missing synthetic browser actor: ' + uid);
  return found;
}

export function scenario(project: string) {
  const device = project as TestProject;
  const key = ids[device];
  const keys = Object.values(ids);
  const hospital = ORGANIZATION_FIXTURE_HOSPITALS.find(row => row.key === key);
  const peer = ORGANIZATION_FIXTURE_HOSPITALS.find(row => row.key === keys[(keys.indexOf(key) + 1) % keys.length]);
  if (!hospital || !peer) throw new Error('Missing independent hospital fixture: ' + project);
  const doctor = actor('demo8_doctor_' + key + '_1');
  const replacement = actor(key === 'alx' ? 'user_doctor_1' : 'demo8_doctor_' + key + '_2');
  const affected = enrollmentRows.find(row => row.hospitalId === hospital.id && row.doctorId === doctor.uid);
  const peerPatient = enrollmentRows.find(row => row.hospitalId === peer.id);
  if (!affected?.patientId || !peerPatient?.patientId) throw new Error('Missing expected synthetic roster assignment');
  const rosterIds = new Set(enrollmentRows.filter(row => row.hospitalId === hospital.id).map(row => row.patientId));
  const asOf = new Date().toISOString();
  const currentMonth = asOf.slice(0, 7);
  // Derive simple published counts from the input rows, not any endpoint
  // response or the dashboard's own evaluator. Legacy fixture rows outside
  // the explicitly agreed roster do not count.
  const published = (doc.rows as [string, string, RowData][]).filter(([collection, , row]) =>
    collection === 'records' && row.institutionId === hospital.id && rosterIds.has(row.patientId)
    && row.lifecycle === 'accessible' && row.reviewed === true && row.observedAt
    && row.observedAt.startsWith(currentMonth) && row.observedAt <= asOf);
  const currentRecords = new Set(published.map(([, , row]) => row.patientId)).size >= 5 ? published.length : null;
  return {
    manager: actor(hospital.adminId), peerManager: actor(peer.adminId),
    doctor, replacement, affected: actor(affected.patientId), peerPatient: actor(peerPatient.patientId),
    rosterCount: rosterIds.size,
    currentRecords,
    system: actor('user_admin'), patient: actor('user_patient_4'),
    pharmacy: adminJourneyPharmacies[device],
    activeHospitals: [...SYNTHETIC.institutions, ...doc.institutions]
      .filter(row => row.type === 'hospital' && row.active === true && row.verified === true).length,
  };
}

export async function adminContext(browser: Browser, baseURL: string | undefined, info: TestInfo) {
  const { userAgent, isMobile, hasTouch, deviceScaleFactor, viewport } = info.project.use;
  const context = await browser.newContext({
    baseURL, userAgent, isMobile, hasTouch, deviceScaleFactor, viewport, serviceWorkers: 'block',
  });
  return { context, page: await context.newPage() };
}

export async function login(page: Page, profile: Pick<Actor, 'email' | 'password'>, home: string) {
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill(profile.email);
  await page.getByLabel('Password', { exact: true }).fill(profile.password);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === home);
}

export async function fromPortal(page: Page, route: string) {
  const nav = page.getByRole('navigation', { name: 'Primary navigation', exact: true });
  await expect(nav).toBeVisible();
  const visibleTab = nav.locator('a[href="' + route + '"]');
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0);
  if (await visibleTab.isVisible()) {
    if (touch) await visibleTab.tap();
    else await visibleTab.click();
  } else {
    const more = nav.getByRole('button', { name: 'More', exact: true });
    if (touch) await more.tap();
    else await more.click();
    const item = page.getByRole('dialog', { name: 'More', exact: true })
      .locator('a[href="' + route + '"]');
    if (touch) await item.tap();
    else await item.click();
  }
  await expect(page, 'Navigate from the role menu to ' + route).toHaveURL(url => url.pathname === route);
}

export async function expectPage(page: Page, heading: string) {
  await expect(page.getByRole('heading', { name: heading, exact: true, level: 1 })).toBeVisible();
  await expectNoOverflow(page);
}

export function observeAdminBrowser(page: Page) {
  const seen: Array<{ elapsedText: string; url?: string }> = [];
  const expected = new Map<string, number>();
  page.on('pageerror', error => seen.push({ elapsedText: error.message }));
  page.on('console', message => {
    if (message.type() === 'error') seen.push({ elapsedText: message.text(), url: message.location().url });
  });
  return {
    knownWidgetFixture(response: Response) {
      expect(new URL(response.url()).pathname).toBe('/api/admin/integration-health');
      expect(response.status()).toBe(503);
      expected.set(response.url(), 503);
    },
    errors(secret?: string) {
      return seen.filter(({ elapsedText, url }) => {
        const code = url ? expected.get(url) : undefined;
        return code !== 503 || !/^Failed to load resource: the server responded with a status of 503\b/i.test(elapsedText);
      }).map(({ elapsedText }) => secret ? elapsedText.replaceAll(secret, '[synthetic invitation redacted]') : elapsedText);
    },
  };
}

export async function closeDrawerIfOpen(page: Page) {
  const open = page.getByRole('dialog');
  if (await open.isVisible()) await open.getByRole('button', { name: 'Close', exact: true }).click();
}
