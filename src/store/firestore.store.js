import { callCloudAi } from "../services/llm.service.js";
import { FieldPath } from "firebase-admin/firestore";
import { getDb } from "../config/firebase.js";
import { httpError } from "../utils/http-error.js";
import { env } from "../config/env.js";

/**
 * Firestore implementation of the persistence port. Mirrors the local store's
 * contract so services are storage-agnostic.
 *
 * Reads expose timestamps as ISO strings (matching the local adapter) while
 * writes keep native Date values so Firestore stores real timestamps.
 */

const ID_FIELD = "__id__";
const DEV_INDEX_SCAN_MAX = 500;

function normalizeOrderBy(orderBy) {
  const orders = Array.isArray(orderBy) ? [...orderBy] : orderBy ? [orderBy] : [];
  if (!orders.some(({ field }) => field === ID_FIELD)) {
    orders.push({ field: ID_FIELD, direction: orders.at(-1)?.direction || "asc" });
  }
  return orders;
}

function sortRecords(records, orders) {
  return records
    .filter((record) => orders.every(({ field }) => field === ID_FIELD || Object.hasOwn(record, field)))
    .sort((a, b) => {
      for (const { field, direction } of orders) {
        const left = field === ID_FIELD ? a.id : a[field];
        const right = field === ID_FIELD ? b.id : b[field];
        if (left === right) continue;
        const sign = left === null || (right !== null && left < right) ? -1 : 1;
        return direction === "desc" ? -sign : sign;
      }
      return 0;
    });
}

function toIso(value) {
  if (value && typeof value.toDate === "function") return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(toIso);
  if (value && typeof value === "object") {
    const out = {};
    for (const [key, item] of Object.entries(value)) out[key] = toIso(item);
    return out;
  }
  return value;
}

const toRecord = (snapshot) => ({ id: snapshot.id, ...toIso(snapshot.data()) });
function cleanForFirestore(value) {
  if (Array.isArray(value)) return value.map(cleanForFirestore);
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (item !== undefined) out[key] = cleanForFirestore(item);
    }
    return out;
  }
  return value;
}

const stripId = (data) => {
  const { id: _ignored, ...rest } = data ?? {};
  return cleanForFirestore(rest);
};

function orderByField(field) {
  return field === ID_FIELD ? FieldPath.documentId() : field;
}

const isNotFound = (error) => error?.code === 5 || error?.code === "not-found";
const isMissingIndex = (error) => [9, "failed-precondition"].includes(error?.code)
  && /requires (?:an? )?index/i.test(error?.message || "");
const topLevel = (data) => ({ mergeFields: Object.keys(data).map((field) => new FieldPath(field)) });

