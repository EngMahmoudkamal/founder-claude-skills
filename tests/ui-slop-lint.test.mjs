import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { lintCss, run } = await import(new URL('../skills/anti-slop-desktop-ui/scripts/ui-slop-lint.mjs', import.meta.url));
const rules = (src, opts) => lintCss(src, opts).findings.map((f) => f.rule);

test('flags gradients, transition: all, slow motion, raw colors and backdrop-filter', () => {
  const src = '.card { background: linear-gradient(90deg, #a0f, #0ff); transition: all .3s; color: #fff; backdrop-filter: blur(20px); }';
  assert.deepEqual(rules(src).sort(), ['backdrop-filter', 'gradient', 'raw-color', 'slow-motion', 'transition-all']);
});

test('token file may hold raw colors; components may not', () => {
  assert.deepEqual(rules(':root { --accent: #2459c9; }', { isTokenFile: true }), []);
  assert.deepEqual(rules('.btn { color: rgb(1, 2, 3); }'), ['raw-color']);
  assert.deepEqual(rules('.btn { color: var(--accent); transition: opacity 180ms ease; }'), []);
});

test('commented-out code is ignored and lint-allow silences one rule on one line', () => {
  assert.deepEqual(rules('/* .x { background: linear-gradient(red, blue); } */'), []);
  assert.deepEqual(rules('.g { background-image: radial-gradient(circle, var(--ink) 1px, transparent 1.5px); } /* lint-allow: gradient */'), []);
});

test('the !important budget fails when exceeded and the shipped templates pass', () => {
  const tpl = path.join(root, 'skills', 'anti-slop-desktop-ui', 'templates');
  const ok = run({ inputs: [tpl], tokens: path.join(tpl, 'tokens.css'), importantBudget: 2, maxMs: 240 });
  assert.deepEqual(ok.findings, []);
  const over = run({ inputs: [tpl], tokens: path.join(tpl, 'tokens.css'), importantBudget: 1, maxMs: 240 });
  assert.equal(over.findings.at(-1).rule, 'important');
});
