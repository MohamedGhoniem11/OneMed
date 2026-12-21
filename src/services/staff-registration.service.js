import crypto from "node:crypto";
import { getStore } from "../store/index.js";
import { validate } from "../utils/schema.js";
import { httpError } from "../utils/http-error.js";
import { bilingualNameSchema } from "../schemas/user.schema.js";
import { appendAudit } from "./audit.service.js";
import { facilityApplication, roleFacility, staffTitle } from "./staff-onboarding.service.js";
import { issueStaffInvite } from "./admin-accounts.service.js";
import { effectiveOrganizationStatus, organizationType } from "./organization-policy.service.js";

export const STAFF_APPLICATION_ROLES = Object.freeze(["hospital_admin", "lab_staff", "pharmacy"]);
const types = new Map([["hospital_admin", "hospital"], ["lab_staff", "lab"], ["pharmacy", "pharmacy"]]);
const REQUESTS = "staffRegistrationRequests";
const RECEIPTS = "staffRegistrationReceipts";
const VALID_STATES = ["pending", "approved", "declined"];
const validId = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{1,160}$/.test(value);
const unavailable = () => httpError(410, "This application receipt is unavailable");
const isCurrent = (row) => row && new Date(row.expiresAt).getTime() > Date.now();
const isPending = (row) => isCurrent(row) && row.status === "pending";
const digest = (value) => crypto.createHash("sha256").update(value).digest("hex");
const orgCollection = (role) => role === "pharmacy" ? "pharmacies" : "institutions";
const validRole = (role) => types.has(role);
const activeMatch = (org, role, collection) => {
  const type = organizationType(org, collection);
  return type === types.get(role) && effectiveOrganizationStatus(org, type) === "active";
};
const missingOrg = () => httpError(400, "Choose an active organization for this role");
const requireAdmin = (actor) => {
  if (actor?.role !== "admin" || (actor.status != null && actor.status !== "active")) {
    throw httpError(403, "System administrator required");
  }
};

export function onlyFields(input, allowed) {
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some(key => !allowed.includes(key))) {
    throw httpError(400, "Unexpected staff registration field");
  }
  return input;
}

export async function listStaffApplicationOrganizations(input, adminId) {
  const showPending = adminId !== undefined;
  if (showPending) requireAdmin(await getStore().get("users", adminId));
  const { role, cursor } = onlyFields(input, ["role", "cursor"]);
  if (!validRole(role) || (cursor !== undefined && !validId(cursor))) throw missingOrg();
  const store = getStore();
  const collection = orgCollection(role);
  const where = collection === "pharmacies" ? [] : [
    { field: "type", op: "==", value: role === "lab_staff" ? "laboratory" : "hospital" },
  ];
  const { items, nextCursor } = await store.query(collection, { where, limit: 50, startAfter: cursor });
  return {
    items: items.filter(row => (activeMatch(row, role, collection) || (showPending && organizationType(row, collection) === types.get(role) && effectiveOrganizationStatus(row, types.get(role)) === "pending")) && validId(row.id) && typeof row.name === "string")
      .map(row => ({ id: row.id, name: row.name,
        ...(showPending && effectiveOrganizationStatus(row, types.get(role)) === "pending" && { pending:true }),
        ...(typeof row.nameEn === "string" && { nameEn: row.nameEn }), ...(typeof row.nameAr === "string" && { nameAr: row.nameAr }),
        ...(typeof row.city === "string" && { city: row.city }) })),
    nextCursor,
  };
}

export async function submitStaffApplication(input) {
  const { role, organizationId, facility, workTitle, email, ...names } = onlyFields(input, ["role", "organizationId", "facility", "workTitle", "email", "nameEn", "nameAr"]);
  if (!validRole(role) || (facility === undefined ? !validId(organizationId) : organizationId !== undefined)) throw missingOrg();
  const proposal = facility === undefined ? null : facilityApplication(role, facility);
  const staffWorkTitle = staffTitle(workTitle);
  if (typeof email !== "string" || email.length > 254 || !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email.trim()) ||
      /[\p{C}]/u.test(email)) throw httpError(400, "Email is invalid");
  const bilingual = validate(bilingualNameSchema, names);
  const normalized = email.trim().toLowerCase();
  const ref = proposal ? null : [orgCollection(role), organizationId];
  const id = crypto.randomUUID();
  const receipt = crypto.randomBytes(32).toString("base64url");
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.valueOf() + 30 * 24 * 3_600_000);
  // Do not disclose whether the supplied email already belongs to an account.
  // Review and verified manual delivery are required; a receipt only reads status.
  await getStore().patchTogether([[REQUESTS, id], [RECEIPTS, digest(receipt)], ...(ref ? [ref] : [])], (prior, priorReceipt, org) => {
    if (ref && !activeMatch(org, role, ref[0])) throw missingOrg();
    if (prior || priorReceipt) throw httpError(409, "Try a fresh request");
    return [{
      ...bilingual, workTitle: staffWorkTitle, facility: proposal, organizationId: organizationId ?? null,
      organizationName: proposal ? proposal.name : org.name || organizationId,
      role, email: normalized, status: "pending", reason: null, createdAt, expiresAt,
    }, { requestId: id, expiresAt }, ...(ref ? [null] : [])];
  });
  return { receipt, expiresAt: expiresAt.toISOString() };
}

