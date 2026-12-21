import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Central, validated environment configuration.
 *
 * The API must boot with zero cloud credentials. When no Firebase credentials
 * are present (and no explicit provider is requested) it runs in `local` mode:
 * a real file-backed store plus backend-issued JWTs. Firebase/Firestore remain
 * the production implementations and are selected automatically once credentials
 * are configured.
 */

export class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = "ConfigError";
    this.code = "CONFIG_ERROR";
  }
}

const projectRoot = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const raw = process.env;

const resolveFromRoot = (p) => (path.isAbsolute(p) ? p : path.resolve(projectRoot, p));

function readString(name, fallback = "") {
  const value = raw[name];
  return typeof value === "string" && value.trim() !== "" ? value.trim() : fallback;
}

function readInt(name, fallback, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  const value = readString(name);
  if (!value) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new ConfigError(`${name} must be an integer between ${min} and ${max}.`);
  }
  return parsed;
}

function readBool(name, fallback = false) {
  const value = readString(name).toLowerCase();
  if (!value) return fallback;
  if (["1", "true", "yes", "on"].includes(value)) return true;
  if (["0", "false", "no", "off"].includes(value)) return false;
  throw new ConfigError(`${name} must be true or false.`);
}

function readEnum(name, allowed, fallback) {
  const value = readString(name, fallback);
  if (!allowed.includes(value)) {
    throw new ConfigError(`${name} must be one of: ${allowed.join(", ")}.`);
  }
  return value;
}

const nodeEnv = readEnum("NODE_ENV", ["development", "test", "production"], "development");

function readHttpUrl(name, value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new ConfigError(`${name} must be a valid HTTP(S) URL.`);
  }
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password
      || url.search || url.hash) {
    throw new ConfigError(`${name} must be an HTTP(S) URL without credentials, a query or a fragment.`);
  }
  return url;
}

function readOrigin(name, value) {
  const url = readHttpUrl(name, value);
  if (url.pathname !== "/") throw new ConfigError(`${name} must contain origins, not paths.`);
  return url.origin;
}

const localDataDir = resolveFromRoot(readString("LOCAL_DATA_DIR", "data"));
const credentialPath = raw.GOOGLE_APPLICATION_CREDENTIALS
  ? resolveFromRoot(raw.GOOGLE_APPLICATION_CREDENTIALS.trim())
  : path.join(projectRoot, "serviceAccountKey.json");
const hasInlineServiceAccount = Boolean(readString("FIREBASE_SERVICE_ACCOUNT_JSON"));
const hasServiceAccountFile = fs.existsSync(credentialPath);
const hasServiceAccount = hasInlineServiceAccount || hasServiceAccountFile;
const hasFirestoreEmulator = Boolean(raw.FIRESTORE_EMULATOR_HOST);
const hasAuthEmulator = Boolean(raw.FIREBASE_AUTH_EMULATOR_HOST);
const hasEmulator = hasFirestoreEmulator || hasAuthEmulator;
const firebaseConfigured = hasServiceAccount || hasEmulator;
const firestoreAvailable = hasServiceAccount || hasFirestoreEmulator;
const authAvailable = hasServiceAccount || hasAuthEmulator;

if (hasInlineServiceAccount) {
  try {
    JSON.parse(raw.FIREBASE_SERVICE_ACCOUNT_JSON);
  } catch {
    throw new ConfigError("FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON.");
  }
}

const persistence = readEnum("PERSISTENCE", ["local", "firestore"], firestoreAvailable ? "firestore" : "local");
const authProvider = readEnum("AUTH_PROVIDER", ["local", "firebase"], authAvailable ? "firebase" : "local");

if (persistence === "firestore" && !firestoreAvailable) {
  throw new ConfigError(
    "PERSISTENCE=firestore requires Firebase credentials: set GOOGLE_APPLICATION_CREDENTIALS to an existing service account JSON, " +
      "or FIREBASE_SERVICE_ACCOUNT_JSON, or FIRESTORE_EMULATOR_HOST. Omit PERSISTENCE to run the local demo store.",
  );
}
if (authProvider === "firebase" && !authAvailable) {
  throw new ConfigError(
    "AUTH_PROVIDER=firebase requires Firebase credentials: set GOOGLE_APPLICATION_CREDENTIALS to an existing service account JSON, " +
      "or FIREBASE_SERVICE_ACCOUNT_JSON, or FIREBASE_AUTH_EMULATOR_HOST. Omit AUTH_PROVIDER to run local auth.",
  );
}

