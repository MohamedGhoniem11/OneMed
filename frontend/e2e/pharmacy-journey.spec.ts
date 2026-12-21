import type { BrowserContextOptions, Page, Request, Route, TestInfo } from '@playwright/test';
import { SYNTHETIC } from '../../scripts/seed.mjs';
import { expect, expectNoOverflow, test as base, watchBrowserErrors } from './fixtures';

type Role = 'patient' | 'doctor' | 'pharmacy';
type SeedActor = { role: string; uid: string; email: string; password: string; name: string; institutionId?: string };
type SeedPharmacy = { id: string; institutionId: string; name: string; status: string; active: boolean };
type ActorPages = { patient: Page; doctor: Page; pharmacy: Page };

function fixtureActor(role: Role) {
  const actors = SYNTHETIC.users as SeedActor[];
  const actor = actors.find(candidate => candidate.role === role);
  if (!actor) throw new Error('Missing synthetic portal actor: ' + role);
  return actor;
}
function fixturePharmacies() {
  const desk = fixtureActor('pharmacy');
  const approved = (SYNTHETIC.pharmacies as SeedPharmacy[]).filter(item => item.active && item.status === 'approved');
  const initial = approved.find(item => item.institutionId === desk.institutionId);
  const replacement = approved.find(item => item.institutionId !== desk.institutionId);
  if (!initial || !replacement) throw new Error('Expected a fixture pharmacy desk and a different approved pharmacy');
  return { initial, replacement };
}

// The default patient page has the shared role-smoke diagnostics. The other
// two sessions use fresh browser contexts with the same project device.
const test = base.extend<{ actors: ActorPages }>({
  actors: async ({ browser, page, baseURL }, use, testInfo) => {
    const { userAgent, isMobile, hasTouch, deviceScaleFactor } = testInfo.project.use;
    const contextOptions: BrowserContextOptions = {
      baseURL, userAgent, isMobile, hasTouch, deviceScaleFactor,
      viewport: page.viewportSize(), serviceWorkers: 'block',
    };
    const clinician = await browser.newContext(contextOptions);
    const pharmacyDesk = await browser.newContext(contextOptions);
    const doctor = await clinician.newPage();
    const pharmacy = await pharmacyDesk.newPage();
    const doctorErrors = watchBrowserErrors(doctor);
    const pharmacyErrors = watchBrowserErrors(pharmacy);
    let beforeClose: { doctor: number; pharmacy: number } | undefined;
    try {
      await use({ patient: page, doctor, pharmacy });
      const allDoctorErrors = doctorErrors();
      const allPharmacyErrors = pharmacyErrors();
      beforeClose = { doctor: allDoctorErrors.length, pharmacy: allPharmacyErrors.length };
      // Match the default page fixture: every error while the app is live
      // fails, separately from socket cancellations caused by harness cleanup.
      expect(allDoctorErrors, 'Clinician browser errors').toEqual([]);
      expect(allPharmacyErrors, 'Pharmacy browser errors').toEqual([]);
    } finally {
      await Promise.all([clinician.close(), pharmacyDesk.close()]);
      if (beforeClose) {
        const afterClose = { doctor: doctorErrors().length, pharmacy: pharmacyErrors().length };
        if (afterClose.doctor !== beforeClose.doctor || afterClose.pharmacy !== beforeClose.pharmacy) {
          await testInfo.attach('browser-context-cleanup-diagnostics', {
            body: JSON.stringify({ beforeClose, afterClose }),
            contentType: 'application/json',
          });
        }
      }
    }
  },
});

const patientRxPath = '/app/patient/prescriptions';
const doctorRxPath = '/app/doctor/prescriptions';
const inboxPath = '/app/pharmacy';

async function loginAs(page: Page, role: Role) {
  const actor = fixtureActor(role);
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill(actor.email);
  await page.getByLabel('Password', { exact: true }).fill(actor.password);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page).toHaveURL(new RegExp('/app/' + role + '$'));
}

function patientCard(page: Page, item: string) {
  return page.getByTestId('prescription-card').filter({ hasText: item });
}
function staffCard(page: Page, item: string) {
  return page.getByTestId('pharmacy-order').filter({ hasText: item });
}
function messages(page: Page) {
  return page.getByRole('log', { name: 'Messages' });
}
function composer(page: Page) {
  return page.getByRole('textbox', { name: 'Type a message', exact: false });
}
function conversation(page: Page) {
  return new URL(page.url()).searchParams.get('conversation');
}

