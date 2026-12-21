import crypto from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import { httpError } from "../utils/http-error.js";

/**
 * Real file-backed persistence implementing the same contract as the Firestore
 * adapter. Used for offline demos and CI when no cloud credentials exist.
 *
 * Guarantees:
 * - writes are atomic (temp file + rename) and serialized;
 * - a corrupt database file is reported, never silently truncated;
 * - reads return deep copies, so callers cannot mutate the store in memory.
 */

const DB_VERSION = 1;
const ID_FIELD = "__id__";
const OPS = new Set(["==", "!=", ">", ">=", "<", "<=", "in", "not-in", "array-contains"]);

const isPlainObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

function serialize(value) {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(serialize);
  if (isPlainObject(value)) {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (item !== undefined) out[key] = serialize(item);
    }
    return out;
  }
  return value;
}

function compare(left, right) {
  if (left === right) return 0;
  if (left === undefined || left === null) return -1;
  if (right === undefined || right === null) return 1;
  if (typeof left === "number" && typeof right === "number") return left - right;
  return left < right ? -1 : 1;
}

function matches(doc, { field, op, value }) {
  if (field !== ID_FIELD && !Object.hasOwn(doc, field)) return false;
  const actual = field === ID_FIELD ? doc.id : doc[field];
  switch (op) {
    case "==":
      return actual === value;
    case "!=":
      return actual !== value;
    case ">":
      return compare(actual, value) > 0;
    case ">=":
      return compare(actual, value) >= 0;
    case "<":
      return compare(actual, value) < 0;
    case "<=":
      return compare(actual, value) <= 0;
    case "in":
      return Array.isArray(value) && value.includes(actual);
    case "not-in":
      return Array.isArray(value) && !value.includes(actual);
    case "array-contains":
      return Array.isArray(actual) && actual.includes(value);
    default:
      throw new Error(`Unsupported query operator: ${op}`);
  }
}

function normalizeWhere(where) {
  if (!Array.isArray(where)) return [];
  return where.map((clause) => {
    if (!clause || typeof clause.field !== "string" || !OPS.has(clause.op)) {
      throw new Error("Invalid where clause");
    }
    return { ...clause, value: serialize(clause.value) };
  });
}

function normalizeOrderBy(orderBy) {
  const list = Array.isArray(orderBy) ? orderBy : orderBy ? [orderBy] : [];
  const orders = list.map((clause) => {
    if (!clause || typeof clause.field !== "string") throw new Error("Invalid orderBy clause");
    return { field: clause.field, direction: clause.direction === "desc" ? "desc" : "asc" };
  });
  if (!orders.some((clause) => clause.field === ID_FIELD)) {
    orders.push({ field: ID_FIELD, direction: orders.at(-1)?.direction || "asc" });
  }
  return orders;
}

