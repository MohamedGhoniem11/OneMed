import { listAudit } from "./audit.service.js";

export const SECURITY_CLASSES = new Set([
  "failed_login", "restricted", "rate_limited", "account_change", "session_change", "mfa_change",
]);
const accountChanges = new Set(["user_activated", "user_deactivated", "user_deleted", "user_role_changed",
  "login_pin_enabled", "login_pin_changed", "login_pin_disabled",
  "password_reset_issued", "password_reset_completed", "password_reset_unconfirmed", "pin_reset_issued", "pin_reset_completed", "recovery_request_resolved", "recovery_request_dismissed", "organization_admin_assigned", "account_invite_issued", "account_invite_accepted"]);
const mfaChanges = new Set(["authenticator_policy_changed", "staff_passkey_enrolled", "mfa_enabled", "mfa_setup_started", "mfa_setup_required", "login_mfa_challenge"]);

function categoryFor(row) {
  const code = row.metadata?.method ? row.metadata.status : null;
  if (row.action === "login_failed") return "failed_login";
  if (code === 401 || code === 403) return "restricted";
  if (code === 429) return "rate_limited";
  if (accountChanges.has(row.action)) return "account_change";
  if (["logout", "security_sessions_revoked"].includes(row.action)) return "session_change";
  if (mfaChanges.has(row.action)) return "mfa_change";
  return null;
}

function event(row, category) {
  // Platform operational views omit patient and resource identifiers, details,
  // free-form values, request paths, headers, and all clinical event payloads.
  return {
    sequence: Number.isSafeInteger(row.seq) ? row.seq : null, at: row.createdAt,
    action: row.action, category, resourceType: row.resourceType,
    actorRole: row.actorRole, actorRef: row.actorId, organizationRef: row.tenantId,
    statusCode: row.metadata?.method ? row.metadata.status : null,
  };
}

export async function adminAuditPage({ from, until, actorRole, action, category, startAfter, limit, security }) {
  const events = [];
  let nextCursor = startAfter ?? null;
  for (let index = 0; index < 20; index++) {
    const page = await listAudit({ limit: 100, startAfter: nextCursor });
    for (const row of page.items) {
      const classification = categoryFor(row);
      if ((security && !classification) || (category && category !== classification) || (action && row.action !== action) ||
          (actorRole && row.actorRole !== actorRole) || (from && (!row.createdAt || row.createdAt < from)) ||
          (until && (!row.createdAt || row.createdAt >= until))) continue;
      events.push(event(row, classification));
      if (events.length >= limit) {
        const hasMore = row.id !== page.items.at(-1)?.id || Boolean(page.nextCursor);
        return { events, nextCursor: hasMore ? row.id : null };
      }
    }
    nextCursor = page.nextCursor;
    if (!nextCursor) break;
  }
  return { events, nextCursor };
}

const columns = ["sequence", "at", "action", "category", "resourceType", "actorRole", "actorRef", "organizationRef", "statusCode"];
function quote(input) {
  let value = input == null ? "" : String(input);
  if (/^\s*[=+@-]/.test(value)) value = "'" + value;
  return '"' + value.replaceAll('"', '""') + '"';
}
export function auditCsv(events) {
  return [columns.join(","), ...events.map(row => columns.map(key => quote(row[key])).join(","))].join("\r\n") + "\r\n";
}
