import { test, type Locator, type Page } from '@playwright/test';
import { adminContext, closeDrawerIfOpen, expectPage, fromPortal, login } from './admin-fixtures';
import { clinician, doctorHome, observeCareBrowser, patientHome } from './care-analytics-fixtures';
import { careActors, releaseLabActors } from './care-journey-seed.mjs';
import { expect, expectNoOverflow } from './fixtures';

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

const clinic = {
  en: { title: 'AI Assistant', input: 'Ask about this patient', send: 'Send',
    relevant: 'What is the latest HbA1c result?', unrelated: 'What is the weather forecast?' },
  ar: { title: 'مساعد الذكاء الاصطناعي', input: 'اسأل عن هذا المريض', send: 'إرسال',
    relevant: 'ما أحدث نتيجة للسكر التراكمي HbA1c؟', unrelated: 'ما توقعات الطقس؟' },
};
const publicAid = {
  en: { title: 'Ask Emergency First-Aid AI', input: /^Describe the emergency[.…]*$/, send: 'Send',
    relevant: 'What first-aid information is available for a nosebleed?', unrelated: 'What is the weather forecast?' },
  ar: { title: 'اسأل مسعف الذكاء الاصطناعي', input: 'صف حالة الطوارئ…', send: 'إرسال',
    relevant: 'ما الإسعافات الأولية لنزيف الأنف؟', unrelated: 'ما توقعات الطقس؟' },
};
type Talk = { title:string; input:string|RegExp; send:string; relevant:string; unrelated:string };
type Reply = { text:string; scope:string; mode:string; language?:string; reviewStatus?:string;
  evidence?:Array<{label:string;value:number;unit:string}>; sources:string[];
  references?:Array<{title?:string;source?:string;sourceUrl?:string;url?:string}>;
};

async function ask(page:Page, dialog:Locator, locale:Talk, text:string, route:string):Promise<Reply> {
  const replies=dialog.locator('.chat-log .msg:not(.me)');
  const previous=await replies.count();
  await dialog.getByRole('textbox', { name: locale.input, exact: true }).fill(text);
  const [response]=await Promise.all([
    page.waitForResponse(value=>new URL(value.url()).pathname===route && value.request().method()==='POST'),
    dialog.getByRole('button', {name:locale.send, exact:true}).click(),
  ]);
  expect(response.status()).toBe(200);
  const body=await response.json() as Reply;
  await expect(replies).toHaveCount(previous+1);
  await expect(replies.last()).toBeVisible();
  expect(typeof body.text==='string' && body.text.length>0, 'Policy returns a visible reply').toBe(true);
  return body;
}

test('consented clinician assistant uses real recorded evidence and abstains in English and Arabic', async (
  {browser, baseURL}, info,
) => {
  test.setTimeout(100_000);
  if(!clinician) throw new Error('Missing local synthetic clinician.');
  const {context,page}=await adminContext(browser,baseURL,info);
  const monitor=observeCareBrowser(page);
  try{
    await login(page,clinician,doctorHome);
    await fromPortal(page,'/app/doctor/patients');
    const record=page.getByRole('row').filter({has:page.getByText(careActors.measured.name,{exact:true})});
    await record.getByRole('link',{name:'View',exact:true}).click();
    await expect(page.getByRole('heading',{name:careActors.measured.name,exact:true,level:2})).toBeVisible();
    const identity=page.locator('.doctor-chart-head');
    await expect(identity).toContainText('Not recorded');
    await expect(identity).not.toContainText(/\b(?:Male|Female)\b/);
    const latest=page.locator('section').filter({
      has: page.getByRole('heading',{name:'Latest Vitals',exact:true}),
    }).locator('[data-vital="bloodPressure"]');
    await expect(latest).toContainText(/118\s*\/\s*75\s*mm\s*Hg/i);
    await expect(latest).toContainText('Synthetic paired pressure reading');
    await expect(latest).not.toContainText(/132\s*\/\s*78/);
    const route='/api/analytics/clinical/'+careActors.measured.uid+'/chat';
    for(const language of ['en','ar'] as const){
      if(language==='ar'){
        await closeDrawerIfOpen(page);
        await page.getByRole('button',{name:/\bAccount menu\b/i}).filter({visible:true}).click();
        const menu=page.getByRole('dialog',{name:clinician.name,exact:true});
        await menu.getByRole('button',{name:/^Language\s+(?:العربية|Arabic)$/i}).click();
        await page.keyboard.press('Escape');
        await expect(menu).toBeHidden();
        await expect(page.locator('html')).toHaveAttribute('dir','rtl');
      }
      const locale=clinic[language];
      await page.getByRole('button',{name:locale.title,exact:true}).click();
      const dialog=page.getByRole('dialog',{name:locale.title,exact:true});
      const grounded=await ask(page,dialog,locale,locale.relevant,route);
      expect(grounded.scope).toBe('record_query');
      expect(grounded.mode).toBe('recorded');
      expect(Boolean(grounded.evidence?.some(fact=>fact.value===8 && fact.unit==='%' && /HbA1c/i.test(fact.label))),
        'Response includes the approved published synthetic observation').toBe(true);
      expect(grounded.sources.length).toBeGreaterThan(0);
      const unrelated=await ask(page,dialog,locale,locale.unrelated,route);
      expect(unrelated.scope).toBe('out_of_scope');
      expect(unrelated.mode).toBe('policy');
      expect(unrelated.evidence).toEqual([]);
      expect(unrelated.sources).toEqual([]);
      if(language==='ar') expect(/[\u0600-\u06ff]/.test(unrelated.text)).toBe(true);
      await expectNoOverflow(page);
    }
    expect(monitor.errors()).toEqual([]);
  } finally {
    await context.close();
  }
});

