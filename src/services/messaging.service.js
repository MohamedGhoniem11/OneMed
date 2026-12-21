import { createHash, randomUUID } from "node:crypto";
import { getStore } from "../store/index.js";
import { httpError } from "../utils/http-error.js";
import { parseLimit } from "../utils/query.js";
import { notify } from "./notification.service.js";
import { notifyPharmacy } from "./fulfillment.service.js";
import { getForUser } from "./pharmacy.service.js";
import { consentInternals, findActiveForGrantee, listForPatient } from "./consent.service.js";
import { ASSIGNMENT_STATE } from "../constants/pharmacy-order.js";
import { PRESCRIPTION_STATUS } from "../schemas/prescription.schema.js";
import { activeAccount, openPharmacy, authorizedThread, eq, safeChatId } from "./conversation-access.service.js";

const inboxSize = 30;
const messageSize = 30;
const hash = (...parts) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");
const newest = (field) => [{ field, direction: "desc" }, { field: "__id__", direction: "desc" }];
const receivedCounter = (user) => user.role === "patient" ? "sentByStaff" : "sentByPatient";
const sentCounter = (user) => user.role === "patient" ? "sentByPatient" : "sentByStaff";
const count = (thread, key) => thread[key] ?? thread[key === "sentByPatient" ? "unreadStaff" : "unreadPatient"] ?? 0;
const stateFor = (thread, user) => thread.receipts?.find((receipt) => receipt.uid === user.uid);
const valid = (id, label = "conversation ID") => {
  if (!safeChatId(id)) throw httpError(400, "Invalid " + label);
  return id;
};
const noConversation = () => httpError(403, "Conversation no longer available");

function view(c, facts, user) {
  const owner = user.role === "patient";
  const order = c.role === "pharmacy" ? facts.order : null;
  const peer = order ? (owner ? facts.pharmacy : facts.patient) : (owner ? facts.doctor : facts.patient);
  return {
    auditPatientId: c.patientId, id: c.id, role: c.role, otherName: peer?.name || peer?.displayName || "",
    ...(order ? { orderId: c.orderId, orderStatus: order.orderStatus, pharmacyId: c.pharmacyId,
      assignmentId: c.assignmentId, medicines: (order.items || order.medicines || []).map((item) => item.name) }
      : { patientId: c.patientId, otherUserId: c.otherUserId }),
    updatedAt: c.updatedAt, lastMessage: c.lastMessage, writable: facts.writable,
    unread: Math.max(0, count(c, receivedCounter(user)) - (stateFor(c, user)?.received || 0)),
  };
}

async function authorized(id, user, opts) {
  const thread = await getStore().get("conversations", valid(id));
  return authorizedThread(thread, user, opts);
}

async function batchContacts(user, pharmacy) {
  const store = getStore();
  const patient = user.role === "patient";
  const team = user.role === "pharmacy" ? [] : patient
    ? await listForPatient(user.uid, { status: "active" }) : await findActiveForGrantee("doctor", user.uid);
  const selected = team.filter((entry) => entry.granteeType === "doctor" && consentInternals.isActive(entry)
    && entry.scope?.includes("records")).slice(0, 100);
  const [peers, doctors, orders] = await Promise.all([
    store.getMany("users", [...new Set(selected.map((row) => patient ? row.granteeId : row.patientId))]),
    store.getMany("doctors", [...new Set(selected.map((row) => row.granteeId))]),
    user.role === "doctor" ? Promise.resolve({ items: [] }) : store.query("prescriptions", {
      where: [patient ? eq("patientId", user.uid) : eq("pharmacyId", pharmacy.id)],
      orderBy: newest("updatedAt"), limit: 100,
    }),
  ]);
  const visibleDoctorProfiles = doctors.filter((profile) => profile?.verified === true && profile.active !== false
    && profile.disabled !== true);
  const organizations = await store.getMany("institutions", [...new Set(visibleDoctorProfiles.map((p) => p.institutionId).filter(Boolean))]);
  const activeOrganizations = new Set(organizations.filter((org) => org?.active === true).map((org) => org.id));
  const verified = new Set(visibleDoctorProfiles.filter((profile) => !profile.institutionId
    || activeOrganizations.has(profile.institutionId)).map((profile) => profile.id));
  const activePeers = new Map(peers.filter((peer) => activeAccount(peer, patient ? "doctor" : "patient")).map((peer) => [peer.id, peer]));
  const seen = new Set();
  const care = selected.flatMap((grant) => {
    const peerId = patient ? grant.granteeId : grant.patientId;
    const peer = activePeers.get(peerId);
    if (!peer || seen.has(peerId) || !verified.has(grant.granteeId)) return [];
    seen.add(peerId);
    return [{
      patientId: grant.patientId, otherUserId: grant.granteeId, otherName: peer.name || "", role: "doctor",
    }];
  });
  const assignedOrders = orders.items.filter((order) => order.status === PRESCRIPTION_STATUS.CONFIRMED
    && safeChatId(order.currentAssignmentId) && safeChatId(order.pharmacyId) && safeChatId(order.conversationId));
  const [assignmentDocs, pharmacies, patients] = await Promise.all([
    store.getMany("pharmacyAssignments", [...new Set(assignedOrders.map((row) => row.currentAssignmentId))]),
    patient ? store.getMany("pharmacies", [...new Set(assignedOrders.map((row) => row.pharmacyId))]) : [pharmacy],
    patient ? [] : store.getMany("users", [...new Set(assignedOrders.map((row) => row.patientId).filter(safeChatId))]),
  ]);
  const pharmacyMap = new Map(pharmacies.filter(openPharmacy).map((value) => [value.id, value]));
  const assignmentMap = new Map(assignmentDocs.filter((value) => value?.state === ASSIGNMENT_STATE.CURRENT)
    .map((value) => [value.id, value]));
  const patientMap = new Map(patients.filter((value) => activeAccount(value, "patient")).map((value) => [value.id, value]));
  const orderChoices = assignedOrders.flatMap((order) => {
    const a = assignmentMap.get(order.currentAssignmentId);
    const shop = pharmacyMap.get(order.pharmacyId);
    const owner = patient ? null : patientMap.get(order.patientId);
    if (!shop || (!patient && !owner) || a?.orderId !== order.id || a.patientId !== order.patientId
        || a.pharmacyId !== order.pharmacyId || a.conversationId !== order.conversationId
        || a.orderStatus !== order.orderStatus) return [];
    return [{
      role: "pharmacy", orderId: order.id, orderStatus: order.orderStatus,
      pharmacyId: order.pharmacyId, assignmentId: a.id, conversationId: a.conversationId,
      otherName: patient ? shop.name : owner.name,
      medicines: (order.items || order.medicines || []).map((item) => item.name),
    }];
  });
  return [...care, ...orderChoices];
}

