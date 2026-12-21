import { validate } from "../utils/schema.js";
import { httpError } from "../utils/http-error.js";
import { normalizePhone } from "../utils/validators.js";

const fail = (message) => { throw httpError(400, message); };
const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const numeric = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

export const pharmacyProfileSchema = {
  fields: {
    name: { type: "string", required: true, max: 100 },
    address: { type: "string", required: true, max: 200 },
    city: { type: "string", required: true, max: 60 },
    phone: { type: "string", transform: normalizePhone, pattern: /^\+?[0-9]{7,15}$/, message: "phone is invalid" },
    location: { type: "object", fields: {
      lat: { type: "number", required: true, min: -90, max: 90 },
      lng: { type: "number", required: true, min: -180, max: 180 },
    } },
    hours: { type: "string", max: 100 },
  },
};

function decimalHeader(value, min, max) {
  if (typeof value !== "string" || value.length > 32 || !numeric.test(value.trim())) {
    fail("Provide a valid latitude and longitude pair");
  }
  const result = Number(value);
  if (!Number.isFinite(result) || result < min || result > max) fail("Provide a valid latitude and longitude pair");
  return result;
}

export function parseDirectoryRequest(query, { latitude, longitude } = {}) {
  if (!object(query) || Object.keys(query).some((key) => key !== "city")) fail("Only city is accepted as a directory query option");
  const city = query.city === undefined ? null : query.city;
  if (city !== null && (typeof city !== "string" || !city.trim() || city.trim().length > 60)) fail("Invalid city");
  const origin = latitude === undefined && longitude === undefined ? null : {
    lat: decimalHeader(latitude, -90, 90),
    lng: decimalHeader(longitude, -180, 180),
  };
  return { city: city?.trim(), origin };
}

const ownFields = new Set([...Object.keys(pharmacyProfileSchema.fields), "id", "openingHours"]);

export function validatePharmacyProfilePatch(body, ownId, cleanHours) {
  if (!object(body)) fail("Pharmacy profile body must be an object");
  if (Object.hasOwn(body, "id") && body.id !== ownId) throw httpError(403, "Forbidden");
  if (Object.keys(body).some((key) => !ownFields.has(key))) fail("Only supported pharmacy profile fields can be changed");

  const { id: _id, openingHours, ...patch } = body;
  if (Object.entries(patch).some(([key, value]) => value === null && key !== "location") || openingHours === null) fail("Profile fields cannot be null");
  if (Object.hasOwn(patch, "location") && patch.location !== null
      && (!object(patch.location) || Object.keys(patch.location).some((key) => key !== "lat" && key !== "lng"))) {
    fail("Provide a valid business latitude and longitude pair");
  }
  if (Object.hasOwn(patch, "hours")) patch.hours = cleanHours(patch.hours);
  if (openingHours !== undefined) {
    const legacy = cleanHours(openingHours);
    if (patch.hours !== undefined && patch.hours !== legacy) fail("hours and openingHours must agree");
    patch.hours = legacy;
  }
  const result = validate(pharmacyProfileSchema, patch, { partial: true });
  if (patch.location === null) result.location = null; // Explicit removal, not (0, 0) or an omitted patch.
  if (!Object.keys(result).length) fail("Nothing to update");
  return result;
}
