import { beforeAll, describe, expect, it } from "vitest";
import { getIdp } from "../../src/auth/index.js";
import { getStore } from "../../src/store/index.js";
import { api, assertNoStore, bearer, fixtureAccount, fixtureHospital, fixtureSession, login, receiptToken } from "../fixtures/plan08-admin.js";

const publicPath = "/api/staff-registration";
const adminPath = "/api/admin/staff-registration";
const proposed = { nameEn: "Nile 24 Health", nameAr: "النيل ٢٤ للرعاية", city: "Giza", address: "Branch 7, Test Avenue", licenseNumber: "DEMO-LICENSE-702", hours: "24/7" };
const person = { nameEn: "Nora Amin", nameAr: "نورا أمين", role: "pharmacy", email: "nora-onboarding@onemed.example", workTitle: "Duty pharmacist" };
const temporaryPassword = "Synthetic-Activate-2026!";
const password = "Synthetic-Personal-2026!";
const application = details => api.post(publicPath + "/requests").send(details);
const status = receipt => api.post(publicPath + "/status").send({ receipt });
const accept = (token, details) => api.post("/api/auth/accept-invite").send({ token, password, ...details });
const adminRows = (admin, state = "pending") => api.get(adminPath + "/requests?status=" + state).set(admin);
const direct = (admin, body) => api.post(adminPath + "/facility-invites").set(admin).send(body);
const orgPath = id => "/api/admin/organizations/pharmacy/" + id;
const activate = (admin, id) => api.patch(orgPath(id) + "/status").set(admin).send({ expectedStatus: "pending", status: "active" });
const storedInvite = async inviteId => (await getStore().query("accountInvites", { where: [{ field:"inviteId", op:"==", value:inviteId }] })).items[0];
let admin;

beforeAll(async () => {
  admin = bearer(await fixtureSession(await fixtureAccount("facility_platform_admin","admin")));
  await fixtureHospital("facility_active_hospital", "A known hospital");
});

