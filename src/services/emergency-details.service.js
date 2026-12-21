import { patientSchema } from "../schemas/patient.schema.js";
import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";
import { validate } from "../utils/schema.js";
import { normalizePhone } from "../utils/validators.js";
import { editableAllergies, preserveRecordedAllergies } from "./patient-allergies.js";

const cleanText = (value) => value.normalize("NFC").replace(/\p{C}/gu, "").trim();
const cleanStored = (value) => typeof value === "string" && value !== "-" ? cleanText(value) : "";
const phoneNumber = (value) => normalizePhone(value.replace(/[\u0660-\u0669\u06f0-\u06f9]/gu,
  (digit) => String(digit.charCodeAt(0) - (digit.charCodeAt(0) < 0x06f0 ? 0x0660 : 0x06f0))));
const contactFields = {
  name: { type: "string", required: true, min: 2, max: 80, transform: cleanText },
  phone: { type: "string", required: true, transform: phoneNumber, max: 15, pattern: /^\+?[0-9]{7,15}$/u },
  relationship: { type: "string", max: 40, transform: cleanText },
};
const fields = {
  bloodGroup: { ...patientSchema.fields.bloodGroup, required: false },
  ...Object.fromEntries(["allergies", "chronicDiseases", "activeMedications"].map((key) => {
    const def = patientSchema.fields[key];
    return [key, { ...def, of: { ...def.of, required: true, transform: cleanText } }];
  })),
  emergencyContacts: { type: "array", max: 5, of: { type: "object", fields: contactFields } },
  primaryPhysician: { type: "string", max: 80, transform: cleanText },
  primaryPhysicianPhone: { ...contactFields.phone, required: false },
};
const collection = "patients";
const arrays = ["allergies", "chronicDiseases", "activeMedications"];

function privateDetails(patient) {
  if (!patient) throw httpError(404, "Patient not found");
  const contacts = Array.isArray(patient.emergencyContacts) ? patient.emergencyContacts
    : patient.emergencyContact ? [patient.emergencyContact] : [];
  return {
    bloodGroup: fields.bloodGroup.enum.includes(patient.bloodGroup) ? patient.bloodGroup : "",
    ...Object.fromEntries(arrays.map((key) => [key, Array.isArray(patient[key])
      ? [...new Set((key === "allergies" ? editableAllergies(patient[key]) : patient[key]).slice(0, fields[key].max)
        .map(cleanStored).filter(Boolean))] : []])),
    emergencyContacts: contacts.slice(0, 5).map((contact) => Object.fromEntries(
      Object.keys(contactFields).map((key) => [key, cleanStored(contact?.[key])])),
    ).filter((contact) => contact.name || contact.phone),
    primaryPhysician: cleanStored(patient.primaryPhysician),
    primaryPhysicianPhone: cleanStored(patient.primaryPhysicianPhone),
  };
}

export async function readEmergencyDetails(owner) {
  return privateDetails(await getStore().get(collection, owner));
}

export async function saveEmergencyDetails(owner, input) {
  const updates = validate({ fields }, input);
  const keys = Object.keys(input);
  if (!keys.length || Object.keys(updates).length !== keys.length || keys.some((key) => !Object.hasOwn(fields, key)) ||
      (input.emergencyContacts?.some((contact) => Object.keys(contact).some((key) => !Object.hasOwn(contactFields, key))))) {
    throw httpError(400, "Provide supported emergency details only");
  }
  for (const key of arrays) if (updates[key]) updates[key] = [...new Set(updates[key])];
  const [patient] = await getStore().patchTogether([[collection, owner]], (current) => {
    if (!current) throw httpError(404, "Patient not found");
    return [{ ...updates, ...(Object.hasOwn(updates, "allergies") && {
      allergies: preserveRecordedAllergies(current.allergies, updates.allergies),
    }), updatedAt: new Date() }];
  });
  return { patient, details: privateDetails(patient), count: keys.length };
}
