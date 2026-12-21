import { Router } from "express";
import { authenticate, requireRole } from "../middleware/auth.js";
import { staffRegistrationLimiter } from "../middleware/rate-limit.js";
import {
  approveStaffApplication, declineStaffApplication, inviteFirstFacilityContact, listStaffApplicationOrganizations, listStaffApplications,
  onlyFields, staffApplicationStatus, submitStaffApplication,
} from "../services/staff-registration.service.js";

export const publicStaffRegistration = Router();
export const adminStaffRegistration = Router();
const privateResponse = (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
};
const action = (run) => (req, res, next) => Promise.resolve().then(() => run(req, res)).catch(next);
const bodyOnly = (req) => {
  onlyFields(req.query, []);
  return req.body ?? {};
};

publicStaffRegistration.use(privateResponse);
publicStaffRegistration.get("/organizations", staffRegistrationLimiter, action(async (req, res) => {
  res.json(await listStaffApplicationOrganizations(req.query));
}));
publicStaffRegistration.post("/requests", staffRegistrationLimiter, action(async (req, res) => {
  res.status(201).json(await submitStaffApplication(bodyOnly(req)));
}));
publicStaffRegistration.post("/status", staffRegistrationLimiter, action(async (req, res) => {
  res.json(await staffApplicationStatus(bodyOnly(req)));
}));

adminStaffRegistration.use(privateResponse, authenticate, requireRole("admin"));
adminStaffRegistration.get("/organizations", action(async (req,res) => {
  res.json(await listStaffApplicationOrganizations(req.query, req.user.uid));
}));
adminStaffRegistration.post("/facility-invites", staffRegistrationLimiter, action(async (req, res) => {
  res.status(201).json(await inviteFirstFacilityContact(req.user, bodyOnly(req)));
}));
adminStaffRegistration.get("/requests", action(async (req, res) => {
  res.json(await listStaffApplications(req.user.uid, req.query));
}));
adminStaffRegistration.post("/requests/:id/approve", staffRegistrationLimiter, action(async (req, res) => {
  res.status(201).json(await approveStaffApplication(req.user, req.params.id, bodyOnly(req)));
}));
adminStaffRegistration.post("/requests/:id/decline", staffRegistrationLimiter, action(async (req, res) => {
  res.json(await declineStaffApplication(req.user.uid, req.params.id, bodyOnly(req)));
}));
