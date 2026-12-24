import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseErasureArgs, verifySyntheticErasureTarget } from "../../scripts/purge-deletions.mjs";
import { auditEventType } from "../../src/services/audit-fields.js";
import { DELETION_AUDIT_TYPE, purgeSyntheticRequest } from "../../src/services/deletion.service.js";
import { deleteEncryptedFile } from "../../src/services/file-storage.service.js";

const subject = "fixture-a";
const untouched = "fixture-b";
const requestId = "request-a";
const now = new Date("2026-01-02T00:00:00Z");

function mockStore() {
  const data = new Map();
  const table = (name) => {
    if (!data.has(name)) data.set(name, new Map());
    return data.get(name);
  };
  const put = (name, id, doc = {}) => table(name).set(id, { ...doc, id });
  const store = {
    get: vi.fn(async (name, id) => table(name).get(id) ?? null),
    query: vi.fn(async (name, { where, limit }) => ({
      items: Array.from(table(name).values()).filter((row) => where.every(({ field, op, value }) => {
        const actual = field === "__id__" ? row.id : row[field];
        return op === "!=" ? actual !== value : actual === value;
      })).slice(0, limit),
    })),
    update: vi.fn(async (name, id, patch) => {
      const row = table(name).get(id);
      if (!row) throw new Error("wrong test document");
      put(name, id, { ...row, ...patch });
    }),
    delete: vi.fn(async (name, id) => table(name).delete(id)),
  };
  return { store, table, put };
}

function fixture() {
  const { store, table, put } = mockStore();
  const expectedEmail = "fixture-a@example.com";
  put("users", subject, { role: "patient", email: expectedEmail, status: "active" });
  put("users", untouched, { role: "patient", email: "fixture-b@example.com" });
  put("patients", subject);
  put("patients", untouched);
  put("accountPasswordResets", "reset-a", { targetId: subject });
  put("accountPasswordResets", "reset-b", { targetId: untouched });
  put("accountRecoveryRequests", "request-a", { email: expectedEmail });
  put("accountRecoveryRequests", "request-b", { email: "untouched@synthetic.example" });
  put("deletionRequests", requestId, { patientId: subject, status: "pending", reason: "synthetic note", dueAt: "2026-01-01" });
  put("deletionRequests", "duplicate", { patientId: subject, status: "pending", reason: "synthetic duplicate", dueAt: "2026-01-01" });
  put("deletionRequests", "unrelated", { patientId: untouched, status: "pending" });
  for (const name of ["records", "recordDrafts", "prescriptions", "pharmacyAssignments", "consents", "emergencyQr", "nfcTokens", "connectionTokens", "fulfillmentLinks", "emergencyOverrides", "hospitalEnrollments", "hospitalCareRelationships", "uploads"]) {
    put(name, name + "-a", { patientId: subject });
    put(name, name + "-b", { patientId: untouched });
  }
  for (const name of ["authSessions", "deviceTokens", "otpChallenges", "notifications"]) {
    put(name, name + "-a", { userId: subject });
    put(name, name + "-b", { userId: untouched });
  }
  put("notifications", "lab-copy", { userId: "another-actor", subjectPatientId: subject });
  for (const field of ["authPinRecoveryAttempts", "authAdminRecoveryAttempts"]) { put(field, subject); put(field, untouched); }
  put("userMfa", subject);
  put("userMfa", untouched);
  put("wearableAccess", subject, { patientId: subject });
  put("wearableAccess", untouched, { patientId: untouched });
  put("aiIssues", "self-report", { reportedBy: subject });
  put("aiIssues", "unrelated-report", { reportedBy: untouched });
  put("conversations", "doctor-a", { patientId: subject });
  put("conversations", "legacy-a", { otherUserId: subject });
  put("conversations", "doctor-b", { patientId: untouched });
  put("messages", "message-a", { conversationId: "doctor-a", senderId: "clinician" });
  put("messages", "message-legacy-a", { conversationId: "legacy-a", senderId: "clinician" });
  put("messages", "already-orphaned-a", { conversationId: "missing", senderId: subject });
  put("messages", "message-b", { conversationId: "doctor-b", senderId: untouched });
  put("accessLog", "kept-chain-link", { action: "prior_action", resourceId: "keep-evidence" });
  const args = {
    store, requestId, expectedPatientId: subject, expectedEmail, now,
    deleteOriginal: vi.fn(async () => {}),
    removeIdentity: vi.fn(async () => {}),
    auditResourceRef: (id) => "fixture-audit-ref-" + id,
    appendAudit: vi.fn(async (fields) => put("accessLog", "completed-event", {
      ...fields, resourceId: "fixture-audit-ref-" + fields.resourceId,
    })),
  };
  return { args, store, table, put };
}

afterEach(() => vi.restoreAllMocks());

