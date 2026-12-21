import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const timeoutMs = 10_000;
const probeText = "OneMed staging connectivity check.";
const modelBase = "https://generativelanguage.googleapis.com/v1beta/models/";
const firebaseChecks = ["Firestore", "Firebase Auth", "Firebase Storage", "Firebase Cloud Messaging"];

const value = (env, name) => env[name]?.trim() || "";
const enabled = (env, name) => /^(1|true|yes|on)$/i.test(value(env, name));
const status = (name, state, reason) => ({ name, state, reason });

function deadline(operation) {
  let timer;
  const expiry = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("Probe timed out")), timeoutMs);
  });
  return Promise.race([Promise.resolve().then(operation), expiry]).finally(() => clearTimeout(timer));
}

async function check(name, operation, failure) {
  try {
    await deadline(operation);
    return status(name, "Working", "");
  } catch {
    // Raw errors and provider responses can include credentials or destination URLs.
    return status(name, "Failing", failure);
  }
}

async function requestJSON(fetcher, url, payload, extraHeaders = {}) {
  const response = await fetcher(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...extraHeaders },
    body: JSON.stringify(payload),
    redirect: "error",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error("Probe request failed");
  return response.json();
}

function functionsEndpoint(base) {
  const url = new URL(base);
  if (url.protocol !== "https:" || url.port || url.username || url.password || url.search || url.hash ||
      !/^(?:[a-z0-9][a-z0-9-]*\.)+(?:cloudfunctions\.net|run\.app)$/.test(url.hostname)) {
    throw new Error("Invalid Cloud Functions destination");
  }
  url.pathname = url.pathname.replace(/\/+$/, "") + "/embed";
  return url.href;
}

function modelName(raw, fallback) {
  const name = raw || fallback;
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(name)) throw new Error("Invalid model name");
  return name;
}

function isEmbedding(values) {
  return Array.isArray(values) && values.length > 0 && values.every(Number.isFinite);
}

async function connectFirebase(env, projectId) {
  // Intentionally no ambient ADC, fallback credential file, or emulator use.
  const inline = value(env, "FIREBASE_SERVICE_ACCOUNT_JSON");
  const account = JSON.parse(inline || await readFile(value(env, "GOOGLE_APPLICATION_CREDENTIALS"), "utf8"));
  if (account.type !== "service_account" || account.project_id !== projectId) {
    throw new Error("Service account does not match the confirmed staging project");
  }
  const { cert, deleteApp, initializeApp } = await import("firebase-admin/app");
  const app = initializeApp({ projectId, credential: cert(account) }, "onemed-live-smoke");
  return {
    async readFirestore() {
      const { getFirestore } = await import("firebase-admin/firestore");
      // Fixed nonclinical sentinel; never inspect the document contents.
      await getFirestore(app).doc("__onemed_smoke__/connectivity").get();
    },
    async readAuth() {
      const { getAuth } = await import("firebase-admin/auth");
      try {
        await getAuth(app).getUser("onemed-smoke-synthetic-sentinel");
      } catch (error) {
        if (error.code !== "auth/user-not-found") throw error;
        // A confirmed absence also establishes that the authenticated read works.
      }
    },
    async readBucket(bucketName) {
      const { getStorage } = await import("firebase-admin/storage");
      await getStorage(app).bucket(bucketName).getMetadata();
    },
    async validateMessage() {
      const { getMessaging } = await import("firebase-admin/messaging");
      // Validation only: the Admin SDK does not deliver a message in dry-run mode.
      await getMessaging(app).send({ topic: "onemed-smoke-test", data: { smoke: "true" } }, true);
    },
    close: () => deleteApp(app),
  };
}

