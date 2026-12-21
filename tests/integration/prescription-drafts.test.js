import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../../src/app.js";
import { createSession } from "../../src/services/session.service.js";
import { getStore } from "../../src/store/index.js";

const api = request(app);
const store = getStore();
const A = "draft_author", B = "draft_other", P = "draft_patient", M = "draft_admin", PH = "draft_pharmacy";
const firstOrg = "draft_clinic", otherOrg = "draft_other_clinic", grantA = "draft_grant_A";
const tokens = new Map();
const as = who => ({ Authorization: "Bearer " + tokens.get(who) });
const draftPath = id => "/api/prescriptions/" + id + "/draft";
const item = { name: "Synthetic label to preserve", dosage: "Synthetic source dose", frequency: "Fictional schedule" };
const open = (id, who = A) => api.get(draftPath(id)).set(as(who));
const discard = (id, who = A) => api.delete(draftPath(id)).set(as(who));
const publish = id => api.post("/api/prescriptions/" + id + "/confirm").set(as(A)).send({ confirmed: true, items: [item] });
const make = (who = A) => api.post("/api/prescriptions").set(as(who)).send({
  patientId: P, items: [item], notes: "Synthetic prescriber note kept in history",
}).expect(201);

beforeAll(async () => {
  for (const id of [firstOrg, otherOrg]) await store.set("institutions", id, { name: id, type: "clinic", active: true });
  for (const [uid, role, institutionId] of [[A, "doctor", firstOrg], [B, "doctor", firstOrg], [P, "patient"], [M, "admin"], [PH, "pharmacy"]]) {
    const account = await store.set("users", uid, { email: uid + "@example.invalid", name: "Synthetic " + role, role, status: "active",
      ...(institutionId && { institutionId }) });
    tokens.set(uid, (await createSession(account)).accessToken);
  }
  await store.set("patients", P, { name: "Synthetic subject" });
  for (const [uid, grant] of [[A, grantA], [B, "draft_grant_b"]]) {
    await store.set("doctors", uid, { verified: true, active: true, institutionId: firstOrg });
    await store.set("consents", grant, { patientId: P, granteeType: "doctor", granteeId: uid,
      scope: ["prescriptions"], status: "active", grantedAt: new Date() });
  }
});

describe("scoped prescription draft resume and discard", () => {
  it("opens the exact authored draft, denies other roles and authors, and leaves the original entry on discard", async () => {
    const first = (await make()).body;
    const second = (await make(B)).body;
    const saved = (await open(first.id).expect(200)).body;
    expect(saved).toMatchObject({ id: first.id, items: [item], status: "pending", pharmacyId: null });
    await open(second.id).expect(404);
    await open(first.id, B).expect(404);
    await discard(first.id, B).expect(404);
    await api.get(draftPath(first.id)).expect(401);
    for (const uid of [P, M, PH]) {
      await open(first.id, uid).expect(403);
      await discard(first.id, uid).expect(403);
    }
    await api.get("/api/prescriptions/" + first.id).set(as(P)).expect(404);
    await discard(first.id).send({ notes: "Unexpected replacement" }).expect(400);
    await discard(first.id).expect(200, { id: first.id, status: "discarded" });
    await discard(first.id).expect(404);
    await open(first.id).expect(404);
    await api.get("/api/prescriptions/" + first.id).set(as(A)).expect(404);
    await publish(first.id).expect(409);
    const visible = (await api.get("/api/prescriptions").set(as(A)).expect(200)).body.prescriptions;
    expect(visible.some(rx => rx.id === first.id)).toBe(false);
    const stored = await store.get("prescriptions", first.id);
    expect(stored).toMatchObject({ id: first.id, status: "discarded", discardedBy: A, items: [item],
      notes: "Synthetic prescriber note kept in history", orderStatus: null });
    expect(stored.discardedAt).toBeTruthy();
    const events = (await store.query("accessLog", { where: [{ field: "action", op: "==", value: "prescription_draft_discarded" }] })).items;
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events)).not.toMatch(/Synthetic label|Synthetic source dose|Synthetic prescriber note/u);
    expect((await store.query("notifications")).items).toHaveLength(0);
  });

  it("refuses discard or confirmation after consent is revoked or the author changes institution", async () => {
    const { id } = (await make()).body;
    await store.update("consents", grantA, { status: "revoked", revokedAt: new Date() });
    try {
      await open(id).expect(403);
      await discard(id).expect(403);
      await publish(id).expect(403);
    } finally { await store.update("consents", grantA, { status: "active", revokedAt: null }); }
    await store.update("users", A, { institutionId: otherOrg });
    await store.update("doctors", A, { institutionId: otherOrg });
    try {
      await open(id).expect(404);
      await discard(id).expect(404);
      await publish(id).expect(409);
      const visible = (await api.get("/api/prescriptions").set(as(A)).expect(200)).body.prescriptions;
      expect(visible.some(rx => rx.id === id)).toBe(false);
    } finally {
      await store.update("users", A, { institutionId: firstOrg });
      await store.update("doctors", A, { institutionId: firstOrg });
    }
    expect(await store.get("prescriptions", id)).toMatchObject({ status: "pending", items: [item] });
  });

  it("rejects assigned, published and unverified changes and gives a confirm-discard race one winner", async () => {
    const assigned = (await make()).body.id;
    await store.update("prescriptions", assigned, { currentAssignmentId: "synthetic-locked-assignment" });
    await open(assigned).expect(409);
    await discard(assigned).expect(409);
    await publish(assigned).expect(409);
    const published = (await make()).body.id;
    await publish(published).expect(200);
    await discard(published).expect(409);
    expect(await store.get("prescriptions", published)).toMatchObject({ status: "confirmed" });

    const race = (await make()).body.id;
    await store.update("doctors", A, { verified: false });
    try { await discard(race).expect(403); await open(race).expect(403); }
    finally { await store.update("doctors", A, { verified: true }); }
    const replies = await Promise.all([discard(race), publish(race)]);
    expect(replies.filter(one => one.status === 200)).toHaveLength(1);
    expect(replies.find(one => one.status !== 200)?.status).toBe(409);
    const saved = await store.get("prescriptions", race);
    expect(saved.status).toBe(replies[0].status === 200 ? "discarded" : "confirmed");
    expect(saved.currentAssignmentId).toBeNull();
  });
});
