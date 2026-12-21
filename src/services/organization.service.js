import { createHash, randomUUID } from "node:crypto";
import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";
import { parseLimit } from "../utils/query.js";
import { ORDER_STATUS } from "../constants/pharmacy-order.js";
import { revokeUserSessions } from "./session.service.js";
import { isOpen } from "./pharmacy.service.js";
import {
  ORGANIZATION_TYPES, ORGANIZATION_STATUSES, effectiveOrganizationStatus, eligibleOrganizationRole,
  legacyInstitutionType, organizationDocument, organizationType,
} from "./organization-policy.service.js";
import {
  ORGANIZATION_FLAGS, ORGANIZATION_LIMITS, onlyFields, organizationProfile, organizationPermissions,
} from "../schemas/organization.schema.js";

const eq = (field, value) => ({ field, op: "==", value });
const revision = (row) => Number.isSafeInteger(row?.adminRevision) ? row.adminRevision + 1 : 1;
const PAGE = 100;
const organizationNotFound = () => httpError(404, "Organization not found");
const notCurrent = () => httpError(409, "Organization has changed; reload before continuing");
const transitions = {
  pending: ["active", "removed_soft"], active: ["suspended"],
  suspended: ["active", "removed_soft"], removed_soft: [],
};

function assertOrganization(row, type) {
  const [collection] = organizationDocument(type, "shape");
  if (organizationType(row, collection) !== type || effectiveOrganizationStatus(row, type) === null) throw organizationNotFound();
  return row;
}

export function organizationView(row, type) {
  const profile = {
    name: row.name || "", ...(row.nameEn && { nameEn: row.nameEn }), ...(row.nameAr && { nameAr: row.nameAr }), city: row.city || "", address: row.address || "", licenseNumber: row.licenseNumber || "",
    email: row.contactEmail ?? "", phone: type === "pharmacy" ? (row.phone ?? row.contactPhone ?? "") : (row.contactPhone ?? row.phone ?? ""),
    ...(type === "pharmacy" ? { hours: row.hours ?? row.openingHours ?? "", location: row.location ?? null } : {}),
  };
  return {
    id: row.id, affiliationId: type === "pharmacy" ? row.institutionId || row.id : row.id, type, profile,
    status: effectiveOrganizationStatus(row, type), createdAt: row.createdAt ?? null, updatedAt: row.updatedAt ?? null,
    permissionFlags: Object.fromEntries((type === "hospital" ? ORGANIZATION_FLAGS : ["manageStaff"])
      .map(key => [key, row.permissionFlags?.[key] === true])),
    limits: Object.fromEntries((type === "hospital" ? ORGANIZATION_LIMITS : ["maxStaff"])
      .map(key => [key, row.limits?.[key] ?? null])),
    effectsPending: row.lifecycleEffectsPending === true, ...(row.firstContactPending === true && { awaitingFirstContact: true }),
  };
}

export async function* organizationPages(store, collection, where = [], startAfter) {
  do {
    const page = await store.query(collection, { where, orderBy: [{ field: "__id__", direction: "asc" }], limit: PAGE, startAfter });
    yield* page.items;
    if (page.nextCursor && page.nextCursor === startAfter) throw httpError(503, "Organization records are temporarily unavailable");
    startAfter = page.nextCursor;
  } while (startAfter);
}

function statusField(value) {
  if (!ORGANIZATION_STATUSES.includes(value)) throw httpError(400, "Invalid organization status");
  return value;
}

const organizationSearchText = (value) => String(value ?? "").normalize("NFKD").toLowerCase()
  .replace(/\p{M}/gu, "").replace(/[أإآٱ]/gu, "ا").replace(/ى/gu, "ي").replace(/ـ/gu, "")
  .replace(/\s+/gu, " ").trim();

export async function searchOrganizations(options = {}) {
  const { q, ...filters } = onlyFields(options, ["type", "status", "limit", "startAfter", "q"]);
  if (typeof q !== "string" || !q.trim() || q.length > 120 || /[\p{Cc}\p{Cf}]/u.test(q)) {
    throw httpError(400, "Enter a valid organization search term");
  }
  const terms = organizationSearchText(q).split(" ").filter(Boolean);
  if (!terms.length) throw httpError(400, "Enter a valid organization search term");
  return listOrganizations(filters, terms);
}

