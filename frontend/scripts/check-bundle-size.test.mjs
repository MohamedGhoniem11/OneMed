import {test} from 'node:test';
import assert from 'node:assert/strict';
import { initialAssets, limits, measureBudget } from './check-bundle-size.mjs';
const html = '<script type="module" src="/assets/entry.js"></script><link rel="modulepreload" href="/assets/prefetch.js"><link href="/assets/main.css" rel="stylesheet">';
const manifest = {
  'index.html': { isEntry: true, file: 'assets/entry.js', imports: ['shared'], dynamicImports: ['charts'], css: ['assets/main.css'] },
  shared: { file: 'assets/shared.js', imports: ['internal'], css: ['assets/shared.css'] },
  internal: { file: 'assets/internal.js', imports: ['shared'] },
  prefetch: { file: 'assets/prefetch.js', imports: ['prefetch-helper'] },
  'prefetch-helper': { file: 'assets/prefetch-helper.js' },
  charts: { file: 'assets/charts.js' },
};
test('counts the entry graph and explicit preloads once, not unrequested route chunks', () => {
  assert.deepEqual(initialAssets(html, manifest), [
    'assets/entry.js', 'assets/internal.js', 'assets/main.css', 'assets/prefetch-helper.js',
    'assets/prefetch.js', 'assets/shared.css', 'assets/shared.js',
  ]);
});
test('rejects a missing entry or static import instead of reporting a tiny entry', () => {
  assert.throws(() => initialAssets(html, {}), /No production entry/);
  const broken = { ...manifest, shared: { ...manifest.shared, imports: ['missing'] } };
  assert.throws(() => initialAssets(html, broken), /static import is missing/);
});
test('passes at the byte limit and rejects either independent compressed budget', () => {
  const files = ['assets/entry.js', 'assets/main.css'];
  const result = (js, css) => measureBudget(files, file => file.endsWith('.js') ? js : css);
  assert.equal(result(limits.js, limits.css).passed, true);
  assert.equal(result(limits.js + 1, 0).passed, false);
  assert.equal(result(0, limits.css + 1).passed, false);
});
