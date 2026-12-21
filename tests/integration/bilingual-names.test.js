import request from "supertest";
import { describe, expect, it } from "vitest";
import app from "../../src/app.js";
import { getIdp } from "../../src/auth/index.js";
import { getStore } from "../../src/store/index.js";
import { nameForLocale, validFullName } from "../../shared/person-names.js";

const api = request(app);
const password = "Only-a-synthetic-account!";
const input = {
  nameEn: "  Synthetic  Identity  ", nameAr: "  هُوِيَّة   تجريبية  ",
  email: "bilingual-owner@example.invalid", password, role: "patient", phone: "01000000000",
  emergencyContact: { name: "Synthetic Contact", phone: "01000000001", relationship: "family" },
  patient: { nationalId: "29001019988441", dateOfBirth: "1990-01-01", gender: "female", city: "Fixture City" },
};
const login = (email) => api.post("/api/auth/login").send({email,password}).expect(200);

describe("owner-entered bilingual full names", () => {
  it("stores exactly the two normalized spellings, ignores a stale alias, and returns them on login", async () => {
    const {body} = await api.post("/api/auth/register").send({...input, name:"Not my registered name"}).expect(201);
    const names={name:"Synthetic Identity", nameEn:"Synthetic Identity", nameAr:"هُوِيَّة تجريبية".normalize("NFC")};
    expect(body.user).toMatchObject(names);
    expect(await getStore().get("users",body.user.uid)).toMatchObject(names);
    const signedIn=await login(input.email);
    expect(signedIn.body.user).toMatchObject(names);
    const headers={Authorization:"Bearer "+signedIn.body.accessToken};
    expect((await api.get("/api/users/me").set(headers).expect(200)).body).toMatchObject(names);
    const changed=await api.patch("/api/users/me").set(headers).send({nameEn:"Updated Owner",nameAr:"مالك تجريبي"}).expect(200);
    expect(changed.body).toMatchObject({name:"Updated Owner",nameEn:"Updated Owner",nameAr:"مالك تجريبي"});
    await getStore().update("patients",body.user.uid,{ name:"Old Cached Name", emergencyPrivacy:{ showInitials:true } });
    expect((await api.get("/api/patients/me").set(headers).expect(200)).body).toMatchObject({name:"Updated Owner",nameEn:"Updated Owner"});
    const { preview } = await import("../../src/services/emergency.service.js");
    expect((await preview(await getStore().get("patients",body.user.uid))).visible).toEqual({initials:"U.O"});
    await api.patch("/api/users/me").set(headers).send({nameAr:"اسم آخر"}).expect(400);
    const legacyClient=await api.patch("/api/users/me").set(headers).send({name:"Updated Again"}).expect(200);
    expect(legacyClient.body).toMatchObject({name:"Updated Again",nameEn:"Updated Again",nameAr:"مالك تجريبي"});
    await api.patch("/api/users/me").set(headers).send({name:"اسم قديم"}).expect(400);
  });
  it.each([
    { name:"Legacy Only", nameEn:undefined, nameAr:undefined },
    { nameAr:undefined }, { nameEn:undefined }, { nameAr:"   " }, { nameEn:"حساب تجريبي" },
    { nameAr:"English Text" }, { nameEn:"First اسم" }, { nameAr:"اسم123" },
    { nameEn:"a".repeat(101) }, { nameAr:"اسم\u202eمقلوب" },
  ])("requires both independent, valid spellings before creating an identity", async (overrides) => {
    await api.post("/api/auth/register").send({...input, email:"invalid-names@example.invalid", ...overrides}).expect(400);
    const rows=await getStore().query("users",{where:[{field:"email",op:"==",value:"invalid-names@example.invalid"}]});
    expect(rows.items).toHaveLength(0);
  });
  it("accepts accented Latin spellings, initials, apostrophes, hyphens and Arabic vowel marks", () => {
    for (const value of ["Anne-Marie O’Neil","A. Saïd","E\u0301lodie"]) expect(validFullName(value,"en")).toBe(true);
    for (const value of ["عبد الرحمن","أمل-مُنى","يُسْرَى"]) expect(validFullName(value,"ar")).toBe(true);
    for (const value of ["--","123","𐃏","a\nb","a\u2067b"]) expect(validFullName(value,"en")).toBe(false);
  });
  it("does not migrate, guess or overwrite a legacy name on login or a phone-only edit", async () => {
    const email="legacy-name@example.invalid", name="عينة / Example";
    const {uid}=await getIdp().createUser({email,password,displayName:name});
    await getStore().set("users",uid,{name,email,phone:"01000000001",role:"patient",status:"active"});
    const {body}=await login(email);
    expect(body.user).not.toHaveProperty("nameEn");
    expect(body.user).not.toHaveProperty("nameAr");
    for (const locale of ["en","ar-EG"]) expect(nameForLocale(body.user,locale)).toBe(name);
    const headers={Authorization:"Bearer "+body.accessToken};
    const after=await api.patch("/api/users/me").set(headers).send({phone:"01000000002"}).expect(200);
    expect(after.body.name).toBe(name);
    expect(after.body).not.toHaveProperty("nameAr");
    const invalid=await api.patch("/api/users/me").set(headers).send({nameEn:"Owner Without Arabic"}).expect(400);
    expect(invalid.body.message).toContain("nameAr");
    const pair={nameEn:"Legacy Example", nameAr:"عينة تجريبية"};
    await api.patch("/api/users/me").set(headers).send(pair).expect(200);
    const {body:again}=await login(email);
    expect(nameForLocale(again.user,"en-US")).toBe(pair.nameEn);
    expect(nameForLocale(again.user,"ar-EG")).toBe(pair.nameAr);
  });
});


describe("staff owner account contact", () => {
  it.each(["doctor","lab_staff","pharmacy","hospital_admin","admin"])("allows %s to update and clear only their own contact number", async role => {
    const email = "staff-contact-"+role+"@example.invalid";
    const {uid}=await getIdp().createUser({email,password,displayName:"Contact Fixture"});
    await getStore().set("users",uid,{name:"Contact Fixture",email,phone:"01000000001",role,status:"active"});
    const {body} = await login(email);
    const headers = { Authorization:"Bearer "+body.accessToken };
    await api.patch("/api/users/me").set(headers).send({phone:"not a number"}).expect(400);
    const next=await api.patch("/api/users/me").set(headers).send({phone:"01000000002",role:"admin",institutionId:"wrong"}).expect(200);
    expect(next.body).toMatchObject({role,phone:"01000000002",email});
    expect(next.body).not.toHaveProperty("institutionId");
    const cleared=await api.patch("/api/users/me").set(headers).send({phone:""}).expect(200);
    expect(cleared.body).toMatchObject({role,phone:"",email});
    expect(await getStore().get("users",uid)).toMatchObject({role,phone:"",email});
  });
});
