import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../../src/app.js";
import { createSession } from "../../src/services/session.service.js";
import { getStore } from "../../src/store/index.js";

const api = request(app);
const PATIENT = "rx_publication_patient";
const SECOND_PATIENT = "rx_publication_patient_two";
const DOCTOR = "rx_publication_doctor";
const PHARMACY = "rx_publication_pharmacy";
const ADMIN = "rx_publication_admin";
const PHARMACY_ID = "rx_publication_partner";
const firstGrant = "rx_publication_grant_first";
const secondGrant = "rx_publication_grant_second";
const tokens = {};
const now = new Date();
const medication = { name: "Synthetic fixture item", dosage: "fixture dose label" };
const as = (id) => ({ Authorization: "Bearer " + tokens[id] });

beforeAll(async () => {
  const store = getStore();
  for (const [id, role] of [[PATIENT, "patient"], [SECOND_PATIENT, "patient"], [DOCTOR, "doctor"], [PHARMACY, "pharmacy"], [ADMIN, "admin"]]) {
    const user = { id, name: "Synthetic " + role, role, email: id + "@example.com", status: "active",
      ...(role === "pharmacy" ? { institutionId: PHARMACY_ID } : {}) };
    await store.set("users", id, user);
    tokens[id] = (await createSession(user, { mfa: true })).accessToken;
  }
  for (const id of [PATIENT, SECOND_PATIENT]) {
    await store.set("patients", id, { id, userId: id, name: "Synthetic patient" });
  }
  await store.set("doctors", DOCTOR, { id: DOCTOR, verified: true });
  await store.set("pharmacies", PHARMACY_ID, {
    id: PHARMACY_ID, institutionId: PHARMACY_ID, name: "Synthetic pharmacy", status: "approved", active: true,
  });
  for (const [id, patientId] of [[firstGrant, PATIENT], [secondGrant, SECOND_PATIENT]]) {
    await store.set("consents", id, { patientId, granteeType: "doctor", granteeId: DOCTOR,
      scope: ["prescriptions"], status: "active", grantedAt: now, createdAt: now });
  }
});

const createDraft = (patientId = PATIENT) =>
  api.post("/api/prescriptions").set(as(DOCTOR)).send({ patientId, items: [medication] }).expect(201);
const confirm = (id, items) =>
  api.post("/api/prescriptions/" + id + "/confirm").set(as(DOCTOR)).send({ confirmed: true, items });

describe("verified prescription publication", () => {
  it("shows an authored draft only to its treating clinician until explicit confirmation", async () => {
    const { body: draft } = await createDraft();
    const clinician = await api.get("/api/prescriptions").set(as(DOCTOR)).expect(200);
    expect(clinician.body.prescriptions.map((x) => x.id)).toContain(draft.id);
    for (const path of ["/api/prescriptions", "/api/prescriptions/patient/" + PATIENT]) {
      const portal = await api.get(path).set(as(PATIENT)).expect(200);
      expect(portal.body.prescriptions.map((x) => x.id)).not.toContain(draft.id);
    }
    const inbox = await api.get("/api/pharmacy/orders").set(as(PHARMACY)).expect(200);
    expect(inbox.body.orders.map((x) => x.id)).not.toContain(draft.id);
    await api.get("/api/prescriptions").set(as(ADMIN)).expect(403);
    await confirm(draft.id, [medication]).expect(200);
    const portal = await api.get("/api/prescriptions").set(as(PATIENT)).expect(200);
    const published = portal.body.prescriptions.find((x) => x.id === draft.id);
    expect(published?.status).toBe("confirmed");
    expect(published?.items[0].dosage).toBe(medication.dosage);
  });

  it("requires a non-empty and unambiguous clinician-entered dose before publishing", async () => {
    const { body: draft } = await createDraft();
    await confirm(draft.id, [{ name: medication.name }]).expect(400);
    await confirm(draft.id, [{ ...medication, dose: "different fixture label" }]).expect(400);
    const stored = await getStore().get("prescriptions", draft.id);
    expect(stored.status).toBe("pending");
    expect(stored.linkToken).toBeUndefined();
    await confirm(draft.id, [{ name: medication.name, dose: medication.dosage }]).expect(200);
  });

  it("reauthorizes the treating relationship when the clinician publishes", async () => {
    const { body: draft } = await createDraft(SECOND_PATIENT);
    await api.post("/api/consents/" + secondGrant + "/revoke").set(as(SECOND_PATIENT))
      .send({ reason: "Synthetic consent ended" }).expect(200);
    await confirm(draft.id, [medication]).expect(403);
    const stored = await getStore().get("prescriptions", draft.id);
    expect(stored.status).toBe("pending");
    expect(stored.linkToken).toBeUndefined();
  });
});

