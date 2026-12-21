import { buildAdminActivity } from "./seed-admin-activity.mjs";

export const ADMIN_SEED_AS_OF = "2026-12-15T12:00:00.000Z";
export const ORGANIZATION_FIXTURE_HOSPITALS = [
  { id: "inst_alexandria_main", key: "alx", city: "Alexandria", size: 19, adminId: "user_hospital_admin" },
  { id: "demo8_hospital_cairo", key: "cai", city: "Cairo", size: 13, adminId: "demo8_admin_cai" },
  { id: "demo8_hospital_giza", key: "giz", city: "Giza", size: 9, adminId: "demo8_admin_giz" },
];

export const stamp = (month, day = 1, hour = 9) => new Date(Date.UTC(2026, 6 + month, day, hour)).toISOString();
const pad = (n) => String(n).padStart(2, "0");
const hospitalPolicies = Object.freeze({
  permissionFlags: { manageStaff: true, inviteDoctors: true, manageDepartments: true },
  limits: { maxStaff: 25, maxDoctors: 20, maxDepartments: 12 },
});

// Repeatable, non-security scenario randomness. Never use this for credentials, salts, or capabilities.
function generator(seed) {
  let state = seed >>> 0;
  return (max) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 4294967296) * max);
  };
}

function account(uid, name, role, organization, createdAt, extra = {}) {
  return {
    uid, name, role, email: uid.replaceAll("_", ".") + "@example.com",
    password: "Local!Demo8-" + uid, ...(organization && { institutionId: organization }),
    createdAt, updatedAt: createdAt, ...extra,
  };
}

export function organizationFixtureFields(row) {
  if (row.type === "clinic") return {};
  const organizationType = row.type === "laboratory" ? "lab" : row.type || "pharmacy";
  const organizationStatus = row.organizationStatus || (organizationType === "pharmacy"
    ? row.active && row.status === "approved" ? "active" : "pending"
    : row.active && row.verified ? "active" : row.active ? "pending" : "suspended");
  const policy = organizationType === "hospital" && organizationStatus === "active" ? hospitalPolicies : {};
  return { organizationType, organizationStatus, permissionFlags: {}, limits: {}, ...policy };
}

