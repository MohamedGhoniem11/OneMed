// Deliberately does NOT import application config, dotenv, the store, or Firebase.
import { lstat, realpath } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { legacyCandidatePaths, legacySource } from "./legacy-fixture-paths.mjs";

const here = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const metadataOnly = { lstat, realpath };
const usage = "Usage: node scripts/fixture-inventory.mjs --local [--include-original] | --firebase-plan <expected-project-id>";
const samePath = (left, right) => path.relative(left, right) === "";
const rule = "Nothing in this report is approved for deletion, disabling, reset, movement or TTL changes.";

// Accept only reviewed, exact paths. Never enumerate a directory, open a DB, read a marker,
// stat a secret file, or look in temporary directories for other people's data.
const localProfiles = [
  { id: "configured-default", db: "data/local-db.json", policy: "mixed-or-unknown: keep in place" },
  { id: "documented-custom-example", db: "data/local-demo/local-db.json", policy: "mixed-or-unknown: keep in place" },
  { id: "legacy-development", db: "data/main-development/data/local-db.json",
    marker: "data/main-development/.synthetic-initialized", policy: "legacy generated baseline; later edits unknown: keep in place" },
  { id: "showcase-v2", db: "data/showcase-v2/data/local-db.json",
    marker: "data/showcase-v2/.onemed-showcase-v2", policy: "previous isolated baseline; later edits unknown: keep in place" },
  { id: "showcase-v3", db: "data/showcase-v3/data/local-db.json",
    marker: "data/showcase-v3/.onemed-showcase-v3", policy: "previous isolated baseline; later edits unknown: keep in place" },
  { id: "showcase-v4", db: "data/showcase-v4/data/local-db.json",
    marker: "data/showcase-v4/.onemed-showcase-v4", policy: "current isolated baseline; later edits unknown: keep in place" },
];

function checkEnvironment(env) {
  const mode = (env.NODE_ENV ?? "").trim().toLowerCase();
  if (mode && !["test", "development"].includes(mode)) throw new Error("Refused outside development or test.");
}

async function inspectPath(anchor, relative, io) {
  // Validate each ancestor before examining a child. A link or special/permission error
  // blocks the path; none of those conditions can be mistaken for an absent file.
  let item = anchor;
  const parts = relative.split("/");
  for (const [index, part] of ["", ...parts].entries()) {
    if (part) item = path.join(item, part);
    try {
      const info = await io.lstat(item);
      if (info.isSymbolicLink() || !samePath(await io.realpath(item), item)) return "blocked";
      if (index < parts.length) {
        if (!info.isDirectory()) return "blocked";
      } else if (!info.isFile() || info.nlink !== 1) return "blocked";
    } catch (error) {
      return error.code === "ENOENT" ? "missing" : "blocked";
    }
  }
  return "present";
}

export async function localInventory({ root = here, includeOriginal = false, env = process.env, io = metadataOnly } = {}) {
  checkEnvironment(env);
  for (const key of ["PERSISTENCE", "AUTH_PROVIDER", "STORAGE_DRIVER"]) {
    if (env[key] && env[key].trim().toLowerCase() !== "local") {
      throw new Error("Local inventory requires an unset or local adapter selection. No cloud target was inspected.");
    }
  }
  const anchor = path.resolve(root);
  if (includeOriginal && (path.basename(anchor) !== "OneMed-plan-01" || path.basename(path.dirname(anchor)) !== "OneMed")) {
    throw new Error("The original-sibling probe is limited to the known OneMed checkout pair.");
  }
  // An alias of the current checkout must not be usable to visit its apparent sibling.
  try {
    const info = await io.lstat(anchor);
    if (!info.isDirectory() || info.isSymbolicLink() || !samePath(await io.realpath(anchor), anchor)) {
      throw new Error("redirection");
    }
  } catch {
    throw new Error("The checkout root must be an ordinary accessible directory, without redirection.");
  }
  const profiles = [];
  const probe = async (definition, base, prefix = "") => {
    const location = async relative => ({
      path: prefix + relative, status: await inspectPath(base, relative, io),
    });
    const database = await location(definition.db);
    const marker = definition.marker ? await location(definition.marker) : null;
    const baseline = database.status === "blocked" || marker?.status === "blocked" ? "blocked"
      : database.status === "present" && marker?.status === "present" ? "expected marker path present; contents and row origin unverified"
      : database.status === "missing" && marker?.status === "present" ? "incomplete: marker without database"
      : database.status === "missing" ? "no database at this path"
      : "no generation evidence verified";
    profiles.push({ profile: definition.id, database, ...(marker ? { marker } : {}), baseline, policy: definition.policy });
  };
  for (const profile of localProfiles) await probe(profile, anchor);
  if (includeOriginal) {
    await probe({ id: "original-checkout", db: "OneMed-main/data/local-db.json", policy: "mixed-or-unknown: keep in place" },
      path.dirname(anchor), "../");
  }
  return {
    mode: "local-metadata-only", inspected: "fixed path existence/type only; no file contents or directory listings",
    profiles, destructiveActions: [], rule,
  };
}

export function firebasePlan(project, env = process.env) {
  checkEnvironment(env);
  // An independent expected target is required even though this mode never makes a request.
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project ?? "") || project !== env.FIREBASE_PROJECT_ID
      || ["GOOGLE_CLOUD_PROJECT", "GCLOUD_PROJECT", "CLOUDSDK_CORE_PROJECT"].some(key => env[key] && env[key] !== project)) {
    throw new Error("Expected project must exactly match the explicitly set FIREBASE_PROJECT_ID and any other project selection.");
  }
  if (["FIRESTORE_EMULATOR_HOST", "FIREBASE_AUTH_EMULATOR_HOST", "FIREBASE_STORAGE_EMULATOR_HOST"].some(key => env[key])
      || (env.FIRESTORE_DATABASE_ID && env.FIRESTORE_DATABASE_ID !== "(default)")) {
    throw new Error("Ambiguous emulator or database selection; the offline plan only describes the default database.");
  }
  const paths = legacyCandidatePaths();
  const counts = {};
  for (const name of paths) {
    const collection = name.split("/")[0];
    counts[collection] = (counts[collection] || 0) + 1;
  }
  return {
    mode: "firebase-offline-plan", contactedFirebase: false, project, database: "(default)",
    source: legacySource, meaning: "possible source matches, not observed resources or proof of ownership",
    firestore: { exactPathCount: paths.length, counts, relativePaths: paths,
      readScope: "If separately authorized: exact document point reads only, with an explicit empty field mask.",
      retainOnly: ["aggregate counts: exists/missing/unknown", "creation/update time only if needed to compare a trusted seed receipt"],
    },
    auth: "Not inventoried. Do not list users or search by email. Only an independently proven UID, in the confirmed project/tenant, could be checked with an approved metadata-only read. Otherwise skip.",
    storage: "Not inventoried. No bucket, object name or generation is presumed. No listing or downloading.",
    excluded: ["audit trails", "MFA factors", "secrets, sessions and tokens", "generated IDs without a trusted receipt", "backups", "TTLs"],
    destructiveActions: [], rule,
  };
}

export async function runInventory(args, env = process.env) {
  if ((args.length === 1 || args.length === 2 && args[1] === "--include-original") && args[0] === "--local") {
    return localInventory({ includeOriginal: args.length === 2, env });
  }
  if (args.length === 2 && args[0] === "--firebase-plan") return firebasePlan(args[1], env);
  throw new Error(usage);
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try { console.log(JSON.stringify(await runInventory(process.argv.slice(2)), null, 2)); }
  catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
