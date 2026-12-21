# Plan 03 post-hardening defensive route inventory

Current Plan 03 worktree headers and route definitions, compared against `b135e2e`. The Express area comprises 107 mounted API method/path tuples plus public `GET /` (legacy) and `GET /api/health` (new no-store liveness). Sources: `src/app.js`, `src/routes/index.js`, `src/routes/*.routes.js`, `src/constants/permissions.js`. Inherited automatic HEAD/CORS preflight is not an independent application action. Cloud Functions have a separate deployment/IAM boundary; this local role inventory neither grants nor verifies their access.

## Current patient-directed consent addendum

The Plan 03 inventory below is a historical baseline. Patients can now search eligible recipients by name with authenticated `POST /api/consents/recipients/search`. Send `{ granteeType: "doctor" | "institution", query }` in the body; a trimmed query of 2–80 characters returns up to 20 display-safe matches with recipient ID, kind, name, optional detail, and supported scopes. No search term is placed in a URL.

`POST /api/consents` accepts the selected `granteeType`, `granteeId`, exact `scope` array, nonblank `purpose` (up to 300 characters), and a future ISO `expiresAt` with timezone. The patient is always taken from the authenticated session. The server checks the current recipient and its affiliation again when writing; it does not accept client-supplied identities or display names. `GET /api/consents/mine` lists the patient’s own grants, including revoked/expired entries. `POST /api/consents/:id/revoke` revokes only that grant; separate active grants are unaffected.

- A verified doctor can be granted records and/or prescriptions independently. A prescription-only relationship supports matching the patient by name without revealing chart or contact details.
- A verified active laboratory may receive only records consent. Its staff remain confined to that laboratory’s own lab/imaging workflows.
- A verified active hospital may receive only records consent. Only a currently assigned, verified treating doctor in that hospital can read the patient’s **published** results and matching name. Private demographics, originals, drafts, record changes, prescriptions, direct messaging, emergency access and clinical AI are not authorized by this grant. A roster entry alone, a historical hospital grant, a co-worker or an administrator does not suffice. Assignment, role, account, organization and consent are rechecked; a revocation, expiry or ended assignment removes access.

These rules are covered by local synthetic HTTP tests in `tests/integration/direct-consent.test.js`; hosted Firestore behavior and index deployment are not claimed.

## Intended route families

| Audience | Expected family and narrower scope |
| --- | --- |
| Public | Landing liveness, guarded authentication entry and explicitly public scoped capability routes; challenge/cookie/capability state still applies. |
| Patient | Own account, published chart and prescriptions, own consent, notifications, currently assigned order and emergency controls. |
| Doctor | Verified clinician actions and authorized chart/prescription/report searches; current, scoped patient consent or narrowly justified clinical path. |
| Lab staff | Assigned/affiliated work queue and authorized ingest/review, not general clinical chart, pharmacy order or platform admin privileges. |
| Pharmacy | Own approved affiliation and assigned order inbox/profile/chat; no raw chart or prescription drafting. |
| Hospital admin | Own tenant staff/operational metadata/aggregates; no routine clinical record access. |
| System admin | Identity and institution governance, eligible aggregates and redacted audit; no routine clinical record access. |

The table lists which roles can enter a registered route, not permission to see a particular record. Roles and capabilities do not replace tenant, actor, purpose, lifecycle, consent, visibility and ownership checks. Contract checks should use ordinary expected flows under synthetic accounts. A missing session generally yields 401, denied role 403; controlled hiding/disabled capabilities can intentionally produce 404.

## Guard delta vs baseline

