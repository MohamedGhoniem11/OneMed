import { randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SHOWCASE_DIRECTORY, SHOWCASE_VERSION } from "./fixtures/showcase-version.mjs";
import { refreshShowcaseLabels } from "./showcase-label-refresh.mjs";
const projectRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

export const markerName = ".onemed-" + SHOWCASE_DIRECTORY;
export const markerText = "OneMed synthetic showcase v" + SHOWCASE_VERSION + "\n";
const lockName = ".onemed-showcase-running";
const unsafe = message => Error(message + " The existing data was not reset; try --temporary for a fresh showcase.");
function directory(target) {
  try { mkdirSync(target, { mode: 0o700 }); } catch (e) { if (e.code !== "EEXIST") throw e; }
  const stat = lstatSync(target);
  if (stat.isSymbolicLink() || !stat.isDirectory() || path.relative(target, realpathSync(target)) !== "") throw unsafe("A showcase directory redirects elsewhere.");
}
function plainTree(target) {
  const stat = lstatSync(target);
  if (stat.isSymbolicLink() || (!stat.isFile() && !stat.isDirectory()) || (stat.isFile() && stat.nlink !== 1)) throw unsafe("Showcase storage contains a redirect, shared file, or special entry.");
  if (stat.isDirectory()) for (const entry of readdirSync(target)) plainTree(path.join(target, entry));
}

export function newShowcaseLocation(temporary) {
  if (temporary) {
    const parent = realpathSync(tmpdir());
    return { work: mkdtempSync(path.join(parent, "onemed-showcase-")), temporary: true, parent };
  }
  const parent = path.join(realpathSync(projectRoot), "data");
  directory(parent);
  const work = path.join(parent, SHOWCASE_DIRECTORY);
  directory(work);
  return { work, temporary: false, parent };
}

// Fixed development storage is never an eligible directory for configured services.
// Check existing path aliases without opening databases, uploads or backups.
export function usesShowcaseLocation(env, root = projectRoot) {
  const resolveExisting = input => {
    let cursor = input;
    const rest = [];
    while (!existsSync(cursor)) {
      const parent = path.dirname(cursor);
      if (cursor === parent) break;
      rest.unshift(path.basename(cursor)); cursor = parent;
    }
    return path.resolve(realpathSync(cursor), ...rest);
  };
  // Older generations remain private even after the launcher stops using them.
  const dataRoot = path.join(realpathSync(root), "data");
  const reservedPaths = ["showcase-v2", "showcase-v3", SHOWCASE_DIRECTORY].map(name => path.join(dataRoot, name));
  return ["LOCAL_DATA_DIR", "UPLOAD_DIR", "BACKUP_DIR"].some(k => {
    if (!env[k]?.trim()) return false;
    const target = path.resolve(root, env[k].trim());
    // No file or directory on a network share is inspected by the launcher.
    if (/^[\\/]{2}/.test(target)) return false;
    const inside = (base, value) => {
      const rel = path.relative(base, value);
      return rel === "" || (!rel.startsWith(".." + path.sep) && rel !== ".." && !path.isAbsolute(rel));
    };
    if (reservedPaths.some(base => inside(base, target))) return true;
    const resolved = resolveExisting(target);
    return reservedPaths.some(base => inside(resolveExisting(base), resolved));
  });
}

export function acquireShowcase(location) {
  const { work } = location;
  const names = readdirSync(work);
  if (names.includes(lockName)) throw unsafe("Another showcase launch or its lock is present. Stop the owning launcher before reusing this workspace.");
  let initialized = false;
  if (names.length) {
    if (!names.includes(markerName)) throw unsafe("The showcase directory is not empty and has no ownership marker.");
    plainTree(work);
    const mark = path.join(work, markerName), db = path.join(work, "data", "local-db.json");
    if (lstatSync(mark).size !== Buffer.byteLength(markerText) || readFileSync(mark, "utf8") !== markerText ||
        !existsSync(db) || !lstatSync(db).isFile() || existsSync(path.join(work, ".no-service-account"))) throw unsafe("The existing showcase marker or store could not be verified.");
    initialized = true;
  }
  const lock = path.join(work, lockName), nonce = randomUUID();
  try { writeFileSync(lock, nonce, { flag: "wx", mode: 0o600 }); }
  catch { throw unsafe("The showcase workspace is already in use or cannot be locked."); }
  return {
    initialized,
    refreshLabels() {
      if (!initialized || lstatSync(lock).isSymbolicLink() || readFileSync(lock, "utf8") !== nonce) throw unsafe("The initialized showcase lease could not be verified.");
      return refreshShowcaseLabels(path.join(work, "data"));
    },
    markReady() {
      const db = path.join(work, "data", "local-db.json");
      if (!existsSync(db) || !lstatSync(db).isFile() || lstatSync(db).isSymbolicLink()) throw unsafe("The new synthetic store was not created.");
      writeFileSync(path.join(work, markerName), markerText, { flag: "wx", mode: 0o600 });
    },
    close() {
      if (lstatSync(lock).isSymbolicLink() || readFileSync(lock, "utf8") !== nonce) throw unsafe("The showcase lock changed.");
      unlinkSync(lock);
      if (!location.temporary) return;
      const resolved = realpathSync(work);
      if (resolved !== work || path.dirname(resolved) !== location.parent || !/^onemed-showcase-[A-Za-z0-9]+$/.test(path.basename(resolved))) throw unsafe("The temporary showcase path changed.");
      rmSync(resolved, { recursive: true, force: true });
    },
  };
}
