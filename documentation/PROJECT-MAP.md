# OneMed project map

OneMed is a bilingual (Arabic/English), synthetic-data academic application for sharing medical records with patient consent, reviewing and fulfilling prescriptions, and making a limited emergency profile available by QR or NFC.

## Start here

- `frontend/src/main.tsx` defines the React/React Router entry points. `frontend/src/auth/AuthContext.tsx` owns session state; `frontend/src/api/client.ts` is the browser's REST client. `frontend/src/i18n.ts` handles language and text direction.
- `src/server.js` starts the Express API; `src/app.js` configures request IDs, headers, CORS, rate limits, body parsing, cookies, and auditing. `src/routes/index.js` mounts the route groups under `/api`; route modules dispatch to controllers and services.
- `src/constants/roles.js`, `src/constants/permissions.js`, and `src/middleware/` describe server authorization. A client route guard is navigation, not an authorization boundary. Check server role/permission, patient ownership/consent, and tenant or pharmacy assignment for the operation in question.
- `src/config/env.js` reads backend settings. `src/auth/index.js` selects local or Firebase identity; `src/store/index.js` selects local JSON or Firestore. Use local identity, local persistence and local file storage for synthetic development. Do not point smoke suites at existing cloud data.
- This map covers the repository and its local, synthetic workflows. It does not describe a deployed clinical system.

## Roles and browser routes

A role row describes its portal's purpose, not the exhaustive access rules.

| Role/key | Portal and main paths |
| --- | --- |
| Patient / `patient` | `/app/patient` with `records`, `analytics`, `prescriptions`, `prescriptions/:prescriptionId/pharmacies`, `consents`, `emergency`, `messages`, `notifications`, `settings`. Own data, sharing and emergency preferences. |
| Doctor / `doctor` | `/app/doctor` with `patients`, `patients/:id`, `prescriptions`, `qr`, `messages`, `reports`, `analytics`, `settings`. Clinical access, record review and prescription confirmation; access is server-scoped. |
| Lab staff / `lab_staff` | `/app/lab`, `/app/lab/history`. File intake, review and upload history. |
| Pharmacy / `pharmacy` | `/app/pharmacy`, `/app/pharmacy/messages`, `/app/pharmacy/profile`. Assigned orders, related conversations, location and hours. |
| Hospital admin / `hospital_admin` | `/app/hospital` and `doctors`, `patients`, `departments`, `staff`, `audit`, `settings`. Own hospital administration and protected aggregate analytics. |
| System admin / `admin` | `/app/admin` and `organizations`, `users`, `audit`, `integrations`. Platform operations, redacted audit and measured aggregate analytics. |
| Public visitor (not an authenticated role) | `/`, `/login`, `/register`, `/privacy`, `/terms`; `/emergency/:token` and `/nfc/:token` are limited public responder entries, `/qr/:token` is a consent request, and `/accept-invite`/`/reset-password` accept controlled one-time credentials. `/f/:token` only leads to a neutral retired notice, not a prescription or assignment. |

`/app` redirects a signed-in user to their role home. `/app/notifications` is also available to signed-in users. Role-scoped administrator aliases redirect to current pages after role authorization. A client guard never replaces backend access checks.

## Backend endpoints by area

Paths below are relative to `/api`. `GET /api/health` reports process liveness only. The legacy `GET /` also reports adapter names, not provider health.

| Group | Main endpoints and responsibilities |
| --- | --- |
| `/auth` | Capabilities, register/login/refresh/logout, staff provisioning, one-time invite acceptance/password reset, plus registration/staff OTP and TOTP setup/verification when MFA is enabled. Local-only MFA-off mode disables challenge routes, not session checks. |
| `/users`, `/doctors`, `/patients` | Own profile reads/updates; users list, status and role management; doctor self profile and verification; patient search, scoped history/prescriptions, deletion requests and emergency-override requests. |
| `/consents`, `/connect` | List/grant/revoke consent; `POST /connect/qr`, `GET /connect/:token`, `POST /connect/:token/accept`. Token resolution is not a cross-patient record grant; the patient accepts separately. |
| `/records` | `GET /`, `GET /:id`, `GET /:id/original`, `GET /pending`, `POST /manual`, `POST /ingest`, `PATCH /:id/review`, `POST /:id/archive`, `POST /:id/restore`. |
| `/prescriptions` | `POST /extract`, `POST /`, `POST /:id/confirm`, `POST /manual`, `GET /`, `GET /:id`, `GET /patient/:patientId`. Extraction is only a draft; manual publication and confirmation require a verified clinician and current prescription-specific consent. |
| `/fulfillment`, `/pharmacy` | Signed-in patient directory, own order, initial selection or eligible change, and separate optional preference. Assigned pharmacy order status/cancellation, own profile and nearby lookup. Legacy bearer requests are retired, never used for fulfillment. |
| `/messages`, `/notifications` | Conversations, messages, read/hide state; notification list, read/delete and device token registration. Conversation scope matters beyond route role. |
| `/nfc`, `/emergency` | Patient-only issuance and status, exact opt-in preview, QR regeneration/revoke, and NFC replacement. The rate-limited public responder and first-aid routes do not require sign-in. Doctor identification is separate and requires a verified doctor and current records consent. Both API mounts send no-store and no-referrer. |
| /analytics, /analytics/dashboard, /reports, /ai | Authorized dashboards, scoped summaries and chat, permitted history and reports, and AI issue reporting. |
| `/institutions`, `/hospital-admin`, `/admin`, `/audit` | Registry and organization lifecycle, hospital-only roster/staff/departments and patient placements, protected KPI APIs, one-time operational credentials, authorized redacted audit and integrity verification. The integration screen reports configuration only. |

