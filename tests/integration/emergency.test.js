import request from "supertest";
import { beforeAll, describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { createSession } from "../../src/services/session.service.js";
import { getStore } from "../../src/store/index.js";
import { createNfc } from "../../src/services/token.service.js";
import * as audit from "../../src/services/audit.service.js";

const api = request(app);
const P1 = "user_emergency_patient";
let patientToken;
let emergencyToken;

beforeAll(async () => {
  const store = getStore();
  await store.set("users", P1, {
    id: P1, role: "patient", email: "emergency@test.example", name: "Emergency Patient", status: "active", createdAt: new Date(),
  });
  await store.set("patients", P1, {
    id: P1, userId: P1, name: "Emergency Patient", nationalId: "29001010103333",
    dateOfBirth: "1988-01-01", gender: "female", bloodGroup: "A-",
    allergies: ["Latex"], chronicDiseases: ["Asthma"], activeMedications: ["Salbutamol"],
    emergencyContacts: [{ name: "Kin", relationship: "Sister", phone: "01099998888" }],
    primaryPhysician: "Fixture physician", primaryPhysicianPhone: "01090000000",
    privacy: { showBloodGroup: true, showAllergies: true, showChronicConditions: true, showMedications: false, showEmergencyContacts: true, aiChatbotEnabled: true },
    createdAt: new Date(),
  });
  const session = await createSession({ id: P1, role: "patient", email: "emergency@test.example" });
  patientToken = session.accessToken;
});

describe("M4 emergency public page and first-aid chatbot", () => {
  it("requires explicit category consent, then returns exactly the authoritative preview", async () => {
    const auth = { Authorization: "Bearer " + patientToken };
    const issued = await api.post("/api/emergency/qr").set(auth).expect(200);
    emergencyToken = issued.body.token;
    expect(emergencyToken.startsWith("om_em_v3_")).toBe(true);
    expect(emergencyToken).not.toContain(P1);
    const blank = await api.get("/api/emergency/" + emergencyToken).expect(200);
    expect(blank.body.visible).toEqual({});
    expect(blank.body.settings).toEqual({ aiChatbotEnabled: false });
    expect(blank.headers["cache-control"]).toBe("no-store");
    expect(blank.headers["referrer-policy"]).toBe("no-referrer");
    await api.post("/api/emergency/" + emergencyToken + "/chat").send({ message: "first aid" }).expect(403);

    const saved = await api.patch("/api/emergency/privacy").set(auth).send({
      showInitials: true, showBloodType: true, showAllergies: true, showConditions: true, showContacts: true,
      aiChatbotEnabled: true,
    }).expect(200);
    const res = await api.get("/api/emergency/" + emergencyToken).expect(200);
    expect(res.body.visible).toEqual(saved.body.visible);
    expect(res.body.visible).toMatchObject({ initials: "E.P", bloodGroup: "A-", allergies: ["Latex"] });
    expect(res.body.visible.emergencyContacts).toHaveLength(1);
    expect(res.body.visible.medications).toBeUndefined();
    expect(res.body.visible.primaryPhysician).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain("Emergency Patient");
    expect(res.body.emergencyNumber).toBe("123");
  });

  it("updates privacy and hides revoked fields on the public page", async () => {
    await api.patch("/api/emergency/privacy").set("Authorization", `Bearer ${patientToken}`)
      .send({ showBloodType: false, showAllergies: false, showContacts: false }).expect(200);
    const res = await api.get(`/api/emergency/${emergencyToken}`).expect(200);
    expect(res.body.visible.bloodGroup).toBeUndefined();
    expect(res.body.visible.allergies).toBeUndefined();
    expect(res.body.visible.emergencyContacts).toBeUndefined();
  });

  it("keeps explicit bilingual quick answers working, without model calls", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Network disabled in AI tests"));
    for (const language of ["en", "ar"]) {
      const res = await api.post("/api/emergency/" + emergencyToken + "/chat")
        .send({ preset: "seizure", language }).expect(200);
      expect(res.body).toMatchObject({ mode:"preset", scope:"first_aid", language, reviewStatus:"needs_physician_review" });
      expect(res.body.text.length).toBeGreaterThan(50);
      expect(res.body.references.length).toBeGreaterThan(0);
      expect(JSON.stringify(res.body)).not.toContain("Emergency Patient");
    }
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects invalid tokens and empty messages", async () => {
    await api.get("/api/emergency/not-a-token").expect(404);
    await api.post(`/api/emergency/${emergencyToken}/chat`).send({ message: "" }).expect(400);
  });

  it("logs scans and chats in the hash-chained audit log", async () => {
    const admin = { id: "admin-emergency", role: "admin", email: "admin@test.example", status: "active" };
    await getStore().set("users", admin.id, admin);
    const session = await createSession(admin, { mfa: true });
    const audit = await api.get("/api/audit?limit=200").set("Authorization", `Bearer ${session.accessToken}`).expect(200);
    const actions = audit.body.auditLog.map((e) => e.action);
    expect(actions).toContain("emergency_page_viewed");
    expect(actions).toContain("emergency_chat");
    expect(actions).toContain("emergency_qr_created");
  });

  it("previews saved privacy and immediately rejects replaced QR and NFC links", async () => {
    const auth = { Authorization: "Bearer " + patientToken };
    const tag = await createNfc({ patientId: P1, issuedBy: P1 });
    const saved = await api.patch("/api/emergency/privacy").set(auth).send({ showInitials: false }).expect(200);
    const profile = await api.get("/api/emergency/" + emergencyToken).expect(200);
    await api.get("/api/emergency/" + tag.token).expect(200);
    const mine = await api.get("/api/emergency/mine").set(auth).expect(200);
    expect(mine.body.visible).toEqual(profile.body.visible);
    expect(mine.body.visible).toEqual(saved.body.visible);
    expect(mine.body.visible.initials).toBeUndefined();
    expect(mine.body.token).toBeUndefined();
    expect(mine.body.activeCount).toBe(2);
    expect(mine.body.access).toEqual(expect.arrayContaining([
      expect.objectContaining({ actorRole: "public", action: "emergency_page_viewed", source: "qr_link" }),
      expect.objectContaining({ actorRole: "public", action: "emergency_page_viewed", source: "nfc_link" }),
    ]));
    for (const entry of mine.body.access) {
      expect(Object.keys(entry).sort()).toEqual(["action", "actorRole", "createdAt", "source"]);
    }
    expect(JSON.stringify(mine.body.access)).not.toContain(emergencyToken);

    const rotated = await api.put("/api/emergency/mine").set(auth).expect(200);
    expect(rotated.body.token).not.toBe(emergencyToken);
    await api.get("/api/emergency/" + emergencyToken).expect(404);
    await api.get("/api/nfc/" + tag.token).expect(404);
    await api.get("/api/emergency/" + rotated.body.token).expect(200);
    await api.delete("/api/emergency/mine").set(auth).expect(200);
    await api.get("/api/emergency/" + rotated.body.token).expect(404);
    const after = await api.get("/api/emergency/mine").set(auth).expect(200);
    expect(after.body.activeCount).toBe(0);
    expect(after.body.token).toBeUndefined();
  });

  it("shows only the latest 20 scoped history descriptors and isolates unavailable history", async () => {
    const auth = { Authorization: "Bearer " + patientToken };
    for (let index = 0; index < 21; index += 1) {
      await audit.appendAudit({ action: "emergency_page_viewed", resourceType: "emergency",
        resourceId: "synthetic-wearable", patientId: P1, actorRole: "public", metadata: { source: "qr_link" } });
    }
    await audit.appendAudit({ action: "nfc_scanned", resourceType: "nfc",
      resourceId: "unrelated-synthetic-wearable", patientId: "unrelated-synthetic-owner", actorRole: "public",
      metadata: { source: "nfc_link" } });
    const owner = await api.get("/api/emergency/mine").set(auth).expect(200);
    expect(owner.body.access).toHaveLength(20);
    expect(owner.body.access.every(entry => entry.action === "emergency_page_viewed" && entry.source === "qr_link")).toBe(true);

    vi.spyOn(audit, "listWearableAccess").mockRejectedValueOnce(new Error("Synthetic internal audit error"));
    const fallback = await api.get("/api/emergency/mine").set(auth).expect(200);
    expect(fallback.body).toMatchObject({ access: [], accessUnavailable: true, visible: owner.body.visible });
    expect(JSON.stringify(fallback.body)).not.toContain("Synthetic internal audit error");
  });
});
