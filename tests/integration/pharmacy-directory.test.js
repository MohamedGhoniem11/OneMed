import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import app from "../../src/app.js";
import { createSession } from "../../src/services/session.service.js";
import { haversineKm, isOpen } from "../../src/services/pharmacy.service.js";
import { getStore } from "../../src/store/index.js";

const ids = { patient: "directory-patient", doctor: "directory-doctor", staff: "directory-staff" };
const business = { alpha: "dir-alpha", beta: "dir-beta", pending: "dir-pending", suspended: "dir-suspended", inactive: "dir-inactive" };
const login = {};
const api = request(app);

beforeAll(async () => {
  const store = getStore();
  for (const [who, id] of Object.entries(ids)) {
    const role = who === "staff" ? "pharmacy" : who;
    const person = { id, role, email: id + "@example.com", status: "active" };
    if (who === "staff") person.institutionId = business.beta;
    await store.set("users", id, person);
    const { accessToken } = await createSession(person, { mfa: role !== "patient" });
    login[who] = { Authorization: "Bearer " + accessToken };
  }
  const fixtures = [
    [business.alpha, "Alpha Pharmacy", "Alexandria", true, "approved", { lat: 31.201, lng: 29.921 }, "Times vary"],
    [business.beta, "Beta Pharmacy", "Cairo", true, "approved", { lat: 30.04, lng: 31.24 }, "Open 24/7"],
    [business.pending, "Awaiting Approval", "Cairo", true, "pending", { lat: 30.04, lng: 31.241 }, "24/7"],
    [business.suspended, "Suspended", "Cairo", true, "suspended", { lat: 30.04, lng: 31.241 }, "24/7"],
    [business.inactive, "Inactive", "Cairo", false, "approved", { lat: 30.04, lng: 31.241 }, "24/7"],
  ];
  for (const [id, name, city, active, status, location, hours] of fixtures) {
    await store.set("pharmacies", id, {
      id, institutionId: id, name, address: "Synthetic address in " + city, city, active, status, location, hours,
      verified: true, phone: "01012345678", whatsapp: "01012345678", rating: 4.9, licenseNumber: "TEST-ONLY", monthlyFee: 10,
    });
  }
  await store.set("patients", ids.patient, {
    id: ids.patient, location: { lat: 30.04, lng: 31.241 },
  });
});

describe("patient pharmacy directory", () => {
  it("lists only approved active entries with a minimal projection and never uses the saved location", async () => {
    const { body, headers } = await api.get("/api/fulfillment/pharmacies").set(login.patient).expect(200);
    expect(headers["cache-control"]).toBe("no-store");
    expect(body.pharmacies.map((row) => row.id)).toEqual([business.alpha, business.beta]);
    expect(body.pharmacies[0]).toEqual({
      id: business.alpha, name: "Alpha Pharmacy", address: "Synthetic address in Alexandria",
      city: "Alexandria", hours: "Times vary", open: null,
    });
    expect(body.pharmacies[1]).toEqual({
      id: business.beta, name: "Beta Pharmacy", address: "Synthetic address in Cairo", city: "Cairo",
      hours: "24/7", open: true,
    });
    await api.get("/api/fulfillment/pharmacies").expect(401);
    await api.get("/api/fulfillment/pharmacies").set(login.staff).expect(403);
    await api.get("/api/fulfillment/pharmacies").set(login.doctor).expect(403);
  });

  it("ranks by an opt-in header coordinate pair without persisting it, including zero", async () => {
    const before = await getStore().get("patients", ids.patient);
    const { body } = await api.get("/api/fulfillment/pharmacies").set(login.patient)
      .set({ "X-OneMed-Latitude": "30.04", "X-OneMed-Longitude": "31.24" }).expect(200);
    expect(body.pharmacies.map((row) => row.id)).toEqual([business.beta, business.alpha]);
    expect(body.pharmacies[0].distanceKm).toBe(0);
    expect(body.pharmacies[1].distanceKm).toBeGreaterThan(1);
    const fromEquator = await api.get("/api/fulfillment/pharmacies").set(login.patient)
      .set({ "X-OneMed-Latitude": "0", "X-OneMed-Longitude": "0" }).expect(200);
    expect(fromEquator.body.pharmacies[0].distanceKm).toBeGreaterThan(1);
    expect(await getStore().get("patients", ids.patient)).toEqual(before);
  });

  it("recognizes city names, rejects incomplete or out-of-range input and does not accept location queries", async () => {
    const selected = await api.get("/api/fulfillment/pharmacies").set(login.patient).query({ city: " cairo " }).expect(200);
    expect(selected.body.pharmacies.map((row) => row.id)).toEqual([business.beta]);
    await api.get("/api/fulfillment/pharmacies").set(login.patient).set("X-OneMed-Latitude", "0").expect(400);
    await api.get("/api/fulfillment/pharmacies").set(login.patient)
      .set({ "X-OneMed-Latitude": "91", "X-OneMed-Longitude": "0" }).expect(400);
    await api.get("/api/fulfillment/pharmacies").set(login.patient).query({ lat: "0", lng: "0" }).expect(400);
  });
});

