import { ASSIGNMENT_STATE, ORDER_STATUS } from "../src/constants/pharmacy-order.js";
import { EXTRACTION_STATUS, PRESCRIPTION_STATUS } from "../src/schemas/prescription.schema.js";
import { orderConversation } from "../src/services/order-conversation.js";

const after = (time, minutes) => new Date(Date.parse(time) + minutes * 60_000).toISOString();
const fixtureOrderStates = [null, ORDER_STATUS.RECEIVED, ORDER_STATUS.COMPLETED, ORDER_STATUS.CANCELLED, ORDER_STATUS.READY, ORDER_STATUS.COMPLETED];
const fixtureItem = { name: "Synthetic training item", dosage: "Fixture amount", frequency: "Fixture schedule", duration: "Fixture course" };

function emitMessage(put, id, data) {
  put("messages", id, { ...data, type: "text", createdAt: data.sentAt });
  return { id, ...data };
}

function addFulfillment({ put, rx, pharmacy, index, month, random }) {
  const orderStatus = fixtureOrderStates[(index + month) % fixtureOrderStates.length];
  if (!orderStatus) {
    put("prescriptions", rx.id, { ...rx, pharmacyId: null, pharmacyName: null, conversationId: null,
      currentAssignmentId: null, orderStatus: null });
    return;
  }

  const assignedAt = after(rx.confirmedAt, 60);
  const assignmentId = "demo8_assignment_" + rx.id;
  const thread = orderConversation({
    id: "demo8_pharmacy_thread_" + rx.id, patientId: rx.patientId, pharmacyId: pharmacy.institutionId,
    orderId: rx.id, assignmentId, now: assignedAt,
  });
  const question = emitMessage(put, "demo8_order_question_" + rx.id, {
    conversationId: thread.id, senderId: rx.patientId, senderRole: "patient", text: "Synthetic availability request.",
    sentAt: after(assignedAt, 5 + random(15)),
  });
  const replied = orderStatus !== ORDER_STATUS.RECEIVED;
  const last = replied ? emitMessage(put, "demo8_order_answer_" + rx.id, {
    conversationId: thread.id, senderId: pharmacy.uid, senderRole: "pharmacy", text: "Synthetic availability response.",
    sentAt: after(question.sentAt, 10 + random(100)),
  }) : question;
  const updatedAt = after(last.sentAt, 30);
  put("conversations", thread.id, { ...thread.data,
    updatedAt: last.sentAt, lastMessage: last.text, lastId: last.id, sentByPatient: 1, sentByStaff: Number(replied),
  });
  put("pharmacyAssignments", assignmentId, {
    orderId: rx.id, patientId: rx.patientId, pharmacyId: pharmacy.institutionId, conversationId: thread.id,
    state: ASSIGNMENT_STATE.CURRENT, orderStatus, assignedAt, updatedAt,
    ...(orderStatus === ORDER_STATUS.CANCELLED && { cancelledAt: updatedAt }),
  });
  put("prescriptions", rx.id, { ...rx, updatedAt, pharmacyId: pharmacy.institutionId, pharmacyName: pharmacy.name,
    currentAssignmentId: assignmentId, conversationId: thread.id, orderStatus });
}