describe("approved synthetic erasure", () => {
  it("clears scoped rows across pages and child messages before parent, preserving unrelated and historic audit rows", async () => {
    const { args, table, put, store } = fixture();
    for (let i = 0; i < 205; i++) put("notifications", "page-" + i, { userId: subject });
    await expect(purgeSyntheticRequest(args)).resolves.toEqual({ status: "completed" });
    expect(Array.from(table("notifications").keys())).toEqual(["notifications-b"]);
    expect(Array.from(table("messages").keys())).toEqual(["message-b"]);
    expect(Array.from(table("conversations").keys())).toEqual(["doctor-b"]);
    expect(Array.from(table("authSessions").keys())).toEqual(["authSessions-b"]);
    expect(Array.from(table("otpChallenges").keys())).toEqual(["otpChallenges-b"]);
    for (const field of ["authPinRecoveryAttempts", "authAdminRecoveryAttempts", "userMfa"]) expect(Array.from(table(field).keys())).toEqual([untouched]);
    expect(Array.from(table("wearableAccess").keys())).toEqual([untouched]);
    expect(Array.from(table("aiIssues").keys())).toEqual(["unrelated-report"]);
    expect(Array.from(table("records").keys())).toEqual(["records-b"]);
    for (const collection of ["hospitalEnrollments", "hospitalCareRelationships"]) {
      expect(Array.from(table(collection).keys())).toEqual([collection + "-b"]);
    }
    expect(Array.from(table("accountPasswordResets").keys())).toEqual(["reset-b"]);
    expect(Array.from(table("accountRecoveryRequests").keys())).toEqual(["request-b"]);
    expect(Array.from(table("uploads").keys())).toEqual(["uploads-b"]);
    expect(Array.from(table("patients").keys())).toEqual([untouched]);
    expect(Array.from(table("users").keys())).toEqual([untouched]);
    expect(Array.from(table("deletionRequests").keys())).toEqual([requestId, "unrelated"]);
    expect(table("deletionRequests").get(requestId)).toMatchObject({
      status: "completed", patientId: null, reason: null, retainedEvidence: "append_only_access_audit",
    });
    expect(args.appendAudit).toHaveBeenCalledWith({
      action: "deletion_completed", resourceType: "deletion_request", resourceId: requestId, actorRole: "system",
    });
    expect(Array.from(table("accessLog").keys())).toEqual(["kept-chain-link", "completed-event"]);
    const mutations = store.delete.mock.calls.map(([name, id]) => name + "/" + id);
    expect(mutations.indexOf("messages/message-a")).toBeLessThan(mutations.indexOf("conversations/doctor-a"));
    expect(args.deleteOriginal.mock.invocationCallOrder[0]).toBeLessThan(store.delete.mock.invocationCallOrder[mutations.indexOf("uploads/uploads-a")]);
    await expect(purgeSyntheticRequest(args)).resolves.toEqual({ status: "already_completed" });
    expect(args.appendAudit).toHaveBeenCalledTimes(1);
  });

  it("does not complete on a failed object deletion, and resumes after retryable partial work", async () => {
    const { args, table } = fixture();
    args.deleteOriginal.mockRejectedValueOnce(Object.assign(new Error("fixture only"), { code: "EACCES" }));
    await expect(purgeSyntheticRequest(args)).rejects.toMatchObject({ code: "EACCES" });
    expect(table("uploads").has("uploads-a")).toBe(true);
    expect(table("deletionRequests").get(requestId)).toMatchObject({ status: "processing", reason: null });
    expect(args.appendAudit).not.toHaveBeenCalled();

    args.removeIdentity.mockRejectedValueOnce(Object.assign(new Error("absent"), { code: "auth/user-not-found" }));
    await expect(purgeSyntheticRequest(args)).resolves.toEqual({ status: "completed" });
    expect(table("uploads").has("uploads-a")).toBe(false);
  });

  it("does not claim completion for a failing identity provider, audit service, or persistence update", async () => {
    for (const effect of ["identity", "audit", "persistence"]) {
      const { args, table, store } = fixture();
      const failure = new Error("fixture service failure");
      if (effect === "identity") args.removeIdentity.mockRejectedValueOnce(failure);
      if (effect === "audit") args.appendAudit.mockRejectedValueOnce(failure);
      if (effect === "persistence") {
        const original = store.update.getMockImplementation();
        store.update.mockImplementation(async (name, id, patch) => {
          if (name === "deletionRequests" && patch.status === "completed") throw failure;
          return original(name, id, patch);
        });
      }
      await expect(purgeSyntheticRequest(args)).rejects.toThrow("fixture service failure");
      expect(table("deletionRequests").get(requestId).status).toBe("processing");
    }
  });

  it("reuses an existing projected audit receipt if a previous request-status write failed", async () => {
    expect(auditEventType(DELETION_AUDIT_TYPE)).toBe(DELETION_AUDIT_TYPE);
    const { args, table, store } = fixture();
    const original = store.update.getMockImplementation();
    store.update.mockImplementation(async (name, id, patch) => {
      if (name === "deletionRequests" && patch.status === "completed") throw new Error("fixture write refused");
      return original(name, id, patch);
    });
    await expect(purgeSyntheticRequest(args)).rejects.toThrow("fixture write refused");
    expect(table("accessLog").get("completed-event").resourceId).toBe("fixture-audit-ref-" + requestId);
    store.update.mockImplementation(original);
    await expect(purgeSyntheticRequest(args)).resolves.toEqual({ status: "completed" });
    expect(args.appendAudit).toHaveBeenCalledTimes(1);
  });

  it("refuses wrong subject, non-patient identity, or a request that is not due with no mutations", async () => {
    for (const kind of ["subject", "role", "due"]) {
      const { args, put } = fixture();
      if (kind === "subject") args.expectedPatientId = untouched;
      if (kind === "role") put("users", subject, { role: "admin", email: args.expectedEmail });
      if (kind === "due") put("deletionRequests", requestId, { patientId: subject, status: "pending", dueAt: "2026-02-01" });
      await expect(purgeSyntheticRequest(args)).rejects.toThrow();
      expect(args.store.delete).not.toHaveBeenCalled();
      expect(args.store.update).not.toHaveBeenCalled();
      expect(args.removeIdentity).not.toHaveBeenCalled();
    }
  });
});

