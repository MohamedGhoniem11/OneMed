import { getStore } from "../store/index.js";
import { requireLabInstitution } from "../middleware/consent.js";
import { consentInternals, findActiveConsent } from "./consent.service.js";
import { effectiveOrganizationStatus, organizationType } from "./organization-policy.service.js";
import { httpError } from "../utils/http-error.js";
import { auditRequest } from "./audit.service.js";

const missing = () => httpError(404, "Own unpublished laboratory draft not available.");
const denied = () => httpError(403, "Current laboratory access is required.");
const stamp = date => new Date(date || "").getTime();
export const isOwnLabDraft = (req, row) => req.user?.role === "lab_staff" && !!row
  && row.uploadedBy === req.user.uid && row.institutionId === req.affiliation?.institutionId
  && row.source === "lab_upload" && ["lab", "imaging"].includes(row.type);

/** Applies only to an unpublished recordDrafts row. Leave the file and all clinical records untouched. */
export async function setLabDraftWithdrawal(req, id, restore) {
  const organizationId = requireLabInstitution(req);
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,160}$/.test(id)) throw missing();
  if (Object.keys(req.body ?? {}).length) throw httpError(400, "This action does not take record fields.");
  const store = getStore();
  const initial = await store.get("recordDrafts", id);
  if (!isOwnLabDraft(req, initial) || !initial.patientId) throw missing();
  const accepts = grant => grant.granteeKind == null || (grant.granteeKind === "laboratory" && req.affiliation.verified === true);
  const grant = await findActiveConsent(initial.patientId, "institution", organizationId, "records", new Date(), accepts);
  if (!grant) throw denied();

  const [draft] = await store.patchTogether([
    ["recordDrafts", id], ["records", id], ["users", req.user.uid], ["users", initial.patientId],
    ["institutions", organizationId], [consentInternals.CONSENTS, grant.id], ["authSessions", req.session.id],
  ], (row, published, author, subject, org, consent, session) => {
    const now = new Date();
    if (!isOwnLabDraft(req, row) || published || row.patientId !== initial.patientId ||
        row.reviewed !== false || subject?.role !== "patient" || subject.status !== "active") throw missing();
    if (author?.role !== "lab_staff" || author.status !== "active" || author.institutionId !== organizationId
        || author.credentialUpdatePending || (author.credentialEpoch ?? null) !== (session?.credentialEpoch ?? null)
        || session?.userId !== req.user.uid || session.role !== "lab_staff" || session.revokedAt
        || !(stamp(session.expiresAt) > now && stamp(session.idleExpiresAt) > now)
        || [author.sessionInvalidBefore, author.affiliationChangedAt, org?.sessionInvalidBefore]
          .some(value => value && !(stamp(session.createdAt) > stamp(value)))
        || organizationType(org) !== "lab" || effectiveOrganizationStatus(org, "lab") !== "active"
        || consent?.patientId !== initial.patientId || consent.granteeType !== "institution"
        || consent.granteeId !== organizationId || !consentInternals.isActive(consent, now) || !consent.scope.includes("records")
        || (consent.granteeKind != null && !(consent.granteeKind === "laboratory" && org.verified === true))) throw denied();
    const eligible = restore
      ? row.status === "draft_withdrawn" && row.lifecycle === "draft_withdrawn" && row.withdrawnBy === req.user.uid
      : row.status === "needs_review" && row.lifecycle === "manual_review";
    if (!eligible) throw httpError(409, "The draft changed. Reload the queue.");
    const lifecycle = restore ? "manual_review" : "draft_withdrawn";
    return [{ status: restore ? "needs_review" : "draft_withdrawn", lifecycle, withdrawnBy: restore ? null : req.user.uid,
      withdrawnAt: restore ? null : now, updatedAt: now,
      lifecycleHistory: [...(row.lifecycleHistory || []), { step: lifecycle, at: now }] }];
  });
  req.patientId = initial.patientId;
  await auditRequest(req, { action: restore ? "lab_draft_restored" : "lab_draft_withdrawn",
    resourceType: "record", resourceId: id, patientId: initial.patientId });
  return { id, lifecycle: draft.lifecycle };
}