describe("Plan 05 token-free prescription publication", () => {
  const fullItem = {
    name: "Synthetic label", dose: "Synthetic amount", frequency: "Synthetic schedule", duration: "Synthetic period",
    instructions: "Fictional fixture text",
  };
  const manual = (actor = DOCTOR, body = {}, patientId = PATIENT) =>
    api.post("/api/prescriptions/manual").set(as(actor)).send({ patientId, items: [fullItem], ...body });
  const noLegacyLinks = (row) => {
    for (const field of ["linkToken", "linkExpiresAt", "fulfillmentLink", "whatsappUrl", "currentAssignmentId"]) {
      expect(Object.hasOwn(row, field)).toBe(false);
    }
  };

  it("publishes a validated manual prescription and only one data-minimized patient alert, without an assignment", async () => {
    const store = getStore();
    const notices = async () => (await store.query("notifications", {
      where: [{ field: "userId", op: "==", value: PATIENT }],
    })).items;
    const before = await notices();
    const { body } = await manual(DOCTOR, {
      diagnosis: "Synthetic clinical label", reason: "Synthetic follow-up", notes: "Synthetic private note",
    }).expect(201);
    expect(body).toMatchObject({
      status: "confirmed", extractionStatus: "confirmed", source: "manual",
      doctorId: DOCTOR, patientId: PATIENT, reason: "Synthetic follow-up", notes: "Synthetic private note",
      pharmacyId: null, pharmacyName: null, orderStatus: null, conversationId: null,
    });
    expect(body.items).toMatchObject([{ ...fullItem, dosage: fullItem.dose }]);
    noLegacyLinks(body);

    const stored = await store.get("prescriptions", body.id);
    expect(stored.currentAssignmentId).toBeNull();
    expect(stored.linkToken).toBeUndefined();
    expect((await store.query("fulfillmentLinks")).items).toHaveLength(0);
    const portal = await api.get("/api/prescriptions/" + body.id).set(as(PATIENT)).expect(200);
    expect(portal.body).toMatchObject({ id: body.id, status: "confirmed" });
    await api.get("/api/prescriptions/" + body.id).set(as(SECOND_PATIENT)).expect(404);
    expect((await notices()).filter((note) => !before.some((prior) => prior.id === note.id))).toEqual([
      expect.objectContaining({ title: "OneMed update", body: "Open OneMed to view it.", type: "prescription", read: false }),
    ]);
    const { items: logs } = await store.query("accessLog", {
      where: [{ field: "action", op: "==", value: "prescription_created" }],
    });
    expect(logs.some((entry) => entry.metadata?.format === "manual" && entry.metadata?.items === 1
      && !JSON.stringify(entry.metadata).includes("Synthetic"))).toBe(true);
  });

  it("requires active prescription authorization and rejects patient, admin and pharmacy authors", async () => {
    for (const actor of [PATIENT, ADMIN, PHARMACY]) await manual(actor).expect(403);
    const store = getStore();
    const notConsented = "rx_publication_records_only";
    await store.set("users", notConsented, {
      name: "Synthetic patient", role: "patient", status: "active", email: "records-only@example.com",
    });
    await store.set("patients", notConsented, { name: "Synthetic patient" });
    await store.set("consents", "records-only-on-second", {
      patientId: notConsented, granteeType: "doctor", granteeId: DOCTOR,
      scope: ["records"], status: "active", grantedAt: new Date(),
    });
    await store.set("consents", "expired-rx-on-second", {
      patientId: notConsented, granteeType: "doctor", granteeId: DOCTOR,
      scope: ["prescriptions"], status: "active", expiresAt: new Date(Date.now() - 60_000), grantedAt: new Date(),
    });
    await manual(DOCTOR, {}, notConsented).expect(403);
    await store.update("doctors", DOCTOR, { verified: false });
    try { await manual(DOCTOR).expect(403); }
    finally { await store.update("doctors", DOCTOR, { verified: true }); }
  });

  it("requires complete authored medicine fields and refuses clinician-side assignment fields", async () => {
    for (const field of ["name", "dose", "frequency", "duration"]) {
      await manual(DOCTOR, { items: [{ ...fullItem, [field]: " " }] }).expect(400);
    }
    await manual(DOCTOR, { items: [{ ...fullItem, dosage: "Conflicting amount" }] }).expect(400);
    await manual(DOCTOR, { items: [] }).expect(400);
    await manual(DOCTOR, { pharmacyId: PHARMACY_ID }).expect(400);
    await api.post("/api/prescriptions").set(as(DOCTOR))
      .send({ patientId: PATIENT, pharmacyId: PHARMACY_ID, items: [medication] }).expect(400);
  });

  it("confirms a reviewed draft once under concurrent requests without minting a link", async () => {
    const { body: draft } = await createDraft();
    const store = getStore();
    const filter = { where: [{ field: "userId", op: "==", value: PATIENT }] };
    const before = (await store.query("notifications", filter)).items.length;
    const results = await Promise.all([confirm(draft.id, [medication]), confirm(draft.id, [medication])]);
    expect(results.map(({ status }) => status).sort()).toEqual([200, 409]);
    const result = results.find(({ status }) => status === 200).body;
    noLegacyLinks(result);
    expect(result.status).toBe("confirmed");
    expect((await store.query("notifications", filter)).items).toHaveLength(before + 1);
    expect((await store.query("fulfillmentLinks")).items).toHaveLength(0);
  });

  it("projects retired link metadata out of legacy prescription aliases and direct reads", async () => {
    const store = getStore();
    const id = "legacy-published-rx";
    await store.set("prescriptions", id, {
      id, status: "confirmed", doctorId: DOCTOR, patientId: PATIENT, items: [medication],
      linkToken: "unused synthetic legacy marker", linkExpiresAt: new Date(), fulfillmentLink: "https://example.invalid/legacy",
      whatsappUrl: "https://example.invalid/outbound", createdAt: new Date(),
    });
    const { body } = await api.get("/api/prescriptions/" + id).set(as(PATIENT)).expect(200);
    noLegacyLinks(body);
    for (const path of ["/api/prescriptions", "/api/prescriptions/patient/" + PATIENT, "/api/patients/" + PATIENT + "/prescriptions"]) {
      const result = await api.get(path).set(as(PATIENT)).expect(200);
      const row = result.body.prescriptions.find((one) => one.id === id);
      expect(row?.status).toBe("confirmed");
      noLegacyLinks(row);
    }
  });
});
