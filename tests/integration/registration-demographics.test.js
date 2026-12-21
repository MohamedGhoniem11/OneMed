import request from "supertest";
import { describe, expect, it } from "vitest";
import app from "../../src/app.js";
import { getStore } from "../../src/store/index.js";

const api = request(app);
const profile = (number, bloodGroup) => ({
  nameEn: "Synthetic Registration", nameAr: "مريضة تجريبية",
  email: "registration-demographics-" + number + "@example.com",
  password: "Example-only-passphrase",
  role: "patient", phone: "01000000001",
  emergencyContact: { name: "Synthetic Contact", phone: "01000000002", relationship: "family" },
  patient: { nationalId: "2900101010" + String(number).padStart(4, "0"), dateOfBirth: "1990-01-10",
    gender: "female", city: "Fixture City", ...(bloodGroup === undefined ? {} : { bloodGroup }) },
});

describe("Registration demographics are recorded, never inferred", () => {
  it("stores no blood group if omitted and omits it even from an explicitly opted-in Emergency ID", async () => {
    const input = profile(101);
    const registered = await api.post("/api/auth/register").send(input).expect(201);
    const patient = await getStore().get("patients", registered.body.user.uid);
    expect(patient).not.toHaveProperty("bloodGroup");
    expect(patient).toMatchObject({ gender: "female", city: "Fixture City" });
    const loggedIn = await api.post("/api/auth/login")
      .send({ email: input.email, password: input.password }).expect(200);
    const headers = { Authorization: "Bearer " + loggedIn.body.accessToken };
    const preview = await api.patch("/api/emergency/privacy").set(headers).send({ showBloodType: true }).expect(200);
    expect(preview.body.visible).toEqual({});
    const issued = await api.post("/api/emergency/qr").set(headers).expect(200);
    const responder = await api.get("/api/emergency/" + issued.body.token).expect(200);
    expect(responder.body.visible).toEqual({});
  });

  it("retains a valid explicit group; rejects invented text or blank values and missing required demographics", async () => {
    const accepted = await api.post("/api/auth/register").send(profile(102, "AB-")).expect(201);
    expect((await getStore().get("patients", accepted.body.user.uid)).bloodGroup).toBe("AB-");
    for (const input of [profile(103, "invented"), profile(104, "  ")]) {
      await api.post("/api/auth/register").send(input).expect(400);
    }
    const withoutGender = profile(105);
    delete withoutGender.patient.gender;
    await api.post("/api/auth/register").send(withoutGender).expect(400);
    const withoutCity = profile(106);
    delete withoutCity.patient.city;
    await api.post("/api/auth/register").send(withoutCity).expect(400);
  });
});
