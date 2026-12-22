# Saathi Next: the missing features (UI, stage 2)

Slug: `saathi-next-gaps`. Input: `saathi-next-gaps-ux.md` (signed off). Output for stage 3: this file.

**Precedence.** Structure, content and behaviour: the gaps UX doc, then `saathi-next-ux.md`. Look: `saathi-next-juice.md`
and what `next/` already draws (`tokens.css`, `kit.css`, `kit.js`, `frame.css`, the screen stylesheets, `desk.css`).
`saathi-next-ui.md` rules apply wherever this file does not say otherwise (floor §1, copy §5, states §4.19, desk §9).
**Nothing here adds a new look.** Every sheet is a `Kit.sheet`, every list a `Kit.group` of `Kit.row`, every choice a
`Kit.segmented` or `Kit.chips`, every button a `Kit.button`. Where an existing screen already draws a pattern (photo
slot, card with two buttons, labelled text area), the class is reused by name, as given below.

Section 12 lists the decisions this stage had to take that change or add to the UX doc.

---

## 1. The floor, and what it decides here

- Chrome 109 / Windows 7 / Core 2 Duo. `scripts/check-css-floor.sh next` exits 0. No `oklch()`, `color-mix()`, nesting,
  `@starting-style`, view transitions, `inset` shorthand (house rule). Positions use `top/right/bottom/left`.
- Colours only as `var(--token)` from `tokens.css`. No hex or `rgba()` in any other stylesheet (test_next_kit.js fails).
- Only `transform` and `opacity` animate. No duration over 300ms. **Overlay enter 250ms or less, ease-out** (decision
  D2, §1.2).
- No emoji or symbol characters in any rendered string (U+2600-27BF is banned: no tick, star, arrow characters).
  Icons are inline SVG from `next/icons.js`. Rupee sign `₹` (U+20B9) is allowed; it is not in the banned range.
- Lists: every register caps at **200 rows** drawn, then a "Show {n} more" plain button (`k-btn k-btn-plain n4-more`,
  as Fleet does). Search results cap at 50. No list draws a whole store on open. The stock search uses the Counter's
  existing index (`partHits`), never a rebuilt one.

### 1.1 Tokens used

All from `next/tokens.css`. Spacing is written in px, from the set the kit already uses (2, 4, 6, 8, 10, 12, 14, 16,
18, 20, 22, 24): the kit has no spacing tokens and this slice does not invent a scale.

| Kind | Tokens |
|---|---|
| Surface | `--bg` (sheet body), `--surface` (groups, cards, slip), `--fill` (inputs, secondary button, + button), `--fill-hover`, `--track` (segment track) |
| Ink | `--ink`, `--text-2` (sub-lines, footnotes), `--text-3`, `--text-4` (disabled), `--chevron` (placeholders) |
| Action | `--action`, `--action-hover`, `--on-action` |
| Lines | `--hairline`, `--border`, `--border-card`, `--scrim` |
| State | `--red`/`--red-soft` (overdue, mismatch, destructive), `--amber`/`--amber-soft` (soon, waiting), `--green`/`--green-soft` (in warranty, back), `--slate`/`--slate-soft` (unknown), age pills `--age-*` |
| Type | `--fs-11` badge, `--fs-12` sub/footnote/segment, `--fs-13` row title, `--fs-14`, `--fs-15` field, `--fs-20`, `--fs-22` sheet title, **`--fs-44` (new)** |
| Radius | `--r-12` (+ button, thumbs), `--r-14`, `--r-18`, `--r-20` (groups, slip), `--r-pill` |
| Motion | `--d-press` 100ms, `--d-release` 250ms, `--d-fast` 150ms, `--d-base` 200ms, `--d-sheet` (changed, D2), `--e-press`, `--e-out`, `--e-sheet` |
| Layers | `--z-sheet`, `--z-sheet-2`, `--z-dialog`, `--z-toast` |

### 1.2 Token changes (S0 makes them, in `tokens.css`, nowhere else)

| Token | Value | Why |
|---|---|---|
| `--fs-44` | `44px` | The show-once PIN (§6.3) is read from a phone held at arm's length or across a desk by the person receiving it. 32px (`--fs-32`) is the largest existing size and reads as a figure, not a code. |
| `--d-sheet` | `300ms` -> **`250ms`** | **D2.** The brief's overlay rule is enter at most 250ms, ease-out. `Kit.sheet` enters on `--d-sheet` with `--e-sheet` (`cubic-bezier(0.32, 0.72, 0, 1)`, an ease-out). Every new sheet is a `Kit.sheet`, so the token moves, not the sheets. `closeEntry`'s 270ms removal timer still outlasts it. One commit, alone, so it can be reverted alone. |

### 1.3 New icons (S0 adds to `next/icons.js`, same `[D, 1.8, markup]` form)

| Name | Markup | Used by |
|---|---|---|
| `key` | `<path d="M15.5 7.5l2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4"/><path d="M21 2l-9.6 9.6"/><circle cx="7.5" cy="15.5" r="5.5"/>` | Signing in, New PIN, Staff logins |
| `print` | `<polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>` | Print the gate pass |
| `tyre` | `<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 3v5m0 8v5M3 12h5m8 0h5"/>` | Tyres and batteries |
| `shield` | `<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>` | Under warranty |
| `pin` | `<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>` | "Use my location" on a fill |

Existing icons reused: `plus`, `bus`, `wrench` (log service), `clock` (last seen), `doc` (papers, documents), `fuel`,
`truck` (gate passes), `power` (battery), `box` (stock), `list` (job cards), `people` (mechanics), `trend` (score),
`chat` (notes, coaching), `warning` (incident), `person` (names to confirm), `cloud-off`, `lock`, `camera`, `check-circle`.

---

## 2. S0: the seams every slice draws through

S0 lands first. Everything in this section is S0's, so that S1-S6 only add new files.

### 2.1 `App.slot` / `App.slotRows`

A slot entry is `{ cap, sheet, args, title, sub, icon, right, control, order, link }`.
- `cap` (required): a string; the entry is dropped unless `ctx.can(cap)`. No cap, no row (deny by default).
- `title`, `sub`, `right` may be functions `(ctx, rec) -> string | null`. A `title` that returns `null` drops the row
  (how "Make PINs (0)" and "Link GPS" on a matched bus vanish).
- `order` (integer): rows in one slot sort ascending by it, so the order does not depend on script load order.
- `link: true`: the entry draws as the group head's link (`Kit.group({ head: { title, link } })`), not as a row.
- `sheet` absent: the row is drawn without `act` and without chevron (an information row, e.g. "Last seen").
- `App.slotRows(name, ctx, rec)` returns `Kit.row` HTML strings: `icon: { name, tone: 'grey' }`, `chevron: true` when it
  opens a sheet, `act: 'slot'`, `args: { sheet, args }`, `control`. The host wires one `Kit.on(el, 'slot', ...)` that
  calls `ctx.open(b.args.sheet, b.args.args, b)`.

### 2.2 Slot names and where each host draws them

| Slot | Host, exact place | Rows (slice, order) |
|---|---|---|
| `busTop` | bus sheet, own group (no head) right after the tiles | Last seen (S1, 10), Link GPS (S1, 20), Log service (S1, 30) |
| `busCrew` | bus sheet, last row(s) inside the "Crew" group | Make PINs for this bus (S3, 10) |
| `busesTool` | Fleet Buses segment, the + button beside the search (§2.4) | Add a bus (S1) |
| `peopleTool` | People body, the + button beside the search | Add a person (S2) |
| `peopleTop` | People body, own group between the chips and the count line | Names to confirm (S2, 10) |
| `personSignin` | person sheet, own group with head "Signing in", after the 90-day group | S3 (§6.1) |
| `personNotes` | person sheet, last row inside the "Notes" group | Write what was said (S2, 10) |
| `personActions` | person sheet, after Notes, groups drawn by S2 | S2 (§5.1) |
| `fillActions` | fill sheet, own group after the facts | Edit this fill (S1, 10) |
| `fuelFoot` | Fleet Fuel segment, own group after the recent fills | Tyres and batteries (S4, 10) |
| `counterMore` | Counter, the existing "more" group (Count a shelf, Bills keep orders 80, 90) | Log diesel (S1, 10), Tyres and batteries (S4, 20), Gate passes (S4, 30), Job cards (S6, 40), Under warranty (S5, 50) |
| `partActions` | part sheet, own group after "Pieces" | Fit, remove or send out (S4, 10) |
| `yardAway` | Yard, Away segment, own group above the cards | Gate passes (S4, 10) |
| `yardMech` | Yard, "Mechanics" group head | See all (S6, `link: true`) |
| `tonightFoot` | Tonight, own group at the very foot | Tyres and batteries (S4, 10), Gate passes (S4, 20) |
| `myworkFoot` | My work, own group at the foot (not while searching) | Your score (S6, 10) |
| `jobActions` | job sheet, last rows of the actions group | Send a unit out (S4, 10) |
| `reviewActions` | each review card in Reviews, a button row under the tags (§5.9) | Write what was said (S2, 10), Log an incident (S2, 20) |

Host changes that are not slots (S0 does them): the five paper rows on the bus sheet always draw all five kinds
(a missing one says "Not recorded" in `--text-2`) and carry `act` -> `busPaper {busId, kind}` when `ctx.can('addBus')`;
the person sheet's document rows carry `act` -> `crewDoc {crewId, kind}` when `ctx.can('manageDrivers')` or it is the
reader's own record; Today's "In the workshop" tile opens `workshop` when `App.registry().sheets.workshop` exists,
else keeps filtering buses.

### 2.3 Kit additions (backwards compatible; S0, with a test each)

1. `Kit.field(o)` gains optional `placeholder`, `maxlength`, `list` (datalist id), `autocap` (`'characters'` sets
   `autocapitalize="characters"` and `spellcheck="false"`), `unit` (a `<span class="sh-unit">` after the input),
   `value`, and `stack: true` (label above, full-width input; class `sh-stack`). Existing calls draw unchanged.
2. `Kit.sheet.open(spec)`: `spec.confirmClose = { title, body, ok, cancel }` makes the sheet dirty from the moment it
   opens and uses these words in the discard dialog instead of the kit's "Discard this?". `handle.close()` (the
   sheet's own Done) never asks.
3. Desk host: `spec.modal === true` is drawn as a real `Kit.sheet` over the desk, exactly like `name === 'picker'`
   today (`desk.js` host). Used only by `pinOnce` (§6.3).

### 2.4 Shared stylesheet `next/sheets/sheets.css` (S0; prefix `sh-`)

Added to `index.html` after `counter.css` and to `sw.js`. Exact rules:

