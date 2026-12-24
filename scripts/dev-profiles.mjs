import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { devNull } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "dotenv";
import { profileEnv } from "./dev-password-only.mjs";
import { usesShowcaseLocation } from "./showcase-workspace.mjs";
import { SHOWCASE_COOKIE } from "./fixtures/showcase-version.mjs";

export const projectRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export { SHOWCASE_COOKIE as DEMO_COOKIE };
const osKey = /^(?:path|systemroot|windir|comspec|temp|tmp|tmpdir|home|userprofile|appdata|localappdata|lang|lc_[a-z]+)$/i;
const osEnv = raw => Object.fromEntries(Object.entries(raw).filter(([key]) => osKey.test(key)));
const apiKeys = new Set(`
NODE_ENV HOST PORT TRUST_PROXY PERSISTENCE AUTH_PROVIDER LOCAL_DATA_DIR
MFA_ENABLED AUTH_JWT_SECRET AUTH_JWT_ISSUER AUTH_JWT_AUDIENCE AUTH_ACCESS_TTL_SECONDS AUTH_REFRESH_TTL_DAYS
AUTH_IDLE_MINUTES_PATIENT AUTH_IDLE_MINUTES_STAFF AUTH_MFA_TOKEN_TTL_SECONDS AUTH_OTP_TTL_MINUTES AUTH_OTP_MAX_ATTEMPTS
AUTH_OTP_DEV_DELIVERY AUTH_COOKIE_NAME AUTH_COOKIE_SECURE AUTH_COOKIE_SAMESITE AUTH_COOKIE_DOMAIN
GOOGLE_APPLICATION_CREDENTIALS FIREBASE_SERVICE_ACCOUNT_JSON FIREBASE_PROJECT_ID FIREBASE_API_KEY FIREBASE_PHONE_AUTH
FIREBASE_STORAGE_BUCKET FIRESTORE_EMULATOR_HOST FIREBASE_AUTH_EMULATOR_HOST FIREBASE_STORAGE_EMULATOR_HOST STORAGE_EMULATOR_HOST STORAGE_DRIVER
LLM_DRIVER FUNCTIONS_BASE_URL CLOUD_AI_SHARED_TOKEN GEMINI_API_KEY GEMINI_MODEL GEMINI_EMBEDDING_MODEL GEMINI_EMBEDDING_DIMENSIONS
EMERGENCY_AI_SYNTHETIC_DEMO EMERGENCY_AI_SYNTHETIC_FIREBASE_PROJECT
CORS_ORIGINS PUBLIC_BASE_URL CONNECTION_TTL_SECONDS EMERGENCY_RATE_LIMIT_MAX EMERGENCY_NUMBER NFC_TTL_SECONDS EMERGENCY_TTL_SECONDS
RATE_LIMIT_WINDOW_MINUTES RATE_LIMIT_MAX AUTH_RATE_LIMIT_MAX OCR_RATE_LIMIT_MAX AI_RATE_LIMIT_MAX RATE_LIMIT_DISABLED JSON_BODY_LIMIT
TESSERACT_LANG TESSERACT_CACHE_PATH OCR_CONFIDENCE_THRESHOLD UPLOAD_MAX_MB UPLOAD_DIR UPLOAD_ENCRYPTION_KEY BACKUP_DIR ARCHIVE_AFTER_DAYS
`.trim().split(/\s+/));
const hosted = ["K_SERVICE", "K_REVISION", "GAE_ENV", "FUNCTION_TARGET", "FUNCTIONS_WORKER_RUNTIME", "VERCEL", "NETLIFY", "RENDER", "FLY_APP_NAME", "RAILWAY_ENVIRONMENT", "WEBSITE_INSTANCE_ID", "AWS_LAMBDA_FUNCTION_NAME", "DYNO"];
function requireDevelopment(raw) {
  if ((raw.NODE_ENV?.trim() && raw.NODE_ENV.trim() !== "development") || hosted.some(k => Boolean(raw[k]?.trim()))) {
    throw Error("This launcher is only for local development. No demo or API was started. Use the normal deployment entry point.");
  }
}
const origin = (host, port) => "http://" + host + ":" + port;
export const localOrigins = port => [origin("127.0.0.1",port), origin("localhost",port)];
const port = value => {
  if (!/^\d+$/.test(String(value)) || Number(value) < 1 || Number(value) > 65535) throw Error("A development port must be an integer from 1 to 65535.");
  return Number(value);
};
export function parseArgs(argv) {
  const out = {};
  const usage = () => { throw Error("Usage: dev:all [--configured | --demo] [--env-file FILE] [--api-port N] [--web-port N] [--temporary]"); };
  for (let i = 0; i < argv.length; i++) {
    const opt = argv[i];
    if (["--configured", "--demo"].includes(opt) && !out.mode) out.mode = opt.slice(2);
    else if (opt === "--temporary" && !out.temporary) out.temporary = true;
    else if (["--env-file", "--api-port", "--web-port"].includes(opt)) {
      const key = { "--env-file": "file", "--api-port": "apiPort", "--web-port": "webPort" }[opt];
      const value = argv[++i];
      if (out[key] || !value || value.startsWith("--")) usage();
      out[key] = key === "file" ? path.resolve(value) : port(value);
    } else usage();
  }
  if (out.mode === "demo" && out.file) usage();
  return out;
}