| Route | Before | After | Current route layers |
| --- | --- | --- | --- |
| GET `/api/health` | Absent | Public liveness | No-store, no secret/config/tenant data. |
| GET `/api/auth/capabilities` | Public entry | Public entry | no session middleware at this entry; no-store response |
| GET `/api/patients/me` | All signed-in roles | `patient` | live session + affiliation; fixed role guard |
| POST `/api/patients/:id/deletion` | All signed-in roles | `patient` | live session + affiliation; fixed role guard |
| PATCH `/api/patients/me` | All signed-in roles | `patient` | live session + affiliation; fixed role guard |
| GET `/api/patients/search` | `doctor`, `lab_staff`, `hospital_admin`, `admin` | `doctor`, `lab_staff` | live session + affiliation; `patients:read` |
| POST `/api/patients/:id/emergency-override` | `doctor` | `doctor` | live session + affiliation; fixed role guard; `patients:read`; doctor verification (when role is doctor) |
| GET `/api/patients/:id/records` | `doctor`, `lab_staff`, `hospital_admin`, `admin` | `patient`, `doctor`, `lab_staff` | live session + affiliation; `records:read` |
| GET `/api/patients/:id/prescriptions` | `patient`, `doctor`, `admin` | `patient`, `doctor` | live session + affiliation; `prescriptions:read`; prescriptions access middleware |
| GET `/api/consents` | All signed-in roles | `patient` | live session + affiliation; fixed role guard |
| GET `/api/consents/mine` | All signed-in roles | `patient` | live session + affiliation; fixed role guard |
| POST `/api/consents` | All signed-in roles | `patient` | live session + affiliation; fixed role guard |
| POST `/api/consents/:id/revoke` | All signed-in roles | `patient` | live session + affiliation; fixed role guard |
| GET `/api/consents/grantee` | All signed-in roles | `doctor` | live session + affiliation; fixed role guard; doctor verification (when role is doctor) |
| GET `/api/prescriptions` | `patient`, `doctor`, `admin` | `patient`, `doctor` | live session + affiliation; `prescriptions:read`; doctor verification (when role is doctor) |
| GET `/api/prescriptions/patient/:patientId` | `patient`, `doctor`, `admin` | `patient`, `doctor` | live session + affiliation; `prescriptions:read`; doctor verification (when role is doctor) |
| GET `/api/prescriptions/:id` | `patient`, `doctor`, `admin` | `patient`, `doctor` | live session + affiliation; `prescriptions:read`; doctor verification (when role is doctor) |
| GET `/api/records/pending` | `doctor`, `lab_staff`, `hospital_admin`, `admin` | `doctor`, `lab_staff` | live session + affiliation; `records:write`; doctor verification (when role is doctor) |
| POST `/api/records/manual` | `doctor`, `lab_staff`, `hospital_admin`, `admin` | `doctor`, `lab_staff` | live session + affiliation; `records:write`; doctor verification (when role is doctor); records access middleware; explicit assigned lab processing scope |
| POST `/api/records/ingest` | `doctor`, `lab_staff`, `hospital_admin`, `admin` | `doctor`, `lab_staff` | live session + affiliation; `records:write`; doctor verification (when role is doctor); records access middleware; explicit assigned lab processing scope; OCR rate limiter; single-file upload constraints |
| GET `/api/records` | `patient`, `doctor`, `lab_staff`, `hospital_admin`, `admin` | `patient`, `doctor`, `lab_staff` | live session + affiliation; `records:read` |
| GET `/api/records/:id` | `patient`, `doctor`, `lab_staff`, `hospital_admin`, `admin` | `patient`, `doctor`, `lab_staff` | live session + affiliation; `records:read` |
| GET `/api/records/:id/original` | `patient`, `doctor`, `lab_staff`, `hospital_admin`, `admin` | `patient`, `doctor`, `lab_staff` | live session + affiliation; `records:read` |
| PATCH `/api/records/:id/review` | `doctor`, `lab_staff`, `hospital_admin`, `admin` | `doctor`, `lab_staff` | live session + affiliation; `records:write`; doctor verification (when role is doctor) |
| GET | `/api/records/:id/clarifications` | Patient owner, directly consented doctor, exact source lab | Current record access; no-store; cursor paginated | Returns the published record's append-only clarifications and whether the actor may append, never account IDs. |
| POST | `/api/records/:id/clarifications` | Original verified doctor or active lab author | Exact linked record and active consent; source affiliation and session revalidated in write | Appends text and authorship only. A client request reference makes a retry safe; original result and prescription remain unchanged. |
| POST `/api/records/:id/archive` | `doctor`, `lab_staff`, `hospital_admin`, `admin` | `doctor`, `lab_staff` | live session + affiliation; `records:write` |
| POST `/api/records/:id/restore` | `doctor`, `lab_staff`, `hospital_admin`, `admin` | `doctor`, `lab_staff` | live session + affiliation; `records:write` |
| GET `/api/analytics/clinical/:patientId/summary` | `doctor` | `doctor` | live session + affiliation; fixed role guard; `analytics:read`; records access middleware |
| GET `/api/analytics/patient/:patientId` | `patient`, `doctor`, `hospital_admin`, `admin` | `patient`, `doctor` | live session + affiliation; `analytics:read` |
| GET `/api/reports/:type` | `patient`, `doctor`, `lab_staff`, `hospital_admin`, `admin` | `patient`, `doctor`, `hospital_admin`, `admin` | live session + affiliation; `reports:read` |

## Current route inventory