describe("Named staff and distinct facilities", () => {
  it("uses a private reviewed proposal, separate recipient activation and a final facility approval", async () => {
    const submission = { ...person, facility: proposed };
    await application({ ...submission, organizationId:"facility_active_hospital" }).expect(400);
    await application({ ...submission, temporaryPassword }).expect(400);
    await application({ ...submission, facility: { ...proposed, nameAr:"٢٤" } }).expect(400);
    await application({ ...submission, facility: { ...proposed, hours:"some days" } }).expect(400);
    const received = await application(submission).expect(201);
    assertNoStore(received);
    expect(Object.keys(received.body).sort()).toEqual(["expiresAt","receipt"]);
    const publicStatus = () => status(received.body.receipt);
    expect((await publicStatus().expect(200)).body).toEqual({status:"pending",reason:null});
    const row = (await adminRows(admin).expect(200)).body.items.find(r => r.email === person.email);
    expect(row).toMatchObject({workTitle:person.workTitle,organizationId:null,facility:proposed,nameAr:person.nameAr});
    const approval = options => api.post(adminPath + "/requests/" + row.id + "/approve").set(admin).send(options);
    await approval({}).expect(400);
    await approval({organizationId:"facility_active_hospital"}).expect(403);
    await approval({createFacility:true,temporaryPassword:"short"}).expect(400);
    const approved = await approval({createFacility:true,temporaryPassword}).expect(201);
    assertNoStore(approved);
    const token = receiptToken(approved.body);
    const duration = new Date(approved.body.expiresAt).getTime() - Date.now();
    expect(duration).toBeLessThanOrEqual(24*3_600_000);
    expect(duration).toBeGreaterThan(23*3_600_000);
    expect((await publicStatus().expect(200)).body).toEqual({status:"approved",reason:null});
    expect(await getIdp().getUserByEmail(person.email)).toBeFalsy();
    const invite = await storedInvite(approved.body.inviteId);
    expect(invite).toMatchObject({workTitle:person.workTitle,role:"pharmacy",firstContact:true,activationVerifier:{attempts:0}});
    expect(JSON.stringify(invite)).not.toContain(temporaryPassword);
    expect(JSON.stringify(invite)).not.toContain(token);
    const org = invite.organizationId;
    await api.get(adminPath+'/organizations?role=pharmacy').expect(401);
    const adminOptions=await api.get(adminPath+'/organizations?role=pharmacy').set(admin).expect(200);
    expect(adminOptions.body.items.find(i=>i.id===org)).toEqual({id:org,name:proposed.nameEn,nameEn:proposed.nameEn,nameAr:proposed.nameAr,city:proposed.city,pending:true});
    expect((await api.get(orgPath(org)).set(admin).expect(200)).body.organization).toMatchObject({status:"pending",awaitingFirstContact:true,profile:{nameEn:proposed.nameEn,nameAr:proposed.nameAr}});
    const visible = async ()=>(await api.get(publicPath+"/organizations?role=pharmacy").expect(200)).body.items.find(i=>i.id===org);
    expect(await visible()).toBeFalsy();
    await activate(admin,org).expect(409);
    await accept(token,{}).expect(400);
    await accept(token,{temporaryPassword:"Synthetic-Incorrect-123!"}).expect(403);
    await accept(token,{temporaryPassword,password:temporaryPassword}).expect(400);
    await accept(token,{temporaryPassword}).expect(200);
    await accept(token,{temporaryPassword}).expect(410);
    const identity = await getIdp().getUserByEmail(person.email);
    expect(await getStore().get("users", identity.uid)).toMatchObject({role:"pharmacy",institutionId:org,workTitle:person.workTitle,organizationAdmin:true,nameEn:person.nameEn,nameAr:person.nameAr});
    expect(await storedInvite(approved.body.inviteId)).toMatchObject({state:"accepted",activationVerifier:null,workTitle:null,recipientEmail:null});
    await login(person,password).expect(403);
    expect(await visible()).toBeFalsy();
    await activate(admin,org).expect(200);
    expect(await visible()).toEqual({id:org,name:proposed.nameEn,nameEn:proposed.nameEn,nameAr:proposed.nameAr,city:proposed.city});
    await login(person,temporaryPassword).expect(401);
    await login(person,password).expect(200);
    await direct(admin,{...submission,email:"other-onboarding@onemed.example"}).expect(409);
  });

  it("can match a new hospital application with a verified existing hospital, without registering a duplicate", async () => {
    const { hours: _hours, ...f }=proposed;
    const contact={ ...person,role:"hospital_admin",email:"existing-hospital@onemed.example",workTitle:"Admissions manager",facility:{...f,licenseNumber:"DEMO-H-813"} };
    const result=await application(contact).expect(201);
    const row=(await adminRows(admin)).body.items.find(r=>r.email===contact.email);
    const invitation=await api.post(adminPath+"/requests/"+row.id+"/approve").set(admin).send({organizationId:"facility_active_hospital"}).expect(201);
    await accept(receiptToken(invitation.body),{}).expect(200);
    const identity=await getIdp().getUserByEmail(contact.email);
    expect(await getStore().get("users",identity.uid)).toMatchObject({role:"hospital_admin",institutionId:"facility_active_hospital", workTitle:contact.workTitle});
    expect((await status(result.body.receipt).expect(200)).body).toEqual({status:"approved",reason:null});
  });

  it("supports a direct, named lab contact; bounds attempts and replaces a lost or exhausted invitation", async () => {
    const { hours: _hours, ...f }=proposed;
    const contact={...person,role:"lab_staff",email:"lab-onboarding@onemed.example",workTitle:"Sample reception"};
    const details={...contact,facility:{...f,licenseNumber:"DEMO-L-720"},temporaryPassword};
    await direct(admin,{...details,facility:{...details.facility,hours:"24/7"}}).expect(400);
    const issued=await direct(admin,details).expect(201);
    const old=receiptToken(issued.body);
    for(let i=0;i<5;i++) await accept(old,{temporaryPassword:"Synthetic-Unknown-123!"}).expect(403);
    await accept(old,{temporaryPassword}).expect(410);
    const invite=await storedInvite(issued.body.inviteId);
    expect(invite.activationVerifier.attempts).toBe(5);
    expect(await getIdp().getUserByEmail(contact.email)).toBeFalsy();
    const again=await api.post("/api/admin/accounts/invites").set(admin).send({...contact,organizationId:invite.organizationId,temporaryPassword}).expect(201);
    await accept(old,{temporaryPassword}).expect(410);
    expect(await storedInvite(issued.body.inviteId)).toMatchObject({state:"superseded",activationVerifier:null});
    await accept(receiptToken(again.body),{temporaryPassword}).expect(200);
    expect(await getStore().get("institutions",invite.organizationId)).toMatchObject({firstContactPending:false,organizationStatus:"pending"});
    await login(contact,password).expect(403);
  });

  it("collects professional practice and license for doctors without requiring private family information", async()=>{
    const doc={ nameEn:person.nameEn,nameAr:person.nameAr,role:"doctor",email:"clinician-onboard@onemed.example",password,
      phone:"01012345678",doctor:{specialty:"Internal medicine",licenseNumber:"DEMO-DC-7123",clinicName:"Clinic 12",city:"Cairo"} };
    const created=await api.post("/api/auth/register").send(doc).expect(201);
    const uid=created.body.user.uid;
    expect(await getStore().get("doctors",uid)).toMatchObject({...doc.doctor,verified:false});
    expect(await getStore().get("users",uid)).not.toHaveProperty("emergencyContact");
    const {doctor:_doctor,...identity}=doc;
    await api.post("/api/auth/register").send({...identity,role:"patient",email:"patient-onboard@onemed.example",patient:{
      nationalId:"29001010127489",dateOfBirth:"1990-01-01",gender:"female",city:"Cairo"}}).expect(400);
  });
});
