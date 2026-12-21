import { generateKeyPairSync } from "node:crypto";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { devNull } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { browserEnvironment, parseArgs, selectProfile, showcaseEnvironment } from "../scripts/dev-profiles.mjs";
import { acquireShowcase, markerName, markerText, newShowcaseLocation, usesShowcaseLocation } from "../scripts/showcase-workspace.mjs";
import { ownCookie } from "../frontend/scripts/dev-web.mjs";

// Generated for syntax checks only, never used with a provider or printed.
const project = "onemed-fixture-test";
const account = { type:"service_account", project_id:project, client_email:"fixture@" + project + ".iam.gserviceaccount.com",
  private_key:generateKeyPairSync("rsa", { modulusLength:2048 }).privateKey.export({type:"pkcs8",format:"pem"}) };
const complete = {
  NODE_ENV:"development", AUTH_JWT_SECRET:"x".repeat(48), UPLOAD_ENCRYPTION_KEY:"f".repeat(64),
  FIREBASE_API_KEY:"AIza" + "A".repeat(35), FIREBASE_PROJECT_ID:project, FIREBASE_SERVICE_ACCOUNT_JSON:JSON.stringify(account),
  AUTH_PROVIDER:"firebase", PERSISTENCE:"firestore", MFA_ENABLED:"true", STORAGE_DRIVER:"local", GEMINI_API_KEY:"fixture-generation-key-not-used",
};
const plan = (settings, opts = {}, parent = {}) => selectProfile(parent, opts, () => settings);
const scratch = () => mkdtempSync(path.join(process.env.LOCAL_DATA_DIR, "launch-"));

