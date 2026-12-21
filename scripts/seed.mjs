import { ASSIGNMENT_STATE, ORDER_STATUS } from "../src/constants/pharmacy-order.js";
import { EXTRACTION_STATUS, PRESCRIPTION_STATUS } from "../src/schemas/prescription.schema.js";
import { orderConversation } from "../src/services/order-conversation.js";
import { FIRST_AID_GUIDELINES } from "../src/data/first-aid-guidelines.js";
import { prepareGuidelineRows } from "./seed-guidelines.mjs";
import { buildAdminFixtures, organizationFixtureFields } from "./seed-admin-fixtures.mjs";
import { seedAdminInvitation } from "./seed-admin-invite.mjs";
import { buildDashboardFixtures } from "./seed-dashboard-fixtures.mjs";

/**
 * Idempotent synthetic dataset (R82, M1 acceptance).
 *
 * Populates the local store with fictional institutions, accounts for six roles,
 * patients with longitudinal clinical data, consents that let each staff role
 * perform its job, prescriptions in every fulfillment state, messages and the
 * first-aid KB with deterministic local embeddings. Every value is invented;
 * no real patient data is used. Repeat before starting the API: stable IDs skip
 * existing records, and passwords and capability links are never rotated.
 *
 * These accounts are for local evaluation only. Never use them in production.
 */

