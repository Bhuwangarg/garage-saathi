# Saathi design (from scratch) — UI spec

Reads: `saathi-design-ux.md`. Source of truth for the look: the canvas artboards. Floor: Chrome 109 (no oklch,
color-mix, nesting, @starting-style; `:has()` and `backdrop-filter` are fine at 105+/76+).

Implementation: `v2/ui/saathi.css`, loaded last, is the design system. It sets its own token values on
`html[data-v2]` and draws every shared component (rows, groups, buttons, fields, tabs, tiles, nav, sheets). Screen
CSS files keep only layout that is truly per screen. `tokens.css` and `components.css` stay the v1-shared base.

## Tokens (light; dark inverts as iOS does)

| Token | Light | Dark | Use |
|---|---|---|---|
| --surface | #F2F2F7 | #000000 | page (grouped background) |
| --surface-raised | #FFFFFF | #1C1C1E | groups, tiles, sheets |
| --fill | #E3E3E8 | #2C2C2E | segmented track, field fill, quiet button |
| --ink | #1C1C1E | #FFFFFF | text |
| --ink-dim | #6C6C70 | #98989F | secondary text, section heads |
| --line | #D1D1D6 | #38383A | hairline separators (0.5px on 2x screens) |
| --accent / --accent-text | #007AFF / #0062CC | #0A84FF / #409CFF | tint |
| --ok / --warn / --bad | #248A3D / #B25000 / #D70015 (text) | #30D158 / #FF9F0A / #FF453A | status |
| tile tints | green #34C759, orange #FF9500, red #FF3B30, blue #007AFF, indigo #5856D6, teal #30B0C7, grey #8E8E93 | | icon tiles |

Type: system stack (-apple-system, Segoe UI on the office PCs). Large title 34/700/-0.8px (phone), 28 at desk.
Section title 22/700/-0.4px. Group head 13/600 uppercase, +0.3px, --ink-dim. Body 17 phone / 15 desk. Footnote 13.
Hero figure 40/700/-1px. Tile figure 26/700/-0.5px.

Radii: group and tile 22 (phone) / 14 (desk); button 14; field 12; icon tile 8; chip and segmented 999 / 9.
Sheets 22 top corners at phone. Spacing on the 4px scale; page gutter 16.

## Components

- **Header**: no bar. Eyebrow (date or context, 13 uppercase grey), large title, trailing round avatar or one
  action. Back is a tint chevron + label above the title.
- **Group** (`.card`): transparent; its `h3` becomes the section title outside; its rows sit in one white group
  with 22 radius and inset hairlines that start after the icon tile.
- **Row** (`.v2row`): min 52px (phone) / 36 (desk); lead icon in a 30px tinted tile, radius 8, white glyph; title
  17/400; sub 15 grey; trailing value grey and a 7x12 chevron when the row opens something. Press = grey fill.
- **Tile** (`.kpi`): white, radius 22, a 30px round tint icon, 13/600 grey label, 26/700 figure. Two per row.
- **Buttons**: primary filled tint, white text, 50px, radius 14, full width in sheets; quiet = tint text, no box;
  plain = --fill background, tint text; danger = red text.
- **Segmented control** (`.tabs`): --fill track radius 9, selected segment white with a soft shadow, 13–15/600.
- **Chips / badges**: capsule, tinted text on a 12% tint wash.
- **Fields**: --fill background, no border, radius 12, 17px text; focus ring 2px tint.
- **Tab bar** (`.nav`): floating capsule 64px high, 12px from the bottom, glass (rgba white .72 + blur 20), soft
  shadow; icon over 10/600 label; active item tint with a 12% pill behind it. Desk: left sidebar, translucent grey,
  rows with icon + label, active row tint pill.
- **Sheets** (`.ov-panel`): white, 22 top radius, a 36x5 grabber, title 17/600 centred-left, Close as tint text.
- **States**: empty = centred grey glyph + one line; offline note = orange footnote with icon.

## Motion

Only transform/opacity, at most 300 ms; press scale 0.98 / fill; sheet enter 250 ms ease-out (unchanged).