export function createFirestoreStore() {
  const db = getDb();

  return {
    kind: "firestore",

    async get(name, id) {
      if (!id) return null;
      const snapshot = await db.collection(name).doc(id).get();
      return snapshot.exists ? toRecord(snapshot) : null;
    },

    async getMany(name, ids) {
      if (ids.length === 0) return [];
      const collection = db.collection(name);
      const snapshots = await db.getAll(...ids.map((id) => collection.doc(id)));
      const found = new Map(snapshots.filter((snapshot) => snapshot.exists)
        .map((snapshot) => [snapshot.id, toRecord(snapshot)]));
      return ids.map((id) => found.has(id) ? structuredClone(found.get(id)) : null);
    },

    async set(name, id, data, { merge = false } = {}) {
      if (!id) throw new Error("set requires a document id");
      const clean = stripId(data);
      const ref = db.collection(name).doc(id);
      if (merge) {
        return db.runTransaction(async (tx) => {
          const before = await tx.get(ref);
          tx.set(ref, clean, topLevel(clean));
          return { id, ...toIso({ ...(before.exists ? before.data() : {}), ...clean }) };
        });
      }
      await ref.set(clean);
      return { id, ...toIso(clean) };
    },

    async add(name, data) {
      const clean = stripId(data);
      const ref = await db.collection(name).add(clean);
      return { id: ref.id, ...toIso(clean) };
    },

    async patchTogether(refs, compute) {
      const targets = refs.map(([name, id]) => db.collection(name).doc(id));
      return db.runTransaction(async (tx) => {
        const snapshots = await tx.getAll(...targets);
        const docs = snapshots.map((s) => s.exists ? toRecord(s) : null);
        const patches = compute(...docs);
        return docs.map((doc, i) => {
          if (!patches[i]) return doc;
          const patch = stripId(patches[i]);
          tx.set(targets[i], patch, topLevel(patch));
          return { id: targets[i].id, ...doc, ...toIso(patch) };
        });
      });
    },

    async update(name, id, data) {
      const ref = db.collection(name).doc(id);
      try {
        await ref.update(stripId(data));
      } catch (error) {
        if (isNotFound(error)) throw httpError(404, "Document not found");
        throw error;
      }
      return toRecord(await ref.get());
    },

    async delete(name, id) {
      const ref = db.collection(name).doc(id);
      const snapshot = await ref.get();
      if (!snapshot.exists) return false;
      await ref.delete();
      return true;
    },

    async vectorSearch(name, vector, { limit = 5, field = "embedding" } = {}) {
      if (env.llmDriver === "cloud" && name === "guidelineChunks") {
        const json = await callCloudAi("searchGuidelines", { embedding: vector, limit });
        return Array.isArray(json.chunks) ? json.chunks : [];
      }
      try {
        const snapshot = await db.collection(name).findNearest(field, vector, {
          limit,
          distanceMeasure: "COSINE",
        }).get();
        return snapshot.docs.map(toRecord);
      } catch {
        // No vector index yet: deterministic cosine fallback over the curated library.
        const snapshot = await db.collection(name).limit(500).get();
        const norm = Math.sqrt(vector.reduce((s, x) => s + x * x, 0)) || 1;
        return snapshot.docs.map(toRecord).map((doc) => {
          const v = Array.isArray(doc[field]) ? doc[field] : [];
          const vnorm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
          const score = v.length === vector.length ? vector.reduce((s, x, i) => s + x * v[i], 0) / (norm * vnorm) : 0;
          return { ...doc, score };
        }).filter((doc) => doc.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);
      }
    },

    async query(name, { where = [], orderBy = [], limit, startAfter } = {}) {
      const max = Number.isSafeInteger(limit) && limit >= 0 ? limit : undefined;
      if (max === 0) return { items: [], nextCursor: null };
      const collection = db.collection(name);
      let filtered = collection;
      for (const { field, op, value } of where) filtered = filtered.where(orderByField(field), op, value);
      const orders = normalizeOrderBy(orderBy);
      let query = filtered;
      for (const { field, direction } of orders) query = query.orderBy(orderByField(field), direction);
      if (max !== undefined) query = query.limit(max + 1);
      if (startAfter) {
        const cursor = await collection.doc(startAfter).get();
        if (cursor.exists) query = query.startAfter(cursor);
      }
      let items;
      try {
        items = (await query.get()).docs.map(toRecord);
      } catch (error) {
        if (env.isProduction || !isMissingIndex(error)) throw error;
        // Only a complete, bounded development result may be sorted locally.
        const { docs } = await filtered.limit(DEV_INDEX_SCAN_MAX + 1).get();
        if (docs.length > DEV_INDEX_SCAN_MAX) throw error;
        items = sortRecords(docs.map(toRecord), orders);
        if (startAfter) {
          const index = items.findIndex((record) => record.id === startAfter);
          if (index >= 0) items = items.slice(index + 1);
        }
      }
      const page = max === undefined ? items : items.slice(0, max);
      return { items: page, nextCursor: items.length > page.length ? page.at(-1)?.id ?? null : null };
    },
  };
}