export async function listConversations(user, { before, limit } = {}) {
  const store = getStore();
  const pharmacy = user.role === "pharmacy" ? await getForUser(user) : null;
  if (user.role === "pharmacy" && !pharmacy) throw httpError(403, "Pharmacy not available");
  const take = parseLimit(limit, { fallback: inboxSize, max: 50 });
  const field = { patient: "patientId", doctor: "otherUserId", pharmacy: "pharmacyId" }[user.role];
  const scope = user.role === "pharmacy" ? pharmacy.id : user.uid;
  if (before && (await store.get("conversations", valid(before, "page cursor")))?.[field] !== scope) {
    throw httpError(400, "Invalid page cursor");
  }
  const [{ items }, contacts] = await Promise.all([
    store.query("conversations", { where: [eq(field, scope)], orderBy: newest("updatedAt"), limit: take + 1, startAfter: before }),
    batchContacts(user, pharmacy),
  ]);
  const visible = await Promise.all(items.slice(0, take).map(async (c) => {
    try {
      const { thread, ...facts } = await (await authorizedThread(c, user)).read();
      const { auditPatientId: _internal, ...summary } = view(thread, facts, user);
      return summary;
    } catch (error) {
      if (error.status === 403 || error.status === 404) return null;
      throw error;
    }
  }));
  return { conversations: visible.filter(Boolean), contacts, nextCursor: items.length > take ? items[take - 1].id : null };
}
async function reveal(c, user, { create = false } = {}) {
  const store = getStore();
  const policy = await authorizedThread(c, user, { allowHidden: true });
  const [thread, ...docs] = await store.patchTogether([["conversations", c.id], ...policy.refs], (current, ...related) => {
    if (!current && !create) throw noConversation();
    policy.check(current ?? c, related);
    const patch = current ? (current.hiddenFor?.includes(user.uid)
      ? { hiddenFor: current.hiddenFor.filter((id) => id !== user.uid) } : null)
      : c;
    return [patch, ...related.map(() => null)];
  });
  return view(thread, policy.check(thread, docs), user);
}

export async function createConversation(data, user) {
  const store = getStore();
  if (data?.orderId) {
    if (!["patient", "pharmacy"].includes(user.role)) throw noConversation();
    const order = await store.get("prescriptions", valid(data.orderId, "order ID"));
    if (!safeChatId(order?.conversationId) || !safeChatId(order.currentAssignmentId)) throw noConversation();
    const c = await store.get("conversations", order.conversationId);
    if (!c || c.role !== "pharmacy" || c.orderId !== order.id || c.assignmentId !== order.currentAssignmentId) {
      throw noConversation();
    }
    return reveal(c, user);
  }
  const patientId = valid(data?.patientId, "patient reference");
  const doctorId = valid(data?.otherUserId, "doctor reference");
  if (!(user.role === "patient" && user.uid === patientId) && !(user.role === "doctor" && user.uid === doctorId)) {
    throw noConversation();
  }

  const { items } = await store.query("conversations", {
    where: [eq("patientId", patientId), eq("otherUserId", doctorId)], limit: 50,
  });
  const existing = items.find((c) => c.role === "doctor");
  const now = new Date();
  return reveal(existing || {
    id: hash("doctor", patientId, doctorId), role: "doctor", patientId, otherUserId: doctorId,
    createdAt: now, updatedAt: now, sentByPatient: 0, sentByStaff: 0, receipts: [], hiddenFor: [],
  }, user, { create: true });
}

