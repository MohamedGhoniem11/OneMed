import { Square, Volume2 } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { exactPublicQuickText } from './emergency-quick-text';
import { localEmergencyVoice, matchesSpeechLanguage, speechParts } from './emergency-native-speech';

type Language = 'ar' | 'en';
type State = {id: string; status: 'playing' | 'loading' | 'unavailable' | 'failed'};
type Active = {synth: SpeechSynthesis; utterance?: SpeechSynthesisUtterance; refresh?: () => void; timer?: number; poll?: number};
const copy = {
  ar: {menu:'استمع إلى الأسئلة', answer:'استمع إلى الإجابة', stop:'إيقاف الصوت',
    noAr:'لا يوجد صوت عربي محلي متاح. اختَر صوت عربي من إعدادات النطق على موبايلك، وبعدين جرّب تاني.',
    noEn:'لا يوجد صوت إنجليزي محلي متاح. اختَر صوت إنجليزي من إعدادات النطق على موبايلك، وبعدين جرّب تاني.',
    help:'إعداد صوت الموبايل', ios:'آيفون: الإعدادات ← تسهيلات الاستخدام ← القراءة والنطق ← الأصوات. اختَر اللغة واللهجة.', android:'أندرويد: من الإعدادات ابحث عن «تحويل النص إلى كلام»، وافتح إعدادات المحرّك عشان تختار اللغة وتنزّل صوتها لو محتاج.',
    wait:'بنجهّز صوت الموبايل…', failed:'الصوت ما اشتغلش. اتأكد من إعدادات النطق واضغط «استمع» تاني. الإجابة مكتوبة قدامك.'},
  en: {menu:'Listen to questions', answer:'Listen to answer', stop:'Stop audio',
    noAr:'No local Arabic voice is available. Select an Arabic voice in your device’s speech settings, then tap Listen again.',
    noEn:'No local English voice is available. Select an English voice in your device’s speech settings, then tap Listen again.',
    help:'Phone speech settings', ios:'iPhone: Settings → Accessibility → Read & Speak (or Spoken Content) → Voices. Choose a language and dialect.', android:'Android: Search Settings for text-to-speech output. In the engine settings, choose your language and download its voice data if needed.',
    wait:'Loading device voices…', failed:'Speech didn’t start or was interrupted. Check your device’s speech settings and tap Listen again. The text is still available.'},
};

function listed(synth: SpeechSynthesis): SpeechSynthesisVoice[] {
  try { return synth.getVoices(); } catch { return []; }
}
function release(run: Active | null, cancelSpeech: boolean) {
  if (!run) return;
  window.clearTimeout(run.timer);
  window.clearInterval(run.poll);
  if (run.refresh) run.synth.removeEventListener?.('voiceschanged',run.refresh);
  if (run.utterance) {
    run.utterance.onstart = run.utterance.onend = run.utterance.onerror = null;
    if (cancelSpeech) try { run.synth.cancel(); } catch { /* Voice engine may have gone away. */ }
    run.utterance = undefined;
  }
}

