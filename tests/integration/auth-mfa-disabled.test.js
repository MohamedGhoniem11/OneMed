import { spawnSync } from "node:child_process";
import request from "supertest";
import { describe, expect, it } from "vitest";
import app from "../../src/app.js";
import { getIdp } from "../../src/auth/index.js";
import { getStore } from "../../src/store/index.js";

const api = request(app);
const password = "Synthetic-Demo-Only!";
const contact = { name: "Sample Contact", phone: "01000000001", relationship: "family" };
const patient = {
  nameEn: "Sample Patient", nameAr: "مريض تجريبي",
  email: "local-patient@example.com",
  password,
  role: "patient",
  phone: "01012345678",
  emergencyContact: contact,
  patient: { nationalId: "29001010126789", dateOfBirth: "1990-01-10", gender: "female", bloodGroup: "O+", city: "Alexandria" },
};
const staff = {
  name: "Sample Lab Staff",
  email: "local-lab@example.com",
  password,
  role: "lab_staff",
  phone: "01234567890",
  emergencyContact: contact,
};

function login(email, providedPassword = password) {
  return api.post("/api/auth/login").send({ email, password: providedPassword });
}

describe("OTP and MFA disabled in isolated local mode", () => {
  it("reports the effective setting and does not expose any challenge route", async () => {
    const settings = await api.get("/api/auth/capabilities").expect(200);
    expect(settings.body).toEqual({ mfaEnabled: false });
    expect(settings.headers["cache-control"]).toBe("no-store");

    for (const path of [
      "/register/verify-otp",
      "/register/resend-otp",
      "/staff/verify-otp",
      "/mfa/setup",
      "/mfa/enable",
      "/mfa/verify",
    ]) {
      const response = await api.post("/api/auth" + path).send({}).expect(404);
      expect(response.body).not.toHaveProperty("challengeId");
      expect(response.body).not.toHaveProperty("devCode");
    }
    expect((await getStore().query("otpChallenges", {})).items).toHaveLength(0);
    expect((await getStore().query("userMfa", {})).items).toHaveLength(0);
  });

  it("registers a patient without a challenge or falsely verifying an email", async () => {
    const response = await api.post("/api/auth/register").send(patient).expect(201);
    expect(response.body).toMatchObject({
      requiresOtp: false,
      user: { role: "patient", status: "active", emailVerified: false, mfaEnabled: false },
    });
    expect(response.headers["set-cookie"]).toBeUndefined();
    expect(response.body).not.toHaveProperty("devCode");
    expect(response.body).not.toHaveProperty("challengeId");
    expect(response.body).not.toHaveProperty("accessToken");
    await login(patient.email, "Wrong-example-password").expect(401);
    const session = await login(patient.email).expect(200);
    expect(session.body.user.emailVerified).toBe(false);
    expect(session.headers["set-cookie"][0]).toContain("HttpOnly");
    await api.get("/api/users/me").set("Authorization", "Bearer " + session.body.accessToken).expect(200);
    expect((await getStore().query("otpChallenges", {})).items).toHaveLength(0);
  });

  it("lets a new doctor sign in without a factor but keeps the clinical profile unverified", async () => {
    const doctor = {
      ...patient,
      nameEn: "Sample Doctor", nameAr: "طبيب تجريبي",
      email: "local-doctor@example.com",
      role: "doctor",
      patient: undefined,
      doctor: { specialty: "Cardiology", licenseNumber: "SYNTHETIC-DEV-1", city: "Alexandria" },
    };
    const { body: registration } = await api.post("/api/auth/register").send(doctor).expect(201);
    const { body: session } = await login(doctor.email).expect(200);
    const profile = await getStore().get("doctors", registration.user.uid);
    expect(profile.verified).toBe(false);
    expect(session.user).toMatchObject({ role: "doctor", emailVerified: false, mfaEnabled: false });
    expect(session).not.toHaveProperty("mfaToken");
    expect(session).not.toHaveProperty("setupToken");
    await api.get("/api/records/pending").set("Authorization", "Bearer " + session.accessToken).expect(403);
  });

  it("permits staff provisioning only by an admin, without marking contacts verified", async () => {
    await api.post("/api/auth/staff").send(staff).expect(401);
    const { uid } = await getIdp().createUser({ email: "local-admin@example.com", password, displayName: "Sample Admin" });
    await getStore().set("users", uid, { name: "Sample Admin", email: "local-admin@example.com", role: "admin", status: "active" });
    const { body: admin } = await login("local-admin@example.com").expect(200);
    const response = await api.post("/api/auth/staff").set("Authorization", "Bearer " + admin.accessToken).send(staff).expect(201);
    expect(response.body).toMatchObject({ requiresOtp: false, user: { role: "lab_staff", status: "active" } });
    expect(response.body).not.toHaveProperty("challengeId");
    const { body: session } = await login(staff.email).expect(200);
    expect(session.user).toMatchObject({ role: "lab_staff", emailVerified: false, mfaEnabled: false });
    expect((await getStore().query("otpChallenges", {})).items).toHaveLength(0);
    expect((await getStore().query("userMfa", {})).items).toHaveLength(0);
  });

  it.each(["pending_verification", "inactive", "disabled"])("does not activate an existing %s account", async (status) => {
    const email = "existing-" + status + "@example.com";
    const { uid } = await getIdp().createUser({ email, password, displayName: "Existing Sample" });
    await getStore().set("users", uid, { name: "Existing Sample", email, role: "patient", status });
    const result = await login(email).expect(403);
    expect(result.body).not.toHaveProperty("accessToken");
    expect((await getStore().get("users", uid)).status).toBe(status);
  });
});

describe("MFA startup safeguards", () => {
  function readConfiguration(overrides = {}) {
    return spawnSync(
      process.execPath,
      ["--input-type=module", "--eval", 'const { env } = await import("./src/config/env.js"); process.stdout.write(JSON.stringify({ mfaEnabled: env.mfaEnabled, host: env.host, devDelivery: env.authOtpDevDelivery }));'],
      {
        cwd: process.cwd(),
        env: {
          SystemRoot: process.env.SystemRoot,
          NODE_ENV: "test",
          AUTH_PROVIDER: "local",
          PERSISTENCE: "local",
          ...overrides,
        },
        encoding: "utf8",
      },
    );
  }

  it("defaults to loopback password login, with no dev delivery", () => {
    const result = readConfiguration();
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ mfaEnabled: false, host: "localhost", devDelivery: false });
  });

  it.each([
    ["production", { NODE_ENV: "production", MFA_ENABLED: "false" }, /MFA_ENABLED=true is required/],
    ["Firebase identity", { AUTH_PROVIDER: "firebase", FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099", MFA_ENABLED: "false" }, /MFA_ENABLED=true is required/],
    ["Firebase upload storage", { STORAGE_DRIVER: "firebase", MFA_ENABLED: "false" }, /MFA_ENABLED=true is required/],
    ["non-loopback listening", { HOST: "0.0.0.0", MFA_ENABLED: "false" }, /requires a loopback HOST/],
    ["dev response delivery at runtime", { NODE_ENV: "development", AUTH_OTP_DEV_DELIVERY: "true", MFA_ENABLED: "true" }, /only available in isolated local tests/],
  ])("fails closed for %s", (_label, overrides, message) => {
    const result = readConfiguration(overrides);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(message);
  });
});
