import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { generate } from "otplib";
import app from "../../src/app.js";
import { getStore } from "../../src/store/index.js";
import { getIdp } from "../../src/auth/index.js";
vi.hoisted(() => { process.env.MFA_ENABLED = "true"; });

describe("enrolled staff retain their independent factor during migration", () => {
  it("requires a staff factor after a correct optional PIN", async () => {
    const api=request(app), email="pin-migration@synthetic.example", password="Synthetic-Staff-Only!", pin="08493612";
    const {uid}=await getIdp().createUser({email,password,displayName:"Synthetic Staff"});
    await getStore().set("users",uid,{email,role:"doctor",name:"Synthetic Staff",status:"active",emailVerified:false});
    const login=()=>api.post("/api/auth/login").send({email,password});
    const {body:{setupToken}}=await login().expect(200);
    const {body:{secret}}=await api.post("/api/auth/mfa/setup").send({setupToken}).expect(200);
    await api.post("/api/auth/mfa/enable").send({setupToken,code:await generate({secret})}).expect(200);
    const check=async token => api.post("/api/auth/mfa/verify").send({mfaToken:token,code:await generate({secret})});
    const signedIn=await check((await login()).body.mfaToken);
    expect(signedIn.status).toBe(200);
    await api.post("/api/auth/pin").set("Authorization","Bearer "+signedIn.body.accessToken).send({
      action:"enable",currentPassword:password,pin,
    }).expect(200);
    const start=await login().expect(200);
    expect(start.body).toMatchObject({pinRequired:true});
    expect(start.headers["set-cookie"]).toBeUndefined();
    const afterPin=await api.post("/api/auth/pin/verify").send({pinToken:start.body.pinToken,pin}).expect(200);
    expect(afterPin.body).toMatchObject({mfaRequired:true});
    expect(afterPin.body.accessToken).toBeUndefined();
    expect(afterPin.headers["set-cookie"]).toBeUndefined();
    const final=await check(afterPin.body.mfaToken);
    expect(final.status).toBe(200);
    expect(final.body.user).toMatchObject({emailVerified:false,mfaEnabled:true});
  });
});