export async function listOrganizations(options = {}, searchTerms = []) {
  const { type, status, limit, startAfter } = onlyFields(options, ["type", "status", "limit", "startAfter"]);
  if (type !== undefined && !ORGANIZATION_TYPES.includes(type)) throw httpError(400, "Invalid organization type");
  if (status !== undefined) statusField(status);
  if (startAfter !== undefined && typeof startAfter !== "string") throw httpError(400, "Invalid organization cursor");
  const take = parseLimit(limit);
  const kinds = type ? [type] : ORGANIZATION_TYPES;
  const [cursorType, cursorId] = startAfter ? [startAfter.split("~", 1)[0], startAfter.slice(startAfter.indexOf("~") + 1)] : [];
  if (startAfter && (!startAfter.includes("~") || !kinds.includes(cursorType) || !cursorId)) throw httpError(400, "Invalid organization cursor");
  const store = getStore();
  if (cursorId) {
    assertOrganization(await store.get(...organizationDocument(cursorType, cursorId)), cursorType);
  }
  const organizations = [];
  for (const kind of kinds.slice(cursorType ? kinds.indexOf(cursorType) : 0)) {
    const [collection] = organizationDocument(kind, "list");
    const where = kind === "pharmacy" ? [] : [eq("type", legacyInstitutionType(kind))];
    for await (const row of organizationPages(store, collection, where, kind === cursorType ? cursorId : undefined)) {
      if (organizationType(row, collection) !== kind) continue;
      const actual = effectiveOrganizationStatus(row, kind);
      if (!actual || (status && actual !== status)) continue;
      if (searchTerms.length) {
        const searchable = [row.name, row.nameEn, row.nameAr, row.city, row.address].map(organizationSearchText);
        if (!searchTerms.every(term => searchable.some(field => field.includes(term)))) continue;
      }
      if (organizations.length === take) {
        const last = organizations.at(-1);
        return { organizations, nextCursor: last.type + "~" + last.id };
      }
      organizations.push(organizationView(row, kind));
    }
  }
  return { organizations, nextCursor: null };
}

export async function getOrganization(type, id) {
  return assertOrganization(await getStore().get(...organizationDocument(type, id)), type);
}

function profilePatch(data, type) {
  const { email, phone, ...rest } = data;
  if (type === "pharmacy" && rest.hours && isOpen(rest.hours) === null) throw httpError(400, "Use 24/7 or a daily range for hours");
  return { ...rest, ...(email !== undefined ? { contactEmail: email } : {}),
    ...(phone !== undefined ? { [type === "pharmacy" ? "phone" : "contactPhone"]: phone } : {}) };
}

function lifecycleFields(type, status) {
  const active = status === "active";
  return { organizationType: type, organizationStatus: status, active,
    ...(type === "pharmacy" ? { status: active ? "approved" : status === "removed_soft" ? "inactive" : status }
      : { verified: active, type: legacyInstitutionType(type) }),
  };
}

export async function createOrganization(input) {
  const { type, profile, firstAdminUserId } = onlyFields(input, ["type", "profile", "firstAdminUserId"]);
  const role = eligibleOrganizationRole(type);
  const id = randomUUID();
  const ref = organizationDocument(type, id);
  const details = profilePatch(organizationProfile(profile, { type }), type);
  if (typeof firstAdminUserId !== "string" || !/^[^/\s]{1,160}$/.test(firstAdminUserId)) {
    throw httpError(400, "Choose an eligible existing first organization admin");
  }
  const [organization] = await getStore().patchTogether([ref, ["users", firstAdminUserId]], (existing, account) => {
    if (existing) throw httpError(409, "Organization already exists");
    if (!account || account.role !== role || account.status !== "active" || account.institutionId || account.organizationAdmin === true) {
      throw httpError(409, "First admin must be an active, eligible, unaffiliated account");
    }
    const now = new Date();
    return [
      { ...details, ...lifecycleFields(type, "pending"), ...(type === "pharmacy" ? { institutionId: id } : {}),
        adminRevision: 1, permissionFlags: {}, limits: {}, createdAt: now, updatedAt: now },
      { institutionId: id, organizationAdmin: true, affiliationChangedAt: now, updatedAt: now },
    ];
  });
  const revoked = await revokeUserSessions(firstAdminUserId, "organization_affiliation_changed").catch(() => null);
  return { organization, revoked };
}

async function updateOrganization(type, id, compute) {
  const [updated] = await getStore().patchTogether([organizationDocument(type, id)], (value) => {
    const row = assertOrganization(value, type);
    if (effectiveOrganizationStatus(row, type) === "removed_soft") throw httpError(409, "Removed organizations are read-only");
    return [{ ...compute(row), updatedAt: new Date(), adminRevision: revision(row) }];
  });
  return updated;
}

export function editOrganization(type, id, input) {
  return updateOrganization(type, id, row => {
    const patch = profilePatch(organizationProfile(input, { type, patch: true }), type);
    if (type === "pharmacy" && patch.phone !== undefined && Object.hasOwn(row, "contactPhone")) patch.contactPhone = patch.phone;
    if (patch.nameEn) patch.name = patch.nameEn;
    else if (patch.name && row.nameEn) patch.nameEn = patch.name;
    return patch;
  });
}

export function editOrganizationPermissions(type, id, input) {
  const { flags, limits } = organizationPermissions(input, type);
  return updateOrganization(type, id, (row) => ({
    permissionFlags: { ...row.permissionFlags, ...flags }, limits: { ...row.limits, ...limits },
  }));
}

const openOrder = (row) => row?.status === "confirmed" && Boolean(row.orderStatus)
  && ![ORDER_STATUS.CANCELLED, ORDER_STATUS.COMPLETED].includes(row.orderStatus);

