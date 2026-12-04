#!/usr/bin/env node
// predeploy-check: the gate before and after a deploy of a Node + SQLite app behind Cloudflare.
//
// Before deploying (run in the repo):
//   node predeploy-check.mjs pre [--test "npm test"]
// After deploying (against the live site):
//   node predeploy-check.mjs post --url https://example.com [--www] [--origin https://myapp.up.railway.app]
//        [--health /health] [--version-path /version.json --expect-version 1.4.2]
//
// Exit code 1 if any hard check fails. Zero dependencies (Node 18+).

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const results = [];
const record = (name, ok, detail = '', hard = true) => results.push({ name, ok: !!ok, detail: String(detail), hard });

function parse(argv) {
  const o = { mode: argv[0], test: null, url: null, www: false, origin: null, health: '/health', versionPath: null, expectVersion: null, allowHttp: false, timeout: 10000 };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i], v = () => argv[++i];
    if (a === '--test') o.test = v();
    else if (a === '--url') o.url = v().replace(/\/+$/, '');
    else if (a === '--www') o.www = true;
    else if (a === '--origin') o.origin = v().replace(/\/+$/, '');
    else if (a === '--health') o.health = v();
    else if (a === '--version-path') o.versionPath = v();
    else if (a === '--expect-version') o.expectVersion = v();
    else if (a === '--allow-http') o.allowHttp = true;   // local testing only
    else if (a === '--timeout') o.timeout = Number(v());
    else throw new Error(`Unknown argument: ${a}`);
  }
  return o;
}

// ---------- pre: repository hygiene ----------
const SECRET_PATTERNS = [
  [/-----BEGIN (RSA |EC |OPENSSH |)PRIVATE KEY-----/, 'private key'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'AWS access key id'],
  [/\bsk_live_[0-9A-Za-z]{16,}\b/, 'Stripe live secret key'],
  [/\bgh[pousr]_[0-9A-Za-z]{30,}\b/, 'GitHub token'],
  [/\bxox[baprs]-[0-9A-Za-z-]{10,}\b/, 'Slack token'],
  [/\bsk-ant-[0-9A-Za-z_-]{20,}\b/, 'Anthropic API key'],
  [/\bsk-[A-Za-z0-9]{32,}\b/, 'API secret key'],
  [/\bre_[0-9A-Za-z]{20,}\b/, 'Resend API key'],
];

function trackedFiles() {
  try { return execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean); }
  catch { return null; }
}

function pre(o) {
  const files = trackedFiles();
  record('inside a git repository', files !== null, files ? `${files.length} tracked files` : 'git ls-files failed');
  const list = files || [];
  const envFiles = list.filter((f) => /(^|\/)\.env(\..+)?$/.test(f) && !/\.env\.example$/.test(f));
  record('no .env files tracked', envFiles.length === 0, envFiles.join(', ') || 'none');
  const dbFiles = list.filter((f) => /\.(db|sqlite3?)(-wal|-shm)?$/i.test(f));
  record('no database files tracked', dbFiles.length === 0, dbFiles.join(', ') || 'none');
  const hits = [];
  for (const f of list) {
    let st; try { st = fs.statSync(f); } catch { continue; }
    if (!st.isFile() || st.size > 1_000_000) continue;
    const text = fs.readFileSync(f, 'utf8');
    if (text.includes('\u0000')) continue; // binary
    for (const [re, label] of SECRET_PATTERNS) if (re.test(text)) hits.push(`${f}: ${label}`);
  }
  record('no secrets in tracked files', hits.length === 0, hits.join('; ') || 'none');
  const pkg = fs.existsSync('package.json') ? JSON.parse(fs.readFileSync('package.json', 'utf8')) : null;
  record('package.json present', !!pkg);
  if (pkg) {
    record('start script defined', !!(pkg.scripts && pkg.scripts.start), pkg.scripts && pkg.scripts.start);
    record('engines.node pinned', !!(pkg.engines && pkg.engines.node), pkg.engines && pkg.engines.node, false);
    const lock = ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock'].find((l) => fs.existsSync(l));
    record('lockfile committed', !!lock && list.includes(lock), lock || 'none');
  }
  const hasExample = fs.existsSync('.env.example');
  record('.env.example documents required variables', hasExample, hasExample ? 'present' : 'missing', false);
  if (o.test) {
    // --test is typed by the operator running this script (e.g. "npm test"), so a shell is intended here.
    const r = spawnSync(o.test, { shell: true, stdio: 'inherit' });
    record(`tests pass (${o.test})`, r.status === 0, `exit ${r.status}`);
  }
}

