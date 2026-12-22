# Saathi Next parity: what v1 and v2 did that Next lost (UI)

Slug: `saathi-next-parity`. Stage 2 of the pipeline (`docs/v2/PIPELINE.md`). It specifies every screen in
`saathi-next-parity-ux.md` (commit `b50355a`) so that a builder has no decisions left. Code read at `b50355a`.

**Precedence.** For these screens, this doc wins over `saathi-next-ui.md`. Where it says nothing, these still hold:
- `saathi-next-ui.md` §4 (components), §4.19 (states), §5 (copy rules) and §6 (motion);
- `saathi-next-gaps-ui.md` §3 (sheet anatomy, fields, Save, states, desk, Hindi at 360px).

`next/tokens.css` is the one token file. The `--c-*`, `--s-*` and `--t-*` names in `saathi-next-ui.md` §1 are
superseded by it.

**Design skills applied.** `emil-design-eng`, for press feedback, what animates and what does not, and reduced motion.
`awwwards` was not applied: these are work screens, not public ones.

**The floor.** `scripts/check-css-floor.sh` was run on the one CSS block in this doc (§1.5), extracted from the doc as
it stands, on 18 Dec at 14:54.
- Result: within the Chrome 109 floor (exit 0).
- With a nested rule added, the same run went red: exit 1, "CSS nesting — Chrome 112".
- Every `var()` in the block names a token in `next/tokens.css`. The block has no hex, `rgb()`, `hsl()` or `inset`.
- Nothing here uses `oklch()`, `color-mix()`, nesting, `@starting-style` or view transitions. Icons are inline SVG
  from `next/icons.js`; no string here holds an emoji.

---

## 0. The shape of it, in one screen of text

- No role gains a tab. Every addition hangs off a tab or sheet that exists, through a slot (§2.4) or a named shared
  edit (§2.5).