const SYNTHETIC = {
  institutions: [
    {
      id: "inst_alexandria_main",
      name: "Alexandria Main University Hospital",
      type: "hospital",
      licenseNumber: "HOSP-ALX-001",
      city: "Alexandria",
      address: "El Chatby, Alexandria",
      contactEmail: "contact@alexmain.example",
      contactPhone: "0223334455",
      verified: true,
      active: true,
    },
    {
      id: "inst_alexandria_lab",
      name: "Alexandria Central Laboratory",
      type: "laboratory",
      licenseNumber: "LAB-ALX-002",
      city: "Alexandria",
      address: "Smouha, Alexandria",
      contactEmail: "contact@alexlab.example",
      contactPhone: "0225556677",
      verified: true,
      active: true,
    },
    {
      id: "inst_nasr_clinic",
      name: "Nasr City Medical Center",
      type: "clinic",
      licenseNumber: "CLIN-CAI-003",
      city: "Cairo",
      address: "Nasr City, Cairo",
      contactEmail: "contact@nasrcity.example",
      contactPhone: "0227778899",
      verified: true,
      active: true,
    },
    {
      id: "inst_nile_diagnostics",
      name: "Nile Diagnostics Center",
      type: "laboratory",
      licenseNumber: "LAB-CAI-004",
      city: "Giza",
      address: "6th of October City, Giza",
      contactEmail: "contact@niledx.example",
      contactPhone: "0233331122",
      verified: false,
      active: true,
    },
    {
      id: "inst_damia_hospital",
      name: "Damietta General Hospital",
      type: "hospital",
      licenseNumber: "HOSP-DAM-005",
      city: "Damietta",
      address: "Corniche El Nil, Damietta",
      contactEmail: "contact@damietta.example",
      contactPhone: "0572223344",
      verified: false,
      active: true,
    },
  ],
  users: [
    {
      uid: "user_patient_1",
      name: "Mona Ali Hassan",
      email: "mona.patient@example.com",
      password: "Demo!onemed1",
      role: "patient",
      phone: "01012345678",
    },
    {
      uid: "user_patient_2",
      name: "Youssef Karim Adel",
      email: "youssef.patient@example.com",
      password: "Demo!onemed2",
      role: "patient",
      phone: "01122334455",
    },
    {
      uid: "user_patient_3",
      name: "Salma Mostafa Reda",
      email: "salma.patient@example.com",
      password: "Demo!onemed3",
      role: "patient",
      phone: "01233445566",
    },
    {
      uid: "user_patient_4",
      name: "Ahmed Farouk Nabil",
      email: "ahmed.patient@example.com",
      password: "Demo!onemed4",
      role: "patient",
      phone: "01044556677",
    },
    {
      uid: "user_patient_5",
      name: "Fatma El-Sayed Gomaa",
      email: "fatma.patient@example.com",
      password: "Demo!onemed5",
      role: "patient",
      phone: "01155667788",
    },
    {
      uid: "user_patient_6",
      name: "Mohamed Adel Sayed",
      email: "mohamed.patient@example.com",
      password: "Demo!onemed6",
      role: "patient",
      phone: "01266778899",
    },
    {
      uid: "user_doctor_1",
      name: "Dr. Karim Hassan",
      email: "karim.doctor@example.com",
      password: "Demo!onemedD1",
      role: "doctor",
      phone: "01112345678",
      institutionId: "inst_alexandria_main",
    },
    {
      uid: "user_doctor_2",
      name: "Dr. Sherif Azer",
      email: "sherif.doctor@example.com",
      password: "Demo!onemedD2",
      role: "doctor",
      phone: "01333445566",
      institutionId: "inst_nasr_clinic",
    },
    {
      uid: "user_lab_staff",
      name: "Nadia Lab Technician",
      email: "nadia.lab@example.com",
      password: "Demo!onemedL1",
      role: "lab_staff",
      phone: "01234567890",
      institutionId: "inst_alexandria_lab",
    },
    {
      uid: "user_pharmacy",
      name: "Pharmacy Partner Desk",
      email: "pharmacy.desk@example.com",
      password: "Demo!onemedP1",
      role: "pharmacy",
      phone: "01098765432",
      institutionId: "pharm_medica",
    },
    {
      uid: "user_hospital_admin",
      name: "Hany Hospital Administrator",
      email: "hany.admin@example.com",
      password: "Demo!onemedH1",
      role: "hospital_admin",
      phone: "01099887766",
      institutionId: "inst_alexandria_main",
    },
    {
      uid: "user_admin",
      name: "System Administrator",
      email: "admin.onemed@example.com",
      password: "Demo!onemedA1",
      role: "admin",
      phone: "01000000000",
    },
  ],
  patients: [
    {
      uid: "user_patient_1",
      nationalId: "29001011234567",
      dateOfBirth: "1990-01-10",
      gender: "female",
      bloodGroup: "O+",
      city: "Alexandria",
      address: "Sidi Gaber, Alexandria",
      allergies: ["Penicillin"],
      chronicDiseases: ["Type 2 Diabetes"],
      activeMedications: ["Metformin 500mg twice daily"],
      location: { lat: 31.2156, lng: 29.9553 },
    },
    {
      uid: "user_patient_2",
      nationalId: "29505200123456",
      dateOfBirth: "1995-05-20",
      gender: "female",
      bloodGroup: "A+",
      city: "Cairo",
      address: "Nasr City, Cairo",
      allergies: [],
      chronicDiseases: ["Asthma"],
      activeMedications: ["Salbutamol inhaler as needed"],
      location: { lat: 30.0566, lng: 31.3315 },
    },
    {
      uid: "user_patient_3",
      nationalId: "30007150123456",
      dateOfBirth: "2000-07-15",
      gender: "female",
      bloodGroup: "B+",
      city: "Alexandria",
      address: "Smouha, Alexandria",
      allergies: ["Ibuprofen"],
      chronicDiseases: [],
      activeMedications: [],
      location: { lat: 31.2089, lng: 29.9233 },
    },
    {
      uid: "user_patient_4",
      nationalId: "29709111234567",
      dateOfBirth: "1997-09-11",
      gender: "male",
      bloodGroup: "AB+",
      city: "Alexandria",
      address: "Moharam Bek, Alexandria",
      allergies: [],
      chronicDiseases: ["Hypertension"],
      activeMedications: ["Amlodipine 5mg once daily"],
      location: { lat: 31.1988, lng: 29.9188 },
    },
    {
      uid: "user_patient_5",
      nationalId: "29211221234567",
      dateOfBirth: "1992-11-22",
      gender: "female",
      bloodGroup: "O-",
      city: "Cairo",
      address: "Maadi, Cairo",
      allergies: ["Sulfa drugs"],
      chronicDiseases: ["Asthma", "Hypothyroidism"],
      activeMedications: ["Levothyroxine 50mcg once daily"],
      location: { lat: 29.9689, lng: 31.2757 },
    },
    {
      uid: "user_patient_6",
      nationalId: "30203031234567",
      dateOfBirth: "2002-03-03",
      gender: "male",
      bloodGroup: "A-",
      city: "Giza",
      address: "Dokki, Giza",
      allergies: [],
      chronicDiseases: [],
      activeMedications: [],
      location: { lat: 30.0438, lng: 31.2352 },
    },
  ],
  doctors: [
    {
      uid: "user_doctor_1",
      specialty: "Cardiology",
      licenseNumber: "EG-CARD-12345",
      city: "Alexandria",
      clinicName: "Karim Cardiology Clinic",
      clinicAddress: "El Ibrahimiya, Alexandria",
      yearsOfExperience: 10,
      verified: true,
      institutionId: "inst_alexandria_main",
    },
    {
      uid: "user_doctor_2",
      specialty: "Internal Medicine",
      licenseNumber: "EG-INT-54321",
      city: "Cairo",
      clinicName: "Nasr City Medical Center",
      clinicAddress: "Nasr City, Cairo",
      yearsOfExperience: 7,
      verified: true,
      institutionId: "inst_nasr_clinic",
    },
  ],
  pharmacies: [
    {
      id: "pharm_medica",
      institutionId: "pharm_medica",
      licenseNumber: "PH-ALX-001",
      name: "MediCare Plus Pharmacy",
      address: "14 El-Geish Road, Alexandria",
      city: "Alexandria",
      phone: "01098765432",
      location: { lat: 31.201, lng: 29.921 },
      openingHours: "Open 24/7",
      hours: "Open 24/7",
      active: true,
      status: "approved",
      verified: true,
      monthlyFee: 1500,
    },
    {
      id: "pharm_city",
      institutionId: "pharm_city",
      licenseNumber: "PH-ALX-002",
      name: "City Central Care",
      address: "3 Saad Zaghloul Square, Alexandria",
      city: "Alexandria",
      phone: "01234567891",
      location: { lat: 31.198, lng: 29.918 },
      openingHours: "08:00 - 22:00",
      hours: "08:00 - 22:00",
      active: true,
      status: "approved",
      verified: true,
      monthlyFee: 1500,
    },
    {
      id: "pharm_nile",
      institutionId: "pharm_nile",
      licenseNumber: "PH-CAI-003",
      name: "Nile Pharmacy",
      address: "Downtown, Cairo",
      city: "Cairo",
      phone: "01227778899",
      location: { lat: 30.0444, lng: 31.2377 },
      openingHours: "09:00 - 23:00",
      hours: "09:00 - 23:00",
      active: false,
      status: "pending",
      verified: false,
      monthlyFee: 1500,
    },
    {
      id: "pharm_raml", institutionId: "pharm_raml", licenseNumber: "PH-ALX-004",
      name: "Raml Demo Pharmacy", address: "Raml, Alexandria", city: "Alexandria",
      location: { lat: 31.243, lng: 29.979 }, openingHours: "09:00 - 22:00",
      hours: "09:00 - 22:00", active: true, status: "approved", verified: true, monthlyFee: 1500,
    },
    {
      id: "pharm_maadi", institutionId: "pharm_maadi", licenseNumber: "PH-CAI-005",
      name: "Maadi Demo Pharmacy", address: "Maadi, Cairo", city: "Cairo",
      location: { lat: 29.960, lng: 31.256 }, openingHours: "09:00 - 22:00",
      hours: "09:00 - 22:00", active: true, status: "approved", verified: true, monthlyFee: 1500,
    },
    {
      id: "pharm_nasr", institutionId: "pharm_nasr", licenseNumber: "PH-CAI-006",
      name: "Nasr City Demo Pharmacy", address: "Nasr City, Cairo", city: "Cairo",
      location: { lat: 30.058, lng: 31.337 }, openingHours: "08:00 - 23:00",
      hours: "08:00 - 23:00", active: true, status: "approved", verified: true, monthlyFee: 1500,
    },
  ],
  prescriptions: [
    {
      id: "rx_demo_1",
      doctorId: "user_doctor_1",
      patientId: "user_patient_1",
      diagnosis: "Type 2 Diabetes follow-up",
      items: [
        { name: "Metformin", dose: "500mg", frequency: "twice daily", duration: "30 days" },
        { name: "Glimepiride", dose: "1mg", frequency: "once daily", duration: "30 days" },
      ],
      status: PRESCRIPTION_STATUS.CONFIRMED,
      orderStatus: ORDER_STATUS.READY,
      date: "2026-02-20T10:00:00.000Z",
    },
    {
      id: "rx_syn_2",
      doctorId: "user_doctor_2",
      patientId: "user_patient_2",
      diagnosis: "Asthma follow-up",
      items: [{ name: "Salbutamol", dose: "100mcg", frequency: "as needed", duration: "30 days" }],
      status: PRESCRIPTION_STATUS.CONFIRMED,
      orderStatus: ORDER_STATUS.RECEIVED,
      date: "2026-03-02T10:00:00.000Z",
    },
    {
      id: "rx_syn_3",
      doctorId: "user_doctor_1",
      patientId: "user_patient_4",
      diagnosis: "Hypertension review",
      items: [{ name: "Amlodipine", dose: "5mg", frequency: "once daily", duration: "30 days" }],
      status: PRESCRIPTION_STATUS.CONFIRMED,
      date: "2026-03-08T10:00:00.000Z",
    },
    {
      id: "rx_syn_4",
      doctorId: "user_doctor_2",
      patientId: "user_patient_5",
      diagnosis: "Thyroid review",
      items: [{ name: "Levothyroxine", dose: "50mcg", frequency: "once daily", duration: "60 days" }],
      status: PRESCRIPTION_STATUS.CONFIRMED,
      date: "2026-03-12T10:00:00.000Z",
    },
    {
      id: "rx_syn_5",
      doctorId: "user_doctor_2",
      patientId: "user_patient_2",
      diagnosis: "Respiratory follow-up",
      items: [{ name: "Salbutamol", dose: "100mcg", frequency: "as needed", duration: "30 days" }],
      status: PRESCRIPTION_STATUS.CONFIRMED,
      date: "2026-03-26T10:00:00.000Z",
    },
    {
      id: "rx_demo_unassigned",
      doctorId: "user_doctor_1",
      patientId: "user_patient_1",
      items: [{ name: "Metformin", dosage: "500mg", frequency: "BID", duration: "30 days" }],
      status: PRESCRIPTION_STATUS.CONFIRMED,
      date: "2026-06-20T10:00:00.000Z",
    },
    {
      id: "rx_demo_fulfilled",
      doctorId: "user_doctor_1",
      patientId: "user_patient_1",
      diagnosis: "Routine follow-up",
      items: [{ name: "Metformin", dosage: "500mg", frequency: "BID", duration: "30 days" }],
      status: PRESCRIPTION_STATUS.CONFIRMED,
      orderStatus: ORDER_STATUS.COMPLETED,
      date: "2026-05-20T10:00:00.000Z",
    },
  ],
  records: [
    {
      id: "rec_lab_1",
      patientId: "user_patient_1",
      institutionId: "inst_alexandria_lab",
      type: "lab",
      title: "HbA1c and lipid panel",
      summary: "HbA1c 7.2%, LDL 130 mg/dL",
      data: { hba1c: 7.2, ldl: 130, hdl: 45, triglycerides: 160 },
      status: "abnormal",
      observedAt: "2026-01-15T09:00:00.000Z",
      uploadedBy: "user_lab_staff",
      source: "lab_upload",
      confidence: 95,
      reviewed: true,
    },
    {
      id: "rec_vital_1",
      patientId: "user_patient_1",
      institutionId: "inst_alexandria_main",
      type: "vital",
      title: "Blood pressure",
      summary: "128/82 mmHg",
      data: { systolic: 128, diastolic: 82, pulse: 74 },
      status: "normal",
      observedAt: "2026-02-02T09:00:00.000Z",
      uploadedBy: "user_doctor_1",
      source: "clinic",
      reviewed: true,
    },
    {
      id: "rec_lab_2",
      patientId: "user_patient_2",
      institutionId: "inst_alexandria_lab",
      type: "lab",
      title: "Complete blood count",
      summary: "Within normal limits",
      data: { hemoglobin: 13.5, wbc: 6500, platelets: 250000 },
      status: "normal",
      observedAt: "2026-02-10T09:00:00.000Z",
      uploadedBy: "user_lab_staff",
      source: "lab_upload",
      confidence: 96,
      reviewed: true,
    },
  ],
  consents: [
    {
      id: "consent_demo_1",
      patientId: "user_patient_1",
      granteeType: "doctor",
      granteeId: "user_doctor_1",
      scope: ["demographics", "records", "prescriptions", "emergency"],
      purpose: "Cardiology treatment",
      status: "active",
      expiresAt: "2027-01-01T00:00:00.000Z",
    },
    {
      id: "consent_demo_2",
      patientId: "user_patient_1",
      granteeType: "institution",
      granteeId: "inst_alexandria_lab",
      scope: ["records"],
      purpose: "Lab results sharing",
      status: "active",
      expiresAt: "2027-01-01T00:00:00.000Z",
    },
    ...["user_patient_2", "user_patient_5"].map((patientId) => ({
      id: `consent_syn_${patientId}_inst_nasr_clinic`, patientId,
      granteeType: "institution", granteeId: "inst_nasr_clinic", scope: ["records"],
      purpose: "Clinic care coordination", status: "active", expiresAt: "2027-12-31T00:00:00.000Z",
    })),
  ],
};