export function buildAdminActivity({ subjects, pharmacyStaff, put, audit, random, stamp }) {
  const wearablePatients = [];
  for (const subject of subjects) {
    const { uid, hospital, doctor, name, index, consented, joined, createdAt, recentDay } = subject;
    const institutionId = hospital.id;
    const careThread = "demo8_care_thread_" + uid;
    const careMessages = [];
    const numWearables = hospital.key === "alx" ? 8 : hospital.key === "cai" ? 6 : 3;
    if (index < numWearables) wearablePatients.push(uid);

    for (let month = joined; month < 6; month += 1) {
      const day = month === 5 ? recentDay : 2 + index % 13 + random(3);
      const at = stamp(month, day);
      audit.push({ id: `demo8_login_${uid}_${month}`, createdAt: at, actorRole: "patient", actorId: uid,
        resourceType: "auth", action: "login_success" });
      if (index < numWearables) {
        const qr = month % 2 === 0;
        audit.push(
          { id: `demo8_wearable_issued_${uid}_${month}`, createdAt: after(at, 25), patientId: uid, actorId: uid,
            actorRole: "patient", action: qr ? "emergency_qr_created" : "nfc_issued", resourceType: qr ? "emergency" : "nfc" },
          { id: `demo8_wearable_access_${uid}_${month}`, createdAt: after(at, 65), patientId: uid,
            actorRole: "public", action: qr ? "emergency_page_viewed" : "nfc_scanned", resourceType: qr ? "emergency" : "nfc",
            metadata: { source: qr ? "qr_link" : "nfc_link" } },
        );
      }
      if (!consented) continue;
      const tag = `${uid}_${month}`;
      const published = { institutionId, patientId: uid, uploadedBy: doctor.uid, source: "clinic", observedAt: at,
        createdAt: at, updatedAt: at, publishedAt: at, status: "normal", reviewed: true, lifecycle: "accessible" };
      put("records", "demo8_visit_" + tag, { ...published, type: "visit", title: "Synthetic follow-up visit" });
      if (index % 4 !== 0) {
        put("records", "demo8_vital_" + tag, { ...published, type: "vital", title: "Synthetic observation",
          data: { values: [{ name: "Heart Rate", value: 68 + random(15), unit: "bpm", flag: "normal" }] } });
      } else {
        put("records", "demo8_lab_" + tag, { ...published, type: "lab", title: "Synthetic training result",
          data: { values: [{ name: "Hemoglobin", value: 12 + random(4), unit: "g/dL", flag: "normal" }] } });
      }

      const rx = {
        id: "demo8_rx_" + tag, institutionId, doctorId: doctor.uid, doctorName: doctor.name,
        patientId: uid, patientName: name, status: PRESCRIPTION_STATUS.CONFIRMED,
        extractionStatus: EXTRACTION_STATUS.CONFIRMED, source: "manual", items: [fixtureItem],
        date: after(at, 40), confirmedAt: after(at, 40), createdAt: after(at, 35), updatedAt: after(at, 40),
      };
      const pharmacy = pharmacyStaff[hospital.key === "alx" ? 0 : 1];
      addFulfillment({ put, rx, pharmacy, index, month, random });

      const sentAt = after(at, 180);
      careMessages.push(emitMessage(put, "demo8_care_question_" + tag, {
        conversationId: careThread, institutionId, senderId: uid, senderRole: "patient",
        text: "Synthetic appointment question.", sentAt,
      }));
      // The most recent question remains open for some patients.
      if (month !== 5 || index % 4 !== 0) careMessages.push(emitMessage(put, "demo8_care_answer_" + tag, {
        conversationId: careThread, institutionId, senderId: doctor.uid, senderRole: "doctor",
        text: "Synthetic scheduling response.", sentAt: after(sentAt, 15 + random(170)),
      }));
    }
    if (careMessages.length) {
      const latest = careMessages.at(-1);
      put("conversations", careThread, { role: "doctor", institutionId, patientId: uid, doctorId: doctor.uid,
        otherUserId: doctor.uid, otherName: doctor.name, participants: [uid, doctor.uid], createdAt,
        updatedAt: latest.sentAt, lastMessage: latest.text, lastId: latest.id,
        sentByPatient: careMessages.filter(({ senderId }) => senderId === uid).length,
        sentByStaff: careMessages.filter(({ senderId }) => senderId === doctor.uid).length,
        unreadStaff: Number(latest.senderId === uid), unreadPatient: Number(latest.senderId === doctor.uid),
        receipts: [], hiddenFor: [],
      });
    }
  }
  return { wearablePatients };
}
