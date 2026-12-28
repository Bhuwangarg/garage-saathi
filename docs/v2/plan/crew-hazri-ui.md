# Crew hazri: who worked last night, who did not come, and the month for salary (UI, stage 2)

Slug: `crew-hazri`. Stage 2 of the pipeline (`docs/v2/PIPELINE.md`). Input: `crew-hazri-ux.md` (26 Dec 2026). Every
screen in its §4 table is specified here. Code read on 26 Dec 2026 from the working tree, the same code the UX doc read.
Saathi Next only (`next/`).

Tokens, the sheet, the two-sheet rule and pages (K1), and motion M1-M28 come from `saathi-next-ui.md` and
`saathi-next-diesel-calendar-ui.md` §2.1. The states table (§3.4) and the Hindi rules at 360px (§3.6) come from
`saathi-next-gaps-ui.md`. Nothing here redefines them. Where this doc departs from one, it says so and why.

Design skills applied: `emil-design-eng`, for press feedback, for which motion earns its place, and for what must not
move because it repeats. `awwwards` was not used, because these are work screens.

**Precedence.** If this doc and the UX doc disagree about what happens, the UX doc wins and this doc is wrong. If they
disagree about how it looks, moves or reads, this doc wins.

## Before stage 3 starts

1. **Q11 is open, and the UX doc says it must be answered before stage 2.** Q11 asks whether tonight's list includes a
   bus running back from the far city on a long route. Nobody has answered it: there is no owner-answers file, and
   "hazri" appears nowhere in the repo except the UX doc. This spec is written on the UX doc's built default: the
   hazri follows the list as kept. **The answer can add an item kind or a proposal rule. It cannot move a screen, a
   token or a control.** §19 says exactly what changes for each answer. Stage 3 builds nothing that reaches the live
   app until Q11 is answered. The answer comes from the data check in UX §10: two read-only queries over `bt_services`
   and `bt_assignments`, written by stage 3's backend and run on production by the owner alone.
2. **WhatsApp Web on Chrome 109 / Windows 7 is UNKNOWN** (UX §6). Send is built (§9.4) and the desk also copies the
   message to the clipboard, so it still works if WhatsApp Web does not open. Nobody tells the office that Send works on
   the office PC until somebody has tried it there.
3. **Server rules from the UX doc** (UX §10 last bullet) go to the backend builder. Each one gets a server test that
   fails before the change. This spec depends on two of them: a change to an ended night without a reason is refused,
   and Close with an item open is refused. The screens never send either (§6.4, §8.6), but the server is the boundary.

---

## 1. Floor, tokens, icons

### 1.1 The floor
- **Target.** Chrome 109 on Windows 7, some of it on Core 2 Duos.
- **The floor check.** The CSS block in §11 was extracted to a file and run through `scripts/check-css-floor.sh` on
  26 Dec, after the last change to it, and it exited 0 ("within the Chrome 109 floor"). With one nested rule appended
  it exited 1 ("CSS nesting — Chrome 112"), so the check does fail.
- **House CSS rules.** At the same time, a grep of the block for hex, `rgba(` and the `inset` shorthand found only the
  header comment. Every `var()` in it names a token in `tokens.css`, except `--n`, a local custom property set inline
  (`style="--n:31"`), as the kit's segmented control does.
- **CSS used.** All of it is inside Chrome 109:
  - grid (no subgrid), flex `gap`, `position: sticky`;
  - `content-visibility: auto` (Chrome 85) with `contain-intrinsic-size: auto 74px` (the `auto` keyword arrived in
    Chrome 95);
  - multi-layer `linear-gradient` backgrounds with `calc()` colour stops;
  - `:focus-visible`, `:lang(hi)`, `@media (hover: hover) and (pointer: fine)`, `@keyframes` on `opacity` only.
- **Banned and not used.** No `oklch()`, `color-mix()`, nesting, `@starting-style`, view transitions, `:has()` or
  container queries.
- **Motion.** Only `transform` and `opacity` move, timed with the kit's tokens. Colour changes are instant and never
  transitioned.
- **Icons.** Inline SVG from `next/icons.js`. No word, label, toast, file or WhatsApp message contains an emoji.
- **Code.** No library and no polyfill. One new module in the house IIFE style, `next/sheets/hazri.js`, plus
  `next/sheets/hazri.css`.

### 1.2 Tokens used (all from `next/tokens.css`)

| Token | Where |
|---|---|
| `--bg` | Sheet background (kit). The sticky month head on a phone (`.hz-head`). An item card on the desk (`.dk .hz-item`), where the pane is `--surface`. |
| `--surface` | Item cards on a phone (`.hz-item`). The person's-night card (`.hz-now`). The reason field. Groups (kit). The sticky month head on the desk. |
| `--fill` | Answer pills (`.hz-a`). The month row's pressed overlay (`.hz-mrow::before`). Arrow hover (mouse only). A photo's box while it loads. |
| `--fill-hover` | Answer pill hover (mouse only). **Off** in the month strip and the legend (`.hz-c-off`). |
| `--ink` | Night and month names, item titles, row names, totals, arrows, focus ring (kit). **On duty** in the strip, legend and big mark (`.hz-c-duty`, `.hz-t-duty`). The reason field's border while focused. |
| `--text-2` | State line, why sentences, counts lines, legend words, month sub lines, the **Off** word (`.hz-t-off`), answer pill sub lines. |
| `--text-3` | "Counted for now", the month head's letters and night numbers, "None" photo boxes. |
| `--text-4` | A disabled arrow, a disabled answer, a zero total (`.hz-z`). |
| `--chevron` | **Not recorded**: the 2px dash in the strip and legend. The dashed border of a missing photo. |
| `--action`, `--on-action` | The **On duty** badge (`.hz-b-duty`). Primary footer buttons (kit). |
| `--blue` | **Leave** in the strip, legend and big mark. The Leave badge (`k-b-blue`, with `--blue-soft`). The "on leave" icon tile in the seat question (`k-t-blue`). |
| `--red` | **Absent** in the strip, legend, big mark and month totals (`.hz-ab`). The "did not come" icon tile (`k-t-red`). |
| `--amber`, `--amber-soft` | **To settle** in the strip and legend. Open-item counts (`k-tone-amber`), the To settle badge (`k-b-orange`), the offline / still-arriving note (`.hz-note`). |
| `--green` | "Closed on … by …" (`.hz-state-ok`). |
| `--border`, `--border-card`, `--hairline` | Item card and reason field borders; the person's-night card; lines between month rows. |
| `--sh-card` | The person's-night card. |
| `--fs-10` | Night numbers above the strip (600px and wider). |
| `--fs-11` | Month head letters and "Name". |
| `--fs-12` | State line, counts lines, legend, "Counted for now", month row sub lines, captions, answer sub lines. |
| `--fs-13` | Why sentences, month row names and totals, the note, the seat question's sub line, field labels. |
| `--fs-14` | Answer pills, the bus and seat line on a person's night. |
| `--fs-15` | Item titles, the reason field. |
| `--fs-16` | The night or month name in the bar. |
| `--fs-18` | The seat question. |
| `--fs-22` | The mark on a person's night. |
| `--r-12`, `--r-14`, `--r-20`, `--r-pill`, `--r-full` | Note and photos; reason field; item card and person's-night card; answer pills; arrows. |
| `--hit` | Arrows (44 x 44); the minimum height of an answer pill. |
| `--d-press`, `--e-press` | Press scale on arrows and answer pills. |
| `--d-release`, `--e-out` | The month row's pressed overlay fading out. |
| `--d-fast`, `--e-out` | The `hz-in` fade (§13) and the house `.sh-gone` fade on an answered item. |

Spacing and line heights are written in px, as the kit writes them, with the kit's own steps: 1, 2, 4, 5, 6, 8, 10,
12, 14, 15, 16, 18 and 22 px. `tokens.css` has no spacing scale (the diesel calendar spec, §1.2, says why one is not
added for a single feature).

### 1.3 Token changes
None. Every colour, size, radius, duration and layer above already exists. **On duty is `--ink`, not `--green`.** The
office reads red against green to mean absent against present, and a red/green colour-blind reader cannot tell them
apart. Black against red and blue does not depend on telling red from green (D3).

### 1.4 Icons
No new icon. Used here, all already in `next/icons.js`:
- `back`, `chevron`: the arrows, back rows and chevrons;
- `people`: the Tonight row; `calendar`: the People row, the person sheet row, the month link and "on leave";
- `bus`: bus items and "Only moving him"; `close`: "did not come";
- `doc`: Download; `chat`: Send on WhatsApp; `phone`: Call;
- `check`: the current mark and "Closed on …"; `lock`: a closed month; `clock`: still arriving;
  `cloud-off`: no signal; `warning`: a load error and an unset list.

---

## 2. Seams (stage 3 builds these first, each with a test)

### 2.1 Words (`next/words.js`)
- **W1. `W.tIn(lang, id, args)`**: the word in a named language (`'en'` or `'hi'`), with the same fallback to English
  and the same `{n}` filling as `W.t`. It throws on an unregistered id, as `W.t` does. Only the WhatsApp message uses
  it (§9.4), because that message carries both languages whatever the sender's app is set to.
  - Test: `W.tIn('hi', id)` gives the Hindi word while `W.lang()` is `'en'`.
  - Test: a word whose Hindi is `''` gives its English.

### 2.2 Tonight (`next/screens/tonight.js`)
- **T1. Slot `tonightTop`.** `App.slotGroup('tonightTop', ctx)` is drawn after the crew manager's fuel button and
  before the loading, unset and list branches, only when `!reading`. It is drawn in every state Tonight has (unset,
  none, the list), because it is about earlier nights too.
- **T2. The seat picker asks "Why?"**, through `NextHazri.askWhy(h, o)` (§10). It asks when all of these hold:
  - `ctx.can('hazri')`;
  - the seat has a holder;
  - the bus is on tonight's list (`runningIn(recFor(...))` holds the bus);
  - `args.why` is not set.

  It asks on two paths: `flOff`, and `flPick` when there is a holder. A tap on an empty seat, or on a bus not on
  tonight's list, behaves as it does today.
- **T3. Picking a name for a held seat takes the holder off first**: `emptySeat(holder)`, then `fillSeat(new)`. This
  holds for every answer and for every role with `assignDriver` (UX §3.3, §10).
- **T4. `freeList` carries tonight's mark.** Each person gets `mark: 'absent' | 'leave' | null`, from
  `NextHazri.markOf(cache, id, night)`. People with a mark are sorted after people without one, by name within each.
- **T5. Seating a man marked Absent or Leave tonight writes On duty** for him, by whoever seated him
  (`NextHazri.markSeated`). Nothing is asked.
- **T6.** `dateLine` is added to the module's exports. The hazri writes every night name through it, so Tonight and the
  hazri name a night in the same words.
- **T7.** The night boundary itself (06:00 IST, one function, UX §10) is stage 3's. On screen it means only this:
  until 06:00 Tonight's header keeps the evening's date line.

### 2.3 Inbox (`next/screens/inbox.js`)
- **I1. A new kind**, appended to `KINDS`:
  `{ key: 'hazri', cap: 'hazri', band: 3, chip: 'waiting', tone: 'warn', stores: NextHazri.STORES, whole: true, build: hazriRows }`.
  `hazriRows` makes one row while any ended night has an open item and the time is at or after 09:00 IST the morning
  after that night (Q12). The row is built with no `was`, so it cannot be put away (`row()` gives `was: null`).
- **I2. `openItem`**: when `r.kind === 'hazri'`, it calls `ctx.open('hazriNight', { date: ref.date }, el)`, with
  `ref.date` set to the oldest night that has an open item.

### 2.4 Fleet (`next/screens/fleet.js`, `personSpec`)
- **F1. Slot `personHazri`.** The sheet draws `slotGroup('personHazri', ctx, d, W.t('hzTitle'))` between the
  "Last 90 days" group and `personSignin`.
- **F2. "Days in" (`n4FlAttendance`)** is drawn only for a record that `NextHazri.onHazri(d)` says is not on the hazri,
  meaning a record linked to a garage login (UX §0 point 15). It is drawn for every reader who sees it today. For a
  driver or conductor it is not drawn for anybody.

### 2.5 App, capabilities, files
- **Capabilities.** `v2/caps.js` gets two `PERMS` rows, `hazri: ['owner', 'supervisor', 'crewmanager']` and
  `hazriClose: ['owner']`, and both go in `RETIRED` for v2, the way `busTiming` was added (UX §0 point 11).
- **Sheets.** `App.defineSheet` for `hazriNight`, `hazriPerson`, `hazriMonth`, `hazriPersonMonth`, `hazriBus` and
  `hazriRan`, each with `{ hazri: { id: 'hazri-<sheet>', where: 'sheet:<name>' } }`. `hazriMonth` adds
  `hazriClose: { id: 'hazri-close', where: 'sheet:hazriMonth' }`. `test_next_caps.js` must find them.
- **Slots.**
  - `tonightTop` (new; T1);
  - `peopleTop` at order 5, above `rvNames` at 10;
  - `personHazri` (new; F1) at order 10.
- **Files.** `next/index.html` gets a `<link>` for `sheets/hazri.css` and a `<script>` for `sheets/hazri.js`, placed
  after `dieselcal`. `next/sw.js` lists both, as it lists `dieselcal`.
- **Counting.** Every sheet here is opened with `ctx.open`, never `Kit.sheet.open`, so "who opened what"
  (`next/sheets/adoption.js`) counts `n:hazriNight` and the rest (UX §7).

### 2.6 `NextHazri` (`next/sheets/hazri.js`): what other files call
The rules behind these are UX §3.1 and §10, and they are stage 3's. This list is the surface the screens use.
- `STORES`: the stores a night and a month read. That is the marks store (stage 3 names it), plus `drivers`,
  `nightlist`, `gatechecks` and `buses`.
- `night(cache, date, now)` gives the night model: its date, whether it has ended, whether its month is closed, its
  items, each person with his mark and what it rests on, the counts per mark, the two bus counts, and whether the list
  was set.
- `month(cache, ym, now)` gives the month model: every person on the hazri that month with 31 (or 28 to 30) night
  states and his totals; the nights with open items; and closed by whom and when.
- `open(cache, now)` gives `{ total, nights: [{ date, n }] }`, oldest first. The Tonight row, the Inbox and People
  read it.
- `markOf(cache, crewId, date)` gives `'duty' | 'off' | 'leave' | 'absent' | null`, made by hand only (T4).
- `onHazri(rec)`: false for a record linked to a garage login (F2).
- `askWhy(h, o)` gives a Promise of `'absent' | 'leave' | 'move' | null` (§10).
- `ownLate(ctx, item, i)`: true when answer `i` takes a late mark this user made himself, so a reason is asked (§5.2).
- `write(ctx, o)` writes one mark and resolves at `early` (the local write). `markSeated(ctx, crewId, busId, seat)`
  is used by T5.

