import { ORDER_STATUS, ORDER_STATUSES } from "../constants/pharmacy-order.js";
import { PRESCRIPTION_STATUS } from "../schemas/prescription.schema.js";
import { recordTypes } from "../schemas/record.schema.js";
import { getStore } from "../store/index.js";
import { isPublishedRecord } from "../utils/clinical-values.js";
import { consentInternals } from "./consent.service.js";
import { hospitalContext, loadHospitalPopulation, scopedRows } from "./hospital-population.service.js";
import { MIN_PATIENTS, ageBand, coverage, inWindow, iso, partition, subsetCount, timestamp,
  visibleCount, visibleVolume, windowsFor } from "./hospital-kpi-core.js";

const AGES = ["0-17", "18-39", "40-64", "65+", "unknown"];
const SEXES = ["female", "male", "unknown"];
const STATUSES = ["issued", "with_pharmacy", "fulfilled", "cancelled", "unknown"];
const CONDITION_LABELS = new Map([
  ["asthma", "asthma"], ["الربو", "asthma"],
  ["diabetes", "diabetes"], ["diabetes mellitus", "diabetes"], ["السكري", "diabetes"],
  ["hypertension", "hypertension"], ["ارتفاع ضغط الدم", "hypertension"],
]);
const PUBLISHED_LIFECYCLES = new Set(["accessible"]);

const idsOf = (rows) => new Set(rows.map(({ patientId }) => patientId));
const groups = (items, keyFor) => {
  const result = new Map();
  for (const item of items) {
    const key = keyFor(item);
    if (!result.has(key)) result.set(key, []);
    result.get(key).push(item);
  }
  return result;
};
const isPublished = (row) => isPublishedRecord(row) &&
  (PUBLISHED_LIFECYCLES.has(row.lifecycle) || (row.lifecycle == null && row.reviewed === true));
const conditionCode = (value) => typeof value === "string" ? CONDITION_LABELS.get(value.trim().toLowerCase()) : null;
const rxStatus = (row) => {
  if (row.orderStatus === ORDER_STATUS.CANCELLED) return "cancelled";
  if ([ORDER_STATUS.HANDED_OVER, ORDER_STATUS.COMPLETED].includes(row.orderStatus)) return "fulfilled";
  if (ORDER_STATUSES.includes(row.orderStatus)) return "with_pharmacy";
  return row.orderStatus == null && !row.pharmacyId && !row.currentAssignmentId ? "issued" : "unknown";
};

function rosterAt(patients, w) {
  return new Map(patients.map((row) => [row.patientId, { ...row, start:timestamp(row.eligibleAt) }])
    .filter(([, row]) => row.start === null || row.start < w.to));
}

function authorizedEvents(rows, roster, dateField, w) {
  return rows.flatMap((row) => {
    const patientStart = roster.get(row.patientId)?.start;
    const at = timestamp(row[dateField]);
    return patientStart != null && inWindow(at, Math.max(patientStart, w.months[0].from), w.to)
      ? [{ ...row, at }] : [];
  });
}

function recordMonths(records, months) {
  return months.map((range) => {
    const rows = records.filter((row) => inWindow(row.at, range.from, range.to));
    const visits = rows.filter((row) => row.type === "visit");
    const others = idsOf(rows.filter((row) => row.type !== "visit")).size;
    return { month:range.key, patients:visibleCount(idsOf(rows)), records:visibleVolume(rows),
      visits:others > 0 && others < MIN_PATIENTS ? null : visibleVolume(visits) };
  });
}

async function readHospitalRecords(hospitalId, roster, w) {
  const rows = await scopedRows("records", "institutionId", hospitalId);
  return authorizedEvents(rows.filter((row) => row.institutionId === hospitalId && isPublished(row)),
    roster, "observedAt", w);
}

export async function legacyHospitalPopulation(req, { now = new Date() } = {}) {
  const { hospitalId } = await hospitalContext(req);
  const w = windowsFor(now);
  const { patients } = await loadHospitalPopulation(hospitalId);
  const rows = await readHospitalRecords(hospitalId, rosterAt(patients, w), w);
  const months = recordMonths(rows, w.months).filter((row) => row.records !== null)
    .map(({ month, patients:count, records }) => ({ month, patients:count, records }));
  return { generatedAt:iso(w.ms), minimumPatients:MIN_PATIENTS, months };
}

async function docsFor(collection, ids) {
  const store = getStore();
  const rows = [];
  for (let i = 0; i < ids.length; i += 100) {
    rows.push(...(await store.getMany(collection, ids.slice(i, i + 100))).filter(Boolean));
  }
  return rows;
}

