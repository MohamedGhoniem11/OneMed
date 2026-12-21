import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { firebasePlan, localInventory, runInventory } from "./fixture-inventory.mjs";
import { legacyCandidatePaths } from "./legacy-fixture-paths.mjs";

const root = path.resolve("virtual-fixture-lab", "OneMed", "OneMed-plan-01");
const original = path.join(path.dirname(root), "OneMed-main");
const cli = fileURLToPath(new URL("./fixture-inventory.mjs", import.meta.url));
const mockEnv = { NODE_ENV: "test", PERSISTENCE: "local", AUTH_PROVIDER: "local", STORAGE_DRIVER: "local" };

// Models separate seeded and mixed stores in memory. All payloads are opaque: the FS
// does not even expose a read/list/write/delete API. No temp directory or real DB is needed.
function fixtureFs() {
  const entries = new Map();
  const calls = [];
  const add = (name, type = "file", options = {}) => {
    const parent = path.dirname(name);
    if (parent !== name && !entries.has(parent)) add(parent, "directory");
    entries.set(name, { type, ...options });
  };
  add(root, "directory");
  const missing = () => Object.assign(new Error("not present"), { code: "ENOENT" });
  const io = new Proxy({
    async lstat(name) {
      calls.push(["lstat", name]);
      const v = entries.get(name);
      if (!v) throw missing();
      if (v.denied) throw Object.assign(new Error("not readable"), { code: "EACCES" });
      return { isFile: () => v.type === "file", isDirectory: () => v.type === "directory",
        isSymbolicLink: () => v.type === "link", nlink: v.nlink ?? 1 };
    },
    async realpath(name) {
      calls.push(["realpath", name]);
      if (!entries.has(name)) throw missing();
      return entries.get(name).destination ?? name;
    },
  }, { get(object, key) { assert.ok(Object.hasOwn(object, key), "Unexpected FS operation: " + String(key)); return object[key]; } });
  return { add, io, calls };
}
const inReview = rel => path.join(root, ...rel.split("/"));
const lookup = (report, profile) => report.profiles.find(row => row.profile === profile);

test("only fixed local paths; a configured DB, generated DB and later edits are never deletion evidence", async () => {
  const lab = fixtureFs();
  lab.add(inReview("data/local-db.json"), "file", { payload: "MIXED_PRIVATE_SENTINEL" });
  lab.add(inReview("data/main-development/data/local-db.json"), "file", { payload: "UNREVIEWED_CLINICAL_EDIT" });
  lab.add(inReview("data/main-development/.synthetic-initialized"), "file", { payload: "unexpected marker text, deliberately not read" });
  lab.add(inReview("data/uploads/private-file"), "file");
  lab.add(inReview("data/.jwt-secret"), "file");
  lab.add(path.join(original, "data", "local-db.json"), "file");
  const report = await localInventory({ root, includeOriginal: true, io: lab.io, env: mockEnv });
  assert.equal(lookup(report, "configured-default").database.status, "present");
  assert.equal(lookup(report, "legacy-development").marker.status, "present");
  assert.match(lookup(report, "legacy-development").baseline, /unverified/);
  assert.equal(lookup(report, "original-checkout").database.status, "present");
  assert.equal(lookup(report, "showcase-v2").database.status, "missing");
  assert.equal(lookup(report, "showcase-v3").database.status, "missing");
  assert.equal(lookup(report, "showcase-v4").database.status, "missing");
  assert.deepEqual(report.destructiveActions, []);
  assert.doesNotMatch(JSON.stringify(report), /MIXED_PRIVATE|CLINICAL_EDIT|marker text/);
  assert.ok(lab.calls.every(([, name]) => !name.includes("uploads") && !name.includes(".jwt-secret")));
});

test("orphan markers, hardlinks, non-regular paths and permission failures cannot indicate a pristine workspace", async () => {
  const lab = fixtureFs();
  lab.add(inReview("data/main-development/.synthetic-initialized"));
  lab.add(inReview("data/showcase-v2/.onemed-showcase-v2"), "file", { nlink: 2 });
  lab.add(inReview("data/showcase-v2/data/local-db.json"));
  lab.add(inReview("data/local-db.json"), "directory");
  lab.add(inReview("data/local-demo"), "directory", { denied: true });
  const report = await localInventory({ root, env: mockEnv, io: lab.io });
  assert.equal(lookup(report, "legacy-development").baseline, "incomplete: marker without database");
  assert.equal(lookup(report, "showcase-v2").baseline, "blocked");
  assert.equal(lookup(report, "configured-default").database.status, "blocked");
  assert.equal(lookup(report, "documented-custom-example").database.status, "blocked");
  assert.ok(!lookup(report, "original-checkout"));
});

