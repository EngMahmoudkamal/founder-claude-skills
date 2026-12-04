![founder-claude-skills — Production-tested Claude Code Agent Skills](./assets/banner.png)

<p align="left">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-2563eb?style=flat-square" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/Skills-5-0e1320?style=flat-square&labelColor=090c14" alt="Skills: 5" />
  <img src="https://img.shields.io/badge/Platform-Windows%20%2F%20Cross--Platform-0e1320?style=flat-square&labelColor=090c14" alt="Platform: Windows / Cross-Platform" />
</p>

# founder-claude-skills

> Production-tested Claude Code Agent Skills—extracted from shipping real desktop and web products—for multi-seat Windows workflows, matte native UI, isolated Playwright QA, hardened lean deploys, and brand-locked promo videos.

---

## Quick Start

Install all 5 skills in one command:

```bash
npx skills add EngMahmoudkamal/founder-claude-skills
```

Or install a single skill by name:

```bash
npx skills add EngMahmoudkamal/founder-claude-skills@webview2-playwright-qa
```

You can also copy any folder from `skills/` directly into `~/.claude/skills/<skill-name>/` (global) or `.claude/skills/<skill-name>/` (project-scoped).

---

## Workflow Overview

![founder-claude-skills daily shipping workflow](./assets/workflow-overview.svg)

Every skill pairs an actionable `SKILL.md` playbook (rules, checklists, and anti-patterns) with standalone verification scripts that run on plain Node.js, PowerShell, or `ffmpeg`—with zero external bloat.

---

## Skills Included

| Skill | Problem Solved | Trigger Example |
|---|---|---|
| [`windows-claude-multi-seat`](skills/windows-claude-multi-seat/SKILL.md) | Prevents logins, settings, and history from leaking across multiple Claude Code accounts on one Windows PC (`CLAUDE_CONFIG_DIR` seats + `.cmd` launchers). | `"Set up two isolated Claude Code seats on this PC: work and personal."` |
| [`anti-slop-desktop-ui`](skills/anti-slop-desktop-ui/SKILL.md) | Eliminates generic AI gradients, glassmorphism clutter, and `!important` bloat using Obsidian/Warm Paper tokens, CSS `@layer` overrides, and `ui-slop-lint`. | `"Restyle this desktop settings dialog so it looks native and passes anti-slop-desktop-ui."` |
| [`webview2-playwright-qa`](skills/webview2-playwright-qa/SKILL.md) | Runs real Playwright CDP smoke tests and keyframe captures on WebView2/Electron desktop apps inside a throw-away `%TEMP%` profile—never touching real user data. | `"Run an isolated smoke test on target\release\myapp.exe without touching my real data."` |
| [`cloudflare-railway-lean-deploy`](skills/cloudflare-railway-lean-deploy/SKILL.md) | Hardens Node.js + SQLite (WAL) apps on Railway behind Cloudflare Free: DNS proxy map, Full (strict) SSL, spoof-proof client IP, online backups, and pre/post deploy gates. | `"Put this Railway Node + SQLite app behind Cloudflare on example.com and verify the deploy."` |
| [`brand-locked-promo-video`](skills/brand-locked-promo-video/SKILL.md) | Stops AI agents from mixing video tools or fabricating fake UI via a one-engine rule, `BRAND_BIBLE.md`, 5-frame approval gate, and `-14 LUFS` `ffmpeg` audit. | `"Plan a 45-second launch video for our export feature—write the brand bible first."` |

---

## Standalone CLI Scripts

Every bundled script also runs independently outside Claude Code:

```bash
# Lint CSS against gradients, raw colors, slow motion, and !important budgets
node skills/anti-slop-desktop-ui/scripts/ui-slop-lint.mjs src/styles --tokens src/styles/tokens.css

# Post-render video QA (cut frames, contact sheet, -14 LUFS loudness, true peak, black gaps)
node skills/brand-locked-promo-video/scripts/video-audit.mjs out/master.mp4 --out audit

# Pre-deploy repo hygiene & live post-deploy Cloudflare/HTTPS verification
node skills/cloudflare-railway-lean-deploy/scripts/predeploy-check.mjs post --url https://example.com --www
```

```powershell
# Preview and create isolated Claude Code seats with per-seat launchers
.\skills\windows-claude-multi-seat\templates\setup-claude-seats.ps1 -Seats work,personal -WhatIf

# Launch a WebView2 / Electron executable against a disposable temp profile + CDP port
.\skills\webview2-playwright-qa\templates\launch-isolated.ps1 -Exe .\myapp.exe -DataEnvVar MYAPP_DATA_DIR
```

---

## Release Cadence

**1 new production-tested skill is added every 2 days.**

Every skill is distilled from real day-to-day shipping work (desktop apps, Windows automation, QA pipelines, and lean cloud deploys) and must pass frontmatter validation, automated unit/integration tests, and a public-safety privacy scan before landing on `main`.

Star or watch the repository to get each new release as it drops.

---

## Requirements

| Skill | Requirements |
|---|---|
| `windows-claude-multi-seat` | Windows 10/11, PowerShell 5.1 or PowerShell 7, Claude Code |
| `anti-slop-desktop-ui` | Node.js 18+ |
| `webview2-playwright-qa` | Windows, Node.js 18+, `playwright-core` (no browser download required) |
| `cloudflare-railway-lean-deploy` | Node.js 22.13+ (`node:sqlite`), Cloudflare zone, Railway service |
| `brand-locked-promo-video` | Node.js 18+, `ffmpeg` and `ffprobe` on `PATH` |

---

## Development & Verification

```bash
npm run validate     # Verify SKILL.md YAML frontmatter and referenced script/template paths
npm run scan         # Audit all files for personal paths, emails, secrets, and private terms
npm test             # Run unit and integration tests for bundled scripts
npm run check        # Run all three gates together
```

Before committing local changes, run `npm run check` (and optionally `node scripts/scan-public-safety.mjs --deny .denylist.local` with a git-ignored private deny list).

---

## License

MIT — see [LICENSE](./LICENSE) for details.
