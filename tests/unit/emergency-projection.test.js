import { describe, expect, it } from "vitest";
import { DEFAULT_PRIVACY, projectEmergency } from "../../src/services/emergency-projection.js";

const sample = {
  id: "synthetic-responder-owner", name: "محمد حسن", nationalId: "synthetic-id-never-consented",
  dateOfBirth: "1990-01-01", address: "Synthetic street",
  bloodGroup: "O+", allergies: ["Sample allergy label"],
  chronicDiseases: ["Sample condition"], activeMedications: ["Sample medication"],
  emergencyContacts: [
    { name: "Fixture contact", phone: "٠١٠ ٠٠٠٠ ٠٠٠١", relationship: "family", id: "private-contact-id" },
    { name: "Fixture abroad", phone: "+44 (0) 1234567890", relationship: "family" },
  ],
  primaryPhysician: "Fixture physician", primaryPhysicianPhone: "+20 100 000 0002",
  privacy: { showName: true, showBloodType: true, showAllergies: true, showContacts: true, aiChatbotEnabled: true },
};

describe("minimized emergency projection", () => {
  it("does not import prior default-on flags or expose any category until explicitly opted in", () => {
    const view = projectEmergency(sample);
    expect(view.visible).toEqual({});
    expect(view.settings).toEqual(DEFAULT_PRIVACY);
    expect(Object.keys(view.settings)).toHaveLength(8);
  });

  it("returns initials rather than full name and only independently approved clinical fields", () => {
    const view = projectEmergency({ ...sample, emergencyPrivacy: {
      showInitials: true, showBloodType: true, showAllergies: true, showMedications: true, aiChatbotEnabled: true,
    } });
    expect(view.visible).toEqual({
      initials: "م.ح", bloodGroup: "O+", allergies: ["Sample allergy label"], medications: ["Sample medication"],
    });
    expect(view.settings.aiChatbotEnabled).toBe(true);
    expect(JSON.stringify(view)).not.toContain(sample.name);
    expect(JSON.stringify(view)).not.toContain(sample.id);
  });

  it.each([
    ["Nouran Hatem Selim / نوران حاتم سليم", "N.S"],
    ["نُوران حاتم سليم / Nouran Hatem Selim", "ن.س"],
    ["Nouran / نوران", "N"],
    ["نوران حاتم سليم (Nouran Hatem Selim)", "ن.س"],
    ["Nouran سليم", "N"],
    ["山田 太郎", "山.太"],
  ])("uses one recorded spelling for opted-in initials: %s", (name, initials) => {
    const patient = { name };
    expect(projectEmergency({ ...patient, emergencyPrivacy: { showInitials: true } }).visible)
      .toEqual({ initials });
    expect(projectEmergency(patient).visible).toEqual({});
  });

  it("keeps physician and contact controls independent and omits ambiguous dialing data", () => {
    const contact = projectEmergency({ ...sample, emergencyPrivacy: { showContacts: true } }).visible;
    expect(contact).toEqual({ emergencyContacts: [
      { name: "Fixture contact", phone: "01000000001", relationship: "family" },
      { name: "Fixture abroad", relationship: "family" },
    ] });
    const doctor = projectEmergency({ ...sample, emergencyPrivacy: { showPhysician: true } }).visible;
    expect(doctor).toEqual({ primaryPhysician: "Fixture physician", primaryPhysicianPhone: "+201000000002" });
  });
});
