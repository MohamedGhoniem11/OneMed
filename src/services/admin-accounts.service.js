import crypto from "node:crypto";
import { validReplacementPassword } from "../../shared/password-policy.js";
import { PASSWORD_CHANGE_RECOVERY_REQUIRED } from "../constants/auth.js";
import { getIdp } from "../auth/index.js";
import { getStore } from "../store/index.js";
import { appendAudit } from "./audit.service.js";
import { effectiveOrganizationStatus, loadOrganization, organizationType } from "./organization-policy.service.js";
import { revokeUserSessions } from "./session.service.js";
import { httpError } from "../utils/http-error.js";
import { validate } from "../utils/schema.js";
import { bilingualNameSchema } from "../schemas/user.schema.js";
import { activationMatches, makeActivationVerifier, staffTitle } from "./staff-onboarding.service.js";

const INVITES = "accountInvites";
const RESETS = "accountPasswordResets";
const HOURS = 3_600_000;
const inviteCollection = (role) => role === "pharmacy" ? "pharmacies" : "institutions";
const roles = new Set(["doctor", "hospital_admin", "lab_staff", "pharmacy"]);
const validId = (value) => typeof value === "string" && /^[a-zA-Z0-9_-]{1,160}$/.test(value);
const digestFor = (value) => crypto.createHash("sha256").update(value).digest("hex");
const instant = (value) => new Date(value ?? "").getTime();
const unchanged = (status) => status === "active" || status == null;
const inviteClosed = () => httpError(410, "This link is unavailable. Ask your administrator for a new one.");
const newLink = (hours) => ({
  token: crypto.randomBytes(32).toString("base64url"),
  expiresAt: new Date(Date.now() + hours * HOURS),
});

export const accountSummary = (row) => row ? ({
  id: row.id, name: row.name ?? "", email: row.email ?? "", role: row.role,
  ...(row.workTitle && { workTitle: row.workTitle }),
  status: row.status ?? "active", institutionId: row.institutionId ?? null,
  organizationAdmin: row.organizationAdmin === true,
  createdAt: row.createdAt ?? null, lastLoginAt: row.lastLoginAt ?? null,
}) : null;

const hasControl = (value) => Array.from(value).some(char => {
  const code = char.codePointAt(0);
  return code < 32 || code === 127;
});

function textField(value, label, max) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max || hasControl(value)) {
    throw httpError(400, label + " is invalid");
  }
  return value.trim();
}

function emailField(value) {
  const email = textField(value, "Email", 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email)) throw httpError(400, "Email is invalid");
  return email;
}

function passwordField(value) {
  if (!validReplacementPassword(value)) {
    throw httpError(400, "Choose a password of 12 to 100 characters");
  }
  return value;
}

function tokenDigest(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(value)) throw inviteClosed();
  return digestFor(value);
}

const revisionOf = (org) => org?.adminRevision ?? 0;
const deptRef = (profile) => profile?.departmentId ? ["hospitalDepartments", profile.departmentId] : null;

function assertDepartment(department, ref, orgId) {
  if (ref && !(department?.hospitalId === orgId && department.active === true)) {
    throw httpError(409, "Select an active department in this hospital");
  }
}

function assertInvitePermission(org, issuer, role) {
  if (issuer?.role !== "hospital_admin") return;
  const flag = role === "doctor" ? "inviteDoctors" : "manageStaff";
  if (org.permissionFlags?.[flag] !== true) throw httpError(403, "This hospital does not have the required permission");
}

async function countWhere(store, collection, where, predicate, stopAt) {
  let count = 0;
  let startAfter;
  let paginated = 0;
  do {
    const { items, nextCursor } = await store.query(collection, { where, limit: 100, startAfter });
    for (const item of items) {
      if (predicate(item) && ++count >= stopAt) return count;
    }
    startAfter = nextCursor;
    if (++paginated >= 100 && startAfter) throw httpError(409, "The organization capacity check needs review");
  } while (startAfter);
  return count;
}

