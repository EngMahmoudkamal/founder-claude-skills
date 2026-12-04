#!/usr/bin/env node
// qa-smoke: attach Playwright to a running WebView2/Electron app over CDP and run a smoke pass.
//
//   npm i -D playwright-core          (no browser download needed to attach over CDP)
//   node qa-smoke.mjs --cdp http://127.0.0.1:9223 --out qa-out \
//        [--expect "#app"] [--expect ".toolbar"] [--steps ./my-steps.mjs] \
//        [--frames 12 --interval 50] [--url-includes index.html]
//
// What it does:
//   1. connects over CDP (it never launches or closes the app),
//   2. picks the app page (skips devtools:// and about:blank, or matches --url-includes),
//   3. records console errors and uncaught exceptions,
//   4. checks every --expect selector is visible,
//   5. runs your --steps module: export default async function (page, qa) { ... },
//   6. takes screenshots (qa.shot(name)) and optional keyframes (--frames N --interval ms),
//   7. writes <out>/report.json and exits 1 if anything failed.
//
// Keyframes are a quick motion check: if every frame is byte-identical, the animation you
// triggered did not run; if frames differ, look at <out>/frames/*.png (or tile them with ffmpeg:
//   ffmpeg -framerate 10 -i qa-out/frames/frame-%03d.png -vf tile=6x2 qa-out/frames-sheet.png).

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function parseArgs(argv) {
  const o = { cdp: 'http://127.0.0.1:9223', out: 'qa-out', expect: [], steps: null, frames: 0, interval: 50, urlIncludes: null, timeout: 15000 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], v = () => argv[++i];
    if (a === '--cdp') o.cdp = v();
    else if (a === '--out') o.out = v();
    else if (a === '--expect') o.expect.push(v());
    else if (a === '--steps') o.steps = v();
    else if (a === '--frames') o.frames = Number(v());
    else if (a === '--interval') o.interval = Number(v());
    else if (a === '--url-includes') o.urlIncludes = v();
    else if (a === '--timeout') o.timeout = Number(v());
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (!/^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):\d+$/.test(o.cdp)) {
    throw new Error(`--cdp must be a loopback address (got ${o.cdp}); never attach to a remote debug port.`);
  }
  return o;
}

async function loadChromium() {
  for (const mod of ['playwright-core', 'playwright']) {
    try { return (await import(mod)).chromium; } catch { /* try next */ }
  }
  throw new Error('Install Playwright first: npm i -D playwright-core');
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const chromium = await loadChromium();
  fs.mkdirSync(o.out, { recursive: true });
  const report = { cdp: o.cdp, started: new Date().toISOString(), checks: [], consoleErrors: [], pageErrors: [], shots: [], frames: null };
  const fail = (name, detail) => report.checks.push({ name, ok: false, detail });
  const pass = (name, detail) => report.checks.push({ name, ok: true, detail });

  const browser = await chromium.connectOverCDP(o.cdp, { timeout: o.timeout });
  try {
    const pages = browser.contexts().flatMap((c) => c.pages());
    const page = pages.find((p) => (o.urlIncludes ? p.url().includes(o.urlIncludes) : !/^(devtools|about:blank|chrome-extension)/.test(p.url())));
    if (!page) throw new Error(`No app page found. Pages: ${pages.map((p) => p.url()).join(', ') || '(none)'}`);
    report.url = page.url();
    page.on('console', (m) => { if (m.type() === 'error') report.consoleErrors.push(m.text()); });
    page.on('pageerror', (e) => report.pageErrors.push(String(e && e.message || e)));
    await page.waitForLoadState('domcontentloaded', { timeout: o.timeout });
    pass('app page attached', report.url);

    const qa = {
      out: o.out,
      async shot(name) {
        const file = path.join(o.out, `${name.replace(/[^\w.-]+/g, '_')}.png`);
        await page.screenshot({ path: file });
        report.shots.push(file);
        return file;
      },
      check(name, ok, detail = '') { (ok ? pass : fail)(name, detail); },
    };

    await qa.shot('01-initial');

    for (const sel of o.expect) {
      try {
        await page.locator(sel).first().waitFor({ state: 'visible', timeout: o.timeout });
        pass(`visible: ${sel}`);
      } catch {
        fail(`visible: ${sel}`, 'not visible within timeout');
      }
    }

    if (o.steps) {
      const mod = await import(pathToFileURL(path.resolve(o.steps)).href);
      try {
        await mod.default(page, qa);
        pass(`steps: ${o.steps}`);
      } catch (e) {
        fail(`steps: ${o.steps}`, String(e && e.stack || e));
        await qa.shot('99-steps-failed').catch(() => {});
      }
    }

    if (o.frames > 0) {
      const dir = path.join(o.out, 'frames');
      fs.mkdirSync(dir, { recursive: true });
      const bufs = [];
      for (let i = 0; i < o.frames; i++) {
        const buf = await page.screenshot();
        fs.writeFileSync(path.join(dir, `frame-${String(i + 1).padStart(3, '0')}.png`), buf);
        bufs.push(buf);
        await page.waitForTimeout(o.interval);
      }
      let changes = 0;
      for (let i = 1; i < bufs.length; i++) if (!bufs[i].equals(bufs[i - 1])) changes++;
      report.frames = { count: bufs.length, intervalMs: o.interval, changedTransitions: changes, dir };
    }

    await qa.shot('02-final');
    if (report.consoleErrors.length) fail('no console errors', report.consoleErrors.slice(0, 10).join('\n'));
    else pass('no console errors');
    if (report.pageErrors.length) fail('no uncaught exceptions', report.pageErrors.slice(0, 10).join('\n'));
    else pass('no uncaught exceptions');
  } finally {
    // Disconnect only. Never close the app's own pages or contexts from a QA script.
    await browser.close().catch(() => {});
  }

  report.finished = new Date().toISOString();
  report.ok = report.checks.every((c) => c.ok);
  fs.writeFileSync(path.join(o.out, 'report.json'), JSON.stringify(report, null, 2));
  for (const c of report.checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.detail && !c.ok ? `\n      ${c.detail}` : ''}`);
  if (report.frames) console.log(`frames: ${report.frames.count} captured, ${report.frames.changedTransitions} changed between frames`);
  console.log(`report: ${path.join(o.out, 'report.json')}`);
  process.exit(report.ok ? 0 : 1);
}

main().catch((e) => { console.error(e && e.message || e); process.exit(2); });
