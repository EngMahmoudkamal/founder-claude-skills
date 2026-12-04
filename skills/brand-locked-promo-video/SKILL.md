---
name: brand-locked-promo-video
description: Direct a programmatic promo or launch video for a software product with an AI coding agent while keeping it on brand and shippable. Use when making a product demo, launch trailer, feature reel or social cut with code-driven renderers (Remotion, an HTML-to-video renderer such as HyperFrames, or plain ffmpeg), when a generated video looks off-brand or fake, or when an agent keeps adding tools and effects. Enforces one rendering engine, a BRAND_BIBLE.md, real captured app footage only, a two-gate visual QA (five approved style frames before the full render, an ffmpeg keyframe and loudness audit after it) and broadcast audio targets.
---

# Brand-locked promo video

Agents make videos that look generic for three reasons: they mix tools, they invent UI, and nobody
approves the look before hours of rendering. This skill removes all three.

## Rule 1: one engine

Pick **one** renderer for the whole project and write it at the top of the plan:

| Engine | Pick it when |
|---|---|
| Remotion (React) | You think in components, need data-driven variants, team knows React |
| HTML-to-video renderer (e.g. HyperFrames) | Scenes are web pages/CSS animations, agent writes HTML best |
| ffmpeg only | Mostly cutting real footage with titles; no custom animation |

ffmpeg is still used for *finishing* (encode, loudness, audit) in every case. That is not a second
engine. What is banned: generating some scenes in one tool, others in another, stitching
a third tool's effects on top. Every new tool brings a different look, frame timing and color pipeline.

## Rule 2: BRAND_BIBLE.md before any scene

Copy `templates/BRAND_BIBLE.md` into the project and fill it in with the owner. It fixes the promise,
approved claims (each with a source), voice, color roles, type, logo use, motion, sound and formats.
Every scene file references bible tokens (colors, fonts, durations), never ad-hoc values. When the
owner changes their mind, change the bible first, then re-render.

## Rule 3: real footage only

- Capture the real app (screen recordings or frame-by-frame captures of the real UI) from a named
  build with seed data. Re-capture when the UI changes, don't fake the new version.
- **Never** generate UI with an image model, draw mock windows, or show features that aren't shipped.
- No real personal data on screen: seed data, sample names, no real emails, paths or account names.
- Overlays (captions, highlights, callouts) sit *on* real footage; they never replace it.

## Gate 1: five style frames, approved before the full render

Render five still PNGs at final resolution, from the real pipeline (not a design tool):

1. **Hook** — first frame the viewer sees, with the opening line.
2. **Product hero** — the main UI shot, captured footage, brand framing.
3. **Feature beat** — one feature with its callout/caption style.
4. **Proof** — a claim from the approved list, styled as it will appear.
5. **End card** — logo, CTA, URL text.

Put them side by side and check against the bible: colors only from the palette, one accent,
type sizes readable on a phone, safe margins, no banned effects. **Do not render the full video
until the owner says yes** to these five. Every later scene must look like one of them.

## Gate 2: post-render audit

```bash
node scripts/video-audit.mjs out/master.mp4 --out audit --expect-size 1920x1080 --expect-fps 30
```

It writes a frame at every cut (`scenes/`), a frame every 2 seconds (`every/`), a contact sheet,
and checks loudness (-14 LUFS ±1), true peak (≤ -1 dBTP), black gaps, long silences, size and frame
rate. Exit code 1 means fix before sharing. Then **look at the contact sheet and frames**: typos,
off-palette colors, UI that doesn't match the current build, captions over important UI, cut-off text.

## Audio targets

| Item | Target |
|---|---|
| Master loudness | **-14 LUFS integrated** (streaming/social norm) |
| True peak | ≤ -1 dBTP |
| Music bed | **4–6 dB under narration**, ducked further under dense lines |
| SFX | Subtle UI micro-sounds (click, tick, soft whoosh), clearly under the voice |
| Silence | No unintended gap > 1.5 s |

Normalize the final mix (two-pass is more accurate; one pass shown):

```bash
ffmpeg -i mix.wav -af loudnorm=I=-14:TP=-1.5:LRA=11 -ar 48000 mix-norm.wav
ffmpeg -i video.mp4 -i mix-norm.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 192k -shortest master.mp4
```

Duck music under narration with a sidechain instead of hand-drawn volume curves:

```bash
ffmpeg -i music.wav -i voice.wav -filter_complex \
  "[0:a][1:a]sidechaincompress=threshold=0.05:ratio=6:attack=20:release=300[duck];[duck][1:a]amix=inputs=2:normalize=0[mix]" \
  -map "[mix]" mix.wav
```

## Workflow

1. Fill the bible with the owner. Agree the deliverables table.
2. Write a shot list: each shot = duration, footage source, on-screen text, narration line, claim id.
3. Capture real footage for every shot (scripted capture beats manual recording: repeatable).
4. Build the five style frames → **Gate 1** → owner approval.
5. Render the full master in the one engine.
6. Mix and normalize audio → **Gate 2** audit → look at the contact sheet.
7. Export cuts (vertical, short) from the same master; run Gate 2 on each.

## Anti-patterns

- "Let me also try this other tool for the intro." No: one engine.
- Stock "tech" footage, particle backgrounds, neon gradients, lens flares, glitch transitions.
- Fake UI, fake testimonials, invented user counts or ratings.
- Rendering the full video to "see how it looks" before the five frames are approved.
- Music louder than the voice; every click with a big whoosh.
- Declaring it done from the render log without watching the frames.