async function validWearablePatients(roster, w) {
  const states = (await docsFor("wearableAccess", [...roster.keys()]))
    .filter((row) => row.schemaVersion === 3 && row.patientId === row.id && typeof row.epoch === "string");
  const healthy = new Set();
  for (const [slot, collection] of [["qr", "emergencyQr"], ["nfc", "nfcTokens"]]) {
    const active = new Map(states.filter((state) => typeof state[slot]?.id === "string"
      && timestamp(state[slot].createdAt) !== null && timestamp(state[slot].createdAt) < w.to
      && timestamp(state[slot].expiresAt) >= w.to).map((state) => [state[slot].id, state]));
    const records = await docsFor(collection, [...active.keys()]);
    for (const record of records) {
      const state = active.get(record.id);
      if (state && record.schemaVersion === 3 && record.epoch === state.epoch && record.patientId === state.patientId
          && !record.revokedAt && timestamp(record.createdAt) !== null && timestamp(record.createdAt) < w.to
          && timestamp(record.expiresAt) >= w.to) healthy.add(state.patientId);
    }
  }
  return healthy;
}

async function doctorMessages(hospitalId, roster, w) {
  const messages = await scopedRows("messages", "institutionId", hospitalId);
  const refs = [...new Set(messages.filter((row) => row.institutionId === hospitalId && row.type === "text"
    && inWindow(timestamp(row.sentAt), w.activeSince, w.to) && typeof row.conversationId === "string")
    .map((row) => row.conversationId))];
  const conversations = new Map((await docsFor("conversations", refs))
    .filter((row) => row.role === "doctor" && row.patientId !== row.otherUserId)
    .map((row) => [row.id, row]));
  return messages.flatMap((row) => {
    const c = conversations.get(row.conversationId);
    if (row.institutionId !== hospitalId || row.type !== "text" || !c || typeof c.otherUserId !== "string"
        || (row.senderId !== c.patientId && row.senderId !== c.otherUserId)) return [];
    const start = roster.get(c.patientId)?.start;
    const at = timestamp(row.sentAt);
    if (start == null || !inWindow(at, Math.max(start, w.activeSince), w.to)) return [];
    return [{ id:row.id, conversationId:c.id, patientId:c.patientId, doctorId:c.otherUserId, senderId:row.senderId, at }];
  });
}

function messageKpis(messages, w) {
  const answered = [], unanswered = [];
  for (const thread of groups(messages, (row) => row.conversationId).values()) {
    let pending = null;
    thread.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
    for (const row of thread) {
      if (row.senderId === row.patientId) {
        pending ??= row;
      } else if (pending) {
        if (pending.at >= w.period) answered.push({ ...pending, minutes:(row.at - pending.at) / 60000 });
        pending = null;
      }
    }
    if (pending && pending.at >= w.period) unanswered.push(pending);
  }
  const meanFirstResponseMinutes = visibleVolume(answered) === null ? null
    : Math.round(10 * answered.reduce((sum, row) => sum + row.minutes, 0) / answered.length) / 10;
  return { meanFirstResponseMinutes, unanswered:visibleVolume(unanswered),
    sourceStatus:meanFirstResponseMinutes !== null || visibleVolume(unanswered) !== null ? "observed" : "unavailable" };
}

function dateOnly(ms) {
  return iso(ms)?.slice(0, 10) ?? null;
}

function doctorKpis(doctors, roster, records, prescriptions, recentRx, messages, pending, w) {
  const placements = [...roster.values()].map(({ doctorId, patientId }) => ({ doctorId, patientId }));
  const keys = [...doctors.map(({ id }) => id).sort(), null];
  const workload = new Map(partition(placements, keys, (row) => row.doctorId, "doctorId")
    .map(({ doctorId, count }) => [doctorId, count]));
  const doctorIds = new Set(keys);
  const issueCounts = new Map(partition(recentRx, keys, (row) => doctorIds.has(row.doctorId) ? row.doctorId : null, "doctorId")
    .map(({ doctorId, count }) => [doctorId, count]));
  const activity = groups([
    ...records.filter((row) => row.uploadedBy).map((row) => ({ ...row, doctorId:row.uploadedBy })),
    ...prescriptions,
    ...messages.filter((row) => row.senderId === row.doctorId),
  ], (row) => row.doctorId);
  const work = doctors.map(({ id, account, active }) => {
    const events = activity.get(id) ?? [];
    const latest = events.reduce((last, row) => last === null ? row.at : Math.max(last, row.at), null);
    const atLatestDay = latest === null ? [] : events.filter((row) => dateOnly(row.at) === dateOnly(latest));
    return {
      doctorId:id, name:account.name || "", active,
      lastActiveAt:visibleVolume(atLatestDay) !== null ? dateOnly(latest) : null,
      patients:workload.get(id) ?? null, prescriptions:issueCounts.get(id) ?? null,
    };
  }).sort((a, b) => a.name.localeCompare(b.name) || a.doctorId.localeCompare(b.doctorId));
  const inactive = work.filter((row) => row.active && !(activity.get(row.doctorId) ?? [])
    .some((event) => inWindow(event.at, w.period, w.to))).slice(0, 10)
    .map(({ doctorId, name }) => ({ doctorId, name }));
  return {
    counts:{ total:doctors.length, active:doctors.filter(({ active }) => active).length,
      pendingInvitations:pending.length, workload:work },
    inactive,
  };
}

