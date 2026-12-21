import { createHash } from "node:crypto";
import { EXTRACTION_STATUS, PRESCRIPTION_STATUS } from "../../src/schemas/prescription.schema.js";
import { DOMAIN, PLACES, dual, ref } from "./showcase-people.mjs";

const profileFacts = Object.freeze({
  nouran: {
    bloodGroup: "O+", allergies: [dual("Penicillin", "بنسلين")],
    chronicDiseases: [dual("Type 2 diabetes", "السكري من النوع الثاني")],
    activeMedications: [dual("Metformin", "ميتفورمين")],
  },
  ramy: {
    allergies: [dual("Latex", "لاتكس")], chronicDiseases: [dual("Eczema", "الإكزيما")],
  },
  hanan: {
    bloodGroup: "A+", chronicDiseases: [dual("Hypertension", "ارتفاع ضغط الدم")],
    activeMedications: [dual("Amlodipine", "أملوديبين")],
  },
  nermine: {
    bloodGroup: "B+", allergies: [dual("Peanuts", "فول سوداني")],
    chronicDiseases: [dual("Asthma", "الربو")],
    activeMedications: [dual("Salbutamol", "سالبوتامول")],
  },
  lamia: {
    bloodGroup: "AB-", allergies: [dual("Shellfish", "محاريات")],
  },
});

// Ages, allergies and medicines are authored synthetic examples, never inferred
// from vital signs, registration details or a pharmacy fulfillment state.
export const showcasePatientFacts = slug => structuredClone({
  chronicDiseases: [], allergies: [], activeMedications: [], ...profileFacts[slug],
});

export function addShowcaseClinicalExamples({ put, at, actors, subjects }) {
  const example = (slug, key, name, status, firstDay, lastDay = null) => {
    const person = subjects.find(subject => subject.slug === slug);
    const start = at(firstDay, 10, 30);
    const end = lastDay === null ? null : at(lastDay, 11);
    const recordedAt = end ?? start;
    put("medicationCourses", ref("course_" + key), {
      patientId: person.uid, institutionId: person.hospital.id, name, status, documented: true,
      recordedBy: person.physician.uid, startDate: start.slice(0, 10), endDate: end?.slice(0, 10) ?? null,
      createdAt: start, recordedAt, updatedAt: recordedAt,
    });
  };
  example("ramy", "ramy_past", dual("Cetirizine", "سيتريزين"), "past", 65, 51);
  example("hanan", "hanan_current", dual("Amlodipine", "أملوديبين"), "active", 60);
  example("nermine", "nermine_current", dual("Salbutamol", "سالبوتامول"), "active", 45);

  const primary = subjects[0];
  const rxAt = at(1, 10, 5);
  // A draft demonstrates the doctor's private workflow without claiming a scan,
  // creating a fulfillment order, or recommending a drug to a responder.
  put("prescriptions", ref("rx_nouran_unpublished"), {
    patientId: primary.uid, doctorId: primary.physician.uid, institutionId: primary.hospital.id,
    patientName: primary.name, doctorName: primary.physician.name, status: PRESCRIPTION_STATUS.PENDING,
    extractionStatus: EXTRACTION_STATUS.EXTRACTED, source: "extracted",
    items: [{ name: dual("Glucose test strips", "شرائط قياس السكر") }],
    notes: dual("Awaiting prescriber review.", "في انتظار مراجعة الطبيب."),
    date: rxAt, createdAt: rxAt, updatedAt: rxAt, orderStatus: null,
    pharmacyId: null, pharmacyName: null, currentAssignmentId: null, conversationId: null,
  });

  // Each clarification is an appended note from the actual fictional source
  // author. The underlying records, measured values and review state stay intact.
  const note = (recordId, who, text, createdAt) => {
    const author = actors[ref(who)];
    const fixtureClientId = "58bc33f5-10d8-4ed5-8089-a2e125274f30";
    const id = createHash("sha256").update(JSON.stringify([recordId, author.uid, fixtureClientId])).digest("hex");
    put("recordClarifications", id, {
      recordId, patientId: primary.uid, authorId: author.uid, authorRole: author.role,
      authorName: author.name, authorNameEn: author.nameEn, authorNameAr: author.nameAr,
      institutionId: author.institutionId, text, createdAt,
    });
  };
  note(ref("followup_note_nouran"), "farida",
    dual("The paper home log was reviewed at the visit. Its readings were not transcribed into this note.",
      "تمت مراجعة سجل المنزل الورقي في الزيارة. لم تُنقل قراءاته إلى هذه الملاحظة."), at(2, 10));
  note(ref("sugar_2_nouran"), "mazen",
    dual("The date and time shown are for collection, not for report entry.",
      "التاريخ والوقت المعروضان يخصان جمع العينة وليس إدخال التقرير."), at(2, 9));

  // In-app messages only; sign-in and clinical actions write their own genuine audit
  // history. Do not fabricate provider availability, external messages or delivery.
  const alert = (key, who, topic, title, body, stamp, read = false) => put("notifications", ref("note_" + key), {
    userId: actors[ref(who)].uid, type: topic, title, body, read, createdAt: stamp,
  });
  alert("staff_review", "tarek", "system", dual("Staff requests ready for review", "طلبات موظفين للمراجعة"),
    dual("Open the registration queue.", "افتح قائمة طلبات التسجيل."), at(1, 9, 1));
  alert("pharmacy_order", "reem", "system", dual("Open the pharmacy inbox", "افتح صندوق طلبات الصيدلية"),
    dual("Check remaining pickup orders.", "راجع طلبات الاستلام المتبقية."), at(1, 10));
  alert("hospital_roster", "hala", "system", dual("Hospital roster updated", "تم تحديث قائمة المستشفى"),
    dual("Review the hospital workspace.", "راجع مساحة عمل المستشفى."), at(2, 9), true);
  alert("clinician_review", "farida", "system", dual("Review your follow-up list", "راجع قائمة المتابعة"),
    dual("Open your OneMed workspace.", "افتح مساحة عملك على ون ميد."), at(3, 11));
}