```
.sh-tool { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; }
.sh-tool .k-search { flex: 1; margin-bottom: 0; }
.sh-plus { width: 40px; height: 40px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; border-radius: var(--r-12); background-color: var(--fill); color: var(--ink); transition: transform var(--d-press) var(--e-press); }
.sh-plus:active { transform: scale(0.94); }
.dk-list .sh-tool { margin-bottom: 10px; }
.dk-list .sh-plus { width: 32px; height: 32px; border-radius: var(--r-10); }
.k-field.sh-stack { flex-direction: column; align-items: stretch; gap: 4px; padding: 10px 14px; }
.sh-stack .k-field-l { font-size: var(--fs-12); line-height: 16px; color: var(--text-2); }
.sh-stack .k-field-in { width: 100%; text-align: left; }
.sh-unit { flex-shrink: 0; font-size: var(--fs-15); line-height: 20px; color: var(--text-2); }
.sh-err { margin: 8px 4px 0; font-size: var(--fs-12); line-height: 16px; color: var(--red); }
.sh-gap { height: 14px; }
.sh-wrap { white-space: normal; overflow: visible; }
.sh-fact { margin: 4px 4px 0; font-size: var(--fs-12); line-height: 16px; color: var(--text-2); }
.sh-gone { opacity: 0; transition: opacity var(--d-fast) var(--e-out); }
:lang(hi) .sh-stack .k-field-l, :lang(hi) .sh-err, :lang(hi) .sh-fact { line-height: 20px; }
@media (prefers-reduced-motion: reduce) { .sh-plus:active { transform: none; opacity: 0.7; } .sh-gone { transition: none; } }
```

The + button: `<button type="button" class="sh-plus" data-act="slot" data-args=... aria-label="{label}">` +
`Icon('plus', 18)`. It is drawn only when the slot returns an entry for this role.

---

## 3. Rules every new sheet follows

### 3.1 Anatomy, top to bottom

1. **Kit head**: title = the thing ("New bus", "Gate pass GP-0142"); `sub` = the record it is about (registration, a
   person's name), never prose.
2. **Context block** (read-only facts about the record), if any: a `Kit.group` of rows with `right` values.
3. **Fields**, in groups of related fields, each group with a `head` when there is more than one group.
4. **Choices**: `Kit.segmented` when there are 2-3 options and every Hindi label is 12 characters or fewer; otherwise
   `Kit.chips` (they wrap, so nothing is cut). A chip choice sits under a `k-section` heading (the markup
   `Kit.group({ head })` draws).
5. **Photos**: one photo, the Counter's large slot (`ct-slot`, 160px, label `ct-slot-t`, chosen photo as
   `ct-slot-img`, class `ct-slot-has`); two photos, the job card's pair (`fl-thumbs` grid with `fl-add` slots, chosen
   photo as `fl-thumb`), each with its label above in `fl-lab-t`.
6. **Long text**: `<div class="k-group"><textarea class="me-text" rows="3" ...></textarea></div>` (as Report a problem).
7. **Footnote** (`k-foot`): one line of fact, only where this spec gives one.
8. **Secondary and destructive actions**: a last `Kit.group` of rows; a destructive title is
   `{ html: '<span class="fl-danger">...</span>' }`. Never a red button.
9. **Footer** (`spec.actions`): exactly one primary `Kit.button`, with its `hint`. The only two-button footers are
   `coachNote` and `pass`; their buttons stack in Hindi (§3.6).

### 3.2 Fields

- Text and number fields are `Kit.field` rows inside one `k-group`. Codes that run long (registration, chassis,
  engine, serial, licence number, Aadhaar, vendor, unit) use `stack: true` so the whole value shows at 360px.
- Keyboards: whole numbers `inputmode="numeric"` (km, rupees, months, hours stays decimal); litres and labour hours
  `inputmode="decimal"`; phone `type="tel"`; dates `type="date"`. Codes `autocap: 'characters'`.
- Labels never ellipsis. A long label wraps to two lines and the row grows (`k-field-l` has no `nowrap`).
- Values read from the record are normalised before compare and write: registration uppercase, runs of spaces to one
  (`normReg` for compare only; the record keeps the spacing typed).

### 3.3 Save

- The primary button is `aria-disabled="true"` until the form is valid, and its `hint` (live region) names **the first
  thing missing**, in the order the fields appear. A tap on the disabled button runs `Kit.shake` on it; nothing else.
