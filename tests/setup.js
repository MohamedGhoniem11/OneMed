import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const requestedScratch = path.join(root, "tests", ".tmp-data");
fs.mkdirSync(requestedScratch, { recursive: true });
const scratch = fs.realpathSync(requestedScratch);
const prefix = "suite-" + process.pid + "-";
const dataDir = fs.mkdtempSync(path.join(scratch, prefix));
process.once("exit", () => {
  try {
    const target = fs.realpathSync(dataDir);
    if (path.dirname(target) === scratch && path.basename(target).startsWith(prefix)) {
      fs.rmSync(target, { recursive: true, force: true });
    }
  } catch {
    // On a forced worker exit Windows may retain an ignored synthetic directory.
  }
});

process.env.NODE_ENV = "test";
process.env.AUTH_PROVIDER = "local";
process.env.PERSISTENCE = "local";
process.env.STORAGE_DRIVER = "local";
process.env.LLM_DRIVER = "direct";
process.env.DOTENV_CONFIG_PATH = path.join(dataDir, ".unused-env");
for (const name of ["FIREBASE_SERVICE_ACCOUNT_JSON", "GOOGLE_APPLICATION_CREDENTIALS",
  "FIREBASE_PROJECT_ID", "FIREBASE_API_KEY", "FIREBASE_STORAGE_BUCKET", "FUNCTIONS_BASE_URL",
  "GEMINI_API_KEY", "CLOUD_AI_SHARED_TOKEN"]) {
  delete process.env[name];
}
process.env.LOCAL_DATA_DIR = dataDir;
process.env.UPLOAD_DIR = path.join(dataDir, "uploads");
process.env.UPLOAD_ENCRYPTION_KEY = "a".repeat(64);
process.env.AUTH_JWT_SECRET = "test-only-secret-that-is-at-least-32-characters-long";
process.env.HOST = "localhost";
process.env.MFA_ENABLED = "false";
process.env.AUTH_OTP_DEV_DELIVERY = "false";
process.env.FIREBASE_PHONE_AUTH = "false";
process.env.RATE_LIMIT_DISABLED = "true";
process.env.CORS_ORIGINS = "http://localhost:5173,http://localhost:4173";