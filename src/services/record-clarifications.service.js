import { createHash } from "node:crypto";
import { getStore } from "../store/index.js";
import { loadAffiliation, patientAccessKind, requireLabInstitution } from "../middleware/consent.js";
import { consentInternals, findActiveConsent } from "./consent.service.js";
import { effectiveOrganizationStatus, organizationType } from "./organization-policy.service.js";
import { chartText, explicitlyPublished } from "../utils/recorded-dashboard-data.js";
import { httpError } from "../utils/http-error.js";
import { auditRequest } from "./audit.service.js";

const COLLECTION = "recordClarifications";
const readableTypes = new Set(["lab", "imaging", "note", "visit", "vital", "vitals"]);
const labTypes = new Set(["lab", "imaging"]);
const allowedRoles = new Set(["patient", "doctor", "lab_staff"]);
const validRef = value => typeof value === "string" && /^[A-Za-z0-9_-]{1,160}$/u.test(value);
const unavailable = () => httpError(404, "Published record not available.");
const denied = () => httpError(403, "Only the authorized source author may add a clarification.");
const exists = row => row && validRef(row.patientId) && readableTypes.has(row.type) && explicitlyPublished(row);
const normalizeId = value => value ?? null;
const timestamp = value => value instanceof Date ? value.getTime() : Date.parse(value || "");
const sourceInstitution = record => normalizeId(record.institutionId);
const isLabSource = record => labTypes.has(record.type) && record.source === "lab_upload";

function mayWrite(req, record) {
  if (record.uploadedBy !== req.user.uid || sourceInstitution(record) !== normalizeId(req.affiliation?.institutionId)) return false;
  if (req.user.role === "doctor") return !isLabSource(record);
  return req.user.role === "lab_staff" && isLabSource(record) && req.affiliation?.type === "laboratory"
    && req.affiliation?.active === true;
}

function clip(value) {
  return {
    id: value.id, text: value.text, authorRole: value.authorRole, authorName: value.authorName || "",
    ...(value.authorNameEn && { authorNameEn: value.authorNameEn }),
    ...(value.authorNameAr && { authorNameAr: value.authorNameAr }),
    createdAt: value.createdAt,
  };
}

async function authorize(req, recordId) {
  if (!allowedRoles.has(req.user.role) || !validRef(recordId)) throw unavailable();
  const record = await getStore().get("records", recordId);
  if (!exists(record)) throw unavailable();
  if (req.user.role === "lab_staff" && (!isLabSource(record) || sourceInstitution(record) !== requireLabInstitution(req))) {
    throw unavailable();
  }
  // An institution's hospital-records consent does not include this narrative.
  await patientAccessKind(req, record.patientId, { scope: "records", allowLab: true });
  const account = await getStore().get("users", record.patientId);
  if (account?.role !== "patient" || account.status !== "active") throw unavailable();
  req.patientId = record.patientId;
  return record;
}

export async function readClarifications(req, recordId, cursor) {
  if (cursor !== undefined && (typeof cursor !== "string" || !/^[0-9a-f]{64}$/u.test(cursor))) throw httpError(400, "Invalid clarification cursor.");
  const record = await authorize(req, recordId);
  const store = getStore();
  if (cursor && (await store.get(COLLECTION, cursor))?.recordId !== recordId) throw unavailable();
  const page = await store.query(COLLECTION, {
    where: [{ field: "recordId", op: "==", value: recordId }],
    orderBy: [{ field: "createdAt", direction: "desc" }], limit: 25, startAfter: cursor,
  });
  await loadAffiliation(req);
  const current = await authorize(req, recordId);
  if (current.patientId !== record.patientId || sourceInstitution(current) !== sourceInstitution(record)) throw unavailable();
  const items = page.items.filter(item => item.patientId === current.patientId && item.recordId === recordId);
  return { items: items.map(clip), mayAppend: mayWrite(req, current), nextCursor: page.nextCursor ?? null };
}

function parseSubmission(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)
      || Object.keys(body).some(key => !["text", "clientId"].includes(key))) throw httpError(400, "Invalid clarification.");
  const { clientId } = body;
  if (typeof body.text !== "string" || body.text.length > 2000 || typeof clientId !== "string"
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(clientId)) {
    throw httpError(400, "Provide a clarification and a valid request reference.");
  }
  const text = body.text.normalize("NFC").replace(/\r\n?/gu, "\n").split("\n")
    .map(line => line.replace(/\p{C}/gu, "").trim()).join("\n").trim();
  if (text.length < 5 || text.length > 1000) throw httpError(400, "A clarification must be 5 to 1,000 characters.");
  return { text, clientId: clientId.toLowerCase() };
}

