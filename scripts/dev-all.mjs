import { spawn } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { browserEnvironment, localOrigins, parseArgs, projectRoot, selectProfile, showcaseEnvironment } from "./dev-profiles.mjs";
import { acquireShowcase, newShowcaseLocation } from "./showcase-workspace.mjs";

async function run() {
  const opts = parseArgs(process.argv.slice(2));
  const plan = selectProfile(process.env, opts);
  const origins = localOrigins(plan.webPort);
  const children = new Map();
  let finish, stopping = false, lease;
  const stopped = new Promise(resolve => { finish = resolve; });
  const stop = code => {
    if (stopping) return;
    stopping = true;
    for (const child of children.keys()) child.kill();
    finish(code);
  };
  const quit = data => { if (String(data).trim().toLowerCase() === "q") stop(0); };
  const signal = () => stop(0);
  process.stdin.on("data", quit);
  process.once("SIGINT", signal);
  process.once("SIGTERM", signal);
  function start(script, args, cwd, env) {
    const child = spawn(process.execPath, [script, ...args], { cwd, env, stdio: ["ignore", "inherit", "inherit", "ipc"], windowsHide: true });
    const done = new Promise(resolve => {
      child.once("error", () => resolve(1));
      child.once("exit", code => resolve(code ?? 1));
    });
    children.set(child,done);
    done.then(() => children.delete(child));
    return { child, done };
  }
  async function startService(part, script, args, cwd, env) {
    const { child, done } = start(script,args,cwd,env);
    // An occupied port is never a ready signal. Only this child can announce
    // that it bound its port, so a demo UI cannot attach to an existing real API.
    const ready = new Promise(resolve => child.on("message", msg => { if (msg?.onemedReady === part) resolve(true); }));
    done.then(code => { if (!stopping) { console.error("The " + part + " process stopped. No profile switch was attempted."); stop(code || 1); } });
    return Promise.race([ready, done.then(() => false)]);
  }
  try {
    const main = plan.profile === "main";
    let apiEnv = plan.apiEnv;
    if (main) {
      console.log("CONFIGURED MAIN: Firebase identity + Firestore. No showcase data is loaded. Setup was checked locally, not against live providers.");
      if (apiEnv.STORAGE_DRIVER?.trim() === "local") console.warn("Configured original-file storage is LOCAL, not Firebase Storage.");
    } else {
      console.log(plan.profile === "fallback"
        ? "DEMO FALLBACK: main setup is incomplete or invalid (" + plan.problems.join(", ") + ")."
        : "EXPLICIT DEMO: using the isolated synthetic showcase.");
      console.log("Synthetic data only. Do not enter real credentials or patient information. Firebase is not connected.");
      if (plan.profile === "fallback") console.log("Complete the private root .env (see .env.example) and restart dev:all for the main app.");
      const location = newShowcaseLocation(opts.temporary);
      lease = acquireShowcase(location);
      apiEnv = showcaseEnvironment(process.env, location.work, plan);
      if (!lease.initialized) {
        console.log("Preparing a new synthetic showcase. Existing data is not reset.");
        const { done } = start("scripts/seed-showcase.mjs", [], projectRoot, apiEnv);
        const code = await done;
        if (stopping) return;
        if (code !== 0) throw Error("The new synthetic showcase could not be initialized. No other data was used. Try --temporary for a fresh workspace.");
        lease.markReady();
      } else {
        const renamed = await lease.refreshLabels();
        if (renamed) console.log("Refreshed synthetic facility labels without resetting your showcase.");
      }
    }
    if (!(await startService("api", "src/server.js", [], projectRoot, apiEnv)) || stopping) return;
    const cookie = apiEnv.AUTH_COOKIE_NAME?.trim() || "onemed_rt";
    if (!(await startService("web", "scripts/dev-web.mjs", [String(plan.apiPort), String(plan.webPort), cookie], path.join(projectRoot, "frontend"), browserEnvironment(process.env, plan))) || stopping) return;
    console.log((main ? "MAIN ready: " : "SYNTHETIC DEMO ready: ") + origins.join(" or ") + "  |  Type q and Enter to stop.");
    await stopped;
  } finally {
    if (!stopping) stop(1);
    const code = await stopped;
    process.exitCode = code;
    await Promise.all([...children.values()]);
    process.stdin.off("data", quit); process.stdin.pause();
    process.off("SIGINT", signal); process.off("SIGTERM", signal);
    if (lease) {
      try { lease.close(); } catch { console.error("Could not safely release the showcase workspace. No other data was removed."); process.exitCode = 1; }
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  run().catch(e => {
    // Never report paths or raw errors from OS, JSON, dotenv, Firebase or provider code.
    console.error(e.code || !(e instanceof Error) ? "The local launcher could not access a required file or directory. No profile switch was attempted." : e.message);
    process.exitCode = 1;
  });
}
