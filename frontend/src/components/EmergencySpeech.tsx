import { Square, Volume2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AssistantReply } from '../types';

type Language = 'ar' | 'en';
type Playback = { id: string; status: 'playing' | 'unavailable' | 'failed' };
const copy = {
  ar: {
    menu: 'استمع إلى الأسئلة',
    answer: 'استمع إلى الإجابة',
    stop: 'أوقف الصوت',
    unavailable: 'لا يوجد صوت عربي محلي متاح. يمكنك إضافته من إعدادات الجهاز.',
    failed: 'لم يعمل الصوت. جرّب مرة أخرى.',
  },
  en: {
    menu: 'Listen to questions', answer: 'Listen to answer', stop: 'Stop audio',
    unavailable: 'No local English voice is available. You can add one in your device settings.',
    failed: 'Audio could not play. Try again.',
  },
};

export function localEmergencyVoice(voices: SpeechSynthesisVoice[], language: Language) {
  const prefix = new RegExp(`^${language}(?:[-_]|$)`, 'i');
  const candidates = voices.filter(voice => voice.localService && prefix.test(voice.lang));
  return (language === 'ar' && candidates.find(voice => /^ar[-_]eg$/i.test(voice.lang))) ||
    candidates.find(voice => voice.default) || candidates[0];
}

export function generalEmergencySpeech(reply: AssistantReply) {
  // The server marks profile read-backs with a different scope. Never pass
  // those, user messages, raw medical records or unknown scopes to speech.
  return reply.scope === 'first_aid' || reply.scope === 'emergency' ? reply.text : '';
}

export function useEmergencySpeech() {
  const [state, setState] = useState<Playback | null>(null);
  const active = useRef<SpeechSynthesisUtterance | null>(null);

  const cancel = useCallback(() => {
    if (!active.current) return;
    active.current = null;
    window.speechSynthesis?.cancel();
  }, []);

  const stop = useCallback(() => {
    cancel();
    setState(null);
  }, [cancel]);

  useEffect(() => {
    window.speechSynthesis?.getVoices(); // Start loading voices before the first tap.
    window.addEventListener('pagehide', stop);
    return () => {
      window.removeEventListener('pagehide', stop);
      cancel();
    };
  }, [cancel, stop]);

  function play(id: string, language: Language, text: string) {
    cancel();
    const synth = window.speechSynthesis;
    const voice = synth && localEmergencyVoice(synth.getVoices(), language);
    if (!voice || typeof window.SpeechSynthesisUtterance !== 'function') {
      setState({id, status:'unavailable'});
      return;
    }
    // Speak Egypt's ambulance number digit-by-digit.
    const readable = text.replace(/(?<![0-9٠-٩])(?:123|١٢٣)(?![0-9٠-٩])/g,
      language === 'ar' ? 'واحد، اتنين، تلاتة' : 'one, two, three');
    const utterance = new window.SpeechSynthesisUtterance(readable);
    utterance.lang = voice.lang;
    utterance.voice = voice;
    utterance.rate = 0.9;
    active.current = utterance;
    setState({id, status:'playing'});
    const finish = (failed: boolean) => {
      if (active.current !== utterance) return;
      active.current = null;
      setState(failed ? {id, status:'failed'} : null);
    };
    utterance.onend = () => finish(false);
    utterance.onerror = () => finish(true);
    try { synth.speak(utterance); } catch { finish(true); }
  }

  return {state, play, stop};
}

export type EmergencySpeech = ReturnType<typeof useEmergencySpeech>;

export function EmergencySpeechButton({id, language, speechLanguage = language, kind, text, audio}: {
  id: string; language: Language; speechLanguage?: Language; kind: 'menu' | 'answer'; text: string; audio: EmergencySpeech;
}) {
  const status = audio.state?.id === id ? audio.state.status : null;
  const labels = copy[language];
  const unavailable = language === speechLanguage ? labels.unavailable : language === 'ar'
    ? 'لا يوجد صوت إنجليزي محلي متاح. يمكنك إضافته من إعدادات الجهاز.'
    : 'No local Arabic voice is available. You can add one in your device settings.';
  const playing = status === 'playing';
  return <div className="medical-id-page__speech">
    <button type="button" className="btn outline" onClick={() => playing ? audio.stop() : audio.play(id, speechLanguage, text)}>
      {playing ? <Square size={18} aria-hidden="true"/> : <Volume2 size={18} aria-hidden="true"/>}
      {playing ? labels.stop : labels[kind]}
    </button>
    <div role="status">{status === 'failed' ? labels.failed : status === 'unavailable' ? unavailable : null}</div>
  </div>;
}
