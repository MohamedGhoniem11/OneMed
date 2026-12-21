import { describe, expect, it } from "vitest";
import {
  acceptConnection, createConnection, createEmergency, createNfc, emergencyLinks, resolveConnection,
  resolveEmergency, resolveNfc, revokeWearables, rotateEmergency,
} from "../../src/services/token.service.js";
import { getStore } from "../../src/store/index.js";

describe("connection QR tokens", () => {
  it("creates, resolves and accepts a 15-minute connection token", async () => {
    const created = await createConnection({
      patientId: "patient-1", doctorId: "doctor-1", doctorName: "Dr. One",
      scope: ["records"], purpose: "Consultation",
    });
    expect(created.token.startsWith("om_conn_")).toBe(true);
    expect(created.token).not.toContain("patient-1");
    expect(Buffer.from(created.token, "utf8").toString("base64")).not.toContain("cGF0aWVudC0x");
    expect(created.expiresAt.getTime() - Date.now()).toBeGreaterThan(14 * 60_000);
    const record = await getStore().get("connectionTokens", created.record.id);
    expect(record.tokenHash).not.toBe(created.token);

    const resolved = await resolveConnection(created.token);
    expect(resolved.payload.doctorName).toBe("Dr. One");
    expect(resolved.record.acceptedAt).toBeNull();

    const accepted = await acceptConnection(created.token, { patientId: "patient-1" });
    expect(accepted.scope).toEqual(["records"]);
    await expect(acceptConnection(created.token, { patientId: "patient-1" })).rejects.toMatchObject({ status: 409 });
  });

  it("rejects a connection token for a different patient", async () => {
    const created = await createConnection({ patientId: "patient-2", doctorId: "doctor-1", scope: ["records"] });
    await expect(acceptConnection(created.token, { patientId: "someone-else" })).rejects.toMatchObject({ status: 403 });
  });


  it("rejects tampered tokens", async () => {
    const created = await createConnection({ patientId: "patient-4", doctorId: "doctor-1", scope: ["records"] });
    await expect(resolveConnection(`${created.token.slice(0, -2)}xx`)).rejects.toMatchObject({ status: 404 });
  });
});

async function fixture(patientId) {
  const store = getStore();
  await store.set("users", patientId, { role: "patient", status: "active" });
  await store.set("patients", patientId, { userId: patientId, name: "Synthetic patient" });
  return { patientId, issuedBy: patientId };
}

describe("versioned patient-controlled QR and NFC capabilities", () => {
  it("issues an opaque owned NFC URL, stores only a digest and serves metadata-only status", async () => {
    const input = await fixture("fixture-wearable-own");
    const created = await createNfc(input);
    expect(/^om_nfc_v3_[A-Za-z0-9_-]{43}$/.test(created.token)).toBe(true);
    expect(created.token.includes(input.patientId) || created.url.includes(input.patientId)).toBe(false);
    expect((await resolveNfc(created.token)).patientId).toBe(input.patientId);
    expect((await resolveNfc(created.token)).record.scanCount).toBe(2);

    const status = await emergencyLinks(input.patientId);
    expect(status).toMatchObject({ activeCount: 1, tagCount: 1, qr: null, nfc: { expiresAt: created.record.expiresAt } });
    expect(JSON.stringify(status).includes(created.token)).toBe(false);
    expect(status).not.toHaveProperty("token");
    expect(status).not.toHaveProperty("url");
    const stored = await getStore().get("nfcTokens", created.record.id);
    expect(/^[0-9a-f]{64}$/.test(stored.tokenHash)).toBe(true);
    expect(JSON.stringify(stored).includes(created.token)).toBe(false);
  });

  it("replaces only NFC when issuing a new tag, then rotates or revokes both from one current epoch", async () => {
    const input = await fixture("fixture-wearable-rotate");
    const qr = await createEmergency(input);
    const oldTag = await createNfc(input);
    const currentTag = await createNfc(input);
    await expect(resolveNfc(oldTag.token)).rejects.toMatchObject({ status: 404 });
    expect((await resolveEmergency(qr.token)).kind).toBe("emergency");
    expect((await resolveNfc(currentTag.token)).kind).toBe("nfc");

    const replacement = await rotateEmergency(input);
    expect(replacement.replacedCount).toBe(2);
    await expect(resolveNfc(currentTag.token)).rejects.toMatchObject({ status: 404 });
    await expect(resolveEmergency(qr.token)).rejects.toMatchObject({ status: 404 });
    expect((await resolveEmergency(replacement.token)).patientId).toBe(input.patientId);
    expect(await revokeWearables(input.patientId)).toBe(1);
    await expect(resolveEmergency(replacement.token)).rejects.toMatchObject({ status: 404 });
    expect(await emergencyLinks(input.patientId)).toMatchObject({ activeCount: 0, qr: null, nfc: null, expiresAt: null });
  });

  it("serializes two ordinary initial QR requests and keeps only the accepted current link", async () => {
    const input = await fixture("fixture-wearable-race");
    const results = await Promise.allSettled([createEmergency(input), createEmergency(input)]);
    const successful = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    expect(successful.length).toBe(1);
    expect(rejected.length).toBe(1);
    expect(rejected[0].reason).toMatchObject({ status: 409 });
    expect((await resolveEmergency(successful[0].value.token)).patientId).toBe(input.patientId);
    expect((await emergencyLinks(input.patientId)).activeCount).toBe(1);
  });

  it("returns the same unavailable state for expired and missing links", async () => {
    const input = await fixture("fixture-wearable-expired");
    const created = await createEmergency(input);
    await getStore().update("emergencyQr", created.record.id, { expiresAt: new Date(0) });
    await expect(resolveEmergency(created.token)).rejects.toMatchObject({ status: 404, message: "Emergency link unavailable." });
    await expect(resolveEmergency(undefined)).rejects.toMatchObject({ status: 404, message: "Emergency link unavailable." });
  });
});
