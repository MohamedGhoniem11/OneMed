import { Router } from "express";
import { authenticate, requireRole } from "../middleware/auth.js";
import {
  assignmentInput, departmentPatch, doctorPatch, documentId, hospitalPatch,
  inviteInput, listInput, payload, resolutionInput,
} from "../schemas/hospital-admin.schema.js";
import { auditRequest } from "../services/audit.service.js";
import { issueStaffInvite } from "../services/admin-accounts.service.js";
import {
  deactivateStaff, departmentChange, departments, doctors, editDoctor, editHospital, ownDepartment,
  patients, reactivateStaff, staff, visibleHospital,
} from "../services/hospital-admin.service.js";
import { assignRoster, deactivateDoctor, reactivateDoctor } from "../services/hospital-assignment.service.js";
import { hospitalAudit } from "../services/hospital-audit.service.js";
import { requireFlag } from "../services/hospital-mutation.js";
import { DEPARTMENTS, hospitalContext } from "../services/hospital-population.service.js";
import { getStore } from "../store/index.js";

const router = Router();
router.use(authenticate, requireRole("hospital_admin"));
router.use((req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  res.set("Referrer-Policy", "no-referrer");
  next();
});

const run = (action, handler, { statusCode = 200, resource = "institution" } = {}) =>
  async (req, res, next) => {
    try {
      const context = await hospitalContext(req);
      const result = await handler(req, context);
      // The roster assignment reference and patient data never enter audit.
      req.affiliation = { ...req.affiliation, institutionId: context.hospitalId };
      await auditRequest(req, {
        action, resourceType: resource, resourceId: req.params.id ?? context.hospitalId,
        metadata: result.status ? { status: result.status } : null,
      }).catch(() => console.error("[audit] hospital event append failed"));
      res.status(statusCode).json(result);
    } catch (error) { next(error); }
  };

function invokeList(name, service) {
  return (req, context) => service(context, listInput(req.method === "GET" ? req.query : req.body, name, { search: req.method === "POST" }));
}

router.get("/profile", run("hospital_profile_read", (_req, context) => visibleHospital(context.institution)));
router.patch("/profile", run("hospital_profile_updated", (req, context) => editHospital(context, hospitalPatch(req.body))));

router.get("/doctors", run("hospital_doctors_read", invokeList("doctors", doctors)));
router.post("/doctors/search", run("hospital_doctors_read", invokeList("doctors", doctors)));
router.patch("/doctors/:id", run("hospital_doctor_updated", (req, context) =>
  editDoctor(context, documentId(req.params.id), doctorPatch(req.body)), { resource: "doctor" }));
router.post("/doctors/:id/deactivate", run("hospital_doctor_deactivated", (req, context) => {
  const { disposition, doctorId } = resolutionInput(req.body);
  return deactivateDoctor(context, documentId(req.params.id), disposition, doctorId);
}, { resource: "doctor" }));
router.post("/doctors/:id/reactivate", run("hospital_doctor_reactivated", (req, context) => {
  payload(req.body ?? {}, []);
  return reactivateDoctor(context, documentId(req.params.id));
}, { resource: "doctor" }));

function invite(role) {
  return async (req, context) => {
    requireFlag(context.institution, role === "doctor" ? "inviteDoctors" : "manageStaff");
    const input = inviteInput(req.body, role);
    if (input.doctorProfile?.departmentId) {
      ownDepartment(await getStore().get(DEPARTMENTS, input.doctorProfile.departmentId), context.hospitalId);
    }
    return issueStaffInvite({ actor: req.user, organizationId: context.hospitalId, role, ...input });
  };
}
router.post("/doctors/invites", run("hospital_doctor_invited", invite("doctor"), { statusCode: 201 }));
router.post("/staff/invites", run("hospital_staff_invited", invite("hospital_admin"), { statusCode: 201 }));

router.get("/patients", run("hospital_roster_read", invokeList("patients", patients)));
router.post("/patients/search", run("hospital_roster_read", invokeList("patients", patients)));
router.patch("/patients/assignment", run("hospital_roster_reassigned", (req, context) => {
  const { rosterId, doctorId } = assignmentInput(req.body);
  return assignRoster(context, rosterId, doctorId);
}));

router.get("/departments", run("hospital_departments_read", invokeList("departments", departments)));
router.post("/departments", run("hospital_department_created", (req, context) =>
  departmentChange(context, null, departmentPatch(req.body, true)), { statusCode: 201 }));
router.patch("/departments/:id", run("hospital_department_updated", (req, context) =>
  departmentChange(context, documentId(req.params.id), departmentPatch(req.body, false))));
router.delete("/departments/:id", run("hospital_department_removed", (req, context) => {
  payload(req.body ?? {}, []);
  return departmentChange(context, documentId(req.params.id), {}, { remove: true });
}));

router.get("/staff", run("hospital_staff_read", invokeList("staff", staff)));
router.post("/staff/:id/deactivate", run("hospital_staff_deactivated", (req, context) => {
  payload(req.body ?? {}, []);
  return deactivateStaff(context, documentId(req.params.id));
}, { resource: "user" }));
router.post("/staff/:id/reactivate", run("hospital_staff_reactivated", (req, context) => {
  payload(req.body ?? {}, []);
  return reactivateStaff(context, documentId(req.params.id));
}, { resource: "user" }));
router.get("/audit", run("hospital_audit_read", invokeList("audit", hospitalAudit)));

export default router;
