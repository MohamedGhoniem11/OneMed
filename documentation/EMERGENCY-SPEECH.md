# Emergency responder: native read-aloud

**Quick answers and finished Ask AI replies use the phone or computer’s speech synthesizer.** Tap **Listen to answer** / **استمع إلى الإجابة**, then **Stop audio** / **إيقاف الصوت**. There is no Gemini TTS call, key, MP3 pack, server audio streaming, quota or recording retry. Nothing autoplays. The patient’s name/header, contact details and the responder’s typed prompt are not speech inputs.

## What happens on a phone

- For Arabic, select a local Egyptian Arabic voice (`ar-EG` or Egyptian Arabic `arz`) if the OS exposes one; otherwise use another local Arabic voice. English uses an installed local English voice. The **answer’s** language selects the voice; the interface language determines the button caption.
- The first utterance starts in the tap when a safe voice is already available. Later chunks preserve sentence order and keep Stop responsive. Switching question/mode/language, closing the dialog, losing access or hiding/leaving the page stops speech. Available text and the phone link never depend on speech.
- Some mobile voice lists arrive late or in stages. The page checks on tap and listens briefly for updates. For a **fixed public menu or an exact, bundled general first-aid text only**, an initially empty voice list can use the platform’s normal language default. OneMed does not choose an explicitly remote voice. **Dynamic answers and patient facts always require an explicitly local voice** (the Web Speech API’s [`localService` flag](https://webaudio.github.io/web-speech-api/#dom-speechsynthesisvoice-localservice)); an unverified default never receives them.
- No app or browser extension is required. Arabic pronunciation and voice availability depend on the device’s installed speech engine and voices. If the browser cannot supply a safe voice, it shows the text and a short setup hint. Do not delay emergency help to change settings.
- **iPhone:** Settings → Accessibility → Read & Speak (on older versions, Spoken Content) → Voices. Choose Arabic and a preferred dialect. [Apple: spoken-content voices](https://support.apple.com/guide/iphone/hear-whats-on-the-screen-or-typed-iph96b214f0/ios).
- **Android:** Search Settings for *text-to-speech output*. Check the preferred engine, language and installed voice data. Menu labels vary by manufacturer. [Google: text-to-speech settings and voice data](https://support.google.com/accessibility/android/answer/6006983).
- **Offline:** In an already open page, seven general quick answers are still available in each language, and an installed local voice can read them. No private facts, emergency URLs or chats are cached, and opening a fresh patient link offline does not authorize access. The updated service worker removes old application caches, including former recordings.

## Verification and reproducibility

1. `node scripts/build-emergency-quick-text.mjs` checks all 14 general text/source snapshots against the server presets with no network or key. After changing the source preset, use `--write` and review the text diff. There is no audio build.
2. From the repository root: `node --test frontend/scripts/offline-shell.test.mjs`, then `npx --no-install vitest run tests/unit/emergency-quick-text.test.js`.
3. From `frontend`: `npm test -- src/components/EmergencyNativeControls.test.tsx src/components/emergency-native-speech.test.ts src/pages/EmergencyPage.test.tsx`, then `npx --no-install playwright test --config=playwright.native-speech.config.ts`. This builds an isolated production UI, uses fictional API fixtures, and exercises the **actual emergency page**, on port 4196. It does not connect to Firebase or a TTS API.
4. The browser suite distinguishes injected voice-driver behavior from an unmodified OS speech-engine probe. **Six controls journeys** (Arabic + English on desktop Chromium, Pixel/Chrome emulation, iPhone/WebKit emulation) check tap, stop, language selection, late local voices for a shared fact, text/privacy after going offline, and no speech media or provider requests. **Six separate engine probes** report actual voice availability and start/error.

### What this Windows host verified

| Browser environment | Unmodified English audio | Unmodified Arabic audio |
|---|---|---|
| Desktop Chromium | Native start event and Stop verified; three local English voices enumerated | No local Arabic voice installed; text/call fallback |
| Pixel Chrome emulation | Native start and Stop verified, using the same Windows speech engine | No local Arabic voice installed; text/call fallback |
| iPhone WebKit emulation | This Windows port exposes no speech synthesis engine; text/call fallback | Same platform limitation |

The programmable voice-driver tests exercised Egyptian Arabic routing, but they are **not** a listening test. No physical handset or native Arabic listener was available. For a release check, use a fictional card on a physical Arabic-enabled Android/Chrome and iPhone/Safari. Tap the Arabic menu, one general answer and a synthetic patient-specific answer, stop mid-sentence, then repeat a general answer in airplane mode. Verify pronunciation, negations and the spoken emergency digits **واحد، اتنين، تلاتة**; confirm nothing speaks after leaving the page. Do not use real personal information during this test.