describe("strict synthetic original cleanup", () => {
  const root = path.resolve("synthetic-uploads");
  const parent = path.join(root, subject);
  const expected = path.join(parent, "upload-a.enc");
  const doc = { id: "upload-a", patientId: subject, storageDriver: "local", storagePath: expected };

  it("unlinks only the owned path and ignores only explicitly missing files", async () => {
    vi.spyOn(fs.promises, "realpath").mockResolvedValue(parent);
    const unlink = vi.spyOn(fs.promises, "unlink").mockResolvedValue(undefined);
    await deleteEncryptedFile(doc, { directory: root });
    expect(unlink).toHaveBeenCalledWith(expected);
    unlink.mockRejectedValueOnce(Object.assign(new Error("missing"), { code: "ENOENT" }));
    await expect(deleteEncryptedFile(doc, { directory: root })).resolves.toBeUndefined();
    unlink.mockRejectedValueOnce(Object.assign(new Error("locked"), { code: "EPERM" }));
    await expect(deleteEncryptedFile(doc, { directory: root })).rejects.toMatchObject({ code: "EPERM" });
  });

  it("refuses cloud metadata, another subject's path, and redirected parent folders", async () => {
    const unlink = vi.spyOn(fs.promises, "unlink").mockResolvedValue(undefined);
    await expect(deleteEncryptedFile({ ...doc, storageDriver: "firebase" }, { directory: root })).rejects.toThrow();
    await expect(deleteEncryptedFile({ ...doc, storagePath: path.join(root, untouched, "upload-a.enc") }, { directory: root })).rejects.toThrow();
    vi.spyOn(fs.promises, "realpath").mockResolvedValue(path.resolve("redirected"));
    await expect(deleteEncryptedFile(doc, { directory: root })).rejects.toThrow("redirected");
    expect(unlink).not.toHaveBeenCalled();
  });
});

describe("explicit synthetic erasure targeting", () => {
  const projectRoot = path.resolve("mock-project");
  const localDataDir = path.join(projectRoot, "data", "erasure-sandbox-a");
  const local = {
    isProduction: false, persistence: "local", authProvider: "local", storageDriver: "local", projectRoot, localDataDir,
    uploadDir: path.join(localDataDir, "uploads"),
  };

  it("requires confirmation and accepts only the configured dedicated local target", async () => {
    expect(parseErasureArgs([localDataDir, "request", "fixture"])).toBeNull();
    expect(parseErasureArgs(["--confirm-synthetic-erasure", localDataDir, "request", "fixture", "extra"])).toBeNull();
    expect(parseErasureArgs(["--confirm-synthetic-erasure", localDataDir, "request", "fixture"])).toEqual({
      directory: localDataDir, requestId: "request", patientId: "fixture",
    });
    const fileSystem = { realpath: vi.fn(async (input) => input), stat: vi.fn(async () => ({ isFile: () => true })) };
    await expect(verifySyntheticErasureTarget(localDataDir, local, fileSystem)).resolves.toBe(localDataDir);
    await expect(verifySyntheticErasureTarget(path.join(projectRoot, "data"), local, fileSystem)).rejects.toThrow();
    fileSystem.realpath.mockResolvedValueOnce(path.resolve("redirected"));
    await expect(verifySyntheticErasureTarget(localDataDir, local, fileSystem)).rejects.toThrow();
  });

  it("refuses every cloud adapter and production before reading any target directory", async () => {
    const fileSystem = { realpath: vi.fn(), stat: vi.fn() };
    for (const override of [{ isProduction: true }, { persistence: "firestore" }, { authProvider: "firebase" }, { storageDriver: "firebase" }]) {
      await expect(verifySyntheticErasureTarget(localDataDir, { ...local, ...override }, fileSystem)).rejects.toThrow();
    }
    expect(fileSystem.realpath).not.toHaveBeenCalled();
    expect(fileSystem.stat).not.toHaveBeenCalled();
  });
});
