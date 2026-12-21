# OneMed frontend

React and TypeScript browser app for six authenticated portals and the public emergency, NFC, fulfillment and consent QR entry points. Arabic and English share the UI, with right-to-left layout for Arabic.

## Develop against the API

Follow [the repository setup](../README.md#main-build-configured-api). From the repository root, `npm run dev:all` starts the configured build on port 5173 or clearly announces and loads the isolated demo on port 5174 when development configuration is missing. Use `npm run dev:demo` to start the new local showcase directly. If a separately configured API is already running, start just the frontend with `npm --prefix frontend run dev`. Its default Vite development proxy forwards `/api` to port 3000.

- Both the main build and showcase use real API routes. The showcase uses isolated demo storage instead of Firebase.
- The legacy browser-only fixture adapter is reserved for unit tests. The main launcher, API errors, and production builds never switch the browser to those fixtures.
- `VITE_API_URL` sets the API base path at build time. Use `/api` for a deployment with a same-origin proxy. Never put server secrets in `VITE_` variables; they become browser configuration.
- MFA-off login and registration are for the loopback local API. The browser reads backend auth capabilities to decide whether verification steps are shown. MFA-enabled deployments retain those steps. See [synthetic account emails](../documentation/PROJECT-MAP.md#local-commands-and-synthetic-demo).

## Routes

| Path | Area |
| --- | --- |
| `/`, `/login`, `/register` | Landing and account entry |
| `/emergency/:token`, `/nfc/:token` | Patient-approved emergency view and NFC entry |
| `/f/:token`, `/qr/:token` | Prescription fulfillment entry and clinician consent prompt |
| `/app/patient/*` | Timeline, analytics, prescriptions, consents, emergency settings, messages and notifications |
| `/app/doctor/*` | Patient search and charts, records, prescription review, QR tools, messages and reports |
| `/app/lab/*` | Lab uploads and review |
| `/app/pharmacy/*` | Orders, communication and profile |
| `/app/hospital/*` | Institution overview, staff, connections and analytics |
| `/app/admin/*` | Platform users, institutions, pharmacy approvals, audit and reports |

The router gates navigation by role; authorization and patient/institution boundaries are enforced on the server. Keep public capability views separate from authenticated charts.

## Test

From this directory:

```sh
npm test
npm run build
npx playwright install chromium webkit
npm run test:e2e
```

The build runs `tsc --noEmit` before bundling. Browser tests use a freshly seeded local API on port 3000 and built frontend preview on port 4173, with desktop 1440 × 900, iPad and iPhone 13 emulation. See the [physical mobile checklist](../documentation/MOBILE-DEVICE-CHECKLIST.md) for checks still needed on hardware. Emulation is not a physical device or NFC test.

## Code layout

- `src/main.tsx`: Router, providers, protected routes and route-level code splitting.
- `src/auth/AuthContext.tsx` and `src/api/client.ts`: authentication state and REST requests.
- `src/i18n.ts`: Arabic/English dictionaries and text direction.
- `src/pages/`, `src/components/`, `src/index.css`: portal screens, shared shell/components and styles.
- `src/data/demo.ts`: legacy unit-test fixtures, not production source data.
