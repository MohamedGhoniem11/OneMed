import { fileURLToPath } from "node:url";
import path from "node:path";
// Load Vite only in the owned web process, not in backend-only unit tests.

export function ownCookie(header, name) {
  if (typeof header !== "string") return "";
  return header.split(";").map(part => part.trim()).filter(part => part.split("=", 1)[0] === name).join("; ");
}
async function run() {
  const [, , apiValue, webValue, cookie] = process.argv;
  const [apiPort, port] = [apiValue, webValue].map(Number);
  if (![apiPort, port].every(n => Number.isInteger(n) && n > 0 && n < 65536) || !/^[A-Za-z0-9_-]+$/.test(cookie)) throw Error();
  const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const profile = process.env.ONEMED_UI_PROFILE;
  if (!["main", "demo", "fallback"].includes(profile)) throw Error();
  const { createServer } = await import("vite");
  const server = await createServer({
    root, envDir: false, define: { __ONEMED_DEV_PROFILE__: JSON.stringify(profile) },
    cacheDir: path.join(root, "node_modules", ".vite-" + (profile === "main" ? "main" : "showcase")),
    server: { host: "127.0.0.1", port, strictPort: true,
      fs: { strict: true, allow: [root], deny: [".env", ".env.*", "*.{crt,pem,key,p12,pfx}", "**/.git/**", "**/data/**/local-db.json", "**/*serviceAccount*.json", "**/*service-account*.json", "**/*firebase-adminsdk*.json"] },
      proxy: { "/api": {
        target: "http://127.0.0.1:" + apiPort,
        configure(proxy) {
          // Cookies are shared between ports on the same host. Only the cookie
          // recognized by this mode's server may cross its reverse proxy.
          proxy.on("proxyReq", (request, inbound) => {
            const filtered = ownCookie(inbound.headers.cookie, cookie);
            if (filtered) request.setHeader("cookie", filtered); else request.removeHeader("cookie");
          });
        },
      } },
    },
  });
  try { await server.listen(); } catch (error) { await server.close(); throw error; }
  process.send?.({ onemedReady: "web" });
  server.printUrls();
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run().catch(() => { console.error("The loopback UI could not start. Check its port and installed frontend dependencies."); process.exitCode = 1; });
}
