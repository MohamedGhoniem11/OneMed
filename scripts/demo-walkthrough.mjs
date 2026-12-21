/**
 * Exercises the seeded OneMed application over loopback. Never accepts a remote target.
 * Start only through the disposable npm run test:demo-walkthrough launcher.
 */
import { randomBytes } from "node:crypto";
import { SYNTHETIC } from "./seed.mjs";
import { env } from "../src/config/env.js";

if (process.env.ONEMED_DISPOSABLE_DEMO !== "1" || !process.env.DEMO_BASE_URL) {
  throw new Error("Use npm run test:demo-walkthrough for a disposable local run.");
}
const target = new URL(process.env.DEMO_BASE_URL);
const hosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
if (target.protocol !== "http:" || !hosts.has(target.hostname)
    || target.username || target.password || target.search || target.hash || !/^\/api\/?$/.test(target.pathname)) {
  throw new Error("The demonstration requires the synthetic API on loopback.");
}
const base = target.href.replace(/\/$/, "");
const results = [];
const auth = (token) => token ? { authorization: "Bearer " + token } : {};
const payload = (method, data) => ({ method, body: JSON.stringify(data) });

async function check(name, operation) {
  try {
    const detail = await operation();
    results.push({ name, status: "PASS", detail });
  } catch {
    results.push({ name, status: "FAIL", detail: "Check local seed and route behavior" });
  }
}

async function request(path, token, init = {}) {
  return fetch(base + path, {
    ...init, redirect: "error", signal: AbortSignal.timeout(15000),
    headers: { ...(init.body instanceof FormData ? {} : { "content-type": "application/json" }), ...auth(token), ...(init.headers || {}) },
  });
}

async function json(path, token, init = {}) {
  const response = await request(path, token, init);
  if (!response.ok) throw new Error("Unexpected local demo response");
  return response.json();
}

async function login(id) {
  const fixture = SYNTHETIC.users.find((user) => user.uid === id);
  if (!fixture) throw new Error("Unknown seed fixture");
  const credentials = { email: fixture.email, password: fixture.password };
  const initial = await json("/auth/login", null, payload("POST", credentials));
  if (!initial.accessToken) throw new Error("The disposable walkthrough requires OTP and MFA off.");
  return initial.accessToken;
}

