import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import app from "../../src/app.js";
import {getStore} from "../../src/store/index.js";
import {createEmergency,createNfc,revokeWearables} from "../../src/services/token.service.js";
import {updatePrivacy} from "../../src/services/emergency.service.js";
import {readResponderAccess, recheckResponder} from "../../src/services/emergency-responder-access.js";

const api=request(app);
let serial=0;
async function card(nfc=false){
  const id="original-responder-"+(++serial);
  await getStore().set("users",id,{name:"Test Person",role:"patient",status:"active"});
  await getStore().set("patients",id,{id,bloodGroup:"A-",allergies:["Peanuts"],activeMedications:["Warfarin"],chronicDiseases:["Epilepsy"],
    emergencyPrivacy:{aiChatbotEnabled:true,showBloodType:true,showAllergies:true,showMedications:true,showConditions:true}});
  const link=await (nfc?createNfc:createEmergency)({patientId:id,issuedBy:id});
  return {id,token:link.token,path:"/api/emergency/"+link.token+"/chat"};
}
function frames(r){return r.text.trim().split("\n").map(JSON.parse);}
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();});

describe("ordinary unregistered links over the responder transport",()=>{
  it.each([false,true])("does not emit an answer or call a model without synthetic registration (NFC=%s)",async nfc=>{
    const a=await card(nfc), network=vi.spyOn(globalThis,"fetch").mockRejectedValue(new Error("unexpected external call"));
    for(const [message,language] of [["on the floor","en"],["yes, he's on the floor","en"],["he hit his head","en"],
      ["What is their blood type?","en"],["نوع دمه","ar"]]){
      const b={message,language};
      const baseline=await api.post(a.path).send(b).expect(501);
      expect(baseline.body).not.toHaveProperty("text");
      const streamed=await api.post(a.path+"/stream").send(b).expect(200);
      expect(frames(streamed)).toEqual([{type:"status",stage:"checking"},{type:"error",status:501,retryable:false}]);
    }
    expect(network).not.toHaveBeenCalled();
  });
  it("preserves the original link and consent boundaries and rejects injected history",async()=>{
    const a=await card();
    await api.post(a.path+"/stream").send({message:"help",continuation:"not-supported"}).expect(400);
    await api.post(a.path+"/stream").send({message:"help",history:[]}).expect(400);
    await api.post(a.path+"/stream").send({message:"help",patientId:"another"}).expect(400);
    await updatePrivacy(a.id,{showBloodType:false});
    const hidden=frames(await api.post(a.path+"/stream").send({message:"What is their blood type?"}).expect(200));
    expect(hidden.at(-1)).toEqual({type:"error",status:501,retryable:false});
    await updatePrivacy(a.id,{aiChatbotEnabled:false});
    await api.post(a.path+"/stream").send({message:"help"}).expect(403);
    await revokeWearables(a.id);
    await api.post(a.path+"/stream").send({message:"help"}).expect(404);
  });
});

describe("current synthetic emergency data projection",()=>{
  it("excludes non-shared fields, identities and other patients; notices revocation after generation",async()=>{
    const first=await card(), second=await card(true);
    await getStore().set("patients",second.id,{id:second.id,bloodGroup:"AB+",allergies:["Latex"],
      chronicDiseases:["Asthma"],activeMedications:["Other medication"],name:"Other hidden identity",
      emergencyContacts:[{name:"Contact",phone:"01234567890"}],
      emergencyPrivacy:{aiChatbotEnabled:true,showBloodType:true,showAllergies:true,showConditions:true,showMedications:false,showContacts:true,showFullName:true}});
    const a=await readResponderAccess(first.token), b=await readResponderAccess(second.token);
    expect(a.shared).toEqual({bloodGroup:"A-",allergies:["Peanuts"],chronicConditions:["Epilepsy"],medications:["Warfarin"]});
    expect(b.shared).toEqual({bloodGroup:"AB+",allergies:["Latex"],chronicConditions:["Asthma"]});
    expect(JSON.stringify(b.shared)).not.toMatch(/hidden identity|Contact|01234567890|Other medication|Peanuts/);
    await updatePrivacy(first.id,{showBloodType:false,showMedications:false});
    await expect(recheckResponder(first.token,a)).rejects.toMatchObject({status:409});
    expect((await readResponderAccess(first.token)).shared).toEqual({allergies:["Peanuts"],chronicConditions:["Epilepsy"]});
    await revokeWearables(second.id);
    await expect(readResponderAccess(second.token)).rejects.toMatchObject({status:404});
  });
});
