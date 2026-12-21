import { httpError } from "../utils/http-error.js";
import { HOSPITAL_AUDIT_EVENTS } from "../services/hospital-audit-events.js";

const docPattern = /^[A-Za-z0-9_-]{1,128}$/;
const containsControl = (value) => [...value].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
export function documentId(value) {
  if (typeof value !== "string" || !docPattern.test(value)) throw httpError(400, "Invalid reference");
  return value;
}

export function payload(input, fields) {
  if (!input || typeof input !== "object" || Array.isArray(input)
      || Object.keys(input).some((key) => !fields.includes(key))) {
    throw httpError(400, "Unexpected or invalid fields");
  }
  return input;
}

function valueText(raw, { min = 1, max = 120, required = false } = {}) {
  if (raw === undefined && !required) return undefined;
  if (typeof raw !== "string") throw httpError(400, "Invalid text field");
  const text = raw.trim();
  if (text.length < min || text.length > max || containsControl(text)) throw httpError(400, "Invalid text field");
  return text;
}

const emailValue = (value) => {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw httpError(400, "Invalid email");
  return value.toLowerCase();
};

export function hospitalPatch(body) {
  const fields = { name: 120, nameAr: 120, city: 100, address: 220, phone: 35, email: 160, website: 250 };
  payload(body, Object.keys(fields));
  const result = {};
  for (const [key, value] of Object.entries(body)) {
    const text = valueText(value, { max: fields[key], min: ["name", "city"].includes(key) ? 1 : 0 });
    if (key === "email" && text) emailValue(text);
    if (key === "phone" && text && !/^\+?[\d\p{Nd} ().-]{7,34}$/u.test(text)) throw httpError(400, "Invalid phone");
    if (key === "website" && text) {
      let url;
      try { url = new URL(text); } catch { throw httpError(400, "Invalid website"); }
      if (url.protocol !== "https:" || url.username || url.password) throw httpError(400, "Invalid website");
    }
    result[key] = text;
  }
  return requireChange(result);
}

function requireChange(object) {
  if (!Object.keys(object).length) throw httpError(400, "At least one change is required");
  return object;
}

export function departmentPatch(body, create) {
  payload(body, ["name", "nameAr"]);
  const result = {};
  const name = valueText(body.name, { required: create, max: 100 });
  if (name !== undefined) result.name = name;
  if (body.nameAr !== undefined) result.nameAr = valueText(body.nameAr, { min: 0, max: 100 });
  return requireChange(result);
}

export function doctorPatch(body) {
  payload(body, ["specialty", "departmentId"]);
  const result = {};
  if (body.specialty !== undefined) result.specialty = valueText(body.specialty, { max: 80 });
  if (body.departmentId !== undefined) result.departmentId = body.departmentId === null ? null : documentId(body.departmentId);
  return requireChange(result);
}

export function inviteInput(body, role) {
  const doctor = role === "doctor";
  payload(body, doctor ? ["name", "email", "specialty", "licenseNumber", "departmentId"] : ["name", "email"]);
  const name = valueText(body.name, { required: true });
  const email = emailValue(valueText(body.email, { max: 160, required: true }));
  const profile = doctor ? {
    specialty: valueText(body.specialty, { max: 80, required: true }),
    licenseNumber: valueText(body.licenseNumber, { min: 3, max: 40, required: true }),
    ...(body.departmentId == null ? {} : { departmentId: documentId(body.departmentId) }),
  } : undefined;
  return { name, email, doctorProfile: profile };
}

export function assignmentInput(body) {
  payload(body, ["rosterId", "doctorId"]);
  if (typeof body.rosterId !== "string" || !/^a1_[0-9a-f]{64}$/.test(body.rosterId)) throw httpError(400, "Invalid roster reference");
  return { rosterId: body.rosterId, doctorId: body.doctorId === null ? null : documentId(body.doctorId) };
}

export function resolutionInput(body) {
  payload(body, ["resolvePatients", "doctorId"]);
  const disposition = body.resolvePatients;
  if (!["unassigned", "reassign"].includes(disposition) || (disposition === "unassigned" && body.doctorId != null)) {
    throw httpError(400, "Select a patient assignment disposition");
  }
  return { disposition, doctorId: disposition === "reassign" ? documentId(body.doctorId) : null };
}

const enums = {
  patients: { status: ["enrolled", "in_care"], ageBand: ["0-17", "18-29", "30-44", "45-59", "60-74", "75+", "unknown"] },
  doctors: { status: ["active", "inactive"] },
  staff: { status: ["active", "inactive"] },
  audit: { action: HOSPITAL_AUDIT_EVENTS },
};
const ids = { patients: ["doctorId"], doctors: ["departmentId"] };

export function listInput(input, resource, { search = false } = {}) {
  const allowedEnums = enums[resource] ?? {};
  const allowedIds = ids[resource] ?? [];
  payload(input, ["cursor", "limit", ...Object.keys(allowedEnums), ...allowedIds, ...(search ? ["q", ...(resource === "doctors" ? ["specialty"] : [])] : [])]);
  if (input.cursor !== undefined) documentId(input.cursor);
  if (input.limit !== undefined && !/^\d{1,3}$/.test(String(input.limit))) throw httpError(400, "Invalid page size");
  for (const [key, values] of Object.entries(allowedEnums)) {
    if (input[key] !== undefined && !values.includes(input[key])) throw httpError(400, "Invalid filter");
  }
  for (const key of allowedIds) if (input[key] !== undefined) documentId(input[key]);
  if (input.q !== undefined) valueText(input.q, { max: 120 });
  if (input.specialty !== undefined) valueText(input.specialty, { max: 80 });
  return input;
}
