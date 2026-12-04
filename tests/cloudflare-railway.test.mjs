import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skill = path.join(root, 'skills', 'cloudflare-railway-lean-deploy');
const { clientInfo, isCloudflareIp, normalizeIp } = await import(new URL('../skills/cloudflare-railway-lean-deploy/templates/client-ip.mjs', import.meta.url));

const reqWith = (headers, remoteAddress = '10.0.0.2') => ({ headers, socket: { remoteAddress } });

test('Cloudflare ranges match edge addresses (v4 and v6) and nothing else', () => {
  assert.equal(isCloudflareIp('172.70.1.10'), true);
  assert.equal(isCloudflareIp('2606:4700:10::ac43:1'), true);
  assert.equal(isCloudflareIp('::ffff:104.16.1.1'), true);
  assert.equal(isCloudflareIp('8.8.8.8'), false);
  assert.equal(isCloudflareIp('not-an-ip'), false);
  assert.equal(normalizeIp('[2606:4700::1]:443'), '2606:4700::1');
  assert.equal(normalizeIp('1.2.3.4:5678'), '1.2.3.4');
});

test('visitor headers are trusted when the platform peer is a Cloudflare edge', () => {
  const info = clientInfo(reqWith({ 'x-forwarded-for': '203.0.113.9, 172.70.1.10', 'cf-connecting-ip': '203.0.113.9', 'cf-ipcountry': 'eg' }));
  assert.deepEqual(info, { ip: '203.0.113.9', country: 'EG', viaCloudflare: true, peer: '172.70.1.10' });
});

test('spoofed cf-connecting-ip on a direct origin hit is ignored', () => {
  // Attacker calls the platform hostname directly and forges the Cloudflare headers;
  // the platform appends the attacker's real address as the right-most X-Forwarded-For entry.
  const info = clientInfo(reqWith({ 'x-forwarded-for': '1.1.1.1, 198.51.100.7', 'cf-connecting-ip': '1.1.1.1', 'cf-ipcountry': 'US' }));
  assert.equal(info.viaCloudflare, false);
  assert.equal(info.ip, '198.51.100.7');
  assert.equal(info.country, null);
});

test('without X-Forwarded-For the socket peer is used', () => {
  const info = clientInfo(reqWith({ 'cf-connecting-ip': '1.1.1.1' }, '::ffff:192.0.2.5'));
  assert.equal(info.ip, '192.0.2.5');
  assert.equal(info.viaCloudflare, false);
});

test('SQLite opens in WAL mode on DATA_DIR, backs up consistently and refuses without a volume', async () => {
  const { openDatabase, backupDatabase } = await import(new URL('../skills/cloudflare-railway-lean-deploy/templates/db.mjs', import.meta.url));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lean-db-'));
  try {
    assert.throws(() => openDatabase({ dataDir: '' }), /DATA_DIR is not set/);
    const db = openDatabase({ dataDir: dir });
    db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)');
    db.prepare('INSERT INTO t (v) VALUES (?)').run('hello');
    assert.ok(fs.existsSync(path.join(dir, 'app.db-wal')), 'WAL file exists while open');
    const file = backupDatabase(db, { dir: path.join(dir, 'backups'), keep: 2 });
    for (let i = 0; i < 2; i++) { await new Promise((r) => setTimeout(r, 5)); backupDatabase(db, { dir: path.join(dir, 'backups'), keep: 2 }); }
    assert.equal(fs.readdirSync(path.join(dir, 'backups')).length, 2, 'old backups pruned');
    assert.ok(fs.statSync(path.join(dir, 'backups', fs.readdirSync(path.join(dir, 'backups'))[0])).size > 0);
    assert.ok(file.endsWith('.db'));
    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('post-deploy check passes a healthy server and fails a broken one', async () => {
  let broken = false;
  const server = http.createServer((req, res) => {
    const base = { 'x-content-type-options': 'nosniff', 'content-security-policy': "frame-ancestors 'none'" };
    if (req.url === '/health') { res.writeHead(broken ? 503 : 200, { ...base, 'cache-control': 'no-store' }); return res.end('ok'); }
    if (req.url === '/version.json') { res.writeHead(200, { ...base, 'content-type': 'application/json' }); return res.end(JSON.stringify({ version: '1.4.2' })); }
    res.writeHead(200, broken ? {} : base); res.end('<!doctype html><title>x</title>');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  const script = path.join(skill, 'scripts', 'predeploy-check.mjs');
  const runCheck = () => new Promise((resolve) => {
    import('node:child_process').then(({ spawn }) => {
      const p = spawn(process.execPath, [script, 'post', '--url', url, '--allow-http', '--version-path', '/version.json', '--expect-version', '1.4.2']);
      let out = ''; p.stdout.on('data', (d) => { out += d; });
      p.on('close', (code) => resolve({ code, out }));
    });
  });
  try {
    const good = await runCheck();
    assert.equal(good.code, 0, good.out);
    assert.match(good.out, /PASS {2}version is 1\.4\.2/);
    broken = true;
    const bad = await runCheck();
    assert.equal(bad.code, 1, bad.out);
    assert.match(bad.out, /FAIL {2}health endpoint \/health answers 200/);
    assert.match(bad.out, /FAIL {2}X-Content-Type-Options/);
  } finally {
    server.close();
  }
});

test('pre-deploy check flags a tracked .env and a secret', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lean-pre-'));
  try {
    const git = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' });
    git('init', '-q');
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { start: 'node server.mjs' } }));
    fs.writeFileSync(path.join(dir, '.env'), 'TOKEN=x\n');
    fs.writeFileSync(path.join(dir, 'config.js'), `export const k = "ghp_${'a'.repeat(36)}";\n`);
    git('add', '-A');
    const r = spawnSync(process.execPath, [path.join(skill, 'scripts', 'predeploy-check.mjs'), 'pre'], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /FAIL {2}no \.env files tracked {2}\(\.env\)/);
    assert.match(r.stdout, /FAIL {2}no secrets in tracked files {2}\(config\.js: GitHub token\)/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