function readPrivate(file) {
  try { return parse(readFileSync(file, "utf8")); }
  catch (e) {
    if (e.code === "ENOENT") return {};
  }
  throw Error("The settings file could not be read safely. No service was started.");
}
export function checkMain(apiEnv) {
  const child = spawnSync(process.execPath, ["scripts/dev-config-preflight.mjs"], {
    cwd: projectRoot, env: apiEnv, encoding: "utf8", windowsHide: true, timeout: 15_000,
  });
  if (child.error || child.status !== 0) throw Error("The API configuration check could not run. No service was started.");
  let names;
  try { names = JSON.parse(child.stdout); } catch { /* deliberately suppress child output */ }
  if (!Array.isArray(names) || names.some(name => !/^[A-Z][A-Z0-9_]{0,63}$/.test(name))) throw Error("Invalid result from the API configuration check.");
  return names;
}

export function selectProfile(parent, opts, read = readPrivate) {
  requireDevelopment(parent);
  let profile = "demo", problems = [], apiEnv;
  if (opts.mode !== "demo") {
    const file = read(opts.file ?? path.join(projectRoot, ".env"));
    requireDevelopment(file);
    const values = { ...file, ...parent };
    apiEnv = { ...osEnv(parent), ...Object.fromEntries(Object.entries(values).filter(([k]) => apiKeys.has(k))), DOTENV_CONFIG_PATH: devNull };
    if (opts.apiPort) apiEnv.PORT = String(opts.apiPort);
    problems = checkMain(apiEnv);
    if (problems.length && opts.mode === "configured") throw Error("Main setup is incomplete: " + problems.join(", ") + ". No demo was started. See .env.example.");
    profile = problems.length ? "fallback" : "main";
    if ((profile === "main" || !opts.temporary) && usesShowcaseLocation(values)) {
      throw Error("Configured storage points into the reserved showcase workspace. No service was started.");
    }
  }
  if (profile === "main" && opts.temporary) throw Error("--temporary is for the synthetic workspace only. No service was started.");
  const webPort = opts.webPort ?? (profile === "main" ? 5173 : 5174);
  const apiPort = opts.apiPort ?? (profile === "main" ? port(apiEnv.PORT?.trim() || 3000) : 3001);
  if (webPort === apiPort) throw Error("Choose different ports for the web UI and API.");
  const origins = localOrigins(webPort);
  if (profile === "main") {
    const configuredOrigins = (apiEnv.CORS_ORIGINS ?? "").split(",").map(s => s.trim()).filter(Boolean);
    Object.assign(apiEnv, { NODE_ENV: "development", HOST: "127.0.0.1", PORT: String(apiPort),
      CORS_ORIGINS: [...new Set([...configuredOrigins, ...origins])].join(","),
      PUBLIC_BASE_URL: apiEnv.PUBLIC_BASE_URL?.trim() || origins[0] });
  }
  // A fallback result contains NO part of the configured provider environment.
  return { profile, webPort, apiPort, problems, ...(profile === "main" ? { apiEnv } : {}) };
}

export function showcaseEnvironment(parent, work, plan) {
  const origins = localOrigins(plan.webPort);
  const env = profileEnv(osEnv(parent), work, localOrigins(plan.apiPort)[0]);
  // The API generates dev keys inside this owned store and can reopen its
  // synthetic files after restarts. Never inherit another store's signing keys.
  delete env.AUTH_JWT_SECRET;
  delete env.UPLOAD_ENCRYPTION_KEY;
  return { ...env, AUTH_COOKIE_NAME: SHOWCASE_COOKIE, DOTENV_CONFIG_PATH: devNull,
    ONEMED_SHOWCASE: "1", CORS_ORIGINS: origins.join(","), PUBLIC_BASE_URL: origins[0] };
}
export function browserEnvironment(parent, plan) {
  // In both modes envDir is disabled in Vite as well. No dotenv, service
  // account, cloud key, inherited VITE_*, or absolute API URL reaches Vite.
  return { ...osEnv(parent), NODE_ENV: "development", ONEMED_UI_PROFILE: plan.profile,
    VITE_API_MODE: "api", VITE_API_URL: "/api" };
}
