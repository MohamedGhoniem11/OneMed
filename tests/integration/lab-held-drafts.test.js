import request from "supertest";
import { beforeAll, describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { createSession } from "../../src/services/session.service.js";
import { getStore } from "../../src/store/index.js";

const api=request(app), store=getStore(), tokens={};
const person="draft-patient", lab="draft-author", peer="draft-peer", other="draft-away", org="draft-lab", grant="draft-grant";
const granted = {patientId:person,granteeType:"institution",granteeKind:"laboratory",granteeId:org,scope:["records"],status:"active",grantedAt:new Date()};
const auth = key => ({Authorization:"Bearer "+tokens[key]});
const draft=async ()=>{
  const r=await api.post("/api/records/ingest").set(auth(lab)).field("patientId",person)
    .attach("file",Buffer.from("test,value,unit,range\nSynthetic marker,2,mg/L,1-3"),{filename:"clinical-draft.csv",contentType:"text/csv"}).expect(201);
  return r.body.record;
};
const set = (id, restore=false, staff=lab) => api.post("/api/records/"+id+(restore?"/restore-draft":"/withdraw-draft")).set(auth(staff)).send({});
const withdrawn=who=>api.get("/api/records/withdrawn-drafts").set(auth(who));
beforeAll(async()=>{
  for(const id of [org,"other-draft-lab"]) await store.set("institutions",id,{name:id,active:true,verified:true,type:"laboratory"});
  for(const [id,role,institutionId] of [[person,"patient",null],[lab,"lab_staff",org],[peer,"lab_staff",org],
    [other,"lab_staff","other-draft-lab"],["draft-admin","admin",null]]) {
    await store.set("users",id,{role,name:id,email:id+"@example.invalid",status:"active",...(institutionId&&{institutionId})});
    tokens[id]=(await createSession({id,role,email:id+"@example.invalid"},{mfa:true})).accessToken;
  }
  await store.set("patients",person,{userId:person,name:"Synthetic subject"});
  await store.set("consents",grant,granted);
});
describe("unpublished laboratory draft withdrawal",()=>{
  it("exposes controls only to the original uploader, keeps source bytes and history, restores only to pending",async()=>{
    const row=await draft(), id=row.id, path="/api/records/"+id;
    const queue=who=>api.get("/api/records/pending").set(auth(who));
    expect((await queue(lab)).body.items.find(r=>r.id===id).mayWithdrawDraft).toBe(true);
    expect((await queue(peer)).body.items.find(r=>r.id===id).mayWithdrawDraft).toBe(false);
    await set(id,false,peer).expect(404); await set(id,false,other).expect(404);
    await set(id,false,person).expect(403); await set(id,false,"draft-admin").expect(403);
    const before=await store.get("recordDrafts",id);
    expect(before.observedAt ?? null).toBeNull();
    await api.patch(path+"/review").set(auth(lab)).send({values:row.data.values}).expect(400);
    await set(id).expect(200,{id,lifecycle:"draft_withdrawn"});
    await set(id).expect(409);
    expect((await queue(lab)).body.items.some(r=>r.id===id)).toBe(false);
    expect((await withdrawn(lab).expect(200)).body.items).toContainEqual({id,title:row.title,patientId:person});
    expect((await withdrawn(peer).expect(200)).body.items).toEqual([]);
    await withdrawn(person).expect(403); await withdrawn("draft-admin").expect(403);
    await api.get(path).set(auth(person)).expect(404);
    await api.get(path+"/original").set(auth(peer)).expect(404);
    await api.patch(path+"/review").set(auth(lab)).send({observedAt:"2024-04-14",values:row.data.values}).expect(409);
    expect(await store.get("records",id)).toBeNull();
    const held=await store.get("recordDrafts",id);
    expect(held).toMatchObject({uploadId:before.uploadId,checksum:before.checksum,data:before.data,reviewed:false});
    expect(held.lifecycleHistory.slice(0,-1)).toEqual(before.lifecycleHistory);
    await set(id,true,peer).expect(404);
    await set(id,true).expect(200,{id,lifecycle:"manual_review"});
    expect((await queue(lab)).body.items.some(r=>r.id===id)).toBe(true);
    await api.get(path).set(auth(person)).expect(404);
    expect((await api.get(path+"/original").set(auth(lab)).expect(200)).text).toContain("Synthetic marker");
    await api.patch(path+"/review").set(auth(lab)).send({observedAt:"2024-04-14",values:row.data.values}).expect(200);
    await set(id).expect(404); await set(id,true).expect(404);
    await api.get(path).set(auth(person)).expect(200);
    const audit=(await api.get("/api/audit").set(auth("draft-admin")).expect(200)).body.auditLog.map(x=>x.action);
    expect(audit).toEqual(expect.arrayContaining(["lab_draft_withdrawn","lab_draft_restored"]));
  });
  it("rejects restoration if records access ends before the write, and hides the withdrawn queue after revocation",async()=>{
    const row=await draft(); await set(row.id).expect(200);
    const original=store.patchTogether.bind(store);
    const spy=vi.spyOn(store,"patchTogether").mockImplementation(async(refs,compute)=>{
      if (refs[0]?.[0]==="recordDrafts" && refs[0]?.[1]===row.id) await store.update("consents",grant,{status:"revoked",revokedAt:new Date()});
      return original(refs,compute);
    });
    try {
      await set(row.id,true).expect(403);
      expect((await withdrawn(lab)).body.items.some(r=>r.id===row.id)).toBe(false);
      expect((await store.get("recordDrafts",row.id)).lifecycle).toBe("draft_withdrawn");
      expect(await store.get("records",row.id)).toBeNull();
    } finally { spy.mockRestore();await store.set("consents",grant,granted); }
  });
});
