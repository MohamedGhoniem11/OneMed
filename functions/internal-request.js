import { timingSafeEqual } from "node:crypto";

const format = /^[A-Za-z0-9._~-]{32,256}$/;

/** Internal function boundary; return a fixed status without exposing credentials. */
export function internalRequestStatus(req, expected = process.env.CLOUD_AI_SHARED_TOKEN) {
  if (req.method !== "POST") return 405;
  if (req.headers?.origin) return 403;
  if (!format.test(expected || "")) return 503;
  const provided = req.headers?.authorization;
  if (typeof provided !== "string" || !provided.startsWith("Bearer ")) return 401;
  const token = provided.slice(7);
  if (!format.test(token) || token.length !== expected.length) return 401;
  return timingSafeEqual(Buffer.from(token), Buffer.from(expected)) ? 200 : 401;
}
