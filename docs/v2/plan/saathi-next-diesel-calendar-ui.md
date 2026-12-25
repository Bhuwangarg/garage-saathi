# Diesel calendar: one bus's fills by date (UI, stage 2)

Slug: `saathi-next-diesel-calendar`. Stage 2 of the pipeline (`docs/v2/PIPELINE.md`). Input:
`saathi-next-diesel-calendar-ux.md` (commit `75dfcb9`). Every screen in its §4 table is specified here. Code read at
`bc79b27` (main), the same code the UX doc read.

Tokens, the sheet, the two-sheet rule (§4.13) and motion M1-M28 come from `saathi-next-ui.md`. The states table
(§3.4), the Hindi rules at 360px (§3.6) and `fuelEdit` (§4.6) come from `saathi-next-gaps-ui.md`. Nothing here
redefines them. Where this doc departs from one, it says so and why.

Design skills applied: `emil-design-eng`, for press feedback and for deciding what must not move because it repeats.
`awwwards` was not used, because this is a work screen.

**Precedence.** If this doc and the UX doc disagree about what happens, the UX doc wins and this doc is wrong. If they
disagree about how it looks, moves or reads, this doc wins.

**Before stage 3 ships anything**
1. **Q1.** Nothing in this spec reaches the live app before the owner answers Q1. If the answer is "change log first",
   the calendar ships with PR 12 or after it. Building may start now.
2. **The merge bug** is fixed on its own, first. This is the UX opening section's bug: the server puts back a field
   that a write leaves out. This spec does not depend on how it is fixed, because the forms here never clear a field by
   leaving it out (§7.4 step 6).
3. **Server rules from the UX doc** go to the backend builder:
   - refuse a change to a fill's `by` or `loggedAt` (a fill with no `loggedAt` may be given one, once);
   - accept `_deleted: false` on a `fuel` record from the three correcting roles (Put back, §8.2);
   - refuse a write to a removed fill unless that write sets `_deleted: false` itself. A correction made on a device
     that had not yet seen the removal then lands on that device's refused list, and the calendar shows it as
     "Not accepted by the server: {reason}" (§6.6 line 7). That is how the UX's "the fill must stay removed, and the
     person who corrected it must be told" holds when the two devices never meet before the server does.
   Each rule gets a server test that fails before the change is made.

**What has changed since this was written (22 Dec). Where it differs from the text below, this counts.**
1. **The owner's answers.** Q1 to Q5 as recommended (UX doc, section 8). On 22 Dec: the change log goes live before
   this; the supervisors and the crew manager do the clean-up, against the pump's bills; a past month's company bill may
   change, and the office tells that company. The first month is D8's.
2. **The server's rules are built** (contract 4.4, `test_fuel_corrections.py`). Who logged a fill and when are kept as
   stored, not refused, because the older apps send the whole of their copy. `fuel` and `def` are paired stores (contract
   4.7): a write puts right only the fields that differ from the copy it was made on, so section 7.4's step 6 holds on
   the server too. The merge bug is fixed: `doEditFill` writes `null`, `''` and `false`.
3. **The kit has moved on.** A third sheet now replaces the second one with its footer (`replaceTop`), asks about typing
   first, and the second one's content is gone. So a page (K1) is still what the calendar needs, but the first two reasons
   under "Why not the third-sheet rule" are the old kit's. K3 and K4 are done (`typed(ev)` in `kit.js`; `askFirst` in
   `desk.js`): their checks C14 and C15 are still wanted. A sheet is drawn over only when no press is down (`Kit.afterPress`), and what
   draws itself again uses `h.renew`.
4. **"Still arriving"** is `arriving(ctx, again)` in `next/screens/fleet.js`: its sentence, or null. The calendar uses it.
5. **The fill form takes a second Save for a reading out of order** (`judge()` in `entrySpec`); the correction form still
   has the tick, and gets the same rule (D16).
6. **Pictures of records** are asked for with `Kit.pic(address)` once that is on main. This feature draws none.
7. **One line is added to the correction form, the Remove question and Add**, because the office has to tell the company:
   when the fill's day, before or after the change, is in a month before this one, and its bus belongs to a company,
   `dcBill`: "This changes {company}'s bill for {month}. The office tells them." / "इससे {company} का {month} का बिल बदलेगा।
   ऑफ़िस उन्हें बताएगा।" Grey (`k-foot`), above Save. For Remove it is the last sentence of the body. A fill moved between
   two companies' buses names both, each on its own line.
8. Line numbers below are those of 18 Dec.

---

## 1. Floor, tokens, icons

### 1.1 The floor
- **Target.** Chrome 109 on Windows 7, some of it on Core 2 Duos. Every CSS block in this doc (§2.1, §6.13, §7.6)
  and the icon in §1.4 were extracted to files and run through `scripts/check-css-floor.sh` on 18 Dec at 13:47, after
  the last change to them, and it exited 0. With one nested rule added to the §6.13 block it exited 1. The script
  checks the Chrome 109 floor only. The house's other CSS rules (no hex, no `rgba()`, no `inset`) are
  checked by a file test per slice, as `test_next_s9.js` does for `company.css`; stage 3 adds one (C1). Those
  patterns, run over this doc's CSS blocks at the same time, found nothing, and every `var()` in them names a token
  that is in `tokens.css`.
- **CSS used.** Everything used is inside Chrome 109:
  - CSS grid (no subgrid), flex `gap`, `position: sticky`;
  - `:focus-visible`, `:lang(hi)`, `@media (pointer: fine)`;
  - `::before` overlays.
- **CSS rules this doc keeps.**
  - Hover is used only inside `@media (hover: hover) and (pointer: fine)`.
  - Offsets are written as `top/right/bottom/left`, never as the `inset` shorthand.
- **Motion.** Only `transform` and `opacity` move, with the kit's tokens. Colour changes are instant and never
  transitioned.
- **Icons.** Icons are inline SVG from `next/icons.js`. No word, label or toast contains an emoji.
- **Code.** No library and no polyfill. There is one new module, in the house IIFE style.

### 1.2 Tokens used (all from `next/tokens.css`)

| Token | Where |
|---|---|
| `--bg` | Sheet and page background (kit). A day without fills has no tile, so it shows `--bg`. On the desk, whose pane is `--surface`, the tile of a day with fills. |
| `--surface` | Tile of a day with fills, on the phone layout. The fill-before/after and trips panels (`.n4-fpanel`, existing). The desk's pane (desk.css). |
| `--fill` | Hover, with a mouse only, on day cells, month arrows, Earlier/Later and the page back row (`.k-pageback`). Put back pill (`.pf-pill`, existing). |
| `--fill-hover` | A day cell while it is pressed, on the phone layout and on the desk. |
| `--ink` | Month name, number of a day with fills, dots and counts, the 2px ring on the chosen day, arrows, Earlier/Later, page back row, focus ring (kit). |
| `--text-2` | Number of a day without fills, the month's figures line, row sub lines (kit), a removed fill's title. |
| `--text-3` | Weekday names, the km/l reason line, "Updated {ago}". |
| `--text-4` | A disabled arrow or a disabled Earlier/Later. |
| `--chevron` | A day that has not come yet. |
| `--action`, `--on-action` | Today: the date in a filled circle. |
| `--border` | Border of the tile of a day with fills. |
| `--red`, `--red-soft` | A marked day (tile, number, warning icon), "{n} days to check", a trip line that names a problem, the copy line, the refused line, Remove this fill (`.fl-danger`). |
| `--amber`, `--amber-soft` | The still-arriving note; "Logged … {n} d after the fill" (`.n4-late`, existing); "Saved after a reading warning". |
| `--hairline` | Footer border (kit, desk). |
| `--fs-10` | The count inside a day with 4 or more fills. |
| `--fs-11` | Weekday names. |
| `--fs-12` | Figures line, km/l reason, "Updated", trip names in the trips panel, row sub lines (kit). |
| `--fs-13` | Day numbers, the note, "{n} days to check", Earlier/Later, panel rows (`.n4-fp-r`). |
| `--fs-14` | Page back row. |
| `--fs-15` | The chosen day's heading. |
| `--fs-16` | Month name. |
| `--r-10` | Day tile, and the focus ring drawn on it. |
| `--r-12` | Still-arriving note (and `.n4-fpanel`, existing). |
| `--r-pill` | Earlier/Later, page back row, Put back pill. |
| `--r-full` | Month arrows, today's circle, dots. |
| `--hit` | Month arrows (44 x 44), the height of Earlier/Later and of the page back row, a day cell's height on touch. |
| `--d-press`, `--e-press` | Press scale of the month arrows and of Earlier/Later. |
| `--z-sheet`, `--z-sheet-2` | A page's layer is worked out from the layer of the entry it covers (K1). |

Line heights, letter spacing and spacing are written in px, as the kit writes them. `tokens.css` has no spacing
scale, and adding one for a single feature would leave two systems side by side. The values used are the kit's own
steps: 2, 3, 4, 6, 8, 10, 12, 14, 16 and 18 px.

### 1.3 Token changes
None. Every colour, size, radius, duration and layer above already exists.

### 1.4 New icon
Added to `next/icons.js` in the same form as its neighbours:
```js
calendar: [D, 1.8, '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>'],
```
It is used on the two "Diesel calendar" rows, at 17px in Kit.row's grey icon tile. Every other icon here already
exists:
- `back` and `chevron`: arrows, Earlier/Later, page back row;
- `warning`: marks;
- `clock`: still arriving;
- `plus`: Add;
- `lock`, `bus`: the locked and gone states.

---

## 2. Seams (stage 3 builds these first, each with a test)

### 2.1 Kit (`next/kit.js`, `next/kit.css`, `next/words.js`)

**K1. Pages.** `spec.page: true` asks the kit to draw the sheet *in the place of* the top sheet, rather than above it
as a new layer.
- **Drawn as** `.k-sheet.k-sheet-large.k-page`, with the same box as any large sheet. Top to bottom:
  - a back row, `<button type="button" class="k-pageback">` with the icon `back` at 16px and "Back to {x}";
  - the head (title and sub), with no close button and no grab bar;
  - the body;
  - the footer from `spec.actions`.
- **The back row.** {x} is the covered entry's `backAs` (K2), else its title as plain text.
- **Layer.** The page's `z-index` is the covered entry's computed `z-index` + 1. It has no scrim of its own, because
  the covered entry keeps its scrim, and it has no shadow.
- **The covered entry** gets `inert` and stays in the DOM untouched. When the page closes, its body, scroll position,
  listeners and state are as they were.
- **Opening** is instant: no transform and no opacity change. Focus goes to the page's title, as it does for a sheet.
- **Closing.**
  - Opening a page pushes one history entry.
  - Esc, the system Back, a tap on the scrim and the back row all close the top entry, which here is the page alone.
  - If something was typed on the page, the kit's "Discard this?" asks first, through the same `requestClose`.
- **Closing is instant**, in this order:
  1. the element is removed at once, without the 270ms timer;
  2. `inert` comes off the covered entry;
  3. focus goes back to the origin, if it is still in the DOM;
  4. `onClose` runs.
- **Shape.** A page cannot be dragged, has no detents and is always large.
- **Pages and the two-sheet limit.**
  - Pages do not count towards the limit, and a page can sit on another page.
  - A page asked for when nothing is open opens as a normal sheet.
  - A non-page sheet asked for while two sheets are open still follows today's third-sheet rule, applied to the top
    entry.
- **The handle.** Its `update` and `close` act on the page, and `Kit.sheet.top()` returns the page.
- **One change to existing behaviour.** A tap on the scrim closes the top entry. Today it closes the scrim's own entry.
  The two are the same thing until a page is on top.
- **What a page opens.** Nothing in this feature opens a non-page sheet from a page. The form's bus choice is drawn in
  place (§7.2), not with `Kit.picker`, which is a sheet and would meet the third-sheet rule.
- **Over a medium sheet** a page still draws large. In this feature every covered entry is already large.
- The desk ignores `page` (§2.2).

**Styles, added at the end of `next/kit.css`.** The back row takes the grab bar's place. Its arrow lines up with the
title's left edge (12px margin plus 10px padding is the head's 22px).
```css
/* K1 pages: drawn in the place of the top sheet, in its box. The covered sheet keeps its scrim and shadow. */
.k-sheet.k-page { box-shadow: none; transition: none; }
.k-pageback { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; align-self: flex-start; min-height: var(--hit); margin: 8px 0 0 12px; padding: 0 10px; border-radius: var(--r-pill); font-size: var(--fs-14); line-height: 18px; font-weight: 600; color: var(--ink); }
.k-pageback:active { opacity: 0.5; }
@media (hover: hover) and (pointer: fine) { .k-pageback:hover { background-color: var(--fill); } }
:lang(hi) .k-pageback { line-height: 22px; }
```
- Back row: 8px margin plus the 44px hit, 52px in all. It is where the 192px in §6.1 comes from.
- **Pressed:** `opacity: 0.5`, at once, with no transition, like the kit's other text controls (`.k-link`, `.k-tab`).
- **Focus:** the kit's 2px `--ink` ring at a 2px offset.
- **Reduced motion:** nothing to change, because the press is not a movement.