function currentAuthor(req, account, profile, org, session, record, now) {
  const role = req.user.role;
  const institution = req.affiliation?.institutionId ?? null;
  const currentInstitution = profile?.institutionId || account?.institutionId || null;
  const orgType = organizationType(org);
  const stamps = [account?.sessionInvalidBefore, account?.affiliationChangedAt, org?.sessionInvalidBefore].filter(Boolean);
  return account?.role === role && account.status === "active" && !account.credentialUpdatePending
    && normalizeId(account.credentialEpoch) === normalizeId(session?.credentialEpoch)
    && session?.userId === req.user.uid && session.role === role && !session.revokedAt
    && timestamp(session.expiresAt) > now && timestamp(session.idleExpiresAt) > now
    && stamps.every(stamp => timestamp(session.createdAt) > timestamp(stamp))
    && currentInstitution === institution && sourceInstitution(record) === institution
    && (!institution || effectiveOrganizationStatus(org, orgType) === "active")
    && (role === "doctor"
      ? profile?.verified === true && profile.active !== false && profile.disabled !== true
        && (!profile.institutionId || !account.institutionId || profile.institutionId === account.institutionId)
        && (!institution || ["hospital", "clinic"].includes(orgType))
      : isLabSource(record) && orgType === "lab");
}

export async function appendClarification(req, recordId, body) {
  if (!["doctor", "lab_staff"].includes(req.user.role)) throw denied();
  const draft = parseSubmission(body);
  const record = await authorize(req, recordId);
  if (!mayWrite(req, record)) throw denied();
  const doctor = req.user.role === "doctor";
  const institution = req.affiliation?.institutionId ?? null;
  const granteeType = doctor ? "doctor" : "institution";
  const granteeId = doctor ? req.user.uid : institution;
  const acceptsLab = grant => doctor || grant.granteeKind == null
    || (grant.granteeKind === "laboratory" && req.affiliation?.verified === true);
  const grant = await findActiveConsent(record.patientId, granteeType, granteeId, "records", new Date(), acceptsLab);
  if (!grant) throw denied();

  const id = createHash("sha256").update(JSON.stringify([recordId, req.user.uid, draft.clientId])).digest("hex");
  const store = getStore();
  let added = false;
  const [row] = await store.patchTogether([
    [COLLECTION, id], ["records", recordId], ["users", req.user.uid], ["users", record.patientId],
    ["authSessions", req.session.id], [consentInternals.CONSENTS, grant.id],
    ...(doctor ? [["doctors", req.user.uid]] : []),
    ...(institution ? [["institutions", institution]] : []),
  ], (existing, current, account, patient, session, consent, ...rows) => {
    added = false;
    const profile = doctor ? rows.shift() : null;
    const org = rows[0];
    const now = new Date();
    if (!exists(current) || current.patientId !== record.patientId || current.type !== record.type
        || patient?.role !== "patient" || patient.status !== "active") throw unavailable();
    if (!mayWrite(req, current) || !currentAuthor(req, account, profile, org, session, current, now)
        || consent?.patientId !== record.patientId || consent.granteeType !== granteeType || consent.granteeId !== granteeId
        || !consentInternals.isActive(consent, now) || !consent.scope.includes("records")
        || (!doctor && consent.granteeKind != null && !(consent.granteeKind === "laboratory" && org?.verified === true))) throw denied();
    if (existing) {
      if (existing.recordId !== recordId || existing.patientId !== record.patientId || existing.authorId !== req.user.uid
          || existing.text !== draft.text) throw httpError(409, "This clarification reference was already used.");
      return [];
    }
    added = true;
    return [{
      recordId, patientId: record.patientId, authorId: req.user.uid, authorRole: req.user.role,
      authorName: chartText(account.name, 100), authorNameEn: chartText(account.nameEn, 100), authorNameAr: chartText(account.nameAr, 100),
      ...(institution && { institutionId: institution }), text: draft.text, createdAt: now,
    }];
  });
  if (added) {
    // The immutable clarification holds the authorship; the audit event never
    // contains the clinical text.
    await auditRequest(req, { action: "record_clarification_added", resourceType: "record", resourceId: recordId,
      patientId: record.patientId }).catch(() => console.error("[audit] record clarification event failed"));
  }
  return { item: clip(row), added };
}
