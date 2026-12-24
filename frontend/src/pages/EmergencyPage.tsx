import { AlertTriangle, Bot, ClipboardList, Languages, MessageCircle, Phone, Send } from 'lucide-react';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import * as api from '../api/client';
import { AssistantFailure, AssistantMetadata } from '../components/AssistantFeedback';
import { EmergencyAssistantLaunch, EmergencyDetails, emergencyCallNumber } from '../components/EmergencyDetails';
import { EmergencySpeechButton, useEmergencySpeech, type EmergencySpeech } from '../components/EmergencySpeech';
import { publicQuickAnswer } from '../components/emergency-quick-text';
import { medicalIdCopy, responderLanguage } from '../components/medical-id-copy';
import { OneMedLogo } from '../components/OneMedLogo';
import { Modal, Skeleton, useToast } from '../components/ui';
import { accessChanged, useResponderThread } from '../hooks/useResponderThread';
import type { AssistantReply } from '../types';

const EMERGENCY_READ_DEADLINE = 10_000;
const aidCopy = {
  en:{
    ready:'Describe what happened and what you see now. You can send updates as the situation changes.',
    urgent:'If life is in danger, call now. Don’t wait for a reply.',
    source:'First-aid reference', policy:'Assistant boundary',
    fallback:'Ask AI is unavailable. This is a general first-aid reference.', offline:'Saved general guidance for Egypt. No patient details are used.',
    openOffline:'Open general quick answers', publicHelp:'General first aid only', callEgypt:'Call 123 in Egypt', close:'Close quick answers',
    private:'The patient’s shared details may be heard by people nearby.', limit:'1,000 characters maximum.',
  },
  ar:{
    ready:'قولّي حصل إيه وإيه اللي شايفه دلوقتي. لو الحالة اتغيّرت، ابعتلي هنا.',
    urgent:'لو في خطر على الحياة، اتصل بالإسعاف دلوقتي. ما تستناش الرد.',
    source:'إرشادات إسعافات أولية', policy:'حدود المساعد',
    fallback:'المساعد مش متاح دلوقتي. دي إرشادات إسعافات أولية عامة.', offline:'إرشادات عامة محفوظة لمصر، من غير استخدام بيانات المريض.',
    openOffline:'افتح الإجابات السريعة العامة', publicHelp:'إسعافات أولية عامة فقط', callEgypt:'اتصل بالإسعاف ١٢٣ في مصر', close:'اقفل الإجابات السريعة',
    private:'الناس اللي جنبك ممكن يسمعوا البيانات اللي المريض شاركها.', limit:'الحد الأقصى ١٠٠٠ حرف.',
  },
};

type Profile = NonNullable<Awaited<ReturnType<typeof api.emergencyProfile>>>;
type View =
  | { kind: 'loading' | 'unavailable' | 'temporary' }
  | { kind: 'ready'; profile: Profile };

function statusOf(error: unknown) {
  return error && typeof error === 'object' && 'status' in error && typeof error.status === 'number'
    ? error.status : undefined;
}

export function EmergencyPage() {
  const { token = '' } = useParams();
  return <EmergencyByToken key={token} token={token}/>;
}

