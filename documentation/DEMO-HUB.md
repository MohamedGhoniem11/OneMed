# OneMed demo hub

OneMed is an academic project. Use only synthetic data; do not open real patient, clinician, provider, or payment accounts with this run.

## Run the separate showcase

After installing dependencies in the root and frontend, run `npm run dev:demo` and open the printed loopback URL. Use the [local showcase sign-ins](#local-showcase-sign-ins) below. For a fresh copy that is removed on clean shutdown, run `npm run dev:demo -- --temporary`.

The separate demo uses the current portal and a local API. It never uses Firebase, Gemini, SMS or provider credentials. `npm run test:demo-walkthrough` is a disposable regression check for the older test fixtures, not the user-facing demo.

## Local showcase sign-ins

These are **fictional accounts for the isolated local showcase only**. Start `npm run dev:demo`, open the loopback URL it prints, and check for the “Local demo · Synthetic data only” banner before signing in. Email addresses use a reserved example domain and cannot receive mail. The configured Firebase app does not provision these accounts or use these public passphrases. Never reuse a passphrase from this table.

| Role | Fictional person | Local email | Local passphrase |
| --- | --- | --- | --- |
| Patient | Nouran Hatem Selim | `nouran.selim@onemed.example` | `RiverFig!47Stone` |
| Doctor | Dr. Farida Younes | `farida.younes@onemed.example` | `Mosaic!Cedar84Linen` |
| Lab staff | Mazen Wadie | `mazen.wadie@onemed.example` | `Quince72!BlueGlass` |
| Pharmacy | Reem Galal | `reem.galal@onemed.example` | `Copper!Tulip63Rain` |
| Hospital admin | Hala Shahin | `hala.shahin@onemed.example` | `AmberSail!58Mint` |
| System admin | Tarek Mansour | `tarek.mansour@onemed.example` | `Linen!Palm93Harbor` |

The launcher initializes `data/showcase-v4` separately. It does not read, reset, migrate, or delete the older v2 or v3 workspaces. The six sign-ins open the same fictional roles in the new workspace. Earlier changes are preserved only in their original workspaces.

## Browse the journeys

| Role or surface | Starting route in the local UI | What to try with synthetic data |
| --- | --- | --- |
| Public | / | English/Arabic landing, inert Emergency ID example, sign-in and registration, privacy and terms. |
| Patient | /app/patient | Read published results and source clarifications in Records, inspect a documented medication course in Analytics, give and revoke consent, view and assign a confirmed prescription, and use the order chat. Nouran has a recorded allergy, condition and current medicine; start with the private emergency preview. |
| Clinician | /app/doctor | See a source-authored clarification on Nouran’s follow-up note. The pharmacy-ready orders and the author-only unpublished prescription are separate. Select **Review** on Nouran’s saved draft to see its exact entries and the discard action; use the original document to review before publishing. Enter a manual prescription or upload a fictional sample for a fresh extraction. Open Clinical analytics and compare the English/Arabic summaries. |
| Lab | /app/lab | Select a permitted synthetic patient, upload a locally authored CSV, correct the draft if needed, publish after review, and see Medical Records at /app/lab/history. |
| Pharmacy | /app/pharmacy | Open only a currently assigned order, confirm a progress step, reply in the same order chat, and observe that a reassigned order leaves the earlier inbox. |
| Hospital | /app/hospital | Read the scoped roster and protected metrics; issue a manual synthetic doctor invitation; notice that acceptance is not professional verification. |
| Platform | /app/admin | Open Users → Review staff requests to see pending lab affiliation and new pharmacy proposals, a historical approval, and a decline with a reason. Independently review a pending organization and inspect configuration rather than live provider uptime. |
| Responder | Open the QR or NFC URL issued by a synthetic patient during the run | Nothing is pre-shared. In Nouran’s Emergency ID, choose whether to share allergies/medicines and turn on chat, then issue a local QR link. Ask what the card records in both languages and revoke the link afterward. Do not dial emergency services or use a real tag. |

The pending facility is not in the public directory. Sample staff decisions do not include lookup codes, invitations, or activation credentials. Submit a new fictional application to try that whole flow. The historical examples age out normally; run with `--temporary` to preview fresh examples. All verification flags on authored organizations and clinicians are fictional app state, not real credential evidence. Accounts start without MFA or PIN; each local user can opt in with their own settings. The demo includes some deliberately empty or unshared profiles.

See the [role permissions](ROLE-MATRIX.md) and [physical device checklist](MOBILE-DEVICE-CHECKLIST.md). The synthetic demo does not establish production security, clinical safety, legal compliance, accessibility, or device performance.
