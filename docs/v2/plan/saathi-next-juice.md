# Saathi Next — the Juice look (overrides the look in saathi-next-ui.md)

The owner asked (7 Dec 2026) for Juice-1, a design-taste model, to be used for the design. Juice produced four
designs from the UX doc, saved byte-for-byte in `docs/v2/plan/juice/`:

| File | Screens |
|---|---|
| `juice/signin.html` | Welcome, Who are you?, Welcome back + passcode |
| `juice/owner.html` | Owner Today, Inbox, Money, Fleet |
| `juice/floor.html` | Supervisor Yard, Job card sheet, Mechanic My work, Store Counter |
| `juice/desk-driver-tonight.html` | Office desk three-pane (1366), Driver Me, Supervisor Tonight |

Screenshots: `/mnt/project-files/garage-saathi-apple/juice-*.png`.

## Precedence (replaces saathi-next-ui.md §0)

1. **Structure, content, behaviour, states, motion, Hindi, desk rules:** `saathi-next-ux.md` then `saathi-next-ui.md`.
2. **Look (colours, type, radii, spacing, card, button, chip, row, tab bar, sheet styling):** the Juice files.
   Build each screen that Juice drew 1:1 from its HTML/CSS: same fonts, colours, spacing, layout. Screens Juice did
   not draw use the same Juice components and tokens. `saathi-next-ui.md`'s colour tokens (iOS blue tint etc.) and
   the canvas colours are superseded wherever they disagree with Juice.
3. Strip from the Juice files: the iPhone frames, side buttons, status bar, captions, sand page background, page-load
   stagger animations of whole phones, and remote photos (`images.tryjuice.ai`; render no photo, keep the plain
   screen background). The app's page background is Juice's screen colour (#f8f6f6 / #f6f4f3; pick #f7f5f4 once).

## Juice tokens (extract exact values from the files; these are the headline ones)

- Ink `#090909`; primary action `#1c1c1e` (hover `#2a2a2c`), white text. No brand hue: black is the only primary.
- Secondary text `#666` / `#777`; input and key surface `#f2f0f0` / `#f0f0f0`.
- Cards white, radius 18-20px (in-hand hero 24px), no shadow, faint 1px border where Juice has one.
- Primary button: black pill, 52-54px tall, radius 40px. Secondary: light-grey pill. Press: scale 0.97, 100-120ms.
- Filter chips: active = black pill white text; inactive = white pill with grey count.
- Segmented control: grey track, white thumb.
- Status: green on road / passed, orange workshop / amber age, red overdue / held, grey away / not checked;
  age pills tinted (green, amber, red). Inbox icons: rounded-square tinted tiles (red, purple, amber, blue).
- Large title 28px semibold, date subtitle grey; avatar 34px pastel circle top-right.
- Sign-in avatars: 65px pastel circles, 4 across; keypad keys 62px light-grey circles; dots 30px ring/fill.
- **Tab bar: the floating white pill** (owner.html), for every role that has tabs. floor.html's full-width bar is
  NOT used (one tab bar across the app).
- Sheet: white, 30px top radius, grabber, round grey close button, dimmed scrim.
- Font: **Inter 400/500/600, self-hosted** as woff2 in `next/fonts/` (OFL licence file alongside), never from
  Google Fonts (offline PWA, office network). Fallback `-apple-system, "Segoe UI", Roboto, sans-serif`; Devanagari
  falls back to Mangal / Noto Sans Devanagari per saathi-next-ui.md §8.

## Floor fixes the Juice CSS needs

Juice uses `inset:` and `backdrop-filter`. Chrome 109 supports both, but `scripts/check-css-floor.sh` is the gate:
run it on `next/`; where it objects, use top/right/bottom/left and a solid fill. No `aspect-ratio` reliance for
layout-critical boxes on desk (Chrome 109 has it; fine to keep). No web-font CDN. No emoji.

## Decisions on the UI spec's open gaps (saathi-next-ui.md items 14-18)

Permissions are the owner's call, so none change here. The app follows `v2/caps.js` PERMS exactly:
- 14 Mechanic "Need a part": drawn only if the login holds `requestPart`. Today mechanics do not, so the in-hand
  card shows "Done" alone. Listed for the owner to decide.
- 15 Driver "Add fuel": drawn only with `addFuel`. Hidden for drivers today.
- 16 Office desk: sidebar shows only the places its caps allow (People, Reviews).
- 17 Supervisor Money: the supervisor's Fleet gets a fourth segment "Money" (Buses, People, Fuel, Money) so every
  cap it holds stays reachable within four tabs.
- 18 Inbox "Dismiss": not built (needs a server rule). Inbox rows open the sheet with v2's existing actions.
