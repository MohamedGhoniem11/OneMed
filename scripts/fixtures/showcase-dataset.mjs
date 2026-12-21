import { HOSPITAL_RECORDS_POLICY } from "../../src/schemas/consent.schema.js";
import { GENERATION, PATIENTS, PLACES, PLACED_ORGS, STAFF, dual, ref } from "./showcase-people.mjs";
import { addCaseHistory, addCommunityOrders } from "./showcase-history.mjs";
import { addShowcaseClinicalExamples, addShowcaseStaffRequests, showcasePatientFacts } from "./showcase-enrichment.mjs";

const DAY = 86400000;
const byId = (values) => Object.fromEntries(values.map(row => [row.uid || row.id, row]));

/** Pure scenario builder. No dotenv, provider, storage, clock override in the CLI, or send side effects.
 * The latest event falls on the last complete UTC day before initial seeding. Old observations
 * and expiring consents keep their original dates when a workspace is opened again.
 */
export function buildShowcase(asOf = new Date()) {
  if (!(asOf instanceof Date) || !Number.isFinite(asOf.getTime())) throw new Error("Invalid showcase date");
  const anchor = Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate()) - DAY;
  const at = (daysBefore, hour = 9, minute = 0) =>
    new Date(anchor - daysBefore * DAY + hour * 3600000 + minute * 60000).toISOString();
  const rows = [];
  const keys = new Set();
  const put = (kind, id, data) => {
    const key = kind + "/" + id;
    const validId = kind === "recordClarifications" ? /^[0-9a-f]{64}$/u.test(id) : id.startsWith("sc2_");
    if (keys.has(key) || !validId) throw new Error("Invalid showcase row reference: " + key);
    keys.add(key);
    rows.push([kind, id, { ...data, fixtureGeneration: GENERATION }]);
  };
  const dated = (stamp, data) => ({ createdAt: stamp, updatedAt: stamp, ...data });
  const actors = byId([...PATIENTS, ...STAFF]);
  const orgs = byId(PLACED_ORGS);
  const initialized = at(250);
  for (const org of PLACED_ORGS) {
    const { id, ...details } = org;
    put(org.organizationType === "pharmacy" ? "pharmacies" : "institutions", id, dated(initialized, details));
  }

  const people = [...PATIENTS, ...STAFF].map(({ uid, name, nameEn, nameAr, role, email, institutionId, organizationAdmin, workTitle }) => ({
    uid, name, nameEn, nameAr, role, email, ...(workTitle ? { workTitle } : {}), ...(institutionId ? { institutionId } : {}),
    ...(organizationAdmin ? { organizationAdmin } : {}),
  }));
  for (const person of people) put("users", person.uid, dated(person.uid === ref("dina") ? at(8, 16) : at(240), {
    ...person, status: "active", emailVerified: false, mfaEnabled: false, legacyMfaOptOut: true,
  }));
  const doctors = [
    ["farida", "metabolic", "Internal Medicine", "الباطنة"],
    ["magda", "coastal", "Family Medicine", "طب الأسرة"],
    ["salah", "garden_family", "General Practice", "الممارسة العامة"],
  ];
  for (const [index, [slug, section, en, ar]] of doctors.entries()) {
    const clinician = actors[ref(slug)];
    const hospital = orgs[clinician.institutionId];
    const departmentId = ref("department_" + section);
    put("hospitalDepartments", departmentId, dated(initialized, {
      hospitalId: hospital.id, name: dual(en, ar), active: true,
    }));
    put("doctors", clinician.uid, dated(at(235), {
      uid: clinician.uid, name: clinician.name, nameEn: clinician.nameEn, nameAr: clinician.nameAr, institutionId: hospital.id, city: hospital.city,
      clinicName: hospital.name, clinicAddress: hospital.address, specialty: dual(en, ar), yearsOfExperience: 9 + index * 3,
      departmentId, licenseNumber: "FIXTURE-CLINICIAN-" + slug.toUpperCase(),
      // Fictional organization review, not phone/email verification or a real license.
      verified: true, active: true,
    }));
  }

  function consent(patientId, granteeType, granteeId, scope, purpose, { start = 215, end = -150, revoked } = {}) {
    const grantedAt = at(start);
    const recipient = actors[granteeId] || orgs[granteeId];
    const kind = granteeType === "doctor" ? "doctor" : recipient.organizationType === "lab" ? "laboratory" : "hospital";
    put("consents", ref("consent_" + patientId + "_" + granteeId), {
      patientId, granteeType, granteeId, granteeName: recipient.name, granteeKind: kind,
      ...(kind === "hospital" ? { accessPolicy: HOSPITAL_RECORDS_POLICY } : {}),
      scope, purpose, status: revoked == null ? "active" : "revoked",
      grantedAt, expiresAt: at(end), revokedAt: revoked == null ? null : at(revoked),
      createdAt: grantedAt, updatedAt: revoked == null ? grantedAt : at(revoked),
    });
  }

  const subjects = [];
  for (const [i, p] of PATIENTS.entries()) {
    const hospital = orgs[PLACES[p.site]];
    const physician = actors[ref(p.site === "garden" ? "salah" : i < 6 ? "farida" : "magda")];
    const enrollmentOnly = p.slug === "shenouda";
    const hospitalOnly = p.slug === "soraya";
    const full = p.slug !== "mai" && !hospitalOnly && !enrollmentOnly; // Mai chooses direct records-only access.
    const hasLab = p.site === "harbor" && !enrollmentOnly;
    const owner = i === 0;
    const lastVisitDay = owner ? 3 : 2 + i % 7;
    const measurements = showcasePatientFacts(p.slug);
    put("patients", p.uid, dated(at(225), {
      uid: p.uid, name: p.name, nameEn: p.nameEn, nameAr: p.nameAr, gender: p.gender, dateOfBirth: p.dateOfBirth, city: hospital.city,
      ...measurements, emergencyContacts: [],
    }));
    const relation = { patientId: p.uid, hospitalId: hospital.id, doctorId: physician.uid,
      state: "active", lastVisitAt: enrollmentOnly ? null : at(lastVisitDay, 10),
      createdAt: at(217), updatedAt: enrollmentOnly ? at(217) : at(lastVisitDay, 10) };
    put("hospitalEnrollments", ref("enroll_" + p.slug), { ...relation, patientAgreed: true });
    if (!enrollmentOnly) {
      put("hospitalCareRelationships", ref("care_" + p.slug), { ...relation, hospitalAttributed: true });
      if (!hospitalOnly) consent(p.uid, "doctor", physician.uid, full ? ["records", "prescriptions"] : ["records"],
        dual("Outpatient follow-up", "متابعة العيادة"));
      consent(p.uid, "institution", hospital.id, ["records"], dual("Follow-up at this hospital", "المتابعة بهذا المستشفى"));
    }
    if (hasLab) consent(p.uid, "institution", PLACES.lab, ["records"], dual("Reporting laboratory results", "مشاركة نتائج المعمل"));
    subjects.push({ ...p, hospital, physician, full, enrollmentOnly, hasLab, lastVisitDay, i });
  }
  // This previous clinician no longer has access. A roster relationship alone is never a grant.
  consent(PATIENTS[0].uid, "doctor", ref("magda"), ["records"], dual("One-time record review", "مراجعة سابقة للسجلات"),
    { start: 221, end: 200, revoked: 211 });

  const ctx = { put, at, subjects, actors, orgs };
  addCaseHistory(ctx);
  addCommunityOrders(ctx);
  addShowcaseClinicalExamples(ctx);
  addShowcaseStaffRequests(ctx);
  return { generation: GENERATION, asOf: new Date(anchor).toISOString().slice(0, 10), people, rows };
}
