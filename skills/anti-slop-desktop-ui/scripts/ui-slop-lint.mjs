#!/usr/bin/env node
// ui-slop-lint: a zero-dependency check for the patterns that make a UI look generic or brittle.
//
// Usage:
//   node ui-slop-lint.mjs <file-or-dir> [...] [--tokens path/to/tokens.css]
//                         [--important-budget N] [--max-ms 240] [--json]
//
// Errors (exit code 1): gradients, `transition: all`, UI motion longer than --max-ms,
// raw colors outside the token file, more `!important` than the budget.
// Warnings (reported, exit code 0): backdrop-filter (glassmorphism).
// Silence one line on purpose with a comment on that line: /* lint-allow: gradient */
// Rule ids: gradient, transition-all, slow-motion, raw-color, important, backdrop-filter.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function parseArgs(argv) {
  const opts = { inputs: [], tokens: null, importantBudget: 0, maxMs: 240, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--tokens') opts.tokens = argv[++i];
    else if (a === '--important-budget') opts.importantBudget = Number(argv[++i]);
    else if (a === '--max-ms') opts.maxMs = Number(argv[++i]);
    else if (a === '--json') opts.json = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else opts.inputs.push(a);
  }
  return opts;
}

function collectCss(inputs) {
  const out = [];
  const walk = (p) => {
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      for (const name of fs.readdirSync(p)) {
        if (name === 'node_modules' || name.startsWith('.')) continue;
        walk(path.join(p, name));
      }
    } else if (/\.css$/i.test(p)) out.push(p);
  };
  for (const i of inputs) walk(i);
  return out;
}

// Replace comments with spaces (keeping line breaks) so rules never match commented-out code.
function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
}

function durationsMs(value) {
  const out = [];
  for (const m of value.matchAll(/(?<![\w.-])(\d*\.?\d+)(ms|s)\b/g)) {
    out.push(m[2] === 's' ? Number(m[1]) * 1000 : Number(m[1]));
  }
  return out;
}

export function lintCss(src, { file = '<input>', isTokenFile = false, maxMs = 240 } = {}) {
  const findings = [];
  const rawLines = src.split(/\r?\n/);
  const lines = stripComments(src).split(/\r?\n/);
  let important = 0;
  lines.forEach((line, idx) => {
    const raw = rawLines[idx] || '';
    const allowed = (rule) => new RegExp(`lint-allow:\\s*[^*]*\\b${rule}\\b`).test(raw);
    const add = (rule, level, message) => {
      if (!allowed(rule)) findings.push({ file, line: idx + 1, rule, level, message, text: raw.trim() });
    };
    if (/\b(linear|radial|conic|repeating-linear|repeating-radial)-gradient\s*\(/i.test(line)) {
      add('gradient', 'error', 'Gradient: use a flat token color (gradients read as generic AI styling).');
    }
    if (/transition(-property)?\s*:\s*all\b/i.test(line) || /transition\s*:[^;]*\ball\s+\d/i.test(line)) {
      add('transition-all', 'error', '`transition: all`: name the properties (transform, opacity, background-color).');
    }
    const motion = line.match(/\b(transition|transition-duration|animation|animation-duration)\s*:\s*([^;]+)/i);
    if (motion) {
      const slow = durationsMs(motion[2]).filter((ms) => ms > maxMs);
      if (slow.length) add('slow-motion', 'error', `Motion of ${Math.max(...slow)}ms: keep UI feedback at or under ${maxMs}ms.`);
    }
    if (!isTokenFile) {
      const color = line.match(/#[0-9a-f]{3,8}\b|\b(rgba?|hsla?)\s*\(/i);
      const isDecl = /:/.test(line) && !/^\s*[@&]/.test(line);
      if (color && isDecl && !/url\(/i.test(line)) {
        add('raw-color', 'error', `Raw color ${color[0].replace('(', '')}: use a token (var(--…)) so both themes stay in sync.`);
      }
    }
    if (/backdrop-filter\s*:/i.test(line)) {
      add('backdrop-filter', 'warning', 'backdrop-filter: one frosted surface is fine; a page of glass cards is slop.');
    }
    const imp = (line.match(/!important/gi) || []).length;
    important += imp;
  });
  return { findings, important };
}

export function run(opts) {
  const files = collectCss(opts.inputs);
  const tokenPath = opts.tokens ? path.resolve(opts.tokens) : null;
  let findings = [];
  let important = 0;
  const importantByFile = {};
  for (const f of files) {
    const res = lintCss(fs.readFileSync(f, 'utf8'), {
      file: f,
      isTokenFile: tokenPath !== null && path.resolve(f) === tokenPath,
      maxMs: opts.maxMs,
    });
    findings = findings.concat(res.findings);
    important += res.important;
    if (res.important) importantByFile[f] = res.important;
  }
  if (important > opts.importantBudget) {
    findings.push({
      file: '(all files)', line: 0, rule: 'important', level: 'error',
      message: `${important} !important declarations, budget is ${opts.importantBudget}. Remove some; never raise the budget to pass.`,
      text: JSON.stringify(importantByFile),
    });
  }
  return { files: files.length, important, findings };
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || !opts.inputs.length) {
    console.log('Usage: node ui-slop-lint.mjs <file-or-dir> [...] [--tokens tokens.css] [--important-budget N] [--max-ms 240] [--json]');
    process.exit(opts.help ? 0 : 2);
  }
  const result = run(opts);
  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    for (const f of result.findings) {
      console.log(`${f.level.toUpperCase()} ${f.file}${f.line ? ':' + f.line : ''} [${f.rule}] ${f.message}`);
      if (f.text) console.log(`    ${f.text}`);
    }
    const errors = result.findings.filter((f) => f.level === 'error').length;
    const warnings = result.findings.length - errors;
    console.log(`\n${result.files} CSS file(s), ${result.important} !important, ${errors} error(s), ${warnings} warning(s).`);
  }
  process.exit(result.findings.some((f) => f.level === 'error') ? 1 : 0);
}

const self = fileURLToPath(import.meta.url);
const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
if (process.argv[1] && same(path.resolve(process.argv[1]), self)) main();
