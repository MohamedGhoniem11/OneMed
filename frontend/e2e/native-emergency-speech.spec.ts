import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
const cards = JSON.parse(readFileSync(new URL('../src/data/emergency-quick-text.json',import.meta.url),'utf8')) as
  Array<{key:string;language:string;text:string}>;
type L='en'|'ar';
async function responder(page:Page, locale:L, mockEngine:boolean) {
  const text=cards.find(c => c.key==='collapse' && c.language===locale)!.text;
  const requests:string[]=[];
  page.on('request',r=>{ if (/emergency-audio|\.mp3(?:$|\?)|gemini|texttospeech/i.test(r.url())) requests.push(r.url()); });
  await page.route(url=>url.pathname.startsWith('/api/'),route=>{
    const url=new URL(route.request().url());
    if (url.pathname==='/api/emergency/voice-fixture') return route.fulfill({json:{
      visible:{bloodGroup:'AB+',allergies:['Synthetic private marker']},settings:{aiChatbotEnabled:true},emergencyNumber:'123',
    }});
    if (url.pathname==='/api/emergency/voice-fixture/chat') {
      const data=route.request().postDataJSON();
      return route.fulfill({json:data.preset==='blood-type' ? {text:'AB+',scope:'emergency_profile',language:locale} :
        {text,scope:'first_aid',language:locale}});
    }
    return route.fulfill({status:404,json:{}});
  });
  if (mockEngine) await page.addInitScript(() => {
    const state=(window as any).__native={items:[] as any[],cancels:0,voices:[] as any[]};
    class U { constructor(public text:string){} }
    const engine=Object.assign(new EventTarget(),{
      paused:false, speaking:false, getVoices:()=>state.voices,
      cancel(){state.cancels++;this.speaking=false;},
      speak(item:any){state.items.push({text:item.text,lang:item.lang,voice:item.voice?.lang??null,gesture:navigator.userActivation?.isActive});
        this.speaking=true;item.onstart?.();},
    });
    Object.defineProperties(window,{speechSynthesis:{configurable:true,value:engine}, SpeechSynthesisUtterance:{configurable:true,value:U}});
  });
  await page.goto('/emergency/voice-fixture');
  if (locale==='ar') await page.getByRole('button',{name:'العربية',exact:true}).click();
  await page.locator('button.medical-id__assistant').click();
  return {dlg:page.getByRole('dialog'),text,requests};
}
for (const locale of ['ar','en'] as const) {
  test(locale+' native button, language selection, private safe mode, stop and warm offline general answers',async ({page,context}) => {
    const {dlg,text,requests}=await responder(page,locale,true);
    const family=locale==='ar'?'ar-EG':'en-GB';
    const listen=locale==='ar'?'استمع إلى الإجابة':'Listen to answer', stop=locale==='ar'?'إيقاف الصوت':'Stop audio';
    // Initially empty list: mobile can take a tap to initialize the speech service.
    await dlg.locator('[data-question-number]').first().click();
    const result=dlg.locator('.medical-id-page__quick-result');
    await result.getByRole('button',{name:listen}).click();
    expect(await page.evaluate(() => (window as any).__native.items[0])).toMatchObject({lang:locale==='ar'?'ar-EG':'en',voice:null});
    await result.getByRole('button',{name:stop}).click();
    expect(await page.evaluate(() => (window as any).__native.cancels)).toBe(1);
    // The same empty list must not send a card-specific string to the default voice.
    await dlg.locator('[data-question-number]').last().click();
    await expect(result.locator('.medical-id-page__reply')).toHaveText('AB+');
    await result.getByRole('button',{name:listen}).click();
    expect(await page.evaluate(() => (window as any).__native.items.length)).toBe(1);
    // Asynchronous driver enumeration. A local voice wins over a remote same-locale default.
    await page.evaluate(f=>{
      const s=(window as any).__native;
      s.voices=[{lang:f,localService:false,default:true},{lang:'ar-SA',localService:true,default:true},{lang:f,localService:true}];
      window.speechSynthesis.dispatchEvent(new Event('voiceschanged'));
    },family);
    await expect.poll(()=>page.evaluate(()=>(window as any).__native.items.at(-1))).toMatchObject({text:'AB+',voice:family});
    await result.getByRole('button',{name:stop}).click();
    await context.setOffline(true);
    const station=page.locator('.first-aid__general');
    await expect(station).toBeVisible();
    await expect(page.locator('body')).not.toContainText(/AB\+|Synthetic private marker/);
    await station.getByRole('button').click();
    await expect(station.locator('[data-question-number]')).toHaveCount(7);
    await station.locator('[data-question-number]').first().click();
    await expect(station.locator('.medical-id-page__reply')).toHaveText(text);
    await station.getByRole('button',{name:listen}).click();
    await expect.poll(()=>page.evaluate(()=>(window as any).__native.items.at(-1)?.voice)).toBe(family);
    await station.getByRole('button',{name:stop}).click();
    await expect(station.getByRole('link')).toHaveAttribute('href','tel:123');
    expect(requests).toEqual([]);
  });
}
for (const probeLang of ['ar','en'] as const) test(probeLang+' unmodified browser speech engine: record actual language availability and native start when available',async ({page},info) => {
  const {dlg}=await responder(page,probeLang,false);
  const actual = await page.evaluate(async () => {
    const synth=window.speechSynthesis;
    if (!synth || typeof window.SpeechSynthesisUtterance !== 'function') return {supported:false,ar:0,en:0};
    synth.getVoices(); await new Promise(r=>setTimeout(r,750));
    const voices=synth.getVoices().filter(v=>v.localService);
    return {supported:true,ar:voices.filter(v=>/^ar(?:-|$)/i.test(v.lang)).length,en:voices.filter(v=>/^en(?:-|$)/i.test(v.lang)).length};
  });
  // Observer only: pass the native utterance to the original engine and listen to its real start/error.
  if (actual.supported) await page.evaluate(() => {
    const synth=window.speechSynthesis;
    const original=synth.speak.bind(synth);
    synth.speak=u=>{
      u.addEventListener('start',()=>{(window as any).__nativeStarted=u.lang;},{once:true});
      u.addEventListener('error',e=>{(window as any).__nativeError=e.error;},{once:true});
      original(u);
    };
  });
  await dlg.locator('[data-question-number]').first().click();
  const result=dlg.locator('.medical-id-page__quick-result');
  await result.getByRole('button',{name:probeLang==='ar'?'استمع إلى الإجابة':'Listen to answer'}).click();
  const outcome = () => page.evaluate(() => (window as any).__nativeStarted ? 'started' : (window as any).__nativeError ||
    (document.querySelector('.medical-id-page__quick-result .medical-id-page__speech details') ? 'unavailable' : 'waiting'));
  await expect.poll(outcome,{timeout:9500}).not.toBe('waiting');
  const observed=await outcome();
  if (observed==='started') await result.getByRole('button',{name:probeLang==='ar'?'إيقاف الصوت':'Stop audio'}).click();
  else {await expect(result.locator('.medical-id-page__reply')).toBeVisible();await expect(dlg.locator('a[href="tel:123"]').first()).toBeVisible();}
  console.log('Native engine '+info.project.name+': '+JSON.stringify(actual)+'; '+probeLang+' outcome='+observed+' (Windows host, not a physical phone).');
  info.annotations.push({type:'native speech probe',description:JSON.stringify({actual,observed})});
});
