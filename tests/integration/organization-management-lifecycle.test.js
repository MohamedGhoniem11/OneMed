import { beforeAll, expect, it } from "vitest";
import { api, bearer, fixtureAccount, fixtureHospital, fixtureSession, login } from "../fixtures/plan08-admin.js";
import { getStore } from "../../src/store/index.js";

const store = getStore(), hospital = "ops-hospital", peer = "ops-peer", desk = "ops-pharmacy", other = "ops-other";
const auth = {};
let colleague;
const business = (kind, id) => "/api/admin/organizations/" + kind + "/" + id;
const hp = "/api/hospital-admin/profile", staff = "/api/hospital-admin/staff", pharmacy = "/api/pharmacy/profile";
beforeAll(async () => {
  await fixtureHospital(hospital, "Fixture hospital");
  await fixtureHospital(peer, "Other hospital");
  await store.update("institutions", hospital, { nameEn: "Current English name", nameAr: "اسم المستشفى" });
  for (const [id, role, institutionId] of [["mgr", "hospital_admin", hospital], ["elsewhere", "hospital_admin", peer],
    ["desk", "pharmacy", desk], ["system", "admin"], ["patient", "patient"]]) {
    const user = await fixtureAccount("ops-" + id, role, institutionId ? { institutionId, organizationAdmin: true } : {});
    auth[id] = bearer(await fixtureSession(user));
  }
  colleague = await fixtureAccount("ops-colleague", "hospital_admin", { institutionId: hospital, organizationAdmin: true, withPassword: true, passwordResetId: "fixture-previous-reset" });
  auth.old = bearer(await fixtureSession(colleague));
  for (const id of [desk, other]) await store.set("pharmacies", id, { institutionId: id, active: true, status: "approved",
    name: "Fixture " + id, city: "Cairo", address: "Address", phone: "01012345678", contactPhone: "01099999999", location: { lat: 30, lng: 31 }, hours: "24/7" });
});

it("searches Arabic and English before pagination, only for platform admins", async () => {
  const route = "/api/admin/organizations/search";
  const ids = ["ops-search-a", "ops-search-b", "ops-search-z"];
  for (const [index, id] of ids.entries()) await store.set("institutions", id, {
    type: "laboratory", organizationType: "lab", organizationStatus: index === 2 ? "pending" : "active",
    active: index !== 2, verified: index !== 2, name: ["Not a match", "Tahrir Lab", "Tahrir Diagnostics"][index],
    nameAr: ["مختبر آخر", "مَعمل التَّحرير", "التحرير للتحاليل"][index], city: "Giza", address: "Dokki",
  });
  const search = (data, identity = auth.system) => api.post(route).set(identity).send(data);
  await api.post(route).send({ q: "Tahrir" }).expect(401);
  await search({ q: "Tahrir" }, auth.mgr).expect(403);
  await search({ q: " ".repeat(2) }).expect(400);
  await search({ q: "x".repeat(121) }).expect(400);
  const filters = { type: "lab", q: "التحرير GIZA", limit: 1 };
  const first = await search(filters).expect("Cache-Control", "no-store").expect(200);
  expect(first.body.organizations.map(row => row.id)).toEqual([ids[1]]);
  expect(first.body.nextCursor).toBeTruthy();
  const next = await search({ ...filters, startAfter: first.body.nextCursor }).expect(200);
  expect(next.body.organizations.map(row => row.id)).toEqual([ids[2]]);
  expect(next.body.nextCursor).toBeNull();
  const pending = await search({ ...filters, status: "pending", q: "TAHRIR Dokki" }).expect(200);
  expect(pending.body.organizations.map(row => row.id)).toEqual([ids[2]]);
});

it("removes only optional pharmacy data and distinguishes omission, partial pairs and real zero coordinates", async () => {
  const dir = () => api.get("/api/fulfillment/pharmacies").set(auth.patient).set({ "X-OneMed-Latitude": "30", "X-OneMed-Longitude": "31" });
  const registry = business("pharmacy", desk), before = await store.get("pharmacies", other);
  expect((await dir().expect(200)).body.pharmacies.find(row => row.id === desk).distanceKm).toBe(0);
  await api.patch(pharmacy).set(auth.desk).send({ id: other, location: null }).expect(403);
  await api.patch(pharmacy).set(auth.patient).send({ phone: "" }).expect(403);
  for (const patch of [{ city: null, location: null }, { location: { lat: 12 } }])
    await api.patch(pharmacy).set(auth.desk).send(patch).expect(400);
  expect((await api.patch(pharmacy).set(auth.desk).send({ hours: "24/7" }).expect(200)).body.location).toEqual({ lat: 30, lng: 31 });
  expect((await api.patch(pharmacy).set(auth.desk).send({ phone: "", location: null }).expect(200)).body).toMatchObject({ phone: "", location: null });
  expect((await api.get(registry).set(auth.system).expect(200)).body.organization.profile).toMatchObject({ phone: "", location: null });
  expect((await store.get("pharmacies", desk)).contactPhone).toBe("");
  expect((await dir().expect(200)).body.pharmacies.find(row => row.id === desk)).not.toHaveProperty("distanceKm");
  await api.patch(registry).set(auth.system).send({ location: { lat: 0, lng: 0 }, phone: "01011111111" }).expect(200);
  expect((await api.get(pharmacy).set(auth.desk).expect(200)).body).toMatchObject({ phone: "01011111111", location: { lat: 0, lng: 0 } });
  for (const patch of [{ location: { lng: 0 } }, { phone: null, location: null }]) await api.patch(registry).set(auth.system).send(patch).expect(400);
  await api.patch(registry).set(auth.desk).send({ location: null }).expect(403);
  await api.patch(registry).set(auth.system).send({ location: null }).expect(200);
  expect((await api.get(pharmacy).set(auth.desk).expect(200)).body.location).toBeNull();
  expect(await store.get("pharmacies", other)).toEqual(before);
});

