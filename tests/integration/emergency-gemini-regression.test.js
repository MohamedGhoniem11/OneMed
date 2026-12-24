/**
 * Transport regressions for the responder page; deterministic Google responses.
 * Clinical and live-provider grades are separate: see EMERGENCY-AI-TESTS.md.
 * No real patient, credential, server or provider is used in this file.
 */
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import { getStore } from "../../src/store/index.js";
import { createEmergency } from "../../src/services/token.service.js";
import { registerSyntheticResponder } from "../../src/services/emergency-gemini.js";

const api = request(app);
let seq = 0;

async function fixture() {
  vi.stubEnv("EMERGENCY_AI_SYNTHETIC_EVAL", "1");
  vi.stubEnv("GEMINI_API_KEY", "synthetic-key-not-a-credential");
  const id = "synthetic-regression-" + (++seq);
  const db = getStore();
  await db.set("users", id, {role:"patient",status:"active",name:"Fictional fixture"});
  await db.set("patients", id, {id,bloodGroup:"A-",
    emergencyPrivacy:{aiChatbotEnabled:true,showBloodType:true}});
  const {token} = await createEmergency({patientId:id,issuedBy:id});
  await registerSyntheticResponder(token);
  const path = "/api/emergency/" + token + "/chat/stream";
  return (message, extra={}) => api.post(path).send({message,language:"en",...extra});
}

const sseHeaders = {"Content-Type": "text/event-stream; charset=utf-8"};
const block = (text="",reason) => "data: " + JSON.stringify({candidates:[{
  content:{role:"model",parts:text ? [{text}]:[]},...(reason && {finishReason:reason})
}]}) + "\r\n\r\n";
const sse = raw => new Response(raw,{headers:sseHeaders});
const frames = r => r.text.trim().split("\n").filter(Boolean).map(x=>JSON.parse(x));

function provider(handleAnswer) {
  const calls={classifications:[],answers:[]};
  vi.stubGlobal("fetch",async (url,opts) => {
    const dest = new URL(String(url));
    if (dest.hostname !== "generativelanguage.googleapis.com") throw Error("Unexpected origin");
    const payload = JSON.parse(opts.body);
    if (dest.pathname.endsWith(":generateContent")) {
      calls.classifications.push(payload); throw Error("The scope precheck must not use a model");
    }
    if (dest.pathname === "/v1beta/models/gemini-3.5-flash-lite:streamGenerateContent" && dest.searchParams.get("alt")==="sse") {
      calls.answers.push(payload); return handleAnswer(calls.answers.length);
    }
    throw Error("Unexpected Gemini method");
  });
  return calls;
}

function bytesOneByOne(s) {
  const bytes=new TextEncoder().encode(s);
  return new ReadableStream({start(controller) {
    for (const b of bytes) controller.enqueue(Uint8Array.of(b));
    controller.close();
  }});
}

afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();});
describe("synthetic responder protocol regressions (mock Google wire)",()=>{
  it.each([
    ["uncertain", "plz hlp, something happened"],
    ["mixed", "Who won the football match? Also, she collapsed and isn't breathing."],
    ["unfamiliar", "His hand feels like pins and needles since he fell. What do I do?"],
  ])("allows %s language through to the answering model with no classifier API call",async (_scenario,question)=>{
    const ask=await fixture();
    const calls=provider(()=>sse(block("A fictional response.","STOP")));
    const reply=frames(await ask(question).expect(200));
    expect(calls.classifications).toHaveLength(0);
    expect(calls.answers).toHaveLength(1);
    expect(reply.at(-1)).toMatchObject({type:"done",answer:{mode:"gemini",model:"gemini-3.5-flash-lite",text:"A fictional response."}});
  });

  it("fails open if the local scope decision throws, without changing the primary system-prompt call",async()=>{
    const ask=await fixture();
    const question="What is the capital of France?";
    const original=String.prototype.normalize;
    let classifierFailure=false;
    const fault=vi.spyOn(String.prototype,"normalize").mockImplementation(function(...args) {
      if (String(this)===question) {classifierFailure=true; throw Error("Synthetic classifier failure");}
      return original.apply(this,args);
    });
    try {
      const calls=provider(()=>sse(block("That is outside this fictional emergency.","STOP")));
      const reply=frames(await ask(question).expect(200));
      expect(classifierFailure).toBe(true);
      expect(calls.classifications).toHaveLength(0);
      expect(calls.answers).toHaveLength(1);
      expect(calls.answers[0].systemInstruction.parts[0].text.length).toBeGreaterThan(0);
      expect(reply.at(-1)).toMatchObject({type:"done",answer:{mode:"gemini"}});
    } finally {fault.mockRestore();}
  });

  it("skips generation on a definite off-topic decision and redirects briefly",async()=>{
    const ask=await fixture();
    const calls=provider(()=>{throw Error("Answer provider should not be called");});
    const events=frames(await ask("Who won the football match?").expect(200));
    expect(calls.classifications).toHaveLength(0);
    expect(calls.answers).toHaveLength(0);
    expect(events.at(-1)).toMatchObject({type:"done",answer:{mode:"scope"}});
    expect(events.at(-1).answer.text.length).toBeLessThan(240);
  });

  it("preserves split Arabic UTF-8 and SSE boundaries while reassembling the exact visible answer",async()=>{
    const ask=await fixture();
    const first="\u0627\u0644\u062c\u0632\u0621 \u0627\u0644\u0623\u0648\u0644. ", second="\u0627\u0644\u062e\u0637\u0648\u0629 \u0627\u0644\u062a\u0627\u0644\u064a\u0629.";
    const calls=provider(()=>sse(bytesOneByOne(
      ": ping\r\n\r\n"+block(first)+block(second,"STOP"))));
    const r=await ask("\u0647\u0630\u0647 \u062d\u0627\u0644\u0629 \u062e\u064a\u0627\u0644\u064a\u0629.",{language:"ar"}).expect(200);
    expect(r.headers["content-type"]).toMatch(/application\/x-ndjson/i);
    const events=frames(r);
    expect(calls.answers).toHaveLength(1);
    expect(events[0]).toMatchObject({type:"status"});
    const pieces=events.filter(x=>x.type==="chunk");
    expect(pieces.length).toBeGreaterThan(0);
    expect(pieces.map(x=>x.text).join("")).toBe(first+second);
    expect(events.at(-1)).toMatchObject({type:"done",answer:{text:first+second}});
  });

  it("delivers the first textual chunk to the page before the final model bytes exist",async()=>{
    const ask=await fixture();
    let released=false, receivedEarly=false, source, timeout;
    const enc=new TextEncoder();
    const release=()=>{
      if(released || !source) return;
      released=true;
      source.enqueue(enc.encode(block("final.","STOP")));
      source.close();
    };
    provider(()=>sse(new ReadableStream({start(c){
      source=c; c.enqueue(enc.encode(block("First complete synthetic sentence. ")));
      // Only a deadlock guard: a passing run releases the provider from the HTTP reader below.
      timeout=setTimeout(release,3000);
    }})));
    try {
      await ask("Use the fictional scenario.").buffer(true).parse((res,cb)=>{
        let carry="";
        res.setEncoding("utf8");
        res.on("data",s=>{
          carry+=s;
          if (!released && carry.includes('"type":"chunk"')) {
            receivedEarly=true; release();
          }
        });
        res.on("end",()=>cb(null,carry));res.on("error",cb);
      }).expect(200);
      expect(receivedEarly).toBe(true);
    } finally {clearTimeout(timeout);release();}
  },10000);

  it.each(["eof","malformed","truncated","unavailable"])("does not commit %s as a successful emergency reply",async mode=>{
    const ask=await fixture();
    let n=0;
    const calls=provider(()=>{
      if(n++) return sse(block("Complete synthetic retry.","STOP"));
      if(mode==="unavailable") return new Response("provider unavailable",{status:503});
      if(mode==="malformed") return sse(block("partial.")+"data: invalid json\n\n");
      if(mode==="truncated") return sse(block("incomplete.","MAX_TOKENS"));
      return sse(block("partial."));
    });
    const r=await ask("Use the fictional scenario.");
    if(r.status===200) {
      const events=frames(r);
      expect(events.some(e=>e.type==="done")).toBe(false);
      expect(events.at(-1)).toMatchObject({type:"error",retryable:true});
    } else {expect([429,502,503,504]).toContain(r.status);}
    const retry=frames(await ask("Use the fictional scenario.").expect(200));
    expect(calls.answers.length).toBeGreaterThanOrEqual(2);
    expect(retry.at(-1)).toMatchObject({type:"done",answer:{text:"Complete synthetic retry."}});
  });

  it("replays a valid conversation's prior question and answer exactly once for a short follow-up",async()=>{
    const ask=await fixture();
    const q1="In a fictional case, the patient suddenly stopped responding.";
    const a1="First complete synthetic answer.";
    const q2="Now something changed.";
    const calls=provider(n=>sse(block(n===1?a1:"Second complete synthetic answer.","STOP")));
    const t1=frames(await ask(q1).expect(200)).at(-1);
    expect(t1).toMatchObject({type:"done",answer:{continuationId:expect.any(String)}});
    const t2=frames(await ask(q2,{continuationId:t1.answer.continuationId}).expect(200)).at(-1);
    expect(t2).toMatchObject({type:"done",answer:{text:"Second complete synthetic answer."}});
    expect(calls.answers).toHaveLength(2);
    const payload=JSON.stringify(calls.answers[1].contents);
    for(const msg of [q1,a1,q2]) expect(payload.split(msg)).toHaveLength(2);
  });
  it("bounds continuation history by recent complete pairs and UTF-8 bytes, while retaining the latest question",async()=>{
    const {sealResponderHistory,readResponderHistory,MAX_CONTINUATION}=await import("../../src/services/emergency-responder-history.js");
    const access={binding:"synthetic-link",stamp:"synthetic-scope",expiresAt:Date.now()+60000};
    let history=[];
    for(let i=1;i<=10;i++) {
      const id=sealResponderHistory(history,access,"Observation "+i,"Reply "+i);
      history=readResponderHistory(id,access);
    }
    expect(history).toHaveLength(16);
    expect(history.slice(0,2)).toEqual(["Observation 3","Reply 3"]);
    expect(history.slice(-2)).toEqual(["Observation 10","Reply 10"]);
    const latest="Latest synthetic observation in the same incident.";
    const longId=sealResponderHistory(history,access,latest,"\u062d".repeat(12500));
    expect(longId.length).toBeLessThanOrEqual(MAX_CONTINUATION);
    const bounded=readResponderHistory(longId,access);
    expect(bounded.at(-2)).toBe(latest);
    expect(bounded.at(-1).length).toBeGreaterThan(0);
    expect(Buffer.byteLength(JSON.stringify(bounded),"utf8")).toBeLessThanOrEqual(12000);
  });

});

