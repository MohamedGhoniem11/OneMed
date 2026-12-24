import { normalizeFullName, validFullName } from "../../shared/person-names.js";
import { env } from "../config/env.js";
const emergencyNumber = env.emergencyNumber;
import { patientSchema } from "../schemas/patient.schema.js";
import { privacyUpdateSchema } from "../schemas/emergency.schema.js";

export const EMERGENCY_PRIVACY_KEYS = Object.freeze(Object.keys(privacyUpdateSchema.fields));

export const DEFAULT_PRIVACY = Object.freeze(Object.fromEntries(EMERGENCY_PRIVACY_KEYS.map((key) => [key, false])));

export function privacyOf(patient) {
  // Legacy values included implicit disclosures and are not evidence of opt-in.
  const consent = patient?.emergencyPrivacy;
  const settings = Object.fromEntries(EMERGENCY_PRIVACY_KEYS.map((key) => [key, consent?.[key] === true]));
  // Initials and the separately consented full name are mutually exclusive.
  if (settings.showFullName) settings.showInitials = false;
  return settings;
}

function text(value, limit) {
  if (typeof value !== "string") return "";
  return [...value.normalize("NFC").replace(/\p{C}/gu, "").trim()].slice(0, limit).join("");
}

function items(values, limit, length) {
  return Array.isArray(values)
    ? [...new Set(values.slice(0, limit).map((entry) => text(entry, length)).filter(Boolean))]
    : [];
}

const nameScripts = [/\p{Script=Arabic}/u, /\p{Script=Latin}/u];

function initialLetters(value) {
  // Legacy bilingual labels store two spellings separated by '/'. Take the
  // first recorded spelling, never an initial from each translation.
  const spelling = text(value, 160).split("/").find(part => /\p{L}/u.test(part));
  if (!spelling) return "";
  const letters = spelling.split(/\s+/u).map(word => word.match(/\p{L}/u)?.[0]).filter(Boolean);
  // Some labels append a translation without a separator. Do not transliterate
  // or borrow a surname from a different script when only one letter is known.
  const scriptOf = letter => nameScripts.find(script => script.test(letter));
  const primary = scriptOf(letters[0]);
  const names = letters.filter(letter => scriptOf(letter) === primary);
  const initials = names.length > 1 ? [names[0], names.at(-1)] : names;
  return initials.map(letter => [...letter.toUpperCase()][0]).join(".");
}

function contactPhone(value) {
  const source = text(value, 40).replace(/[٠-٩۰-۹]/gu, (digit) =>
    String(digit.codePointAt(0) - (digit.codePointAt(0) < 0x06f0 ? 0x0660 : 0x06f0)));
  if (!/^\+?[0-9 ()-]+$/.test(source) || (source.startsWith("+") && /\(\s*0\s*\)/.test(source))) return "";
  const normalized = source.replace(/[ ()-]/g, "");
  return /^(?:\+[1-9][0-9]{6,14}|[0-9]{7,15})$/.test(normalized) ? normalized : "";
}

function contactsOf(patient) {
  const storedContacts = Array.isArray(patient.emergencyContacts) ? patient.emergencyContacts
    : patient.emergencyContact ? [patient.emergencyContact] : [];
  return storedContacts.slice(0, 5).flatMap((entry) => {
    const name = text(entry?.name, 80);
    const phone = contactPhone(entry?.phone);
    const relationship = text(entry?.relationship, 40);
    if (!name && !phone) return [];
    return [{ ...(name && { name }), ...(phone && { phone }), ...(relationship && { relationship }) }];
  });
}

/** One allowlisted projection for authenticated preview and responder copies. */
export function projectEmergency(patient, account = null) {
  const settings = privacyOf(patient);
  const visible = {};
  // Never derive a full name from a profile copy, combined legacy string, e-mail or ID.
  if (settings.showFullName && account?.role === "patient") {
    const sharedName = {};
    for (const [locale, key] of [["en", "nameEn"], ["ar", "nameAr"]]) {
      if (validFullName(account[key], locale)) sharedName[locale] = normalizeFullName(account[key]);
    }
    if (Object.keys(sharedName).length) visible.sharedName = sharedName;
  } else if (settings.showInitials) {
    const initials = initialLetters(account?.nameEn || patient.name || patient.fullName || account?.name);
    if (initials) visible.initials = initials;
  }
  if (settings.showBloodType && patientSchema.fields.bloodGroup.enum.includes(patient.bloodGroup)) {
    visible.bloodGroup = patient.bloodGroup;
  }
  if (settings.showAllergies) visible.allergies = items(patient.allergies, 30, 60);
  if (settings.showConditions) visible.chronicConditions = items(patient.chronicDiseases, 30, 60);
  if (settings.showMedications) visible.medications = items(patient.activeMedications, 50, 120);
  if (settings.showContacts) visible.emergencyContacts = contactsOf(patient);
  if (settings.showPhysician) {
    const name = text(patient.primaryPhysician, 80);
    const phone = contactPhone(patient.primaryPhysicianPhone);
    if (name) visible.primaryPhysician = name;
    if (phone) visible.primaryPhysicianPhone = phone;
  }
  return { visible, settings, language: "en", emergencyNumber };
}