export function addShowcaseStaffRequests({ put, at, actors, orgs }) {
  const admin = actors[ref("tarek")].uid;
  const request = (key, role, nameEn, nameAr, email, workTitle, {
    organizationId = null, facility = null, status = "pending", submittedDays = 3, reviewedDays, reason = null,
  } = {}) => put("staffRegistrationRequests", ref("request_" + key), {
    role, nameEn, nameAr, email, workTitle, organizationId,
    organizationName: facility?.name ?? orgs[organizationId]?.name ?? "",
    facility, status, reason, createdAt: at(submittedDays, 10), expiresAt: at(submittedDays - 30, 10),
    ...(reviewedDays === undefined ? {} : { reviewedAt: at(reviewedDays, 12), reviewedBy: admin }),
  });
  request("lab_join", "lab_staff", "Heba Badr", "هبة بدر", "heba.badr@" + DOMAIN,
    dual("Laboratory technologist", "أخصائية مختبر"),
    { organizationId: PLACES.lab, submittedDays: 2 });
  request("pharmacy_open", "pharmacy", "Amira Sherif", "أميرة شريف", "amira.sherif@" + DOMAIN,
    dual("Pharmacy supervisor", "مشرفة الصيدلية"), {
      submittedDays: 1,
      facility: {
        name: "OneMed Smouha Pharmacy", nameEn: "OneMed Smouha Pharmacy", nameAr: "صيدلية ون ميد سموحة",
        city: "Alexandria", address: "Smouha / سموحة", licenseNumber: "FIXTURE-NEW-PHARMACY-01",
        hours: "10:00 - 21:00",
      },
    });
  const member = actors[ref("dina")];
  // This is a completed historical decision for the already-authored demo
  // member. No invitation, status receipt or activation credential is seeded.
  request("hospital_approved", member.role, member.nameEn, member.nameAr, member.email,
    member.workTitle, { organizationId: PLACES.garden, status: "approved", submittedDays: 11, reviewedDays: 9 });
  request("pharmacy_declined", "pharmacy", "Nadia Aly", "نادية علي", "nadia.aly@" + DOMAIN,
    dual("Pharmacist", "صيدلانية"), {
      organizationId: PLACES.quay, status: "declined", submittedDays: 14, reviewedDays: 8,
      reason: dual("The branch affiliation could not be verified.", "تعذر التحقق من الانتماء للفرع."),
    });
}
