import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HOSPITAL_RECORDS_POLICY } from "../../src/schemas/consent.schema.js";
import { validFullName } from "../../shared/person-names.js";
import { buildShowcase } from "../../scripts/fixtures/showcase-dataset.mjs";
import { SHOWCASE_LOGINS } from "../../scripts/fixtures/showcase-local-logins.mjs";
import { GENERATION, PLACES, ref } from "../../scripts/fixtures/showcase-people.mjs";
import { freshTarget } from "../../scripts/seed-showcase.mjs";
import { extractPdfText } from "../../src/services/pdf.service.js";
import { projectEmergency } from "../../src/services/emergency-projection.js";

const root = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const fixed = new Date("2026-12-27T03:00:00.000Z");
const base = buildShowcase(fixed);
const docs = (kind) => Object.fromEntries(base.rows.filter(([name]) => name === kind).map(([, id, doc]) => [id, doc]));
const dates = (text) => /^\d{4}-\d\d-\d\dT/.test(text);

describe("showcase v4 authored data", () => {
  it("is bilingual, entirely new, and portable without identities, credentials or contact routes from outside the fixture", () => {
    expect(buildShowcase(fixed)).toEqual(base);
    expect(base.asOf).toBe("2026-12-26");
    expect(new Set(SHOWCASE_LOGINS.map(x => x.role)).size).toBe(6);
    expect(new Set(base.people.map(p => p.email)).size).toBe(base.people.length);
    for (const p of base.people) {
      expect(p.email).toMatch(/@onemed\.example$/);
      expect(p.nameEn).toMatch(/[a-z]/i); expect(p.nameAr).toMatch(/[\u0600-\u06ff]/u);
      expect(validFullName(p.nameEn, "en")).toBe(true);
      expect(validFullName(p.nameAr, "ar")).toBe(true);
      expect(p.name).toBe(p.nameEn);
      expect(Object.hasOwn(p, "password")).toBe(false);
    }
    for (const [collection, id, row] of base.rows) {
      expect(id).toMatch(collection === "recordClarifications" ? /^[0-9a-f]{64}$/u : /^sc2_/u);
      expect(row.fixtureGeneration).toBe(GENERATION);
      for (const key of ["password", "phone", "contactPhone", "nationalId", "latitude", "longitude", "token", "linkToken"]) {
        expect(row).not.toHaveProperty(key);
      }
      if (row.contactEmail) expect(row.contactEmail).toMatch(/@onemed\.example$/);
    }
    for (const kind of ["emergencyQr", "nfcTokens", "wearableAccess", "connectionTokens", "userMfa", "authLoginPins", "authStaffPasskeys",
      "staffRegistrationReceipts", "accountInvites", "deviceTokens"]) {
      expect(docs(kind)).toEqual({});
    }
    for (const patient of Object.values(docs("patients"))) expect(projectEmergency(patient).visible).toEqual({});
    expect(JSON.stringify(base.rows)).not.toContain(SHOWCASE_LOGINS[0].password);
  });

  it("exposes only six named, distinct local-only sign-ins and documents each", async () => {
    const guide = await fs.readFile(path.join(root, "documentation", "DEMO-HUB.md"), "utf8");
    const uids = ["nouran", "farida", "mazen", "reem", "hala", "tarek"].map(ref);
    expect(SHOWCASE_LOGINS.map(p => p.uid)).toEqual(uids);
    expect(new Set(SHOWCASE_LOGINS.map(p => p.password)).size).toBe(6);
    const records = JSON.stringify(base);
    for (const p of SHOWCASE_LOGINS) {
      const names = p.name.replace(/^Dr\. /, "").toLowerCase().split(" ");
      expect(p.email).toBe(names[0] + "." + names.at(-1) + "@onemed.example");
      expect(p.password.length >= 16 && /[a-z]/.test(p.password) && /[A-Z]/.test(p.password)
        && /[0-9]/.test(p.password) && /[^a-zA-Z0-9]/.test(p.password)).toBe(true);
      expect(records.includes(p.password)).toBe(false);
      expect(guide.includes("`" + p.email + "` | `" + p.password + "`")).toBe(true);
    }
  });

  it("fills role-specific profiles, bilingual facilities and distinct historical staff requests", () => {
    const users = docs("users");
    const organizations = { ...docs("institutions"), ...docs("pharmacies") };
    for (const organization of Object.values(organizations)) {
      expect(organization.name).toBe(organization.nameEn);
      expect(organization.nameEn).toMatch(/\p{Script=Latin}/u);
      expect(organization.nameAr).toMatch(/\p{Script=Arabic}/u);
      expect(organization.nameAr).not.toMatch(/\p{Script=Latin}/u);
      expect(organization.city).toBeTruthy();
      expect(organization.licenseNumber).toMatch(/^FIXTURE-/u);
      expect(organization.contactEmail).toMatch(/@onemed\.example$/u);
    }
    for (const user of Object.values(users)) {
      if (user.role !== "patient") expect(user.workTitle).toMatch(/\p{Script=Latin}.*\p{Script=Arabic}/u);
      if (user.institutionId) expect(organizations[user.institutionId]).toBeDefined();
    }
    const requests = docs("staffRegistrationRequests");
    expect(new Set(Object.values(requests).map(row => row.status)))
      .toEqual(new Set(["pending", "approved", "declined"]));
    for (const req of Object.values(requests)) {
      expect(validFullName(req.nameEn, "en") && validFullName(req.nameAr, "ar")).toBe(true);
      expect(req.email).toMatch(/@onemed\.example$/u);
      expect(Date.parse(req.expiresAt) - Date.parse(req.createdAt)).toBe(30 * 86400000);
      if (req.organizationId) {
        expect(req.facility).toBeNull();
        expect(organizations[req.organizationId].name).toEqual(req.organizationName);
      } else {
        expect(req.facility).toMatchObject({ name: req.organizationName, nameEn: req.organizationName });
        expect(Object.values(organizations).some(row => row.name === req.organizationName)).toBe(false);
        expect(Object.values(users).some(row => row.email === req.email)).toBe(false);
      }
      if (req.reviewedAt) {
        expect(req.createdAt < req.reviewedAt && req.reviewedAt < req.expiresAt).toBe(true);
        expect(users[req.reviewedBy].role).toBe("admin");
      }
    }
    const pending = requests[ref("request_pharmacy_open")];
    expect(pending.status).toBe("pending");
    const approved = requests[ref("request_hospital_approved")];
    expect(users[ref("dina")]).toMatchObject({ email: approved.email, institutionId: approved.organizationId });
    expect(approved.reviewedAt < users[ref("dina")].createdAt).toBe(true);
    expect(requests[ref("request_pharmacy_declined")].reason).toBeTruthy();
  });

  it("includes active and past courses, recorded and unknown allergies, and linked immutable source clarifications", () => {
    const users = docs("users"), records = docs("records"), patients = docs("patients");
    expect(Object.values(patients).filter(row => row.allergies.length).length).toBeGreaterThan(2);
    expect(patients[ref("shenouda")]).toMatchObject({ allergies: [], chronicDiseases: [], activeMedications: [] });
    expect(patients[ref("shenouda")]).not.toHaveProperty("bloodGroup");
    const courses = Object.values(docs("medicationCourses"));
    expect(courses.map(row => row.status)).toContain("active");
    expect(courses.map(row => row.status)).toContain("past");
    for (const course of courses) {
      expect(patients[course.patientId]).toBeDefined();
      expect(course.documented).toBe(true);
      if (course.status === "past") expect(course.startDate <= course.endDate).toBe(true);
    }
    expect(Object.keys(docs("recordClarifications"))).toHaveLength(2);
    for (const note of Object.values(docs("recordClarifications"))) {
      const record = records[note.recordId];
      expect(record).toMatchObject({ patientId: note.patientId, reviewed: true, uploadedBy: note.authorId, institutionId: note.institutionId });
      expect(note.authorRole).toBe(users[note.authorId].role);
      expect(note.createdAt > record.createdAt && note.createdAt < fixed.toISOString()).toBe(true);
    }
  });

  it("preserves encounter, grant and pharmacy relationships and a plausible, elapsed chronology", () => {
    const patient = docs("patients"), users = docs("users"), doctor = docs("doctors"), org = { ...docs("institutions"), ...docs("pharmacies") };
    const grants = Object.values(docs("consents")), threads = docs("conversations"), messages = docs("messages");
    const orders = docs("prescriptions"), assignments = docs("pharmacyAssignments");
    const reviewed = Object.values(docs("records")), drafts = Object.values(docs("recordDrafts"));
    expect(reviewed).toHaveLength(61); expect(drafts).toHaveLength(1);
    for (const r of [...reviewed, ...drafts]) {
      expect(patient[r.patientId]).toBeDefined();
      expect(users[r.uploadedBy].institutionId).toBe(r.institutionId);
      expect(r.createdAt >= patient[r.patientId].createdAt && r.updatedAt >= r.createdAt && r.updatedAt < fixed.toISOString()).toBe(true);
      if (r.reviewed) expect(dates(r.observedAt) && r.observedAt <= r.createdAt && r.lifecycle === "accessible").toBe(true);
      else expect(r.status).toBe("needs_review");
    }
    for (const g of grants) {
      expect(patient[g.patientId]).toBeDefined(); expect(g.granteeName).toBeTruthy();
      expect((g.granteeType === "doctor" ? doctor : org)[g.granteeId]).toBeDefined();
      expect(g.grantedAt < g.expiresAt).toBe(true);
      if (g.status === "revoked") expect(g.revokedAt >= g.grantedAt && g.revokedAt < fixed.toISOString()).toBe(true);
    }
    for (const [id, rx] of Object.entries(orders)) {
      expect(patient[rx.patientId]).toBeDefined(); expect(users[rx.doctorId].institutionId).toBe(rx.institutionId);
      const writtenAt = rx.confirmedAt ?? rx.createdAt;
      expect(grants.some(g => g.patientId === rx.patientId && g.granteeId === rx.doctorId && g.scope.includes("prescriptions")
        && g.status === "active" && g.grantedAt <= writtenAt && writtenAt < g.expiresAt)).toBe(true);
      if (rx.status === "pending") {
        expect(rx).not.toHaveProperty("confirmedAt");
        expect(rx).toMatchObject({ orderStatus: null, pharmacyId: null, conversationId: null, currentAssignmentId: null });
        continue;
      }
      expect(rx.date <= rx.confirmedAt && rx.confirmedAt <= rx.updatedAt && rx.updatedAt < fixed.toISOString()).toBe(true);
      if (!rx.pharmacyId) { expect(rx.currentAssignmentId).toBeNull(); continue; }
      expect(assignments[rx.currentAssignmentId]).toMatchObject({ orderId: id, state: "current", patientId: rx.patientId,
        pharmacyId: rx.pharmacyId, orderStatus: rx.orderStatus, conversationId: rx.conversationId });
      expect(threads[rx.conversationId]).toMatchObject({ orderId: id, patientId: rx.patientId,
        assignmentId: rx.currentAssignmentId, pharmacyId: rx.pharmacyId });
      expect(assignments[rx.currentAssignmentId].assignedAt >= rx.confirmedAt).toBe(true);
    }
    for (const [id, thread] of Object.entries(threads)) {
      const log = Object.entries(messages).filter(([, m]) => m.conversationId === id).sort(([, a], [, b]) => a.sentAt.localeCompare(b.sentAt));
      expect(log[0][1].sentAt >= thread.createdAt && thread.updatedAt < fixed.toISOString()).toBe(true);
      expect(thread.lastId).toBe(log.at(-1)[0]); expect(thread.updatedAt).toBe(log.at(-1)[1].sentAt);
      expect(thread.sentByPatient).toBe(log.filter(([, m]) => m.senderId === thread.patientId).length);
      expect(thread.sentByStaff + thread.sentByPatient).toBe(log.length);
      for (const [, m] of log) expect(m.senderId === thread.patientId ||
        (thread.role === "pharmacy" ? users[m.senderId].institutionId === thread.pharmacyId : m.senderId === thread.otherUserId)).toBe(true);
    }
    const rosterOnly = ref("shenouda"), hospitalOnly = ref("soraya");
    expect(grants.some(g => g.patientId === rosterOnly)).toBe(false);
    expect(grants.some(g => g.patientId === hospitalOnly && g.granteeType === "doctor")).toBe(false);
    expect(grants.some(g => g.patientId === hospitalOnly && g.granteeKind === "hospital"
      && g.scope.join() === "records" && g.accessPolicy === HOSPITAL_RECORDS_POLICY)).toBe(true);
  });
});

