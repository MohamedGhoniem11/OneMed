// End-to-end dev entry points, with invented settings only. Generated service
// account syntax is never sent anywhere; configured-mode browser API calls other
// than static /api/health are intercepted before they can reach Firebase.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { projectRoot } from "./dev-profiles.mjs";
import { SHOWCASE_LOGINS } from "./fixtures/showcase-local-logins.mjs";

const requireFrontend=createRequire(path.join(projectRoot,"frontend","package.json"));
const { chromium }=requireFrontend("playwright");
const parent=realpathSync(tmpdir()), scratch=mkdtempSync(path.join(parent,"onemed-launch-check-"));
const os=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(?:path|systemroot|windir|comspec|temp|tmp|tmpdir|home|userprofile|appdata|localappdata|lang)$/i.test(k)));
const marker="synthetic-private-fixture-"+randomBytes(6).toString("hex");
const valid=path.join(scratch,"main.env"), invalid=path.join(scratch,"incomplete.env"), protectedDir=path.join(scratch,"must-not-change");
const emptyFile=path.join(protectedDir,"preserve.txt");
const npm=process.env.npm_execpath || path.join(path.dirname(process.execPath),"node_modules","npm","bin","npm-cli.js");
const timeout=(p,ms,msg)=>new Promise((resolve,reject)=>{
  const t=setTimeout(()=>reject(Error(msg)),ms);
  p.then(v=>{clearTimeout(t);resolve(v);},e=>{clearTimeout(t);reject(e);});
});
async function freePort() {
  const handle=createServer(); await new Promise((resolve,reject)=>{handle.once("error",reject);handle.listen(0,"127.0.0.1",resolve);});
  const port=handle.address().port; await new Promise(resolve=>handle.close(resolve)); return port;
}
const homeByRole={patient:"patient", doctor:"doctor", lab_staff:"lab", pharmacy:"pharmacy", hospital_admin:"hospital", admin:"admin"};
async function signInPersona(page,person) {
  await page.locator('input[name="email"]').fill(person.email);
  await page.locator('input[name="password"]').fill(person.password);
  await page.locator('form button[type="submit"], form button.btn-primary, form button.primary').first().click();
}
async function checkStaffPortals(origin,browser) {
  for(const person of SHOWCASE_LOGINS.filter(p=>p.role!=="patient")) {
    const staff=await browser.newContext({serviceWorkers:"block",locale:"en"});
    try {
      await staff.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
      const page=await staff.newPage();
      await page.goto(origin+"/login"); await signInPersona(page,person);
      await page.waitForURL("**/app/"+homeByRole[person.role],{timeout:25_000});
      assert.equal(await page.getByRole("complementary",{name:"Demo environment"}).count(),1);
      if (person.role === "doctor") {
        const draft = page.locator(".doctor-minor-record").filter({ hasText: "Glucose test strips" });
        await draft.getByRole("link", { name: "Review", exact: true }).click();
        await page.waitForURL(url => url.searchParams.get("draft") === "sc2_rx_nouran_unpublished");
        await page.getByRole("heading", { name: "Review saved draft" }).waitFor();
        await page.getByText("Nouran Hatem Selim", { exact: true }).waitFor();
        assert.equal(await page.locator('input[type="file"]').count(), 0);
        await page.getByRole("button", { name: "Discard draft", exact: true }).click();
        await page.getByRole("dialog").getByRole("button", { name: "Discard draft", exact: true }).click();
        await page.getByText("Unpublished draft discarded.", { exact: true }).waitFor();
        assert.equal(new URL(page.url()).searchParams.has("draft"), false);
      }
      if (person.role === "admin") {
        await page.goto(origin + "/app/admin/users");
        await page.getByRole("button", { name: "Review staff requests" }).click();
        await page.getByText("Heba Badr", { exact: true }).waitFor();
        const pendingBranch = page.getByRole("article").filter({ hasText: "OneMed Smouha Pharmacy" });
        await pendingBranch.getByRole("button", { name: "Review request" }).click();
        await page.getByRole("dialog").getByText("FIXTURE-NEW-PHARMACY-01", { exact: true }).waitFor();
      }
    } finally { await staff.close(); }
  }
}
async function exercise(profile,browser) {
  const main=profile==="main", fallback=profile==="fallback", launcher=profile==="demo"?"dev:demo":"dev:all";
  const webPort=await freePort(); let apiPort=await freePort(); while(apiPort===webPort)apiPort=await freePort();
  const args=["run",launcher,"--","--api-port",String(apiPort),"--web-port",String(webPort)];
  if(profile!=="demo")args.push("--env-file",main?valid:invalid);
  if(!main)args.push("--temporary");
  const origin="http://127.0.0.1:"+webPort;
  const child=spawn(process.execPath,[npm,...args],{cwd:projectRoot,windowsHide:true,env:{...os,NODE_ENV:"development",VITE_SECRET_SENTINEL:marker,
    ...(profile==="demo"?{FIREBASE_API_KEY:marker,LOCAL_DATA_DIR:protectedDir,GEMINI_API_KEY:marker}: {})},stdio:["pipe","pipe","pipe"]});
  let output="",matched;
  const match=new Promise(resolve=>{matched=resolve;});
  const done=new Promise(resolve=>{child.once("error",()=>resolve(1));child.once("exit",code=>resolve(code??1));});
  const collect=s=>{output+=s; if(output.includes(main?"MAIN ready:":"SYNTHETIC DEMO ready:"))matched(true);};
  child.stdout.on("data",collect);child.stderr.on("data",collect);
  let context;
  try {
    const started=await timeout(Promise.race([match, done.then(()=>false)]),65_000,"Launcher readiness timed out: "+profile);
    assert.ok(started,"Launcher failed before its UI was ready: "+profile);
    assert.equal(output.includes(marker),false,"Private sentinel appeared in terminal output");
    assert.equal(output.includes("DEMO FALLBACK:"),fallback);
    const health=await fetch(origin+"/api/health",{redirect:"error"});
    assert.equal(health.status,200); assert.equal((await health.json()).status,"ok");
    for(const host of ["localhost","127.0.0.1"]) {
      const headers=await fetch(origin+"/api/health",{headers:{origin:"http://"+host+":"+webPort},redirect:"error"});
      assert.equal(headers.headers.get("access-control-allow-origin"),"http://"+host+":"+webPort);
    }
    context=await browser.newContext({serviceWorkers:"block",locale:"en"});
    // Hard stop before any real operation. Even intentional synthetic failed-login
    // testing in main mode exercises the UI against a local simulated 503 only.
    await context.route("**/*",route=>{
      const u=new URL(route.request().url());
      if(u.origin!==origin)return route.abort();
      if(main&&u.pathname.startsWith("/api/")&&u.pathname!=="/api/health")
        return route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({message:"Simulated provider unavailable"})});
      return route.continue();
    });
    const page=await context.newPage();
    await page.goto(origin+"/");
    await page.getByRole("heading",{name:"An emergency view, not a full chart"}).waitFor({timeout:25_000});
    assert.equal(await page.getByText("Academic demonstration",{exact:true}).count(),0);
    assert.equal(await page.getByText("Example",{exact:true}).count(),1);
    // The normal configured portal is never labeled as a demonstration, including on direct entry.
    if(main) {
      for(const route of ["/","/privacy","/terms","/register","/login"]) {
        await page.goto(origin+route); await page.locator("main h1").waitFor({timeout:25_000});
        assert.doesNotMatch(await page.locator("body").innerText(),/\bdemo(?:nstration)?\b|\bacademic\b/i);
      }
    }
    await page.goto(origin+"/login"); await page.locator('input[name="email"]').waitFor({timeout:25_000});
    assert.equal(await page.locator('input[name="email"]').inputValue(),"");
    assert.equal(await page.locator('input[name="password"]').inputValue(),"");
    const banner=page.getByRole("complementary",{name:"Demo environment"});
    assert.equal(await banner.count(),main?0:1);
    if(!main)assert.equal((await banner.innerText()).includes("Main setup is missing or invalid"),fallback);
    const visible=await page.evaluate(async()=>await fetch("/src/development-profile.ts").then(r=>r.text()));
    assert.equal(visible.includes(marker),false);
    const login=SHOWCASE_LOGINS.find(u=>u.role==="patient");
    await signInPersona(page,login);
    if(main) {
      await page.getByRole("alert").filter({hasText:"Simulated provider unavailable"}).first().waitFor();
      assert.equal(await banner.count(),0); assert.equal(new URL(page.url()).pathname,"/login");
    } else {
      await page.waitForURL("**/app/patient",{timeout:18_000}); assert.equal(await banner.count(),1);
      const cookies=await context.cookies(origin+"/api/auth/");
      assert.ok(cookies.some(c=>c.name==="onemed_showcase_v4"&&c.httpOnly&&c.sameSite==="Lax"));
      assert.ok(!cookies.some(c=>c.name==="onemed_rt"));
      const storage=await page.evaluate(()=>Object.keys(localStorage));
      assert.ok(storage.includes("onemed.showcase-v4.session")); assert.ok(!storage.includes("onemed.dev-main.session"));
      assert.ok(!storage.includes("onemed.showcase-v3.session"));
      if(profile==="demo") await checkStaffPortals(origin,browser);
    }
    assert.equal(output.includes(marker),false);
  } finally {
    await context?.close();
    if(child.exitCode===null&&!child.signalCode)child.stdin.end("q\n");
    const status=await timeout(done,15_000,"Owned launcher did not stop: "+profile);
    assert.equal(status,0,"Owned launcher exited unsuccessfully: "+profile);
  }
  assert.deepEqual(readdirSync(protectedDir),["preserve.txt"]);assert.equal(readFileSync(emptyFile,"utf8"),marker);
  console.log("PASS "+profile+": isolated npm entry, branding, both loopback origins, private-value and session checks."
    +(profile==="demo"?" All six fictional role portals signed in through the browser.":""));
}

