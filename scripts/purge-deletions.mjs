/** Run only against an explicitly confirmed disposable synthetic database. */
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { DELETION_AUDIT_TYPE, purgeSyntheticRequest } from "../src/services/deletion.service.js";
import { SYNTHETIC } from "./seed.mjs";

function isSamePath(left, right) {
  return path.relative(left, right) === "";
}

export async function verifySyntheticErasureTarget(directory, env, fileSystem = fs) {
  if (env.isProduction || env.persistence !== "local" || env.authProvider !== "local" || env.storageDriver !== "local") {
    throw new Error("An explicit local-only synthetic target is required.");
  }
  const selected = path.resolve(directory);
  if (!isSamePath(selected, env.localDataDir) || !isSamePath(path.dirname(selected), path.join(env.projectRoot, "data"))
      || !/^erasure-sandbox-[a-zA-Z0-9_-]+$/.test(path.basename(selected))
      || !isSamePath(path.join(selected, "uploads"), env.uploadDir)) {
    throw new Error("Configure a dedicated erasure-sandbox data folder and its own upload directory.");
  }
  const dbFile = path.join(selected, "local-db.json");
  if (!isSamePath(await fileSystem.realpath(selected), selected) || !isSamePath(await fileSystem.realpath(dbFile), dbFile)
      || !(await fileSystem.stat(dbFile)).isFile()) {
    throw new Error("The selected synthetic database must be an ordinary, existing local file.");
  }
  return selected;
}

export function parseErasureArgs(args) {
  const [confirmation, directory, requestId, patientId, ...extra] = args;
  return confirmation === "--confirm-synthetic-erasure" && directory && requestId && patientId && !extra.length
    ? { directory, requestId, patientId }
    : null;
}

async function main() {
  const parsed = parseErasureArgs(process.argv.slice(2));
  if (!parsed) {
    console.error("Usage: npm run purge:deletions -- --confirm-synthetic-erasure <data-dir> <request-id> <fixture-patient-id>");
    process.exitCode = 1;
    return;
  }
  const { directory, requestId, patientId } = parsed;
  const fixture = SYNTHETIC.users.find((user) => user.role === "patient" && user.uid === patientId);
  if (!fixture) throw new Error("The requested subject is not a supported seed fixture.");
  const { env } = await import("../src/config/env.js");
  const selected = await verifySyntheticErasureTarget(directory, env);
  const [{ getStore }, { getIdp }, { appendAudit, auditReference }, { deleteEncryptedFile }] = await Promise.all([
    import("../src/store/index.js"), import("../src/auth/index.js"),
    import("../src/services/audit.service.js"), import("../src/services/file-storage.service.js"),
  ]);
  // Use only an offline disposable store; a running API caches its own JSON
  // state independently. This lock serializes purge workers for this folder.
  const lock = path.join(selected, ".one-med-erasure.lock");
  const handle = await fs.open(lock, "wx");
  let outcome;
  try {
    outcome = await purgeSyntheticRequest({
      store: getStore(),
      requestId,
      expectedPatientId: fixture.uid,
      expectedEmail: fixture.email,
      deleteOriginal: (upload) => deleteEncryptedFile(upload),
      removeIdentity: (id) => getIdp().deleteUser(id),
      appendAudit,
      auditResourceRef: (id) => auditReference("resource:" + DELETION_AUDIT_TYPE, id),
    });
  } finally {
    try { await handle.close(); } finally { await fs.unlink(lock); }
  }
  console.log(outcome.status === "completed" ? "Synthetic erasure completed." : "Synthetic erasure was already completed.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(() => {
    console.error("Synthetic erasure was not confirmed by this command. Check the target, request, and lock before retrying.");
    process.exitCode = 1;
  });
}
