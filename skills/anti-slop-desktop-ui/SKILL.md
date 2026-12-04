---
name: anti-slop-desktop-ui
description: Build or restyle desktop and web app UI so it reads as flagship native software, not a generic AI template. Use when designing screens, panels, toolbars, floating widgets or a theme for a desktop app (WebView2, Electron, Tauri) or a web app; when someone says the UI looks "AI-made", generic or cluttered; or when adding a dark/light theme to an existing stylesheet without breaking it. Gives a dual-theme token architecture (Obsidian dark, Warm Paper light), layered CSS override patterns that need no new !important, HUD/floating-widget ergonomics, a ban list, a lint script and a visual self-review checklist.
---

# Anti-slop desktop UI

Flagship desktop software is flat, matte and quiet: hierarchy comes from type, spacing and alignment,
not from gradients, glows and decoration. This skill turns that into rules you can check.

## When to use

- New screen, panel, dialog, toolbar or floating widget in a desktop or web app.
- "Make it look less AI / less generic / more native."
- Adding a second theme, or a design pass over a large legacy stylesheet you cannot rewrite.

## Workflow

1. **Read what exists first.** Find the current tokens, the component that already solves the
   problem, and the stylesheet load order. Extend before inventing.
2. **Tokens before components.** Every color, radius, shadow and duration comes from a token
   (`templates/tokens.css`). Components never contain raw hex values.
3. **Override in a layer, not with `!important`** (see "Non-destructive overrides").
4. **Build every state:** default, hover, focus-visible, active, disabled, empty, loading, error.
5. **Run the lint:** `node scripts/ui-slop-lint.mjs <css-dir-or-files> --tokens templates/tokens.css`.
6. **Look at it rendered,** in both themes, at the smallest and largest supported window size,
   then go through the self-review checklist at the end. Reading the CSS is not a review.

## Token architecture (two themes, one vocabulary)

Components use *semantic* tokens only. Each theme fills the same names with its own values.

| Role | Token | Obsidian (dark) | Warm Paper (light) |
|---|---|---|---|
| App background | `--surface-canvas` | near-black neutral `#0e1013` | warm off-white `#f6f3ec` |
| Panels, sidebars | `--surface-panel` | `#15181d` | `#fbf9f4` |
| Popovers, menus | `--surface-raised` | `#1b1f25` | `#ffffff` |
| Controls | `--surface-control` | `#20252c` | `#efebe2` |
| Primary text | `--ink-strong` | `#eceae6` | `#1d1b18` |
| Secondary text | `--ink-muted` | `#9a9fa8` | `#6b665d` |
| Hairlines | `--line-subtle` | `rgba(255,255,255,.07)` | `rgba(29,27,24,.09)` |
| Strong borders | `--line-strong` | `rgba(255,255,255,.14)` | `rgba(29,27,24,.18)` |
| The one accent | `--accent` | `#4c8dff` | `#2459c9` |
| Status | `--ok` `--warn` `--danger` | muted, never neon | muted, never neon |

Rules:
- **One functional accent.** It marks the primary action, the selection and focus. Nothing else.
- **Shadows are structural,** used only on things that float (menus, popovers, HUDs), and in dark
  themes mostly replaced by a 1px `--line-strong` border.
- Use the user's OS preference as the default, and an explicit attribute to override it:
  `:root` (light) → `@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) {…} }`
  → `:root[data-theme="dark"] {…}`. The template does exactly this.
- Tabular figures (`font-variant-numeric: tabular-nums`) for timers, counters, sizes and tables.

## Non-destructive overrides (no `!important` bloat)

Use cascade layers so a new design wins by *order*, not by force:

```css
/* app.css — the only file the page loads */
@layer legacy, tokens, components, overrides;
@import url("legacy.css") layer(legacy);       /* old sheet you can't rewrite yet */
@import url("tokens.css") layer(tokens);
@import url("components.css") layer(components);
```

