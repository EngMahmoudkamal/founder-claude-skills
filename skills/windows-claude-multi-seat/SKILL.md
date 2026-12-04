---
name: windows-claude-multi-seat
description: Run several Claude Code accounts ("seats") side by side on Windows 11 without logins, settings or history leaking between them. Use when someone wants a work and a personal account on one PC, one seat per client or per agent, a second subscription for parallel agents, or when /login keeps signing in to the wrong account. Covers CLAUDE_CONFIG_DIR isolation, a PowerShell generator for per-seat config folders and claude-work.cmd style launchers, the private-window /logout then /login fix, shared skills via junctions, and routing multi-agent harnesses to the right seat.
---

# Windows Claude Code multi-seat

Claude Code keeps everything that belongs to a user (login, `settings.json`, user `CLAUDE.md`,
session history, plugins, skills, user-level MCP servers) in one config folder, `~/.claude` by
default. The `CLAUDE_CONFIG_DIR` environment variable points it somewhere else. Give each seat its
own folder and a launcher that sets the variable for that one process only, and seats can no
longer see each other.

## Architecture

```
%USERPROFILE%\.claude-seats\
  bin\claude-work.cmd        set CLAUDE_CONFIG_DIR=…\work      then: claude %*
  bin\claude-personal.cmd    set CLAUDE_CONFIG_DIR=…\personal  then: claude %*
  work\                      login, settings, history, plugins of the "work" seat
  personal\                  same, for "personal"
%USERPROFILE%\.claude\       untouched: what plain `claude` keeps using
```

Rules:
- **Set the variable per process, never globally.** A user-level `CLAUDE_CONFIG_DIR` turns every
  terminal, IDE extension and scheduled task into that seat. Launchers keep it scoped.
- **Never point two seats at the same folder.** Folders are the isolation.
- **Leave the default `~/.claude` alone.** Keep it as the "default seat" or don't use it at all.
- **Check `ANTHROPIC_API_KEY`.** If it is set in the user environment, Claude Code uses the key
  instead of the seat's subscription login, so every seat is billed to that key. Remove it, or set it
  only inside the one launcher that should use an API key.

## Setup (3 commands)

```powershell
# 1. Preview, then create seats "work" and "personal" and put the launchers on PATH
.\templates\setup-claude-seats.ps1 -Seats work,personal -WhatIf
.\templates\setup-claude-seats.ps1 -Seats work,personal -AddToPath

# 2. In a NEW terminal, start each seat once and sign in
claude-work        # then /login inside the session
claude-personal    # then /login
```

Options: `-Root <folder>` (default `$env:USERPROFILE\.claude-seats`), `-BinDir`,
`-SharedSkills <folder>` (each seat's `skills` becomes a junction to one shared folder),
`-Force` (rewrite launchers). The script is idempotent, refuses to work inside `~/.claude`, writes
`%USERPROFILE%`-relative paths into launchers, and never deletes anything.

If PowerShell blocks the script: `powershell -ExecutionPolicy Bypass -File .\setup-claude-seats.ps1 …`
runs it once without changing the machine's policy.

## Sign-in troubleshooting: the wrong account keeps logging in

The `/login` flow opens your default browser, and the browser reuses whichever claude.ai account is
already signed in there. Result: seat B silently gets seat A's account.

1. In the affected seat: `/logout`, then quit the session.
2. Start the seat again and run `/login`.
3. When the sign-in page opens, **copy its URL into a private window** (Edge InPrivate:
   Ctrl+Shift+N, Chrome Incognito: Ctrl+Shift+N, Firefox: Ctrl+Shift+P) and sign in there with the
   account this seat should use.
4. Back in the terminal, run `/status` and confirm the account and plan.

Still wrong? Check, in order:
- The seat really runs with its folder: inside the session, run a shell command that prints the
  variable (e.g. `!echo $CLAUDE_CONFIG_DIR`); it must show the seat folder.
- `ANTHROPIC_API_KEY` is not set (`[Environment]::GetEnvironmentVariable('ANTHROPIC_API_KEY','User')`).
- No user-level `CLAUDE_CONFIG_DIR` (`[Environment]::GetEnvironmentVariable('CLAUDE_CONFIG_DIR','User')`
  should be empty).
- You started the seat through its launcher, not plain `claude`.

## Sharing without bleeding

| Share | How | Why |
|---|---|---|
| Skills | `-SharedSkills <folder>` (directory junction per seat) | One copy to update; no logins involved |
| Project instructions | Keep them in the repo (`CLAUDE.md`, `.claude/`) | Every seat reads the project folder anyway |
| Settings | Copy `settings.json` into each seat once | Seats may need different permissions or models |
| Never share | `.credentials.json`, `.claude.json`, `projects/`, `sessions/` | These are the login and the history |

## Routing multi-agent harnesses to seats

- **One seat per long-running agent** (e.g. a reviewer seat and a builder seat) keeps rate limits,
  usage and history separate. Name seats after the role: `claude-review`, `claude-build`.
- **Spawned processes inherit the environment.** A harness that starts `claude` from inside a seat
  launcher stays in that seat. To start an agent in another seat, call that seat's launcher
  (`claude-review.cmd -p "…"`) or set `CLAUDE_CONFIG_DIR` in the child process's environment only.
- **Scheduled tasks and CI:** call the launcher by full path (`%USERPROFILE%\.claude-seats\bin\claude-build.cmd`);
  Task Scheduler does not read your interactive PATH changes until you sign out and in again.
- **IDE extensions** use the IDE's environment. Start the IDE from the seat's terminal
  (`code .` after `set CLAUDE_CONFIG_DIR=…`) if the extension must use that seat.
- **Label the seat in the prompt or status line** so you can tell terminals apart at a glance, e.g.
  a per-seat `settings.json` with a `statusLine` command that prints the seat name.
- Two sessions of the **same** seat can run at once; two seats can never share a session.

## Anti-patterns

- `setx CLAUDE_CONFIG_DIR …` (global): every new process becomes that seat.
- Copying a seat folder to "clone" an account: it copies the login too. Create a new seat instead.
- Moving or symlinking `~/.claude` itself to switch accounts. Use launchers.
- Signing in to the second account in the same browser profile and hoping it picks the right one.

## Verification checklist

- [ ] `claude-<seat> --version` runs from a new terminal.
- [ ] `/status` in each seat shows the expected account and plan.
- [ ] Starting seat A then seat B and running `/status` in both still shows two different accounts.
- [ ] Plain `claude` still uses the default `~/.claude` (or is intentionally unused).
- [ ] No `CLAUDE_CONFIG_DIR` or unwanted `ANTHROPIC_API_KEY` in the user environment.
