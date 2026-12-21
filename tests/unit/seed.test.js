import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { buildAdminFixtures } from "../../scripts/seed-admin-fixtures.mjs";

const script = fileURLToPath(new URL("../../scripts/seed.mjs", import.meta.url));
const root = path.dirname(path.dirname(script));
const dbFile = (dataDir) => path.join(dataDir, "local-db.json");

const tempRoot = path.join(root, "tests", ".tmp-data");
const ownedDirs = [];
function freshDataDir() {
  fs.mkdirSync(tempRoot, { recursive: true });
  const dataDir = fs.mkdtempSync(path.join(tempRoot, "seed-"));
  ownedDirs.push(dataDir);
  return dataDir;
}

afterAll(() => {
  const parent = fs.realpathSync(tempRoot);
  for (const dir of ownedDirs) {
    const resolved = fs.realpathSync(dir);
    if (path.dirname(resolved) !== parent || !path.basename(resolved).startsWith("seed-")) {
      throw new Error("Unexpected seed test data directory");
    }
    fs.rmSync(resolved, { recursive: true, force: true });
  }
});

function seedOptions(localDataDir, overrides = {}) {
  return {
    cwd: root,
    encoding: "utf8",
    timeout: 35_000,
    env: {
      ...process.env,
      NODE_ENV: "test",
      LOCAL_DATA_DIR: localDataDir,
      DOTENV_CONFIG_PATH: path.join(localDataDir, "not-present.env"),
      PERSISTENCE: "",
      AUTH_PROVIDER: "",
      MFA_ENABLED: "false",
      AUTH_OTP_DEV_DELIVERY: "false",
      FIREBASE_PHONE_AUTH: "false",
      ...overrides,
    },
  };
}

function runSeed(localDataDir, overrides = {}, args = []) {
  return spawnSync(process.execPath, [script, ...args], seedOptions(localDataDir, overrides));
}

