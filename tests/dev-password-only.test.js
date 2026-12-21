import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { profileEnv } from "../scripts/dev-password-only.mjs";

describe("interactive password-only demo environment", () => {
  it("refuses non-loopback or ambiguous origins", () => {
    for (const origin of ["https://example.com", "http://0.0.0.0:3000", "http://127.0.0.1:3000/path"]) {
      expect(() => profileEnv({}, "fixture", origin)).toThrow();
    }
  });
  it("blocks ambient configuration and uses only the dedicated synthetic store", () => {
    const work = join("test-scratch", "fresh"), origin = "http://127.0.0.1:31991";
    const e = profileEnv({
      PATH: "system-path", NODE_ENV: "production", HOST: "0.0.0.0", PORT: "9000",
      VITE_API_URL: "https://unexpected.invalid", VITE_PRIVATE: "do-not-inherit",
      AUTH_PROVIDER: "firebase", PERSISTENCE: "firestore", STORAGE_DRIVER: "firebase", MFA_ENABLED: "true",
      LOCAL_DATA_DIR: "existing-data", FIREBASE_SERVICE_ACCOUNT_JSON: "unused", FIREBASE_PROJECT_ID: "unused",
      GOOGLE_APPLICATION_CREDENTIALS: "old-file", FIRESTORE_EMULATOR_HOST: "elsewhere",
      GEMINI_API_KEY: "unused", FUNCTIONS_BASE_URL: "https://unused.invalid", NODE_OPTIONS: "unused",
      AUTH_JWT_SECRET: "old", UPLOAD_ENCRYPTION_KEY: "old", DOTENV_CONFIG_PATH: "old-file",
    }, work, origin);
    expect(e).toMatchObject({ PATH: "system-path", NODE_ENV: "development", HOST: "127.0.0.1", PORT: "31991",
      VITE_API_URL: "/api", VITE_API_MODE: "api", AUTH_PROVIDER: "local", PERSISTENCE: "local", STORAGE_DRIVER: "local",
      LOCAL_DATA_DIR: join(work, "data"), UPLOAD_DIR: join(work, "uploads"), BACKUP_DIR: join(work, "backups"),
      MFA_ENABLED: "false", FIREBASE_PHONE_AUTH: "false", AUTH_OTP_DEV_DELIVERY: "false", RATE_LIMIT_DISABLED: "false",
      DOTENV_CONFIG_PATH: join(work, ".no-dotenv"), GOOGLE_APPLICATION_CREDENTIALS: join(work, ".no-service-account"),
      CORS_ORIGINS: origin, PUBLIC_BASE_URL: origin });
    for (const key of ["VITE_PRIVATE", "GEMINI_API_KEY", "FIREBASE_SERVICE_ACCOUNT_JSON", "FIREBASE_PROJECT_ID",
      "FIRESTORE_EMULATOR_HOST", "FUNCTIONS_BASE_URL", "NODE_OPTIONS"]) expect(e).not.toHaveProperty(key);
    const other = profileEnv({}, work, origin);
    for (const key of ["AUTH_JWT_SECRET", "UPLOAD_ENCRYPTION_KEY", "AUTH_COOKIE_NAME"]) expect(e[key]).not.toBe(other[key]);
  });
});