## Data and trust boundaries

| Area | Collections |
| --- | --- |
| Accounts and access | `users`, `patients`, `doctors`, `institutions`, `authUsers` (local identity), `authSessions`, `consents`, `otpChallenges`, `userMfa`, `accountInvites` and one-time recovery metadata. |
| Clinical records | `records`, `recordDrafts`, `uploads`, `prescriptions`, `medicationCourses`, `deletionRequests` |
| Hospital operations | `hospitalEnrollments`, `hospitalCareRelationships`, `hospitalDepartments`; a roster placement is not treatment consent. |
| Fulfillment and communications | `pharmacies`, `pharmacyAssignments`, `conversations`, `messages`, `notifications`, `deviceTokens`; legacy links are not active authorization. |
| Access capabilities | `connectionTokens` for treatment consent; `wearableAccess` tracks the owner generation and active slots for the independent `nfcTokens` and `emergencyQr` records. |
| Integrity and supporting data | `accessLog`, `emergencyOverrides`, `aiIssues`, `credits`, `creditsLedger`, `guidelineChunks` |

- **Records.** Ingestion validates and normalizes structured and uploaded material, extracts text as needed, stores low-confidence drafts for review, and links accepted records to the patient. Original files go through `file-storage.service.js`; they are not equivalent to the normalized record payload.
- **Consent and emergency.** A short-lived connection QR is separate from emergency QR/NFC access. Public emergency data is projected through patient settings; public pages are not the authenticated timeline. An NFC URL and QR fallback should not be confused with verification on physical tag hardware.
- **Plan 07 wearable operations.** The QR and NFC URLs use separate v3 bearer credentials and a patient-wide revocation generation; only issuance returns the raw URL. Regenerating the QR or revoking retires both previous slots; NFC replacement retires only the old NFC slot. Old tags and QR printouts must be retired. Rewritable tags can be updated and locked tags must be replaced. The patient Studio is in `frontend/src/pages/emergency-studio/`. Both public entry routes use `frontend/src/pages/EmergencyPage.tsx`; the inert preview and responder share `frontend/src/components/EmergencyDetails.tsx`. See [NFC-DEVICE-CHECKLIST.md](NFC-DEVICE-CHECKLIST.md) for the manual checks; no physical tests or deployed edge verification are established by this map.
- **Administration.** The administrative API and guarded portal cover institution lifecycle, one-time credentials, tenant-scoped staff operations, and redacted audit and aggregate metrics. The portals consume these contracts, not separate mock metrics.

- **Patient and clinician dashboards.** Views use authorized, published records, preserve measurement units and reference ranges, mark missing evidence, and provide bounded history exports.
- **Prescribing.** OCR and structured parsing help create a draft. Confirming it is a separate, authenticated clinician action. Fulfillment is scoped to the patient, prescription and selected pharmacy. Treat provider/link behavior described in the PDF as the design, not proof of any authorized external sharing.
- **AI.** `doctor-chat.service.js` and `clinical.service.js` handle scoped decision support/summary; `emergency.service.js` handles local public first-aid triage and optional source references without sending patient data, capability details or raw messages to a provider; see [AI-SCOPE.md](AI-SCOPE.md); `prescription.parser.js` handles structured prescription extraction. Shared LLM and output policies live in `llm.service.js` and `ai-policy.service.js`. No diagnostic authority, no generative confirmation of prescriptions, and no public access to a full chart.

## Integrations

In **System admin → Integration status**, configuration badges describe local server settings, not provider health. The bilingual provider checklist links to the relevant official guides. Provider IAM, credentials, billing, index deployment, SMS regions and project setup remain outside OneMed; no live probes run from the portal.

The only app permission here is **Device notifications**. It starts blocked. An active system admin must confirm each revision-checked change. Enabling permits devices to register using their own authenticated sessions; it never registers a device or grants Firebase access. Push contains only a generic OneMed alert; the sender does not run with local identities, local storage of application data, or emulators. Disabling blocks new registrations and future sends, without disabling the in-app inbox. Re-enabling requires fresh device registration. Each revision has a transactionally committed, pseudonymous audit receipt and a corresponding platform audit event on successful completion. No provider delivery or physical device enrollment is implied.