- Tap on a valid Save: pressed state at once (`scale(0.97)`, 100ms, the kit's), label becomes "Saving", the button
  stays `aria-disabled` so a second tap does nothing. Every write re-reads the row from IndexedDB just before the put.
- Success: `Kit.toast` (copy per sheet), then `handle.close()`. Local-first writes made offline toast
  "Saved on this phone. It will send when there is a signal." instead.
- Failure: label back to the verb, toast "Not saved. Try again.", form kept as typed.
- Validation that needs the data (duplicate registration, lower odometer) shows after the tap, as an `sh-err` line
  under the group it is about, and writes nothing.
- A record this phone saved that has not reached the server shows `Kit.badge('Not sent yet', 'grey')` as the first
  element of the sheet body when reopened (from `Sync.pendingIds(store)`).

### 3.4 States, for every sheet and register

| State | What is drawn |
|---|---|
| Loading | `Kit.skeleton(3)`, only if the stores are not in the cache 150ms after open. Static. |
| Empty register | `Kit.empty({ icon, title })` with the sheet's copy. |
| Empty after a filter or search | One muted row in a group: "Nothing matches {q}" / the filter's own line. |
| Load error | `Kit.error({ title: 'Could not load {thing}', act })`; with cache present, the cache stays and the footnote reads "Could not refresh · {ago}" in `--red`. |
| Offline, local-first sheet | The form works; Save writes locally (§3.3). |
| Offline, server-only control (PINs, logins, crew documents, names to confirm, coaching note) | The control is absent. In its place, one row: `Kit.row({ icon: { name: 'cloud-off', tone: 'grey' }, title: { html: '<span class="k-muted">Needs a connection</span>' } })`. The sheet listens to `online`/`offline` and redraws that group in place; the listener is removed in `onClose`. |
| No permission | The row or button is not drawn. A deep link to a sheet the role cannot open draws `Kit.empty({ icon: 'lock', title: 'You cannot open this', sub: 'Ask the owner if you need it.' })`. Each sheet function checks its own cap first. |
| One item | One row, no separator. Every count string has a singular. |
| Too much data | 200 rows, then "Show {n} more" (+200 each tap). The desk 200-row budget (`#perf-bed`) applies to every register. |

### 3.5 Desk (1280px and wider)

Every new sheet renders in the detail pane through `Kit.sheet.setHost` with no extra code. The footer becomes the
pane's action bar (`.dk .k-sheet-act`, 40px buttons, hint under). A row inside a register opens its item in the same
pane with "Back to {register}" (desk.js does it when the origin is inside `.dk-d`). The registers (`passes`, `pieces`,
`warranty`, `staffLogins`, `mechBoard`) are drawn by the same body function as on the phone. Exceptions: `pinOnce` is
modal (D3), and `mechBoard` draws a table in the pane (§9.2). Only S5 adds a sidebar place (§8.2).

### 3.6 Hindi at 360px (no cut text)

Measured box: 360px window, sheet body padding 22px each side, so a group is **316px**; a field row's label gets
**136px** beside a 140px input. Rules:
- Any `k-row-sub` that carries facts joined by " · " gets `sh-wrap` (the kit's sub is `nowrap; ellipsis`, which cuts
  Hindi). Titles already clamp at two lines.
- Choices with long labels are chips, not segments (§3.1.4). Named cases: incident kind, crew-left reason, pass-back
  destination, fit position.
- Two-button footers stack in Hindi: `:lang(hi) .k-sheet[data-sheet="coachNote"] .k-sheet-act, :lang(hi)
  .k-sheet[data-sheet="pass"] .k-sheet-act { grid-template-columns: 1fr; }` (in the owning slice's css).
- A browser test per slice loads each new sheet at 360x740 in `lang="hi"` and asserts, for every `.k-btn span`,
  `.k-seg-b`, `.k-chip`, `.k-field-l`, `.k-row-sub`: `scrollWidth <= clientWidth + 1`.

### 3.7 Motion

The new work adds **one** animation. Everything else is the kit's.

| What moves | Property | Duration, easing | Why |
|---|---|---|---|
| Sheet enter / exit | `transform`, `opacity` | `--d-sheet` 250ms `--e-sheet` / 250ms | The kit's. Ties the sheet to the row it came from. |
| Button, + button, chip press | `transform: scale(0.97 / 0.94)` | 100ms `--e-press` | A slow PC must show the tap landed. |
| Row press | overlay `opacity` | instant in, 250ms out | The kit's. |
| Dialog | `opacity`, `transform` | 200ms `--e-out` | The kit's. |
| **Answered name card in `rvNames`** | `opacity` 1 -> 0 (`sh-gone`), then removed | 150ms `--e-out` | Shows which card the answer went to before the list closes up. Done ten times in a row, so it is short and nothing slides. |

Nothing else animates: no list stagger, no count-up, no PIN reveal, no print transition. Repeated actions (Save,
Show more, chip filter) change in place.

---

## 4. S1: buses and fuel (`next/sheets/busadmin.js`, `busadmin.css`, words prefix `ba`)

### 4.1 `busAdd` (from the + on Buses; large)

Title "New bus". No sub.
1. Group (no head): Registration (`stack`, `autocap`, placeholder "RJ14 PB 8117", required).
2. Group head "Details": Company (field, `list` datalist of distinct `bus.company`), Model (field), Chassis number
   (`stack`, `autocap`), Engine number (`stack`, `autocap`), Service every (`inputmode numeric`, `unit` "km", value
   `10000`).
3. Footer: primary "Add the bus"; hint "Type the registration" until it has two or more letters or digits.

On save: duplicate check over `DB._rawAll('buses')` (deleted included) by `normReg`. A hit shows `sh-err` under group 1
"{reg} is already on the register" and writes nothing; the button returns to "Add the bus". Writes only the fields in
UX F1. Toast "Bus added". Then `ctx.open('bus', { id })` replaces this sheet (desk: replaces the pane).

### 4.2 `busPaper` (from a paper row on the bus sheet; large)

Title the paper's name ("Insurance", "Fitness", "PUC", "Permit", "Road tax"); sub the registration.
1. Group: Number (`stack`, `autocap`), Expiry date (`type date`, required).
2. Photo slot (`ct-slot`): "Photo of the paper".
3. When the paper exists: group with one destructive row "Remove this paper". Tap -> `Kit.dialog` title "Remove the
   {paper}?", body "It stays in the bus history.", cancel "Cancel", ok "Remove", `danger: true`. Writes `removedAt`.
4. Footer: primary "Save the paper"; hint "Choose the expiry date".
Toast "Paper saved" / "Paper removed".

### 4.3 Bus sheet `busTop` rows (S1 entries)

| Entry | cap | Title | Opens |
|---|---|---|---|
| Last seen | `liveMap` | "Last seen {ago}" (`Kit.ago` of the newest matched `gpsevents.at`); matched with no event: "No position recorded"; not matched: "Not matched to a tracker". Icon `clock`. No chevron, not tappable. | nothing |
| Link GPS | `addBus` | "Link GPS". Returns `null` when the bus matches a tracker. Icon `pin`. | `busGps` |
| Log service | `logService` | "Log service". Icon `wrench`. | `busService` |

Last seen reads the cached `gpsevents` once per bus sheet open: one pass, newest `at` where `normReg(reg)` matches.
It never calls `GET /gps`, never says "live", never shows coordinates. Measure the pass on the 40,000-event fixture and
put the number in the commit; if it is over 16ms on the bed, index `gpsevents` by `normReg(reg)` once per pull.

### 4.4 `busGps` (medium)

Title "Link GPS"; sub the registration. One `stack` field: "Registration as the tracker reports it", value the current
`regNo`, `autocap`. Footer: primary "Save"; hint "Type the registration" when empty. The same duplicate check as
`busAdd` (excluding this bus). Toast "Saved". This writes `bus.regNo`, so the bus is shown under the new spelling
everywhere (see §12, D9).

### 4.5 `busService` (large)

Title "Log service"; sub the registration.
1. Group: Date (`type date`, value today, `max` today), Odometer reading (`numeric`, `unit` "km"; absent when
   `Odo.mayAsk(bus)` is false, replaced by `sh-fact` "This bus is marked with a broken odometer. No reading is asked.").
2. Heading "What was done": long text, placeholder "Oil and filter changed, brakes checked", required.
3. Group head "More": Labour hours (`decimal`, `unit` "h"), Parts used (field, placeholder "Oil 18 L, oil filter"),
   Outside vendor (`stack`, `list` datalist of vendors).
4. Photos: while Outside vendor is empty, the pair "Before" / "After" (`fl-thumbs`). Once it has text, the pair is
   replaced in place by one `ct-slot` "Vendor's bill". Photos already chosen stay in memory with the open sheet if
   the person switches back.
5. Footer: primary "Save the service". Hints in order: "Write what was done", "Type the reading",
   "The reading cannot be lower than {n} km", "Add the before photo", "Add the after photo", "Add the vendor's bill".

A reading far above the last asks once with `Kit.dialog` using `Odo.farText` / `Odo.farWord`, as the job card does.
Write order per UX F2. Toast "Service saved. The other manager checks it."

### 4.6 `fuelEdit` (from "Edit this fill" on the fill sheet; large)

The `fuelEntry` body with: the bus row not tappable (no chevron, `right` the registration), the Diesel / AdBlue
segment absent (kind fixed), every field filled from the record. Footer: primary "Save the change"; hints are
`validateFill`'s. No delete anywhere. Re-reads the fills before the put. Toast "Fill corrected".
`fillActions` entry: cap `editFuelFill`, title "Edit this fill", icon `fuel`. For anyone else it is absent.

### 4.7 Fill form additions (`entrySpec`, shared edit)

After the litres/rupees/odometer group, a second group:
- Pump (`stack`, `list` = `<datalist id="ba-pumps">` of distinct `pump` from the last 200 fills, works offline),
  placeholder "HP pump, Ajmer Road".
- Where (optional) (`stack`, placeholder "Paste a map link or 26.91, 75.78"). Under the group, a plain button
  `Kit.button({ kind: 'plain', icon: 'pin', label: 'Use my location' })`. While it waits: label "Finding you",
  `aria-disabled`. Result line `sh-fact`: "Place read: 26.9124, 75.7873" or, in `--red` (`sh-err`), "Could not read a
  place from this" / "Location is off on this phone". Parsed from `lat, lng` or a Google Maps link (`@lat,lng` or
  `q=lat,lng`); writes `point: { lat, lng }`.
- For a login without `editFuelFill`, one `k-foot` above Save: "A saved fill cannot be changed. Add a correcting fill if
  it is wrong." (D6).
`counterMore` entry: cap `addFuel`, title "Log diesel", icon `fuel`, opens `fuelEntry`.

### 4.8 Copy (S1)

| Id | English | Hindi (draft, owner review) |
|---|---|---|
| baNew | New bus | नई बस |
| baAddBus | Add a bus | बस जोड़ें |
| baReg | Registration | रजिस्ट्रेशन नंबर |
| baDetails / baCompany / baModel | Details / Company / Model | ब्योरा / कंपनी / मॉडल |
| baChassis / baEngine | Chassis number / Engine number | चेसिस नंबर / इंजन नंबर |
| baEvery | Service every | सर्विस हर |
| baAddSave / baNeedReg | Add the bus / Type the registration | बस जोड़ें / रजिस्ट्रेशन नंबर लिखें |
| baDup | {0} is already on the register | {0} पहले से रजिस्टर में है |
| baAdded | Bus added | बस जुड़ गई |
| baPaperNo / baExpiry / baPaperPhoto | Number / Expiry date / Photo of the paper | नंबर / समाप्ति तारीख / कागज़ की फ़ोटो |
| baPaperSave / baNeedExpiry | Save the paper / Choose the expiry date | कागज़ सहेजें / समाप्ति तारीख चुनें |
| baRemove / baRemoveQ / baRemoveMsg | Remove this paper / Remove the {0}? / It stays in the bus history. | यह कागज़ हटाएँ / {0} हटाएँ? / यह बस के इतिहास में रहेगा। |
| baNotRecorded | Not recorded | दर्ज नहीं |
| baSeen / baNoPos / baNoTracker | Last seen {0} / No position recorded / Not matched to a tracker | आख़िरी बार {0} / कोई जगह दर्ज नहीं / ट्रैकर से नहीं जुड़ी |
| baLinkGps / baTrackerReg | Link GPS / Registration as the tracker reports it | GPS जोड़ें / ट्रैकर में जैसा नंबर है |
| baService / baDate / baOdo | Log service / Date / Odometer reading | सर्विस दर्ज करें / तारीख / मीटर रीडिंग |
| baOdoBroken | This bus is marked with a broken odometer. No reading is asked. | इस बस का मीटर ख़राब दर्ज है। रीडिंग नहीं पूछी जाती। |
| baDone / baDonePh | What was done / Oil and filter changed, brakes checked | क्या किया गया / तेल और फ़िल्टर बदला, ब्रेक जाँचे |
| baMore / baHours / baParts / baVendor | More / Labour hours / Parts used / Outside vendor | और / काम के घंटे / लगे पुर्ज़े / बाहर का मिस्त्री |
| baBefore / baAfter / baBill | Before / After / Vendor's bill | पहले / बाद में / मिस्त्री का बिल |
| baSaveService | Save the service | सर्विस सहेजें |
| baNeedDone / baNeedOdo / baOdoLow | Write what was done / Type the reading / The reading cannot be lower than {0} km | क्या किया लिखें / रीडिंग लिखें / रीडिंग {0} km से कम नहीं हो सकती |
| baNeedBefore / baNeedAfter / baNeedBill | Add the before photo / Add the after photo / Add the vendor's bill | पहले की फ़ोटो लगाएँ / बाद की फ़ोटो लगाएँ / मिस्त्री का बिल लगाएँ |
| baServiceSaved | Service saved. The other manager checks it. | सर्विस सहेजी गई। दूसरे मैनेजर जाँचेंगे। |
| baEditFill / baSaveChange / baFixed | Edit this fill / Save the change / Fill corrected | यह फ़िल बदलें / बदलाव सहेजें / फ़िल ठीक हो गया |
| baPump / baPumpPh | Pump / HP pump, Ajmer Road | पंप / HP पंप, अजमेर रोड |
| baWhere / baWherePh | Where (optional) / Paste a map link or 26.91, 75.78 | कहाँ (ज़रूरी नहीं) / मैप लिंक या 26.91, 75.78 डालें |
| baLocate / baLocating | Use my location / Finding you | मेरी जगह लें / जगह ढूँढ रहे हैं |
| baPlace / baNoPlace / baGeoOff | Place read: {0} / Could not read a place from this / Location is off on this phone | जगह: {0} / इससे जगह नहीं पढ़ी जा सकी / इस फ़ोन पर लोकेशन बंद है |
| baNoEdit | A saved fill cannot be changed. Add a correcting fill if it is wrong. | सहेजा फ़िल बदला नहीं जा सकता। ग़लत हो तो सुधार वाला फ़िल जोड़ें। |
| baLogDiesel | Log diesel | डीज़ल दर्ज करें |

---

## 5. S2: crew records (`next/sheets/crew.js`, `crew.css`, words prefix `cr`)

### 5.1 Person sheet, final order (S0 draws the slots, S2 fills them)

Head (avatar 64, name, role on bus) -> 90-day group -> **Signing in** (S3) -> Papers (documents, now tappable) ->
Reviews -> Notes (+ "Write what was said") -> `personActions`, drawn by S2 as these groups:
1. (no head) "This week's coaching note" (cap `manageDrivers`, icon `chat`, `right` badge "Waiting" amber while
   undecided; absent when there is no note this week); "Log an incident" (cap `logIncident`, icon `warning`).
2. (no head) "Edit details" (cap `manageDrivers`, icon `person`).
3. (no head) "Mark as left" (cap `manageDrivers`; absent once left), then destructive "Archive" or plain "Bring back".

The notes group and its row are absent when the person on screen is the reader's own crew record.

### 5.2 `crewAdd` (from the + on People; large)

Title "New person".
1. Group: Name (field, required).
2. Segmented `crRole`: "Driver" | "Conductor" (default Driver).
3. Group head "Phone": Phone (`tel`, placeholder "98290 12345").
4. Group head "Licence" (only while Driver is chosen): Licence number (`stack`, `autocap`, required for a driver),
   Licence expiry (`date`).
5. Group head "Aadhaar": Aadhaar number (`stack`, `numeric`, `maxlength 14`, drawn as typed).
6. Group head "Bus": picker row "Bus and seat", `right` "Choose" / "{reg} · {seat}". Tap -> `Kit.picker` of buses,
   then a second `Kit.picker` of the seats (Driver 1, Driver 2, Conductor; a taken seat's sub is the holder's name).
   Choosing a taken seat -> `Kit.dialog` title "{seat} on {reg} is {other}'s now", body "{other} comes off this seat.",
   cancel "Cancel", ok "Put {name} there".
7. `ct-slot` "Photo of the person".
8. Group head "Emergency contact": Name, Phone (`tel`), Relation (placeholder "Brother").
9. Group head "Reference": Name, Phone (`tel`).
10. Footer: primary "Add the person". Hints: "Type the name", "Type the licence number", "The phone number has 10 digits"
    (only if a phone is typed), "The Aadhaar number has 12 digits" (only if typed).

**Duplicate** (by normalised phone or by exact name, as `people.js:357-360`): Save opens a second sheet `crDup`
(medium), title "Already in the crew bank". Per match, one group: an avatar row (name, sub "{role} · {phone}" with
`sh-wrap`, `right` "Left" / "Archived" grey when so), then rows "Open {name}" and, for left or archived, "Bring back
{name}". Last group: one row "Add as a new person". Closing `crDup` returns to the filled form.
Writes `drivers`, plus `dutylog` when a seat was chosen. Toast "{name} added".

### 5.3 `crewEdit` (large)

Title "Edit details"; sub the name. Groups: (no head) Full name, Phone, Alternate phone, Joining date (`date`), Date of
birth (`date`), Address (long text), Blood group (chips: A+, A-, B+, B-, AB+, AB-, O+, O-); "Emergency contacts" x3
(name, phone, relation each, as three groups headed "Emergency contact 1/2/3"); "References" x2 ("Reference 1/2");
"Salary" (field `numeric`, `unit` "₹ a month") only for `money` holders, else the group is not in the DOM.
Footer "Save the details"; hint "Type the name". A phone held by someone else -> `Kit.dialog` title "Save anyway?",
body "{other} has this phone number.", cancel "Cancel", ok "Save anyway". Toast "Details saved".

### 5.4 `crewDoc` (large; needs a connection)

Title the document ("Licence", "Aadhaar", "Photograph", "PAN", "Police verification", "Medical"); sub the name.
Offline: the body is the "Needs a connection" row only, no footer. Online: `ct-slot` "Photo of the document"; group:
Number (`stack`, `autocap`; absent for Photograph), Expiry date (`date`; Licence, Police verification, Medical only).
Footer "Save the document"; hint "Add the photo or the number". On the person sheet the document rows keep their
status text; offline they lose their chevron and `act`, and one "Needs a connection" row ends the group.

### 5.5 `crewLeft` (large)

Title "Mark as left"; sub the name. Heading "Why" + chips: Left, Dismissed, Retired, Other (required). Group: Last day
(`date`, value today). Heading "Note" + long text. Heading "Take back again" + chips Yes, Maybe, No (optional; chips, because a
segmented control always has one chosen and this answer may be left blank). `k-foot` when the person holds a seat:
"{name} comes off {reg} tonight." Footer "Mark as left"; hint "Choose why". Toast "{name} marked as left". Reversible
(Bring back), so no dialog.

### 5.6 Archive and Bring back

Archive: `Kit.dialog` title "Archive {name}?", body built from the facts that apply, joined by a space: "Their login
stops." + "1 trip is still open." / "{n} trips are still open." + "{n} job cards are still on them." Cancel · "Archive"
(danger). Toast "{name} archived". Bring back: dialog title "Bring back {name}?", body "Their login works again.",
Cancel · "Bring back" (not danger). Toast "{name} is back".

### 5.7 `coachNote` (medium; needs a connection)

Title "Coaching note"; sub "{name} · week of {date}". Three `fl-block` cards, each `fl-block-t` heading and `fl-note`
text: "What went well", "What to fix", "One tip". Footer, two buttons in this order: secondary "Skip this week",
primary "Approve and send" (stacked in Hindi, §3.6). While one is working, both are `aria-disabled` and the tapped one
reads "Sending". Toast "Sent to {name}" / "Skipped for this week". Offline: the "Needs a connection" row replaces the
footer (footer empty).

### 5.8 `crewNote` (medium, goes large on focus) and `incident` (medium)

`crewNote`: title "Write what was said"; sub the name. Heading "What kind" + chips Talked (default), Warned, Praised,
Other. Long text, placeholder "What was said, in a line or two". `k-foot` "A saved note cannot be changed." Footer
"Save the note"; hint "Write what was said". Toast "Note saved".

`incident`: title "Log an incident"; sub the name. Heading "What happened" + chips Scratch, Dent, Harsh braking,
Overspeeding, Late trip, Cleanliness, Accident, Other (required). Group: What it cost (`numeric`, `unit` "₹", whole
rupees, optional). Long text "Note". Footer "Log the incident"; hint "Choose what happened". Toast "Incident logged".

### 5.9 Reviews: `reviewActions`, and `rvNames`

Under a review card's tags, `<div class="cr-rv-a">` holding `k-btn k-btn-plain` buttons "Write what was said" (cap
`crewNote`) and "Log an incident" (cap `logIncident`). One crew member on the review: opens the sheet for them; two
or more: `Kit.picker` of those people first; none (untraced): the row is absent.
`.cr-rv-a { display: flex; flex-wrap: wrap; gap: 4px; margin: 6px -12px -8px; }`

