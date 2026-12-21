# OneMed workflow improvement plan

## Scope and order

1. Inventory the six role portals against the current local build, then run the baseline on an isolated fictional store. Save which journeys were actually exercised and which were inspected only.
2. Implement role-specific registration, pending facility review, and safe invitation activation. Keep applicant identity separate from the organization profile and do not grant affiliation or operational permission before verification.
3. Improve the bilingual emergency chat within the active patient card's privacy settings. Exercise both languages, two different patients, expired/revoked links and a disabled category. Verify the public chat never advises whether to administer a product and never treats an empty allergy list as evidence of safety.
4. Fix confirmed editability gaps. The clinical timeline is a view of its source records, not a free-text record to edit. Preserve author, verified provenance, previous versions, timestamps, audit, and current consent/organization restrictions. Patient self-reported data is not a clinician verification. Pending and unpublished entries should be editable by their authorized owners; published entries require a documented correction or replacement, not silent overwrite. Do not modify fulfilled prescription history.
5. Populate a separately versioned fictional showcase and rerun affected paths. Keep prior local data untouched, keep deliberate empty/unknown examples, and do not seed live access links, secrets, verifications or real data. Do not write Firebase or deploy as part of this local test and implementation.

## Proposed role registration and account ownership

| Role | Information and intended use |
| --- | --- |
| Patient | Bilingual name, date of birth, and contact information for identity and appointment follow-up. Optional self-reported allergy, conditions, blood group, and emergency contact shown only in relevant flows and emergency privacy choices. |
| Doctor | Bilingual name, specialty, professional license, practice city, and optional practice information for credential review and patients' clinician directory. No patient emergency-contact fields for their professional profile. |
| Lab staff | Named applicant with work email and work title separately from laboratory name/branch, used for affiliation and lab result publication attribution. |
| Pharmacy | Named applicant with work email and work title separately from pharmacy name/branch. Directory hours, address, and contact belong to the pharmacy profile, not the person. |
| Hospital admin | Named applicant with work email, area of responsibility, and hospital affiliation, used for roster and role review. |
| System admin | Separately provisioned account with the administrator's identity, work contact, and access role. No public application or clinical-data permissions. |

For staff, offer both **Join an existing organization** and **Request a new organization**. A branch not in the directory is a pending request, not an active organization. Verify applicant affiliation, organization identity, and licensing before activation. The direct-invite and approval flows can optionally let an authorized administrator choose a one-time, expiring activation password which is never the user's permanent password. Keep user-chosen passwords as the default; never disclose saved credentials.

## Emergency answer contract

- Recorded exact match: report that a shared card lists an allergy, not a diagnosis or a prediction. Ask for the exact product where 'this' is ambiguous; absence from the card does not establish safety.
- A question about giving a product, stopping medication, dose, interactions, or suitability never receives a go-ahead. Refer to a doctor or pharmacist and preserve urgent escalation.
- 'What does this medicine do?' can return brief, sourced general uses for supported medication names shared on that card. Never infer the patient's diagnosis, or expose private chart notes or doses. No fuzzy inference across drug families, translations, labels, or brands. Preserve patient access scope and first-aid precedence.
- Reference sources for reviewed texts: [NHS metformin information](https://www.nhs.uk/medicines/metformin/), [NHS anaphylaxis guidance](https://www.nhs.uk/conditions/anaphylaxis/), and [DailyMed labeling scope](https://dailymed.nlm.nih.gov/dailymed/about-dailymed.cfm). Obtain Arabic clinical review before broader product use.

## Release gates

- Synthetic baseline first. New behavior verified both from the API and normal user entry points. Distinguish fully exercised workflows, automated coverage, and inspected-only behavior.
- For every write: verify owner, role, organization and active consent; test the wrong role/tenant, revoke, repeat, and stale-revision paths. Verify classified record values and credentials stay out of logs and public responses.
- Run lint, type checks, production frontend build, targeted backend tests, and browser checks on desktop and mobile. No actual clinical validation, physical NFC, push/deployment or cloud data mutation implied.
## Edit, remove, and lifecycle follow-up

The initial synthetic baseline passed 105 API checks and 32 Chromium browser journeys covering each role's normal entry point. This is workflow coverage, not a claim that every screen, failure mode, or physical device has been verified.

- Patient: edit and remove self-reported information and emergency contacts through a single source, and keep historical clinical findings distinguishable. Revoke sharing rather than deleting another person's authorized history.
- Doctor: allow the verified author to resume or discard eligible unpublished prescriptions; use attributed clarifications on published source records. Distinguish current self-reported medicines from prescription history.
- Lab: enter the actual observation date, correct values before publishing, and withdraw an eligible unpublished upload without removing a published record or original document.
- Pharmacy: maintain the authorized facility's contact and map details and remove stale optional values. Fulfillment status is operational; pharmacy staff cannot edit a prescription.
- Hospital admin: update the authorized organization's operating profile and manage eligible affiliations without crossing tenant bounds. A centrally disabled account cannot be enabled by a hospital.
- Platform admin: maintain permitted organization details and review requests without editing clinical charts or audit history. Account contact changes do not alter authentication or credentials.

For each added action, record whether it was tested through the API, through a browser, or both. No new hard-deletion or broad admin authority is implied.

## Scope left open

- A patient can request erasure, but there is not yet a pending-request status or cancellation control. A future withdrawal must be patient-owned and atomic with the transition into processing; this work did not run an erasure job.
- The older timeline/list views still have finite result windows. This work corrected the Vitals filter and added clarifications on source-record detail, not complete-history pagination or adding clarifications to existing exports.
- Issued prescriptions and completed handovers stay immutable. Reopening or discarding an unpublished draft is not a superseding-order or recall workflow.