| Method | Path | Mount/route role eligibility | Route layers | Controller/service expectation or boundary |
| --- | --- | --- | --- | --- |
| GET | `/` | Public entry | Legacy liveness | Compatibility status metadata. |
| GET | `/api/health` | Public entry | No-store | Process liveness only. |
| GET | `/api/auth/capabilities` | Public entry | no session middleware at this entry; no-store response | Public capability discovery, only flags. |
| POST | `/api/auth/register` | Public entry | no session middleware at this entry; auth rate limiter | Patient/doctor self-registration requires independent `nameEn` (Latin spelling) and `nameAr` (Arabic spelling), 2–100 characters each. The API sets the legacy `name` display alias from `nameEn`; it never translates or splits a name. OTP behavior depends on the environment. |
| GET | `/api/staff-registration/organizations` | Public entry | Role-filtered, auth rate limiter | Returns only active matching organization IDs and names; cursor paginated. |
| POST | `/api/staff-registration/requests` | Public entry | Auth rate limiter and input allowlist | Accepts bilingual names, contact email, and matching organization for lab staff, pharmacy users, and hospital administrators. No passwords, accounts, or notification. Returns a private 30-day receipt. |
| POST | `/api/staff-registration/status` | Receipt holder | Auth rate limiter; body-only receipt | Returns status and optional decline reason only; no contact details or invitation link. |
| GET | `/api/admin/staff-registration/requests` | System admin | Live admin session | Filtered, cursor-paginated queue for review. |
| POST | `/api/admin/staff-registration/requests/:id/approve` | System admin | Live admin session and auth rate limiter | Approves and creates an expiring invite atomically. Admin verifies the recipient and delivers the invite manually. |
| POST | `/api/admin/staff-registration/requests/:id/decline` | System admin | Live admin session and auth rate limiter | Records a decline and optional plain-text applicant-visible reason. |
| POST | `/api/auth/register/verify-otp` | Public entry | no session middleware at this entry; challenge feature gate; auth rate limiter | Identity and account-state checks, session expiry/revocation, scoped challenge or refresh state as applicable; public entry does not mean challenge-free. Auth service logs role actions. |
| POST | `/api/auth/register/resend-otp` | Public entry | no session middleware at this entry; challenge feature gate; auth rate limiter | Identity and account-state checks, session expiry/revocation, scoped challenge or refresh state as applicable; public entry does not mean challenge-free. Auth service logs role actions. |
| GET | `/api/auth/pin` | All signed-in roles | Current account only; no-store | Returns only whether the optional sign-in PIN is enabled. |
| POST | `/api/auth/pin` | All signed-in roles | Live owner session, current password, auth and per-account rate limits | Enable, change or disable a 6–12 digit PIN. All earlier sessions and challenges become invalid. |
| POST | `/api/auth/pin/verify` | Public entry | Expiring, single-use account-bound sign-in challenge and per-account limit | The password was already accepted. If the role requires an independent factor, that factor must still succeed before a full session is issued. |
| POST | `/api/auth/login` | Public entry | no session middleware at this entry; auth rate limiter | Public credential exchange; role availability and session checks are downstream. |
| POST | `/api/auth/mfa/verify` | Public entry | no session middleware at this entry; challenge feature gate; auth rate limiter | Identity and account-state checks, session expiry/revocation, scoped challenge or refresh state as applicable; public entry does not mean challenge-free. Auth service logs role actions. |
| GET | `/api/auth/authenticator` | Signed in | Live session | Returns MFA availability and effective enrollment status without any factor secret. |
| POST | `/api/auth/authenticator` | System admin | Live admin session, current password, and current policy revision | Enables optional MFA or disables it. Changing the policy invalidates old MFA proofs. |
| POST | `/api/auth/authenticator/setup` and `/api/auth/authenticator/enable` | Signed in | Live session, auth rate limiter, MFA policy | Password-confirmed enrollment and short-lived authenticator app confirmation. |
| POST | `/api/auth/mfa/setup` | Public entry | no session middleware at this entry; challenge feature gate; auth rate limiter | Identity and account-state checks, session expiry/revocation, scoped challenge or refresh state as applicable; public entry does not mean challenge-free. Auth service logs role actions. |
| POST | `/api/auth/mfa/enable` | Public entry | no session middleware at this entry; challenge feature gate; auth rate limiter | Identity and account-state checks, session expiry/revocation, scoped challenge or refresh state as applicable; public entry does not mean challenge-free. Auth service logs role actions. |
| POST | `/api/auth/refresh` | Public entry | no session middleware at this entry; auth rate limiter | Refresh session cookie plus active session; not role bypass. |
| POST | `/api/auth/logout` | Public entry | no session middleware at this entry | Session/cookie scoped endpoint. |
| POST | `/api/auth/staff` | `admin` | live session + affiliation; `users:manage`; auth rate limiter | Privileged provisioning; scoped lifecycle checks in staff service. |
| POST | `/api/auth/staff/verify-otp` | Public entry | no session middleware at this entry; challenge feature gate; auth rate limiter | Identity and account-state checks, session expiry/revocation, scoped challenge or refresh state as applicable; public entry does not mean challenge-free. Auth service logs role actions. |
| GET | `/api/users/me` | All signed-in roles | live session + affiliation | Account self-service and governance controller; hospital listing requires own active affiliation. Admin lifecycle checks apply to administrative writes. |
| PATCH | `/api/users/me` | All signed-in roles | live session + affiliation | Owners may update the two name spellings together, or their phone independently. Accounts with only `name` keep it unchanged until explicitly edited. |
| GET | `/api/users` | `hospital_admin`, `admin` | live session + affiliation; fixed role guard | Admin platform management and same-tenant hospital staff listing. |
| GET | `/api/users/:id` | `admin` | live session + affiliation; fixed role guard | Account self-service and governance controller; hospital listing requires own active affiliation. Admin lifecycle checks apply to administrative writes. |
| PATCH | `/api/users/:id` | `admin` | live session + affiliation; fixed role guard | Account self-service and governance controller; hospital listing requires own active affiliation. Admin lifecycle checks apply to administrative writes. |
| DELETE | `/api/users/:id` | `admin` | live session + affiliation; fixed role guard | Account self-service and governance controller; hospital listing requires own active affiliation. Admin lifecycle checks apply to administrative writes. |
| PATCH | `/api/users/:id/status` | `admin` | live session + affiliation; fixed role guard | Account self-service and governance controller; hospital listing requires own active affiliation. Admin lifecycle checks apply to administrative writes. |
| PATCH | `/api/users/:id/role` | `admin` | live session + affiliation; fixed role guard | System governance; role-change safeguards apply. |
| GET | `/api/doctors/me` | `doctor` | live session + affiliation; fixed role guard | Self for profile edits; authenticated directory shows verified entries/minimum detail, with owner/admin scope; system-only verification. |
| PUT | `/api/doctors/me` | `doctor` | live session + affiliation; fixed role guard | Self for profile edits; authenticated directory shows verified entries/minimum detail, with owner/admin scope; system-only verification. |
| PATCH | `/api/doctors/me` | `doctor` | live session + affiliation; fixed role guard | Self for profile edits; authenticated directory shows verified entries/minimum detail, with owner/admin scope; system-only verification. |
| GET | `/api/doctors` | All signed-in roles | live session + affiliation | Self for profile edits; authenticated directory shows verified entries/minimum detail, with owner/admin scope; system-only verification. |
| GET | `/api/doctors/:id` | All signed-in roles | live session + affiliation | Self for profile edits; authenticated directory shows verified entries/minimum detail, with owner/admin scope; system-only verification. |
| PATCH | `/api/doctors/:id/verify` | `admin` | live session + affiliation; fixed role guard | Self for profile edits; authenticated directory shows verified entries/minimum detail, with owner/admin scope; system-only verification. |
| GET | `/api/patients/me` | `patient` | live session + affiliation; fixed role guard | Patient role only, always returns own patient profile. |
| POST | `/api/patients/:id/deletion` | `patient` | live session + affiliation; fixed role guard | Patient-only, own erasure request; background completion separately governed and audited. |
| PATCH | `/api/patients/me` | `patient` | live session + affiliation; fixed role guard | Own patient profile with schema validation. |
| GET | `/api/patients/search` | `doctor`, `lab_staff` | live session + affiliation; `patients:read` | Controller checks account/role and consent on patient data. Present access policies and gaps are distinct from target roster-only administration. |
| GET | `/api/patients/:id` | All signed-in roles | live session + affiliation | Ownership, eligible scope and consent in patient controller + middleware; no guard-level role list. |
| POST | `/api/patients/:id/emergency-override` | `doctor` | live session + affiliation; fixed role guard; `patients:read`; doctor verification (when role is doctor) | Explicit emergency action with limited critical fields and audit; not general chart access. |
| GET | `/api/patients/:id/records` | `patient`, `doctor`, `lab_staff` | live session + affiliation; `records:read` | Controller delegates to shared role/consent/tenant-scoped record service. |
| GET | `/api/patients/:id/prescriptions` | `patient`, `doctor` | live session + affiliation; `prescriptions:read`; prescriptions access middleware | Role guard plus scoped access; patient-facing results exclude unpublished drafts. |
| GET | `/api/consents` | `patient` | live session + affiliation; fixed role guard | Patient-owned consent, with scoped purposes and ownership checks on revocation. |
| GET | `/api/consents/mine` | `patient` | live session + affiliation; fixed role guard | Patient-owned consent, with scoped purposes and ownership checks on revocation. |
| POST | `/api/consents` | `patient` | live session + affiliation; fixed role guard | Patient-owned consent, with scoped purposes and ownership checks on revocation. |
| POST | `/api/consents/:id/revoke` | `patient` | live session + affiliation; fixed role guard | Patient-owned consent, with scoped purposes and ownership checks on revocation. |
| GET | `/api/consents/grantee` | `doctor` | live session + affiliation; fixed role guard; doctor verification (when role is doctor) | Verified clinician's own grants. |
| GET | `/api/institutions` | `patient`, `doctor`, `lab_staff`, `pharmacy`, `hospital_admin`, `admin` | live session + affiliation; `institutions:read` | Institution directory and active-state controls; affiliation is loaded on authenticated calls. Governance flags/manager delegation are later-plan policy. |
| GET | `/api/institutions/:id` | `patient`, `doctor`, `lab_staff`, `pharmacy`, `hospital_admin`, `admin` | live session + affiliation; `institutions:read` | Institution directory and active-state controls; affiliation is loaded on authenticated calls. Governance flags/manager delegation are later-plan policy. |
| POST | `/api/institutions` | `hospital_admin`, `admin` | live session + affiliation; `institutions:manage` | Institution directory and active-state controls; affiliation is loaded on authenticated calls. Governance flags/manager delegation are later-plan policy. |
| PATCH | `/api/institutions/:id/verify` | `admin` | live session + affiliation; `users:manage` | Institution directory and active-state controls; affiliation is loaded on authenticated calls. Governance flags/manager delegation are later-plan policy. |
| PATCH | `/api/institutions/:id/active` | `admin` | live session + affiliation; fixed role guard | Institution directory and active-state controls; affiliation is loaded on authenticated calls. Governance flags/manager delegation are later-plan policy. |
| POST | `/api/prescriptions/extract` | `doctor` | live session + affiliation; fixed role guard; doctor verification (when role is doctor); OCR rate limiter; single-file upload constraints | Controller/service layer applies author, patient, consent, and lifecycle rules. New pharmacy assignment, OCR changes and clinical policy are not verified here. |
| POST | `/api/prescriptions` | `doctor` | live session + affiliation; fixed role guard; doctor verification (when role is doctor) | Controller/service layer applies author, patient, consent, and lifecycle rules. New pharmacy assignment, OCR changes and clinical policy are not verified here. |
| POST | `/api/prescriptions/:id/confirm` | `doctor` | live session + affiliation; fixed role guard; doctor verification (when role is doctor) | Verified author, active scoped consent, and validated item dosage/confirmation. |
| GET | `/api/prescriptions` | `patient`, `doctor` | live session + affiliation; `prescriptions:read`; doctor verification (when role is doctor) | Published-only for patient; doctors require verified account, plus service scope and authorship/consent. |
| GET | `/api/prescriptions/patient/:patientId` | `patient`, `doctor` | live session + affiliation; `prescriptions:read`; doctor verification (when role is doctor) | Verified clinician with consent where applicable; patient reads authorized published prescriptions. |
| GET | `/api/prescriptions/:id` | `patient`, `doctor` | live session + affiliation; `prescriptions:read`; doctor verification (when role is doctor) | Verified clinician when applicable; own published view for patient, with service-layer author/consent boundaries. |
| GET | `/api/records/pending` | `doctor`, `lab_staff` | live session + affiliation; `records:write`; doctor verification (when role is doctor) | Ingestion/clinical read services apply patient/organization and lifecycle scope; originals require the same authorized record access. |
| POST | `/api/records/manual` | `doctor`, `lab_staff` | live session + affiliation; `records:write`; doctor verification (when role is doctor); records access middleware; explicit assigned lab processing scope | Scoped clinical or assigned lab processing write; verified clinician check applies where required. |
| POST | `/api/records/ingest` | `doctor`, `lab_staff` | live session + affiliation; `records:write`; doctor verification (when role is doctor); records access middleware; explicit assigned lab processing scope; OCR rate limiter; single-file upload constraints | Scoped clinical or assigned lab processing and bounded upload; deeper OCR behavior is Plan 04. |
| GET | `/api/records` | `patient`, `doctor`, `lab_staff` | live session + affiliation; `records:read` | Ingestion/clinical read services apply patient/organization and lifecycle scope; originals require the same authorized record access. |
| GET | `/api/records/:id` | `patient`, `doctor`, `lab_staff` | live session + affiliation; `records:read` | Ingestion/clinical read services apply patient/organization and lifecycle scope; originals require the same authorized record access. |
| GET | `/api/records/:id/original` | `patient`, `doctor`, `lab_staff` | live session + affiliation; `records:read` | Authorized record lookup plus original storage and audit. |
| PATCH | `/api/records/:id/review` | `doctor`, `lab_staff` | live session + affiliation; `records:write`; doctor verification (when role is doctor) | Ingestion/clinical read services apply patient/organization and lifecycle scope; originals require the same authorized record access. |
| POST | `/api/records/:id/archive` | `doctor`, `lab_staff` | live session + affiliation; `records:write` | Ingestion/clinical read services apply patient/organization and lifecycle scope; originals require the same authorized record access. |
| POST | `/api/records/:id/restore` | `doctor`, `lab_staff` | live session + affiliation; `records:write` | Ingestion/clinical read services apply patient/organization and lifecycle scope; originals require the same authorized record access. |
| POST | `/api/connect/qr` | `doctor` | live session + affiliation; fixed role guard | Create as doctor; bearer-link status/resolve is limited; accepting requires the patient session and controller consent workflow. |
| GET | `/api/connect/:token` | Public entry | no session middleware at this entry | Create as doctor; bearer-link status/resolve is limited; accepting requires the patient session and controller consent workflow. |
| POST | `/api/connect/:token/accept` | `patient` | live session + affiliation; fixed role guard | Patient acceptance uses scoped connection and consent lifecycle. |
| POST | `/api/nfc/identify` | `doctor` | live session + affiliation; fixed role guard; doctor verification (when role is doctor); no-store response | Capability lifecycle, scope and response minimization in NFC controller/service. Plan 07 owns full behavior validation. |
| POST | `/api/nfc` | All signed-in roles | live session + affiliation; no-store response | Capability lifecycle, scope and response minimization in NFC controller/service. Plan 07 owns full behavior validation. |
| GET | `/api/nfc/mine` | All signed-in roles | live session + affiliation; no-store response | Only current session identity. |
| GET | `/api/nfc/:token` | Public entry | no session middleware at this entry; capability rate limiter; no-store response | Capability lifecycle, scope and response minimization in NFC controller/service. Plan 07 owns full behavior validation. |
| POST | `/api/emergency/qr` | `patient` | live session + affiliation; fixed role guard; no-store response | Patient own configuration versus public capability read/chat; no-store, scoped token and privacy-filtered fields. Plan 07 and 04 own deeper behavior. |
| PATCH | `/api/emergency/privacy` | `patient` | live session + affiliation; fixed role guard; no-store response | Patient own configuration versus public capability read/chat; no-store, scoped token and privacy-filtered fields. Plan 07 and 04 own deeper behavior. |
| GET | `/api/emergency/mine` | `patient` | live session + affiliation; fixed role guard; no-store response | Patient own configuration versus public capability read/chat; no-store, scoped token and privacy-filtered fields. Plan 07 and 04 own deeper behavior. |
| PUT | `/api/emergency/mine` | `patient` | live session + affiliation; fixed role guard; no-store response | Patient own configuration versus public capability read/chat; no-store, scoped token and privacy-filtered fields. Plan 07 and 04 own deeper behavior. |
| DELETE | `/api/emergency/mine` | `patient` | live session + affiliation; fixed role guard; no-store response | Patient own configuration versus public capability read/chat; no-store, scoped token and privacy-filtered fields. Plan 07 and 04 own deeper behavior. |
| GET | `/api/emergency/:token` | Public entry | no session middleware at this entry; capability rate limiter; no-store response | Active scoped public capability; configured emergency field projection. Further default/opt-in review belongs to Plan 07. |
| POST | `/api/emergency/:token/chat` | Public entry | no session middleware at this entry; capability rate limiter; no-store response | Capability + separate AI input and safety policy. |
| GET | `/api/fulfillment/:token` | Public entry | no session middleware at this entry; capability rate limiter | Public capability view versus patient-owned assignment and default preference; pharmacy fulfillment changes are Plan 05. |
| POST | `/api/fulfillment/:token/select` | `patient` | live session + affiliation; fixed role guard | Authenticated patient must own the confirmed prescription and choose an eligible pharmacy. |
| GET | `/api/fulfillment/preferred/current` | `patient` | live session + affiliation; fixed role guard | Public capability view versus patient-owned assignment and default preference; pharmacy fulfillment changes are Plan 05. |
| PATCH | `/api/fulfillment/preferred/current` | `patient` | live session + affiliation; fixed role guard | Public capability view versus patient-owned assignment and default preference; pharmacy fulfillment changes are Plan 05. |
| GET | `/api/pharmacy/orders` | `pharmacy`, `admin` | live session + affiliation; `pharmacy:orders` | Pharmacy identity and assigned-order controller/service checks are separate from the permission guard; no inferred default organization is an allowed scope. |
| PATCH | `/api/pharmacy/orders/:id/status` | `pharmacy`, `admin` | live session + affiliation; `pharmacy:orders` | Pharmacy identity and assigned-order controller/service checks are separate from the permission guard; no inferred default organization is an allowed scope. |
| POST | `/api/pharmacy/orders/:id/cancel` | `pharmacy`, `admin` | live session + affiliation; `pharmacy:orders` | Pharmacy identity and assigned-order controller/service checks are separate from the permission guard; no inferred default organization is an allowed scope. |
| GET | `/api/pharmacy/profile` | `pharmacy`, `admin` | live session + affiliation; `pharmacy:orders` | Pharmacy identity and assigned-order controller/service checks are separate from the permission guard; no inferred default organization is an allowed scope. |
| PATCH | `/api/pharmacy/profile` | `pharmacy`, `admin` | live session + affiliation; `pharmacy:orders` | Pharmacy identity and assigned-order controller/service checks are separate from the permission guard; no inferred default organization is an allowed scope. |
| GET | `/api/pharmacy/nearby` | `pharmacy`, `admin` | live session + affiliation; `pharmacy:orders` | Pharmacy identity and assigned-order controller/service checks are separate from the permission guard; no inferred default organization is an allowed scope. |
| GET | `/api/messages/conversations` | `patient`, `doctor`, `pharmacy` | live session + affiliation; fixed role guard | Current participants only, roles doctor/patient/pharmacy, scoped care-consent or currently assigned pharmacy order. Own read/hide metadata. |
| POST | `/api/messages/conversations` | `patient`, `doctor`, `pharmacy` | live session + affiliation; fixed role guard | Current participants only, roles doctor/patient/pharmacy, scoped care-consent or currently assigned pharmacy order. Own read/hide metadata. |
| GET | `/api/messages/conversations/:id/messages` | `patient`, `doctor`, `pharmacy` | live session + affiliation; fixed role guard | Current participants only, roles doctor/patient/pharmacy, scoped care-consent or currently assigned pharmacy order. Own read/hide metadata. |
| POST | `/api/messages/conversations/:id/messages` | `patient`, `doctor`, `pharmacy` | live session + affiliation; fixed role guard | Current participants only, roles doctor/patient/pharmacy, scoped care-consent or currently assigned pharmacy order. Own read/hide metadata. |
| PATCH | `/api/messages/conversations/:id/read` | `patient`, `doctor`, `pharmacy` | live session + affiliation; fixed role guard | Current participants only, roles doctor/patient/pharmacy, scoped care-consent or currently assigned pharmacy order. Own read/hide metadata. |
| PATCH | `/api/messages/conversations/:id/hide` | `patient`, `doctor`, `pharmacy` | live session + affiliation; fixed role guard | Current participants only, roles doctor/patient/pharmacy, scoped care-consent or currently assigned pharmacy order. Own read/hide metadata. |
| POST | `/api/notifications/device-token` | All signed-in roles | live session + affiliation; app push permission | Registers the actor's device for the current permission revision; returns only a registration acknowledgement. |
| GET | `/api/notifications` | All signed-in roles | live session + affiliation | Authenticated actor's own preferences/device token, messages and read status; controller scope per notification. |
| POST | `/api/notifications/read-all` | All signed-in roles | live session + affiliation | Authenticated actor's own preferences/device token, messages and read status; controller scope per notification. |
| POST | `/api/notifications/:id/read` | All signed-in roles | live session + affiliation | Authenticated actor's own preferences/device token, messages and read status; controller scope per notification. |
| DELETE | `/api/notifications/:id` | All signed-in roles | live session + affiliation | Authenticated actor's own preferences/device token, messages and read status; controller scope per notification. |
| POST | `/api/analytics/clinical/:patientId/chat` | `doctor` | live session + affiliation; fixed role guard; `analytics:read`; records access middleware; capability rate limiter | Audit policy separates clinical and tenant aggregate. Patient charts check self/current consent; hospital population is tenant-filtered with a small-group threshold. |
| GET | `/api/analytics/clinical/:patientId/summary` | `doctor` | live session + affiliation; fixed role guard; `analytics:read`; records access middleware | Clinical summary service owns consent enforcement for the authenticated doctor. |
| GET | `/api/analytics/patient/:patientId` | `patient`, `doctor` | live session + affiliation; `analytics:read` | Service additionally narrows patient-level analytics to patient and doctor. |
| GET | `/api/analytics/population` | `hospital_admin`, `admin` | live session + affiliation; `analytics:population` | Aggregate service narrows to hospital/admin, uses active affiliation and distinct-patient threshold. |
| GET | `/api/analytics/credits` | `doctor`, `lab_staff`, `hospital_admin`, `admin` | live session + affiliation; `credits:read` | Audit policy separates clinical and tenant aggregate. Patient charts check self/current consent; hospital population is tenant-filtered with a small-group threshold. |
| GET | `/api/analytics/credits/ledger` | `doctor`, `lab_staff`, `hospital_admin`, `admin` | live session + affiliation; `credits:read` | Audit policy separates clinical and tenant aggregate. Patient charts check self/current consent; hospital population is tenant-filtered with a small-group threshold. |
| GET | `/api/reports/:type` | `patient`, `doctor`, `hospital_admin`, `admin` | live session + affiliation; `reports:read` | Dynamic subtype adds narrower role and data-scope checks. See report.service.js. |
| GET | `/api/admin/integration-health` | `admin` | live session + affiliation; fixed role guard | Local configuration evidence only. No credentials, addresses, live checks or clinical data. |
| GET | `/api/admin/integration-permissions/device-push` | `admin` | live session + affiliation; fixed role guard | Returns only `allowed` and `revision`; default blocked. |
| PATCH | `/api/admin/integration-permissions/device-push` | `admin` | live session; active admin rechecked in transaction | Accepts only boolean `allowed` and integer `expectedRevision`. Stale edits return 409. Does not grant provider IAM, expose clinical data or enroll a device. |
| GET | `/api/admin/pharmacies` | `admin` | live session + affiliation; fixed role guard | System governance only; admin pharmacy endpoints remain Plan 08/05 scope. |
| PATCH | `/api/admin/pharmacies/:id/approve` | `admin` | live session + affiliation; fixed role guard | System governance only; admin pharmacy endpoints remain Plan 08/05 scope. |
| PATCH | `/api/admin/pharmacies/:id/status` | `admin` | live session + affiliation; fixed role guard | System governance only; admin pharmacy endpoints remain Plan 08/05 scope. |
| POST | `/api/ai/report-issue` | Public entry | no session middleware at this entry; capability rate limiter | Public report-issue intake is rate-limited. No AI inference tested by this audit. |
| GET | `/api/audit` | `admin` | live session + affiliation; `audit:read` | System admin-only audit reads/verification; full deployment logging outside this inventory. |
| GET | `/api/audit/verify` | `admin` | live session + affiliation; `audit:read` | System admin-only audit reads/verification; full deployment logging outside this inventory. |

