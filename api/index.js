import app from "../src/app.js";

/**
 * Vercel serverless entry point for the OneMed Express API.
 *
 * `vercel.json` rewrites /api/* to this function. Vercel normally preserves the
 * original request path; the normalization below also covers a direct call to
 * the function URL, which otherwise would not match the app's "/api" mount.
 */
export default function handler(req, res) {
  const url = req.url || "/";
  if (!/^\/api(\/|$)/.test(url)) {
    req.url = `/api${url.startsWith("/") ? url : `/${url}`}`;
  }
  return app(req, res);
}
