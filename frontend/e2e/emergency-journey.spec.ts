import { test, type BrowserContextOptions, type Page, type Response, type Route } from '@playwright/test';
import { SYNTHETIC } from '../../scripts/seed.mjs';
import { expect, expectNoOverflow, watchBrowserErrors } from './fixtures';

// These tests use only a normally issued synthetic bearer link. Don't save
// URLs, DOM snapshots, video, or automatic screenshots from this spec.
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

const studioRoute = '/app/patient/emergency';
const projectPatients = { desktop: 'user_patient_2', tablet: 'user_patient_4', mobile: 'user_patient_5' } as const;

function portalFixture(project: string) {
  const uid = projectPatients[project as keyof typeof projectPatients];
  const actor = SYNTHETIC.users.find(row => row.uid === uid && row.role === 'patient');
  const profile = SYNTHETIC.patients.find(row => row.uid === uid);
  if (!actor || !profile?.bloodGroup || !profile.chronicDiseases.length) {
    throw new Error('Missing distinct populated synthetic emergency fixture for ' + project);
  }
  return { actor, profile };
}

async function loginPatient(owner: Page, email: string, password: string) {
  // Simulate the unsupported browser directly, never NFC hardware access.
  await owner.addInitScript(() => {
    Object.defineProperty(window, 'NDEFReader', { value: undefined, configurable: true });
  });
  await owner.goto('/login');
  await owner.getByLabel('Email', { exact: true }).fill(email);
  await owner.getByLabel('Password', { exact: true }).fill(password);
  await owner.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(owner).toHaveURL(/\/app\/patient$/);
  // Dashboard Settings/Emergency lives behind More on mobile navigation.
  const nav = owner.getByRole('navigation', { name: 'Primary navigation' });
  await expect(nav).toBeVisible();
  const emergency = nav.getByRole('link', { name: 'Emergency QR / NFC', exact: true });
  if (await emergency.isVisible()) {
    await emergency.click();
  } else {
    await nav.getByRole('button', { name: 'More', exact: true }).click();
    await owner.getByRole('dialog', { name: 'More', exact: true })
      .getByRole('link', { name: /^Emergency QR \/ NFC/ }).click();
  }
  await expect(owner).toHaveURL(url => url.pathname === studioRoute);
}

function publicProfileResponse(response: Response, link: URL) {
  const found = new URL(response.url());
  return found.origin === link.origin && found.pathname === '/api' + link.pathname
    && response.request().method() === 'GET';
}

function redactBearer(text: string, link: URL | undefined) {
  const bearer = link?.pathname.split('/').at(-1);
  return bearer ? text.replaceAll(bearer, '[synthetic emergency link redacted]') : text;
}

// Unlike a page/application JS error, Chromium and WebKit can report the
// expected refused HTTP response as a resource diagnostic. Only the exact
// same-origin API response already confirmed as 404 qualifies.
function observeResponder(page: Page) {
  const seen: Array<{ message: string; url?: string }> = [];
  const confirmedDenials = new Set<string>();
  page.on('pageerror', error => seen.push({ message: error.message }));
  page.on('console', message => {
    if (message.type() === 'error') seen.push({
      message: message.text(), url: message.location().url,
    });
  });
  return {
    expectedDenial(response: Response) {
      expect(response.status(), 'Generic unavailable response, without public health details').toBe(404);
      confirmedDenials.add(response.url());
    },
    errors(link: URL | undefined) {
      return seen.filter(error => !(error.url && confirmedDenials.has(error.url)
        && /^Failed to load resource: the server responded with a status of 404\b/i.test(error.message)))
        .map(error => redactBearer(error.message, link));
    },
  };
}

async function navigateAsResponder(page: Page, link: URL) {
  const profile = page.waitForResponse(response => publicProfileResponse(response, link));
  // Assign from normal user-issued URL, but keep the URL out of action labels
  // and any BrowserContext action error. The callback receives synthetic data.
  await page.evaluate(url => {
    window.setTimeout(() => window.location.replace(url), 0);
  }, link.href);
  return profile;
}

