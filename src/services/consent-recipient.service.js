import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";
import { effectiveOrganizationStatus, organizationType } from "./organization-policy.service.js";

const eq = (field, value) => ({ field, op: "==", value });
const text = (value, size = 120) => typeof value === "string" ? value.trim().slice(0, size) : "";
const normalize = value => text(value).normalize("NFKC").toLowerCase().replace(/\s+/gu, " ");
const unavailable = () => httpError(404, "Consent recipient is not available");
export const safeConsentId = id => typeof id === "string" && /^[\p{L}\p{N}_.:@+-]{1,160}$/u.test(id)
  && id !== "." && id !== "..";

// Only names, public specialty/location and permitted actions leave this directory.
function doctorRecipient(user, doctor, institution) {
  if (!safeConsentId(user?.id) || user.role !== "doctor" || user.status !== "active" || doctor?.verified !== true
      || doctor.active === false || doctor.disabled === true || !text(user.name)) return null;
  if (doctor.institutionId && user.institutionId && doctor.institutionId !== user.institutionId) return null;
  const id = doctor.institutionId || user.institutionId;
  if (id && (id !== institution?.id || !["hospital", "clinic"].includes(organizationType(institution))
      || effectiveOrganizationStatus(institution, organizationType(institution)) !== "active")) return null;
  return { granteeType: "doctor", granteeId: user.id, kind: "doctor", name: text(user.name),
    detail: [text(doctor.specialty, 80), text(institution?.name), text(doctor.city, 60)].filter(Boolean).join(" · "),
    scopes: ["records", "prescriptions"] };
}

function institutionRecipient(row) {
  const type = organizationType(row);
  if (!safeConsentId(row?.id) || !["hospital", "lab"].includes(type) || effectiveOrganizationStatus(row, type) !== "active"
      || row.active !== true || row.verified !== true || !text(row.name)) return null;
  return { granteeType: "institution", granteeId: row.id, kind: type === "lab" ? "laboratory" : "hospital",
    name: text(row.name), detail: text(row.city, 60), scopes: ["records"] };
}

// The selected name, clinical role, affiliation and allowed scopes are resolved
// again from server-owned records inside the transaction, not from search results.
export async function recipientGuard(type, id) {
  if (!safeConsentId(id)) throw httpError(400, "Invalid consent recipient");
  if (type === "institution") return {
    refs: [["institutions", id]], project: ([row]) => institutionRecipient(row),
  };
  if (type !== "doctor") throw httpError(400, "Invalid consent recipient type");
  const store = getStore();
  const [user, doctor] = await Promise.all([store.get("users", id), store.get("doctors", id)]);
  const affiliation = doctor?.institutionId || user?.institutionId || null;
  if (affiliation && !safeConsentId(affiliation)) throw unavailable();
  return {
    refs: [["users", id], ["doctors", id], ...(affiliation ? [["institutions", affiliation]] : [])],
    project: ([account, profile, organization]) =>
      (profile?.institutionId || account?.institutionId || null) === affiliation
        ? doctorRecipient(account, profile, organization) : null,
  };
}

async function doctorsForPage(store, accounts) {
  if (!accounts.length) return [];
  const profiles = await store.getMany("doctors", accounts.map(row => row.id));
  const ids = [...new Set(accounts.map((row, i) => profiles[i]?.institutionId || row.institutionId).filter(safeConsentId))];
  const organizations = new Map((await store.getMany("institutions", ids)).filter(Boolean).map(row => [row.id, row]));
  return accounts.map((account, i) => doctorRecipient(account, profiles[i],
    organizations.get(profiles[i]?.institutionId || account.institutionId))).filter(Boolean);
}

export async function searchRecipients({ granteeType, query }) {
  const store = getStore();
  const doctor = granteeType === "doctor";
  const needle = normalize(query);
  const recipients = [];
  let cursor;
  do {
    // Search only the professional directory, never the patient accounts or charts.
    const page = await store.query(doctor ? "users" : "institutions", {
      where: doctor ? [eq("role", "doctor"), eq("status", "active")] : [eq("active", true), eq("verified", true)],
      limit: 80, startAfter: cursor,
    });
    const matches = page.items.filter(row => normalize(row.name).includes(needle));
    const eligible = doctor ? await doctorsForPage(store, matches) : matches.map(institutionRecipient).filter(Boolean);
    recipients.push(...eligible.slice(0, 20 - recipients.length));
    if (page.nextCursor && page.nextCursor === cursor) throw httpError(503, "Directory is temporarily unavailable");
    cursor = page.nextCursor;
  } while (cursor && recipients.length < 20);
  return recipients.sort((a, b) => a.name.localeCompare(b.name) || a.granteeId.localeCompare(b.granteeId));
}

// Historical entries may predate display-name snapshots. Resolve only public,
// still-eligible recipients, never the name of an arbitrary supplied user ID.
// In particular, do not assign a new hospital policy to historical entries.
export async function addHistoricalNames(rows) {
  const store = getStore();
  const names = new Map();
  for (const type of ["doctor", "institution"]) {
    const ids = [...new Set(rows.filter(row => row.granteeType === type && !row.granteeName)
      .map(row => row.granteeId).filter(safeConsentId))];
    for (let i = 0; i < ids.length; i += 80) {
      const found = (await store.getMany(type === "doctor" ? "users" : "institutions", ids.slice(i, i + 80))).filter(Boolean);
      const eligible = type === "doctor" ? await doctorsForPage(store, found.filter(row => row.role === "doctor"))
        : found.map(institutionRecipient).filter(Boolean);
      for (const row of eligible) names.set(type + ":" + row.granteeId, row.name);
    }
  }
  return rows.map(row => {
    const name = names.get(row.granteeType + ":" + row.granteeId);
    return !row.granteeName && name ? { ...row, granteeName: name } : row;
  });
}

export function requireConsentRecipient(guard, documents, scope) {
  const recipient = guard.project(documents);
  if (!recipient) throw unavailable();
  // Older clinician QR/renewal scopes retain their original semantics. A hospital
  // or lab can never receive prescription, emergency or demographic access.
  if (recipient.kind !== "doctor" && scope.some(value => !recipient.scopes.includes(value))) {
    throw httpError(400, "Only records consent is available for this institution");
  }
  return recipient;
}