describe("development profiles", () => {
  it("defaults to configured Firebase, preserves security settings, and binds both loopback names", () => {
    const main = plan({ ...complete, FIREBASE_PHONE_AUTH:"true", AUTH_COOKIE_SECURE:"true", AUTH_COOKIE_SAMESITE:"strict",
      CORS_ORIGINS:"https://app.example.invalid", VITE_PRIVATE:"private-sentinel", NODE_OPTIONS:"not-inherited" },{webPort:15173});
    expect([main.profile, main.webPort, main.apiPort, main.problems.length]).toEqual(["main",15173,3000,0]);
    expect([main.apiEnv.PERSISTENCE, main.apiEnv.HOST, main.apiEnv.MFA_ENABLED, main.apiEnv.AUTH_COOKIE_SECURE, main.apiEnv.AUTH_COOKIE_SAMESITE]).toEqual(["firestore","127.0.0.1","true","true","strict"]);
    expect(main.apiEnv.CORS_ORIGINS).toBe("https://app.example.invalid,http://127.0.0.1:15173,http://localhost:15173");
    expect(main.apiEnv.DOTENV_CONFIG_PATH).toBe(devNull);
    expect(main.apiEnv).not.toHaveProperty("VITE_PRIVATE");
    expect(main.apiEnv).not.toHaveProperty("NODE_OPTIONS");
    expect(browserEnvironment({...complete,VITE_PRIVATE:"private-sentinel"},main)).toEqual({NODE_ENV:"development",ONEMED_UI_PROFILE:"main",VITE_API_MODE:"api",VITE_API_URL:"/api"});
  });
  it("accepts one real-shaped protected file or inline account, never both, and accepts a configured bucket without probing it", () => {
    const file = path.join(scratch(), "synthetic.json"); writeFileSync(file, JSON.stringify(account));
    const opts = { ...complete, FIREBASE_SERVICE_ACCOUNT_JSON:"", GOOGLE_APPLICATION_CREDENTIALS:file,
      STORAGE_DRIVER:"firebase", FIREBASE_STORAGE_BUCKET:"synthetic-bucket.invalid" };
    expect(plan(opts).profile).toBe("main");
    expect(plan({...opts, FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(account)}).problems).toContain("SERVICE_ACCOUNT");
    expect(plan({...opts, FIREBASE_STORAGE_BUCKET: ""}).problems).toContain("FIREBASE_STORAGE_BUCKET");
    const cloud={...opts,LLM_DRIVER:"cloud",GEMINI_API_KEY:"",FUNCTIONS_BASE_URL:"https://fixture-not-live.run.app",CLOUD_AI_SHARED_TOKEN:"S".repeat(48)};
    expect(plan(cloud).profile).toBe("main");
    expect(plan({...cloud,CLOUD_AI_SHARED_TOKEN:""}).problems).toContain("CLOUD_AI_SHARED_TOKEN");
    expect(plan({...cloud,FUNCTIONS_BASE_URL:"https://bad.invalid"}).problems).toContain("FUNCTIONS_BASE_URL");
  });
  it("rejects malformed or missing main settings with field names only and no partial cloud state", () => {
    const marker = "PRIVATE_VALUE_SENTINEL";
    for (const [field, value, name] of [
      ["FIREBASE_API_KEY",marker,"FIREBASE_API_KEY"], ["FIREBASE_PROJECT_ID","bad!","FIREBASE_PROJECT_ID"],
      ["FIREBASE_SERVICE_ACCOUNT_JSON","{}","SERVICE_ACCOUNT"],
      ["FIREBASE_SERVICE_ACCOUNT_JSON",JSON.stringify({...account,project_id:"different-project"}),"SERVICE_ACCOUNT"],
      ["FIREBASE_SERVICE_ACCOUNT_JSON",JSON.stringify({...account,private_key:marker}),"SERVICE_ACCOUNT"],
      ["GEMINI_API_KEY","","GEMINI_API_KEY"], ["GEMINI_API_KEY","invalid key","GEMINI_API_KEY"],
      ["MFA_ENABLED","false","MFA_ENABLED"], ["AUTH_JWT_SECRET","short","AUTH_JWT_SECRET"],
      ["UPLOAD_ENCRYPTION_KEY","x","UPLOAD_ENCRYPTION_KEY"], ["CORS_ORIGINS",marker,"CORS_ORIGINS"],
      ["STORAGE_DRIVER","","STORAGE_DRIVER"], ["FIREBASE_AUTH_EMULATOR_HOST","localhost:9099","EMULATOR_SETTINGS"],
    ]) {
      const selected = plan({ ...complete,[field]: value });
      expect(selected.profile).toBe("fallback");
      expect(selected.problems).toContain(name);
      expect(selected).not.toHaveProperty("apiEnv");
      expect(JSON.stringify(selected)).not.toContain(marker);
    }
    const fallback = plan({});
    expect([fallback.profile,fallback.webPort,fallback.apiPort]).toEqual(["fallback",5174,3001]);
    expect(() => plan({}, {mode:"configured"})).toThrow(/No demo was started/);
  });
  it("never reads private configuration for explicit demo and never launches a fallback on hosted/production targets", () => {
    const read = vi.fn(() => { throw Error("should not read"); });
    expect(selectProfile({}, {mode:"demo"}, read).profile).toBe("demo");
    expect(read).not.toHaveBeenCalled();
    for (const target of [{NODE_ENV:"production"},{NODE_ENV:"staging"},{K_SERVICE:"hosted"},{VERCEL:"1"}]) {
      expect(() => selectProfile(target,{},read)).toThrow(/only for local development/);
      expect(() => selectProfile(target,{mode:"demo"},read)).toThrow(/only for local development/);
      expect(() => plan(target)).toThrow(/only for local development/);
    }
    expect(() => plan(complete,{temporary:true})).toThrow(/synthetic workspace only/);
  });
  it("hands only isolated local paths, local URLs and its own cookie to the demo", () => {
    const parent={...complete, GOOGLE_APPLICATION_CREDENTIALS:"real-file", VITE_API_URL:"https://bad.invalid", GEMINI_API_KEY:"private-sentinel",
      LOCAL_DATA_DIR:"real-data", UPLOAD_DIR:"real-uploads", BACKUP_DIR:"real-backup", FIREBASE_PHONE_AUTH:"true", NODE_OPTIONS:"bad"};
    const selected=selectProfile(parent,{mode:"demo",webPort:15174,apiPort:13001},()=>{throw Error();});
    const work=path.join(scratch(),"demo");
    const env=showcaseEnvironment(parent,work,selected);
    expect(env).toMatchObject({DOTENV_CONFIG_PATH:devNull,LOCAL_DATA_DIR:path.join(work,"data"),UPLOAD_DIR:path.join(work,"uploads"),
      BACKUP_DIR:path.join(work,"backups"),PERSISTENCE:"local",AUTH_PROVIDER:"local",STORAGE_DRIVER:"local",MFA_ENABLED:"false",AUTH_OTP_DEV_DELIVERY:"false",
      FIREBASE_PHONE_AUTH:"false",RATE_LIMIT_DISABLED:"false",ONEMED_SHOWCASE:"1",HOST:"127.0.0.1",PORT:"13001",AUTH_COOKIE_NAME:"onemed_showcase_v4",
      CORS_ORIGINS:"http://127.0.0.1:15174,http://localhost:15174",PUBLIC_BASE_URL:"http://127.0.0.1:15174",
      GOOGLE_APPLICATION_CREDENTIALS:path.join(work,".no-service-account")});
    for (const key of ["GEMINI_API_KEY","FIREBASE_API_KEY","FIREBASE_SERVICE_ACCOUNT_JSON","FIREBASE_PROJECT_ID","AUTH_JWT_SECRET","UPLOAD_ENCRYPTION_KEY","NODE_OPTIONS"]) expect(env).not.toHaveProperty(key);
    expect(browserEnvironment(parent,selected)).toEqual({NODE_ENV:"development",ONEMED_UI_PROFILE:"demo",VITE_API_MODE:"api",VITE_API_URL:"/api"});
  });
  it("filters cross-profile cookies even on the same host, keeps other CLI input out of URLs", () => {
    const all = "onemed_rt=one; onemed_showcase_v3=old; onemed_showcase_v4=two; other=three";
    expect(ownCookie(all,"onemed_showcase_v4")).toBe("onemed_showcase_v4=two");
    expect(ownCookie(all,"onemed_rt")).toBe("onemed_rt=one");
    expect(ownCookie("other=three","onemed_rt")).toBe("");
    expect(() => parseArgs(["--web-port","https://example.invalid"])).toThrow();
    expect(() => parseArgs(["--demo","--configured"])).toThrow();
    expect(() => parseArgs(["--demo","--env-file","unused"])).toThrow();
    expect(() => plan({}, {apiPort:12345,webPort:12345})).toThrow(/different ports/);
  });
});