function observeThreadReads(page: Page) {
  const reads = new Set<Request>();
  page.on('request', request => {
    if (request.method() === 'GET' && /^\/api\/messages\/conversations\/[^/]+\/messages$/.test(new URL(request.url()).pathname)) {
      reads.add(request);
    }
  });
  page.on('requestfinished', request => { reads.delete(request); });
  page.on('requestfailed', request => { reads.delete(request); });
  return async () => {
    await expect.poll(() => reads.size, { message: 'Current authorized thread requests settle before leaving' }).toBe(0);
  };
}

// Inject visual viewport metrics, not a native keyboard. The existing browser
// focus, rendering and input path remain real in the emulated device profile.
async function keyboardGeometry(page: Page, shape?: { height:number; offsetTop:number }) {
  await page.evaluate(next => {
    const viewport = window.visualViewport;
    if (!viewport) throw new Error('Missing visual viewport in this browser.');
    for (const key of ['height','offsetTop','scale'] as const) {
      if (next) Object.defineProperty(viewport,key,{
        configurable:true, value:key==='scale' ? 1 : next[key],
      });
      else Reflect.deleteProperty(viewport,key);
    }
    viewport.dispatchEvent(new Event('resize'));
  },shape);
}

async function expectAboveKeyboard(page: Page, height: number, top: number) {
  await expect.poll(async () => composer(page).evaluate((editor, geometry) => {
    const keyboardFrame = editor.closest<HTMLElement>('.thread-view');
    const form = (editor as HTMLTextAreaElement).form;
    const bounds = form?.getBoundingClientRect();
    return {
      fitted: keyboardFrame?.style.getPropertyValue('--keyboard-height'),
      above: Boolean(bounds && bounds.top >= geometry.top && bounds.bottom <= geometry.top + geometry.height + 1),
      editorSize: parseFloat(getComputedStyle(editor).fontSize),
      focused: document.activeElement===editor,
    };
  },{height,top})).toEqual({fitted:height+'px',above:true,editorSize:16,focused:true});
}
async function leaveChat(page: Page, navLabel: string, path: string, settle: () => Promise<void>) {
  await settle();
  const back = page.getByRole('region', { name: 'Messages', exact: true }).getByRole('button', { name: 'Back', exact: true });
  if (await back.isVisible()) await back.click();
  await openPortalPage(page, navLabel, path);
}

