/**
 * Initialize an empty, dedicated showcase only. Run by the development launcher
 * in a separate, sanitized process. No dotenv, remote target, in-place reseed,
 * account migration, external notification, real OTP, or target CLI override.
 */
import fs from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildShowcase } from "./fixtures/showcase-dataset.mjs";
import { SHOWCASE_LOGINS } from "./fixtures/showcase-local-logins.mjs";
import { SHOWCASE_DIRECTORY, SHOWCASE_SEED_RUN_ID } from "./fixtures/showcase-version.mjs";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const refused = (detail) => Object.assign(new Error("Showcase seed refused: " + detail), { code: "SHOWCASE_REFUSED" });
const same = (a, b) => path.relative(a, b) === "";
const existing = async (p) => {
  try { return await fs.lstat(p); } catch (e) { if (e.code === "ENOENT") return null; throw e; }
};

async function exactDirectory(dir) {
  const stats = await existing(dir);
  if (!stats?.isDirectory() || stats.isSymbolicLink() || !same(dir, await fs.realpath(dir))) throw refused("unexpected or linked workspace.");
}

// Check the target before importing any application configuration or adapter.
export async function freshTarget(e) {
  if (e.ONEMED_SHOWCASE !== "1" || !["development", "test"].includes(e.NODE_ENV)
      || !["localhost", "127.0.0.1", "::1"].includes(e.HOST) || e.PERSISTENCE !== "local"
      || e.AUTH_PROVIDER !== "local" || e.STORAGE_DRIVER !== "local" || e.MFA_ENABLED !== "false"
      || e.LLM_DRIVER !== "direct" || e.FIREBASE_PHONE_AUTH !== "false" || e.AUTH_OTP_DEV_DELIVERY !== "false") {
    throw refused("the isolated local showcase profile is required.");
  }
  if (Object.entries(e).some(([key, value]) => value && (
    /^(?:FIREBASE_(?!PHONE_AUTH$)|FIRESTORE_|GCLOUD_|GOOGLE_CLOUD_|GEMINI_(?:API_KEY|ACCESS_TOKEN)$|CLOUD_AI_SHARED_TOKEN$|FUNCTIONS_BASE_URL$|STORAGE_EMULATOR_HOST$|K_SERVICE$|FUNCTION_TARGET$|VERCEL$)/i.test(key)))) {
    throw refused("provider or hosted settings are not allowed.");
  }
  if (!e.LOCAL_DATA_DIR || !path.isAbsolute(e.LOCAL_DATA_DIR)) throw refused("an explicit showcase directory is required.");
  const data = path.resolve(e.LOCAL_DATA_DIR);
  const work = path.dirname(data);
  const temp = await fs.realpath(tmpdir());
  const owned = same(data, path.join(root, "data", SHOWCASE_DIRECTORY, "data"));
  const scratch = path.basename(data) === "data" && same(path.dirname(work), temp)
    && /^onemed-showcase-[a-zA-Z0-9]{6}$/.test(path.basename(work));
  if (!owned && !scratch) throw refused("unexpected data directory.");
  // A launcher may explicitly point ADC at this one nonexistent sentinel; never
  // accept an external credentials path or consult the configured .env.
  const sentinel = path.join(work, ".no-service-account");
  if ((e.GOOGLE_APPLICATION_CREDENTIALS && (!path.isAbsolute(e.GOOGLE_APPLICATION_CREDENTIALS)
        || !same(path.resolve(e.GOOGLE_APPLICATION_CREDENTIALS), sentinel))) || await existing(sentinel)) {
    throw refused("unexpected credential reference.");
  }
  await exactDirectory(work);
  const freshEntries = new Set(["data", ".onemed-showcase-running"]);
  if ((await fs.readdir(work)).some(name => !freshEntries.has(name))) {
    throw refused("workspace is not an empty, uninitialized showcase.");
  }
  if (await existing(data)) {
    await exactDirectory(data);
    if ((await fs.readdir(data)).length) throw refused("data directory is not empty; no existing store is modified.");
  }
  return { data, work, sentinel };
}

