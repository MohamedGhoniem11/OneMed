import { expect, test } from '@playwright/test';

test.use({trace:'off',screenshot:'off',video:'off'});

test('streamed instruction before final, safe retry and no stale patient after server revocation',async ({page}) => {
  let profiles = 0;
  await page.route('**/api/emergency/stream-fixture',route => ++profiles === 1
    ? route.fulfill({json:{visible:{bloodGroup:'AB+'},settings:{aiChatbotEnabled:true},emergencyNumber:'123'}})
    : route.fulfill({status:410,json:{message:'do not render this'}}));
  await page.addInitScript(() => {
    const real = window.fetch.bind(window);
    let requests = 0;
    const enc = new TextEncoder();
    const f = (x: unknown) => enc.encode(JSON.stringify(x)+'\n');
    window.fetch = (url,opts) => {
      if (!String(url).endsWith('/api/emergency/stream-fixture/chat/stream')) return real(url,opts);
      requests++;
      const req = requests;
      const input = JSON.parse(String(opts?.body));
      const old = (window as any).__fixtureRequests || [];
      (window as any).__fixtureRequests = [...old,input];
      return Promise.resolve(new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(f({type:'status',stage:'checking'}));
          if (req === 1) {
            controller.enqueue(f({type:'chunk',text:'First validated fixture instruction.'}));
            window.addEventListener('fixture-finish',() => {
              controller.enqueue(f({type:'done',answer:{text:'First validated fixture instruction.',language:'en',scope:'first_aid',mode:'gemini',continuationId:'opaque-1'}}));
              controller.close();
            },{once:true});
          } else if (req === 2) {
            controller.enqueue(f({type:'chunk',text:'Incomplete fixture: remove me.'})); controller.close();
          } else if (req === 3) {
            controller.enqueue(f({type:'done',answer:{text:'Retry complete.',language:'en',scope:'first_aid',mode:'gemini',continuationId:'opaque-2'}})); controller.close();
          } else {
            controller.enqueue(f({type:'error',status:409,retryable:false})); controller.close();
          }
        },
      }),{headers:{'Content-Type':'application/x-ndjson'}}));
    };
  });
  await page.goto('/nfc/stream-fixture');
  await page.getByRole('button',{name:'Ask Emergency First-Aid AI',exact:true}).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('button',{name:'Ask AI',exact:true}).click();
  const input = dlg.getByRole('textbox');
  await input.fill('First synthetic prompt'); await input.press('Enter');
  await expect(dlg).toContainText('First validated fixture instruction.');
  await expect(dlg.getByRole('button',{name:'Listen to answer'})).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-finish')));
  await expect(dlg.getByRole('button',{name:'Listen to answer'})).toHaveCount(1);
  await dlg.getByRole('button',{name:'Quick Answers',exact:true}).click();
  await dlg.getByRole('button',{name:'Ask AI',exact:true}).click();
  await expect(dlg).toContainText('First validated fixture instruction.');
  await input.fill('Follow-up fixture'); await input.press('Enter');
  const error = dlg.getByRole('alert');
  await expect(error).toBeVisible();
  await expect(dlg).not.toContainText('Incomplete fixture');
  await expect(dlg.locator('.first-aid__fallback a')).toHaveAttribute('href','tel:123');
  await error.getByRole('button',{name:'Retry',exact:true}).click();
  await expect(dlg).toContainText('Retry complete.');
  await expect(dlg.locator('.msg.me')).toHaveCount(2);
  await expect(dlg).not.toContainText(/opaque-[12]/);
  expect(await page.evaluate(() => (window as any).__fixtureRequests)).toEqual([
    {message:'First synthetic prompt',language:'en'}, {message:'Follow-up fixture',language:'en',continuationId:'opaque-1'},
    {message:'Follow-up fixture',language:'en',continuationId:'opaque-1'},
  ]);
  await input.fill('Recheck visibility'); await input.press('Enter');
  await expect(page.getByRole('heading',{name:'Emergency link unavailable'})).toBeVisible();
  await expect(dlg).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__fixtureRequests.at(-1))).toEqual({message:'Recheck visibility',language:'en',continuationId:'opaque-2'});
  await expect(page.locator('body')).not.toContainText(/AB\+|First synthetic prompt|Retry complete|opaque-1/);
  expect(await page.evaluate(() => JSON.stringify([localStorage,sessionStorage]))).not.toMatch(/fixture instruction|opaque-[12]|Follow-up fixture/);
});