/**
 * Longitudinal synthetic observations. Ranges are illustrative, documented
 * reference values (see clinical-values.js), not diagnostic thresholds.
 */
const value = (name, numeric, unit, low, high) => ({
  name, value: numeric, unit, referenceLow: low, referenceHigh: high,
  flag: numeric < low ? "low" : numeric > high ? "high" : "normal",
});
const lab = (id, patientId, title, observedAt, values, status = "normal") => ({
  id, patientId, institutionId: "inst_alexandria_lab", type: "lab", title,
  summary: values.map((v) => `${v.name} ${v.value} ${v.unit}`).join(" · "),
  data: { values }, status, observedAt, uploadedBy: "user_lab_staff",
  source: "lab_upload", confidence: 96, reviewed: true,
});
const vital = (id, patientId, systolic, diastolic, pulse, observedAt) => ({
  id, patientId, institutionId: "inst_alexandria_main", type: "vital", title: "Vital signs",
  summary: `${systolic}/${diastolic} mmHg · pulse ${pulse}`,
  data: { values: [
    value("Systolic", systolic, "mmHg", 90, 120),
    value("Diastolic", diastolic, "mmHg", 60, 80),
    { name: "Heart Rate", value: pulse, unit: "bpm", flag: "normal" },
  ] },
  status: systolic > 120 || diastolic > 80 ? "monitor" : "normal",
  observedAt, uploadedBy: "user_doctor_1", source: "clinic", confidence: 99, reviewed: true,
});
const monthly = ["2026-01-20", "2026-02-20", "2026-03-20", "2026-04-20", "2026-05-20", "2026-06-20"];
monthly.forEach((day, i) => {
  const hba1c = [7.8, 7.5, 7.2, 6.9, 6.7, 6.5][i];
  const glucose = [148, 138, 126, 119, 110, 104][i];
  SYNTHETIC.records.push(lab(`rec_syn_hba1c_${i + 1}`, "user_patient_1", "Diabetes follow-up panel",
    `${day}T09:00:00.000Z`, [
      value("HbA1c", hba1c, "%", 4, 5.6),
      value("Glucose, Fasting", glucose, "mg/dL", 70, 100),
      value("Creatinine", 1.0, "mg/dL", 0.6, 1.2),
    ], hba1c > 5.6 ? "abnormal" : "normal"));
  SYNTHETIC.records.push(vital(`rec_syn_vital_${i + 1}`, "user_patient_1",
    [132, 128, 124, 122, 119, 118][i], [84, 82, 80, 79, 77, 76][i], [78, 76, 74, 73, 72, 70][i], `${day}T09:30:00.000Z`));
});
SYNTHETIC.records.push(
  lab("rec_syn_lipid_1", "user_patient_1", "Lipid panel", "2026-06-21T09:00:00.000Z", [
    value("LDL", 118, "mg/dL", 0, 100), value("HDL", 52, "mg/dL", 40, 90),
    value("Total Cholesterol", 192, "mg/dL", 0, 200), value("Triglycerides", 132, "mg/dL", 0, 150),
  ], "abnormal"),
  lab("rec_syn_cbc_1", "user_patient_2", "Complete blood count", "2026-04-12T09:00:00.000Z", [
    value("Hemoglobin", 13.8, "g/dL", 12, 16), value("WBC", 7200, "/µL", 4000, 11000),
    value("Platelets", 268000, "/µL", 150000, 400000),
  ]),
  lab("rec_syn_cbc_2", "user_patient_4", "Complete blood count", "2026-03-18T09:00:00.000Z", [
    value("Hemoglobin", 15.1, "g/dL", 12, 16), value("WBC", 8100, "/µL", 4000, 11000),
  ]),
  lab("rec_syn_thyroid_1", "user_patient_5", "Thyroid function panel", "2026-05-04T09:00:00.000Z", [
    { name: "TSH", value: 4.8, unit: "mIU/L", flag: "high", referenceLow: 0.4, referenceHigh: 4 },
  ], "monitor"),
  lab("rec_syn_review_1", "user_patient_3", "Glucose panel (low confidence)", "2026-06-10T09:00:00.000Z", [
    value("Glucose, Fasting", 92, "mg/dL", 70, 100),
  ], "needs_review"),
  { id: "rec_syn_imaging_1", patientId: "user_patient_1", institutionId: "inst_alexandria_main", type: "imaging",
    title: "Chest X-ray", summary: "No acute findings", status: "normal", observedAt: "2026-05-28T11:00:00.000Z",
    uploadedBy: "user_doctor_1", source: "clinic", confidence: 99, reviewed: true },
  { id: "rec_syn_visit_1", patientId: "user_patient_1", institutionId: "inst_alexandria_main", type: "visit",
    title: "Cardiology consultation", summary: "Follow-up for type 2 diabetes and hypertension", status: "normal",
    observedAt: "2026-05-28T10:00:00.000Z", uploadedBy: "user_doctor_1", source: "clinic", reviewed: true },
  { id: "rec_syn_note_1", patientId: "user_patient_5", institutionId: "inst_nasr_clinic", type: "note",
    title: "Asthma action plan", summary: "Inhaler technique reviewed; avoid known triggers", status: "normal",
    observedAt: "2026-06-02T10:00:00.000Z", uploadedBy: "user_doctor_2", source: "clinic", reviewed: true },
);
// The low-confidence record must appear in the lab verification queue.
const pendingRecord = SYNTHETIC.records.find((r) => r.id === "rec_syn_review_1");
Object.assign(pendingRecord, { confidence: 62, reviewed: false, lifecycle: "manual_review" });

