import { randomUUID } from "node:crypto";
import request from "supertest";
import { describe, expect, it } from "vitest";
import app from "../../src/app.js";
import { getIdp } from "../../src/auth/index.js";
import { getStore } from "../../src/store/index.js";

const api = request(app);
const password = "Synthetic-Only!Fixture";
const first = "07391658", second = "690173";
const settings = "/api/auth/pin";
const authorize = token => ({ Authorization: "Bearer " + token });
const login = email => api.post("/api/auth/login").send({email, password});
const verify = (pinToken, pin) => api.post(settings + "/verify").send({pinToken, pin});
const configure = (token, action, pin, currentPassword = password) =>
  api.post(settings).set(authorize(token)).send({action, currentPassword, pin});

async function account(role = "patient") {
  const email = randomUUID() + "@pin.example";
  const { uid } = await getIdp().createUser({email, password, displayName: "Synthetic PIN Owner"});
  await getStore().set("users", uid, { email, role, name: "Synthetic PIN Owner", status:"active", emailVerified:false });
  const session = await login(email).expect(200);
  return {email, uid, access:session.body.accessToken, cookie:session.headers["set-cookie"][0].split(";")[0]};
}

describe("optional account-owned sign-in PIN", () => {
  it.each(["patient","doctor","lab_staff","pharmacy","hospital_admin","admin"])("is opt-in and available to %s", async role => {
    const {email, uid, access} = await account(role);
    expect((await api.get(settings).set(authorize(access)).expect(200)).body).toEqual({enabled:false});
    await configure(access, "enable", first, "incorrect").expect(403);
    const before = await getStore().query("authSessions", {where:[{field:"userId",op:"==",value:uid}]});
    await configure(access, "enable", first).expect(200);
    const challenge = await login(email).expect(200);
    expect(challenge.body).toMatchObject({pinRequired:true});
    expect(challenge.body.accessToken).toBeUndefined();
    expect(challenge.headers["set-cookie"]).toBeUndefined();
    const during = await getStore().query("authSessions", {where:[{field:"userId",op:"==",value:uid}]});
    expect(during.items).toHaveLength(before.items.length);
    const signedIn = await verify(challenge.body.pinToken, first).expect(200);
    expect(signedIn.headers["set-cookie"][0]).toContain("HttpOnly");
    expect(signedIn.body.user).toMatchObject({uid, role, emailVerified:false, mfaEnabled:false});
    expect((await api.get(settings).set(authorize(signedIn.body.accessToken)).expect(200)).body).toEqual({enabled:true});
    await verify(challenge.body.pinToken, first).expect(401);
  });

  it("requires a live owner session and password on each change; old sessions and pending logins expire", async () => {
    const {email, uid, access, cookie} = await account();
    await api.get(settings).expect(401);
    await api.post(settings).send({action:"enable",currentPassword:password,pin:first}).expect(401);
    await configure(access,"enable","12").expect(400);
    await configure(access,"enable",first).expect(200);
    await api.get("/api/users/me").set(authorize(access)).expect(401);
    await api.post("/api/auth/refresh").set("Cookie",cookie).expect(401);
    let challenge = (await login(email)).body.pinToken;
    const token = (await verify(challenge,first)).body.accessToken;
    const pending = (await login(email)).body.pinToken;
    await configure(token,"change",second,"incorrect").expect(403);
    await configure(token,"change",second).expect(200);
    await verify(pending,first).expect(401);
    challenge = (await login(email)).body.pinToken;
    await verify(challenge,first).expect(401);
    const replacement = (await verify(challenge,second)).body.accessToken;
    const profile = (await api.get("/api/users/me").set(authorize(replacement)).expect(200)).body;
    expect(profile).not.toHaveProperty("hash");
    expect(profile).not.toHaveProperty("pin");
    const factor = await getStore().get("authLoginPins",uid);
    expect(factor.salt).toMatch(/^[0-9a-f]{32}$/);
    expect(factor.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(Object.values(factor)).not.toContain(second);
    await configure(replacement,"disable",undefined,"incorrect").expect(403);
    await configure(replacement,"disable").expect(200);
    expect((await login(email).expect(200)).body.accessToken).toBeTypeOf("string");
    expect(await getStore().get("authLoginPins",uid)).toMatchObject({hash:null, salt:null, nonce:null});
  });

  it("persists the attempt budget across distinct sign-in challenges and does not lock another account", async () => {
    const a = await account(), b = await account();
    await configure(a.access,"enable",first).expect(200);
    await configure(b.access,"enable",second).expect(200);
    for (let i = 0; i < 5; i++) {
      const {body} = await login(a.email).expect(200);
      await verify(body.pinToken,"000000").expect(401);
    }
    const {body} = await login(a.email).expect(200);
    await verify(body.pinToken,first).expect(429);
    const factor = await getStore().get("authLoginPins",a.uid);
    expect(factor.pinAttempts.count).toBe(5);
    expect(factor.pinAttempts.until).toBeGreaterThan(Date.now());
    const other = (await login(b.email)).body.pinToken;
    expect((await verify(other,second).expect(200)).body.user.uid).toBe(b.uid);
    await getStore().update("authLoginPins",a.uid,{pinAttempts:{count:5,until:Date.now()-1}});
    await verify(body.pinToken,first).expect(200);
  });

  it("binds settings to the requesting account and limits password reauthentication", async () => {
    const a=await account(), b=await account();
    for (let i=0;i<5;i++) await configure(a.access,"enable",first,"incorrect").expect(403);
    await configure(a.access,"enable",first).expect(429);
    await api.post(settings).set(authorize(b.access)).send({
      action:"enable",currentPassword:password, pin:second, uid:a.uid,
    }).expect(200);
    expect((await getStore().get("users",a.uid)).loginPinEnabled).not.toBe(true);
    expect((await getStore().get("users",b.uid)).loginPinEnabled).toBe(true);
  });
});
