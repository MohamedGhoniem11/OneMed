import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";
import { validatePharmacyProfilePatch } from "../schemas/pharmacy.schema.js";
import { effectiveOrganizationStatus } from "./organization-policy.service.js";

const COLLECTION = "pharmacies";
const PAGE_SIZE = 100;
const whereEq = (field, value) => ({ field, op: "==", value });
const approvedFilters = [whereEq("active", true), whereEq("status", "approved")];
const text = (value) => typeof value === "string" ? value.trim() : "";

export const isApprovedPharmacy = (pharmacy) => pharmacy?.active === true && pharmacy.status === "approved"
  && effectiveOrganizationStatus(pharmacy, "pharmacy") === "active";

function validLocation(location) {
  return Number.isFinite(location?.lat) && location.lat >= -90 && location.lat <= 90
    && Number.isFinite(location.lng) && location.lng >= -180 && location.lng <= 180;
}

export function haversineKm(a, b) {
  if (!validLocation(a) || !validLocation(b)) return null;
  const radians = Math.PI / 180;
  const dLat = (b.lat - a.lat) * radians;
  const dLng = (b.lng - a.lng) * radians;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * radians) * Math.cos(b.lat * radians) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, h))));
}

const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function parsedHours(value) {
  const hours = text(value).normalize("NFKC").replace(/[\u0660-\u0669\u06f0-\u06f9]/gu,
    (digit) => String(digit.charCodeAt(0) & 0x0f));
  if (!hours) return { kind: "empty", label: "" };
  if (/^(?:open\s*)?24\s*\/\s*7$/i.test(hours)) return { kind: "always", label: "24/7" };
  const range = hours.match(/^([01]?\d|2[0-3]):([0-5]\d)\s*[-–—]\s*([01]?\d|2[0-3]):([0-5]\d)$/u);
  if (!range) return null;
  const [, h1, m1, h2, m2] = range;
  const from = Number(h1) * 60 + Number(m1);
  const to = Number(h2) * 60 + Number(m2);
  return from === to ? null : {
    kind: "daily", from, to, label: `${h1.padStart(2, "0")}:${m1} - ${h2.padStart(2, "0")}:${m2}`,
  };
}

function cleanHours(value) {
  const schedule = typeof value === "string" && value.length <= 100 ? parsedHours(value) : null;
  if (!schedule) throw httpError(400, "Use 24/7 or a daily range such as 08:00 - 22:00 for hours");
  return schedule.label;
}

export function isOpen(hours, now = new Date()) {
  const schedule = parsedHours(hours);
  if (schedule?.kind === "always") return true;
  if (schedule?.kind !== "daily" || !(now instanceof Date) || !Number.isFinite(now.getTime())) return null;
  const [h, m] = clock.format(now).split(":").map(Number);
  if (!Number.isInteger(h) || !Number.isInteger(m)) return null;
  const time = h * 60 + m;
  const { from, to } = schedule;
  return from < to ? time >= from && time < to : time >= from || time < to;
}

function selectedHours(row) {
  // An explicitly cleared canonical field must not expose stale historical hours.
  const hours = typeof row.hours === "string" ? row.hours : row.openingHours;
  return parsedHours(hours)?.label ?? text(hours);
}

function directoryView(row, now) {
  const hours = selectedHours(row);
  return { id: row.id, name: text(row.name), address: text(row.address), city: text(row.city), hours, open: isOpen(hours, now) };
}

export function pharmacyProfileView(row) {
  return {
    ...directoryView(row, new Date()),
    phone: text(row.phone ?? row.contactPhone),
    location: validLocation(row.location) ? { lat: row.location.lat, lng: row.location.lng } : null,
  };
}

const cityKey = (value) => text(value).normalize("NFKC").toLowerCase();
const compareName = new Intl.Collator(["ar", "en"], { sensitivity: "base", numeric: true });
const compareId = (a, b) => a === b ? 0 : (a < b ? -1 : 1);

export async function listPharmacies({ city, origin, now = new Date() } = {}) {
  const desiredCity = cityKey(city);
  const ranked = [];
  const store = getStore();
  let cursor = null;
  do {
    const page = await store.query(COLLECTION, {
      where: approvedFilters, orderBy: [{ field: "__id__", direction: "asc" }], limit: PAGE_SIZE, startAfter: cursor,
    });
    for (const row of page.items) {
      if (!isApprovedPharmacy(row) || (desiredCity && desiredCity !== cityKey(row.city))) continue;
      ranked.push({ view: directoryView(row, now), distance: origin ? haversineKm(origin, row.location) : null });
    }
    if (page.nextCursor && page.nextCursor === cursor) throw httpError(503, "Pharmacy directory temporarily unavailable");
    cursor = page.nextCursor;
  } while (cursor);
  return ranked.sort((a, b) => {
    if (a.distance !== b.distance) {
      if (a.distance === null) return 1;
      if (b.distance === null) return -1;
      return a.distance - b.distance;
    }
    return compareName.compare(a.view.name, b.view.name) || compareId(a.view.id, b.view.id);
  }).map(({ view, distance }) => (distance === null ? view : { ...view, distanceKm: Math.round(distance * 10) / 10 }));
}

export async function getById(id) {
  return getStore().get(COLLECTION, id);
}

export async function getForUser(user) {
  if (user?.role !== "pharmacy") return null;
  const explicit = user.institutionId;
  const affiliation = user.affiliation?.institutionId;
  if (explicit && affiliation && explicit !== affiliation) return null;
  const institutionId = explicit || affiliation;
  if (typeof institutionId !== "string" || !institutionId) return null;

  const { items } = await getStore().query(COLLECTION, {
    where: [whereEq("institutionId", institutionId), ...approvedFilters],
    limit: 2,
  });
  return items.length === 1 && isApprovedPharmacy(items[0]) ? items[0] : null;
}

export async function updateProfile(user, body) {
  const pharmacy = await getForUser(user);
  if (!pharmacy || typeof user.uid !== "string") throw httpError(403, "Pharmacy profile is unavailable");
  const { name, ...patch } = validatePharmacyProfilePatch(body, pharmacy.id, cleanHours);
  const [updated] = await getStore().patchTogether([
    [COLLECTION, pharmacy.id], ["users", user.uid],
  ], (row, account) => {
    if (!isApprovedPharmacy(row) || row.institutionId !== pharmacy.institutionId
        || account?.role !== "pharmacy" || account.status !== "active" || account.institutionId !== row.institutionId) {
      throw httpError(403, "Pharmacy profile is unavailable");
    }
    if (name !== undefined && name !== text(row.name)) {
      throw httpError(409, "Renaming an approved pharmacy requires verification review");
    }
    return [Object.keys(patch).length ? {
      ...patch, ...(patch.phone !== undefined && Object.hasOwn(row, "contactPhone") ? { contactPhone: patch.phone } : {}), updatedAt: new Date(),
    } : null, null];
  });
  return pharmacyProfileView(updated);
}
