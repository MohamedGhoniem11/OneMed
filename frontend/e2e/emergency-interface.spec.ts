import { expect, test, type Locator } from '@playwright/test';

// These are inert browser-only fixtures, not issued links. No provider or patient record is needed.
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

async function startsInView(target: Locator) {
  return target.evaluate(node => {
    const viewport = node.closest('.first-aid__viewport')!.getBoundingClientRect();
    const item = node.getBoundingClientRect();
    return item.top >= viewport.top - 1 && item.top + 16 <= viewport.bottom;
  });
}

for (const language of ['en', 'ar'] as const) {
  test('responder follows each question and reply without jumping the page (' + language + ')', async ({ page }) => {
    const arabic = language === 'ar';
    const launchLabel = arabic ? 'اسأل مسعف الذكاء الاصطناعي' : 'Ask Emergency First-Aid AI';
    const askLabel = arabic ? 'اسأل الذكاء الاصطناعي' : 'Ask AI';
    const quickLabel = arabic ? 'إجابات سريعة' : 'Quick Answers';
    const first = arabic ? 'سؤال تجريبي أول' : 'First synthetic question';
    const second = arabic ? 'سؤال تجريبي ثان' : 'Second synthetic question';
    const paragraph = arabic ? 'سطر تجريبي لقياس عرض النص فقط.' : 'Fixture text for measuring available reading space.';
    const longReply = Array.from({length:32}, (_, i) => (i + 1) + '. ' + paragraph).join('\n\n');
    const posts: unknown[] = [];
    let release!: () => void;
    const waitForReply = new Promise<void>(resolve => { release = resolve; });
    await page.emulateMedia({reducedMotion:arabic ? 'reduce' : 'no-preference'});
    await page.route(url => url.pathname.startsWith('/api/'), async route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/emergency/ui-fixture' && route.request().method() === 'GET') {
        return route.fulfill({json:{visible:{initials:arabic ? 'N.S' : 'ن.س'}, settings:{aiChatbotEnabled:true}, emergencyNumber:'123'}});
      }
      if ((path === '/api/emergency/ui-fixture/chat' || path === '/api/emergency/ui-fixture/chat/stream') && route.request().method() === 'POST') {
        const input = route.request().postDataJSON();
        posts.push(input);
        if (input.preset) return route.fulfill({json:{text:'Synthetic shared entry', scope:'emergency_profile', language}});
        if (input.message === second) await waitForReply;
        const answer = {text:longReply, scope:'first_aid', language, sources:['Fixture reference']};
        return route.fulfill({contentType:'application/x-ndjson',body:[{type:'status',stage:'checking'},
          {type:'chunk',text:longReply},{type:'done',answer}].map(v => JSON.stringify(v)).join('\n')+'\n'});
      }
      return route.fulfill({status:404, json:{}});
    });
    try {
      await page.goto('/emergency/ui-fixture');
      if (arabic) await page.getByRole('button', {name:'العربية', exact:true}).click();
      const initials = page.locator('.medical-id__initials bdi');
      await expect(initials).toHaveText(arabic ? 'N.S' : 'ن.س');
      await expect(initials).toHaveCSS('direction', arabic ? 'ltr' : 'rtl');
      const launch = page.getByRole('button', {name:launchLabel, exact:true});
      await launch.focus();
      await launch.press('Enter');
      const dialog = page.getByRole('dialog', {name:launchLabel, exact:true});
      const region = dialog.locator('.first-aid__viewport');
      await expect(dialog.getByRole('heading', {name:launchLabel, level:2})).toBeVisible();
      await expect(region.getByRole('link', {name:arabic ? /اتصل.*123/ : 'Call 123'})).toHaveAttribute('href','tel:123');
      await expect(dialog.getByRole('button', {name:quickLabel, exact:true})).toHaveAttribute('aria-pressed','true');
      const options = region.locator('[data-question-number]');
      await expect(options).toHaveCount(8);
      await options.last().click();
      const selected = region.locator('.medical-id-page__quick-result');
      await expect(selected).toContainText('Synthetic shared entry');
      await expect.poll(() => startsInView(selected)).toBe(true);
      await expect(selected.getByRole('button', {name:arabic ? 'استمع إلى الإجابة' : 'Listen to answer'})).toHaveCount(1);
      await dialog.getByRole('button', {name:askLabel, exact:true}).click();
      await expect(selected).toHaveCount(0);
      const log = dialog.getByRole('log');
      const input = dialog.getByRole('textbox');
      await expect(input).toHaveAccessibleName(arabic ? /صف حالة الطوارئ/ : /Describe the emergency/);
      const outside = await page.evaluate(() => window.scrollY);
      await input.fill(first);
      await input.press('Enter');
      const assistant = log.locator('.msg:not(.me)');
      await expect(assistant).toHaveCount(1);
      await expect.poll(() => startsInView(assistant.last())).toBe(true);
      await expect(input).toBeFocused();
      const y = (await input.boundingBox())!.y;

      // A responder can reread earlier turns. Only sending or receiving a new turn follows it.
      await region.evaluate(el => { el.scrollTop = 0; });
      await input.fill(second);
      await input.press('Enter');
      const latestQuestion = log.locator('.msg.me').last();
      await expect(latestQuestion).toContainText(second);
      await expect.poll(() => startsInView(latestQuestion)).toBe(true);
      await expect(log).toContainText(arabic ? 'انتظار رد المساعد' : 'Waiting for the assistant');
      release();
      await expect(assistant).toHaveCount(2);
      await expect.poll(() => startsInView(assistant.last())).toBe(true);
      await expect(input).toBeFocused();
      expect(Math.abs((await input.boundingBox())!.y - y)).toBeLessThanOrEqual(2);
      expect(await page.evaluate(() => window.scrollY)).toBe(outside);
      expect(await region.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      expect(posts).toEqual([{preset:'blood-type',language},{message:first,language},{message:second,language}]);
      await page.keyboard.press('Escape');
      await expect(dialog).not.toBeVisible();
      await expect(launch).toBeFocused();
      await launch.press('Enter');
      await page.getByRole('button', {name:askLabel, exact:true}).click();
      await expect(page.getByRole('log')).not.toContainText(second);
    } finally {
      release();
    }
  });
}