`peopleTop` entry: cap `manageDrivers`, icon `person`, title "Names to confirm", `right` the count; returns `null` when
the count is 0 or `navigator.onLine === false`.

`rvNames` (large; needs a connection): title "Names to confirm"; sub "{n} left". Per bus a `k-section` heading (the
registration), then one card per typed name, `fl-icard`: `fl-iname` the typed name in quotes ("Ramesh ji"), `fl-iwhat`
"Suggested: {name} · {n} reviews" (`sh-wrap`); then `fl-ibtns` with three buttons: first, full width
(`grid-column: 1 / 3`), `fl-ib fl-ib-pass` "Yes, {name}"; then `fl-ib` "Someone else" (opens `Kit.picker` of the crew,
that bus's crew first) and `fl-ib` "Not a person". No suggestion: the first button is absent and the two remain.
Tap -> all three `aria-disabled`, write `rbalias`, then the card gets `sh-gone` and is removed after 150ms. Last
card -> `Kit.empty({ icon: 'check-circle', title: 'All names are confirmed' })`. The card shows no PNR, seat or fare.

### 5.10 Copy (S2)

| Id | English | Hindi (draft) |
|---|---|---|
| crNew / crAddPerson | New person / Add a person | नया व्यक्ति / व्यक्ति जोड़ें |
| crName / crDriver / crConductor | Name / Driver / Conductor | नाम / ड्राइवर / कंडक्टर |
| crPhone / crLicence / crLicNo / crLicExp | Phone / Licence / Licence number / Licence expiry | फ़ोन / लाइसेंस / लाइसेंस नंबर / लाइसेंस की समाप्ति |
| crAadhaar / crAadhaarNo | Aadhaar / Aadhaar number | आधार / आधार नंबर |
| crBus / crBusSeat / crChoose | Bus / Bus and seat / Choose | बस / बस और सीट / चुनें |
| crSeatTaken / crSeatOff / crPutThere | {0} on {1} is {2}'s now / {0} comes off this seat. / Put {0} there | {1} पर {0} अभी {2} की है / {0} इस सीट से हटेंगे। / {0} को वहाँ लगाएँ |
| crPhoto / crEmerg / crRelation / crRef | Photo of the person / Emergency contact / Relation / Reference | व्यक्ति की फ़ोटो / आपात संपर्क / रिश्ता / जान-पहचान वाला |
| crAddSave / crNeedName / crNeedLic | Add the person / Type the name / Type the licence number | व्यक्ति जोड़ें / नाम लिखें / लाइसेंस नंबर लिखें |
| crPhone10 / crAadhaar12 | The phone number has 10 digits / The Aadhaar number has 12 digits | फ़ोन नंबर 10 अंकों का होता है / आधार नंबर 12 अंकों का होता है |
| crDupT / crOpen / crBringBackN / crAddNew | Already in the crew bank / Open {0} / Bring back {0} / Add as a new person | पहले से क्रू में है / {0} खोलें / {0} को वापस लाएँ / नए व्यक्ति के रूप में जोड़ें |
| crAdded | {0} added | {0} जुड़ गए |
| crEdit / crSaveDetails / crSaved | Edit details / Save the details / Details saved | ब्योरा बदलें / ब्योरा सहेजें / ब्योरा सहेजा गया |
| crAlt / crJoined / crDob / crAddress / crBlood / crSalary / crMonth | Alternate phone / Joining date / Date of birth / Address / Blood group / Salary / ₹ a month | दूसरा फ़ोन / जुड़ने की तारीख / जन्म तारीख / पता / ब्लड ग्रुप / तनख़्वाह / ₹ महीना |
| crSaveAnyway / crPhoneHeld | Save anyway / {0} has this phone number. | फिर भी सहेजें / यह फ़ोन नंबर {0} का है। |
| crDocPhoto / crSaveDoc / crNeedDoc | Photo of the document / Save the document / Add the photo or the number | कागज़ की फ़ोटो / कागज़ सहेजें / फ़ोटो या नंबर डालें |
| crOffline | Needs a connection | इंटरनेट चाहिए |
| crLeft / crWhy / crLastDay / crNote / crTakeBack | Mark as left / Why / Last day / Note / Take back again | छोड़ गए दर्ज करें / क्यों / आख़िरी दिन / नोट / फिर रखेंगे? |
| crReasons | Left / Dismissed / Retired / Other | छोड़ दिया / निकाला / रिटायर / और कुछ |
| crYesMaybeNo | Yes / Maybe / No | हाँ / शायद / नहीं |
| crComesOff / crNeedWhy / crLeftDone | {0} comes off {1} tonight. / Choose why / {0} marked as left | {0} आज रात से {1} पर नहीं रहेंगे। / कारण चुनें / {0} छोड़ गए दर्ज हुआ |
| crArchive / crArchiveQ / crLoginStops | Archive / Archive {0}? / Their login stops. | आर्काइव करें / {0} को आर्काइव करें? / उनका लॉगिन बंद हो जाएगा। |
| crTrip1 / crTrips / crJobs | 1 trip is still open. / {0} trips are still open. / {0} job cards are still on them. | 1 ट्रिप अभी खुली है। / {0} ट्रिप अभी खुली हैं। / {0} जॉब कार्ड अभी उन पर हैं। |
| crArchived / crBack / crBackQ / crLoginWorks / crIsBack | {0} archived / Bring back / Bring back {0}? / Their login works again. / {0} is back | {0} आर्काइव हुए / वापस लाएँ / {0} को वापस लाएँ? / उनका लॉगिन फिर चलेगा। / {0} वापस आ गए |
| crCoach / crCoachRow / crWaiting | Coaching note / This week's coaching note / Waiting | कोचिंग नोट / इस हफ़्ते का कोचिंग नोट / बाकी |
| crWeekOf / crWell / crFix / crTip | {0} · week of {1} / What went well / What to fix / One tip | {0} · {1} का हफ़्ता / क्या अच्छा रहा / क्या सुधारना है / एक सलाह |
| crSkip / crApprove / crSending / crSentTo / crSkipped | Skip this week / Approve and send / Sending / Sent to {0} / Skipped for this week | इस हफ़्ते छोड़ें / मंज़ूर करके भेजें / भेज रहे हैं / {0} को भेजा / इस हफ़्ते छोड़ा |
| crSaid / crKind / crSaidPh / crNoChange | Write what was said / What kind / What was said, in a line or two / A saved note cannot be changed. | क्या बात हुई लिखें / किस तरह की / क्या कहा, एक-दो लाइन में / सहेजा नोट बदला नहीं जा सकता। |
| crKinds | Talked / Warned / Praised / Other | बात की / चेतावनी दी / तारीफ़ की / और कुछ |
| crSaveNote / crNoteSaved | Save the note / Note saved | नोट सहेजें / नोट सहेजा गया |
| crIncident / crWhat / crCost / crLogInc / crNeedWhat / crIncLogged | Log an incident / What happened / What it cost / Log the incident / Choose what happened / Incident logged | घटना दर्ज करें / क्या हुआ / कितना ख़र्च / घटना दर्ज करें / क्या हुआ चुनें / घटना दर्ज हुई |
| crIncKinds | Scratch / Dent / Harsh braking / Overspeeding / Late trip / Cleanliness / Accident / Other | खरोंच / डेंट / झटके से ब्रेक / तेज़ रफ़्तार / देर से ट्रिप / सफ़ाई / एक्सीडेंट / और कुछ |
| crNames / crLeftN / crSuggested | Names to confirm / {0} left / Suggested: {0} · {1} reviews | नाम पक्के करें / {0} बाकी / सुझाव: {0} · {1} रिव्यू |
| crYes / crElse / crNotPerson / crAllDone | Yes, {0} / Someone else / Not a person / All names are confirmed | हाँ, {0} / कोई और / व्यक्ति नहीं / सब नाम पक्के हो गए |

---

## 6. S3: logins and PINs (`next/sheets/logins.js`, `logins.css`, words prefix `lg`)

Every control here needs the network. Offline: status rows stay, every action row is replaced by the one
"Needs a connection" row. Nothing is queued.

**No answer is not a no** (22 Dec 2026). A call that gets no answer within its limit (15 seconds; 25 for a crew's
PINs), or a server error, may have been carried out all the same. The row or the button comes back, and the words
say that no answer came and what to do, never that nothing was saved: "No answer came. It may be done already. Press
again to be sure." (`v2-contract.md` §2, rows 20-25.) Pressing again never makes a second login: the form carries a
random key, the same one until the server has answered. A new PIN asked for again is the same PIN, and it is shown once
the server has said yes; until then it is said that it may be working (§6.1).

### 6.1 Person sheet, group "Signing in" (`personSignin`)

Rows, top to bottom:
1. Status (not tappable), icon `key`: "Signs in as {login name}" with sub the login's role, or "No login yet".
2. "New PIN" (cap `manageCrewLogins`; only when a login exists, the reader may reset that role per §6.4, and it is not
   the reader's own). Chevron.
3. "Rename the login" (same conditions, own login allowed). Opens `lgRename`.
4. "Make a PIN for {name}" (cap `manageCrewLogins`; only when no login). Calls
   `Sync.registerRoster([{ id, name, role }])` -> `pinOnce` (D5).

**New PIN, step by step** (3 taps from the person, as UX §7):
1. Tap the row -> `Kit.dialog` title "Give {name} a new PIN?", body "Their current PIN stops working at once.", cancel
   "Cancel", ok "Make a new PIN", `danger: true`.
2. Ok -> the row's `right` reads "Working" and the row is `aria-disabled`. The PIN is made on the device with
   `crypto.getRandomValues` and sent with `Sync.setPin(userId, pin)`, retrying a server-rejected (400) PIN as
   `v2/screens/people.js:1950-1995` does. Never `Math.random`.
3. Success -> `pinOnce`. 403 -> toast "You cannot change this login." Anything else the server or the phone is sure of
   -> toast "No new PIN was made. Try again when there is a signal." The row comes back.
4. No answer -> `Kit.dialog`, because the person may be locked out until this is done and a toast is gone in three
   seconds: title "No answer came", body "{name}'s new PIN may already be working. Try again to see it.", cancel
   "Close", ok "Try again". Try again, and "New PIN" at any time later, sends the PIN of step 2 once more and shows it
   when the server has said yes. "Make a PIN for {name}" has the same dialog. Its PIN was in the answer that is lost, so
   Try again gives the person one made here, and the sheet under it is drawn again with the login and "New PIN".

### 6.2 Bus sheet: "Make PINs for this bus ({n})" (`busCrew`)

cap `manageCrewLogins`; title returns `null` when no seat-holder lacks a login. Icon `key`. Tap -> `Kit.dialog` title
"Make PINs for {n} people on {reg}?" (singular: "Make a PIN for {name} on {reg}?"), body "Each PIN is shown once.",
cancel "Cancel", ok "Make the PINs". Then `Sync.registerRoster` with those seat-holders, then `pinOnce` (batch). When that
fails their login records are there all the same, so this row is gone and the way on is each person's own sheet:
`Kit.note` "No answer came" with "The PINs may be made, but nobody has seen them." and "Open each person and press New
PIN.", or, when nothing was made, "No new PIN was made. Try again when there is a signal." with the last of those. One
person with no answer: the dialog of §6.1 step 4.

### 6.3 `pinOnce` — the show-once PIN

Opened only by `logins.js` itself with `Kit.sheet.open`, never through `ctx.open` (no PIN in `args`). Spec:
`{ name: 'pinOnce', modal: true, detent: 'large', confirmClose: {...} }`.

**One person.** Title "New PIN"; no sub. Body, centred column:
- `Kit.avatar({ size: 64 })`, then name (`pf-name`), then role (`pf-role`): the Profile sheet's classes.
- The PIN card `lg-pin`: the four digits as plain digits; `letter-spacing` spaces them, no space characters.
- `k-foot`, centred: "Shown once. Tell {name} now or write it down."
- Footer: primary "Done". It closes with `handle.close()` and never asks.

**A bus batch.** Title "PINs for {reg}". Body: one group, one row per person: avatar, title the name, sub the seat
(Driver 1 / Driver 2 / Conductor), `right` `{ html: '<span class="lg-pin-s">4817</span>' }`. A person the server did
not make a login for: `right` "Not made" in `--red`, and the footnote "{n} not made. Open that person and press New PIN."
(the bus's own row is gone by then: they all have a login record). Footer
primary "Done".

```
.lg-pin { margin: 20px 0 12px; padding: 22px 16px; background-color: var(--surface); border: 1px solid var(--border-card); border-radius: var(--r-20); text-align: center; font-size: var(--fs-44); line-height: 52px; font-weight: 600; letter-spacing: 14px; padding-left: 30px; font-variant-numeric: tabular-nums; color: var(--ink); user-select: none; }
.lg-pin-s { font-size: var(--fs-22); line-height: 26px; font-weight: 600; letter-spacing: 4px; color: var(--ink); font-variant-numeric: tabular-nums; user-select: none; }
```
(`padding-left` balances the trailing letter-spacing so the digits sit centred.) Width check: 4 x ~27px + 4 x 14px =
~164px in a 316px group.

**Closing.** `confirmClose`: title "Close without the PIN?", body "You cannot see it again. You would have to make a
new one.", cancel "Keep it open", ok "Close", danger. Applies to the close button, scrim, Esc, Back and drag.

**Never stored, never logged** (S3's test asserts each):
- The PIN lives in one closure variable in `logins.js`; `onClose` sets it to `null`. The kit removes the sheet's DOM.
  Before it is shown, a PIN that was sent and has no answer is kept in a second one, for whoever asked and nobody else,
  until the server has said yes or refused it.
- When whoever asked has signed out by the time the answer comes, it is not shown and nothing is said: somebody else may
  have the phone. They ask for a new one when they are back.
- It is never in: a word id or `W` string, a toast, the sheet title or sub, an `aria-live` region, a `data-*`
  attribute, `spec.args`, `history.state`, `localStorage`, `sessionStorage`, IndexedDB, `usage`, `console.*`, an error
  message, the URL. No Copy and no Share button (D4).
- On the desk it is a modal sheet (D3): the detail pane keeps every spec in its back stack and would re-draw the PIN.
- The print stylesheet (§7.6) hides everything that is not the slip clone, so a PIN on screen cannot be printed.

### 6.4 Who may act on whom (mirrors the server; the server stays the judge)

Owner: every login but their own. Supervisor: store, mechanic, driver, conductor. Nobody: their own PIN. A row the
reader may not act on is drawn without chevron and without `act`. A 403 still shows the toast above.

### 6.5 `staffLogins` (from the Profile row "Staff logins"; large; register)

Title "Staff logins"; sub "{n} logins". Body: one group per role, in this order with these heads: Owner, Supervisor,
Crew manager, Store, Mechanic, Office. Rows: avatar, title the name (", you" appended for the reader), sub the role,
chevron when the reader may act (§6.4). No crew (drivers, conductors) here. Row -> `lgStaff` (second sheet; desk:
same pane, "Back to Staff logins"). Footer: primary "Add a login" (cap `manageStaff`). Offline: the list from the
cached `users`, no chevrons, the "Needs a connection" row first, footer empty. Empty (no staff yet): `Kit.empty({ icon:
'key', title: 'No staff logins yet' })`.

`lgStaff`: title the name; sub the role. Group: "New PIN" (same flow as §6.1), "Rename the login". Owner only, never
own: a last group with the destructive row "Delete this login" -> `Kit.dialog` title "Delete {name}'s login?", body
"They cannot sign in any more. Their past work stays.", Cancel · "Delete" (danger). `Sync.deleteStaff`; the row reads
"Working" meanwhile. Toast "Login deleted", for a login that is gone already too (404: the answer to the first press may
have been lost). The sheet closes back to the list.

`lgAdd` (large): title "New login". Group: Name (field). Heading "Role" + chips (owner: Supervisor, Crew manager,
Store, Mechanic, Office; supervisor: Store, Mechanic). Group: PIN (field, `type text`, `inputmode numeric`, `maxlength
4`, placeholder "4 digits", `autocomplete off`). Footer "Add the login"; hints "Type the name", "Choose the role",
"Type a 4-digit PIN". On success the field is cleared before the sheet closes; toast "Login added for {name}" (no
PIN). 400 -> `sh-err` under the PIN group: "This PIN is too easy to guess. Choose another." No answer -> there too, "No
answer came. It may be done already. Press again to be sure.": the form stays, and pressing again finds the login if it
was made (a toast, when the sheet has been closed meanwhile). 409 -> `lgWasDel` there: this form's login was made and the
owner has deleted it since. (Until 22 Dec 2026 a 409 was to say "{name} already has a login". The server never sent one,
and two people may have one name.)

`lgRename` (medium): title "Rename the login"; one `stack` field "Name", value the current name. Footer "Save the
name"; hint "Type the name". Toast "Name saved".

### 6.6 Copy (S3)

| Id | English | Hindi (draft) |
|---|---|---|
| lgHead / lgSignsAs / lgNone | Signing in / Signs in as {0} / No login yet | लॉगिन / {0} नाम से लॉगिन / अभी लॉगिन नहीं |
| lgNewPin / lgRename / lgMakeOne | New PIN / Rename the login / Make a PIN for {0} | नया PIN / लॉगिन का नाम बदलें / {0} का PIN बनाएँ |
| lgNewQ / lgStops / lgMake | Give {0} a new PIN? / Their current PIN stops working at once. / Make a new PIN | {0} को नया PIN दें? / उनका अभी का PIN तुरंत बंद हो जाएगा। / नया PIN बनाएँ |
| lgWorking / lgRefused / lgFailed | Working / You cannot change this login. / No new PIN was made. Try again when there is a signal. | हो रहा है / आप यह लॉगिन नहीं बदल सकते। / नया PIN नहीं बना। सिग्नल मिलने पर फिर कोशिश करें। |
| lgMaybe | No answer came. It may be done already. Press again to be sure. | जवाब नहीं आया। काम शायद हो चुका है। पक्का करने के लिए फिर दबाएँ। |
| lgNoAnswer / lgPinMaybe / lgAgain | No answer came / {0}'s new PIN may already be working. Try again to see it. / Try again | जवाब नहीं आया / {0} का नया PIN शायद चालू हो चुका है। देखने के लिए फिर कोशिश करें। / फिर कोशिश करें |
| lgBusMaybe / lgEach | The PINs may be made, but nobody has seen them. / Open each person and press New PIN. | PIN शायद बन चुके हैं, पर किसी ने देखे नहीं। / हर व्यक्ति को खोलें और नया PIN दबाएँ। |
| lgBusRow / lgBusQ / lgBusQ1 / lgOnce / lgMakeAll | Make PINs for this bus ({0}) / Make PINs for {0} people on {1}? / Make a PIN for {0} on {1}? / Each PIN is shown once. / Make the PINs | इस बस के PIN बनाएँ ({0}) / {1} के {0} लोगों के PIN बनाएँ? / {1} पर {0} का PIN बनाएँ? / हर PIN एक ही बार दिखेगा। / PIN बनाएँ |
| lgPinT / lgBusT / lgShown / lgDone | New PIN / PINs for {0} / Shown once. Tell {0} now or write it down. / Done | नया PIN / {0} के PIN / एक ही बार दिखेगा। {0} को अभी बताएँ या लिख लें। / हो गया |
| lgNotMade / lgNotMadeN | Not made / {0} not made. Open that person and press New PIN. | नहीं बना / {0} नहीं बने। उस व्यक्ति को खोलें और नया PIN दबाएँ। |
| lgWasDel | {0}'s login was deleted. Only the owner can bring it back. | {0} का लॉगिन हटाया जा चुका है। इसे सिर्फ़ मालिक वापस ला सकते हैं। |
| lgOnlyOwner | Only the owner can bring back a deleted login. | हटाया गया लॉगिन सिर्फ़ मालिक वापस ला सकते हैं। |
| lgCloseQ / lgCloseMsg / lgKeep / lgClose | Close without the PIN? / You cannot see it again. You would have to make a new one. / Keep it open / Close | PIN के बिना बंद करें? / यह फिर नहीं दिखेगा। नया बनाना पड़ेगा। / खुला रखें / बंद करें |
| lgStaff / lgCount / lgYou | Staff logins / {0} logins / {0}, you | स्टाफ़ लॉगिन / {0} लॉगिन / {0}, आप |
| lgAdd / lgNew / lgRole / lgPin / lgPinPh | Add a login / New login / Role / PIN / 4 digits | लॉगिन जोड़ें / नया लॉगिन / काम / PIN / 4 अंक |
| lgAddSave / lgNeedRole / lgNeedPin / lgAdded | Add the login / Choose the role / Type a 4-digit PIN / Login added for {0} | लॉगिन जोड़ें / काम चुनें / 4 अंकों का PIN लिखें / {0} का लॉगिन जुड़ गया |
| lgEasy | This PIN is too easy to guess. Choose another. | यह PIN आसानी से पहचाना जा सकता है। दूसरा चुनें। |
| lgDelete / lgDeleteQ / lgDeleteMsg / lgDeleted | Delete this login / Delete {0}'s login? / They cannot sign in any more. Their past work stays. / Login deleted | यह लॉगिन हटाएँ / {0} का लॉगिन हटाएँ? / वे अब लॉगिन नहीं कर पाएँगे। उनका पुराना काम रहेगा। / लॉगिन हटाया गया |
| lgSaveName / lgNameSaved / lgNoStaff | Save the name / Name saved / No staff logins yet | नाम सहेजें / नाम सहेजा गया / अभी कोई स्टाफ़ लॉगिन नहीं |

---

## 7. S4: tyres, batteries and gate passes (`next/sheets/passes.js`, `passes.css`, words prefix `gp`)

### 7.1 `passes` register (large)

Title "Gate passes"; sub "{n} at the vendor".
1. `Kit.chips` `gpView`: "At the vendor {n}" (default), "Out 14+ days {n}", "Back {n}" (returned in the last 30 days,
   D11), "All {n}".
2. `Kit.search` placeholder "Search vendor, part, serial or bus".
3. One group. Row: title "{unit} · {reg}", sub "{vendor} · Pass {no}" (`sh-wrap`), right for an open pass a badge
   "{n} d out" (`k-b-green` under 7 days, `k-b-amber` 7-13, `k-b-red` 14 and over; "Today" when 0), for a returned pass
   text "Back {6 Dec}". Order: open, oldest first; then returned, newest first. Cap 200. Row -> `pass`.
4. No footer: a pass is issued from a job card or a piece.
Empty: `Kit.empty({ icon: 'truck', title: 'No gate passes yet' })`. Filter empty: muted row "Nothing at the vendor" /
"Nothing out 14 days or more" / "Nothing came back in 30 days".

Slot rows reaching it (all icon `truck`, title "Gate passes", `right` the open count, cap `gatePass`): `yardAway`,
`counterMore`, `tonightFoot`; and inside `workshop` through Yard's Away segment. Inbox's outside-unit row opens `pass`.

### 7.2 `passNew` (large)

Opened by `jobActions` "Send a unit out" (cap `gatePass`; the host also requires `outsideJob`) or a piece's "Send out
for repair". `id` and `no` are minted when the sheet opens. Title "Gate pass {no}"; sub the registration.
1. `fl-block` "From the bus" (`fl-block-t`), three `fl-line` rows: Registration, Engine number, Chassis number; a
   missing value reads "Not on the register" in `--text-2`.
2. Group: Vendor (`stack`, `list` known vendors, required), Part sent (`stack`, placeholder "Alternator", required),
   Serial number (`stack`, `autocap`).
3. Picker row "Tracked piece", right "None" or "{piece} · {serial}" (pre-filled from a piece; picker lists that bus's
   fitted pieces).
4. Heading "Remark" + long text, placeholder "Rewinding".
5. Footer primary "Issue the pass"; hints "Type the vendor", "Type the part".
On save the same sheet's body is replaced by the slip (§7.3) with `h.update`, the title stays, toast "Pass issued".
A second save of an open pass updates the same row.

### 7.3 `pass` (the slip; large)

Title "Gate pass {no}"; sub a badge: "Out · {n} d" (age tone as 7.1) or "Back" green, plus "Not sent yet" when pending.
Body:
1. The slip card `gp-slip` (what is printed, §7.6):
   - top line: garage name (from `meta`) `gp-org`, right "No. {no}" and the date `gp-no`;
   - label "Gate pass" `gp-kind`;
   - key/value grid `gp-kv`: Registration, Engine no., Chassis no., Part, Serial no., Vendor, Remark, For job card
     ("{problem} · {date}" or "—"), Vendor charged (only for `outsideJob` holders, only once returned);
   - signature row `gp-sig`, three cells: "Issued by" + the name, "Received by" + a blank line, "Auth. Sig" + blank.
2. When returned: a group with rows Back on (date), Received by, Serial on return (right in `--red` with badge
   "Did not match" `k-b-red` when `serialMismatch`), Bill photo (opens the photo).
3. Footer: secondary "Print" (icon `print`), and for an open pass a primary "Received back" (cap `gatePass`); stacked in
   Hindi. A pass returned on another phone: on the next draw "Received back" is gone.

```
.gp-slip { padding: 18px 16px; background-color: var(--surface); border: 1px solid var(--border); border-radius: var(--r-20); }
.gp-top { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; }
.gp-org { font-size: var(--fs-15); line-height: 20px; font-weight: 600; }
.gp-no { font-size: var(--fs-12); line-height: 16px; color: var(--text-2); text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.gp-kind { margin-top: 2px; font-size: var(--fs-12); line-height: 16px; color: var(--text-2); }
.gp-kv { display: grid; grid-template-columns: 40% 60%; row-gap: 8px; margin-top: 14px; font-size: var(--fs-13); line-height: 18px; }
.gp-kv dt { color: var(--text-2); }
.gp-kv dd { margin: 0; font-weight: 500; word-break: break-word; }
.gp-sig { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 10px; margin-top: 22px; font-size: var(--fs-11); line-height: 14px; color: var(--text-2); }
.gp-sig span { display: block; padding-top: 22px; border-bottom: 1px solid var(--ink); color: var(--ink); font-size: var(--fs-12); }
:lang(hi) .gp-kv, :lang(hi) .gp-sig { line-height: 20px; }
```
`gp-kv` is a `<dl>`; `gp-sig` cells are `<div>` with the label text then a `<span>` holding the name or nothing.

### 7.4 `passBack` (large)

Title "Received back"; sub "Pass {no} · {part}".
1. `sh-fact` "Sent out with serial {serial}" (absent when none was recorded).
2. Group: Serial on the returned part (`stack`, `autocap`).
3. `ct-slot` "Vendor's bill".
4. Group: What they charged (`numeric`, `unit` "₹"), only for `outsideJob` holders (D12).
5. Heading "Remark" + long text.
6. For a tracked piece: heading "Where it goes" + chips "Back on {reg}" / "On the shelf as a spare" (required).
7. Footer primary "Mark as received"; hints "Type the serial on the part" (when one went out), "Choose where it goes".
Mismatch (`Outside.mismatch`) -> `Kit.dialog` title "The serial does not match", body "Sent out: {a}. Came back: {b}.",
cancel "Look again", ok "Record it and flag it". If the pass is already returned at open or at save: the body is one
`fl-callout fl-callout-ok` "Received on {date} by {name}" and no footer. Toast "Marked as received".

### 7.5 Tyres and batteries: `pieces`, `gpPiece`, `gpFit`

Slot rows: title "Tyres and batteries", icon `tyre`, cap `manageComponents`: `fuelFoot`, `counterMore`, `tonightFoot`;
`partActions` "Fit, remove or send out" opens `pieces` filtered to that part.

`pieces` (large; register): title "Tyres and batteries"; sub "{n} pieces". Chips `gpState`: "In service {n}" (default),
"Removed {n}", "Sent out {n}", "Refurbished {n}", "Scrapped {n}". Search "Search piece, serial or bus". Row: icon
`tyre` or `power` (battery) in a grey tile, title "{piece} · {serial}", sub "{reg} · {position}" or the state
(`sh-wrap`), right `Kit.ago(changedAt)`. Cap 200. Row -> `gpPiece`. Footer primary "Fit a piece" -> `gpFit`.
Empty: `Kit.empty({ icon: 'tyre', title: 'No tyres or batteries recorded' })`.

`gpPiece` (large): title the piece; sub the serial. Facts group: State, Bus, Position, Since, Warranty ("In warranty to
{date}" green / "Warranty ended {date}" / "Not recorded"). Actions group by state:
- in service: "Remove from {reg}" -> `Kit.dialog` title "Remove {serial} from {reg}?", body "It goes on the shelf as
  removed.", Cancel · "Remove" (danger); "Send out for repair" -> `passNew` with the piece.
- removed or refurbished: "Fit on a bus" -> `gpFit` with the piece; "Send out for repair".
- sent out: "Back from the vendor" -> `passBack` of its open pass.

`gpFit` (large): title "Fit a piece".
1. Picker row "Piece": shelf pieces (removed, refurbished), then two last items "A new tyre, not on the list" and "A
   new battery, not on the list".
2. For a new one: group Number on it (`stack`, `autocap`, required), Cost (`numeric`, `unit` "₹"), Warranty (battery
   only; `numeric`, `unit` "months").
3. Picker row "Bus".
4. Heading "Position" + chips from `v2/screens/fuel.js` `POSITIONS` for the kind, same labels and order.
5. Footer primary "Fit it"; hints "Choose the piece", "Type the number on it", "Choose the bus", "Choose the position".
A taken position -> `Kit.dialog` title "{position} on {reg} has {serial}", body "It comes off and goes on the shelf.",
Cancel · "Swap them". Toast "Fitted on {reg}".

### 7.6 Print stylesheet (in `passes.css`)

"Print" does: clone the `gp-slip` node twice into a new `<div class="gp-print">` appended to `document.body`, the first
headed "Office copy", the second "Vendor copy", separated by a dashed cut line; call `window.print()`; remove the
clone on `afterprint` (and after 60s as a fallback). The clone carries English labels whatever the app language
(D10): `passes.js` draws it with a fixed English label table, not with `W`. Printing straight from the sheet would
fight the fixed, transformed sheet and the frame's `overflow: hidden`.

```
.gp-print { display: none; }
@media print {
  @page { size: A4 portrait; margin: 12mm; }
  html, body { height: auto; overflow: visible; background-color: var(--surface); }
  body > * { display: none !important; }
  body > .gp-print { display: block !important; color: var(--ink); font-family: var(--font); }
  .gp-print .gp-copy { height: 128mm; padding: 6mm 2mm; page-break-inside: avoid; break-inside: avoid; }
  .gp-print .gp-copy + .gp-copy { border-top: 1px dashed var(--ink); }
  .gp-print .gp-copy-t { font-size: var(--fs-11); line-height: 14px; color: var(--ink); text-align: right; }
  .gp-print .gp-slip { border: 1px solid var(--ink); border-radius: 0; padding: 6mm; }
  .gp-print .gp-org { font-size: var(--fs-20); line-height: 26px; }
  .gp-print .gp-kv { font-size: var(--fs-14); line-height: 20px; row-gap: 6px; }
  .gp-print .gp-kv dt, .gp-print .gp-no, .gp-print .gp-kind, .gp-print .gp-sig { color: var(--ink); }
  .gp-print .gp-sig span { padding-top: 14mm; }
}
```
Two copies fit one A4 sheet (2 x 128mm within 273mm). No colour is needed to read it; nothing on it is grey-only
meaning. Test: render the clone at 794px wide in print media emulation; assert one page and both copies present.

### 7.7 Copy (S4)

| Id | English | Hindi (draft) |
|---|---|---|
| gpPasses / gpAtVendorN | Gate passes / {0} at the vendor | गेट पास / {0} मिस्त्री के पास |
| gpAtVendor / gpOld / gpBackChip / gpAll | At the vendor / Out 14+ days / Back / All | मिस्त्री के पास / 14+ दिन से बाहर / वापस आए / सब |
| gpSearch / gpRowSub / gpDaysOut / gpToday / gpBackOn | Search vendor, part, serial or bus / {0} · Pass {1} / {0} d out / Today / Back {0} | मिस्त्री, पुर्ज़ा, सीरियल या बस खोजें / {0} · पास {1} / {0} दिन से बाहर / आज / {0} को वापस |
| gpNone / gpNoneVendor / gpNoneOld / gpNoneBack | No gate passes yet / Nothing at the vendor / Nothing out 14 days or more / Nothing came back in 30 days | अभी कोई गेट पास नहीं / मिस्त्री के पास कुछ नहीं / 14 दिन से ज़्यादा बाहर कुछ नहीं / 30 दिन में कुछ वापस नहीं आया |
| gpSendOut / gpSendRepair / gpTitle | Send a unit out / Send out for repair / Gate pass {0} | पुर्ज़ा बाहर भेजें / मरम्मत के लिए भेजें / गेट पास {0} |
| gpFromBus / gpReg / gpEngine / gpChassis / gpNotOnReg | From the bus / Registration / Engine number / Chassis number / Not on the register | बस से / रजिस्ट्रेशन नंबर / इंजन नंबर / चेसिस नंबर / रजिस्टर में नहीं |
| gpVendor / gpPart / gpPartPh / gpSerial / gpPiece / gpNoPiece | Vendor / Part sent / Alternator / Serial number / Tracked piece / None | मिस्त्री / भेजा गया पुर्ज़ा / अल्टरनेटर / सीरियल नंबर / दर्ज पुर्ज़ा / कोई नहीं |
| gpRemark / gpRemarkPh / gpIssue / gpNeedVendor / gpNeedPart / gpIssued | Remark / Rewinding / Issue the pass / Type the vendor / Type the part / Pass issued | टिप्पणी / रिवाइंडिंग / पास जारी करें / मिस्त्री का नाम लिखें / पुर्ज़ा लिखें / पास जारी हुआ |
| gpOutDays / gpBack / gpNotSent | Out · {0} d / Back / Not sent yet | बाहर · {0} दिन / वापस / अभी भेजा नहीं गया |
| gpKind / gpNo / gpForJob / gpCharged | Gate pass / No. {0} / For job card / Vendor charged | गेट पास / नं. {0} / जॉब कार्ड के लिए / मिस्त्री ने लिए |
| gpIssuedBy / gpReceivedBy / gpAuth | Issued by / Received by / Auth. Sig | जारी किया / प्राप्त किया / अधिकृत हस्ताक्षर |
| gpPrint / gpReceived / gpBackOnDate / gpSerialBack / gpNoMatch / gpBillPhoto | Print / Received back / Back on / Serial on return / Did not match / Bill photo | प्रिंट / वापस मिला / वापसी की तारीख / वापसी पर सीरियल / मेल नहीं खाया / बिल की फ़ोटो |
| gpSentWith / gpSerialRet / gpChargedF / gpWhere / gpOnBus / gpShelf | Sent out with serial {0} / Serial on the returned part / What they charged / Where it goes / Back on {0} / On the shelf as a spare | सीरियल {0} के साथ भेजा था / लौटे पुर्ज़े का सीरियल / उन्होंने कितना लिया / कहाँ जाएगा / वापस {0} पर / स्पेयर के रूप में शेल्फ़ पर |
| gpMarkRec / gpNeedSerial / gpNeedWhere / gpMarked | Mark as received / Type the serial on the part / Choose where it goes / Marked as received | वापस मिला दर्ज करें / पुर्ज़े का सीरियल लिखें / कहाँ जाएगा चुनें / वापस मिला दर्ज हुआ |
| gpMismatchT / gpMismatchM / gpLookAgain / gpFlag / gpAlready | The serial does not match / Sent out: {0}. Came back: {1}. / Look again / Record it and flag it / Received on {0} by {1} | सीरियल मेल नहीं खाता / भेजा: {0}। लौटा: {1}। / फिर देखें / दर्ज करें और निशान लगाएँ / {0} को {1} ने लिया |
| gpPieces / gpPiecesN / gpFitRemove | Tyres and batteries / {0} pieces / Fit, remove or send out | टायर और बैटरी / {0} पीस / लगाएँ, उतारें या भेजें |
| gpStates | In service / Removed / Sent out / Refurbished / Scrapped | चालू / उतारा गया / बाहर भेजा / ठीक होकर आया / कबाड़ |
| gpSearchP / gpNoPieces / gpFitA | Search piece, serial or bus / No tyres or batteries recorded / Fit a piece | पीस, सीरियल या बस खोजें / कोई टायर या बैटरी दर्ज नहीं / पीस लगाएँ |
| gpState / gpBus / gpPos / gpSince / gpWarranty | State / Bus / Position / Since / Warranty | हालत / बस / जगह / कब से / वारंटी |
| gpRemoveFrom / gpRemoveQ / gpRemoveMsg / gpFitOn / gpBackVendor | Remove from {0} / Remove {0} from {1}? / It goes on the shelf as removed. / Fit on a bus / Back from the vendor | {0} से उतारें / {1} से {0} उतारें? / यह उतारे गए के रूप में शेल्फ़ पर जाएगा। / बस पर लगाएँ / मिस्त्री से वापस |
| gpNewTyre / gpNewBattery / gpNumberOn / gpCost / gpMonths | A new tyre, not on the list / A new battery, not on the list / Number on it / Cost / months | नया टायर, सूची में नहीं / नई बैटरी, सूची में नहीं / उस पर लिखा नंबर / क़ीमत / महीने |
| gpFitIt / gpNeedPiece / gpNeedNo / gpNeedBus / gpNeedPos | Fit it / Choose the piece / Type the number on it / Choose the bus / Choose the position | लगाएँ / पीस चुनें / उस पर लिखा नंबर लिखें / बस चुनें / जगह चुनें |
| gpTakenT / gpTakenM / gpSwap / gpFitted | {0} on {1} has {2} / It comes off and goes on the shelf. / Swap them / Fitted on {0} | {1} पर {0} में {2} लगा है / वह उतरकर शेल्फ़ पर जाएगा। / बदल दें / {0} पर लगाया |
| gpOffice / gpVendorCopy | Office copy / Vendor copy | (print is English only) |

---

## 8. S5: stock and warranty (`next/sheets/stock.js`, `stock.css`, words prefix `sk`)

### 8.1 Decision: Stock is the fifth Fleet segment (D1)

It fits at 360px in both languages, so no fold is needed. Arithmetic, from the live CSS: the screen column is
360 - 2 x 20 (`--gutter`) = 320px; `.k-seg` padding 4px each side leaves 312px; five columns = 62.4px; `.k-seg-b`
padding 4px each side leaves **54px of text per segment** at 12px / 500.
- English, Inter 12px/500: "Buses" ~33px, "People" ~39px, "Fuel" ~25px, "Money" ~38px, "Reviews" ~46px, "Stock"
  ~33px. Widest leaves 8px. Segoe UI fallback is narrower.
- Hindi (Mangal on Windows 7, Noto Sans Devanagari elsewhere, 12px): बसें, लोग, ईंधन, पैसा, रिव्यू, स्टॉक are 2-4
  clusters each, ~20-30px. The widest leaves over 20px.
Order: appended **last** (Buses, People, Fuel, Reviews|Money, Stock), so the supervisor's Money keeps its place and
`segments()` only gains a push behind `can('viewStore')`. The kit already places a fifth thumb (`data-i="4"`).
**The test is the guard** (S5 owns it): at 360x740, in `en` and `hi`, as owner and as supervisor, every `.k-seg-b`
has `scrollWidth <= clientWidth + 1`. If a later sixth segment or a longer word turns it red, the fold is: Stock
leaves the segments and becomes a row "Stock" (icon `box`) at the top of the Buses segment, opening the same body as a
sheet. Builders do not choose the fold; this paragraph does.

Words: `skStock` "Stock" / "स्टॉक".

### 8.2 Stock segment body (owner, supervisor)

1. `sh-tool`: `Kit.search` placeholder "Search parts" + the + button (cap `receiveStock`, `aria-label` "Stock arrived",
   opens `stockIn`).
2. While a query is typed: results from Counter's exported search (cap 50, then `k-foot` "Showing the first 50. Type
   more to narrow it."). Row: title the part name, sub "Shelf {location}" (`sh-wrap`), right "{qty} on the shelf"
   (`k-tone-amber` at or under the reorder level). No match: muted row "Nothing matches {q}".
3. No query: section "Low on the shelf" (`k-section`, right meta "{n}"), group of up to 8 rows as the Counter's lows
   (`dot: 'amber'`, right "{qty} left, reorder at {level}"), a "See all {n}" row opening `ctLow` past 8. None low: muted
   row "Nothing is low". Then a group with one row "Under warranty" (icon `shield`, right the in-warranty count,
   cap `viewWarranty`) -> `warranty`.
Part rows open the existing `part` sheet. Loading: `Kit.skeleton(3)` under the search. Desk: the same body in the list
pane; ITEMS line `{ id: 'stock', screen: 'fleet', seg: 'stock', word: 'skStock', icon: 'box', roles: ['owner',
'supervisor'], caps: ['viewStore'], sec: { owner: 'fleet', supervisor: 'fleet' } }`, placed after `fuel`.

### 8.3 Mechanic: parts in My work's search

`searchHtml` returns two groups when the query has 2+ characters: "Your job cards" (the existing list; heading only when
both have hits) and "Parts" (up to 8 rows from Counter's search; row as 8.2; then a muted row "Type more to see other
parts" when there are more). A part row opens `part`, which for a mechanic shows only on-the-shelf count and shelf
location (its other rows are already cap-gated). `parts` is loaded on the first query, not on My work's open (the
mechanic's home must not pay for 2,384 rows it may never search); while it loads, the Parts group is
`Kit.skeleton(1)`.

### 8.4 `warranty` (large; register)

Title "Under warranty"; sub "{n} in warranty". Chips `skW`: "In warranty {n}" (default), "Ended {n}". Search "Search
piece, serial or bus". Row: icon `shield` grey tile, title "{piece} · {serial}", sub "{reg} · {position}" or "On the
shelf" (`sh-wrap`), right "To {12 Mar 2027}" in `k-tone-green`, or `k-tone-amber` when 30 days or fewer are left;
ended: "Ended {3 Jan}" in `k-tone-grey`. Order: in warranty, soonest end first; ended, latest end first. Cap 200. Row -> `gpPiece` when
S4 is present, else no `act`. Footnote: "{n} pieces have no warranty recorded." (left out of both lists, never counted
as ended). Empty: `Kit.empty({ icon: 'shield', title: 'No piece has a warranty recorded' })`.
Reached from: Stock segment row, `counterMore` "Under warranty" (cap `viewWarranty`, icon `shield`).

### 8.5 Copy (S5)

| Id | English | Hindi (draft) |
|---|---|---|
| skStock / skSearch / skArrived | Stock / Search parts / Stock arrived | स्टॉक / पुर्ज़े खोजें / स्टॉक आया |
| skFirst50 / skNoMatch / skOnShelf / skShelf | Showing the first 50. Type more to narrow it. / Nothing matches {0} / {0} on the shelf / Shelf {0} | पहले 50 दिखाए हैं। छाँटने के लिए और लिखिए। / {0} से कुछ नहीं मिला / शेल्फ़ पर {0} / शेल्फ़ {0} |
| skLow / skLowRow / skNoneLow / skSeeAll | Low on the shelf / {0} left, reorder at {1} / Nothing is low / See all {0} | शेल्फ़ पर कम / {0} बचे, {1} पर मँगाएँ / कुछ कम नहीं / सब {0} देखें |
| skWarranty / skInN / skIn / skEnded | Under warranty / {0} in warranty / In warranty / Ended | वारंटी में / {0} वारंटी में / वारंटी में / ख़त्म |
| skTo / skEndedOn / skShelfPiece / skNoRecord / skNone | To {0} / Ended {0} / On the shelf / {0} pieces have no warranty recorded. / No piece has a warranty recorded | {0} तक / {0} को ख़त्म / शेल्फ़ पर / {0} पीस की वारंटी दर्ज नहीं। / किसी पीस की वारंटी दर्ज नहीं |
| skYourCards / skParts / skMoreParts | Your job cards / Parts / Type more to see other parts | आपके जॉब कार्ड / पुर्ज़े / और पुर्ज़े देखने के लिए और लिखिए |

---

## 9. S6: workshop and scoreboard (`next/sheets/workshop.js`, `workshop.css`, words prefix `ws`)

### 9.1 `workshop` (large)

Title "In the workshop"; sub "{n} open". For `addJob` holders the first element is `Kit.button` "New job card" (icon
`plus`, primary) opening `newJob`; for others (store) it is not in the DOM. Then `NextYard.body(ctx, { sheet: true })`:
Yard's own segmented control (Yard / Away / Done today), cards oldest first, Mechanics group (with `yardMech`'s See
all). Taps inside open the job sheet as the second sheet. Opened from Today's "In the workshop" tile (owner) and
`counterMore` "Job cards" (cap `viewJobs`, icon `list`, store). States are Yard's.

### 9.2 `mechBoard` (large; register)

Title "Mechanics"; sub "Last 90 days". Phone: one group, a row per mechanic, sorted by open (most first) then name:
avatar, title the name, sub "{open} open · {away} away · {back} sent back" (`sh-wrap`), right "{d} d in the bay"
(one decimal). Any unknown figure is "—" in its place. Row -> `yardMech`. No blended score anywhere.
Desk (the detail pane is 660px or wider): the same data as a table:

```
.ws-table { width: 100%; border-collapse: collapse; font-size: var(--fs-13); line-height: 18px; }
.ws-table th { padding: 8px 10px; text-align: right; font-size: var(--fs-11); font-weight: 500; color: var(--text-2); border-bottom: 1px solid var(--hairline); }
.ws-table td { height: 44px; padding: 0 10px; text-align: right; font-variant-numeric: tabular-nums; border-bottom: 1px solid var(--hairline); }
.ws-table th:first-child, .ws-table td:first-child { text-align: left; font-weight: 600; }
.ws-table tr[data-act]:hover td { background-color: var(--bg); }
.ws-phone { display: block; } .ws-desk { display: none; }
.dk .ws-phone { display: none; } .dk .ws-desk { display: block; }
```
Columns: Mechanic, Open, Away, Sent back, Days in the bay. A row is a `<tr data-act="wsMech" data-args="{id}"
tabindex="0">`; Enter opens it. Reached by `yardMech` See all and from the owner's `workshop`. Empty: muted row "No
mechanics on the list".

### 9.3 `myScore` (medium)

Title "Your score"; sub "Last 90 days". One group, three rows, `right` the figure in `--fs-15` 600: "Open now" {n},
"Sent back" {n}, "Days in the bay, on average" {d.d} or "—". `k-foot` "Updated {ago}". Nothing about other mechanics.
`myworkFoot` entry: cap `viewJobs`, icon `trend`, title "Your score".

### 9.4 Copy (S6)

| Id | English | Hindi (draft) |
|---|---|---|
| wsShop / wsOpenN / wsNewJob / wsCards | In the workshop / {0} open / New job card / Job cards | वर्कशॉप में / {0} खुले / नया जॉब कार्ड / जॉब कार्ड |
| wsMechs / ws90 / wsSub / wsDays | Mechanics / Last 90 days / {0} open · {1} away · {2} sent back / {0} d in the bay | मैकेनिक / पिछले 90 दिन / {0} खुले · {1} बाहर · {2} वापस भेजे / बे में {0} दिन |
| wsColMech / wsColOpen / wsColAway / wsColBack / wsColDays | Mechanic / Open / Away / Sent back / Days in the bay | मैकेनिक / खुले / बाहर / वापस भेजे / बे में दिन |
| wsNoMech / wsScore / wsOpenNow / wsBack / wsAvg / wsUpdated | No mechanics on the list / Your score / Open now / Sent back / Days in the bay, on average / Updated {0} | सूची में कोई मैकेनिक नहीं / आपका स्कोर / अभी खुले / वापस भेजे / बे में औसत दिन / {0} अपडेट हुआ |

---

## 10. Shared copy (S0, prefix `sh`)

| Id | English | Hindi (draft) |
|---|---|---|
| shSaving / shNotSaved / shSavedPhone | Saving / Not saved. Try again. / Saved on this phone. It will send when there is a signal. | सहेज रहे हैं / सहेजा नहीं गया। फिर कोशिश करें। / इस फ़ोन पर सहेजा। सिग्नल मिलने पर चला जाएगा। |
| shOffline / shNotSent / shMore / shNothing | Needs a connection / Not sent yet / Show {0} more / Nothing matches {0} | इंटरनेट चाहिए / अभी भेजा नहीं गया / {0} और दिखाएँ / {0} से कुछ नहीं मिला |
| shCouldNot / shRefresh / shNoOpen / shAsk | Could not load {0} / Could not refresh · {0} / You cannot open this / Ask the owner if you need it. | {0} लोड नहीं हुआ / ताज़ा नहीं हुआ · {0} / आप इसे नहीं खोल सकते / ज़रूरत हो तो मालिक से पूछें। |

Copy rules (ui.md §5) hold: sentence case, no exclamation marks, buttons name the result, every count has a singular,
24-hour times, `₹` via `fmt.rupees`, registrations as recorded. All Hindi above is the author's draft and goes on the
owner's review list; nothing is left pending (`hi: ''`).

---

## 11. What a builder must not change, and what they may

**Must not change:**
- The Kit components named for each place; no new sheet, row, button, chip or segment style. No new colour, no hex.
- The slot names, orders and caps in §2.2; a row with no cap.
- Save behaviour (§3.3): disabled-with-reason, "Saving", re-read before put, the toasts.
- Everything in §6.3 (PIN): opened outside `ctx.open`, modal on desk, `confirmClose`, no copy/share, nulled on close,
  absent from every store and log listed.
- The print mechanism (clone, two copies, English labels) and the 200-row caps.
- The fifth-segment decision and its fold (§8.1).
- The single new animation (§3.7); no stagger, no count-up.
- Any copy string, in either language, without the owner's review.

**May:**
- Internal function names, file layout inside the slice's own files, the order of `onOpen` wiring.
- Hindi line-height tweaks within `:lang(hi)` rules in the slice's own css, if the 360px test needs them.
- Replace a measured-slow path (e.g. the `gpsevents` pass, §4.3) with an index, if the number says so and is in the
  commit.

---

## 12. Decisions this stage made that change or add to the UX doc

| # | Decision | UX doc reference |
|---|---|---|
| D1 | Stock fits as the **fifth Fleet segment** at 360px in English and Hindi; appended last; a test guards it; the fold if it ever fails is a row on Buses. | S5 open question |
| D2 | `--d-sheet` 300ms -> 250ms so every overlay enters in 250ms ease-out. Affects every existing sheet. | (floor rule in the brief) |
| D3 | `pinOnce` is a modal sheet on the desk, not the detail pane (the pane's back stack would keep and re-draw the PIN). Needs the S0 `spec.modal` desk-host exemption. | §9 Desk: "every new sheet in the detail pane" |
| D4 | No Copy or Share on a shown PIN (a PIN in a clipboard or chat history is a stored PIN). | F5 |
| D5 | A person with no login gets "Make a PIN for {name}" on the person sheet (one-person `registerRoster`), not only the per-bus batch. Otherwise a crew member without a seat can never get a login. | F5 |
| D6 | The "A fill cannot be changed..." line is a footnote above Save for non-editors, not a message after saving (a 3s toast is too short for two sentences on a slow phone). | F4 |
| D7 | A duplicate on Add a person opens a second sheet `crDup` (three answers do not fit a two-button dialog). | F7 |
| D8 | Tyres and batteries needs two sheets the UX does not name: `gpPiece` (one piece and its actions) and `gpFit`. "Remove" is a dialog. | F11 |
| D9 | `busGps` rewrites `bus.regNo`, so the bus is shown under the tracker's spelling everywhere. The sheet applies the duplicate check. The owner should confirm this is wanted. | F1 |
| D10 | Print gives two copies (office, vendor) on one A4 sheet, with English labels whatever the app language. The on-screen slip follows the app language. | F10 |
| D11 | The "Back" count on gate passes means returned in the last 30 days (an all-time count grows without end). | F10 |
| D12 | "What they charged" on `passBack` is shown only to `outsideJob` holders; for others the cost stays unset. | F10, §6 vendor money |
| D13 | The coaching note is read-only: approve sends it as written. If v2 lets the manager edit it first (`people.js:298-316`), the three blocks become text areas; the builder checks v2 and says which. | F7 |
| D14 | Staff a supervisor may not manage are listed without chevron. The role choices in Add a login differ by role (§6.5). Both must match the server; the builder confirms against `sync_server.py`. | F5 |
| D15 | "Names to confirm" on People is hidden offline (its sheet needs the server). | F7, §6 offline |
| D16 | Review actions appear only on a review with a traced crew member; two or more ask which person first. | F8, F9 |
| D17 | S0's scope grows: `App.slot` gains `order` and `link`; `Kit.field` gains options; `Kit.sheet` gains `confirmClose`; the desk host honours `spec.modal`; `sheets.css`; five icons; two tokens; paper and document rows become tappable. | §9 S0 |