async function assertSeat(store, org, organizationId, role, excludedInvite) {
  const key = role === "doctor" ? "maxDoctors" : "maxStaff";
  const cap = org?.limits?.[key];
  if (!Number.isSafeInteger(cap)) return;
  const affiliationId = role === "pharmacy" ? org?.institutionId ?? organizationId : organizationId;
  const active = await countWhere(store, "users",
    [{ field: "institutionId", op: "==", value: affiliationId }],
    row => unchanged(row.status) && (role === "doctor" ? row.role === "doctor" : row.role !== "doctor"), cap);
  if (active >= cap) throw httpError(409, "The organization has reached its account limit");
  const reservations = await countWhere(store, INVITES,
    [{ field: "organizationId", op: "==", value: organizationId }],
    row => Boolean(row.pointer) && row.inviteId !== excludedInvite && (validInvite(row) || activeClaim(row)) &&
      (role === "doctor" ? row.role === "doctor" : row.role !== "doctor"), cap - active);
  if (active + reservations >= cap) throw httpError(409, "The organization has reached its account limit");
}

function institutionAccepts(row, role, { allowPending = false } = {}) {
  if (!row) return false;
  const type = organizationType(row, inviteCollection(role));
  const expected = role === "pharmacy" ? "pharmacy" : role === "lab_staff" ? "lab" : "hospital";
  if (type !== expected) return false;
  const status = effectiveOrganizationStatus(row, type);
  return status === "active" || (allowPending && status === "pending");
}

function issuerAllowed(user, role, organizationId) {
  return user && unchanged(user.status) &&
    (user.role === "admin" || (user.role === "hospital_admin" && user.institutionId === organizationId &&
      ["doctor", "hospital_admin"].includes(role)));
}

function doctorFields(input) {
  const { departmentId, specialty, licenseNumber } = input ?? {};
  if (departmentId != null && !validId(departmentId)) throw httpError(400, "Department is invalid");
  return {
    departmentId: departmentId ?? null,
    specialty: textField(specialty, "Specialty", 100),
    licenseNumber: textField(licenseNumber, "License number", 80),
  };
}

function validInvite(row) {
  return row?.state === "pending" && instant(row.expiresAt) > Date.now();
}

function activeClaim(row) {
  return row?.state === "claimed" && instant(row.claimedUntil) > Date.now();
}

