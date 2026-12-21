# OneMed design system

This is the shared presentation layer for OneMed's English/Arabic app. It uses calm navy surfaces, teal for purposeful action and words as well as color for status. It does not grant access, compute care information or change a clinical workflow. Patient consent, source records and existing role permissions remain authoritative.

## Foundations

`frontend/src/index.css` is the single CSS entry and orders `styles/tokens.css`, `base.css`, `components.css`, `shell.css`, `public.css` and `features.css`. Assign a reusable visual primitive to `components.css`, not to the screen where it was first used. Role layout belongs to the shell; feature styles should describe arrangement or domain-specific graphics rather than replacing the shared control. Use logical block/inline properties for direction-aware alignment. Never move chart meaning into an accent palette.

| Purpose | Token and use |
| --- | --- |
| Shell, headings and primary action | Navy `#002657`; teal `#006a61`. Use navy for orientation, teal for the action or selection the user can take. |
| Reading surfaces | Ink `#10203a`, muted `#4c5b72`, canvas `#f5f8fc`, white cards. Cards use a boundary, while floating overlays get elevation. |
| Visible control boundary and keyboard focus | `--control-line` `#76899f` and `--focus` `#18599b`. Decorative `--line` is deliberately lighter and is not a field boundary. Provide a visible focus indicator rather than relying on hover. |
| Meaningful status | Semantic `--status-ok`, `--status-caution`, `--status-danger`, `--status-info` and neutral text, with corresponding light surfaces. Do not use danger for branding; use warning/clinical language only when that meaning is actually recorded. |
| Clinical charts | Stable `--chart-in-range`, `--chart-out-of-range`, `--chart-unavailable`; provide captions/legend names and tabular equivalents. Never use green for an unmeasured value or interpret these colors as a diagnosis. |
| Rhythm and sizing | 4, 8, 16, 24, 32, 40, 48, 64 CSS px spacing. Control targets are 44 px by default; compact controls can be 32 px for desktop pointer contexts and return to 44 px on coarse pointers. |
| Type | IBM Plex Sans and IBM Plex Sans Arabic. Rem-based sizes: 12–14 px small labels, 15 px body, 16/20/27 px headings, 28 px statistic emphasis at default zoom. Avoid tight letter-spacing in Arabic. |
| Shape, depth and motion | 8 px small controls, 12 px cards, 16 px overlays, pill radius for short labels. One soft overlay shadow; semantic colors remain solid. 160 ms functional feedback respects the platform's reduced-motion setting. |

### Typography delivery