async function openPortalPage(page: Page, navLabel: string, path: string) {
  const name = navLabel === 'Prescriptions'
    ? /^(?:Prescriptions|Rx \(Prescriptions\))$/
    : navLabel;
  await page.getByRole('navigation', { name: 'Primary navigation' })
    .getByRole('link', { name, exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === path && url.search === '');
}

async function snapshot(page: Page, testInfo: TestInfo, name: string) {
  if (testInfo.project.name !== 'mobile') return;
  const path = testInfo.outputPath(name + '.png');
  await page.screenshot({ path, animations: 'disabled' });
  await testInfo.attach(name, { path, contentType: 'image/png' });
}

async function publishManual(doctor: Page, item: string) {
  await loginAs(doctor, 'doctor');
  await openPortalPage(doctor, 'Prescriptions', doctorRxPath);
  await doctor.getByRole('button', { name: 'New manual prescription', exact: true }).click();
  await doctor.getByLabel('Patient', { exact: true }).selectOption({ label: fixtureActor('patient').name });
  await doctor.getByLabel('Name', { exact: true }).fill(item);
  await doctor.getByLabel('Dosage', { exact: true }).fill('Fixture amount');
  await doctor.getByLabel('Frequency', { exact: true }).fill('Fixture schedule');
  await doctor.getByLabel('Duration', { exact: true }).fill('Fixture duration');
  await expect(doctor.getByRole('combobox', { name: /pharmacy/i })).toHaveCount(0);
  await expectNoOverflow(doctor);
  await doctor.getByRole('button', { name: 'Review prescription', exact: true }).click();
  await doctor.getByRole('dialog').getByRole('button', { name: 'Publish prescription', exact: true }).click();
  await expect(doctor.getByText(item, { exact: true })).toBeVisible();
  await expect(doctor.getByText('Awaiting patient choice', { exact: true }).first()).toBeVisible();
  await expect(doctor.getByRole('combobox', { name: /pharmacy/i })).toHaveCount(0);
  await expect(doctor.getByRole('button', { name: /choose a pharmacy|send & chat|change pharmacy/i })).toHaveCount(0);
}

test('clinician publishes; patient assigns, chats, receives a reply, and switches to a clean pharmacy thread', async ({ actors }, testInfo) => {
  test.setTimeout(120_000);
  const { patient, doctor, pharmacy } = actors;
  const patientThreadSettled = observeThreadReads(patient);
  const pharmacyThreadSettled = observeThreadReads(pharmacy);
  const { initial, replacement } = fixturePharmacies();
  // Fresh manual prescription per viewport, not a shared seeded order.
  const item = 'Synthetic item ' + testInfo.project.name;
  const question = 'هل يتوفر هذا؟ ' + item;
  const reply = 'Yes, this is available in the synthetic pharmacy: ' + item;

  await test.step('A verified doctor publishes a manual prescription and cannot choose a pharmacy', async () => {
    await publishManual(doctor, item);
    await snapshot(doctor, testInfo, 'doctor-published-prescription');
  });

  await test.step('The patient sees the new prescription and explicitly picks the seeded pharmacist’s approved pharmacy', async () => {
    await loginAs(patient, 'patient');
    await openPortalPage(patient, 'Prescriptions', patientRxPath);
    const card = patientCard(patient, item);
    await expect(card).toBeVisible();
    await expectNoOverflow(patient);
    await snapshot(patient, testInfo, 'patient-unassigned-prescription');

    await card.getByRole('link', { name: 'Browse pharmacies', exact: true }).click();
    await expect(patient.getByRole('heading', { name: 'Select a Pharmacy', exact: true })).toBeVisible();
    await expect(patient.getByRole('heading', { name: initial.name, exact: true })).toBeVisible();
    await expectNoOverflow(patient);
    const initialCard = patient.getByRole('article').filter({
      has: patient.getByRole('heading', { name: initial.name, exact: true }),
    });
    if (testInfo.project.name === 'mobile') {
      const location = patient.getByRole('switch', { name: 'Use My Location', exact: true });
      await expect(location).toHaveAttribute('aria-checked', 'false');
      await expect(initialCard.getByText(/km away/i)).not.toBeVisible();
      await snapshot(patient, testInfo, 'patient-pharmacy-directory-default');

      // A fixture coordinate exists only inside the emulated browser context.
      // The map is inspected, never opened to an external site.
      await patient.context().grantPermissions(['geolocation'], { origin: new URL(patient.url()).origin });
      await patient.context().setGeolocation({ latitude: 31.2, longitude: 29.9 });
      const nearby = patient.waitForResponse(response =>
        new URL(response.url()).pathname === '/api/fulfillment/pharmacies'
          && response.request().headers()['x-onemed-latitude'] === '31.2'
          && response.ok());
      await location.click();
      const response = await nearby;
      expect(new URL(response.url()).searchParams.has('lat')).toBe(false);
      await expect(location).toHaveAttribute('aria-checked', 'true');
      await expect(initialCard.getByText(/km away/i)).toBeVisible();
      await expectNoOverflow(patient);
      await snapshot(patient, testInfo, 'patient-pharmacy-directory-nearby');
      const map = patient.getByRole('link', { name: 'View on Map', exact: true });
      await expect(map).toHaveAttribute('href', /^https:\/\/www\.openstreetmap\.org\/search\?/);
      await map.scrollIntoViewIfNeeded();
      await snapshot(patient, testInfo, 'patient-pharmacy-directory-map');
    }
    await initialCard.getByRole('button', { name: 'Chat with Pharmacy', exact: true }).click();
    await patient.getByRole('dialog').getByRole('button', { name: 'Share and open chat', exact: true }).click();
    await expect(patient).toHaveURL(/\/app\/patient\/messages\?.*conversation=/);
    await expect(composer(patient)).toHaveValue(new RegExp(item));
    await expect(messages(patient)).toContainText('Send the first message.');
    await expect(messages(patient)).not.toContainText(item);
    await expectNoOverflow(patient);
    await snapshot(patient, testInfo, 'patient-editable-availability-draft');

    await composer(patient).fill(question);
    await expect(composer(patient)).toBeInViewport();
    if (testInfo.project.name === 'mobile') {
      const original = patient.viewportSize()!;
      const endpoint = /\/api\/messages\/conversations\/[^/]+\/messages$/;
      let release!: () => void;
      const slow = new Promise<void>(resolve => { release = resolve; });
      const delayedSend = async (route: Route) => {
        if (route.request().method()==='POST') await slow;
        await route.continue();
      };
      await patient.route(endpoint,delayedSend);
      try {
        await composer(patient).focus();
        await keyboardGeometry(patient,{height:480,offsetTop:24});
        await expectAboveKeyboard(patient,480,24);

        await patient.setViewportSize({ width:844,height:390 });
        await keyboardGeometry(patient,{height:215,offsetTop:12});
        await expectAboveKeyboard(patient,215,12);
        await expectNoOverflow(patient);

        await composer(patient).press('Enter');
        await expect(patient.getByRole('button',{name:'Send',exact:true})).toHaveAttribute('aria-busy','true');
        await expect(composer(patient)).toBeEditable();
        const following = 'مسودة جديدة / unsent';
        await composer(patient).fill(following);
        release();
        await expect(messages(patient).getByText(question,{exact:true})).toHaveCount(1);
        await expect(composer(patient)).toHaveValue(following);
        await composer(patient).fill('');
      } finally {
        release();
        await patient.unroute(endpoint,delayedSend);
        await keyboardGeometry(patient);
        await patient.setViewportSize(original);
      }
      await expect.poll(() => composer(patient).evaluate(node =>
        node.closest<HTMLElement>('.thread-view')?.style.getPropertyValue('--keyboard-height'))).toBe('');
    } else {
      await patient.getByRole('button', { name: 'Send', exact: true }).click();
    }
    await expect(messages(patient)).toContainText(question);
  });

  await test.step('Assigned pharmacy opens its own order inbox and replies in the same thread', async () => {
    await loginAs(pharmacy, 'pharmacy');
    await pharmacy.getByRole('searchbox', { name: 'Search medicines' }).fill(item);
    const card = staffCard(pharmacy, item);
    await expect(card).toBeVisible();
    await expectNoOverflow(pharmacy);
    await snapshot(pharmacy, testInfo, 'pharmacy-assigned-inbox');
    await card.getByRole('link', { name: /^Order chat/ }).click();
    await expect(pharmacy).toHaveURL(/\/app\/pharmacy\/messages\?.*conversation=/);
    expect(conversation(pharmacy)).toBe(conversation(patient));
    await expect(messages(pharmacy)).toContainText(question);
    await expect(composer(pharmacy)).toHaveValue('');
    await composer(pharmacy).fill(reply);
    await expectNoOverflow(pharmacy);
    await pharmacy.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(messages(pharmacy)).toContainText(reply);
    await expect(messages(patient)).toContainText(reply);
  });

  await test.step('The patient switches; the next conversation starts clean and the former staff inbox loses the order', async () => {
    const original = conversation(patient);
    expect(original).toBeTruthy();
    // Leave the thread by ordinary navigation; the former staff inbox is
    // checked through its own scoped API/UI, never an invented thread URL.
    await leaveChat(pharmacy, 'Prescription Inbox', inboxPath, pharmacyThreadSettled);
    await pharmacy.getByRole('searchbox', { name: 'Search medicines' }).fill(item);
    await expect(staffCard(pharmacy, item)).toBeVisible();
    await leaveChat(patient, 'Prescriptions', patientRxPath, patientThreadSettled);
    const card = patientCard(patient, item);
    await expect(card.getByText(initial.name, { exact: true }).first()).toBeVisible();
    await card.getByRole('button', { name: 'Change pharmacy', exact: true }).click();
    await card.getByLabel('Choose a different pharmacy', { exact: true }).selectOption(replacement.id);
    await card.getByRole('button', { name: 'Switch & Chat', exact: true }).click();
    await patient.getByRole('dialog').getByRole('button', { name: 'Change and open chat', exact: true }).click();
    await expect(patient).toHaveURL(/\/app\/patient\/messages\?.*conversation=/);
    await expect.poll(() => conversation(patient)).not.toBe(original);
    expect(conversation(patient)).toBeTruthy();
    await expect(composer(patient)).toHaveValue(new RegExp(item));
    await expect(messages(patient)).toContainText('Send the first message.');
    await expect(messages(patient)).not.toContainText(question);
    await expect(messages(patient)).not.toContainText(reply);
    await expectNoOverflow(patient);
    await snapshot(patient, testInfo, 'patient-switched-clean-chat');

    const refreshed = pharmacy.waitForResponse(response =>
      new URL(response.url()).pathname === '/api/pharmacy/orders'
        && response.request().method() === 'GET' && response.ok());
    await pharmacy.getByRole('main').getByRole('button', { name: 'Refresh', exact: true }).click();
    await refreshed;
    await pharmacy.getByRole('searchbox', { name: 'Search medicines' }).fill(item);
    await expect(pharmacy.getByText('No matching orders in the loaded results.', { exact: true })).toBeVisible();
    await expect(staffCard(pharmacy, item)).toHaveCount(0);
    await expectNoOverflow(pharmacy);
  });
});
