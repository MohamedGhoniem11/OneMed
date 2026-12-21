import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

const root = realpathSync(tmpdir());
const target = realpathSync(mkdtempSync(join(root, "onemed-demo-")));
const keep = /^(?:path|systemroot|windir|comspec|temp|tmp|tmpdir|home|userprofile|appdata|localappdata|lang|lc_.+)$/i;
const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => keep.test(name)));
let api;

function ownPort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(error => error ? reject(error) : resolve(address.port));
    });
  });
}
async function ready(origin) {
  for (let step = 0; step < 90; step++) {
    if (api.exitCode !== null || api.signalCode !== null) throw new Error("Local API exited");
    try {
      const response = await fetch(origin, { redirect: "error", signal: AbortSignal.timeout(750) });
      const body = response.ok ? await response.json() : null;
      if (body?.persistence === "local" && body?.authProvider === "local") return;
    } catch { /* The owned process is still starting. */ }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error("Local API did not become ready");
}
function stopped(processHandle) {
  if (processHandle.exitCode !== null || processHandle.signalCode !== null) return Promise.resolve(processHandle.exitCode ?? 1);
  return new Promise((resolve, reject) => {
    processHandle.once("error", reject);
    processHandle.once("exit", code => resolve(code ?? 1));
  });
}

try {
  if (process.argv.length !== 2) throw new Error("No demo arguments are supported");
  const port = await ownPort();
  const origin = "http://127.0.0.1:" + port;
  const env = {
    ...inherited,
    NODE_ENV: "development",
    HOST: "127.0.0.1",
    PORT: String(port),
    PERSISTENCE: "local",
    AUTH_PROVIDER: "local",
    STORAGE_DRIVER: "local",
    LLM_DRIVER: "direct",
    MFA_ENABLED: "false",
    FIREBASE_PHONE_AUTH: "false",
    AUTH_OTP_DEV_DELIVERY: "false",
    AUTH_COOKIE_SECURE: "false",
    AUTH_JWT_SECRET: randomBytes(32).toString("hex"),
    DOTENV_CONFIG_PATH: join(target, ".no-provider-env"),
    LOCAL_DATA_DIR: target,
    UPLOAD_DIR: join(target, "uploads"),
    BACKUP_DIR: join(target, "backups"),
    PUBLIC_BASE_URL: origin,
    CORS_ORIGINS: origin,
    DEMO_BASE_URL: origin + "/api",
    ONEMED_DISPOSABLE_DEMO: "1",
  };
  const seed = spawnSync(process.execPath, ["scripts/seed.mjs"], { env, stdio: "ignore", windowsHide: true });
  if (seed.error || seed.status !== 0) throw new Error("Synthetic seed failed");
  api = spawn(process.execPath, ["src/server.js"], { env, stdio: "ignore", windowsHide: true });
  api.once("error", () => { process.exitCode = 1; });
  await ready(origin);
  const walkthrough = spawn(process.execPath, ["scripts/demo-walkthrough.mjs"], { env, stdio: "inherit", windowsHide: true });
  process.exitCode = await stopped(walkthrough);
} catch {
  console.error("Could not run the isolated OneMed demo. Check Node, installed dependencies and local loopback.");
  process.exitCode = 1;
} finally {
  if (api && api.exitCode === null && api.signalCode === null) {
    const exit = stopped(api);
    api.kill();
    await exit.catch(() => {});
  }
  try {
    const resolved = realpathSync(target);
    if (dirname(resolved) === root && basename(resolved).startsWith("onemed-demo-")) {
      rmSync(resolved, { recursive: true, force: true });
    }
  } catch (error) {
    if (error.code !== "ENOENT") console.warn("Could not remove the isolated synthetic demo directory.");
  }
}
