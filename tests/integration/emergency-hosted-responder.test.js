// Actual serverless responder entry point, entirely fictional local store and mocked Gemini/Firebase.
// No live Firebase record, hosted deployment, or provider request may be used here.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
const fake=vi.hoisted(()=>({ projectId:"onemed-8fdcc" }));
vi.mock("../../src/config/env.js",async load=>{
  const original=await load(); return {...original,env:{...original.env}};
});
vi.mock("../../src/config/firebase.js",async load=>{
  const original=await load();
  const blocked=()=>{throw Error("Live Firebase must not be used by this hosted-mode test");};
  return {...original,getFirebaseApp:()=>({options:{projectId:fake.projectId}}),getDb:blocked,getAuth:blocked,getStorageBucket:blocked};
});
import { env } from "../../src/config/env.js";
import { createLocalStore, getStore, setStoreForTests } from "../../src/store/index.js";
import { createEmergency, createNfc, revokeWearables } from "../../src/services/token.service.js";
import handler from "../../api/index.js";

const api=request(handler);
const original={...env};
const frames=res=>res.text.trim().split(/\r?\n/).filter(Boolean).map(JSON.parse);
let serial=0;
async function fixture(nfc=false, share={}) {
  const id="hosted-fiction-"+(++serial);
  await getStore().set("users",id,{id,role:"patient",status:"active",name:"PRIVATE-NAME-CANARY"});
  await getStore().set("patients",id,{
    id,bloodGroup:"A-",allergies:["Synthetic Peanuts"],chronicDiseases:["SECRET-CONDITION-CANARY"],
    activeMedications:["SECRET-MEDICATION-CANARY"],emergencyContacts:[{name:"PRIVATE-CONTACT-CANARY",phone:"01000000000"}],
    emergencyPrivacy:{aiChatbotEnabled:true,showAllergies:true,showBloodType:true,showConditions:false,showMedications:false,
      showFullName:true,showContacts:true,...share}
  });
  const {token,record}=await (nfc?createNfc:createEmergency)({patientId:id,issuedBy:id});
  return {id,token,record,path:"/emergency/"+token+"/chat"};
}
function provider() {
  const requests=[];
  const fetcher=vi.spyOn(globalThis,"fetch").mockImplementation(async (url,init)=>{
    expect(String(url)).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:streamGenerateContent?alt=sse");
    expect(init.headers["x-goog-api-key"]).toBe("synthetic-hosted-test-key");
    requests.push(JSON.parse(init.body));
    return new Response("data: "+JSON.stringify({modelVersion:"gemini-3.5-flash-lite",candidates:[{content:{role:"model",parts:[{text:"Call 123."}]},finishReason:"STOP"}]})+"\n\n",
      {status:200,headers:{"Content-Type":"text/event-stream"}});
  });
  return {requests,fetcher};
}
beforeEach(()=>{
  // Explicitly replace the singleton before simulating the hosted configuration.
  setStoreForTests(createLocalStore({dataDir:original.localDataDir}));
  Object.assign(env,{nodeEnv:"production",isProduction:true,isTest:false,host:"0.0.0.0",
    persistence:"firestore",authProvider:"firebase",firebaseProjectId:"onemed-8fdcc"});
  fake.projectId="onemed-8fdcc";
  vi.stubEnv("VERCEL","1");
  vi.stubEnv("EMERGENCY_AI_SYNTHETIC_EVAL","");
  vi.stubEnv("GEMINI_API_KEY","synthetic-hosted-test-key");
});
afterEach(()=>{Object.assign(env,original);vi.restoreAllMocks();vi.unstubAllEnvs();});
describe("normal hosted responder with fictional fixtures only",()=>{
  it.each([false,true])("streams from a valid hosted link without special demo or token registration (NFC=%s)",async nfc=>{
    const a=await fixture(nfc);
    const {requests}=provider();
    const r=await api.post(a.path+"/stream").send({message:"He ate peanuts and feels faint.",language:"en"}).expect(200);
    expect(frames(r).at(-1)).toMatchObject({type:"done",answer:{mode:"gemini",model:"gemini-3.5-flash-lite",text:"Call 123."}});
    expect(requests).toHaveLength(1);
    const wire=JSON.stringify(requests[0]);
    expect(wire).toContain("Synthetic Peanuts");
    expect(wire).toContain("A-");
    for(const secret of [a.id,a.token,a.record.id,"SECRET-CONDITION-CANARY","SECRET-MEDICATION-CANARY",
      "PRIVATE-NAME-CANARY","PRIVATE-CONTACT-CANARY","01000000000"]) expect(wire).not.toContain(secret);
  });
  it("also returns a buffered answer through the ordinary hosted entry point",async()=>{
    const a=await fixture();
    const {requests}=provider();
    const r=await api.post(a.path).send({message:"He collapsed and is not responding.",language:"en"}).expect(200);
    expect(JSON.stringify(r.body)).toContain("Call 123.");
    expect(requests).toHaveLength(1);
  });
  it.each(["expired","revoked","disabled"])("denies %s linked access before any Gemini request",async state=>{
    const a=await fixture(false,state==="disabled"?{aiChatbotEnabled:false}:{});
    if(state==="expired")await getStore().update("emergencyQr",a.record.id,{expiresAt:new Date(0)});
    if(state==="revoked")await revokeWearables(a.id);
    const {fetcher}=provider();
    await api.post(a.path+"/stream").send({message:"Help",language:"en"}).expect(state==="disabled"?403:404);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it.each(["configuration","initialized app"])("blocks an unapproved %s project without Gemini egress",async source=>{
    const a=await fixture();
    if(source==="configuration")env.firebaseProjectId="other-project";
    else fake.projectId="other-project";
    const {fetcher}=provider();
    const r=await api.post(a.path+"/stream").send({message:"Help",language:"en"}).expect(200);
    expect(frames(r).at(-1)).toMatchObject({type:"error",status:501});
    expect(fetcher).not.toHaveBeenCalled();
  });
});