Only variable names are listed. The default npm run test:live checks configuration without network calls. A Missing or Disabled result does not prove a provider is working. The explicit staging-only probe needs an approved target and matching LIVE_SMOKE_FIREBASE_PROJECT_ID; it does not verify SMS, hosted indexes, writes, or production readiness.

| Service | Purpose and configuration | Credential-free status |
| --- | --- | --- |
| Gemini generation | AI generation and extraction. Backend direct mode uses server-only `GEMINI_API_KEY`, `GEMINI_MODEL` and `LLM_DRIVER`; cloud mode configures the key on Functions. | Missing (`GEMINI_API_KEY`); live not tested. |
| Gemini embeddings | Guideline/query embeddings; same API key, `GEMINI_EMBEDDING_MODEL`. | Missing (`GEMINI_API_KEY`); live not tested. |
| Firebase Admin / Firestore | Cloud document persistence and guideline retrieval where configured. Backend `PERSISTENCE`, `FIREBASE_PROJECT_ID` plus `FIREBASE_SERVICE_ACCOUNT_JSON` or `GOOGLE_APPLICATION_CREDENTIALS`; an explicitly selected emulator uses `FIRESTORE_EMULATOR_HOST`. | Missing (`FIREBASE_PROJECT_ID` and explicit service account); local JSON used in baseline. |
| Firebase Auth | Identity provider when `AUTH_PROVIDER=firebase`; Firebase Admin credentials plus `FIREBASE_API_KEY` as applicable; `FIREBASE_AUTH_EMULATOR_HOST` for explicit emulator tests. | Missing (`FIREBASE_PROJECT_ID` and explicit service account); local identity used in baseline. |
| Firebase Phone Auth | Phone verification controlled by `FIREBASE_PHONE_AUTH`, `FIREBASE_API_KEY` and optional MFA configuration; not needed in default local flow. | Disabled (MFA or phone authentication off); no SMS sent. |
| Firebase Storage | Encrypted original file objects; `STORAGE_DRIVER` selects storage type, `FIREBASE_STORAGE_BUCKET` identifies the bucket using Firebase Admin credentials. `UPLOAD_ENCRYPTION_KEY` is a separate server-side runtime setting. | Missing (`FIREBASE_STORAGE_BUCKET`); local storage used in baseline. |
| Firebase Cloud Functions | Generation, embedding and guideline search endpoints in `functions/index.js`. Backend `FUNCTIONS_BASE_URL`; matching server-only `CLOUD_AI_SHARED_TOKEN` on backend and Functions. Functions separately configure Gemini variables. | Missing (`FUNCTIONS_BASE_URL`); live not tested. |
| Firebase Cloud Messaging | Optional generic alerts via `fcm.service.js`; requires app permission, current device enrollment, project identity and a separately authorized provider sender. | Missing (`FIREBASE_PROJECT_ID` and explicit service account); device delivery not tested. |

**Pharmacy:** [Pharmacy API](PHARMACY-API.md) documents the authenticated directory, patient-owned orders, staff profiles, and assignment-bound chat. Legacy public fulfillment routes are retired.

## Local commands and synthetic demo

- `npm run dev:all` prefers the configured Firebase API on loopback. Missing or invalid development configuration starts the isolated showcase instead and prints the names of settings to fix. `npm run dev:all -- --configured` fails closed without fallback.
- `npm run dev:demo` (or `npm run demo`) runs the new fictional showcase and its separate local API. `npm run dev:password-only` uses a temporary showcase. [See the fictional accounts and local passphrases](DEMO-HUB.md#local-showcase-sign-ins). `npm run test:demo-walkthrough` and the Playwright harness use fresh test fixtures.
- `npm --prefix frontend test`, `npm --prefix frontend run build`, `npm --prefix frontend run test:e2e`, `test:ocr`, `test:ocr:accuracy` and `perf:smoke` are targeted checks. Backup/restore, archive, deletion and admin tooling can change state and are not smoke tests.
- The showcase fixture provides only invented people and data. It does not reuse cloud credentials, send messages, or seed production. No mode mixes fixture results into configured API requests.

## Requirements document versus code

The supplied `OneMed-Document.pdf` describes product goals and design, not deployed behavior. Read alongside the plans, source and evidence:

- Requirements, roles and controls: pp. 29–32, 38, 48–52.
- ERD, data flows, lifecycle and architecture: pp. 33–46. The diagram is relational; this repository uses adapters for Firestore and file-backed JSON.
- Dashboard and AI analysis: pp. 53–60. Public first aid, authenticated clinical assistance and extraction have different trust scopes.
- Reports and stack: pp. 61–68. The report subsection says FastAPI and the audit subsection says PostgreSQL; the code uses Express and its store abstraction.
- UI references: pp. 69–80. Treat the figures as design references, not test results or clinical evidence.
- Requirements conflict on role counts, OCR thresholds, MFA/OTP, the status of clinician AI, and in-app versus external fulfillment communications. Resolve applicability in the appropriate plan rather than copying claims into production docs. Clinical, legal, latency and hardware claims require separate verification.
