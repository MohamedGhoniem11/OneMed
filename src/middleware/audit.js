import { appendRequestAudit } from "../services/audit.service.js";

// All API routers are mounted at static paths. Never use path, url,
// originalUrl, request headers or the query string to describe a request.
const mounts = new Map(Object.entries({
  "/api/admin": "audit",
  "/api/admin/accounts": "user",
  "/api/admin/staff-registration": "auth",
  "/api/staff-registration": "auth",
  "/api/ai": "ai",
  "/api/analytics": "analytics",
  "/api/analytics/dashboard": "analytics",
  "/api/audit": "audit",
  "/api/auth": "auth",
  "/api/connect": "connection",
  "/api/consents": "consent",
  "/api/doctors": "doctor",
  "/api/emergency": "emergency",
  "/api/fulfillment": "prescription",
  "/api/hospital-admin": "institution",
  "/api/hospital-admin/analytics": "analytics",
  "/api/institutions": "institution",
  "/api/messages": "conversation",
  "/api/nfc": "nfc",
  "/api/notifications": "notification",
  "/api/patients": "patient",
  "/api/pharmacy": "pharmacy",
  "/api/prescriptions": "prescription",
  "/api/records": "record",
  "/api/reports": "report",
  "/api/users": "user",
}));
const methods = new Set(["GET", "POST", "PATCH", "PUT", "DELETE"]);
const template = /^(?:\/(?:[a-z][a-z0-9-]*|:[A-Za-z][A-Za-z0-9]*))*\/?$/;
const patientReads = new Set(["analytics", "consent", "conversation", "notification", "patient", "prescription", "record", "report"]);

function getRoute(req) {
  const base = req.baseUrl?.toLowerCase();
  const resourceType = mounts.get(base);
  if (!resourceType) return { resourceType: "api", path: "/api/unmatched" };
  const leaf = req.route?.path;
  if (typeof leaf !== "string" || leaf.length > 100 || !template.test(leaf)) {
    return { resourceType, path: base + "/" };
  }
  return { resourceType, path: base + (leaf || "/") };
}

function resolvedPatient(req, type) {
  const patientFromRoute = req.patientId ?? req.params?.patientId
    ?? (type === "patient" ? req.params?.id : null);
  if (patientFromRoute) return patientFromRoute;
  if ((type === "record" || type === "report") && typeof req.query?.patientId === "string") return req.query.patientId;
  return req.user?.role === "patient" && patientReads.has(type) ? req.user.uid : null;
}

export default function auditMiddleware(req, res, next) {
  res.once("finish", () => {
    if (!methods.has(req.method)) return;
    const { resourceType, path } = getRoute(req);
    const success = res.statusCode >= 200 && res.statusCode < 400;
    appendRequestAudit({
      actorId: req.user?.uid,
      actorRole: req.user?.role,
      tenantId: req.affiliation?.institutionId,
      resourceType,
      resourceId: success ? req.params?.id : null,
      patientId: success ? resolvedPatient(req, resourceType) : null,
    }, { method: req.method, path, status: res.statusCode }).catch(() => {
      console.error("[audit] request event append failed");
    });
  });
  next();
}