async function checkFirebase({ env, live, openFirebase }) {
  const project = value(env, "FIREBASE_PROJECT_ID");
  const confirmed = value(env, "LIVE_SMOKE_FIREBASE_PROJECT_ID");
  const bucket = value(env, "FIREBASE_STORAGE_BUCKET");
  const credential = value(env, "FIREBASE_SERVICE_ACCOUNT_JSON") || value(env, "GOOGLE_APPLICATION_CREDENTIALS");
  const emulator = ["FIRESTORE_EMULATOR_HOST", "FIREBASE_AUTH_EMULATOR_HOST",
    "FIREBASE_STORAGE_EMULATOR_HOST", "STORAGE_EMULATOR_HOST"].some((name) => value(env, name));
  const missing = !project || !credential;
  const skip = !live ? "pass --live for staging probes" : !confirmed ? "confirm the staging project in LIVE_SMOKE_FIREBASE_PROJECT_ID" : "";
  const reportAll = (state, reason) => firebaseChecks.map((name) =>
    name === "Firebase Storage" && !bucket
      ? status(name, "Missing", "set FIREBASE_STORAGE_BUCKET")
      : status(name, state, reason));

  if (missing) return reportAll("Missing", "set FIREBASE_PROJECT_ID and an explicit service account");
  if (emulator) return reportAll("Disabled", "emulator is configured; no live Firebase probe");
  if (skip) return reportAll("Disabled", skip);
  if (project !== confirmed || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project)) {
    return reportAll("Failing", "Firebase project must match the confirmed staging project");
  }

  let firebase;
  try {
    firebase = await deadline(() => openFirebase(env, project));
  } catch {
    return reportAll("Failing", "check the explicit staging service account and project");
  }
  try {
    return await Promise.all([
      check(firebaseChecks[0], () => firebase.readFirestore(), "check Firestore availability and staging read permissions"),
      check(firebaseChecks[1], () => firebase.readAuth(), "check Firebase Auth and staging read permissions"),
      bucket
        ? check(firebaseChecks[2], () => firebase.readBucket(bucket), "check the bucket exists and staging metadata access is allowed")
        : status(firebaseChecks[2], "Missing", "set FIREBASE_STORAGE_BUCKET"),
      check(firebaseChecks[3], () => firebase.validateMessage(), "check Firebase Cloud Messaging API access"),
    ]);
  } finally {
    await deadline(() => firebase.close()).catch(() => {});
  }
}

export async function runLiveSmoke({
  env = process.env, live = false, fetcher = fetch, openFirebase = connectFirebase,
} = {}) {
  const key = value(env, "GEMINI_API_KEY");
  const base = value(env, "FUNCTIONS_BASE_URL");
  const cloudToken = value(env, "CLOUD_AI_SHARED_TOKEN");
  const payload = { contents: [{ role: "user", parts: [{ text: "Reply with OK." }] }], generationConfig: { maxOutputTokens: 128 } };
  const disabled = (name) => status(name, "Disabled", "pass --live for staging probes");
  const googleHeaders = { "x-goog-api-key": key };
  const gemini = (name, operation) => !key ? status(name, "Missing", "set GEMINI_API_KEY")
    : !live ? disabled(name) : check(name, operation, "check the configured key, model and API access");

  const [generation, embedding, functions, firebase] = await Promise.all([
    gemini("Gemini generation", async () => {
      const model = modelName(value(env, "GEMINI_MODEL"), "gemini-2.5-flash");
      const data = await requestJSON(fetcher, modelBase + model + ":generateContent", payload, googleHeaders);
      if (!data.candidates?.some((item) => item.content?.parts?.some((part) => part.text?.trim()))) {
        throw new Error("No generation text");
      }
    }),
    gemini("Gemini embeddings", async () => {
      const model = modelName(value(env, "GEMINI_EMBEDDING_MODEL"), "gemini-embedding-001");
      const data = await requestJSON(fetcher, modelBase + model + ":embedContent", {
        model: "models/" + model, content: { parts: [{ text: probeText }] },
      }, googleHeaders);
      if (!isEmbedding(data.embedding?.values)) throw new Error("No embedding");
    }),
    !base ? status("Cloud Functions", "Missing", "set FUNCTIONS_BASE_URL")
      : !live ? disabled("Cloud Functions")
        : check("Cloud Functions", async () => {
          const endpoint = functionsEndpoint(base);
          const data = /^[A-Za-z0-9._~-]{32,256}$/.test(cloudToken)
            ? await requestJSON(fetcher, endpoint, { text: probeText }, { authorization: "Bearer " + cloudToken })
            : null;
          if (!isEmbedding(data?.values)) throw new Error("No Functions embedding");
        }, "check the HTTPS function URL, CLOUD_AI_SHARED_TOKEN, deployment and embedding service"),
    checkFirebase({ env, live, openFirebase }),
  ]);

  const phone = !enabled(env, "MFA_ENABLED") || !enabled(env, "FIREBASE_PHONE_AUTH")
    ? status("Firebase Phone Auth", "Disabled", "MFA or phone authentication is off")
    : !value(env, "FIREBASE_API_KEY")
      ? status("Firebase Phone Auth", "Missing", "set FIREBASE_API_KEY")
      : status("Firebase Phone Auth", "Disabled", "this script does not send SMS or verify phone numbers");
  return [generation, embedding, functions, ...firebase, phone];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2);
    if (args.length > 1 || (args.length === 1 && args[0] !== "--live")) throw new Error("Invalid option");
    const reports = await runLiveSmoke({ live: args.includes("--live") });
    const lines = reports.map(({ name, state, reason }) => name + ": " + state + (reason ? " (" + reason + ")" : ""));
    await new Promise((resolve) => process.stdout.write(lines.join("\n") + "\n", resolve));
    // A timed-out SDK transport can still hold open sockets; close after reporting.
    process.exit(reports.some(({ state }) => state === "Failing") ? 1 : 0);
  } catch {
    console.error("Integration check failed. Usage: npm run test:live -- [--live]");
    process.exit(1);
  }
}
