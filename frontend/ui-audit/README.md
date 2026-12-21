# Reproducing the OneMed UI review evidence

From the project root on Windows PowerShell:

```powershell
$env:ONEMED_UI_PHASE = 'before'  # use 'after' for the changed checkout
npm.cmd --prefix frontend run test:e2e -- --config playwright.ui-audit.config.ts
python scripts/ui-audit-review.py $env:ONEMED_UI_PHASE
```

The opt-in browser config starts the same strict loopback-only Vite/API and temporary synthetic store used by the normal tests; existing listeners are never reused. It is deliberately separate from normal regressions. Browser binaries must already be installed. No real credentials, cloud or production endpoints, paid services, OTP, or physical NFC are used. Do not run this concurrently with a default Playwright command using the same preview ports.

A before capture must use the baseline source checkout. The tool refuses to overwrite existing before evidence from a different revision or from author-edited app source. Originals and per-viewport route manifests go into `reports/ui/<phase>/{desktop,mobile}/`. Optional Pillow contact sheets go into `reports/ui/review/<phase>/`, never overwriting originals. These are local ignored evidence folders, not production assets. The configured CSS viewports are 1440×900 and 390×844; only the supplemental landing full-page PNG is taller. The mobile browser is WebKit emulation, not a physical phone. External requests are blocked; hosted-only fonts are not represented. Full-route captures intentionally include access/credential unavailable states, route aliases, authorized synthetic deep links, and default minimal QR/NFC responder views. Screens never capture filled credentials, share links, rendered QR codes, request dumps, browser chrome, trace, video, or persisted auth state. The public consent screen’s token text is masked; only fixed route patterns enter filenames and manifests.

Set `ONEMED_UI_AXE=1` before the Playwright command to check representative screens, or `ONEMED_UI_AXE=all` for all safe captured screens. Per-screen output contains only WCAG rule identifiers, impact and the number of matched nodes that were violations or need review. A missing axe field means not run; this is not WCAG conformance certification. Manifests surface skip reasons, browser error counts, document overflow and, where available, focused keyboard observations. They do not include browser error text or dynamic path parameters. The anonymous landing view also records a local LCP candidate and layout-shift count where the emulated engine exposes them; these are not real-user performance measurements.

After a complete capture, `ONEMED_UI_STATES_ONLY=1` updates only selected synthetic detail states in an existing manifest from the same source revision. Unset it for a full capture. No raw errors, browser events, identities, or credentials should be appended to a report.
For a stage-by-stage visual review, set `ONEMED_UI_ROLE` to one role or a comma-separated list (`patient`, `doctor`, `lab_staff`, `pharmacy`, `hospital_admin`, `admin`, or `public`). This writes to `reports/ui/review/partial/<phase>/` and never replaces the integral before/after manifests. `ONEMED_UI_VERIFY_NAV=1` lets the screenshot suite and design navigation tests share one isolated preview when explicitly selected; the regular regression needs no such flag. The iPad joins only the selected keyboard/regression tests, not the two-size screenshot audit. Example: add `--grep "capture real OneMed|patient shell"` to the Playwright command for the intermediate patient visual gate.

For optional anonymous landing performance evidence on the production preview:

```powershell
$env:ONEMED_UI_PERF = '1'
npm.cmd --prefix frontend run test:e2e -- --config playwright.ui-performance.config.ts
```

Five fresh unthrottled Chromium contexts per desktop/mobile viewport, with request caching and service workers disabled. Output is local numeric LCP/CLS samples, medians and ranges under `reports/ui/review/`; measured after load/fonts plus a short observation window. It is not a production or physical-device guarantee.

## Plan 12: all-route responsive evidence

Run from the repository root after coordinating port ownership with the performance and regular Playwright suites:

```powershell
node frontend/ui-audit/mobile.mjs after
python scripts/ui-audit-review.py after --mobile-matrix
```

The same runner accepts `before` from an unchanged baseline checkout. It runs three **sequential** two-project waves. Each starts a fresh local preview and disposable synthetic API without reusing listeners or changing rate limits. The first builds production artifacts; later waves verify and serve the same compiled entry digest rather than rebuilding. No cloud, real accounts, real patient data, traces, video, or raw bearer/contact parameters in the manifests. It tests the full 59 mounted route patterns and real selected states at:

| Project | CSS viewport | Engine/device emulation |
| --- | --- | --- |
| `phone-320` | 320 × 568 | WebKit iPhone |
| `phone-360` | 360 × 640 | Chromium Android |
| `phone-390` | 390 × 844 | WebKit iPhone |
| `tablet-768` | 768 × 1024 | WebKit iPad |
| `desktop-1440` | 1440 × 900 | Chromium desktop |
| `phone-landscape` | 844 × 390 | WebKit iPhone landscape |

The originals and machine-readable results are under `reports/ui/mobile/<phase>/<project>/`, deliberately ignored in Git and backed by static safe route-pattern labels. Review sheets and numeric geometry rollups are written separately to `reports/ui/mobile/review/<phase>/`; originals are never rewritten. Each manifest has counts by fixed control category (e.g. header, dock, table, dialog, inline text link, SVG chart), not names, selectors, input values, request data or account IDs. The responsive gate rejects missing patterns, skipped captures, any document overflow, unexpected app diagnostics, clipped or wrapped dock captions, and absent geometry. Every portal home and the safe public entry routes also get Arabic evidence. Interactive fields in separate dialogs or selected states are only claimed when that state was actually captured. Core fields and real regular flows also retain the standard Playwright coverage.

The size census includes actionable controls even below the fold, counts sub-44×44 CSS px targets by category, and records editable fields' computed font/label/type and declared inputmode counts. Native checkboxes/radios may use their real associated clickable visible label's box. Disabled, hidden and modal-background candidates remain counted separately; off-viewport-but-rendered controls are not omitted just because scrolling is necessary. Chart marks, inline text links, close controls and touch role selectors still appear in the counts. These figures expose gaps rather than certifying that every target meets the goal. A pointer-specific CSS/label review is still necessary for exceptions, actual input keyboard, browser zoom, TalkBack/VoiceOver, touch interactions and all physical mobile checks.

After a complete base run, a localized UI correction can get a separate linked evidence set without claiming the rest of the app was re-tested in that smaller run:

```powershell
node frontend/ui-audit/mobile.mjs after labels
python scripts/ui-audit-review.py after --mobile-matrix --mobile-labels
```

The visible-label refresh exercises the affected conversation-search and writable composer states and pharmacy inbox search, plus the narrow Hospital attention link that was previously 79.6 × 19 CSS px in English. It uses the same six viewport definitions and verifies a 44 × 44 minimum for the actual Hospital link, preserving the destination. Evidence goes to `reports/ui/mobile/labels-after/`. Each manifest records the parent complete run ID, its own run ID and compiled entry digest. The original full route inventory remains under `reports/ui/mobile/after/`, not overwritten by a targeted repeat.