- Normal declarations in a later layer beat earlier layers regardless of selector specificity,
  so `components` beats `legacy` without `!important`.
- `!important` inverts layer order (an important declaration in `legacy` beats everything).
  You cannot out-shout it; **remove** those declarations as you touch them.
- Put an **`!important` budget** on the legacy file: record today's count and fail CI if it
  grows (`ui-slop-lint` does this with `--important-budget <n>`). The number only goes down.
- Keep new selectors low-specificity with `:where()` so later work can still override them:
  `:where(.toolbar) :where(button) { … }`.
- Scope a redesign to one root (`.app-v2`, `[data-ui="v2"]`) so it can ship gradually and be
  switched off by removing one attribute.

If you cannot use layers (e.g. you don't control how the stylesheets are loaded), append one dated
block at the end of the last stylesheet, scope every rule to one root selector, and still add no
new `!important`.

## Floating widgets and HUDs (players, recorders, tool palettes)

- **Compact:** one row where possible, 32–36px controls with a hit area of at least 32×32 (44×44 on
  touch), 8px internal gaps, label text 12–13px.
- **Never cover what the user is working on, or other controls.** Before placing a floating element,
  test its rectangle against toolbars, headers, zoom controls and other floaters. If it would
  overlap, move it or hide it. Never let it overlap.
- **Movable and remembered:** a visible drag handle (6-dot grip), position clamped to the viewport on
  resize, position persisted per window.
- **Calm chrome:** `--surface-raised`, 1px `--line-strong` border, radius 10–14px, one soft shadow.
  No blur stacks, no glow.
- **Motion:** 120–240ms, `transform`/`opacity` only, `ease-out` in, `ease-in` out, and a
  `prefers-reduced-motion` fallback that removes movement.
- **States:** recording/playing must be readable without color alone (icon + text or time).

## Ban list (reject on sight)

- Purple/magenta/cyan "AI" gradients, gradient text, glowing drop shadows, neon borders.
- Glassmorphism everywhere (stacked `backdrop-filter: blur()` cards). One frosted surface over
  video or imagery is acceptable; a page made of them is not.
- Decorative stat tiles, fake browser/OS window chrome around real UI, floating sparkle or "magic"
  icons, emoji as UI icons, "New ✨" badges.
- `transition: all`, animations longer than ~240ms for UI feedback, bouncing/pulsing idle elements.
- Identical card grids where a list or table would be clearer; everything centered.
- Placeholder copy (lorem ipsum, "Feature 1") in anything shipped.
- Raw hex colors inside components; a second accent color "for variety".

## Self-review checklist (do it on the rendered UI)

- [ ] Squint test: the primary action and the current selection are the first two things you see.
- [ ] Both themes checked; no element is invisible or low-contrast in one of them (text ≥ 4.5:1,
      large text and icons ≥ 3:1).
- [ ] Keyboard only: every control reachable, `:focus-visible` ring clearly visible in both themes.
- [ ] Smallest and largest supported window size: no clipped labels, no horizontal scroll, floating
      widgets still inside the viewport and not covering controls.
- [ ] Empty, loading and error states exist and are written in plain language.
- [ ] No banned pattern from the list above; `ui-slop-lint` passes.
- [ ] Every number that updates (timers, counts) uses tabular figures and doesn't shift layout.
- [ ] Motion is ≤ 240ms and disappears under `prefers-reduced-motion`.

## Files

- `templates/tokens.css` — dual-theme semantic tokens, ready to copy.
- `templates/hud.css` — a compact floating widget built only from tokens.
- `scripts/ui-slop-lint.mjs` — zero-dependency lint for gradients, `transition: all`, long motion,
  raw hex outside the token file, `backdrop-filter`, and an `!important` budget.

```bash
node scripts/ui-slop-lint.mjs src/styles --tokens src/styles/tokens.css --important-budget 0
```
