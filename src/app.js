import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import routes from "./routes/index.js";
import { ConfigError, env } from "./config/env.js";
import { requestId } from "./middleware/request-id.js";
import { globalLimiter } from "./middleware/rate-limit.js";
import auditMiddleware from "./middleware/audit.js";
import { notFound, errorHandler } from "./middleware/error.js";
import { httpError } from "./utils/http-error.js";

const app = express();

app.disable("x-powered-by");
if (env.trustProxy) {
  try {
    app.set("trust proxy", env.trustProxy);
  } catch {
    throw new ConfigError("TRUST_PROXY must be a valid proxy address list or hop count.");
  }
}

app.use(requestId);
app.use(
  helmet({
    // API-only: no executable content, no inline scripts, no framing.
    contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    referrerPolicy: { policy: "no-referrer" },
    hsts: { maxAge: 31_536_000, includeSubDomains: true, preload: true },
  }),
);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || env.corsOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(httpError(403, "Origin is not allowed by CORS"));
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Request-Id", "X-OneMed-Latitude", "X-OneMed-Longitude"],
    exposedHeaders: ["X-Request-Id", "X-Next-Cursor"],
    credentials: true,
    maxAge: 600,
  }),
);

// Cheap process liveness; the legacy root response remains unchanged.
app.get("/api/health", (_req, res) => res.set("Cache-Control", "no-store").json({ status: "ok" }));

app.use(globalLimiter);
app.use(express.json({ limit: env.jsonBodyLimit }));
app.use(cookieParser());

app.set("json replacer", (key, value) =>
  value && typeof value === "object" && typeof value.toDate === "function"
    ? value.toDate().toISOString()
    : value,
);

app.get("/", (req, res) =>
  res.json({
    status: "ok",
    persistence: env.persistence,
    authProvider: env.authProvider,
    time: new Date().toISOString(),
  }),
);

app.use("/api", auditMiddleware, routes);

app.use(notFound);
app.use(errorHandler);

export default app;
