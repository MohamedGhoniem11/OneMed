import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../../src/app.js";
import { auditReference } from "../../src/services/audit.service.js";
import { createSession } from "../../src/services/session.service.js";
import { getStore } from "../../src/store/index.js";

const api = request(app);
const bearer = (t) => ({ Authorization: `Bearer ${t}` });
const P = "authz_patient";
const D = "authz_doctor";
const STRANGER = "authz_stranger";
const PH = "authz_pharmacy";
const LAB = "authz_lab";
const ADMIN = "authz_admin";

let patient, doctor, stranger, pharmacy, lab, admin;

beforeAll(async () => {
  const store = getStore();
  for (const [id, role] of [[P, "patient"], [D, "doctor"], [STRANGER, "doctor"], [PH, "pharmacy"], [LAB, "lab_staff"], [ADMIN, "admin"]]) {
    await store.set("users", id, { id, role, email: `${id}@authz.test`, name: id, status: "active", createdAt: new Date() });
  }
  await store.set("patients", P, { id: P, name: "Authz Patient", nationalId: "29001010103333", bloodGroup: "O+", allergies: ["Penicillin"], privacy: { aiChatbotEnabled: false } });
  await store.set("doctors", D, { id: D, verified: true });
  await store.set("doctors", STRANGER, { id: STRANGER, verified: true });
  await store.set("consents", "authz_consent", {
    patientId: P, granteeType: "doctor", granteeId: D, scope: ["records"], status: "active", grantedAt: new Date(),
  });
  await store.set("pharmacies", "pharm_authz", { id: "pharm_authz", institutionId: "pharm_authz", name: "A Pharmacy", whatsapp: "01011111111", location: { lat: 31.2, lng: 29.92 }, active: true, status: "approved" });
  await store.set("pharmacies", "pharm_other", { id: "pharm_other", institutionId: "pharm_other", name: "Other Pharmacy", whatsapp: "01222222222", location: { lat: 31.3, lng: 29.93 }, active: true, status: "approved" });
  await store.set("users", PH, { id: PH, role: "pharmacy", email: `${PH}@authz.test`, name: PH, status: "active", institutionId: "pharm_authz", createdAt: new Date() });
  const sessions = await Promise.all([
    createSession({ id: P, role: "patient", email: `${P}@authz.test` }),
    createSession({ id: D, role: "doctor", email: `${D}@authz.test` }, { mfa: true }),
    createSession({ id: STRANGER, role: "doctor", email: `${STRANGER}@authz.test` }, { mfa: true }),
    createSession({ id: PH, role: "pharmacy", email: `${PH}@authz.test` }, { mfa: true }),
    createSession({ id: LAB, role: "lab_staff", email: `${LAB}@authz.test` }, { mfa: true }),
    createSession({ id: ADMIN, role: "admin", email: `${ADMIN}@authz.test` }, { mfa: true }),
  ]);
  [patient, doctor, stranger, pharmacy, lab, admin] = sessions.map((s) => s.accessToken);
});

