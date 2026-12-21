import request from "supertest";
import { describe, expect, it } from "vitest";
import app from "../../src/app.js";
import { createSession } from "../../src/services/session.service.js";
import { getStore } from "../../src/store/index.js";
import { createNfc, createEmergency } from "../../src/services/token.service.js";

const api = request(app);
const store = getStore();
const fixture = async (id, role = "patient") => {
  const user = { id, email: id + "@test.example", role, status: "active" };
  await store.set("users", id, user);
  if (role === "patient") await store.set("patients", id, { id, userId: id, nationalId: "fixture-only",
    bloodGroup: "A-", allergies: ["synthetic original"], emergencyPrivacy: { showBloodType: true } });
  const session = await createSession(user, { mfa: true });
  return { Authorization: "Bearer " + session.accessToken };
};

describe("patient-owned Emergency Studio", () => {
  it("reopens only the owner's active QR and revokes it without disabling NFC", async () => {
    const id = "studio-links";
    const owner = await fixture(id);
    const stranger = await fixture("studio-unrelated");
    const tag = await createNfc({ patientId: id, issuedBy: id });
    const qr = (await api.post("/api/emergency/qr").set(owner).expect(200)).body;
    const mine = await api.get("/api/emergency/mine").set(owner).expect(200);
    expect(mine.headers["cache-control"]).toBe("no-store");
    expect(mine.headers["referrer-policy"]).toBe("no-referrer");
    expect(mine.body.qrUrl).toBe(qr.url);
    expect(JSON.stringify(mine.body)).not.toContain(tag.token);
    expect(JSON.stringify(await store.get("wearableAccess", id))).not.toContain(qr.token);
    const record = await store.get("emergencyQr", mine.body.qr.id);
    expect(record.tokenHash).toMatch(/^[0-9a-f]{64}$/u);
    expect(record).not.toHaveProperty("recovery");
    expect((await api.get("/api/emergency/mine").set(stranger).expect(200)).body.qrUrl).toBeUndefined();
    const revokePath = "/api/emergency/mine/qr/" + mine.body.qr.id;
    await api.delete(revokePath).expect(401);
    await api.delete(revokePath).set(stranger).expect(409);
    const publicCard = await api.get("/api/emergency/" + qr.token).expect(200);
    expect(publicCard.body).not.toHaveProperty("qrUrl");
    expect(JSON.stringify(publicCard.body)).not.toContain(mine.body.qr.id);
    const revoked = await api.delete(revokePath).set(owner).expect(200);
    expect(revoked.body).toMatchObject({ activeCount: 1, qr: null, nfc: expect.any(Object) });
    await api.get("/api/emergency/" + qr.token).expect(404);
    await api.get("/api/nfc/" + tag.token).expect(200);
    const replacement = (await api.post("/api/emergency/qr").set(owner).expect(200)).body;
    await api.delete(revokePath).set(owner).expect(409);
    await api.get("/api/emergency/" + replacement.token).expect(200);
  });

  it("keeps a legacy QR active and revocable without inventing a recoverable URL", async () => {
    const id = "studio-legacy";
    const auth = await fixture(id);
    const qr = await createEmergency({ patientId: id, issuedBy: id });
    const { qr: { id: linkId, createdAt, expiresAt } } = await store.get("wearableAccess", id);
    await store.update("wearableAccess", id, { qr: { id: linkId, createdAt, expiresAt } });
    const mine = await api.get("/api/emergency/mine").set(auth).expect(200);
    expect(mine.body.qr).toMatchObject({ id: linkId });
    expect(mine.body.qrUrl).toBeUndefined();
    await api.get("/api/emergency/" + qr.token).expect(200);
    await api.delete("/api/emergency/mine/qr/" + linkId).set(auth).expect(200);
    await api.get("/api/emergency/" + qr.token).expect(404);
  });

  it("supports private field edits without changing public consent or permitting other account roles", async () => {
    const id = "studio-edit";
    const auth = await fixture(id);
    const other = await fixture("studio-edit-other");
    const doctor = await fixture("studio-edit-doctor", "doctor");
    const path = "/api/emergency/mine/details";
    const tag = await createNfc({ patientId: id, issuedBy: id });
    const qr = (await api.post("/api/emergency/qr").set(auth).expect(200)).body;
    await api.get(path).expect(401);
    await api.get(path).set(doctor).expect(403);
    await api.patch(path).set(doctor).send({ bloodGroup: "B+" }).expect(403);
    const got = await api.get(path).set(auth).expect(200);
    expect(got.body).toMatchObject({ bloodGroup: "A-", allergies: ["synthetic original"] });
    expect(got.body).not.toHaveProperty("nationalId");

    for (const invalid of [{ patientId: id }, { emergencyPrivacy: { showAllergies: true } }, { bloodGroup: "unknown" },
      { bloodGroup: null }, { allergies: ["\u202e"] }, { emergencyContacts: [{ name: "Fixture", phone: "0700110011", id }] }]) {
      await api.patch(path).set(auth).send(invalid).expect(400);
    }
    const saved = await api.patch(path).set(auth).send({
      bloodGroup: "AB-", allergies: [" Synthetic private allergy ", "Synthetic private allergy"],
      emergencyContacts: [{ name: "Fixture contact", phone: "٠١٠١٢٣٤٥٦٧٨" }],
    }).expect(200);
    expect(saved.body.details).toMatchObject({ bloodGroup: "AB-", allergies: ["Synthetic private allergy"],
      emergencyContacts: [{ name: "Fixture contact", phone: "01012345678" }] });
    expect(saved.body.projection.visible).toEqual({ bloodGroup: "AB-" });
    expect((await api.get(path).set(other).expect(200)).body.bloodGroup).toBe("A-");
    expect((await api.get("/api/emergency/" + qr.token).expect(200)).body.visible).toEqual({ bloodGroup: "AB-" });
    expect((await api.get("/api/emergency/" + tag.token).expect(200)).body.visible).toEqual({ bloodGroup: "AB-" });
    await api.patch(path).set(auth).send({ bloodGroup: "", emergencyContacts: [] }).expect(200);
    expect((await api.get("/api/emergency/" + qr.token).expect(200)).body.visible).toEqual({});
    expect((await store.get("patients", id)).emergencyPrivacy).toEqual({ showBloodType: true });
  });
});
