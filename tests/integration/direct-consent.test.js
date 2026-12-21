import request from "supertest";
import { beforeAll, describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { createSession } from "../../src/services/session.service.js";
import { getStore } from "../../src/store/index.js";

const api = request(app);
const H = "direct-hospital", B = "other-hospital", L = "direct-lab", M = "other-lab";
const subjects = ["owner-doctor", "owner-hospital", "owner-lab", "owner-other", "owner-expiry", "owner-race", "owner-history"];
const accounts = [
  ...subjects.map(id => [id, "patient"]), ["assigned", "doctor", H], ["colleague", "doctor", H],
  ["outside", "doctor", B], ["unverified", "doctor", H], ["disabled", "doctor", H],
  ["retired", "doctor", H], ["lab-staff", "lab_staff", L], ["other-lab-staff", "lab_staff", M],
  ["hospital-admin", "hospital_admin", H], ["platform", "admin"], ["dispenser", "pharmacy"],
];
const tokens = {};
const yesterday = new Date(Date.now() - 86400000);
const future = () => new Date(Date.now() + 86400000).toISOString();
const call = (role, method, path) => api[method](path).set("Authorization", "Bearer " + tokens[role]);
const grant = (patient, type, id, scope = ["records"], more = {}) => call(patient, "post", "/api/consents")
  .send({ granteeType: type, granteeId: id, scope, purpose: "Private fixture purpose", expiresAt: future(), ...more });
const lookup = (role, type, query) => call(role, "post", "/api/consents/recipients/search").send({ granteeType: type, query });
const published = (patient, type = "lab", institutionId = L) => ({
  patientId: patient, institutionId, type, title: "Synthetic published result", observedAt: yesterday, createdAt: yesterday,
  reviewed: true, status: "normal", lifecycle: "accessible", data: { values: [{ name: "Fixture", value: 1 }] },
  uploadId: "private-original", reviewNote: "private-editor-note",
});
const relation = (patient, doctor, hospitalId = H) => ({ hospitalId, patientId: patient, doctorId: doctor,
  state: "active", createdAt: yesterday });

beforeAll(async () => {
  const store = getStore();
  const docs = [];
  const add = (key, id, row) => docs.push([key, id, row]);
  for (const [id, type, name, active, verified] of [
    [H, "hospital", "Meridian Hospital", true, true], [B, "hospital", "Other Hospital", true, true],
    [L, "laboratory", "Meridian Laboratory", true, true], [M, "laboratory", "Other Lab", true, true],
    ["old-org", "hospital", "Meridian Suspended", false, true],
    ["pending-org", "hospital", "Meridian Pending", true, false], ["clinic", "clinic", "Meridian Clinic", true, true],
  ]) add("institutions", id, { type, name, active, verified, city: "Test City", licenseNumber: "private-license",
    contactEmail: "private@directory.invalid" });
  for (const [id, role, institutionId] of accounts) {
    add("users", id, { role, institutionId: institutionId || null, name: "Meridian " + id, email: id + "@consent.invalid",
      status: id === "retired" ? "inactive" : "active" });
    if (role === "patient") add("patients", id, { name: "Subject " + id, nationalId: "private-" + id, phone: "not-listed" });
    if (role === "doctor") add("doctors", id, { institutionId, verified: id !== "unverified", active: true,
      disabled: id === "disabled", specialty: "Test specialty", licenseNumber: "private-license" });
  }
  for (const owner of subjects) add("records", owner + "-record", published(owner));
  add("records", "unreviewed-result", { ...published("owner-hospital"), reviewed: false });
  add("records", "archived-result", { ...published("owner-hospital"), lifecycle: "archived" });
  add("records", "hospital-rx-document", published("owner-hospital", "prescription"));
  add("records", "other-lab-result", published("owner-lab", "lab", M));
  add("prescriptions", "doctor-only-rx", { patientId: "owner-doctor", doctorId: "assigned", status: "confirmed",
    items: [], createdAt: yesterday });
  await store.patchTogether(docs.map(([collection, id]) => [collection, id]), () => docs.map(([, , row]) => row));
  for (const [id, role] of accounts) tokens[id] = (await createSession({ id, role, email: id + "@consent.invalid" },
    { mfa: true })).accessToken;
});

describe("patient-directed consent over the authenticated HTTP boundary", () => {
  it("returns only eligible named doctors and institutions, without private staff fields or patient records", async () => {
    const doctors = await lookup("owner-doctor", "doctor", "  mErIdIaN  ")
      .expect("Cache-Control", "private, no-store").expect(200);
    expect(doctors.body.recipients.map(row => row.granteeId).sort()).toEqual(["assigned", "colleague", "outside"]);
    for (const row of doctors.body.recipients) {
      expect(Object.keys(row).sort()).toEqual(["detail", "granteeId", "granteeType", "kind", "name", "scopes"]);
      expect(row.scopes).toEqual(["records", "prescriptions"]);
    }
    const organizations = await lookup("owner-doctor", "institution", "ridian").expect(200);
    expect(organizations.body.recipients.map(row => [row.granteeId, row.kind, row.scopes])).toEqual([
      [H, "hospital", ["records"]], [L, "laboratory", ["records"]],
    ]);
    expect(JSON.stringify([doctors.body, organizations.body])).not.toMatch(/private-license|@|owner-doctor|nationalId/);
    await lookup("owner-doctor", "doctor", "m").expect(400);
    await lookup("owner-doctor", "institution", "a".repeat(81)).expect(400);
    await api.post("/api/consents/recipients/search").send({ granteeType: "doctor", query: "Meridian" }).expect(401);
    for (const role of ["assigned", "lab-staff", "hospital-admin", "platform", "dispenser"]) {
      await lookup(role, "doctor", "Meridian").expect(403);
      await grant(role, "doctor", "assigned").expect(403);
    }
  });

  it("rejects invalid or stale recipients, unsupported institution scopes, client-supplied ownership and stale expiry", async () => {
    for (const id of ["unverified", "retired", "disabled", "owner-doctor", "missing-doctor"]) {
      await grant("owner-doctor", "doctor", id).expect(404);
    }
    for (const id of ["old-org", "pending-org", "clinic", "missing-org"]) await grant("owner-doctor", "institution", id).expect(404);
    for (const scope of [["prescriptions"], ["records", "emergency"], ["demographics"]]) {
      await grant("owner-doctor", "institution", L, scope).expect(400);
      await grant("owner-doctor", "institution", H, scope).expect(400);
    }
    await grant("owner-doctor", "doctor", "assigned", []).expect(400);
    await grant("owner-doctor", "doctor", "assigned", ["records"], { purpose: "   " }).expect(400);
    await grant("owner-doctor", "doctor", "assigned", ["records"], { purpose: null }).expect(400);
    await grant("owner-doctor", "doctor", "assigned", [""]).expect(400);
    await grant("owner-doctor", "doctor", "assigned", ["records"], { expiresAt: "2099-02-30T12:00:00Z" }).expect(400);
    await grant("owner-doctor", "doctor", "assigned", ["records"], { expiresAt: "2099-04-30T12:00:00" }).expect(400);
    await grant("owner-doctor", "doctor", "assigned", ["records"], { patientId: "owner-other" }).expect(400);
    await grant("owner-doctor", "doctor", "assigned", ["records"], { granteeName: "Wrong recipient" }).expect(400);
    await grant("owner-doctor", "doctor", "assigned", ["records"], { expiresAt: yesterday.toISOString() }).expect(400);
    await grant("owner-doctor", "doctor", "assigned", ["records"], { expiresAt: null }).expect(400);
    const before = await lookup("owner-doctor", "doctor", "colleague").expect(200);
    expect(before.body.recipients).toHaveLength(1);
    await getStore().update("doctors", "colleague", { verified: false });
    try { await grant("owner-doctor", "doctor", "colleague").expect(404); }
    finally { await getStore().update("doctors", "colleague", { verified: true }); }
  });

  it("grants only the individual doctor's selected scope; only its owner may revoke; audit stores no narrative", async () => {
    const patient = "owner-doctor";
    const saved = (await grant(patient, "doctor", "assigned", ["prescriptions"]).expect(201)).body.consent;
    expect(saved).toMatchObject({ patientId: patient, granteeKind: "doctor", granteeName: "Meridian assigned", status: "active",
      scope: ["prescriptions"] });
    await call("assigned", "get", "/api/records/" + patient + "-record").expect(403);
    await call("assigned", "get", "/api/patients/" + patient).expect(403);
    const match = await call("assigned", "get", "/api/patients/search?q=owner-doctor").expect(200);
    expect(match.body.patients).toEqual([{ id: patient, name: "Subject " + patient }]);
    await call("assigned", "get", "/api/patients/" + patient + "/prescriptions").expect(200);
    await call("colleague", "get", "/api/patients/" + patient + "/prescriptions").expect(403);
    const path = "/api/consents/" + saved.id + "/revoke";
    await call("owner-other", "post", path).send({}).expect(403);
    await call("platform", "post", path).send({}).expect(403);
    expect((await call("owner-other", "get", "/api/consents/mine").expect(200)).body.consents).toEqual([]);
    const revoked = (await call(patient, "post", path).send({ reason: "Private revocation fixture" }).expect(200)).body.consent;
    expect(revoked.status).toBe("revoked");
    await call(patient, "post", path).send({}).expect(200);
    await call("assigned", "get", "/api/patients/" + patient + "/prescriptions").expect(403);
    expect((await call(patient, "get", "/api/consents/mine").expect(200)).body.consents).toEqual([revoked]);
    const audit = (await getStore().query("accessLog", { where: [{ field: "action", op: "in",
      value: ["consent_granted", "consent_revoked"] }] })).items;
    expect(audit.filter(row => row.action === "consent_revoked")).toHaveLength(1);
    expect(audit).toContainEqual(expect.objectContaining({ action: "consent_granted", metadata: {
      source: "patient_direct", scope: ["prescriptions"] } }));
    expect(JSON.stringify(audit)).not.toMatch(/Private fixture|Private revocation|Meridian assigned|owner-doctor/);
  });

  it("requires both a new-policy hospital grant and an exact current treatment assignment; confines the reader to published records", async () => {
    const owner = "owner-hospital", doc = "assigned", other = "colleague", store = getStore();
    const record = "/api/records/" + owner + "-record";
    await store.set("hospitalEnrollments", "roster", { ...relation(owner, doc), patientAgreed: true });
    await store.set("hospitalCareRelationships", "wrong-tenant-care", { ...relation(owner, other, B), hospitalAttributed: true });
    await store.set("hospitalCareRelationships", "unagreed-care", { ...relation(owner, other), hospitalAttributed: false });
    await store.set("consents", "legacy-hospital", { patientId: owner, granteeType: "institution", granteeId: H,
      status: "active", scope: ["records"], expiresAt: future(), grantedAt: yesterday });
    await call(doc, "get", record).expect(403);
    const saved = (await grant(owner, "institution", H).expect(201)).body.consent;
    expect(saved).toMatchObject({ granteeName: "Meridian Hospital", granteeKind: "hospital", scope: ["records"] });
    expect(saved.accessPolicy).toBeUndefined();
    const result = (await call(doc, "get", record).expect(200)).body;
    expect(result).toMatchObject({ patientId: owner, reviewed: true, title: "Synthetic published result" });
    expect(JSON.stringify(result)).not.toMatch(/private-original|private-editor-note/);
    expect((await call(doc, "get", "/api/records?patientId=" + owner).expect(200)).body.items.map(row => row.id))
      .toEqual([owner + "-record"]);
    expect((await call(doc, "post", "/api/analytics/dashboard/records").send({ patientId: owner }).expect(200))
      .body.records.map(row => row.id)).toEqual([owner + "-record"]);
    expect((await call(doc, "get", "/api/patients/" + owner).expect(200)).body).toEqual({ name: "Subject " + owner, id: owner });
    expect((await call(doc, "get", "/api/patients/search?q=" + owner).expect(200)).body.patients)
      .toEqual([{ id: owner, name: "Subject " + owner }]);
    expect((await call(doc, "get", "/api/consents/grantee").expect(200)).body.consents.map(row => row.id)).toContain(saved.id);
    for (const role of [other, "outside", "unverified", "platform", "hospital-admin", "dispenser", "lab-staff"]) {
      await call(role, "get", record).expect(403);
    }
    for (const path of [record + "/original", "/api/records/unreviewed-result", "/api/records/hospital-rx-document",
      "/api/records/archived-result", "/api/patients/" + owner + "/prescriptions", "/api/analytics/patient/" + owner]) {
      await call(doc, "get", path).expect(403);
    }
    await call(doc, "post", "/api/records/manual").send({ patientId: owner }).expect(403);
    await call(doc, "post", record + "/archive").send({}).expect(403);
    // Roster transfers and actual ended relationships take effect with the same signed-in sessions.
    await store.update("hospitalEnrollments", "roster", { doctorId: null });
    await call(doc, "get", record).expect(403);
    await store.set("hospitalCareRelationships", "treating", { ...relation(owner, other), hospitalAttributed: true });
    await call(other, "get", record).expect(200);
    await store.update("institutions", H, { verified: false });
    try { await call(other, "get", record).expect(403); }
    finally { await store.update("institutions", H, { verified: true }); }
    await store.update("hospitalCareRelationships", "treating", { endedAt: new Date() });
    await call(other, "get", record).expect(403);
    await store.update("hospitalEnrollments", "roster", { doctorId: doc });
    await call(doc, "get", record).expect(200);
    await call(owner, "post", "/api/consents/" + saved.id + "/revoke").send({}).expect(200);
    await call(doc, "get", record).expect(403);
    expect((await call(doc, "get", "/api/patients/search?q=" + owner).expect(200)).body.patients).toEqual([]);
  });

  it("keeps laboratory consent inside its own laboratory/result types and stops it on loss of eligibility or revocation", async () => {
    const owner = "owner-lab", record = "/api/records/" + owner + "-record";
    const saved = (await grant(owner, "institution", L).expect(201)).body.consent;
    expect(saved.granteeKind).toBe("laboratory");
    await call("lab-staff", "get", record).expect(200);
    await call("other-lab-staff", "get", record).expect(403);
    await call("lab-staff", "get", "/api/records/other-lab-result").expect(403);
    await call("lab-staff", "get", "/api/patients/" + owner).expect(403);
    await call("assigned", "get", record).expect(403);
    await getStore().update("institutions", L, { verified: false });
    try { await call("lab-staff", "get", record).expect(403); }
    finally { await getStore().update("institutions", L, { verified: true }); }
    await call(owner, "post", "/api/consents/" + saved.id + "/revoke").send({}).expect(200);
    await call("lab-staff", "get", record).expect(403);
  });

  it("does not combine an earlier treatment assignment with a later authority snapshot", async () => {
    const owner = "owner-race", doc = "assigned", store = getStore();
    await store.set("hospitalEnrollments", "race-assignment", { ...relation(owner, doc), patientAgreed: true });
    await grant(owner, "institution", H).expect(201);
    const atomic = store.patchTogether.bind(store);
    let intervened = false;
    const spy = vi.spyOn(store, "patchTogether").mockImplementation(async (refs, compute) => {
      if (!intervened && refs.some(([collection, id]) => collection === "hospitalEnrollments" && id === "race-assignment")) {
        intervened = true;
        await atomic([["hospitalEnrollments", "race-assignment"]], () => [{ state: "ended", endedAt: new Date() }]);
      }
      return atomic(refs, compute);
    });
    try {
      await call(doc, "get", "/api/records/" + owner + "-record").expect(403);
      expect(intervened).toBe(true);
    } finally { spy.mockRestore(); }
  });

  it("keeps older grants discoverable beyond a page, even a valid legacy grant without a recorded issue date", async () => {
    const owner = "owner-history", doc = "assigned", store = getStore();
    const history = Array.from({ length: 205 }, (_, i) => ["consents", "000-history-" + i]);
    const base = { patientId: owner, granteeType: "doctor", granteeId: doc, scope: ["records"], status: "active" };
    await store.patchTogether(history, () => history.map(() => ({ ...base, grantedAt: yesterday, expiresAt: yesterday })));
    await store.set("consents", "zzz-valid-legacy", { ...base, expiresAt: future() });
    const list = (await call(owner, "get", "/api/consents/mine").expect(200)).body.consents;
    expect(list).toHaveLength(206);
    expect(list).toContainEqual(expect.objectContaining({ id: "zzz-valid-legacy", granteeName: "Meridian assigned" }));
    const record = "/api/records/" + owner + "-record";
    await call(doc, "get", record).expect(200);
    await call(owner, "post", "/api/consents/zzz-valid-legacy/revoke").send({}).expect(200);
    await call(doc, "get", record).expect(403);
  });

  it("stops expired institutional access without forcing a new session or rewriting patient history", async () => {
    const owner = "owner-expiry", record = "/api/records/" + owner + "-record";
    await getStore().set("hospitalEnrollments", "expiry-roster", { ...relation(owner, "assigned"), patientAgreed: true });
    const saved = (await grant(owner, "institution", H).expect(201)).body.consent;
    await call("assigned", "get", record).expect(200);
    await getStore().update("consents", saved.id, { expiresAt: yesterday });
    await call("assigned", "get", record).expect(403);
    const history = (await call(owner, "get", "/api/consents/mine").expect(200)).body.consents;
    expect(history[0]).toMatchObject({ id: saved.id, expiresAt: yesterday.toISOString() });
  });
});
