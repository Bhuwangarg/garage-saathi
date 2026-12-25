# Saathi Next — interface spec (UI, stage 2)

Slug: `saathi-next`. Stage 2 of the pipeline. Reads: `saathi-next-ux.md` (signed off), `canvas-r3/*.html` (owner
approved, 6 Dec: "I love this"), `docs/v2/PIPELINE.md`, `CLAUDE.md`.

This is a new app in `next/`. Nothing here refers to `v2/ui/*.css` or to v2 screen markup, and a builder must not
open either to "see how it was done". The only v2 files a builder reads are the data layers the UX doc names
(`v2/db.js`, `v2/sync.js`, `v2/caps.js` PERMS, `v2/fmt.js`, …) and, as a source of already-agreed Hindi words
only, the `hi:` values in v2 word tables (copied as data, never imported).

---

## 0. How to read this

**Precedence.** Structure and content come from the UX doc. Look (sizes, colours, radii, spacing, type) comes from
the canvas. Where the two disagree, the UX doc wins on structure and the canvas wins on look. Where neither says,
this spec says, and it is final.

**Where the canvas is overruled by the UX doc** (so a builder does not copy these from the artboards):

| Canvas artboard | What it shows | What is built instead |
|---|---|---|
| `tab-bar.html` | Five tabs for owner and supervisor; mechanic and store have tab bars | Max four tabs; mechanic, store and driver/conductor have no tab bar (§7) |
| `sign-in.html` | A list of roles | The lock-screen flow A / A.2 / B / C (§7.1). Only the app-icon block (88px icon, title, subtitle) is taken from it |
| `owner-today.html` | Fourth tile "Waiting for you" | Fourth tile "Diesel this week" (UX); "Waiting for you" is the group below |
| `inbox.html` | Chips All, Safety, Sign-offs, Money | Chips All, Safety, Money, Papers, Waiting (UX) |
| `money.html` | Segmented Month, Quarter, Year; five categories | Segmented Month, Last month, 3 months, Year; six categories (UX) |
| `mechanic-my-work.html` | "I am done" finishes in place | "Done" opens the Done sheet with note and photo (UX) |
| Every artboard | A 15px explanatory sentence under the title ("Only what needs your decision, worst first.") and long footnotes | Principle 1: a subtitle under a large title may hold only counts and a time; a footnote is one 13px line. Every explanatory sentence on the canvas is dropped; the copy in this spec replaces it |
| `one-bus.html` | Full screen with a Back button and a drawn-on map | A sheet (UX principle 4); the map strip is a position panel, not a drawn map (§7.4.2) |

**"As canvas-r3/<file>"** means: build exactly the markup structure and inline values of that artboard, mapped to
the tokens in §2. Every canvas colour this spec keeps has a token; the few with none (the sign-in link `#0066CC`, the
drawn map's road and park colours, the extra photo stand-in greys, the `#6E6E73` page-behind grey, which the scrim
now produces) are not used. Only what the canvas leaves out is spelled out.

**Words used in this spec.**
- *Phone layout*: any window narrower than 1280px. *Desk layout*: 1280px and wider (§9).
- *Touch device*: matches `(hover: none) and (pointer: coarse)`. *Mouse device*: everything else.
- *Group*: a white inset rounded block of rows (iOS inset grouped list).

---

## 1. The floor, and the performance rules that follow from it

These are not style. A builder who breaks one has broken the app for the office.

1. **Chrome 109, Windows 7, Core 2 Duo.** None of these appear anywhere in `next/`: the oklch / oklab / lab / lch /
   color functions, color-mix, relative colour syntax, light-dark, CSS nesting (no rule inside a rule; `@media` with
   rules inside is fine), the starting-style at-rule, view transitions, the popover API, the transition behaviour property,
   the CSS easing function named after straight lines (the plain keyword `linear` is allowed), subgrid, `@scope`,
   text-wrap balance or pretty, the CSS round / mod / rem functions, `:nth-child(… of …)`. `scripts/check-css-floor.sh
   next` must exit 0.
2. **No emoji, anywhere a person can see it.** Every icon is inline SVG from §3. No check marks, stars or arrows
   as characters: the checker bans U+2600–27BF, which includes the check mark and the star.
3. **Animate `transform` and `opacity` only.** No transition or keyframe touches width, height, top, left, margin,
   padding, border, border-radius, background-color, color, box-shadow or filter. Pressed backgrounds are drawn by
   an overlay element whose *opacity* changes (§4.3).
4. **`backdrop-filter` only on touch devices.** The glass blur is declared inside
   `@supports (backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))` **and** inside
   `@media (hover: none) and (pointer: coarse)`. Everywhere else the same element uses its `-solid` token
   (§2.1). Reason: the office PCs are mouse devices on Core 2 Duos, where a blurred layer re-rasterises on every
   scroll frame; the phones are where the glass is seen.
5. **The screen does not scroll the document.** Each screen is a fixed full-viewport box
   (`height: 100vh` declared first, then `height: 100dvh`; Chrome 109 has dvh) with one inner scroll container.
   This is what lets a sheet open over a screen and close back to the same scroll position, and what lets the
   page behind a sheet be scaled without fixed elements jumping.
6. **No skeleton shimmer, no pulsing placeholders.** Loading placeholders are static grey shapes (§4.19), drawn only
   if data is not ready **150ms** after the screen is asked for, so local data never flashes a placeholder.
7. **Long lists are windowed.** Any list that can exceed **200 rows** (parts catalogue 2,384; people 362; search
   results; money entries for a year) draws only the rows in view plus 10 above and below. Measured reason:
   `docs/v2/DECISIONS.md` §20 — 2,384 rows drawn whole took 410–619ms on an i9; windowed first draw 7–19ms. Home
   screens never draw more than their stated caps (each screen says its cap); the rest is behind "See all".
8. **Desk 200-row budget.** A desk list of 200 rows (each with its dot, three text lines and the idle figure) must
   draw and lay out inside the threshold in `scripts/predeploy-gate.sh` (`#perf-bed`), currently 250ms and marked
   there as a placeholder; measured on an i9, 200 rows took ~43ms (DECISIONS §20). The new desk row (§9.4) is
   no heavier than the bed's row: one dot, three text nodes, one figure, no images, no shadows.
9. **No scroll listeners for visual effects.** The compact header (§4.1) uses one `IntersectionObserver` on a
   sentinel. Nothing reads layout inside a scroll handler.
10. **Tap to visible response < 100ms** (measured budget, v2-foundation-ui §2.2). Every control shows its pressed
    state on `pointerdown`, before any work starts.

---

## 2. Tokens

One file: `next/tokens.css`, one `:root` block, nothing else in it. Every value a component uses is a token from
this table. A component that needs a value not here adds it to this table first (in this doc, then the file) with
a one-line reason. No hex, rgba, px font size, duration or easing literal appears in any other `next/` stylesheet,
except `0`, `1px`/`0.5px` hairlines (which have tokens anyway), and percentages for layout.

All colour values are the canvas's own hex/rgba, written out by hand. None is computed.

### 2.1 Colour

| Token | Value | Use |
|---|---|---|
| `--c-bg` | `#F2F2F7` | Page background behind groups; sheet background |
| `--c-surface` | `#FFFFFF` | Groups, cards, tiles, hero, keypad keys |
| `--c-text` | `#1C1C1E` | Primary text, titles, figures |
| `--c-text-2` | `#3C3C43` | Secondary body: sentences in a row, hero sub-line, tab label off |
| `--c-text-3` | `#6C6C70` | Subtitles, footnotes, group headers, eyebrows, units, trailing values |
| `--c-text-4` | `#8A8A8E` | Placeholder text, search glass icon, desk sidebar headings and counts |
| `--c-text-5` | `#AEAEB2` | A value not yet true ("—" for a time not reached), dashed photo-slot border |
| `--c-chevron` | `#C4C4C7` | Row chevron, empty-field placeholder in forms |
| `--c-sep` | `#D1D1D6` | Hairline between rows in a group; sheet footer top border |
| `--c-sep-inner` | `#E5E5EA` | Hairline between lines inside one card (Money categories, desk tables) |
| `--c-fill` | `#E5E5EA` | Chip off, secondary button, pressed overlay, ring track, star off |
| `--c-fill-2` | `#E3E3E8` | Search field, segmented track |
| `--c-fill-3` | `#F2F2F7` | Neutral badge, filled seat, photo slot, inner block on a white card |
| `--c-fill-disabled` | `#D1D1D6` | Disabled primary button |
| `--c-grabber` | `#C7C7CC` | Sheet grabber |
| `--c-ink` | `#1C1C1E` | Chip on, toast background, dark avatar fallback |
| `--c-on-fill` | `#FFFFFF` | Text and icons on any coloured fill |
| `--c-tint` | `#007AFF` | Links, primary buttons, active tab, selected desk row, focus ring |
| `--c-tint-text` | `#0058B8` | Tint-coloured text on a tint-soft background |
| `--c-tint-soft` | `rgba(0,122,255,0.12)` | Active tab pill |
| `--c-tint-soft-2` | `rgba(0,122,255,0.14)` | Desk sidebar selected item |
| `--c-tint-tile` | `#EAF2FF` | Bus icon tile "in the workshop" |
| `--c-tint-halo` | `rgba(0,122,255,0.2)` | Position-pin halo on the bus sheet |
| `--c-tint-dark` | `#0A84FF` | Action text on a dark toast (added: `--c-tint` on `--c-ink` is 3.6:1; this is 4.6:1) |
| `--c-green` | `#34C759` | Started, done, on the road, check-in button |
| `--c-green-text` | `#1E7A35` | Green text on green-soft |
| `--c-green-soft` | `#EAF9EE` | Green badge / state background |
| `--c-green-glow` | `rgba(52,199,89,0.35)` | Check-in button shadow colour |
| `--c-orange` | `#FF9500` | Money, waiting for a part, warnings, cost bars (current week) |
| `--c-orange-text` | `#A35200` | Orange text on orange-soft; "due soon" values |
| `--c-orange-soft` | `#FFF4E5` | Orange badge / flag background |
| `--c-orange-bar-1` | `#FFD9A8` | Cost bars, older weeks |
| `--c-orange-bar-2` | `#FFB050` | Cost bar, previous week |
| `--c-red` | `#FF3B30` | Safety, not started, destructive, wrong passcode line |
| `--c-red-text` | `#C4271D` | Red text on red-soft and on white (overdue, expiring) |
| `--c-red-soft` | `#FFF0F0` | Red badge background |
| `--c-red-dash` | `#FF9F95` | Dashed border of an empty seat |
| `--c-purple` | `#AF52DE` | Papers category dot, Outside work, avatar palette |
| `--c-indigo` | `#5856D6` | Owed to suppliers tile, Ask row, avatar palette |
| `--c-pink` | `#FF2D55` | Avatar palette |
| `--c-teal` | `#30B0C7` | Avatar palette (added: canvas has seven system colours in use; the palette needs eight) |
| `--c-grey` | `#8E8E93` | "Other" category, handed-over text |
| `--c-photo` | `#8E9AAF` | Photo thumbnail background while the image decodes |
| `--c-map-land` | `#DDE6EE` | Bus sheet position panel background |
| `--c-desk-side` | `#F0F0F3` | Desk sidebar background |
| `--c-desk-field` | `#E9E9EE` | Desk search field and desk secondary button |
| `--c-desk-tile` | `#F5F5F7` | Desk time tiles |
| `--c-desk-hover` | `rgba(0,0,0,0.05)` | Desk sidebar and list hover overlay |
| `--c-desk-sel-sub` | `rgba(255,255,255,0.85)` | Secondary text on a selected (tint) desk row |
| `--c-scrim` | `rgba(0,0,0,0.45)` | Over the page behind a sheet |
| `--c-under` | `#1C1C1E` | Root background revealed when the page behind a sheet scales down |
| `--c-glass` | `rgba(250,250,252,0.72)` | Tab bar, touch devices with blur |
| `--c-glass-solid` | `#F7F7F9` | Tab bar everywhere else |
| `--c-glass-border` | `rgba(255,255,255,0.7)` | Tab bar hairline |
| `--c-glass-bar` | `rgba(242,242,247,0.85)` | Sheet footer bar and compact header, touch devices with blur |
| `--c-glass-bar-solid` | `#F2F2F7` | The same, everywhere else |
| `--c-glass-button` | `rgba(255,255,255,0.8)` | Round close button over the position panel, with blur |
| `--c-glass-button-solid` | `#FFFFFF` | The same, without blur |

**Avatar palette (exactly these eight, in this order, index 0–7):** `--c-tint`, `--c-green`, `--c-indigo`,
`--c-orange`, `--c-pink`, `--c-purple`, `--c-red`, `--c-teal`.

### 2.2 Type

Font stacks:

| Token | Value |
|---|---|
| `--font` | `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, "Noto Sans Devanagari", "Nirmala UI", Mangal, system-ui, sans-serif` |
| `--font-display` | `-apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, "Noto Sans Devanagari", "Nirmala UI", Mangal, system-ui, sans-serif` |

`--font-display` is used for every style of 20px and above. Every money figure, count, time and odometer value
also sets `font-variant-numeric: tabular-nums`. Body text sets `-webkit-font-smoothing: antialiased`.

Scale (size / line-height / weight / letter-spacing). The Hindi column is the line-height used under
`:lang(hi)` (§8); Hindi letter-spacing is always `0`.

| Token | Size | LH (en) | Weight | Tracking | LH (hi) | Used for |
|---|---|---|---|---|---|---|
| `--t-hero` | 40px | 40px | 700 | -1px | 48px | Hero figures (Today running cost, Money total) |
| `--t-large-title` | 34px | 41px | 700 | -0.8px | 48px | Large titles; mechanic hero bus number; driver score |
| `--t-title-1` | 30px | 36px | 700 | -0.6px | 42px | Sheet titles (bus, job card), welcome "Garage Saathi" |
| `--t-title-name` | 28px | 34px | 700 | -0.5px | 40px | Driver's name on Me; desk detail title |
| `--t-figure` | 26px | 31px | 700 | -0.5px | 36px | Stat tile value, Yard stat count |
| `--t-stat` | 24px | 29px | 700 | -0.4px | 34px | Inner stat values (bus sheet, fuel sheet) |
| `--t-title-2` | 22px | 28px | 700 | -0.4px | 32px | Section headings, ring headline, desk list title, passcode greeting |
| `--t-title-3` | 20px | 25px | 600 | 0 | 30px | Big (64px) buttons; mechanic fault line uses weight 400 |
| `--t-headline` | 17px | 22px | 600 | 0 | 26px | Row titles, buttons, sheet header title |
| `--t-body` | 17px | 22px | 400 | 0 | 26px | Row titles (plain), form labels, summary paragraph (LH 25px en) |
| `--t-subhead` | 15px | 20px | 400 | 0 | 23px | Row subtitles, trailing values |
| `--t-subhead-strong` | 15px | 20px | 600 | 0 | 23px | Chips, small buttons, hero label |
| `--t-control` | 14px | 18px | 600 | 0 | 21px | Segmented control |
| `--t-footnote` | 13px | 18px | 400 | 0 | 20px | Footnotes, meta lines, desk body |
| `--t-footnote-strong` | 13px | 18px | 600 | 0 | 20px | Badges (13px kind), tile labels, eyebrows |
| `--t-caption` | 12px | 16px | 600 | 0 | 18px | Small badges, desk meta, "standing" |
| `--t-caption-2` | 11px | 13px | 600 | 0.3px | 17px | Seat labels, desk sidebar section heads |
| `--t-tab` | 10px | 12px | 600 | 0.1px | 15px | Tab bar labels |
| `--t-key` | 32px | 38px | 400 | 0 | 38px | Passcode keypad digits (added: canvas has no keypad) |
| `--t-avatar-xl` | 34px | 34px | 600 | 0 | 34px | Initials in an 84px avatar |

Eyebrows and group headers (`--t-footnote` / `--t-footnote-strong`) add `text-transform: uppercase;
letter-spacing: 0.3px` in English only.

### 2.3 Space

Named by their pixel value so nobody has to look one up. These are every spacing the canvas uses, and no others.

`--s-2: 2px; --s-4: 4px; --s-6: 6px; --s-8: 8px; --s-10: 10px; --s-11: 11px; --s-12: 12px; --s-14: 14px; --s-16: 16px;
--s-18: 18px; --s-20: 20px; --s-22: 22px; --s-24: 24px; --s-26: 26px; --s-28: 28px; --s-32: 32px; --s-36: 36px;
--s-44: 44px; --s-56: 56px; --s-72: 72px.`

Layout tokens:

| Token | Value | Use |
|---|---|---|
| `--gutter` | `16px` | Screen side padding (phone) |
| `--content-top` | `calc(56px + env(safe-area-inset-top, 0px))` | Top padding of every home scroll container |
| `--content-bottom-tabs` | `calc(120px + env(safe-area-inset-bottom, 0px))` | Bottom padding when a tab bar floats |
| `--content-bottom` | `calc(40px + env(safe-area-inset-bottom, 0px))` | Bottom padding with no tab bar |
| `--tabbar-zone` | `calc(96px + env(safe-area-inset-bottom, 0px))` | Height of the tab bar area |
| `--phone-max` | `600px` | Max content width of the phone layout on a wide window (§9.1) |
| `--sheet-top` | `max(34px, calc(env(safe-area-inset-top, 0px) + 10px))` | Top of a sheet at the large detent |
| `--hit` | `44px` | Minimum hit target, both axes |
| `--desk-side` | `220px` | Desk sidebar width |
| `--desk-list` | `400px` | Desk list pane width |

### 2.4 Radius

