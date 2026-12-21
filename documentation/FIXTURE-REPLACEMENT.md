# Replacing the demo without erasing someone's data

Use the new local showcase as a **separate generation**, not as a migration of old records. An email, UID, seed-like prefix, timestamp, count, matching folder name or old initialization marker does not prove that a live record belongs to a fixture. Real edits can exist under a fixture's exact ID.

## Inspect without opening any data

From the review checkout, in a development shell without provider settings:

```sh
node scripts/fixture-inventory.mjs --local
node --test scripts/fixture-inventory.test.mjs
```

The inventory only checks existence and file type at named paths under the checkout containing the script. It does **not** read JSON, markers, credentials, uploads, backups or browser storage, enumerate directories, import the app or load a project `.env`. A link, shared file, permission error or unexpected type is **blocked**, not treated as absent. Setting cloud adapters or a production environment refuses the local probe. There is no apply, erase or move mode.

| Path relative to the review checkout | Origin | What to do |
| --- | --- | --- |
| `data/main-development/data/local-db.json`; marker `data/main-development/.synthetic-initialized` | Old persistent launcher. It seeded an initial baseline; normal sign-ins, edits, new uploads and audit history could follow. | Leave intact. The baseline can be reproduced in isolation; this particular copy may not be disposable. |
| `data/local-db.json` | Default configured local adapter; may have been populated by several workflows. | Preserve the file **and** its parent. Do not move `data/` or infer ownership of adjacent backups, uploads or key files. |
| `data/local-demo/local-db.json` | Example location in older setup instructions. No initialization receipt is guaranteed. | Treat as mixed/unknown even if present. |
| `../OneMed-main/data/local-db.json` (optional) | Original sibling checkout; a separate, potentially mixed store. | Leave in place. The optional `--local --include-original` only checks this exact sibling file from `OneMed/OneMed-plan-01`. |
| `data/showcase-v2/data/local-db.json`; marker `data/showcase-v2/.onemed-showcase-v2` | Previous showcase, including any later edits. | Keep intact; the current launcher does not read or migrate it. |
| `data/showcase-v3/data/local-db.json`; marker `data/showcase-v3/.onemed-showcase-v3` | Previous isolated workspace, including any later edits. | Keep intact; the current launcher does not read or migrate it. |
| `data/showcase-v4/data/local-db.json`; marker `data/showcase-v4/.onemed-showcase-v4` | Current isolated workspace with individual person-based sign-ins. | Reuse via its owning launcher. A marker's **presence** in a stat-only report is not a content or integrity check. |

Configured paths can differ from these defaults. No other directory is searched, and an absent result means only “not at this path.” Legacy disposable demo/test folders are owned by their individual launchers, not global cleanup targets. The old browser-only Vite fixture also kept per-origin state under `onemed.demo.v1`; it is not the local API or Firebase database. This tool does not clear browser or application storage.

## Start a fresh fixture generation

1. Stop the old launcher normally if it owns the port you intend to use. Do not kill unknown processes. The local showcase does not need the configured project, a service-account file, SMS or remote seeding.
2. Run **`npm run dev:all -- --demo`**. Its first run seeds a separate empty versioned workspace; later launches use that workspace. If it refuses an unmarked, partial or nonempty location, preserve the location rather than forcing a seed. For a fresh independent preview of the same scenarios use **`npm run dev:all -- --demo --temporary`**. Do not use the configured launcher to test fake account credentials.
3. Verify the displayed mode is **local showcase** and the API reports local persistence and local auth before signing in with the showcase's synthetic accounts. An offline seed writes `seedRuns/showcase_v4` with `generation: onemed.showcase.v4`, the fixture date and counts. Authored scenario rows carry `fixtureGeneration: onemed.showcase.v4`. Auth internals and later app writes need not carry this field. The fixture relationships can be regenerated; dates, keys, salts and tokens are not a byte-identical restore.
4. Leave old stores private and intact. The showcase now supplies the new data; it is neither necessary nor safe to clear old data to change what the demo displays.

