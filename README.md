# OneMed

<img src="frontend/public/onemed-logo.svg" alt="OneMed" width="460">

OneMed is an Arabic and English portal for sharing medical records across institutions. Patients control who can see their records, choose a pharmacy for a confirmed prescription, and share a limited Emergency Medical ID over a revocable QR or NFC link.

**Use fictional records when developing or evaluating OneMed.** A running app, a passing test suite, or an AI response is not proof of clinical safety, regulatory compliance, or readiness for real patient data.

## Run OneMed locally

Use Node.js 22. From the repository root:

```sh
npm ci
npm --prefix frontend ci
npm run dev:demo
```

Open the address printed by the launcher (normally `http://127.0.0.1:5174` for the showcase). No API keys are needed. Use the [local showcase sign-ins](documentation/DEMO-HUB.md#local-showcase-sign-ins) to try the six roles. The showcase runs a real local API with isolated fictional data; it does not use your Firebase or Gemini credentials. Add `-- --temporary` for fresh disposable data.

### Connect the main build

Copy [`.env.example`](.env.example) to **`.env` in the repository root**, not under `frontend/`. Keep `.env`, service-account files, and credentials out of Git and out of every `VITE_` variable. Vite settings are public.

| What to configure | Where to get it |
| --- | --- |
| `FIREBASE_PROJECT_ID`, `FIREBASE_API_KEY` | Firebase console → **Project settings → General → Your apps**. Use the Web app's `apiKey` from the same project. Set `PERSISTENCE=firestore`, `AUTH_PROVIDER=firebase`. |
| `GOOGLE_APPLICATION_CREDENTIALS` | Use the path to a protected Firebase service-account JSON outside the repository. For a local key, use **Project settings → Service accounts**. Use either this path or `FIREBASE_SERVICE_ACCOUNT_JSON`, never both. |
| `GEMINI_API_KEY` | Create it in [Google AI Studio](https://aistudio.google.com/apikey) for `LLM_DRIVER=direct`. Managed Functions use `LLM_DRIVER=cloud`, `FUNCTIONS_BASE_URL`, and `CLOUD_AI_SHARED_TOKEN` instead. |
| `AUTH_JWT_SECRET`, `UPLOAD_ENCRYPTION_KEY` | For a fresh setup, generate two different secrets with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Never replace an upload key on an existing store without migrating the files it protects. |
| `STORAGE_DRIVER`, `FIREBASE_STORAGE_BUCKET` | Use `local` for encrypted file storage on your own development machine. For `firebase`, provision a bucket in the intended Firebase project first and use its exact name. A bucket name alone does not enable uploads. |
| `MFA_ENABLED`, `FIREBASE_PHONE_AUTH` | Configured Firebase uses `MFA_ENABLED=true`, with `AUTH_OTP_DEV_DELIVERY=false`. Phone verification needs Firebase Phone Auth; staff authenticator enrollment is separate. |

```sh
npm run dev:all -- --configured
```

The configured web app normally opens at `http://127.0.0.1:5173`. Start without `-- --configured` if you want incomplete local settings to fall back to the isolated showcase. Provider outages and production never switch a running configured app to demo. A successful startup checks configuration shape, not provider health.

### Deploy to Vercel with direct Gemini

Deploy from the repository root with the included Vercel configuration. In Vercel's project environment settings, select the environment you're deploying (Preview or Production):

- Set `LLM_DRIVER=direct` and add `GEMINI_API_KEY` as a server-only secret. Direct is the default if the driver is omitted. Set `GEMINI_MODEL` and `GEMINI_EMBEDDING_MODEL` to supported model IDs if your project needs overrides. Leave `FUNCTIONS_BASE_URL` and `CLOUD_AI_SHARED_TOKEN` unset; only explicit `LLM_DRIVER=cloud` uses them.
- Keep the hosted Firebase/Auth/Firestore/Storage settings, MFA and phone verification, and the JWT and upload encryption secrets. Use server-only `FIREBASE_SERVICE_ACCOUNT_JSON`, not a path on your Windows PC. Set `PUBLIC_BASE_URL` and `CORS_ORIGINS` to the exact HTTPS app origin (no wildcard).
- Redeploy after changing variables. Open `/api/health` on the new deployment and expect `{"status":"ok"}`. That checks startup only; verify sign-in, storage, and AI separately with fictional records.

### Sign-in security

- All six roles can open **Settings → Change password** and update their own password after confirming the current one. The app ends existing sessions; enrolled PINs, passkeys, and authenticators stay in place.
- OneMed recommends an optional **sign-in PIN** under **Settings**. Users choose their own PINs. A PIN adds a check after the password, but it is not two-factor authentication. Changing it requires the current password and ends existing sessions. Existing configured staff retain their MFA unless an administrator changes the policy or an authorized migration applies to their account.
- In **Settings**, a system administrator can enable optional MFA or disable it for the app, with current password confirmation. With MFA available, people can enroll an authenticator app from their Settings and eligible staff can enroll a passkey. With MFA disabled, users can choose to set up a PIN or continue without one. Enabling the policy again does not reactivate old enrollments.
- OneMed sign-in MFA is separate from signup/contact verification and Firebase provider configuration. Keep independent MFA enabled for staff and administrators who can access real data.
- Passkeys are bound to the exact configured `PUBLIC_BASE_URL` origin. Use that address in the browser (localhost for a local setup, HTTPS for a hosted setup). A different host is not interchangeable. Do not share a service-account key or relax session and verification settings to work around an enrollment error.

### Registration for organization staff

Lab staff, pharmacy users, and hospital administrators can request access from **Register**. They enter both name spellings, their email address, and their organization. No password or account is created at this step. Save the private receipt to check the decision; it expires after 30 days.

In **System Admin → Users → Review staff requests**, an administrator can review requests, decline with an optional applicant-visible reason, or approve and create an invitation. Administrators can also start an invitation without a request. Verify the applicant and their affiliation before sharing the expiring invitation privately. OneMed does not send it automatically. System administrator accounts are provisioned separately.

Staff can join a listed facility or submit an unlisted one for review. Applicant names and their role are separate from a facility's name, branch, and private licensing information. A new facility does not become active until its first contact accepts the invitation and a system administrator approves the facility separately.

An admin can optionally require an expiring temporary password when issuing an invitation. The recipient sets a different permanent password; the admin does not see it.

See the [workflow plan](documentation/WORKFLOW-IMPROVEMENT-PLAN.md), [six-role audit](documentation/ROLE-WORKFLOW-AUDIT.md), and [clinical correction rules](documentation/CLINICAL-RECORD-CORRECTIONS.md) for tested behavior and remaining limits.

## What to try

- **Patient:** Share or revoke scoped consent, view results, select a pharmacy, and manage Emergency ID details and active links.
- **Clinician:** Work with records and prescriptions only within active, scoped authorization. Review extracted data and AI assistance before acting.
- **Lab and pharmacy:** Publish authorized results or fulfill assigned prescriptions inside the right organization.
- **Hospital and platform admins:** Manage organizations, staff, and permitted integrations. An admin role does not confer routine chart access.
- **Emergency responder:** Open an active emergency link to see only patient-approved emergency fields. Quick Answers provide general first-aid information. Ask AI does not unlock the chart; it must not guess at unshared details. Arabic read-aloud depends on installed device voices and starts only when requested.

## Verify changes

```sh
npm run lint
npm test
npm --prefix frontend test
npm --prefix frontend run build
npm --prefix frontend exec -- playwright install chromium webkit
npm --prefix frontend run test:e2e
npm run check:release-secrets
```

The browser suite starts its own API and preview on ports 3000 and 4173. Stop development servers on those ports first. Build output is subject to TypeScript and initial bundle limits. The [CI workflow](.github/workflows/ci.yml) also runs a production dependency audit, OCR checks, and a history secret scan. A local preflight is not a substitute for those hosted checks.

`npm run test:live` is offline unless passed `-- --live`. Only test external providers using an authorized staging project and fictional data. See the [project map](documentation/PROJECT-MAP.md), [role matrix](documentation/ROLE-MATRIX.md), [API routes](documentation/BACKEND-ROUTES.md), [AI limits](documentation/AI-SCOPE.md), and [device checks](documentation/MOBILE-DEVICE-CHECKLIST.md) for operational details.

Before using real data, independently verify provider permissions, storage, indexes, backups, privacy obligations, clinical content, and physical-device behavior. The repository does not include a project-wide license; the bundled font has its own [license](frontend/public/fonts/OFL.txt).