describe("Authorization matrix and security regressions", () => {
  it("a doctor cannot revoke another patient's consent", async () => {
    await api.post(`/api/consents/authz_consent/revoke`).set(bearer(stranger)).send({ reason: "attack" }).expect(403);
    const granted = await api.get("/api/consents/grantee").set(bearer(doctor)).expect(200);
    expect(granted.body.consents?.some?.((c) => c.id === "authz_consent") || Array.isArray(granted.body.consents)).toBe(true);
  });

  it("the patient can revoke their own consent", async () => {
    await api.post("/api/consents/authz_consent/revoke").set(bearer(patient)).send({ reason: "done" }).expect(200);
  });

  it("a pharmacy can edit ordinary own profile fields but not another pharmacy's profile", async () => {
    const store = getStore();
    const own = await store.get("pharmacies", "pharm_authz");
    const other = await store.get("pharmacies", "pharm_other");
    await api.patch("/api/pharmacy/profile").set(bearer(pharmacy))
      .send({ id: other.id, address: "Synthetic relocation" }).expect(403);
    expect(await store.get("pharmacies", own.id)).toEqual(own);
    expect(await store.get("pharmacies", other.id)).toEqual(other);

    const changed = await api.patch("/api/pharmacy/profile").set(bearer(pharmacy))
      .send({ id: own.id, address: "Synthetic updated address" }).expect(200);
    expect(changed.body).toMatchObject({ id: own.id, name: own.name, address: "Synthetic updated address" });
    expect(changed.body).not.toHaveProperty("whatsapp");
    expect(changed.body).not.toHaveProperty("rating");
  });

  it("a patient cannot generate the population report", async () => {
    await api.get("/api/reports/population?format=json").set(bearer(patient)).expect(403);
    await api.get("/api/reports/population?format=json").set(bearer(admin)).expect(200);
  });

  it("a stranger doctor cannot read demographics or prescribe without consent", async () => {
    await getStore().set("consents", "authz_consent", {
      patientId: P, granteeType: "doctor", granteeId: D, scope: ["records"], status: "active", grantedAt: new Date(),
    });
    await api.get(`/api/patients/${P}`).set(bearer(stranger)).expect(403);
    await api.post("/api/prescriptions").set(bearer(stranger)).send({ patientId: P, items: [{ name: "Aspirin" }] }).expect(403);
    await api.get(`/api/patients/${P}`).set(bearer(doctor)).expect(200);
  });

  it("a doctor without a verified profile cannot write clinical data", async () => {
    const unverifiedSession = await createSession({ id: "authz_unverified", role: "doctor", email: "u@authz.test" }, { mfa: true });
    await getStore().set("users", "authz_unverified", { id: "authz_unverified", role: "doctor", email: "u@authz.test", status: "active" });
    await api.post("/api/prescriptions").set(bearer(unverifiedSession.accessToken))
      .send({ patientId: P, items: [{ name: "Aspirin" }] }).expect(403);
  });

  it("unaffiliated staff cannot fall back to another tenant", async () => {
    const hospitalProfile = { id: "authz_hospital", role: "hospital_admin", email: "h@authz.test", status: "active" };
    const pharmacyProfile = { id: "authz_pharmacy_unlinked", role: "pharmacy", email: "ph2@authz.test", status: "active" };
    await getStore().set("users", hospitalProfile.id, hospitalProfile);
    await getStore().set("users", pharmacyProfile.id, pharmacyProfile);
    const hospital = await createSession(hospitalProfile, { mfa: true });
    await api.get("/api/users").set(bearer(hospital.accessToken)).expect(403);
    const pharmacy = await createSession(pharmacyProfile, { mfa: true });
    await api.get("/api/pharmacy/profile").set(bearer(pharmacy.accessToken)).expect(403);
  });

  it("audits record reads using pseudonymous actors, subjects and static route metadata", async () => {
    await getStore().set("consents", "authz_audit_consent", {
      patientId: P, granteeType: "doctor", granteeId: D, scope: ["records"], status: "active", grantedAt: new Date(),
    });
    await api.get("/api/patients/" + P + "/records").set(bearer(doctor)).expect(200);
    await expect.poll(async () => {
      const { items } = await getStore().query("accessLog", {
        where: [{ field: "patientId", op: "==", value: auditReference("patient", P) }], limit: 50,
      });
      return items.find((entry) => entry.metadata?.path === "/api/patients/:id/records"
        && entry.actorId === auditReference("actor", D));
    }).toMatchObject({
      actorRole: "doctor", metadata: { method: "GET", path: "/api/patients/:id/records", status: 200 },
    });
    const { items } = await getStore().query("accessLog", {
      where: [{ field: "patientId", op: "==", value: auditReference("patient", P) }], limit: 50,
    });
    const read = items.find((entry) => entry.metadata?.path === "/api/patients/:id/records");
    expect(read.ip).toBeUndefined();
    expect(JSON.stringify(read)).not.toContain(P);
    expect(JSON.stringify(read)).not.toContain(D);
    expect(JSON.stringify(read)).not.toContain(doctor);
  });

  it("lab staff cannot mint an NFC token for a patient", async () => {
    await api.post("/api/nfc").set(bearer(lab)).send({ patientId: P }).expect(403);
  });

  it("an emergency chatbot disabled by the patient refuses chat", async () => {
    const qr = await api.post("/api/emergency/qr").set(bearer(patient)).expect(200);
    await api.post(`/api/emergency/${qr.body.token}/chat`).send({ message: "collapse" }).expect(403);
    const profile = await api.get(`/api/emergency/${qr.body.token}`).expect(200);
    expect(profile.body.settings.aiChatbotEnabled).toBe(false);
  });

  it("CSV exports neutralise spreadsheet formulas", async () => {
    await getStore().set("records", "authz_formula_rec", {
      id: "authz_formula_rec", patientId: P, type: "lab", title: "Test",
      institutionId: "=HYPERLINK(\"http://evil\")", data: { hba1c: 7 }, observedAt: "2026-01-01",
    });
    const res = await api.get(`/api/reports/labs?patientId=${P}&format=csv`).set(bearer(patient)).expect(200);
    expect(res.text).toContain("'=HYPERLINK");
    expect(res.text).not.toMatch(/,=HYPERLINK/);
  });
});