// Password-only mode is for isolated, synthetic local development and tests.
const storageDriver = readEnum("STORAGE_DRIVER", ["local", "firebase"], nodeEnv === "production" ? "firebase" : "local");
const mfaEnabled = readBool("MFA_ENABLED", false);
if (!mfaEnabled && (nodeEnv === "production" || persistence !== "local" || authProvider !== "local" || storageDriver !== "local")) {
  throw new ConfigError("MFA_ENABLED=true is required in production and with non-local identity, persistence, or storage.");
}
const host = readString("HOST", mfaEnabled ? "0.0.0.0" : "localhost");
if (!mfaEnabled && !["localhost", "127.0.0.1", "::1"].includes(host.toLowerCase())) {
  throw new ConfigError("MFA_ENABLED=false requires a loopback HOST (localhost, 127.0.0.1, or ::1).");
}

const authJwtSecret = readString("AUTH_JWT_SECRET");
if (authJwtSecret && authJwtSecret.length < 32) {
  throw new ConfigError("AUTH_JWT_SECRET must be at least 32 characters. Generate one with crypto.randomBytes(48).toString('hex').");
}
if (nodeEnv === "production" && !authJwtSecret) {
  throw new ConfigError(
    "AUTH_JWT_SECRET is required in production. It signs OneMed 15-minute access tokens after the identity provider authenticates the user.",
  );
}

const configuredOrigins = readString("CORS_ORIGINS");
if (nodeEnv === "production" && !configuredOrigins) {
  throw new ConfigError("CORS_ORIGINS is required in production; set an explicit list of app origins.");
}
const corsOrigins = [...new Set((configuredOrigins || "http://localhost:5173,http://localhost:4173")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean)
  .map((origin) => readOrigin("CORS_ORIGINS", origin)))];
if (!corsOrigins.length) throw new ConfigError("CORS_ORIGINS must contain at least one origin.");

// Public links embeds in QR codes/NFC handoffs. Must be the origin the patient browser can reach.
const geminiApiKey = readString("GEMINI_API_KEY");
const geminiModel = readString("GEMINI_MODEL", "gemini-2.5-flash");
const geminiEmbeddingModel = readString("GEMINI_EMBEDDING_MODEL", "gemini-embedding-001");
const geminiEmbeddingDimensions = readInt("GEMINI_EMBEDDING_DIMENSIONS", 3072, { min: 128, max: 3072 });
if (!/^[a-z0-9][a-z0-9._-]*$/i.test(geminiModel) || !/^[a-z0-9][a-z0-9._-]*$/i.test(geminiEmbeddingModel)) {
  throw new ConfigError("GEMINI_MODEL and GEMINI_EMBEDDING_MODEL must be simple model names.");
}

const publicBaseUrl = readHttpUrl("PUBLIC_BASE_URL", readString("PUBLIC_BASE_URL", "http://localhost:5173"))
  .href.replace(/\/+$/, "");
const connectionTtlSeconds = readInt("CONNECTION_TTL_SECONDS", 900, { min: 60, max: 3600 });
const emergencyRateLimitMax = readInt("EMERGENCY_RATE_LIMIT_MAX", 60, { min: 5, max: 600 });
const nfcTtlSeconds = readInt("NFC_TTL_SECONDS", 31536000, { min: 3600, max: 315360000 });
const emergencyNumber = readString("EMERGENCY_NUMBER", "123");
if (!/^[0-9]{2,6}$/.test(emergencyNumber)) {
  throw new ConfigError("EMERGENCY_NUMBER must contain 2 to 6 digits.");
}
const emergencyTtlSeconds = readInt("EMERGENCY_TTL_SECONDS", 31536000, { min: 3600, max: 315360000 });

const jsonBodyLimit = readString("JSON_BODY_LIMIT", "1mb");
if (!/^\d+(kb|mb)$/i.test(jsonBodyLimit)) {
  throw new ConfigError('JSON_BODY_LIMIT must look like "256kb" or "1mb".');
}

