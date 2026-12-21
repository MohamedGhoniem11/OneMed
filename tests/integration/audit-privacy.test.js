import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../../src/app.js";
import { appendAudit, auditInternals, auditReference, verifyChain } from "../../src/services/audit.service.js";
import { createSession } from "../../src/services/session.service.js";
import { getStore } from "../../src/store/index.js";

const api = request(app);
const PATIENT = "audit-example-patient";
const DOCTOR = "audit-example-doctor";
const ADMIN = "audit-example-admin";
const privateName = "Sample Private Patient";
const privateAgent = "Synthetic Ward Browser";
const privateFile = "synthetic-personal-filename.pdf";
const privateText = "Synthetic private note";
const auth = (session) => ({ Authorization: "Bearer " + session.accessToken });

let patientSession, doctorSession, adminSession;

beforeAll(async () => {
  const store = getStore();
  for (const [id, role] of [[PATIENT, "patient"], [DOCTOR, "doctor"], [ADMIN, "admin"]]) {
    await store.set("users", id, { role, email: id + "@example.com", status: "active" });
  }
  await store.set("patients", PATIENT, { name: privateName, privacy: { showName: true } });
  await store.set("doctors", DOCTOR, { verified: true });
  await store.set("consents", "audit-example-consent", {
    patientId: PATIENT, granteeType: "doctor", granteeId: DOCTOR,
    scope: ["records"], status: "active", grantedAt: new Date(),
  });
  await store.set("accessLog", "legacy-audit-entry", legacyEntry());
  patientSession = await createSession({ id: PATIENT, role: "patient", email: PATIENT + "@example.com" });
  doctorSession = await createSession({ id: DOCTOR, role: "doctor", email: DOCTOR + "@example.com" }, { mfa: true });
  adminSession = await createSession({ id: ADMIN, role: "admin", email: ADMIN + "@example.com" }, { mfa: true });
});

function legacyEntry() {
  const payload = {
    seq: 1, actorId: DOCTOR, actorRole: "doctor", action: "nfc_identification",
    resourceType: "patient", resourceId: PATIENT, patientId: PATIENT, purpose: privateText,
    ip: "192.0.2.42", userAgent: privateAgent, metadata: { scanCount: 1, nfcUid: "synthetic-tag-uid" },
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
  };
  const prevHash = auditInternals.GENESIS;
  return { ...payload, prevHash, hash: auditInternals.hashEntry(prevHash, payload) };
}

describe("privacy-safe audit events", () => {
  it("retains ordinary patient reads and wearable scan counts without exposing raw requests", async () => {
    await api.get("/api/patients/" + PATIENT + "/records").set(auth(doctorSession))
      .set("User-Agent", privateAgent).expect(200);
    const issued = await api.post("/api/emergency/qr").set(auth(patientSession)).expect(200);
    const token = issued.body.token;
    await api.get("/api/emergency/" + token).set("User-Agent", privateAgent).expect(200);

    // Finish handlers append after the response; wait for the actual entries.
    const store = getStore();
    await expect.poll(async () => {
      const log = (await store.query("accessLog")).items;
      return log.some((entry) => entry.metadata?.path === "/api/emergency/:token");
    }).toBe(true);

    const fresh = (await store.query("accessLog")).items.filter((entry) => entry.version === 2);
    const read = fresh.find((entry) => entry.metadata?.path === "/api/patients/:id/records");
    expect(read).toMatchObject({
      actorId: auditReference("actor", DOCTOR), patientId: auditReference("patient", PATIENT),
      metadata: { method: "GET", status: 200 },
    });
    expect(fresh.find((entry) => entry.action === "emergency_page_viewed")).toMatchObject({
      actorRole: "public", patientId: auditReference("patient", PATIENT), metadata: { scanCount: 1 },
    });
    const serialized = JSON.stringify(fresh);
    for (const raw of [PATIENT, DOCTOR, privateName, privateAgent, token, doctorSession.accessToken]) {
      expect(serialized).not.toContain(raw);
    }

    const mine = await api.get("/api/emergency/mine").set(auth(patientSession)).expect(200);
    expect(mine.body.access).toEqual(expect.arrayContaining([
      expect.objectContaining({ action: "emergency_page_viewed", actorRole: "public" }),
      expect.objectContaining({ action: "nfc_identification", actorRole: "doctor", source: "clinician" }),
    ]));
    expect(JSON.stringify(mine.body.access)).not.toContain(DOCTOR);
    expect(mine.body.access.every(entry => !Object.hasOwn(entry, "actorId"))).toBe(true);
  });

  it("limits audit readers and redacts legacy history without changing its chain", async () => {
    await api.get("/api/audit").set(auth(patientSession)).expect(403);
    const response = await api.get("/api/audit?limit=100").set(auth(adminSession)).expect(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    const legacy = response.body.auditLog.find((entry) => entry.id === "legacy-audit-entry");
    expect(legacy).toMatchObject({
      action: "nfc_identification", patientId: auditReference("patient", PATIENT), metadata: { scanCount: 1 },
    });
    for (const raw of [privateText, privateAgent, PATIENT, DOCTOR, "192.0.2.42", "synthetic-tag-uid"]) {
      expect(JSON.stringify(response.body)).not.toContain(raw);
    }
    expect(await getStore().get("accessLog", "legacy-audit-entry")).toMatchObject({ purpose: privateText });
    expect(await verifyChain()).toMatchObject({ valid: true });
  });

  it("projects allowlisted audit metadata without filenames, clinical text or actor identifiers", async () => {
    const entry = await appendAudit({
      action: "record_downloaded", actorId: DOCTOR, actorRole: "doctor",
      patientId: PATIENT, resourceType: "record", resourceId: "audit-example-record",
      purpose: privateText, ip: "192.0.2.42", userAgent: privateAgent,
      metadata: { bytes: 128, filename: privateFile, notes: { text: privateText } },
    });
    expect(entry.metadata).toEqual({ bytes: 128 });
    for (const raw of [privateFile, privateText, privateAgent, PATIENT, DOCTOR, "audit-example-record", "192.0.2.42"]) {
      expect(JSON.stringify(entry)).not.toContain(raw);
    }
  });
});