export async function issueStaffInvite({ actor, organizationId, role, name, nameEn, nameAr, email, doctorProfile, workTitle, temporaryPassword }, approval = null) {
  if (!validId(organizationId) || !roles.has(role) || !actor?.uid) throw httpError(400, "Select a valid organization and role");
  const recipientEmail = emailField(email);
  const bilingual = nameEn !== undefined || nameAr !== undefined ? validate(bilingualNameSchema, { nameEn, nameAr }) : {};
  const displayName = bilingual.nameEn ?? textField(name, "Name", 100);
  const profile = role === "doctor" ? doctorFields(doctorProfile) : null;
  const store = getStore();
  const refs = [["users", actor.uid], [inviteCollection(role), organizationId]];
  const [issuer, existingOrg] = await Promise.all([
    store.get("users", actor.uid), store.get(inviteCollection(role), organizationId),
  ]);
  const bootstrap = approval?.bootstrap;
  if ((bootstrap || temporaryPassword !== undefined) && issuer?.role !== "admin") throw httpError(403, "Platform administrator required");
  if (bootstrap && existingOrg) throw httpError(409, "Facility already exists");
  const createdAt = new Date();
  const proposed = bootstrap ? {
    ...bootstrap.profile, id: organizationId, organizationType: bootstrap.type, organizationStatus: "pending",
    active: false, verified: false, permissionFlags: {}, limits: {}, createdAt, updatedAt: createdAt,
    ...(bootstrap.type === "pharmacy" ? { status: "pending", institutionId: organizationId } : { type: bootstrap.type === "lab" ? "laboratory" : "hospital" }),
    firstContactPending: true, firstContactRequestId: bootstrap.requestId,
  } : null;
  const organization = existingOrg || proposed;
  if (!issuerAllowed(issuer, role, organizationId) || !institutionAccepts(organization, role, { allowPending: (!approval || !!bootstrap) && issuer?.role === "admin" })) {
    throw httpError(403, "Invitations require a matching organization and authorized administrator");
  }
  if (await getIdp().getUserByEmail(recipientEmail)) throw httpError(409, "An account already uses that email");
  const title = staffTitle(workTitle);
  const verifier = await makeActivationVerifier(temporaryPassword);
  const { token, expiresAt } = newLink(verifier ? 24 : 72);
  const key = digestFor(token);
  const inviteId = crypto.randomUUID();
  // A new link supersedes any previous invitation for the same recipient in this tenant.
  const pointer = digestFor(organizationId + "\n" + recipientEmail);
  const currentPointer = await store.get("accountInvitePointers", pointer);
  const replacedRef = currentPointer?.inviteKey ? [INVITES, currentPointer.inviteKey] : null;
  const departmentRef = deptRef(profile);
  await assertSeat(store, organization, organizationId, role, currentPointer?.inviteId);
  const licenseLock = bootstrap && ["onboardingFacilityLicenses", digestFor(bootstrap.type + "\n" + bootstrap.profile.licenseNumber.toLowerCase())];
  if (bootstrap) {
    const matches = await store.query(inviteCollection(role), { where: [{ field: "licenseNumber", op: "==", value: bootstrap.profile.licenseNumber }], limit: 20 });
    if (matches.items.some(item => organizationType(item, inviteCollection(role)) === bootstrap.type)) throw httpError(409, "This facility license exists. Verify and match the existing facility instead.");
  }
  await store.patchTogether([
    ...refs, [INVITES, key], ["accountInvitePointers", pointer],
    ...(departmentRef ? [departmentRef] : []), ...(replacedRef ? [replacedRef] : []), ...(approval?.ref ? [approval.ref] : []), ...(licenseLock ? [licenseLock] : []),
  ], (currentIssuer, currentOrg, prior, pointerRow, ...extra) => {
    if (bootstrap && (extra.pop() || currentOrg)) throw httpError(409, "A pending facility already uses this license");
    if (revisionOf(organization) !== revisionOf(currentOrg) || pointerRow?.inviteId !== currentPointer?.inviteId) {
      throw httpError(409, "The organization changed. Reload and try again.");
    }
    const decision = approval?.ref ? approval.decision(extra.pop(), currentIssuer) : null;
    assertDepartment(extra[0], departmentRef, organizationId);
    if (!issuerAllowed(currentIssuer, role, organizationId) ||
        !institutionAccepts(currentOrg || proposed, role, { allowPending: (!approval || !!bootstrap) && currentIssuer?.role === "admin" })) {
      throw httpError(403, "Invitations require a matching organization and authorized administrator");
    }
    assertInvitePermission(currentOrg, currentIssuer, role);
    if (prior) throw httpError(409, "Create a fresh invitation");
    const replaced = extra[departmentRef ? 1 : 0];
    if (activeClaim(replaced)) throw httpError(409, "This invitation is currently being accepted");
    return [null, { ...proposed, adminRevision: revisionOf(currentOrg) + 1 }, {
      inviteId, name: displayName, ...bilingual, workTitle: title, activationVerifier: verifier, firstContact: !!bootstrap || (currentOrg?.firstContactPending === true && replaced?.firstContact === true), recipientEmail, role, state: "pending", profile, organizationId,
      issuerId: actor.uid, issuerRole: currentIssuer.role, pointer, createdAt: new Date(), expiresAt,
    }, { inviteId, inviteKey: key }, ...(departmentRef ? [null] : []),
      ...(replacedRef ? [replaced?.state === "pending" ? { state: "superseded", name: null, nameEn: null, nameAr: null, workTitle: null, activationVerifier: null, recipientEmail: null, profile: null } : null] : []),
      ...(approval?.ref ? [decision] : []), ...(licenseLock ? [{ organizationId }] : [])];
  });
  await appendAudit({ actorId: actor.uid, actorRole: issuer.role, tenantId: organizationId,
    action: approval?.ref ? "staff_registration_approved" : "account_invite_issued", resourceType: "auth", resourceId: inviteId, metadata: { role } })
    .catch(() => console.error("[audit] invite issue failed"));
  return { inviteId, expiresAt: expiresAt.toISOString(), delivery: "manual", acceptPath: "/accept-invite#token=" + token };
}

