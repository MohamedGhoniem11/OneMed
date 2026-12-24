import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmergencyDetails, EmergencyAssistantLaunch } from '../components/EmergencyDetails';
import { ToastProvider } from '../components/ui';
import { setLang } from '../i18n';
import { EmergencyPage } from './EmergencyPage';

const api = vi.hoisted(() => ({
  emergencyProfile: vi.fn(),
  emergencyChatStream: vi.fn(),
  emergencyPreset: vi.fn(),
  reportIssue: vi.fn(),
}));
vi.mock('../api/client', () => api);
vi.mock('../api/emergency-stream',() => ({emergencyChatStream:api.emergencyChatStream}));

const routerRoutes = <>
  <Route path="/emergency/:token" element={<EmergencyPage/>}/>
  <Route path="/nfc/:token" element={<EmergencyPage/>}/>
</>;

describe('Plan 07: public Emergency Medical ID', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    vi.resetAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    await act(async () => setLang('en'));
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    await act(async () => setLang('en'));
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function renderPage(path: string) {
    function ChangeToken() {
      const navigate = useNavigate();
      return <button onClick={() => navigate('/nfc/invalid-fixture')}>Switch fixture</button>;
    }
    await act(async () => root.render(<MemoryRouter initialEntries={[path]}><ToastProvider>
      <ChangeToken/><Routes>{routerRoutes}</Routes>
    </ToastProvider></MemoryRouter>));
  }

  it('renders a direct NFC entry using the same minimal projection and call controls as a QR entry', async () => {
    api.emergencyProfile.mockResolvedValue({
      visible: {
        initials: 'M.S.', patientName: 'Never render legacy identity', address: 'Never render address',
        bloodGroup: 'O+', allergies: ['Synthetic allergy'], chronicConditions: [],
        emergencyContacts: [{name:'Synthetic contact', phone:'+201012345678', relationship:'Friend'}],
        primaryPhysician:'Synthetic physician', primaryPhysicianPhone:'01012345678',
      },
      emergencyNumber:'12345',
      settings:{aiChatbotEnabled:false},
    });
    await renderPage('/nfc/fixture-nfc');
    expect(api.emergencyProfile.mock.calls[0][0]).toBe('fixture-nfc');
    expect(host.querySelector('h1')?.textContent).toBe('Emergency Medical ID');
    expect(host.querySelector('a.skip-link')?.getAttribute('href')).toBe('#emergency-content');
    expect(host.querySelector('main#emergency-content')?.getAttribute('tabindex')).toBe('-1');
    expect(host.textContent).toContain('O+');
    expect(host.textContent).toContain('Synthetic allergy');
    expect(host.textContent).not.toContain('Never render');
    expect(host.textContent).not.toContain('M.S.');
    expect(host.textContent).not.toContain('Chronic conditions');
    expect(host.textContent).not.toContain('Current medications');
    expect(host.textContent).not.toContain('Ask Emergency First-Aid AI');
    expect(host.querySelector('a[href="tel:12345"]')?.textContent).toBe('Call 12345');
    const contact = host.querySelector('a[href="tel:+201012345678"]');
    expect(contact?.getAttribute('aria-label')).toBe('Call Synthetic contact');
    expect(contact?.classList.contains('medical-id__call')).toBe(true);
    expect(host.querySelector('a[href="tel:01012345678"]')?.getAttribute('aria-label')).toBe('Call Synthetic physician');
  });

  it.each([404,410])('shows a generic failure with no data after changing to an invalid or inactive token (%s)', async status => {
    api.emergencyProfile.mockResolvedValueOnce({
      visible:{initials:'M.S', allergies:['Private fixture']},
      settings:{aiChatbotEnabled:true},
      emergencyNumber:'123',
    }).mockRejectedValueOnce({status, message:'Private backend error fixture'});
    await renderPage('/emergency/valid-fixture');
    expect(host.querySelector('.medical-id__initials')?.textContent).toContain('M.S');
    expect(host.textContent).toContain('Private fixture');
    expect(host.textContent).toContain('Ask Emergency First-Aid AI');
    const switchToken = Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'Switch fixture')!;
    await act(async () => switchToken.click());
    expect(host.querySelector('h1')?.textContent).toBe('Emergency link unavailable');
    expect(host.querySelector('.medical-id')).toBeNull();
    expect([...host.querySelectorAll('a[href^="tel:"]')].map(a=>a.getAttribute('href'))).toEqual(['tel:123']);
    expect(host.textContent).not.toContain('Ask Emergency First-Aid AI');
    expect(host.textContent).not.toContain('Private');
    expect(api.emergencyProfile.mock.calls[0][1].aborted).toBe(true);
  });

  it('offers immediate urgent guidance, times out a stalled request, and uses only the fresh authorized retry', async () => {
    vi.useFakeTimers();
    let resolveLate!: (value: unknown) => void;
    api.emergencyProfile.mockImplementationOnce(() => new Promise(resolve => { resolveLate = resolve; }))
      .mockResolvedValueOnce({
        visible:{allergies:['Fresh synthetic allergy']}, settings:{aiChatbotEnabled:false}, emergencyNumber:'123',
      });
    await renderPage('/nfc/slow-fixture');
    expect(host.textContent).toContain('For urgent help, call your local emergency services.');
    expect([...host.querySelectorAll('a[href^="tel:"]')].map(a=>a.getAttribute('href'))).toEqual(['tel:123']);
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    expect(host.querySelector('h1')?.textContent).toBe('Could not load emergency information');
    expect(api.emergencyProfile.mock.calls[0][1].aborted).toBe(true);
    await act(async () => resolveLate({ visible:{allergies:['Late fixture must not display']} }));
    expect(host.textContent).not.toContain('Late fixture must not display');
    const retry = [...host.querySelectorAll('button')].find(button => button.textContent === 'Retry')!;
    await act(async () => retry.click());
    expect(host.textContent).toContain('Fresh synthetic allergy');
    expect(host.querySelector('a[href="tel:123"]')?.textContent).toBe('Call 123');
  });
  it('revalidates a browser history restore instead of exposing previously loaded data', async () => {
    api.emergencyProfile.mockResolvedValueOnce({visible:{allergies:['Formerly shared allergy']}})
      .mockRejectedValueOnce({status:410});
    await renderPage('/emergency/history-fixture');
    expect(host.textContent).toContain('Formerly shared allergy');
    await act(async () => window.dispatchEvent(Object.assign(new Event('pageshow'), {persisted:true})));
    expect(host.querySelector('h1')?.textContent).toBe('Emergency link unavailable');
    expect(host.textContent).not.toContain('Formerly shared allergy');
    expect(api.emergencyProfile.mock.calls.map(([token]) => token)).toEqual(['history-fixture','history-fixture']);
  });

  it('drops the displayed card and conversation when an assistant access check discovers revocation', async () => {
    api.emergencyProfile.mockResolvedValueOnce({
      visible:{allergies:['Formerly shared allergy']}, settings:{aiChatbotEnabled:true}, emergencyNumber:'123',
    }).mockRejectedValueOnce({status:410});
    api.emergencyPreset.mockRejectedValue({status:410});
    await renderPage('/emergency/chat-fixture');
    const launch = Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'Ask Emergency First-Aid AI')!;
    await act(async () => launch.click());
    const prompt = Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'Collapse and not breathing')!;
    await act(async () => prompt.click());
    expect(host.querySelector('h1')?.textContent).toBe('Emergency link unavailable');
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(host.textContent).not.toContain('Formerly shared allergy');
  });

  it('invites a description without presuming an outage and drops chat replies when the dialog is closed', async () => {
    api.emergencyProfile.mockResolvedValue({
      visible:{bloodGroup:'AB+'}, settings:{aiChatbotEnabled:true}, emergencyNumber:'123',
    });
    api.emergencyPreset.mockResolvedValue({text:'Shared synthetic blood type: AB+', scope:'emergency_profile'});
    await renderPage('/emergency/blood-fixture');
    const launch = Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'Ask Emergency First-Aid AI')!;
    await act(async () => launch.click());
    let dialog = host.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('No AI is used in this mode.');
    expect(dialog.querySelector('input')).toBeNull();
    const quick = Array.from(dialog.querySelectorAll('button')).find(button => button.textContent === 'What is their blood type?')!;
    await act(async () => quick.click());
    expect(api.emergencyPreset).toHaveBeenCalledWith('blood-fixture','blood-type','en',expect.any(AbortSignal));
    expect(api.emergencyChatStream).not.toHaveBeenCalled();
    expect(dialog.textContent).toContain('Shared synthetic blood type: AB+');
    const askInstead = Array.from(dialog.querySelectorAll('button')).find(button => button.textContent === 'Ask AI')!;
    await act(async () => askInstead.click());
    expect(dialog.querySelector('input')).not.toBeNull();
    expect(dialog.textContent).not.toContain('Shared synthetic blood type: AB+');
    expect(dialog.textContent).toContain('Describe what happened');
    expect(dialog.textContent).not.toContain('Emergency AI is not configured');
    await act(async () => dialog.querySelector<HTMLButtonElement>('.modal-head button')!.click());
    await act(async () => launch.click());
    dialog = host.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).not.toContain('Shared synthetic blood type: AB+');
    expect(api.emergencyPreset).toHaveBeenCalledTimes(1);
    expect(dialog.querySelector('input')).toBeNull();
  });

  function stubLocalSpeech(voices: Array<{lang:string; localService:boolean; default?: boolean}>) {
    class Utterance {
      constructor(public text: string) {}
      voice?: {lang: string};
      lang?: string;
      onend?: () => void;
      onerror?: () => void;
    }
    const speak = vi.fn<(utterance: Utterance) => void>();
    const cancel = vi.fn();
    vi.stubGlobal('SpeechSynthesisUtterance', Utterance);
    vi.stubGlobal('speechSynthesis', {getVoices: () => voices, speak, cancel});
    return {speak, cancel};
  }

  function clickButton(container: ParentNode, text: string) {
    const button = [...container.querySelectorAll('button')].find(item => item.textContent?.trim() === text);
    expect(button, 'Button: ' + text).toBeDefined();
    return act(async () => button?.click());
  }

  it('uses an Egyptian local voice for the Arabic question menu and safely plays an opt-in first-aid answer', async () => {
    const egypt = {lang:'ar-EG', localService:true};
    const {speak, cancel} = stubLocalSpeech([
      {lang:'ar-EG', localService:false, default:true}, {lang:'ar-SA', localService:true, default:true}, egypt,
    ]);
    api.emergencyProfile.mockResolvedValue({visible:{}, settings:{aiChatbotEnabled:true}, emergencyNumber:'123'});
    api.emergencyPreset.mockResolvedValue({scope:'emergency', language:'ar', text:'اتصل بالإسعاف (١٢٣) الآن.'});
    await act(async () => setLang('ar'));
    await renderPage('/emergency/audio-fixture');
    await act(async () => host.querySelector<HTMLButtonElement>('button.medical-id__assistant')!.click());
    const dialog = host.querySelector('[role="dialog"]')!;
    expect(speak).not.toHaveBeenCalled();
    await clickButton(dialog, 'استمع إلى الأسئلة');
    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak.mock.calls[0][0]).toMatchObject({lang:'ar-EG', voice:egypt, text:expect.stringContaining('١،')});
    await act(async () => dialog.querySelector<HTMLButtonElement>('[data-question-number="١"]')!.click());
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(api.emergencyPreset).toHaveBeenCalledWith('audio-fixture','collapse','ar',expect.any(AbortSignal));
    expect(speak).toHaveBeenCalledTimes(1);
    await clickButton(dialog, 'استمع إلى الإجابة');
    expect(speak.mock.calls[1][0].text).toContain('واحد، اتنين، تلاتة');
    await act(async () => speak.mock.calls[1][0].onend?.());
    expect(dialog.textContent).toContain('استمع إلى الإجابة');
    await clickButton(dialog, 'استمع إلى الإجابة');
    await act(async () => dialog.querySelector<HTMLButtonElement>('.modal-head button')!.click());
    expect(cancel).toHaveBeenCalledTimes(2);
  });

  it('offers Arabic audio fallback, never sending a shared fact to a remote fallback voice', async () => {
    const {speak} = stubLocalSpeech([{lang:'ar-EG',localService:false},{lang:'en-US',localService:true}]);
    api.emergencyProfile.mockResolvedValue({visible:{bloodGroup:'AB+'}, settings:{aiChatbotEnabled:true}});
    api.emergencyPreset.mockResolvedValue({text:'AB+', scope:'emergency_profile'});
    await act(async () => setLang('ar'));
    await renderPage('/nfc/audio-fallback');
    await act(async () => host.querySelector<HTMLButtonElement>('button.medical-id__assistant')!.click());
    const dialog = host.querySelector('[role="dialog"]')!;
    await clickButton(dialog, 'استمع إلى الأسئلة');
    expect(dialog.textContent).toContain('لا يوجد صوت عربي محلي متاح');
    await act(async () => dialog.querySelector<HTMLButtonElement>('[data-question-number="٨"]')!.click());
    expect(dialog.querySelector('.medical-id-page__quick-result')?.textContent).toContain('AB+');
    await clickButton(dialog, 'استمع إلى الإجابة');
    expect(dialog.textContent).toContain('لا يوجد صوت عربي محلي متاح');
    expect(speak).not.toHaveBeenCalled();
  });

  it('shows retry, quick answers and 123 instead of inventing an AI answer when Gemini is not configured', async () => {
    api.emergencyProfile.mockResolvedValue({visible:{}, settings:{aiChatbotEnabled:true}});
    api.emergencyChatStream.mockRejectedValue({status:501,retryable:false});
    await renderPage('/emergency/unconfigured-fixture');
    await clickButton(host, 'Ask Emergency First-Aid AI');
    const dialog = host.querySelector('[role="dialog"]')!;
    await clickButton(dialog, 'Ask AI');
    const input = dialog.querySelector('input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set?.call(input,'on the floor');
      input.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await act(async () => dialog.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain('Emergency AI is not configured');
    expect(dialog.querySelector('.msg:not(.me) .medical-id-page__reply')).toBeNull();
    expect(dialog.querySelector('.msg:not(.me) .medical-id-page__speech')).toBeNull();
    expect(dialog.querySelector('.first-aid__fallback a')?.getAttribute('href')).toBe('tel:123');
    expect(dialog.querySelector('[role="alert"] button')?.textContent).toBe('Retry');
    await clickButton(dialog, 'Quick Answers');
    expect(dialog.querySelector('[data-question-number]')).not.toBeNull();
  });

  async function submitResponderQuestion(dialog: Element, prompt: string) {
    const input = dialog.querySelector('input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set?.call(input,prompt);
      input.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await act(async () => dialog.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  }

  it('forgets the opaque continuation when the dialog closes, even for the same emergency link', async () => {
    api.emergencyProfile.mockResolvedValue({visible:{},settings:{aiChatbotEnabled:true}});
    api.emergencyChatStream.mockResolvedValue({text:'Fixture answer',continuationId:'opaque-fixture-1'});
    await renderPage('/emergency/session-fixture');
    await clickButton(host,'Ask Emergency First-Aid AI');
    let dialog = host.querySelector('[role="dialog"]')!;
    await clickButton(dialog,'Ask AI');
    await submitResponderQuestion(dialog,'A synthetic incident');
    expect(dialog.textContent).not.toContain('opaque-fixture-1');
    await act(async () => dialog.querySelector<HTMLButtonElement>('.modal-head button')!.click());
    await clickButton(host,'Ask Emergency First-Aid AI');
    dialog = host.querySelector('[role="dialog"]')!;
    await clickButton(dialog,'Ask AI');
    await submitResponderQuestion(dialog,'A new synthetic incident');
    expect(api.emergencyChatStream.mock.calls.map(call => call[3].continuationId)).toEqual([undefined,undefined]);
  });

  it('keeps a progressing stream alive beyond the old timeout, then clears a stalled partial and offers retry', async () => {
    vi.useFakeTimers();
    api.emergencyProfile.mockResolvedValue({visible:{},settings:{aiChatbotEnabled:true}});
    api.emergencyChatStream.mockImplementation((_token,_message,_lang,options) => new Promise((_resolve,reject) =>
      options.signal.addEventListener('abort',() => reject(new Error('aborted')),{once:true})));
    await renderPage('/emergency/stalled-fixture');
    await clickButton(host,'Ask Emergency First-Aid AI');
    const dialog = host.querySelector('[role="dialog"]')!;
    await clickButton(dialog,'Ask AI');
    await submitResponderQuestion(dialog,'A slow synthetic emergency reply');
    const opts = api.emergencyChatStream.mock.calls[0][3];
    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    await act(async () => {opts.onActivity();opts.onChunk('Partial fixture');});
    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    expect(opts.signal.aborted).toBe(false);
    expect(dialog.textContent).toContain('Partial fixture');
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    expect(opts.signal.aborted).toBe(true);
    expect(dialog.textContent).not.toContain('Partial fixture');
    expect(dialog.querySelector('[role="alert"] button')?.textContent).toBe('Retry');
    expect(dialog.querySelector('.first-aid__fallback [href="tel:123"]')).not.toBeNull();
  });

  it('speaks only the general answer to a typed question, not the user prompt', async () => {
    const {speak} = stubLocalSpeech([{lang:'en-US',localService:true}]);
    api.emergencyProfile.mockResolvedValue({visible:{}, settings:{aiChatbotEnabled:true}});
    api.emergencyChatStream.mockResolvedValue({text:'General instruction', scope:'first_aid', language:'en'});
    await renderPage('/emergency/chat-audio');
    await clickButton(host, 'Ask Emergency First-Aid AI');
    const dialog = host.querySelector('[role="dialog"]')!;
    await clickButton(dialog, 'Ask AI');
    const input = dialog.querySelector('input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, 'Synthetic private prompt');
      input.dispatchEvent(new Event('input', {bubbles:true}));
    });
    await act(async () => dialog.querySelector('form')!.dispatchEvent(new Event('submit', {bubbles:true,cancelable:true})));
    expect(dialog.textContent).toContain('Synthetic private prompt');
    expect(dialog.querySelector('.msg.me .medical-id-page__speech')).toBeNull();
    await clickButton(dialog, 'Listen to answer');
    expect(speak.mock.calls.map(([utterance]) => utterance.text)).toEqual(['General instruction']);
  });

  it.each([
    ['en', 'Ask AI', 'What does their current medication do?', 'General medicine information', 'Metformin'],
    ['ar', 'اسأل الذكاء الاصطناعي', 'الدواء الحالي بيعمل إيه؟', 'معلومات عامة عن الدواء', 'ميتفورمين'],
  ] as const)('renders a trusted medicine source, never automatically speaking the card-based answer (%s)', async (locale, mode, prompt, answer, label) => {
    const {speak} = stubLocalSpeech([{lang:'ar-EG',localService:true},{lang:'en-US',localService:true}]);
    await act(async () => setLang(locale));
    api.emergencyProfile.mockResolvedValue({visible:{}, settings:{aiChatbotEnabled:true}});
    api.emergencyChatStream.mockResolvedValue({
      text:answer, scope:'emergency_profile', language:locale, sources:['NHS: ' + label],
      references:[
        {source:'NHS', title:label, url:'https://www.nhs.uk/medicines/metformin/'},
        {source:'NHS', title:'Do not link invented external source', url:'https://www.nhs.uk.example.invalid/medicines/a/'},
        {source:'NHS', title:'Do not link token', url:'https://www.nhs.uk/medicines/a/?emergencyToken=x'},
        {source:'NHS', title:'Do not link untrusted protocol', url:'javascript:alert(1)'},
      ],
    });
    await renderPage('/nfc/health-chat-fixture');
    await act(async () => host.querySelector<HTMLButtonElement>('button.medical-id__assistant')!.click());
    const dialog = host.querySelector('[role="dialog"]')!;
    await clickButton(dialog, mode);
    const input = dialog.querySelector('input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, prompt);
      input.dispatchEvent(new Event('input', {bubbles:true}));
    });
    await act(async () => dialog.querySelector('form')!.dispatchEvent(new Event('submit', {bubbles:true,cancelable:true})));
    expect(api.emergencyChatStream).toHaveBeenCalledWith('health-chat-fixture', prompt, locale, expect.objectContaining({signal:expect.any(AbortSignal),onChunk:expect.any(Function)}));
    expect(dialog.textContent).toContain(answer);
    const source = dialog.querySelector('[role="log"] a');
    expect(source?.textContent).toContain(label);
    expect(source?.getAttribute('href')).toBe('https://www.nhs.uk/medicines/metformin/');
    expect(source?.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(source?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(dialog.querySelectorAll('[role="log"] a')).toHaveLength(1);
    expect(dialog.querySelector('[role="log"] .medical-id-page__speech')).not.toBeNull();
    expect(speak).not.toHaveBeenCalled();
  });

  it('uses the identical preview content without number links or an active assistant', async () => {
    await act(async () => root.render(<>
      <EmergencyDetails preview emergencyNumber="123" visible={{
        initials:'م.س', medications:['Synthetic medicine'], primaryPhysician:'Synthetic physician',
        primaryPhysicianPhone:'01012345678',
      }}/>
      <EmergencyAssistantLaunch preview/>
    </>));
    expect(host.querySelector('h3')?.textContent).toBe('Emergency Medical ID');
    expect(host.textContent).toContain('م.س');
    expect(host.textContent).toContain('Current medications');
    expect(host.textContent).toContain('Primary physician');
    expect(host.textContent).not.toContain('Emergency contacts');
    expect(host.textContent).toContain('Call 123');
    expect(host.querySelector('a, button')).toBeNull();
  });

  it.each([
    ['en', 'ن.س', 'Patient initials'],
    ['ar', 'N.S', 'الأحرف الأولى من اسم المريض'],
    ['ar', 'ن', 'الأحرف الأولى من اسم المريض'],
  ] as const)('visibly labels and direction-isolates projected initials in %s: %s', async (language, initials, label) => {
    await act(async () => setLang(language));
    api.emergencyProfile.mockResolvedValue({visible:{initials}, settings:{aiChatbotEnabled:false}});
    await renderPage('/nfc/initials-fixture');
    expect(host.querySelector('.medical-id__initials-label')?.textContent).toBe(label);
    const shown = host.querySelector('.medical-id__initials bdi');
    expect(shown?.textContent).toBe(initials);
    expect(shown?.getAttribute('dir')).toBe('auto');
  });

  it.each([undefined, '', 'Nouran Selim', 'ن.س.م', 'A\u202e.B'])('never guesses or displays unprojected identity: %s', async initials => {
    api.emergencyProfile.mockResolvedValue({visible:{initials, name:'Private fixture name'}, settings:{}});
    await renderPage('/emergency/initials-fixture');
    expect(host.querySelector('.medical-id__initials')).toBeNull();
    expect(host.textContent).not.toContain('Private fixture name');
  });

  it('switches the responder to Arabic without persisting patient data or the public language selection', async () => {
    api.emergencyProfile.mockResolvedValue({
      visible:{initials:'ر.ع', allergies:['Synthetic allergy']},
      settings:{aiChatbotEnabled:false},
      emergencyNumber:'123',
    });
    await renderPage('/emergency/fixture-qr');
    const language = host.querySelector<HTMLButtonElement>('button[lang=ar]')!;
    await act(async () => language.click());
    expect(host.querySelector('.medical-id-page')?.getAttribute('dir')).toBe('rtl');
    expect(host.querySelector('h1')?.textContent).toBe('بطاقة الطوارئ الطبية');
    expect(host.textContent).toContain('ر.ع');
    expect(host.querySelector('a[href="tel:123"]')).not.toBeNull();
    expect(localStorage.getItem('onemed.lang')).toBe('en');
    for (const storage of [localStorage,sessionStorage]) {
      expect(JSON.stringify(storage)).not.toContain('fixture-qr');
      expect(JSON.stringify(storage)).not.toContain('Synthetic allergy');
    }
  });
});