const allowlistedMix = (patients, roster, now) => {
  const conditions = new Map();
  for (const { patientId, patient } of patients) {
    if (!Array.isArray(patient?.chronicDiseases)) continue;
    for (const entry of patient.chronicDiseases) {
      const condition = conditionCode(entry);
      if (!condition) continue;
      if (!conditions.has(condition)) conditions.set(condition, new Set());
      conditions.get(condition).add(patientId);
    }
  }
  return {
    ageBands:partition(patients, AGES, ({ patient }) => ageBand(patient?.dateOfBirth, now), "band"),
    sex:partition(patients, SEXES, ({ patient }) => SEXES.includes(patient?.gender) ? patient.gender : "unknown", "sex"),
    conditions:[...conditions].map(([condition, ids]) => ({ condition, count:subsetCount(ids, roster) }))
      .filter(({ count }) => count !== null)
      .sort((a, b) => b.count - a.count || a.condition.localeCompare(b.condition)),
  };
};

export async function hospitalAnalytics(req, { now = new Date() } = {}) {
  const { hospitalId } = await hospitalContext(req);
  const w = windowsFor(now);
  const { doctors, patients } = await loadHospitalPopulation(hospitalId);
  const roster = rosterAt(patients, w);
  const rosterIds = new Set(roster.keys());
  const ownPatients = [...roster.values()];
  const [records, rxRows, consentRows, inviteRows, emergency, messages] = await Promise.all([
    readHospitalRecords(hospitalId, roster, w),
    scopedRows("prescriptions", "institutionId", hospitalId),
    scopedRows("consents", "granteeId", hospitalId),
    scopedRows("accountInvites", "organizationId", hospitalId),
    validWearablePatients(roster, w),
    doctorMessages(hospitalId, roster, w),
  ]);
  const prescriptions = authorizedEvents(rxRows.filter((row) => row.institutionId === hospitalId
    && row.status === PRESCRIPTION_STATUS.CONFIRMED), roster, "confirmedAt", w);
  const recentRecords = records.filter((row) => row.at >= w.period);
  const recentRx = prescriptions.filter((row) => row.at >= w.period);
  const consent = idsOf(consentRows.filter((row) => roster.has(row.patientId) && row.granteeType === "institution"
    && row.granteeId === hospitalId && row.scope?.includes("records")
    && inWindow(timestamp(row.grantedAt), -Infinity, w.to)
    && consentInternals.isActive(row, new Date(w.ms))));
  const pending = inviteRows.filter((row) => row.organizationId === hospitalId && row.role === "doctor"
    && row.state === "pending" && inWindow(timestamp(row.createdAt), -Infinity, w.to)
    && timestamp(row.expiresAt) >= w.to).map((row) => ({ createdAt:iso(timestamp(row.createdAt)),
    expiresAt:iso(timestamp(row.expiresAt)) })).sort((a, b) => a.expiresAt.localeCompare(b.expiresAt));
  const newPatients = idsOf(ownPatients.filter((row) => inWindow(row.start, w.period, w.to)));
  const activePatients = idsOf([...records, ...prescriptions, ...messages].filter((row) => row.at >= w.activeSince));
  const messaging = messageKpis(messages, w);
  const staff = doctorKpis(doctors, roster, records, prescriptions, recentRx, messages, pending, w);
  return {
    generatedAt:iso(w.ms), minimumPatients:MIN_PATIENTS,
    windows:{
      periodStart:iso(w.period), activeSince:iso(w.activeSince),
      monthStart:iso(w.months[0].from), weekStart:iso(w.weeks[0].from), timezone:"UTC",
    },
    doctors:staff.counts,
    patients:{ registeredTotal:visibleCount(rosterIds), new:subsetCount(newPatients, rosterIds),
      active:subsetCount(activePatients, rosterIds) },
    records:{ byMonth:recordMonths(records, w.months),
      byType:partition(recentRecords, [...recordTypes, "other"], (row) => recordTypes.includes(row.type) ? row.type : "other", "type") },
    prescriptions:{
      byWeek:w.weeks.map((range) => ({ week:range.key,
        count:visibleVolume(prescriptions.filter((row) => inWindow(row.at, range.from, range.to))) })),
      byStatus:partition(recentRx, STATUSES, rxStatus, "status"),
    },
    messaging,
    coverage:{ consent:coverage(consent, rosterIds), emergency:coverage(emergency, rosterIds) },
    mix:allowlistedMix(ownPatients, rosterIds, w.ms),
    attention:{
      pendingInvitations:pending.slice(0, 10), doctorsWithoutRecentActivity:staff.inactive,
      unansweredMessages:messaging.unanswered,
    },
  };
}