export async function acceptStaffInvite({ token, password, temporaryPassword } = {}) {
  const key = tokenDigest(token);
  const chosenPassword = passwordField(password);
  const store = getStore();
  const row = await store.get(INVITES, key);
  if (!validInvite(row) || !roles.has(row.role) || !row.pointer) throw inviteClosed();
  const verifier = row.activationVerifier;
  if (verifier) {
    if (temporaryPassword === undefined) throw httpError(400, "Temporary password required");
    if (temporaryPassword === chosenPassword) throw httpError(400, "Choose a different personal password");
    // Reserve attempts before verifying. Multiple clients cannot replenish this budget.
    await store.patchTogether([[INVITES, key]], (current) => {
      if (!validInvite(current) || current.activationVerifier?.hash !== verifier.hash) throw inviteClosed();
      if ((current.activationVerifier.attempts || 0) >= 5) throw inviteClosed();
      return [{ activationVerifier: { ...current.activationVerifier, attempts: (current.activationVerifier.attempts || 0) + 1 } }];
    });
    if (!await activationMatches(temporaryPassword, verifier)) throw httpError(403, "Temporary password not accepted");
  }
  const org = [inviteCollection(row.role), row.organizationId];
  const issuer = ["users", row.issuerId];
  const departmentRef = deptRef(row.profile);
  const refs = [[INVITES, key], issuer, org, ["accountInvitePointers", row.pointer], ...(departmentRef ? [departmentRef] : [])];
  const uid = crypto.randomUUID();
  await store.patchTogether(refs, (invite, by, currentOrg, pointer, department) => {
    if (!validInvite(invite) || pointer?.inviteId !== invite.inviteId || !issuerAllowed(by, invite.role, invite.organizationId) ||
        !institutionAccepts(currentOrg, invite.role, { allowPending: by?.role === "admin" })) throw inviteClosed();
    assertInvitePermission(currentOrg, by, invite.role);
    assertDepartment(department, departmentRef, invite.organizationId);
    return [{ state: "claimed", claimedAt: new Date(), claimedUntil: new Date(Date.now() + 10 * 60_000) },
      null, { adminRevision: revisionOf(currentOrg) + 1 }, null,
      ...(departmentRef ? [null] : [])];
  });

  const idp = getIdp();
  let created = false;
  try {
    await idp.createUser({ uid, email: row.recipientEmail, password: chosenPassword, displayName: row.name });
    created = true;
    await idp.setCustomUserClaims(uid, { role: row.role });
    const now = new Date();
    const licenseRef = row.role === "doctor" ? ["accountDoctorLicenses", digestFor(row.profile.licenseNumber)] : null;
    // Existing verified licenses are never copied or supplanted by an invitation.
    if (licenseRef) {
      const { items } = await store.query("doctors", {
        where: [{ field: "licenseNumber", op: "==", value: row.profile.licenseNumber }], limit: 1,
      });
      if (items.length) throw httpError(409, "This license is already assigned");
    }
    const orgSnapshot = await store.get(...org);
    await assertSeat(store, orgSnapshot, row.organizationId, row.role, row.inviteId);
    const newRefs = [...refs, ["users", uid], ...(licenseRef ? [["doctors", uid], licenseRef] : [])];
    await store.patchTogether(newRefs, (invite, by, currentOrg, pointer, ...extra) => {
      const [user, clinician, existingLicense] = departmentRef ? extra.slice(1) : extra;
      if (!activeClaim(invite) || pointer?.inviteId !== invite.inviteId || !issuerAllowed(by, invite.role, invite.organizationId) ||
          !institutionAccepts(currentOrg, invite.role, { allowPending: by?.role === "admin" }) || user || clinician) throw inviteClosed();
      if (revisionOf(orgSnapshot) !== revisionOf(currentOrg)) throw httpError(409, "The organization changed; request a new link");
      assertInvitePermission(currentOrg, by, invite.role);
      assertDepartment(extra[0], departmentRef, invite.organizationId);
      if (existingLicense) throw httpError(409, "This license is already assigned");
      return [{ state: "accepted", acceptedAt: now, name: null, nameEn: null, nameAr: null, workTitle: null, activationVerifier: null, recipientEmail: null, profile: null }, null,
        { adminRevision: revisionOf(currentOrg) + 1, ...(invite.firstContact === true && { firstContactPending: false, firstContactUserId: uid }) }, null,
        ...(departmentRef ? [null] : []), {
        name: invite.name, ...(invite.nameEn && invite.nameAr ? { nameEn: invite.nameEn, nameAr: invite.nameAr } : {}),
        ...(invite.workTitle && { workTitle: invite.workTitle }), email: invite.recipientEmail, phone: "", role: invite.role,
        institutionId: invite.role === "pharmacy" ? currentOrg.institutionId ?? invite.organizationId : invite.organizationId,
        organizationAdmin: invite.role === "hospital_admin" || invite.firstContact === true, status: "active", emailVerified: false, mfaEnabled: false, legacyMfaOptOut: true,
        createdBy: invite.issuerId, createdAt: now, updatedAt: now,
      }, ...(licenseRef ? [{
        ...invite.profile, institutionId: invite.organizationId, active: true, verified: false, createdAt: now, updatedAt: now,
      }, { doctorId: uid, createdAt: now }] : [])];
    });
  } catch (error) {
    if (created && !await store.get("users", uid)) await idp.deleteUser(uid).catch(() => {});
    if (error?.code === "auth/email-already-exists") throw inviteClosed();
    throw error;
  }
  await appendAudit({ actorId: uid, actorRole: row.role, tenantId: row.organizationId,
    action: "account_invite_accepted", resourceType: "auth", resourceId: row.inviteId })
    .catch(() => console.error("[audit] invite acceptance failed"));
  return { accepted: true, next: "login" };
}