export async function staffApplicationStatus(input) {
  const { receipt } = onlyFields(input, ["receipt"]);
  if (typeof receipt !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(receipt)) throw unavailable();
  const store = getStore();
  const pointer = await store.get(RECEIPTS, digest(receipt));
  if (!isCurrent(pointer)) throw unavailable();
  const row = await store.get(REQUESTS, pointer.requestId);
  if (!isCurrent(row) || !VALID_STATES.includes(row.status)) throw unavailable();
  return { status: row.status, reason: row.status === "declined" ? row.reason : null };
}

const summary = ({ id, role, organizationId, organizationName, facility, workTitle, nameEn, nameAr, email, createdAt, status, reason }) =>
  ({ id, role, organizationId, organizationName: organizationName || organizationId, facility: facility || null,
    workTitle: workTitle || null, nameEn, nameAr, email, createdAt, status, reason });

export async function listStaffApplications(actorId, input) {
  const { status = "pending", cursor } = onlyFields(input, ["status", "cursor"]);
  if (!VALID_STATES.includes(status) || (cursor !== undefined && !validId(cursor))) {
    throw httpError(400, "Choose a valid staff registration filter");
  }
  const store = getStore();
  requireAdmin(await store.get("users", actorId));
  const { items, nextCursor } = await store.query(REQUESTS, {
    where: [{ field: "status", op: "==", value: status }], limit: 25, startAfter: cursor,
  });
  return { items: items.filter(isCurrent).map(summary), nextCursor };
}

// Separate admin-only entry point. A public proposal never creates a tenant.
export async function inviteFirstFacilityContact(actor, input) {
  const { role, facility, nameEn, nameAr, email, workTitle, temporaryPassword } = onlyFields(input,
    ["role", "facility", "nameEn", "nameAr", "email", "workTitle", "temporaryPassword"]);
  requireAdmin(await getStore().get("users", actor.uid));
  const proposal = facilityApplication(role, facility);
  return issueStaffInvite({ actor, organizationId: crypto.randomUUID(), role, nameEn, nameAr, email, workTitle, temporaryPassword },
    { bootstrap: { type: roleFacility[role], profile: proposal, requestId: null } });
}

export async function approveStaffApplication(actor, id, input = {}) {
  const { organizationId: verifiedId, createFacility, temporaryPassword } = onlyFields(input, ["organizationId", "createFacility", "temporaryPassword"]);
  if (!validId(id)) throw unavailable();
  const store = getStore();
  requireAdmin(await store.get("users", actor.uid));
  const row = await store.get(REQUESTS, id);
  if (!isCurrent(row)) throw unavailable();
  if (!isPending(row)) throw httpError(409, "This application has already been reviewed");
  const existing = Boolean(row.organizationId);
  if (existing ? verifiedId !== undefined || createFacility !== undefined :
    !(createFacility === true && verifiedId === undefined || createFacility === undefined && validId(verifiedId))) {
    throw httpError(400, "Verify and choose the matching workplace or create a pending facility");
  }
  const proposal = createFacility ? facilityApplication(row.role, Object.fromEntries(
    Object.entries(row.facility || {}).filter(([key]) => key !== "name"))) : null;
  const orgId = row.organizationId || verifiedId || crypto.randomUUID();
  return issueStaffInvite({
    actor, organizationId: orgId, role: row.role, nameEn: row.nameEn, nameAr: row.nameAr, email: row.email,
    workTitle: row.workTitle || undefined, temporaryPassword,
  }, { ...(proposal && { bootstrap: { type: roleFacility[row.role], profile: proposal, requestId: id } }),
    ref: [REQUESTS, id],
    decision(current, issuer) {
      requireAdmin(issuer);
      if (!isCurrent(current)) throw unavailable();
      if (!isPending(current) || ["email", "role", "organizationId", "nameEn", "nameAr"].some(key => current[key] !== row[key])) {
        throw httpError(409, "This application has already been reviewed or changed");
      }
      // Decision and invitation are written together by the invitation service.
      return { status: "approved", organizationId: orgId, reviewedAt: new Date(), reviewedBy: actor.uid };
    },
  });
}

export async function declineStaffApplication(actorId, id, input) {
  if (!validId(id)) throw unavailable();
  const { reason } = onlyFields(input, ["reason"]);
  if (reason !== undefined && (typeof reason !== "string" || reason.trim().length > 500 || /[\p{C}]/u.test(reason))) {
    throw httpError(400, "Decline reason must be plain text of at most 500 characters");
  }
  const note = reason?.trim() || null;
  await getStore().patchTogether([["users", actorId], [REQUESTS, id]], (actor, row) => {
    requireAdmin(actor);
    if (!isCurrent(row)) throw unavailable();
    if (!isPending(row)) throw httpError(409, "This application has already been reviewed");
    return [null, { status: "declined", reason: note, reviewedAt: new Date(), reviewedBy: actorId }];
  });
  await appendAudit({ actorId, actorRole: "admin", action: "staff_registration_declined", resourceType: "auth", resourceId: id })
    .catch(() => console.error("[audit] staff registration decision failed"));
  return { status: "declined", reason: note };
}