**What a mark must carry for the screens to draw it.** The night, the person, the mark, and the bus and seat when On
duty. Who made it, the time made (the phone's) and the time it reached the server. The reason, when one was given. For
Leave, the last night it covers. The record's shape is stage 3's.

---

## 3. Paths: never more than two sheets on screen

A row is one tap. "Page" is K1: drawn in the top sheet's place. A page does not count towards the two sheets, and its
back row returns to the sheet it covers (diesel calendar spec §2.1).

| From | 1st | 2nd | Further |
|---|---|---|---|
| Tonight, the Hazri row (§4.1) | `hazriNight` | `hazriPerson` (a row or an item's person) | "Put somebody on his seat": `seatPicker` as a page. "Hazri for December": `hazriMonth` as a page |
| Tonight, a seat | `seatPicker` | (the "Why?" draws inside it, §10) | |
| Inbox row (§4.2) | `hazriNight` at the oldest night | `hazriPerson` | as above |
| `hazriNight`, "Choose who was on it" | | `hazriBus` | picking a name draws inside `hazriBus` (`NextJob.pickInto`) |
| `hazriNight`, an unset list | | `hazriRan` | |
| People, "Hazri for the month" (§4.3) | `hazriMonth` | `hazriPersonMonth`, or `hazriNight` from "To settle" | `hazriPerson` as a page |
| Person sheet, "Duty nights in December" (§4.4) | (the person sheet) | `hazriPersonMonth` | `hazriPerson` as a page |

Rules:
- `hazriPerson` opens as a page whenever it would be a third sheet. It opens with `{ crewId, date, page: true }`, the
  way `dieselCal` passes `page`.
- On the desk every one of these opens in the detail pane (`desk.js` host), as every sheet does. Pages stack the same
  way there.
- A picker inside a sheet uses `NextJob.pickInto(h, o)`, which the gate sheet already uses, and never `Kit.picker`.
  `Kit.picker` is a sheet of its own, so over two sheets it would replace the second, and the choice would land
  nowhere.

---

## 4. Ways in

### 4.1 Tonight: the Hazri row (`tonightTop`, cap `hazri`)
One `k-group` with one row: icon `people`, grey tile (`slotRows` draws slot icons grey).
- **Title:** "Hazri" (`hzTitle`).
- **Sub line:**
  - with an open item on an earlier night: "Night of Wednesday, 24 December" (`hzNightOf`, the oldest);
  - with open items only tonight: "Tonight so far" (`hzSoFar`);
  - with none: "Nothing to settle" (`hzNothing`).
- **Right:** "3 to settle" (`hzNToSettle`) in `k-tone-amber`, or "1 to settle" (`hzOneToSettle`); nothing when there
  are none.
- **Chevron.** Opens `hazriNight` at the oldest night with an open item, else at tonight.
- **Who sees it.** The crew manager and the supervisor have Tonight; the owner reaches the hazri from the Inbox and
  People.

### 4.2 Inbox: "Hazri: 3 to settle" (kind `hazri`, owner and supervisors)
- **Title:** "Hazri: 3 to settle" (`hzInbox`) / "Hazri: 1 to settle" (`hzInboxOne`).
- **Why:**
  - one night: "Night of Wednesday, 24 December" (`hzNightOf`);
  - several: "2 nights. Oldest: Wednesday, 24 December" (`hzInboxMany`).
- **Right:** hours since the oldest of those nights ended, with the existing `actHours` ("27 h").
- **Chip and band.** Chip "waiting"; band 3, beside empty seats and verifying jobs.
- **Put away.** Not offered: no `was`.
- **When.** Present from 09:00 IST the morning after the night ended (Q12), and gone once nothing is open. No push.

### 4.3 People: "Hazri for the month" (`peopleTop`, order 5, cap `hazri`)
- **Row.** Icon `calendar`, title "Hazri for the month" (`hzMonthTitle`), sub "December 2026" (the current month's
  long name), chevron. Opens `hazriMonth` at the current month.
- **Right:** this month's open items, "3 to settle" in `k-tone-amber`, or nothing.
- **Who sees it.**
  - The owner and the supervisors on Fleet, People, and on the desk's People place.
  - The crew manager on his People tab.
  - The office has `crewPerf` but not `hazri`, so it sees no row.

### 4.4 Person sheet: "Duty nights in December" (`personHazri`, cap `hazri`)
- **Group.** Head "Hazri" (`hzTitle`), with one row: icon `calendar`, title "Duty nights in December"
  (`hzDutyNights`), right "18", chevron. It opens `hazriPersonMonth` with `{ crewId, month }` for the current month.
- **The figure** counts this month's stored On duty nights plus tonight's proposal when it is On duty. It is the figure
  the month shows for him.
- **When there is no row.** The title function gives `null` for a record that is not on the hazri, so neither the row
  nor the group is drawn (F2). The group is not drawn for anybody without `hazri` (slots are deny by default).

### 4.5 The seat picker's "Why?" (§10).

---

## 5. `hazriNight`: who worked that night

### 5.1 Layout (phone, 360 x 740; the sheet body is 316px wide inside 22px padding)
Title "Hazri" (`hzTitle`). No sub. Large detent. Body, top to bottom:

1. **Night bar** (`.hz-bar`).
   - "Night before" arrow: `button.hz-arrow`, icon `back` 18, `aria-label` "Night before" (`hzNightBefore`).
   - `h3.hz-bn` "Night of Friday, 26 December" (`hzNightOf` + `dateLine`).
   - "Night after" arrow: icon `chevron` 18, `aria-label` "Night after" (`hzNightAfter`).
   - The arrows step one night. "Night after" is `aria-disabled` on tonight's night, with
     `data-why` "This is tonight." (`hzIsTonight`). "Night before" is `aria-disabled` on the first night the hazri
     recorded, with "Nights before 1 Jan were not recorded." (`hzFirstNight`).
2. **State line** (`p.hz-state`), one of:
   - running: "Ends at 06:00 on 27 Dec" (`hzEnds`);
   - ended: "Ended at 06:00 on 27 Dec. A change now needs a reason." (`hzEnded`);
   - in a closed month, with a 14px `lock` icon:
     - for the owner: "December is closed. A change needs a reason." (`hzClosedOwner`);
     - for anybody else: "December is closed. Only the owner can change it." (`hzClosedOther`).
3. **Note** (`.hz-note`), only when needed. With no signal it carries icon `cloud-off` and `hzOffline`. While the first
   copy is still arriving it carries icon `clock` and the house's `arriving(ctx, again)` sentence. When both apply,
   only no signal is shown.
4. **To settle.**
   - Head `k-section` "To settle · 3" (`hzToSettleN`).
   - One `.hz-item` card per item (§5.2): the unset-list question first, then person items by name, then bus items by
     registration.
   - With no items, the head and the cards are not drawn.
5. **Counts** (`p.hz-counts`): "112 on duty · 6 leave · 5 absent · 41 off" (`hzCounts`).
6. **Bus counts** (a second `p.hz-counts`), drawn only when one of the two is above 0:
   - "3 buses on the list had no gate check" (`hzNoGate` / `hzNoGateOne`);
   - "1 ran with an empty seat" (`hzEmptySeat` / `hzEmptySeatOne`);
   - joined with " · ".
7. `div.sh-gap`, then `Kit.search({ id: 'hz-nq', placeholder: 'Search a name' })` (`hzSearch`).
8. **Chips** (`Kit.chips`, id `hzMk`): All 164 · On duty 112 · Leave 6 · Absent 5 · Off 41 (`hzAll`, `hzDuty`,
   `hzLeave`, `hzAbsent`, `hzOff`). A chip with 0 is still drawn.
9. **Groups**, in this order: On duty, Leave, Absent, Off. Each is a `Kit.group` with head "On duty · 112"
   (`hzGroupN`) and one row per person (§5.3). A group with nobody is not drawn.
10. **Foot.** A group with one row: icon `calendar`, "Hazri for December 2026" (`hzMonthOf`), chevron. It opens
    `hazriMonth` at that night's month, as a page.

**Tonight's list is not set** (the night is still running and the list is unset): above the counts, a group with one
row. Icon `warning` amber; title "Tonight's list is not set" (`flTUnsetTitle`, reused); sub "Everyone counts as Off
until it is set." (`hzUnsetSub`); chevron. It opens the existing `nightList`, and is drawn only with `assignDriver`. If
the list says no buses run, the row is the information row "No buses run tonight" (`flTNoneTitle`, reused), with no
act.

### 5.2 An item card
```html
<article class="hz-item" data-item="{item id}">
  <div class="hz-item-h">{Kit.avatar 34 | <span class="k-tile-ic k-t-grey">{Icon bus 17}</span>}<h4 class="hz-item-t">{name | registration}</h4></div>
  <p class="hz-item-w">{why}</p>
  <p class="hz-item-now">{Counted for now: …}</p>
  <div class="hz-ans">
    <button type="button" class="hz-a" data-act="hzAns" data-args="{item id}:0">{answer}<small>{sub}</small></button>
    <button type="button" class="hz-a" data-act="hzAns" data-args="{item id}:1">{answer}<small>{sub}</small></button>
  </div>
</article>
```
- **Size.** Measured at 292px tall on a phone, and 222px from 600px, where the answers go two across (§15).
- **The two answers look the same.** The proposed one is first, and "Counted for now" says which one counts. Neither
  is black, so the eye reads both before the thumb picks one (D5).
- **`<small>`** is left out when an answer has no sub line.
- **The why sentence** wraps. Nothing in a card is cut with an ellipsis.

**The items and their words** (the examples are the real shape; names, times and registrations come from the night):

| Item | Head | Why (`.hz-item-w`) | Answers, proposed first |
|---|---|---|---|
| The list was never set (ended night; only when a bus had crew on the board or was let go at the gate) | bus icon, "Which buses ran?" (`hzRanTitle`) | "Nobody set the list for this night. 38 buses had crew on the board." (`hzWUnset`) | "Yes, all 38 ran" (`hzAAllRan`) · "Choose which ran" (`hzAChooseRan`): opens `hazriRan` |
| Marked Absent or Leave, but seated on a bus on the list | person | "Marked Absent by Mohan at 20:12. On the board at 21:05, gate check: RJ14 PA 1023, Driver 1." (`hzWSeated`, `hzAtGate`) | "Absent" · "On duty on RJ14 PA 1023" `<small>` "Driver 1" (`hzAOnBus`) |
| The same, on a night still running with no gate check for his bus | person | "Marked Absent by Mohan at 20:12. On the board now: RJ14 PA 1023, Driver 1." (`hzWSeatedNow`). The board is read now, so no time is said: the clock of the drawing would make the card say another minute each minute (D20; C6) | as above |
| On two buses that both went through the gate | person | "On two buses that went through the gate: RJ14 PA 1023 at 21:05, and RJ14 PB 1037 at 22:40." (`hzWTwo`) | "On duty on RJ14 PB 1037" `<small>` "Driver 2 · gate check 22:40" (`hzAGateAt`) · "On duty on RJ14 PA 1023" `<small>` "Driver 1 · gate check 21:05" |
| In a bus's overflow | person | "Extra driver on RJ14 PA 1023. A bus has seats for 2 drivers and 1 conductor." (`hzWOver`) | "Off" · "On duty on RJ14 PA 1023" `<small>` "Extra driver" (`hzExtraDriver` / `hzExtraConductor`) |
| On the list, nobody seated at the night's end, no gate check | bus | "On the night's list. Nobody was on its seats at 06:00, and it had no gate check." (`hzWEmpty`) | "It did not run" (`hzADidNotRun`) · "Choose who was on it" (`hzAChooseWho`): opens `hazriBus` |
| The same, on a night that has not ended | bus | "On the night's list. Nobody is on its seats now, and it has had no gate check." (`hzWEmptyNow`) | "It will not run" (`hzAWillNotRun`) · "Choose who was on it"; counted line `hzCountedWillNot` |
| Held at the gate, nothing let it go | bus | "Held at the gate check at 21:05. Nobody let it go." (`hzWHeld`) | "It went later" (`hzAWentLater`) `<small>` "Ramesh Kumar, Ajay Saini: On duty" (`hzAThey`) · "It did not go" (`hzADidNotGo`) `<small>` "Ramesh Kumar, Ajay Saini: Off" (`hzATheyOff`) |
| Let go at the gate, not on the list | bus | "Let go at the gate at 22:10. It is not on the night's list." (`hzWOffList`) | "It ran" (`hzARan`) `<small>` "Sunil Meena, Om Prakash Jat: On duty" · "It did not run" (`hzADidNotRun`) |
| Two people marked him differently | person | "Two different marks for this night." (`hzWTwoMarks`) | "Leave" `<small>` "Mohan · made 20:12 · reached 20:14" (`hzMadeReached`) · "Absent" `<small>` "Bhuwan · made 19:40 · reached 21:30" |
| A mark reached the server after the night ended and differs | person | "This mark reached the server after the night ended." (`hzWLate`) | "Off" `<small>` "Stored at 06:00" (`hzAStored`) · "Absent" `<small>` "Mohan · made 05:40 · reached 08:12" |

Rules for the words:
- **Times** are the server's, on the 24-hour clock with a leading zero ("06:00", "21:05").
- **"made" and "reached".** When the two fall in the same minute, the sub reads "Mohan · 20:12" (`hzMade`). When
  the time made was replaced by the server's, because the phone's was ahead, the sub shows the server's time only. A
  time made more than ten minutes before it reached the server shows both times, and the gap is the warning (UX §6).
- **Names in an answer** are the people seated on that bus when it was read, joined with ", ". After three names the
  rest are "and 2 more" (`hzAndMore`).
- **"Counted for now: Absent"** (`hzCounted`) names the proposed answer's mark. For a bus item it names what the
  proposal does: "Counted for now: did not run" (`hzCountedNotRun`) or "Counted for now: ran" (`hzCountedRan`).

**Answering.** One tap writes, with no confirm step. All of this happens on the tap:
1. Both answers of the card become `aria-disabled`.
2. The mark (or marks) is written with `NextHazri.write`.
3. At `early` (the local write), the card gets `.sh-gone`. That is the house fade from `sheets.css`: opacity to 0 over
   `--d-fast` `--e-out`.
4. After 150ms the card is removed from the page. In place (no full redraw), the head count, the counts line, the
   chips' counts and the person's row in his group are updated.
5. A toast: "Ramesh Kumar: On duty" (`hzSettled`). With no signal the toast is `shSavedPhone` instead, and the
   person's row shows "Not sent yet" (`shNotSent`, amber) on its right until it is sent.
6. If the write fails, the answers are enabled again, the card stays, and the toast is `shNotSaved`.

Focus then moves to the next card's first answer. With none left, the "To settle" head is removed and focus goes to the
search field.

**His own late mark** (decided 28 Dec; contract §5 #15a). For a supervisor or the crew manager, a late item whose
entry's `by` is his own login id, or that has none (`NextHazri.ownLate`), carries one more line under "Counted for
now": "Your own late mark: give a reason to take it." (`hzOwnLate`). Its second answer writes nothing on the tap. On the
night it opens his person's night (`hazriPerson`, `args.take` the item's id); there, or when tapped there, the late
mark, bus and seat are chosen, the reason box of §6.1 point 6 is drawn with the cursor in it, and "Save the change"
writes the take with the reason (`item`, `answer: 1`). Closing the sheet without saving, or tapping the stored mark's
answer, writes no take. The stored mark's answer, another's late mark and the owner are as every answer. A refusal from
the server is listed as every refused hazri entry is.

### 5.3 A person's row
`Kit.row({ act: 'hzPerson', args: crewId, avatar: { id, name, src: faceOf(d) }, title: name, sub: { html }, chevron: true })`.
The sub is `<span class="hz-l sh-wrap">…</span>`, so it wraps instead of being cut (the house's 360px rule). Rows are
sorted by name inside each group.

| Mark and what it rests on | Sub line |
|---|---|
| On duty, the board read at the gate check | "RJ14 PA 1023 · Driver 1 · board at the gate check, 21:05" (`hzSubGate`) |
| On duty, the board read at the night's end | "RJ14 PA 1023 · Conductor · board at 06:00" (`hzSubEnd`) |
| On duty, the night still running, no gate check yet | "RJ14 PA 1023 · Driver 2 · board now" (`hzSubNow`) |
| On duty, marked by hand | "RJ14 PA 1023 · Driver 1 · marked by Mohan, 20:12" (`hzSubMarkedBus`) |
| Leave | "Marked by Mohan, 18:30 · until 29 Dec" (`hzSubUntil`); with no later night, "Marked by Mohan, 18:30" (`hzSubBy`) |
| Absent | "Marked by Mohan, 20:12" (`hzSubBy`) |
| Off | no sub line |

- **A person who is an item** is under his counted-for-now mark, with `Kit.badge('To settle', 'orange')`
  (`hzToSettle`) before the chevron.
- **A mark not yet sent** shows `shNotSent` in `k-tone-amber` as the row's right.

**Search** matches the name, ignoring case and spaces, as the kit's picker does. As each key is typed it redraws only the
groups (`#hz-n-groups`), never the items or the search box. With no match there is one muted row,
"Nothing matches {q}" (`shNothing`).

**Too much data.** Each group draws its first 200 rows, then `Kit.button({ kind: 'secondary', label: 'Show 64 more' })`
(`shMore`), which adds 200. At today's 164 people no group reaches 200. The rule is there for a crew bank that grows.

### 5.4 Wider than 600px, and the desk
- **From 600px** (a tablet, or the desk's phone layout in a 600px sheet), the answers go two across
  (`grid-template-columns: repeat(2, minmax(0, 1fr))`). Everything else is the same.
- **On the desk** (owner and supervisor, from 1280px) the sheet draws in the detail pane: 746px wide at 1366, and 660
  at 1280.
  - The pane is `--surface`, so item cards there are `--bg` (`.dk .hz-item`), or they would vanish into it.
  - Hover, with a mouse only, darkens answers to `--fill-hover` and arrows to `--fill`.

### 5.5 States

| State | What shows |
|---|---|
| Loading (stores not read yet) | Bar and state line. Then `Kit.skeleton(4)`. No search, chips or groups, so nothing that can be pressed moves when the rest arrives. |
| First copy still arriving | The note (clock). Everything is drawn, but answers and the four marks are `aria-disabled`, with `data-why` "Wait until everything has arrived." (`hzWaitArrive`). A tap shakes the control and toasts the reason. |
| No signal | The note (`cloud-off`, `hzOffline`). Everything works; each write toasts `shSavedPhone`, and rows show `shNotSent`. |
| Load error | `Kit.error({ title: 'Could not load this night', act: 'hzRetry' })` (`shCouldNot` with `hzThisNight`). A tap reloads the stores. |
| A night not on this phone (older months, if stage 3 asks the server for them) | `Kit.empty({ icon: 'cloud-off', title: 'Needs a connection', sub: 'Night of Friday, 26 December is not on this phone.' })` (`shOffline`, `hzNotOnPhone` with `hzNightOf`). Never an empty night as if nobody worked. |
| A night before the hazri began | `Kit.empty({ icon: 'calendar', title: 'Not recorded', sub: 'The hazri began on the night of 1 January.' })` (`shNotRecorded`, `hzBegan`). |
| Nobody on the hazri | `Kit.empty({ icon: 'people', title: 'Nobody is on the hazri', sub: 'Add drivers and conductors in the crew bank.' })` (`hzNobodyT`, `hzNobodyS`). |
| One item, one person | Singular words: "To settle · 1", "On duty · 1", "1 bus on the list had no gate check". |
| No permission (opened by a link or the desk without `hazri`) | `Kit.empty({ icon: 'lock', title: 'You cannot open this', sub: 'Ask the owner if you need it.' })` (`shNoOpen`, `shAsk`). Nothing else. |
| Too much data | §5.3: 200 rows a group, then "Show {n} more". |
| A closed month, not the owner | The state line (lock). No item can be open in a closed month (Close needs none). A late mark is shown only to the owner (§8.5). |

### 5.6 Keyboard and focus
- **Tab order** follows the page: arrows, answers card by card, the search, chips, rows, then the month link.
- **Esc** closes the sheet (kit). Enter or Space presses the focused control.
- **The focus ring** is the kit's: 2px `--ink` at a 2px offset, and -2px inside a group.
- **After a night change** the body is drawn again, and focus goes back to the arrow that was pressed (found by its
  `data-act` and `data-args`).
- **After an answer**, focus moves as §5.2 says.
- **No arrow-key stepping.** Arrow keys do not step nights. They would fight the search box and the page's own
  scrolling.

---

## 6. `hazriPerson`: why this is his mark

### 6.1 Layout (phone)
Title: his name. Sub: "Night of Friday, 26 December" (`hzNightOf`). Large detent, or a page (§3). Body, top to bottom:

1. **The mark card** (`.hz-now`):
   - `div.hz-now-m` in the mark's tone (`.hz-t-duty`, `-off`, `-leave`, `-absent`, or `.hz-t-settle` with
     "To settle" while he is an item): "Absent".
   - `div.hz-now-s`:
     - On duty: "RJ14 PA 1023 · Driver 1";
     - Absent or Leave while seated: "Was on RJ14 PA 1023 · Driver 1" (`hzWasOn`);
     - Leave with later nights: "Until 29 Dec" (`hzUntilShort`);
     - Off: not drawn.
   - `div.hz-now-r`, what it rests on:
     - "Rests on the board at the gate check, 21:05" (`hzRestsGate`);
     - "Rests on the board at 06:00" (`hzRestsEnd`);
     - "Rests on the board now. It is read again at the gate check or at 06:00." (`hzRestsNow`);
     - "Rests on Mohan's mark, 20:12" (`hzRestsMark`);
     - "Not on a bus on the list" (`hzRestsNothing`).
2. **His item**, if he is one: the same `.hz-item` card as on the night (§5.2), and it answers the same way. After it
   is answered the card fades out and the mark card above redraws.
3. **Photos** (`div.hz-pics`), two columns, drawn when his bus had a gate check or the crew bank has his photo. Each is
   `figure.hz-pic` with an `img` 148px tall and `object-fit: cover`, read through `Kit.pic` as the kit reads every
   record photo.
   - Left: the gate check's photo, captioned "Gate check, 21:05" (`hzPicGate`).
   - Right: his crew-bank photo, captioned "Crew bank" (`hzPicBank`).
   - A missing one is `div.hz-pic-none`: "No gate check photo" (`hzPicNoGate`), or "No photo in the crew bank"
     (`hzPicNoBank`).
   - Nothing is compared or matched. The two are put side by side for a person to look at (UX §5 rows 8 and 13).
4. **The four marks.** `p.hz-lbl` "Mark for this night" (`hzMarkHead`), then one `k-group` of four rows:

   | Row | Title | Sub |
   |---|---|---|
   | `hzMark:duty` | On duty | On a bus on the night's list (`hzDutySub`) |
   | `hzMark:off` | Off | Not on a bus this night (`hzOffSub`) |
   | `hzMark:leave` | Leave | Asked for the night off (`hzLeaveSub`) |
   | `hzMark:absent` | Absent | Was on the board and did not come (`hzAbsentSub`) |

   The current mark's row has right `{ html: '<span class="hz-cur">' + Icon('check', 18) + '<span class="k-vh">Now</span></span>' }`
   (`hzNow`). Titles are drawn in their tone class: On duty `--ink`, Off `--text-2`, Leave `--blue`, Absent `--red`.
5. **Leave until** (`div.hz-until.hz-in`), drawn under the group while Leave is the mark and the night has not ended:
   - `p.hz-lbl` "Leave until" (`hzUntil`);
   - `Kit.chips` with id `hzUntil`:
     - "Tonight only" (`hzTonightOnly`), or "This night only" (`hzThisNightOnly`) on a night that is not tonight;
     - one chip per night for the next 6 nights ("27 Dec", "28 Dec" … through `Kit.day`);
     - "Other date" (`hzOtherDate`). That chip draws a `Kit.field({ type: 'date', label: 'Other date' })` below, with
       `min` the next night and `max` 60 nights ahead.
   - The current choice is the `on` chip.
6. **The reason** (`div.hz-in`), once the night has ended and a different mark is chosen:
   - `label.hz-lbl` "Why are you changing it?" (`hzWhyQ`);
   - `textarea.hz-reason`, 2 rows, `maxlength` 200, with placeholder "For example: came at 23:00 on the next bus"
     (`hzWhyPh`).
7. **Put somebody on his seat**: one row, title "Put somebody on his seat" (`hzPutSeat`) in `.fl-tinttext`, chevron.
   Drawn only for tonight, while he is marked Absent or Leave and still holds a seat on a bus on tonight's list. It
   opens `seatPicker` as a page, with `{ busId, seat, why }` so the question is not asked again (T2).
8. **Call** (UX §3.8):
   - When his number's last ten digits are on his record alone:
     - on a phone, a row with icon `phone` and "Call Ramesh Kumar" (`hzCall`), which sets
       `root.location.href = 'tel:+91' + last10`, as `suppliers.js` dials;
     - on the desk (`dials(ctx)` false), an information row "Ramesh Kumar's number: 90000 00001" (`hzNumber`).
   - When another active record has the same ten digits, a muted row: "This number is also on Suresh Yadav's record.
     Fix it in the crew bank." (`hzShared`).
   - With no number, a muted row: "No number in the crew bank." (`hzNoNumber`).
9. **History.** Group head "Marks for this night" (`hzHistory`). One row per mark made for the night, newest first:
   - title: the mark word in its tone;
   - sub: "Mohan · made 20:12 · reached 20:14" (`hzMadeReached`) and, when given, a second line
     `<span class="hz-hist-why">Why: came at 23:00 on the next bus</span>` (`hzHistWhy`);
   - last, the stored mark: "Stored at 06:00" (`hzAStored`);
   - with no hand marks: one muted row, "No marks made by hand." (`hzHistNone`).

   These rows have no act. The reasons typed by managers appear here and nowhere else (UX §4).

**Footer** (`spec.actions`): only once the night has ended. `Kit.button({ label: 'Save the change', act: 'hzSave' })`
(`hzSaveChange`). It is disabled with a hint until:
- a different mark is chosen: "Pick another mark first." (`hzPickFirst`);
- and the reason has at least one letter: "Write why first." (`hzWriteWhy`).

### 6.2 What a tap on a mark does

| When | Off, Absent | Leave | On duty |
|---|---|---|---|
| Tonight, or a night still to come | Writes at once. Toast "Ramesh Kumar: Absent" (`hzSettled`). The check moves; the sheet stays. | Writes Leave for this night at once, and draws "Leave until" with "Tonight only" on. A tap on a later chip writes Leave for each night up to it. Toast "Ramesh Kumar: Leave until 29 Dec" (`hzLeaveSaved`). Choosing a shorter end removes the hand Leave marks after it (they stay in each night's history). | `pickInto` "Which bus?" (`hzWhichBus`) with the buses on that night's list (search `flTListSearch`). Then, for a driver, `pickInto` "Which seat on RJ14 PA 1023?" (`hzWhichSeat`) with Driver 1 and Driver 2. A conductor's seat is Conductor, with no step. Then it writes, and the toast is "Ramesh Kumar: On duty". |
| The night has ended, the month is open (or closed, for the owner) | Chooses the mark (the check moves, nothing is written) and draws the reason. | Chooses; no "until" (an ended night is one night). Leave for coming nights is made from tonight. | Chooses the bus and seat as above, from that night's list and the buses let go at its gate. Then the reason. |
| A closed month, not the owner | The four rows are not drawn. In their place, one muted row with icon `lock`: "December is closed. Only the owner can change it." (`hzClosedOther`). | | |

**Save the change** (ended nights): it writes the mark with the reason and draws the sheet again with the new mark and
history. The button reads "Saving" (`shSaving`) while it is disabled. The toast is "Ramesh Kumar: On duty"; with no
signal, `shSavedPhone`. Answering an item asks no reason (UX §3.6), but for taking one's own late mark
(§5.2).

**Typing makes the sheet dirty**, so closing it with a reason typed and not saved asks first, in the kit's own words.
A search box never does (`typed(ev)`).

**A person not on the hazri that night** (he joined later, or had left): the mark card reads "Ramesh Kumar was not on
the hazri this night." (`hzNotOnNight`). No marks, no reason, no history.

### 6.3 A late mark in a closed month (owner only)
When a mark for this person and night arrived after the month was closed and differs from the stored one, a card is
drawn after the mark card:
- head: "Arrived after December was closed" (`hzLateT`);
- why: the mark and "Mohan · made … · reached …";
- answers, in `.hz-ans`:
  - "Leave it as stored" (`hzLeaveIt`) dismisses it. It writes that the owner left it, and so it is gone from the month
    (§8.5).
  - "Take it: Absent" (`hzTakeIt`) chooses that mark and draws the reason. Footer Save writes it.

Any other reader does not see the card.

### 6.4 States
Loading, arriving, no signal, load error, not on this phone, and no permission are as in §5.5, in the same words. A
person no longer in the crew bank's copy is shown as `Kit.empty({ icon: 'person', title: 'Could not load this' })`
(`n4FlLoadError`, reused).

---

## 7. `hazriBus` and `hazriRan`

### 7.1 `hazriBus`: "Who was on RJ14 PA 1023?"
Title `hzBusTitle`; sub "Night of Friday, 26 December". Body: one `k-group` of rows, one per seat the bus has:
Driver 1, Driver 2 and Conductor (`flTSeatD1`, `flTSeatD2`, `flTSeatCon`, reused).
- **Each row's right** is the chosen name, or "Nobody" (`hzNobody`) in `k-muted`.
- **A tap** opens `pickInto` with the free people of that role, placeholder `flTSeatSearch`, back row "Back to
  RJ14 PA 1023". Picking returns to the rows with the name set.
- **Footer.** "Save: 2 on duty" (`hzBusSave`; one person: `hzBusSaveOne`). It is disabled until somebody is chosen,
  with the hint "Choose at least one person." (`hzChooseOne`).
- **Saving** writes an On duty mark for each chosen person, with this bus and seat, and settles the item. The sheet
  closes back to the night, where the item's card fades (§5.2). Toast "RJ14 PA 1023: 2 on duty" (`hzBusSaved`).

### 7.2 `hazriRan`: "Which buses ran?" (an ended night whose list was never set)
- **Body.** Title `hzRanTitle`, sub the night. Then `Kit.search` (`flTListSearch`), then the same tick rows as
  `nightList`, built with `listSpec`'s row markup. Every bus that had crew on the board at 06:00 is ticked to begin with.
- **Footer.** "Save: 38 buses ran" (`hzRanSave`; `hzRanSaveOne`; with none ticked, "Save: no bus ran" `hzRanSaveNone`).
- **Saving** writes the answer and settles the item. Where the answer is stored is stage 3's; the night list for that
  date is the obvious place, since Tonight already reads it.
- **Tonight's own unset list** uses the existing `nightList`, unchanged (§5.1).

---

## 8. `hazriMonth`: how many nights did each person do

### 8.1 Layout (phone)
Title "Hazri for the month" (`hzMonthTitle`). Large detent. The body is wrapped in `<div style="--n:31">` (the month's
night count, 28 to 31). Top to bottom:

1. **Month bar** (`.hz-bar`):
   - arrows "Month before" and "Month after" (`hzMonthBefore`, `hzMonthAfter`);
   - `h3.hz-bn` "December 2026";
   - "Month after" is disabled on the current month, with "This is the current month." (`hzThisMonth`);
   - "Month before" is disabled on the hazri's first month (`hzFirstNight`).
2. **State line**, one of:
   - "Not closed. It may still change." (`hzOpen`);
   - closed: `p.hz-state.hz-state-ok` with a 14px `check` icon and "Closed on 1 Jan 2027 by Bhuwan" (`hzClosedBy`).
3. **Note** (`.hz-note`), as in §5.1.
4. **Arrived after closing** (owner only, closed month, when any): group "Arrived after closing · 2" (`hzLateN`). One
   row per late mark:
   - title: the name;
   - sub: "Night of 14 Dec · Absent · Mohan" (`hzLateSub`);
   - chevron; it opens `hazriPerson` at that night, as a page.
5. **To settle** (when any): group head "To settle" (`hzToSettle`). One row per night with an open item:
   - title: "Sunday, 14 December" (`dateLine`);
   - right: the count in `k-tone-amber`;
   - chevron; it opens `hazriNight` at that date.
6. **Legend** (`div.hz-legend`): one `span` per mark. Each holds an `i.hz-key.hz-c-<mark>`, the letter in `<b>` and the
   word:
   - "D On duty", "O Off", "L Leave", "A Absent", then the To settle key with no letter;
   - in Hindi the letters are ड, ख, छ, ग;
   - "– Not recorded" (`hz-c-nr`, the 2px dash) is added only when the month has a night not recorded for anybody.
7. **Totals** (`p.hz-counts`): "3,560 duty nights · 254 leave · 228 absent · 966 off" (`hzTotals`), with thousands
   grouped the house way.
8. **Download** (§8.4): a `k-group` with one row:
   - icon `doc`, title "Download for Excel" (`hzDownload`);
   - sub "December 2026 · 164 people" (`hzDownloadSub`);
   - no chevron.

   It sits here, not in the footer. Here it is reachable without scrolling past 164 rows, and two pills side by side
   do not fit 316px in Hindi (D9).
9. `Kit.search` with id `hz-mq` (`hzSearch`). Then `Kit.chips` with id `hzWho`: All 164 · Drivers 107 ·
   Conductors 57 (`hzAll`, `hzDrivers`, `hzConductors`).
10. **The head** (`div.hz-head`, `aria-hidden="true"`), sticky at the top of the body while the rows scroll under it:
    - `div.hz-head-r`: "Name" (`hzName`) and four columns with the letters, 28px each below 600px and 32px from it
      (at 360px, "XX00 HZ 0001 · Conductor" needs 152px, and 32px columns left the name 146: the-flow-7);
    - `div.hz-scale`: one `span` per night, 1 to 31. It is `display: none` below 600px, because there the numbers
      fell under the letter columns and read as part of them (§15.3).
11. **Rows**, in `div.k-group.hz-mlist`, by name:
    ```html
    <button type="button" class="hz-mrow" data-act="hzPm" data-args="{crewId}"
            aria-label="Ramesh Kumar, Driver: 20 on duty, 5 off, 3 leave, 0 absent">
      <span class="hz-mtop">
        <span class="hz-mname"><b>Ramesh Kumar</b><span>RJ14 PA 1000 · Driver</span></span>
        <span class="hz-tot"><b>20</b><b>5</b><b>3</b><b class="hz-z">0</b></span>
      </span>
      <span class="hz-strip" aria-hidden="true" style="{stripStyle(marks)}"></span>
    </button>
    ```
    - **The name sub line** is his bus now when he holds a seat, then the role, as a night's rows put them; else the
      role alone. Where the two do not fit (a wide registration on a phone), the ellipsis takes the role and the
      registration stays whole, for it is what tells one conductor's bus from another's. It stays one text: the role
      and the bus in two spans of a flex line took B1 from 121.6 to 155.5 ms on the phone (one run each, 27 Dec).
    - **Totals.** A zero is `b.hz-z` (`--text-4`, weight 400). Absent above 0 is `b.hz-ab` (`--red`). The aria-label is
      `hzRowAria`.
    - **The strip** is one element per row, painted by two gradient layers (§8.2). Its height is 10px on a phone and
      16px from 600px.
    - **Row height**, measured: 74px on a phone (Hindi 83), and 80px from 600px (Hindi 89).
    - **`content-visibility: auto`**, with those heights as `contain-intrinsic-size`, so rows off screen cost nothing
      until they are scrolled to.
    - **Pressed:** the `::before` overlay goes to `--fill` at once, then fades over `--d-release`.
    - **A tap** opens `hazriPersonMonth`.

**Footer** (`spec.actions`), for the owner only (`hazriClose`): one primary button, which reads differently by state:

| State | Label | Tap |
|---|---|---|
| Every night of the month has ended, nothing open | "Close December 2026" (`hzClose`) | The dialog (§8.3) |
| Items open | "Settle 3 items first" (`hzSettleFirst`; one: `hzSettleFirstOne`) | Opens `hazriNight` at the oldest night with an open item |
| The month has not ended | "Close December 2026", `aria-disabled`, `data-why` "The month ends at 06:00 on 1 Jan." (`hzMonthNotEnded`) | Shake and toast |
| No signal | "Close December 2026", `aria-disabled`, `data-why` `shOffline` | Shake and toast |
| Closed | No footer | |

Readers without `hazriClose` have no footer.

### 8.2 The strip
The strip is one `span` whose `style` carries two `linear-gradient` layers. On top, a 2px "not recorded" dash layer;
under it, a full-height marks layer. Each night is a stop from `i/N` to `(i+1)/N` of the width, with a 1px gap before
the next. This is the prototype's builder, and it is the one stage 3 uses:

```js
var COL = { duty: 'var(--ink)', off: 'var(--fill-hover)', leave: 'var(--blue)', absent: 'var(--red)', settle: 'var(--amber)' };
function stripStyle(marks) {            // marks: one per night, 'duty' | 'off' | 'leave' | 'absent' | 'settle' | 'nr' | 'future'
  var N = marks.length, dash = [], fill = [];
  for (var i = 0; i < N; i++) {
    var a = +(i * 100 / N).toFixed(3) + '%', b = +((i + 1) * 100 / N).toFixed(3) + '%', e = 'calc(' + b + ' - 1px)';
    fill.push((COL[marks[i]] || 'transparent') + ' ' + a + ' ' + e, 'transparent ' + e + ' ' + b);
    dash.push((marks[i] === 'nr' ? 'var(--chevron)' : 'transparent') + ' ' + a + ' ' + e, 'transparent ' + e + ' ' + b);
  }
  return 'background-image:linear-gradient(to right,' + dash.join(',') + '),linear-gradient(to right,' + fill.join(',') + ')';
}
```

Night states:
- **A night still to come**, and tonight's night until it ends, is `'future'`: transparent.
- **A night before he joined or after he left**, or before the hazri began, is `'nr'`.
- **A night with an open item** for him is `'settle'`.
- **In the totals**, an open item counts under its counted-for-now mark, as the CSV does.

Why one element and not 31: the first prototype drew 31 cells per row, and at 6x the month took 282-314ms to frame on a
phone and 659-788ms on the desk. The gradient strip takes 112-125ms (§15). The colours carry no letters in the strip.
The exact reading is the totals beside it, a person's month, and the download.

### 8.3 Close the month (owner)
`Kit.dialog` with:
- title "Close December 2026?" (`hzCloseQ`);
- body "164 people, 31 nights. After this, only you can change a mark in December, and each change needs a reason."
  (`hzCloseBody`). The nights are those the hazri recorded, which in its first month are fewer than the calendar's.
  At one, "1 person" and "1 night";
- ok "Close the month" (`hzCloseOk`), and cancel "Not now" (`hzNotNow`);
- not `danger`; focus starts where the kit's dialog starts it.

On ok, the button reads "Closing" (`hzClosing`) while it is disabled, and the close is written. It needs the server's
answer, not the local write: the server refuses a close with an item open. When it lands, the state line turns green,
the footer goes, and the toast is "December 2026 is closed" (`hzClosed`). If it is refused or fails, the button comes
back and the toast is `shNotSaved`.

### 8.4 Download for Excel
- **Building and saving.** One tap builds the file in the page and saves it through a Blob link, exactly as v1's
  `exportCrewCsv` does (`app.js:11889-11915`): a BOM, every cell quoted, CRLF line ends.
- **File name:** `hazri-2026-12.csv`. Toast: "Downloaded hazri-2026-12.csv" (`hzDownloaded`).
- **Disabled** (shake and toast) with no signal, or while the first copy is arriving: "Needs a connection" / "Wait until
  everything has arrived." A file made from a stale copy could pay somebody wrongly.
- **Content.** English, whatever the app's language (UX §3.7). Every person on the hazri that month, by name, ignoring
  the chips and the search:
  ```
  "Hazri","December 2026"
  "Closed on 1 Jan 2027 by Bhuwan"                      (or: "Not closed. It may still change.")
  "Downloaded on 2 Jan 2027 at 10:14 by Bhuwan"
  ""
  "Name","Role","1","2",…,"31","On duty","Off","Leave","Absent"
  "Ramesh Kumar","Driver","D","D","O","L",…,"A","20","5","3","1"
  …
  ""
  "D = On duty, O = Off, L = Leave, A = Absent, ? = still to settle, - = not recorded, blank = not ended"
  ```
- **A night's cell:**
  - `D`, `O`, `L` or `A`;
  - the letter of the counted-for-now mark plus `?` for an open item (`D?`);
  - `-` for not recorded;
  - empty for a night that has not ended.
- **A name cell** that begins with `=`, `+`, `-` or `@` gets a leading `'`, so Excel never reads a name as a formula.
- **Never in the file:** phone numbers, Aadhaar, salary, bus numbers, reasons, or who marked what (UX §3.7).

### 8.5 States

| State | What shows |
|---|---|
| Loading | Bar and state line, then `Kit.skeleton(6)`. |
| Arriving, no signal, load error, no permission | As §5.5. Close and Download are disabled with their reasons. |
| A month not on this phone | `Kit.empty({ icon: 'cloud-off', title: 'Needs a connection', sub: 'December 2026 is not on this phone.' })` (`hzNotOnPhone`). Never 164 empty strips. |
| A month before the hazri began | `Kit.empty({ icon: 'calendar', title: 'Not recorded', sub: 'The hazri began on the night of 1 January.' })` (`hzBegan`). |
| The current month | Nights still to come are blank in the strips. Totals count ended nights plus tonight's proposal. Close is disabled (§8.1). |
| One person | One row. "All 1". |
| Search finds nobody | One muted row in the list, `shNothing`. The head stays. |
| Too much data | Above 200 people, the first 200 rows, then "Show {n} more" (`shMore`), which adds 200. Measured at 164 rows (§15). |
| A late mark after closing | The owner's group in §8.1 item 4. Other readers see nothing of it. |

### 8.6 Keyboard and focus
- **Rows are buttons.** Tab reaches every row. Each row's `aria-label` says the name, the role and the four totals,
  because the strip is `aria-hidden`.
- **The full reading for a screen reader** is a person's month (§9), where every night is a row with its word.
- **After a month change**, focus returns to the arrow that was pressed.
- **After Close**, focus goes to the sheet title.

---

## 9. `hazriPersonMonth`: what he did each night

### 9.1 Layout (phone)
Title: his name. Sub: his role and bus now, "Driver · RJ14 PA 1000" (as on the month row). Large detent. Body:

1. **Month bar**, as in §8.1, with the same limits.
2. **State line**, as in §8.1.
3. **Tiles** (`div.k-tiles.hz-tiles`, two across on a phone and four from 600px): `Kit.tile` for "On duty" 20,
   "Off" 5, "Leave" 3, "Absent" 0 (`hzDuty` …). A tile's unit is "nights" (`hzNightsUnit`) on On duty only.
4. **To settle** (when any): group head `hzToSettle`. One row per night with an item for him:
   - title: the night (`dateLine`);
   - sub: "Counted for now: Absent";
   - right: `Kit.badge('To settle', 'orange')`;
   - chevron; it opens `hazriPerson` at that night, as a page.
5. **Each night**: group head "Each night" (`hzEachNight`). Rows from the 1st to the last ended night, then tonight
   when it is in this month:
   - **Title:** "Fri, 26 Dec": the weekday from `toLocaleDateString(loc, { weekday: 'short' })`, then `Kit.day`.
   - **Sub:**
     - On duty: "RJ14 PA 1023 · Driver 1";
     - Leave: "Until 29 Dec" on the first night of a run;
     - tonight: "Not ended" (`hzNotEnded`);
     - otherwise none.
   - **Right:** the mark badge:
     - On duty: `<span class="k-badge hz-b-duty">On duty</span>`;
     - Off: `k-b-grey`;
     - Leave: `k-b-blue`;
     - Absent: `k-b-red`;
     - an open item: `k-b-orange` "To settle".
   - **Chevron.** Opens `hazriPerson` at that night, as a page.
   - **Not recorded.** A run of nights not recorded (before he joined, or before the hazri began) is one muted row,
     "1 Dec to 9 Dec: not recorded" (`hzRunNr`), with no act.

**Footer**: `Kit.button({ label: 'Send his month on WhatsApp', icon: 'chat', act: 'hzSend' })` (`hzSend`).

| State | The button |
|---|---|
| A closed month, number his alone | Enabled |
| The month is not closed | `aria-disabled`; hint "Close the month first. It may still change." (`hzSendWhy`) |
| The number is on another active record | `aria-disabled`; hint `hzShared` with that person's name |
| No number | `aria-disabled`; hint `hzNoNumber` |

### 9.2 States
As §8.5, for one person. A person who left: his month shows his nights up to the night he left, then one muted row
"Left the crew on 18 Dec" (`hzLeftOn`).

### 9.3 Wider than 600px, and the desk
The tiles go four across. Everything else is the same.

### 9.4 Send his month on WhatsApp
A tap does this:
1. Builds the message (below) with `W.tIn`: a Hindi block, a blank line, then an English block.
2. Opens `https://wa.me/91{last10}?text={encodeURIComponent(message)}` with `root.open(url, '_blank', 'noopener')`.
3. On the desk (`dials(ctx)` false), it also copies the message with `navigator.clipboard.writeText` and toasts "The
   message is copied too. Paste it in WhatsApp if it does not open." (`hzCopied`), as `company.js` does for bills.
4. Writes nothing. The app cannot know if it was sent (UX §3.7).

The message, for a closed December:
```
महालक्ष्मी ट्रैवल्स: दिसंबर 2026 की हाज़िरी
Ramesh Kumar, ड्राइवर
ड्यूटी पर: 20 रातें
खाली: 5 · अवकाश: 3 · ग़ैरहाज़िर: 1
खाली: 3, 4, 10, 11, 17 दिसंबर
अवकाश: 24, 25, 26 दिसंबर
ग़ैरहाज़िर: 14 दिसंबर
भुवन ने 1 जनवरी 2027 को बंद किया

Mahalaxmi Travels: hazri for December 2026
Ramesh Kumar, Driver
On duty: 20 nights
Off: 5 · Leave: 3 · Absent: 1
Off: 3, 4, 10, 11, 17 December
Leave: 24, 25, 26 December
Absent: 14 December
Closed on 1 January 2027 by Bhuwan
```
- **Words:** `hzMsgHead`, `hzMsgDuty`, `hzMsgOthers`, `hzMsgDates`, `hzClosedBy`, and the role words.
- **A mark with no nights** has no dates line.
- **Names** are written as the crew bank stores them, in both blocks. The name of whoever closed the month is the
  user's name as stored; the Hindi example above assumes a Hindi spelling is stored.
- **Month and weekday names** come from `toLocaleDateString` with `'hi-IN'` or `'en-IN'`, as Tonight's `dateLine`
  does.

---

## 10. The seat picker asks "Why?" (`NextHazri.askWhy`)

`askWhy(h, o)` draws into the seat picker's own sheet, in place. It is not another sheet. The options are
`o = { name, seatWord, reg, newName }`. It hides `#fl-sp-q` and replaces `#fl-sp-body` with:

```html
<div class="hz-q hz-in">
  <button type="button" class="fl-backrow" data-act="hzQBack">{Icon back 14}<span>Back to the list</span></button>
  <h3 class="hz-q-t" tabindex="-1">Why is Ramesh Kumar leaving the seat?</h3>
  <p class="hz-q-s">Driver 1 · RJ14 PA 1023 · tonight</p>
  <p class="hz-q-s">Suresh Yadav goes on the seat.</p>                       <!-- only when a name was picked -->
  <div class="k-group">
    {Kit.row act hzQ args absent, icon close red,   title "Ramesh Kumar did not come",       sub "Marked Absent for tonight"}
    {Kit.row act hzQ args leave,  icon calendar blue, title "Ramesh Kumar is on leave tonight", sub "Marked Leave for tonight"}
    {Kit.row act hzQ args move,   icon bus grey,    title "Only moving Ramesh Kumar",         sub "No mark"}
  </div>
</div>
```
- **Words:** `kitBackTo` with `hzTheList`, `hzQ`, `hzQSub`, `hzQGoes`, `hzQAbsent`, `hzQAbsentS`, `hzQLeave`,
  `hzQLeaveS`, `hzQMove`, `hzQMoveS`. Row subs wrap (`sh-wrap`).
- **Focus** goes to `.hz-q-t` when it draws.
- **Back** puts the search and the list back as they were, resolves `null`, writes nothing, and returns focus to the
  search field.
- **Closing the sheet** resolves `null` and writes nothing.

**On an answer**, in this order:
1. For `absent` or `leave`, the mark for tonight is written (Leave is tonight only; "until" is on a person's night).
2. `emptySeat(holder)`.
3. When a name was picked, `fillSeat(new)` (T3).
4. The picker closes.
5. One toast joins the seat words and the mark words:
   - "Suresh Yadav is on RJ14 PA 1023. Ramesh Kumar: Absent tonight." (`flTSeated` + `hzMarkedTonight`);
   - "Ramesh Kumar is off RJ14 PA 1023. Ramesh Kumar: Leave tonight." (`flTTakenOff` + `hzMarkedTonight`);
   - for "Only moving", the seat words alone.
6. If any write fails, the toast is `flTSeatFail` and the picker stays open on the list. A mark already written stays:
   he did not come, whatever happened to the seat. If the seat write failed, the night shows him as an item ("marked
   Absent but seated"), which is the true state.

**While it works**, the three rows are `aria-disabled`. The writes are local, so this is about one frame.

**In the free list** (T4):
- A man marked Absent tonight has the sub "Marked Absent tonight" (`hzFreeAbsent`). A man marked Leave has "On leave
  tonight" (`hzFreeLeave`).
- Both are sorted last.
- Picking one seats him and writes On duty (T5), with no question. The toast adds "Ramesh Kumar: On duty tonight."
  (`hzMarkedTonight`).

---

## 11. Styles: `next/sheets/hazri.css`

This is the stylesheet the floor check passed (§1.1) and the prototype was measured with (§15). Stage 3 ships it as is.
Anything it may change is listed in §17.

```css
/* next/sheets/hazri.css: crew hazri. The night (hazriNight), a person's night (hazriPerson), the month (hazriMonth), a
   person's month (hazriPersonMonth), who was on a bus (hazriBus), which buses ran (hazriRan), and the seat picker's
   question (NextHazri.askWhy). Prefix hz-. Tokens only: no hex, no rgba(), no inset shorthand. Chrome 109 floor: no
   nesting. Only transform and opacity move. Spec: docs/v2/plan/crew-hazri-ui.md section 11. */

/* ---------------------------------------------------------------- the bar: before / the night or month / after */
.hz-bar { display: flex; align-items: center; gap: 4px; }
.hz-arrow { width: var(--hit); height: var(--hit); flex-shrink: 0; display: flex; align-items: center; justify-content: center; border-radius: var(--r-full); color: var(--ink); transition: transform var(--d-press) var(--e-press); }
.hz-arrow:active { transform: scale(0.94); }
.hz-arrow[aria-disabled="true"] { color: var(--text-4); cursor: default; }
.hz-arrow[aria-disabled="true"]:active { transform: none; }
.hz-bn { flex: 1; min-width: 0; margin: 0; text-align: center; font-size: var(--fs-16); line-height: 22px; font-weight: 600; letter-spacing: -0.2px; color: var(--ink); }
.hz-state { margin: 2px 0 0; text-align: center; font-size: var(--fs-12); line-height: 16px; color: var(--text-2); }
.hz-state svg { vertical-align: -2px; margin-right: 4px; }
.hz-state-ok { font-weight: 600; color: var(--green); }

/* ---------------------------------------------------------------- the note: no signal, or the first copy arriving */
.hz-note { display: flex; align-items: flex-start; gap: 8px; margin: 12px 0 0; padding: 10px 12px; border-radius: var(--r-12); background-color: var(--amber-soft); font-size: var(--fs-13); line-height: 18px; color: var(--ink); }
.hz-note svg { flex-shrink: 0; margin-top: 1px; color: var(--amber); }

/* ---------------------------------------------------------------- items: a card each, answers under the question */
.hz-item { margin-top: 10px; padding: 14px 16px; background-color: var(--surface); border: 1px solid var(--border); border-radius: var(--r-20); }
.hz-item-h { display: flex; align-items: center; gap: 10px; }
.hz-item-t { min-width: 0; font-size: var(--fs-15); line-height: 20px; font-weight: 600; letter-spacing: -0.2px; color: var(--ink); }
.hz-item-w { margin-top: 8px; font-size: var(--fs-13); line-height: 18px; color: var(--text-2); }
.hz-item-now { margin-top: 4px; font-size: var(--fs-12); line-height: 16px; color: var(--text-3); }
.hz-ans { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; margin-top: 12px; }
.hz-a { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; min-width: 0; min-height: var(--hit); padding: 10px 16px; border-radius: var(--r-pill); background-color: var(--fill); font-size: var(--fs-14); line-height: 18px; font-weight: 600; text-align: center; color: var(--ink); transition: transform var(--d-press) var(--e-press); }
.hz-a small { font-size: var(--fs-12); line-height: 16px; font-weight: 400; color: var(--text-2); }
.hz-a:active { transform: scale(0.97); }
.hz-a[aria-disabled="true"] { color: var(--text-4); cursor: default; }
.hz-a[aria-disabled="true"]:active { transform: none; }
.hz-counts { margin: 10px 4px 0; font-size: var(--fs-12); line-height: 16px; color: var(--text-2); }

/* ---------------------------------------------------------------- the marks, as words and as badges */
.hz-t-duty { color: var(--ink); }
.hz-t-off { color: var(--text-2); }
.hz-t-leave { color: var(--blue); }
.hz-t-absent { color: var(--red); }
.hz-t-settle { color: var(--amber); }
.hz-b-duty { background-color: var(--action); color: var(--on-action); }
.hz-l { display: block; }
.hz-wait { color: var(--amber); }

/* ---------------------------------------------------------------- a person's night */
.hz-now { padding: 16px; background-color: var(--surface); border: 1px solid var(--border-card); border-radius: var(--r-20); box-shadow: var(--sh-card); }
.hz-now-m { font-size: var(--fs-22); line-height: 28px; font-weight: 600; letter-spacing: -0.5px; }
.hz-now-s { margin-top: 2px; font-size: var(--fs-14); line-height: 20px; font-weight: 500; color: var(--ink); }
.hz-now-r { margin-top: 6px; font-size: var(--fs-12); line-height: 16px; color: var(--text-2); }
.hz-pics { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-top: 12px; }
.hz-pic { min-width: 0; margin: 0; }
.hz-pic img { display: block; width: 100%; height: 148px; border-radius: var(--r-12); background-color: var(--fill); object-fit: cover; }
.hz-pic-none { display: flex; align-items: center; justify-content: center; height: 148px; padding: 0 10px; border: 1.5px dashed var(--chevron); border-radius: var(--r-12); font-size: var(--fs-12); line-height: 16px; color: var(--text-3); text-align: center; }
.hz-pic figcaption { margin-top: 6px; font-size: var(--fs-12); line-height: 16px; color: var(--text-2); }
.hz-lbl { display: block; margin: 18px 4px 8px; font-size: var(--fs-13); line-height: 18px; font-weight: 600; color: var(--ink); }
.hz-reason { display: block; width: 100%; min-height: 76px; padding: 12px 14px; border: 1px solid var(--border); border-radius: var(--r-14); background-color: var(--surface); font-size: var(--fs-15); line-height: 20px; color: var(--ink); resize: none; }
.hz-reason:focus { border-color: var(--ink); }
.hz-cur { display: flex; align-items: center; color: var(--ink); }
.hz-until .k-chips { margin: 0 0 10px; }
.hz-hist-why { display: block; margin-top: 2px; color: var(--ink); }

/* ---------------------------------------------------------------- the month: legend, sticky head, rows with a strip */
.hz-legend { display: flex; flex-wrap: wrap; gap: 6px 12px; margin: 12px 4px 0; font-size: var(--fs-12); line-height: 16px; color: var(--text-2); }
.hz-legend span { display: inline-flex; align-items: center; gap: 5px; }
.hz-legend b { font-weight: 600; color: var(--ink); }
.hz-key { display: inline-block; width: 10px; height: 10px; border-radius: 2px; flex-shrink: 0; }
.hz-head { position: sticky; top: -14px; z-index: 2; margin: 0 -22px; padding: 14px 22px 0; background-color: var(--bg); }
.hz-head-r { display: flex; align-items: flex-end; gap: 12px; padding: 0 15px 4px; }
.hz-head-n { flex: 1; min-width: 0; font-size: var(--fs-11); line-height: 14px; font-weight: 600; color: var(--text-3); }
.hz-tot { display: flex; flex-shrink: 0; }
.hz-tot b, .hz-tot span { width: 28px; text-align: center; font-variant-numeric: tabular-nums; }
.hz-tot span { font-size: var(--fs-11); line-height: 14px; font-weight: 600; color: var(--text-3); }
.hz-tot b { font-size: var(--fs-13); line-height: 17px; font-weight: 600; color: var(--ink); }
.hz-tot .hz-z { font-weight: 400; color: var(--text-4); }
.hz-tot .hz-ab { color: var(--red); }
.hz-scale { display: none; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); gap: 1px; padding: 0 15px 6px; font-size: var(--fs-10); line-height: 12px; color: var(--text-3); font-variant-numeric: tabular-nums; }
.hz-scale span { overflow: visible; white-space: nowrap; text-align: center; }
.hz-mrow { position: relative; display: block; width: 100%; padding: 10px 14px 12px; color: var(--ink); text-align: left; content-visibility: auto; contain-intrinsic-size: auto 74px; }
.hz-mrow:not(:last-child) { border-bottom: 1px solid var(--hairline); }
.hz-mrow::before { content: ''; position: absolute; top: 0; right: 0; bottom: 0; left: 0; background-color: var(--fill); opacity: 0; transition: opacity var(--d-release) var(--e-out); }
.hz-mrow:active::before { opacity: 1; transition: none; }
.hz-mtop, .hz-strip { position: relative; }
.hz-mtop { display: flex; align-items: center; gap: 12px; }
.hz-mname { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.hz-mname b { font-size: var(--fs-13); line-height: 17px; font-weight: 600; letter-spacing: -0.2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hz-mname span { font-size: var(--fs-12); line-height: 15px; color: var(--text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hz-strip { display: block; height: 10px; margin-top: 8px; background-size: 100% 2px, 100% 100%; background-position: left center, left top; background-repeat: no-repeat; }
.hz-c-duty { background-color: var(--ink); }
.hz-c-off { background-color: var(--fill-hover); }
.hz-c-leave { background-color: var(--blue); }
.hz-c-absent { background-color: var(--red); }
.hz-c-settle { background-color: var(--amber); }
.hz-key.hz-c-nr { height: 2px; border-radius: 0; background-color: var(--chevron); }
.hz-tiles { margin-top: 12px; }

/* ---------------------------------------------------------------- the seat picker's question */
.hz-in { animation: hz-in var(--d-fast) var(--e-out); }
@keyframes hz-in { from { opacity: 0; } to { opacity: 1; } }
.hz-q-t { margin: 4px 2px 0; font-size: var(--fs-18); line-height: 24px; font-weight: 600; letter-spacing: -0.3px; color: var(--ink); outline: none; }
.hz-q-s { margin: 4px 2px 0; font-size: var(--fs-13); line-height: 18px; color: var(--text-2); }
.hz-q .k-group { margin-top: 16px; }
.hz-q .fl-backrow:active { opacity: 0.5; }

/* ---------------------------------------------------------------- wider: a 600px sheet, the desk */
@media (min-width: 600px) {
  .hz-ans { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .hz-tiles { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .hz-tot b, .hz-tot span { width: 32px; }
  .hz-strip { height: 16px; }
  .hz-mrow { contain-intrinsic-size: auto 80px; }
  .hz-scale { display: grid; }
}
@media (hover: hover) and (pointer: fine) {
  .hz-arrow:not([aria-disabled="true"]):hover { background-color: var(--fill); }
  .hz-a:not([aria-disabled="true"]):hover { background-color: var(--fill-hover); }
}
.dk .hz-head { top: -18px; margin: 0 -34px; padding: 18px 34px 0; background-color: var(--surface); }
.dk .hz-item { background-color: var(--bg); }

/* ---------------------------------------------------------------- Hindi: taller lines, no tracking */
:lang(hi) .hz-state, :lang(hi) .hz-item-now, :lang(hi) .hz-counts, :lang(hi) .hz-legend, :lang(hi) .hz-now-r, :lang(hi) .hz-pic figcaption, :lang(hi) .hz-pic-none { line-height: 20px; }
:lang(hi) .hz-note, :lang(hi) .hz-item-w, :lang(hi) .hz-q-s, :lang(hi) .hz-a, :lang(hi) .hz-lbl { line-height: 22px; }
:lang(hi) .hz-mname span { line-height: 19px; }
:lang(hi) .hz-mname b, :lang(hi) .hz-item-t { line-height: 22px; letter-spacing: 0; }
:lang(hi) .hz-bn, :lang(hi) .hz-q-t { line-height: 26px; letter-spacing: 0; }
:lang(hi) .hz-now-m { line-height: 34px; letter-spacing: 0; }
:lang(hi) .hz-mrow { contain-intrinsic-size: auto 83px; }
@media (min-width: 600px) { :lang(hi) .hz-mrow { contain-intrinsic-size: auto 89px; } }

@media (prefers-reduced-motion: reduce) {
  .hz-arrow:active, .hz-a:active { transform: none; opacity: 0.7; }
  .hz-in { animation: none; }
}
```

**Notes on the CSS.**
- **The sticky head's offsets.** `top: -14px` and `margin: 0 -22px` are the sheet body's padding (`.k-sheet-body`,
  14px 22px). On the desk they are the pane body's (`.dk-d-body`, 18px 34px). The head covers the full width of the
  body, so rows never show beside it as they scroll under it.
- **`.hz-reason` keeps the kit's focus ring.** It has no `outline: none`, so a keyboard reader sees the same 2px ring
  as everywhere.
- **`.hz-q-t` has `outline: none`.** It is a heading focused by script so a screen reader announces the question, and
  never a control.
- **The `.sh-gone` fade** on an answered card is the house's (`next/sheets/sheets.css`), already loaded.

---

## 12. Interaction

Rules for every row of this table:
- **Focus** is the kit's 2px `--ink` ring (`outline-offset: 2px`), drawn inside a group (`-2px`).
- **A disabled control** is `aria-disabled`, never the `disabled` attribute. A tap on it shakes it and toasts its
  reason (`whyNot` reads `data-why`, or the hint).
- **Writes are local first.** "While working" is the time to the local write (`early`), one frame at most, unless the
  row says the server's answer is needed.

| Control | What it does | Pressed | Disabled when (the reason shown) | While working |
|---|---|---|---|---|
| Tonight's Hazri row; People's month row; the person sheet's duty nights row; the Inbox row | Opens the night, the month, or his month | Kit row overlay (M2) | Never; not drawn without `hazri` | Nothing to wait for |
| Night before / after; month before / after | Steps one night or one month; draws the body again; focus stays on the arrow | `scale(0.94)`, `--d-press` `--e-press` | First recorded night or month: `hzFirstNight`. Tonight: `hzIsTonight`. Current month: `hzThisMonth` | Nothing to wait for (B1, B2) |
| An answer (`.hz-a`) | Writes the answer (§5.2) | `scale(0.97)`, `--d-press` | First copy arriving: `hzWaitArrive`. Closed month, not the owner: `hzClosedOther` | Both answers disabled; at `early` the card fades |
| "Choose who was on it" / "Choose which ran" | Opens `hazriBus` / `hazriRan` | `scale(0.97)` | As above | Nothing to wait for |
| Search (night, month) | Narrows the groups or rows on each key | None (a field) | Never | Nothing to wait for |
| Chips | Shows one mark's group (night) or one role (month) | Kit `scale(0.97)` | Never | Nothing to wait for |
| A person's row (night) | Opens `hazriPerson` | M2 | Never | Nothing to wait for |
| A month row (`.hz-mrow`) | Opens `hazriPersonMonth` | `::before` to `--fill` at once, out over `--d-release` | Never | Nothing to wait for |
| "Show {n} more" | Adds 200 rows | Kit `.k-btn` `scale(0.97)` | Never | Nothing to wait for |
| A mark row (person's night) | §6.2 | M2 | First copy arriving: `hzWaitArrive`. Closed month, not the owner: the rows are not drawn | Toast after the local write |
| An "until" chip; the Other date field | Writes Leave through that night | Kit chip `scale(0.97)`; native field | Never | Toast after the local write |
| The reason | Typed; enables Save | None (a field) | Never | Nothing to wait for |
| Save the change | Writes the mark with the reason | Kit `.k-btn` `scale(0.97)` | No other mark chosen: `hzPickFirst`. No reason: `hzWriteWhy` | "Saving" (`shSaving`), disabled |
| Put somebody on his seat | Opens `seatPicker` as a page, `why` given | M2 | Never; drawn only when it applies | Nothing to wait for |
| Call (phone) | Opens the dialler | M2 | Never; not drawn without a number of his own | Nothing to wait for |
| A seat row (`hazriBus`) | Opens the name list inside the sheet | M2 | Never | Nothing to wait for |
| Save (`hazriBus`, `hazriRan`) | Writes, settles, closes back to the night | `scale(0.97)` | `hazriBus`: nobody chosen (`hzChooseOne`). `hazriRan`: never | "Saving", disabled |
| Download for Excel | Builds and saves the CSV | M2 | No signal: `shOffline`. Arriving: `hzWaitArrive` | Toast when the file is handed to the browser |
| Close December 2026 | The dialog, then the close | `scale(0.97)` | Month not ended: `hzMonthNotEnded`. No signal: `shOffline` | "Closing", disabled, until the server answers |
| Settle 3 items first | Opens the oldest night with an item | `scale(0.97)` | Never | Nothing to wait for |
| Close the month / Not now (dialog) | Closes the month / closes the dialog | Kit dialog buttons | Never | As Close |
| Send his month on WhatsApp | Opens WhatsApp with the message; on the desk also copies it | `scale(0.97)` | Not closed: `hzSendWhy`. Shared number: `hzShared`. No number: `hzNoNumber` | Nothing to wait for |
| "Why?" answers (seat picker) | §10 | M2 | While a write runs | Rows disabled for about one frame |
| Back to the list (seat picker) | Puts the list back; writes nothing | `opacity: 0.5`, instant (`.hz-q .fl-backrow:active`; `.fl-backrow` has no press of its own) | Never | Nothing to wait for |
| Leave it as stored / Take it (owner, late mark) | §6.3 | `scale(0.97)` | Never | As an answer |

---

## 13. Motion

| What moves | Property | Duration, easing | Why it moves |
|---|---|---|---|
| A hazri sheet opening | Kit M3 (from the row), else M4 | `--d-sheet` `--e-sheet`; opacity `--d-fast` `--e-out` | Ties the sheet to the row it came from. A few times an evening. |
| The same, closing | Kit M7 | `--d-exit` `--e-sheet` | It goes back where it came from. |
| Arrows, pressed | `transform: scale(0.94)` | `--d-press` `--e-press` | On a slow PC a press must show at once, or it reads as broken. |
| Answers, buttons, chips, pressed | `transform: scale(0.97)` (kit M1) | `--d-press` `--e-press` | The same. |
| Rows, pressed | Kit M2 overlay; for `.hz-mrow`, the same with its own `::before` | Instant in, `--d-release` `--e-out` out | The same. |
| An answered item leaving | `opacity` 1 to 0 (`.sh-gone`), then removed | `--d-fast` `--e-out` | The list under the thumb is about to move up. The fade says the tap landed, and which card went, before it does. A few per night. |
| The seat picker's question, Leave until, the reason, appearing | `opacity` 0 to 1 (`.hz-in`) | `--d-fast` `--e-out` | Each replaces or adds content in a sheet that stays put. A fade says "new question, same sheet" instead of a jump. Each is a few times a night. |
| The Close dialog | Kit M21 | `--d-base` in, `--d-fast` out | A rare, weighty question. |
| Toasts | Kit M20 | `--d-base` in, `--d-fast` out | A confirmation must be seen when it arrives. |
| A disabled control, tapped | Kit shake (`.k-shake`) | `--d-shake` | Says "not now" where the eye already is; the toast says why. |

**Never animated.** These repeat, are driven from the keyboard, or both:
- night and month changes; the strip and the totals; the counts and chip counts changing;
- the search filtering and chip changes; "Show {n} more";
- a page opening or closing (K1 pages are instant);
- the check moving between mark rows;
- the sticky head; scrolling (no smooth scroll anywhere);
- label changes ("Saving", "Closing", "Settle 3 items first");
- the note appearing or going.

**Nothing scales in from nothing.** Nothing here scales in at all. What enters fades (`.hz-in`) or arrives with a
kit sheet.

**Reduced motion.** Presses become `opacity: 0.7` with no scale (`.hz-arrow`, `.hz-a` are added to that rule in
`hazri.css`; the kit's own rule covers the rest). `.hz-in` does not animate. `.sh-gone` has no transition (the house
rule in `sheets.css`), so an answered card goes at once.

---

## 14. Copy

Plain English for a reader in a hurry, no exclamation marks, and every new word in Hindi. Words for the four marks:

| Mark | English | Hindi | Letter (month, Hindi) | Letter (CSV) |
|---|---|---|---|---|
| On duty | On duty | ड्यूटी पर | ड | D |
| Off | Off | खाली | ख | O |
| Leave | Leave | अवकाश | अ | L |
| Absent | Absent | ग़ैरहाज़िर | ग | A |
| To settle | To settle | तय करना है | (none) | letter + `?` |

- **Off is खाली**, the word Tonight already uses for a free man ("आज रात खाली", `flTFree`). So the Off on the hazri and
  "free tonight" on the board say the same thing.
- **Leave is अवकाश** (not छुट्टी: the owner's rule of 22 Dec keeps that word out of next/), a night off asked for. The two cannot be read as each other, which was the UX doc's condition (§6
  "Hindi").
- **Absent is ग़ैरहाज़िर**, the opposite of हाज़िर. The garage's check-in already says हाज़िरी, so it reads at once.
- **The four letters** ड ख छ ग differ in shape as well as sound.

### 14.1 New words
All are in `hazri.js` with the prefix `hz`. Times and dates are filled in; `06:00` is `{t}`, from the one constant
(Q10), so an answer to Q10 changes no word.

| Id | English | Hindi |
|---|---|---|
| hzTitle | Hazri | हाज़िरी |
| hzNightOf | Night of {0} | {0} की रात |
| hzNightBefore | Night before | पिछली रात |
| hzNightAfter | Night after | अगली रात |
| hzIsTonight | This is tonight. | यह आज की रात है। |
| hzFirstNight | Nights before {0} were not recorded. | {0} से पहले की रातें दर्ज नहीं हैं। |
| hzEnds | Ends at {t} on {0} | {0} को सुबह {t} बजे खत्म होगी |
| hzEnded | Ended at {t} on {0}. A change now needs a reason. | {0} को सुबह {t} बजे खत्म हुई। अब बदलाव के लिए वजह लिखनी होगी। |
| hzClosedOwner | {0} is closed. A change needs a reason. | {0} बंद है। बदलाव के लिए वजह लिखनी होगी। |
| hzClosedOther | {0} is closed. Only the owner can change it. | {0} बंद है। सिर्फ़ मालिक बदल सकते हैं। |
| hzOffline | No signal. This is what this phone holds. Marks you make are sent when there is a signal. | सिग्नल नहीं है। यह इस फ़ोन में रखी जानकारी है। आपकी लगाई हाज़िरी सिग्नल मिलने पर भेजी जाएगी। |
| hzWaitArrive | Wait until everything has arrived. | सब कुछ आने तक रुकें। |
| hzToSettle | To settle | तय करना है |
| hzToSettleN | To settle · {0} | तय करना है · {0} |
| hzNToSettle | {0} to settle | {0} तय करने हैं |
| hzOneToSettle | 1 to settle | 1 तय करना है |
| hzSoFar | Tonight so far | आज रात अब तक |
| hzNothing | Nothing to settle | तय करने को कुछ नहीं |
| hzCounted | Counted for now: {0} | अभी गिना जा रहा है: {0} |
| hzCountedNotRun | Counted for now: did not run | अभी गिना जा रहा है: नहीं चली |
| hzCountedWillNot | Counted for now: will not run | अभी गिना जा रहा है: नहीं चलेगी |
| hzCountedRan | Counted for now: ran | अभी गिना जा रहा है: चली |
| hzWSeated | Marked {0} by {1} at {2}. On the board at {3}: {4}, {5}. | {1} ने {2} बजे {0} लगाई। {3} बजे बोर्ड पर: {4}, {5}। |
| hzWSeatedNow | Marked {0} by {1} at {2}. On the board now: {3}, {4}. | {1} ने {2} बजे {0} लगाई। अभी बोर्ड पर: {3}, {4}। |
| hzAtGate | {0}, gate check | {0}, गेट चेक |
| hzWTwo | On two buses that went through the gate: {0} at {1}, and {2} at {3}. | दो बसों पर था जो गेट से निकलीं: {0} {1} बजे, और {2} {3} बजे। |
| hzWOver | Extra {0} on {1}. A bus has seats for 2 drivers and 1 conductor. | {1} पर अतिरिक्त {0}। बस में 2 ड्राइवर और 1 कंडक्टर की सीट होती है। |
| hzDriverLc | driver | ड्राइवर |
| hzConductorLc | conductor | कंडक्टर |
| hzExtraDriver | Extra driver | अतिरिक्त ड्राइवर |
| hzExtraConductor | Extra conductor | अतिरिक्त कंडक्टर |
| hzWEmpty | On the night's list. Nobody was on its seats at {t}, and it had no gate check. | रात की सूची में थी। सुबह {t} बजे इसकी सीटों पर कोई नहीं था, और गेट चेक नहीं हुआ। |
| hzWEmptyNow | On the night's list. Nobody is on its seats now, and it has had no gate check. | रात की सूची में है। अभी इसकी सीटों पर कोई नहीं है, और गेट चेक नहीं हुआ। |
| hzWHeld | Held at the gate check at {0}. Nobody let it go. | {0} बजे गेट चेक पर रोकी गई। किसी ने जाने नहीं दिया। |
| hzWOffList | Let go at the gate at {0}. It is not on the night's list. | {0} बजे गेट से जाने दी गई। यह रात की सूची में नहीं है। |
| hzWTwoMarks | Two different marks for this night. | इस रात के लिए दो अलग हाज़िरी लगी हैं। |
| hzWLate | This mark reached the server after the night ended. | यह हाज़िरी रात खत्म होने के बाद सर्वर पर पहुंची। |
| hzWUnset | Nobody set the list for this night. {0} buses had crew on the board. | इस रात की सूची किसी ने तय नहीं की। बोर्ड पर {0} बसों में स्टाफ़ था। |
| hzWUnsetOne | Nobody set the list for this night. 1 bus had crew on the board. | इस रात की सूची किसी ने तय नहीं की। बोर्ड पर 1 बस में स्टाफ़ था। |
| hzAOnBus | On duty on {0} | {0} पर ड्यूटी पर |
| hzAGateAt | {0} · gate check {1} | {0} · गेट चेक {1} |
| hzADidNotRun | It did not run | नहीं चली |
| hzAWillNotRun | It will not run | नहीं चलेगी |
| hzAChooseWho | Choose who was on it | चुनें कौन था |
| hzAWentLater | It went later | बाद में गई |
| hzADidNotGo | It did not go | नहीं गई |
| hzARan | It ran | चली |
| hzAAllRan | Yes, all {0} ran | हां, सभी {0} चलीं |
| hzAAllRanOne | Yes, it ran | हां, चली |
| hzAChooseRan | Choose which ran | चुनें कौन-सी चलीं |
| hzAThey | {0}: On duty | {0}: ड्यूटी पर |
| hzATheyOff | {0}: Off | {0}: खाली |
| hzAndMore | and {0} more | और {0} |
| hzOwnLate | Your own late mark: give a reason to take it. | यह आपकी अपनी लगाई हाज़िरी है: इसे लेने के लिए वजह लिखें। |
| hzAStored | Stored at {t} | सुबह {t} बजे दर्ज |
| hzMade | {0} · {1} | {0} · {1} |
| hzMadeReached | {0} · made {1} · reached {2} | {0} · {1} बजे लगाई · {2} बजे पहुंची |
| hzSettled | {0}: {1} | {0}: {1} |
| hzCounts | {0} on duty · {1} leave · {2} absent · {3} off | ड्यूटी पर {0} · अवकाश {1} · ग़ैरहाज़िर {2} · खाली {3} |
| hzNoGate | {0} buses on the list had no gate check | सूची की {0} बसों का गेट चेक नहीं हुआ |
| hzNoGateOne | 1 bus on the list had no gate check | सूची की 1 बस का गेट चेक नहीं हुआ |
| hzEmptySeat | {0} ran with an empty seat | {0} बसें खाली सीट के साथ चलीं |
| hzEmptySeatOne | 1 ran with an empty seat | 1 बस खाली सीट के साथ चली |
| hzSearch | Search a name | नाम खोजें |
| hzAll | All | सभी |
| hzDuty | On duty | ड्यूटी पर |
| hzOff | Off | खाली |
| hzLeave | Leave | अवकाश |
| hzAbsent | Absent | ग़ैरहाज़िर |
| hzGroupN | {0} · {1} | {0} · {1} |
| hzSubGate | {0} · {1} · board at the gate check, {2} | {0} · {1} · गेट चेक पर बोर्ड, {2} |
| hzSubEnd | {0} · {1} · board at {t} | {0} · {1} · सुबह {t} का बोर्ड |
| hzSubNow | {0} · {1} · board now | {0} · {1} · अभी का बोर्ड |
| hzSubMarkedBus | {0} · {1} · marked by {2}, {3} | {0} · {1} · {2} ने {3} बजे लगाई |
| hzSubBy | Marked by {0}, {1} | {0} ने {1} बजे लगाई |
| hzSubUntil | Marked by {0}, {1} · until {2} | {0} ने {1} बजे लगाई · {2} तक |
| hzUnsetSub | Everyone counts as Off until it is set. | तय होने तक सबको खाली गिना जाएगा। |
| hzMonthOf | Hazri for {0} | {0} की हाज़िरी |
| hzThisNight | this night | यह रात |
| hzNotOnPhone | {0} is not on this phone. | {0} इस फ़ोन में नहीं है। |
| hzBegan | The hazri began on the night of {0}. | हाज़िरी {0} की रात से शुरू हुई। |
| hzNobodyT | Nobody is on the hazri | हाज़िरी में कोई नहीं है |
| hzNobodyS | Add drivers and conductors in the crew bank. | क्रू बैंक में ड्राइवर और कंडक्टर जोड़ें। |
| hzWasOn | Was on {0} · {1} | {0} · {1} पर था |
| hzUntilShort | Until {0} | {0} तक |
| hzRestsGate | Rests on the board at the gate check, {0} | गेट चेक ({0}) के बोर्ड पर आधारित |
| hzRestsEnd | Rests on the board at {t} | सुबह {t} के बोर्ड पर आधारित |
| hzRestsNow | Rests on the board now. It is read again at the gate check or at {t}. | अभी के बोर्ड पर आधारित। गेट चेक पर या सुबह {t} बजे फिर पढ़ा जाएगा। |
| hzRestsMark | Rests on {0}'s mark, {1} | {0} की लगाई हाज़िरी पर आधारित, {1} बजे |
| hzRestsNothing | Not on a bus on the list | सूची की किसी बस पर नहीं |
| hzPicGate | Gate check, {0} | गेट चेक, {0} |
| hzPicBank | Crew bank | क्रू बैंक |
| hzPicNoGate | No gate check photo | गेट चेक की फ़ोटो नहीं |
| hzPicNoBank | No photo in the crew bank | क्रू बैंक में फ़ोटो नहीं |
| hzMarkHead | Mark for this night | इस रात की हाज़िरी |
| hzDutySub | On a bus on the night's list | रात की सूची की बस पर |
| hzOffSub | Not on a bus this night | इस रात किसी बस पर नहीं |
| hzLeaveSub | Asked for the night off | रात का अवकाश मांगा |
| hzAbsentSub | Was on the board and did not come | बोर्ड पर था, नहीं आया |
| hzNow | Now | अभी |
| hzWhichBus | Which bus? | कौन-सी बस? |
| hzWhichSeat | Which seat on {0}? | {0} पर कौन-सी सीट? |
| hzUntil | Leave until | अवकाश कब तक |
| hzTonightOnly | Tonight only | सिर्फ़ आज रात |
| hzThisNightOnly | This night only | सिर्फ़ इसी रात |
| hzOtherDate | Other date | दूसरी तारीख |
| hzLeaveSaved | {0}: Leave until {1} | {0}: {1} तक अवकाश |
| hzWhyQ | Why are you changing it? | आप इसे क्यों बदल रहे हैं? |
| hzWhyPh | For example: came at 23:00 on the next bus | जैसे: अगली बस से 23:00 बजे आया |
| hzSaveChange | Save the change | बदलाव सहेजें |
| hzPickFirst | Pick another mark first. | पहले दूसरी हाज़िरी चुनें। |
| hzWriteWhy | Write why first. | पहले वजह लिखें। |
| hzPutSeat | Put somebody on his seat | उसकी सीट पर किसी और को बिठाएं |
| hzCall | Call {0} | {0} को कॉल करें |
| hzNumber | {0}'s number: {1} | {0} का नंबर: {1} |
| hzShared | This number is also on {0}'s record. Fix it in the crew bank. | यह नंबर {0} के रिकॉर्ड पर भी है। क्रू बैंक में ठीक करें। |
| hzNoNumber | No number in the crew bank. | क्रू बैंक में नंबर नहीं है। |
| hzHistory | Marks for this night | इस रात लगी हाज़िरी |
| hzHistWhy | Why: {0} | वजह: {0} |
| hzHistNone | No marks made by hand. | हाथ से कोई हाज़िरी नहीं लगी। |
| hzNotOnNight | {0} was not on the hazri this night. | {0} इस रात हाज़िरी में नहीं था। |
| hzLateT | Arrived after {0} was closed | {0} बंद होने के बाद पहुंची |
| hzLeaveIt | Leave it as stored | जैसी दर्ज है वैसी रहने दें |
| hzTakeIt | Take it: {0} | इसे लें: {0} |
| hzBusTitle | Who was on {0}? | {0} पर कौन था? |
| hzNobody | Nobody | कोई नहीं |
| hzBusSave | Save: {0} on duty | सहेजें: {0} ड्यूटी पर |
| hzBusSaveOne | Save: 1 on duty | सहेजें: 1 ड्यूटी पर |
| hzChooseOne | Choose at least one person. | कम से कम एक व्यक्ति चुनें। |
| hzBusSaved | {0}: {1} on duty | {0}: {1} ड्यूटी पर |
| hzRanTitle | Which buses ran? | कौन-सी बसें चलीं? |
| hzRanSave | Save: {0} buses ran | सहेजें: {0} बसें चलीं |
| hzRanSaveOne | Save: 1 bus ran | सहेजें: 1 बस चली |
| hzRanSaveNone | Save: no bus ran | सहेजें: कोई बस नहीं चली |
| hzMonthTitle | Hazri for the month | महीने की हाज़िरी |
| hzMonthBefore | Month before | पिछला महीना |
| hzMonthAfter | Month after | अगला महीना |
| hzThisMonth | This is the current month. | यह चालू महीना है। |
| hzOpen | Not closed. It may still change. | बंद नहीं हुआ। अभी बदल सकता है। |
| hzClosedBy | Closed on {0} by {1} | {1} ने {0} को बंद किया |
| hzLateN | Arrived after closing · {0} | बंद होने के बाद पहुंची · {0} |
| hzLateSub | Night of {0} · {1} · {2} | {0} की रात · {1} · {2} |
| hzTotals | {0} duty nights · {1} leave · {2} absent · {3} off | ड्यूटी {0} रातें · अवकाश {1} · ग़ैरहाज़िर {2} · खाली {3} |
| hzTotalsOne | {0} duty night · {1} leave · {2} absent · {3} off | ड्यूटी {0} रात · अवकाश {1} · ग़ैरहाज़िर {2} · खाली {3} |
| hzDownload | Download for Excel | Excel के लिए डाउनलोड करें |
| hzDownloadSub | {0} · {1} people | {0} · {1} लोग |
| hzDownloadSubOne | {0} · 1 person | {0} · 1 व्यक्ति |
| hzDownloaded | Downloaded {0} | {0} डाउनलोड हुई |
| hzDrivers | Drivers | ड्राइवर |
| hzConductors | Conductors | कंडक्टर |
| hzName | Name | नाम |
| hzLD | D | ड |
| hzLO | O | ख |
| hzLL | L | छ |
| hzLA | A | ग |
| hzRowAria | {0}, {1}: {2} on duty, {3} off, {4} leave, {5} absent | {0}, {1}: ड्यूटी पर {2}, खाली {3}, अवकाश {4}, ग़ैरहाज़िर {5} |
| hzClose | Close {0} | {0} बंद करें |
| hzSettleFirst | Settle {0} items first | पहले {0} तय करें |
| hzSettleFirstOne | Settle 1 item first | पहले 1 तय करें |
| hzMonthNotEnded | The month ends at {t} on {0}. | महीना {0} को सुबह {t} बजे खत्म होगा। |
| hzCloseQ | Close {0}? | {0} बंद करें? |
| hzPeople | {0} people | {0} लोग |
| hzPeopleOne | 1 person | 1 व्यक्ति |
| hzNights | {0} nights | {0} रातें |
| hzNightsOne | 1 night | 1 रात |
| hzCloseBody | {0}, {1}. After this, only you can change a mark in {2}, and each change needs a reason. | {0}, {1}। इसके बाद {2} में सिर्फ़ आप हाज़िरी बदल सकेंगे, और हर बदलाव के लिए वजह लिखनी होगी। |
| hzCloseOk | Close the month | महीना बंद करें |
| hzNotNow | Not now | अभी नहीं |
| hzClosing | Closing | बंद हो रहा है |
| hzClosed | {0} is closed | {0} बंद हो गया |
| hzNightsUnit | nights | रातें |
| hzNightUnit | night | रात |
| hzEachNight | Each night | हर रात |
| hzNotEnded | Not ended | अभी खत्म नहीं |
| hzRunNr | {0} to {1}: not recorded | {0} से {1}: दर्ज नहीं |
| hzLeftOn | Left the crew on {0} | {0} को क्रू छोड़ा |
| hzSend | Send his month on WhatsApp | उसका महीना WhatsApp पर भेजें |
| hzSendWhy | Close the month first. It may still change. | पहले महीना बंद करें। अभी बदल सकता है। |
| hzCopied | The message is copied too. Paste it in WhatsApp if it does not open. | संदेश कॉपी भी हो गया है। WhatsApp न खुले तो उसमें पेस्ट करें। |
| hzMsgHead | Mahalaxmi Travels: hazri for {0} | महालक्ष्मी ट्रैवल्स: {0} की हाज़िरी |
| hzMsgDuty | On duty: {0} nights | ड्यूटी पर: {0} रातें |
| hzMsgDutyOne | On duty: 1 night | ड्यूटी पर: 1 रात |
| hzMsgOthers | Off: {0} · Leave: {1} · Absent: {2} | खाली: {0} · अवकाश: {1} · ग़ैरहाज़िर: {2} |
| hzMsgDates | {0}: {1} | {0}: {1} |
| hzDutyNights | Duty nights in {0} | {0} में ड्यूटी की रातें |
| hzInbox | Hazri: {0} to settle | हाज़िरी: {0} तय करने हैं |
| hzInboxOne | Hazri: 1 to settle | हाज़िरी: 1 तय करना है |
| hzInboxMany | {0} nights. Oldest: {1} | {0} रातें। सबसे पुरानी: {1} |
| hzTheList | the list | सूची |
| hzQ | Why is {0} leaving the seat? | {0} सीट क्यों छोड़ रहा है? |
| hzQSub | {0} · {1} · tonight | {0} · {1} · आज रात |
| hzQGoes | {0} goes on the seat. | {0} को सीट पर बिठाया जाएगा। |
| hzQAbsent | {0} did not come | {0} नहीं आया |
| hzQAbsentS | Marked Absent for tonight | आज रात ग़ैरहाज़िर लगेगी |
| hzQLeave | {0} is on leave tonight | {0} आज रात अवकाश पर है |
| hzQLeaveS | Marked Leave for tonight | आज रात अवकाश लगेगा |
| hzQMove | Only moving {0} | {0} को सिर्फ़ हटा रहे हैं |
| hzQMoveS | No mark | कोई हाज़िरी नहीं लगेगी |
| hzMarkedTonight | {0}: {1} tonight. | {0}: आज रात {1}। |
| hzFreeAbsent | Marked Absent tonight | आज रात ग़ैरहाज़िर |
| hzFreeLeave | On leave tonight | आज रात अवकाश पर |

### 14.2 Words reused, unchanged
- **Shared words (`app.js`):** `shSaving`, `shNotSaved`, `shSavedPhone`, `shOffline`, `shNotSent`, `shMore`,
  `shNothing`, `shCouldNot`, `shNoOpen`, `shAsk`.
- **Other shared words:** `shNotRecorded` (`fleet.js`); `kitBackTo`; `n4FlLoadError`.
- **Tonight (`tonight.js`):** `flTSeatD1`, `flTSeatD2`, `flTSeatCon`, `flTSeatSearch`, `flTListSearch`,
  `flTUnsetTitle`, `flTNoneTitle`, `flTSeated`, `flTTakenOff`, `flTSeatFail`, `flTRoleDriver`, `flTRoleCon`.

### 14.3 Words changed
None. `n4FlAttendance` ("Days in") stays for garage-login records (F2).

### 14.4 Hindi at 360px (measured)
- **Method.** The month, the night and a person's month, with the Hindi words above and the §11 stylesheet, were
  measured in headless Chrome on 26 Dec (method in §15). For every text element of each draw:
  `scrollWidth <= clientWidth + 1`; and the body does not scroll sideways.
- **Results.**
  - 0 overflowing elements and no sideways scroll, in English and Hindi, in all four layouts: a 360x740 phone, a
    600px sheet in a 1366 window, the desk at 1366x768 (746px pane), and the desk at 1280x720 (660px pane).
  - A month row is 74px on a phone (Hindi 83) and 80px from 600px (Hindi 89). Those are the `contain-intrinsic-size`
    values in §11.
  - An item card is 292px on a phone in both languages, 222px in the 600px sheet (Hindi 218), and 204px on the desk at
    1366 (Hindi 218).
  - The sticky head stays at the body's top while the body scrolls, in every layout.
- **What the check changed.**
  - The night numbers fell under the D O L A columns on a phone and read as part of them (screenshot, 26 Dec). They are
    hidden below 600px (§8.1, D4).
  - Row sub lines on the night are `sh-wrap`, so a Hindi bus-and-seat line wraps instead of being cut.
- **Not measured.** A person's night, `hazriBus`, `hazriRan`, the seat question, the Close dialog and the footers
  were not drawn in the prototype. Stage 3's check C5 covers them.

---

## 15. Budgets (measured)

**Method.**
- **When and where.** 26 Dec 2026, between 20:00 and 20:35 by the build machine's clock: an Intel Xeon at 2.10 GHz,
  4 cores, load average 0.1-0.7. Node 22. Headless Chrome for Testing 159 with `--disable-gpu`.
- **Throttle.** DevTools CPU throttling (`Emulation.setCPUThrottlingRate`) at 1x, 4x and 6x.
- **What ran.** A prototype page (in the session scratchpad, not in the repo) loaded the real `next/tokens.css`,
  `kit.css`, `sheets/sheets.css` and `desk.css`, the real `words.js`, `icons.js` and `kit.js`, and the §11 stylesheet.
  It drew this spec's markup.
- **Fixture.** 164 people (107 drivers, 57 conductors) by 31 nights. Each night was On duty 70%, Off 19%, Leave 5%,
  Absent 4.5% and To settle 1.5%, and every 37th person had 9 nights not recorded. The night had 3 items and 164
  people in four groups.
- **Not stage 3's code.** No model was built from stored marks.
- **What a draw is.** From building the HTML string to the next frame (`requestAnimationFrame`, then a task). Layout is
  forced in between and timed on its own.
- **Reported.** The fastest and the median of 5 draws at 4x and 6x (9 at 1x), after one warm-up draw. Scrolling was 60
  steps of 600px each at 6x, timed from setting `scrollTop` to the next frame.
- **Not measured.** None of this was measured on an office PC or on Chrome 109. 6x stands in for a Core 2 Duo, and that
  is an assumption.

| Draw, to the next frame (ms) | 1x fastest / median | 4x fastest / median | 6x fastest / median |
|---|---|---|---|
| The month, 360px phone | 19.8 / 20.2 | 64.4 / 74.7 | 112.1 / 121.2 |
| The month, 600px sheet | 20.1 / 20.4 | 63.0 / 73.1 | 93.6 / 100.6 |
| The month, desk 1366 (746px pane) | 17.1 / 21.4 | 75.2 / 86.3 | 121.5 / 123.8 |
| The month, desk 1280 (660px pane) | 17.8 / 21.5 | 76.5 / 82.7 | 114.4 / 124.5 |
| The night, 360px phone | 19.8 / 20.0 | 75.3 / 78.8 | 121.8 / 132.7 |
| The night, 600px sheet | 19.1 / 21.3 | 75.0 / 78.3 | 118.8 / 134.9 |
| The night, desk 1366 / 1280 | not run | not run | 132.2 / 157.1 and 129.7 / 155.2 |
| A person's month, phone / 600px / desk 1366 / desk 1280 | 17.5 / 17.8 (phone) | 20.7 / 21.5 (phone) | 25.9 / 28.4, 27.5 / 30.4, 31.7 / 34.2, 34.2 / 38.0 |

| Scrolling the month at 6x, one 600px step to the next frame (ms) | fastest | median | 90th percentile | slowest |
|---|---|---|---|---|
| 360px phone | 13.2 | 22.0 | 40.4 | 66.6 |
| Desk 1366 | 20.6 | 39.3 | 53.5 | 81.9 |

**What the numbers decided.**
- **The first design drew a month row as 31 cells.** At 6x the month took 282-314ms to the frame on a phone, 580-607ms
  in a 600px sheet with letters in the cells, and 659-788ms on the desk.
- **Two changes brought it down.** One gradient strip per row, and `content-visibility: auto` on the rows. Together
  they took the 6x medians to 75ms (phone) and 100ms (desk) in an early variant run, and to the figures above in the
  final one. Neither change alone was enough: `content-visibility` alone gave 90 / 188ms, and the gradient alone
  148 / 192ms.
- **Letters were dropped from the strip.** They are in the totals, a person's month and the file.
- **`DECISIONS.md` §9's desk placeholder** is 200 rows in 250ms. The month draws 164 rows of 31 nights in 112-125ms
  at 6x.

**Budgets.** Each is a stage-3 browser test on the fleet fixture at 6x, taking the fastest of five runs, as the diesel
calendar does. They are placeholders until the first measurement on an office PC replaces them.

| # | From, to | Budget | Measured here, 6x fastest |
|---|---|---|---|
| B1 | A month tapped or stepped, to its 164 rows drawn (the model already built) | 150 ms | 93.6-121.5 |
| B2 | A night opened or stepped, to drawn with 164 people and 3 items | 200 ms | 118.8-132.2 |
| B3 | A person's month opened over the month: less an empty sheet opened the same way, and whole (B3 below) | 50 ms over the empty sheet, and 150 ms whole | Over: 22.3-90.5. Whole: 120.4-191.8. Missed in 3 of 5 runs (B3 below) |
| B4 | Scrolling the month, a 600px step to the next frame, 90th percentile | 60 ms | 40.4 (phone), 53.5 (desk) |
| B5 | An answer tapped, to its card starting to fade (the local write and the in-place updates) | 100 ms | Not run |
| B6 | The seat picker's "Why?" drawn | 50 ms | Not run (three rows) |
| B7 | The month model built from a year of stored marks (about 60,000), for one month | 50 ms | Not run: the store is stage 3's. The UX doc requires the month measured "with a full year of stored nights" |
| B8 | What the duty nights row adds to opening the person sheet (B8 below) | Median of 24 paired differences at most 5 ms | 3.8 and 7.3 (24 pairs), 6.4 (96 pairs): at the budget, red on some runs |

**B3 and B8, corrected 27 Dec.** Both figures below are from Chrome 109 at 6x on this Xeon, load 0.3-0.8, not from an
office PC.

**B3.**
- **Method.** The person's month is opened by a tap on his row in the 164-row month, fastest of five after a warm-up.
  Then the sheet function is swapped for one that returns an empty body, and the same row is tapped the same way, fastest
  of five: the same handler, `App.sheet` and kit. Both conditions must hold: his month less the empty sheet at most
  50 ms, and his month at most 150 ms, so that a slower kit still turns the check red. All three figures are printed.
- **Reason.** The 50 ms first set here came from a prototype page without the kit (25.9 ms above). Over the real app no
  sheet can meet it: the kit opening an empty sheet over the month takes 98-112 ms, mostly the month underneath being
  restyled when it is made inert, and the sheet machinery.
- **Figures** (his month / empty sheet / over it, five runs on one tree): 191.8 / 101.3 / 90.5, 137.8 / 98.9 / 38.9,
  191.6 / 111.3 / 80.3, 172.7 / 111.8 / 60.9, 120.4 / 98.1 / 22.3. **Not reliably met.** Two runs passed both
  conditions and three failed both.

**B8.**
- **Method.** 24 pairs after a warm-up pair, each pair one opening with the row and one without, one after the other,
  the first of the pair alternating. The median of (with less without) is judged, at most 5 ms, one-sided. The median,
  fastest and slowest difference are printed.
- **Reason.** The check took the absolute difference of two fastest-of-five figures whose runs swing 72-133 ms. It went
  red at 7.4 and 8.1 ms when the sheet with the row was the faster, and green at 0.1, on the same tree.
- **Figures.** Medians of 3.0 (an earlier probe), 3.8 and 7.3 ms over 24 pairs, and 6.4 ms over 96 pairs. Single
  differences ran from -21 to +34 ms (24 pairs) and -44 to +67 ms (96). The row costs about what the budget allows, and
  24 pairs do not settle which side of it.

---

## 16. Checks stage 3 adds
Each check must go red when the thing it covers is broken. "Red by" says how to break it to see that.

| # | Check | Red by |
|---|---|---|
| C1 | `scripts/check-css-floor.sh` over `hazri.css`. `hazri.css` is also added to the house file test that rejects hex, `rgba()` and `inset` outside `tokens.css` (`test_next_floor.js`). | Floor: nesting `.hz-a:active` inside `.hz-a`. File test: `inset: 0` in `.hz-mrow::before`. Each turns its own check red. |
| C2 | `test_next_caps.js` finds the new controls. As the office and as a driver: no Tonight row, no People row, no person sheet group, no Inbox row, and `hazriNight` opened directly shows `shNoOpen`. Without `hazriClose`: no Close footer. | Taking `cap` off a slot entry, or `hazriClose` off the footer |
| C3 | Every `hz` word has `en` and `hi` and no emoji (the repo's word test), and no `hz` word contains `!` (a line added to that test) | Dropping a `hi`; adding `!` to `hzSettled` |
| C4 | B1-B8 at 6x on the fleet fixture | B1: removing `content-visibility` from `.hz-mrow` (`NEXTHZS_BREAK=cv`). B4: work added at each scroll (`NEXTHZS_BREAK=slow`); without `content-visibility` B4 gets faster, so that does not turn it red. |
| C5 | Hindi and English at 360x740, in a 600px sheet at 1366x768, and on the desk at 1366x768 and 1280x720. For every text element of all six sheets, the seat question, the Close dialog and the footers: `scrollWidth <= clientWidth + 1`, and nothing scrolls sideways. | Removing `sh-wrap` from a night row's sub |
| C6 | Tonight's row, then the night, then a person, then "Put somebody on his seat": at most two `.k-sheet:not(.k-page)` exist, and only the top entry takes taps. Back returns to the person's night as it was, though a minute has turned while the seat picker was open. | Opening the seat picker without `page`; the board of a night still running said at the minute it is drawn |
| C7 | The seat question is asked on take-off and on picking a name for a held seat, for a bus on tonight's list. It is not asked for a bus not on the list, an empty seat, `args.why`, or a reader without `hazri`. | Dropping the running test |
| C8 | "Did not come" writes Absent for tonight and takes him off. Picking a name for a held seat leaves the old holder on no seat: not Driver 2, not overflow. | Calling `fillSeat` without `emptySeat` |
| C9 | Seating a man marked Absent tonight writes On duty by the seater. His Absent mark stays in the night's history. | Skipping `markSeated` |
| C10 | Answering an item: its card gets `.sh-gone`, is removed within 300ms, the counts and chips change in place (the search box keeps its text and focus), and focus is on the next card's first answer. | A full `ctx.redraw()` on answer (the search loses its text) |
| C11 | An ended night: a mark row only chooses. Save is `aria-disabled` until a different mark and a reason. A tap on it then writes the reason. | Writing on the mark row's tap |
| C12 | A closed month: a supervisor sees no mark rows and no answers enabled; the owner sees them and Save needs a reason. | Gating the rows on `hazri` instead of `hazriClose` |
| C13 | The owner's Close with an item open reads `hzSettleFirst` and opens the oldest night. With none open, the dialog appears, and after ok the state line is green. | Drawing Close whatever the count |
| C14 | The CSV: it starts with the BOM; CRLF lines; the three head lines; one line per person, by name; the key line. A night with an open item reads `D?`. A name `=1+1` is written `'=1+1`. No ten-digit run appears in the file. | Writing the phone number column, or dropping the apostrophe guard |
| C15 | Send is `aria-disabled` in an open month and for a shared number. In a closed month it opens `https://wa.me/91` plus 10 digits, and the text holds both blocks. On the desk the clipboard holds the same text. | Sending in an open month |
| C16 | The Inbox row appears at 09:00 IST the morning after a night that ended with an item open, never before. It has no "put away". It is gone once the item is answered. | Building the row with `was` |
| C17 | `stripStyle` for a 31-night fixture gives two layers of 62 stops each. Night 14 of a fixture with `absent` there has `var(--red)` between 41.935% and `calc(45.161% - 1px)`. | Dropping the 1px gap |
| C18 | Below 600px `.hz-scale` computes `display: none`; from 600px it is `grid`. `.hz-head` computes `position: sticky`, and after scrolling 3,000px its top equals the body's top. | Removing the 600px `.hz-scale` rule |
| C19 | Reduced motion: `.hz-in` has no animation, and `.hz-a:active` has no transform. | Deleting the reduced-motion block |
| C20 | Person sheet: a crew record shows no "Days in"; a garage-login record does. The duty nights row shows only with `hazri`, and its figure equals the month's On duty total for him. | Leaving `n4FlAttendance` unconditional |
| C21 | Keyboard only, on the desk: open the month, Tab to a row, Enter, Tab to a night, Enter, choose a mark, type a reason, Save, and land on the person's night with the new mark. | Dropping the focus restore after a redraw |

---

## 17. What a builder must not change, and what they may

**Must not change**
- **Paths.** Never more than two sheets on screen. `hazriPerson` is a page when it would be a third. Pickers inside a
  sheet use `pickInto`, never `Kit.picker`.
- **No confirm step**, anywhere. One tap answers an item. A night that ends stores itself.
- **Answers.** The proposed one first. Both look the same. "Counted for now" says which counts.
- **The seat picker's question.** Three answers in this order. Asked only for a bus on tonight's list. Drawn in place,
  never as another sheet. The holder is taken off before the new man is seated.
- **Reasons.** No reason before the night ends. A reason, and Save, after it. A closed month changes for the owner
  alone.
- **The month.** One gradient strip per row, `content-visibility: auto` on rows, the intrinsic sizes, the sticky
  head, the scale hidden below 600px, totals in four 32px columns, and rows sorted by name.
- **Colours of the marks**: On duty `--ink`, Off `--fill-hover`, Leave `--blue`, Absent `--red`, To settle `--amber`,
  not recorded a `--chevron` dash. Never green for On duty (§1.3).
- **What is never shown**:
  - money, salary or Aadhaar anywhere;
  - phone numbers written out, except on the desk's Call row (§6.1 item 8);
  - departure times, lateness or selfie check-ins;
  - garage staff;
  - other people's photos on a person's night.
- **The file.** English, the letters and the key as in §8.4, the formula guard, and no numbers, reasons or names of
  markers.
- **WhatsApp.** Offered only for a closed month and a number that is his alone. It writes nothing.
- **No animation** on night or month changes, the strip, counts, search, chips, pages or scrolling. No smooth scroll.
- **Words.** The English copy as written; no exclamation marks; no emoji.
- **CSS.** Tokens only. No hex or `rgba()` outside `tokens.css`. Hover only inside the media query. No `inset`
  shorthand.

**May change**
- Internal names (functions, element ids, and classes inside the `hz` prefix) and how `hazri.js` is laid out.
- Line heights, by up to 2px, if the Hindi check (C5) needs it. The intrinsic sizes then follow the measured rows.
- The Hindi wording, with a fluent reader, without a new stage 2.
- The order of items inside "To settle", as long as the unset-list question comes first.
- The arrows' icon size, between 16px and 18px.
- How the month model is built and cached, as long as B1, B4 and B7 hold.

---

## 18. Decisions stage 1 left open (for the UX doc)

| # | Decision | Why |
|---|---|---|
| D1 | One module, `next/sheets/hazri.js` (`NextHazri`, words `hz`), with `hazri.css`. Six sheets: `hazriNight`, `hazriPerson`, `hazriMonth`, `hazriPersonMonth`, `hazriBus` and `hazriRan`. | The UX named four screens. "Choose who was on it" and an unset list each need a place to choose in. |
| D2 | Hindi for the marks: ड्यूटी पर, खाली, अवकाश, ग़ैरहाज़िर. Month letters D O L A and ड ख अ ग. (27 Dec: Leave was छुट्टी here; the owner's rule of 22 Dec, test_next_me.js, keeps that word off every screen of next/, so Leave is अवकाश.) | The UX asked for two words that cannot be read as each other, and four distinct letters (§14). |
| D3 | On duty is black (`--ink`), not green. Absent is red, Leave blue, Off light grey, To settle amber. Not recorded is a thin dash, never a colour. | Red against green fails for colour-blind readers. Not recorded must never look like Off or Absent (UX §5 row 15). |
| D4 | The month draws each person's nights as one colour strip, with the totals beside it. Night numbers show from 600px only. | The 31-cell version was 3 to 6 times slower at 6x (§15). On a phone the numbers read as part of the letter columns. |
| D5 | Both answers on an item card look the same. The proposed one is first, and "Counted for now: …" names it. | A black first answer would be tapped without being read. |
| D6 | An ended night with an unset list is an item card at the top: "Yes, all 38 ran", or "Choose which ran". | The UX says it "asks one thing first". One tap for the usual answer. |
| D7 | Leave writes this night at once. "Leave until" then offers the next 6 nights as chips, plus Other date (up to 60 nights ahead). A shorter end removes later hand Leave marks. | The UX's 2 taps for "until 29 Dec", with no form. |
| D8 | Before a night ends, a mark row writes on tap. After it ends, the row only chooses; a reason field and "Save the change" follow. | The UX asks a reason only after the night ends. A tap that writes cannot also wait for a reason. |
| D9 | Download is a row near the top of the month, not a footer button. The footer holds Close, for the owner only. | Two pills side by side do not fit 316px in Hindi. A row at the bottom would be behind 164 rows. |
| D10 | The CSV letters D, O, L, A; `-` not recorded; blank not ended; `?` added for an open item. It has head lines and a key line, and a formula guard on names. | The UX gave the content, not the letters or the open-item rule. |
| D11 | The WhatsApp message carries Hindi then English, built with a new `W.tIn`. On the desk it is also copied to the clipboard. | The sender's app language is not the crew member's. WhatsApp Web on Chrome 109 is unknown (UX §6). |
| D12 | Call on the desk shows the number as text, since a desk cannot dial (`suppliers.js` `dials`). | The UX's Call is a phone's dialler. |
| D13 | Arrows step one night or one month. They stop at the first recorded night and at tonight or the current month. | The UX names the month before and after for a person's month; the night needs the same. |
| D14 | Tonight's row sits in a new slot, `tonightTop`, above the search, in every Tonight state but loading. | An open item on an earlier night must be seen even when tonight's list is unset. |
| D15 | The person sheet gets a "Hazri" group with "Duty nights in December" (new slot `personHazri`). "Days in" stays only for garage-login records. | The UX says it replaces "Days in" for crew, for those with `hazri`. |
| D16 | The Inbox row's right is the hours since the oldest open night ended. | The Inbox ranks by age; it says how stale the night is. |
| D17 | Seat question order: the mark is written first, then the seat changes. The toast joins both. | A no-show stays recorded even if a seat write fails, and the night then shows the truth as an item. |
| D18 | In the free list, men marked Absent or Leave tonight are sorted last, with a sub line. Picking one writes On duty. | The UX's "He came after all", without hiding them. |
| D19 | Groups in a night run On duty, Leave, Absent, Off, sorted by name. Off has no sub line. A person who is an item carries a "To settle" badge in his counted group. | The UX's order. Off needs no explanation. |
| D20 | On a night still running, an On duty proposal reads "board now", and a person's night says it is read again at the gate check or at 06:00. | The proposal moves until the board is read. Saying so stops "why did it change?". |
| D21 | The night's foot links to the month, opened as a page. | UX §3.7: the crew manager reaches the month from tonight's hazri. |
| D22 | A late mark in a closed month is a group on the owner's month, with a card on the person's night: "Leave it as stored" or "Take it", and taking it needs a reason. | The UX says "to take or leave". A change to a closed month always has a reason. |
| D23 | Download and Close are disabled with no signal and while the first copy arrives. | A salary file or a close from a stale copy is worse than a short wait. |
| D24 | Close waits for the server's answer, not the local write. | The server refuses Close with an item open; the screen must not show "closed" first. |
| D25 | A month row's sub is the role and the bus he holds now. A person's month shows the bus per night. | The month is about people. Each night's bus is one tap away. |

---

## 19. Owner answers that would change this spec

- **Q11, if return nights are not on the list (the blocker).** There are two ways forward.
  - **"The office ticks return nights."** No change here. It is the default this spec is built on. The office's habit
    is the risk, and UX §7's "hand marks per night" measure shows it within a week.
  - **"A rule for a bus away on a round trip."** This is a new proposal rule (the crew of a bus that went out on the
    outbound night, and is due back, are On duty on the return night), or a new item kind. Either way it is the night's
    model and one more row in §5.2's table:
    - a head, why words, two answers, and words in English and Hindi;
    - possibly a third bus count, "4 buses away on a round trip";
    - possibly a sub line, "RJ14 PA 1023 · Driver 1 · away on a round trip".

    The marks, the month, the file and every control stay. This part is a short stage 2 addendum once the rule is
    written with the owner.
- **Q1, Q4** (who marks, who closes): capability rows only.
- **Q2** (the office reads the month): it needs a capability that reads without marking. The office then gets the
  People row and the month with no Close, and a night with no answers or mark rows. A short addendum.
- **Q3** (crew see their own month): a section of Me, not specified here. It would reuse §9's layout without Send.
- **Q5** (no conductors): the Drivers and Conductors chips go.
- **Q6** (a selfie counts): a line on a person's night ("Checked in at 19:40") and a proposal rule.
- **Q7** (leave from Me): a new sheet on Me and an answer place on Tonight, with their own stage 2.
- **Q8, Q9:** nothing here.
- **Q10** (another night end): the constant `{t}` in the words. No word changes.
- **Q12** (another Inbox time): the constant in I1.
- **Q13** (Standby): a fifth mark, with its own colour (`--purple`, a token that exists), letter, tile, chip and mark
  row, and a quick way to mark the night's spares. That last part needs its own stage 2.