| Token | Value | Use |
|---|---|---|
| `--r-3` | `3px` | Grabber |
| `--r-6` | `6px` | Static placeholder bars |
| `--r-7` | `7px` | Desk buttons, desk search, desk sidebar item, desk app icon |
| `--r-8` | `8px` | 30–32px icon tiles, segmented thumb |
| `--r-9` | `9px` | Desk list row |
| `--r-10` | `10px` | 36px icon tile, segmented track, badges |
| `--r-12` | `12px` | 40px icon tile, search field, photo thumbnails, desk cards |
| `--r-13` | `13px` | Desk chips (half of 26px) |
| `--r-14` | `14px` | 48–54px buttons, seat buttons |
| `--r-17` | `17px` | Chips and 34px pill buttons |
| `--r-18` | `18px` | 64px buttons, Yard stat tiles |
| `--r-22` | `22px` | Groups, tiles, app icon (88px) |
| `--r-26` | `26px` | Hero cards (mechanic, driver, bus header card) |
| `--r-27` | `27px` | Active tab pill |
| `--r-32` | `32px` | Tab bar |
| `--r-38` | `38px` | Sheet top corners |
| `--r-full` | `50%` | Avatars, dots, keypad keys, round buttons |

### 2.5 Shadow

| Token | Value | Use |
|---|---|---|
| `--sh-tabbar` | `0 8px 28px rgba(0,0,0,0.12), 0 1px 2px rgba(0,0,0,0.06)` | Tab bar |
| `--sh-float` | `0 6px 20px rgba(0,0,0,0.08)` | Bus header card over the position panel |
| `--sh-hero` | `0 1px 2px rgba(0,0,0,0.04)` | Mechanic hero card |
| `--sh-thumb` | `0 1px 3px rgba(0,0,0,0.12)` | Segmented thumb |
| `--sh-knob` | `0 2px 4px rgba(0,0,0,0.2)` | Switch knob |
| `--sh-icon` | `0 8px 24px rgba(0,122,255,0.28)` | App icon on Welcome |
| `--sh-checkin` | `0 10px 30px var(--c-green-glow)` | Check-in button, not checked in |
| `--sh-checkin-on` | `inset 0 0 0 6px var(--c-green)` | Check-in button, checked in |
| `--sh-pin` | `0 0 0 8px var(--c-tint-halo), 0 0 0 3px var(--c-surface)` | Position pin |
| `--sh-toast` | `0 8px 24px rgba(0,0,0,0.18)` | Toast |

### 2.6 Motion

| Token | Value | Use |
|---|---|---|
| `--d-press` | `100ms` | Press scale in and out |
| `--d-release` | `250ms` | Pressed overlay fading out after release |
| `--d-fast` | `150ms` | Fades of small things (compact header, delete key, chip of a working button) |
| `--d-base` | `200ms` | Toast in, segmented thumb, crossfades, reduced-motion replacement |
| `--d-exit` | `250ms` | Every exit. No exit anywhere is longer than this |
| `--d-sheet` | `300ms` | Sheet rising, push navigation in sign-in, avatar flight |
| `--d-unlock` | `250ms` | Passcode to home |
| `--d-shake` | `300ms` | Wrong passcode |
| `--d-hold` | `1000ms` | Hold-to-release on the gate check |
| `--e-sheet` | `cubic-bezier(0.32, 0.72, 0, 1)` | Sheets (in, out, detent changes, snap-back), push, avatar flight, swipe settle |
| `--e-out` | `cubic-bezier(0.23, 1, 0.32, 1)` | Fades, small moves, unlock (both layers), press release |
| `--e-press` | `cubic-bezier(0.2, 0, 0, 1)` | Press scale |

### 2.7 Layers

`--z-content: 0; --z-header: 10; --z-tabbar: 20; --z-scrim: 30; --z-sheet: 40; --z-sheet-2: 50; --z-toast: 60;
--z-dialog: 70.`

### 2.8 Focus