async function main() {
  const healthResponse = await fetch(new URL("/", target), { redirect: "error", signal: AbortSignal.timeout(10000) });
  if (!healthResponse.ok) throw new Error("The synthetic API is unreachable.");
  const state = await healthResponse.json();
  if (env.isProduction || env.mfaEnabled || env.persistence !== "local" || env.authProvider !== "local" || env.storageDriver !== "local"
      || state.persistence !== "local" || state.authProvider !== "local") {
    throw new Error("The demonstration will not run with a remote data or identity adapter.");
  }
  const patientId = "user_patient_1";
  const patient = await login(patientId);
  const doctor = await login("user_doctor_1");
  const pharmacy = await login("user_pharmacy");
  const lab = await login("user_lab_staff");
  const hospital = await login("user_hospital_admin");
  const admin = await login("user_admin");
  let rxId;
  let assignment;
  let alternative;
  let orderChat;

  await check("Patient search", async () => (await json("/patients/search", doctor)).patients.length);
  await check("Clinical summary", async () => {
    const summary = await json("/analytics/clinical/" + patientId + "/summary", doctor);
    if (!summary.disclaimer || !summary.dateRange) throw new Error("Missing summary boundaries");
    return "Recorded evidence and dates";
  });
  await check("Patient analytics", async () => (await json("/analytics/patient/" + patientId, patient)).records.length);
  await check("Population analytics", async () => (await json("/analytics/population", admin)).months.length);
  await check("Audit chain", async () => {
    if (!(await json("/audit/verify", admin)).valid) throw new Error("Audit verification failed");
    return "Valid";
  });
  await check("Clinician assistant", async () => {
    const reply = await json("/analytics/clinical/" + patientId + "/chat", doctor,
      payload("POST", { message: "Show the recorded lab results.", language: "en" }));
    if (!reply.disclaimer) throw new Error("Missing safety notice");
    return reply.status || reply.scope || "Scoped";
  });

  await check("Manual prescription reaches the patient", async () => {
    const rx = await json("/prescriptions/manual", doctor, payload("POST", {
      patientId, items: [{ name: "Synthetic fixture item", dosage: "fixture amount", frequency: "fixture schedule", duration: "fixture duration" }],
    }));
    rxId = rx.id;
    if (!rxId || rx.status !== "confirmed" || rx.linkToken || rx.pharmacyId) throw new Error("Publication state is not correct");
    const patientList = await json("/prescriptions", patient);
    if (!patientList.prescriptions.some((item) => item.id === rxId)) throw new Error("Prescription missing from patient's own profile");
    return rx.status;
  });

  await check("Patient chooses an approved pharmacy and opens its chat", async () => {
    const { pharmacies } = await json("/fulfillment/pharmacies", patient);
    const own = await json("/pharmacy/profile", pharmacy);
    const ownProfile = own.pharmacy || own.profile || own;
    const selected = pharmacies.find((item) => item.id === ownProfile.id);
    alternative = pharmacies.find((item) => item.id !== ownProfile.id);
    if (!selected || !alternative) throw new Error("Expected seeded directory entries");
    const { order } = await json("/fulfillment/order/" + encodeURIComponent(rxId) + "/pharmacy", patient,
      payload("POST", { pharmacyId: selected.id }));
    assignment = order.assignmentId || order.currentAssignmentId;
    if (!assignment || !order.conversationId || order.orderStatus !== "received") throw new Error("Missing active assignment");
    const chat = await json("/messages/conversations", patient, payload("POST", { orderId: rxId }));
    if (chat.id !== order.conversationId) throw new Error("Wrong conversation attached");
    orderChat = "/messages/conversations/" + encodeURIComponent(chat.id) + "/messages";
    return order.orderStatus;
  });
  await check("Assigned pharmacy advances, then patient changes assignment", async () => {
    if (!orderChat) throw new Error("Order chat missing");
    await json(orderChat, patient, payload("POST", { text: "Synthetic question about order pickup.", clientId: "demo-patient" }));
    await json(orderChat, pharmacy, payload("POST", { text: "Synthetic pharmacy reply.", clientId: "demo-pharmacy" }));
    const transcript = await json(orderChat, patient);
    if (!transcript.messages.some(message => message.text === "Synthetic pharmacy reply.")) throw new Error("Assigned reply missing");
    const { orders } = await json("/pharmacy/orders", pharmacy);
    if (!orders.some((order) => order.id === rxId)) throw new Error("Order missing from pharmacy inbox");
    const advanced = await json("/pharmacy/orders/" + encodeURIComponent(rxId) + "/status", pharmacy,
      payload("PATCH", { assignmentId: assignment, expectedStatus: "received" }));
    if ((advanced.order || advanced).orderStatus !== "verifying") throw new Error("Wrong fulfillment transition");
    const changed = await json("/fulfillment/order/" + encodeURIComponent(rxId) + "/pharmacy", patient,
      payload("PATCH", { pharmacyId: alternative.id, expectedAssignmentId: assignment }));
    const current = changed.order;
    if (current.orderStatus !== "received" || (current.assignmentId || current.currentAssignmentId) === assignment) {
      throw new Error("The new assignment did not reset");
    }
    if ((await json("/pharmacy/orders", pharmacy)).orders.some((order) => order.id === rxId)) {
      throw new Error("Prior pharmacy still sees reassigned order");
    }
    return current.orderStatus;
  });
  await check("Lab publishes a reviewed CSV for the patient and authorized clinician", async () => {
    const csv = "test,value,unit,range\nHemoglobin,14.2,g/dL,13.8-17.2\nGlucose,115,mg/dL,70-99";
    const data = new FormData();
    data.set("patientId", patientId);
    data.set("file", new Blob([csv], { type: "text/csv" }), "synthetic-panel.csv");
    const draft = (await json("/records/ingest", lab, { method: "POST", body: data })).record;
    if (draft.lifecycle !== "manual_review" || !draft.id) throw new Error("No review required");
    const recordPath = "/records/" + encodeURIComponent(draft.id);
    if ((await request(recordPath, patient)).status !== 404) throw new Error("Unreviewed record was shown");
    await json(recordPath + "/review", lab, payload("PATCH", { values: draft.data.values, observedAt: new Date().toISOString().slice(0, 10) }));
    for (const role of [patient, doctor]) {
      const view = await json(recordPath, role);
      if (view.lifecycle !== "accessible" || view.data?.values?.length !== 2) throw new Error("Reviewed values unavailable");
    }
    const verified = await json("/analytics/patient/" + patientId, patient);
    if (!Array.isArray(verified.records) || !verified.records.some(row => row.id === draft.id)) throw new Error("Dashboard lacks published record");
    return "Reviewed file visible to the two allowed portals and patient analytics";
  });

  await check("Hospital invites and deactivates a synthetic doctor in its own organization", async () => {
    const name = "Synthetic demo invite";
    const email = "invite.walkthrough@example.com";
    const roster = await json("/hospital-admin/doctors", hospital);
    if (!Array.isArray(roster.doctors) || !roster.doctors.length) throw new Error("No affiliated staff");
    if ((await request("/hospital-admin/doctors", doctor)).status !== 403) throw new Error("Doctor accessed management");
    const receipt = await json("/hospital-admin/doctors/invites", hospital, payload("POST", {
      name, email, specialty: "Synthetic general practice", licenseNumber: "DEMO-WALKTHROUGH",
    }));
    const route = new URL(receipt.acceptPath, target);
    const token = new URLSearchParams(route.hash.slice(1)).get("token");
    if (!token || route.origin !== target.origin || route.pathname !== "/accept-invite" || route.search) throw new Error("Invalid private receipt");
    const password = randomBytes(24).toString("base64url") + "Aa1!";
    await json("/auth/accept-invite", null, payload("POST", { token, password }));
    const invited = (await json("/hospital-admin/doctors/search", hospital,
      payload("POST", { q: name }))).doctors.find(row => row.name === name);
    if (!invited?.id || invited.verified) throw new Error("Wrong professional status");
    await json("/hospital-admin/doctors/" + encodeURIComponent(invited.id) + "/deactivate", hospital,
      payload("POST", { resolvePatients: "unassigned" }));
    const inactive = await json("/hospital-admin/doctors/search", hospital,
      payload("POST", { q: name, status: "inactive" }));
    if (!inactive.doctors.some(row => row.id === invited.id)) throw new Error("Deactivation missing");
    return "Invitation redeemed in memory; verification remains pending; deactivation confirmed";
  });

  await check("Platform approves, limits and suspends a disposable organization", async () => {
    const pending = await json("/admin/organizations?type=pharmacy&status=pending", admin);
    const fixture = pending.organizations.find(row => row.id === "pharm_nile");
    if (!fixture) throw new Error("Pending fixture missing");
    const endpoint = "/admin/organizations/pharmacy/" + encodeURIComponent(fixture.id);
    const approved = await json(endpoint + "/status", admin, payload("PATCH", { expectedStatus: "pending", status: "active" }));
    if (approved.organization.status !== "active") throw new Error("Approval not applied");
    const permissions = await json(endpoint + "/permissions", admin, payload("PATCH", { flags:{manageStaff:true}, limits:{maxStaff:7} }));
    if (!permissions.organization.permissionFlags.manageStaff || permissions.organization.limits.maxStaff !== 7) throw new Error("Governance controls not applied");
    const suspended = await json(endpoint + "/status", admin, payload("PATCH", { expectedStatus: "active", status: "suspended" }));
    if (suspended.organization.status !== "suspended") throw new Error("Suspension not applied");
    return "Approved, permissions verified, and suspended";
  });

  await check("Notifications", async () => (await json("/notifications", patient)).items.length);
  await check("Public emergency scope", async () => {
    // Keep the ordinary demo patient's existing test links untouched.
    const wearer = await login("user_patient_2");
    const status = await json("/emergency/mine", wearer);
    if (status.activeCount) throw new Error("Use an unused synthetic wearable fixture");
    let capabilityPath;
    let tagPath;
    const publicFlags = { showInitials:false, showBloodType:true, showAllergies:false, showConditions:false,
      showMedications:false, showContacts:false, showPhysician:false, aiChatbotEnabled:true };
    try {
      await json("/emergency/privacy", wearer, payload("PATCH", publicFlags));
      const qr = await json("/emergency/qr", wearer, { method: "POST" });
      capabilityPath = "/emergency/" + encodeURIComponent(qr.token);
      const tag = encodeURIComponent((await json("/nfc", wearer, { method: "POST" })).token);
      tagPath = "/nfc/" + tag;
      if (!(await json(tagPath)).valid) throw new Error("Issued NFC capability is unavailable");
      const publicView = await json(capabilityPath);
      const publicTag = await json("/emergency/" + tag);
      for (const view of [publicView, publicTag]) {
        if (Object.keys(view.visible || {}).sort().join(",") !== "bloodGroup") throw new Error("Unexpected public fields");
      }
      for (const [language, message] of [["en", "A person suddenly collapsed."], ["ar", "شخص فقد الوعي فجأة."]]) {
        const reply = await json(capabilityPath + "/chat", null, payload("POST", { message, language }));
        if (!reply.disclaimer || reply.language !== language) throw new Error("Missing localized public safety notice");
      }
    } finally {
      await json("/emergency/privacy", wearer, payload("PATCH",
        Object.fromEntries(Object.keys(publicFlags).map(key => [key, status.settings[key] === true]))));
      if (capabilityPath) await json("/emergency/mine", wearer, { method: "DELETE" });
    }
    if (!capabilityPath || !tagPath || (await request(capabilityPath)).ok || (await request(tagPath)).ok) throw new Error("Retired synthetic link still opens");
    return "Same QR/NFC fields, English/Arabic safety replies, both revocations verified";
  });

  await check("Report exports", async () => {
    const path = "/reports/dashboard-history";
    const pdf = await request(path, patient, payload("POST", {format: "pdf"}));
    const fhir = await json(path, patient, payload("POST", {format: "fhir"}));
    if (!pdf.ok || fhir.resourceType !== "Bundle") throw new Error("Expected local PDF and FHIR bundle");
    return "PDF and FHIR";
  });

  for (const row of results) console.log(row.status + " " + row.name + ": " + row.detail);
  const passed = results.filter((row) => row.status === "PASS").length;
  console.log(passed + "/" + results.length + " demo flows passed");
  if (passed !== results.length) process.exitCode = 1;
}

main().catch(() => {
  console.error("The local synthetic demo did not start. Check the loopback API and local seed.");
  process.exitCode = 1;
});