- **Two sheets at most, as the kit is built today** (`next/kit.js` `openSheet`: a third sheet replaces the second
  sheet's body and title, and nothing else). So:
  - every step *inside* one of these sheets is drawn in that sheet, with a "Back" row: choosing a bus or a driver,
    making a new part, setting a reorder level, correcting a supplier, looking at a supplier's bill, adding expenses.
    This is the pattern `NextJob.pickInto` and the counter's `finder` already use (§2.2);
  - the read-only lists (Job history, A person's reviews, Who was on a bus) may be opened as a third sheet. They draw
    no footer, put nothing in the sub line, and work there (§3);
  - one form can be reached as a third sheet: Breakdown, when the owner reaches a bus sheet from Money. It draws its
    own footer (§11.2).
- One small kit addition, **K6** (§2.1): a sheet can say that it is clean again after a save, or that it holds work no
  `input` event reported. Without it, every sheet that stays open after a save would ask "Discard this?" on close.
- **One new animation:** the fade when a bill's reading fills the form, at most once per bill (§15). Everything else
  that moves is the kit's.
- **No new colour or token.** Every state colour is the kit's. Four classes and one keyframe rule are added (§1.5).

---

## 1. Foundations

### 1.1 Files

**New** (each with a node test, as the gaps slices have):

| File | Global | Holds | Word prefix | Sheets it registers |
|---|---|---|---|---|
| `next/sheets/step.js` | `NextStep` | In-sheet steps (§2.2) | none (uses `back`) | none |
| `next/sheets/billread.js` | `NextBillRead` | The bill reading: the `Sync.aiBill` call, the draft from the answer (v2 `matchPart`), the check sentences, the unit mapping. The pure parts run under node | `br` | none |
| `next/sheets/jobhistory.js` | `NextJobHistory` | Job history; the `yardDone` entry | `jh` | `jobHistory` |
| `next/sheets/reviewfind.js` | `NextReviewFind` | The review search (`match`), A person's reviews | `rf` | `personReviews` |
| `next/sheets/whowas.js` | `NextWhoWas` | Who was on a bus; the `tonightFoot` and `busCrew` entries | `ww` | `whoWas` |
| `next/sheets/breakdown.js` | `NextBreakdown` | The breakdown sheet, the bus sheet's breakdown group, the system words | `bd` | `breakdown` |
| `next/sheets/suppliers.js` | `NextSuppliers` | Suppliers and Supplier, the dues pass; the `counterMore` and `moneyOwed` entries | `sp` | `suppliers`, `supplier` |
| `next/sheets/tripcash.js` | `NextTripCash` | Trip cash (moved here from `money.js`, same sheet name), Trip, Give allowance | `tc` | `n4Trips`, `trip`, `tripGive` |
| `next/sheets/parity.css` | | §1.5 | | |

No prefix above is used by any word registered in `next/` today (checked by grep on 18 Dec).

**Changed:**

| File | Change |
|---|---|
| `next/kit.js`, `next/desk.js` | K6 (§2.1) |
| `next/app.js` | Word `shUpdated` (§16.1). `USAGE_ACTS` gains `trip:expenses`, `trip:close`, `part:level`, `supplier:details`, `bill:read` (§2.6) |
| `next/index.html` | `<script src="/duty.js">` after `/v2/seats.js`; the eight new scripts after `sheets/importxl.js` and before `desk.js`, in the order of the table above; `sheets/parity.css` after `sheets/adoption.css` |
| `next/sw.js` | The same nine files and `/duty.js` in the precache list. `CACHE` goes from `garage-saathi-next-4` to `garage-saathi-next-5`, or the office keeps the old files |
| `duty.js` (root) | Two pure additions for the lookup's budget (§17): `index(log)` and `seatHoldersIn(ix, busId, role, from, to)`. `seatHoldersDuring` and everything v1 calls stay as they are |
| `next/screens/counter.js` | P1 (§5, §6, §7). `ctBill`'s Supplier row opens the supplier (§12.3). The counter host orders Count a shelf and Bills (§2.4). Exports `billBody`, `markPaid` and `vendorOf` |
| `next/screens/jobcard.js` | N1 (§2.3) |
| `next/screens/fleet.js` | The bus sheet (§11.3), the person sheet's See all (§9.3), the reviews search (§9.1). Exports `rvCard` (one review card's markup) and `reviewDay` for `reviewfind.js` |
| `next/screens/yard.js` | The `yardDone` host (§2.4). Exports `haystack` for `jobhistory.js` (§8.2) |
| `next/screens/money.js` | The `moneyOwed` host (§2.4). `tripsSpec` and its registration move to `tripcash.js` |
| `next/screens/inbox.js` | The breakdown row's words and its average (§11.4) |
| `next/sheets/adoption.js` | One `adPl_` label per new sheet (§16.9) |

### 1.2 Tokens used

All by name, from `next/tokens.css`. Most arrive through the kit's own classes, which this spec uses unchanged.

| Token | Where |
|---|---|
| `--surface`, `--border-card`, `--r-16` | `.ct-stat`, which the tappable Reorder at tile keeps (§7) |
| `--border` | `.pa-stat` hover edge on the desk (§1.5) |
| `--ink` | `.pa-stat-a`, `.fl-backrow` (Back rows), `.ct-tint` and `.fl-tinttext` (action rows) |
| `--text-2` | `.k-muted` (Not recorded, Nobody on this seat, Nothing owed), `.sh-fact` lines, `.fl-lab-t` labels |
| `--age-warn` | `.fl-warn` lines: duplicate bill, items against total, a reading's checks, a breakdown logged in the last 12 hours, an open trip on the chosen bus |
| `--red` | `.sh-err` lines (a check after a tap), `.fl-danger` (Remove this item, Remove this row), right-hand amounts with `tone: 'red'` |
| `--fs-12` | `.pa-stat-a`, `.k-row-sub`, `.fl-warn`, `.sh-err`, `.sh-fact`, `.k-chip` |
| `--fs-13`, `--fs-14`, `--fs-15` | `.fl-lab-t`; `.fl-backrow`; `.k-field-l` and `.me-text` |
| `--hit` | `.fl-backrow` and `.fl-switch` are at least 44px tall |
| `--d-press`, `--e-press` | `.k-press` on `.pa-stat`, `.k-chip`, Kit rows and buttons |
| `--d-base`, `--e-out` | `.pa-arrive`, the reading's arrival fade (§15) |
| `--r-30`, `--sh-sheet`, `--d-sheet`, `--e-sheet`, `--scrim` | Sheets (kit) |
| `--z-dialog`, `--r-20` | Dialogs (kit): Close this trip?, Discard this?, Mark paid |
| `--toast-bg`, `--sh-toast`, `--z-toast` | Toasts (kit) |
| `--green(-soft)`, `--blue(-soft)`, `--amber(-soft)`, `--red(-soft)`, `--slate(-soft)` | `Kit.badge` tones `green`, `blue`, `orange`, `red`, `grey` |

### 1.3 Token changes

None. Nothing here needs a colour, a size or a duration the token file lacks.

### 1.4 Icons

One new icon in `next/icons.js`, `phone`, for the supplier's phone row (§12.2). It is Feather's handset (MIT), on the
24px box at the house stroke of 1.8:
```
phone: [D, 1.8, '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>'],
```
Every other icon exists: `back` (Back rows), `receipt` (Read the bill), `plus` (add rows), `clock` (Who was on a bus,
the reading's wait row), `list` (Every job card), `people` (Suppliers), `lock` (no permission), `cloud-off`
(offline), `money` and `star` (empty states).

### 1.5 CSS (`next/sheets/parity.css`, the whole file)

```css
/* next/sheets/parity.css: the classes the parity sheets add. Tokens only; everything else is the kit's. */
/* The part sheet's "Reorder at" tile, as a button for receiveStock holders. .ct-stat gives the box, .k-press the press. */
.pa-stat { width: 100%; font: inherit; color: inherit; text-align: left; cursor: pointer; }
.pa-stat-a { margin-top: 2px; font-size: var(--fs-12); line-height: 16px; font-weight: 600; color: var(--ink); }
@media (hover: hover) and (pointer: fine) { .pa-stat:hover { border-color: var(--border); } }
/* Figures that change while the reader watches (the reading's seconds, totals) keep their width. */
.pa-num { font-variant-numeric: tabular-nums; }
:lang(hi) .pa-stat-a { line-height: 20px; }
/* A bill's reading has just filled these groups: they fade up once (section 15). Opacity only, so it stays under
   reduced motion, and it starts at 0.35 so nothing appears from nothing. */
@keyframes pa-arrive { from { opacity: 0.35; } to { opacity: 1; } }
.pa-arrive { animation: pa-arrive var(--d-base) var(--e-out); }
```
- **Focus.** No rule here sets an outline, so the kit's `:focus-visible` ring holds everywhere: 2px `--ink` at a 2px
  offset, and -2px inside a group.
- **Pressed.** `.pa-stat` is pressed through `.k-press`: `scale(0.97)` over `--d-press` with `--e-press`.
- **Classes reused, not added:** `.fl-backrow`, `.fl-warn`, `.fl-danger`, `.fl-lab-t`, `.fl-switch`, `.fl-tinttext`
  (`floor.css`); `.ct-gap`, `.ct-more`, `.ct-tint`, `.ct-amt`, `.ct-stat`, `.ct-slot`, `.me-text` (`counter.css`);
  `.sh-wrap`, `.sh-err`, `.sh-fact`, `.sh-stack` (`sheets.css`); `.n4-count`, `.n4-more` (`fleet.css`). All of these
  files are linked on every page today.

---

## 2. Seams (stage 3 builds these first, each with a test)

### 2.1 Kit

**K6. `handle.dirty(on)`.**
- `next/kit.js` `handleOf` gains `dirty: function (on) { e.dirty = !!on; }`. The kit's own `input` listener still sets
  the flag as today.
- `h.dirty(false)` after a save in a sheet that stays open. Without it, the X asks "Discard this?" about work that is
  already saved.
- `h.dirty(true)` when a sheet gains work that no `input` event reported: a photo taken, a bill read, an item added,
  changed or removed, a chip chosen. Without it, the X throws that work away without asking.
- **Desk.** `next/desk.js` handles gain the same method. It sets the per-entry flag of
  `saathi-next-diesel-calendar-ui.md` K4 once K4 is built. Until then it does nothing, because the desk does not ask
  today.
- **Test (browser):** type in a sheet, call `h.dirty(false)`, tap the X: it closes without a dialog. Take a photo in
  Stock arrived without typing, tap the X: "Discard this?" opens.

**Search boxes in this spec's sheets do not make a sheet dirty.**
- Each search box listens on itself and calls `ev.stopPropagation()` on `input`, as `next/sheets/importxl.js:701-710`
  does for its file control. The search is then never something the X asks about.
- This holds for Job history, A person's reviews, Suppliers, Trip cash, and the bus finder of Who was on a bus.
- `saathi-next-diesel-calendar-ui.md` K3 fixes this kit-wide. When K3 lands, these listeners become harmless and can
  go. They are not a second rule.

### 2.2 In-sheet steps (`next/sheets/step.js`)

`NextStep.open(h, o)` draws a step in sheet `h`, in place of its view. `o` is `{ body, footer, n, guard, onBack }`.
1. **Keeps** the body's `scrollTop` and the footer's HTML.
2. **Draws** a Back row, then `o.body`:
   `<button type="button" class="fl-backrow" data-act="stepBack">` + `Icon('back', 16)` + `<span>` "Back" `</span></button>`.
3. **The footer** becomes `o.footer` through `NextJob.setFooter(h, o.footer, o.n)`. It is removed when there is none.
4. **Scrolls** the body to the top, and puts focus on the Back row.

**Back.**
- If `o.guard()` returns true, it opens `Kit.dialog` with the kit's own words: "Discard this?", `kitDiscardMsg`,
  "Discard", "Keep editing". Keep editing leaves the step as it is.
- Otherwise, and after Discard:
  1. `o.onBack()` runs. The owner redraws its view from its own state, never from kept HTML, which may be stale;
  2. the footer comes back;
  3. `scrollTop` comes back;
  4. focus goes to the control that opened the step if it is still in the DOM, else to the sheet title.

**What a step is not.**
- A step has no history entry. The system Back, the X and the scrim close the whole sheet, and ask when it is dirty.
  This is how `pickInto` and `finder` behave today.
- A step is not animated: it replaces the view at once (§15).

**Steps in this spec:**
- the part finder and the new part (Item);
- Reorder at (Part);
- the bus finder (Who was on a bus, Give allowance) and the driver finder (Give allowance);
- a supplier's bill, and Correct the details (Supplier);
- Add expenses (Trip).

### 2.3 New job card (`next/screens/jobcard.js`)

**N1. `newJob` takes a prefill and reports the card.** `args` may carry `{ busId, problem, priority, onDone }`.
- `busId` chooses the bus exactly as `njBus` does, including the bus's `odoBroken` mark.
  - Today the bus sheet's "New job card" already passes `busId` (`fleet.js:1094`), and `newJobSpec` ignores it, so the
    bus is not chosen. N1 fixes that path too. It is a change to existing behaviour, and the better one.
- `problem` fills the "What is wrong" box.
- `priority` (`'high'`, `'medium'` or `'low'`) sets the segment.
- `onDone(cardId)` is called once:
  - after `ctx.write('jobcards', rec)` resolves, which includes a save kept on the phone;
  - or when "Open it" is tapped on the offered open card (`njOpen`), before today's close-and-open.
- `onDone` is never called when the sheet is closed without either.
- **Test:** `newJob` with a prefill draws that bus, text and segment. Saving calls `onDone` with the new id. "Open it"
  calls it with the open card's id.

### 2.4 Slots

**New hosts:**
- **`yardDone`** (`yard.js` `body()`). After `#fl-yard-list`, when `v.seg === 'done' && loaded`:
  `html += App.slotGroup('yardDone', ctx)`. The workshop sheet shows the Yard's body, so it gets the row too.
- **`moneyOwed`** (`money.js` `owedGroup()`). After the "Open the bills" row:
  `rows = rows.concat(App.slotRows('moneyOwed', ctx))`. Money already wires `slot`.
- **The counter host.** `counter.js` gives its own two rows orders: Count a shelf 80, Bills 90. It sorts them in with
  the `counterMore` entries by order, so an entry above 90 lands after Bills. Today's entries are 10 to 50, so nothing
  that is there moves.

**Entries.** Every one is deny-by-default through `cap`.

| Slot | Title (word) | `cap` | Opens | `order` | `icon` | `control` |
|---|---|---|---|---|---|---|
| `counterMore` | Suppliers (`spTitle`) | `bills` | `suppliers` `{}` | 95 | `people` | `counter-suppliers` |
| `moneyOwed` | By supplier (`spBy`) | `bills` | `suppliers` `{}` | 10 | none | `money-suppliers` |
| `yardDone` | Every job card (`jhTitleAll`); `right`: the count of every card the reader may see, `fmt` grouped | `viewJobs` | `jobHistory` `{}` | 10 | `list` | `yard-everyjob` |
| `tonightFoot` | Who was on a bus that day (`wwTitle`) | `assignDriver` | `whoWas` `{}` | 30 | `clock` | `tonight-whowas` |
| `busCrew` | On another day (`wwOnDay`) | `assignDriver` | `whoWas` `{ busId }` | 20 | `clock` | `bus-onanotherday` |

- `busCrew` today holds "Make PINs" (order 10). `tonightFoot` holds Tyres (10) and Gate passes (20).
- `busCrew` rows sit in the bus sheet's Crew group, which is drawn only when `root.Seats` is loaded, as today.

### 2.5 Shared edits (where no slot fits)

| File | Edit | Section |
|---|---|---|
| `fleet.js` `busSpec` | History only for `viewJobs`, and a "See all {n}" row after the five | §11.3 |
| `fleet.js` `busSpec` | `NextBreakdown.busGroup(ctx, bus)` after History and before Challans, `''` without `logIncident` | §11.3 |
| `fleet.js` `personSpec` | "See all {n}" after the three reviews | §9.3 |
| `fleet.js` `reviewsBody` | The search above the chips | §9.1 |
| `counter.js` | Stock arrived, Item, Part; the Bills host order; `ctBill`'s Supplier row | §5, §6, §7, §12.3 |
| `inbox.js` `breakdownRows` | Words, and the fleet average | §11.4 |

- Rows added inside the bus and person sheets use `act: 'slot'` with `args: { sheet, args }`. Those sheets already
  wire `Kit.on(h.el, 'slot', App.slotOpen(ctx))`, so the rows open through the same code and are counted as
  `slot:{sheet}` in "Who opened what". No new wiring.
- **Repaint after a write.**
  - `ctx.write` redraws the screen and not the sheets. So a module that writes repaints its own regions wherever they
    are drawn: `document.querySelectorAll('[data-bd-bus="{busId}"]')`, `[data-tc-list]` and `[data-sp-list]`.
  - Each region is drawn again from the cache, and the module's acts are wired on the region's sheet once.
  - On the desk, an entry beneath is drawn again by `showTop` calling `spec.onOpen`. So every `onOpen` here draws
    from its own state and the cache, never from `spec.body`.

### 2.6 Sheets registered, and usage

| Sheet | File | `App.defineSheet` controls | Detent | `adPl_` label |
|---|---|---|---|---|
| `jobHistory` | `jobhistory.js` | `viewJobs: { id: 'jobhistory-list', where: 'sheet:jobHistory' }` | large | Job history |
| `personReviews` | `reviewfind.js` | `crewReviews: { id: 'personreviews-list', where: 'sheet:personReviews' }` | large | A person's reviews |
| `whoWas` | `whowas.js` | `assignDriver: { id: 'whowas-answer', where: 'sheet:whoWas' }` | large | Who was on a bus |
| `breakdown` | `breakdown.js` | `logIncident: { id: 'breakdown-save', where: 'sheet:breakdown' }` | large | Breakdown |
| `suppliers` | `suppliers.js` | `bills: { id: 'suppliers-list', where: 'sheet:suppliers' }` | large | Suppliers |
| `supplier` | `suppliers.js` | `bills: { id: 'supplier-bills', where: 'sheet:supplier' }`, `addPurchase: { id: 'supplier-fix', where: 'sheet:supplier' }` | large | One supplier |
| `n4Trips` | `tripcash.js` (moved) | `money: { id: 'money-trip-give', where: 'sheet:n4Trips' }` | large | Trip cash (exists) |
| `trip` | `tripcash.js` | `money: { id: 'trip-add', where: 'sheet:trip' }` | large | One trip |
| `tripGive` | `tripcash.js` | `money: { id: 'tripgive-save', where: 'sheet:tripGive' }` | large | Give allowance |

- **Named acts.** A step is not a sheet, so "Who opened what" counts five of them as named acts. `USAGE_ACTS` gains:
  - `bill:read`, when a reading starts;
  - `part:level`, when a level is saved;
  - `supplier:details`, when details are saved;
  - `trip:expenses`, when expenses are saved;
  - `trip:close`, when a trip is closed.
- **No permission.** Each new sheet's spec function returns a lock sheet when `ctx.can(cap)` is false, whatever path
  reached it. Its body is `Kit.empty({ icon: 'lock', title: shNoOpen, sub: shAsk })`: "You cannot open this", "Ask the
  owner if you need it."

---

## 3. Paths, and what the two-sheet rule does to each

Depth counts sheets on the phone. The desk draws every sheet in the detail pane. An entry opened from inside the pane
is pushed with "Back to {title}", so the desk has no third-sheet case.

| From | Opens | Depth | At depth 3 |
|---|---|---|---|
| Counter, Stock arrived (tile) | `stockIn` | 1 | |
| Fleet, Stock, + (owner, supervisor) | `stockIn` | 1 | |
| Stock arrived, Add an item / an item / an unmatched line | `ctItem` (finder and new part are steps) | 2 | |
| Stock arrived, Supplier | `ctPick` (today's) | 2 | |
| Counter, a part | `part` (Reorder at is a step) | 1 | |
| Counter, Running low, See all, a part | `ctLow`, then `part` | 1, 2 | |
| Yard, Done today, Every job card | `jobHistory`, then `job` | 1, 2 | |
| Counter, Workshop, Done today, Every job card | `workshop`, `jobHistory`, `job` | 1, 2, 3 | `job` replaces Job history, and draws its own footer as it does today (`wireJob`, `setFooter`). Closing returns to Workshop |
| Fleet, a bus, See all | `bus`, `jobHistory`, `job` | 1, 2, 3 | As above. Closing returns to the bus sheet |
| Money, Costliest or Challans, a bus, See all | `bus` at 2, `jobHistory` | 3 | Job history replaces the bus. A job tapped there replaces Job history |
| People, a person, See all | `person`, `personReviews` | 1, 2 | |
| Who was on a bus, a name, See all | `person` at 2 or 3, `personReviews` | 3 | A person's reviews replaces the person |
| Tonight, Who was on a bus that day, a name | `whoWas`, `person` | 1, 2 | |
| Fleet or Diesel, a bus, On another day, a name | `bus`, `whoWas`, `person` | 1, 2, 3 | The person replaces Who was on a bus. Closing returns to the bus sheet |
| Fleet, a bus, Log a breakdown or a breakdown | `bus`, `breakdown` | 1, 2 | |
| Inbox, the breakdown row, then as above | `bus`, `breakdown` | 1, 2 | |
| Money, Challans, a bus, Log a breakdown | `bus` at 2, `breakdown` | 3 | Breakdown replaces the bus and draws its own footer and context row (§11.2). Closing returns to Challans |
| Breakdown, Make the job card for this | `newJob` in the breakdown's place: `swap`, so it opens at the breakdown's depth | 2 | At depth 3 the same swap opens it at 2, over Challans |
| Counter, Suppliers, a supplier | `suppliers`, `supplier` (bill and details are steps) | 1, 2 | |
| Money, Owed, By supplier, a supplier | `suppliers`, `supplier` | 1, 2 | |
| Counter or Stock, Bills, a bill, its supplier | `bills`, `ctBill`, `supplier` | 1, 2, 3 | The supplier replaces the bill. Its steps work in place, because they are drawn in the sheet |
| Money, Trip cash, a trip | `n4Trips`, `trip` (Add expenses is a step) | 1, 2 | |
| Money, Trip cash, Give allowance | `n4Trips`, `tripGive` | 1, 2 | |
| Give allowance, Open that trip | `trip`, by `swap` | 2 | |

The supervisor's Money is a Fleet segment and the owner's is a tab. Both draw the same body (`money.js` `body`), so the
paths above are the same for both.

---

## 4. Rules every screen below follows

### 4.1 Phone first, then the desk
- **Phone, 360px wide.** A sheet body is 316px wide (360 less 2 × 22px of padding).
- **Desk, 1280px and up** (owner, supervisor, office). The same sheet body is drawn in the detail pane, at the pane's
  width, with `desk.css` density. No screen here has a desk-only layout.
- **Footers.** A footer stays at the foot of its sheet or pane entry.

### 4.2 States (the words are in §16)

| State | What the reader sees |
|---|---|
| Loading | `Kit.skeleton(n)`, static, after 150ms (`saathi-next-ui.md` §4.19). `n` is given per screen |
| Could not load | `Kit.error({ title: shCouldNot [what], act })`: "Could not load {what}", then "Tap to try again". A tap loads again |
| Offline, data on the phone | The screen works on what is on the phone. A foot line says when the phone last heard from the server: "Updated {ago}" (`shUpdated`, drawn by `NextToday.util.updatedLine`). Until the first whole sync of a new phone has ended there is no line; it is drawn when that ends. (Until 22 Dec it said "Not updated from the server yet", under rows that had just come) |
| Offline, needs the server | Reading a bill (§5.3) and reviews (§9): `Kit.empty({ icon: 'cloud-off' })` or one line, as given |
| Saved without signal | Toast `shSavedPhone`: "Saved on this phone. It will send when there is a signal." The record's row shows "Not sent yet" (`shNotSent`) while `Sync.pendingIds(store)` holds its id |
| Too much data | Lists stop at 200 rows. A `k-btn k-btn-plain n4-more` button follows: "Show {n} more" (`shMore`). Search covers every record on the phone |
| One item | Singular words, given per screen ("1 job card", "1 bill unpaid") |
| No permission | The row, link or button is not drawn. A sheet opened anyway is the lock sheet (§2.6) |

### 4.3 Saving (`saathi-next-gaps-ui.md` §3.3, unchanged)
- The primary button carries `aria-disabled="true"` until the form is ready. Its hint names the first thing missing.
- A tap while disabled runs the kit's `whyNot`: the hint turns red, the button shakes, and a toast says the hint.
- A check that needs the typed value (a GSTIN of 15 characters, a whole number) is said in an `.sh-err` line under
  its field after a tap on Save. The field is focused.
- While saving, the button says "Saving" (`shSaving`, or `ctSaving` in counter sheets) and ignores taps.
- Before the write, the record is read again from `DB`. Only the fields this sheet owns change.
- **Failure:** toast "Not saved. Try again." (`shNotSaved`). The button comes back and the sheet keeps everything.

### 4.4 Lists and search
- **Search box:** `Kit.search`, 40px, `--fill`, `--r-12`. It sits above the list and is never drawn again while the
  reader types. Only the list region is.
- **Coalescing.** Several `input` events in one frame draw the list once, on the next `requestAnimationFrame`.
- **Matching:**
  - lower-cased;
  - every word typed must be found;
  - in bus numbers, spaces are ignored on both sides, so "8117", "PA8117" and "pa 8117" all find "RJ14 PA 8117".
- **No match:** "Nothing matches {q}" (`shNothing`) as a `k-foot` line in place of the list.
- **An open sheet follows the records** (added after the review of 22 Dec: a bill the owner had paid stayed "Unpaid" on the
  storekeeper's open list, over "Updated just now"). Every sheet that is read and not filled in is drawn again when a
  record it reads has changed, here or on another phone, and when the sheet over it closes. What was searched for, the
  chip, how many rows are shown and the place it was scrolled to stay, and nothing is redrawn that would say the same.
  - A sheet with nothing of its own is made again from its spec: it is named in `PAGES` (`next/app.js`). One that keeps a
    search or a choice gives its spec `fresh(handle)`, which draws it from its own state.
  - A form is never drawn again, and a step stands in the way of its sheet's redraw until it ends: what was typed stays. A
    step that is only read (a supplier's bill) gives `NextStep.open` a `fresh` of its own.
  - It does not wait for the cursor to leave a search box: only what is under the box is drawn.

### 4.5 Hindi at 360px
- Facts joined with " · " sit in a `.k-row-sub` wrapped in `<span class="sh-wrap">`, so they wrap and are never cut.
- A choice whose longest Hindi label is over 12 characters is a chip group (`.k-chips` wraps), never a segmented
  control. Only Cash or card (नकद, कार्ड) is a segment.
- A field whose Hindi label would not fit in 136px beside a 140px input is stacked (`.sh-stack`): Where, Name,
  Notes.
- Footers hold one primary button. Labels are at most 22 Hindi characters.
- **Not measured.** No Hindi screen of this spec was drawn and measured at 360px. Stage 3 extends the existing
  browser test to every sheet here (C17).

---

## 5. P1. Stock arrived (`stockIn`, changed; `receiveStock`)

Storekeeper at the counter, phone or tablet. The owner and supervisor reach it from Fleet, Stock, +.

### 5.1 Phone, top to bottom
Everything not marked new is today's `stockBody` (`counter.js:1080`), unchanged.
1. **Photo slot.** `.ct-slot`, "Photograph the bill" (`photographBill`). After a photo: the photo, and the row "Take
   it again" in `.k-group.ct-again`.
2. **New: the reading block**, `<div id="br-read">`. It is drawn only when there is a photo, the reader holds
   `receiveStock`, and `Sync.aiBill` exists. A `.ct-gap` follows it. Its states are in §5.2.
3. **Supplier group** (head "Supplier"). The picker row "Supplier" (value, or "Choose" in `.ct-tint`), then the field
   "Or a new supplier": its label above, the field below it at the full width (`Kit.field`, `stack: true`), so that a
   name a reading filled in can be read to its end.
   - **New:** when the supplier will be new at Save (typed, or read and matching nobody), an `.sh-fact` line under
     the group: "New supplier. It is added to the list when you save."
   - **New:** when a GSTIN was read, a row in the group: title "GSTIN", right the 15 characters, e.g.
     "08AAACS1234K1Z5". No act.
4. **Bill group** (head "Bill"). Bill number, at the full width under its label as well; Date (`type="date"`, `max` is
   today).
5. **Items group** (head "Items"). One `Kit.row` per item, then "Add an item" (as today):
   - title: the part's name, e.g. "Clutch plate — Tata 1512". A part made on this bill also carries `Kit.badge('New
     part', 'blue')` beside its name;
   - sub, in `.sh-wrap`: "× 2 · ₹4,350 each" (`ctItemSub`);
   - right: the line's amount in `.ct-amt`, "₹8,700";
   - `act: 'ctItemOpen'` with the item's key. **Changed:** a tap opens the item (§6). It no longer removes it
     (gaps A9).
6. **New: Unmatched group.** Drawn only when the reading left lines matched to no part.
   - Head: "Not matched to a part" (`brUnmatchedHead`).
   - One row per line: title in the bill's own words, e.g. "Freight" or "Labour charges"; sub "× 1 · ₹600" when the
     bill gave them; right "Choose" in `.ct-tint`; `act: 'ctLineOpen'`.
   - Group foot: "These lines stay on the bill and do not change stock." (`brUnmatchedFoot`).
7. **New: Total group** (head "Total").
   - The field "Bill total, ₹" (`ctBillTotal`): `id="ct-bill-total"`, `inputmode="decimal"`, `.pa-num` on the input.
   - Then, in this order, one `.fl-warn` line each, only when it applies:
     - **Items against the bill.** "The items add up to {sum}. The bill total is {total}." (`ctSumOff`).
       - When the reading gave a subtotal, the items are held against it instead: "The items add up to {sum}. The
         bill's subtotal is {subtotal}." (`ctSumOffSub`).
       - It shows when both are above zero and they differ by more than the larger of ₹50 and 5% of the bill's figure
         (v2 `sumNote`, `store.js:1803`).
       - "The items" are every line with a quantity and a price, matched or not.
     - **Duplicate bill.** "This supplier's bill {no} was already entered on {date}." (`ctDupBill`). It shows when a
       live purchase has the same supplier (same `vendorId`, or the same name, case and spaces ignored) and the same
       bill number (trimmed, case ignored). It is a warning only (v2 `store.js:1792-1798`).
     - **A day ahead.** "This date has not come yet." (`ctDateAhead`), before the duplicate line, while the date in the
       field is after today. It is a warning only.
     - **The reading's checks**, one sentence each (§5.3).
8. **Footer:** "Save the bill" (`ctSaveBill`), primary, `control: 'stockin-save'`. Its hint names the first thing
   missing (§5.5).

**Spacing.** Groups are separated by `.ct-gap`, as today. Heads are `Kit.group` heads. No new spacing.

**Desk** (owner, supervisor at Stock): the same body in the pane. The photo slot keeps its height. Nothing is
side by side.

### 5.2 The reading block

| Situation | What is drawn in `#br-read` |
|---|---|
| No photo yet | Nothing |
| Photo, signal, not read yet | `.ct-more` holding a secondary button: icon `receipt`, "Read the bill" (`brRead`), `act: 'brRead'`, `control: 'stockin-read'` |
| Photo, no signal (`navigator.onLine` false, or `Sync.info().status` says offline) | `<p class="k-foot">` "Reading the bill needs a connection. Enter it by hand." (`brNeedsSignal`). The button comes back by itself when the browser's `online` event fires |
| Reading | One `Kit.group` row, no act: icon `clock` with tone `blue`; title "Reading the bill · 12 s" (`brReading`), the seconds in `.pa-num`, counted up once a second; sub "You can keep typing." (`brKeepTyping`) |
| Read | `<p class="k-foot">` "Read by Claude. Check every line." (`brReadBy`) |
| Failed: any answer but 429, or no answer | `<p class="sh-err">` "The bill could not be read. Enter it by hand." (`brFailed`). Under it the button again, as "Read it again" (`brReadAgain`) |
| Daily limit (429) | `<p class="sh-err">` "Today's bill readings are used up. Enter the bill by hand." (`brLimit`). No button |
| Photo taken again after a reading | Back to "Read the bill". The fields keep what they hold |

- **While reading,** every field, row and button of the sheet works. Nothing is disabled.
- **Signal lost while reading:** the call fails, and the sheet shows Failed.
- **The call** is `Sync.aiBill(photo)` (`v2/sync.js:1491`). It sends the shrunk photo the sheet already holds (900px,
  `shrink`). Its answer is `{ ok, bill, checks, model }` (`sync_server.py:3768`).

### 5.3 What the reading fills in

It writes nothing. It changes the sheet's draft, then draws the sheet again and calls `h.dirty(true)`.

**Never replaced.** A field the storekeeper typed in before the answer came back keeps what he typed. That covers
Supplier, Or a new supplier, Bill number, Date and Bill total.

**Emptied when this photo does not say it.** The form says what this photo says and what he typed, and no more. A wrong
bill photographed first, then the right one with no number or GSTIN of its own to read, was saved with those of the
first (22 Dec 2026). So a second reading empties the supplier, the new supplier, the GSTIN and the bill number that it did
not read, unless he typed them, and puts the date back to today.

**The supplier:**
- the read name matches a supplier (`vendorOf`: name, case and outer spaces ignored), **or** the read GSTIN equals a
  supplier's GSTIN: that supplier is chosen;
- otherwise "Or a new supplier" takes the read name, the read GSTIN is kept for Save, and the new-supplier line shows.

**The bill:**
- bill number: the read `billNo`;
- date: the read `date` (`YYYY-MM-DD`), into the date field. A day that has not come yet was misread: the field says
  today;
- total: the read `total`, unless the storekeeper typed one. Nothing is filled when no total was read.

**Each read line** (`bill.lines`, in the bill's order):
1. It is matched to a part by v2 `matchPart` (`store.js:2688`): the part number exactly, else the name exactly, case
   and outer spaces ignored, deleted parts skipped.
2. A matched line becomes an item: that part, `qty` rounded as today, `rate` the read rate.
   - If the storekeeper already added that same part by hand, the read line is **not** added, and his item stays as
     he typed it. Adding it would book the stock twice.
3. A line with no match goes to the Unmatched group: its words, quantity, rate and part number as read.

**The checks** (`bill_ai.py:96-118`) become `.fl-warn` sentences under the total. Line numbers count from 1 in the
bill's order. Amounts are `fmt` rupees.

| `what` | Sentence (`br` word) |
|---|---|
| `qty x rate` | "Line {n}: {qty} × {rate} is {expected}, but the bill says {written}." (`brChkLine`) |
| `lines vs subtotal` | "The lines add up to {expected}. The bill's subtotal says {written}." (`brChkSub`) |
| `subtotal + GST vs total` | "Subtotal and GST make {expected}. The bill's total says {written}." (`brChkTotal`) |
| `no total read` | "No total could be read. Type the bill's total." (`brChkNoTotal`) |

**Drawing the answer.**
- The sheet is drawn again in one pass. The field that has focus keeps it: its id, `selectionStart` and
  `selectionEnd` are kept before the draw and put back after. A field he is typing in is never one the reading
  changes, by the rule above.
- The groups the reading changed get `.pa-arrive` once (§15).

**Afterwards.**
- A sentence stays until a new reading. It describes the paper, not the form.
- An answer that arrives after the sheet has closed is thrown away. The module checks that the sheet's element is
  still in the DOM and that the draft is the one it asked for.
- An answer that arrives while Item is open on top updates the draft beneath. The open item keeps its own copy, and
  "Done" writes it back by its key.
  - Finished after the reading, his item counts once: an item the reading had put on the bill for that same part goes, and
    so does the unmatched line with the name of the part he made (`NextBillRead.settle`). It is what the rule above does
    when he finishes first.

### 5.4 The bill total field
- **Typed by hand from the start:** the field shows the sum of the items, live, as its value (not as a placeholder).
  It follows every change to the items until the storekeeper types in it. From then on the field is his.
- **After a reading:** the read total, unless he had typed one.
- **The format** is plain digits with no separators, so that editing works: "14868" or "14868.50". The warning lines
  use `fmt` rupees.

### 5.5 Save

**The hint names the first missing thing:**
1. "Take the photo of the bill." (`ctNeedPhoto`)
2. "Choose the supplier." (`ctNeedSupplier`)
3. "Add an item with its part and how many." (`ctNeedItem`)
4. "Type the bill total." (`ctNeedTotal`): no total, or a total not above zero.

These four replace today's one sentence (`ctStockHint`). An unmatched line does not count as an item: a bill needs at
least one item besides them.

**What is written, after the tap and nothing before.** In this order, each through `ctx.write`:
1. **Each new part.** `{ id: 'p-…', name, unit, reorderLevel, partNo, category: '', qty: 0, unitCost: 0 }`. Then the
   line's quantity and the weighted price are applied, as for any part on the bill. `partNo` is the read one, else
   `''`.
2. **The new supplier**, with `gstin` when one was read (today's record otherwise).
3. **The bill:**
   - `amount`: the Bill total, not the sum;
   - `items`: every line's words, matched and unmatched, e.g. "Clutch plate — Tata 1512 ×2, Freight ×1";
   - `lines`: the matched lines only, as today;
   - `gstin`;
   - `readByAi: { lines, subtotal, total, model }` when the bill was read (v2 `store.js:2884`).
4. **Parts and ledger rows**, as today (`receiveWrites`).

**After the write.**
- Toast: as today (`ctBillSaved`, `ctBillSavedOne`), or `shSavedPhone` with no signal.
- Then the sheet closes.
- The photo is queued as today.

### 5.6 States

| State | Stock arrived |
|---|---|
| Loading | `ctx.load(['parts', 'vendors', 'ledger'])` as today, plus `purchases` for the duplicate check. The sheet draws at once. The Supplier picker and Add an item work once the load resolves, and the photo slot works before |
| Could not load | One `.sh-err` line above the Supplier group: "Could not load the parts and suppliers." (`shCouldNot` with `ctWhatStock`), and a secondary button "Tap to try again". Save stays disabled until the load succeeds |
| Offline | Works by hand. The reading block says it needs a connection. Save keeps the bill on the phone |
| Too much data | A bill of up to 100 lines draws every line. No cap. The reader returns about 60 at most (`max_tokens` 4000) |
| One item | As above. Nothing is singular in this sheet |
| No permission | The tile and the + are not drawn without `receiveStock` (today) |
| Closing with anything in it | "Discard this?" (kit, K6 makes photos and readings count) |

---

## 6. P1. Item (`ctItem`, changed) and New part (inside it)

Opened from Stock arrived, as the second sheet.

### 6.1 Three ways in

| Opened by | Title | Starts with | Footer button |
|---|---|---|---|
| Add an item | "Add an item" (`ctAddItem`, today) | Nothing chosen | "Add" (`ctAdd`, today) |
| An item | "Item" (`ctItemEdit`) | That item | "Done" (`ctItemDone`) |
| An unmatched line | "Item" | The line's quantity and price. The part finder is open, with the line's words typed in its search | "Done" |

### 6.2 Phone, top to bottom
1. **From an unmatched line only:** an `.sh-fact` line, "On the bill: Labour charges" (`ctOnBill`).
2. **Part group.** One value row "Part", right the part's name, or "Choose" in `.ct-tint`. `act: 'ctPickPart'`.
   - A new part's name carries `Kit.badge('New part', 'blue')`.
   - The tap opens the finder step (§6.3).
3. **New part group.** Drawn only when the part is new, head "New part" (`brNewTag`):
   - **Name.** A stacked field (`.sh-stack`), "Name" (`ctPartName`), `maxlength="80"`. It is filled with the words
     typed in the finder, and can be changed.
   - **Unit.** A `.fl-lab-t` label "Unit" (`ctUnit`), then `Kit.chips` with id `ctUnit`: pc, set, L, kg, m, box.
     These are written the same in both languages, as the record stores them. Exactly one is on:
     - the unit the bill read, mapped: PC, PCS, NOS and NO to pc; SET to set; L, LTR and LITRE to L; KG to kg; M and
       MTR to m; BOX to box;
     - otherwise pc.
   - **Reorder at.** A field "Reorder at" (`ctReorderLabel`), `inputmode="numeric"`, value "2" (v1 `app.js:6503`).
   - **Part number.** Only when the bill gave one, an `.sh-fact` line: "Part number BRK-2231, from the bill"
     (`ctPartNoRead`). Never a field.
4. **Quantity group** (today): "Quantity" with the unit after it in `.ct-unit`, then "Price for each, ₹".
5. **Remove group.** Drawn only for an item already on the bill. One row, title "Remove this item" (`ctItemRemove`)
   in `.fl-danger`, `act: 'ctItemRemove'`, `control: 'stockin-item-remove'`.
6. **Footer:** as in §6.1.

### 6.3 The part finder (a step)
This is today's `finder(h, o, done)`, with two additions.
- **"Add as a new part."** The last row, whenever the search holds text: icon `plus` (grey), title "Add “{typed}”
  as a new part" (`ctAddNew`) in `.ct-tint`, `act: 'ctPickNew'`.
  - **Not drawn** when the typed words, trimmed and with runs of spaces made one, are exactly the name of a live part,
    case ignored (v1 `app.js:6466-6470`). That part is then the first row of the list, whatever its rank.
- **New parts already on this bill** are listed in the finder with the badge "New part" and pick like any part. So
  the same name typed twice is one new part, not two.
- **Caps (today):** 30 hits, then "Showing the first 30. Type more to narrow it." (`ctKeepTyping`). No search text:
  the first 30.
- **Back** is today's `.ct-back` button.

### 6.4 Ready, and the checks
- **"Add" and "Done" are ready when:**
  - a part is chosen, or a new part has a name;
  - the quantity is a number above 0;
  - the price is a number above 0.
- **The hint** is "Choose a part, then type how many and the price." (`ctItemHint`, today). For a new part with no
  name: "Type the part's name." (`ctNeedName`). For a quantity that comes to no whole piece ("0.4"), whatever else is
  there: "Type how many as a whole number, 1 or more." (`ctNeedWhole`).
- **After a tap,** an `.sh-err` line under Reorder at when it is not a whole number 0 or more: "Type a whole number, 0
  or more." (`ctLevelBad`).

### 6.5 Remove
- The tap takes the item off the draft, closes the item, and calls `h.dirty(true)` on Stock arrived. There is no
  dialog: the sheet that is open names the item.
- An item from an unmatched line goes back to the Unmatched group.

### 6.6 States
- **Loading:** the parts are loaded by Stock arrived before this sheet can open.
- **Offline:** works.
- **Closing after a change:** "Discard this?" (kit).
- **No permission:** only reachable from Stock arrived.

---

## 7. P1. Part (`part`, changed: Reorder at)

### 7.1 The tile
The stats (`.ct-stats`, two columns) keep their order. "Reorder at" shows the level, or "Not set" (`ctNoLevel`).
- **For `receiveStock` holders** the tile is a button:
  `<button type="button" class="ct-stat pa-stat k-press" data-act="ctLevel" data-control="part-level">`, holding the
  label, the value, and a `.pa-stat-a` line: "Set" (`ctLevelSet`) with no level, or "Change" (`ctLevelChange`).
- **For everyone else** (the mechanic) it stays today's `<div class="ct-stat">`, with no Set or Change.

### 7.2 The step
1. A `Kit.group` holding one field: "Reorder at", `id="ct-level"`, `inputmode="numeric"`, `maxlength="5"`, value
   the current level, or empty when there is none.
2. An `.sh-fact` line: "0 means not set." (`ctLevelZero`).
3. **Footer:** "Save the level" (`ctLevelSave`), primary.
   - Disabled while the field is empty or holds the current level.
   - Hint: "Type the number." (`ctLevelNeed`).
4. **After a tap,** when the value is not a whole number 0 or more: `.sh-err` "Type a whole number, 0 or more."
   (`ctLevelBad`).

**Saving.**
1. The part is read again from `DB`, `reorderLevel` and `updatedAt` are set, and it is written.
2. Toast: "Reorder level saved" (`ctLevelSaved`), or `shSavedPhone`.
3. `h.dirty(false)`; back to the part's view, drawn again from the fresh record.
4. Counted as `part:level`.

**Stage 3, server.** A level save must never move `parts.qty`. The phone writes the whole record, so a stale shelf
count would travel with it (UX §6). The check that proves the fix is C14.

### 7.3 States
- **Loading, failure, offline:** the part sheet's, as today.
- **Closing with the step open and a number typed:** "Discard this?" (kit).
- **Desk:** the same step in the pane.

---

## 8. P2. Job history (`jobHistory`, new; `viewJobs`)

`args`: `{ busId }` for one bus (from the bus sheet), `{}` for every bus (from the Yard and the workshop sheet).

### 8.1 Phone, top to bottom
- **Title.** One bus: "Job cards of {reg}" (`jhTitleBus`), e.g. "Job cards of RJ14 PA 8117". Every bus: "Every job
  card" (`jhTitleAll`). No sub line, because it is not kept when this sheet opens as a third.
- **Footer.** None. At depth 3, `onOpen` calls `NextJob.setFooter(h, '')`, so the footer of the sheet it replaced
  goes.
1. **Search.** `Kit.search`, `id="jh-q"`.
   - One bus: "Fault, mechanic or card number" (`jhSearchBus`).
   - Every bus: "Bus, fault or mechanic" (`flYSearch`, the Yard's own).
2. **Count.** `<p class="n4-count">`: "{n} job cards" (`jhCount`), "1 job card" (`jhCountOne`). While searching:
   "{m} of {n} match" (`jhCountOf`).
3. **The list.** `Kit.group` with no head, in `<div id="jh-list">`. One `Kit.row` per card, newest first by
   `createdAt`, else `enterAt` (the order of the bus sheet's five), ties by id:
   - **title:** what was wrong (`problem`), two lines at most, e.g. "Clutch plate slipping on the ghat section".
     Empty: "No fault written" (`flYNoFault`);
   - **sub, in `.sh-wrap`:**
     - one bus: "{opened} · {who}", e.g. "3 Dec · Salim Khan";
     - every bus: "{reg} · {opened} · {who}";
     - a signed-off card adds " · signed off {day}" (`jhSignedOn`);
   - **{opened}:** "3 Dec", or "3 Dec 2025" when not this year (`kitMon*`, `kitDateYear`);
   - **{who}:** the first mechanic on the card; for a card at an outside vendor (`externalVendor`), the vendor; else
     "Nobody yet" (`flYNobody`);
   - **right:** one badge for where it stands:

     | Stage (`NextJob` `stage`, `inYard`, Outside) | Badge | Tone |
     |---|---|---|
     | In our yard, not finished | "In the yard" (`jhInYard`) | `grey` |
     | At an outside vendor | "Away" (`flYSegAway`) | `orange` |
     | Done, not signed off | "Waiting for sign-off" (`flJWaiting`) | `blue` |
     | Signed off | "Signed off" (`flJSigned`) | `green` |

   - `act: 'jhOpen'`, `args`: the card's id, chevron. The tap is `ctx.open('job', { id }, b)`.
4. **More.** After 200 rows, the button "Show {n} more" (`shMore`), `k-btn k-btn-plain n4-more`. Each tap adds 200.
5. **Foot.** `k-foot`: "Updated {ago}" (`shUpdated`).

### 8.2 Search
- **Haystack.** Built once per open, for every card the reader may see (`NextJob.guard`). It is the Yard's own
  `haystack` (bus number, fault, outside city, vendor, every mechanic's name and task, lower-cased, spaces dropped)
  plus the card's id. A copy would drift, so `yard.js` exports `haystack` for this file.
- **The query** is kept in the module, per `busId` or `'all'`, for the session. A sheet opened again, or drawn again
  on the desk, shows the same search.

### 8.3 States

| State | Job history |
|---|---|
| Loading | `Kit.skeleton(5)` in place of the list, while `jobcards`, `users` and `buses` load |
| Could not load | `Kit.error`: "Could not load the job cards" (`shCouldNot` + `jhWhat`), "Tap to try again" |
| Empty, one bus | `Kit.empty({ icon: 'list', title: 'No jobs yet' })` (`n4FlNoHistory`, today's word) |
| Nothing matches | "Nothing matches {q}" in place of the list. The count says "0 of {n} match" |
| Offline | Works on the phone's cards. The foot says when they were last updated |
| Too much data | 200 rows, then Show more. The count gives the full number |
| One card | "1 job card", one row |
| No permission | Not drawn without `viewJobs`. Opened anyway: the lock sheet |

**Desk.** In the pane. Rows take the desk's density. The search keeps focus as the list is drawn again.

---

## 9. P3. Reviews (changed) and A person's reviews (`personReviews`, new; `crewReviews`)

### 9.1 Reviews: the search
Drawn in `fleet.js` `reviewsBody`, which serves the crew manager's and the office's Reviews tab and the owner's and
the supervisor's Fleet segment.
- **Where.** `Kit.search({ id: 'n4-rvq', placeholder: 'Bus, name or words' })` (`rfSearch`), above the chips. It is
  drawn only once the server's answer is held. Before that, the empty and loading states stand alone, as today.
- **Below it,** chips, cards and Show more sit in `<div id="n4-rv-list">`. Only that region is drawn as the reader
  types.
- **Matching** (`NextReviewFind.match(review, words, names)`). Every word typed must be found in one of:
  - the bus number, spaces dropped;
  - the name of each crew member traced to the review;
  - the passenger's words;
  - the review's day as it is shown ("3 Dec"), and also in the other language ("3 दिस॰") and with the English month in
    full ("3 december"). A date typed either way finds it.
- **A number beside a month is that day** (changed after the review of 22 Dec: "8063 8 dec" gave every December review of
  the bus, because the 8 was found in its number). A number of one or two digits before or after a month's name, three
  letters of it or more in English and two in Hindi, with or without a space or a dot, is one day: "8 dec" is not the 18th
  and not the 28th. It is found in the review's own day and in the passenger's words. Four digits after the month are its
  year, or the number of a bus. Anywhere else a number is a word like any other, so "2026" finds a bus and not a year.
- **The chips** (All, Low ratings, Not traced) narrow the matches. Their counts are counts of the matches.
- **30 cards,** then "Show {n} more", as today.
- **Nothing matches:** "Nothing matches {q}" in place of the cards. The chips stay, at 0.
- **The query** is kept in the module state with the chip, for the session.

### 9.2 A person's reviews (`args: { id }`)
- **Title.** "Reviews of {name}" (`rfTitle`), e.g. "Reviews of Ramesh Kumar". No sub. No footer (`setFooter(h, '')` at
  depth 3).
1. **The person's figure,** as their page shows it, as a `k-foot` line: "{n} reviews counted · average {avg}"
   (`n4FlRvAverage`) or "Fewer than 10 reviews count, so no review score yet." (`n4FlRvFew`). No other figure.
2. **Search.** `Kit.search({ id: 'rf-q', placeholder: 'Bus or words' })` (`rfSearchOne`). Same matching as §9.1.
3. **Count.** `.n4-count`: "{n} reviews" (`rfCount`), "1 review" (`rfCountOne`).
4. **The cards,** newest first by the review's day: stars, day, the passenger's words, and badges for the bus and the
   crew names. These are the Reviews tab's own card markup (`.n4-card.n4-rv`), exported from `fleet.js` as `rvCard`.
   - **No action buttons.** Nothing is written here (UX P3.3). A button's sheet opened from here would also be a third
     sheet.
5. **30 cards,** then "Show {n} more".

| State | A person's reviews |
|---|---|
| Loading (`CrewRv` asking) | `Kit.skeleton(3)` and "Asking the server who each review is about" (`n4FlRvAsking`) |
| Offline or failed | `Kit.empty({ icon: 'cloud-off' })`: "Needs a connection to read the reviews." / "The reviews could not be read." (`n4FlRvOffline`, `n4FlRvFailed`) |
| None | `Kit.empty({ icon: 'star', title: 'No reviews traced to this person yet' })` (`n4FlNoReviewsOf`) |
| Nothing matches | "Nothing matches {q}" |
| One | "1 review" |
| No permission | The person sheet draws no Reviews group without `crewReviews` (today). Opened anyway: the lock sheet |

### 9.3 The person sheet's See all
In `personSpec`, after the three review rows, when the person has more than three:
`Kit.row({ act: 'slot', args: { sheet: 'personReviews', args: { id } }, title: 'See all {n}', chevron: true,
control: 'person-reviews-all' })`. The title is `seeAll` + " " + the count, as `counter.js:591` does: "See all 14",
"सब देखें 14".

---

## 10. P4. Who was on a bus (`whoWas`, new; `assignDriver`)

`args`: `{}` from Tonight, `{ busId }` from a bus sheet.

### 10.1 Phone, top to bottom
- **Title.** "Who was on a bus that day" (`wwTitle`). No sub, no footer (`setFooter(h, '')` at depth 3).
1. **The question group** (no head):
   - **Bus.** A value row, right the bus number or "Choose" (`ctChoose`) in `.ct-tint`. `act: 'wwBus'`,
     `control: 'whowas-bus'`. The tap opens the bus finder step (§10.2). From a bus sheet the bus is chosen already,
     and the row still changes it.
   - **Day.** `<label class="k-field"><span class="k-field-l">Day</span><input class="k-field-in" id="ww-day"
     type="date" max="{today}" value="{today}"></label>` (`wwDay`). Today is the starting value, as in v1.
2. **The answer,** `<div id="ww-answer">`. It is drawn the moment both are chosen, and again on every change. There is
   no Look up button. With no bus chosen it is empty.

### 10.2 The bus finder (a step)
- **Search:** `Kit.search({ id: 'ww-bq', placeholder: 'Type the bus number' })` (`wwFindBus`). It never makes the
  sheet dirty (§2.1).
- **Rows:** every live bus, by number. Title the number; sub the model and the company, joined with " · ", as `njBus`
  draws them; `act: 'wwPickBus'`.
- **Matching:** spaces dropped on both sides. All of about 100 are drawn; no cap is needed below 200.
- **Choosing** a bus ends the step and draws the answer.

### 10.3 The answer
**The day** runs from local midnight to midnight. A night service is looked up by the day it left (v1
`app.js:9479`). The log is replayed with `Duty.coveredFrom` and `Duty.seatHoldersIn`; §17 explains why not
`seatHoldersDuring`.

| Case | Drawn |
|---|---|
| The log starts after the whole day | `Kit.empty({ icon: 'clock', title: 'Not recorded. The duty log starts on {date}.' })` (`wwNotRecorded`). Nothing else |
| The log starts during the day | An `.sh-fact` line first: "Recorded from {time}. Before that, not known." (`wwPartial`). Then the groups below |
| Otherwise | The groups below |

**Drivers group** (head "Drivers", `wwDrivers`). One row per person who held a driver seat during the day, in the
order they took it:
- `Kit.row` with `avatar: { id, name, src }`;
- title: the person's name today, else the name the log kept;
- sub:
  - "all day" (`wwAllDay`);
  - "from 14:10" (`wwFrom`);
  - "until 09:30" (`wwUntil`);
  - "from 06:00 until 14:10" (`wwFromUntil`);
- times are 24-hour;
- with `crewPerf`: `act: 'wwPerson'`, chevron, and the tap opens the person sheet. Without it, no act and no chevron.
- No "Driver 1" or "Driver 2": the log does not record which seat (UX P4.3).
- **When nobody held it:** one muted row, "Nobody on this seat that day" (`wwNobody`).

**Conductor group** (head "Conductor", `n4FlConductor`). The same, for the conductor's seat.

**Gate check group** (head "Gate check", `flGTitle`). Drawn only when the bus had gate checks that day
(`gatechecks` with this `busId` and `date`), oldest first. One row each, no act, no chevron:
- title: the driver named on it (`driverName`);
- sub: "{time} · {state}". The state is the check's `status`:

  | `status` | State word |
  |---|---|
  | `released` | "Released" (`wwGateOut`) |
  | `approved` | "Allowed out by the office" (`wwGateAllowed`) |
  | `held` | "Held" (`flTGateHeld`) |
  | `open`, `awaiting` | "Not finished" (`wwGateOpen`) |

**Foot.** `k-foot`: "Updated {ago}" (`shUpdated`).

### 10.4 States

| State | Who was on a bus |
|---|---|
| Loading | `Kit.skeleton(3)` in the answer while `dutylog`, `gatechecks`, `drivers` and `buses` load. The question rows work at once |
| Could not load | `Kit.error`: "Could not load the duty log" (`shCouldNot` + `wwWhat`), in the answer |
| Offline | Works on the phone's log. The foot says when it was last updated |
| Empty log on this phone | `coveredFrom` is null: "Not recorded. The duty log starts on —." with an em dash for the date (v1's) |
| Too much data | One bus and one day. The log's size is a budget (§17, B1) |
| One person all day | One row, "all day" |
| No permission | Not drawn without `assignDriver`: the office, the mechanic, the storekeeper. Opened anyway: the lock sheet |

**Desk** (owner, supervisor): in the pane. The date field uses Chrome's own picker.

---

## 11. P5. Breakdown (`breakdown`, new), the bus sheet (changed), the Inbox row (existing; `logIncident`)

`args`: `{ busId }` for a new one, `{ id }` for one already logged.

### 11.1 Phone, top to bottom
- **Title.** "Breakdown" (`bdTitle`). No sub line: the bus is in the body, because at depth 3 the sub would be the bus
  sheet's.
1. **Context group** (no head). One row, "Bus", right the number. No act: the bus is the one the sheet came from.
2. **Only for one already logged:** an `.sh-fact` line, "Logged by {name}, {ago}" (`bdLoggedBy`).
3. **New only, when this bus has a breakdown logged in the last 12 hours:**
   - an `.fl-warn` line: "This bus has a breakdown logged {ago}: {what failed}." (`bdRecent`);
   - a group row "Open it" (`flJOpenIt`) in `.fl-tinttext`, `act: 'bdOpenRecent'`. It draws that breakdown in this
     sheet, in place;
   - nothing is refused.
4. **The job card** (only for one already logged):
   - with a card: a group row "Job card" (`bdJobCard`), sub the card's fault, chevron, `act: 'bdJob'`. It opens the
     job sheet;
   - with none, and `addJob`: `.ct-more` holding a secondary button "Make the job card for this" (`bdMakeJob`),
     `control: 'breakdown-makejob'`.
5. **What failed.** A `.fl-lab-t` label (`bdWhatFailed`), then `Kit.chips` with id `bdSys`: Engine, Brakes, Tyre,
   Gearbox, Electrical, Suspension, AC, Fuel, Other.
   - None is on at first. One tap turns one on, and a tap on the one that is on turns it off.
   - Stored as `engine`, `brakes`, `tyre`, `gearbox`, `electrical`, `suspension`, `ac`, `fuel`, `other`. With none
     chosen, `other` is stored.
6. **What happened.** A `.fl-lab-t` label (`bdWhatHappened`), then `<div class="k-group"><textarea class="me-text"
   id="bd-what" rows="3" maxlength="500" placeholder="e.g. clutch plate gave way on the Jaipur–Delhi run">`
   (`bdDescHint`, v1's). Required.
7. **When group** (head "When", `bdWhen`):
   - Day: `type="date"`, `max` today, today to start;
   - Time: `type="time"`, the time now to start.
8. **Where group.** A stacked field (`.sh-stack`), "Where" (`bdWhere`), `maxlength="80"`, placeholder "e.g. NH48 near
   Shahpura" (`bdWhereHint`).
9. **Later group** (no head):
   - "Odometer, km" (`bdOdo`), `inputmode="numeric"`;
   - "Hours off the road" (`bdHours`), `inputmode="decimal"`;
   - `.fl-switch` "Had to be towed" (`bdTowed`), a checkbox.
10. **Footer.**
    - New: "Save the breakdown" (`bdSave`), `control: 'breakdown-save'`. Hint: "Type what happened" (`bdNeedWhat`).
    - Already logged: "Save the changes" (`bdSaveChanges`). Disabled until something changed. Hint: "Nothing has
      changed." (`bdNoChange`).
    - `onOpen` draws the footer with `NextJob.setFooter`, so it is there at depth 3 too.

**After a tap on Save,** each check is an `.sh-err` line under its field:
- "Type the km as a whole number." (`bdBadOdo`), when the odometer is given and is not a whole number above 0;
- "Type the hours as a number." (`bdBadHours`), when the hours are given and are not 0 to 720;
- "That time is later than now." (`bdFuture`).

### 11.2 Saving, and what comes after
1. **The record:**
   `{ id: 'bd-…', busId, system, description, at, place, odometer, downtimeHours, towed, jobId: null, reportedBy }`.
   This is v1's record (`app.js:8904-8915`). An empty odometer or hours is `null`. The bus's own odometer is never
   written (UX §5).
2. **Then:**
   - toast "Breakdown saved" (`bdSaved`), or `shSavedPhone`;
   - `h.dirty(false)`;
   - the sheet stays open and is drawn again as the breakdown just logged, with "Make the job card for this" near the
     top (UX P5.4);
   - `[data-bd-bus]` is repainted.
3. **Already logged:** the record is read again and only the changed fields are written. Toast "Changes saved"
   (`bdChangesSaved`). Same repaint.
4. **Make the job card for this** is a `swap` (`counter.js:917`): the breakdown closes, then `newJob` opens 300ms later
   at the same depth, with N1's prefill:
   - `busId`;
   - `problem`: "{what failed}: {what happened}", the system word in the writer's language, e.g. "Brakes: pedal went
     soft near Shahpura";
   - `priority: 'high'` ("High", `flJHigh`);
   - `onDone(cardId)`: reads the breakdown again, sets `jobId`, writes it, and repaints `[data-bd-bus]`. It works
     after the breakdown sheet has closed.
5. **No delete,** anywhere.

| State | Breakdown |
|---|---|
| Loading | The sheet draws at once from the bus. The 12-hour line appears when `breakdowns` has loaded |
| Could not load | No 12-hour line. Saving still works |
| Offline | Saves on the phone. The row on the bus sheet shows "Not sent yet" |
| Gone (an `id` that no longer exists) | `Kit.empty({ icon: 'warning', title: 'This breakdown is no longer here.' })` (`bdGone`) |
| No permission | The group and its rows are not drawn without `logIncident`. Opened anyway: the lock sheet |

### 11.3 The bus sheet (changed)
In `busSpec`, the order becomes: head, tiles, `busTop`, Crew (now with On another day), Papers, **History**,
**Breakdowns**, Challans, New job card.

**History** (`viewJobs` only; UX §0 item 9).
- The five newest rows stay as they are.
- When the bus has more than five: one more row,
  `Kit.row({ act: 'slot', args: { sheet: 'jobHistory', args: { busId } }, title: 'See all {n}', chevron: true,
  control: 'bus-jobs-all' })`, e.g. "See all 23".
- Without `viewJobs` the group is not drawn. The crew manager opening a bus from Diesel no longer sees it (Q6).

**Breakdowns** (`logIncident` only). `NextBreakdown.busGroup(ctx, bus)` returns
`<div data-bd-bus="{busId}">` + `Kit.group(...)` + `</div>`:
- **head:** "Breakdowns, last 90 days" (`bdHead`);
- **first row:** `Kit.row({ act: 'slot', args: { sheet: 'breakdown', args: { busId } }, icon: { name: 'plus', tone:
  'grey' }, title: <span class="ct-tint">Log a breakdown</span>, control: 'bus-breakdown-log' })` (`bdLog`), as
  "Add an item" is drawn;
- **then one row per breakdown** whose `at` is in the last 90 days, newest first:
  - title: "{what failed}: {what happened}", e.g. "Brakes: pedal went soft near Shahpura";
  - sub, in `.sh-wrap`: "{day} · {where} · {h} h off the road · towed", e.g. "12 Dec · NH48 near Shahpura · 6 h off
    the road · towed". Each part is left out when empty. "Not sent yet" is added while the record waits;
  - right: `Kit.badge('Job card', 'green')` (`bdJobCard`), or `Kit.badge('No job card', 'grey')` (`bdNoJob`);
  - `act: 'slot'` to `breakdown` `{ id }`, chevron;
- **none in 90 days:** a muted row, "No breakdowns in 90 days" (`bdNone`);
- **more than 20:** 20 rows, then a row "Show {n} more" (`shMore`), `act: 'bdMore'`. It draws them all in place.

**Crew.** `busCrew` gains "On another day" (§2.4).

### 11.4 The Inbox breakdown row (`inbox.js` `breakdownRows`)
- **Its sentence, in the reader's language:** "{n} breakdowns in 30 days: {systems}. The fleet average is {avg}."
  (`n4IBreakWhy`, changed). E.g. "4 breakdowns in 30 days: brakes, engine. The fleet average is 0.3." Where the average
  would read 0.0 the second sentence is left out (`n4IBreakWhyN`): one bus of 110 with three, in the first weeks.
  - `{systems}` are the system words (`NextBreakdown.systemWord`), lower-cased in English, most frequent first, then
    in the chip order, joined with ", ".
  - The `n4FWhat` fact uses the same words. A stored code is never shown.
- **The average** is the 30-day count over every live bus in the fleet, to one decimal. Today it is taken over only
  the buses that broke down, so a bus that is alone in breaking down is never above it, and the UX's own measure
  ("fires on the fixture with 3 in 30 days") could not pass. The rule "3 or more, and more than the average" is
  unchanged. This is a UX decision this spec took (§20, D6).
- **Its link** still opens the bus sheet (`n4LBus`), where the breakdowns now are.

---

## 12. P6. Suppliers (`suppliers`, new), Supplier (`supplier`, new; `bills`)

### 12.1 Suppliers, phone
- **Title.** "Suppliers" (`spTitle`). No footer.
1. **Search.** `Kit.search({ id: 'sp-q', placeholder: 'Name, city, phone or GSTIN' })` (`spSearch`). It matches:
   - name and city, as words;
   - phone by digits only, so "98290 51234", "+91 9829051234" and "9829051234" all match;
   - GSTIN with case and spaces ignored.
2. **The list,** in `<div data-sp-list>`:
   - **Owed group** (head "Owed", `n4MOwed`). Suppliers with unpaid bills, the most owed first:
     - title: the name, e.g. "Shree Ganesh Auto Electricals, Sanganer";
     - sub, in `.sh-wrap`: "{city} · {n} bills unpaid" (`spUnpaidN`), "1 bill unpaid" (`spUnpaidOne`);
     - right: the unpaid total, `fmt` rupees. `tone: 'red'` when the oldest unpaid bill is over 30 days old, the
       Money rule;
     - `act: 'spOpen'`, chevron.
   - **Nothing owed group** (head "Nothing owed", `spNothingHead`). The rest, A to Z by name: title the name, sub the
     city, no right, chevron.
   - **Which bill belongs to whom:** a bill belongs to the supplier whose id it carries (`vendorId`). A bill with no
     `vendorId` belongs to the supplier whose name matches its `supplier` (`vendorOf`, v1 `app.js:6764`).
3. **Foot,** `k-foot` lines:
   - "Updated {ago}" (`shUpdated`);
   - when unpaid bills name nobody on the list: "{n} unpaid bills name a supplier who is not on this list."
     (`spUnlinked`). They are counted, not hidden.
- **No total** across suppliers, anywhere on this sheet (UX P6, v2's rule).

| State | Suppliers |
|---|---|
| Loading | `Kit.skeleton(5)` while `vendors` and `purchases` load |
| Could not load | `Kit.error`: "Could not load the suppliers" (`shCouldNot` + `spWhat`) |
| Empty | `Kit.empty({ icon: 'people', title: 'No suppliers yet', sub: 'A supplier is added with its first bill.' })` (`spNone`, `spNoneSub`) |
| Nothing matches | "Nothing matches {q}" |
| Offline | Works. The foot says when the figures were last updated. A bill marked paid elsewhere may not have arrived |
| Too much data | 200 rows across both groups, then Show more |
| One supplier | One row. "1 bill unpaid" |
| No permission | Not drawn without `bills` |

### 12.2 Supplier, phone (`args: { id }`, `{ name }` or both)
With both, the supplier of that id, and when they are off the list the one of that name, as By supplier counts the bill.
Names are told apart as at the counter: their case and the number of spaces in them say nothing.
- **Title.** The supplier's name. No sub.
1. **Details group** (no head):
   - **Phone.** With a number: icon `phone`, title the number as stored, e.g. "98290 51234". On a phone or tablet,
     `act: 'spCall'` sets `location.href` to `tel:` and the digits, with the label "Call {name}" (`spCall`). On the
     desk the row has no act, and the number is there to read. With no number: title "Phone", right "Not recorded"
     (`shNotRecorded`), muted.
   - **City**, **GSTIN:** title, right the value or "Not recorded".
   - **Notes:** title "Notes", sub the notes in `.sh-wrap`. No notes: right "Not recorded".
   - **Supplies:** title "Supplies" (`spKind`), right "Repair work" (`spKindRepair`) when `isRepairVendor`, else
     "Parts" (`spKindParts`).
   - **Last row, with `addPurchase`:** "Correct the details" (`spFix`) in `.fl-tinttext`, chevron, `act: 'spFix'`,
     `control: 'supplier-fix'`.
2. **Unpaid group** (head "Unpaid", `ctUnpaid`):
   - rows "Total" (right `fmt` rupees), "Bills" (right the number) and "Oldest" (right "{n} days" (`spDays`), red over
     30);
   - nothing unpaid: one muted row, "Nothing owed" (`spNothingHead`).
3. **Foot.** "Updated {ago}".
4. **Bills group** (head "Bills", `ctBills`). Unpaid bills first, oldest first, then paid bills, newest first:
   - title "Bill GA/2026/1187" (`spBillNo`), or "No bill number" (`spNoBillNo`);
   - sub: the day;
   - right: `<span class="ct-amt">₹12,450</span>` and `Kit.badge('Unpaid', 'orange')` or `Kit.badge('Paid',
     'green')`, as `billRowHtml` draws them;
   - `act: 'spBill'`, chevron;
   - 200 rows, then Show more.

**A name with no supplier record** (`args: { name }`, from an old bill):
- the Details group is one `.sh-fact` line: "This name is not on the supplier list." (`spNotOnList`);
- Unpaid and Bills are worked out by name;
- there is no Correct the details.

### 12.3 The supplier's steps, and the bill sheet
**A bill (a step).**
- The body is `NextCounter.billBody(b, cache, ctx)`, the bill sheet's own: photo, Supplier, Items, Bill number, Date,
  Total, Paid or Unpaid, and "Mark paid" for `bills` holders.
- Mark paid calls `NextCounter.markPaid(b, ctx)`: the same dialog and the same write. On success the step ends, and
  the supplier is drawn again with that bill paid. `[data-sp-list]` is repainted.
- The step's Supplier row has no act: it is this supplier.

**Correct the details (a step).**
1. One `Kit.group`:
   - "Phone": `type="tel"`, `maxlength="20"`;
   - "GSTIN": `autocapitalize="characters"`, `maxlength="24"`, so that one pasted with its spaces is not cut short;
   - "City": `maxlength="40"`.
2. A `.fl-lab-t` "Notes", then `<div class="k-group"><textarea class="me-text" id="sp-notes" rows="3"
   maxlength="300">`.
3. **Footer:** "Save the details" (`spFixSave`). Disabled until something changed. Hint: "Nothing has changed."
   (`spNoChange`).
4. **After a tap,** each check is an `.sh-err` line:
   - "A GSTIN has 15 letters and numbers." (`spBadGstin`);
   - "A phone number has at least 10 digits." (`spBadPhone`).
   An empty field is allowed and clears the value.
5. **Saving:**
   - the vendor is read again, and only `phone`, `gstin`, `city`, `notes` and `updatedAt` are set and written. The
     name is never written here;
   - toast "Details saved" (`spFixSaved`), or `shSavedPhone`;
   - `h.dirty(false)`, the step ends, the supplier is drawn again, and `[data-sp-list]` is repainted;
   - counted as `supplier:details`.

**The bill sheet** (`ctBill`, changed). Its Supplier row gets an act for `bills` holders: `act: 'ctSupplier'`,
chevron. It opens `supplier` with the `supplier` name on the bill, and its `vendorId` when it has one.

| State | Supplier |
|---|---|
| Loading | `Kit.skeleton(4)` |
| Could not load | `Kit.error`: "Could not load the supplier" (`shCouldNot` + `spWhatOne`) |
| Gone (an id no longer there, and no name to go by) | `Kit.empty({ icon: 'people', title: 'This supplier is no longer on the list.' })` (`spGone`) |
| No bills | Unpaid: "Nothing owed". Bills group: a muted row "No bills yet" (`spNoBills`) |
| Offline | Works. Saving details keeps them on the phone |
| No permission | Not drawn without `bills`. No "Correct the details" without `addPurchase` |

---

## 13. P7. Trip cash (`n4Trips`, changed), Trip (`trip`), Give allowance (`tripGive`); `money`

### 13.1 Trip cash, phone
- **Title.** "Trip cash" (`n4MTripsTitle`).
1. **Search.** `Kit.search({ id: 'tc-q', placeholder: 'Find a bus' })` (`tcFind`). It matches the bus number.
2. **The list,** in `<div data-tc-list>`:
   - **Open group** (head "Open", `n4MTripOpen`). Every open trip, whatever the period, newest first by `startedAt`:
     - title: the bus number;
     - sub, in `.sh-wrap`:
       - "{driver} · Open since {when}, expenses not back" (`tcOpenNone`);
       - "Open since {when}, {n} expenses back so far" (`tcOpenSome`);
       - "…, 1 expense back so far" (`tcOpenOne`);
       - the driver's name only when one is named;
     - right: "₹5,000 given" (`tcGiven`);
     - `act: 'tcOpen'`, chevron.
   - **Closed group** (head "Closed · December": `n4MTripShut` and the name of Money's period). The closed trips that
     started in the period, as Money's figures count them, or were closed in it, most recently closed first. By the start
     alone a trip that left in November and was closed today was gone from the list with the press that closed it:
     - sub "{driver} · Closed {when}" (`tcClosedOn`), or "Closed, nothing spent" (`tcClosedZero`);
     - right "₹3,240 spent" (`n4MTripSpent`); none when nothing was spent.
   - **{when}**, here and in every trip sheet: "today at 14:10" (`tcTodayAt`); "yesterday at 14:10"
     (`kitYesterdayAt`); else "3 Dec at 14:10" (`kitDateAt`).
3. **Foot.** "Updated {ago}".
4. **Footer:** "Give allowance" (`tcGive`), primary, `act: 'tcGive'`, `control: 'money-trip-give'`.

**The fix inside P7.** Today's list drops an open trip that started before the period (`money.js:467`). Open trips
are not filtered by period at all now.

| State | Trip cash |
|---|---|
| Loading | `Kit.skeleton(4)` while `trips`, `buses` and `drivers` load |
| Could not load | `Kit.error`: "Could not load the trips" (`shCouldNot` + `tcWhat`) |
| Empty | No open trips, and none that started or closed in the period: `Kit.empty({ icon: 'money', title: 'No trips in this period' })` (`n4MNoTrips`). Give allowance stays |
| Nothing matches | "Nothing matches {q}" |
| Too much data | 200 rows across both groups, open first, then Show more |
| One trip | One row. "1 expense back so far" |
| No permission | Money's row is not drawn without `money` (today) |

### 13.2 Trip, phone (`args: { id }`)
- **Title.** The bus number, e.g. "RJ14 PA 8117". No sub.
1. **Facts group** (no head):
   - "Driver" (`tcDriver`): right the name, or "No driver named" (`tcNoDriver`), muted;
   - "Given" (`tcGivenBy`): sub "{when} by {name}" (`tcWhenBy`), e.g. "3 Dec at 07:40 by Mahesh Choudhary";
   - "Allowance" (`tcAllowance`): right `fmt` rupees, in `.pa-num`;
   - when closed, "Closed" (`n4MTripShut`): sub "{when} by {name}". A trip closed before `closedBy` existed says only
     "{when}".
2. **Expenses group** (head "Expenses", `tcExpenses`). One row per expense line, in the order entered:
   - title: what for, e.g. "Toll in cash";
   - sub, in `.sh-wrap`: "{Cash or Card} · {who} · {when}". When the line's `at` is after `closedAt`, " · entered
     after closing" (`tcAfterClose`) is added;
   - right: the amount;
   - no act;
   - none yet: a muted row, "No expenses back yet" (`tcNoExp`).
3. **Totals group** (no head):
   - "Spent in cash" (`tcSpentCash`), and "Spent on card" (`tcSpentCard`);
   - **when the allowance less the cash lines is 0 or more:** "Left of the allowance" (`tcLeft`), sub "From the cash
     expenses written down" (`tcLeftSub`), right the figure;
   - **when it is below 0 by a rupee or more:** "Spent beyond the allowance" (`tcOver`), the same sub, right the figure
     without a minus, `tone: 'red'`. Sums are kept to the paisa: 258.73 + 398.93 + 104.36 + 99.98 is a hair above 862 to
     a computer, and an allowance spent to the last rupee was called overspent.
4. **Open trip:** `.ct-more` holding a secondary button, "Close this trip" (`tcClose`), `control: 'trip-close'`.
   - **Footer:** "Add expenses" (`tcAdd`), primary, `control: 'trip-add'`.
   - "Close" is in the body and not beside Add expenses, so that the one-way action is not under the thumb.
5. **Closed trip:** a `k-foot` line, "Closed trips cannot be changed here." (`tcFrozen`). No footer.

### 13.3 Add expenses (a step in the trip)
**Rows.** Each row is drawn in this order:
1. a `.fl-lab-t` "What for?" (`tcWhatFor`);
2. `Kit.chips` with id `tcKind` and the row's key: Diesel on the road, FASTag, Food, Breakdown, Police, RTO, Toll in
   cash, Other. Stored as `diesel`, `fastag`, `food`, `breakdown`, `police`, `rto`, `toll`, `other`. None is on at
   first;
3. `Kit.segmented` with id `tcMode`: "Cash" (`tcCash`) and "Card" (`tcCard`). It follows the kind's own default (v2
   `CATS`: Diesel and FASTag card, the rest cash) until the mode is tapped by hand on that row;
4. a `Kit.group` holding the field "Amount, ₹" (`tcAmount`), `inputmode="decimal"`;
5. **with more than one row:** a group row, "Remove this row" (`tcRemoveRow`) in `.fl-danger`;
6. `.ct-gap`.

**Below the rows:** `.ct-more` holding a secondary button with icon `plus`, "Add another" (`tcAnother`).
- At 20 rows it is `aria-disabled`, with the hint "Save these 20 first." (`tcMax`).

**Footer:** "Save expenses" (`tcSaveExp`), primary.
- Ready when every row that has anything in it has a kind and an amount above 0, and at least one row is complete.
- Hint: "Choose what for and type the amount on every row." (`tcExpHint`).

**Saving.**
1. The trip is read again.
2. **Already closed in the fresh record:** nothing is written. An `.sh-err` line under the rows says: "This trip was
   closed {when}. Nothing was added." (`tcClosedMeanwhile`). The step's Back then shows the closed trip.
3. **Otherwise** each complete row is appended as `{ id: 'e-{now36}-{i}', cat, mode, amount, note: '', photo: '', at:
   now, by }`. A line already on the trip is never changed (v2).
4. Toast "Expenses saved" (`tcSavedExp`), or `shSavedPhone`.
5. `h.dirty(false)`; the step ends; the trip is drawn again; `[data-tc-list]` is repainted.
6. Counted as `trip:expenses`.

**Back** with anything typed in a row asks "Discard this?" (§2.2). The X asks too, because the sheet is dirty.

**Stage 3, server.** A late save must not reopen a closed trip (UX §6). The check that proves it is C15.

### 13.4 Close this trip
- `Kit.dialog`:
  - title "Close this trip?" (`tcCloseTitle`);
  - body "Expenses cannot be added here afterwards." (`tcCloseBody`);
  - ok "Close the trip" (`tcCloseOk`);
  - cancel "Keep it open" (`tcCloseKeep`);
  - `danger: false`.
  The kit puts focus on the safe button, Keep it open, so the default is the safe answer (UX P7.7).
- **Yes:**
  1. the trip is read again;
  2. if it is still open: `status: 'closed'`, `closedAt: now`, and `closedBy` is the user's id (a new field; stage 3
     keeps it);
  3. toast "Trip closed" (`tcClosedToast`);
  4. the sheet is drawn again as a closed trip;
  5. `[data-tc-list]` is repainted;
  6. counted as `trip:close`.
- **Already closed:** no write, the sheet is drawn again.
- **Who sees the button:** every `money` holder, as the owner's recommended answer to Q2 (a). If he chooses (b) or
  (c), only the button's `cap` test changes.

### 13.5 Give allowance (`tripGive`), phone
- **Title.** "Give allowance" (`tcGive`).
1. **One group** (no head):
   - **Bus** (`tcBus`): a value row, right the number or "Choose". The tap opens the bus finder step (§10.2's,
     drawn by this file). Required.
   - **Driver** (`tcDriver`): a value row, right the name or "None" (`tcNone`). The tap opens the driver finder step:
     - a first row "No driver" (`tcNoneChoice`);
     - then every active driver by name: sub "On {bus}" (`tcOnBus`) or "Not on a bus" (`tcNotOnBus`);
     - search "Type a name" (`tcFindDriver`), 50 rows, then "Showing the first 50. Type more to narrow it."
       (`ctKeepTyping`);
     - nobody is chosen for him (v2).
   - **Day:** `type="date"`, `max` today, today to start (`tcDay`).
   - **Allowance, ₹** (`tcAllowanceField`): `inputmode="numeric"`, empty. Nothing is filled in (UX §5).
2. **When the chosen bus has an open trip:**
   - an `.fl-warn` line, "This bus has a trip open since {when}." (`tcHasOpen`);
   - a group row "Open that trip" (`tcOpenThat`) in `.fl-tinttext`. It `swap`s to that trip;
   - saving is not refused.
3. **Footer:** "Save allowance" (`tcSaveAllowance`), `control: 'tripgive-save'`. Ready with a bus and an amount above
   0. Hint: "Choose the bus and type the amount." (`tcGiveHint`).
4. **After a tap,** an `.sh-err` line: "Type whole rupees." (`tcBadAmount`), when the amount is not a whole number.

**Saving.**
- `{ id: 'trip-{now36}', busId, driverId or null, fromTo: '', allowance, startedAt, closedAt: null, status: 'active',
  expenses: [], by }` (v2 `money.js:1953`). `startedAt` is now for today, and midday for an earlier day.
- Toast "Allowance saved" (`tcSavedAllowance`), or `shSavedPhone`.
- The sheet closes, and `[data-tc-list]` is repainted.

| State | Trip and Give allowance |
|---|---|
| Loading | The trip draws from the cache that Trip cash loaded. Give allowance's rows work once `buses` and `drivers` have loaded |
| Gone | `Kit.empty({ icon: 'money', title: 'This trip is no longer here.' })` (`tcGone`) |
| Offline | Everything saves on the phone. A trip given on another phone and not yet received is not offered as open. Two trips can then exist; one can be closed with nothing spent (UX §6) |
| No permission | Not drawn without `money`. Opened anyway: the lock sheet |

**Desk.** In the pane. The footer is the pane's foot. Add expenses is a step in the pane entry.

---

## 14. Interaction

**The same for every control below:**
- **Focus:** the kit's ring, 2px `--ink` at a 2px offset, and -2px inside a group.
- **Rows:** pressed with the kit's row press, the `::after` overlay at once.
- **Buttons:** `scale(0.97)` over `--d-press` with `--e-press`, back over `--d-release`.
- **Chips:** `scale(0.97)`.
- **Segments:** the thumb moves (kit).
- **Back rows** (`.fl-backrow`): pressed as they are today.
- **Disabled** means `aria-disabled="true"`, with the hint and the kit's `whyNot` on a tap (§4.3).
- **Hover** on the desk: the kit's own.

| Control | What it does | Disabled when | While it works |
|---|---|---|---|
| Read the bill / Read it again | Starts the reading; counts `bill:read` | Not drawn without a photo, without signal, or after the daily limit | The block becomes the wait row, its seconds counting. Everything else stays usable |
| An item's row | Opens Item with that item | Never | |
| An unmatched line's row | Opens Item with the line, the finder open on its words | Never | |
| Bill total field | Holds the total. The sum follows the items until he types | Never | |
| Save the bill | Writes the bill (§5.5) | Photo, supplier, an item or a total is missing | "Saving". Taps ignored |
| Part row (Item) | Opens the finder step | Never | |
| Add “{typed}” as a new part | Makes the part new, with the typed name | Not drawn when the name exists | |
| Unit chips | Choose one unit. One is always on | Never | |
| Remove this item | Takes the item off the bill, closes Item | Never | |
| Add / Done (Item) | Puts the item on the bill | No part or name, no quantity, or no price | Instant |
| Reorder at tile | Opens the level step | A div, not a button, without `receiveStock` | |
| Save the level | Writes `reorderLevel` | Empty, or the same as now | "Saving" |
| See all {n} (bus History) | Opens Job history for the bus | Not drawn with five cards or fewer | |
| Every job card | Opens Job history for every bus | Not drawn without `viewJobs` | |
| A job history row | Opens the job sheet | Never | |
| Show {n} more | Adds 200 rows (30 cards for reviews) | Not drawn when nothing is left | Instant |
| Reviews search | Narrows the cards, the chips and their counts | Not drawn before the server's answer | Instant |
| See all {n} (person Reviews) | Opens A person's reviews | Not drawn with three reviews or fewer | |
| Who was on a bus that day / On another day | Opens the lookup | Not drawn without `assignDriver` | |
| Bus row (lookup, Give allowance) | Opens the bus finder step | Never | |
| Day field (lookup) | Draws the answer for that day | Never; days after today cannot be chosen (`max`) | Instant |
| A name in the answer | Opens the person sheet | No act without `crewPerf` | |
| Log a breakdown | Opens Breakdown for this bus | Not drawn without `logIncident` | |
| What failed chips | Choose one, or none | Never | |
| Save the breakdown / Save the changes | Writes the breakdown (§11.2) | No "what happened" / nothing changed | "Saving" |
| Open it (12-hour line) | Draws that breakdown in this sheet | Never | |
| Make the job card for this | Closes Breakdown, opens New job card filled in | Not drawn without `addJob`, or once a card is linked | The swap's 300ms |
| Suppliers / By supplier | Opens Suppliers | Not drawn without `bills` | |
| A supplier's row | Opens the supplier | Never | |
| Phone row | Calls the number (`tel:`) | No act on the desk, or without a number | The phone's dialler opens |
| Correct the details | Opens the details step | Not drawn without `addPurchase`, or for a name not on the list | |
| Save the details | Writes phone, GSTIN, city and notes | Nothing changed | "Saving" |
| A supplier's bill | Opens the bill step | Never | |
| Mark paid (bill step) | The bill sheet's own dialog and write | Not drawn when paid, or without `bills` | The dialog |
| Supplier row (bill sheet) | Opens the supplier | No act without `bills` | |
| Give allowance (Trip cash footer) | Opens Give allowance | Never (the sheet needs `money`) | |
| A trip's row | Opens the trip | Never | |
| Add expenses | Opens the expenses step | Not drawn when closed | |
| Kind chips | Choose what for; the mode follows its default | Never | |
| Cash / Card | Choose the mode by hand for that row | Never | |
| Remove this row | Removes the row | Not drawn with one row | Instant |
| Add another | Adds a row under the last; focus goes to its first chip | 20 rows | Instant |
| Save expenses | Appends the complete rows (§13.3) | A started row is incomplete, or no row is complete | "Saving" |
| Close this trip | Opens the dialog (§13.4) | Not drawn when closed | The dialog, then "Saving" on its OK |
| Driver row (Give allowance) | Opens the driver finder step | Never | |
| Open that trip | Closes Give allowance, opens the trip | Never | The swap's 300ms |
| Save allowance | Writes the trip (§13.5) | No bus, or no amount above 0 | "Saving" |
| Back (every step) | Ends the step (§2.2); asks first when it holds unsaved typing | Never | |

**Keyboard on the desk.**
- Enter in a single-line field does not submit. The footer button does.
- Esc closes the top entry, through the kit, which asks when it is dirty.
- In a finder step, the Down arrow from the search moves focus to the first row.

---

## 15. Motion

**One new animation**, and it runs at most once per bill.

| What moves | Property | Duration | Easing | Why it animates at all |
|---|---|---|---|---|
| The groups a bill's reading has just filled (Supplier, Bill, Items, Unmatched, Total) | `opacity`, 0.35 to 1, `@keyframes pa-arrive`, class `.pa-arrive` added once after the answer is drawn | `--d-base` (200ms) | `--e-out` | The form changes by itself many seconds after the tap, often while the storekeeper is looking at the paper bill. The fade tells him that values arrived. It starts at 0.35, so nothing comes from nothing |

**Everything else that moves is the kit's, unchanged:**
- sheets opening and closing (`--d-sheet`, `--e-sheet`, the origin-aware slide);
- the dialog (scale 1.04 to 1, 200ms);
- toasts (`translateY(16px)` to 0, 200ms);
- press feedback, the segment thumb, and the disabled shake (`--d-shake`).

**Never animated, on purpose:**
- **A step opening or ending.** It is in-sheet navigation, done many times a session. The diesel calendar's pages are
  instant for the same reason.
- **A list drawn again** as the reader types, a chip turned on, Show more, or a region repainted after a save. Each is
  the direct result of the tap the reader just made, and repeated.
- **The lookup's answer** appearing or changing.
- **The reading's seconds** counting, and the bill total following the items.
- **A warning line** appearing or going as he types: it would flicker.

**Reduced motion.** `pa-arrive` is opacity only and stays. The kit's own rules apply to the rest: sheets fade instead
of sliding, and the press scale is removed.

---

## 16. Copy

Plain English for someone in a hurry, no exclamation marks, sentence case, 24-hour times, `fmt` rupees.

**Where the Hindi comes from:**
- **v1:** the old app's own Hindi (`i18n-hi.js`, `app.js`);
- **v2:** v2's own Hindi, where v2 had any;
- **draft:** written for this spec. It goes on the owner's review list (`DECISIONS.md` §21). Nothing is pending
  (`hi: ''`), so a Hindi reader never meets English.

Hindi conventions:
- Next's spelling पुर्ज़ा;
- the polite imperative (-िए);
- "दर्ज" for saving, as the counter has it;
- ट्रिप is feminine and भत्ता masculine.

### 16.1 `app.js` (shared)
| Id | English | Hindi | Source |
|---|---|---|---|
| shUpdated | Updated {0} | {0} अपडेट हुआ | `workshop.js` `wsUpdated` |

### 16.2 `counter.js` (`ct`, new)
| Id | English | Hindi | Source |
|---|---|---|---|
| ctBillTotal | Bill total, ₹ | बिल का कुल, ₹ | draft |
| ctSumOff | The items add up to {0}. The bill total is {1}. | सामान का जोड़ {0} है। बिल का कुल {1} है। | v2 `stLinesSum`, reworded |
| ctSumOffSub | The items add up to {0}. The bill's subtotal is {1}. | सामान का जोड़ {0} है। बिल का उप-जोड़ {1} है। | draft |
| ctDateAhead | This date has not come yet. | यह तारीख़ अभी आई नहीं है। | draft |
| ctDupBill | This supplier's bill {0} was already entered on {1}. | इस सप्लायर का बिल {0}, {1} को पहले ही भरा जा चुका है। | v2 `stDupBill`, with the number |
| ctNeedPhoto | Take the photo of the bill. | बिल की फ़ोटो लीजिए। | draft |
| ctNeedSupplier | Choose the supplier. | सप्लायर चुनिए। | v2, reworded |
| ctNeedItem | Add an item with its part and how many. | पुर्ज़ा और गिनती के साथ सामान जोड़िए। | draft |
| ctNeedTotal | Type the bill total. | बिल का कुल लिखिए। | v2 `stNeedAmount`, reworded |
| ctItemSub | × {0} · {1} each | × {0} · {1} प्रति | draft |
| ctItemEdit | Item | सामान | draft |
| ctItemDone | Done | हो गया | draft |
| ctItemRemove | Remove this item | यह सामान हटाइए | draft |
| ctOnBill | On the bill: {0} | बिल पर: {0} | v2 `stOnBill` |
| ctAddNew | Add “{0}” as a new part | “{0}” नया पुर्ज़ा जोड़िए | v2 `stNewPart`, reworded |
| ctPartName | Name | नाम | draft |
| ctUnit | Unit | इकाई | v2 `stNewPartUnit` |
| ctPartNoRead | Part number {0}, from the bill | पार्ट नंबर {0}, बिल से | draft |
| ctNeedName | Type the part's name. | पुर्ज़े का नाम लिखिए। | draft |
| ctNeedWhole | Type how many as a whole number, 1 or more. | कितने हैं, पूरी संख्या में लिखिए, 1 या ज़्यादा। | draft |
| ctLevelSet | Set | तय कीजिए | draft |
| ctLevelChange | Change | बदलिए | draft |
| ctLevelZero | 0 means not set. | 0 का मतलब है तय नहीं। | draft |
| ctLevelSave | Save the level | दर्ज कीजिए | draft |
| ctLevelNeed | Type the number. | संख्या लिखिए। | draft |
| ctLevelBad | Type a whole number, 0 or more. | 0 या उससे बड़ी पूरी संख्या लिखिए। | draft |
| ctLevelSaved | Reorder level saved | मँगाने की हद दर्ज हुई | draft |
| ctWhatStock | the parts and suppliers | पुर्ज़े और सप्लायर | draft |

**Changed.** `ctStockHint` is retired. The four `ctNeed*` words replace it, one at a time.

### 16.3 `billread.js` (`br`)
| Id | English | Hindi | Source |
|---|---|---|---|
| brRead | Read the bill | बिल पढ़िए | draft (v2 `stReadBill` had none) |
| brReadAgain | Read it again | फिर से पढ़िए | draft |
| brReading | Reading the bill · {0} s | बिल पढ़ा जा रहा है · {0} सेकंड | draft |
| brKeepTyping | You can keep typing. | आप लिखते रहिए। | draft |
| brNeedsSignal | Reading the bill needs a connection. Enter it by hand. | बिल पढ़ने के लिए इंटरनेट चाहिए। हाथ से भरिए। | draft (as `shOffline`) |
| brReadBy | Read by Claude. Check every line. | Claude ने पढ़ा। हर लाइन जाँचिए। | draft |
| brFailed | The bill could not be read. Enter it by hand. | बिल पढ़ा नहीं जा सका। हाथ से भरिए। | draft (v2 `stBillNotRead` had none) |
| brLimit | Today's bill readings are used up. Enter the bill by hand. | आज के लिए बिल पढ़ने की सीमा पूरी हो गई। बिल हाथ से भरिए। | draft |
| brUnmatchedHead | Not matched to a part | किसी पुर्ज़े से नहीं मिला | draft |
| brUnmatchedFoot | These lines stay on the bill and do not change stock. | ये लाइनें बिल पर रहेंगी और स्टॉक नहीं बदलेंगी। | draft |
| brNewTag | New part | नया पुर्ज़ा | v2 `stNewPartTag`, Next's spelling |
| brNewSupplier | New supplier. It is added to the list when you save. | नया सप्लायर। सेव करने पर सूची में जुड़ जाएगा। | v2 `stNewSupplier` |
| brGstin | GSTIN | GSTIN | |
| brChkLine | Line {0}: {1} × {2} is {3}, but the bill says {4}. | लाइन {0}: {1} × {2} = {3}, पर बिल में {4} लिखा है। | draft |
| brChkSub | The lines add up to {0}. The bill's subtotal says {1}. | लाइनों का जोड़ {0} है। बिल के उप-जोड़ में {1} लिखा है। | draft |
| brChkTotal | Subtotal and GST make {0}. The bill's total says {1}. | उप-जोड़ और GST मिलाकर {0} होता है। बिल के कुल में {1} लिखा है। | draft |
| brChkNoTotal | No total could be read. Type the bill's total. | कुल पढ़ा नहीं जा सका। बिल का कुल लिखिए। | draft |

### 16.4 `jobhistory.js` (`jh`)
| Id | English | Hindi | Source |
|---|---|---|---|
| jhTitleBus | Job cards of {0} | {0} के जॉब कार्ड | draft |
| jhTitleAll | Every job card | सारे जॉब कार्ड | draft |
| jhSearchBus | Fault, mechanic or card number | खराबी, मैकेनिक या कार्ड नंबर | draft |
| jhCount | {0} job cards | {0} जॉब कार्ड | draft |
| jhCountOne | 1 job card | 1 जॉब कार्ड | draft |
| jhCountOf | {0} of {1} match | {1} में से {0} मिले | draft |
| jhInYard | In the yard | यार्ड में | draft |
| jhSignedOn | signed off {0} | {0} को जाँचा गया | draft |
| jhWhat | the job cards | जॉब कार्ड | draft |

### 16.5 `reviewfind.js` (`rf`)
| Id | English | Hindi | Source |
|---|---|---|---|
| rfSearch | Bus, name or words | बस, नाम या शब्द | draft |
| rfSearchOne | Bus or words | बस या शब्द | draft |
| rfTitle | Reviews of {0} | {0} के रिव्यू | draft |
| rfCount | {0} reviews | {0} रिव्यू | draft |
| rfCountOne | 1 review | 1 रिव्यू | draft |

### 16.6 `whowas.js` (`ww`)
| Id | English | Hindi | Source |
|---|---|---|---|
| wwTitle | Who was on a bus that day | उस दिन बस पर कौन था | v1 `asWhoWas` |
| wwOnDay | On another day | किसी और दिन | draft |
| wwDay | Day | दिन | draft |
| wwFindBus | Type the bus number | बस नंबर लिखिए | draft |
| wwDrivers | Drivers | ड्राइवर | draft |
| wwAllDay | all day | पूरा दिन | v1 `asAllDay` |
| wwFrom | from {0} | {0} से | v1 `asFromT` |
| wwUntil | until {0} | {0} तक | v1 `asUntilT` |
| wwFromUntil | from {0} until {1} | {0} से {1} तक | v1, joined |
| wwNobody | Nobody on this seat that day | उस दिन इस सीट पर कोई नहीं | v1 `asNobodySeat` |
| wwNotRecorded | Not recorded. The duty log starts on {0}. | दर्ज नहीं। ड्यूटी लॉग {0} से शुरू होता है। | draft (v1's is a fragment) |
| wwPartial | Recorded from {0}. Before that, not known. | {0} से दर्ज है। उससे पहले का पता नहीं। | draft |
| wwGateOut | Released | छोड़ी गई | `flGReleased`'s Hindi |
| wwGateAllowed | Allowed out by the office | ऑफ़िस ने जाने दिया | draft |
| wwGateOpen | Not finished | पूरा नहीं हुआ | draft |
| wwWhat | the duty log | ड्यूटी लॉग | draft |

### 16.7 `breakdown.js` (`bd`) and `inbox.js`
| Id | English | Hindi | Source |
|---|---|---|---|
| bdTitle | Breakdown | ब्रेकडाउन | v1 `bdEdit` |
| bdLog | Log a breakdown | ब्रेकडाउन दर्ज कीजिए | v1 `bdNew`, Next's imperative |
| bdHead | Breakdowns, last 90 days | ब्रेकडाउन, पिछले 90 दिन | draft |
| bdNone | No breakdowns in 90 days | 90 दिन में कोई ब्रेकडाउन नहीं | draft |
| bdLoggedBy | Logged by {0}, {1} | {0} ने दर्ज किया, {1} | draft |
| bdRecent | This bus has a breakdown logged {0}: {1}. | इस बस का ब्रेकडाउन {0} दर्ज हुआ है: {1}। | draft |
| bdJobCard | Job card | जॉब कार्ड | v1 `bdLinked` |
| bdNoJob | No job card | जॉब कार्ड नहीं | draft |
| bdMakeJob | Make the job card for this | इसका जॉब कार्ड बनाइए | v1 `bdMakeJob` |
| bdWhatFailed | What failed | क्या खराब हुआ | v1 |
| bdSysEngine | Engine | इंजन | v1 `catEngine` |
| bdSysBrakes | Brakes | ब्रेक | v1 `catBrakes` |
| bdSysTyre | Tyre | टायर | v1 `catTyres` |
| bdSysGearbox | Gearbox | गियरबॉक्स | v1 `catGearbox` |
| bdSysElectrical | Electrical | बिजली | v1 `catElectrical` |
| bdSysSuspension | Suspension | सस्पेंशन | v1 `catSuspension` |
| bdSysAc | AC | एसी | v1 `catAC` |
| bdSysFuel | Fuel | ईंधन | v1 `fuel` |
| bdSysOther | Other | अन्य | v1 `catOther` |
| bdWhatHappened | What happened | क्या हुआ | v1 |
| bdDescHint | e.g. clutch plate gave way on the Jaipur–Delhi run | जैसे: जयपुर–दिल्ली रास्ते में क्लच प्लेट फेल | v1 |
| bdWhen | When | कब | draft |
| bdDay | Day | दिन | draft |
| bdTime | Time | समय | v1 |
| bdWhere | Where | कहाँ | v1 |
| bdWhereHint | e.g. NH48 near Shahpura | जैसे: NH48, शाहपुरा के पास | v1 |
| bdOdo | Odometer, km | ओडोमीटर (किमी) | v1 |
| bdHours | Hours off the road | कितने घंटे बंद | v1 `bdDowntime` |
| bdTowed | Had to be towed | टो करवाना पड़ा | v1 |
| bdSave | Save the breakdown | ब्रेकडाउन दर्ज कीजिए | draft |
| bdSaveChanges | Save the changes | बदलाव दर्ज कीजिए | draft |
| bdNeedWhat | Type what happened | क्या हुआ यह बताइए | v1 |
| bdNoChange | Nothing has changed. | कुछ नहीं बदला। | draft |
| bdBadOdo | Type the km as a whole number. | किमी पूरी संख्या में लिखिए। | draft |
| bdBadHours | Type the hours as a number. | घंटे संख्या में लिखिए। | draft |
| bdFuture | That time is later than now. | यह समय अभी आया नहीं। | draft |
| bdSaved | Breakdown saved | ब्रेकडाउन दर्ज हुआ | v1 |
| bdChangesSaved | Changes saved | बदलाव दर्ज हुए | draft |
| bdGone | This breakdown is no longer here. | यह ब्रेकडाउन अब यहाँ नहीं है। | draft |
| bdHoursOff | {0} h off the road | {0} घंटे बंद | v1 `bdHrs`, joined |
| bdTowedShort | towed | टो हुई | draft |
| n4IBreakWhy (changed) | {0} breakdowns in 30 days: {1}. The fleet average is {2}. | 30 दिन में {0} ब्रेकडाउन: {1}। बेड़े का औसत {2} है। | Next's, without "all" |
| n4IBreakWhyN | {0} breakdowns in 30 days: {1}. | 30 दिन में {0} ब्रेकडाउन: {1}। | the first half of the row above |

### 16.8 `suppliers.js` (`sp`)
| Id | English | Hindi | Source |
|---|---|---|---|
| spTitle | Suppliers | सप्लायर | draft |
| spBy | By supplier | सप्लायर के हिसाब से | draft |
| spSearch | Name, city, phone or GSTIN | नाम, शहर, फ़ोन या GSTIN | draft |
| spNothingHead | Nothing owed | कुछ बकाया नहीं | draft |
| spUnpaidN | {0} bills unpaid | {0} बिल बाकी | draft |
| spUnpaidOne | 1 bill unpaid | 1 बिल बाकी | draft |
| spUnlinked | {0} unpaid bills name a supplier who is not on this list. | {0} बाकी बिलों पर ऐसे सप्लायर का नाम है जो इस सूची में नहीं है। | draft |
| spNone | No suppliers yet | अभी कोई सप्लायर नहीं | draft |
| spNoneSub | A supplier is added with its first bill. | पहले बिल के साथ सप्लायर जुड़ता है। | draft |
| spWhat | the suppliers | सप्लायर | draft |
| spWhatOne | the supplier | सप्लायर | draft |
| spCall | Call {0} | {0} को फ़ोन कीजिए | draft |
| spPhone | Phone | फ़ोन | draft |
| spCity | City | शहर | draft |
| spNotes | Notes | नोट | draft |
| spKind | Supplies | क्या देता है | draft |
| spKindParts | Parts | पुर्ज़े | draft |
| spKindRepair | Repair work | मरम्मत | draft |
| spFix | Correct the details | जानकारी ठीक कीजिए | draft |
| spOldest | Oldest | सबसे पुराना | draft |
| spDays | {0} days | {0} दिन | draft |
| spBillNo | Bill {0} | बिल {0} | draft |
| spNoBillNo | No bill number | बिल नंबर नहीं | draft |
| spNoBills | No bills yet | अभी कोई बिल नहीं | draft |
| spNotOnList | This name is not on the supplier list. | यह नाम सप्लायर सूची में नहीं है। | draft |
| spFixSave | Save the details | जानकारी दर्ज कीजिए | draft |
| spNoChange | Nothing has changed. | कुछ नहीं बदला। | draft |
| spBadGstin | A GSTIN has 15 letters and numbers. | GSTIN में 15 अक्षर और अंक होते हैं। | draft |
| spBadPhone | A phone number has at least 10 digits. | फ़ोन नंबर में कम से कम 10 अंक होते हैं। | draft |
| spFixSaved | Details saved | जानकारी दर्ज हुई | draft |
| spGone | This supplier is no longer on the list. | यह सप्लायर अब सूची में नहीं है। | draft |

The GSTIN row's title is `brGstin`'s word. The Bills, Unpaid and Total rows use `ctBills`, `ctUnpaid` and `ctTotal`.

### 16.9 `tripcash.js` (`tc`) and `adoption.js`
v2 wrote the English of these (`v2/screens/money.js:200-258`) with no Hindi. Every Hindi below is a draft.

| Id | English | Hindi |
|---|---|---|
| tcFind | Find a bus | बस खोजिए |
| tcTodayAt | today at {0} | आज {0} बजे |
| tcOpenNone | Open since {0}, expenses not back | {0} से चालू, खर्च वापस नहीं आया |
| tcOpenSome | Open since {0}, {1} expenses back so far | {0} से चालू, अब तक {1} खर्च वापस |
| tcOpenOne | Open since {0}, 1 expense back so far | {0} से चालू, अब तक 1 खर्च वापस |
| tcClosedOn | Closed {0} | बंद: {0} |
| tcClosedZero | Closed, nothing spent | बंद, कुछ खर्च नहीं |
| tcGiven | {0} given | {0} दिए |
| tcGive | Give allowance | भत्ता दीजिए |
| tcWhat | the trips | ट्रिप |
| tcBus | Bus | बस |
| tcDriver | Driver | ड्राइवर |
| tcNoDriver | No driver named | कोई ड्राइवर नहीं लिखा |
| tcGivenBy | Given | दिया |
| tcWhenBy | {0} by {1} | {0}, {1} ने |
| tcAllowance | Allowance | भत्ता |
| tcExpenses | Expenses | खर्च |
| tcNoExp | No expenses back yet | अभी कोई खर्च वापस नहीं |
| tcCash | Cash | नकद |
| tcCard | Card | कार्ड |
| tcAfterClose | entered after closing | बंद होने के बाद लिखा गया |
| tcSpentCash | Spent in cash | नकद खर्च |
| tcSpentCard | Spent on card | कार्ड से खर्च |
| tcLeft | Left of the allowance | भत्ते में से बचा |
| tcLeftSub | From the cash expenses written down | लिखे गए नकद खर्च के हिसाब से |
| tcOver | Spent beyond the allowance | भत्ते से ज़्यादा खर्च |
| tcClose | Close this trip | यह ट्रिप बंद कीजिए |
| tcAdd | Add expenses | खर्च जोड़िए |
| tcFrozen | Closed trips cannot be changed here. | बंद ट्रिप यहाँ बदली नहीं जा सकती। |
| tcWhatFor | What for? | किस पर खर्च? |
| tcKDiesel | Diesel on the road | रास्ते में डीज़ल |
| tcKFastag | FASTag | FASTag |
| tcKFood | Food | खाना |
| tcKBreakdown | Breakdown | ब्रेकडाउन |
| tcKPolice | Police | पुलिस |
| tcKRto | RTO | RTO |
| tcKToll | Toll in cash | नकद टोल |
| tcKOther | Other | अन्य |
| tcAmount | Amount, ₹ | रकम, ₹ |
| tcRemoveRow | Remove this row | यह लाइन हटाइए |
| tcAnother | Add another | एक और जोड़िए |
| tcMax | Save these 20 first. | पहले ये 20 दर्ज कीजिए। |
| tcSaveExp | Save expenses | खर्च दर्ज कीजिए |
| tcExpHint | Choose what for and type the amount on every row. | हर लाइन पर खर्च किस पर हुआ चुनिए और रकम लिखिए। |
| tcClosedMeanwhile | This trip was closed {0}. Nothing was added. | यह ट्रिप {0} बंद हो चुकी है। कुछ नहीं जोड़ा गया। |
| tcSavedExp | Expenses saved | खर्च दर्ज हुए |
| tcCloseTitle | Close this trip? | यह ट्रिप बंद करें? |
| tcCloseBody | Expenses cannot be added here afterwards. | इसके बाद यहाँ खर्च नहीं जोड़े जा सकेंगे। |
| tcCloseOk | Close the trip | ट्रिप बंद कीजिए |
| tcCloseKeep | Keep it open | चालू रहने दीजिए |
| tcClosedToast | Trip closed | ट्रिप बंद हुई |
| tcNone | None | कोई नहीं |
| tcNoneChoice | No driver | कोई ड्राइवर नहीं |
| tcOnBus | On {0} | {0} पर |
| tcNotOnBus | Not on a bus | किसी बस पर नहीं |
| tcFindDriver | Type a name | नाम लिखिए |
| tcFindBus | Type the bus number | बस नंबर लिखिए |
| tcDay | Day | दिन |
| tcAllowanceField | Allowance, ₹ | भत्ता, ₹ |
| tcHasOpen | This bus has a trip open since {0}. | इस बस की ट्रिप {0} से चालू है। |
| tcOpenThat | Open that trip | वह ट्रिप खोलिए |
| tcSaveAllowance | Save allowance | भत्ता दर्ज कीजिए |
| tcGiveHint | Choose the bus and type the amount. | बस चुनिए और रकम लिखिए। |
| tcBadAmount | Type whole rupees. | पूरे रुपये लिखिए। |
| tcSavedAllowance | Allowance saved | भत्ता दर्ज हुआ |
| tcGone | This trip is no longer here. | यह ट्रिप अब यहाँ नहीं है। |

**`adoption.js` labels** (`adPl_`, one per new sheet; drafts):

| Sheet | English | Hindi |
|---|---|---|
| jobHistory | Job history | जॉब का इतिहास |
| personReviews | A person's reviews | एक व्यक्ति के रिव्यू |
| whoWas | Who was on a bus | बस पर कौन था |
| breakdown | Breakdown | ब्रेकडाउन |
| suppliers | Suppliers | सप्लायर |
| supplier | One supplier | एक सप्लायर |
| trip | One trip | एक ट्रिप |
| tripGive | Give allowance | भत्ता दीजिए |

### 16.10 Words reused, unchanged
`seeAll`, `back`, `justNow`, `kitYesterdayAt`, `kitDateAt`, `kitDateYear`, `kitMon0`-`kitMon11` (words.js);
`shSaving`, `shNotSaved`, `shSavedPhone`, `shNotSent`, `shMore`, `shNothing`, `shCouldNot`, `shNoOpen`, `shAsk`,
`shNotRecorded`, `shOffline` (app.js and fleet.js); `ctAddItem`, `ctAdd`, `ctItemHint`, `ctChoose`, `ctKeepTyping`,
`ctReorderLabel`, `ctNoLevel`, `ctSaveBill`, `ctSaving`, `ctBillSaved`, `ctBillSavedOne`, `ctTotal`, `ctBills`,
`ctUnpaid`, `ctPaid`, `ctItems` (counter.js); `flYSearch`, `flYSegAway`, `flYNobody`, `flYNoFault` (yard.js);
`flJWaiting`, `flJSigned`, `flJHigh`, `flJOpenIt` (jobcard.js); `flGTitle`, `flTGateHeld` (tonight.js);
`n4FlConductor`, `n4FlNoHistory`, `n4FlNoReviewsOf`, `n4FlRvAverage`, `n4FlRvFew`, `n4FlRvAsking`, `n4FlRvOffline`,
`n4FlRvFailed` (fleet.js); `n4MOwed`, `n4MTripsTitle`, `n4MTripOpen`, `n4MTripShut`, `n4MTripSpent`, `n4MNoTrips`
(money.js).

**One copy decision.** UX §6 asked for v2's offline sentence ("Not sent. The entry is saved on this phone. It will
send when there is signal."). This spec uses Next's existing `shSavedPhone` instead, so that the same situation reads
the same way on every Next screen (§20, D2).

---

## 17. Budgets

### 17.1 Measured
**When and where.** 18 Dec, 14:34, on the build machine: an Intel Xeon with 4 cores and Node 22.23. Other work
shared the machine, at a load average of 37 to 42. Each figure is the median of 15 to 31 calls, given as the range
over two runs.

**What ran:**
- the lookup through the real `duty.js` (`coveredFrom` and `seatHoldersDuring` for both seats);
- the job history search and the supplier dues as prototypes of §8.2 and §12.1.

**The fixtures** are shaped like `v2_layout_fleet.py`: 100 buses and 110 crew, with job cards, bills and duty rows
scaled as shown.

| Path | Fixture | Median |
|---|---|---|
| Who was on a bus, one answer (`seatHoldersDuring` × 2) | 2,998 duty rows (110 crew, about 26 seat changes each a year) | 12.6–13.5 ms |
| Who was on a bus, one answer | 28,568 duty rows (about 260 changes each a year) | 199–218 ms |
| Job history: build haystacks and sort | 3,000 cards | 3.9–4.6 ms |
| Job history: one keystroke | 3,000 cards | 0.08–0.09 ms |
| Job history: build haystacks and sort | 20,000 cards | 63.7–65.2 ms |
| Job history: one keystroke | 20,000 cards | 0.74–0.79 ms |
| Suppliers: dues for every supplier | 2,000 bills | 0.09 ms |
| Suppliers: dues for every supplier | 20,000 bills | 0.31–0.33 ms |

**What the numbers name.**
- `seatHoldersDuring` sorts every crew member's rows again on every call: crew × rows. At 28,568 rows one answer
  takes 200ms in Node. Allowing the usual 6× for an office Core 2 Duo, that is more than a second per date changed
  (an assumption, not measured).
- So `duty.js` gains `index(log)`, which groups and sorts each person's rows once, and `seatHoldersIn(ix, …)`, which
  reads the index. `whoWas` builds the index once per open, and again only when the duty log reloads.
- Searching and dues are not the cost. Drawing rows is.

**Not measured:**
- the browser;
- Chrome 109;
- an office PC;
- any CPU throttle;
- the indexed lookup, which stage 3 writes and measures.

### 17.2 Budgets (stage 3's performance test)
Each is measured in headless Chrome with 6× CPU throttle, as the fastest of five runs, on fixtures of the shape above.
The desk's 200-row budget is `DECISIONS.md` §9's 250ms, still a placeholder until an office PC is measured
(`scripts/predeploy-gate.sh:1369`).

| Id | What | Fixture | Budget |
|---|---|---|---|
| B1 | Who was on a bus: open with the bus chosen, index included, to the answer drawn | 28,568 duty rows, 2,000 gate checks | 400ms |
| B1b | Who was on a bus: the day changed, to the answer drawn | the same | 100ms |
| B2 | Job history, every bus: open to the first 200 rows drawn | 3,000 cards | 250ms |
| B2b | Job history: a keystroke to the list drawn again (up to 200 rows) | 3,000 cards | 250ms |
| B3 | Suppliers: open to the list drawn | 60 suppliers, 2,000 bills | 250ms |
| B4 | Reviews: a keystroke to 30 cards drawn again | 600 reviews, then 5,000 | 100ms |
| B5 | Trip cash: open to the list drawn | 1,000 trips, 6 expenses each | 250ms |
| B6 | Stock arrived: a read bill applied and drawn (`matchPart` against every part) | 40 lines, 2,400 parts | 250ms |

If a budget fails, stage 3 reports the measured number and the step that takes the time. It does not raise the
budget silently.

---

## 18. Checks stage 3 adds

Each check must go red when the thing it covers is broken. "Red by" says how stage 3 proves it.

| Id | Check | Red by |
|---|---|---|
| C1 | K6: after typing, `h.dirty(false)`, then the X: no dialog | Removing the call from the expenses save |
| C2 | K6: Stock arrived with a photo and nothing typed, then the X: "Discard this?" | Removing `h.dirty(true)` after the photo |
| C3 | N1: `newJob` with a prefill draws that bus, text and priority. Save calls `onDone` with the new id; Open it, with the open card's | Ignoring `args.busId` again |
| C4 | Every slot entry and new row is drawn only with its `cap` (`test_next_caps.js` controls of §2.6) | Dropping the `cap` from one entry |
| C5 | Counter: Suppliers sits right after Bills | Reverting the host order |
| C6 | A reading never replaces a field typed before it arrived | Assigning the read bill number without the test |
| C7 | Reading: part number first, then the exact name. A read line for a part already added by hand is not added | Removing the skip |
| C8 | A reading that arrives after the sheet closed writes nothing and draws nothing | Removing the `isConnected` test |
| C9 | Save: `amount` is the total; `items` holds unmatched words; `readByAi` and `gstin` are kept; a new part carries `reorderLevel`, `unit` and `partNo` | Writing the sum as `amount` |
| C10 | Finder: an exact name hides "Add “{typed}” as a new part" and puts that part first | Removing the name test |
| C11 | A tap on an item opens it and removes nothing | Restoring `ctItemDel` on the row |
| C12 | Job history: newest first by `createdAt`/`enterAt`; the haystack is the Yard's plus the id; 200, then Show more | Sorting by `updatedAt` |
| C13 | Reviews: every word must match. The chips count the matches | Matching any one word |
| C14 | Server: a level saved from a phone with a stale count leaves `parts.qty` as the server has it | Letting `qty` follow the write |
| C15 | Server: expenses saved to a closed trip keep `status: 'closed'`, and `closedBy` survives the merge | Letting every field follow the later write |
| C16 | `seatHoldersIn` equals `seatHoldersDuring` on every day of the fixture, at the midnight edges, before the log, and on the day it starts | An off-by-one at `to` |
| C17 | Hindi at 360×740 (`lang="hi"`): no `scrollWidth > clientWidth + 1` in `.k-btn span`, `.k-seg-b`, `.k-chip`, `.k-field-l` or `.k-row-sub`, in every sheet of §2.6 and in Stock arrived, Item and Part | Removing `.sh-wrap` from a sub |
| C18 | Inbox: one bus with 3 breakdowns in 30 days and none elsewhere fires. The sentence holds words, not codes | Reverting the average |
| C19 | A breakdown saved with an odometer leaves the bus's odometer alone | Calling v1's `noteOdometer` |
| C20 | Trip cash lists an open trip started before the period | Filtering open trips by period |
| C21 | Supplier details write only `phone`, `gstin`, `city`, `notes` and `updatedAt` | Writing `name` |
| C22 | Each new sheet opened without its `cap` shows the lock sheet | Removing one spec's `cap` test |
| C23 | `test_next_s10.js` finds an `adPl_` label for every new sheet | Removing one label |
| C24 | Budgets B1 to B6 (§17.2) | Using `seatHoldersDuring` in `whoWas` (B1) |
| C25 | `check-css-floor.sh next/sheets/parity.css` passes | Adding a nested rule |

---

## 19. What a builder must not change, and what they may

**Must not change:**
- **Two sheets at most.** No step here becomes a sheet. No sheet here opens a sheet with a form as its third, except
  Breakdown on the path in §3, which draws its own footer.
- **The rules of writing:**
  - nothing in Stock arrived is written before Save;
  - the bill's `amount` is the total;
  - a level save writes only the level;
  - supplier details never write the name;
  - expense lines are only appended;
  - a closed trip is never reopened;
  - a breakdown never moves the bus's odometer;
  - nothing is deleted anywhere.
- **Who sees what:**
  - the `cap` on every row, slot and sheet in §2;
  - History only for `viewJobs`;
  - no supplier total for the storekeeper;
  - no lookup for the office.
- **The reading:**
  - it never replaces typed fields;
  - it matches on part number and exact name only;
  - it skips a part already added by hand;
  - it is never offered without signal.
- **The words.** Ids, English and the meaning of the Hindi. A Hindi draft may change only through the owner's
  review.
- **Motion.** No animation beyond `pa-arrive`, and none on steps, lists or repaints (§15).
- **Tokens.** Every value in §1.5 is a token. No hex, `rgb()` or `hsl()` in any of these files.

**May change:**
- Internal names of functions, and which file a helper lives in, if the globals in §1.1 keep their API.
- The order of the stage-3 build, if K6 and N1 land before the screens that use them.
- How the haystacks and the duty index are cached, if B1 to B6 hold and C16 passes.
- Row markup inside a group, if it is still `Kit.row` and the sub stays in `.sh-wrap`.
- The 20-row cap in Add expenses and the 20-row cap of bus breakdowns, upward, if C17 still passes.

---

## 20. Decisions this spec took

**UX** marks a decision stage 1 left open. Those belong back in `saathi-next-parity-ux.md`.

| Id | Decision | Why | UX |
|---|---|---|---|
| D1 | Steps inside a sheet (§2.2), not new sheets, for the part finder, new part, Reorder at, the finders, a supplier's bill, Correct the details and Add expenses. Plus one kit addition, K6 | The kit's third sheet keeps the second's footer and drops the third's `onClose`. Steps work at any depth | |
| D2 | Offline saves say Next's `shSavedPhone`, not v2's "Not sent. …" | One sentence for one situation across Next | yes |
| D3 | "What failed" is optional, nothing is chosen at first, and `other` is stored when none is chosen | v1 needed only the bus and what happened. A preselected system would bias the Inbox row | yes |
| D4 | After the first save the breakdown stays open as itself, with "Make the job card for this". That button swaps to New job card at the same depth | UX P5.4 shows the button after saving. The swap keeps New job card's own pickers working as they do from the bus sheet | |
| D5 | N1: New job card takes a prefill and reports the card, which also makes the bus sheet's New job card choose its bus | The breakdown's link needs it. Today `busId` is passed and ignored | |
| D6 | The Inbox breakdown average counts every live bus, to one decimal. The 3-or-more rule stands | Otherwise a bus alone in breaking down never fires, and UX §7's measure fails | yes |
| D7 | A read supplier also matches on GSTIN | A GSTIN is exact; a printed name often differs from the stored one | yes |
| D8 | A new part's unit starts from the bill's unit, mapped, else pc | Fewer taps; v2 defaulted to pc | |
| D9 | Who was on a bus starts at today, as v1 did | An answer as soon as the bus is chosen; the date is one tap to change | yes |
| D10 | Review search also matches the day in the other language and the English month in full | "3 Dec" and "3 December" are both what people type; a Hindi screen shows "3 दिस॰" | yes |
| D11 | A person's reviews draws no action buttons | Nothing is written there (UX), and their sheets would be third sheets | |
| D12 | Unpaid bills that name no listed supplier are counted in a foot line, not shown as suppliers | Old bills typed by name. Hiding them would understate dues; listing them would be "Add a supplier", which UX dropped | yes |
| D13 | A supplier's bills: unpaid oldest first, then paid newest first | On a dues call the oldest unpaid bill is the question | yes |
| D14 | The phone row calls on a phone or tablet, and is plain text on the desk | `tel:` on a Windows 7 PC opens nothing useful | |
| D15 | Suppliers sits after Bills: the counter host sorts its own rows by order | UX says "next to Bills"; a slot row would land above Count a shelf | |
| D16 | Trip cash rows show "₹ given" when open and "₹ spent" when closed | The owner's job is "what they have cost"; UX listed no figure | yes |
| D17 | "Close this trip" is in the body, "Add expenses" in the footer | The one-way action is not under the thumb | |
| D18 | A phone that already knows a trip is closed refuses to add expenses and says so. One that does not know sends, and the server keeps the trip closed (C15) | UX §6 covers the phone that does not know; this covers the one that does | yes |
| D19 | Removing an item asks nothing | The item's own sheet names it; it is two deliberate taps | |
| D20 | Against the bill's subtotal when the reading gave one, else the total, for the items line. All lines with a price count, matched or not | A GST bill's total includes tax, and prices are often before tax. Against the total the line would show on nearly every read bill (UX UNKNOWN on GST) | yes |
| D21 | Read the bill can be tried again after a failure, but not after the daily limit | A failure on yard signal is often only the signal | yes |
| D22 | One new animation, the reading's arrival fade (§15) | The form changes by itself seconds after the tap | |
| D23 | A read line for a part already added by hand is not added | Adding it would book the same stock twice | yes |
| D24 | The bus sheet's breakdowns sit after History and before Challans; more than 20 show after "Show {n} more" | UX: "beside its job history" | |

**Still the owner's, unchanged by this spec** (UX §9):
- **Q1** drivers' own trip cash: nothing here reaches a driver;
- **Q2** who closes a trip: built as (a), every `money` holder, and only a `cap` test changes for (b) or (c);
- **Q3** and **Q4** levels and new parts: `receiveStock`;
- **Q5** who logs breakdowns: `logIncident`;
- **Q6** History for `viewJobs` only: built as recommended.

**Left alone here, on purpose:**
- Money's trip-cash entries read `e.category` where every app writes `cat` (`money.js:213`). UX §8 says to fix it on
  its own, outside this feature.
- **The existing third-sheet trap for a job's own sheets.** A job opened as a second or third sheet meets the kit's
  third-sheet rule when it opens its own sheets: Close, Away, Hours. The new sheet's body replaces the job's, and the
  job's footer stays. Today's bus sheet History rows already put a job there. Job history adds more paths to the same
  state and does not fix it. Fixing the kit's third-sheet rule is its own change, and it is worth doing before stage 3
  of this one.