// Consent grants that let each role do its job on the fictional cohort.
function addConsent(grant) {
  if (!SYNTHETIC.consents.some((existing) => existing.patientId === grant.patientId
      && existing.granteeType === grant.granteeType && existing.granteeId === grant.granteeId)) {
    SYNTHETIC.consents.push(grant);
  }
}
for (const patient of SYNTHETIC.patients) {
  for (const doctor of SYNTHETIC.doctors) {
    addConsent({
      id: `consent_syn_${patient.uid}_${doctor.uid}`, patientId: patient.uid,
      granteeType: "doctor", granteeId: doctor.uid,
      scope: ["demographics", "records", "prescriptions", "emergency"],
      purpose: "Continuity of care", status: "active", expiresAt: "2027-12-31T00:00:00.000Z",
    });
  }
  for (const institutionId of ["inst_alexandria_lab", "inst_alexandria_main"]) {
    addConsent({
      id: `consent_syn_${patient.uid}_${institutionId}`, patientId: patient.uid,
      granteeType: "institution", granteeId: institutionId, scope: ["records"],
      purpose: institutionId.includes("lab") ? "Laboratory result sharing" : "Hospital care coordination",
      status: "active", expiresAt: "2027-12-31T00:00:00.000Z",
    });
  }
}

// Notifications and care-team conversations for the dashboard inboxes.
SYNTHETIC.notifications = [
  { id: "syn_notif_1", userId: "user_patient_1", title: "New lab result available", body: "Diabetes follow-up panel · June 2026", type: "lab", read: false, createdAt: "2026-06-20T09:05:00.000Z" },
];
SYNTHETIC.conversations = [
  { id: "syn_conv_1", patientId: "user_patient_1", doctorId: "user_doctor_1", otherUserId: "user_doctor_1", otherName: "Dr. Karim Hassan", role: "doctor", updatedAt: "2026-06-25T12:00:00.000Z" },
  { id: "syn_conv_2", patientId: "user_patient_2", doctorId: "user_doctor_2", otherUserId: "user_doctor_2", otherName: "Dr. Sherif Azer", role: "doctor", updatedAt: "2026-06-24T12:00:00.000Z" },
];
SYNTHETIC.messages = [
  { id: "syn_msg_1", conversationId: "syn_conv_1", senderId: "user_doctor_1", text: "Your June HbA1c is improving. Continue the current plan and we will review again in three months.", sentAt: "2026-06-25T12:00:00.000Z" },
  { id: "syn_msg_2", conversationId: "syn_conv_1", senderId: "user_patient_1", text: "Thank you, doctor. I have been walking every morning.", sentAt: "2026-06-25T12:05:00.000Z" },
  { id: "syn_msg_3", conversationId: "syn_conv_2", senderId: "user_doctor_2", text: "Please bring your inhaler to the next visit so we can check your technique.", sentAt: "2026-06-24T12:00:00.000Z" },
];

