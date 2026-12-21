import "dotenv/config";

let server = null;
let terminateOcr = null;
let shuttingDown = false;

try {
  const [{ ConfigError, env }, { default: app }, ocr, firebase] = await Promise.all([
    import("./config/env.js"),
    import("./app.js"),
    import("./services/ocr.service.js"),
    import("./config/firebase.js"),
  ]);
  terminateOcr = ocr.terminateOcr;

  // Fail fast on malformed Firebase configuration instead of failing at the
  // first request. Local mode never initializes the SDK.
  if (env.persistence === "firestore" || env.authProvider === "firebase" || env.storageDriver === "firebase") {
    try {
      firebase.getFirebaseApp();
    } catch {
      throw new ConfigError("Firebase startup failed. Check the configured service account, project and emulator settings.");
    }
  }

  server = app.listen(env.port, env.host, () => {
    console.log("OneMed API started.");
    process.send?.({ onemedReady: "api" });
  });

  server.on("error", (error) => {
    if (error.code === "EADDRINUSE") {
      console.error(`Port ${env.port} is already in use. Set PORT to a free port.`);
    } else {
      console.error("OneMed API could not listen. Check HOST, PORT and operating-system permissions.");
    }
    process.exit(1);
  });

  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n${signal} received; closing HTTP server...`);
    const forceExit = setTimeout(() => {
      console.error("Shutdown timed out; forcing exit.");
      process.exit(1);
    }, 10_000);
    forceExit.unref();

    server.close(async (error) => {
      let failed = Boolean(error);
      try {
        if (terminateOcr) await terminateOcr();
      } catch {
        failed = true;
      }
      clearTimeout(forceExit);
      if (failed) console.error("OneMed API shutdown did not complete cleanly.");
      else console.log("Shutdown complete.");
      process.exit(failed ? 1 : 0);
    });
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
} catch (error) {
  if (error.code === "CONFIG_ERROR") {
    console.error(`Configuration error:\n  ${error.message}`);
  } else {
    console.error("Failed to start OneMed API. Check local runtime and server settings.");
  }
  process.exit(1);
}