it("synchronizes English and Arabic hospital names across both authorized editors", async () => {
  const registry = business("hospital", hospital);
  expect((await api.get(hp).set(auth.mgr).expect(200)).body.name).toBe("Current English name");
  await api.patch(hp).set(auth.mgr).send({ name: "Updated hospital", nameAr: "المستشفى الجديد" }).expect(200);
  expect((await api.get(registry).set(auth.system).expect(200)).body.organization.profile)
    .toMatchObject({ name: "Updated hospital", nameEn: "Updated hospital", nameAr: "المستشفى الجديد" });
  await api.patch(registry).set(auth.system).send({ name: "Registry correction" }).expect(200);
  expect((await api.get(hp).set(auth.mgr).expect(200)).body).toMatchObject({ name: "Registry correction", nameAr: "المستشفى الجديد" });
  await api.patch(registry).set(auth.system).send({ location: null }).expect(400);
  expect((await api.get(hp).set(auth.elsewhere).expect(200)).body.name).toBe("Other hospital");
});

it("restores only previously offboarded own-hospital staff after revocation; requires fresh sign-in", async () => {
  const act = (action, id = colleague.id, user = auth.mgr, payload = {}) => api.post(staff + "/" + id + "/" + action).set(user).send(payload);
  await act("reactivate", "ops-mgr").expect(409);
  await act("deactivate").expect(200);
  const off = await store.get("users", colleague.id);
  expect(off).toMatchObject({ status: "inactive", hospitalDeactivatedBy: hospital, sessionRevocationPending: false });
  await act("reactivate", colleague.id, auth.elsewhere).expect(404);
  await act("reactivate", colleague.id, auth.patient).expect(403);
  await act("reactivate", colleague.id, auth.mgr, { role: "admin" }).expect(400);
  const flags = (await store.get("institutions", hospital)).permissionFlags;
  await store.update("institutions", hospital, { permissionFlags: { ...flags, manageStaff: false } });
  await act("reactivate").expect(403);
  await store.update("institutions", hospital, { permissionFlags: flags, limits: { maxStaff: 2 } });
  await store.set("accountInvites", "ops-reserved", { organizationId: hospital, role: "hospital_admin", pointer: true,
    state: "pending", expiresAt: new Date(Date.now() + 60_000) });
  await act("reactivate").expect(409);
  await store.update("accountInvites", "ops-reserved", { state: "expired" });
  for (const [key, bad] of [["hospitalDeactivatedBy", peer], ["sessionRevocationPending", true], ["status", "disabled"],
    ["credentialUpdatePending", true], ["affiliation", { institutionId: peer }]]) {
    await store.update("users", colleague.id, { [key]: bad });
    await act("reactivate").expect(409);
    expect((await api.get(staff).set(auth.mgr).expect(200)).body.staff.find(row => row.id === colleague.id)).not.toHaveProperty("canReactivate");
    await store.update("users", colleague.id, { [key]: off[key] ?? null });
  }
  expect((await api.get(staff).set(auth.mgr).expect(200)).body.staff.find(row => row.id === colleague.id)).toMatchObject({ canReactivate: true });
  await act("reactivate").expect(200, { status: "active" });
  await act("reactivate").expect(409);
  expect(await store.get("users", colleague.id)).toMatchObject({ role: "hospital_admin", institutionId: hospital,
    organizationAdmin: true, sessionInvalidBefore: off.sessionInvalidBefore, hospitalDeactivatedBy: null, passwordResetId: null });
  await api.get(hp).set(auth.old).expect(401);
  const fresh = await login(colleague).expect(200);
  await api.get(hp).set(bearer(fresh.body.accessToken)).expect(200);
  const audit = await api.get("/api/hospital-admin/audit?action=hospital_staff_reactivated").set(auth.mgr).expect(200);
  expect(audit.body.events.some(row => row.action === "hospital_staff_reactivated" && row.status === "active")).toBe(true);
});
