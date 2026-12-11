![founder-claude-skills: the playbooks I actually ship with](./assets/banner.png)

<p>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-c4513a?style=flat-square&labelColor=1d2438" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/skills-5-2f5d8a?style=flat-square&labelColor=1d2438" alt="5 skills">
  <img src="https://img.shields.io/badge/runs%20on-Windows%20%2B%20cross--platform-5f8a5a?style=flat-square&labelColor=1d2438" alt="Windows and cross-platform">
  <img src="https://img.shields.io/badge/node-%E2%89%A522.13-1d2438?style=flat-square&labelColor=1d2438" alt="Node 22.13 or newer">
</p>

# founder-claude-skills

Every time I solved the same problem twice while shipping a desktop app or a small web service, I wrote the fix down as a **Claude Code Agent Skill**. This repo is that notebook, cleaned up so you can use it too.

There are five skills, each one a playbook plus a few small scripts that check the work: **multi-seat Windows setups**, **matte native UI**, **isolated Playwright QA**, **hardened lean deploys** and **brand-locked promo videos**.

---

## ✏️ Install

All five at once:

```bash
npx skills add EngMahmoudkamal/founder-claude-skills
```

Just one:

```bash
npx skills add EngMahmoudkamal/founder-claude-skills@webview2-playwright-qa
```

Prefer doing it by hand? Copy any folder from `skills/` into `~/.claude/skills/<skill-name>/` (every project) or `.claude/skills/<skill-name>/` (just this one).

---

## ☕ How they fit into a day

![A normal shipping day, and which skill shows up when](./assets/workflow.png)

Every skill pairs a `SKILL.md` playbook (rules, checklists and the mistakes to avoid) with verification scripts that run on plain Node.js, PowerShell or `ffmpeg`. No extra dependencies to install.

---

## 🗂️ The skills

### 01 · [`windows-claude-multi-seat`](skills/windows-claude-multi-seat/SKILL.md)
**The problem:** two Claude Code accounts on one Windows PC keep stepping on each other's logins, settings and history.
**The fix:** a separate `CLAUDE_CONFIG_DIR` folder for each seat, plus a `.cmd` launcher per seat.
> *Try:* "Set up two isolated Claude Code seats on this PC: work and personal."

### 02 · [`anti-slop-desktop-ui`](skills/anti-slop-desktop-ui/SKILL.md)
**The problem:** UI that looks like an AI template, with gradients everywhere, piles of glassmorphism and a growing `!important` habit.
**The fix:** Obsidian / Warm Paper tokens, CSS `@layer` overrides, and `ui-slop-lint` to keep it honest.
> *Try:* "Restyle this desktop settings dialog so it looks native and passes anti-slop-desktop-ui."

### 03 · [`webview2-playwright-qa`](skills/webview2-playwright-qa/SKILL.md)
**The problem:** you want to test the *real* app, and you don't want a test click to touch your real data.
**The fix:** real Playwright CDP smoke tests and keyframe captures on WebView2 or Electron apps, inside a throwaway `%TEMP%` profile.
> *Try:* "Run an isolated smoke test on target\release\myapp.exe without touching my real data."

### 04 · [`cloudflare-railway-lean-deploy`](skills/cloudflare-railway-lean-deploy/SKILL.md)
**The problem:** a small Node.js + SQLite app on Railway, sitting behind Cloudflare Free, with a lot of little things that can go wrong.
**The fix:** a DNS proxy map, Full (strict) SSL, client IPs that can't be spoofed, SQLite WAL with online backups, and checks before and after every deploy.
> *Try:* "Put this Railway Node + SQLite app behind Cloudflare on example.com and verify the deploy."

### 05 · [`brand-locked-promo-video`](skills/brand-locked-promo-video/SKILL.md)
**The problem:** AI agents mix video tools, invent fake UI and drift away from your brand.
**The fix:** one rendering engine, a `BRAND_BIBLE.md`, five style frames approved before the full render, and an `ffmpeg` audit to −14 LUFS.
> *Try:* "Plan a 45-second launch video for our export feature. Write the brand bible first."

---

## 🔧 Use the scripts on their own

You don't need Claude Code to run the bundled scripts:

```bash
# Lint CSS for gradients, raw colors, slow motion and too many !importants
node skills/anti-slop-desktop-ui/scripts/ui-slop-lint.mjs src/styles --tokens src/styles/tokens.css

# Check a finished video: cut frames, contact sheet, -14 LUFS loudness, true peak, black gaps
node skills/brand-locked-promo-video/scripts/video-audit.mjs out/master.mp4 --out audit

# Repo checks before a deploy, then live Cloudflare / HTTPS checks after it
node skills/cloudflare-railway-lean-deploy/scripts/predeploy-check.mjs post --url https://example.com --www
```

```powershell
# Preview, then create isolated Claude Code seats with a launcher for each
.\skills\windows-claude-multi-seat\templates\setup-claude-seats.ps1 -Seats work,personal -WhatIf

# Start a WebView2 / Electron app with a throwaway profile and a CDP port
.\skills\webview2-playwright-qa\templates\launch-isolated.ps1 -Exe .\myapp.exe -DataEnvVar MYAPP_DATA_DIR
```

---

## 📋 What you'll need

| Skill | Requirements |
|---|---|
| `windows-claude-multi-seat` | Windows 10/11, PowerShell 5.1 or 7, Claude Code |
| `anti-slop-desktop-ui` | Node.js 18+ |
| `webview2-playwright-qa` | Windows, Node.js 18+, `playwright-core` (no browser download needed) |
| `cloudflare-railway-lean-deploy` | Node.js 22.13+ (`node:sqlite`), a Cloudflare zone, a Railway service |
| `brand-locked-promo-video` | Node.js 18+, `ffmpeg` and `ffprobe` on your `PATH` |

---

## 🌱 New skills

**I add a new production-tested skill about every 2 days.**

Each one comes from real shipping work: desktop apps, Windows automation, QA pipelines and lean cloud deploys. Before it lands on `main` it has to pass frontmatter validation, the unit and integration tests, and a public-safety privacy scan.

⭐ Star or 👀 watch the repo if you want to catch each one as it drops.

---

## 🧪 Working on this repo

```bash
npm run validate   # SKILL.md frontmatter, and that referenced scripts/templates exist
npm run scan       # look for personal paths, emails, secrets and private terms
npm test           # unit + integration tests for the bundled scripts
npm run check      # all three, in that order
```

Run `npm run check` before you commit. If you keep a private, git-ignored deny list, add `node scripts/scan-public-safety.mjs --deny .denylist.local`.

---

## License

MIT. See [LICENSE](./LICENSE). Use it, fork it, make it yours.

<p align="right"><sub><i>Built while building other things. ✍️</i></sub></p>
