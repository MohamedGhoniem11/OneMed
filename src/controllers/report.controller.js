import { buildReport } from "../services/report.service.js";
import { httpError } from "../utils/http-error.js";
import { dashboardSubject, validateFields } from "../services/care-dashboard.service.js";

function sendAttachment(res, report) {
  res.set("Content-Type", report.contentType);
  res.set("Content-Disposition", 'attachment; filename="' + report.filename + '"');
  res.set("X-Content-Type-Options", "nosniff");
  res.set("Cache-Control", "private, no-store");
  return res.send(report.body);
}

export async function generate(req, res, next) {
  try {
    const type = req.params.type || req.query.type;
    const { format = "pdf" } = req.query;
    const patientId = req.query.patientId ?? req.params.patientId
      ?? (req.user.role === "patient" && type === "history" ? req.user.uid : undefined);
    const report = await buildReport(req, type, {
      patientId, institutionId: req.query.institutionId,
      language: typeof req.query.language === "string" ? req.query.language : "en", format,
    });
    return sendAttachment(res, report);
  } catch (error) { next(error); }
}

export async function dashboardHistory(req, res, next) {
  res.set("Cache-Control", "private, no-store");
  try {
    const { format, patientId: requested } = validateFields(req.body, ["format", "patientId"]);
    if (!["pdf", "fhir"].includes(format)) throw httpError(400, "Choose PDF or FHIR.");
    const patientId = await dashboardSubject(req, requested);
    const report = await buildReport(req, "history", { patientId, format, dashboard: true });
    await dashboardSubject(req, req.user.role === "patient" ? undefined : patientId);
    return sendAttachment(res, report);
  } catch (error) { next(error); }
}