for (const thread of SYNTHETIC.conversations) {
  const latest = SYNTHETIC.messages.filter((m) => m.conversationId === thread.id).at(-1);
  thread.lastMessage = latest.text;
  thread.lastId = latest.id;
  thread.updatedAt = latest.sentAt;
  thread.unreadStaff = Number(latest.senderId === thread.patientId);
  thread.unreadPatient = Number(latest.senderId !== thread.patientId);
}


const refused = (message) => Object.assign(new Error(message), { code: "SEED_REFUSED" });

function assertLocalTarget({ isProduction, persistence, authProvider }) {
  if (isProduction || persistence !== "local" || authProvider !== "local") {
    throw refused("Seed refused: only local storage and authentication outside production are supported.");
  }
}

async function seed() {
  const { env } = await import("../src/config/env.js");
  assertLocalTarget(env);
  const [{ getIdp }, { getStore }, { createEmergency, createNfc, emergencyLinks }, { requiresMfa }] =
    await Promise.all([
      import("../src/auth/index.js"),
      import("../src/store/index.js"),
      import("../src/services/token.service.js"),
      import("../src/constants/auth.js"),
    ]);
  const store = getStore();
  const idp = getIdp();
  const now = new Date();
  const adminFixtures = buildAdminFixtures();
  const users = [...SYNTHETIC.users, ...adminFixtures.users];
  const { inspectSeedAudit, seedAdminAudit } = await import("./seed-admin-audit.mjs");
  const addSyntheticHistory = await inspectSeedAudit(store);
  const report = { institutions: 0, users: 0, patients: 0, doctors: 0, pharmacies: 0, prescriptions: 0, records: 0, consents: 0, guidelineChunks: 0, skipped: 0 };
  const demoPatient = "user_patient_1";

  // Check every demo identity before doing any writes. Never repurpose an
  // existing email or ID to grant seed roles or overwrite someone's password.
  const identities = new Map();
  for (const user of users) {
    const [profile, authAtId, authAtEmail] = await Promise.all([
      store.get("users", user.uid),
      store.get("authUsers", user.uid),
      idp.getUserByEmail(user.email),
    ]);
    if ((profile && (profile.email !== user.email || profile.role !== user.role || !authAtId))
        || (authAtId && (authAtId.email !== user.email || (authAtId.claims?.role && authAtId.claims.role !== user.role)))
        || (authAtEmail && authAtEmail.uid !== user.uid)) {
      throw refused("Seed refused: an existing account conflicts with a demo identity. Use a fresh LOCAL_DATA_DIR.");
    }
    identities.set(user.uid, { profile, authAtId });
  }

  for (const institution of [...SYNTHETIC.institutions, ...adminFixtures.institutions]) {
    const existing = await store.get("institutions", institution.id);
    if (existing) { report.skipped += 1; continue; }
    await store.set("institutions", institution.id, { createdAt: now, updatedAt: now, ...institution, ...organizationFixtureFields(institution) });
    report.institutions += 1;
  }

  for (const user of users) {
    const { profile: existingProfile, authAtId } = identities.get(user.uid);
    const { password, ...profile } = user;
    if (!existingProfile) {
      if (!authAtId) {
        await idp.createUser({ uid: user.uid, email: user.email, password, displayName: user.name });
      }
      if (!authAtId?.claims?.role) await idp.setCustomUserClaims(user.uid, { role: user.role });
      if (user.status === "inactive") await store.update("authUsers", user.uid, { disabled: true });
      await store.set("users", user.uid, {
        status: "active",
        createdAt: now, updatedAt: now,
        ...profile,
        ...(user.uid === "user_hospital_admin" ? { organizationAdmin: true } : {}),
        emailVerified: true,
        mfaEnabled: env.mfaEnabled && user.status !== "inactive" && requiresMfa(user.role),
        emergencyContact:
          user.role === "patient"
            ? { name: "Family Contact", phone: "01000000001", relationship: "family" }
            : undefined,
      });
      report.users += 1;
    } else {
      report.skipped += 1;
    }
  }

  // Only deliberate local MFA-on runs enroll fixtures. Never rotate factors.
  if (env.mfaEnabled) {
    const { generateSecret } = await import("otplib");
    for (const user of users.filter((u) => u.status !== "inactive" && requiresMfa(u.role))) {
      if (await store.get("userMfa", user.uid)) { report.skipped += 1; continue; }
      await store.set("userMfa", user.uid, {
        userId: user.uid, secret: generateSecret(), enabled: true,
        createdAt: now, updatedAt: now,
      });
      report.mfa = (report.mfa || 0) + 1;
    }
  }

  for (const patient of [...SYNTHETIC.patients, ...adminFixtures.patients]) {
    const existing = await store.get("patients", patient.uid);
    if (existing) { report.skipped += 1; continue; }
    await store.set("patients", patient.uid, {
      createdAt: now, updatedAt: now,
      ...patient,
      emergencyContacts: [{ name: "Family Contact", phone: "01000000001", relationship: "family" }],
    });
    report.patients += 1;
  }

  for (const doctor of [...SYNTHETIC.doctors, ...adminFixtures.doctors]) {
    const existing = await store.get("doctors", doctor.uid);
    if (existing) { report.skipped += 1; continue; }
    await store.set("doctors", doctor.uid, { createdAt: now, updatedAt: now,
      ...(doctor.uid === "user_doctor_1" ? { departmentId: "demo8_dept_alx_1" } : {}), ...doctor });
    report.doctors += 1;
  }

  for (const pharmacy of SYNTHETIC.pharmacies) {
    const existing = await store.get("pharmacies", pharmacy.id);
    if (existing) { report.skipped += 1; continue; }
    await store.set("pharmacies", pharmacy.id, { ...pharmacy, ...organizationFixtureFields(pharmacy), createdAt: now, updatedAt: now });
    report.pharmacies += 1;
  }

  const assignedPharmacy = SYNTHETIC.pharmacies.find((pharmacy) => pharmacy.id === "pharm_medica");
  for (const row of SYNTHETIC.prescriptions) {
    const existing = await store.get("prescriptions", row.id);
    if (existing) { report.skipped += 1; continue; }
    const pharmacyId = row.orderStatus ? assignedPharmacy.id : null;
    const assignmentId = pharmacyId ? "demo_assignment_" + row.id : null;
    const thread = assignmentId ? orderConversation({
      id: "demo_order_chat_" + row.id, orderId: row.id, assignmentId, pharmacyId, patientId: row.patientId, now,
    }) : null;
    const prescription = {
      ...row,
      doctorName: SYNTHETIC.users.find((u) => u.uid === row.doctorId)?.name || "OneMed clinician",
      patientName: SYNTHETIC.users.find((u) => u.uid === row.patientId)?.name || "Patient",
      status: PRESCRIPTION_STATUS.CONFIRMED,
      extractionStatus: EXTRACTION_STATUS.CONFIRMED,
      source: "manual",
      pharmacyId,
      pharmacyName: pharmacyId ? assignedPharmacy.name : null,
      currentAssignmentId: assignmentId,
      conversationId: thread?.id ?? null,
      orderStatus: row.orderStatus ?? null,
      date: row.date || now,
      createdAt: now,
      updatedAt: now,
    };
    if (!thread) await store.set("prescriptions", row.id, prescription);
    else {
      const assignment = {
        orderId: row.id, patientId: row.patientId, pharmacyId, conversationId: thread.id,
        state: ASSIGNMENT_STATE.CURRENT, orderStatus: row.orderStatus, assignedAt: now, updatedAt: now,
      };
      await store.patchTogether([
        ["prescriptions", row.id], ["pharmacyAssignments", assignmentId], ["conversations", thread.id],
      ], (current, priorAssignment, priorThread) => {
        if (current) return [null, null, null];
        if (priorAssignment || priorThread) throw refused("Seed refused: order fixture IDs conflict. Use a fresh LOCAL_DATA_DIR.");
        return [prescription, assignment, thread.data];
      });
    }
    report.prescriptions += 1;
  }

  for (const record of SYNTHETIC.records) {
    const existing = await store.get("records", record.id);
    if (existing) { report.skipped += 1; continue; }
    await store.set("records", record.id, { ...record, createdAt: now, updatedAt: now });
    report.records += 1;
  }

  for (const consent of SYNTHETIC.consents) {
    const existing = await store.get("consents", consent.id);
    if (existing) { report.skipped += 1; continue; }
    await store.set("consents", consent.id, {
      ...consent,
      grantedAt: now,
      revokedAt: null,
      createdAt: now,
      updatedAt: now,
      expiresAt: consent.expiresAt ? new Date(consent.expiresAt) : null,
    });
    report.consents += 1;
  }

  for (const collection of ["notifications", "conversations", "messages"]) {
    for (const item of SYNTHETIC[collection]) {
      const existing = await store.get(collection, item.id);
      if (existing) { report.skipped += 1; continue; }
      await store.set(collection, item.id, { ...item, createdAt: item.createdAt || item.sentAt || now });
      report[collection] = (report[collection] || 0) + 1;
    }
  }

  // Write additive, deterministic non-secret rows in bounded local batches. Never overwrite edits.
  const additionalRows = [...adminFixtures.rows, ...buildDashboardFixtures()];
  for (let offset = 0; offset < additionalRows.length; offset += 80) {
    const batch = additionalRows.slice(offset, offset + 80);
    await store.patchTogether(batch.map(([collection, id]) => [collection, id]), (...existing) =>
      batch.map(([collection, , row], i) => {
        if (existing[i]) { report.skipped += 1; return null; }
        report[collection] = (report[collection] || 0) + 1;
        return row;
      }));
  }

  const { offlineEmbedding } = await import("../src/services/llm.service.js");
  const guidelineRows = await prepareGuidelineRows(
    FIRST_AID_GUIDELINES, { model: "offline-256", dimensions: 256 },
    async (texts) => texts.map(offlineEmbedding),
  );
  for (const row of guidelineRows) {
    const existing = await store.get("guidelineChunks", row.id);
    if (existing) { report.skipped += 1; continue; }
    await store.set("guidelineChunks", row.id, { ...row, createdAt: now });
    report.guidelineChunks += 1;
  }

  // Seed each capability once. Never persist or print the bearer string.
  const currentLinks = await emergencyLinks(demoPatient);
  if (!currentLinks.qr) {
    await createEmergency({ patientId: demoPatient, issuedBy: "system" });
    report.emergencyQr = 1;
  }
  if (!currentLinks.nfc) {
    await createNfc({ patientId: demoPatient, issuedBy: "system" });
    report.nfc = 1;
  }

  // Additional active links use the real token service and never persist/print raw capabilities.
  // A deliberate revocation in an existing local dataset is not overwritten.
  for (const patientId of adminFixtures.wearablePatients) {
    if (await store.get("wearableAccess", patientId)) continue;
    await createEmergency({ patientId, issuedBy: "system" });
    report.adminWearables = (report.adminWearables || 0) + 1;
  }
  // Do not inject historical observations into a non-empty log.
  if (addSyntheticHistory) report.accessLog = await seedAdminAudit(store, adminFixtures.audit);
  const invites = await seedAdminInvitation(store, idp);
  if (invites) report.accountInvites = invites;
  return report;
}

async function main() {
  try {
    if (process.argv.length > 2) {
      throw refused("Seed refused: cloud seeding and target overrides are not supported.");
    }
    await import("dotenv/config");
    const target = {
      isProduction: process.env.NODE_ENV?.trim().toLowerCase() === "production",
      persistence: process.env.PERSISTENCE?.trim() || "local",
      authProvider: process.env.AUTH_PROVIDER?.trim() || "local",
    };
    assertLocalTarget(target);
    // Do not infer cloud adapters from credentials/emulator variables.
    process.env.PERSISTENCE = target.persistence;
    process.env.AUTH_PROVIDER = target.authProvider;
    const report = await seed();
    console.log("Seed complete:", report);
  } catch (error) {
    console.error(error.code === "SEED_REFUSED"
      ? error.message
      : "Seed failed. Check local storage, local authentication and development mode.");
    process.exitCode = 1;
  }
}

const isDirectRun = process.argv[1] && process.argv[1].replace(/\\/g, "/").endsWith("/scripts/seed.mjs");
if (isDirectRun) main();

export { SYNTHETIC, seed };
export default main;