function EmergencyByToken({ token }: { token: string }) {
  const {t, i18n} = useTranslation();
  const language = responderLanguage(i18n.language);
  const copy = medicalIdCopy[language];
  const [attempt,setAttempt] = useState(0);
  const [view,setView] = useState<View>({kind:'loading'});

  const refresh = useCallback(() => {
    setView({kind:'loading'});
    setAttempt(n => n + 1);
  }, []);

  useEffect(() => {
    if (navigator.onLine === false) {setView({kind:'temporary'}); return;}
    const request = new AbortController();
    const timeout = window.setTimeout(() => {
      request.abort();
      setView({kind:'temporary'});
    }, EMERGENCY_READ_DEADLINE);
    void api.emergencyProfile(token, request.signal).then(profile => {
      if (request.signal.aborted) return;
      const visible = profile?.visible;
      setView(profile && visible && typeof visible === 'object' && !Array.isArray(visible)
        ? {kind:'ready', profile} : {kind:'unavailable'});
    }).catch((error: unknown) => {
      const status = statusOf(error);
      const unavailable = status !== undefined && [400,401,403,404,410].includes(status);
      if (!request.signal.aborted) setView({kind:unavailable ? 'unavailable' : 'temporary'});
    }).finally(() => window.clearTimeout(timeout));
    return () => { window.clearTimeout(timeout); request.abort(); };
  }, [token, attempt]);

  useEffect(() => {
    const revalidate = (event: PageTransitionEvent) => { if (event.persisted) refresh(); };
    window.addEventListener('pageshow', revalidate);
    window.addEventListener('offline', refresh);
    window.addEventListener('online', refresh);
    return () => {
      window.removeEventListener('pageshow', revalidate);
      window.removeEventListener('offline', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [refresh]);

  const nextLanguage = language === 'en' ? 'ar' : 'en';
  const flipLanguage = () => {
    void i18n.changeLanguage(nextLanguage);
    document.documentElement.dir = nextLanguage === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = nextLanguage;
  };

  return <div className="public-shell medical-id-page" lang={language} dir={language === 'ar' ? 'rtl' : 'ltr'}>
    <a className="skip-link" href="#emergency-content">{t('skipToContent')}</a>
    <header className="medical-id-page__masthead">
      <div className="medical-id-page__context">
        <span className="medical-id-page__brand" translate="no"><OneMedLogo/></span>
        <span className="medical-id-page__note">{t('noLogin')}</span>
      </div>
      <button type="button" className="btn outline medical-id-page__language" lang={nextLanguage} onClick={flipLanguage}>
        <Languages size={16} aria-hidden="true"/>{nextLanguage === 'ar' ? 'العربية' : 'English'}
      </button>
    </header>
    <main className="medical-id-page__main" id="emergency-content" tabIndex={-1}>
      {view.kind === 'loading' && <section className="emergency-state">
        <p className="medical-id-page__local-call">{copy.callLocal}</p>
        <a className="btn first-aid__call" href="tel:123"><Phone size={16} aria-hidden="true"/>{aidCopy[language].callEgypt}</a>
        <p role="status">{copy.loading}</p>
        <Skeleton lines={3}/>
      </section>}
      {(view.kind === 'unavailable' || view.kind === 'temporary') &&
        <section className="emergency-state" role="alert">
          <AlertTriangle size={28} aria-hidden="true"/>
          <h1>{view.kind === 'unavailable' ? copy.unavailable : copy.connection}</h1>
          <p>{view.kind === 'unavailable' ? copy.unavailableHint : copy.connectionHint}</p>
          <p className="medical-id-page__local-call">{copy.callLocal}</p>
          {view.kind === 'temporary' && <button type="button" className="btn primary" onClick={refresh}>{t('retry')}</button>}
        </section>}
      {(view.kind === 'temporary' || view.kind === 'unavailable') && <GeneralAidStation key={language} language={language}/>}
      {view.kind === 'ready' && view.profile.visible && <>
        <EmergencyDetails visible={view.profile.visible} emergencyNumber={view.profile.emergencyNumber}/>
        {view.profile.settings?.aiChatbotEnabled === true &&
          <EmergencyAssistant token={token} emergencyNumber={view.profile.emergencyNumber} onAccessChange={refresh}/>}
      </>}
    </main>
  </div>;
}

function EmergencyAssistant({token, emergencyNumber, onAccessChange}: {
  token: string; emergencyNumber?: string; onAccessChange: () => void;
}) {
  const {t, i18n} = useTranslation();
  const {toast} = useToast();
  const language = responderLanguage(i18n.language);
  const copy = medicalIdCopy[language];
  const inputId = useId();
  const composer = useRef<HTMLInputElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const latestTurn = useRef<HTMLDivElement>(null);
  const [message,setMessage] = useState('');
  const [open,setOpen] = useState(false);
  const [mode,setMode] = useState<'quick' | 'ask'>('quick');
  const audio = useEmergencySpeech();
  const stopAudio = audio.stop;
  useEffect(() => { stopAudio(); }, [language, stopAudio]);
  const {turns, partial, notice, busy, send, retryLast, pause, reset} = useResponderThread(token,language,onAccessChange);
  const hasPartial = !!partial;
  useLayoutEffect(() => {
    if (open && mode === 'ask' && turns.length) revealTurn(viewport.current, latestTurn.current);
  }, [open, mode, turns.length, busy, hasPartial]);
  const number = emergencyCallNumber(emergencyNumber) ?? '123';
  const quick = () => { stopAudio(); pause(); setMessage(''); setMode('quick'); };
  const ask = (text: string) => {
    if (!text.trim() || busy) return;
    stopAudio();
    setMessage('');
    composer.current?.focus({preventScroll:true});
    void send(text);
  };
  const report = () => void api.reportIssue({
    kind:'emergency_chat', message:t('issueReasonFirstAid'), source:'emergency-chat',
  }).then(() => toast(t('issueLogged'))).catch(() => toast(t('assistantTemporarilyUnavailable'), true));

  return <>
    <EmergencyAssistantLaunch onClick={() => setOpen(true)}/>
    {open && <Modal className="first-aid-dialog" headingAs="h2" title={t('askAi')} onClose={() => { stopAudio(); reset(); setMessage(''); setMode('quick'); setOpen(false); }}
      footer={mode === 'ask' ? <form className="first-aid__composer" onSubmit={event => { event.preventDefault(); ask(message); }}>
        <label htmlFor={inputId}>{t('emergencyPrompt')}</label>
        <div className="first-aid__compose-row">
          <input ref={composer} id={inputId} type="text" className="input" dir="auto" autoComplete="off" enterKeyHint="send"
            value={message} maxLength={1000} onChange={event => setMessage(event.target.value)}/>
          <button type="submit" className="btn primary" aria-label={t('send')} disabled={busy || !message.trim()}>
            <Send size={17} aria-hidden="true" className="medical-id-page__send-icon"/>{t('send')}
          </button>
        </div>
        {message.length === 1000 && <small role="status">{aidCopy[language].limit}</small>}
      </form> : undefined}>
      <div className="first-aid__modes" role="group" aria-label={t('emergencyAnswerMode')}>
        <button type="button" className="btn" aria-pressed={mode === 'quick'}
          onClick={() => { if (mode !== 'quick') quick(); }}>
          <ClipboardList size={17} aria-hidden="true"/>{t('emergencyQuickAnswers')}
        </button>
        <button type="button" className="btn" aria-pressed={mode === 'ask'}
          onClick={() => { if (mode !== 'ask') { stopAudio(); setMode('ask'); } }}>
          <MessageCircle size={17} aria-hidden="true"/>{t('emergencyAskInstead')}
        </button>
      </div>
      <div key={mode} className="first-aid__viewport" ref={viewport} role="region" aria-label={t(mode === 'ask' ? 'emergencyAskInstead' : 'emergencyQuickAnswers')} tabIndex={0}>
        <aside className="first-aid__safety">
          <p>{aidCopy[language].urgent}</p>
          {number && <a className="btn first-aid__call" href={'tel:' + number} title={t('assistantEmergencyCall',{number})}>
            <Phone size={15} aria-hidden="true"/>{copy.callNumber} <bdi dir="ltr">{number}</bdi>
          </a>}
        </aside>
        {mode === 'quick' ? <EmergencyQuickAnswers key={language} token={token} language={language} onAccessChange={onAccessChange} onReport={report} audio={audio} viewport={viewport} allowEgyptPack={number === '123'}/>
        : <>
          {turns.length === 0 && <div className="first-aid__empty">
            <Bot size={24} aria-hidden="true"/><p>{aidCopy[language].ready}</p>
          </div>}
          {/* Announce the first complete instruction once, not each streamed word. */}
          <div className="sr-only" role="status" aria-atomic="true" dir="auto">{hasPartial && partial.includes('\n') ? partial.split('\n',1)[0] : ''}</div>
          <div className="chat-log first-aid__log" role="log" aria-label={copy.conversation} aria-live="polite" aria-relevant="additions">
            {turns.map((turn,index) => <div key={index} className="first-aid__turn" ref={index === turns.length - 1 && !hasPartial ? latestTurn : undefined}>
              <div className={`msg ${turn.role === 'user' ? 'me' : ''}`}>
                <strong className="first-aid__speaker">{turn.role === 'user' ? copy.you : copy.aidAssistant}</strong>
                {turn.role === 'assistant' && !turn.error && <ModeNote mode={turn.mode} language={language}/>}
                {turn.text && (turn.role === 'assistant' ? <ResponderText text={turn.text} language={replyLanguage(turn,language)}/> :
                  <div dir="auto" className="medical-id-page__reply">{turn.text}</div>)}
                {turn.role === 'assistant' && turn.text && <>
                  {turn.scope === 'emergency_profile' && <small className="first-aid__privacy">{aidCopy[language].private}</small>}
                  <EmergencySpeechButton id={'answer-' + index} kind="answer" text={turn.text} scope={turn.scope}
                    language={language} speechLanguage={replyLanguage(turn,language)} audio={audio}/>
                </>}
                {turn.role === 'assistant' && <EmergencyReplyMetadata reply={turn}/>}
                {(turn.error || turn.mode === 'fallback') && <>
                  {turn.error && <AssistantFailure message={turn.error} retry={turn.retryable && index === turns.length - 1 ? retryLast : undefined} busy={busy}/>}
                  <div className="first-aid__fallback">
                    {!turn.error && turn.retryable && index === turns.length - 1 && <button type="button" className="btn outline" onClick={retryLast} disabled={busy}>{t('retry')}</button>}
                    <button type="button" className="btn outline" onClick={quick}>{t('emergencyQuickAnswers')}</button>
                    <a className="btn outline" href="tel:123">{aidCopy[language].callEgypt}</a>
                  </div>
                </>}
                {turn.role === 'assistant' && turn.text && <button type="button" className="btn sm outline chat-report" onClick={report}>{t('reportIssue')}</button>}
              </div>
              {busy && !hasPartial && index === turns.length - 1 && <p role="status" dir="auto" lang={notice?.language} className={notice ? 'first-aid__safety' : 'first-aid__waiting'}>{notice?.text || t('assistantWorking')}</p>}
            </div>)}
            {hasPartial && <div ref={latestTurn} className="first-aid__turn" aria-live="off">
              <div className="msg"><strong className="first-aid__speaker">{copy.aidAssistant}</strong>
                <ResponderText text={partial}/>
              </div>
            </div>}
          </div>
        </>}
      </div>
    </Modal>}
  </>;
}

function ResponderText({text,language}: {text:string; language?:'ar'|'en'}) {
  const firstBreak = text.search(/\n/);
  return <div dir="auto" lang={language} className="medical-id-page__reply">
    <strong>{firstBreak === -1 ? text : text.slice(0,firstBreak)}</strong>{firstBreak === -1 ? null : text.slice(firstBreak)}
  </div>;
}
function ModeNote({mode,language}: {mode?:string;language:'ar'|'en'}) {
  const label = mode === 'offline' ? 'source' : mode === 'policy' ? 'policy' : mode === 'fallback' ? 'fallback' : null;
  return label ? <div className="first-aid__basis">{aidCopy[language][label]}</div> : null;
}

const emergencySourcePaths: Record<string, [string, string[]]> = {
  NHS:['https://www.nhs.uk',['conditions/eye-injuries/','conditions/knocked-out-tooth/','conditions/sprains-and-strains/','conditions/cuts-and-grazes/','conditions/hypothermia/','symptoms/fainting/','conditions/head-injury-and-concussion/','conditions/asthma/','conditions/epilepsy/','conditions/low-blood-sugar-hypoglycaemia/','conditions/anaphylaxis/','nhs-services/urgent-and-emergency-care-services/when-to-call-999/','conditions/stroke/symptoms/','conditions/heart-attack/','conditions/poisoning/','conditions/heat-exhaustion-heatstroke/','symptoms/shortness-of-breath/']],
  'St John Ambulance':['https://www.sja.org.uk',['first-aid-advice/spinal-injury/','first-aid-advice/fractures-and-broken-bones/','first-aid-advice/electrocution/','first-aid-advice/severe-bleeding/']],
  'Resuscitation Council UK':['https://www.resus.org.uk',['adult-basic-life-support-guidelines','paediatric-basic-life-support-guidelines','first-aid-guidelines'].map(s=>'professional-library/2025-resuscitation-guidelines/'+s)],
  'American Red Cross':['https://www.redcross.org',['take-a-class/resources/learn-first-aid/adult-child-choking']],
};
function knownFirstAidRef(source:string,url:URL){
  if(!Object.prototype.hasOwnProperty.call(emergencySourcePaths,source))return false;
  const [origin,paths]=emergencySourcePaths[source];
  return url.origin===origin&&paths.includes(url.pathname.slice(1));
}

function EmergencyReplyMetadata({reply}: {reply: AssistantReply}) {
  const {t} = useTranslation();
  // A source link must be a known, non-personal public reference. The model cannot add links.
  // Never link user content, the current URL, or any patient-specific address.
  const values = (reply as AssistantReply & {references?: unknown}).references;
  const links = Array.isArray(values)
    ? values.slice(0, 4).flatMap(value => {
      if (!value || typeof value !== 'object' || typeof value.source !== 'string' ||
        typeof value.title !== 'string' || typeof value.url !== 'string') return [];
      try {
        const url = new URL(value.url);
        if (url.username || url.password || url.search || url.hash) return [];
        const medicine = value.source === 'NHS' && url.origin === 'https://www.nhs.uk' && /^\/medicines\/[a-z0-9-]+\/(?:[a-z0-9-]+\/)?$/.test(url.pathname);
        if (!medicine && !knownFirstAidRef(value.source, url)) return [];
        return [{title:value.title, source:value.source, url:url.href}];
      } catch { return []; }
    })
    : [];
  return <>
    {!!links.length && <div className="chat-sources">
      <strong>{t('assistantSources')}</strong>
      <ul>{links.map(({title,url,source}) => <li key={url}>
        <a href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{source}: <bdi>{title}</bdi></a>
      </li>)}</ul>
    </div>}
    <AssistantMetadata reply={links.length ? {...reply,sources:undefined} : reply}/>
  </>;
}

// Only move the dialog's own scroll area; never scroll the responder card or move keyboard focus.
// Align a long reply to its start so the first instruction isn't skipped.
function revealTurn(viewport: HTMLElement | null, turn: HTMLElement | null) {
  if (!viewport || !turn || !viewport.clientHeight) return;
  const bounds = viewport.getBoundingClientRect();
  const next = turn.getBoundingClientRect();
  const gap = 8;
  if (next.top >= bounds.top + gap && next.bottom <= bounds.bottom - gap) return;
  const delta = next.height > viewport.clientHeight - 2 * gap || next.top < bounds.top
    ? next.top - bounds.top - gap : next.bottom - bounds.bottom + gap;
  const top = Math.max(0, Math.min(viewport.scrollHeight - viewport.clientHeight, viewport.scrollTop + delta));
  if (typeof viewport.scrollTo === 'function') {
    const animated = window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches;
    viewport.scrollTo({top, behavior:animated ? 'smooth' : 'auto'});
  } else viewport.scrollTop = top;
}

const quickQuestions = [
  ['collapse', 'quickCollapse'], ['seizure', 'quickSeizure'], ['allergy', 'quickAllergy'],
  ['choking', 'quickChoking'], ['bleeding', 'quickBleeding'], ['burn', 'quickBurn'],
  ['nosebleed', 'quickNosebleed'], ['blood-type', 'quickBloodType'],
] as const satisfies readonly (readonly [api.EmergencyPreset, string])[];

type QuickState =
  | { kind: 'idle' }
  | { kind: 'loading' | 'error'; preset: api.EmergencyPreset }
  | { kind: 'ready'; preset: api.EmergencyPreset; reply: AssistantReply; fromPack?:boolean };

function replyLanguage(reply: AssistantReply & { language?: string }, fallback: 'ar' | 'en') {
  return reply.language ? responderLanguage(reply.language) : fallback;
}

// Separate public surface when a connection cannot verify a card. It has no token, patient row or private preset.
function GeneralAidStation({language}: {language:'ar'|'en'}) {
  const [open,setOpen] = useState(false);
  const audio = useEmergencySpeech();
  const viewport = useRef<HTMLDivElement>(null);
  const labels = aidCopy[language];
  return <section className="medical-id__panel first-aid__general">
    <a className="btn first-aid__call" href="tel:123"><Phone size={16} aria-hidden="true"/>{labels.callEgypt}</a>
    <button type="button" className="btn outline" aria-expanded={open}
      onClick={() => {audio.stop();setOpen(!open);}}>{open ? labels.close : labels.openOffline}</button>
    {open && <div ref={viewport}><h2>{labels.publicHelp}</h2><p>{labels.offline}</p>
      <EmergencyQuickAnswers language={language} audio={audio} viewport={viewport} allowEgyptPack/>
    </div>}
  </section>;
}
function EmergencyQuickAnswers({token, language, onAccessChange, onReport, audio, viewport, allowEgyptPack}: {
  token?: string; language:'ar'|'en'; onAccessChange?: () => void; onReport?: () => void; audio: EmergencySpeech;
  viewport: RefObject<HTMLDivElement>; allowEgyptPack:boolean;
}) {
  const {t} = useTranslation();
  const [state, setState] = useState<QuickState>({kind:'idle'});
  const result = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (state.kind === 'ready' || state.kind === 'error') revealTurn(viewport.current, result.current);
  }, [state, viewport]);
  const controller = useRef<AbortController | null>(null);
  const deadline = useRef<number | undefined>(undefined);
  useEffect(() => () => {controller.current?.abort(); window.clearTimeout(deadline.current);}, []);

  const questions = token ? quickQuestions : quickQuestions.filter(([id]) => id !== 'blood-type');
  const select = (preset: api.EmergencyPreset) => {
    audio.stop();
    controller.current?.abort(); window.clearTimeout(deadline.current);
    const request = new AbortController();
    controller.current = request;
    const entry = allowEgyptPack && publicQuickAnswer(preset,language);
    const showPublic = () => {
      if (!entry) {setState({kind:'error',preset}); return;}
      const maybeSources = (entry as {sources?:unknown}).sources;
      const sources = Array.isArray(maybeSources) ? maybeSources.filter(v => typeof v === 'string') : undefined;
      setState({kind:'ready',preset,fromPack:true,reply:{text:entry.text,scope:'first_aid',sources,reviewStatus:'needs_physician_review'}});
    };
    if (!token || navigator.onLine === false) {showPublic();return;}
    // Public cards may be read immediately, while the live request rechecks consent / content. Personal facts never use this path.
    if (entry) showPublic(); else setState({kind:'loading',preset});
    const timer = deadline.current = window.setTimeout(() => { request.abort(); showPublic(); },8000);
    void api.emergencyPreset(token, preset, language, request.signal).then(reply => {
      if (!request.signal.aborted) {
        if (entry && entry.text !== reply.text) audio.stop();
        setState({kind:'ready',preset,reply});
      }
    }).catch(error => {
      if (request.signal.aborted) return;
      if (accessChanged(error)) onAccessChange?.();
      else if (statusOf(error) === undefined || (statusOf(error) ?? 0) >= 500 || statusOf(error) === 429) showPublic();
      else setState({kind:'error', preset});
    }).finally(() => window.clearTimeout(timer));
  };

  const number = new Intl.NumberFormat(language === 'ar' ? 'ar-EG' : 'en-US');
  const selected = state.kind !== 'idle' && questions.find(([id]) => id === state.preset);
  return <>
    <div className="first-aid__quick-intro">
      <p>{t('emergencyChooseQuick')}</p>
      <EmergencySpeechButton id="menu" kind="menu" language={language} audio={audio}
        text={questions.map(([,label], index) => `${number.format(index + 1)}${language === 'ar' ? '،' : ','} ${t(label)}`).join('. ')}/>
    </div>
    <ol className="medical-id-page__quick-questions">
      {questions.map(([preset,label], index) => <li key={preset}>
        <button type="button" className="btn outline" aria-label={t(label)}
          data-question-number={number.format(index + 1)} aria-pressed={state.kind !== 'idle' && state.preset === preset}
          onClick={() => select(preset)}>{t(label)}</button>
      </li>)}
    </ol>
    <div ref={result} className="medical-id-page__quick-result" aria-live="polite" aria-atomic="false">
      {state.kind === 'loading' && <p role="status">{t('loading')}</p>}
      {state.kind === 'error' && <AssistantFailure message={t('assistantTemporarilyUnavailable')} retry={() => select(state.preset)}/>}
      {state.kind === 'ready' && <div className="msg">
        {selected && <h3 className="first-aid__speaker">{t(selected[1])}</h3>}
        {state.fromPack && <div className="first-aid__basis">{aidCopy[language].offline}</div>}
        <ResponderText text={state.reply.text} language={replyLanguage(state.reply,language)}/>
        {state.reply.scope === 'emergency_profile' && <small className="first-aid__privacy">{aidCopy[language].private}</small>}
        <EmergencySpeechButton id="quick-answer" kind="answer" text={state.reply.text} scope={state.reply.scope}
          language={language} speechLanguage={replyLanguage(state.reply,language)} audio={audio}/>
        <AssistantMetadata reply={state.reply}/>
        {onReport && <button type="button" className="btn sm outline chat-report" onClick={onReport}>{t('reportIssue')}</button>}
      </div>}
    </div>
  </>;
}