async function confirmAction(page: Page, name: string) {
  await page.getByRole('button', { name, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name, exact: true }).click();
}

async function assertUnavailable(page: Page, bloodGroup: string) {
  await expect(page.getByRole('heading', { name: 'Emergency link unavailable', exact: true })).toBeVisible();
  await expect(page.getByText(bloodGroup, { exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Chronic conditions', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Ask Emergency First-Aid AI', exact: true })).toHaveCount(0);
  await expect(page.getByText(/call (?:your )?local emergency services/i)).toBeVisible();
  await expectNoOverflow(page);
}

test('patient controls emergency visibility and revokes a link that an anonymous responder previously used', async (
  { browser, baseURL },
  testInfo,
) => {
  test.setTimeout(120_000);
  const { actor, profile } = portalFixture(testInfo.project.name);
  const { userAgent, isMobile, hasTouch, deviceScaleFactor, viewport } = testInfo.project.use;
  const contextOptions: BrowserContextOptions = {
    baseURL, userAgent, isMobile, hasTouch, deviceScaleFactor, viewport,
    serviceWorkers: 'block',
  };
  // Close all manually owned pages before Playwright can save an automatic
  // error-context snapshot containing a synthetic bearer URL.
  const ownerContext = await browser.newContext(contextOptions);
  const responderContext = await browser.newContext(contextOptions);
  const owner = await ownerContext.newPage();
  const publicPage = await responderContext.newPage();
  const ownerErrors = watchBrowserErrors(owner);
  const monitor = observeResponder(publicPage);
  let link: URL | undefined;
  try {
    await test.step('Owner finds labelled controls and a QR/link fallback, then opts a field in', async () => {
      await loginPatient(owner, actor.email, actor.password);
      await expect(owner.getByRole('heading', { name: 'NFC & Emergency Studio', exact: true })).toBeVisible();
      await expect(owner.getByText('Not issued', { exact: true })).toBeVisible();
      const privatePanel = owner.locator('section').filter({ has: owner.getByRole('heading', { name: 'Private first-aid preparation', exact: true }) });
      const showPrivateTips = privatePanel.getByRole('button', { name: 'Use my profile and show tips', exact: true });
      await expect(privatePanel.getByRole('link', { name: 'Source: NHS' })).toHaveCount(0);
      const privateResponse = owner.waitForResponse(response => new URL(response.url()).pathname === '/api/emergency/mine/first-aid'
        && response.request().method() === 'POST');
      await showPrivateTips.click();
      const result = await privateResponse;
      expect(result.ok()).toBe(true);
      expect(result.headers()['cache-control']).toBe('no-store');
      if (profile.chronicDiseases.includes('Asthma')) {
        await expect(privatePanel.getByRole('heading', { name: 'Asthma attack preparedness' })).toBeVisible();
      } else {
        await expect(privatePanel.getByText(/No matching tips were found/)).toBeVisible();
      }
      await privatePanel.getByRole('button', { name: 'Hide private tips', exact: true }).click();
      await expect(privatePanel.getByRole('link', { name: 'Source: NHS' })).toHaveCount(0);
      for (const label of [
        'Patient initials', 'Blood type', 'Shared allergy information', 'Chronic conditions',
        'Current medications', 'Emergency contacts', 'Primary physician', 'First-aid assistant',
      ]) {
        const field = owner.getByRole('switch', { name: label, exact: true });
        await expect(field).toBeVisible();
        await expect(field).not.toBeChecked();
      }
      const preview = owner.getByRole('region', { name: 'Responder preview', exact: true });
      await expect(preview.getByText(profile.bloodGroup, { exact: true })).toHaveCount(0);
      const blood = owner.getByRole('switch', { name: 'Blood type', exact: true });
      await blood.focus();
      await blood.press('Space');
      await expect(blood).toBeChecked();
      await expect(preview.getByText(profile.bloodGroup, { exact: true })).toBeVisible();
      await expect(preview.getByText(profile.chronicDiseases[0], { exact: true })).toHaveCount(0);
      if (testInfo.project.name === 'desktop') {
        const assistant = owner.getByRole('switch', { name: 'First-aid assistant', exact: true });
        await assistant.click();
        await expect(assistant).toBeChecked();
      }
      await expect(preview).toHaveAttribute('aria-busy', 'false');
      await expect(owner.getByText(/NFC writing needs a supported phone and browser over HTTPS/i)).toBeVisible();
      await expect(owner.getByRole('button', { name: 'Prepare NFC link', exact: true })).toHaveCount(0);
      await expectNoOverflow(owner);
    });

    await test.step('Owner issues once; anonymous page matches the approved preview', async () => {
      await confirmAction(owner, 'Create emergency link');
      await expect(owner.getByText('Active', { exact: true })).toBeVisible();
      await expect(owner.getByRole('button', { name: 'Copy link', exact: true })).toBeVisible();
      await expect(owner.getByRole('img', { name: 'Emergency QR code', exact: true })).toBeVisible();
      await expect(owner.getByRole('link', { name: 'Download QR', exact: true })).toHaveAttribute('download', 'onemed-emergency.png');
      const display = owner.getByRole('textbox', { name: 'Emergency link', exact: true });
      await expect(display).toBeVisible();
      const candidate = await display.inputValue();
      const origin = new URL(owner.url()).origin;
      expect(URL.canParse(candidate, origin), 'Studio returned a navigable URL').toBe(true);
      const issued = new URL(candidate, origin);
      expect(issued.origin === origin && issued.pathname.startsWith('/emergency/'),
        'Studio issued its own loopback emergency page').toBe(true);
      link = issued;
      await owner.reload();
      const reopened = owner.getByRole('textbox', { name: 'Emergency link', exact: true });
      await expect(reopened).toBeVisible();
      expect(await reopened.inputValue() === issued.href, 'Reload shows the same active QR').toBe(true);
      await owner.getByRole('button', { name: 'Edit details', exact: true }).click();
      const allergies = owner.getByRole('textbox', { name: 'Allergies', exact: true });
      await expect(allergies).toBeVisible();
      await allergies.fill('Synthetic private allergy');
      await owner.getByRole('button', { name: 'Save details', exact: true }).click();
      await expect(owner.getByText('Emergency information saved.', { exact: true })).toBeVisible();
      await owner.getByRole('button', { name: 'Close editor', exact: true }).click();
      await expect(owner.getByText('Synthetic private allergy', { exact: true })).toHaveCount(0);

      expect((await responderContext.storageState()).origins).toHaveLength(0);
      const endpoint = (url: URL) => url.origin === issued.origin && url.pathname === '/api' + issued.pathname;
      let release!: () => void;
      const slow = new Promise<void>(resolve => { release = resolve; });
      const delayedRead = async (route: Route) => { await slow; await route.continue(); };
      if (testInfo.project.name === 'mobile') await publicPage.route(endpoint,delayedRead);
      const pending = navigateAsResponder(publicPage,issued);
      try {
        if (testInfo.project.name === 'mobile') {
          await expect(publicPage.getByText('For urgent help, call your local emergency services.',{exact:true})).toBeVisible();
          await expect(publicPage.locator('a[href^="tel:"]')).toHaveCount(0);
          await expect(publicPage.getByText(profile.bloodGroup,{exact:true})).toHaveCount(0);
          await expectNoOverflow(publicPage);
        }
      } finally { release(); }
      const result = await pending;
      if (testInfo.project.name === 'mobile') await publicPage.unroute(endpoint,delayedRead);
      expect(result.ok()).toBe(true);
      expect(result.headers()['cache-control']).toMatch(/no-store/i);
      const data = await result.json();
      expect(Object.keys(data.visible), 'Only the opted-in emergency field is projected').toEqual(['bloodGroup']);
      await expect(publicPage.getByRole('heading', { name: 'Emergency Medical ID', exact: true })).toBeVisible();
      await expect(publicPage.getByText(profile.bloodGroup, { exact: true })).toBeVisible();
      await expect(publicPage.getByText(profile.chronicDiseases[0], { exact: true })).toHaveCount(0);
      await expect(publicPage.getByRole('heading', { name: 'Chronic conditions', exact: true })).toHaveCount(0);
      await expect(publicPage.getByText(actor.name, { exact: true })).toHaveCount(0);
      await expect(publicPage.getByRole('switch')).toHaveCount(0);
      await expect(publicPage.getByRole('navigation', { name: 'Primary navigation' })).toHaveCount(0);
      const call = publicPage.getByRole('link', { name: /^Call.*123/ });
      await expect(call).toHaveAttribute('href', 'tel:123');
      expect((await call.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
      await expectNoOverflow(publicPage);
      if (testInfo.project.name === 'mobile') {
        await publicPage.getByRole('button', { name: 'العربية', exact: true }).click();
        await expect(publicPage.locator('html')).toHaveAttribute('dir', 'rtl');
        await expect(publicPage.getByText(profile.bloodGroup, { exact: true })).toBeVisible();
        await expectNoOverflow(publicPage);
        await publicPage.getByRole('button', { name: 'English', exact: true }).click();
        await expect(publicPage.locator('html')).toHaveAttribute('dir', 'ltr');
      }
      if (testInfo.project.name === 'desktop') {
        await publicPage.getByRole('button', { name: 'Ask Emergency First-Aid AI', exact: true }).click();
        const chat = publicPage.getByRole('dialog');
        await expect(chat.getByRole('textbox')).toHaveCount(0);
        await chat.getByRole('button', {name: 'Ask AI', exact: true}).click();
        await chat.getByRole('textbox', { name: 'Describe the emergency…', exact: true })
          .fill('What first-aid information is available for a nosebleed?');
        const chatResponse = publicPage.waitForResponse(response => {
          const url = new URL(response.url());
          return url.origin === issued.origin && url.pathname === '/api' + issued.pathname + '/chat'
            && response.request().method() === 'POST';
        });
        await chat.getByRole('button', { name: 'Send', exact: true }).click();
        const outcome = await chatResponse;
        expect(outcome.ok()).toBe(true);
        const { scope, mode } = await outcome.json();
        expect({ scope, mode }).toEqual({ scope: 'first_aid', mode: 'offline' });
        await expect(chat.getByText(/Sources:.*nosebleed/i)).toBeVisible();
        await chat.getByRole('button', {name: 'Quick Answers', exact: true}).click();
        const presetCall = publicPage.waitForRequest(req =>
          req.method() === 'POST' && new URL(req.url()).pathname === '/api' + issued.pathname + '/chat');
        await chat.getByRole('button', {name: 'What is their blood type?', exact: true}).click();
        expect((await presetCall).postDataJSON()).toEqual({preset: 'blood-type', language: 'en'});
        await expect(chat.locator('.msg:not(.me)').last()).toContainText(profile.bloodGroup);
        await expect(chat.locator('.msg:not(.me)').last()).not.toContainText(profile.chronicDiseases[0]);
        await chat.getByRole('button', {name: 'Collapse and not breathing', exact: true}).click();
        await expect(chat.locator('.msg:not(.me)').last()).toContainText(/CPR|chest compressions/i);
        // A colloquial Arabic read-back must stay within the card's public projection.
        await publicPage.keyboard.press('Escape');
        await publicPage.getByRole('button', {name:'العربية', exact:true}).click();
        await publicPage.getByRole('button', {name:'اسأل مسعف الذكاء الاصطناعي', exact:true}).click();
        await chat.getByRole('button', {name:'اسأل الذكاء الاصطناعي', exact:true}).click();
        const box = chat.getByRole('textbox');
        await box.fill('نوع دمه');
        const answer = publicPage.waitForResponse(response =>
          response.request().method() === 'POST' && new URL(response.url()).pathname === '/api' + issued.pathname + '/chat');
        await box.press('Enter');
        const shared = await answer;
        expect(shared.ok()).toBe(true);
        expect((await shared.json()).scope).toBe('emergency_profile');
        const reply = chat.getByRole('log').locator('.msg:not(.me)').last();
        await expect(reply).toContainText(profile.bloodGroup);
        await expect(reply).not.toContainText(profile.chronicDiseases[0]);
        await expect(reply.locator('.medical-id-page__speech')).toHaveCount(0);
        await publicPage.keyboard.press('Escape');
        await publicPage.getByRole('button', {name:'English', exact:true}).click();
      } else {
        await expect(publicPage.getByRole('button', { name: 'Ask Emergency First-Aid AI', exact: true })).toHaveCount(0);
      }
    });

    await test.step('Successful responder access appears in the owner’s coarse access history', async () => {
      await owner.getByRole('button', { name: 'Refresh access history', exact: true }).click();
      await expect(owner.getByText('QR or shared link', { exact: true }).first()).toBeVisible();
      await expectNoOverflow(owner);
    });

    await test.step('A forced expired-link response for that same issued fixture clears its public view', async () => {
      if (!link) throw new Error('No owned synthetic link was issued');
      const issued = link;
      const fixtureContext = await browser.newContext(contextOptions);
      const fixturePage = await fixtureContext.newPage();
      const diagnostics = observeResponder(fixturePage);
      const endpoint = new URL('/api' + issued.pathname, issued.origin).href;
      let served = 0;
      try {
        await fixtureContext.route(endpoint, route => {
          served++;
          return route.fulfill({
            status: 404, contentType: 'application/json',
            headers: { 'cache-control': 'no-store' },
            body: JSON.stringify({ message: 'Emergency link unavailable.' }),
          });
        });
        diagnostics.expectedDenial(await navigateAsResponder(fixturePage, issued));
        expect(served, 'Only the issued fixture received the mocked expiry').toBeGreaterThan(0);
        await assertUnavailable(fixturePage, profile.bloodGroup);
        expect(diagnostics.errors(issued), 'Expired fixture browser errors outside expected response').toEqual([]);
      } finally {
        await fixtureContext.close();
      }
    });

    await test.step('Owner confirms revoke; the prior normal link is now unavailable from the real backend', async () => {
      if (!link) throw new Error('No owned synthetic link was issued');
      await confirmAction(owner, 'Revoke QR only');
      await expect(owner.getByText('Not issued', { exact: true })).toBeVisible();
      const privatePanel = owner.locator('section').filter({ has: owner.getByRole('heading', { name: 'Private first-aid preparation', exact: true }) });
      const showPrivateTips = privatePanel.getByRole('button', { name: 'Use my profile and show tips', exact: true });
      await expect(privatePanel.getByRole('link', { name: 'Source: NHS' })).toHaveCount(0);
      const privateResponse = owner.waitForResponse(response => new URL(response.url()).pathname === '/api/emergency/mine/first-aid'
        && response.request().method() === 'POST');
      await showPrivateTips.click();
      const result = await privateResponse;
      expect(result.ok()).toBe(true);
      expect(result.headers()['cache-control']).toBe('no-store');
      if (profile.chronicDiseases.includes('Asthma')) {
        await expect(privatePanel.getByRole('heading', { name: 'Asthma attack preparedness' })).toBeVisible();
      } else {
        await expect(privatePanel.getByText(/No matching tips were found/)).toBeVisible();
      }
      await privatePanel.getByRole('button', { name: 'Hide private tips', exact: true }).click();
      await expect(privatePanel.getByRole('link', { name: 'Source: NHS' })).toHaveCount(0);
      await expect(owner.getByRole('textbox', { name: 'Emergency link', exact: true })).toHaveCount(0);
      monitor.expectedDenial(await navigateAsResponder(publicPage, link));
      await assertUnavailable(publicPage, profile.bloodGroup);
      await expectNoOverflow(owner);
    });

    expect(ownerErrors().map(error => redactBearer(error, link)), 'Owner browser errors').toEqual([]);
    expect(monitor.errors(link), 'Responder browser errors outside confirmed unavailable response').toEqual([]);
  } finally {
    await Promise.all([ownerContext.close(), responderContext.close()]);
  }
});