export function createLocalStore({ dataDir, file } = {}) {
  if (!dataDir) throw new Error("createLocalStore requires a dataDir");
  const directory = path.resolve(dataDir);
  const dbFile = file ? path.resolve(file) : path.join(directory, "local-db.json");

  let loaded;
  let writeQueue = Promise.resolve();

  async function readStore() {
    let contents;
    try {
      contents = await fsp.readFile(dbFile, "utf8");
    } catch (error) {
      if (error.code === "ENOENT") return { version: DB_VERSION, collections: {} };
      throw error;
    }
    let parsed;
    try {
      parsed = JSON.parse(contents);
    } catch {
      throw new Error("Local database is not valid JSON; refusing to overwrite data.");
    }
    if (!isPlainObject(parsed) || !isPlainObject(parsed.collections)) {
      throw new Error("Local database has an unsupported shape; refusing to overwrite data.");
    }
    return parsed;
  }

  function load() {
    if (!loaded) {
      loaded = readStore().catch((error) => {
        loaded = undefined;
        throw error;
      });
    }
    return loaded;
  }

  function collection(db, name, create = false) {
    if (!Object.hasOwn(db.collections, name)) {
      if (!create) return {};
      db.collections[name] = {};
    }
    const entries = db.collections[name];
    if (!isPlainObject(entries)) throw new Error("Local database has an invalid collection.");
    return entries;
  }

  async function persist(db) {
    await fsp.mkdir(path.dirname(dbFile), { recursive: true });
    const tmp = `${dbFile}.${process.pid}.${crypto.randomUUID()}.tmp`;
    let owned = false;
    try {
      const handle = await fsp.open(tmp, "wx", 0o600);
      owned = true;
      try {
        await handle.writeFile(JSON.stringify(db, null, 2), "utf8");
      } finally {
        await handle.close();
      }
      for (let attempt = 0; ; attempt++) {
        try {
          await fsp.rename(tmp, dbFile);
          owned = false;
          break;
        } catch (error) {
          const temporarilyLocked = ["EPERM", "EBUSY", "EACCES"].includes(error.code);
          if (!temporarilyLocked || attempt >= 5) throw error;
          await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)));
        }
      }
    } finally {
      if (owned) {
        // Preserve the original write error; leftovers stay access-restricted.
        await fsp.unlink(tmp).catch(() => {});
      }
    }
  }

  // Serialize the entire mutation, publish only an atomically written snapshot,
  // and do not poison future operations when an individual write fails.
  function write(change) {
    const pending = writeQueue.then(async () => {
      const draft = structuredClone(await load());
      const { value, changed } = change(draft);
      if (changed) {
        await persist(draft);
        loaded = Promise.resolve(draft);
      }
      return value;
    });
    writeQueue = pending.catch(() => {});
    return pending;
  }

  const toRecord = (id, data) => structuredClone({ id, ...data });
  const getRecord = (entries, id) => id && Object.hasOwn(entries, id) ? toRecord(id, entries[id]) : null;
  const stripId = (data) => {
    const { id: _ignored, ...rest } = data ?? {};
    return serialize(rest);
  };

  return {
    kind: "local",
    file: dbFile,

    async get(name, id) {
      return getRecord(collection(await load(), name), id);
    },

    async getMany(name, ids) {
      const entries = collection(await load(), name);
      return ids.map((id) => getRecord(entries, id));
    },

    async set(name, id, data, { merge = false } = {}) {
      if (!id) throw new Error("set requires a document id");
      const payload = stripId(data);
      return write((db) => {
        const entries = collection(db, name, true);
        const prior = Object.hasOwn(entries, id) ? entries[id] : {};
        entries[id] = merge ? { ...prior, ...payload } : payload;
        return { changed: true, value: toRecord(id, entries[id]) };
      });
    },

    async add(name, data) {
      return this.set(name, crypto.randomUUID(), data);
    },

    async patchTogether(refs, compute) {
      return write((db) => {
        const docs = refs.map(([name, id]) => getRecord(collection(db, name), id));
        const patches = compute(...docs);
        const value = docs.map((doc, i) => {
          if (!patches[i]) return doc;
          const [name, id] = refs[i];
          const entries = collection(db, name, true);
          entries[id] = { ...entries[id], ...stripId(patches[i]) };
          return toRecord(id, entries[id]);
        });
        return { changed: patches.some(Boolean), value };
      });
    },

    async update(name, id, data) {
      const payload = stripId(data);
      return write((db) => {
        const entries = collection(db, name);
        if (!Object.hasOwn(entries, id)) throw httpError(404, "Document not found");
        entries[id] = { ...entries[id], ...payload };
        return { changed: true, value: toRecord(id, entries[id]) };
      });
    },

    async delete(name, id) {
      return write((db) => {
        const entries = collection(db, name);
        const found = Object.hasOwn(entries, id);
        if (found) delete entries[id];
        return { changed: found, value: found };
      });
    },

    async vectorSearch(name, vector, { limit = 5 } = {}) {
      const { items } = await this.query(name, { limit: 1000 });
      const norm = Math.sqrt(vector.reduce((s, x) => s + x * x, 0)) || 1;
      const scored = items.map((doc) => {
        const v = Array.isArray(doc.embedding) ? doc.embedding : [];
        const vnorm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
        const score = v.length === vector.length
          ? vector.reduce((s, x, i) => s + x * (v[i] || 0), 0) / (norm * vnorm) : 0;
        return { ...doc, score };
      }).filter((doc) => doc.score > 0).sort((a, b) => b.score - a.score);
      return scored.slice(0, limit);
    },

    async query(name, { where = [], orderBy = [], limit, startAfter } = {}) {
      const coll = collection(await load(), name);
      const clauses = normalizeWhere(where);
      const orders = normalizeOrderBy(orderBy);
      let items = Object.entries(coll).map(([id, data]) => ({ id, ...data }));

      for (const clause of clauses) items = items.filter((doc) => matches(doc, clause));

      items = items.filter((doc) => orders.every(({ field }) => field === ID_FIELD || Object.hasOwn(doc, field)));
      items.sort((a, b) => {
        for (const { field, direction } of orders) {
          const left = field === ID_FIELD ? a.id : a[field];
          const right = field === ID_FIELD ? b.id : b[field];
          const result = compare(left, right);
          if (result !== 0) return direction === "desc" ? -result : result;
        }
        return 0;
      });

      if (startAfter) {
        const index = items.findIndex((doc) => doc.id === startAfter);
        if (index >= 0) items = items.slice(index + 1);
      }

      const max = Number.isSafeInteger(limit) && limit >= 0 ? limit : items.length;
      const page = items.slice(0, max);
      const nextCursor = items.length > max ? page.at(-1)?.id ?? null : null;
      return { items: page.map((doc) => structuredClone(doc)), nextCursor };
    },
  };
}