**K2. `backAs`.** A spec may carry `backAs`: the words that finish "Back to …" when something is drawn over it. The
kit's page back row and the desk's `dk-back` (`backLabelFor`) both use it, and fall back to the title. A new kit word,
`kitBackTo` "Back to {0}", is added; the desk keeps its own `dkBack`, which has the same text.

**K3. A search box does not make a sheet dirty.** The kit's `input` listener ignores events from `.k-search-in`.
Without this, closing the bus list after typing a number asks "Discard this?". The change is app-wide: every sheet
with a search box stops asking on close (D15).

**K5. `Kit.field` passes `min` and `max`** through to the input when they are given. The date fields use it (§7, §9).

### 2.2 Desk (`next/desk.js`)

**K4. Back asks before throwing away typing.**
- Each desk entry gets a `dirty` flag. `input` events inside the entry set it (K3's exception applies), and drawing the
  entry again clears it.
- `dkBack` on a dirty entry opens the same `Kit.dialog` the phone uses (`kitDiscardTitle`, `kitDiscardMsg`,
  `kitDiscard`, `kitKeepEditing`). Discard closes the entry; Keep editing leaves it.
- A click on a list row or a sidebar place still replaces the pane without asking, as today (D15).

`backLabelFor` uses `backAs` (K2).

**What the desk already does, and the calendar relies on.**
- An entry opened from inside the pane is pushed, with "Back to …" above it.
- When the entry above it closes, `showTop` paints the entry beneath from its stored `spec.body` and calls
  `spec.onOpen(handle)` again.
- So `dieselCal.onOpen` must take the new handle, wire its acts again (a later `Kit.on` replaces the earlier one) and
  draw from its own state. It must never draw from `spec.body`, and it must never reset that state.

### 2.3 App (`next/app.js`)

**A1. An early step for a write.**
- **The option.** `ctx.write(store, obj, opts)` takes an optional `opts.early`. When it is a function, it is called
  with the saved record right after `DB.put` resolves, before `Cache.load([store])`.
- **The promise** still resolves after the reload and the redraw, as today.
- **A late failure.** If `early` ran, a failure of the reload is logged to the console and not shown, because the
  record is saved.
- Without `opts`, nothing changes.
- **Why.** Measured, the reload is the slow part of a save (§14): 107-219 ms with 1,500 fills and 372-546 ms with
  6,000, at 6x CPU throttle. The calendar returns to the month from `early` and keeps an overlay (§6.10) until the
  cache catches up.
- **A removal** has no `ctx.write`. The calendar calls `DB.softDel('fuel', id)`, runs its early step, then calls
  `ctx.load(['fuel'])` and `ctx.redraw()`. That is the order `routes.js:243` already uses.

### 2.4 Exports and options
- **A2.** `NextJob.pickInto(h, o)` takes `o.backLabel` for its back row. The default stays "Back".
- **A3.** `NextToday.util.dateLine(ms)` is exported ("Monday, 14 December").
- **A4.** In `next/screens/fleet.js`:
  - `trips()` adds `prevId` to each trip: the fill whose reading the trip ran from;
  - each `fuelStats().check[i]` adds `at`: the `at` of the fill that closes the trip the row names;
  - `dayShort`, `loggedAt`, `loggedText`, `whoName`, `tripWhy`, `kmplText`, `tripsKmpl`, `monthStart` and `live` are
    exported. Today the module exports `trips`, `fuelStats`, `validateFill`, `placeAt`, `fillAt`, `lastInfo`,
    `nextInfo`, `noKmBox`, `fullBox` and `panelHtml`, and none of these.
- **A5.** `validateFill(v, c)` takes three more options. Each is off unless it is given.
  - `c.anyPast` drops the 31-day limit.
  - `c.minDay` refuses a day before it, with `dcDateMin`.
  - `c.lastAt` makes the lower-reading reason name that fill's day (`dcOdoLowerOn`), and `out.again` becomes
    `dcAgainLower`.
- **A6.** `NextBusAdmin` exports `lockedSpec`, `goneSpec` and `pendingBadge`.

### 2.5 Slots, controls and files

| What | Where | Value |
|---|---|---|
| New slot `fuelTop` | Drawn by `fuelBody` (fleet.js) in the "Last fill logged" group, after that row. When there is no last fill, it is a group of its own in the same place. | `{ cap: 'editFuelFill', sheet: 'dieselBus', title: dcTitle, icon: 'calendar', order: 10, control: 'cal-bus' }` |
| New `busTop` entry | Bus sheet, between Service (order 30) and Routes (order 40) | `{ cap: 'editFuelFill', sheet: 'dieselCal', title: dcTitle, icon: 'calendar', order: 35, control: 'cal-month', args: function (ctx, bus) { return { busId: bus.id }; } }` (ES5, as every `next/` file is) |
| New slot `fuelEditMore` | End of the correction form (§7.2) | PR 12 registers Show changes here. Nothing else does. |
| `dieselBus` | `App.defineSheet` | `{ editFuelFill: { id: 'cal-bus', where: 'sheet:dieselBus' } }` |
| `dieselCal` | `App.defineSheet` | `{ editFuelFill: { id: 'cal-month', where: 'sheet:dieselCal' }, money: { id: 'cal-rupees', where: 'sheet:dieselCal' } }` |
| `fuelEntry` | Its existing declaration gains | `editFuelFill: { id: 'cal-add', where: 'sheet:fuelEntry' }`. `cal-add` is the `data-control` of "Add a fill on this day" (§6.5). |
| Remove, Put back | Markup | `data-control="fuel-remove"` and `"fuel-putback"`. The sheet's `editFuelFill` covers them until Q4 gives them their own capability. |

**Files.**
- **New:** `next/sheets/dieselcal.js` (words prefix `dc`; registers `dieselBus`, `dieselCal` and both slot entries)
  and `next/sheets/dieselcal.css`. Both go into `next/index.html` after busadmin's files, and into `next/sw.js`'s
  list.
- **Changed:** `kit.js`, `kit.css`, `words.js`, `desk.js`, `app.js`, `icons.js`, `screens/fleet.js`,
  `screens/today.js`, `screens/jobcard.js`, `sheets/busadmin.js`, `sheets/busadmin.css`.

---

## 3. Paths: three sheets deep, never more than two on screen

| Way in | Sheet 1 | Sheet 2 | Pages, in the top sheet's place | Back from the month |
|---|---|---|---|---|
| Fuel place, then Diesel calendar | `dieselBus` | none | `dieselCal`, then a form | "Back to the bus list" |
| A row under Readings to check | `dieselCal` | none | a form | the close button, to the Fuel page |
| Bus sheet, then Diesel calendar | `bus` | `dieselCal` | a form | the close button, to the bus sheet |
| Fill history, a fill, Edit this fill | `fuelFill` | `fuelEdit` | Show changes (PR 12) | none |
| Desk, any of these | every step is pushed in the detail pane, with "Back to …" above its head | | | |

After a Save, a Remove or an Add, the form closes and the month is there, at the fill's day, whichever way the person
came in. On the desk the pane never empties.

**The rule this keeps.** A phone never draws more than two sheets at once (`saathi-next-ui.md` §4.13). A page is drawn
in the place of the top sheet, so the person sees one sheet replaced by another. That is what the third-sheet rule
intends.

**Why not the third-sheet rule as written (`h2.update`).** This was read in `kit.js` `openSheet`, not assumed.
1. It swaps the second sheet's body and title but not its footer, so the correction form would open without "Save
   the change" (`fuelEdit` keeps it in `spec.actions`).
2. Its handle's `close()` closes the second sheet. After a save the person would land on the bus sheet, not on the
   month, and the UX doc fixes "back on the same month" as behaviour.
3. The calendar's body, its scroll position and the chosen day are thrown away and cannot come back.

**Why not draw the form inside the calendar's own sheet,** with jobcard's `setFooter` and a back row, as `pickInto`
does for a list. It uses only what exists, and it was weighed first.
1. The forms wire `input`, `change` and `Kit.on` listeners on the sheet's element. Drawn into the calendar's sheet,
   they stay on it after the form is gone. Each correction would add another set, and the stale ones would query the
   next form's fields by the same ids.
2. A sheet has one "typed something" flag. After one correction, closing the calendar would ask "Discard this?" with
   nothing typed.
3. Esc and the system Back close the sheet entry, so they would close the whole calendar from inside a form.

A page has its own element, its own flag and its own history entry, so all three go away with it. K1 is the one
change to the kit this feature needs. Every other piece is an existing component: `Kit.search`, `group`, `row`,
`button`, `field`, `empty`, `error`, `skeleton`, `dialog`, `toast`, `shake`, `ago` and `on`. The month grid is the
one new component. It lives in `dieselcal.js` and `dieselcal.css`, not in the kit, because nothing else draws a
calendar.

**The swap is not animated.** This departs from M10, the 250ms crossfade when the second sheet's content is replaced.
- A clean-up is hundreds of corrections, each one two swaps, and a repeated action does not animate.
- The desk pane, where the owner and the supervisor do the same work, has never animated.
- The rule "nothing appears without a transition" meets the rule "a repeated action does not animate" here, and the
  second wins. What stops the swap reading as a jump: the page has the same box and the same head position as the
  sheet it covers, so only the words change, and the back row names where Back goes.
- If the owner wants M10 here, it is `opacity` only, over `--d-fast`. It adds about 300ms to each correction.

---

## 4. Ways in

### 4.1 Fuel place (Fleet, then Fuel; desk Fuel; the crew manager's Diesel tab)
- **Phone.** The row "Diesel calendar", with the `calendar` icon and a chevron, is the second row of the group under
  Log a fill, after "Last fill logged".
  - It has no sub and no count.
  - With no fill logged yet, it is the only row of a group in the same place.
  - The person reaches it without scrolling past a fleet list.
  - It is drawn only for holders of `editFuelFill` (slot `fuelTop`).
- **Tap.** Opens `dieselBus`, which grows out of the row (M3).
- **Desk.** The same row is in the list pane, and `dieselBus` opens in the detail pane.

### 4.2 Readings to check
- **For holders of `editFuelFill`,** each row's act becomes `n4Cal`, with args `{busId}|{at}`. A tap opens `dieselCal`
  `{ busId, at }` as a sheet growing out of the row (M3), at that month, with that day chosen.
- The row's title and sub stay as today: the registration and the reason.
- **Everyone else** keeps `n4Bus`, which opens the bus sheet.

### 4.3 Bus sheet
- A `busTop` row "Diesel calendar", with the `calendar` icon and a chevron, at order 35.
- A tap opens `dieselCal` `{ busId }` as the second sheet (M3), at this month, with today chosen.

---

## 5. `dieselBus`: which bus

**Spec**
- name `dieselBus`;
- title "Diesel calendar", sub "Choose the bus" (`n4FlPickBus`);
- large;
- `backAs` "the bus list".

Without `editFuelFill`, it is `lockedSpec("Diesel calendar")`.

**Phone, top to bottom**
1. `Kit.search({ id: 'dc-q', placeholder: 'Bus number' })`.
2. `<div id="dc-bl">`, which holds one `Kit.group` with a row for each live bus.
   - Each row is `Kit.row({ act: 'dcBus', args: busId, title: regNo, sub: model, chevron: true })`, for example
     "RJ14 PA 1023" with the sub "Volvo B11R". A bus with no model has no sub.
   - The rows are sorted by `regNo` with `localeCompare(b, undefined, { numeric: true })`.
   - It is the same list the fill form's bus picker shows (fleet.js:1335-1337), with no counts or figures added (UX §4).

**Search and keys**
- **Matching.** Matching works as in `Kit.picker`: lowercase, spaces taken out, the typed text anywhere in the
  registration.
- **Redraw.** Each `input` redraws `#dc-bl` only, so the caret stays where it is.
- **Enter.** When exactly one bus matches, Enter opens it.
- **Esc.** With text in the box, Esc clears the box and does not close the sheet. On an empty box, Esc closes the sheet
  (the kit).

**Focus**
- On open with a mouse (`pointer: fine`), focus goes to `#dc-q`. On touch it stays on the title, so no keyboard
  covers the list.
- Back from a bus's month, with a mouse: focus goes to `#dc-q` with its text selected, so the next number typed
  replaces it. On touch it goes to the bus row, the kit's origin.

**Tap a bus.** This opens `ctx.open('dieselCal', { busId, page: true }, row)`.

**Desk.** The same body is drawn in the detail pane. The month is pushed above it with "Back to the bus list".

| State | Drawn |
|---|---|
| Loading | `Kit.skeleton(3)` under the search, only if `buses` is not in the cache 150ms after open. Static. |
| No buses | `Kit.empty({ icon: 'bus', title: 'No buses yet' })` (`n4FlNoBuses`) |
| Nothing matches | One muted row: `No results for "{q}"` (`kitNoResults`) |
| One bus | One row |
| Too many | 200 rows, then "Show {n} more" (`n4FlMore`, 200 more a tap) |
| The buses could not be read | `Kit.error({ title: 'Could not load the buses', act: 'dcRetry' })` |
| Offline | Works as normal: the list is on the device |
| No permission | `lockedSpec` |

---

## 6. `dieselCal`: the bus's month

**Spec**
- name `dieselCal`;
- title the registration ("RJ14 PA 1023"), sub "Diesel calendar";
- large;
- `backAs` "the calendar";
- `page: !!args.page`.

**Args** are `{ busId, at, page }`. `at` picks the month and the day (§6.9). Without it, the calendar opens at this
month and today.

**Locked and gone.** Without `editFuelFill`, it is `lockedSpec`. For a bus that is not live, it is `goneSpec`. If the
bus goes while the calendar is open, the next draw shows `Kit.empty({ icon: 'bus', title: baGone })`.

### 6.1 Layout

**Phone (window under 600px wide): one column, top to bottom**
1. The still-arriving note, only while fills are still arriving.
2. The month block `.dc-cal`: month bar, figures line, km/l reason line, weekday row, grid, days-to-check row.
3. The day block `.dc-day`: the chosen day's heading, its fills, its removed fills, then "Add a fill on this day".
4. "Updated {ago}".

Items 2 and 3 sit in `.dc-wrap`.

**Window 600px and wider, phone layout.** This is the crew manager at the office PC, a tablet, and the owner below
1280px.
- The sheet is 600px wide, so `.dc-wrap` becomes two columns. The breakpoint is the width at which the sheet stops
  growing (`--phone-max`), so the body is always 556px when the two columns show: 280 + 16 + 260.
- The month block is 280px wide. It is sticky at the top of the body only when the window is also 600px tall or
  more. In a shorter window a stuck month would hide its own last row (Earlier and Later) behind the window's edge,
  so there it scrolls with the day.
- The day block sits beside it, 260px wide in a 600px sheet.
- The note and "Updated" span both columns.
- With a mouse (`pointer: fine`), a day cell is 36px tall instead of 44px.

**Desk (1280px and wider, owner and supervisor).** The same two columns are drawn in the detail pane. The pane is
wider, so the day column is wider: 296px at 1280px and 382px at 1366px (computed from desk.css: 220px sidebar,
400px list, 34px pane padding each side), less a scrollbar's width while the pane scrolls. Cells are 36px. The pane
is `--surface` (white), so a day with fills takes a `--bg` tile there instead of a white one (§6.3).

Measured on 18 Dec (method in §14). English is a month with a km/l. Hindi is a month without one, so the reason line
shows; that line adds 16px in English.

| Window | Columns | Cell | Month block height, English / Hindi | Day column |
|---|---|---|---|---|
| 360px, touch | one | 45 x 44 px | 404 / 428 px | 316 px (full width) |
| 1366px, mouse, 600px sheet | two | 40 x 36 px | 356 / 380 px | 260 px |

**The 620px-tall office window (UX §6).** These heights are computed from the CSS, not measured.
- **As a page.** The body starts 192px down: 74 for the sheet top, 52 for the back row, 52 for the title and sub, and
  14 for padding. That leaves 428px for a month block of at most 380px. The Hindi title is 6px taller, which leaves
  422px.
- **As a normal sheet** (from the bus sheet or Readings to check), the body starts 168px down and has 452px.
- **In the desk pane,** with "Back to the bus list" above the head, the body starts 128px down and has 492px.

So the whole month stays in view while the day's fills scroll beside it. Stage 3's test asserts this (§15, C6).

### 6.2 Month block

**Month bar** (`.dc-bar`): Month before, then the month name, then Month after.
- **Arrows.**
  - Each is `<button class="dc-arrow" data-act="dcMonth" data-args="-1">` (or `"1"`), 44 x 44.
  - The icons are `back` and `chevron` at 18px, with `aria-label` "Month before" and "Month after".
- **Month after** is `aria-disabled` in the current month, with `data-why` "The next month has not started."
- **Month before** is `aria-disabled` in the first month of the log (§6.8), with `data-why` "No fills were logged
  before June 2026."
- **Month name** (`<h3 class="dc-mn">`, under the sheet's `h2` title): the month's long name and the year, from
  `toLocaleDateString(locale, { month: 'long', year: 'numeric' })` in the locale that `fleet.js:1035` uses
  (`hi-IN` or `en-IN`). For example "December 2026", or "दिसंबर 2026".

**Figures line** (`<p class="dc-fig">`). It covers this bus, this month, live diesel fills only.
- **Format.** "14 fills · 2,310 L · 2.6 km/l · ₹2,13,480".
  - The rupees show only for `money`, in `<span data-control="cal-rupees">`.
  - One fill reads "1 fill".
- **km/l** is the sum of km divided by the sum of litres, over this bus's trips that close in this month and have a
  figure. These are the sums `tripsKmpl` makes, bounded at both ends of the month.
- **No such trip.** The line shows "km/l —", and `<p class="dc-why">` under it reads "No trip this month gives a
  km/l."
- **No fills.** The line reads "No fills in December", with no reason line.

**Weekday row** (`.dc-wk`, `aria-hidden`): Sun Mon Tue Wed Thu Fri Sat (`dcWd0`-`dcWd6`). Weeks start on Sunday.

**Grid** (`.dc-grid`, `role="group"`, `aria-label` the month name).
- It always has 6 rows of 7, so the block never changes height between months.
- Cells before the 1st and after the last day are `.dc-blank`: empty `<span>`s, not buttons.

**Days to check** (`.dc-chk`): text, then Earlier, then Later (§6.4).

**Live line.** A `.k-vh` `<p aria-live="polite">` closes the month block. 100ms after a draw that changed the month, it
is filled with "{month}. {figures line}", so a screen reader hears the new month while the arrows keep focus.

### 6.3 A day cell

The cell is `<button type="button" class="dc-d …" data-act="dcDay" data-args="2026-12-14" tabindex="0|-1"
aria-pressed aria-label>`. Inside it, in order:
- `<span class="dc-n">14</span>`;
- the dots or the count;
- the mark icon.

| Day | Classes | What shows | Tokens |
|---|---|---|---|
| No fill | `dc-d` | The number | `--text-2`, no tile |
| 1 to 3 fills | `+ dc-has` | The number in 600 weight, and one 4px dot per fill | Tile `--surface` (on the desk `--bg`), border `--border`, ink `--ink` |
| 4 or more fills | `+ dc-has` | The number, with the count under it (`dc-many`); "99+" from 100 | As above; count at `--fs-10` |
| Marked | `+ dc-mark` | As above in red, plus a 10px `warning` icon at the top right (`dc-w`) | Tile and border `--red-soft`; number, dots, count and icon `--red` |
| Chosen | `+ dc-sel`, `aria-pressed="true"` | A 2px ring inside the tile | `--ink` |
| Today | `+ dc-today`, `aria-current="date"` | The number in a 22px filled circle | `--action`, `--on-action` |
| Not come yet | `+ dc-off`, `aria-disabled="true"`, `data-why` "This day has not come yet." | The number only | `--chevron` |

**`aria-label`** is the date line, then the count, then the mark:
- "Monday, 14 December, 2 fills, to check";
- "Tuesday, 15 December, no fill";
- "Friday, 25 December, not yet".

**What tells a day with fills from one without,** in order of strength: the dots or the count, the number in 600
weight and `--ink` instead of regular `--text-2`, and the tile. The tile alone is faint on purpose. It is the house's
white-card-on-`--bg` contrast, and on the white desk pane it becomes a `--bg` tile so it is not lost.

**Feedback.**
- **Pressed.** The tile turns `--fill-hover` at once, with no transition.
- **Hover (mouse).** The tile turns `--fill`, except on a marked day or a day not come yet.
- **Focus.** The kit's 2px `--ink` ring, drawn inside the cell (offset -2px, radius `--r-10`).

**Tap.** A tap chooses the day (§6.9). A tap on a day not come yet runs the kit's `whyNot`: the cell shakes and a toast
says "This day has not come yet."

### 6.4 Days to check
- **Text** (`.dc-chk-t`). It counts the marked days of this month.
  - "3 days to check" or "1 day to check": a 14px `warning` icon, `--red`, 600 weight.
  - "No days to check": `--text-2`, regular weight, no icon (`dc-zero`).
- **Earlier and Later** (`.dc-step`, `data-act="dcJump"`, args -1 and 1).
  - The icon `back` at 14px comes before "Earlier", and "Later" comes before the icon `chevron` at 14px.
  - `aria-label`s: "Earlier day to check" and "Later day to check".
  - Each goes to the nearest marked day before or after the chosen day, in any month. The month changes with it.
  - With no marked day in that direction, the button is `aria-disabled`, with `data-why` "No other day to check."

### 6.5 The chosen day
1. **Heading** `<h3 class="dc-dh">`: the date line, "Monday, 14 December" (A3).
2. **Live diesel fills** of the day, oldest first, as one `Kit.group` of fill rows (§6.6). After 200 rows comes "Show
   {n} more" (`n4FlMore`, 200 more a tap).
3. **No fills:** one muted row, "No fill on this day". While fills are still arriving, it reads "Fills are still
   arriving. This day may not be empty." instead.
4. **Removed fills** of the day, if there are any (§6.7).
5. **Add:** `<div class="dc-add">` holding `Kit.button({ kind: 'secondary', icon: 'plus', label: 'Add a fill on this
   day', act: 'dcAdd', control: 'cal-add' })`. While fills are still arriving it is disabled, with the hint "Wait
   until all the fills have arrived."

After the wrap comes `<p class="dc-upd">Updated 2 min ago</p>`: `n4Updated` with `Kit.ago` of the last sync. It is
left out when there has been no sync.

### 6.6 A fill row

The row is `Kit.row({ act: 'dcFill', args: id, chevron: true, title, sub: { html } })`. The sub lines wrap instead
of ending in an ellipsis, because they carry facts: each line is `<span class="dc-l sh-wrap">`, the house's wrap
class (`sheets.css`, gaps-ui §3.6), so the kit's `.k-row-sub` is not overridden.

**Title:** litres, rupees, reading.
- "212.4 L · ₹19,540 · 4,53,634 km";
- with no reading: "180 L · ₹16,380 · no reading".

Every reader sees the fill's own rupees, as on Fill history (UX §5 item 17).

**Sub lines.** Each line is a `<span class="dc-l sh-wrap">`, in this order, and only when it applies.
1. **The trip it closes:** "Trip 548 km · 2.6 km/l". Without a figure, a dash and its reason (Odo rule 1), as
   "km/l — · {reason}":
   - in grey: "km/l — · First reading for this bus", "km/l — · No km reading on this fill", "km/l — · Old part
     fill, counted into the next trip";
   - in red (`.dc-bad`), with a 12px `warning` first:
     - "km/l — · Reading lower than on 2 Dec: 4,53,634 km" (it names the fill the trip ran from, `prevId`);
     - "km/l — · Reading did not move";
     - "km/l — · Does not fit: 1,920 km on 212.4 L".
2. **Part fill, pump, Where:** "Part fill · HP Sitapura · Ajmer Road depot". "Part fill" is left out when line 1
   already says part. The whole line is left out when all three are empty.
3. **Logged:** "Logged 14 Dec at 14:32 by Mohan" (`loggedText`). When the fill was typed a day or more late, the line
   ends ", 2 d after the fill" and is `--amber` (`.n4-late`).
4. **Changed:** "Changed 5 min ago by Ravi", when `updatedAt` is more than 10 minutes after the logged moment. "Who" is
   this person while the change is still waiting on this device, otherwise `_by`.
5. **Saved after a warning:** "Saved after a reading warning", in `--amber` (`.dc-warn`), when `odoBelowLast` or
   `odoAboveNext` holds a reading.
6. **Copy:** "Looks like a copy of another fill on this day", in red, with the icon.
7. **Sending:** "Not sent yet" while the fill waits on this device. When the server refused it: "Not accepted by the
   server: {reason}", in red, with the icon.

**Tap.** Opens the correction form for this fill (§7), as a page.

### 6.7 Removed fills

A second group under the day's fills, with the head "Removed", inside `<div class="dc-gone">`.
- **Row (no act).**
  - The title is the one in §6.6, struck through, 500 weight, `--text-2`.
  - The sub is "Removed 5 min ago by Ravi". "Who" is this person while the removal waits on this device, otherwise
    `_by`. While it waits, a second line says "Not sent yet". If the server refused it, the red line "Not accepted
    by the server: {reason}" follows (§8.3). Each line is `<span class="dc-l sh-wrap">`, as in §6.6.
- **Put back**, at the right: `<button class="pf-pill dc-put" data-act="dcPutBack" data-args="{id}"
  data-control="fuel-putback">Put back</button>`. The pill is 30px tall; `.dc-put::before` widens its tap area to
  44px.

The removed records come from `DB._rawAll('fuel')`, once each time the calendar opens, filtered to this bus and
`_deleted: true`. This is asynchronous: the group appears when they arrive, without motion. The read is the same
`getAll` as in §14, 107-219 ms at 6x with 1,500 fills. That is shorter than the time it takes to look at the month
and choose a day, so the group is normally in place before the person reaches "Add a fill on this day" below it.
Remove and Put back change the list in the calendar's own state, so returning from a form never reads it again.

The group sits inside `.dc-day`, after the live fills and before Add, as the UX orders them.

### 6.8 What makes a mark

A fill is marked, and its day with it, when any of these holds.
- **Trip reason.** Its trip's reason is `back` (lower than the fill it ran from), `same` (did not move) or `odd` (does
  not fit).
- **Copy.** It looks like a copy: another live fill of this bus on the same day has litres within 0.1 L of it, and
  either both have the same reading above 0 or neither has a reading. Both fills are marked.
- **Refused.** The server refused its last save (`Sync.refused()`), whether that save was a correction, an addition,
  a removal or a put back. A refused removal marks the day of the removed fill.

Not marked: part fills, fills without a reading, the bus's first reading, and the stored "saved after a warning" flags
(UX §5 item 6). Marks come from the readings as they stand now.

**The first month of the log.**
- It is the 1st of the month of the earliest live diesel fill in the store, fleet-wide. It is worked out once, when
  the calendar opens.
- With no fills at all, it is this month.
- This holds until Q3 names a month (D8).

### 6.9 Which day is chosen

| Event | Chosen day |
|---|---|
| Opened without `at` | Today, in the current month |
| Opened with `at` (Readings to check) | That fill's day |
| Month before or after, PageUp or PageDown | The first day of that month with a fill, else the 1st. In the current month, today. |
| Earlier or Later | The marked day it goes to |
| After a save, an addition or a put back | The day the fill now sits on, in its month |
| After a fill moves to another bus, or is removed | The same day |
| A tap, or an arrow key, on a day | That day |

Choosing a day draws the body again (§6.10). After a tap, `scrollIntoView({ block: 'nearest' })` brings the day's
heading into view, with no smooth scrolling. Nothing animates.

### 6.10 What a draw reads, and when it draws

**What a draw reads.** Every draw works from the bus's own fills alone (UX §6):
- this bus's live diesel fills: `ctx.rows('fuel')` with this `busId`, with the overlay laid on top;
- `trips()` over them, once;
- the copies;
- `Sync.refused()` and `Sync.pendingIds('fuel')`;
- the removed list (§6.7).

**The overlay.** A record saved from this calendar in this sitting is held by id until the cache catches up.
- A live record is held until the cache has that id with an `updatedAt` at least as new.
- A removal is held until the cache no longer has the id.
- While it is held:
  - a held record replaces the cached one;
  - a held removal hides the cached one;
  - a held record that is now on another bus leaves this bus.

**When it draws.**
- On open.
- On every act inside it.
- When a page above it closes (through the form's `onDone`, §7.4).
- When the desk paints it again (`onOpen`, §2.2).
- Once, when the fills finish arriving. While the note shows, the calendar checks every 2,000ms; the timer stops in
  `onClose`.

**When it does not draw.** It does not draw by itself when a sync lands, because a redraw under a person reading a day
moves what they are reading. "Updated {ago}" says how old the picture is, and the next act draws the new one.

**Focus survives a draw.** If focus was inside the body, it goes back to the element with the same `data-act` and
`data-args`. If that element is gone, focus goes to the chosen day's cell. Both use `preventScroll: true`.

### 6.11 States

| State | Drawn |
|---|---|
| Loading | `Kit.skeleton(3)`, only if `fuel` or `buses` is not in the cache 150ms after open. Static. |
| Fills still arriving (`root.Boot.replica().filling`, from `session.js:48`; read inside a `try`, the way `importxl.js:585` reads `.complete`) | The note `<p class="dc-note" role="status">` (icon `clock` 16, "Fills are still arriving. A day may look empty when it is not.") at the top. An empty day reads "Fills are still arriving. This day may not be empty." Add is disabled, with "Wait until all the fills have arrived." The calendar draws once more when arrival ends. |
| The fills could not be read (`Cache.unread()` lists `fuel` or `buses`) | `Kit.error({ title: 'Could not load the fills', act: 'dcRetry' })` and nothing else. Retry calls `ctx.load(['fuel', 'buses'])`, then draws. |
| Offline | Everything works. A save waits on this device, its row says "Not sent yet", and the toast says "Saved on this phone. It will send when there is a signal." "Updated {ago}" gives the picture's age. |
| Empty month | Figures line "No fills in December". Plain grid. The chosen day says "No fill on this day", with Add. |
| One fill | "1 fill · 212.4 L · km/l — …", and one row |
| Many fills on one day | The count in the cell ("99+" from 100); 200 rows on the day, then "Show {n} more" |
| A save the server refused | The day is marked. The row has the red line "Not accepted by the server: {reason}". The correction form opens with Send again and Discard my change (§7.2). |
| Changed or removed on another device | Shown at Save (§7.4). The calendar shows the cached state on its next draw. |
| No permission | `lockedSpec`: "You cannot open this" / "Ask the owner if you need it." |
| Bus not on the register | `goneSpec`: "This is not on the register any more" |
| No fills in the whole store | The first month of the log is this month, so both arrows are disabled, each with its own reason. |

### 6.12 Keyboard and focus
- **One tab stop.** The grid is one tab stop: the chosen day has `tabindex="0"`, every other day `-1`.
- **Keys on a day.**
  - Left and Right move a day; Up and Down move a week.
  - Home goes to the 1st. End goes to the last day, or today in the current month.
  - PageUp and PageDown go to the month before or after.
  - Each key chooses the day it lands on and moves focus there. Crossing the edge of the month changes the month.
  - A key that would land on a day not come yet, or before the first month of the log, does nothing.
- **Enter or Space** on the chosen day moves focus to its first fill row, or to Add when it has no fills.
- **Tab order:** Month before, Month after, the grid, Earlier, Later, the fill rows, Put back, Add, Show more.
- **On open,** with a mouse (`pointer: fine`), focus goes to the chosen day's cell, so the arrow keys work at once. On
  touch, the kit's focus on the title stays.
- **After a form closes,** focus goes to the fill's row on the redrawn day. After a removal it goes to that fill's Put
  back. After a move to another bus it goes to the day's cell.

### 6.13 Styles: `next/sheets/dieselcal.css`
```css
/* next/sheets/dieselcal.css: the diesel calendar (dieselBus, dieselCal). Prefix dc-. Tokens only. */
.dc-note { display: flex; align-items: flex-start; gap: 8px; margin: 0 0 12px; padding: 10px 12px; border-radius: var(--r-12); background-color: var(--amber-soft); font-size: var(--fs-13); line-height: 18px; color: var(--ink); }
.dc-note svg { flex-shrink: 0; margin-top: 1px; color: var(--amber); }
.dc-wrap { display: block; }
.dc-cal { min-width: 0; }
.dc-day { min-width: 0; }
.dc-bar { display: flex; align-items: center; gap: 4px; }
.dc-arrow { width: var(--hit); height: var(--hit); flex-shrink: 0; display: flex; align-items: center; justify-content: center; border-radius: var(--r-full); color: var(--ink); transition: transform var(--d-press) var(--e-press); }
.dc-arrow:active { transform: scale(0.94); }
.dc-arrow[aria-disabled="true"] { color: var(--text-4); cursor: default; }
.dc-arrow[aria-disabled="true"]:active { transform: none; }
.dc-mn { flex: 1; min-width: 0; margin: 0; text-align: center; font-size: var(--fs-16); line-height: 22px; font-weight: 600; letter-spacing: -0.2px; color: var(--ink); }
.dc-fig { margin: 2px 0 0; text-align: center; font-size: var(--fs-12); line-height: 16px; color: var(--text-2); font-variant-numeric: tabular-nums; }
.dc-why { margin: 0; text-align: center; font-size: var(--fs-12); line-height: 16px; color: var(--text-3); }
.dc-wk, .dc-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); }
.dc-wk { margin-top: 8px; }
.dc-wk span { height: 20px; overflow: hidden; text-align: center; font-size: var(--fs-11); line-height: 20px; font-weight: 600; color: var(--text-3); }
.dc-blank { height: var(--hit); }
.dc-d { position: relative; height: var(--hit); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; font-size: var(--fs-13); line-height: 16px; color: var(--text-2); font-variant-numeric: tabular-nums; }
.dc-d::before { content: ''; position: absolute; top: 2px; right: 2px; bottom: 2px; left: 2px; border: 1px solid transparent; border-radius: var(--r-10); }
.dc-n, .dc-dots, .dc-many { position: relative; }
.dc-d:focus-visible { outline-offset: -2px; border-radius: var(--r-10); }
.dc-d:active::before { background-color: var(--fill-hover); }
.dc-has::before { background-color: var(--surface); border-color: var(--border); }
.dc-has .dc-n { font-weight: 600; color: var(--ink); }
.dc-mark::before { background-color: var(--red-soft); border-color: var(--red-soft); }
.dc-mark .dc-n { color: var(--red); }
.dc-sel::before { box-shadow: inset 0 0 0 2px var(--ink); }
.dc-today .dc-n { width: 22px; height: 22px; border-radius: var(--r-full); background-color: var(--action); color: var(--on-action); line-height: 22px; text-align: center; }
.dc-off { color: var(--chevron); cursor: default; }
.dc-off:active::before { background-color: transparent; }
.dc-dots { display: flex; gap: 3px; height: 4px; }
.dc-dots i { width: 4px; height: 4px; border-radius: var(--r-full); background-color: var(--ink); }
.dc-mark .dc-dots i { background-color: var(--red); }
.dc-many { height: 10px; font-size: var(--fs-10); line-height: 10px; font-weight: 600; color: var(--ink); }
.dc-mark .dc-many { color: var(--red); }
.dc-w { position: absolute; top: 4px; right: 4px; display: flex; color: var(--red); }
.dc-chk { display: flex; align-items: center; gap: 4px; margin-top: 6px; }
.dc-chk-t { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; margin: 0; font-size: var(--fs-13); line-height: 18px; font-weight: 600; color: var(--red); }
.dc-chk-t svg { flex-shrink: 0; }
.dc-chk-t.dc-zero { font-weight: 400; color: var(--text-2); }
.dc-step { display: inline-flex; align-items: center; gap: 4px; flex-shrink: 0; min-height: var(--hit); padding: 0 10px; border-radius: var(--r-pill); font-size: var(--fs-13); line-height: 18px; font-weight: 500; color: var(--ink); white-space: nowrap; transition: transform var(--d-press) var(--e-press); }
.dc-step:active { transform: scale(0.97); }
.dc-step[aria-disabled="true"] { color: var(--text-4); cursor: default; }
.dc-step[aria-disabled="true"]:active { transform: none; }
.dc-dh { margin: 18px 2px 8px; font-size: var(--fs-15); line-height: 20px; font-weight: 600; color: var(--ink); }
.dc-l { display: block; }
.dc-bad { color: var(--red); }
.dc-bad svg { margin-right: 4px; vertical-align: -1px; }
.dc-warn { color: var(--amber); }
.dc-gone .k-row-title { font-weight: 500; color: var(--text-2); text-decoration: line-through; }
.dc-put { position: relative; }
.dc-put::before { content: ''; position: absolute; top: -7px; right: -4px; bottom: -7px; left: -4px; }
.dc-add { margin-top: 12px; }
.dc-upd { margin: 14px 4px 0; font-size: var(--fs-12); line-height: 16px; color: var(--text-3); }
@media (min-width: 600px) {
  .dc-wrap { display: grid; grid-template-columns: 280px minmax(0, 1fr); gap: 16px; align-items: start; }
  .dc-dh { margin-top: 12px; }
}
@media (min-width: 600px) and (min-height: 600px) { .dc-cal { position: sticky; top: 0; } }
@media (pointer: fine) { .dc-d, .dc-blank { height: 36px; } }
@media (hover: hover) and (pointer: fine) {
  .dc-d:not(.dc-off):not(.dc-mark):hover::before { background-color: var(--fill); }
  .dc-d:not(.dc-off):not(.dc-mark):active::before { background-color: var(--fill-hover); }
  .dc-arrow:not([aria-disabled="true"]):hover, .dc-step:not([aria-disabled="true"]):hover { background-color: var(--fill); }
}
.dk .dc-has:not(.dc-mark)::before { background-color: var(--bg); }
.dk .dc-has:not(.dc-mark):active::before { background-color: var(--fill-hover); }
:lang(hi) .dc-fig, :lang(hi) .dc-why, :lang(hi) .dc-upd { line-height: 20px; }
:lang(hi) .dc-note, :lang(hi) .dc-chk-t, :lang(hi) .dc-step { line-height: 22px; }
:lang(hi) .dc-mn, :lang(hi) .dc-dh { line-height: 24px; letter-spacing: 0; }
@media (prefers-reduced-motion: reduce) { .dc-arrow:active, .dc-step:active { transform: none; opacity: 0.7; } }
```

**Rules that look like mistakes and are not.**
- **The hover-press rule.** The pressed rule inside the hover query comes after the hover rule on purpose. Otherwise,
  with a mouse, the hover colour (`--fill`, lighter) would beat the press colour (`--fill-hover`, darker), and a press
  would show nothing.
- **Positioned contents.** `.dc-n`, `.dc-dots` and `.dc-many` are positioned so they paint above the `::before` tile.
  `.dc-w` is positioned absolutely.
- **The two `.dk` rules.** `:not(.dc-mark)` keeps a marked day red on the desk. The desk's own `:active` rule is there
  because `.dk .dc-has:not(.dc-mark)::before` outranks the plain `.dc-d:active::before`. With a mouse the hover query's
  rules outrank both, and a desk on a touch screen still gets a press.
- **Two media queries for the columns.** The grid needs only width. Sticking needs height as well (§6.1).
- **No `.k-row-sub` override.** The sub lines wrap through `sh-wrap` on each line (§6.6).

---

## 7. The correction form (`fuelEdit`, extended for diesel)

### 7.1 Which form, where
- **One form for every way in:**
  - from a fill on a day, as a page (`args.page`);
  - from Fill history (the fill sheet, then Edit this fill), as the second sheet, as today.
- **Spec.** Title "Edit this fill" (`baEditFill`), sub "Diesel". Args `{ kind, id, page, onDone }`.
- **Locked and gone.** Without `editFuelFill`, it is `lockedSpec`. When the fill is not live at open, it is `goneSpec`.
- **AdBlue** (`kind: 'def'`) keeps today's form, with one change. The tick "The last reading ({km} km) is wrong. Save
  mine." is gone for both kinds, and a lower reading is saved by tapping Save a second time (D16).

### 7.2 Body, top to bottom (phone; the desk pane draws the same)
1. **Pending badge:** `pendingBadge('fuel', id)` (existing).
2. **Refused block,** only when the server refused this fill's last save: `<div class="ba-refused">`.
   - `<p class="sh-err">Not accepted by the server: {reason}</p>`, then `.pf-pills` with two pills. `key` and
     `reason` are the entry of `Sync.refused()` whose `store` is `fuel` and whose `id` is this fill's.
   - "Send again" (`.pf-pill`): `Sync.retry(key)`, then the toast "Sent again".
   - "Discard my change" (`.pf-pill.pf-pill-red`), in order:
     1. it asks with `pfDiscardTitle` and `pfDiscardMsg`;
     2. it calls `Sync.discard(key)`;
     3. it shows the toast "Change discarded";
     4. the form closes, with `onDone({ kind: 'discarded' })`.
3. **Date and bus group,** one `<div class="k-group">`.
   - "Date of fill": `K.field({ id: 'n4-day', type: 'date', min: first day of the log, max: today })`, with the
     fill's day as its value.
   - "Bus": `Kit.row({ act: 'dcPickBus', title: 'Bus', right: reg, chevron: true })`. After a change, its sub reads
     "Was RJ14 PA 1023".
4. **Litres and amount group.** `sh-gap`, then the group: Litres (`n4-lit`), Amount (`n4-amt`).
5. **Neighbours panel** `<div class="n4-fpanel" id="dc-nb">`, with two `.n4-fp-r` rows.
   - "Fill before" | "2 Dec · 4,53,634 km".
   - "Fill after" | "9 Dec · 4,55,210 km".
   - "None" when there is no such fill.
   - A value turns red (`.n4-fp-red`) while the typed reading is out of order against it.
6. **Km reading:** `<div class="k-group ba-km">` holding "Km reading" (`n4-odo`, numeric). It is left out while
   "Odometer not working on this bus" is ticked, as today.
7. **The ticks:** "Odometer not working on this bus" (`noKmBox`), "Filled to full (needed for accurate km/l)"
   (`fullBox`).
8. **Trips panel** (§7.3), only while the change alters a trip.
9. **Pump and Where:** `sh-gap`, then the existing `fillExtra`.
10. **Facts,** as `<p class="sh-fact">` lines:
    - "Logged 14 Dec at 14:32 by Mohan";
    - "Changed 5 min ago by Ravi", under the same rule as §6.6.
11. **Slot:** `slotGroup('fuelEditMore', ctx, { kind, id, rec })`. This is PR 12's Show changes; the slot is empty
    until PR 12 registers it.
12. **Remove:** `sh-gap`, then a group with one row, "Remove this fill" (`.fl-danger`, `act: 'dcRemove'`, `control:
    'fuel-remove'`) (§8.1).

**Footer:** "Save the change" (word `baSaveChange`), the primary button busadmin's `primary()` draws with the act
`baSave`, and its hint (kit). On the desk it is the pane's action bar.

**Why this order.**
- The date and the bus are what the clean-up most often gets wrong, so they come first.
- The neighbours sit straight above the km field. With the phone keyboard up, the browser keeps the focused field
  above the keyboard, so the fill before and the fill after stay in view.
- The reason for a refused reading shows in the footer hint, which rides on top of the keyboard. That is the 11 Dec
  lesson (UX §6).
- Remove is last, and apart from Save.

**Choosing another bus.**
1. The Bus row keeps every typed value, as `editSpec`'s `redraw()` does.
2. It draws `NextJob.pickInto(h, { items, placeholder: 'Bus number', cap: 200, backLabel: 'Back to the fill', pick,
   back })` in the body. The items are the live buses, as in §5.
3. While the list shows, the footer is hidden (`hidden` on `.k-sheet-act`).
4. A pick, or Back, draws the form again, with the typed values put back and the footer shown.

### 7.3 Neighbours and trips

**Neighbours** (on both calendar forms, D7).
- **Which fills.** The nearest live diesel fill with a reading above 0 before this fill's place, and the nearest after
  it.
  - They are taken on the bus chosen in the form, with this fill left out.
  - "Before" and "after" are by `at`.
- **The place** is the typed date, put among that day's fills by the typed reading (`placeAt`). With no reading typed,
  it is the end of that day.
- **A fill that only changes its bus keeps its moment** (25 Dec 2026). A day somebody else gave it meanwhile stands, and
  a fill of six in the morning does not go behind one of nine. Only where it was logged on another day than its own is
  the moment not the pump's: there its reading finds its place among the other bus's fills of that day (`placeIn`).
- **Not the extremes.** The neighbours are not the highest reading before nor the lowest after (`lastInfo` and
  `nextInfo`). In a clean-up, a typo far back would otherwise be the reading every later fill is told it is below.

**The reading check** runs only when the reading, the date or the bus differs from the fill as it was opened. A
correction to the litres or the pump alone never meets an old warning.

**Trips panel.** It shows when at least one trip figure would change.
- **Head.** "Trips this changes", as a `.k-section` head.
- **Panel.** Then `<div class="n4-fpanel" id="dc-trips">` lists each trip that changes, oldest first, at most three.
- **Each trip:**
  - a `<p class="ba-tt">` naming it: "This fill's trip", "18 Dec trip", or, on the other bus, "18 Dec trip on RJ14 PB
    4567";
  - two `.n4-fp-r` rows: "Now" | "548 km · 2.6 km/l", and "After the change" | "512 km · 2.4 km/l".
- **A value** is the trip's km and km/l. When the trip has no figure it is the reason instead; when there is no trip
  it is "No trip".
- An "after" value that is a lower, did-not-move or does-not-fit reason is red.

It is worked out on every `input`: `trips()` over the bus's fills as stored, and again with the typed values put in.

### 7.4 Save

**Live checks while typing.** They show in the hint, in this order:
1. the date is not after today: "The date cannot be after today.";
2. the date is not before the first day of the log: "Pick a date from 1 Jun 2026 on.";
3. the litres are above 0;
4. the amount is a number, or empty (empty saves 0);
5. the reading is digits only; for diesel it is required, unless "Odometer not working" is ticked.

**An out-of-order reading.** This applies only when the reading, the date or the bus changed.
- **First tap.** The first tap on Save writes nothing.
  - The hint and a toast say "Reading is lower than the 2 Dec fill's (4,53,634 km) — tap Save again to record it", or
    "Reading is higher than the 9 Dec fill's (4,55,210 km) — tap Save again to record it".
  - The field's reason reads `dcOdoLowerOn` or `n4FlOdoHigherOn`, to match.
- **Second tap.** The second tap saves. One within 0.6 seconds of the first is the second half of a double tap, not an
  answer to what the first one asked, and does nothing (25 Dec 2026; the pump's own fill form too).
- **Disarming.** Any change to the reading, the date or the bus takes the armed second tap away. This is the fill
  form's rule (fleet.js:1271-1286).

**On a tap that saves**
1. The label becomes "Saving" and the button `aria-disabled`; further taps are ignored.
2. `ctx.load(['fuel', 'buses'])`, then `DB.get('fuel', id)`.
3. **The fill was removed elsewhere.** Nothing is written.
   - The red hint says "Ravi removed this fill 5 min ago. Your change was not saved." Who and when come from
     `DB._rawGet`; if they are unknown, it says "Someone".
   - Save stays disabled, and the person can only go back.
   - The calendar shows the fill under Removed.
4. **The fill changed since the form opened** (`updatedAt` differs). Nothing is written yet.
   - The hint says "Ravi changed this fill 5 min ago. It now says 205 L · ₹18,860 · 4,53,634 km · 14 Dec."
   - The label becomes "Save over it", and the next tap goes on.
   - The typed values stay as typed.
5. **Neighbours again.** They are worked out again from what the device now holds, because someone may have logged a
   fill at the pump. A reading that is now out of order arms the second tap, as above, without writing.
6. **The write** starts from the fresh record and sets on it only the fields this person changed: litres, cost,
   odometer, noKm, full, pump, place, the day and the bus.
   - When the day changed, `at` is placed again (`placeAt` on the target bus). When only the bus changed, `at` stays, or
     finds its place within its own day (§7.3).
   - When the day changed and the record has no `loggedAt`, `loggedAt` becomes the old `at`, once.
   - When the reading, the day or the bus changed, `odoBelowLast` and `odoAboveNext` are set to the neighbour's
     reading if this save went past that warning, and to `null` if it did not (D19).
   - A cleared value is written explicitly, as `false`, `''`, `0` or `null` according to the field's type. It is never
     cleared by deleting the key. Two places in today's code delete keys and change with this: `doEditFill` (`full`,
     `noKm`, `odoBelowLast`) and `applyFill`'s editing branch (`pump`, `place`, `lat`, `lng`), which writes
     `pump: ''`, `place: ''`, `lat: null` and `lng: null` instead. A ticked "Filled to full" writes `full: true`.
   - `by`, and `loggedAt` once it is set, are never touched.
7. **`ctx.write('fuel', rec, { early })`.** In `early`, in this order:
   1. the form closes (`h.close()`);
   2. `args.onDone({ kind: 'saved', rec })` runs;
   3. the toast shows:
      - offline: "Saved on this phone. It will send when there is a signal.";
      - otherwise, when the bus changed: "Fill moved to RJ14 PB 4567";
      - otherwise: "Fill corrected".
8. **A failure before `early`:** the label comes back, taps work again, and the toast says "Not saved. Try again."

**What the calendar does with `onDone`.**
1. It puts the record in the overlay.
2. It moves to the fill's month and day. When the fill left the bus, it stays where it is.
3. It draws.
4. It places focus (§6.12).

On the desk, the pane's `showTop` has already drawn it once from `onOpen`. The second draw happens in the same task,
so only one frame is painted.

### 7.5 States

| State | Drawn |
|---|---|
| Loading | None. The form opens from the record already in the cache, so it draws at once. The only wait is Save's own re-read (Working). |
| Opened | Values as stored; Save enabled; no hint |
| Typing | Live hint; the neighbours and the trips follow every input; nothing animates |
| Out of order | First tap: hint and toast, no write. Second tap saves. |
| Working | "Saving", disabled |
| The fill is gone when the form opens | `goneSpec`: "This is not on the register any more" |
| A save that fails on this device | §7.4 step 8: the label comes back, the toast says "Not saved. Try again.", and what was typed stays |
| Changed on another device | §7.4 step 4 |
| Removed on another device | §7.4 step 3 |
| Refused earlier | The refused block at the top |
| Offline | Saves on the device; the toast says so; the calendar row shows "Not sent yet" |
| Closing after typing | "Discard this?" (the kit on the phone, K4 on the desk) |
| Bus list in the form: one bus, or many | One row; or the first 200, then the muted row "Type to narrow the list" (`pickView` with `cap: 200`, `flJTypeToNarrow`, as it draws today). The fleet is about 100 buses, so the cap is a guard, not a page. |
| Bus list in the form: nothing matches | One muted row, `No results for "{q}"`, as `pickInto` draws today |
| No neighbour on one side | That row of the neighbours panel reads "None", and nothing on that side can be out of order |
| No permission | `lockedSpec` |

### 7.6 Styles: additions to `next/sheets/busadmin.css`
```css
.ba-km { margin-top: 10px; }
.ba-tt { margin: 10px 0 2px; font-size: var(--fs-12); line-height: 16px; font-weight: 600; color: var(--ink); }
.ba-tt:first-child { margin-top: 0; }
.ba-refused { margin-bottom: 12px; }
.ba-refused .pf-pills { margin-top: 8px; }
.ba-refused .pf-pill { position: relative; }
.ba-refused .pf-pill::before { content: ''; position: absolute; top: -7px; right: -4px; bottom: -7px; left: -4px; }
:lang(hi) .ba-tt { line-height: 20px; }
```

---

## 8. Remove and Put back

### 8.1 Remove
"Remove this fill" opens `Kit.dialog({ danger: true })`.
- **Title:** "Remove this fill?"
- **Body,** in one paragraph: "RJ14 PA 1023, 14 Dec: 212.4 L at 4,53,634 km. Logged 14 Dec at 14:32 by Mohan. It
  leaves this bus's figures, Money and the company bill. The 18 Dec trip becomes 1,060 km on 412.4 L. You can put it
  back."
  - A fill with no reading opens with "RJ14 PA 1023, 14 Dec: 180 L, no reading."
  - If the next trip has no figure after the removal: "The 18 Dec trip will have no km/l."
  - With no later fill on the bus, that sentence is left out.
  - It is worked out when the dialog opens, with `trips()` over the bus's fills without this one.
- **Buttons,** safe first: "Keep it", then "Remove" (red). Focus starts on Keep it, and Esc means Keep it (kit).
- **Remove,** in order:
  1. `DB.softDel('fuel', id)`;
  2. the form closes and `onDone({ kind: 'removed', rec })` runs. The calendar adds the fill to Removed and to the
     overlay, stays on the day, and puts focus on its Put back;
  3. the toast says "Fill removed" ("Saved on this phone…" when offline);
  4. `ctx.load(['fuel'])` and `ctx.redraw()`.
- **A failure:** the toast says "Not saved. Try again." and the form stays open.

### 8.2 Put back
There is no question: Put back undoes an act that was already confirmed, and Remove undoes it in turn.
1. On tap, the label becomes "Putting back" and the pill `aria-disabled`.
2. `ctx.write('fuel', Object.assign({}, removedRec, { _deleted: false }), { early })`. `_deleted` is written as
   `false`, not deleted, because the server's merge would bring `true` back.
3. In `early`:
   - the record leaves Removed and joins the overlay;
   - the day is drawn, marked again if its reading no longer fits;
   - focus goes to its row;
   - the toast says "Fill put back".
4. **A failure:** the label comes back and the toast says "Not saved. Try again."

### 8.3 States

| State | Drawn |
|---|---|
| Asking | The dialog. Focus on "Keep it". The form stays beneath it, as typed. |
| Removing | Nothing to wait for. `softDel` is one local write (2-5 ms at 6x, §14; 6-9 ms in the first measurement), then the form closes. |
| Removed, waiting on this device | The removed row's sub has a second line, "Not sent yet" (`Sync.pendingIds('fuel')` holds its id). The toast said "Saved on this phone. It will send when there is a signal." |
| A removal or a put back the server refused | The row, removed or live, carries the red line "Not accepted by the server: {reason}", and its day is marked (§6.8). Put back stays on a removed row. |
| Putting back | "Putting back", `aria-disabled`; a second tap does nothing |
| A failure on this device | The toast says "Not saved. Try again."; the form stays open, or the pill gets its label back |
| No permission | Not drawn: only holders of `editFuelFill` reach the calendar, and the form checks again (`lockedSpec`) |

---

## 9. Add a fill on this day (`fuelEntry`, `from: 'calendar'`)

The call is `ctx.open('fuelEntry', { from: 'calendar', busId, day: '2026-12-14', page: true, onDone })`. Without
`editFuelFill`, it is `lockedSpec`.

It is the form everyone uses, in its usual order. These differences apply on this path only.
- **Kind.** There is no Diesel / AdBlue choice: the fill is diesel.
- **Bus.** A fixed row, with no chevron (D11).
- **Date of fill.**
  - It is set to the day and can be changed, with `min` the first day of the log and `max` today.
  - The 31-day limit is lifted (`validateFill` `anyPast`, `minDay`).
- **Km reading.** The label is "Km reading", not "Odometer now (km)" (D21).
  - It is filled in from the latest fill with a reading on or before that day, by time, so only the digits that moved
    need typing.
- **Live panel.** The live panel (last fill, run since it, this tank) works from that day's neighbours (§7.3).
- **Save.** As today, with a second tap for a reading out of order against the neighbours, through `ctx.write(…, {
  early })`.
  - The page closes and `onDone({ kind: 'added', rec })` runs.
  - The toast says "Saved" (`n4FlSaved`); offline, it is the phone line.
- **The store's line** under the date is not drawn here; only the store ever sees it.

| State | Drawn |
|---|---|
| Loading | The form draws at once. The pump list, the reading and the live panel fill in when `fuel` is loaded, through the form's own `ctx.load(['fuel'])`, as today. |
| Fills still arriving | Not reached: Add is disabled on the calendar until they have arrived (D10). |
| No earlier reading for this bus | The km field is empty, and the live panel says "First fill for this bus — km/l starts from the next one." (`n4FlPnFirst`, existing). |
| Out of order | First tap: the hint and the toast name the other fill and its day; nothing is written. Second tap saves. |
| Working | "Saving" (`n4FlSaving`), disabled |
| Offline | Saves on the device; the toast says so; the new row on the day says "Not sent yet" |
| A failure on this device | "Could not save. Try again." (`n4FlSaveFailed`, existing); what was typed stays |
| Closing after typing | "Discard this?" |
| No permission | `lockedSpec` |

---

## 10. The store's line, and the fill sheet

**Store** (Counter, then Log diesel). `baNoEdit` changes in place.
- English: "A saved fill cannot be changed. Ask the crew manager or a supervisor to correct it."
- Hindi: "सहेजी गई फ़िल बदली नहीं जा सकती। ठीक करवाने के लिए क्रू मैनेजर या सुपरवाइज़र से कहें।"

Nothing else changes for the store.

**Fill sheet** (`fuelFill`, from Fill history). Its rows are unchanged. It gains one behaviour (D17).
- It passes `onDone` to Edit this fill through the slot record, `{ kind, id, rec, onDone }`, and `fillActions`'
  `args` passes it on.
- **After a save,** it draws its rows again from the saved record: the bus's fills from the cache, with the saved
  record in place of its old copy.
- **After a removal,** it closes.
- **Why.** Today it keeps the old figures after a correction. Now that the date and the bus can change, it would show
  a fill on the wrong day or the wrong bus.

---

## 11. Interaction

Rules for every row of this table:
- **Focus** is the kit's 2px `--ink` ring (`outline-offset: 2px`), drawn inside a group (`-2px`).
- **A disabled control** is `aria-disabled`, never the `disabled` attribute. A tap on it shakes it and toasts its
  reason (`whyNot` reads `data-why`, or the hint).

| Control | What it does | Pressed | Disabled when (the reason shown) | While working |
|---|---|---|---|---|
| "Diesel calendar" row (Fuel place, bus sheet) | Opens the bus list, or this bus's month | Kit row overlay (M2) | Never: it is not drawn without `editFuelFill` | Nothing to wait for |
| Readings to check row | Opens the month at that trip's day | M2 | Never | Nothing to wait for |
| Bus number search | Narrows the bus list on each keystroke | None (a field) | Never | Nothing to wait for |
| Bus row (bus list) | Opens its month as a page | M2 | Never | Nothing to wait for |
| "Back to …" (page) | Closes the page; asks first if something was typed | `opacity: 0.5`, instant | Never | Nothing to wait for |
| Month before / after | Changes the month | `scale(0.94)`, `--d-press` | First month of the log; current month | Nothing to wait for (B3) |
| Day cell | Chooses the day | Tile `--fill-hover`, instant | Day not come yet | Nothing to wait for (B3) |
| Earlier / Later | Goes to the nearest marked day | `scale(0.97)` | No marked day that way | Nothing to wait for |
| Fill row | Opens the correction form as a page | M2 | Never | Nothing to wait for |
| Put back | Writes the fill back | `scale(0.97)` (`.pf-pill`) | While it is working | "Putting back", disabled |
| Add a fill on this day | Opens the fill form as a page | `scale(0.97)` (`.k-btn`) | Fills still arriving: "Wait until all the fills have arrived." | Nothing to wait for |
| Show {n} more | Adds 200 rows | `scale(0.97)` (`.k-btn`) | Never | Nothing to wait for |
| Date of fill | Sets the day | Native | Never; out of range is refused at Save | Nothing to wait for |
| Bus row (form) | Shows the bus list inside the form | M2 | Never | Nothing to wait for |
| "Back to the fill" (bus list in the form) | Returns to the form, values kept | `.fl-backrow`, as in jobcard | Never | Nothing to wait for |
| Litres, Amount, Km reading | Typed values; the hint, neighbours and trips follow | None (fields) | Km reading is hidden while "Odometer not working" is ticked | Nothing to wait for |
| The two ticks | As today | Native | Never | Nothing to wait for |
| Remove this fill | Asks the question | M2 | Never | The dialog is up |
| Keep it / Remove (dialog) | Closes the dialog / removes | Kit dialog buttons | Never; focus starts on Keep it | Removing: the toast follows the write |
| Save the change | §7.4 | `scale(0.97)` | Invalid form: hint (red), shake on tap | "Saving", then "Save over it" when stale |
| Send again / Discard my change | §7.2 | `scale(0.97)` (`.pf-pill`) | Never | Toast when done |

---

## 12. Motion

| What moves | Property | Duration, easing | Why it moves |
|---|---|---|---|
| `dieselBus`, or `dieselCal` as a sheet, opening | Kit M3 (from the row), else M4 | `--d-sheet` `--e-sheet`; opacity `--d-fast` `--e-out` | Ties the sheet to the row it came from. Once per sitting (bus list) or once per bus (from the bus sheet), never once per correction. |
| The same, closing | Kit M7 | `--d-exit` `--e-sheet` | Goes back where it came from. |
| Month arrows, pressed | `transform: scale(0.94)` | `--d-press` `--e-press` | On a slow PC a press must show at once, or it reads as broken. |
| Earlier/Later, Put back, Add, Save, pills, pressed | `transform: scale(0.97)` (kit M1) | `--d-press` `--e-press` | As above. |
| Rows, pressed | Kit M2 overlay | Instant in, `--d-release` out | As above. |
| Remove question | Kit M21 | `--d-base` in, `--d-fast` out | A rare, serious question. |
| Toasts | Kit M20 | `--d-base` in, `--d-fast` out | A confirmation must be seen when it arrives. |
| A disabled control, tapped | Kit shake (`.k-shake`) | `--d-shake` | Says "not now" where the eye already is; the toast says why. |

**Never animated.** These repeat, or are driven from the keyboard, or both:
- the page swap, opening and closing;
- month and day changes, and Earlier/Later jumps;
- every keyboard move;
- the figures, dots and counts;
- the Removed group arriving, and the bus list filtering;
- the neighbours and trips panels as the person types;
- the note appearing or going;
- label changes ("Saving", "Save over it", "Putting back");
- scrolling a day into view (no smooth scroll);
- the press on a day cell, which is an instant colour change.

**Reduced motion.** The kit's rules apply: presses become `opacity: 0.7` with no scale (`.dc-arrow` and `.dc-step` are
added to that rule in `dieselcal.css`), and sheets use opacity only. K1 adds nothing here. `.k-pageback` already
presses with opacity alone, and `.k-sheet.k-page { transition: none; }` outranks the kit's reduced-motion
`.k-sheet { transition: opacity … }`, so a page stays instant with reduced motion too.

**One departure from the house table:** M10 is not used for pages (§3).

---

## 13. Copy

Plain English for a reader in a hurry, no exclamation marks, and every new word in Hindi. Hindi treats "फ़िल" as
feminine throughout, as `fleet.js` does (`n4FlTripPart`: "पुरानी आंशिक फ़िल, अगले ट्रिप में गिनी गई").

### 13.1 New words
All of these are in `dieselcal.js` with the prefix `dc`, except `kitBackTo`, which goes in `words.js`.

| Id | English | Hindi |
|---|---|---|
| dcTitle | Diesel calendar | डीज़ल कैलेंडर |
| dcSearch | Bus number | बस नंबर |
| dcBackList | the bus list | बस सूची |
| dcBackCal | the calendar | कैलेंडर |
| kitBackTo | Back to {0} | {0} पर वापस |
| dcMonthBefore | Month before | पिछला महीना |
| dcMonthAfter | Month after | अगला महीना |
| dcNotStarted | The next month has not started. | अगला महीना अभी शुरू नहीं हुआ। |
| dcLogStart | No fills were logged before {0}. | {0} से पहले कोई फ़िल दर्ज नहीं हुई। |
| dcFills | {0} fills | {0} फ़िल |
| dcFill1 | 1 fill | 1 फ़िल |
| dcKmplDash | km/l — | किमी/ली — |
| dcKmplNone | No trip this month gives a km/l. | इस महीने किसी ट्रिप से किमी/ली नहीं बनता। |
| dcNoFills | No fills in {0} | {0} में कोई फ़िल नहीं |
| dcWd0 … dcWd6 | Sun, Mon, Tue, Wed, Thu, Fri, Sat | रवि, सोम, मंगल, बुध, गुरु, शुक्र, शनि |
| dcCellNone | no fill | कोई फ़िल नहीं |
| dcCellTo | to check | जाँचना है |
| dcCellFuture | not yet | अभी नहीं |
| dcNotYet | This day has not come yet. | यह दिन अभी आया नहीं है। |
| dcCheckN | {0} days to check | जाँचने लायक {0} दिन |
| dcCheck1 | 1 day to check | जाँचने लायक 1 दिन |
| dcCheck0 | No days to check | जाँचने लायक कोई दिन नहीं |
| dcEarlier | Earlier | पहले |
| dcLater | Later | बाद में |
| dcEarlierA | Earlier day to check | पहले का जाँचने लायक दिन |
| dcLaterA | Later day to check | बाद का जाँचने लायक दिन |
| dcNoOther | No other day to check. | जाँचने लायक कोई और दिन नहीं। |
| dcArriving | Fills are still arriving. A day may look empty when it is not. | फ़िल अभी आ रही हैं। कोई दिन खाली दिख सकता है, जबकि वह खाली नहीं है। |
| dcNoFill | No fill on this day | इस दिन कोई फ़िल नहीं |
| dcMaybe | Fills are still arriving. This day may not be empty. | फ़िल अभी आ रही हैं। हो सकता है यह दिन खाली न हो। |
| dcAdd | Add a fill on this day | इस दिन फ़िल जोड़ें |
| dcWaitAll | Wait until all the fills have arrived. | सारी फ़िल आने तक रुकें। |
| dcNoReading | no reading | रीडिंग नहीं |
| dcTrip | Trip {0} | ट्रिप {0} |
| dcLower | Reading lower than on {0}: {1} km | रीडिंग {0} की {1} किमी से कम |
| dcCopy | Looks like a copy of another fill on this day | इस दिन की दूसरी फ़िल की नकल जैसी लगती है |
| dcChanged | Changed {0} by {1} | {0} {1} ने बदली |
| dcPastWarn | Saved after a reading warning | रीडिंग की चेतावनी के बाद भी सहेजी गई |
| dcRefused | Not accepted by the server: {0} | सर्वर ने नहीं ली: {0} |
| dcRemovedHead | Removed | हटाई गई |
| dcRemovedBy | Removed {0} by {1} | {0} {1} ने हटाई |
| dcPutBack | Put back | वापस लाएँ |
| dcPuttingBack | Putting back | वापस ला रहे हैं |
| dcPutBackDone | Fill put back | फ़िल वापस आ गई |
| dcLoadErr | Could not load the fills | फ़िल लोड नहीं हो सकीं |
| dcLoadBuses | Could not load the buses | बसें लोड नहीं हो सकीं |
| dcKm | Km reading | किमी रीडिंग |
| dcBefore | Fill before | पहले की फ़िल |
| dcAfter | Fill after | बाद की फ़िल |
| dcNone | None | कोई नहीं |
| dcTrips | Trips this changes | इससे बदलने वाले ट्रिप |
| dcThisTrip | This fill's trip | इस फ़िल का ट्रिप |
| dcTripOf | {0} trip | {0} का ट्रिप |
| dcTripOn | {0} trip on {1} | {1} पर {0} का ट्रिप |
| dcNowV | Now | अभी |
| dcThenV | After the change | बदलाव के बाद |
| dcNoTrip | No trip | कोई ट्रिप नहीं |
| dcRemove | Remove this fill | यह फ़िल हटाएँ |
| dcDateMin | Pick a date from {0} on. | {0} या उसके बाद की तारीख चुनें। |
| dcOdoLowerOn | This is lower than the {1} fill's reading, {0} km. If this fill came before {1}, put that date above. | यह {1} की फ़िल की रीडिंग {0} किमी से कम है। अगर यह फ़िल {1} से पहले की है, तो ऊपर वह तारीख डालें। |
| dcAgainLower | Reading is lower than the {1} fill's ({0} km) — tap Save again to record it | रीडिंग {1} की फ़िल ({0} किमी) से कम है — दर्ज करने के लिए फिर से सहेजें दबाइए |
| dcStale | {0} changed this fill {1}. It now says {2}. | {0} ने यह फ़िल {1} बदली। अब इसमें है: {2}। |
| dcSaveOver | Save over it | उसके ऊपर सहेजें |
| dcGone | {0} removed this fill {1}. Your change was not saved. | {0} ने यह फ़िल {1} हटा दी। आपका बदलाव सहेजा नहीं गया। |
| dcSomeone | Someone | किसी |
| dcMoved | Fill moved to {0} | फ़िल {0} में चली गई |
| dcWas | Was {0} | पहले {0} |
| dcBackFix | Back to the fill | फ़िल पर वापस |
| dcSendAgain | Send again | फिर से भेजें |
| dcDiscard | Discard my change | मेरा बदलाव छोड़ें |
| dcDiscarded | Change discarded | बदलाव छोड़ दिया |
| dcRemoveQ | Remove this fill? | यह फ़िल हटाएँ? |
| dcRemoveWhat | {0}, {1}: {2} L at {3} km. | {0}, {1}: {3} किमी पर {2} ली। |
| dcRemoveWhatNo | {0}, {1}: {2} L, no reading. | {0}, {1}: {2} ली, रीडिंग नहीं। |
| dcRemoveFx | It leaves this bus's figures, Money and the company bill. | यह इस बस के हिसाब, पैसा और कंपनी के बिल से हट जाएगी। |
| dcRemoveNext | The {0} trip becomes {1} km on {2} L. | {0} का ट्रिप {2} ली पर {1} किमी हो जाएगा। |
| dcRemoveNoNext | The {0} trip will have no km/l. | {0} के ट्रिप का किमी/ली नहीं बनेगा। |
| dcRemoveBack | You can put it back. | आप इसे वापस ला सकते हैं। |
| dcKeep | Keep it | रहने दें |
| dcRemoved | Fill removed | फ़िल हटा दी गई |

**How the placeholders are filled.**
- Day: `dayShort` ("14 Dec").
- Month: the month's long name and the year.
- Time ago: `Kit.ago` ("5 min ago", "yesterday at 14:32", "14 Dec at 14:32").
- Who: `whoName`.
- Numbers: Indian grouping (`group`, `rupees`).

### 13.2 Words reused, unchanged

| Where | Ids |
|---|---|
| `fleet.js` | `n4FlPickBus`, `n4FlNoBuses`, `n4FlMore`, `n4FlLitresV`, `n4FlKmpl`, `n4FlTripKm`, `n4FlTripNoPrev`, `n4FlTripNoOdo`, `n4FlTripPart`, `n4FlTripSame`, `n4FlTripOdd`, `n4FlPartFill`, `n4FlLoggedLine`, `n4FlLoggedLate`, `n4FlDiesel`, `n4FlFillTitle`, `n4FlFillDate`, `n4FlBusField`, `n4FlLitres`, `n4FlAmount`, `n4FlNoKm`, `n4FlFull`, `n4FlDateFuture`, `n4FlNeedLitres`, `n4FlNeedRupees`, `n4FlNeedKm`, `n4FlOdoDigits`, `n4FlOdoHigherOn`, `n4FlAgainHigher`, `n4FlAgainLower` (AdBlue), `n4FlSaved` |
| `today.js` | `n4Updated` |
| `busadmin.js` | `baEditFill`, `baSaveChange`, `baSaving`, `baNotSaved`, `baSavedPhone`, `baUnsent`, `baRemoveOk`, `baNoOpen`, `baNoOpenSub`, `baGone` |
| `profile.js` | `pfSentAgain`, `pfDiscardTitle`, `pfDiscardMsg` |
| `words.js` | `kitNoResults`, `kitDiscardTitle`, `kitDiscardMsg`, `kitDiscard`, `kitKeepEditing`, `kitTapRetry`, `kitLoading` |

### 13.3 Words changed

| Id | Change | Why |
|---|---|---|
| `baNoEdit` | English and Hindi as in §10 | The old line told the store to add a correcting fill. That doubles the litres. |
| `baFixed` | Hindi only: "फ़िल ठीक हो गई" (was "…हो गया") | It is the toast after every correction here; one gender for फ़िल across the flow |

### 13.4 Hindi at 360px (measured)
- **Method.** The calendar draw, with every Hindi word above and the §6.13 stylesheet, was measured in headless Chrome
  on 18 Dec at 13:43 (method in §14).
- **What was checked.** For every element inside the calendar body, `scrollWidth <= clientWidth + 1`, and that the
  body does not scroll sideways.
- **Results:**
  - 360px window, touch (316px wide inside the sheet): no overflow and no cut text. The month block is 428px tall
    (English 404px). The days-to-check row is 316px wide.
  - 1366px window, mouse, 600px sheet in two columns: no overflow and no cut text. The month block is 380px (English
    356px), and the days-to-check row 280px.
  - The Hindi month is 24px taller than the English one in both. The Hindi run's month has no km/l, so its reason
    line shows (16px in English, §6.1), and Hindi lines are taller.
  - Two boxes the harness also drew are not real screens and are left out: a 600px box in a 360px window, and a 316px
    box in a 1366px window (which overflows by 32px, because the 600px media query reads the window, not the box).
- **The fix the check forced.** In the first measurement a removed fill's sub line was cut by the kit's `nowrap`
  (209px of text in a 201px box). That is why every sub line in a day is `<span class="dc-l sh-wrap">` (§6.6), using
  the house's existing `.sh-wrap` from `sheets.css`.
- **Not measured.** The correction form's new parts, the Remove dialog, the page back row and the bus list were not
  measured. Stage 3's test covers them (C5).

---

## 14. Budgets (measured)

**Method.**
- **When and where.** Measured on 18 Dec between 13:40 and 13:44 on the build machine: an Intel Xeon at 2.1 GHz with
  4 cores, Node 22, and headless Chrome for Testing 158.
- **The machine was busy.** Other test runs shared it at the time, with a load average of 15 to 17 on 4 cores. So each
  browser figure below is the range over two runs (four for the busy day), and every budget is held against the slow
  end of its range.
- **Throttle.** DevTools emulated CPU throttling (`Emulation.setCPUThrottlingRate`) at 1x, 4x and 6x. It slows the
  page's own thread, not the browser's database process or the disk, so the IndexedDB figures at 6x are probably lower
  than an office PC's. That is an assumption, not a measurement.
- **What ran.**
  - The page loaded the real `next/` files (kit, fleet, today, app), with `Sync` and `Cache` stubbed.
  - The fuel fixture was shaped like `v2_layout_fleet.py`: 1,500 fills over 90 days on 100 buses, and a second run
    with 6,000 fills over 365 days.
  - The calendar draw was a prototype built from this spec's markup and the §6.13 stylesheet, not stage 3's code. It
    drew the month of the bus with the most December fills (21) and that bus's busiest day (2 fills).
- **Reported.** Medians, after one warm-up pass: of 9 Fuel-page draws, 9 `fuelStats` calls and 25 calendar draws.
  IndexedDB: the median of 7 reads or 7 writes, with no warm-up. The busy day: the fastest and the median of 5 draws,
  with no warm-up. Node: the median of 60 calls (200 for the month model), after 20 warm-up calls.
- **Not measured.** None of this was measured on an office PC or on Chrome 109. 6x stands in for a Core 2 Duo, and
  that equivalence is an assumption.

| Draw (ms) | 1x | 4x | 6x |
|---|---|---|---|
| Fuel page, real `fuelBody`, 20 history rows, 1366px, mouse | 3.5-4.0 | 14.8-24.0 | 27.8-33.6 |
| Fuel page, 360px, touch | 3.9-5.9 | 16.4-23.6 | 25.4-39.6 |
| Calendar, 1366px, mouse, 600px sheet in two columns | 1.9-2.1 | 9.7-11.3 | 14.2-18.3 |
| Calendar, 360px, touch | 2.1-2.3 | 8.6-10.8 | 15.1-29.7 |
| A day of 50 fills, fastest / median | 4.9-7.3 / 5.1-11.2 | not run | 24.9-36.7 / 32.9-54.6 |
| A day of 200 fills, fastest / median | 15.7-16.8 / 18.2-23.1 | not run | 76.1-192.3 / 130.5-207.1 |

| Data (ms) | 1,500 fills | 6,000 fills |
|---|---|---|
| `fuelStats`, Node | 0.46-0.66 | 2.50-2.52 |
| `trips()` over every fill, Node | 0.20-0.23 | 1.25-1.42 |
| One bus's month model, Node | 0.010-0.011 | 0.022-0.041 |
| `fuelStats` in Chrome, 1x / 4x / 6x | 0.4-0.6 / 0.9-2.7 / 4.5 | not run |
| IndexedDB `getAll` of `fuel` (what `Cache.load` does after each save), 1x / 6x | 63.6-79.5 / 106.5-139.6 | 244.3-249.1 / 371.5-438.9 |
| One `DB.put`, 1x / 6x | 0.6-0.7 / 2.7-4.3 | 0.5-0.6 / 2.3-4.4 |

**What the numbers say.**
- After a save, `ctx.write` reads the whole `fuel` store again. At 6x that took 107-140ms with 1,500 fills and
  372-439ms with 6,000. The first measurement of this spec, at 09:34 the same day, read 219ms and 546ms. Runs on a
  shared machine differ that much, which is why B2 is a test and not a figure.
- The calendar's own draw is 14-30ms at 6x, and the bus's month model takes under 0.1ms.
- So the wait a person would feel is the re-read, and A1 returns to the month after the local write.
- The Fuel page's redraw behind the sheets (25-40ms at 6x) is not what makes a save slow, so it is not put off.

**Budgets.** Each is a stage-3 browser test on the fleet fixture at 6x, taking the fastest of five runs: load on a
shared machine only adds time, so the fastest run is the one that shows the code's own cost. They are placeholders
until the first measurement on an office PC replaces them.

| # | From, to | Budget | Measured here, 6x |
|---|---|---|---|
| B1 | "Save the change" tapped (valid form, `fuel` not being reloaded), to the month drawn at the fill's day | 100 ms | Its parts, separately: put 2.3-4.4, draw 14.2-29.7 (medians) |
| B2 | B1 with 6,000 fills in the store | 100 ms | Not run end to end. It proves the month does not wait for the 372-439ms re-read. |
| B3 | A tap or a key on a day, an arrow or Earlier/Later, to drawn | 50 ms | 14.2-29.7 (medians) |
| B4 | A bus chosen, to its month drawn (not counting the removed list, which arrives later) | 50 ms | Not run separately: the same draw as B3, plus the model (under 0.1) |
| B5 | A day with 200 fills, drawn | 250 ms | Fastest 76.1-192.3, median 130.5-207.1, over four runs |

---

## 15. Checks stage 3 adds
Each check must go red when the thing it covers is broken. "Red by" says how to break it to see that.

| # | Check | Red by |
|---|---|---|
| C1 | `scripts/check-css-floor.sh` over `dieselcal.css` and the `kit.css` and `busadmin.css` additions; and `dieselcal.css` added to the house file test that rejects hex, `rgba()` and `inset` outside `tokens.css` (as `test_next_floor.js:538` does for its files) | The floor script: nesting `.dc-d:active` inside `.dc-d`. The file test: adding `inset: 0` to a rule. Each alone turns its own check red. |
| C2 | Bus sheet, then calendar, then a fill: at most two `.k-sheet:not(.k-page)` exist, and only the top entry takes taps. Back returns to the month with the same day and the same scroll. | Opening the form as a normal sheet |
| C3 | A save on each path (Fuel, Readings, bus sheet, desk) lands on the fill's day with its new figures. The desk pane is never empty. | Dropping `onDone` |
| C4 | B1-B5 at 6x | Awaiting the reload before `early` (B2 fails) |
| C5 | Hindi at 360x740 and in a 600px sheet at 1366x620: for every text element of the calendar, the correction form, `.k-pageback`, the Remove dialog and the bus list, `scrollWidth <= clientWidth + 1`, and nothing scrolls sideways | Removing `sh-wrap` from a removed fill's sub lines |
| C6 | At 1366x620, as the crew manager (phone layout) and as the owner (desk): the month block's bottom is inside the body's visible area, and "Save the change" is inside the window | Making `.dc-d` 60px tall |
| C7 | Every month of 2025-2027 has 42 cells, the 1st falls under its weekday (Sunday first), and days not come yet are `aria-disabled` | Starting the week on Monday |
| C8 | Fixture days with lower, did-not-move, does-not-fit, copy and refused fills are marked; days with part, no reading, first reading and warning flags are not | Marking `part` |
| C9 | A litres-only correction writes the litres and changes nothing else. Clearing Filled to full, the pump or Where writes the key. `by` and `loggedAt` stay as they were. A fill with no `loggedAt` moved to another day gets the old `at`, once. | `delete rec.pump` |
| C10 | Put back writes `_deleted: false`, with the key present | Deleting the key |
| C11 | `test_next_caps.js` finds the new controls. Without `editFuelFill`: no Diesel calendar rows; Readings rows open the bus sheet; `dieselCal` opened directly shows "You cannot open this". Without `money`: no rupees in the figures line. | Taking the cap off a slot entry |
| C12 | Opening the calendar counts `n:dieselCal`; a correction counts `n:fuelEdit:save` | Opening it with `Kit.sheet.open` directly |
| C13 | Every new word has `en` and `hi`, and none has an emoji (the repo's word test) | Dropping a `hi` |
| C14 | Desk: typing in the form, then Back to the calendar, asks first | Reverting K4 |
| C15 | Typing in the bus list search, then closing, does not ask | Reverting K3 |
| C16 | Keyboard only: open a bus, arrow to a marked day, Enter, change the reading, Save twice, and land on the fill's row | Dropping the focus restore |
| C17 | Desk at 1366x768: a day with fills paints its tile in `--bg`, not `--surface`, inside the `--surface` pane (the computed background of `.dc-has::before`) | Deleting the `.dk .dc-has:not(.dc-mark)::before` rule |
| C18 | At 1366x560, phone layout in a 600px sheet: `.dc-cal` is not sticky (computed `position` is `static`), and scrolling the body brings Earlier and Later into view. At 1366x620 it is sticky. | Dropping `and (min-height: 600px)` from the sticky query |

---

## 16. What a builder must not change, and what they may

**Must not change**
- **Pages.** The forms open as pages in the calendar's place. Never `h2.update` for them, and never a third sheet
  drawn on screen.
- **No animation** on the page swap, month and day changes, jumps, keys, the bus list filter or the form's panels, and
  no smooth scrolling.
- **The grid.** Six rows of seven, Sunday first; the cell states and their tokens; the 280px month column; the 600px
  breakpoint; 44px cells on touch.
- **Sticky only when tall enough.** The month block sticks only in a window 600px tall or more (§6.1). Below that it
  would hide its own Earlier and Later.
- **The desk tile.** On the desk, a day with fills is a `--bg` tile on the `--surface` pane (§6.3), or it cannot be
  told from an empty day.
- **K1's look.** A page draws no shadow and no transition of its own, and its back row is 44px tall with an 8px top
  margin and the kit's focus ring (§2.1).
- **The form's order.** Date and bus first, the neighbours right above the km field, Remove last and apart.
- **What the calendar shows.** Rupee totals only for `money`. No fleet figures, no other buses, no AdBlue, and no
  explanatory sentences beyond the copy here.
- **The three rules:** marks (§6.8), neighbours (§7.3), and checking the reading only when the reading, date or bus
  changed.
- **The write.**
  - Only the changed fields are written.
  - A field is never cleared by deleting its key.
  - `by` and `loggedAt` are never touched, apart from the one-time `loggedAt`.
- **Timing.** The return to the month happens at `early`, not after the reload.
- **Words.** The English copy, as written.
- **CSS.** Tokens only, with no hex or `rgba()` outside `tokens.css`. Hover only inside the media query. No `inset`
  shorthand for offsets (the `inset` keyword inside `box-shadow` is fine).

**May change**
- Internal names (functions, element ids, classes inside the `dc` and `ba` prefixes) and how `dieselcal.js` is laid
  out.
- Line heights, by up to 2px, if the Hindi test needs it.
- The Hindi wording, with a fluent reader, without a new stage 2.
- The markup of a fill row's sub lines, as long as each line stays a block and wraps.
- The arrows' icon size, between 16px and 18px.
- How the overlay is stored, as long as the rules in §6.10 hold.

---

## 17. Decisions stage 1 left open (for the UX doc)

| # | Decision | Why |
|---|---|---|
| D1 | The correction form and the Add form open as pages, in the calendar's place, on every path. The swap is instant. | The UX left "how" to stage 2. Pages keep the two-sheet limit and bring the month back intact (§3). This is the one kit extension in the spec (K1, §2.1): the kit's own third-sheet rule keeps the second sheet's footer, so it drops the fuel form's Save, and closing it lands on the bus sheet, not the month. |
| D2 | The bus list is the calendar sheet's first step (`dieselBus`), not `Kit.picker`. "Back to the bus list" returns to it with the search kept. | Work goes bus by bus. A picker closes on a pick, and on the desk it opens outside the pane. |
| D3 | The calendar's title is the registration; "Diesel calendar" is the sub. | The bus is what changes between screens. |
| D4 | Weeks start on Sunday. The grid is always six rows. Dots show 1 to 3 fills; a number shows 4 or more, with "99+" from 100. | A stable block, and a count at a glance. |
| D5 | A marked day is a day "to check" ("3 days to check"). | Plain words, no jargon. |
| D6 | What marks a day: a lower, did-not-move or does-not-fit trip; a look-alike copy (litres within 0.1 L); a save the server refused. Part fills, missing readings, first readings and stored warning flags do not mark a day. | The UX named the first three. Refused saves are added so they can be found. |
| D7 | Neighbours are by time (the nearest fill with a reading before and after), on both calendar forms. The reading check runs only when the reading, the date or the bus changed. | A typo far back must not become every later fill's floor. A litres fix must not trip over an old warning. |
| D8 | The first month is the month of the first diesel fill in the store, until Q3 names one. The date fields take the same minimum. | The UX left the start month to Q3. |
| D9 | The default day: today in the current month; on a month change, the first day with a fill, else the 1st; from Readings to check, the trip's day; after a save, the fill's new day. There are no next-day or previous-day buttons. | The grid is one tap away. |
| D10 | Add is disabled while fills are still arriving. | So nobody adds a fill that already exists (UX §6). |
| D11 | In Add from a day, the bus is fixed. | The person is on that bus's day. Moving a bus is a correction. |
| D12 | Moving a fill to another bus keeps the person on this bus's day, with "Fill moved to {reg}". | The clean-up goes bus by bus. |
| D13 | A stale save says who changed the fill and what it says now. A second tap, "Save over it", writes only the fields this person changed. | The UX asked to say so and to let them save over it. |
| D14 | Put back asks nothing, and writes `_deleted: false`. | It is the undo of a confirmed act. The key must be present for the merge. |
| D15 | App-wide: a search box no longer makes a sheet ask "Discard this?" (K3), and desk Back asks before throwing away typing (K4). Desk list and sidebar clicks still do not ask. | The UX's "closing asks" must hold on the desk. A search is not typing worth keeping. |
| D16 | The "Save mine" tick is removed for AdBlue too. AdBlue uses the second Save. | One rule for one fact, on the one form. |
| D17 | Fill history path: after a Save, the fill sheet beneath draws itself again; after a Remove, it closes too. | Otherwise it shows a fill on the wrong day or bus. |
| D18 | Show changes (PR 12) goes in the `fuelEditMore` slot at the end of the form, and opens as a page from the calendar. | PR 12 is not merged; a slot lets it plug in. |
| D19 | A correction sets this fill's own "saved after a warning" flags from its own Save, only when the reading, date or bus changed. Other fills' flags are never touched. | Matches today's edit form, which clears its own mark. |
| D20 | The figures line reads: fills, litres, km/l, then rupees. | Rupees last, so they can drop out without a gap. |
| D21 | "Km reading" replaces "Odometer now (km)" on both calendar forms. | The fill is not "now". |
| D22 | A control to change bus inside the month was left out. | Not in the UX doc's scope; the bus list is one tap back. |

**Owner answers that would change this spec**
- **Q1** decides when it ships.
- **Q3:** a named start month replaces D8's first month.
- **Q4,** if the answer is "owner and supervisor only":
  - new capabilities `moveFuelFill` and `removeFuelFill`, in `v2/caps.js` and in the server's `FILL_EDITORS`;
  - without them, the Bus row is a fixed row, and Remove and Put back are not drawn.
- **Q5,** if AdBlue is wanted: a later round.
