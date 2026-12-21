import { describe, expect, it } from "vitest";
import { doctorSchema } from "../../src/schemas/doctor.schema.js";
import { loginSchema, registerSchema } from "../../src/schemas/user.schema.js";
import { validate } from "../../src/utils/schema.js";

describe("schema validation", () => {
  it("validates and normalizes a patient registration", () => {
    const data = validate(registerSchema, {
      nameEn: "  Mona Ali  ", nameAr: "  اسم تجريبي  ",
      email: " mona@example.com ",
      password: "secret123",
      role: "patient",
      phone: "+20 101 234 5678",
      emergencyContact: { name: "Family", phone: "01000000001", relationship: "family" },
      patient: {
        nationalId: "29001011234567",
        dateOfBirth: "1990-01-10",
        gender: "male",
        bloodGroup: "O+",
        city: "Alexandria",
      },
    });
    expect(data.nameEn).toBe("Mona Ali");
    expect(data.nameAr).toBe("اسم تجريبي");
    expect(data.email).toBe("mona@example.com");
    expect(data.phone).toBe("01012345678");
    expect(data.emergencyContact.name).toBe("Family");
    expect(data.patient.nationalId).toBe("29001011234567");
  });

  it("rejects staff roles on public self-registration", () => {
    expect(() =>
      validate(registerSchema, {
        nameEn: "Mona Ali", nameAr: "اسم تجريبي",
        email: "mona@example.com",
        password: "secret123",
        role: "admin",
        phone: "01012345678",
        emergencyContact: { name: "Family", phone: "01000000001", relationship: "family" },
      }),
    ).toThrow(/role must be one of/);
  });

  it("rejects invalid phones and short passwords", () => {
    const base = {
      nameEn: "Mona Ali", nameAr: "اسم تجريبي",
      email: "mona@example.com",
      password: "secret123",
      role: "patient",
      emergencyContact: { name: "Family", phone: "01000000001", relationship: "family" },
      patient: {
        nationalId: "29001011234567",
        dateOfBirth: "1990-01-10",
        gender: "male",
        bloodGroup: "O+",
        city: "Alexandria",
      },
    };
    expect(() => validate(registerSchema, { ...base, phone: "01300000000" })).toThrow(/phone/);
    expect(() => validate(registerSchema, { ...base, password: "123" })).toThrow(/at least 8/);
  });

  it("requires all login fields", () => {
    expect(() => validate(loginSchema, { email: "mona@example.com" })).toThrow(/password is required/);
  });

  it("requires a license number once (B4 regression)", () => {
    expect(() => validate(doctorSchema, { specialty: "Cardiology" })).toThrow(/licenseNumber is required/);
    const data = validate(doctorSchema, { specialty: "Cardiology", licenseNumber: "EG-12345" });
    expect(data.licenseNumber).toBe("EG-12345");
  });

  it("ignores unknown fields and supports partial updates", () => {
    const created = validate(doctorSchema, {
      specialty: "Cardiology",
      licenseNumber: "EG-12345",
      isSuperAdmin: true,
    });
    expect(created).not.toHaveProperty("isSuperAdmin");

    const patch = validate(doctorSchema, { city: "Alexandria" }, { partial: true });
    expect(patch).toEqual({ city: "Alexandria" });
  });
});
