import { randomUUID } from "node:crypto";
import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../../src/app.js";
import { createSession } from "../../src/services/session.service.js";
import { getStore } from "../../src/store/index.js";

const api = request(app);
const store = getStore();
const patientId = "clarification-pt";
const authorId = "clarification-doctor";
const outsiderId = "clarification-doctor-other";
const labId = "clarification-lab";
const labColleagueId = "clarification-lab-colleague";
const doctorGrant = "clarification-doctor-grant";
const labGrant = "clarification-lab-grant";
const sourceLab = "clarification-lab-source";
const tokens = {};
const endpoint = key => "/api/records/" + key + "/clarifications";
const bearer = key => ({ Authorization: "Bearer " + tokens[key] });

beforeAll(async () => {
  await store.set("institutions", sourceLab, { name: "Synthetic Lab", type: "laboratory", active: true, verified: true });
  await store.set("institutions", "other-clarification-lab", { name: "Another Lab", type: "laboratory", active: true, verified: true });
  const accounts = [
    [patientId, "patient"], ["clarification-pt-other", "patient"],
    [authorId, "doctor"], [outsiderId, "doctor"],
    [labId, "lab_staff", sourceLab], [labColleagueId, "lab_staff", sourceLab],
    ["clarification-lab-outsider", "lab_staff", "other-clarification-lab"],
    ["clarification-admin", "admin"], ["clarification-hospital", "hospital_admin"], ["clarification-pharmacy", "pharmacy"],
  ];
  for (const [id, role, institutionId] of accounts) {
    const user = { id, name: "Synthetic " + role, role, email: id + "@example.invalid", status: "active", ...(institutionId && { institutionId }) };
    await store.set("users", id, user);
    if (role === "doctor") await store.set("doctors", id, { verified: true, active: true });
    if (role === "patient") await store.set("patients", id, { name: user.name });
    const session = await createSession(user);
    tokens[id] = session.accessToken;
  }
  for (const [id, type, granteeId, scope] of [
    [doctorGrant, "doctor", authorId, ["records"]], ["clarification-doctor-colleague-grant", "doctor", outsiderId, ["records"]],
    [labGrant, "institution", sourceLab, ["records"]], ["clarification-outside-lab-grant", "institution", "other-clarification-lab", ["records"]],
  ]) {
    await store.set("consents", id, { patientId, granteeType: type, granteeId, scope,
      ...(type === "institution" && { granteeKind: "laboratory" }),
      grantedAt: new Date(), status: "active", expiresAt: new Date(Date.now() + 3_600_000) });
  }
});

const record = (extra = {}) => ({
  patientId, type: "vital", observedAt: "2026-08-11T00:00:00.000Z", title: "Synthetic immutable chart",
  lifecycle: "accessible", status: "normal", source: "clinic", reviewed: true, uploadedBy: authorId,
  data: { values: [{ name: "Fixture measure", value: 123, unit: "units" }] },
  uploadId: "encrypted-original-fixture", ...extra,
});
const draft = (extra = {}) => ({ text: "Synthetic clarification added beside the original record.", clientId: randomUUID(), ...extra });

