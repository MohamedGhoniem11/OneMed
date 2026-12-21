import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const frontend = join(root, "frontend");
const osVariable = /^(path|systemroot|windir|comspec|temp|tmp|tmpdir|home|userprofile|appdata|localappdata|lang|lc_.+)$/i;

// This profile never inherits provider keys, emulator targets, Node options, or VITE_* values.
// The supplied data directory is created by the launcher, not chosen by the caller.
export function profileEnv(parentEnv, work, origin) {
  const url = new URL(origin);
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || !url.port || origin !== url.origin) {
    throw new Error("A loopback demo origin is required.");
  }
  return {
    ...Object.fromEntries(Object.entries(parentEnv).filter(([key]) => osVariable.test(key))),
    NODE_ENV: "development", HOST: "127.0.0.1", PORT: url.port,
    PERSISTENCE: "local", AUTH_PROVIDER: "local", STORAGE_DRIVER: "local",
    MFA_ENABLED: "false", FIREBASE_PHONE_AUTH: "false", AUTH_OTP_DEV_DELIVERY: "false",
    RATE_LIMIT_DISABLED: "false", LLM_DRIVER: "direct",
    DOTENV_CONFIG_PATH: join(work, ".no-dotenv"),
    GOOGLE_APPLICATION_CREDENTIALS: join(work, ".no-service-account"),
    LOCAL_DATA_DIR: join(work, "data"), UPLOAD_DIR: join(work, "uploads"), BACKUP_DIR: join(work, "backups"),
    AUTH_JWT_SECRET: randomBytes(48).toString("hex"),
    UPLOAD_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
    AUTH_COOKIE_NAME: "onemed_demo_" + randomBytes(8).toString("hex"),
    PUBLIC_BASE_URL: origin, CORS_ORIGINS: origin,
    VITE_API_MODE: "api", VITE_API_URL: "/api",
  };
}

function removeOwnedDemo(tempRoot, work) {
  const resolved = realpathSync(work);
  if (resolved !== work || dirname(resolved) !== tempRoot || !/^onemed-password-only-[A-Za-z0-9]+$/.test(basename(resolved))) {
    throw new Error("Refusing to clean an unexpected path.");
  }
  rmSync(resolved, { recursive: true, force: true });
}

async function run() {
  if (process.argv.length !== 2) throw new Error("This profile takes no arguments.");
  const tempRoot = realpathSync(tmpdir());
  const work = realpathSync(mkdtempSync(join(tempRoot, "onemed-password-only-")));
  const output = join(work, "web");
  let serve = (_req, res) => { res.writeHead(503).end(); };
  const listener = createServer((req, res) => serve(req, res));
  let finish;
  const stopped = new Promise(resolve => { finish = resolve; });
  process.once("SIGINT", finish);
  process.once("SIGTERM", finish);
  // "q" also works with Windows terminals/pipes that do not forward Unix signals.
  const onInput = chunk => { if (String(chunk).trim().toLowerCase() === "q") finish(); };
  process.stdin.on("data", onInput);
  try {
    await new Promise((resolve, reject) => {
      listener.once("error", reject);
      listener.listen(0, "127.0.0.1", resolve);
    });
    const authority = "127.0.0.1:" + listener.address().port;
    const origin = "http://" + authority;
    const local = profileEnv(process.env, work, origin);
    // Only this launcher process is changed. The user's shell and .env stay untouched.
    for (const key of Object.keys(process.env)) delete process.env[key];
    Object.assign(process.env, local);
    console.log("Preparing a fresh synthetic OneMed demo...");
    const requireFrontend = createRequire(join(frontend, "package.json"));
    const { build } = await import(pathToFileURL(requireFrontend.resolve("vite")).href);
    try {
      process.env.NODE_ENV = "production"; // Build the UI; the API below is always in development mode.
      await build({ root: frontend, envDir: false, logLevel: "warn", cacheDir: join(work, "vite-cache"),
        build: { outDir: output, emptyOutDir: false } });
    } finally { process.env.NODE_ENV = "development"; }
    const { seed } = await import("./seed.mjs");
    await seed();
    const [{ default: api }, { default: express }] = await Promise.all([import("../src/app.js"), import("express")]);
    const web = express();
    web.disable("x-powered-by");
    web.use((req, res, next) => {
      if (req.headers.host !== authority) { res.sendStatus(403); return; }
      res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
      if (req.path === "/api" || req.path.startsWith("/api/")) { api(req, res, next); return; }
      next();
    });
    // Serve only the temporary frontend build; never serve repository files or local data.
    web.use(express.static(output, { dotfiles: "deny", cacheControl: false }));
    web.get(/.*/, (_req, res) => res.sendFile(join(output, "index.html"), { cacheControl: false }));
    serve = web;
    console.log("Password-only synthetic demo: " + origin);
    console.log("Use a demo account from README.md. Type q then Enter, or press Ctrl+C, to stop.");
    await stopped;
  } finally {
    process.stdin.off("data", onInput);
    process.stdin.pause();
    if (listener.listening) {
      await new Promise(resolve => listener.close(resolve));
    }
    try { removeOwnedDemo(tempRoot, work); } catch {
      console.error("Could not safely remove the temporary synthetic demo folder.");
      process.exitCode = 1;
    }
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  run().catch(() => {
    console.error("Could not start the local password-only demo. Check root and frontend dependencies and loopback access.");
    process.exitCode = 1;
  });
}
