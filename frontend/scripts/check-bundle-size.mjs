import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

export const limits = Object.freeze({ js: 200 * 1024, css: 50 * 1024 });
const webAsset = /^assets\/[A-Za-z0-9_.-]+\.(?:js|css)$/;

export function initialAssets(html, manifest) {
  const files = new Set();
  const add = file => { if (typeof file === 'string' && webAsset.test(file)) files.add(file); };
  for (const [, , ref] of html.matchAll(/(?:src|href)\s*=\s*(["'])([^"']+)\1/g)) add(ref.replace(/^(?:\.\/|\/)/, ''));
  const initial = Object.entries(manifest).filter(([, asset]) => asset.isEntry && files.has(asset.file));
  if (!initial.length) throw new Error('No production entry matches dist/index.html and the Vite manifest.');
  const visited = new Set();
  const visit = key => {
    if (visited.has(key)) return;
    visited.add(key);
    const asset = manifest[key];
    if (!asset) throw new Error('An initial static import is missing from the Vite manifest.');
    add(asset.file);
    for (const file of asset.css ?? []) add(file);
    for (const imported of asset.imports ?? []) visit(imported);
  };
  for (const [key, asset] of Object.entries(manifest)) {
    if (files.has(asset.file)) visit(key);
  }
  return [...files].sort();
}

export function measureBudget(files, sizeOf) {
  const totals = { js: 0, css: 0 };
  const rows = files.map(file => {
    const type = file.endsWith('.js') ? 'js' : 'css';
    const bytes = sizeOf(file);
    totals[type] += bytes;
    return { file, type, bytes };
  });
  return { rows, totals, passed: totals.js <= limits.js && totals.css <= limits.css };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const dist = path.resolve('dist');
    const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
    const manifest = JSON.parse(fs.readFileSync(path.join(dist, '.vite', 'manifest.json'), 'utf8'));
    const result = measureBudget(initialAssets(html, manifest), file =>
      gzipSync(fs.readFileSync(path.join(dist, file))).length);
    const kib = n => (n / 1024).toFixed(1);
    for (const {file, type, bytes} of result.rows) console.log(type + ' ' + file + ' ' + kib(bytes) + ' KiB gzip');
    console.log('Initial JS: ' + kib(result.totals.js) + ' / ' + kib(limits.js) + ' KiB gzip');
    console.log('Initial CSS: ' + kib(result.totals.css) + ' / ' + kib(limits.css) + ' KiB gzip');
    if (!result.passed) throw new Error('Initial production asset budget exceeded.');
  } catch (error) {
    console.error('Bundle budget: ' + error.message);
    process.exitCode = 1;
  }
}
