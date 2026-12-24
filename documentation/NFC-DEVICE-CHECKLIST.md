# Plan 07: physical NFC and emergency-link checklist

**Status: Not run on physical hardware.** A browser emulator or Web NFC mock cannot establish that a phone detects, writes, reads, or locks a tag. Do this pass with synthetic data only, on an authorized non-production OneMed HTTPS instance. Do not use this checklist as proof of emergency-service readiness.

## Before starting

- Use an NFC-enabled Android phone, with recent Chrome, and a compatible iPhone (Apple documents background NFC tag reading for iPhone XS and later). Record actual phone models, OS versions and browsers. A usable iPhone tap opens a URL using the operating system; it does not require an iPhone Web NFC writer or a OneMed app.
- Have two disposable, clearly labelled compatible NDEF tags: **R** (rewritable) and **L** (for optional permanent lock). Start with unused tags and keep other tags away during writes or the lock. Use only tags you can dispose of or keep as test material.
- Confirm the synthetic HTTPS site opens from both phones on an ordinary network, with a trusted certificate and no browser exception, and that it does not forward the full capability URL to analytics or logs. Do not expose the local development server or use the production environment to run this checklist.
- On Android, turn NFC on and keep Chrome foregrounded with the screen unlocked. Open the site as a top-level tab, not in an iframe or embedded preview. Choose each action from the screen and grant the browser's NFC permission if prompted. API presence does not prove the phone or tag supports the operation.
- In `/app/patient/emergency`, use a synthetic patient and approved synthetic values. Choose one displayed check field and keep at least one populated field turned off. Open the preview and note which sections should be shown. Test the emergency dial button's displayed number and accessibility without placing a call.

### Name sharing on an existing link

- In **Emergency Studio → Field privacy → Name on your emergency ID**, choose **Do not show my name**, **Initials only**, or **Full name (English and Arabic)**. Existing initials-only choices remain initials-only until the patient explicitly changes them.
- When the patient chooses full name, both saved account spellings appear on the card; the responder’s language comes first. If a spelling is missing, add it in **Patient Settings**. OneMed does not translate or guess a name. The name is for the ID header, not the assistant.
- The choice applies to **all currently valid emergency QR and NFC links**. No new tag or code is needed. Turn it off and reload the same link to confirm that the name is gone. Revoking a link blocks future reads, not information someone already saw.

## 1. Write, read and open

| Check | Action and expected result | Result |
| --- | --- | --- |
| H01: Android write | In Emergency Studio choose **Create emergency link** and confirm. Save the synthetic QR and link now, then choose **Prepare NFC link** and confirm. Tap **Write to a blank tag**, then hold **R** near the Android phone until the app reports success. Accept only a completed operation, not a permission prompt. Retry with a known-compatible blank tag if unsupported. | Not run |
| H02: Android read and open | Leave the writer, preferably switching to a signed-out browser context. Tap **R** without starting a web scan. Follow the system prompt or chooser if present. The exact synthetic HTTPS link opens the read-only responder page without sign-in. A permitted field appears, the synthetic value for the hidden populated field does not, and the visible result matches Preview. | Not run |
| H03: Plain URL record | If an approved local tag inspector is available, read **R** after the write and confirm the tag has exactly one NDEF URL/URI record. Compare to the issued link locally, without copying the token into notes or pasting it into an online decoder. No chart fields, patient ID, or extra records should be present. If the inspector is unavailable, record payload inspection separately as Not run; a successful tap does not prove exact record structure. | Not run |
| H04: iPhone tap | On a compatible iPhone in use with its screen on, turn off Airplane Mode and close the Camera and Wallet while attempting NFC. Tap **R**, follow the NFC notification and unlock if prompted. The same synthetic read-only page opens without OneMed installation/sign-in. Do not confuse the iPhone's OS reader with web writing support. | Not run |
| H05: Access history | In the synthetic patient's Studio, choose **Refresh access history** and check that successful responder openings appear under **Last 20 accesses**. Expect event time and coarse access classification only, not personal identifiers, raw URLs, token text or device serials. Some browsers multiplex refreshes; do not use exact physical tap counts as the pass criterion. | Not run |
| H06: Existing tag overwrite | On an already-written disposable tag, tap **Replace an existing tag**, then cancel the confirmation and confirm the stored URL is unchanged with the approved local inspector, or by tapping if the old URL is still active. If intentionally updating this test tag, confirm **Replace tag contents** and verify that a tap opens the newly intended URL. Never overwrite a tag in service. | Not run |

For a separate **Chrome Web NFC read** check, use only a trusted, approved synthetic HTTPS verifier that has a user-initiated Scan action, then read the written tag and stop the scan. Do not use an internet-origin NFC playground with this bearer link. If a controlled verifier is unavailable, mark Chrome API reading separately as Not run; an Android OS tap does not prove Web NFC scanning.

If a tap doesn't open: check NFC capability, NFC settings, whether the phone is unlocked, antenna position, the tag's compatibility and whether a metal surface or protective case interferes. Follow the system's link notification instead of waiting for an automatic browser launch. Record unsupported hardware as unsupported, not as a passing OneMed test.

## 2. Fallback and privacy

