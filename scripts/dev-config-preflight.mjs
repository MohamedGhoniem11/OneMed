// Offline, read-only validation. This child receives API settings only; it never imports
// app.js, initializes a Firebase client, fetches a token, or accesses a database.
import { createPrivateKey } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const raw = process.env;
const value = name => raw[name]?.trim() ?? "";
const problems = new Set();
const issue = key => problems.add(key);

const projectId = value("FIREBASE_PROJECT_ID");
if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId)) issue("FIREBASE_PROJECT_ID");
if (!/^AIza[A-Za-z0-9_-]{35}$/.test(value("FIREBASE_API_KEY"))) issue("FIREBASE_API_KEY");
if (value("PERSISTENCE") && value("PERSISTENCE") !== "firestore") issue("PERSISTENCE");
if (value("AUTH_PROVIDER") && value("AUTH_PROVIDER") !== "firebase") issue("AUTH_PROVIDER");
if (!["true", "1", "yes", "on"].includes(value("MFA_ENABLED").toLowerCase())) issue("MFA_ENABLED");
if (!["", "false", "0", "no", "off"].includes(value("AUTH_OTP_DEV_DELIVERY").toLowerCase())) issue("AUTH_OTP_DEV_DELIVERY");
if (!["", "false", "0", "no", "off"].includes(value("RATE_LIMIT_DISABLED").toLowerCase())) issue("RATE_LIMIT_DISABLED");
if (!value("AUTH_JWT_SECRET") || value("AUTH_JWT_SECRET").length < 32) issue("AUTH_JWT_SECRET");
if (!/^[a-f\d]{64}$/i.test(value("UPLOAD_ENCRYPTION_KEY"))) issue("UPLOAD_ENCRYPTION_KEY");
const llm = value("LLM_DRIVER") || "direct";
if (llm === "direct") {
  // Accept provider key formats without hard-coding a specific Google prefix.
  if (!/^[A-Za-z0-9._~-]{20,256}$/.test(value("GEMINI_API_KEY"))) issue("GEMINI_API_KEY");
} else if (llm === "cloud") {
  if (!value("FUNCTIONS_BASE_URL")) issue("FUNCTIONS_BASE_URL");
  if (!/^[A-Za-z0-9._~-]{32,256}$/.test(value("CLOUD_AI_SHARED_TOKEN"))) issue("CLOUD_AI_SHARED_TOKEN");
} else issue("LLM_DRIVER");
if (!["local", "firebase"].includes(value("STORAGE_DRIVER"))) issue("STORAGE_DRIVER");
if (value("STORAGE_DRIVER") === "firebase" && !/^[a-z0-9][a-z0-9._-]{1,220}[a-z0-9]$/.test(value("FIREBASE_STORAGE_BUCKET"))) issue("FIREBASE_STORAGE_BUCKET");
if (["FIRESTORE_EMULATOR_HOST","FIREBASE_AUTH_EMULATOR_HOST","FIREBASE_STORAGE_EMULATOR_HOST","STORAGE_EMULATOR_HOST"].some(k => value(k))) issue("EMULATOR_SETTINGS");
if (value("AUTH_COOKIE_NAME") && (!/^[A-Za-z0-9_-]+$/.test(value("AUTH_COOKIE_NAME")) || /^onemed_showcase(?:_|$)/i.test(value("AUTH_COOKIE_NAME")))) issue("AUTH_COOKIE_NAME");

const inline = value("FIREBASE_SERVICE_ACCOUNT_JSON");
const file = value("GOOGLE_APPLICATION_CREDENTIALS");
try {
  if (Boolean(inline) === Boolean(file)) throw Error();
  let account;
  if (file) {
    // In particular, do not touch network shares or devices during preflight.
    if (/^[\\/]{2}/.test(file)) throw Error();
    const resolved = path.resolve(root, file);
    const stat = statSync(resolved);
    if (!stat.isFile() || stat.size > 128 * 1024) throw Error();
    account = JSON.parse(readFileSync(resolved, "utf8"));
  } else {
    if (inline.length > 128 * 1024) throw Error();
    account = JSON.parse(inline);
  }
  if (account?.type !== "service_account" || account.project_id !== projectId ||
      !/^[^\s@]+@[^\s@]+\.gserviceaccount\.com$/i.test(account.client_email ?? "") ||
      typeof account.private_key !== "string" || createPrivateKey(account.private_key).asymmetricKeyType !== "rsa") throw Error();
} catch { issue("SERVICE_ACCOUNT"); }

if (!problems.size) {
  try {
    // Same config validation as the API, without starting it. Only allow the
    // setting NAME into diagnostics; a thrown message could contain private input.
    const { env } = await import("../src/config/env.js");
    if (env.persistence !== "firestore" || env.authProvider !== "firebase") issue("FIREBASE_PROVIDERS");
  } catch (e) {
    if (e.code !== "CONFIG_ERROR") process.exit(2);
    const name = /^([A-Z][A-Z0-9_]+)\b/.exec(e.message)?.[1];
    issue(name && Object.hasOwn(raw, name) ? name : "API_SETTINGS");
  }
}
process.stdout.write(JSON.stringify([...problems]));