let browser;
try {
  mkdirSync(protectedDir);writeFileSync(emptyFile,marker);
  const project="onemed-structural-test", privateKey=generateKeyPairSync("rsa",{modulusLength:2048}).privateKey.export({type:"pkcs8",format:"pem"});
  const account={type:"service_account",project_id:project,client_email:"fixture@"+project+".iam.gserviceaccount.com",private_key:privateKey};
  const common=["NODE_ENV=development","LOCAL_DATA_DIR="+protectedDir,"VITE_SECRET_SENTINEL="+marker];
  writeFileSync(invalid,[...common,"FIREBASE_API_KEY="+marker].join("\n"),{mode:0o600});
  writeFileSync(valid,[...common,"AUTH_PROVIDER=firebase","PERSISTENCE=firestore","MFA_ENABLED=true","STORAGE_DRIVER=local","GEMINI_API_KEY="+marker,
    "AUTH_JWT_SECRET="+randomBytes(48).toString("hex"),"UPLOAD_ENCRYPTION_KEY="+randomBytes(32).toString("hex"),
    "FIREBASE_PROJECT_ID="+project,"FIREBASE_API_KEY=AIza"+"A".repeat(35),
    "FIREBASE_SERVICE_ACCOUNT_JSON='"+JSON.stringify(account)+"'"].join("\n"),{mode:0o600});
  browser=await chromium.launch({headless:true});
  // An individual mode may be rerun without competing with another local test matrix.
  const available=["main","fallback","demo"], requested=process.argv.slice(2);
  if(requested.some(p=>!available.includes(p))) throw Error("Expected a launcher mode: main, fallback, or demo.");
  for(const profile of (requested.length?[...new Set(requested)]:available))await exercise(profile,browser);
} catch (e) {
  // Assertions do not include raw provider settings, cookies, tokens or child logs.
  console.error("Development launcher smoke failed: "+(e?.message?.split("\n")[0]||"check local Node and Chromium dependencies"));process.exitCode=1;
} finally {
  await browser?.close();
  const resolved=realpathSync(scratch);
  if(resolved===scratch&&path.dirname(resolved)===parent&&/^onemed-launch-check-[a-zA-Z0-9]+$/.test(path.basename(resolved)))
    rmSync(resolved,{force:true,recursive:true});
}
