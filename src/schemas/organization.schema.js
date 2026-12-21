import { validate } from "../utils/schema.js";
import { httpError } from "../utils/http-error.js";

export const ORGANIZATION_FLAGS = Object.freeze(["manageStaff", "inviteDoctors", "manageDepartments"]);
export const ORGANIZATION_LIMITS = Object.freeze(["maxStaff", "maxDoctors", "maxDepartments"]);
const profile = {
  name: { type: "string", required: true, max: 120 },
  nameEn: { type: "string", max: 120 }, nameAr: { type: "string", max: 120 },
  city: { type: "string", required: true, max: 60 },
  address: { type: "string", required: true, max: 200 },
  licenseNumber: { type: "string", max: 48 },
  email: { type: "string", max: 120, pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ },
  phone: { type: "string", max: 32, pattern: /^\+?[0-9][0-9 ()-]{5,29}$/ },
};
const pharmacyFields = {
  hours: { type: "string", max: 100 },
  location: { type: "object", fields: {
    lat: { type: "number", required: true, min: -90, max: 90 },
    lng: { type: "number", required: true, min: -180, max: 180 },
  } },
};
const invalid = (message) => { throw httpError(400, message); };

export function onlyFields(body, allowed) {
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some((key) => !allowed.includes(key))) {
    invalid("Only supported organization fields are accepted");
  }
  return body;
}

export function organizationProfile(body, { type, patch = false }) {
  const fields = type === "pharmacy" ? { ...profile, ...pharmacyFields } : profile;
  onlyFields(body, Object.keys(fields));
  const clearLocation = patch && type === "pharmacy" && body.location === null;
  if (Object.entries(body).some(([key, value]) => value === null && !(clearLocation && key === "location"))) invalid("Profile values cannot be null");
  if (Object.hasOwn(body, "location") && !clearLocation) onlyFields(body.location, ["lat", "lng"]);
  const cleaned = validate({ fields }, body, { partial: patch });
  if (clearLocation) cleaned.location = null;
  for (const key of ["nameEn", "nameAr"]) if (cleaned[key] && (!/\p{L}/u.test(cleaned[key]) || /\p{C}/u.test(cleaned[key]))) invalid("Invalid facility name");
  if (patch && !Object.keys(cleaned).length) invalid("Nothing to update");
  if (patch && ["name", "city", "address"].some(key => cleaned[key] === "")) invalid("Name, city and address cannot be empty");
  return cleaned;
}

export function organizationPermissions(body, type) {
  onlyFields(body, ["flags", "limits"]);
  const flagKeys = type === "hospital" ? ORGANIZATION_FLAGS : ["manageStaff"];
  const limitKeys = type === "hospital" ? ORGANIZATION_LIMITS : ["maxStaff"];
  const flags = onlyFields(body.flags === undefined ? {} : body.flags, flagKeys);
  const limits = onlyFields(body.limits === undefined ? {} : body.limits, limitKeys);
  if (!Object.keys(flags).length && !Object.keys(limits).length) invalid("Nothing to update");
  if (Object.values(flags).some(value => typeof value !== "boolean")) invalid("Permission flags must be boolean");
  if (Object.values(limits).some(value => value !== null && (!Number.isSafeInteger(value) || value < 1 || value > 100000))) {
    invalid("Limits must be whole numbers from 1 to 100000, or null");
  }
  return { flags, limits };
}