| Check | Action and expected result | Result |
| --- | --- | --- |
| H07: No writer / denied permission | Open Studio on the iPhone, a browser without NFC writing, or an Android test browser where you decline the permission. Read the explanation; an unavailable/denied writer must not disable QR or link actions. A failed write/lock must not be shown as successful. | Not run |
| H08: Copy and download | Copy the active synthetic URL and open it in a signed-out context. Download the QR and scan the actual displayed or printed synthetic QR with both phone cameras. All QR outputs lead to the intended authorized read-only page. The QR and NFC use separate URLs; they should show the same allowed projection, not have identical URLs. Reload the signed-in owner's Studio. A newly issued QR should still be copyable; a legacy QR stored without a recoverable copy should show active status and support revocation, but must be regenerated to copy or download it. **Revoke QR only** must leave the NFC link usable; **Regenerate link** still invalidates both previous links. Verify the download locally; don't upload the QR to a decoder. | Not run |
| H09: Privacy change and failure | Change a sharing choice in Studio, wait for **Privacy saved**, verify **Responder preview**, and reopen the same active link. The now-hidden field disappears and no additional chart details appear. Then temporarily disconnect a test phone: private detail must not be supplied as a fresh offline response. Reconnect before testing token actions. | Not run |

## 3. Permanent lock: optional and irreversible

**Only run this section after explicit approval by the owner of disposable tag L. Never lock a tag in service. Use the current link and verify it opens before locking. Locking prevents future writes; it does not keep the URL private and does not make the link permanent.**

1. With **L** isolated from all other tags, write a fresh synthetic active URL. Verify it on the second compatible phone so the Android writer tab stays open on the same issuance view. Leave **R** unlocked as a control.
2. If the compatible Android Chrome writer supports locking, return to the Android writer only after the independent tap succeeds. Select **I tapped this tag and verified the page opens**, then **Make tag permanently read-only**. First cancel once before holding a phone near **L** and verify ordinary rewriting of **L** is still possible. Rewrite the intended current link and recheck its tap before attempting the lock.
3. After checking the page again on the second phone, select the verification checkbox, choose the lock action, read the warning and explicitly confirm **Lock tag permanently**. Only then present **L**. Wait for an explicit success message. If the API is unavailable, the tag is incompatible, or it reports an error, stop and record what happened; do not assume it locked.
4. Confirm **L** still opens its test link. If an approved local NFC writer is available, verify a normal write of a different benign synthetic URL is rejected by **L**, while the same write to **R** works. If unavailable, record the independent overwrite assertion as Not run rather than issuing another NFC link just to try it. Do not try to unlock a read-only tag.

**H10: lock, repeat tap, and write rejection — Not run.**

## 4. Revoke, regenerate and replace

1. Keep separate labelled references to the current test QR image, current copied link, and written tags. Do not put the URLs in your report. The emergency QR and NFC tag occupy separate slots. **Revoke link** and **Regenerate link** retire both slots; **Replace NFC link** retires only the current NFC slot. Check each affected artifact.
2. In Studio choose **Revoke link**, review the affected links, and confirm. Immediately reopen the old QR and tap the written tags from a signed-out browser. Refresh any previously opened responder tab as well. Retired artifacts should now show **Emergency link unavailable**, with no emergency details. They can still physically carry a URL; they should not retrieve data.
3. Create a replacement QR link. Check that it works while every retired URL still fails. Prepare a new NFC link and use **Replace an existing tag** to rewrite **R** with that NFC URL. Open it without signing in and verify it matches Preview. If **L** was locked, label it retired and replace it with a new tag. A permanently locked tag cannot receive the replacement URL.
4. Separately test **Regenerate link** while a test link is active. Confirm the scope shown by Studio, then repeat the old/new checks immediately without changing the device clock. If an isolated approved fixture is able to issue a short-lived test link, also scan it after the displayed expiry; otherwise record physical expiry as Not run.
5. After testing QR regeneration, separately prepare a working NFC link with an active QR and use **Replace NFC link**. Check that the old NFC URL fails immediately but the existing QR still works. Write the new NFC URL and check that it works.
6. At wrap-up, revoke remaining synthetic links and remove any QR downloads or clipboard entries you created. Treat a QR image and an NFC URL as public bearer artifacts: once someone has copied or seen the visible information, server revocation cannot erase those copies.

| Check | Result |
| --- | --- |
| H11: revoke old QR, copied URL and written NFC artifacts; no detail after reopening/refresh | Not run |
| H12: regenerate, reject affected old links, open replacement; rewrite unlocked and replace locked tag | Not run |
| H13: expire a test link and reopen from a physical QR or tag | Not run |
| H14: NFC-only replacement invalidates its prior URL but preserves the active QR | Not run |

## Record and handoff

Record date, test revision, environment label (no URL capability), browser/OS version, device model, tag type if known, case ID and **Pass / Fail / Unsupported / Not run**. Log a brief symptom without URLs, patient details, screenshots of active QR codes, NFC serial numbers, or network request bodies. During this implementation no physical handset, NFC radio, tag write/read, irreversible lock, phone camera decode, or real emergency call was exercised.

- Android browser scan/write/lock and permission details: [Chrome for Developers: Interact with NFC devices on Chrome for Android](https://developer.chrome.com/docs/capabilities/nfc).
- Android operating-system URL handoff and prompts: [Android Developers: NFC basics](https://developer.android.com/develop/connectivity/nfc/nfc).
- iPhone operating-system URL scanning, notification and supported phones: [Apple Developer: Adding Support for Background Tag Reading](https://developer.apple.com/documentation/corenfc/adding-support-for-background-tag-reading).
