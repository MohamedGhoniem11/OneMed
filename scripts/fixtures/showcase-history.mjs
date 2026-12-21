import { ASSIGNMENT_STATE, ORDER_STATUS as STATE } from "../../src/constants/pharmacy-order.js";
import { EXTRACTION_STATUS, PRESCRIPTION_STATUS } from "../../src/schemas/prescription.schema.js";
import { orderConversation } from "../../src/services/order-conversation.js";
import { PLACES, dual, ref } from "./showcase-people.mjs";

const after = (stamp, minutes) => new Date(Date.parse(stamp) + minutes * 60000).toISOString();
const result = (name, value, unit, low, high) => ({
  name, value, unit, ...(low === undefined ? {} : {
    referenceLow: low, referenceHigh: high, flag: value < low ? "low" : value > high ? "high" : "normal",
  }),
});
const received = (sender, patientId) => sender === patientId ? "patient" : "staff";
function writeThread(put, id, data, lines) {
  const count = { patient: 0, staff: 0 };
  let latest;
  for (const [i, [senderId, text, sentAt]] of lines.entries()) {
    const msgId = id + "_m" + (i + 1);
    put("messages", msgId, { conversationId: id, senderId, text, sentAt, type: "text", createdAt: sentAt,
      ...(data.institutionId ? { institutionId: data.institutionId } : {}) });
    count[received(senderId, data.patientId)]++;
    latest = { lastId: msgId, lastMessage: text.slice(0, 120), updatedAt: sentAt };
  }
  put("conversations", id, { ...data, sentByPatient: count.patient, sentByStaff: count.staff,
    receipts: [], hiddenFor: [], ...latest });
}