### Optional reversible quarantine proposal (not an action)

Only the complete **`data/main-development`** legacy workspace could be a candidate for a whole-folder quarantine. Do **not** park it if ownership, edits, references, encryption/key dependencies, process state or backup coverage are unknown. A matching user roster alone cannot resolve those questions.

- Obtain approval for both exact paths: source `data/main-development`, proposed same-volume private sibling `data/main-development.legacy-quarantine`. Stop the specific writer and disable its automatic restart. Confirm there are no active handles, external references, path redirections or shared files; the destination must not exist. If in doubt, continue side by side without moving anything.
- Verify an authorized private recovery copy and an offline restore test for the complete state, with access controls at least as strict as the source. Do not export a dump into Git, cloud sync, screenshots or this report. If the operator then approves the relocation, retain the entire directory, including its DB, keys, uploads, backups and audit chain, as one unit. Do not alter its contents, delete the parked copy, or add an expiry rule.
- Rollback is the inverse rename of that exact private directory, with both launchers stopped and the original path still absent. Never merge directory trees or overwrite a path that has reappeared. This procedure **never covers either checkout's root `data/`**, and this inventory performs none of these operations.

## Firebase: prepare a metadata-only inventory, not a reset

The present seed rejects Firebase. Historical Git revision `089776b69000e80fef32c45046cb2266a640880b` could use configured providers. On a duplicate email it could **reuse an existing Auth account**, so even an exact historical UID or email is not evidence of a disposable login. No original per-row creation receipt proves what happened in a particular project. A later edit under a known path remains protected.

The following PowerShell example uses an invented project ID, no credentials, and does **not** contact Firebase:

```powershell
$env:FIREBASE_PROJECT_ID = 'demo-onemed-inventory'
node scripts/fixture-inventory.mjs --firebase-plan demo-onemed-inventory
```

Both project selections must match. A production environment, conflicting project variable, named database or emulator setting is refused. The resulting **98 candidate paths** are a finite list derived from that one historical seed (12 user-profile paths); they are not 98 cloud documents observed or a list of records to remove. Generated IDs, MFA, capabilities, audit, sessions and other seed versions are intentionally not covered. The two sets of source fixtures are not interchangeable: the showcase seed is local-only.

If independently authorized for a future read:

1. Independently verify the actual project ID/number, default Firestore database, target Auth tenant and any exact bucket against the owner's inventory. Do not trust a shell default or infer a bucket from the project ID. Use a temporary read-only principal, not the application's Admin credentials. If the destination or reader cannot be verified, stop.
2. For Firestore, intersect the approved scope with the pinned exact paths. Use **metadata-only point reads** with an explicit empty field mask (the server must return zero document fields). Retain aggregate found/missing/unknown counts; compare resource create/update times to a trusted, independent run receipt only when needed. A Firestore timestamp is not provenance. If the reader cannot enforce the mask before transmission, skip it. Do not query by email/domain, prefix, role, patient ID, age or “all documents in collection.”
3. An Auth identity is a separate resource, not the Firestore `users` document. Only check exact UIDs in the verified project/tenant from an independently trusted receipt, with a reader that can return the minimum requested existence/status metadata at source. Otherwise mark Auth **not inventoried**. Do not call bulk list/export or fetch full users and redact afterward. For Storage, only an independently recorded **exact object and generation** can be checked metadata-only. Never list the bucket, download an object or inspect custom metadata. Unmatched, renamed, linked and unknown records remain untouched.
4. No match, seed label, clean-looking counts, or report grants permission to disable an account, delete a document, change a role, revoke a session, rotate a key, set TTL, or rewrite the audit trail. For any later change, separately verify an independent working administrator and recovery access, establish exact immutable provenance/unchanged status plus dependencies and retention requirements, and get approval for the exact records and action. Protect the active/last administrator, audit chain, permissions on unrelated accounts, original files, unknown records and backups. If that standard cannot be met, keep the configured system intact and use the isolated local showcase.
