import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  generateAuthenticationOptions, generateRegistrationOptions,
  verifyAuthenticationResponse, verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { env } from "../config/env.js";
import { requiresMfa } from "../constants/auth.js";
import { getIdp } from "../auth/index.js";
import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";
import { appendAudit } from "./audit.service.js";
import { effectiveAffiliationFor } from "./organization-policy.service.js";

const USERS = "users";
const KEYS = "authStaffPasskeys";
const CHALLENGES = "authStaffPasskeyChallenges";
const SESSIONS = "authSessions";
const LIFETIME = 180_000;
const MAX_DEVICES = 5;
const credentials = (record) => Array.isArray(record?.entries) ? record.entries : [];
const ticketHash = (ticket) => createHash("sha256").update(ticket).digest("hex");
const validTicket = /^[A-Za-z0-9_-]{1,128}\.[A-Za-z0-9_-]{43}$/;
const failed = () => httpError(401, "Passkey verification could not be completed. Start again.");
const eligible = (account) => env.mfaEnabled && requiresMfa(account?.role);

export function staffUsesPasskey(account) {
  return eligible(account) && account.staffPasskeyCount > 0;
}

function binding(origin) {
  const target = new URL(env.publicBaseUrl);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(target.hostname);
  if (!target.hostname || (!loopback && target.protocol !== "https:") ||
      (target.protocol !== "https:" && !(target.protocol === "http:" && loopback))) {
    throw httpError(503, "Passkeys require a configured HTTPS origin or localhost");
  }
  if (origin !== undefined && origin !== target.origin) {
    throw httpError(403, "Open OneMed at its configured address to use a passkey");
  }
  return { origin: target.origin, rpID: target.hostname };
}

const active = (user) => eligible(user) && user.status === "active" && !user.credentialUpdatePending;
const sameAccount = (a, b) => active(a) && a.role === b.role && (a.credentialEpoch ?? null) === (b.credentialEpoch ?? null);

async function issue(user, action, challenge, extra = {}) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(user.id)) throw failed();
  const ticket = user.id + "." + randomBytes(32).toString("base64url");
  const state = { ticketHash: ticketHash(ticket), challenge, accountRole: user.role, epoch: user.credentialEpoch ?? null, deadline: Date.now() + LIFETIME, ...extra };
  await getStore().patchTogether([[USERS, user.id], [CHALLENGES, user.id]], (account) => {
    if (!sameAccount(account, user)) throw failed();
    return [null, { [action]: state }];
  });
  return ticket;
}

async function consume(action, ticket, actor) {
  if (typeof ticket !== "string" || !validTicket.test(ticket)) throw failed();
  const [uid] = ticket.split(".");
  if (actor && (actor.uid !== uid || actor.mfa !== true)) throw failed();
  let proof;
  const refs = [[USERS, uid], [CHALLENGES, uid]];
  if (actor) refs.push([SESSIONS, actor.sessionId]);
  const [account] = await getStore().patchTogether(refs, (current, record, session) => {
    const state = record?.[action];
    if (!state || state.ticketHash !== ticketHash(ticket) || state.deadline <= Date.now() || !active(current)
      || state.accountRole !== current.role || state.epoch !== (current.credentialEpoch ?? null)
      || (actor && (state.sessionId !== actor.sessionId || !session?.mfa || session.revokedAt || session.userId !== uid))) throw failed();
    proof = state;
    return [null, { [action]: null }];
  });
  await effectiveAffiliationFor(account, { allowUnaffiliated: true });
  return { account, proof };
}

const asAllowed = (entry) => ({ id: entry.id, transports: entry.transports });

export function staffPasskeyStatus(account) {
  return { eligible: eligible(account), count: staffUsesPasskey(account) ? account.staffPasskeyCount : 0 };
}

