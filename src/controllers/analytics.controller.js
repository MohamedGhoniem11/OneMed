import { httpError } from "../utils/http-error.js";
import * as clinical from "../services/clinical.service.js";
import * as analytics from "../services/analytics.service.js";
import * as credits from "../services/credit.service.js";
import { doctorChat } from "../services/doctor-chat.service.js";
import { validate } from "../utils/schema.js";

const chatSchema = {
  fields: {
    message: { type: "string", required: true, min: 1, max: 1000 },
    language: { type: "string", max: 16 },
  },
};

const send = (fn) => async (req, res, next) => {
  try { res.json(await fn(req, res)); } catch (error) { next(error); }
};

function requirePatient(req) {
  const id = req.params.patientId || req.query.patientId;
  if (!id) throw httpError(400, "patientId is required");
  return id;
}

export const summary = send((req, res) => {
  res.set("Cache-Control", "private, no-store");
  const language = typeof req.query.language === "string" ? req.query.language : "en";
  return clinical.clinicalSummary(req, requirePatient(req), { language });
});
export const patient = send((req) => analytics.patientAnalytics(req, requirePatient(req)));
export const population = send(analytics.populationAnalytics);
export const chat = send((req, res) => {
  res.set("Cache-Control", "private, no-store");
  const { message, language } = validate(chatSchema, req.body);
  return doctorChat(req, req.params.patientId, message, language);
});

export const creditBalance = send(async (req) => {
  if (!["doctor", "lab_staff", "hospital_admin", "admin"].includes(req.user?.role)) throw httpError(403, "Forbidden");
  return credits.creditsFor(req.user);
});

export const creditLedger = send(async (req) => {
  if (!["admin", "hospital_admin"].includes(req.user?.role)) throw httpError(403, "Forbidden");
  const { getStore } = await import("../store/index.js");
  const { items } = await getStore().query("creditsLedger", { limit: 500 });
  const balance = ["admin"].includes(req.user?.role)
    ? await credits.allCredits()
    : await credits.creditsFor(req.user);
  return { ledger: items, balance };
});