async function populate(staging) {
  const [{ env }, { getStore }, { createLocalIdp }, { FIRST_AID_GUIDELINES },
    { prepareGuidelineRows }, { offlineEmbedding, llmMode }] = await Promise.all([
    import("../src/config/env.js"), import("../src/store/index.js"), import("../src/auth/local.idp.js"),
    import("../src/data/first-aid-guidelines.js"), import("./seed-guidelines.mjs"), import("../src/services/llm.service.js"),
  ]);
  const store = getStore();
  if (env.isProduction || env.firebaseConfigured || env.storageDriver !== "local" || env.authProvider !== "local"
      || llmMode() !== "offline" || store.kind !== "local" || !same(store.file, path.join(staging, "local-db.json"))) {
    throw refused("the application is not isolated.");
  }
  const { generation, asOf, rows, people } = buildShowcase();
  const local = createLocalIdp();
  const login = new Map(SHOWCASE_LOGINS.map(person => [person.uid, person.password]));
  for (const person of people) {
    await local.createUser({ uid: person.uid, email: person.email, displayName: person.name,
      password: login.get(person.uid) ?? randomBytes(32).toString("hex") });
    await local.setCustomUserClaims(person.uid, { role: person.role });
  }
  // Guidelines are shared application content, not new medical facts. Reuse
  // the existing reviewed-by-policy process and keep the review status pending.
  const guides = await prepareGuidelineRows(FIRST_AID_GUIDELINES, { model: "offline-256", dimensions: 256 },
    async (texts) => texts.map(offlineEmbedding));
  for (const { id, ...guide } of guides) rows.push(["guidelineChunks", id, guide]);
  const counts = {};
  for (const [collection] of rows) counts[collection] = (counts[collection] || 0) + 1;
  rows.push(["seedRuns", SHOWCASE_SEED_RUN_ID, { generation, asOf, counts }]);
  for (let offset = 0; offset < rows.length; offset += 80) {
    const batch = rows.slice(offset, offset + 80);
    await store.patchTogether(batch.map(([kind, id]) => [kind, id]), (...previous) => {
      if (previous.some(Boolean)) throw refused("fixture ID collision.");
      return batch.map(([, , row]) => row);
    });
  }
  return { generation, asOf, counts };
}

async function main() {
  if (process.argv.length !== 2) throw refused("target overrides are not accepted.");
  const { data, work, sentinel } = await freshTarget(process.env);
  if (!(await existing(data))) await fs.mkdir(data, { mode: 0o700 });
  await exactDirectory(data);
  const staging = await fs.mkdtemp(path.join(data, ".building-"));
  const source = path.join(staging, "local-db.json");
  const destination = path.join(data, "local-db.json");
  try {
    // Only this subprocess sees the staging directory. No API reads a partial
    // database. The exclusive hard link fails instead of replacing a winner.
    process.env.LOCAL_DATA_DIR = staging;
    process.env.GOOGLE_APPLICATION_CREDENTIALS = sentinel;
    const report = await populate(staging);
    await exactDirectory(work); await exactDirectory(data); await exactDirectory(staging);
    if ((await fs.readdir(data)).some(name => name !== path.basename(staging))) throw refused("target changed before publication.");
    await fs.link(source, destination);
    console.log(JSON.stringify(report));
  } finally {
    // Delete only this process's scratch file, never a pre-existing database
    // or an unverified directory tree. A failed publish preserves the target.
    await exactDirectory(staging);
    await fs.unlink(source).catch(error => { if (error.code !== "ENOENT") throw error; });
    await fs.rmdir(staging);
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => {
    console.error(error.code === "SHOWCASE_REFUSED" ? error.message : "Could not initialize the local showcase. No existing database was reset.");
    process.exitCode = 1;
  });
}
