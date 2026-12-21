import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const phases = new Set(['before', 'after']);
const phase = process.argv[2];
const labelRefresh = process.argv[3] === 'labels';
if (!phases.has(phase) || (process.argv.length !== 3 && !(labelRefresh && phase === 'after' && process.argv.length === 4))) {
  console.error('Usage: node frontend/ui-audit/mobile.mjs before|after [labels]');
  process.exit(2);
}
const require = createRequire(import.meta.url);
const cli = require.resolve('@playwright/test/cli');
const frontend = fileURLToPath(new URL('../', import.meta.url));
const runId = new Date().toISOString() + '-' + process.pid;
const reportDir = join(frontend, '..', 'reports', 'ui', 'mobile', labelRefresh ? 'labels-after' : phase);
let parentRun;
if (labelRefresh) {
  const marker = JSON.parse(readFileSync(join(frontend,'..','reports','ui','mobile','after','run.json'),'utf8'));
  if (marker.state !== 'complete' || typeof marker.runId !== 'string') throw new Error('Complete the full responsive after evidence before refreshing labels.');
  parentRun = marker.runId;
}
mkdirSync(reportDir, { recursive:true });
const record = (state, projects) => writeFileSync(join(reportDir, 'run.json'), JSON.stringify({ runId, phase, state, projects,
  ...(labelRefresh ? { target:'visible-labels-and-hospital-touch', parentRun } : {}) }, null, 2) + '\n');
const env = {
  ...process.env, ONEMED_UI_PHASE:phase, ONEMED_UI_MOBILE_MATRIX:'1', ONEMED_UI_RESPONSIVE_RUN:runId,
  ONEMED_UI_LABEL_REFRESH:labelRefresh ? '1' : '0', ONEMED_UI_PARENT_RUN:parentRun || '',
  ONEMED_UI_ROLE:'', ONEMED_UI_STATES_FILTER:'', ONEMED_UI_BASELINE_MANIFEST_DIR:'', ONEMED_UI_PINNED_REVISION:'',
  ONEMED_UI_REFRESH_DOCTOR_HOME:'0', ONEMED_UI_STATES_ONLY:'0',
};
// Separate API/preview lifetimes and fresh synthetic accounts for each pair.
// Build once in the first pair, then verify and serve that same artifact for the other pairs.
// Keep the existing rate limits and avoid writing generated capability URLs out of browser memory.
const waves = [
  ['phone-320', 'phone-360'],
  ['phone-390', 'tablet-768'],
  ['desktop-1440', 'phone-landscape'],
];
let exit = 0;
let buildIndexSha256 = null;
const buildHash = () => createHash('sha256').update(readFileSync(join(frontend,'dist','index.html'))).digest('hex');
const projects = Object.fromEntries(waves.flat().map(project=>[project,'pending']));
record('running', projects);
for (const wave of waves) {
  if (buildIndexSha256 && buildHash() !== buildIndexSha256) { exit = 1; break; }
  const run = spawnSync(process.execPath, [cli, 'test', '--config=playwright.mobile-audit.config.ts',
    ...wave.map(project => '--project=' + project)], { cwd:frontend,
    env:{ ...env, ONEMED_UI_MOBILE_PREBUILT:buildIndexSha256 ? '1' : '0' }, stdio:'inherit' });
  for (const project of wave) {
    try {
      const manifest = JSON.parse(readFileSync(join(reportDir,project,'manifest.json'),'utf8'));
      if (manifest.responsiveRun === runId && manifest.buildIndexSha256 === buildHash()) {
        buildIndexSha256 ??= manifest.buildIndexSha256;
        projects[project] = manifest.buildIndexSha256 === buildIndexSha256 ? 'captured' : 'build-changed';
      } else projects[project] = 'stale-or-unavailable';
    } catch { projects[project] = 'stale-or-unavailable'; }
    if (projects[project] !== 'captured') exit = 1;
  }
  if (run.error || run.signal || wave.every(project => projects[project] !== 'captured')) { exit = 1; break; }
  if (run.status !== 0) exit = 1;
  record('running', projects);
}
record(exit ? 'failed' : 'complete', projects);
if (exit) process.exitCode = exit;
