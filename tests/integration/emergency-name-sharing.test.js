import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { getStore } from "../../src/store/index.js";
import { createSession } from "../../src/services/session.service.js";
import { readResponderAccess } from "../../src/services/emergency-responder-access.js";
import { projectEmergency } from "../../src/services/emergency-projection.js";
import { revokeWearables } from "../../src/services/token.service.js";
import * as audit from "../../src/services/audit.service.js";

const api = request(app);
const pair = { nameEn: "Nour El Salmi", nameAr: "نور السالمي" };
let seq = 0;
async function fixture() {
  const id = "card-name-fixture-" + ++seq;
  const owner = { id, role: "patient", status: "active", email: id + "@example.invalid",
    name: "Stale Account Alias", ...pair };
  await getStore().set("users", id, owner);
  await getStore().set("patients", id, { id, name: "Stale Profile Alias", nameAr: "بيان قديم", bloodGroup: "AB+",
    emergencyPrivacy: { aiChatbotEnabled: true, showInitials: true, showBloodType: true }, privacy: {showName:true} });
  const { accessToken } = await createSession(owner);
  const auth = {Authorization:"Bearer " + accessToken};
  const patch = delta => api.patch("/api/emergency/privacy").set(auth).send(delta);
  const qr = (await api.post("/api/emergency/qr").set(auth).expect(200)).body.token;
  const nfc = (await api.post("/api/nfc").set(auth).send({}).expect(201)).body.token;
  return { id, auth, patch, links:[qr,nfc] };
}

describe("emergency names require separate owner consent", () => {
  it("honors old initials, explicit full bilingual name, live account corrections, opt-out and revocation on both link types", async () => {
    const { id, auth, patch, links } = await fixture();
    const visible = async (token) => {
      const res = await api.get("/api/emergency/" + token).expect(200);
      expect(res.headers["cache-control"]).toBe("no-store");
      return res.body.visible;
    };
    for (const t of links) expect(await visible(t)).toEqual({initials:"N.S",bloodGroup:"AB+"});
    await patch({showFullName:true,showInitials:true}).expect(400);
    await api.patch("/api/emergency/privacy").send({showFullName:true}).expect(401);
    const enabled = await patch({showFullName:true}).expect(200);
    const names = { en: pair.nameEn, ar: pair.nameAr };
    expect(enabled.body.settings).toMatchObject({showFullName:true,showInitials:false});
    expect(enabled.body.visible).toEqual({sharedName:names,bloodGroup:"AB+"});
    for (const t of links) {
      expect(await visible(t)).toEqual(enabled.body.visible);
      expect((await readResponderAccess(t)).shared).toEqual({bloodGroup:"AB+"});
      const oldChat = await api.post("/api/emergency/" + t + "/chat").send({message:"What are their initials?"}).expect(501);
      const stream = await api.post("/api/emergency/" + t + "/chat/stream").send({message:"What is their full name?",language:"en"}).expect(200);
      for (const value of [pair.nameEn,pair.nameAr,id,"Stale Account Alias","Stale Profile Alias"]) {
        expect(oldChat.text).not.toContain(value);
        expect(stream.text).not.toContain(value);
      }
    }
    await getStore().update("users",id,{nameEn:"Nour Amari",nameAr:"نور العمري"});
    for (const t of links) expect((await visible(t)).sharedName).toEqual({en:"Nour Amari",ar:"نور العمري"});
    await patch({showInitials:true}).expect(200); // older client selecting initials removes full-name consent
    for (const t of links) expect(await visible(t)).toEqual({initials:"N.A",bloodGroup:"AB+"});
    await patch({showInitials:false,showFullName:false}).expect(200);
    for (const t of links) expect(await visible(t)).toEqual({bloodGroup:"AB+"});
    await patch({showFullName:true}).expect(200);
    await api.delete("/api/emergency/mine").set(auth).expect(200);
    for (const t of links) {
      const denied = await api.get("/api/emergency/" + t).expect(404);
      expect(denied.body).not.toHaveProperty("visible");
      expect(denied.text).not.toMatch(/Amari|العمري/);
    }
  });

  it("uses only independently validated canonical spellings, never translates or discloses an old combined name", () => {
    const patient = {name:"Private Cache",nameEn:"Private Profile",emergencyPrivacy:{showFullName:true}};
    expect(projectEmergency(patient,{role:"patient",name:"Private Alias"}).visible).toEqual({});
    expect(projectEmergency(patient,{role:"doctor", ...pair}).visible).toEqual({});
    expect(projectEmergency(patient,{role:"patient",nameEn:"Nour / نور",nameAr:pair.nameAr}).visible).toEqual({sharedName:{ar:pair.nameAr}});
    expect(projectEmergency(patient,{role:"patient",nameEn:pair.nameEn,nameAr:"نور\u202eسغير"}).visible).toEqual({sharedName:{en:pair.nameEn}});
    expect(projectEmergency({...patient,emergencyPrivacy:{},privacy:{showName:true,showFullName:true}},{role:"patient",...pair}).visible).toEqual({});
  });

  it("rechecks the exact patient consent and link after the scan audit, before returning an identity", async () => {
    const { id, patch, links } = await fixture();
    await patch({showFullName:true}).expect(200);
    const original = audit.auditRequest;
    const changeDuringAudit = (fn) => vi.spyOn(audit,"auditRequest").mockImplementationOnce(async (...args) => {
      await original(...args); await fn();
    });
    const unshare = changeDuringAudit(() => getStore().update("patients",id,{emergencyPrivacy:{showFullName:false}}));
    try {
      const res = await api.get("/api/emergency/" + links[0]).expect(200);
      expect(res.body.visible).toEqual({});
    } finally { unshare.mockRestore(); }
    await patch({showFullName:true}).expect(200);
    const revoke = changeDuringAudit(() => revokeWearables(id));
    try {
      const res = await api.get("/api/emergency/" + links[1]).expect(404);
      expect(res.body).not.toHaveProperty("visible");
    } finally { revoke.mockRestore(); }
  });
});