describe("showcase ownership", () => {
  it("refuses unknown nonempty or partially initialized stores without modifying them", () => {
    const work=scratch(), sentinel=path.join(work,"unknown");
    writeFileSync(sentinel,"keep-this");
    expect(() => acquireShowcase({work})).toThrow(/no ownership marker/);
    expect(readFileSync(sentinel,"utf8")).toBe("keep-this");
    writeFileSync(path.join(work,markerName),markerText);
    expect(() => acquireShowcase({work})).toThrow(/could not be verified/);
    expect(readFileSync(sentinel,"utf8")).toBe("keep-this");
  });
  it("only reopens a marked store and refuses concurrent access, redirects and hard links", () => {
    const work=scratch(), location={work};
    const first=acquireShowcase(location);
    expect(first.initialized).toBe(false);
    expect(() => acquireShowcase(location)).toThrow(/lock/);
    mkdirSync(path.join(work,"data")); const db=path.join(work,"data","local-db.json"); writeFileSync(db,"{}");
    first.markReady(); first.close();
    const second=acquireShowcase(location); expect(second.initialized).toBe(true); second.close();
    linkSync(db,path.join(work,"data","shared-file"));
    expect(() => acquireShowcase(location)).toThrow(/shared file/);
  });
  it("deletes only its own temporary workspace on close and rejects configured targets inside the showcase", () => {
    const isolated = newShowcaseLocation(true);
    acquireShowcase(isolated).close();
    expect(existsSync(isolated.work)).toBe(false);
    const root=scratch();
    expect(usesShowcaseLocation({LOCAL_DATA_DIR:"data"},root)).toBe(false);
    expect(usesShowcaseLocation({BACKUP_DIR:"data/showcase-v2/data"},root)).toBe(true);
    for (const version of [2, 3, 4]) {
      expect(() => plan({...complete, LOCAL_DATA_DIR:"data/showcase-v" + version + "/data"})).toThrow(/reserved showcase/);
      expect(plan({...complete, AUTH_COOKIE_NAME:"onemed_showcase_v" + version}).problems).toContain("AUTH_COOKIE_NAME");
    }
  });
});