export function useEmergencySpeech() {
  const [state,setState] = useState<State | null>(null);
  const active = useRef<Active | null>(null);
  const cancel = useCallback(() => {
    const prev = active.current;
    active.current = null;
    release(prev,true);
  },[]);
  const stop = useCallback(() => { cancel(); setState(null); },[cancel]);
  useEffect(() => {
    const synth = window.speechSynthesis;
    if (synth) listed(synth); // Some phone engines populate their list asynchronously.
    const onHidden = () => { if (document.visibilityState === 'hidden') stop(); };
    document.addEventListener('visibilitychange',onHidden);
    window.addEventListener('pagehide',stop);
    return () => { document.removeEventListener('visibilitychange',onHidden); window.removeEventListener('pagehide',stop); cancel(); };
  },[cancel,stop]);

  function play(id: string, language: Language, text: string, publicStatic: boolean) {
    cancel();
    const synth = window.speechSynthesis;
    if (!synth || typeof window.SpeechSynthesisUtterance !== 'function') {setState({id,status:'unavailable'});return;}
    const run: Active = {synth};
    active.current = run;
    const parts = speechParts(text,language);
    const finish = (status?: 'failed'|'unavailable') => {
      if (active.current !== run) return;
      active.current = null;
      release(run,!!status);
      setState(status ? {id,status} : null);
    };
    const begin = (voice: SpeechSynthesisVoice | undefined) => {
      window.clearTimeout(run.timer); window.clearInterval(run.poll);
      if (run.refresh) synth.removeEventListener?.('voiceschanged',run.refresh);
      run.refresh = undefined;
      const next = (index: number) => {
        if (active.current !== run) return;
        if (!parts[index]) {finish();return;}
        window.clearTimeout(run.timer);
        const item = new window.SpeechSynthesisUtterance(parts[index]);
        run.utterance = item; // Keep a strong reference until the native callback.
        if (voice) item.voice = voice;
        item.lang = voice?.lang?.replace(/_/g,'-') || (language === 'ar' ? 'ar-EG' : 'en');
        item.rate = 0.94;
        const isCurrent = () => active.current === run && run.utterance === item;
        item.onstart = () => {
          if (!isCurrent()) return;
          window.clearTimeout(run.timer);
          run.timer = window.setTimeout(() => { if (isCurrent()) finish('failed'); },60000);
        };
        item.onend = () => { if (isCurrent()) next(index+1); };
        item.onerror = event => {
          if (isCurrent()) finish(event?.error === 'language-unavailable' || event?.error === 'voice-unavailable' ? 'unavailable' : 'failed');
        };
        setState({id,status:'playing'});
        // Never defer the first speak() when a voice or safe public default is available:
        // mobile browsers require the opening call to be in the tap handler.
        run.timer = window.setTimeout(() => {
          if (!isCurrent()) return;
          if (!synth.speaking) {finish('failed');return;}
          // Some engines speak without sending "start".
          run.timer = window.setTimeout(() => { if (isCurrent()) finish('failed'); },60000);
        },6500);
        try { if (synth.paused) synth.resume(); synth.speak(item); } catch { finish('failed'); }
      };
      next(0);
    };
    const voices = listed(synth);
    const voice = localEmergencyVoice(voices,language);
    if (voice) {begin(voice);return;}
    if (voices.some(v => matchesSpeechLanguage(v,language))) {finish('unavailable');return;} // Never select a wrong-language or explicitly remote voice.
    if (!voices.length && publicStatic) {begin(undefined);return;} // Only fixed public questions / exact public reference texts.
    // A personal or dynamic answer must not reach an unspecified default voice. Wait
    // briefly for drivers that enumerate late (or don't send voiceschanged) and retry.
    setState({id,status:'loading'});
    run.refresh = () => {
      if (active.current !== run || !run.refresh) return;
      const later = listed(synth);
      const local = localEmergencyVoice(later,language);
      if (local) begin(local);
    };
    synth.addEventListener?.('voiceschanged',run.refresh);
    run.poll = window.setInterval(run.refresh,200);
    run.timer = window.setTimeout(() => {if (run.refresh) finish('unavailable');},2400);
  }
  return {state,play,stop};
}
export type EmergencySpeech = ReturnType<typeof useEmergencySpeech>;

export function EmergencySpeechButton({id,language,speechLanguage=language,kind,text,scope,audio}: {
  id: string; language: Language; speechLanguage?: Language; kind:'menu'|'answer'; text:string; scope?:string; audio:EmergencySpeech;
}) {
  const status = audio.state?.id === id ? audio.state.status : null;
  const labels = copy[language], hint = useId();
  const active = status === 'playing' || status === 'loading';
  const publicStatic = kind === 'menu' || ((scope === 'first_aid' || scope === 'emergency') && exactPublicQuickText(text,speechLanguage));
  return <div className="medical-id-page__speech">
    <button type="button" className="btn outline" aria-pressed={active} aria-describedby={status && status !== 'playing' ? hint : undefined}
      onClick={() => active ? audio.stop() : audio.play(id,speechLanguage,text,publicStatic)}>
      {active ? <Square size={18} aria-hidden="true"/> : <Volume2 size={18} aria-hidden="true"/>}
      {active ? labels.stop : labels[kind]}
    </button>
    <div id={hint} role="status">{status === 'failed' ? labels.failed : status === 'loading' ? labels.wait : status === 'unavailable'
      ? speechLanguage === 'ar' ? labels.noAr : labels.noEn : null}</div>
    {(status === 'unavailable' || status === 'failed') && <details><summary>{labels.help}</summary><p>{labels.ios}</p><p>{labels.android}</p></details>}
  </div>;
}