export function buildAdminFixtures(seed = 202608) {
  const random = generator(seed);
  const institutions = [
    ...ORGANIZATION_FIXTURE_HOSPITALS.slice(1).map((hospital, index) => ({
      id: hospital.id, name: `OneMed ${hospital.city} Teaching Hospital (Synthetic)`, type: "hospital",
      licenseNumber: "DEMO8-HOSP-" + hospital.key.toUpperCase(), city: hospital.city, active: true, verified: true,
      contactEmail: `hospital.${hospital.key}@example.com`, address: "Synthetic training district",
      createdAt: stamp(index * 2 - 2), updatedAt: stamp(0),
    })),
    {
      id: "demo8_lab_suspended", name: "OneMed Training Laboratory (Suspended)", type: "laboratory",
      licenseNumber: "DEMO8-LAB-01", city: "Giza", active: false, verified: true,
      organizationStatus: "suspended", contactEmail: "training.lab@example.com", address: "Synthetic training district",
      createdAt: stamp(1), updatedAt: stamp(5, 12),
    },
  ];
  const users = [], doctors = [], patients = [], subjects = [];
  const rows = [];
  const put = (kind, id, value) => rows.push([kind, id, value]);
  const audit = [];
  for (const hospital of ORGANIZATION_FIXTURE_HOSPITALS) {
    if (hospital.adminId !== "user_hospital_admin") users.push(account(
      hospital.adminId, `${hospital.city} Training Administrator`, "hospital_admin", hospital.id, stamp(0),
      { organizationAdmin: true },
    ));

    const providers = [
      ...(hospital.key === "alx" ? [{ uid: "user_doctor_1", name: "Dr. Karim Hassan" }] : []),
    ];
    for (let index = 0; index < 2; index += 1) {
      const specialty = index === 0 ? "Internal Medicine" : "General Practice";
      const deptId = `demo8_dept_${hospital.key}_${index + 1}`;
      put("hospitalDepartments", deptId, {
        hospitalId: hospital.id, name: specialty, active: true, createdAt: stamp(0), updatedAt: stamp(0),
      });
      const uid = `demo8_doctor_${hospital.key}_${index + 1}`;
      const inactive = hospital.key === "alx" && index === 1;
      const profile = account(uid, `Dr. Training ${hospital.city} ${index + 1}`, "doctor", hospital.id,
        stamp(0), { status: inactive ? "inactive" : "active" });
      users.push(profile);
      doctors.push({ uid, institutionId: hospital.id, city: hospital.city, specialty, departmentId: deptId,
        licenseNumber: `DEMO8-DOC-${hospital.key}-${index + 1}`, verified: true, active: !inactive,
        createdAt: stamp(0), updatedAt: inactive ? stamp(5, 10) : stamp(0) });
      if (!inactive) providers.push(profile);
    }

    for (let index = 0; index < hospital.size; index += 1) {
      const uid = `demo8_patient_${hospital.key}_${pad(index + 1)}`;
      const joined = index < Math.ceil(hospital.size * 0.66) ? 0
        : index < Math.ceil(hospital.size * 0.82) ? 2 : index < hospital.size - 2 ? 4 : 5;
      const createdAt = stamp(joined);
      const name = `Training Patient ${hospital.city} ${pad(index + 1)}`;
      const doctor = providers[index % providers.length];
      const dateOfBirth = `${index < 7 ? 1988 + random(9) : index % 5 === 0 ? 2009 : 1950 + random(14)}-${pad(1 + random(12))}-15`;
      const gender = index % 2 === 0 ? "female" : "male";
      const chronicDiseases = index < 6 ? ["Hypertension"] : index === hospital.size - 1 ? ["Asthma"] : [];
      users.push(account(uid, name, "patient", null, createdAt));
      patients.push({ uid, name, city: hospital.city, dateOfBirth, gender, chronicDiseases,
        bloodGroup: index % 2 ? "A+" : "O+", allergies: [], activeMedications: [],
        createdAt, updatedAt: createdAt });
      const recentDay = 2 + index % 8;
      const consented = index < hospital.size - 2;
      const lastVisitAt = consented ? stamp(5, recentDay) : null;
      const relation = { hospitalId: hospital.id, patientId: uid, doctorId: doctor.uid, state: "active",
        createdAt, updatedAt: lastVisitAt ?? createdAt, lastVisitAt };
      put("hospitalEnrollments", `demo8_enrollment_${uid}`, { ...relation, patientAgreed: true });
      if (index % 3 === 0) put("hospitalCareRelationships", `demo8_care_${uid}`, { ...relation, hospitalAttributed: true });

      // Explicit consent is separate from roster membership. Some patients have no records consent.
      if (index < hospital.size - 2) {
        for (const [type, granteeId, scope] of [
          ["institution", hospital.id, ["records"]], ["doctor", doctor.uid, ["demographics", "records", "prescriptions"]],
        ]) put("consents", `demo8_grant_${type}_${uid}`, {
          patientId: uid, institutionId: hospital.id, granteeType: type, granteeId, scope,
          purpose: "Synthetic care coordination", status: "active", grantedAt: createdAt,
          expiresAt: "2031-01-01T00:00:00.000Z", revokedAt: null, createdAt, updatedAt: createdAt,
        });
      }
      subjects.push({ uid, name, hospital, doctor, joined, createdAt, recentDay, index, consented });
    }
  }

  const pharmacyStaff = [
    { institutionId: "pharm_city", name: "City Central Care", uid: "demo8_pharmacy_alx" },
    { institutionId: "pharm_maadi", name: "Maadi Demo Pharmacy", uid: "demo8_pharmacy_cai" },
  ];
  for (const staff of pharmacyStaff) users.push(account(
    staff.uid, `Training Desk ${staff.name}`, "pharmacy", staff.institutionId, stamp(0), { organizationAdmin: true },
  ));
  const { wearablePatients } = buildAdminActivity({ subjects, pharmacyStaff, put, audit, random, stamp });
  const dailyUsers = [
    ...subjects.filter(subject => subject.index < 3).map(({ uid }) => ({ uid, role: "patient" })),
    ...users.filter(user => user.role !== "patient" && user.status !== "inactive"),
    { uid: "user_admin", role: "admin" }, { uid: "user_hospital_admin", role: "hospital_admin" },
    { uid: "user_doctor_1", role: "doctor" }, { uid: "user_lab_staff", role: "lab_staff" },
  ];
  for (const [index, { uid, role }] of dailyUsers.entries()) {
    audit.push({ id: "demo8_daily_login_" + index, createdAt: stamp(5, 15, 10), actorId: uid,
      actorRole: role, action: "login_success", resourceType: "auth" });
  }
  for (let month = 0; month < 6; month += 1) {
    audit.push({ id: "demo8_unattributed_login_" + month, createdAt: stamp(month, 2, 8),
      action: "login_failed", resourceType: "auth" });
  }
  return { institutions, users, doctors, patients, rows, audit, wearablePatients };
}