This audit did not exercise public tokens, AI inference, OCR, cloud IAM, or production data. Assignment-specific pharmacy, AI/OCR, emergency/NFC and institutional features remain for their owning plans. This inventory is static, not an exhaustive executed endpoint-by-role matrix.

### Operational corrections

- Hospital administrators with Manage staff may restore an existing administrator previously offboarded by the **same** hospital: `POST /api/hospital-admin/staff/:id/reactivate` (empty object). The server checks current affiliation, available seats including outstanding invitations, and completion of session revocation. A new sign-in is required. This cannot clear a central hold or override a suspended institution.
- In an own-pharmacy or platform-admin pharmacy profile PATCH, send `location: null` to withdraw an obsolete map pin; omission leaves it unchanged. A partial coordinate pair is rejected. A blank business phone removes it, including an existing legacy phone alias. Patients then see no distance for that pharmacy, rather than an invented zero.
- The hospital and platform registry profile editors share the same English and Arabic facility names; changing one language does not overwrite the other.

The platform-admin Organizations screen separates the directory and pending review. Both views can search by bilingual facility name, city, or address. Search uses the authenticated, no-store `POST /api/admin/organizations/search` endpoint with `{ type, status?, q, limit?, startAfter? }`. It filters before cursor pagination and does not put terms in URLs or the registry audit event. The existing GET directory, permission, and lifecycle boundaries are unchanged. This is a registry scan; a substantially larger registry should use a dedicated indexed search rather than increasing the page size.

Reproduce the local browser smoke with `node scripts/smoke-organization-management.mjs` from the repository root. It requires installed frontend dependencies and Playwright Chromium, uses temporary synthetic identities and loopback ports 4321/4322, and never loads the project’s credentials.