test('opted-in responder assistant gives localized first aid and abstains outside its scope', async (
  {browser, baseURL}, info,
) => {
  test.setTimeout(105_000);
  const actor=releaseLabActors[info.project.name];
  if(!actor) throw new Error('Missing isolated responder owner.');
  const owner=await adminContext(browser,baseURL,info);
  const responder=await adminContext(browser,baseURL,info);
  const timings=[observeCareBrowser(owner.page),observeCareBrowser(responder.page)];
  let route='/api/emergency/unavailable/chat';
  try{
    await login(owner.page,actor,patientHome);
    await fromPortal(owner.page,'/app/patient/emergency');
    const optIn=owner.page.getByRole('switch',{name:'First-aid assistant',exact:true});
    await expect(optIn).not.toBeChecked();
    const [saved]=await Promise.all([
      owner.page.waitForResponse(value=>new URL(value.url()).pathname==='/api/emergency/privacy'&&value.request().method()==='PATCH'),
      optIn.click(),
    ]);
    expect(saved.status()).toBe(200);
    await expect(optIn).toBeChecked();
    const preview=owner.page.getByRole('region',{name:'Responder preview',exact:true});
    await expect(preview).toHaveAttribute('aria-busy','false');
    await owner.page.getByRole('button',{name:'Create emergency link',exact:true}).click();
    await owner.page.getByRole('dialog').getByRole('button',{name:'Create emergency link',exact:true}).click();
    const issued=await owner.page.getByRole('textbox',{name:'Emergency link',exact:true}).inputValue();
    const local=new URL(owner.page.url()).origin;
    let link:URL;
    try {link=new URL(issued,local);} catch {throw new Error('Invalid local synthetic responder link.');}
    expect(link.origin===local && /^\/emergency\/om_em_v3_[A-Za-z0-9_-]+$/.test(link.pathname),
      'The synthetic capability stays on this preview and is never logged').toBe(true);
    route='/api'+link.pathname+'/chat';
    expect((await responder.context.storageState()).origins).toHaveLength(0);
    const page=responder.page;
    await page.evaluate(value=>{setTimeout(()=>window.location.replace(value),0);},link.href);
    await expectPage(page,'Emergency Medical ID');
    for(const language of ['en','ar'] as const){
      if(language==='ar'){
        await closeDrawerIfOpen(page);
        await page.getByRole('button',{name:'العربية',exact:true}).click();
        await expect(page.locator('html')).toHaveAttribute('dir','rtl');
      }
      const locale=publicAid[language];
      await page.getByRole('button',{name:locale.title,exact:true}).click();
      const dialog=page.getByRole('dialog',{name:locale.title,exact:true});
      await dialog.getByRole('button',{name:language==='en' ? 'Ask AI' : 'اسأل الذكاء الاصطناعي',exact:true}).click();
      const grounded=await ask(page,dialog,locale,locale.relevant,route);
      expect(grounded.language).toBe(language);
      expect(grounded.scope).toBe('first_aid');
      expect(grounded.mode).toBe('offline');
      expect(grounded.reviewStatus).toBe('needs_physician_review');
      expect(Boolean(grounded.references?.length), 'Only approved outward-facing source metadata is present').toBe(true);
      await expect(dialog.locator('.chat-log .msg:not(.me)').last().getByText(
        language==='en'?'This topic still requires physician review.':
          'لا يزال هذا الموضوع بحاجة إلى مراجعة طبيب.',{exact:true})).toBeVisible();
      const unrelated=await ask(page,dialog,locale,locale.unrelated,route);
      expect(unrelated.language).toBe(language);
      expect(unrelated.scope).toBe('out_of_scope');
      expect(unrelated.mode).toBe('policy');
      expect(unrelated.sources).toEqual([]);
      expect(unrelated.references).toEqual([]);
      if(language==='ar') expect(/[\u0600-\u06ff]/.test(unrelated.text)).toBe(true);
      const aidCases = language==='en'
        ? [
          ['Shaking / seizure', /head/i, /mouth/i],
          ['Allergic reaction swelling', /breathing|throat/i, /walk|stand/i],
        ] as const
        : [
          ['رجفة / تشنج', /رأس/, /فم/],
          ['تورّم ناتج عن حساسية', /تنفّ?س|حلق/, /المشي|يقف|الوقوف/],
        ] as const;
      for (const [index, [prompt, step1, step2]] of aidCases.entries()) {
        const answer=await ask(page,dialog,locale,prompt,route);
        expect(answer.language).toBe(language);
        expect(answer.scope).toBe(index === 0 ? 'first_aid' : 'emergency');
        expect(answer.text).toMatch(step1);
        expect(answer.text).toMatch(step2);
        expect(answer.references?.length).toBeGreaterThan(0);
      }
      await expectNoOverflow(page);
    }
    for(const monitor of timings) {
      // Do not surface a bearer echoed by a failed synthetic browser.
      expect(monitor.errors().length,'No unexpected runtime or console error').toBe(0);
    }
  } finally {
    await Promise.all([owner.context.close(),responder.context.close()]);
  }
});
