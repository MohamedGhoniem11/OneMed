import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { FieldPath } from "firebase-admin/firestore";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLocalStore } from "../../src/store/local.store.js";
import { createFirestoreStore } from "../../src/store/firestore.store.js";
import { getDb } from "../../src/config/firebase.js";

vi.mock("../../src/config/firebase.js", () => ({ getDb: vi.fn() }));

const byId = FieldPath.documentId();
const isId = (field) => field instanceof FieldPath && field.isEqual(byId);
const copy = (value) => structuredClone(value);

function buildFake() {
  const rows = new Map();
  const reads = [];
  const fault = {};
  const snapshot = (id) => ({
    id, exists: rows.has(id), data: () => copy(rows.get(id)),
  });
  const value = (id, field) => isId(field) ? id : rows.get(id)?.[field];
  function ref(id) {
    return {
      id,
      get: async () => snapshot(id),
      set: async (data, options) =>
        rows.set(id, copy(options?.mergeFields ? { ...rows.get(id), ...data } : data)),
    };
  }

  function query({ filters = [], order = [], limit, after } = {}) {
    return {
      doc: ref,
      where: (field, op, value) => query({ filters: [...filters, [field, op, value]], order, limit, after }),
      orderBy: (field, direction) => query({ filters, order: [...order, [field, direction]], limit, after }),
      limit: (max) => query({ filters, order, limit: max, after }),
      startAfter: (snap) => query({ filters, order, limit, after: snap.id }),
      get: async () => {
        reads.push({ filters, order, limit, after });
        if (order.length && fault.ordered) throw fault.ordered;
        let ids = [...rows.keys()]
          .filter((id) => filters.every(([field, op, expected]) => op === "==" && value(id, field) === expected))
          .filter((id) => order.every(([field]) => value(id, field) !== undefined));
        ids.sort((a, b) => {
          for (const [field, direction] of order) {
            const left = value(a, field);
            const right = value(b, field);
            const sign = left === right ? 0 : left < right ? -1 : 1;
            if (sign) return direction === "desc" ? -sign : sign;
          }
          return 0;
        });
        if (after && ids.includes(after)) ids = ids.slice(ids.indexOf(after) + 1);
        return { docs: (limit === undefined ? ids : ids.slice(0, limit)).map(snapshot) };
      },
    };
  }

  const writes = [];
  const api = {
    collection: () => query(),
    // Simulate a provider response in a different order from the input refs.
    getAll: async (...refs) => refs.toReversed().map(({ id }) => snapshot(id)),
    runTransaction: async (callback) => {
      const queued = [];
      const value = await callback({
        get: (ref) => ref.get(),
        getAll: (...refs) => Promise.all(refs.map((ref) => ref.get())),
        set: (ref, data, options) => {
          writes.push(options);
          queued.push([ref, data, options]);
        },
      });
      for (const [ref, data, options] of queued) await ref.set(data, options);
      return value;
    },
  };
  return { api, reads, writes, rows, fault };
}

const tempRoot = fs.realpathSync(os.tmpdir());
let temp;
let local;
let fake;
let firestore;

beforeEach(() => {
  temp = fs.mkdtempSync(path.join(tempRoot, "onemed-adapters-"));
  local = createLocalStore({ dataDir: temp });
  fake = buildFake();
  getDb.mockReturnValue(fake.api);
  firestore = createFirestoreStore();
});

afterEach(() => {
  const resolved = fs.realpathSync(temp);
  if (path.dirname(resolved) !== tempRoot || !path.basename(resolved).startsWith("onemed-adapters-")) {
    throw new Error("Unexpected adapter-test directory");
  }
  fs.rmSync(resolved, { recursive: true, force: true });
});

async function populate() {
  for (const [id, data] of [
    ["d", { group: "b", rank: 4 }],
    ["b", { group: "a", rank: 3, updatedAt: new Date("2026-01-01") }],
    ["c", { group: "a", rank: 3 }],
    ["a", { group: "a", rank: 1 }],
    ["x", { group: "a" }],
  ]) {
    await local.set("items", id, data);
    await firestore.set("items", id, data);
  }
}

describe("local and Firestore adapter contract (no live SDK writes)", () => {
  it("uses sentinel rows for ordered and unordered cursor pagination and stable sort ties", async () => {
    await populate();
    const sorted = {
      where: [{ field: "group", op: "==", value: "a" }],
      orderBy: [{ field: "rank", direction: "desc" }],
      limit: 2,
    };
    const ordered = await firestore.query("items", sorted);
    expect(ordered).toEqual(await local.query("items", sorted));
    expect(ordered.items.map(({ id }) => id)).toEqual(["c", "b"]);
    expect(ordered.nextCursor).toBe("b");
    expect(fake.reads.at(-1).limit).toBe(3);
    expect(fake.reads.at(-1).order.at(-1)).toEqual([FieldPath.documentId(), "desc"]);
    const orderedLast = await firestore.query("items", { ...sorted, startAfter: "b", limit: 1 });
    expect(orderedLast).toEqual(await local.query("items", { ...sorted, startAfter: "b", limit: 1 }));
    expect(orderedLast.items.map(({ id }) => id)).toEqual(["a"]);
    expect(orderedLast.nextCursor).toBeNull();

    const first = await firestore.query("items", { limit: 3 });
    expect(first).toEqual(await local.query("items", { limit: 3 }));
    expect(first.items.map(({ id }) => id)).toEqual(["a", "b", "c"]);
    expect(first.nextCursor).toBe("c");
    expect(fake.reads.at(-1).limit).toBe(4);
    expect(await firestore.query("items", { startAfter: first.nextCursor, limit: 2 }))
      .toEqual(await local.query("items", { startAfter: first.nextCursor, limit: 2 }));
    expect(fake.reads.at(-1).after).toBe("c");
  });

  it("returns batched results in caller order including missing rows and supports top-level updates", async () => {
    await populate();
    expect(await firestore.getMany("items", ["b", "missing", "a"]))
      .toEqual(await local.getMany("items", ["b", "missing", "a"]));
    for (const store of [local, firestore]) {
      await store.set("items", "a", { label: "kept", settings: { a: 1, b: 2 } });
      const result = await store.set("items", "a", { settings: { a: 3 } }, { merge: true });
      expect(result).toEqual({ id: "a", label: "kept", settings: { a: 3 } });
      await store.patchTogether([["items", "a"]], () => [{ settings: { c: 7 } }]);
      expect(await store.get("items", "a")).toEqual({ id: "a", label: "kept", settings: { c: 7 } });
    }
    expect(fake.writes).toEqual([
      { mergeFields: [new FieldPath("settings")] }, { mergeFields: [new FieldPath("settings")] },
    ]);
  });

  it("only falls back for a missing index small enough to sort without truncation", async () => {
    await populate();
    const missingIndex = Object.assign(new Error("The query requires an index."), { code: 9 });
    fake.fault.ordered = missingIndex;
    const options = { orderBy: { field: "rank", direction: "desc" }, limit: 2, startAfter: "c" };
    expect(await firestore.query("items", options)).toEqual(await local.query("items", options));
    expect(fake.reads.at(-1).limit).toBe(501);
    for (let i = 0; i < 501; i++) fake.rows.set("fixture-" + i, { rank: i });
    await expect(firestore.query("items", options)).rejects.toBe(missingIndex);

    const unavailable = Object.assign(new Error("Temporary provider interruption"), { code: 14 });
    fake.fault.ordered = unavailable;
    const before = fake.reads.length;
    await expect(firestore.query("items", options)).rejects.toBe(unavailable);
    expect(fake.reads).toHaveLength(before + 1);
  });
});