export async function startStaffPasskeyEnrollment(actor, password, origin) {
  const { origin: expectedOrigin, rpID } = binding(origin ?? "");
  if (!actor?.mfa || typeof password !== "string" || !password || password.length > 1024) throw failed();
  const user = await getStore().get(USERS, actor.uid);
  if (!active(user)) throw failed();
  const existing = credentials(await getStore().get(KEYS, user.id));
  if (existing.length >= MAX_DEVICES) throw httpError(409, "The passkey limit has been reached");
  try {
    const id = await getIdp().signInWithPassword(user.email, password);
    if (id.uid !== user.id) throw failed();
  } catch {
    throw failed();
  }
  const options = await generateRegistrationOptions({
    rpName: "OneMed", rpID, userID: Buffer.from(user.id), userName: user.email,
    userDisplayName: user.name || user.email, attestationType: "none",
    timeout: LIFETIME,
    authenticatorSelection: { userVerification: "required", residentKey: "preferred" },
    excludeCredentials: existing.map(asAllowed),
  });
  const ticket = await issue(user, "enrollment", options.challenge, { sessionId: actor.sessionId, expectedOrigin, rpID });
  return { ticket, options };
}

export async function completeStaffPasskeyEnrollment(actor, { ticket, response }, origin) {
  binding(origin ?? "");
  const { account, proof } = await consume("enrollment", ticket, actor);
  let info;
  try {
    const result = await verifyRegistrationResponse({
      response, expectedChallenge: proof.challenge, expectedOrigin: proof.expectedOrigin, expectedRPID: proof.rpID,
      requireUserVerification: true,
    });
    if (result.verified) info = result.registrationInfo;
  } catch {
    throw failed();
  }
  if (!info?.credential) throw failed();
  const entry = {
    id: info.credential.id, publicKey: Buffer.from(info.credential.publicKey).toString("base64url"),
    counter: info.credential.counter, transports: info.credential.transports ?? [],
  };
  await getStore().patchTogether([[USERS, account.id], [KEYS, account.id], [SESSIONS, actor.sessionId]], (current, record, session) => {
    if (!sameAccount(current, account) || !session?.mfa || session.revokedAt || session.userId !== account.id) throw failed();
    const known = credentials(record);
    if (known.length >= MAX_DEVICES || known.some(key => key.id === entry.id)) {
      throw httpError(409, "This passkey is already enrolled or the limit has been reached");
    }
    // Old sessions and in-flight authenticator/PIN challenges can no longer finish.
    return [{ staffPasskeyCount: known.length + 1, credentialEpoch: randomUUID() }, { entries: [...known, entry] }];
  });
  await appendAudit({ actorId: account.id, actorRole: account.role, resourceType: "auth", action: "staff_passkey_enrolled" });
  return { signInAgain: true };
}

export async function beginStaffPasskeyLogin(user, pinVerified) {
  if (!staffUsesPasskey(user)) throw failed();
  const { origin: expectedOrigin, rpID } = binding();
  const known = credentials(await getStore().get(KEYS, user.id));
  if (!known.length) throw failed();
  const options = await generateAuthenticationOptions({
    rpID, timeout: LIFETIME, userVerification: "required", allowCredentials: known.map(asAllowed),
  });
  const ticket = await issue(user, "login", options.challenge, { expectedOrigin, rpID, pinVerified: pinVerified === true });
  return { passkeyRequired: true, passkeyTicket: ticket, passkeyOptions: options };
}

export async function verifyStaffPasskeyLogin({ ticket, response }, origin) {
  binding(origin ?? "");
  const { account, proof } = await consume("login", ticket);
  const key = credentials(await getStore().get(KEYS, account.id)).find(item => item.id === response?.id);
  if (!key || (response?.response?.userHandle && response.response.userHandle !== Buffer.from(account.id).toString("base64url"))) throw failed();
  let info;
  try {
    const result = await verifyAuthenticationResponse({
      response, expectedChallenge: proof.challenge, expectedOrigin: proof.expectedOrigin, expectedRPID: proof.rpID,
      requireUserVerification: true,
      credential: { ...asAllowed(key), publicKey: Buffer.from(key.publicKey, "base64url"), counter: key.counter },
    });
    if (result.verified) info = result.authenticationInfo;
  } catch {
    throw failed();
  }
  if (!info) throw failed();
  const [updated] = await getStore().patchTogether([[USERS, account.id], [KEYS, account.id]], (current, record) => {
    if (!sameAccount(current, account)) throw failed();
    const known = credentials(record);
    if (!known.some(entry => entry.id === key.id && entry.counter === key.counter)) throw failed();
    return [null, { entries: known.map(entry => entry.id === key.id ? { ...entry, counter: info.newCounter } : entry) }];
  });
  return { user: updated, pinVerified: proof.pinVerified === true };
}