The app serves its font assets itself: no remote import or runtime request to a font CDN. Use the verified upstream [IBM Plex Sans package](https://github.com/IBM/plex/blob/master/packages/plex-sans/README.md) (distribution 2.0.0) and [IBM Plex Sans Arabic package](https://www.npmjs.com/package/@ibm/plex-sans-arabic) (distribution 1.1.0). The files under `frontend/public/fonts/` are byte-identical WOFF2 assets from those publisher packages. Their tarball integrity was verified before extracting only named font and license files; no package script or telemetry ran. `README.txt` gives the pinned source and hashes, and `OFL.txt` is the supplied IBM copyright and SIL OFL 1.1 license.

Latin regular/semibold/bold total 65,540 bytes; Arabic regular/semibold total 148,312 bytes. Each CSS face loads only when needed, with a renderable fallback during the request. Arabic ranges do not force an Arabic download when the page only renders Latin. Western digits in both selected typefaces already use equal advances. Number/table primitives request tabular numerals, but the supplied Arabic/Persian digits are proportional and have no tabular OpenType feature: retain localization, align numeric cells and do not promise equal glyph advances in every script.

## Shared controls and composition

Use the shared exports from `frontend/src/components/ui.tsx` or the anchored CSS classes for existing call sites. Preserve accessible names, explicit action text and route-specific eligibility. The controls do not substitute for server authorization.

| Primitive | Use |
| --- | --- |
| `Button`, `IconButton` | Button for action, anchor/router link for navigation. Use primary and danger only for their actual meaning. Icon-only buttons require an accessible label and visible keyboard focus. |
| `Input`, `Select`, `Field` | Real native controls. Associate label, hint and validation error using IDs; use appropriate type, autocomplete and direction. A control's hint is not a replacement for its label. |
| `Switch` | A controlled, visible state switch with a full label hit area. Default checkbox presentation retains native checked/disabled behavior with role=switch. The button presentation announces aria-checked and is appropriate for an existing switch action. State moves the thumb as well as changing color; focus and forced-colors states are explicit. Do not use a switch for an irreversible confirmation. |
| `Badge`, `StatusBadge`, `Card` | Use a short textual status with a semantic tone. Badges stay one line; inspect long localized states, never obscure a care-critical distinction. Headed cards align their headline and body padding. |
| `Modal`, `Drawer`, `MenuDialog`, `ConfirmDialog` | Use for an actual interruption or protected focus. Shared dialogs trap focus, support Escape and restore focus to the caller; `initialFocusRef` is for contextual input when it helps. Drawer aligns to the logical end on desktop; shared Modal/Drawer become bottom sheets on narrow viewports. The existing More menu uses its separate anchored sheet. Explain effects before destructive actions. |
| `DataTable`, `Tabs` | Use semantic table/caption and label a confined scroll region. Scrolling tables permit keyboard focus; stacked tables do not add a separate Tab stop. Opt in to `data-table--stack` only where cells have labels and explicit WebKit table/rowgroup/row/columnheader/cell roles retain the visual stack’s structure. Tabs use an active state, roving focus, mirrored horizontal arrows and Home/End. Route links are links, not tabs implemented as pseudo-buttons. |
| `ToastProvider`, `EmptyState`, `Skeleton` | Toast messages are politely announced and sit above the mobile tab dock. Display inline recovery as well for lasting failures. Identify meaningful empty states; do not fake values. Skeletons are inert and have no persistent shimmer. |
| `KpiCard`, `StatStrip`, `PageHeader`, `BackButton` | Titles precede value and definition; keep n/a distinct from zero. Use a single shell-owned back position when needed, with a stable accessible label and a mirrored RTL glyph. |

## Navigation and reflow

- At 1000 CSS px and up, the sidebar shows named destinations grouped by role. The tablet layout retains its icon rail and focus labels. A fixed dock serves widths up to 760 CSS px and short landscape phones up to 950 px wide and 500 px tall. Compact captions are single-line English/Arabic, with full accessible destination names.
- Use one action path from a detail screen to its authorized parent. Show it in the top bar, with a clear, mirrored Back arrow and a full accessible name. Keep a dialog's Close separate when that action merely dismisses an overlay.
- Use `Ctrl/Cmd+K` for the existing role-scoped quick switcher. Inline screen search is limited to selected wider portals; narrow top bars use a named Search button to open a properly labeled and focused sheet. The More sheet and search results show destination names, not route strings. Administrator navigation searches remain local and do not put typed terms in links.
- The dock, sticky top bar, toasts and sheets account for safe-area and focus clearance with logical inline edges. Keep editable touch fields at 16 px or more, their labels visible, and shared touch controls at least 44 by 44 px. Hardware/OS font zoom is not disabled. The phone sheet and chat use `useKeyboardViewport.ts` only for a genuinely contracted normally zoomed viewport containing a focused editable field; CSS dynamic height is the fallback. A pinch gesture is not treated as keyboard opening. Horizontal chart/table scrolling belongs in a labeled inner surface, not the document.

## Measured shared color pairs

Ratios are relative luminance calculations for these explicit colors, not blanket certification of all UI or all screen-reader workflows. Check any new surface/foreground pairing independently.

| Pair | Before | Design tokens |
| --- | ---: | ---: |
| Danger label on its action surface | 3.83:1 | 5.75:1 |
| White text on solid danger | 4.38:1 | 6.57:1 |
| Focus ring on panel white | 2.55:1 | 7.14:1 |
| Control boundary against white | 1.22:1 | 3.59:1 |
| Standard ink / muted text on white | 16.28:1 / 6.89:1 | retained |
| Primary teal / white text | 6.49:1 | retained |
| Caution / positive / info on their tints | measured ≥4.74:1 before | 6.10:1 / 5.91:1 / 7.10:1 |

Component checks use synthetic fixtures. They do not replace physical device or independent accessibility review.

## Shell and route composition

The signed-in shell uses a labeled desktop role rail and a mobile bottom dock with a separate More sheet. Use human names rather than URL strings, locale-aware short dock labels, one shell Back where the task needs it, and a stable shortcut only in the relevant role. Reserve search for screens with meaningful targets. The dock includes safe-area space; toasts and active keyboard focus must stay above it. Current sites still have separately authorized scopes: a visible tab never grants data access.

Screen work follows the required order and inherits these controls rather than reimplementing them. Patient/clinician tables keep their existing record/consent columns and expose actions at 390px; plotted results may scroll deliberately within a named, focusable chart region while the document remains contained. Pharmacy keeps named order stages and synthetic no-rating directory design; lab fixes labeled actual panel/stacked archive controls without changing the direct-history route's legacy default. Hospital/platform operations separate filters, scoped status and protected records. Responder uses an independent compact frame with reserved red for the urgent action and critical opted content; blood type uses a neutral information treatment. Message panes, source record detail, admin tasks and reports retain their existing scopes, requests and actions.

## Public entry and landing

- `frontend/src/pages/public-ui/PublicFrame.tsx` gives landing, sign-in, registration, consent and legal a shared brand, locale entry control, direct reading landmarks and policy footer. `AuthFrame` owns the one Back position on those routes, keeping the existing explicit home/step/history variants. `frontend/src/styles/public.css` describes public layout only; use the shared Button/Field/input/Badge primitives and token pairs. Existing retired/one-time/404 terminal behavior remains outside the Phase E redesign.
- The landing page leads with an accurate description of sharing, a scoped role guide, the emergency-versus-treatment distinction, a concise path through care, and real Sign in/Create account destinations. The preview is the actual `EmergencyDetails` in preview mode with a generic sample blood group, labeled **Demo**. It never loads an account, creates a link, shows a person's info, offers a call or an assistant, or sends data. No stock photo, remote design asset, fictitious customer, usage number, testimonial or licensed footprint claim was added.
- Shared IBM Plex loads from this application. The hero has no image or extra font request and remains useful during fallback. Its primary text and Demo fit the 390px EN/AR checked view, with wrapping in descriptions rather than narrow header controls. Current public footer white on navy gives **14.84:1** (old teal-on-navy **2.29:1**); primary white/teal **6.49:1**; muted text on the application canvas **6.47:1**. These are exact token-pair calculations, not blanket WCAG conformance.
- Auth keeps existing credential/challenge/registration handlers and approval rules. Registration exposes a single named role control and associated invite hint, native form submission, first-invalid focus after deliberate submit and a visible current step. It warns before gathering demo-only data. The bilingual policies distinguish request from deletion, synthetic demo from approved clinical use, and optional emergency disclosure from normal consent.
- Consent keeps the existing capability route, expiry, resolution and patient confirmation. The raw token has no visual/accessible content presentation; the authorizing request gets separate action, expiry and sign-in guidance. No waiter auto-consents, and no API or permission changed.

## Verification and follow-up

When changing layouts, verify keyboard navigation, accessible names, RTL reflow, and consent presentation in the normal synthetic browser flows.

Plan 12 checked all 59 then-mounted route patterns at 320, 360, 390, 768, 1440 and short landscape, with 628 redacted original captures and final-source targeted recaptures. The recorded touch geometry and Playwright keyboard/focus tests are synthetic. Neither comparison plot nor touch targets authorize clinical data. Clinician comparison retains a named, bounded chart scroll surface and stacked table; use the table when a phone does not show the chart's scrollbar.

For separate physical checks, see the [mobile device checklist](MOBILE-DEVICE-CHECKLIST.md). Local bundle and emulation checks are not field performance, WCAG certification, or clinical validation.