// ---------- post: live checks ----------
async function req(url, o, init = {}) {
  return fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(o.timeout), ...init });
}

async function post(o) {
  if (!o.url) throw new Error('post needs --url https://your-domain');
  const u = new URL(o.url);
  if (!o.allowHttp) record('canonical URL is https', u.protocol === 'https:', o.url);

  const home = await req(o.url + '/', o);
  record('home page answers 200', home.status === 200, home.status);
  const h = (name) => home.headers.get(name);
  if (!o.allowHttp) {
    record('served through Cloudflare (cf-ray header)', !!h('cf-ray'), h('cf-ray') || 'missing');
    record('HSTS header', /max-age=\d{6,}/.test(h('strict-transport-security') || ''), h('strict-transport-security') || 'missing');
  }
  record('X-Content-Type-Options: nosniff', (h('x-content-type-options') || '').toLowerCase() === 'nosniff', h('x-content-type-options') || 'missing');
  const csp = h('content-security-policy') || '';
  record('clickjacking protection (frame-ancestors or X-Frame-Options)', /frame-ancestors/.test(csp) || !!h('x-frame-options'), csp ? 'CSP' : (h('x-frame-options') || 'missing'));
  record('no X-Powered-By leak', !h('x-powered-by'), h('x-powered-by') || 'none', false);

  const health = await req(o.url + o.health, o);
  record(`health endpoint ${o.health} answers 200`, health.status === 200, health.status);
  record('health endpoint is not cached', /no-store|no-cache|max-age=0/.test(health.headers.get('cache-control') || ''), health.headers.get('cache-control') || 'missing', false);

  if (o.versionPath) {
    const vr = await req(o.url + o.versionPath, o, { headers: { 'cache-control': 'no-cache' } });
    let version = null;
    try { version = (await vr.json()).version; } catch { /* not json */ }
    record(`version is ${o.expectVersion}`, vr.status === 200 && (!o.expectVersion || version === o.expectVersion), `got ${version}`);
  }

  if (!o.allowHttp) {
    const plain = await req(`http://${u.host}/`, o);
    const loc = plain.headers.get('location') || '';
    record('http redirects to https', [301, 308].includes(plain.status) && loc.startsWith('https://'), `${plain.status} -> ${loc}`);
  }

  if (o.www) {
    const wwwUrl = `${u.protocol}//www.${u.host}/some/path?x=1`;
    try {
      const w = await req(wwwUrl, o);
      const loc = w.headers.get('location') || '';
      record('www -> root 301 keeps path and query', w.status === 301 && loc === `${u.protocol}//${u.host}/some/path?x=1`, `${w.status} -> ${loc}`);
    } catch (e) {
      record('www -> root 301 keeps path and query', false, `www host failed: ${e.cause && e.cause.code || e.message}`);
    }
  }

  if (o.origin) {
    // The platform's own hostname should not serve a second copy of the site (duplicate content,
    // and requests there bypass Cloudflare). Expect a redirect to the canonical domain or a block.
    const og = await req(o.origin + '/', o);
    const loc = og.headers.get('location') || '';
    const ok = ([301, 308].includes(og.status) && loc.startsWith(o.url)) || [403, 404, 421].includes(og.status);
    record('origin host redirects to the canonical domain (or refuses)', ok, `${og.status} ${loc}`, false);
  }
}

async function main() {
  const o = parse(process.argv.slice(2));
  if (o.mode === 'pre') pre(o);
  else if (o.mode === 'post') await post(o);
  else {
    console.log('Usage: node predeploy-check.mjs pre [--test "npm test"] | post --url https://example.com [--www] [--origin URL] [--health /health] [--version-path /version.json --expect-version X]');
    process.exit(2);
  }
  for (const r of results) console.log(`${r.ok ? 'PASS' : r.hard ? 'FAIL' : 'WARN'}  ${r.name}${r.detail ? `  (${r.detail})` : ''}`);
  const failed = results.filter((r) => !r.ok && r.hard).length;
  console.log(`\n${results.length} checks, ${failed} failed.`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(e.message || e); process.exit(2); });