The ring is an outline, not a box-shadow (a shadow would be clipped by the group's `overflow: hidden`):
`outline: 2px solid var(--c-tint); outline-offset: 2px` on
`:focus-visible` for every focusable thing. Inside a group (rows clip at the group's rounded corners) the offset is
`-2px` so the ring is drawn inside the row. Mouse clicks and touches never show it (`:focus-visible` only).

---

## 3. Icons

Inline SVG only, `viewBox="0 0 24 24"`, `fill="none"`, `stroke="currentColor"`, round caps and joins, `aria-hidden`
unless the icon is the only content of a control (then the control has an `aria-label`). One module,
`next/icons.js`, returns these strings by name; no other file contains path data.

| Name | Stroke width | Path data | Where |
|---|---|---|---|
| `today` | 1.8 | `circle 12,12 r4` + `M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4` | Tab Today |
| `inbox` | 1.8 | `M3 13l3-8h12l3 8v6H3z` + `M3 13h5l1 2h6l1-2h5` | Tab Inbox, Inbox tile |
| `money` | 1.8 | `M7 5h10M7 9h10M7 5c5 0 7 2 7 4s-2 4-7 4l7 6` | Tab Money |
| `wrench` | 1.8 | `M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-.5-.5-2.5z` | Tab Yard, workshop tile |
| `bus` | 1.8 (tab) / 2 (tile) | `rect 3,4 18x13 rx3` + `M3 11h18M7 20v-3M17 20v-3` | Tab Fleet, bus tiles, app icon (1.6) |
| `moon` | 1.8 | `M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z` | Tab Tonight (added) |
| `people` | 1.8 | `circle 9,8 r4` + `M2 21c1.2-3.6 3.9-5.5 7-5.5s5.8 1.9 7 5.5` + `M16 3.5a4 4 0 0 1 0 8.5M22 21c-.7-2.4-2-4-3.6-4.9` | Tab People (added) |
| `person` | 2 | `circle 12,8 r4` + `M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6` | Profile rows |
| `search` | 2.4 (2.6 desk) | `circle 11,11 r7` + `M20 20l-3.5-3.5` | Search field |
| `chevron` | 2, viewBox `0 0 8 14`, 8x14 | `M1 1l6 6-6 6` | Row chevron |
| `back` | 2.4, viewBox `0 0 12 20`, 12x20 | `M10 2L2 10l8 8` | Not used on sheets; reserved |
| `close` | 2.4 | `M6 6l12 12M18 6L6 18` | Round close button on bus sheet (added) |
| `plus` | 2.6 | `M12 5v14M5 12h14` | Round add buttons |
| `check` | 2.4 (2.6 inline) | `M20 6L9 17l-5-5` | Done states, sign-off rows |
| `check-circle` | 2.4 | `circle 12,12 r10` + `M8 12.5l2.5 2.5L16 9.5` | Finished card, empty "all clear" |
| `warning` | 2.2 | `M12 8v5M12 16v.5` + `M10.3 3.9L2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z` | Safety rows, error rows, report problem |
| `alert-drop` | 2.2 | `M12 3v10M12 17v.5M4 21h16L12 3z` | Store mismatch rows |
| `receipt` | 2.2 | `M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6` | Owed tile, bills row |
| `camera` | 2 | `M4 8h3l2-3h6l2 3h3v11H4z` + `circle 12,13 r3.5` | Stock arrived, photo slots |
| `issue` | 2 | `M12 3v12M7 10l5 5 5-5` + `M4 21h16` | Issue a part tile |
| `truck` | 2.2 | `M3 7h13v9H3zM16 10h3l2 3v3h-5M7 19a1.5 1.5 0 1 0 0-.1M17 19a1.5 1.5 0 1 0 0-.1` | On the road tile |
| `fuel` | 2.2 | `M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M14 9h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V8l-3-3M7 8h4` | Diesel tile, Add fuel (added) |
| `power` | 2 | `M12 3v9M7.5 6.5a7 7 0 1 0 9 0` | Check in |
| `delete-key` | 1.8 | `M21 5H8l-6 7 6 7h13a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1z` + `M17 9l-6 6M11 9l6 6` | Keypad delete (added) |
| `lock` | 2 | `rect 5,11 14x10 rx2` + `M8 11V7a4 4 0 0 1 8 0v4` | Lockout (added) |
| `cloud-off` | 2 | `M3 3l18 18M8.5 8.6A5 5 0 0 0 6 18h11M19.4 16.2A4 4 0 0 0 17 9h-.6A6 6 0 0 0 10 5.3` | Offline banner (added) |
| `chat` | 2.2 | `M4 5h16v11H9l-5 4z` | Ask row (added) |
| `star` | filled, no stroke | `M12 2.5l2.9 6.2 6.6.7-5 4.5 1.4 6.6L12 17.2l-5.9 3.3 1.4-6.6-5-4.5 6.6-.7z` | Review stars, `fill` = `--c-orange` or `--c-fill` |
| `box` | 1.8 | `M3 7l9-4 9 4-9 4z` + `M3 7v10l9 4 9-4V7` + `M12 11v10` | Parts rows |

Sizes: tab 24, row icon in a 30–32px tile 16–18, in a 36px tile 20, in a 40px tile 22, big tile 28, hero
button 40, check-in 40, keypad delete 28, empty-state 44.

---

## 4. Components

Every component lives once in `next/ui/` and every screen uses it from there. Measurements are exact; "canvas" in a
cell means the value is the canvas's and has been mapped to the token named.

### 4.1 Large-title header

Sits at the top of every home's scroll container, inside the `--gutter`, with its own horizontal padding `--s-4`.

| Part | Spec |
|---|---|
| Layout | `display: flex; align-items: flex-end; justify-content: space-between` |
| Eyebrow (optional) | `--t-footnote-strong`, uppercase, `--c-text-3`, one line, ellipsis. Content is a date or a person-and-time fact: "Sunday, 6 December", "Sunday night · 6 December", "Imran · checked in 08:02" |
| Large title | `--t-large-title`, `--c-text`, `margin-top: --s-2` when an eyebrow is present, one line, never wraps (§8.3) |
| Avatar | 36px avatar (§4.16), `margin-bottom: --s-4`, `aria-label` "Your profile", opens the profile sheet. On every home except driver/conductor Me |
| Subtitle (optional) | Below the row: `--t-subhead`, `--c-text-3`, `margin: --s-4 --s-4 0`. Counts and a time only ("106 buses · 71 on the road now"). Never a sentence about the screen |
| Sentinel | A 1px-tall empty element right after the title row, observed by the compact header |

**Compact header.** Position fixed to the top of the screen box, `height: calc(44px + env(safe-area-inset-top, 0px))`,
`padding-top: env(safe-area-inset-top, 0px)`, background `--c-glass-bar` with `backdrop-filter: saturate(180%)
blur(20px)` on touch devices with blur, `--c-glass-bar-solid` elsewhere; `border-bottom: 0.5px solid var(--c-sep)`;
the screen title centred, `--t-headline`. Hidden (`opacity: 0; pointer-events: none`) while the sentinel is in view;
shown when it leaves. Transition: opacity `--d-fast` `--e-out`. Desk: not used.

### 4.2 Search field

As canvas-r3/buses.html (`label` block). Tokens: height 40px, padding `0 --s-12`, radius `--r-12`, background
`--c-fill-2`, gap `--s-8`; glass icon 16px `search` in `--c-text-4`; input `--t-body` colour `--c-text`,
placeholder `--c-text-4`; `margin-top: --s-14` below whatever is above it. A visually hidden label names it.

Added (canvas leaves out):
- **Clear button**: appears at the right when the field is not empty. 18px circle `--c-text-5` with a 10px white
  `close` (stroke 2.4) — white here is `--c-on-fill`; hit area 44x40. Tapping clears and keeps focus. Appears and
  disappears instantly.
- **Results.** Typing (debounced 120ms) hides the screen's own content below the field and shows results in its
  place, in groups, in this order: Buses, People, Parts, Job cards (Inbox adds "Ask" first, §7.3.2). Each group
  has a group header with its count ("BUSES · 3"), shows at most 5 rows, and ends with a "See all 23" row when
  there are more (opens a sheet with the full windowed list). A role sees only groups it holds the capability for.
  Matching: case-insensitive; spaces ignored in bus numbers ("rj14pb81" finds "RJ14 PB 8117"); matches the start
  of any word; a person matches on their English and their Devanagari name. Clearing the field restores the screen
  exactly, scroll position included.
- **No results**: one non-tappable row in a group: `No results for "clutch"` (`--t-body`, `--c-text-3`).
- **Focus**: on the desk and on mouse devices, `/` focuses the field from anywhere on the screen. On the sign-in
  "Who are you?" screen, any printable key typed on a physical keyboard goes into the field.
- **Esc** clears the field, then a second Esc blurs it.

### 4.3 Press feedback (shared by everything tappable)

Two kinds, never both on one element:

- **Overlay press** — rows, keypad keys, desk list rows. The element has a child overlay
  (`position: absolute; inset: 0; background: var(--c-fill); opacity: 0; pointer-events: none`, below the content
  in stacking order). On `pointerdown` the overlay goes to `opacity: 1` with **no** transition. On release or
  cancel it returns to 0 over `--d-release` `--e-out`. If the tap opens a sheet, the overlay stays at 1 until the
  sheet has finished entering, then fades. On a dark/tinted fill (selected desk row) the overlay is
  `--c-desk-hover`.
- **Scale press** — tiles, hero cards, buttons, chips, segment-less pills, the check-in button, Yard stat tiles.
  `:active` sets `transform: scale(0.97)`; transition `transform var(--d-press) var(--e-press)` both ways.
  Disabled (`aria-disabled="true"`) elements do not scale.
- Text links ("See all", "Not Vajid?") and tab bar items: `opacity: 0.5` on `:active` instantly, back to 1 over
  `--d-fast`.

### 4.4 Group header, section heading, footnote

| Element | Spec |
|---|---|
| Group header | `--t-footnote`, uppercase, `--c-text-3`; margin `--s-24 --s-16 --s-8` on homes, `--s-22 --s-16 --s-8` in sheets (canvas). One line, ellipsis |
| Section heading | `--t-title-2`, margin `--s-28 --s-4 --s-8`. Optional trailing link (`--t-body`, `--c-tint`), `display: flex; justify-content: space-between; align-items: baseline` |
| Footnote | `--t-footnote`, `--c-text-3`, margin `--s-8 --s-16 0` (`--s-10` top under a hero, canvas). One line in English; may wrap to two in Hindi. Only facts: "Updated 4 minutes ago", a source |

### 4.5 Inset grouped list and row

**Group**: `background: var(--c-surface); border-radius: var(--r-22); overflow: hidden`. Groups sit inside the
`--gutter`. A group never has a shadow.

**Row** (canvas owner-today `waiting`, buses, people). Anatomy, left to right:

```
[ padding-left 16 ][ leading 30–40 ][ gap 12 ][ inner: text block | trailing | chevron ][ padding-right 16 ]
                                              ^ the separator is the inner block's bottom border
```

| Part | Spec |
|---|---|
| Row | `display: flex; align-items: center; gap: --s-12; padding: 0 --s-16; position: relative` (for the overlay); `min-height: 48px`; a link or button with no default styling; colour `--c-text` |
| Inner | `flex: 1; min-width: 0; display: flex; align-items: center; gap: --s-8; padding: --s-12 0`; `border-bottom: 0.5px solid var(--c-sep)` except on the last row. Rows with a 36px or 40px leading item use `padding: var(--s-11) 0` (canvas uses 11px there; `--s-11: 11px` is added to §2.3 for exactly this) |
| Leading: icon tile | 30px `--r-8` (icon 16, stroke 2.2) · 32px `--r-8` (icon 18, stroke 2) · 36px `--r-10` (icon 20, stroke 2) · 40px `--r-12` (icon 22, stroke 2.2). Background is a colour token, icon `--c-on-fill`. Bus tiles use a soft background and text colour instead (§7.4.1) |
| Leading: avatar | 34px (crew lists) or 40px (People). §4.16 |
| Leading: dot | 10px `--r-full`, colour token, `margin-top: 19px` and `align-self: flex-start` (Inbox, canvas) |
| Leading: rank | width 22px, `--t-subhead-strong`, `--c-text-3` (Money, canvas) |
| Text block | `flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1–3px` (canvas per screen). Title `--t-body` or `--t-headline`; subtitle `--t-subhead` `--c-text-3`; third line `--t-footnote` `--c-text-3` |
| Trailing value | `--t-subhead`, `--c-text-3`, `white-space: nowrap`, tabular numbers. Money values: `--t-headline`, `--c-text` |
| Chevron | 8x14 `chevron`, `--c-chevron`. Present if and only if the row opens something |
| Overlay | §4.3 |

Text overflow per row type is set in §8.3 (which lines wrap, which ellipsise).

**Variants**
- *Value row* (bus papers, part counts): no leading, `min-height: 48px`, title left, value right, no chevron.
  Value colour carries meaning: `--c-text-3` normal, `--c-orange-text` weight 600 "due soon" (≤ 30 days),
  `--c-red-text` weight 600 overdue or ≤ 7 days.
- *Form row* (§4.18): `min-height: 52px`.
- *Switch row*: as canvas-r3/fuel-and-tyres.html. Switch 51x31, radius 16, padding 2, track `--c-green` on,
  `--c-fill` off; knob 27px `--c-surface` `--sh-knob`. The knob moves by `transform: translateX(20px)`, transition
  `--d-base` `--e-out`; the track colour changes instantly (colour is not animated).
- *See all row*: last row of a capped group; title "See all 48" in `--c-tint`, `--t-body`, no chevron.
- *Destructive row*: centred title `--t-body` `--c-red`, no leading, no chevron (Sign out).

### 4.6 Badge

`display: inline-block; --t-footnote-strong` (13px kind) or `--t-caption` (12px kind); padding `3px 9px` (13px) or
`2px 8px` (12px); radius `--r-10`; one line, no wrap. Colour pairs (background / text), and nothing else:

| Kind | Background | Text | Used for |
|---|---|---|---|
| green | `--c-green-soft` | `--c-green-text` | Started, On the road, Checked out, Handed over |
| orange | `--c-orange-soft` | `--c-orange-text` | Waiting for a part, Insurance in 3 d, Service due |
| red | `--c-red-soft` | `--c-red-text` | Not started, High priority, Held |
| neutral | `--c-fill-3` | `--c-text-3` (on white) or `--c-text-2` (review tags) | Not checked, bus and crew tags |
| blue | `--c-tint-tile` | `--c-tint-text` | Waiting for sign-off |

### 4.7 Segmented control

As canvas-r3/money.html (`tablist`). Track: `display: grid; grid-template-columns: repeat(N, minmax(0, 1fr))`,
background `--c-fill-2`, radius `--r-10`, padding `--s-2`, `margin-top: --s-14` under a title. Segment: height 32px,
radius `--r-8`, `--t-control`, `--c-text`, no background of its own. Selected look is a separate **thumb** element:
absolutely positioned in the track at segment 0, width `calc((100% - 4px) / N)`, height 32px, `--c-surface`,
`--sh-thumb`, `--r-8`, moved to segment *i* by `transform: translateX(i * 100%)`.

- Tap: selection and content change immediately; the thumb slides `--d-base` `--e-out`. Content below swaps with
  no animation.
- Keyboard (`role="tablist"`, segments `role="tab"`, `aria-selected`): Left/Right move and select; the thumb moves
  **without** transition when the change came from a key (repeated action).
- Pressed (unselected segment): label `opacity: 0.6` instantly.
- Hit area: the track is 36px tall; each segment extends its hit area 4px above and below with a transparent
  `::before`, making 44px.
- Labels never wrap and never ellipsise; every label in this spec has been chosen to fit at 360px in both
  languages at 14px (§8.3). If a Hindi label is added that does not fit, the builder reports it rather than
  shrinking the type.

### 4.8 Filter chips

As canvas-r3/inbox.html (`tablist` of buttons). Height 34px, padding `0 --s-14`, radius `--r-17`,
`--t-subhead-strong`; off: `--c-fill` / `--c-text`; on: `--c-ink` / `--c-on-fill`. Optional count after a space:
`opacity: 0.6; font-weight: 500`. Row: `display: flex; flex-wrap: wrap; gap: --s-8; margin-top: --s-16` (Inbox) or
`--s-12` under a search field. Selecting is instant (no animation). Scale press. Exactly one chip is on.
Keyboard: Left/Right move focus, Space/Enter select. A chip whose count is 0 is still shown and selectable (its
list shows that group's empty state).

### 4.9 Hero card

The one big card a home opens with. Background `--c-surface`.

| Variant | Radius | Padding | Shadow | Source |
|---|---|---|---|---|
| Figure hero (Today running cost, Money total, Yard in workshop) | `--r-22` | `--s-18 --s-18 --s-16` | none | canvas owner-today |
| Action hero (mechanic job in hand, driver check-in) | `--r-26` | `--s-20` (mechanic), `--s-22` (driver) | `--sh-hero` (mechanic only) | canvas mechanic-my-work, driver-me |

Figure hero parts: label `--t-subhead-strong` in the category colour (`--c-orange` for cost); chevron top-right if
tappable; figure `--t-hero` with unit at `--t-title-2` size, weight 600, `--c-text-3`; comparison line
`--t-subhead` `--c-text-2` `margin-top: --s-8`; chart at right (§7.3.1); footnote `--t-footnote` `--c-text-3`
`margin-top: --s-12`. Tappable figure heroes scale-press.

### 4.10 Stat tile

**Tappable tile** (Today): as canvas-r3/owner-today.html `tiles`. Grid `repeat(2, minmax(0, 1fr))`, gap `--s-12`,
`margin-top: --s-12`. Tile: radius `--r-22`, padding `--s-14 --s-16 --s-16`, column, gap `--s-6`; icon disc 30px
`--r-full` in the tile's colour with a 16px icon stroke 2.2 `--c-on-fill`; label `--t-footnote-strong`
`--c-text-3` `margin-top: --s-4`; value `--t-figure` with unit `--t-subhead-strong` `--c-text-3`. Scale press.
Value never wraps; if a value plus unit would overflow the tile the unit drops to a new line (it is a separate
inline-block).

**Plain stat** (bus sheet, fuel sheet): radius `--r-22`, padding `--s-14 --s-16`; label `--t-footnote-strong`
`--c-text-3`; value `--t-stat` `margin-top: --s-4` coloured by meaning (`--c-text`, `--c-orange-text`,
`--c-green-text`, `--c-red-text`); sub `--t-footnote` `--c-text-3`. Not tappable, no press.

**Toggle stat** (Yard, canvas yard `stats`): grid of 3, gap `--s-10`; button radius `--r-18`, padding
`--s-12 --s-12 --s-10`, column gap `--s-2`, left aligned; count `--t-figure`; label `--t-footnote-strong` at
`opacity: 0.85`. Off: `--c-surface` / `--c-text`. On: background the state colour (`--c-red`, `--c-green`,
`--c-orange`) / `--c-on-fill`. `aria-pressed`. Tapping the on tile turns it off. Colour change is instant; scale
press.

### 4.11 Buttons

| Kind | Height | Radius | Background / text | Type | Where |
|---|---|---|---|---|---|
| Primary | 52px | `--r-14` | `--c-tint` / `--c-on-fill` | `--t-headline` | Sheet footers, sheet forms, bus sheet |
| Primary, page | 54px | `--r-14` | `--c-tint` / `--c-on-fill` | `--t-headline` | Welcome "Get started", fuel "Save the fill" |
| Secondary | 52px | `--r-14` | `--c-fill` / `--c-tint` | `--t-headline` | Beside a primary; "Log a service" |
| Big | 64px | `--r-18` | per use (below) | `--t-title-3` (17px `--t-headline` when two side by side) | Mechanic hero, Yard New job card |
| Pill | 34px, padding `0 --s-14` | `--r-17` | per use | `--t-subhead-strong` | "Hand over" on a request row |
| Round icon | 36px | `--r-full` | `--c-tint` / icon `--c-on-fill` 18px stroke 2.6 | — | "Add a person" |
| Round glass | 40px | `--r-full` | `--c-glass-button` (blur 20px on touch) or `--c-glass-button-solid` / icon `--c-text` | — | Close on the bus sheet's position panel |
| Text | auto, min 44 hit | — | none / `--c-tint` | `--t-body` | "See all", "Not Vajid?", sheet header actions |
| Destructive text | auto | — | none / `--c-red` | `--t-body` | "Sign out" |

Big button colours: start/do = `--c-tint`; finish = `--c-green`; secondary = `--c-fill` with `--c-tint` text;
after-tap confirmation states use the soft/text pairs of §4.6 (e.g. "Asked the store" = `--c-orange-soft` /
`--c-orange-text`).

All buttons: full width unless stated; `border: 0`; `font: inherit` then the type token; scale press (§4.3);
focus ring (§2.8).

- **Disabled**: `aria-disabled="true"`, never the `disabled` attribute (a disabled control must still be tappable
  so it can say why). Primary → `--c-fill-disabled` / `--c-on-fill`; secondary and pill → text `--c-text-5`. A
  disabled button always has a hint line directly under it (`--t-footnote`, `--c-text-3`, centred,
  `margin-top: --s-8`) saying what is missing. Tapping it re-announces the hint (`aria-live="polite"`) and does
  nothing else; no shake, no colour change.
- **Working**: on tap the action starts at once. If it has not finished after **400ms**, the label changes to the
  working word given in the screen spec ("Saving", "Sending", "Checking"), `aria-busy="true"`, further taps are
  ignored. No spinner. Local writes (the database and outbox) normally finish well inside 400ms, so the working
  word is rarely seen; it exists for the server calls (sign-in, AI, photo upload).
- **Done**: screen specs say what follows success: usually the sheet closes and a toast confirms.

### 4.12 Floating glass tab bar

As canvas-r3/tab-bar.html, with these rules the canvas leaves out:

- **At most four tabs.** Roles with one home have no tab bar at all (§7).
- Zone: `position: fixed; left: 0; right: 0; bottom: 0; height: var(--tabbar-zone)`; padding
  `0 --s-16 calc(22px + env(safe-area-inset-bottom, 0px))`; `display: flex; align-items: flex-end;
  justify-content: center`; `pointer-events: none` on the zone, `auto` on the bar.
- Bar: `width: min(100%, calc(N * 96px + 12px))` where N is the number of tabs; height 64px; radius `--r-32`;
  background `--c-glass` with `backdrop-filter: saturate(180%) blur(24px)` (touch devices with blur) else
  `--c-glass-solid`; `border: 0.5px solid var(--c-glass-border)`; `--sh-tabbar`; padding `0 --s-6`;
  `display: flex; align-items: center; justify-content: space-around`.
- Tab: `flex: 1`, height 54px, radius `--r-27`, column, centred, gap `--s-2`; icon 24px; label `--t-tab`, one line,
  no ellipsis. Off: transparent / `--c-text-2`. On: `--c-tint-soft` / `--c-tint`, `aria-current="page"`.
- **Count badge** (Inbox tab only, when > 0): 18px tall, `min-width: 18px`, padding `0 5px`, radius `--r-10` (clamps to a pill), `--c-red` / `--c-on-fill`, `--t-caption`; placed at the icon's top-right with
  `transform: translate(10px, -6px)`. Over 99 shows "99+".
- Switching tabs: instant. No animation of the pill or the content. Each tab keeps its own scroll position.
- Tapping the active tab scrolls its screen to the top (`behavior: smooth`; `auto` under reduced motion) and clears
  its search field.
- Under a sheet, the tab bar is under the scrim and not reachable.
- Desk layout: no tab bar (the sidebar replaces it, §9).

### 4.13 Sheet

Structure as canvas-r3/job-card.html (`role="dialog"` block). Everything that block leaves out is here.

**Box.** `position: fixed; left: 0; right: 0; top: var(--sheet-top); bottom: 0`; on windows wider than
`--phone-max` the sheet is `width: var(--phone-max)` centred. Background `--c-bg`; radius `--r-38 --r-38 0 0`;
`overflow: hidden`; column flex; `z-index: --z-sheet` (a second stacked sheet `--z-sheet-2`).
`role="dialog" aria-modal="true" aria-labelledby` the title.

| Part | Spec |
|---|---|
| Grabber | 36x5px, `--r-3`, `--c-grabber`, `margin: --s-8 auto 0`. Decorative (`aria-hidden`) |
| Header | `display: grid; grid-template-columns: 80px minmax(0, 1fr) 80px; align-items: center; height: 48px; padding: 0 --s-12` |
| Header left | Text button: "Close" (viewing sheets) or "Cancel" (sheets that create or edit) |
| Header title | `--t-headline`, centred, one line, ellipsis. The kind of thing ("Job card", "New job card"), not its name |
| Header right | Optional text button ("Edit"); `font-weight: 600` when it saves |
| Body | `flex: 1; overflow-y: auto; overscroll-behavior: contain; padding: --s-4 --s-16 --s-24` |
| Title block (in body) | Badges row (gap `--s-8`), then title `--t-title-1` `margin-top: --s-10`, then sub-line `--t-body` `--c-text-2` `margin-top: --s-2` |
| Footer (optional) | `padding: --s-12 --s-16 max(30px, calc(env(safe-area-inset-bottom, 0px) + 16px))`; background `--c-glass-bar` with `blur(20px)` on touch devices with blur, else `--c-glass-bar-solid`; `border-top: 0.5px solid var(--c-sep)`. Holds one primary button (or two side by side, gap `--s-12`) and an optional hint line |

**Detents.**
- *Large*: top edge at `--sheet-top`. Translate 0.
- *Medium*: the visible part is half the viewport. Medium offset (px) = sheet box height − (viewport height × 0.5,
  rounded to a whole pixel), applied as `translateY`. Computed at open and on resize.
- Each sheet in §7 states its starting detent. A medium sheet goes to large when: dragged up (below), a text field
  in it gains focus, or its content is taller than the medium view and the person scrolls it (the first upward
  scroll gesture moves the sheet to large instead of scrolling).

**The page behind.** Only for a sheet opening at the large detent, on the phone layout: at the moment the sheet
starts opening, the screen box gets `border-radius: --r-22 --r-22 0 0; overflow: hidden`, the root background
becomes `--c-under`, and the screen box animates to `transform: translateY(20px) scale(0.95)` with
`transform-origin: 50% 0` (canvas: page card 20px from the top, 10px in from each side at 390px). The scrim
(`position: fixed; inset: 0; background: var(--c-scrim)`) fades 0 → 1. On close everything reverses and the radius
and root colour are removed after the transition ends. Medium sheets dim with the scrim but do not scale the page.
A second sheet stacked on a large sheet scales the first sheet the same way. **Maximum two sheets.** A row inside a
second sheet that would open a third replaces the second sheet's content (crossfade, §6).

**Scroll position.** The screen's scroll container is never re-rendered or scrolled by opening or closing a sheet.
While a sheet is open the container is `overflow: hidden`. Closing returns the person to exactly where they were.

**Opening, and where it comes from** — §6 row "Sheet open". Recorded at open: the bounding box of the element that
was tapped (the origin). Opened by keyboard, by a button in a hero, or by a deep link: no origin.

**Closing.** Any of: header Close/Cancel; Esc; the browser Back button (every sheet pushes one history entry; Back
pops the top sheet only); tapping the scrim; dragging down. If the sheet holds input the person typed and has not
saved, every close path except Save first shows the discard dialog (§4.14) and, if they keep editing, the sheet
snaps back.

**Drag.** Pointer events on the grabber and the header always drag. On the body, a downward drag drags the sheet
only when the body's `scrollTop` is 0 at pointerdown. While dragging: the sheet follows the finger 1:1 downward;
upward past the large detent it moves at 0.15x the finger, capped at 24px; the scrim opacity and the page-behind
transform follow progress. On release: close if the sheet has moved more than 25% of its visible height **or** the
downward speed over the last 100ms exceeds 0.4px/ms; from medium, move to large if dragged up more than a third of
the distance to large or the upward speed exceeds 0.4px/ms; otherwise snap back. Mouse dragging works the same on
the phone layout on a PC.

**Focus.** On open, focus moves to the body's title (`tabindex="-1"`), Tab is trapped inside the sheet, and the
screen behind gets the `inert` attribute (Chrome 102+, so inside the floor). On close focus returns to the origin element if it still exists, else to the screen's
title.

**Desk.** At 1280px and wider there are no sheets: the same content renders in the detail pane (§9). Create sheets
("New job card", "Issue a part") also render in the detail pane, with Cancel and Save in a pane header.

### 4.14 Dialog

Used only for: discard unsaved input, sign out, irreversible decisions (delete a job card, hold a bus). Never for
information.

`position: fixed`, centred; width 270px; radius `--r-14`; background `--c-surface` (no blur anywhere, it is small
and rare). Title `--t-headline` centred, padding `--s-20 --s-16 --s-4`; message `--t-footnote` `--c-text`
centred, padding `0 --s-16 --s-20`. Buttons: 44px tall each, separated and topped by `0.5px solid var(--c-sep)`;
two buttons sit side by side if both labels fit on one line at 17px in 135px, otherwise stacked. Cancel-type
`--t-body` `--c-tint`; the default action `--t-headline` `--c-tint`; destructive `--t-body` `--c-red`. Scrim as
§4.13. Focus starts on the safe button (the one that does not destroy). Esc = the safe button. `role="alertdialog"`.

Copy (all dialogs in the app):

| Use | Title | Message | Buttons (safe first) |
|---|---|---|---|
| Discard input | Discard this? | What you typed will be lost. | Keep editing · **Discard** (red) |
| Sign out | Sign out? | One line from §7.2 sign-out rules | Cancel · **Sign out** (red) |
| Hold a bus | Hold {bus}? | The crew will be told it cannot leave. | Cancel · **Hold** (red) |
| Delete a job card | Delete this job card? | This cannot be undone. | Cancel · **Delete** (red) |

### 4.15 Passcode dots and keypad

Added (no canvas artboard). Centred column, width 282px.

| Part | Spec |
|---|---|
| Dots row | 4 dots, 14px, `--r-full`, gap `--s-24`; empty: `border: 1.5px solid var(--c-text)`, transparent; filled: `--c-text` fill, no border. `role="img"`, `aria-label` "{n} of 4 digits entered" updated per digit |
| Status line | Under the dots, `margin-top: --s-12`, height reserved 20px (it never shifts the keypad), `--t-subhead`, centred. Colours per state (§7.1.4) |
| Keypad | `display: grid; grid-template-columns: repeat(3, 78px); column-gap: --s-24; row-gap: --s-16; margin-top: --s-32` (282 x 360px). Below 700px viewport height: keys 72px, row-gap `--s-12` |
| Key | 78px circle, `--c-surface`, digit `--t-key` `--c-text`, `aria-label` the digit; overlay press (§4.3) with `--c-fill`. No letters under the digits |
| Bottom row | Empty cell · 0 · delete key |
| Delete key | No circle background; `delete-key` icon 28px `--c-text`; `aria-label` "Delete the last digit"; hidden (`opacity: 0; pointer-events: none`) when no digit is entered, shown when one is, fade `--d-fast` |
| Physical keys | Digits 0–9 (top row and numpad) enter a digit; Backspace deletes; Esc clears all. Keyboard entry fills dots instantly and does **not** light the on-screen key |
| Fourth digit | Submits at once. The keypad ignores input until the answer is back |

### 4.16 Avatar

| Size | Initials type | Where |
|---|---|---|
| 24px | 11px / 600 | Desk sidebar footer |
| 34px | 15px / 600 | Crew rows in sheets |
| 36px | 15px / 600 | Large-title header |
| 40px | 17px / 600 | People list |
| 64px | 26px / 600 | Who-are-you grid, profile sheet, Not-you picker |
| 72px | 28px / 600 | Passcode view |
| 84px | `--t-avatar-xl` | Driver/conductor Me |

`border-radius: var(--r-full)`; text `--c-on-fill`; centred; `aria-hidden` with the name always present as text
or label nearby. Never a photo (initials draw instantly and look the same on every device).

**Initials.** Trim the name and split on spaces. Latin script: first character of the first word, plus first
character of the last word if there are two or more words, both upper-cased ("Rajendra Prasad Shekhawat" → "RS",
"Suresh" → "S"). Devanagari: one initial only — the first character of the first word, plus the nukta (U+093C)
if it follows, plus one dependent vowel sign (U+093E–U+094C) if it follows next, plus a candrabindu or anusvara
(U+0901–U+0902) if that follows. A virama (U+094D) ends the initial and is not included, so a conjunct shows its
first consonant only ("राम" → "रा", "क्षितिज" → "क", "श्री" → "श"). If a person has both an English and a Hindi name, the English name drives
the initials and the colour in both languages, so a face does not change colour when the language changes.

**Colour.** djb2 over the UTF-16 code units of the English name, lower-cased and trimmed: start at 5381; for each
unit, hash = (hash × 33 + unit) kept to 32-bit unsigned; index = hash mod 8 into the palette in §2.1. Same input,
same colour, on every device and in every builder's code. One shared function; no screen computes it.

**Contrast note.** White initials on `--c-green`, `--c-orange` and `--c-teal` are below 4.5:1. Accepted, as on the
canvas the owner approved, because the initials are decorative and the name is always written beside or under the
avatar. Do not "fix" this by darkening the palette.

### 4.17 Photo slot

As canvas-r3/job-card.html photos block. Thumbnail 56px, `--r-12`, background `--c-photo` while decoding, image
`object-fit: cover`. Empty slot: 56px, `--r-12`, `border: 1.5px dashed var(--c-text-5)`, `--c-fill-3`, `camera`
icon 22px `--c-tint`; tap opens the device camera (`<input type="file" accept="image/*" capture="environment">`).
Row: label width 64px `--t-subhead` `--c-text-2`, gap `--s-10`. Done mark: `check` 20px `--c-green`
(`role="img"`, label "Done"). Uploading: the thumbnail shows at `opacity: 0.5` until the upload is confirmed, then
1 (no animation). Failed upload: a 20px `warning` in `--c-red` over the thumbnail's corner and the hint line "The
photo could not be sent. Try again when there is a signal." Tapping a thumbnail opens it full screen (black
background, image contained, Close top-left, crossfade `--d-base`).

### 4.18 Form fields

Forms live in groups, one field per row, as canvas-r3/fuel-and-tyres.html.

| Field | Spec |
|---|---|
| Text/number row | `<label>` row, `min-height: 52px`; label `--t-body` left `flex: 1`; input right, `width: 140px`, `text-align: right`, `--t-body`, no border, transparent; placeholder `--c-chevron`. Numbers: `inputmode="decimal"` (money, litres) or `"numeric"` (odometer, quantity) |
| Long text | A group containing a `<textarea>`, padding `--s-12 --s-16`, `min-height: 96px`, `--t-body`, no border, `resize: none`; placeholder `--c-text-4` |
| Picker row | A row (§4.5) with label left, chosen value `--t-body` `--c-text-3` right, chevron; opens a picker sheet (medium) with a search field and a list; choosing closes it and fills the row. Nothing chosen: value shows "Choose" in `--c-tint` |
| Switch row | §4.5 |
| Segmented row | A segmented control placed in the body with a group header above it (e.g. "HOW URGENT?") |
| Error | The row's value turns `--c-red-text`; a footnote under the group in `--c-red-text` says what is wrong. Shown only after a save attempt, never while typing |

### 4.19 States

These are the shared building blocks. Each screen in §7 gives its own copy for them.

- **Loading (static placeholders).** Shown only if data is not ready 150ms after the screen is asked for. A
  placeholder group has three 64px rows: a 30px `--r-8` square in `--c-fill` and two bars 12px tall, `--r-6`,
  `--c-fill`, widths 55% and 35%, 8px apart. Hero placeholder: same box as the hero, a bar 40% x 12px and a block
  50% x 40px. Tile placeholder: the tile with a 30px disc and a bar 50% x 12px. **Nothing moves.** The container has
  `aria-busy="true"` and a visually hidden "Loading". Placeholders are replaced in place with no transition.
- **Empty (in a group).** One non-tappable row: 30px `--r-8` tile in `--c-green` with `check` icon, title
  `--t-body`, no chevron. For a list that is empty because of a filter, the title is `--c-text-3` and there is no
  tile.
- **Empty (whole screen).** Centred under the header, `padding: --s-56 --s-32 0`: 44px icon `--c-text-4`; title
  `--t-title-2` `margin-top: --s-12`; one line `--t-subhead` `--c-text-3` `margin-top: --s-4`; optional secondary
  button `margin-top: --s-20`, `width: auto`, padding `0 --s-20`.
- **Error.** When there is nothing cached to show: a group with one tappable row: 30px `--r-8` `--c-red` tile with
  `warning`; title "Could not load {thing}"; subtitle "Tap to try again" (while retrying: "Trying again").
  When cached data exists, the cached data stays and the footnote reads "Could not refresh · last updated
  {time}" in `--c-red-text`.
- **Offline.** A pill under the large title (or under a sheet's title block): `display: inline-flex; height: 32px;
  padding: 0 --s-12; gap: --s-6`; radius `--r-17` (clamps to a pill); `--c-surface`; `cloud-off` 16px
  `--c-text-3`; text `--t-footnote` `--c-text-3`: "Offline · saved at 14:02". `margin-top: --s-10`. Fades in and
  out `--d-base`. Writes made offline save to the device and the toast says so (§4.20).
- **No permission.** A control the role cannot use is not drawn at all — no greyed-out button, no lock icon on a
  row. If a route or deep link opens something the role cannot see, the whole body is the whole-screen empty state
  with `lock`: "You cannot open this" / "Ask the owner if you need it." / button "Go back".
- **Too much data.** Every capped group states its cap in §7 and ends with a See all row. Full lists are windowed
  (§1.7).
- **One item.** No special layout: one row, no separator. Every count string has a singular form.
- **Time.** Every figure carries when it was last true. Format: under 1 minute "just now"; under 60 minutes "{n}
  min ago"; under 24 hours "{n} h ago"; the day before "yesterday at 18:40"; older "6 Dec at 18:40"; over a year
  "6 Dec 2025". 24-hour clock everywhere. The time is the last successful pull of the stores behind that figure,
  read from the sync layer, never the render time.
- **Durations** (standing, waiting): under 1 hour "{n} min"; under 48 hours "{n} h"; otherwise "{n} d". Four days or
  more is `--c-red-text`.

### 4.20 Toast

Fixed, centred horizontally, `bottom: calc(var(--tabbar-zone) + 8px)` on screens with a tab bar, else
`calc(24px + env(safe-area-inset-bottom, 0px))`. `max-width: min(calc(100% - 32px), 420px)`; min-height 44px;
padding `--s-12 --s-16`; radius `--r-22`; `--c-ink`; `--sh-toast`; `display: flex; align-items: center; gap:
--s-10`. Icon 20px: `check` in `--c-green`, `warning` in `--c-orange`, or `cloud-off` in `--c-on-fill`. Text
`--t-subhead-strong` `--c-on-fill`, up to two lines. Optional action ("Undo") `--t-subhead-strong` in
`--c-tint-dark` (`#0A84FF`, added to §2.1: `--c-tint` on `--c-ink` is 3.6:1, the dark-mode tint is 4.6:1).
`role="status"`, `aria-live="polite"`. Stays 3000ms, 5000ms with an action; on mouse devices hovering or focusing it
pauses the timer. One toast at a time: a new one replaces the old instantly. Tap anywhere on it (not the action)
dismisses.

Standard toasts: "Saved" · "Saved on this phone. It will send when there is a signal." (offline write) · "Not
saved. Try again." (failed write) · "Sent" · screen-specific ones in §7.

**The note** is a toast with a few lines, for a change the server did not accept (§7.2, item 5): that is known only
after "Saved" was read, while the person is doing something else. Same ground and radius; `warning`, a title line, the
lines, a `chevron` because a tap opens the list, and an X. Stays 15s, not counting the time the page is hidden. It sits
8px above the top sheet's buttons, the tab bar, a toast or the keyboard, and above the field being typed in when it
would cover that. It never takes the cursor and never closes or redraws a sheet.

---

## 5. Copy rules

Every visible string goes through the word table (`next/words.js`, §8.4). These rules apply to all of it.

1. Sentence case. No exclamation marks. No "please", no "oops", no "successfully". No jargon a garage would not
   say: "bus" not "vehicle", "job card", "part", "passcode", "sign in" / "sign out".
2. Say what happened, then what to do, in that order, each as short as it can be: "Not saved. Try again."
3. Buttons are verbs or verb phrases naming the result: "Sign off", "Hand over", "Save the fill". Never "OK",
   "Submit" or "Yes".
4. Every count has a singular form ("1 bus", "2 buses"). Hindi uses one form for both unless the table gives two.
5. Money is `fmt.rupees` / lakh and crore as `v2/fmt.js` writes them ("₹19.92 lakh", "₹14,200"); never "Rs".
   Figures that cannot be known show "—" with the reason in the footnote, never ₹0 (`fmt` already throws on
   unknown input; screens catch it and draw the dash).
6. Times are 24-hour ("20:14"). Dates are "6 Dec" in rows, "Sunday, 6 December" in eyebrows.
7. Bus numbers are written as the record writes them, with spaces ("RJ14 PB 8117"). People by the name on record;
   the first name only where the canvas uses it (rows that say who is on a job).
8. A subtitle under a large title holds counts and a time. A footnote is one line of fact. No sentence on any
   screen explains the screen (UX principle 1). The only prose is the AI summary and AI answers.
9. Where a string below is quoted, the builder uses it character for character. Placeholders in braces.

---

## 6. Motion

Principles (Emil Kowalski's design-engineering rules, applied to this floor): motion only where it tells the
person something — where a thing came from, that a touch landed, that an answer was wrong. Fast: nothing over
300ms, every exit 250ms or less. Only `transform` and `opacity`. A frequently repeated action does not animate.
Sheets, the page behind and the scrim use CSS **transitions**, not keyframe animations, so a close tapped while a
sheet is still opening reverses from where it is (interruptible). `will-change: transform` is set on the moving
element only while it moves or is being dragged, and removed after (memory on the office PCs).

| # | What moves | Property | Duration | Easing | Why it animates at all |
|---|---|---|---|---|---|
| M1 | Tile, button, chip, hero, pill: press | `transform: scale(0.97)` and back | `--d-press` each way | `--e-press` | A slow machine that shows nothing on touch reads as broken |
| M2 | Row / key pressed overlay | `opacity` 0→1 instantly; 1→0 on release | 0 / `--d-release` | `--e-out` | Same; the slow release is the iOS cue that the tap registered |
| M3 | **Sheet open, with an origin** | `transform: translateY(Δ)` → `translateY(0)` (or the medium offset), where Δ = origin top − sheet top; if Δ < 48px, Δ = 48px. `opacity` 0→1 over the first 150ms | `--d-sheet` (opacity `--d-fast`) | `--e-sheet` (opacity `--e-out`) | The sheet grows out of the row that was tapped, so the person knows what they opened and where closing will return them (UX principle 6) |
| M4 | Sheet open, no origin | `transform: translateY(100%)` → 0; opacity stays 1 | `--d-sheet` | `--e-sheet` | Rises from the bottom edge, the only place it can honestly come from |
| M5 | Page behind a large sheet | `transform` → `translateY(20px) scale(0.95)` | `--d-sheet` in, `--d-exit` out | `--e-sheet` | Shows the screen is still there, underneath, unchanged |
| M6 | Scrim | `opacity` 0→1 / 1→0 | `--d-sheet` in, `--d-exit` out | `--e-out` | Separates the sheet from the page |
| M7 | Sheet close | If the origin is still on screen: `transform` → `translateY(Δ)` with `opacity` → 0 over the last 150ms. Otherwise `translateY(100%)` | `--d-exit` | `--e-sheet` | Goes back where it came from |
| M8 | Sheet drag release: snap back / change detent | `transform` | `--d-exit` | `--e-sheet` | Settles where the finger left it |
| M9 | Sheet drag release: close | `transform` → `translateY(100%)` | max(150ms, `--d-exit` × fraction of distance left) | `--e-sheet` | Continues the throw without a stall |
| M10 | Second-sheet content replaced | old content `opacity` 1→0, new 0→1 | 100ms then `--d-fast` | `--e-out` | Says "this is a different thing" without stacking a third sheet |
| M11 | **Unlock** | Passcode view `transform: scale(1)`→`scale(0.96)` and `opacity` 1→0; home `scale(0.96)`→`scale(1)` and `opacity` 0→1, together. Starts only after the home has painted once (two animation frames after it is inserted) | `--d-unlock` | `--e-out` | "The phone unlocked": the person sees they are in, and in their own home |
| M12 | **Wrong passcode shake** | Dots row `transform: translateX()` keyframes: 0% 0, 14% −10px, 28% 10px, 42% −8px, 57% 8px, 71% −4px, 85% 4px, 100% 0. Dots clear when it ends | `--d-shake` | `--e-out` (whole animation) | The universal "no" for a passcode; faster to read than any message |
| M13 | "Wrong passcode" line | appears instantly; after 2000ms `opacity` 1→0 | `--d-base` | `--e-out` | It must not stay and confuse the next try |
| M14 | **Avatar flight** (Who are you → passcode) | The passcode avatar is placed at its final spot and given `transform: translate(dx, dy) scale(64/72)` matching the tapped avatar, then transitioned to none (FLIP). The grid fades `opacity` 1→0 in `--d-fast`. Dots and keypad: `opacity` 0→1 and `translateY(8px)`→0, `--d-base`, starting 150ms in | `--d-sheet` | `--e-sheet` (grid and keypad `--e-out`) | "You picked this person"; the face the person tapped becomes the face they unlock |
| M15 | Avatar flight back (Cancel) | The reverse of M14 | `--d-exit` | `--e-sheet` | Returns to the grid where they were |
| M16 | Sign-in push (Welcome → Who are you; "Someone else") | Incoming `translateX(100%)`→0; outgoing `translateX(0)`→`translateX(-30%)` and `opacity` 1→0. Back reverses | `--d-sheet`, back `--d-exit` | `--e-sheet` | Forward and back are directions; done once per device, so it may move |
| M17 | Compact header | `opacity` | `--d-fast` | `--e-out` | Keeps the title readable once the large title has scrolled away |
| M18 | Segmented thumb (pointer only) | `transform: translateX()` | `--d-base` | `--e-out` | Shows which period is now chosen; never on keyboard changes |
| M19 | Switch knob | `transform: translateX(20px)` | `--d-base` | `--e-out` | The knob's position is the state |
| M20 | Toast | in: `translateY(16px)`→0 and `opacity` 0→1; out: `opacity` 1→0 | `--d-base` in, `--d-fast` out | `--e-out` | A confirmation that arrives must be noticed and must not linger as motion |
| M21 | Dialog | in: `opacity` 0→1 and `scale(1.04)`→1; out: `opacity` 1→0 | `--d-base` in, `--d-fast` out | `--e-out` | A rare, serious interruption; never from scale 0 |
| M22 | Inbox swipe (touch only) | Row content `translateX` follows the finger 1:1 (no transition while dragging). Release: settle to −88px (action shown) or 0 | `--d-exit` | `--e-sheet` | Direct manipulation; settling says whether it took |
| M23 | Inbox dismiss | Row `translateX(-100%)`; then the rows below are moved down by the row's height with `transform` and transitioned to 0 (FLIP) while the row is removed from the list | `--d-base` + `--d-base` | `--e-out`, then `--e-sheet` | The gap closes visibly so the person sees what moved up into the space |
| M24 | Hold to release (gate) | A fill element inside the button: `transform: scaleX(0)`→`scaleX(1)`, `transform-origin: left`. Released early: back to 0 | `--d-hold`; early release `--d-fast` | `linear` keyword; release `--e-out` | Shows how long to keep holding |
| M25 | Lockout replaces keypad | Keypad `opacity` 1→0, lockout block 0→1 | `--d-base` | `--e-out` | The keypad is gone on purpose, not broken |
| M26 | Mechanic hero changes state (Up next → Working on → Finished) | Hero content `opacity` 0→1 after the swap | `--d-base` | `--e-out` | The big card changing under the thumb must read as a change, not a glitch |
| M27 | Delete key, offline pill, clear button of keypad | `opacity` | `--d-fast` / `--d-base` | `--e-out` | Appearing controls do not pop |
| M28 | Photo full screen | `opacity` | `--d-base` | `--e-out` | — |

**Never animated** (repeated, or keyboard-driven, or both): switching tabs; selecting chips; filtering; search
results appearing; segment content; desk list selection with arrow keys; the desk detail pane changing; keypad dots
filling; numbers updating; placeholders being replaced by data; language switching; scrolling to a row; the
check-in label changing (the press is the feedback); anything on the desk layout except M1, M2, M20, M21, M24.

**Reduced motion** (`@media (prefers-reduced-motion: reduce)`): every row above that uses `transform` becomes an
`opacity` crossfade of `--d-base` at the element's resting position, with these specifics: sheets fade in place and
the page behind is not scaled (scrim only); unlock is a crossfade; the shake does not happen (the red line still
appears and the dots clear after 300ms); the avatar flight and the push are crossfades; scale press becomes
`opacity: 0.7` while pressed; swipe still follows the finger (that is not animation) but settles instantly; M24
keeps its fill (it is information, not decoration).

---

## 7. Screens

Every screen below: phone first (390px reference, checked at 360px), then what changes on the desk (§9 has the
desk frame). States not listed for a screen follow §4.19 with the copy given. Caps names are `v2/caps.js` PERMS.

### 7.1 Sign-in

All sign-in views: background `--c-bg`, no tab bar, no avatar button. Language toggle on A and A.2 only: a two-
segment segmented control ("English" / "हिन्दी", each label always in its own script), `position: absolute; top:
calc(env(safe-area-inset-top, 0px) + 16px); right: 16px`, width 168px. Choosing a language re-renders at once
(no animation) and is remembered on the device.

#### 7.1.1 A — Welcome (first time on this device)

Structure (phone): column, `padding: calc(72px + env(safe-area-inset-top, 0px)) --s-20 calc(32px +
env(safe-area-inset-bottom, 0px))`, full height.
1. App-icon block, as canvas-r3/sign-in.html first block: 88px icon `--r-22` `--c-tint` `--sh-icon` with the `bus`
   icon 48px stroke 1.6 `--c-on-fill`; gap `--s-14`; title "Garage Saathi" `--t-title-1` (the canvas's 30px)
   `margin-top: --s-6`; subtitle "Mahalaxmi Travels" `--t-body` `--c-text-3`. The block is vertically centred in
   the space above the button (`flex: 1` spacer above and below it, the lower one 1.5x the upper).
2. Primary, page button "Get started" at the bottom.

Interaction: "Get started" → A.2 (M16). Desk: the same column, `max-width: 400px` centred in the window.

States: loading — none (no data). Offline — Get started still goes to A.2, which handles it.

#### 7.1.2 A.2 — Who are you?

Structure (phone): scroll container with `--content-top`, gutter 16px.
1. Top-left text button "Back" (only when reached from A or B), `position: absolute; top: calc(env(safe-area-
   inset-top, 0px) + 16px); left: 16px`.
2. Large title "Who are you?".
3. Search field, placeholder "Search your name".
4. Sections in this order: Owner · Supervisors · Crew managers · Store · Mechanics · Drivers and conductors ·
   Office. Each: group header (§4.4, home margins); then a grid `grid-template-columns: repeat(4, minmax(0, 1fr));
   column-gap: --s-8; row-gap: --s-20`, no white group behind it. Cell: button, column, centred, gap `--s-6`:
   64px avatar; name `--t-footnote` `--c-text`, centred, max two lines then ellipsis (`-webkit-line-clamp: 2`).
   Names show the first and last word only if the full name would need more than two lines.
5. A section with no people is not drawn.

Content: people who hold a login on this server, from the sign-in roster the server gives (v2's roster call). Sorted
by name within a section.

Too much data: "Drivers and conductors" draws its first 24 cells, then a full-width text button "Show all {n}"
(`--t-body`, `--c-tint`, centred, 44px). Search always covers everyone. No other section is capped.

Interaction: tap a face → C for that person (M14). Search filters live (§4.2 matching); sections without matches
hide. Physical keyboard typing goes into search.

States:
| State | What shows |
|---|---|
| Loading roster (> 150ms) | Under the title: two sections of placeholder cells (64px `--c-fill` discs, a 12px bar under each), 8 cells each |
| No match | One line under the field, `--t-subhead` `--c-text-3`: `No one matches "ram"` |
| Offline, roster never fetched | Whole-screen empty, `cloud-off`: "No connection" / "Connect this phone to the internet once to see who can sign in." / button "Try again" |
| Offline, roster cached | Normal grid; offline pill under the title |
| Server error | Whole-screen empty, `warning`: "Could not reach the server" / "Try again in a minute." / button "Try again" |

#### 7.1.3 B — Welcome back (device used before)

Opens on the passcode view for the last person who signed in here. Structure, top to bottom, centred column:
`padding-top: calc(72px + env(safe-area-inset-top, 0px))`.
1. 72px avatar.
2. "Welcome back, {first name}" `--t-title-2`, `margin-top: --s-12`, centred, max two lines.
3. Dots, status line, keypad (§4.15), dots `margin-top: --s-24`.
4. "Not {first name}?" text button, `margin-top: --s-24`, centred.

"Not {name}?" opens the **Who is signing in?** sheet (medium): title in header "Who is signing in?"; body: the people
who have signed in on this device (most recent first, up to six, the current one excluded) as a 3-column grid of
64px faces with names (same cell as A.2), `row-gap: --s-20`; under it a group with one row "Someone else" (leading
32px `--c-grey` tile with `person`, chevron) → closes the sheet and pushes A.2 (M16). Tapping a face closes the
sheet and swaps the passcode view to that person (crossfade `--d-base`, dots cleared). If there is nobody else
recent, the sheet is skipped and "Not {name}?" goes straight to A.2.

#### 7.1.4 C — Passcode

Reached from A.2 (with "Cancel" at top-left, `position: absolute`, same place as Back; M15 on tap) or as B.
Layout as B, but the greeting line is the person's full name (`--t-title-2`) and, under it, their role
(`--t-subhead` `--c-text-3`, from the role words).

Behaviour: §4.15. The fourth digit submits. Then:

| Situation | Dots | Status line (`--t-subhead`) | Keypad | Other |
|---|---|---|---|---|
| Typing | Fill per digit | Empty | Live | — |
| Waiting for the server > 400ms | Stay filled | "Checking" `--c-text-3` | Ignores input | After 3s: "Waking the server. This can take half a minute." `--c-text-3` |
| Right | — | — | — | Unlock (M11) into the role's home |
| Wrong | Shake (M12) then clear | "Wrong passcode" `--c-red-text`, 2s then fades (M13) | Live again after the shake | `navigator.vibrate(200)` where it exists |
| Locked out by the server | Hidden | — | Replaced (M25) by: `lock` 44px `--c-text-4`; "Too many tries" `--t-title-2`; "Try again in {n} minutes" `--t-subhead` `--c-text-3` (60s or more, rounded up, "1 minute" singular); "Try again in {n} seconds" under 60s; updates each second; the keypad returns when it reaches zero | — |
| Published demo passcode on a live server | Clear, no shake | "This passcode has to be changed. Ask the owner." `--c-red-text`, stays until the next digit | Live | — |
| Passcode retired | Clear | "That passcode has been retired. Ask the owner for a new one." `--c-red-text` | Live | — |
| Login turned off | Clear | "This login has been turned off. Talk to the office." `--c-red-text` | Live | — |
| Offline, this device keeps this person's passcode | — | — | — | Signs in offline exactly as v2's cached sign-in does; unlock as normal |
| Offline, no kept passcode (owner, supervisor and crew manager never keep one: v2 `NO_DEVICE_PIN`) | Clear | "No connection, and this phone has no saved passcode for you." `--c-red-text`, stays | Live | — |
| Server unreachable (online) | Clear | "Could not reach the server. Try again." `--c-red-text` | Live | — |

There is no Sign in button and no "set a passcode" anywhere here.

Desk: the passcode column is centred in the window (`max-width: 400px`); physical digits work; the same table.

### 7.2 Profile sheet (every role but driver/conductor)

Opened by the header avatar. Starting detent: medium. Header: left "Close", title "Profile".

Body:
1. Centred block: 64px avatar; name `--t-title-2` `margin-top: --s-12`; role `--t-subhead` `--c-text-3`.
2. Group "ATTENDANCE": one row. Not checked in: title "Check in" in `--c-tint`, leading 32px `--c-green` tile with
   `power`. Checked in: title "Checked in at {08:02}", trailing pill button "Check out" (`--c-fill` / `--c-tint`).
   Tapping Check in runs the same check-in as the driver's (selfie and location, §7.8); while working "Checking in".
   Toast "Checked in at 08:02" / "Checked out at 18:10".
3. Group "LANGUAGE": one row, title "Language", trailing two-segment segmented control (English / हिन्दी), width
   168px.
4. Group (owner and supervisor rows, each shown only if the role holds the cap): "Who opened what" (`viewAdoption`)
   · "Import from Excel" (owner) · "Garage setup" (`garageSetup`) · "Staff logins" (`manageStaff`). Each a row with
   chevron opening its own sheet (second sheet). Leading 30px tiles: `--c-grey` with `people` / `box` / `wrench` /
   `person`.
5. Group "NOT SENT", only if something of this person's is waiting or was refused: "{n} waiting to send" (no
   chevron, `--c-text-3`); "{n} not accepted by the server" (chevron → sheet listing each with "Fix" and "Discard"
   pill buttons, as v2's refused-change rules). The list names each by its kind and what it is called ("Gate check:
   {bus}") with the reason under it, and a note says it the moment it happens (§4.20); a tap opens this list.
6. Group with one destructive row "Sign out".

Sign out → dialog "Sign out?" with message, chosen in this order: if work is waiting: "{n} entries are waiting to be
sent. They go when you next sign in with signal." · else if this role's records are removed at sign-out (v2
`REMOVE_ON_SIGN_OUT`): "Your records are taken off this phone. Your next sign-in downloads them again." · else
"Your next sign-in on this phone needs signal." (the kept passcode is removed at a chosen sign-out). Confirm →
returns to B for this person (crossfade `--d-base`).

Desk: renders in the detail pane, opened from the sidebar footer (§9.3).

### 7.3 Owner — three places plus Fleet

Tab bar: **Today** (`today`), **Inbox** (`inbox`, count badge), **Money** (`money`), **Fleet** (`bus`).

#### 7.3.1 Today

As canvas-r3/owner-today.html, with these changes and additions:

1. Header: eyebrow date ("Sunday, 6 December"), large title "Today", 36px avatar.
2. **Search field** (added, UX principle 5), placeholder "Search buses, people, parts". `margin-top: --s-14`.
3. Hero (`margin-top: --s-18`): label "Running cost · 30 days" (`--c-orange`); figure from `v2/cost.js` over the
   last 30 days; comparison line: "{n}% more than the 30 days before" / "{n}% less than the 30 days before" /
   "About the same as the 30 days before" (under 1% either way). Chart: SVG 112x56, eight weekly bars, each 10px
   wide, x = 14 × index, `rx="3"`, height scaled to the largest week = 50px (minimum 4px), bottom-aligned at
   y = 56; bars 0–5 `--c-orange-bar-1`, bar 6 `--c-orange-bar-2`, bar 7 (this week) `--c-orange`. SVG fills come
   from the tokens through `fill="currentColor"` on groups with a CSS colour, not hex attributes.
   `aria-label`: "Cost per week, last eight weeks, rising" / "falling" / "steady". Footnote "Updated {time}". Tap
   → Money tab, period Month.
4. Tiles (UX): **On the road** (`--c-green`, `truck`): "{71}" unit " of {106}" → Fleet › Buses, chip "On the
   road". **In the workshop** (`--c-tint`, `wrench`): "{28}" unit " buses" → Fleet › Buses, chip "Workshop".
   **Owed to suppliers** (`--c-indigo`, `receipt`): "₹20.6" unit " lakh" → Money, scrolled to "Owed". **Diesel
   this week** (`--c-orange`, `fuel`): "₹4.12" unit " lakh" (Monday to now) → Fleet › Fuel.
5. Section heading "Waiting for you" with "See all" (→ Inbox tab). Group: the top three Inbox items, rows as the
   canvas (30px `--r-8` tile: Safety `--c-red` `warning`, Waiting `--c-tint` `check`, Money `--c-orange`
   `alert-drop`, Papers `--c-purple` `receipt`; title; subtitle; trailing amount or time; chevron). Tap → Inbox
   item sheet (§7.3.2) from the row.
6. Section heading "This week, in a sentence". Card `--r-22`, padding `--s-16 --s-18`; paragraph `--t-body` with
   line-height 25px (Hindi 28px); footnote "Written by Claude from this week's records · {Monday 30 Nov}"
   `margin-top: --s-10`.

States:
| State | Copy / look |
|---|---|
| Loading | Hero, tile and group placeholders (§4.19). The summary card shows two placeholder bars |
| Hero cannot be computed (a store not read) | Figure "—"; comparison line hidden; footnote in `--c-red-text`: "Could not read {the fuel log}" (the first store that failed, from v2's error words) |
| Nothing waiting | Group row: "Nothing is waiting for you" (§4.19 empty-in-group). "See all" hidden |
| No summary yet | Card text `--c-text-3`: "No summary for this week yet." |
| Summary failed | Card text `--c-text-3`: "The summary could not be written this week." |
| Offline | Offline pill under the title; figures keep their own "Updated" times |
| One bus in the fleet | Tiles read "1" " of 1"; no other change |

Desk: §9. Today's content becomes the detail pane when "Today" is selected in the sidebar, in two columns (hero and
tiles left, Waiting and summary right), list pane hidden for Today.

#### 7.3.2 Inbox

Structure (phone):
1. Large title "Inbox", avatar. Subtitle "{6} waiting · updated {2 min ago}".
2. Search field. Placeholder "Search, or ask about the business" for roles with `insights`; "Search" otherwise.
3. Chips (`margin-top: --s-12`): All · Safety · Money · Papers · Waiting, each with its count. Which chip a row
   belongs to is the row's kind, exactly as v2's Attention categorises it; that rule moves into the shared inbox
   module (UX: rules move into shared modules, never copied with markup).
4. One group per kind present, in the order Safety, Waiting, Money, Papers, under group headers "SAFETY",
   "WAITING", "MONEY", "PAPERS". Rows as canvas-r3/inbox.html: 10px dot (Safety `--c-red`, Waiting `--c-tint`,
   Money `--c-orange`, Papers `--c-purple`); title `--t-headline`; why `--t-subhead` `--c-text-2` line-height
   1.35 (up to 3 lines, then ellipsis); meta `--t-footnote` `--c-text-3` ("Checked by Rakesh · 20:14", "6 h 40 m in
   the workshop · 3 parts"); trailing amount `--t-subhead-strong` and chevron. Order within a group: worst first,
   from the module.
5. No footnote (the canvas's sentence is dropped).

Cap: none per group; the whole list is windowed past 200 rows.

**Swipe to dismiss** (touch devices, rows the role may dismiss only): drag left reveals an 88px `--c-red` area
behind the row's right end with "Dismiss" `--t-subhead-strong` `--c-on-fill`, centred. Release past 88px: stays
open showing the button (tap it to dismiss; tap elsewhere or swipe back to close). Release past 50% of the row
width: dismisses at once (M23). Toast "Dismissed" with action "Undo" (5s); Undo puts the row back where it was
(M23 in reverse). On mouse devices there is no swipe; Dismiss is in the item sheet.

**Ask** (roles with `insights`): when the field has text, the results start with a group "ASK" holding one row:
30px `--c-indigo` tile with `chat`; title `Ask: "{the text}"` (two lines max); subtitle "Answer from your records".
Enter or tap → **Answer sheet** (medium): header "Answer"; body: the question `--t-headline`; a card (`--r-22`,
padding `--s-16 --s-18`) with the answer `--t-body`, line-height 25px; footnote "Written by Claude from your records
· {just now}". While waiting (after 400ms): the card holds "Thinking" in `--c-text-3`. Failure: "The answer did not
come back. Try again." in the card and a secondary button "Try again" under it. Offline: the Ask row's subtitle is
"Needs a connection" and the row is `aria-disabled` (tap re-announces the subtitle).

**Inbox item sheet.** Starting detent: medium. Header: left "Close", title the kind ("Safety", "Sign-off",
"Money", "Papers", "Waiting"). Body: badge row (kind badge in its colour pair; age badge neutral, "2 h"); title
`--t-title-1` = the row title; sub-line = the row's why; then a group of value rows with the facts the row is built
from (Bus, Who, When, Amount, as the row kind has them); then a group with link rows to the related records
("Open the job card", "Open the bus", "Open the part"), each opening a second sheet from the row. Footer: the
decision for that kind:

| Row kind (from the inbox module) | Footer buttons | Notes |
|---|---|---|
| Bus waits at the gate for go or hold (`gateDecide`) | "Allow out" (primary) · "Hold" (secondary, text `--c-red`) | Body adds a long-text group "REASON" (required), placeholder "For example: AC will be fixed at the Mathura stop". Without a reason both buttons are disabled with hint "Write a reason first". Hold confirms with the Hold dialog. Toasts "{bus} may go." / "{bus} is held." The person who ran the check sees no buttons, only the footnote "You ran this check, so somebody else decides." |
| Job card closed, needs a second signature (`verifyJob`) | "Sign off" (primary) · "Open the job card" (secondary) | The closer never sees this row (v2 rule). Toast "Signed off" |
| Unsafe report with no job card (`addJob`) | "Make a job card" (primary) · "Dismiss" (secondary) | Make a job card opens New job card (§7.5.4) with bus and fault filled in |
| Papers expiring or expired | "Open the bus" (primary) | Not dismissible |
| Shelf count short / parts off the book | "Open the part" (primary) · "Dismiss" (secondary) | — |
| Unpaid bill over 30 days | "Open the bills" (primary) | — |
| Challans | "Open challans" (primary) | Opens the Challans sheet (§7.3.3) |
| Outside work over 14 days, missing crew, breakdown pattern | "Open the job card" / "Open Tonight" (supervisor) / "Open the bus" (primary) · "Dismiss" | — |

States: Loading — placeholder group. Empty (All): whole-screen empty, `check-circle` in `--c-green`, "Nothing needs
you" / "Checked {just now}". Empty (a chip): group row `--c-text-3`: "Nothing under Money." Error: error row "Could
not load the inbox". Offline: pill; decisions made offline save and the toast says "Saved on this phone. It will
send when there is a signal." A row that cannot be ranked keeps v2's wording "Could not be ranked ({reason})" as its
meta line and sorts last.

#### 7.3.3 Money

Structure (phone):
1. Large title "Money", avatar. No subtitle.
2. Search field, placeholder "Search a bus, supplier or bill".
3. Segmented (4): "This month" · "Last month" · "3 months" · "Year". Period meanings are v2's money periods
   (`this month`, `last month`, `the last 3 months`, `this year`), computed by the shared money module.
4. Total card as canvas-r3/money.html: label "Running cost, {period}" (`{period}` = "December", "November", "the
   last 3 months", "this year"); figure `--t-hero`; line "{₹31.4} a km · {63,420} km run"; stacked bar 14px tall,
   radius `--r-7`, gap 2px, one segment per category with `flex` = its share (minimum 1.2 so a
   tiny part stays visible); then six category rows (`min-height: 40px`, separator `--c-sep-inner` between):
   10px dot, name `--t-body`, share `--t-subhead` `--c-text-3` width 44px right-aligned, amount `--t-headline`
   tabular width 92px right-aligned, and (added) a chevron. Categories, names from `v2/cost.js`, colours:
   Fuel & AdBlue `--c-orange` · Parts `--c-tint` · Labour `--c-green` · Outside work `--c-purple` · Trip cash
   `--c-indigo` · Misc `--c-grey`. Footnote "The six add up to the total · updated {time}".
   Tap a category row → **Category sheet** (large): header title the category name; body: total for the period
   `--t-title-1`, then a windowed group of entries (date, what, bus, amount; value-row style with a subtitle).
5. Section heading "Costliest buses" with trailing link "All {106}" (→ sheet with the full ranked list,
   windowed). Group: top 5, rows as the canvas (rank, bus `--t-headline`, why `--t-subhead`, amount, chevron); tap
   → bus sheet.
6. Section heading "Owed". Group: "Unpaid supplier bills" value row with total `--t-headline`; "Over 30 days"
   value row in `--c-red-text` when > 0; "Open the bills" row (chevron → Bills sheet, the store's bills list
   read-only for the owner). For roles without supplier names (v2 rule) the footnote reads "Supplier names are not
   shown for your login."
7. Group (added, PERMS walk): "Challans" row (`challans`, chevron → Challans sheet: per-bus fines with the
   "Check challans (uses 1 credit)" primary button in the footer; while working "Checking"; failure "The check did
   not run. No credit was spent."); "Trip cash" row (chevron → Trip cash sheet: open trips list and two footer
   buttons "Give allowance" / "Expenses back", with v2's trip-cash rules and words); "Make the report for this
   period" row (`--c-tint` title, no chevron; while working "Making the report").

States: Loading — hero and group placeholders. Empty period: hero figure "₹0" is **not** shown; whole card replaced
by "No spending recorded for {period}" (`--t-body` `--c-text-3`, centred, padding `--s-24`). A category that could
not be read: its amount "—", the hero figure "—" with footnote "One part could not be read, so the total is not
shown." in `--c-red-text`. Offline: pill.

Desk: list pane = categories and costliest buses as desk rows; detail = the chosen category's entries or the bus.

#### 7.3.4 Fleet

Large title "Fleet", avatar, search field (placeholder "Search buses, people, parts"), then a segmented control
"Buses" · "People" · "Fuel" · "Reviews" (`margin-top: --s-14`). The segment's content follows directly below and is
the corresponding section of §7.4, **without** that section's own large title (Fleet's is the title). The
segment remembers its last choice per device. The chosen segment can be opened directly by tiles on Today.

### 7.4 Fleet sections (shared by owner, supervisor, crew manager)

#### 7.4.1 Buses

As canvas-r3/buses.html below its title: subtitle line becomes the first line under the segmented control,
`--t-subhead` `--c-text-3`, `margin: --s-12 --s-4 0`: "{106} buses · {71} on the road now". Chips: "All" · "On the
road" · "Workshop" · "Papers due". Group: rows with a 36px `--r-10` bus tile (on the road: `--c-green-soft` /
`--c-green-text`; workshop or held: `--c-tint-tile` / `--c-tint-text`; parked: `--c-fill-3` / `--c-text-3`), number
`--t-headline`, where-line `--t-subhead` `--c-text-3` (one line, ellipsis), optional orange badge (12px kind) for
the most urgent flag ("Insurance in 3 d", "Service due", "Fitness in 9 d"), chevron. Sorted: held, workshop, papers
due soonest, then by number. Windowed past 200 (the fleet is 106 today). Tap → bus sheet.

States: empty (no buses): whole-screen empty, `bus`: "No buses yet" / for `addBus` holders a secondary button "Add a
bus". Filter empty: "No buses under {On the road}." Error: "Could not load the buses".

#### 7.4.2 Bus sheet

Large detent. As canvas-r3/one-bus.html, turned into a sheet:
- The **position panel** replaces the drawn map: height 230px, `--c-map-land`, a 26px pin (`--c-tint`,
  `--r-full`, `--sh-pin`) centred, and a chip at bottom-left (`--c-surface`, `--r-17`, 32px, padding `0 --s-12`,
  `--t-footnote`): "Near Kotputli · 12 min ago". Shown only for roles with `liveMap` and when a position is known;
  otherwise the panel is not drawn and the card starts below a normal sheet header. No map tiles in this round.
- The grabber sits over the panel (`position: absolute`, top 8px, centred). The canvas Back button becomes a round
  glass Close button (40px, `close` icon 20px) at left 16px, top 16px.
- Header card as canvas (`margin: -28px --s-16 0` over the panel, `--r-26`, `--sh-float`): state badge, number
  `--t-title-1`, route line `--t-subhead` `--c-text-2`, model line `--t-subhead` `--c-text-3`.
- Stats (plain stat tiles): Odometer · Service · Cost, {December} · Mileage, as canvas.
- Groups: "TONIGHT'S CREW" (34px avatars, name, seat; tap → person sheet), "PAPERS" (value rows with due colours),
  added: "HISTORY" (last 5 jobs: date, what, cost; "See all {n}" → sheet), added: "CHALLANS" (count and total, only
  with `challans`).
- Buttons as canvas: "New job card" (primary, `addJob`) and "Log a service" (secondary, `logService`), grid of two,
  gap `--s-12`, `margin-top: --s-20`. A role holding neither sees no button row.
- Owner only (`moveJobBus`, `writeBusOdometer`) rows "Correct the odometer" in a last group.

#### 7.4.3 People

As canvas-r3/people.html below its title: the round "Add a person" button (`manageDrivers`) moves to the right end
of the chip row (36px round icon button). Line under the segmented control: "{362} crew". Chips: "Needs you first"
· "Papers missing" · "Left". Rows: 40px avatar, name `--t-headline` (ellipsis), role and bus `--t-subhead`
`--c-text-3` (ellipsis), note `--t-footnote` (`--c-red-text` when score < 55 else `--c-text-3`), score pill (44px
min, 30px, `--r-17`; < 55 red pair, < 70 orange pair, else green pair; `--t-subhead-strong` weight 700). The canvas
footnote is replaced by "Score out of 100 · updated {time}". Windowed (362 rows).

**Person sheet** (large): centred 64px avatar, name `--t-title-1`, role and bus; groups "THIS MONTH" (attendance
days, incidents, score), "PAPERS" (value rows), "REVIEWS" (latest three review cards, §7.4.6 card), "NOTES"
(`crewNote`: rows + "Add a note"), and — owner and supervisor only (`manageCrewLogins`) — "LOGIN": "Passcode" row
("Set" or "Change", opens the owner's existing PIN flow as a second sheet; this spec does not redesign minting),
"Turn off this login" destructive row. Crew manager sees no LOGIN group.

#### 7.4.4 Fuel

As canvas-r3/fuel-and-tyres.html below its title, with: the "At the pump" title becomes the group header
"AT THE PUMP"; segmented "Diesel" · "AdBlue" · "Tyre" · "Battery"; the explanatory footnote under the switch becomes
one fact line: on "Mileage is worked out from the last full tank." · off "Counted into the next full tank."
Save button "Save the fill" (primary, page). Working "Saving". Success: toast "Saved", form clears, button returns.
Below the form (added): section heading "Recent fills" and a group of the last 10 fills (bus, litres, amount,
when; tap → fill sheet, editable with `editFuelFill`). Tyre and Battery segments swap the form rows for the piece
fields of `manageComponents` (Piece, Position, Odometer) as v2's rules define them.

Validation: Save is disabled until Bus, Litres and Amount are filled; hint "Choose the bus and type the litres and
amount."

#### 7.4.5 Bus picker (used by Fuel, New job card, Issue a part)

Medium sheet, header "Choose the bus", search field (placeholder "Bus number"), group of buses (36px tile, number,
where-line), windowed. Recently used buses first under "RECENT" (up to 5), then "ALL BUSES".

#### 7.4.6 Reviews

As canvas-r3/reviews.html below its title. The canvas subtitle sentence is dropped. "Who is this?" card stays as the
first card when there is a review naming someone not yet traced (`crewReviews`), with the two buttons ("{Rajendra
Prasad}" primary, "Someone else" secondary, 48px, `--r-14`, `--t-subhead-strong`); answered: green `check` and
"Pinned on {name}" / "Left untraced for the crew manager". Chips "All" · "Low ratings" · "Not traced". Review card:
stars 16px (`star`, `--c-orange` on, `--c-fill` off), when `--t-footnote` `--c-text-3`, text `--t-body` line-height
1.4 in typographic quotes, tag badges (neutral for bus and crew; red pair for ≤ 2 stars, green pair for ≥ 4,
neutral otherwise). Cards stack with gap `--s-10`. Cap 30 cards then "See all {n}".

### 7.5 Supervisor — the yard

Tab bar: **Yard** (`wrench`), **Tonight** (`moon`), **Inbox** (`inbox`, count badge), **Fleet** (`bus`). Inbox is
§7.3.2 scoped by caps. Fleet is §7.3.4 with three segments: "Buses" · "People" · "Fuel" (UX: no Reviews segment and
no Money tab for the supervisor).

#### 7.5.1 Yard

As canvas-r3/yard.html, with:
1. Header: large title "Yard", 36px avatar. The canvas's round "+" button is removed (replaced by item 3).
   Subtitle "{28} buses standing".
2. Toggle stats (§4.10): "Not started" (`--c-red`) · "Started" (`--c-green`) · "Need a part" (`--c-orange`). They
   filter the "In the yard" list; tapping the one that is on turns the filter off. `margin-top: --s-16`.
3. Primary button (52px) with an 18px `plus` icon before the label, gap `--s-8`: "New job card" (`addJob`),
   `margin-top: --s-14`. Opens New job card (§7.5.4), no origin (M4).
4. Search field, placeholder "Bus, fault or mechanic".
5. Segmented (UX): "In the yard" · "Away" · "Done today", `margin-top: --s-14`.
6. List group (`margin-top: --s-16`):
   - *In the yard*: rows as canvas (bus `--t-headline`; fault `--t-subhead` `--c-text-2` one line ellipsis; badge
     12px kind + who `--t-footnote` `--c-text-3`; trailing idle figure `--t-title-2`, `--c-red-text` at 4 days or
     more else `--c-text`, with "standing" `--t-caption` weight 400 `--c-text-3` under it; chevron). Oldest first.
     Badges: "Not started" red · "Started" green · "Waiting for a part" orange.
   - *Away*: outside work. Rows: bus `--t-headline`; "{unit} {serial} · {vendor}" `--t-subhead` `--c-text-3`;
     trailing "{9} d" `--t-title-2` (`--c-red-text` at 14 days or more) with "away" under it.
   - *Done today*: rows: bus; fault; "Done at {15:50} by {Suresh}" `--t-footnote`; badge "Waiting for sign-off"
     (blue) or "Signed off" (green); chevron.
7. Under the In the yard list: section heading "Mechanics"; group: 34px avatar, name, trailing "{3} open jobs",
   chevron → sheet "Open cards of {name}" listing those cards (rows as item 6).

Cap: lists windowed past 200; Mechanics all.

States:
| State | Copy |
|---|---|
| In the yard empty | Whole-list empty in the group: green tile row "No buses standing" |
| Filter empty | "Nothing under {Need a part}." (`--c-text-3`) |
| Away empty | "Nothing is away for repair." |
| Done today empty | "Nothing finished today yet." |
| No mechanics | Group row `--c-text-3`: "No mechanics on the roll" |
| Error | Error row "Could not load the yard" |

Desk: canvas-r3/office-desk.html is this screen on the desk.

#### 7.5.2 Job card sheet

Large detent. As canvas-r3/job-card.html (badges, title, fault, "IN THE WORKSHOP" timeline with four steps
Entered · Started · Done · Out, "ON IT", "PARTS, FROM THE STORE", "PHOTOS · NEEDED TO CLOSE", footer). Additions:

- Header right "Edit" (`addJob`, card not closed) → second sheet "Edit job card" (the New job card form, filled).
- Timeline footnote: "Waited {52 min} before work started · {6 h 40 m} so far" (fact line, kept).
- "ON IT" ends with a tint row "Change who is on it" (`addJob`) → mechanic picker.
- "PARTS" ends with a tint row "Ask the store for a part" (`requestPart`) → Need a part (§7.6.2) as second sheet.
- A last group of action rows, each only with its cap: "Send away for repair" (`outsideJob`, chevron, v2 outside
  rules) · "Move to another bus" (`moveJobBus`) · "Delete this job card" (`deleteJob`, destructive, dialog).
- Footer by state:

| State | Button | Hint line |
|---|---|---|
| Open, fewer than 2 after photos | "Close the job" disabled | "Take {2} more after photos to close." / "Take 1 more after photo to close." |
| Open, ready (`closeJob`) | "Close the job" primary | "Both after photos are in." |
| Closed by me | "Closed · waiting for sign-off", `--c-fill` background, `--c-green-text`, not a control (`aria-disabled`) | "The owner or the other supervisor signs it off." |
| Closed by someone else, I hold `verifyJob` | "Sign off" primary | "Closed by {Suresh} at {15:50}." |
| Signed off, not out | "Record Out time" primary | — |
| Out | No footer | — |
| Viewer without any of these caps (mechanic, store) | No footer (mechanic acts from the hero) | — |

Working words: "Closing", "Signing off", "Saving". Toasts: "Job closed", "Signed off", "Out time recorded".

#### 7.5.3 Mechanic picker

Medium sheet, header "Cancel" / "Who is on it?" / right "Done" (600). Search "Search a name". Rows: 34px avatar,
name, trailing "{3} open jobs" `--c-text-3`, and a `check` icon 20px `--c-tint` on chosen rows. Multiple choice.
"Nobody yet" row at top clears all.

#### 7.5.4 New job card sheet

Large detent, no origin. Header "Cancel" / "New job card". Footer primary "Save" (working "Saving").

| Group header | Field |
|---|---|
| BUS | Picker row "Bus" → Bus picker (§7.4.5). If that bus already has an open card: footnote in `--c-orange-text` "This bus already has an open job card: {Clutch slipping}." and a tint row "Open it" |
| WHAT IS WRONG? | Long text, placeholder "For example: clutch slipping under load" |
| HOW URGENT? | Segmented "High" · "Medium" · "Low", default Medium |
| WHO IS ON IT? | Picker row "Mechanic", value "Nobody yet" → mechanic picker |
| ODOMETER | Number row "Odometer, km", placeholder "Reading"; switch row "Odometer not working on this bus" (on hides the number row) |
| PHOTOS BEFORE | Two photo slots (optional) |

Save disabled until bus and fault: hint "Choose the bus and write what is wrong." Success: sheet closes, the card
is in the Yard list (no animation), toast "Job card saved for {RJ14 PB 8117}". Unsaved input → discard dialog.

#### 7.5.5 Tonight (supervisor; also the crew manager's)

As canvas-r3/duty-board.html, with:
1. Header: eyebrow "{Sunday} night · {6 December}", large title "Tonight", avatar.
2. Search field, placeholder "Bus or person". Chips (`margin-top: --s-12`): "All" · "Empty seats" · "Not checked".
3. Ring card as canvas (72px ring: track `--c-fill`, progress `--c-tint`, stroke 9, round cap, starting at 12
   o'clock; headline "{3} of {4} staffed" `--t-title-2`; line "{4} seats still empty" / "Every seat is filled"
   `--t-subhead` `--c-text-2`; footnote "{9} drivers free · {1} of {4} through the gate"). The canvas source line
   "From the office register" is dropped.
4. Crew manager only: secondary button (52px) with 18px `fuel` icon: "Add fuel", `margin-top: --s-12` → Fuel form
   (§7.4.4) as a large sheet, footer "Save the fill".
5. Group header "BUSES RUNNING TONIGHT", then one card per bus (not rows in a group), gap `--s-10`: card `--r-22`,
   padding `--s-14 --s-16`. Head row: number `--t-headline`, "{route} · {21:30}" `--t-subhead` `--c-text-3`; at
   right the gate badge (12px kind) and, for `gateCheck` holders, a chevron; the head is a button (overlay press)
   opening the Gate check sheet from the card. Seats: grid of 3, gap `--s-8`, `margin-top: --s-12`; seat button
   58px, `--r-14`, column centred, gap `--s-2`, padding `0 --s-6`; seat label `--t-caption-2` uppercase
   `--c-text-3` ("Driver 1", "Driver 2", "Conductor"); name `--t-subhead-strong` one line ellipsis. Filled:
   `--c-fill-3`, name `--c-text`. Empty: `--c-surface`, `border: 1.5px dashed var(--c-red-dash)`, name "Empty"
   `--c-red-text`. Scale press.
   Gate badges: "Not checked" neutral · "Check started · {3} of 10" orange · "Waiting for a decision" orange ·
   "Checked out" green (released or allowed out) · "Held" red.
6. Under the cards: group with one tint row "Change tonight's list" (`assignDriver`) → sheet "Which buses run
   tonight?" (search "Search a bus number", rows with a `check` on chosen buses, footer "Save tonight's list
   ({n} buses)").

**Seat tap** (`assignDriver`; without it seats are not buttons) → **Seat sheet** (medium): header "Cancel" /
"{Driver 1} on {RJ45 CC 8890}"; search "Search a name"; group "FREE TONIGHT" (34px avatar, name, trailing
"{Driver}" role); choosing fills the seat, closes the sheet, toast "{Vikram Singh} is on {RJ45 CC 8890}". People
already on another bus tonight are not offered (filling one seat never clears another). Filled seat: the sheet adds
a last group with destructive row "Take {name} off this seat". Nobody free: group row "Nobody is free tonight".

Cap: every bus that runs tonight (about 70) is drawn; with no search or chip they are ordered: empty seats first,
then not checked, then by departure time.

States: no buses tonight: whole-screen empty, `moon`: "No buses run tonight" and, with `assignDriver`, secondary
button "Choose tonight's buses". App does not know tonight's list: whole-screen empty, `warning`: "Tonight's list is
not set" / "Ask the office." (button as above when allowed). Error: "Could not load tonight". Offline: pill;
seat changes save on the phone.

#### 7.5.6 Gate check sheet

Large detent, from the bus card. Header "Close" / "Gate check". Title block: gate badge; number `--t-title-1`;
"{Jaipur to Delhi} · {21:30}". The ten items, their order and their words are the server's `GATE_ITEMS` exactly as
v2 names them (AC, Blankets, Cabin, Charging points, Water, Tyres and lights, Fuel, Papers, Safety kit, Uniform),
with their "what" lines.

Step 1 (not started):
- Group "WHO IS TAKING IT OUT": the crewed drivers ("{Rajendra Prasad}", subtitle "Driver 1") as rows with a 20px
  `check` in `--c-tint` on the chosen one; last row "Somebody else" → name picker. No driver crewed: group row
  `--c-text-3` "No driver is crewed to this bus" and the footnote "Put somebody on a driver seat first."
- Group "PHOTO OF THE DRIVER": one photo slot; after it is taken, a tint row "Take it again".
- Footer: "Start the check" primary; disabled until the photo has uploaded, hint "Photograph the driver first.";
  upload failed: hint "The photo could not be sent. Try again when there is a signal."

Step 2 (started by me):
- Group header "THE TEN ITEMS" with trailing count ("{3} of 10 answered", same style as a section-heading link but
  `--c-text-3`).
- Each item is a card (`--r-22`, padding `--s-14 --s-16`, gap `--s-10` between cards): name `--t-headline`; what
  `--t-subhead` `--c-text-3`; two pill buttons side by side: "Pass" (chosen: green pair; else `--c-fill` /
  `--c-text`) and "Problem" (chosen: red pair). Items that need a photo show a photo slot under the buttons; "Pass"
  is disabled until it is taken, hint "A photo is needed to pass this one." "Problem" opens an inline long text
  "What is wrong?" (required). An item that failed earlier on this check shows the footnote "This failed earlier
  on this check." in `--c-orange-text`.
- Footer: all ten passed → "Hold to release this bus" (primary, M24; release before the fill completes does
  nothing; working "Releasing"; toast "{RJ45 CC 8890} released"). Any problem → "Send for a decision" (working
  "Sending"; toast "Sent for a decision"). Fewer than ten answered → "Hold to release this bus" disabled, hint
  "{7} items left."

Started by someone else: items read-only; footnote "Started by {Rakesh} at {20:02}. Only the person who started a
check can fill it in." Waiting for a decision: a card at the top, `--c-orange-soft`, `--t-subhead`
`--c-orange-text`: "Sent at {20:14}. The owner or a supervisor decides go or hold." and, for `gateDecide` holders who
did not run it, the Allow out / Hold footer from §7.3.2.

### 7.6 Mechanic — "My work" (no tab bar)

#### 7.6.1 My work

As canvas-r3/mechanic-my-work.html, with:
1. Header: eyebrow "{Imran} · checked in {08:02}" (not checked in: "{Imran} · not checked in"), large title "My
   work", 36px avatar (profile sheet, where check-in is).
2. Search field, placeholder "Search a bus or job card" (finds Buses and Job cards).
3. Hero (action variant, `margin-top: --s-18`), four states, swapped with M26:

| State | Head (`--t-subhead-strong`) | Body | Buttons |
|---|---|---|---|
| Up next | "Up next" `--c-tint`; priority badge at right (red "High priority" only when high) | Bus `--t-large-title`; fault `--t-title-3` weight 400 `--c-text-2`; meta row `--t-subhead` `--c-text-3`, gap `--s-18`: "Bay {3}" · "Standing {19 h}" · "With {Suresh}" (each omitted if unknown) | Big primary "I have started" (`margin-top: --s-20`). The canvas footnote is dropped |
| Working on | "Working on" `--c-green-text` | Same, then a status strip: 52px, `--r-18`, `--c-green-soft`, centred, 10px `--c-green` dot + "Started at {10:02}" `--t-headline` `--c-green-text` | Two big buttons, grid of 2, gap `--s-12`, 17px type: "Need a part" (secondary; after a request: "Asked the store", orange pair, still opens the sheet to ask for another) · "Done" (`--c-green` / `--c-on-fill`) → Done sheet |
| Finished | "Finished" `--c-tint` | Block `--r-18` `--c-fill-3` padding `--s-16`: 28px `check-circle` `--c-green` + "Done at {15:50}. The supervisor closes it." `--t-body` line-height 1.35 | Secondary 52px "Show the next job" |
| Nothing assigned | — | Centred: 44px `check-circle` `--c-text-4`; "No job for you right now" `--t-title-2`; "The supervisor will put your name on one." `--t-subhead` `--c-text-3` | — |

   Tapping the hero's bus number area (not the buttons) opens the job card sheet from the hero.
4. Section heading "Next"; group: my assigned jobs not in the hero (bus `--t-headline`, fault `--t-subhead`
   `--c-text-3`, trailing idle `--t-subhead` `--c-text-3`, chevron) → job card sheet. Cap 10, then "See all {n}".
   Empty: green tile row "Nothing else for you".
5. Section heading "Done today"; group: bus, fault, "Done at {15:50}", badge "Waiting for sign-off" (blue) or
   "Signed off" (green). Empty: row `--c-text-3` "Nothing finished today yet."
6. The canvas footnote is dropped. Bottom padding `--content-bottom`.

Working words: "I have started" → "Saving" (after 400ms). Toast "Started at {10:02}".

#### 7.6.2 Need a part sheet (also from a job card, §7.5.2)

Medium detent (goes large when a field is focused). Header "Cancel" / "Need a part". Title block: bus
`--t-title-1`, fault line. Groups: "WHICH PART" — picker row "Part" → part picker (search "Search a part",
windowed catalogue; each row: name, trailing "{6} on the shelf" `--c-text-3` or "None left" `--c-red-text`);
"HOW MANY" — number row "Quantity", default 1, `inputmode="numeric"`, unit after the input in `--c-text-3`; "NOTE"
— long text, optional, placeholder "For example: the 12 mm one". Footer: "Ask the store" primary, disabled until a
part is chosen (hint "Choose a part."), working "Sending". Success: closes, toast "Asked the store for {Clutch
plate × 1}". Offline: closes, offline toast.

**Blocking:** `requestPart` is held by owner and supervisor only today; see §11.

#### 7.6.3 Done sheet

Large detent. Header "Cancel" / "Finish the job". Title block: bus, fault. Groups: "WHAT DID YOU DO?" — long
text, optional, placeholder "For example: replaced the clutch plate and bearing"; "PHOTOS AFTER" — two photo slots,
footnote "The job card needs 2 after photos to close." Footer: "Mark as done" (`--c-green` / `--c-on-fill`, 52px),
working "Saving". Success: closes, hero goes to Finished (M26), toast "Done at {15:50}".

### 7.7 Store — "Counter" (no tab bar)

#### 7.7.1 Counter

As canvas-r3/store-counter.html, with:
1. Header: large title "Counter", 36px avatar. The canvas subtitle sentence is dropped.
2. Search field, placeholder "Search any part" (results: Parts first, then Job cards and Buses). Part rows: `box`
   tile 30px `--c-grey`, name, "{6} on the shelf"; tap → part sheet.
3. Two tiles as canvas (`margin-top: --s-16`, grid 2, gap `--s-12`, `--r-22`, padding `--s-16`, column gap
   `--s-22`, 28px icons, label `--t-headline`): "Issue a part" (`--c-tint`, `issue` icon, `--c-on-fill`; opens the
   Issue sheet, no origin) · "Stock arrived" with "Photograph the bill" `--t-footnote` weight 500 `--c-text-3`
   (`--c-surface`, `camera` icon `--c-green`; opens Stock arrived). The canvas's opacity press is replaced by the
   scale press (§4.3).
4. Section heading "Waiting at the counter" with trailing "{3} left" (`--t-subhead` `--c-text-3`). Group rows:
   part and quantity `--t-headline` ("Clutch plate × 1"); "{RJ14 PB 8117} · {Suresh} is waiting" `--t-subhead`
   `--c-text-3`; stock line `--t-footnote` (`--c-text-3`, or `--c-red-text` "None left · order it"); trailing pill:
   "Hand over" (`--c-tint` / `--c-on-fill`) or "Order" (orange pair) when none are left. Row and pill both open the
   Issue sheet for that request, from the row. After it is handed over the row shows "Handed over" (green pair), its
   title in `--c-grey`, until the next refresh removes it. Oldest first. Cap 20, then "See all {n}".
5. Section heading "The shelf": ring card as canvas (64px ring, `--c-green` progress, stroke 8; "{98}% match"
   `--t-title-2`; line `--t-subhead` `--c-text-2`: "{1} part does not match: {coolant, 4 litres}." or "Every
   counted part matches."). Then the low-stock group (8px `--c-orange` dot, name, "{12 L} · reorder at {40}"
   `--t-subhead-strong` `--c-orange-text`), cap 5, then "See all {n}".
6. Group (UX): "Count a shelf" (30px `--c-grey` tile `box`, chevron) · "Bills" (`receipt`, chevron).

States: nothing waiting: group row "Nobody is waiting". Low stock empty: group hidden. Ring with no count yet: ring
card line "No shelf has been counted yet." and ring track only. Error: "Could not load the counter".

#### 7.7.2 Issue sheet

Medium detent. Header "Cancel" / "Issue a part". Groups: "FOR" — picker row "Job card" (value "{RJ14 PB 8117} ·
{Clutch}"; picker lists open cards, search "Bus or fault"); "PART" — picker row "Part" (value "{Clutch plate} ·
{6} on the shelf"); "HOW MANY" — number row "Quantity" with the part's unit after it. Under the groups, once all
three are set, the confirm line `--t-footnote` `--c-text-2`, `margin: --s-12 --s-16 0`: "Issue {1} {piece}
{Clutch plate} to {RJ14 PB 8117}, card {4412}. The book goes from {6} to {5}." Footer "Hand over" primary;
disabled hints in order: "Choose a card first." / "Choose a part." / "Type how many."; working "Saving". Toasts:
"Handed over. The book now says {5}." · going below zero: `warning` toast "Handed over. The book now says {−1}.
Count this part." · failure: "Not issued. Nothing has left the book. Try again."

#### 7.7.3 Part sheet

Large detent. Title block: name `--t-title-1`; "{Shelf B3} · {pieces}" `--t-subhead` `--c-text-3`. Plain stats
(grid 2): "On the shelf" (`--c-red-text` at 0) · "Reorder at" · "Issued this month" · "Last price". Groups:
"PIECES" (rotables only, `manageComponents`: serial, where fitted); "HISTORY" (last 10: date, "Issued to {RJ14 PB
8117}" / "Received, bill {2231}" / "Counted", trailing "−1" / "+12" tabular); a tint row "Count this part" → count
sheet (number row "Counted", footer "Save the count"). Footer: "Issue this part" primary (`issuePart`).

#### 7.7.4 Stock arrived sheet

Large detent. Header "Cancel" / "Stock arrived". Groups: "BILL PHOTO" — a single large slot: full width, 160px,
`--r-22`, dashed `--c-text-5`, `camera` 28px `--c-tint` above "Photograph the bill" `--t-headline` `--c-tint`;
after capture the photo fills it (`object-fit: cover`) with a tint row "Take it again" below; "SUPPLIER" — picker
row "Supplier"; "BILL" — text row "Bill number", date row "Date" (default today); "ITEMS" — one row per item (part,
"× {12}", "₹{4,450}") and a tint row "Add an item" → item sheet (part picker row, quantity row, "Price for each, ₹"
row; footer "Add"). Footer: "Save the bill" (`receiveStock`); disabled until photo, supplier and one item, hint
"Photograph the bill, choose the supplier and add an item."; working "Saving"; toast "Bill saved. {3} parts added to
the book."

#### 7.7.5 Count a shelf, Bills

*Count a shelf* (large): picker row "Shelf", then one number row per part on that shelf (label part name, input
"Counted", placeholder the book figure in `--c-chevron`); footer "Save the count"; toast "Count saved. {1} part does
not match." *Bills* (large): search "Search supplier, item or bill number"; rows: supplier `--t-headline`, "Bill
{2231} · {4 Dec}" `--t-subhead` `--c-text-3`, amount `--t-headline`, badge "Unpaid" (orange) / "Paid" (green);
windowed; tap → bill sheet (photo, items, total). Empty: "No supplier bills yet".

### 7.8 Driver and conductor — "Me" (no tab bar)

As canvas-r3/driver-me.html, with:
1. Top block as canvas: 84px avatar, name `--t-title-name`, line "{Driver} · {RJ45 CC 8890} tonight" (no bus:
   "{Driver}"). This is the person's profile; there is no avatar button.
2. Check-in card as canvas (`--r-26`, padding `--s-22`, `margin-top: --s-22`): 156px round button, `--r-full`,
   column, gap `--s-6`, 40px icon. Not checked in: `--c-green` / `--c-on-fill`, `--sh-checkin`, `power`, "Check
   in" `--t-title-3`; note under the button `--t-subhead` `--c-text-2`: "Takes a selfie and your location".
   Checked in: `--c-green-soft` / `--c-green-text`, `--sh-checkin-on`, `check`, "Check out"; note "Checked in at
   {07:58} · {Jaipur garage}". Checked out: back to the first look, note "Checked out at {18:10}". Tap → front
   camera selfie, then location, then save. Working "Checking in" / "Checking out". Failures (note in
   `--c-red-text`): "You are {2.4 km} from the garage. Check in at the garage." · "Location is off. Turn it on to
   check in." · "Could not check in. Try again." Toast "Checked in at {07:58}".
3. Group "YOUR BUS TONIGHT" (UX, added): value rows "Bus" · "Route" · "Leaves" ({21:30}) · one row per other crew
   member ("{Hanuman Sahay}", value "Driver 2"). None: row `--c-text-3` "No bus for you tonight".
4. Report card as canvas (`margin-top: --s-12`, `--r-22`, padding `--s-16`, 40px `--c-red` tile with `warning`):
   "Something is wrong with my bus" `--t-headline`, "Say it, or take a photo" `--t-subhead` `--c-text-3`, chevron
   → Report sheet.
5. "Add fuel" card in the same style (40px `--c-orange` tile, `fuel`): "Add fuel", "Litres, amount and the meter"
   → Fuel form sheet. Shown only if the role holds `addFuel` (see §11).
6. Group "YOUR ATTENDANCE" (UX): last 7 days, value rows: "{Sun 6 Dec}" · "{07:58}–{18:10}" or "{07:58}–" or
   "Absent" (`--c-text-3`). Empty: "No attendance yet."
7. Group "HOW I AM DOING" as canvas (score `--t-large-title`, "out of 100", the coaching line `--t-subhead`
   `--c-text-2` line-height 1.4 — this is the person's own feedback, allowed as data).
8. Group "MY PAPERS" as canvas (value rows with due colours).
9. Group "MY REPORTS" (added; v2 has it): last 5 reports: area, when, badge "Sent" neutral / "Job card made"
   green. Hidden when none.
10. Group "LANGUAGE": row with the English / हिन्दी segmented control.
11. "Sign out" destructive text button as canvas (`margin-top: --s-24`, centred) → Sign out dialog.

#### 7.8.1 Report a problem sheet

Large detent. Header "Cancel" / "Report a problem". Title block: their bus tonight `--t-title-1` (none: a picker
row "Bus" in a group "BUS"). Groups: "WHICH PART" — chips, single choice: Brakes · Engine · AC · Suspension ·
Electrical · Tyres · Gearbox · Body · Other; "WHAT IS WRONG?" — long text, placeholder "For example: brakes pull to
the left"; "PHOTOS" — two slots. Footer "Send" primary; disabled until there is text or a photo, hint "Say what is
wrong, or add a photo."; working "Sending"; toast "Report sent"; offline: offline toast.

### 7.9 Crew manager — two places

Tab bar: **Tonight** (`moon`) and **People** (`people`); bar width 204px (§4.12).
- *Tonight*: §7.5.5, including the "Add fuel" button. Gate badges show; the bus card head is not a button (the crew
  manager does not hold `gateCheck`).
- *People*: §7.4.3 with its own large title "People", 36px avatar and search field (placeholder "Name, bus or
  phone"). Reviews are a section of the person sheet (UX). When reviews name someone not yet traced, the "Who is
  this?" card (§7.4.6) is the first thing under the chips.

### 7.10 Office — the desk

The office role uses the desk layout (§9) at any width of 1280px or more; below that, the phone layout with the
office's places as tabs (at most four). Its sidebar holds only what its caps reach (§9.3, and §11 on what that
means today).

---

## 8. Hindi

### 8.1 Fonts

`--font` and `--font-display` (§2.2) carry the Devanagari fallbacks after the Latin faces, so Latin text (bus
numbers, digits, ₹) keeps the system face and Devanagari falls through per glyph:
- **Windows 7 office PCs**: Mangal (ships with Windows 7). "Nirmala UI" is listed first for Windows 8 and 10 PCs,
  which have it; Windows 7 does not, and falls to Mangal.
- **Android**: Noto Sans Devanagari (the system's own).
- **iPhone**: `-apple-system` falls back to Kohinoor Devanagari by itself.
- **No web font is loaded.** A Devanagari web font is 100–300 KB on every office PC for no gain over Mangal.

Mangal has no 600 weight; Chrome synthesises it. That is accepted. No Hindi text is set below 13px except tab labels
(10px, checked to be legible in Mangal at 100% zoom on a 1366x768 office screen by the builder, with a screenshot in
the build notes).

### 8.2 Line height and tracking

The app sets `<html lang="hi">` in Hindi and `lang="en"` in English. Under `:lang(hi)` (flat selectors, no
nesting): every type token uses its Hindi line height from §2.2; every `letter-spacing` is 0 (negative tracking
breaks matras and conjuncts); `text-transform: uppercase` and the 0.3px tracking of eyebrows and group headers are
removed (Devanagari has no case). Nothing in the app has a fixed height around text except the controls listed
below, so rows grow by themselves. Fixed-height controls and why each still fits in Hindi:

| Control | Height | Hindi text box | Fits |
|---|---|---|---|
| Chip | 34px | 15px / 23px | yes |
| Segmented segment | 32px | 14px / 21px | yes |
| Buttons 52 / 54 / 64px | — | 17px / 26px (20px / 30px big) | yes; big buttons may wrap to two lines at 17px / 24px |
| Tab | 54px | icon 24 + gap 2 + 10px / 15px = 41px | yes |
| Badge | auto | 12–13px / 18–20px | yes |
| Seat button | 58px | 11px / 17px + 15px / 23px + gap 2 = 42px | yes |
| Desk list row | fixed for windowing: 74px English, **80px Hindi** | three lines | yes |

### 8.3 What may wrap

| Element | English | Hindi |
|---|---|---|
| Large title | One line, never wraps (every title in this spec fits at 360px in both languages) | Same |
| Driver's name (Me) | Up to two lines | Up to two lines |
| Sheet header title | One line, ellipsis | Same |
| Sheet / card title (`--t-title-1`) | Wraps freely | Same |
| Row title | Up to two lines, then ellipsis (`-webkit-line-clamp: 2`) | Same |
| Row subtitle in entity lists (Buses where-line, People role, Yard fault, request "for" line) | One line, ellipsis | One line, ellipsis (the full text is in the sheet) |
| Inbox "why" line | Up to three lines | Up to three lines |
| Footnote | One line | Up to two lines |
| Primary / secondary buttons (52, 54px) | One line, never wraps | One line; every Hindi label in §8.4 fits at 360px |
| Big buttons (64px) | One line | Up to two lines |
| Chips | One line, never wraps; the chip row wraps | Same |
| Segmented labels | One line, no ellipsis, no shrinking | Same; a label that does not fit is reported, not shrunk |
| Tab labels | One line, no ellipsis | Same; Hindi tab labels in §8.4 are all short words |
| Badges, seat names, trailing values | One line (seat names ellipsis) | Same |
| Stat tile label | Up to two lines | Up to two lines |
| Tile value | Never wraps; the unit drops to the next line if needed | Same |
| Avatar grid names | Two lines, clamp | Two lines, clamp |
| Dialog title / toast | Up to two lines | Up to two lines |

### 8.4 The word table

`next/words.js` is the new app's one lookup, with the same three-state contract v2's has, because that contract is
a business rule, not markup: **translated** (`hi` present, drawn) · **pending** (`hi: ''`, English drawn, counted
by name in the test on every run) · **unregistered** (no id: the lookup throws). Hindi values below are to be
registered as written. Values marked *draft* are new and go to the owner's review list; unmarked ones are the
owner's existing words, copied as data from v2 tables. Every other string starts pending; a builder may copy a v2
`hi` value only where the English is identical.

| English | Hindi | |
|---|---|---|
| Today | आज | |
| Inbox | इनबॉक्स | draft |
| Money | पैसा | |
| Fleet | बेड़ा | draft |
| Yard | यार्ड | draft |
| Tonight | आज रात | |
| People | लोग | |
| My work | मेरा काम | draft |
| Counter | काउंटर | |
| Buses | बसें | |
| Fuel | ईंधन | draft |
| Reviews | रिव्यू | |
| This month · Last month · 3 months · Year | इस माह · पिछला माह · 3 माह · साल | draft |
| In the yard · Away · Done today | यार्ड में · बाहर · आज पूरे | draft |
| Get started | शुरू करें | draft |
| Who are you? | आप कौन हैं? | |
| Search your name | नाम खोजें | owner's word, without the trailing dots |
| Welcome back, {name} | फिर से स्वागत है, {name} | draft |
| Not {name}? | {name} नहीं? | draft |
| Someone else | कोई और | draft |
| Wrong passcode | गलत पासकोड | draft |
| Checking | जाँच हो रही है | |
| Back | वापस | |
| Cancel | रद्द | |
| Sign out | लॉगआउट | |
| Check in | हाज़िरी लगाएं | |
| Language | भाषा | |
| See all | सब देखें | draft |
| just now · {n} min ago · {n} h ago | अभी · {n} मिनट पहले · {n} घंटे पहले | draft |
| Something is wrong with my bus | मेरी बस में समस्या बताएं | |
| Report sent | रिपोर्ट भेज दी | |
| Send | भेजें | |
| Waiting at the counter | काउंटर पर इंतज़ार में | |
| Issue a part | पुर्जा दीजिए | |
| Stock arrived | स्टॉक आया | |
| Photograph the bill | बिल की फ़ोटो लीजिए | |
| Owner · Supervisor · Crew manager · Store · Mechanic · Driver · Conductor · Office | मालिक · सुपरवाइज़र · क्रू मैनेजर · स्टोर · मैकेनिक · ड्राइवर · कंडक्टर · ऑफिस | |

---

## 9. The desk (1280px and wider)

### 9.1 Which layout

- **Below 1280px**: the phone layout, as is. On windows wider than 600px the content column (header, groups, search,
  tab bar) is `max-width: var(--phone-max)`, centred, and sheets are 600px wide, centred. Nothing else changes.
- **1280px and wider**, for owner, supervisor and office: the three-pane desk below. Crew manager, store, mechanic
  and driver/conductor keep the centred phone layout at every width (UX names the split view for owner, supervisor
  and office only).
- Switching across 1280px by resizing re-renders the frame; the selected item and scroll positions are kept.

### 9.2 Frame

As canvas-r3/office-desk.html: `display: flex` filling the viewport; sidebar `--desk-side`, list `--desk-list`,
detail `flex: 1; min-width: 0`. Root background `--c-surface`, base text `--t-footnote` (13px). No tab bar, no
large titles, no compact header, no sheets, no backdrop-filter, no shadows on rows. Detail at 1280 is 660px wide; at
1366 it is 746px.

### 9.3 Sidebar

As canvas: `--c-desk-side`, `border-right: 0.5px solid var(--c-sep)`, padding `--s-20 --s-10`, column, gap
`--s-2`. App mark: 28px `--r-7` `--c-tint` tile with 16px `bus` icon, "Garage Saathi" 15px/700, padding `0 --s-8
--s-18`. Section heads: `--t-caption-2` with letter-spacing 0 and no uppercase, `--c-text-4`, padding
`--s-14 --s-10 --s-4`. Item: 30px, padding `0 --s-10`, `--r-7`, gap `--s-10`; 8px dot; label 13px/500; count
`--t-caption` weight 400 `--c-text-4`. Selected: `--c-tint-soft-2` / `--c-tint-text`, `aria-current="page"`. Hover:
overlay `--c-desk-hover` (opacity, instant). Footer: a button row, 24px avatar + "{Bhuwan} · {Owner}" `--t-caption`
weight 400 `--c-text-3` → profile in the detail pane.

Items per role (each drawn only if the role holds what it opens):

| Role | Sections and items (dot colour) |
|---|---|
| Owner | TODAY: Today (`--c-grey`), Inbox (`--c-red`, count) · MONEY: Money (`--c-orange`) · FLEET: Buses (`--c-indigo`, 106), People (`--c-pink`, 362), Fuel (`--c-orange`), Reviews (`--c-grey`) |
| Supervisor | WORKSHOP: Yard (`--c-tint`, 28), Tonight (`--c-purple`) · INBOX: Inbox (`--c-red`, count) · FLEET: Buses, People, Fuel |
| Office | Inbox, Money, Buses, People, Reviews — filtered by caps (§11 item 4) |

### 9.4 List pane

As canvas: header padding `--s-20 --s-18 --s-12`, column gap `--s-10`. Title row: title `--t-title-2` with
letter-spacing -0.3px; the screen's primary action as a desk button at right. Desk buttons: 28px, padding
`0 --s-12`, `--r-7`, 13px; primary `--c-tint` / `--c-on-fill` weight 600; secondary `--c-desk-field` / `--c-text`
weight 500. Search: 28px, padding `0 --s-8`, `--r-7`, `--c-desk-field`, 13px `search` icon stroke 2.6, input 13px,
placeholder "Search". Filters at desk size: segmented with 24px segments, track `--r-7`, thumb `--r-6`,
`--t-footnote-strong`; chips 26px tall, padding `0 --s-10`, radius 13px (`--r-13`, added: half of 26), 13px/600.
Offline pill under the search.

Rows (canvas): full-width button, padding `--s-10`, `--r-9`, gap `--s-10`, `margin-bottom: 1px`; 8px dot
(`margin-top: 5px`); line 1: title 13px/600 and trailing figure `--t-caption` weight 400; line 2: 13px, one line,
ellipsis; line 3: `--t-caption` weight 400. Secondary text `--c-text-3`. Selected: `--c-tint` / `--c-on-fill`,
secondary `--c-desk-sel-sub`, dot `--c-on-fill`. Hover: overlay. **Fixed height** 74px (80px Hindi) so windowing is
arithmetic. List scroll padding `0 --s-10 --s-12`. Windowed past 200 rows (§1.7, §1.8).

Keyboard: Up/Down move the selection and the detail follows at once (no animation; the row is kept in view with
`block: 'nearest'`); Home/End; Enter moves focus into the detail; `/` focuses search; Esc clears search. Tab order:
sidebar, list, detail. (25 Dec 2026) What Tab has reached is what Enter presses, whatever row is chosen: only on the
chosen row, or with nothing reached, does Enter go into the detail. A place chosen with Enter puts the focus on its list.
What a sync draws again keeps the keyboard's place: the focus goes to the same control in the new drawing (`kit.js`
keepPlace), here and on the phone's layout.

### 9.5 Detail pane

As canvas `article`: padding `--s-28 --s-36`, scrolls on its own. Head: eyebrow `--t-caption` `--c-text-3`; title
`--t-title-name`; sub-line `--t-subhead` `--c-text-2`; the actions as desk buttons at right, gap `--s-8`; a
disabled action's hint sits under the buttons, `--t-caption` weight 400 `--c-text-3`, right-aligned. Time tiles:
grid of 4, gap `--s-12`, `--r-12`, `--c-desk-tile`, padding `--s-12 --s-14`, label `--t-caption`, value 22px/600
tabular (`--c-text-5` for "—"). Sections: two-column grid, gap `--s-24`; section heading 13px/600 `--c-text-3`,
`margin: 0 0 --s-8` (`--s-24` top after the first); tables `--r-12`, `border: 0.5px solid var(--c-sep-inner)`, rows
padding `--s-10 --s-12` with `--c-sep-inner` between. History table columns `110px minmax(0, 1fr) 100px`.

**How a sheet becomes the detail.** Every sheet in §7 renders here: its title block becomes the head; its groups
become tables with their group header as the section heading; its footer buttons become the head's action buttons
(primary rightmost); form rows become table rows with the label left and the input right (13px). A second sheet
replaces the detail and puts a text button "‹ {previous title}" (`back` icon at 8x13, 13px `--c-tint`) above the
head. Changing the detail is instant (repeated action). Nothing selected: centred `--t-subhead` `--c-text-3`
"Nothing selected".

**Today and Money on the desk.** Owner Today has no list: the list pane is not drawn and the detail spans both, in
a two-column grid (hero and tiles left; Waiting for you and the summary right). Money: the list pane holds the
period control, the categories and the costliest buses as desk rows; the detail shows the chosen one.

Toasts on the desk sit 24px above the bottom, centred over the detail pane. Dialogs as §4.14.

---

## 10. What a builder must not change, and what they may

**Must not change** (a change here is a change to this spec, made in this file first, with the reason):
- Any token value; adding a value outside `next/tokens.css`; a hex or rgba in a component.
- The tab set and order per role, the four-tab maximum, and the roles with no tab bar.
- The order of groups and sections on every screen; which content is capped and at how many rows.
- The motion table: which things move, the properties, durations, easings, the never-animated list and the
  reduced-motion rules. No new animation without a row in §6 saying why.
- The floor rules of §1, including blur only on touch devices, no shimmer, windowing past 200 rows, no scroll
  listeners for visuals.
- Every quoted string. No explanatory sentence added to any screen.
- Capability gating: a control appears only if the role holds the cap named; no greyed-out controls for missing
  caps.
- The avatar initials and colour algorithm.
- The sheet behaviour: origin, detents, page-behind scale, drag thresholds, close paths, scroll preservation.
- The 1280px desk breakpoint and the three-pane widths.

**May decide:**
- DOM structure inside a component, class names, element choice for correct semantics (`button` vs `a`).
- How windowing, the sheet stack, the history entries and the word table are implemented, inside the floor.
- SVG path optimisation that draws the same shape.
- Filling pending Hindi entries with the owner's words.
- Layout fixes for a measured overflow (a screenshot at 360px in Hindi), reported back so this file is updated.

---

## 11. Decisions this spec had to make, and gaps that belong back in the UX doc

Decided here because the UX doc left them open (each is a candidate to copy into `saathi-next-ux.md`):

1. **Search is visible at rest** under every large title (no pull-down reveal), as the canvas draws it.
2. **Who are you? sections** include **Crew managers** (the UX list omits that role).
3. **Today's fourth tile** is Diesel this week in orange; Owed to suppliers moves to indigo so fuel keeps one colour
   across Today and Money.
4. **Mechanic hero has four states** (Up next with "I have started", Working on, Finished, Nothing assigned): the
   canvas's start step is kept; UX named only Need a part and Done.
5. **Store "Hand over"** opens the Issue sheet instead of issuing in one tap (as the canvas does), because an issue
   moves the book and v2 shows the before and after first.
6. **Duty board seats** open a seat picker instead of auto-filling the next free person (as the canvas does).
7. **Trip cash, Challans and "Make the report"** are rows on Money; the UX doc did not place them.
8. **Inbox chip membership** is v2 Attention's own categorisation (this defines "Waiting"); the decision buttons per
   row kind are the table in §7.3.2.
9. **Profile sheet has a "Not sent" group** so refused changes stay reachable (v2 keeps them on Me).
10. **Bus sheet shows a position panel, not a map**; real map tiles are not in this round.
11. **Crew manager, store, mechanic, driver** stay in the centred phone layout on wide windows.
12. **"Passcode"** is the word everywhere a person sees it, including the People sheet (was "PIN").
13. Light appearance only; dark mode is not in this round.

Gaps that need the owner (permission policy is the owner's call, CLAUDE.md), found by reading `v2/caps.js`:

14. **Mechanic "Need a part"**: `requestPart` is `['supervisor', 'owner']`. Under today's PERMS the button is not
    drawn and the mechanic's hero has only "Done". Either the mechanic gets `requestPart`, or the button becomes a
    note to the supervisor. **Blocks the mechanic home as the UX describes it.**
15. **Driver "Add fuel"**: `addFuel` is owner, supervisor, store, crew manager. Under today's PERMS no driver sees it.
16. **Office sidebar**: the office holds only `crewReviews`, `crewPerf` and `crewNote`, so its desk shows People and
    Reviews, not the UX's Inbox, Money and Fleet.
17. **Supervisor and Money**: the supervisor holds `money`, `viewSpendTotals`, `viewCompanyBilling` and
    `challans`, but the UX gives the supervisor no Money place. The PERMS walk test will fail on these until either
    Money is added to the supervisor (as a Fleet segment or a fifth place, which the four-tab rule forbids) or the
    caps are retired for that role.
18. **Inbox "Dismiss"** has no v2 equivalent: it needs somewhere to record that a person dismissed an item and when
    it comes back (a store and a server rule — a backend slice).

Not available in this session: the `emil-design-eng` and `awwwards` skills named in the designer's brief were not
in the skill list, so the motion rules follow the principles as stated in the task (and the caller's explicit
values) rather than the skill's text.