describe("append-only published record clarifications", () => {
  it("allows a consented original doctor, is idempotent, and never rewrites the record or logs narrative", async () => {
    const key = "clarification-original";
    await store.set("records", key, record());
    const before = await store.get("records", key);
    const data = draft();
    const same = () => api.post(endpoint(key)).set(bearer(authorId)).send(data);
    const outcomes = await Promise.all([same(), same()]);
    expect(outcomes.map(result => result.status).sort()).toEqual([200, 201]);
    const item = outcomes[0].body.item;
    expect(outcomes[1].body.item.id).toBe(item.id);
    expect(item).toMatchObject({ text: data.text, authorName: "Synthetic doctor", authorRole: "doctor" });
    expect(item).not.toHaveProperty("authorId");
    expect(item).not.toHaveProperty("patientId");
    await api.post(endpoint(key)).set(bearer(authorId)).send({ ...data, text:"Changed narrative is a new addendum." }).expect(409);
    await api.post(endpoint(key)).set(bearer(authorId)).send(draft({ dose: "Do not accept extra fields" })).expect(400);
    await api.patch(endpoint(key)).set(bearer(authorId)).send(data).expect(404);
    await api.delete(endpoint(key)).set(bearer(authorId)).expect(404);
    const mine = await api.get(endpoint(key)).set(bearer(patientId)).expect(200);
    expect(mine.headers["cache-control"]).toBe("no-store");
    expect(mine.body).toMatchObject({ items: [item], mayAppend: false, nextCursor: null });
    const doctor = await api.get(endpoint(key)).set(bearer(authorId)).expect(200);
    expect(doctor.body.mayAppend).toBe(true);
    expect(await store.get("records", key)).toEqual(before);
    const audit = await store.query("accessLog", { where: [{ field: "action", op: "==", value: "record_clarification_added" }] });
    expect(audit.items.length).toBe(1);
    expect(JSON.stringify(audit.items)).not.toContain(data.text);
  });

  it("allows a second consented clinician to read, not modify, and blocks every unrelated role", async () => {
    const key = "clarification-role-check";
    await store.set("records", key, record());
    await api.get(endpoint(key)).expect(401);
    await api.post(endpoint(key)).set(bearer(patientId)).send(draft()).expect(403);
    await api.get(endpoint(key)).set(bearer("clarification-pt-other")).expect(403);
    for (const role of ["admin", "hospital", "pharmacy"]) {
      await api.get(endpoint(key)).set(bearer("clarification-" + role)).expect(403);
      await api.post(endpoint(key)).set(bearer("clarification-" + role)).send(draft()).expect(403);
    }
    expect((await api.get(endpoint(key)).set(bearer(outsiderId)).expect(200)).body.mayAppend).toBe(false);
    await api.post(endpoint(key)).set(bearer(outsiderId)).send(draft()).expect(403);
    await api.get(endpoint(key)).set(bearer(labId)).expect(404);
  });

  it("requires the original lab author and exact current institutional grant", async () => {
    const key = "clarification-lab-result";
    await store.set("records", key, record({ type: "lab", uploadedBy: labId, institutionId: sourceLab, source: "lab_upload" }));
    const before = await store.get("records", key);
    await api.post(endpoint(key)).set(bearer(labId)).send(draft()).expect(201);
    expect((await api.get(endpoint(key)).set(bearer(labColleagueId)).expect(200)).body.mayAppend).toBe(false);
    await api.post(endpoint(key)).set(bearer(labColleagueId)).send(draft()).expect(403);
    await api.get(endpoint(key)).set(bearer("clarification-lab-outsider")).expect(404);
    await api.post(endpoint(key)).set(bearer(authorId)).send(draft()).expect(403);
    await store.update("consents", labGrant, { status: "revoked", revokedAt: new Date() });
    await api.get(endpoint(key)).set(bearer(labId)).expect(403);
    await api.post(endpoint(key)).set(bearer(labId)).send(draft()).expect(403);
    expect((await api.get(endpoint(key)).set(bearer(patientId)).expect(200)).body.items).toHaveLength(1);
    expect(await store.get("records", key)).toEqual(before);
  });

  it("rejects review drafts, archived items, prescription rows, and revoked doctor consent", async () => {
    for (const [key, extra] of [["clarification-draft", { reviewed: false, status: "needs_review" }],
      ["clarification-archived", { lifecycle: "archived" }], ["clarification-rx", { type: "prescription" }]]) {
      await store.set("records", key, record(extra));
      await api.post(endpoint(key)).set(bearer(authorId)).send(draft()).expect(404);
      await api.get(endpoint(key)).set(bearer(patientId)).expect(404);
    }
    await store.set("records", "clarification-revoked", record());
    await store.update("consents", doctorGrant, { status: "revoked", revokedAt: new Date() });
    await api.post(endpoint("clarification-revoked")).set(bearer(authorId)).send(draft()).expect(403);
  });
});
