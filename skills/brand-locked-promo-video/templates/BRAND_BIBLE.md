# BRAND_BIBLE.md — <Product name>

> The single source of truth for every frame, word and sound in this video.
> If something is not allowed here, it is not in the video. Update this file first, then the video.

## 1. The promise
- **One sentence:** <What it is, for whom, the outcome. e.g. "A handwriting notes app for students that keeps lecture PDFs and notes side by side.">
- **Audience:** <who, what they already use, what they care about>
- **The one feeling to leave:** <calm / fast / trustworthy / ...>

## 2. Approved claims (every claim needs a source)
| Claim as it appears on screen | Source (feature, test, page) | Verified on |
|---|---|---|
| <"Works offline"> | <settings screen, build x.y> | <date> |

Anything not in this table does not appear: no invented numbers, ratings, user counts or logos.

## 3. Voice
- **Use:** <short, concrete verbs; second person; ...>
- **Avoid:** <"revolutionary", "seamless", "AI-powered magic", exclamation marks, ...>
- **Language(s) / locale:** <en-US, ar-EG ...>  ·  Reading level: <plain>

## 4. Color (roles, not just swatches)
| Role | Hex | Use |
|---|---|---|
| Background | `#0e1013` | Every full-frame background |
| Surface | `#15181d` | Cards, lower thirds |
| Ink | `#eceae6` | All text |
| Accent (only one) | `#4c8dff` | Highlights, the cursor ring, the CTA |
| Forbidden | gradients, neon purple/cyan, glows | — |

## 5. Type
- Headline: <family, weight, size at 1080p, tracking>
- Body / captions: <family, weight, min size 42 px at 1080p>
- Numerals: tabular

## 6. Logo
- Files: `brand/logo-light.svg`, `brand/logo-dark.svg` (never redrawn, never recolored)
- Min size <px>, clear space <x>, appears <only on the end card / top-left watermark>

## 7. Product footage rules
- **Only real captured app footage**, recorded from build <version> with seed data in `capture/seed/`.
- No hallucinated UI, no mock windows, no AI-generated screenshots, no features that are not shipped.
- Capture size <2560x1440> for a <1920x1080> master; cursor <visible/hidden>; OS theme <dark>.
- Sensitive data: none. Seed data only, no real names, emails or paths.

## 8. Motion
- Durations: UI moves 200–400 ms in video time; text in/out 300 ms; no bounce/elastic.
- Easing: <cubic-bezier(0.2,0.7,0.2,1)> in, <cubic-bezier(0.4,0,1,1)> out.
- Camera: <slow push-ins only on product footage, max 1.15x>.
- Transitions: <hard cuts and 6-frame dissolves only>.

## 9. Sound
- Master: **-14 LUFS integrated, true peak ≤ -1 dBTP**.
- Narration: <voice, pace (words per minute), recorded or TTS + licence>.
- Music: <track + licence>, sits **4–6 dB under narration**, ducks further under dense lines.
- SFX: subtle UI micro-sounds only (click, tick, soft whoosh), each ≥ 10 dB under narration.

## 10. Formats
| Deliverable | Size | FPS | Length | Safe area |
|---|---|---|---|---|
| Master | 1920x1080 | 30 | <60 s> | 5% title-safe |
| Vertical cut | 1080x1920 | 30 | <30 s> | keep UI out of the top 12% / bottom 20% |

## 11. End card
<logo, one line, CTA text exactly: "<Get it on ...>", URL text, duration 3 s>
