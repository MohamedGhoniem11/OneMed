import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { basename, isAbsolute, relative, resolve, sep } from "node:path";

const candidates = [
  ["private-key serialization", /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/],
  ["Google API key syntax", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["GitHub access token syntax", /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{65,})\b/],
  ["AWS access-key syntax", /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ["provider access-token syntax", /\b(?:sk-(?:proj-|live-)?[A-Za-z0-9_-]{32,}|xox[baprs]-[A-Za-z0-9-]{18,})\b/],
];
const sensitiveName = /(?:^\.env(?:\.|$)|(?:service_account|firebase_adminsdk).+\.json$|\.(?:pem|key|p12|pfx|jks)$)/i;
const example = /^\.env\.(?:example|sample|template)$/i;
const git = (...args) => {
  const result = spawnSync("git", args, { encoding: "utf8", maxBuffer: 96 * 1024 * 1024, windowsHide: true });
  if (result.error || result.status !== 0) throw new Error("Cannot read checked-out release Git scope");
  return result.stdout;
};

try {
  const root = realpathSync(git("rev-parse", "--show-toplevel").trim());
  const paths = git("ls-files", "--cached", "-z").split("\0").filter(Boolean);
  const findings = new Map();
  const record = (type, file) => {
    if (!findings.has(type)) findings.set(type, new Set());
    findings.get(type).add(file);
  };
  const fileCheck = (file, scope) => {
    if (sensitiveName.test(basename(file)) && !example.test(basename(file))) record("credential-like filename " + scope, file);
  };
  let textFiles = 0;
  for (const file of paths) {
    const local = resolve(root, file);
    const within = relative(root, local);
    if (isAbsolute(within) || within === ".." || within.startsWith(".." + sep)) throw new Error("Unexpected path");
    fileCheck(file, "in checkout");
    const stat = statSync(local);
    if (!stat.isFile() || stat.size > 5 * 1024 * 1024) continue;
    // Do not follow a tracked symlink out of the approved checkout.
    const target = relative(root, realpathSync(local));
    if (isAbsolute(target) || target === ".." || target.startsWith(".." + sep)) continue;
    const closed = readFileSync(local);
    if (closed.subarray(0, 8192).includes(0)) continue;
    textFiles++;
    for (const [name, pattern] of candidates) if (pattern.test(closed.toString("utf8"))) record(name + " in checkout", file);
  }
  for (const file of git("log", "--no-renames", "--name-only", "--format=", "HEAD").split("\n").map(value=>value.trim()).filter(Boolean)) {
    fileCheck(file, "in reachable history");
  }
  let file = "[unknown text file]";
  for (const line of git("log", "-p", "--no-renames", "--no-color", "--format=", "HEAD").split("\n")) {
    if (line.startsWith("+++ b/")) file = line.slice(6);
    else if (line.startsWith("+") && !line.startsWith("+++")) {
      for (const [name, pattern] of candidates) if (pattern.test(line.slice(1))) record(name + " in reachable history", file);
    }
  }
  const commits = git("rev-list", "--count", "HEAD").trim();
  console.log("Local release preflight: " + paths.length + " tracked paths, " + textFiles + " text files, " + commits + " reachable commits.");
  for (const [name, files] of findings) {
    // Report only categories and paths, never matching material.
    console.log(name + ": " + [...files].map(file => JSON.stringify(file)).join(", "));
  }
  console.log(findings.size ? "Potential credentials require review. No values printed." : "No configured filename or token patterns matched.");
  console.log("Pattern preflight only; private-repo CI Gitleaks and manual review are still required.");
  if (findings.size) process.exitCode = 1;
} catch {
  console.error("Local release preflight could not complete; no candidate values were printed.");
  process.exitCode = 2;
}