export async function issuePasswordReset(actorId, targetId) {
  if (actorId === targetId || !validId(targetId)) throw httpError(400, "Select another eligible account");
  const { token, expiresAt } = newLink(1);
  const key = digestFor(token);
  const store = getStore();
  const resetId = crypto.randomUUID();
  await store.patchTogether([["users", actorId], ["users", targetId], [RESETS, key]], (actor, target) => {
    requireAdmin(actor);
    if (!target) throw httpError(404, "Account not found");
    if (target.role === "admin" || !unchanged(target.status) ||
        (target.credentialUpdatePending && target.credentialUpdatePending !== PASSWORD_CHANGE_RECOVERY_REQUIRED)) {
      throw httpError(409, "Inactive and system administrator accounts use the separate recovery process");
    }
    return [null, { passwordResetId: resetId }, {
      resetId, targetId, issuerId: actorId, state: "pending", expiresAt, createdAt: new Date(),
    }];
  });
  await appendAudit({ actorId, actorRole: "admin", action: "password_reset_issued", resourceType: "user", resourceId: targetId })
    .catch(() => console.error("[audit] reset issue failed"));
  return { expiresAt: expiresAt.toISOString(), delivery: "manual", acceptPath: "/reset-password#token=" + token };
}

export async function completePasswordReset({ token, password } = {}) {
  const key = tokenDigest(token);
  const chosenPassword = passwordField(password);
  const store = getStore();
  const row = await store.get(RESETS, key);
  if (!validInvite(row)) throw inviteClosed();
  const refs = [[RESETS, key], ["users", row.targetId], ["users", row.issuerId]];
  const credentialEpoch = crypto.randomUUID();
  let recovering = false;
  await store.patchTogether(refs, (current, target, issuer) => {
    recovering = target?.credentialUpdatePending === PASSWORD_CHANGE_RECOVERY_REQUIRED;
    if (!validInvite(current) || !target || (target.credentialUpdatePending && !recovering) ||
        target.passwordResetId !== current.resetId || target.role === "admin" ||
        !unchanged(target.status) || issuer?.role !== "admin" || !unchanged(issuer.status)) {
      throw inviteClosed();
    }
    return [{ state: "claimed", claimedAt: new Date() }, { passwordResetId: null, credentialEpoch, credentialUpdatePending: true }, null];
  });
  let changed = false;
  try {
    await getIdp().updateUser(row.targetId, { password: chosenPassword });
    changed = true;
  } finally {
    await store.patchTogether([["users", row.targetId]], (user) =>
      [user?.credentialEpoch === credentialEpoch ? {
        credentialUpdatePending: recovering && !changed ? PASSWORD_CHANGE_RECOVERY_REQUIRED : false,
        credentialUpdatedAt: new Date(), updatedAt: new Date(),
      } : null]);
  }
  await revokeUserSessions(row.targetId, "password_reset");
  await store.update(RESETS, key, { state: "accepted", acceptedAt: new Date() });
  await appendAudit({ actorId: row.targetId, action: "password_reset_completed", resourceType: "user", resourceId: row.targetId })
    .catch(() => console.error("[audit] reset completion failed"));
  return { reset: true, next: "login" };
}

function requireAdmin(user) {
  if (!user || user.role !== "admin" || !unchanged(user.status)) throw httpError(403, "System administrator required");
}