export function addCaseHistory({ put, at, subjects }) {
  const clinicVisit = dual("Outpatient follow-up", "متابعة بالعيادة الخارجية");
  const vitals = dual("Seated vital signs", "العلامات الحيوية أثناء الجلوس");
  const obs = (s, id, day, type, title, summary, values = [], options = {}) => {
    const isLab = type === "lab";
    const observedAt = at(day, options.hour ?? (isLab ? 8 : 10), options.minute ?? 0);
    const createdAt = after(observedAt, isLab ? 90 : 12);
    const uploadedBy = isLab ? ref("mazen") : s.physician.uid;
    put("records", ref(id + "_" + s.slug), {
      patientId: s.uid, institutionId: isLab ? PLACES.lab : s.hospital.id,
      type, title, summary, data: { values }, uploadedBy, reviewedBy: uploadedBy,
      status: values.some(v => v.flag && v.flag !== "normal") ? "abnormal"
        : values.length && values.every(v => v.flag === "normal") ? "normal" : "unknown",
      source: isLab ? "lab_upload" : "clinic", sourceFormat: "manual", lifecycle: "accessible", reviewed: true,
      observedAt, createdAt, publishedAt: createdAt, updatedAt: createdAt,
    });
  };
  const primary = subjects[0];
  for (const [i, [day, a1c, glucose, sys, dia, pulse]] of [
    [190, 7.4, 131, 125, 79, 77], [96, 6.9, 119, 122, 76, 74], [3, 7.1, 124, 121, 78, 76],
  ].entries()) {
    obs(primary, "sugar_" + i, day, "lab", dual("Fasting sample and HbA1c", "عينة صائمة وهيموجلوبين سكري"),
      dual("Venous sample collected at the laboratory.", "سُحبت العينة الوريدية في المعمل."),
      [result("HbA1c", a1c, "%", 4.0, 5.6), result("Glucose, Fasting", glucose, "mg/dL", 70, 100)]);
    obs(primary, "seated_" + i, day, "vital", vitals, dual("Same-visit cuff and pulse measurements.", "قيس الضغط والنبض في الزيارة نفسها."),
      [result("Systolic", sys, "mmHg"), result("Diastolic", dia, "mmHg"), result("Heart Rate", pulse, "bpm")],
      { hour: 9, minute: 45 });
    obs(primary, "visit_" + i, day, "visit", clinicVisit, dual("Blood results and the home monitoring log were reviewed.",
      "رُوجعت نتائج التحاليل وسجل القياسات المنزلية."));
  }
  obs(primary, "lipids", 38, "lab", dual("Lipid panel", "تحليل الدهون"), dual("Outpatient lipid report.", "تقرير دهون من المعمل."),
    [result("Total Cholesterol", 186, "mg/dL", 0, 200), result("LDL", 112, "mg/dL", 0, 100), result("HDL", 53, "mg/dL", 40, 90)]);
  obs(primary, "followup_note", 3, "note", dual("Home log discussed", "مراجعة سجل القياسات"),
    dual("Nouran brought her paper log to the follow-up appointment.", "أحضرت نوران سجلها الورقي في موعد المتابعة."), [], { minute: 30 });
  const courseAt = at(190, 10, 30);
  put("medicationCourses", ref("course_nouran"), {
    patientId: primary.uid, institutionId: primary.hospital.id, name: dual("Metformin", "ميتفورمين"),
    status: "active", startDate: courseAt.slice(0, 10), endDate: null, documented: true, recordedAt: courseAt,
  });

  for (const s of subjects.slice(1).filter(p => !p.enrollmentOnly)) {
    const { i, lastVisitDay } = s;
    const day = 62 + 3 * i;
    obs(s, "intake", day, "visit", dual("Initial outpatient appointment", "موعد العيادة الأول"),
      dual("History and current medicines recorded at intake.", "سُجل التاريخ المرضي والأدوية الحالية عند الاستقبال."));
    obs(s, "review", lastVisitDay, "visit", clinicVisit, dual("The interval history was reviewed.", "رُوجعت المستجدات منذ الزيارة السابقة."));
    obs(s, "vitals", lastVisitDay, "vital", vitals, dual("Clinic measurements recorded before the appointment.", "قياسات مسجلة قبل دخول العيادة."),
      [result("Systolic", 111 + i % 17, "mmHg"), result("Diastolic", 68 + i % 12, "mmHg"),
        result("Heart Rate", 65 + (i * 3) % 18, "bpm")], { hour: 9, minute: 40 });
    if (s.hasLab) obs(s, "hgb", lastVisitDay + 1, "lab", dual("Haemoglobin result", "نتيجة الهيموجلوبين"),
      dual("Venous sample; result reviewed by the reporting lab.", "عينة وريدية راجع المعمل نتيجتها."),
      [result("Hemoglobin", Number((12.7 + (i % 4) * 0.3).toFixed(1)), "g/dL", 12, 16)]);
  }
  // An unreviewed transcription stays in recordDrafts: it must never appear
  // alongside published measurements, or imply there is a downloadable scan.
  const labPatient = subjects[2];
  put("recordDrafts", ref("lab_hold_hanan"), {
    patientId: labPatient.uid, institutionId: PLACES.lab, type: "lab",
    title: dual("Second reading awaiting review", "قراءة ثانية بانتظار المراجعة"),
    summary: dual("The specimen date needs confirmation.", "تاريخ سحب العينة يحتاج إلى تأكيد."),
    data: { values: [result("Hemoglobin", 13.2, "g/dL", 12, 16)] }, status: "needs_review", lifecycle: "manual_review",
    sourceFormat: "text", source: "lab_upload", reviewed: false, observedAt: null, uploadedBy: ref("mazen"),
    createdAt: at(0, 9), updatedAt: at(0, 9),
  });

  const id = ref("thread_nouran_farida");
  writeThread(put, id, { role: "doctor", patientId: primary.uid, otherUserId: primary.physician.uid,
    institutionId: primary.hospital.id, createdAt: at(5, 12), updatedAt: at(5, 12) }, [
    [primary.uid, "هجيب دفتر القياسات معايا في زيارة المتابعة.", at(5, 12)],
    [primary.physician.uid, "شكرًا يا نوران، نراجعه مع بعض وقت الزيارة.", at(5, 12, 28)],
  ]);
}