describe("local synthetic seeding", () => {
  it("seeds the six-role cohort by default and leaves the database byte-identical on replay", () => {
    const dataDir = freshDataDir();
    const emulatorConfig = {
      FIRESTORE_EMULATOR_HOST: "127.0.0.1:1",
      FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:1",
    };
    const first = runSeed(dataDir, emulatorConfig);
    expect(first.status).toBe(0);
    expect(first.stdout).toContain("Seed complete:");
    expect(/\bom_(em|nfc|rx)_/.test(first.stdout)).toBe(false);

    const initial = fs.readFileSync(dbFile(dataDir));
    const db = JSON.parse(initial.toString("utf8"));
    const allRows = (collection) => Object.entries(db.collections[collection] ?? {}).map(([id, row]) => ({ id, ...row }));
    const rows = (collection) => allRows(collection).filter(({ id, patientId }) => !id.startsWith("demo8_")
      && (!(["emergencyQr", "wearableAccess"].includes(collection)) || patientId === "user_patient_1"));
    expect(rows("users").map(({ role }) => role).sort()).toEqual([
      "admin", "doctor", "doctor", "hospital_admin", "lab_staff",
      "patient", "patient", "patient", "patient", "patient", "patient", "pharmacy",
    ]);
    expect(allRows("users").every(({ email, mfaEnabled }) =>
      email.endsWith("@example.com") && mfaEnabled === false)).toBe(true);
    expect(rows("authUsers")).toHaveLength(12);
    expect(rows("userMfa")).toHaveLength(0);
    expect(rows("institutions")).toHaveLength(5);
    expect(rows("pharmacies")).toHaveLength(6);
    const approved = rows("pharmacies").filter(({ status }) => status === "approved");
    expect(approved).toHaveLength(5);
    expect([...new Set(approved.map(({ city }) => city))].sort()).toEqual(["Alexandria", "Cairo"]);
    expect(rows("pharmacies").filter(({ status }) => status === "pending")).toHaveLength(1);

    const prescriptions = rows("prescriptions");
    expect(prescriptions).toHaveLength(7);
    const unassigned = prescriptions.filter(({ pharmacyId }) => pharmacyId === null);
    expect(unassigned).toHaveLength(4);
    expect(unassigned.every(({ orderStatus, currentAssignmentId, conversationId }) =>
      orderStatus === null && currentAssignmentId === null && conversationId === null)).toBe(true);
    expect(prescriptions.every((rx) => !Object.hasOwn(rx, "linkToken")
      && !Object.hasOwn(rx, "fulfillmentLink") && !Object.hasOwn(rx, "whatsappUrl"))).toBe(true);
    expect(rows("fulfillmentLinks")).toHaveLength(0);
    expect([...new Set(rows("pharmacies").map(({ city }) => city))].sort()).toEqual(["Alexandria", "Cairo"]);
    expect(rows("pharmacies").every((pharmacy) =>
      !Object.hasOwn(pharmacy, "rating") && !Object.hasOwn(pharmacy, "whatsapp"))).toBe(true);
    const assignments = rows("pharmacyAssignments");
    expect(assignments).toHaveLength(3);
    for (const [rxId, rx] of Object.entries(db.collections.prescriptions).filter(([id, rx]) => !id.startsWith("demo8_") && rx.pharmacyId)) {
      const assignment = db.collections.pharmacyAssignments[rx.currentAssignmentId];
      expect(assignment).toMatchObject({
        orderId: rxId, pharmacyId: rx.pharmacyId, patientId: rx.patientId,
        conversationId: rx.conversationId, state: "current", orderStatus: rx.orderStatus,
      });
      const thread = db.collections.conversations[rx.conversationId];
      expect(thread).toMatchObject({
        role: "pharmacy", patientId: rx.patientId, pharmacyId: rx.pharmacyId, orderId: rxId,
        assignmentId: rx.currentAssignmentId, sentByPatient: 0, sentByStaff: 0,
      });
    }
    expect(prescriptions.filter(({ orderStatus }) => orderStatus === "completed")).toHaveLength(1);
    expect(prescriptions.filter(({ pharmacyId, orderStatus }) =>
      pharmacyId && orderStatus !== "completed")).toHaveLength(2);
    const firstClinicalFixtures = rows("records").filter(row => !row.id.startsWith("demo10_"));
    const dashboardFixtures = rows("records").filter(row => row.id.startsWith("demo10_"));
    expect(firstClinicalFixtures).toHaveLength(23);
    expect(dashboardFixtures).toHaveLength(9);
    expect(dashboardFixtures.every(row => row.patientId === "user_patient_1" && row.reviewed === true)).toBe(true);
    const courses = allRows("medicationCourses");
    expect(courses.map(row => [row.status, row.startDate, row.endDate])).toEqual(expect.arrayContaining([
      ["active", "2026-09-15", null], ["past", "2026-04-01", "2026-06-01"], ["past", null, null],
    ]));
    expect(courses).toHaveLength(3);
    expect(rows("records").filter(({ reviewed, lifecycle }) =>
      reviewed === false && lifecycle === "manual_review")).toHaveLength(1);
    const grants = rows("consents");
    expect(grants).toHaveLength(26);
    expect(new Set(grants.map(({ patientId, granteeType, granteeId }) =>
      [patientId, granteeType, granteeId].join(":"))).size).toBe(grants.length);
    const guidelines = rows("guidelineChunks");
    expect(guidelines).toHaveLength(30);
    expect(new Set(guidelines.map(({ topic }) => topic)).size).toBe(15);
    expect(guidelines.filter(({ language }) => language === "ar")).toHaveLength(15);
    expect(guidelines.filter(({ language }) => language === "en")).toHaveLength(15);
    expect(guidelines.every(({ embedding, embeddingDimensions, embeddingModel, reviewStatus }) =>
      reviewStatus === "needs_physician_review" && embeddingModel === "offline-256"
      && embeddingDimensions === 256 && embedding.length === 256)).toBe(true);
    expect(rows("conversations")).toHaveLength(5);
    expect(rows("messages")).toHaveLength(3);
    expect(rows("emergencyQr")).toHaveLength(1);
    expect(rows("nfcTokens")).toHaveLength(1);
    const wearable = rows("wearableAccess");
    expect(wearable).toHaveLength(1);
    expect(wearable[0]).toMatchObject({ schemaVersion: 3, qr: { id: expect.any(String) }, nfc: { id: expect.any(String) } });
    expect(rows("notifications")).toHaveLength(1);

    const generated = buildAdminFixtures();
    expect(allRows("users")).toHaveLength(63);
    expect(allRows("authUsers")).toHaveLength(63);
    expect(allRows("patients")).toHaveLength(47);
    expect(allRows("doctors")).toHaveLength(8);
    expect(allRows("institutions")).toHaveLength(8);
    const hospitals = allRows("institutions").filter((org) => org.organizationType === "hospital" && org.organizationStatus === "active");
    expect(hospitals).toHaveLength(3);
    const enrollments = allRows("hospitalEnrollments");
    expect(enrollments).toHaveLength(41);
    const counts = hospitals.map((org) => {
      const related = enrollments.filter((row) => row.hospitalId === org.id && row.patientAgreed === true && row.state === "active");
      expect(allRows("users").some((user) => user.role === "hospital_admin" && user.organizationAdmin && user.institutionId === org.id)).toBe(true);
      expect(new Set(related.map(({ patientId }) => patientId)).size).toBe(related.length);
      return related.length;
    });
    expect(counts.sort((a, b) => a - b)).toEqual([9, 13, 19]);
    expect(allRows("institutions").filter(({ organizationType }) => organizationType === "lab")).toHaveLength(3);
    expect(allRows("institutions").some(({ organizationStatus }) => organizationStatus === "suspended")).toBe(true);
    expect(allRows("institutions").some(({ organizationStatus }) => organizationStatus === "pending")).toBe(true);
    const inactive = allRows("users").filter(({ role, status }) => role === "doctor" && status === "inactive");
    expect(inactive).toHaveLength(1);
    expect(db.collections.authUsers[inactive[0].uid].disabled).toBe(true);
    expect(enrollments.some(({ doctorId }) => doctorId === inactive[0].uid)).toBe(false);

    // All add-on rows (not local credentials) must match a repeatable deterministic fixture.
    expect(generated.rows).toEqual(buildAdminFixtures().rows);
    for (const [collection, id, row] of generated.rows) {
      const { id: _, ...expected } = row;
      expect(db.collections[collection][id]).toEqual(expected);
    }
    const months = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
    for (const [collection, key] of [["records", "observedAt"], ["prescriptions", "confirmedAt"], ["messages", "sentAt"]]) {
      expect([...new Set(allRows(collection).filter(({ id }) => id.startsWith("demo8_"))
        .map((row) => row[key].slice(0, 7)))].sort()).toEqual(months);
    }
    expect(allRows("prescriptions").every((rx) => !Object.hasOwn(rx, "linkToken")
      && !Object.hasOwn(rx, "fulfillmentLink") && !Object.hasOwn(rx, "whatsappUrl"))).toBe(true);
    expect(allRows("wearableAccess")).toHaveLength(18);
    const auditRows = allRows("accessLog");
    const audit = auditRows.filter(({ id }) => id.startsWith("demo8_history_"));
    expect(audit).toHaveLength(generated.audit.length);
    expect(auditRows.filter(({ action }) => action === "account_invite_issued")).toHaveLength(1);
    expect(audit.every(({ actorId, patientId, version, id }) => version === 2
      && /^demo8_history_[0-9]+$/.test(id) && [actorId, patientId].every((ref) => ref === null || /^a1_[0-9a-f]{64}$/.test(ref)))).toBe(true);
    expect([...new Set(audit.filter(({ action }) => ["emergency_page_viewed", "nfc_scanned"].includes(action))
      .map(({ createdAt }) => createdAt.slice(0, 7)))].sort()).toEqual(months);
    const invite = allRows("accountInvites")[0];
    expect(allRows("accountInvites")).toHaveLength(1);
    expect(invite).toMatchObject({ organizationId: hospitals[0].id, role: "doctor", state: "pending" });
    const ttl = Date.parse(invite.expiresAt) - Date.parse(invite.createdAt);
    expect(Math.abs(ttl - 72 * 3_600_000)).toBeLessThan(5000);
    expect(/^[0-9a-f]{64}$/.test(invite.id) && Boolean(db.collections.accountInvitePointers[invite.pointer])).toBe(true);
    expect(["token", "acceptPath", "url", "password"].every((field) => !Object.hasOwn(invite, field))).toBe(true);

    // Preserve normal local edits and never resynchronize a user's tenant.
    db.collections.users.user_doctor_1.institutionId = "inst_nasr_clinic";
    db.collections.hospitalDepartments.demo8_dept_alx_1.name = "Locally revised department";
    const modified = Buffer.from(JSON.stringify(db), "utf8");
    fs.writeFileSync(dbFile(dataDir), modified);
    expect(runSeed(dataDir, emulatorConfig).status).toBe(0);
    expect(fs.readFileSync(dbFile(dataDir)).equals(modified)).toBe(true);
  }, 60_000);

  it("enrolls staff fixtures only when local MFA is explicitly turned on", () => {
    const dataDir = freshDataDir();
    const first = runSeed(dataDir, { MFA_ENABLED: "true" });
    expect(first.status).toBe(0);
    const initial = fs.readFileSync(dbFile(dataDir));
    const { collections } = JSON.parse(initial.toString("utf8"));
    const withMfa = Object.values(collections.users).filter(({ mfaEnabled }) => mfaEnabled);
    expect(withMfa.filter(({ uid }) => !uid.startsWith("demo8_")).map(({ role }) => role).sort()).toEqual([
      "admin", "doctor", "doctor", "hospital_admin", "lab_staff",
    ]);
    expect(withMfa.map(({ role }) => role).sort()).toEqual([
      "admin", ...Array(7).fill("doctor"), ...Array(3).fill("hospital_admin"), "lab_staff",
    ]);
    expect(Object.keys(collections.userMfa)).toHaveLength(12);
    expect(runSeed(dataDir, { MFA_ENABLED: "true" }).status).toBe(0);
    expect(fs.readFileSync(dbFile(dataDir)).equals(initial)).toBe(true);
  }, 60_000);

  it("refuses a production or cloud target before creating a database", () => {
    const dataDir = freshDataDir();
    const blocked = [
      runSeed(dataDir, { NODE_ENV: "production" }),
      runSeed(dataDir, { PERSISTENCE: "firestore" }),
      runSeed(dataDir, { AUTH_PROVIDER: "firebase" }),
      runSeed(dataDir, {}, ["--cloud"]),
    ];
    expect(blocked.every(({ status, stderr }) =>
      status === 1 && stderr.includes("Seed refused:"))).toBe(true);
    expect(fs.existsSync(dbFile(dataDir))).toBe(false);
  });

  it("refuses a conflicting local demo email without modifying existing data", () => {
    const dataDir = freshDataDir();
    const initial = Buffer.from(JSON.stringify({
      version: 1,
      collections: {
        authUsers: {
          other_local_uid: { email: "admin.onemed@example.com", claims: { role: "patient" } },
        },
      },
    }), "utf8");
    fs.writeFileSync(dbFile(dataDir), initial);
    const result = runSeed(dataDir);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("an existing account conflicts with a demo identity");
    expect(fs.readFileSync(dbFile(dataDir)).equals(initial)).toBe(true);
  });
  it("preserves a valid unrelated audit chain instead of injecting historical demo observations", () => {
    const dataDir = freshDataDir();
    const opts = seedOptions(dataDir);
    const entry = spawnSync(process.execPath, ["--input-type=module", "-e",
      "import { appendAudit } from './src/services/audit.service.js'; await appendAudit({ action: 'login_failed', resourceType: 'auth' });"], opts);
    expect(entry.status).toBe(0);
    const before = JSON.parse(fs.readFileSync(dbFile(dataDir), "utf8")).collections.accessLog;
    expect(Object.keys(before)).toHaveLength(1);
    expect(runSeed(dataDir).status).toBe(0);
    const seeded = fs.readFileSync(dbFile(dataDir));
    const after = JSON.parse(seeded.toString("utf8")).collections.accessLog;
    const [unrelatedId] = Object.keys(before);
    expect(after[unrelatedId]).toEqual(before[unrelatedId]);
    expect(Object.keys(after).some((id) => id.startsWith("demo8_history_"))).toBe(false);
    expect(Object.values(after).map(({ action }) => action)).toEqual(["login_failed", "account_invite_issued"]);
    expect(runSeed(dataDir).status).toBe(0);
    expect(fs.readFileSync(dbFile(dataDir)).equals(seeded)).toBe(true);
  }, 60_000);

  it("refuses an invalid existing audit chain before any data is modified", () => {
    const dataDir = freshDataDir();
    const before = JSON.stringify({ version: 1, collections: { accessLog: { unrelated: { seq: 4 }}}});
    fs.writeFileSync(dbFile(dataDir), before);
    const result = runSeed(dataDir);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("local audit chain is not valid");
    expect(fs.readFileSync(dbFile(dataDir), "utf8")).toBe(before);
  });
});