test("symlinks, redirected ancestors, and sibling aliases block access before child paths", async () => {
  for (const [type, extra] of [["link", {}], ["directory", { destination: path.join(path.dirname(root), "elsewhere") }]]) {
    const lab = fixtureFs();
    lab.add(inReview("data"), type, extra);
    lab.add(original, type, extra);
    const report = await localInventory({ root, env: mockEnv, includeOriginal: true, io: lab.io });
    assert.ok(report.profiles.every(p => p.database.status === "blocked"));
    assert.ok(lab.calls.every(([, n]) => !n.endsWith("local-db.json")));
  }
});

test("an alias for the checkout itself cannot grant access to its apparent original sibling", async () => {
  const lab = fixtureFs();
  lab.add(root, "directory", { destination: path.join(path.dirname(root), "actual-target") });
  await assert.rejects(localInventory({ root, env: mockEnv, includeOriginal: true, io: lab.io }), /checkout root/);
  assert.ok(lab.calls.every(([, n]) => n === root));
});

test("production, cloud adapters and unknown sibling layouts are refused before FS access", async () => {
  const lab = fixtureFs();
  for (const env of [{ NODE_ENV: " PRODUCTION " }, { PERSISTENCE: "firestore" }, { AUTH_PROVIDER: "firebase" }, { STORAGE_DRIVER: "firebase" }]) {
    await assert.rejects(localInventory({ root, env, io: lab.io }));
  }
  await assert.rejects(localInventory({ root: path.dirname(root), env: mockEnv, includeOriginal: true, io: lab.io }));
  assert.equal(lab.calls.length, 0);
});

test("pinned cloud roster is finite, describes no mutation, and excludes capabilities, audit and MFA", () => {
  const project = "demo-onemed-inventory";
  const env = { NODE_ENV: "test", FIREBASE_PROJECT_ID: project, FIREBASE_API_KEY: "DO_NOT_PRINT" };
  const report = firebasePlan(project, env);
  assert.equal(report.contactedFirebase, false);
  assert.equal(report.firestore.counts.users, 12);
  assert.equal(report.firestore.counts.consents, 26);
  assert.equal(report.firestore.counts.records, 23);
  const paths = legacyCandidatePaths();
  assert.equal(paths.length, new Set(paths).size);
  assert.equal(report.firestore.exactPathCount, paths.length);
  assert.ok(paths.every(ref => /^[A-Za-z]+\/[a-z0-9_]+$/.test(ref)));
  assert.ok(paths.every(ref => !/^(?:accessLog|userMfa|sessions|nfcTokens|emergencyQr|backups)\//.test(ref)));
  assert.ok(paths.includes("prescriptions/rx_demo_fulfilled"));
  assert.deepEqual(report.destructiveActions, []);
  assert.doesNotMatch(JSON.stringify(report), /DO_NOT_PRINT/);
});

test("no implicit project, default-database override, prod, alternate project or emulator", () => {
  const project = "demo-onemed-inventory";
  for (const env of [{}, { FIREBASE_PROJECT_ID: project, NODE_ENV: "production" }, { FIREBASE_PROJECT_ID: "some-other-site" },
    { FIREBASE_PROJECT_ID: project, GCLOUD_PROJECT: "a-different-site" }, { FIREBASE_PROJECT_ID: project, FIRESTORE_EMULATOR_HOST: "localhost:8080" },
    { FIREBASE_PROJECT_ID: project, FIRESTORE_DATABASE_ID: "other" }]) {
    assert.throws(() => firebasePlan(project, env));
  }
  for (const bad of ["*", "demo/../real", "demo-", "user@example.org"]) {
    assert.throws(() => firebasePlan(bad, { FIREBASE_PROJECT_ID: bad }));
  }
});

test("the binary exposes only read-only modes; no wildcard, input file, recursive, or apply option", async () => {
  for (const argv of [[], ["--apply"], ["--local", "../"], ["--local", "--apply"], ["--include-original"],
    ["--firebase-plan", "demo-onemed-inventory", "--apply"]]) {
    await assert.rejects(runInventory(argv, mockEnv), /Usage/);
  }
  const child = spawnSync(process.execPath, [cli, "--firebase-plan", "demo-onemed-inventory"], {
    // The child only needs system process paths, no provider credentials or inherited NODE_OPTIONS.
    env: { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => /^(?:path|systemroot|windir|temp|tmp)$/i.test(name))),
      NODE_ENV: "test", FIREBASE_PROJECT_ID: "demo-onemed-inventory" },
    encoding: "utf8", windowsHide: true,
  });
  assert.equal(child.status, 0, child.stderr);
  assert.equal(JSON.parse(child.stdout).mode, "firebase-offline-plan");
});