export async function changeManagedAccount(actorId, targetId, change) {
  if (actorId === targetId) throw httpError(400, "You cannot change your own role or status");
  if (!validId(targetId)) throw httpError(404, "Account not found");
  const store = getStore();
  const prior = await store.get("users", targetId);
  if (!prior) throw httpError(404, "Account not found");
  const existing = !change.organizationId && change.status && prior.institutionId
    ? await loadOrganization(prior.institutionId, prior.role) : null;
  if (change.status && prior.institutionId &&
      (prior.role === "hospital_admin" || (prior.role === "doctor" && existing?.type !== "clinic"))) {
    throw httpError(409, "Affiliated hospital personnel use their hospital's offboarding and care-assignment workflow");
  }
  const org = change.organizationId
    ? [inviteCollection(change.expectedRole), change.organizationId]
    : existing?.ref ?? null;
  const orgSnapshot = change.organizationId ? await store.get(...org) : existing?.row ?? null;
  const affiliation = change.expectedRole === "pharmacy" ? orgSnapshot?.institutionId ?? change.organizationId
    : change.organizationId ?? prior.institutionId;
  if (org && ((change.organizationId && prior.institutionId !== affiliation) ||
      (change.status === "active" && !unchanged(prior.status)))) {
    await assertSeat(store, orgSnapshot, org[1], change.expectedRole ?? prior.role);
  }
  const result = await store.patchTogether([["users", actorId], ["users", targetId], ...(org ? [org] : [])],
    (actor, target, organization) => {
      // The actor itself is the independently active admin remaining. Reading the
      // actor in the same transaction serializes opposite simultaneous changes.
      requireAdmin(actor);
      if (!target) throw httpError(404, "Account not found");
      if (target.credentialUpdatePending) throw httpError(409, "Account recovery is in progress");
      let patch = {};
      if (change.role && change.role !== target.role) {
        if (target.institutionId || target.role === "patient" || target.role === "doctor" || ["patient", "doctor"].includes(change.role)) {
          throw httpError(409, "Use the dedicated onboarding or organization workflow for this role");
        }
        patch = { role: change.role, organizationAdmin: false, passwordResetId: null };
      }
      if (change.status && change.status !== target.status) {
        if (target.role === "hospital_admin" && target.institutionId) {
          throw httpError(409, "Affiliated hospital personnel use their hospital's offboarding workflow");
        }
        if (change.status === "active" && (target.status === "pending_verification" || target.status === "disabled")) {
          throw httpError(409, "This account needs its original verification or recovery workflow");
        }
        if (target.role === "doctor" && target.institutionId && !(existing?.type === "clinic" &&
            target.institutionId === prior.institutionId && organizationType(organization) === "clinic")) {
          throw httpError(409, "Hospital doctors are managed through the hospital care-assignment workflow");
        }
        patch = { ...patch, status: change.status, passwordResetId: null };
      }
      if (org && (revisionOf(orgSnapshot) !== revisionOf(organization) ||
          prior.institutionId !== target.institutionId || prior.status !== target.status || prior.role !== target.role)) {
        throw httpError(409, "Organization membership changed. Reload and try again.");
      }
      if (change.organizationId) {
        if (target.role !== change.expectedRole || target.role === "doctor" ||
            !unchanged(target.status) || !institutionAccepts(organization, target.role, { allowPending: true }) ||
            (target.institutionId && target.institutionId !== affiliation)) {
          throw httpError(409, "A matching active account and organization are required; existing affiliations cannot be moved here");
        }
        patch = { ...patch, institutionId: affiliation, organizationAdmin: true, passwordResetId: null,
          affiliationChangedAt: new Date() };
      }
      return [null, Object.keys(patch).length ? { ...patch, updatedAt: new Date() } : null, ...(org ? [{ adminRevision: revisionOf(organization) + 1 }] : [])];
    });
  if (change.role || change.status === "inactive" || org) await revokeUserSessions(targetId, "account_authority_changed");
  if (change.role || change.status || org) {
    await appendAudit({
      actorId, actorRole: "admin", tenantId: change.organizationId,
      action: change.organizationId ? "organization_admin_assigned" : change.role ? "user_role_changed"
        : change.status === "active" ? "user_activated" : "user_deactivated",
      resourceType: "user", resourceId: targetId, metadata: { ...(change.role ? { role: change.role } : { status: change.status }) },
    }).catch(() => console.error("[audit] account change failed"));
  }
  return accountSummary(result[1]);
}
