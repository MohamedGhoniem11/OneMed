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

The launcher initializes `data/showcase-v3` separately. It does not reset, read from, migrate, or delete the older v2 database. Each sign-in above is tied to the same fictional person, organization, and care relationships as before.

## Browse the journeys

| Role or surface | Starting route in the local UI | What to try with synthetic data |
| --- | --- | --- |
| Public | / | English/Arabic landing, inert Emergency ID example, sign-in and registration, privacy and terms. |
| Patient | /app/patient | Read published results in Records and Analytics; give and revoke scoped consent for a doctor or institution; view and assign a confirmed prescription; use the order chat; preview, issue and revoke the emergency view. |
| Clinician | /app/doctor | Open the consented roster, review source values, enter a manual prescription or review an extracted draft, then open Clinical analytics. Use the synthetic English/Arabic summary and note its evidence limits. |
| Lab | /app/lab | Select a permitted synthetic patient, upload a locally authored CSV, correct the draft if needed, publish after review, and see Medical Records at /app/lab/history. |
| Pharmacy | /app/pharmacy | Open only a currently assigned order, confirm a progress step, reply in the same order chat, and observe that a reassigned order leaves the earlier inbox. |
| Hospital | /app/hospital | Read the scoped roster and protected metrics; issue a manual synthetic doctor invitation; notice that acceptance is not professional verification. |
| Platform | /app/admin | Review configuration evidence rather than service uptime, approve a pending synthetic organization, change its permitted settings, and suspend it. |
| Responder | Open the QR or NFC URL issued by a synthetic Patient during the run | Compare the selected fields, switch to Arabic, then revoke the link as the patient. Do not dial emergency services or use a real tag in the demo. |

See the [role permissions](ROLE-MATRIX.md) and [physical device checklist](MOBILE-DEVICE-CHECKLIST.md). The synthetic demo does not establish production security, clinical safety, legal compliance, accessibility, or device performance.
