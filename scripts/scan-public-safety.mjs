#!/usr/bin/env node
// scan-public-safety: run before every commit or publish. Finds personal paths, emails, secrets and
// private terms in every file of the repository (except .git and node_modules).
//
//   node scripts/scan-public-safety.mjs                  # built-in patterns
//   node scripts/scan-public-safety.mjs --deny .denylist.local
//
// The deny list is one term per line (case-insensitive): product names, hostnames, account names,
// store IDs, anything private. Keep it in an untracked file (.denylist.local is git-ignored); a
// committed deny list would publish the very words it protects.
// Exit code 1 on any finding.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const denyFile = args.includes('--deny') ? args[args.indexOf('--deny') + 1] : null;
const deny = denyFile
  ? fs.readFileSync(denyFile, 'utf8').split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith('#'))
  : [];

const PLACEHOLDER_USERS = /^(<[^>]+>|%?USERPROFILE%?|you|your-?name|username|user|public|default|runneradmin|\$env)$/i;
const ALLOWED_EMAIL = /@(example\.(com|org|net)|users\.noreply\.github\.com|anthropic\.com)$|^noreply@/i;

const RULES = [
  { id: 'windows-user-path', re: /\b[A-Za-z]:\\+Users\\+([^\\\s"'`<>]+)/g, ok: (m) => PLACEHOLDER_USERS.test(m[1]) },
  { id: 'unix-home-path', re: /(?:^|[\s"'`(=])\/(?:Users|home)\/([A-Za-z0-9._-]+)/g, ok: (m) => PLACEHOLDER_USERS.test(m[1]) },
  // A non-system drive followed by a real folder name (not a regex like "I:\s+").
  { id: 'drive-path', re: /\b[D-Z]:\\[A-Za-z0-9][A-Za-z0-9 _.-]+/g, ok: () => false },
  { id: 'email', re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, ok: (m) => ALLOWED_EMAIL.test(m[0]) || /\.(png|svg|jpg)$/i.test(m[0]) },
  { id: 'railway-host', re: /\b([a-z0-9-]+)\.up\.railway\.app\b/gi, ok: (m) => /^(myapp|your-?app|example|xxxx|<[^>]+>)$/i.test(m[1]) },
  { id: 'private-key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  { id: 'aws-key', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { id: 'github-token', re: /\bgh[pousr]_[0-9A-Za-z]{30,}\b/g },
  { id: 'slack-token', re: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g },
  { id: 'anthropic-key', re: /\bsk-ant-[0-9A-Za-z_-]{20,}\b/g },
  { id: 'stripe-live-key', re: /\bsk_live_[0-9A-Za-z]{16,}\b/g },
  { id: 'resend-key', re: /\bre_[0-9A-Za-z]{20,}\b/g },
  { id: 'jwt', re: /\beyJ[0-9A-Za-z_-]{10,}\.[0-9A-Za-z_-]{10,}\.[0-9A-Za-z_-]{10,}\b/g },
  { id: 'password-assignment', re: /\b(password|passwd|secret|api[_-]?key|token)\s*[:=]\s*["'][^"'\s]{8,}["']/gi, ok: (m) => /<|\.\.\.|example|placeholder|changeme|x{4,}/i.test(m[0]) },
];

// Lines that document the patterns themselves (this file and the pre-deploy check) are not leaks.
const SELF_FILES = new Set(['scripts/scan-public-safety.mjs', 'skills/cloudflare-railway-lean-deploy/scripts/predeploy-check.mjs', 'tests/cloudflare-railway.test.mjs']);

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === '.git' || e.name === 'node_modules' || e.name === '.denylist.local') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const findings = [];
const files = walk(root);
for (const file of files) {
  const rel = path.relative(root, file).split(path.sep).join('/');
  const buf = fs.readFileSync(file);
  if (buf.includes(0)) continue; // binary
  const text = buf.toString('utf8');
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    for (const r of RULES) {
      if (SELF_FILES.has(rel) && !['windows-user-path', 'unix-home-path', 'drive-path', 'email', 'railway-host'].includes(r.id)) continue;
      for (const m of line.matchAll(r.re)) {
        if (r.ok && r.ok(m)) continue;
        findings.push({ file: rel, line: i + 1, rule: r.id, match: m[0].trim() });
      }
    }
    for (const term of deny) {
      if (line.toLowerCase().includes(term.toLowerCase())) findings.push({ file: rel, line: i + 1, rule: 'deny-list', match: '(private term)' });
    }
  });
  for (const term of deny) {
    if (rel.toLowerCase().includes(term.toLowerCase())) findings.push({ file: rel, line: 0, rule: 'deny-list-filename', match: '(private term)' });
  }
}

for (const f of findings) console.log(`${f.file}:${f.line} [${f.rule}] ${f.match}`);
console.log(`\nScanned ${files.length} files${deny.length ? ` with ${deny.length} deny-list term(s)` : ''}: ${findings.length} finding(s).`);
process.exit(findings.length ? 1 : 0);