// Medical uploads: AES-256-GCM key, 50MB cap, and 80% review threshold (OQ4).
const uploadEncryptionKey = readString("UPLOAD_ENCRYPTION_KEY");
if (uploadEncryptionKey && !/^[0-9a-fA-F]{64}$/.test(uploadEncryptionKey)) {
  throw new ConfigError("UPLOAD_ENCRYPTION_KEY must be 64 hex characters (32 bytes) for AES-256-GCM.");
}
if (nodeEnv === "production" && !uploadEncryptionKey) {
  throw new ConfigError("UPLOAD_ENCRYPTION_KEY is required in production (64 hex characters).");
}
const uploadMaxMb = readInt("UPLOAD_MAX_MB", 50, { min: 1, max: 100 });
const ocrConfidenceThreshold = readInt("OCR_CONFIDENCE_THRESHOLD", 80, { min: 50, max: 99 });

function readTrustProxy() {
  const value = readString("TRUST_PROXY");
  if (!value) return false;
  if (value === "true") return true;
  if (value === "false") return false;
  if (/^\d+$/.test(value)) return Number(value);
  return value;
}

const cookieSameSite = readEnum("AUTH_COOKIE_SAMESITE", ["lax", "strict", "none"], "lax");
const cookieSecure = readBool("AUTH_COOKIE_SECURE", nodeEnv === "production");
if (nodeEnv === "production" && !cookieSecure) {
  throw new ConfigError("AUTH_COOKIE_SECURE must be true in production.");
}
if (cookieSameSite === "none" && !cookieSecure) {
  throw new ConfigError("AUTH_COOKIE_SAMESITE=none requires AUTH_COOKIE_SECURE=true.");
}
const otpDevDelivery = mfaEnabled && readBool("AUTH_OTP_DEV_DELIVERY", false);
if (otpDevDelivery && (nodeEnv !== "test" || persistence !== "local" || authProvider !== "local")) {
  throw new ConfigError("AUTH_OTP_DEV_DELIVERY is only available in isolated local tests.");
}

const llmDriver = readEnum("LLM_DRIVER", ["direct", "cloud"], nodeEnv === "production" ? "cloud" : "direct");
const firebaseStorageBucket = readString("FIREBASE_STORAGE_BUCKET");
const configuredFunctionsUrl = readString("FUNCTIONS_BASE_URL");
const functionsBaseUrl = configuredFunctionsUrl
  ? readHttpUrl("FUNCTIONS_BASE_URL", configuredFunctionsUrl).href.replace(/\/+$/, "") : "";
const cloudAiSharedToken = readString("CLOUD_AI_SHARED_TOKEN");
if (llmDriver === "cloud") {
  if (!functionsBaseUrl) throw new ConfigError("FUNCTIONS_BASE_URL is required when LLM_DRIVER is cloud.");
  const url = new URL(functionsBaseUrl);
  if (url.protocol !== "https:" || url.port || url.username || url.password || url.search || url.hash
      || !/^(?:[a-z0-9][a-z0-9-]*\.)+(?:cloudfunctions\.net|run\.app)$/.test(url.hostname)) {
    throw new ConfigError("FUNCTIONS_BASE_URL must be a managed Cloud Functions or Cloud Run HTTPS URL.");
  }
  if (!/^[A-Za-z0-9._~-]{32,256}$/.test(cloudAiSharedToken)) {
    throw new ConfigError("CLOUD_AI_SHARED_TOKEN is required when LLM_DRIVER is cloud.");
  }
}
if (storageDriver === "firebase" && (!firebaseStorageBucket || !firebaseConfigured)) {
  throw new ConfigError("STORAGE_DRIVER=firebase requires FIREBASE_STORAGE_BUCKET and Firebase credentials.");
}
const firebasePhoneAuth = mfaEnabled && readBool("FIREBASE_PHONE_AUTH", nodeEnv === "production");
const backupDir = resolveFromRoot(readString("BACKUP_DIR", "data/backups"));
const archiveAfterDays = readInt("ARCHIVE_AFTER_DAYS", 365, { min: 30, max: 3650 });

if (nodeEnv === "production") {
  const required = {
    PERSISTENCE: persistence === "firestore",
    AUTH_PROVIDER: authProvider === "firebase",
    AUTH_JWT_SECRET: Boolean(authJwtSecret),
    UPLOAD_ENCRYPTION_KEY: Boolean(uploadEncryptionKey),
    FIREBASE_API_KEY: Boolean(readString("FIREBASE_API_KEY")),
    FIREBASE_SERVICE_ACCOUNT_JSON_or_file: firebaseConfigured,
    FIREBASE_STORAGE_BUCKET: Boolean(firebaseStorageBucket),
    FUNCTIONS_BASE_URL: Boolean(functionsBaseUrl),
    FIREBASE_PHONE_AUTH: firebasePhoneAuth,
  };
  const missing = Object.entries(required).filter(([, ok]) => !ok).map(([key]) => key);
  if (missing.length) throw new ConfigError(`Production configuration is incomplete: ${missing.join(", ")}`);
  if (storageDriver !== "firebase") throw new ConfigError("STORAGE_DRIVER=firebase is required in production");
  if (llmDriver !== "cloud") throw new ConfigError("LLM_DRIVER=cloud is required in production");
  if (readBool("RATE_LIMIT_DISABLED", false)) throw new ConfigError("RATE_LIMIT_DISABLED must be false in production");
}