async function mutate(id, user, extra, operation, options) {
  const store = getStore();
  const guard = await authorized(id, user, options);
  return store.patchTogether([["conversations", id], ...extra, ...guard.refs], (thread, ...docs) => {
    const related = docs.slice(extra.length);
    const context = guard.check(thread, related);
    const changes = operation(thread, context, ...docs.slice(0, extra.length));
    return [...changes, ...related.map(() => null)];
  });
}

export async function hideConversation(id, user) {
  const [thread] = await mutate(id, user, [], (current) => [{
    hiddenFor: [...new Set([...(current.hiddenFor || []), user.uid])],
  }]);
  return { ok: true, id, auditPatientId: thread.patientId };
}

function messageView(message, user) {
  const { id, conversationId, senderId, text, sentAt, type, createdAt } = message;
  return { id, conversationId, senderId: senderId === user.uid ? senderId : "peer:", text, sentAt, type, createdAt };
}

export async function listMessages(id, user, before) {
  const guard = await authorized(id, user);
  await guard.read();
  const store = getStore();
  if (before && (await store.get("messages", valid(before, "page cursor")))?.conversationId !== id) {
    throw httpError(400, "Invalid page cursor");
  }
  const { items } = await store.query("messages", {
    where: [eq("conversationId", id)], orderBy: newest("sentAt"), limit: messageSize + 1, startAfter: before,
  });
  const { thread, writable } = await guard.read();
  return {
    messages: items.slice(0, messageSize).reverse().map((message) => messageView(message, user)), writable,
    nextCursor: items.length > messageSize ? items[messageSize - 1].id : null,
    lastId: items[0]?.id, seenThrough: user.role === "patient" ? thread.seenByStaff : thread.seenByPatient,
    auditPatientId: thread.patientId,
  };
}

export async function markRead(id, user, lastId) {
  if (lastId !== undefined && lastId !== null) valid(lastId, "message reference");
  const seen = user.role === "patient" ? "seenByPatient" : "seenByStaff";
  const [thread] = await mutate(id, user, [], (current) => {
    const received = count(current, receivedCounter(user));
    if (!lastId || current.lastId !== lastId || received <= (stateFor(current, user)?.received || 0)) return [null];
    const receipts = (current.receipts || []).filter((receipt) => receipt.uid !== user.uid);
    return [{ [seen]: current.updatedAt, receipts: [...receipts, { uid: user.uid, received }] }];
  });
  return { ok: true, auditPatientId: thread.patientId };
}

export async function sendMessage(id, body, user) {
  const { text, clientId = randomUUID() } = body || {};
  if (typeof text !== "string" || !text.trim() || text.length > 4000) throw httpError(400, "Send 1-4000 characters");
  if (typeof clientId !== "string" || !/^[\w-]{1,80}$/.test(clientId)) throw httpError(400, "Invalid message ID");
  const messageId = hash(id, user.uid, clientId);
  const counter = sentCounter(user);
  let shouldNotify = false;
  const [thread, message] = await mutate(id, user, [["messages", messageId]], (c, context, prior) => {
    shouldNotify = !prior;
    if (prior) {
      if (prior.text !== text.trim()) throw httpError(409, "Message ID already used");
      return [null, null];
    }
    if (!context.writable) throw httpError(409, "This conversation is read-only");
    const now = new Date(Math.max(Date.now(), new Date(c.updatedAt || 0).getTime() + 1));
    return [
      { lastId: messageId, lastMessage: text.trim().slice(0, 120), updatedAt: now,
        [counter]: count(c, counter) + 1, hiddenFor: [] },
      { conversationId: c.id, senderId: user.uid, text: text.trim(), sentAt: now, type: "text", createdAt: now,
        ...(context.hospitalId ? { institutionId: context.hospitalId } : {}) },
    ];
  }, { attributeHospitalCare: true });
  if (shouldNotify) {
    try {
      // Recheck authorization before the follow-up. The notification contains
      // no medication, conversation, patient name or message content.
      const { pharmacy } = await (await authorizedThread(thread, user)).read();
      if (pharmacy && user.role === "patient") await notifyPharmacy(pharmacy, "New order message", "message");
      else {
        const userId = user.role === "patient" ? thread.otherUserId : thread.patientId;
        await notify({ userId, title: "New message", body: "Check your OneMed inbox.", type: "message", inAppOnly: true });
      }
    } catch (error) {
      if (error.status !== 403 && error.status !== 404) console.error("[messages] in-app notification failed");
    }
  }
  return { ...messageView(message, user), auditPatientId: thread.patientId };
}