const supplies = {
  strips: [dual("Glucose test strips", "شرائط قياس السكر"), "One strip", "With each recorded check", "30 days"],
  lancets: [dual("Single-use lancets", "مشارط وخز أحادية الاستخدام"), "One lancet", "With each recorded check", "30 days"],
  cream: [dual("Fragrance-free emollient", "مرطّب خالٍ من العطور"), "One pack", "Per recorded skin-care plan", "14 days"],
  dressing: [dual("Non-adherent dressing pads", "ضمادات غير لاصقة"), "One pack", "Per recorded dressing plan", "7 days"],
  spray: [dual("Isotonic saline nasal spray", "بخاخ محلول ملحي متعادل"), "One bottle", "Per recorded visit plan", "10 days"],
};
export function addCommunityOrders({ put, at, subjects, orgs, actors }) {
  function order(s, key, day, itemKey, pharmacyId, staffId, state) {
    const id = ref("rx_" + key);
    const [name, dose, frequency, duration] = supplies[itemKey];
    const date = at(day, 10, 35), confirmedAt = after(date, 5);
    const assignedAt = after(confirmedAt, 20);
    const rx = { patientId: s.uid, doctorId: s.physician.uid, institutionId: s.hospital.id,
      patientName: s.name, doctorName: s.physician.name, items: [{ name, dose, frequency, duration }],
      source: "manual", status: PRESCRIPTION_STATUS.CONFIRMED, extractionStatus: EXTRACTION_STATUS.CONFIRMED,
      date, createdAt: date, confirmedAt, updatedAt: confirmedAt, orderStatus: null,
      pharmacyId: null, pharmacyName: null, currentAssignmentId: null, conversationId: null };
    if (!state) { put("prescriptions", id, rx); return; }
    const assignmentId = ref("assign_" + key);
    const thread = orderConversation({ id: ref("thread_" + key), orderId: id, assignmentId,
      patientId: s.uid, pharmacyId, now: assignedAt });
    const lines = [[s.uid, "ممكن أعرف حالة طلبي؟", after(assignedAt, 10)]];
    if (state !== STATE.RECEIVED) lines.push([staffId,
      state === STATE.READY ? "طلبك جاهز للاستلام من الصيدلية." : "وصل الطلب وسنحدّث الحالة هنا.",
      after(assignedAt, 35)]);
    writeThread(put, thread.id, thread.data, lines);
    const updatedAt = state === STATE.RECEIVED ? assignedAt : after(assignedAt, state === STATE.READY ? 33 : 240);
    put("pharmacyAssignments", assignmentId, {
      orderId: id, patientId: s.uid, pharmacyId, conversationId: thread.id, state: ASSIGNMENT_STATE.CURRENT,
      orderStatus: state, assignedAt, updatedAt,
      ...(state === STATE.CANCELLED ? { cancelledAt: updatedAt, cancellationReason: dual("Item out of stock", "الصنف غير متوفر") } : {}),
    });
    put("prescriptions", id, { ...rx, orderStatus: state, currentAssignmentId: assignmentId,
      conversationId: thread.id, pharmacyId, pharmacyName: orgs[pharmacyId].name, updatedAt });
  }
  const primary = subjects[0];
  order(primary, "nouran_open", 3, "strips", null, null, null);
  order(primary, "nouran_pickup", 3, "lancets", PLACES.quay, ref("reem"), STATE.READY);
  order(primary, "nouran_history", 96, "strips", PLACES.seedling, ref("fady"), STATE.COMPLETED);
  const stages = [STATE.RECEIVED, STATE.PREPARING, STATE.VERIFYING, STATE.HANDED_OVER, STATE.COMPLETED, STATE.CANCELLED, null];
  const items = ["cream", "dressing", "spray"];
  for (const s of subjects.slice(1).filter(p => p.full)) {
    const staff = actors[ref(s.site === "garden" ? "soha" : "reem")];
    order(s, s.slug, s.lastVisitDay, items[(s.i - 1) % items.length], staff.institutionId, staff.uid, stages[(s.i - 1) % stages.length]);
  }
  const notes = [
    ["nouran_rx", primary.uid, "prescription", "Prescription available", "روشتة جديدة متاحة", 3, 10, 40],
    ["nouran_pickup", primary.uid, "message", "New order message", "رسالة جديدة بخصوص الطلب", 3, 11, 35],
    ["lab_review", ref("mazen"), "system", "An entry awaits review", "هناك نتيجة بانتظار المراجعة", 0, 9, 1],
  ];
  for (const [id, userId, type, en, ar, day, hour, minute] of notes) put("notifications", ref("note_" + id), {
    userId, type, title: dual(en, ar), body: dual("Open your OneMed workspace.", "افتح حسابك في ون ميد."),
    read: id === "nouran_rx", createdAt: at(day, hour, minute),
  });
}