export const env = Object.freeze({
  nodeEnv,
  isProduction: nodeEnv === "production",
  isTest: nodeEnv === "test",
  projectRoot,
  host,
  port: readInt("PORT", 3000, { min: 1, max: 65535 }),
  trustProxy: readTrustProxy(),

  persistence,
  authProvider,
  localDataDir,

  authJwtSecret,
  authJwtIssuer: readString("AUTH_JWT_ISSUER", "onemed-api"),
  authJwtAudience: readString("AUTH_JWT_AUDIENCE", "onemed-clients"),
  authAccessTtlSeconds: readInt("AUTH_ACCESS_TTL_SECONDS", 900, { min: 60, max: 3600 }),
  authRefreshTtlDays: readInt("AUTH_REFRESH_TTL_DAYS", 7, { min: 1, max: 90 }),
  authIdleMinutesPatient: readInt("AUTH_IDLE_MINUTES_PATIENT", 30, { min: 5, max: 240 }),
  authIdleMinutesStaff: readInt("AUTH_IDLE_MINUTES_STAFF", 15, { min: 5, max: 120 }),
  authMfaTokenTtlSeconds: readInt("AUTH_MFA_TOKEN_TTL_SECONDS", 300, { min: 60, max: 900 }),
  authOtpTtlMinutes: readInt("AUTH_OTP_TTL_MINUTES", 10, { min: 1, max: 60 }),
  authOtpMaxAttempts: readInt("AUTH_OTP_MAX_ATTEMPTS", 5, { min: 1, max: 20 }),
  mfaEnabled,
  authOtpDevDelivery: otpDevDelivery,
  authCookieName: readString("AUTH_COOKIE_NAME", "onemed_rt"),
  authCookieSecure: cookieSecure,
  authCookieSameSite: cookieSameSite,
  authCookieDomain: readString("AUTH_COOKIE_DOMAIN"),

  firebaseConfigured,
  credentialPath,
  hasInlineServiceAccount,
  hasServiceAccountFile,
  hasEmulator,
  firebaseProjectId: readString("FIREBASE_PROJECT_ID", hasEmulator ? "demo-onemed" : ""),
  firebaseApiKey: readString("FIREBASE_API_KEY"),
  storageDriver,
  firebaseStorageBucket,
  functionsBaseUrl,
  cloudAiSharedToken,
  firebasePhoneAuth,
  llmDriver,
  backupDir,
  archiveAfterDays,
  firestoreEmulatorHost: readString("FIRESTORE_EMULATOR_HOST"),
  firebaseAuthEmulatorHost: readString("FIREBASE_AUTH_EMULATOR_HOST"),

  corsOrigins,
  publicBaseUrl,
  connectionTtlSeconds,
  emergencyRateLimitMax,
  nfcTtlSeconds,
  emergencyTtlSeconds,
  emergencyNumber,
  geminiApiKey,
  geminiModel,
  geminiEmbeddingModel,
  geminiEmbeddingDimensions,
  jsonBodyLimit,
  uploadEncryptionKey,
  uploadMaxMb,
  uploadMaxBytes: uploadMaxMb * 1024 * 1024,
  uploadDir: resolveFromRoot(readString("UPLOAD_DIR", "data/uploads")),
  ocrConfidenceThreshold,
  rateLimitWindowMs: readInt("RATE_LIMIT_WINDOW_MINUTES", 15, { min: 1, max: 1440 }) * 60 * 1000,
  rateLimitMax: readInt("RATE_LIMIT_MAX", 300),
  authRateLimitMax: readInt("AUTH_RATE_LIMIT_MAX", 20),
  ocrRateLimitMax: readInt("OCR_RATE_LIMIT_MAX", 30),
  aiRateLimitMax: readInt("AI_RATE_LIMIT_MAX", 30),
  rateLimitDisabled: readBool("RATE_LIMIT_DISABLED", false),
});

export { projectRoot };
