import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { validReplacementPassword } from "../../shared/password-policy.js";
import { isOpen } from "./pharmacy.service.js";
import { organizationProfile, onlyFields } from "../schemas/organization.schema.js";
import { httpError } from "../utils/http-error.js";

const derive = promisify(scrypt);
export const roleFacility = Object.freeze({ hospital_admin: "hospital", lab_staff: "lab", pharmacy: "pharmacy" });
const bad = () => httpError(400, "Check the facility and contact details");

function plain(value, max) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max || /[\p{C}]/u.test(value)) throw bad();
  return value.trim().normalize("NFC");
}
export const staffTitle = value => value === undefined || value === "" ? null : plain(value, 80);

export function facilityApplication(role, body) {
  const type = roleFacility[role];
  if (!type) throw bad();
  const keys = ["nameEn", "nameAr", "city", "address", "licenseNumber", ...(type === "pharmacy" ? ["hours"] : [])];
  onlyFields(body, keys);
  const values = Object.fromEntries(Object.entries(body).map(([key, value]) => [key, plain(value, key === "address" ? 200 : 120)]));
  if (!/\p{L}/u.test(values.nameEn ?? "") || !/\p{L}/u.test(values.nameAr ?? "") || !values.licenseNumber) throw bad();
  const { nameEn, nameAr, ...input } = values;
  const profile = organizationProfile({ ...input, name: nameEn }, { type });
  if (type === "pharmacy" && profile.hours && isOpen(profile.hours) === null) throw httpError(400, "Use 24/7 or a daily range for pharmacy hours");
  return { ...profile, nameEn, nameAr };
}

export async function makeActivationVerifier(password) {
  if (password === undefined) return null;
  if (!validReplacementPassword(password)) throw httpError(400, "Choose a temporary password of 12 to 100 characters");
  const salt = randomBytes(16).toString("hex");
  const hash = await derive(password, salt, 32);
  return { salt, hash: hash.toString("hex"), attempts: 0 };
}
export async function activationMatches(password, verifier) {
  if (!validReplacementPassword(password)) return false;
  const hash = await derive(password, verifier.salt, 32);
  const expected = Buffer.from(verifier.hash, "hex");
  return expected.length === hash.length && timingSafeEqual(expected, hash);
}