describe("showcase seed isolation and HTTP entry points", () => {
  let temp, work, data, isolated, server, origin;
  const node = (...args) => spawnSync(process.execPath, args, {
    cwd: root, env: isolated, windowsHide: true, timeout: 30000, encoding: "utf8",
  });
  const api = async (p, token, body) => {
    const res = await fetch(origin + "/api" + p, {
      method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) },
      redirect: "error", ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(10000),
    });
    return { status: res.status, data: await res.json() };
  };
  beforeAll(async () => {
    temp = await fs.realpath(tmpdir());
    work = await fs.realpath(await fs.mkdtemp(path.join(temp, "onemed-showcase-")));
    data = path.join(work, "data");
    const os = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
      /^(?:path|systemroot|windir|comspec|temp|tmp|tmpdir|home|userprofile|appdata|localappdata|lang|lc_.+)$/i.test(name)));
    isolated = { ...os, ONEMED_SHOWCASE: "1", NODE_ENV: "test", HOST: "127.0.0.1", PERSISTENCE: "local",
      AUTH_PROVIDER: "local", STORAGE_DRIVER: "local", MFA_ENABLED: "false", FIREBASE_PHONE_AUTH: "false",
      AUTH_OTP_DEV_DELIVERY: "false", LLM_DRIVER: "direct", LOCAL_DATA_DIR: data, BACKUP_DIR: path.join(work, "backups"),
      UPLOAD_DIR: path.join(work, "uploads"), GOOGLE_APPLICATION_CREDENTIALS: path.join(work, ".no-service-account"),
      DOTENV_CONFIG_PATH: path.join(work, ".no-env"), AUTH_JWT_SECRET: "showcase-test-only-not-a-provider-secret-12345" };
  });
  afterAll(async () => {
    if (server && server.exitCode === null && server.signalCode === null) {
      const closed = once(server, "exit"); server.kill(); await closed;
    }
    if (work) {
      const real = await fs.realpath(work);
      if (real !== work || path.dirname(real) !== temp || !/^onemed-showcase-[a-zA-Z0-9]{6}$/.test(path.basename(real))) {
        throw new Error("Unexpected temporary workspace");
      }
      await fs.rm(real, { recursive: true, force: true });
    }
  });

  it("refuses implicit, cloud, production and non-showcase targets before provisioning", async () => {
    for (const patch of [{ ONEMED_SHOWCASE: "" }, { NODE_ENV: "production" }, { HOST: "0.0.0.0" },
      { AUTH_PROVIDER: "firebase" }, { PERSISTENCE: "firestore" }, { STORAGE_DRIVER: "firebase" }, { MFA_ENABLED: "true" },
      { FIRESTORE_EMULATOR_HOST: "localhost:9191" }, { GEMINI_API_KEY: "not-real" },
      { LOCAL_DATA_DIR: path.join(work, "unrelated") },
      ...[2, 3].map(v => ({ LOCAL_DATA_DIR: path.join(root, "data", "showcase-v" + v, "data") })),
      { GOOGLE_APPLICATION_CREDENTIALS: path.join(work, "wrong.json") }]) {
      await expect(freshTarget({ ...isolated, ...patch })).rejects.toMatchObject({ code: "SHOWCASE_REFUSED" });
    }
    expect(await fs.readdir(work)).toEqual([]);
    const unrelated = path.join(work, "existing-note.txt");
    await fs.writeFile(unrelated, "not a fixture", {flag: "wx"});
    await expect(freshTarget(isolated)).rejects.toMatchObject({ code: "SHOWCASE_REFUSED" });
    expect(await fs.readFile(unrelated, "utf8")).toBe("not a fixture");
    await fs.unlink(unrelated);
  });

  it("initializes once and a repeat cannot change any bytes or regenerate identities", async () => {
    const initial = node("scripts/seed-showcase.mjs");
    expect(initial.stderr).toBe(""); expect(initial.status).toBe(0);
    const report = JSON.parse(initial.stdout);
    expect(report).toMatchObject({ generation: GENERATION, counts: { patients: 16, users: 26, guidelineChunks: 30, recordDrafts: 1,
      medicationCourses: 4, recordClarifications: 2, prescriptions: 16, staffRegistrationRequests: 4 } });
    const file = path.join(data, "local-db.json"), before = await fs.readFile(file);
    const rerun = node("scripts/seed-showcase.mjs");
    expect(rerun.status).not.toBe(0); expect(rerun.stderr).toContain("not empty");
    expect((await fs.readFile(file)).equals(before)).toBe(true);
    expect(await fs.readdir(data)).toEqual(["local-db.json"]);
    const db = JSON.parse(before.toString("utf8")).collections;
    expect(db.seedRuns.showcase_v4.generation).toBe(GENERATION);
    expect(Object.values(db.users).every(p => p.fixtureGeneration === GENERATION && !p.mfaEnabled && p.legacyMfaOptOut === true)).toBe(true);
    for (const kind of ["authLoginPins", "userMfa", "staffRegistrationReceipts", "accountInvites"]) expect(db).not.toHaveProperty(kind);
    expect(Object.keys(db.authUsers).every(id => id.startsWith("sc2_"))).toBe(true);
    for (const u of SHOWCASE_LOGINS) expect(before.includes(Buffer.from(u.password))).toBe(false);
    expect(Object.values(db.guidelineChunks).every(g => g.embeddingModel === "offline-256" && g.reviewStatus === "needs_physician_review")).toBe(true);
  });

  it("lets six new personas sign in and see only their own real API workflows", async () => {
    const code = "import app from './src/app.js';const srv=app.listen(0,'127.0.0.1',()=>process.send(srv.address().port));";
    server = spawn(process.execPath, ["--input-type=module", "-e", code], {
      cwd: root, env: isolated, stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true,
    });
    const port = await new Promise((resolve, reject) => {
      server.once("message", resolve); server.once("error", reject); server.once("exit", () => reject(Error("Fixture API exited")));
    });
    origin = "http://127.0.0.1:" + port;
    const tokens = {};
    for (const p of SHOWCASE_LOGINS) {
      const login = await api("/auth/login", null, { email: p.email, password: p.password });
      expect(login.status).toBe(200);
      const { nameEn, nameAr } = base.people.find(person => person.uid === p.uid);
      expect(login.data.user).toMatchObject({ uid: p.uid, role: p.role, email: p.email, nameEn, nameAr });
      expect(login.data.accessToken).toBeTruthy(); tokens[p.role] = login.data.accessToken;
    }
    const first = SHOWCASE_LOGINS[0];
    const wrong = await api("/auth/login", null, { email: first.email, password: SHOWCASE_LOGINS[1].password });
    expect(wrong.status).toBe(401);
    const { patient, doctor, lab_staff: lab, pharmacy, hospital_admin: hospital, admin } = tokens;
    const file = await fetch(origin + "/api/reports/dashboard-history", {
      method: "POST", headers: { authorization: "Bearer " + patient, "content-type": "application/json" },
      body: JSON.stringify({ format: "pdf" }), redirect: "error", signal: AbortSignal.timeout(10000),
    });
    expect(file.status).toBe(200);
    const { text } = await extractPdfText(Buffer.from(await file.arrayBuffer()));
    expect(text).toContain("Synthetic showcase");
    expect(text).toContain("Confidential");
    const own = await api("/patients/me", patient);
    expect(own.data.id).toBe(ref("nouran"));
    expect(own.data.allergies[0]).toMatch(/Penicillin/u);
    const course = await api("/analytics/dashboard/medications", patient);
    expect(course.data.courses).toMatchObject([{ id: ref("course_nouran"), status: "active" }]);
    expect((await api("/emergency/mine", patient)).data.visible).toEqual({});
    expect((await api("/records", patient)).data.items.every(r => r.patientId === ref("nouran") && r.reviewed)).toBe(true);
    expect((await api("/records/pending", lab)).data.items.map(r => r.id)).toEqual([ref("lab_hold_hanan")]);
    expect((await api("/records/" + ref("lab_hold_hanan"), patient)).status).toBe(404);
    expect((await api("/patients/" + ref("nouran") + "/records", doctor)).data.records.length).toBeGreaterThan(3);
    const assignedRecords = await api("/patients/" + ref("soraya") + "/records", doctor);
    expect(assignedRecords.status).toBe(200);
    expect(assignedRecords.data.records.length).toBeGreaterThan(0);
    expect(assignedRecords.data.records.every(r => r.reviewed && r.patientId === ref("soraya"))).toBe(true);
    expect((await api("/patients/" + ref("soraya") + "/prescriptions", doctor)).status).toBe(403);
    expect((await api("/patients/" + ref("shenouda") + "/records", doctor)).status).toBe(403);
    const held = await api("/pharmacy/orders", pharmacy);
    expect(held.data.orders.some(rx => rx.id === ref("rx_nouran_pickup") && rx.orderStatus === "ready")).toBe(true);
    const messages = await api("/messages/conversations/" + ref("thread_nouran_pickup") + "/messages", patient);
    expect(messages.data.messages).toHaveLength(2);
    expect((await api("/fulfillment/pharmacies", patient)).data.pharmacies).toHaveLength(3);
    const staffQueue = "/admin/staff-registration/requests";
    for (const status of ["pending", "approved", "declined"]) {
      const queue = await api(staffQueue + "?status=" + status, admin);
      expect(queue.status).toBe(200);
      expect(queue.data.items.length).toBeGreaterThan(0);
      expect(queue.data.items.every(row => row.status === status)).toBe(true);
      if (status === "pending") expect(queue.data.items.find(row => row.id === ref("request_pharmacy_open")).facility)
        .toMatchObject({ nameEn: "OneMed Smouha Pharmacy" });
    }
    expect((await api(staffQueue, lab)).status).toBe(403);
    const publicPharmacies = await api("/staff-registration/organizations?role=pharmacy");
    expect(publicPharmacies.data.items).toHaveLength(3);
    expect(publicPharmacies.data.items.every(row => typeof row.nameAr === "string")).toBe(true);
    expect(publicPharmacies.data.items.some(row => row.name === "OneMed Smouha Pharmacy")).toBe(false);
    const draftPath = "/prescriptions/" + ref("rx_nouran_unpublished");
    expect((await api(draftPath, doctor)).data).toMatchObject({ status: "pending", pharmacyId: null });
    expect((await api(draftPath, patient)).status).toBe(404);
    const clinicClarification = "/records/" + ref("followup_note_nouran") + "/clarifications";
    const labClarification = "/records/" + ref("sugar_2_nouran") + "/clarifications";
    expect((await api(clinicClarification, doctor)).data).toMatchObject({
      mayAppend: true, items: [{ authorRole: "doctor" }],
    });
    expect((await api(clinicClarification, patient)).data).toMatchObject({
      mayAppend: false, items: [{ authorRole: "doctor" }],
    });
    expect((await api(labClarification, lab)).data).toMatchObject({
      mayAppend: true, items: [{ authorRole: "lab_staff" }],
    });
    expect((await api(clinicClarification, lab)).status).toBe(404);
    expect((await api("/hospital-admin/patients", hospital)).data.patients).toHaveLength(10);
    expect((await api("/admin/organizations?type=lab&status=pending", admin)).data.organizations.some(o => o.id === PLACES.pending)).toBe(true);
    for (const role of [hospital, admin]) expect((await api("/patients/" + ref("nouran") + "/records", role)).status).toBe(403);
    const selected = await api("/fulfillment/order/" + ref("rx_nouran_open") + "/pharmacy", patient, { pharmacyId: PLACES.quay });
    expect(selected.data.order?.orderStatus).toBe("received");
    expect((await api("/auth/login", null, { email: "mona.patient@example.com", password: "Demo!onemed1" })).status).toBe(401);
  }, 25000);
});