async function beforeRemoval(store, type, row) {
  if (type === "pharmacy") {
    for await (const order of organizationPages(store, "prescriptions", [eq("pharmacyId", row.id)])) {
      if (openOrder(order)) throw httpError(409, "Resolve active pharmacy orders before removal");
    }
  } else if (type === "hospital") {
    for (const [collection, field] of [["hospitalEnrollments", "patientAgreed"], ["hospitalCareRelationships", "hospitalAttributed"]]) {
      for await (const entry of organizationPages(store, collection, [eq("hospitalId", row.id)])) {
        if (entry.state === "active" && entry[field] === true) throw httpError(409, "Transfer or close active hospital relationships before removal");
      }
    }
  } else {
    for (const collection of ["recordDrafts", "records"]) {
      for await (const draft of organizationPages(store, collection, [eq("institutionId", row.id)])) {
        if (draft.status === "needs_review" && !["archived", "deleted"].includes(draft.lifecycle)) {
          throw httpError(409, "Resolve open laboratory work before removal");
        }
      }
    }
  }
}

async function notifySuspendedPharmacy(store, ref, row) {
  const readyForAction = new Map();
  for await (const order of organizationPages(store, "prescriptions", [eq("pharmacyId", row.id)])) {
    if (!openOrder(order) || typeof order.patientId !== "string" || !order.patientId) continue;
    const prior = readyForAction.get(order.patientId) || false;
    const switchable = order.orderStatus !== ORDER_STATUS.HANDED_OVER;
    readyForAction.set(order.patientId, prior || switchable);
  }
  let count = 0;
  for (const [patientId, canSwitch] of readyForAction) {
    const id = createHash("sha256").update(JSON.stringify(["pharmacy-suspension", row.lifecycleRevision, patientId])).digest("hex");
    let created = false;
    await store.patchTogether([ref, ["notifications", id]], (organization, notice) => {
      created = !notice && organization?.lifecycleRevision === row.lifecycleRevision;
      return [null, created ? {
        userId: patientId, title: "Pharmacy unavailable", type: "system", read: false,
        body: canSwitch ? "Open your prescriptions to choose an available pharmacy if the order has not been handed over."
          : "Open your prescriptions for your order status and contact support if you need help.",
        createdAt: new Date(),
      } : null];
    });
    if (created) count += 1;
  }
  return count;
}

async function completeEffects(type, row) {
  if (!row.lifecycleEffectsPending) return { row, sessionsRevoked: 0, notifications: 0 };
  const store = getStore();
  const ref = organizationDocument(type, row.id);
  const scopedId = type === "pharmacy" ? row.institutionId || row.id : row.id;
  let sessionsRevoked = 0;
  let notifications = 0;
  try {
    const users = new Set();
    for await (const current of organizationPages(store, "users", [eq("institutionId", scopedId)])) {
      if (current.role === eligibleOrganizationRole(type) || (type === "hospital" && current.role === "doctor")) users.add(current.id);
    }
    if (type === "hospital") {
      for await (const doctor of organizationPages(store, "doctors", [eq("institutionId", scopedId)])) users.add(doctor.id);
    }
    for (const uid of users) sessionsRevoked += await revokeUserSessions(uid, "organization_access_changed");
    if (type === "pharmacy" && row.organizationStatus === "suspended") notifications = await notifySuspendedPharmacy(store, ref, row);
    const [updated] = await store.patchTogether([ref], (latest) => [
      latest?.lifecycleRevision === row.lifecycleRevision ? { lifecycleEffectsPending: false } : null,
    ]);
    return { row: updated, sessionsRevoked, notifications };
  } catch {
    // Organization authorization and the session cutoff were already written.
    // A repeated current-state request can retry idempotent side effects.
    return { row, sessionsRevoked, notifications };
  }
}

export async function setOrganizationStatus(type, id, input) {
  const { status, expectedStatus } = onlyFields(input, ["status", "expectedStatus"]);
  statusField(status);
  statusField(expectedStatus);
  const observed = await getOrganization(type, id);
  const prior = effectiveOrganizationStatus(observed, type);
  if (prior !== expectedStatus) throw notCurrent();
  if (prior === status) return completeEffects(type, observed);
  if (observed.lifecycleEffectsPending) throw httpError(409, "Complete the previous lifecycle action first");
  if (!transitions[prior].includes(status)) throw httpError(409, "This organization lifecycle change is not allowed");
  const store = getStore();
  if (status === "removed_soft") await beforeRemoval(store, type, observed);
  const ref = organizationDocument(type, id);
  const lifecycleRevision = randomUUID();
  const [row] = await store.patchTogether([ref], (current) => {
    assertOrganization(current, type);
    if (effectiveOrganizationStatus(current, type) !== prior || current.lifecycleRevision !== observed.lifecycleRevision) throw notCurrent();
    if (status === "active" && current.firstContactPending === true) throw httpError(409, "The first organization contact must activate their invitation before approval");
    const now = new Date();
    const needsCutoff = status !== "active" || prior === "suspended";
    return [{ ...lifecycleFields(type, status), lifecycleRevision, lifecycleEffectsPending: status !== "active",
      ...(needsCutoff ? { sessionInvalidBefore: now } : {}), updatedAt: now, adminRevision: revision(current) }];
  });
  return completeEffects(type, row);
}
