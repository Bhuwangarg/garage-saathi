# Apple-style revamp: UI spec

Requested 6 Dec 2026: "Redesign Garage Saathi like Apple would do, by the same principles Apple would use, as if
Apple had made it for themselves. It is just a UI revamp."

This is a visual change only. No screen changes what it is for, no element moves, no size token (`--tap`,
`--row-h`, `--t1`..`--t6`, `--nav-h`, `--rail-w`) changes, and no JavaScript changes. That is why it needs no UX
doc: the UX is the one already in this folder. Every layout sweep (360, 1024, 1366; all eight logins) passes
unchanged.

## Principles, in the order they decided things

1. **Content first.** The chrome recedes. The page is Apple's grouped grey, cards are white, separated by a soft
   lift rather than a box.
2. **One tint.** Apple blue (#0071E3 family) marks what can be pressed and what is selected. Status keeps its own
   three colours: green, amber, red.
3. **Shape carries state.** A selected tab is a raised segment of a segmented control. The current nav item sits
   in a tinted capsule (bar) or a tinted row (desk rail). Selection never rests on colour alone, the same rule the
   2px bar served.
4. **Depth from material.** The tab bar and toasts are translucent and blur what scrolls under them
   (`backdrop-filter`, Chrome 76+). Sheets and dialogs lose their border and sit on a soft shadow.
5. **Restraint on the hardware floor.** Chrome 109, Core 2 Duo: only `transform` and `opacity` animate, nothing
   over 300ms, no `color-mix()` or `oklch()`. Colour is still authored in HSL by hand.

## Tokens

Changed in both `ui/tokens.css` and `v2/ui/tokens.css`, identically (test_v2_ui.js requires the v2 copy to only add
to the v1 copy):

| Token | Light | Dark |
|---|---|---|
| `--ink` | hsl(240 3% 11%) | hsl(240 11% 96%) |
| `--ink-dim` | hsl(240 3% 38%) | hsl(240 3% 63%) |
| `--surface` | hsl(240 24% 96%) (#F2F2F7) | hsl(0 0% 0%) |
| `--surface-raised` | white | hsl(240 3% 11%) (#1C1C1E) |
| `--line` | hsl(240 3% 79%) | hsl(240 2% 24%) |
| `--accent` | hsl(211 100% 44%) | hsl(212 100% 43%) |
| `--accent-ink` | white (4.8:1) | white |
| `--accent-text` | hsl(211 100% 39%) | hsl(209 100% 62%) |
| `--ok` / `--warn` / `--bad` | 142 72% 27% / 32 100% 30% / 3 75% 44% | 135 64% 55% / 36 100% 55% / 3 100% 67% |

Every text pair still meets 4.5:1 and the accent 3:1 (test_ui_tokens.js).

Added to `v2/ui/tokens.css` only: `--fill`, `--fill-selected`, `--fill-tint`, `--fill-ok`, `--fill-warn`,
`--fill-bad`, `--material`, `--material-raised`, `--scrim`, `--elev-1`, `--elev-2`, `--elev-pill`, `--blur`.

`--scrim` exists because the scrim used to borrow `--accent-ink`, which was near-black; it is now white.

## Components (appended layer at the end of `v2/ui/components.css`)

- **Card:** border transparent (box size unchanged), `--elev-1` shadow, 12px radius.
- **Button:** 12px radius in the yard, 8px at a desk. Plain buttons are tinted (`--fill-tint` with `--accent-text`),
  primary is solid blue with white words, danger is tinted red. Press: `scale(0.97)` at 120ms.
- **Field / select:** 12px radius (8px desk); focus turns the edge blue as well as the ring.
- **Badge:** tinted capsule (`--fill-ok` etc.) instead of an outline; the word is unchanged.
- **Tabs:** a segmented control. Grey track, selected segment raised on `--fill-selected` with `--elev-pill`. At a
  desk the control is as wide as its segments.
- **Header:** bold (700) and tightened (-0.02em) at the same `--t3` size. A large title was tried and dropped: on a
  360px phone it truncates bus numbers in the job-card header sooner (test_v2_shell.js pins `--t3`).
- **Tab bar:** `--material` with saturate + blur; current item's mark in a `--fill-tint` capsule, no top bar.
- **Desk rail:** padded, current row filled with `--fill-tint` and rounded, no side bar.
- **Sheets, dialogs:** borderless on `--elev-2`; scrim `--scrim` at 0.4. Motion unchanged (test_ui_overlay.js).
- **Toasts:** `--material-raised` with blur, 12px radius, `--elev-2`; the coloured leading edge stays.

## Test change, made on purpose

`test_v2_ui.js`, "the nav's active bar does not transition": it required every `aria-current` rule to draw a 2px
accent bar. It now accepts a 2px accent bar or a `--fill-tint` capsule as the non-colour mark, and still forbids any
transition on it. This is the one spec rule the revamp changes.