describe("staff own-pharmacy profile", () => {
  it("returns only own approved business fields and preserves compatible edits", async () => {
    const before = await api.get("/api/pharmacy/profile").set(login.staff).expect(200);
    expect(before.body).toEqual({
      id: business.beta, name: "Beta Pharmacy", address: "Synthetic address in Cairo", city: "Cairo",
      hours: "24/7", open: true, phone: "01012345678", location: { lat: 30.04, lng: 31.24 },
    });
    await api.get("/api/pharmacy/profile").set(login.patient).expect(403);
    const changed = await api.patch("/api/pharmacy/profile").set(login.staff).send({
      id: business.beta, name: before.body.name, address: "Updated synthetic business address",
      hours: "09:00 - 22:00", openingHours: "9:00–22:00", phone: "+20 1012345678",
      location: { lat: 30.05, lng: 31.25 },
    }).expect(200);
    expect(changed.body).toMatchObject({
      id: business.beta, hours: "09:00 - 22:00", address: "Updated synthetic business address",
      phone: "01012345678", location: { lat: 30.05, lng: 31.25 },
    });
    expect(changed.body).not.toHaveProperty("rating");
    expect(changed.body).not.toHaveProperty("whatsapp");
    expect(changed.body).not.toHaveProperty("institutionId");
  });

  it("requires verified names to go through review and refuses ambiguous profile hours", async () => {
    await api.patch("/api/pharmacy/profile").set(login.staff).send({ name: "Proposed pharmacy name" }).expect(409);
    await api.patch("/api/pharmacy/profile").set(login.staff).send({ hours: "Maybe evenings" }).expect(400);
    await api.patch("/api/pharmacy/profile").set(login.staff)
      .send({ hours: "7:00 - 22:00", openingHours: "8:00 - 22:00" }).expect(400);
    const cleared = await api.patch("/api/pharmacy/profile").set(login.staff).send({ hours: "" }).expect(200);
    expect(cleared.body).toMatchObject({ id: business.beta, hours: "", open: null, name: "Beta Pharmacy" });
  });
});

describe("Cairo hours and geodesic distance", () => {
  it("computes ordinary, overnight, and unknown schedules without inventing availability", () => {
    const day = new Date("2026-01-02T12:00:00+02:00");
    const night = new Date("2026-01-02T01:00:00+02:00");
    expect(isOpen("24/7", night)).toBe(true);
    expect(isOpen("08:00 - 22:00", day)).toBe(true);
    expect(isOpen("08:00 - 22:00", night)).toBe(false);
    expect(isOpen("٢٢:٠٠ - ٠٧:٠٠", night)).toBe(true);
    expect(isOpen("22:00 - 07:00", day)).toBe(false);
    expect(isOpen("08:00 - 08:00", day)).toBeNull();
    expect(isOpen("Hours vary", day)).toBeNull();
    expect(haversineKm({ lat: 0, lng: 0 }, { lat: 0, lng: 0 })).toBe(0);
    expect(haversineKm({ lat: 0, lng: 0 }, { lat: null, lng: 0 })).toBeNull();
  });
});
