# Crew hazri: the frontend cut

**Stage 3, client side. Slug: `crew-hazri`. This is the cut, not the build.**
Written 2026-12-26. Inputs: `docs/v2/plan/crew-hazri-ux.md` and `docs/v2/plan/crew-hazri-ui.md` (both final for this
build, per the thread lead), and the code the feature lands on, read for this cut on the working tree at 99f77c3.
Precedent for the shape: `insurance-tracker-frontend-slices.md`, `outside-repair-frontend-slices.md`.

**The backend contract is `docs/v2/plan/crew-hazri-contract.md`, written in parallel by the backend lead. It did not
exist when this cut was written.** §2.7 lists what the client needs it to answer. Store names, record fields, the close
path and the stored-night shape below are the client's requirements, not decisions: **wherever the contract names
something differently, the contract wins**, and only slice HZ1 reads a field of a hazri record, so a difference lands in
one file.

This session dispatches no builder and writes no screen. **Builders run no git command**: eight of them share one tree
and the integrator commits. The backend owns `sync_server.py`, `v2_perms.py`, the server tests and `v2/caps.js`; this
cut owns `next/**` and the `test_next_*` files named below, and no file is listed by both.

---

## 0. What decides the cut

### 0.1 One module in the spec, seven files in the build
UI §1.1 and D1 put all six sheets, the rules and the seat question in one module, `next/sheets/hazri.js`. Six builders
cannot share one file, so the module is split along the spec's own seams. UI §17 allows it ("Internal names ... and how
`hazri.js` is laid out" may change). The split:

| File | Global | What is in it | Slice |
|---|---|---|---|
| `next/sheets/hazri.js` | `NextHazri` | The night boundary, the one proposal function, the night and month models, every read of a hazri record, every write | HZ1 |
| `next/sheets/hazriui.js` | `NextHazriUi` | What two or more sheets draw: mark words and tones, the bar, state line and note, the item card and its answering, the seat question (`askWhy`) | HZ2 |
| `next/sheets/hazri.css` | (styles) | UI §11, as written | HZ2 |
| `next/sheets/hazrinight.js` | `NextHazriNight` | `hazriNight`, `hazriBus`, `hazriRan`, and Tonight's Hazri row (`tonightTop` entry) | HZ4 |
| `next/sheets/hazriperson.js` | `NextHazriPerson` | `hazriPerson` | HZ5 |
| `next/sheets/hazrimonth.js` | `NextHazriMonth` | `hazriMonth`, the file, Close, the strip, People's row (`peopleTop` entry) | HZ6 |
| `next/sheets/hazripersonmonth.js` | `NextHazriPersonMonth` | `hazriPersonMonth`, Send, the person sheet's row (`personHazri` entry) | HZ7 |

### 0.2 One rule, one place
The thread lead's instruction for Q11: **every proposal rule is in one server function and one client mirror**, so a
later "bus away on a round trip" rule is one added clause. On the client that is the contract's mirror,
`NextHazri.rules` (contract §13: `rules.propose(inp)` and `rules.settle(stored, entries, month, now)`, held to the
server's `hazri_rules` by the shared `hazri_vectors.json`). `NextHazri.propose(cache, date, now)` (HZ1) only gathers
the contract's §6 input from the cache and calls `api.rules.propose`. Nothing else in `next/` decides a mark. To make
that checkable:
- `night()`, `month()`, `personMonth()` and `open()` reach the rules only through `api.propose` and `api.rules.settle`,
  looked up at call time, so a test can replace them and watch all four follow.
- **No file but `next/sheets/hazri.js` reads a field of a hazri record, a gate check or a seat to decide a mark.** The
  screens get everything from `NextHazri.*`. HZ1's test greps every other `next/sheets/hazri*.js` for the hazri store
  names and for `gatechecks`, and goes red on a hit.

### 0.3 Where this cut departs from the UI spec, and why
| # | The spec says | The cut does | Why |
|---|---|---|---|
| X1 | One module (D1) | Seven files (§0.1) | Two builders never edit one file. §17 allows the layout. |
| X2 | `NextHazri.askWhy` (§2.6, §10) | `NextHazriUi.askWhy`, same signature | It is drawing, and HZ2 owns the drawing primitives. Tonight (HZ3) calls it. |
| X3 | T6: Tonight exports `dateLine`, the hazri writes through it | The one night name is `NextHazri.nightName(date)` (HZ1). Tonight's `dateLine` calls it when `NextHazri` is loaded and keeps its own body only when it is not. `dateLine` is still exported (T6). HZ3's check holds the two equal in both languages. | Tonight is order 2. The six sheets cannot consume a same-order export. A dependency on the lower order keeps one function. |
| X4 | C1: add `hazri.css` to `test_next_floor.js` | HZ2's own test holds `hazri.css` to no hex, no `rgba()`, no `inset`, and runs `scripts/check-css-floor.sh` on it. `test_next_kit.js` already walks every `next/**/*.css` for hex and `rgba()`. | `test_next_floor.js` is the Tonight slice's file (it tests `tonight.js`). That is the `test_next_dieselcal.js` precedent. |
| X5 | I1: `stores: NextHazri.STORES` | `get stores() { ... }`, read at call time | `inbox.js` loads before the sheets. At load, `NextHazri` is undefined. Precedent: the insurance kinds' getters in the same table. |
| X6 | (unstated) | The Inbox row's words `hzInbox`, `hzInboxOne`, `hzInboxMany` are registered in `inbox.js` | Node suites load `inbox.js` without the sheets. |
| X7 | (unstated) | Each sheet registers an `adPl_<sheet>` label (§2.6) | `test_next_s10.js` 6f: every sheet in the registry has one, in both languages. |
| X8 | §2.6 surface | Adds `personMonth`, `history`, `busChoices`, `freeOn`, `ranCandidates`, `ownNumber`, `answer`, `writeLeave`, `setRan`, `close`, `leaveAsStored` | B8 (the person sheet cannot afford the whole month), and §0.2 (no screen reads the stores itself). |
| X9 | Each budget "a stage-3 browser test" (§15) | All of B1-B8 are in one slice (HZ8), on one fleet-size fixture | It is one fixture and one throttle harness. The house's load guard applies: fastest of five, "not judged" at load 6 or more (`test_next_changelog_browser.js`). |
| X10 | (unstated) | New browser suites take **no** `PORT_VARS` entry. They run on a port the system picks (`v2_browser_kit.js` with `<PREFIX>_PORT` unset, i.e. 0). | `scripts/run-tests.py` `PORT_VARS` holds 62 suites, and a block holds 63. Two more would stop every run. Widening the block is not this feature's to do. |

### 0.4 The layering
```
order 0   (backend)  the capability rows, the stores, the server rules           -- the backend lead's cut
order 1   HZ1 NextHazri: night, proposal, models, writes     HZ2 NextHazriUi + hazri.css + W.tIn
order 2   HZ3 Tonight + Inbox   HZ4 the night   HZ5 a person's night   HZ6 the month   HZ7 a person's month + person sheet
order 3   HZ8 the paths and the budgets, on the assembled whole
```
A slice consumes only names from a lower order. The order-2 slices never call each other's code. They meet only through
`ctx.open(<sheet name>, <args>)`, with the names and arguments pinned in §2.4. HZ2 consumes no code of HZ1, only the
shape of an item (§2.1, "Item"), and HZ1's `answer` is handed to it by the host.

---

## 1. The table

`✱` = new file (each new `next/` file already exists as a stub, wired into `index.html` and `sw.js`: §4). Every file
appears in exactly one row (checked in §3). A slice owns an existing test file only where this feature changes one of its
assertions on purpose. `scripts/run-tests.py` is the reviewer's check that nothing was weakened instead.

| Order | Slice | Model | Files it owns | Exports | Consumes | The check that proves it works |
|---|---|---|---|---|---|---|
| **1** | **HZ1: the night, the proposal and the marks** | opus | `next/sheets/hazri.js` ✱, `next/sheets/changelog.js` (THINGS / FIELDS rows for the hazri stores only), `test_next_hazri_model.js` ✱, `test_next_changelog.js` (its `GIVEN` keys only, if a logged field needs one) | `NextHazri.*`, verbatim in §2.1 | Contract: the hazri stores, the stored night, the gate reading, the close path (§2.7). `Seats.of` (`v2/seats.js`), `Night` (`v2/night.js`), `Sync.pendingIds`, `ctx.write`/`ctx.rows` | `test_next_hazri_model.js`. **Boundary:** `nightOf` at 00:30 and 05:59 IST on the 27th gives the 26th, and 06:00 gives the 27th. **Rules:** each row of UX §3.1 and each item kind of its table, under its condition and only then: an overflow man is an item; a man taken off with no "Why?" whose seat went to another is Off; Absent, then seated again by the seater, is On duty; a man moved from a held bus to a released one is On duty once, on the released one; two different marks both kept, with the later one proposed first; a late differing mark is a `late` item; an unset list is the first item. **One function:** replacing `NextHazri.propose` changes `night`, `month`, `personMonth` and `open`. **Grep:** no other `next/sheets/hazri*.js` names a hazri store or `gatechecks`. **Also:** `ownNumber` matches on the last 10 digits and names the second record; `personMonth` equals `month().people[i]`; an open item counts under its counted-for-now mark. **Break it:** `END_HOUR = 0`, and the boundary goes red; count the overflow as seated, and the rules go red. |
| **1** | **HZ2: what the sheets share, the stylesheet, `W.tIn`** | sonnet | `next/sheets/hazriui.js` ✱, `next/sheets/hazri.css` ✱, `next/words.js` (`W.tIn` only), `test_next_hazri_ui.js` ✱, `test_next_hazri_ui_browser.js` ✱ (if it needs a page) | `NextHazriUi.*` and `W.tIn`, verbatim in §2.2-§2.3; the `hz-` class contract of UI §11 | The `Item` shape (§2.1). `Kit.*`, `Icon`, `W`, `ctx.arriving` | **C1:** `check-css-floor.sh` passes on `hazri.css` and fails with `.hz-a:active` nested; no hex, no `rgba()`, no `inset`, and `inset: 0` added turns it red; every `var()` is a token in `tokens.css` (bar `--n`); every selector of UI §11 is in the file. **C3** for its 70 ids, plus no `!`. **W1:** `W.tIn('hi', id)` gives Hindi while the language is English; `''` Hindi gives English. `itemCard` for all nine kinds: proposed answer first, "Counted for now" naming it, no `<small>` without a sub line, and both answers `aria-disabled` with the right `data-why` for `wait` and `closed`. `madeSub`'s three cases. `askWhy`'s three rows in order. `answerItem`: disabled at once, `.sh-gone` at resolve, enabled again with `shNotSaved` on reject. **Break it:** swap the answer order, and it goes red. |
| **2** | **HZ3: the night on the screens that exist (Tonight, the seat picker, the Inbox)** | opus | `next/screens/tonight.js`, `next/screens/inbox.js`, `test_next_floor.js`, `test_next_gate.js`, `test_next_s9.js` (the list at :549 only), `test_next_away.js` (only an assertion this changes), `test_next_hazri_tonight.js` ✱, `test_next_hazri_tonight_browser.js` ✱ | `NextTonight.dateLine` (T6); `seatPicker` takes `{ busId, seat, why?, page?, backAs? }` (§2.4); slot host `tonightTop`; Inbox kind `hazri` | HZ1 (`nightOf`, `nightName`, `markOf`, `markSeated`, `write`, `open`, `nightBounds`, `END_HOUR`, `INBOX_HOUR`, `STORES`); HZ2 (`askWhy`) | **C7:** the question is asked on Take off and on picking a name for a held seat of a bus on tonight's list. It is not asked off the list, for an empty seat, with `args.why`, or without `hazri`. **C8:** "Did not come" writes Absent and takes him off; picking a name for a held seat leaves the old holder on no seat (not Driver 2, not the overflow). **C9:** seating a man marked Absent writes On duty by the seater, and the Absent stays in history. **C16:** the Inbox row appears at 09:00 IST the morning after, and not at 08:59; it has no put-away; it goes when the item is answered. **Boundary:** at 00:30 Tonight shows the evening's date line and board; a bus ticked at 00:30 is written to the evening's `nl-`; a gate check started at 01:00 is not tonight's the next evening; `dateLine(d) === NextHazri.nightName(d)` in both languages. **C5** for the seat question. **C2:** no Inbox row for office or driver. **Break it:** call `fillSeat` without `emptySeat` (C8 goes red); drop the running test (C7 goes red). |
| **2** | **HZ4: the night (`hazriNight`, `hazriBus`, `hazriRan`, Tonight's row)** | opus | `next/sheets/hazrinight.js` ✱, `test_next_hazri_night.js` ✱, `test_next_hazri_night_browser.js` ✱ | Sheets `hazriNight`, `hazriBus`, `hazriRan`; the `tonightTop` entry | HZ1 (`night`, `open`, `answer`, `setRan`, `freeOn`, `ranCandidates`, `nightOf`); HZ2 (`itemCard`, `answerItem`, `bar`, `stateLine`, `note`, `state`, `markWord`, `badge`, `clock`, `madeSub`); `NextJob.pickInto`, `NextFleet.faceOf` | **C10:** an answered card gets `.sh-gone` and is gone within 300 ms; the counts, chips and his row change in place; the search keeps its text and focus; focus is on the next card's first answer. **States** of UI §5.5, each drawn: loading is a skeleton with no search; arriving disables answers with `hzWaitArrive`; not on the phone; before the hazri began; nobody on it; singular words at one. "Choose who was on it" opens `hazriBus`, and Save writes On duty for each chosen person and settles the item. **C5** for the three sheets. **C2:** no Tonight row for office or driver; `hazriNight` opened without `hazri` shows `shNoOpen` and nothing else. **Break it:** a full `ctx.redraw()` on answer (C10 goes red). |
| **2** | **HZ5: a person's night (`hazriPerson`)** | opus | `next/sheets/hazriperson.js` ✱, `test_next_hazri_person.js` ✱, `test_next_hazri_person_browser.js` ✱ | Sheet `hazriPerson` | HZ1 (`night`, `history`, `busChoices`, `ownNumber`, `write`, `writeLeave`, `answer`, `leaveAsStored`); HZ2 (`itemCard`, `answerItem`, `markWord`, `toneClass`, `madeSub`, `dials`, `note`, `state`, `clock`, `dayShort`); `NextJob.pickInto`; `NextFleet.faceOf`; `Kit.pic` | **C11:** on an ended night a mark row only chooses; Save is `aria-disabled` until a different mark and a reason exist; Save then writes the reason. **C12:** in a closed month a supervisor sees no mark rows and no enabled answer; the owner sees them, and Save needs a reason. Before the end: a tap writes at once; Leave draws "Leave until" and a later chip writes each night; a shorter end clears the later hand Leave marks. On duty asks for the bus, then the seat for a driver. "Put somebody on his seat" opens `seatPicker` with `{ busId, seat, why, page: true, backAs }`. Call: `tel:+91` + 10 digits on a phone, the number as text on the desk, `hzShared` for a shared number, `hzNoNumber` for none. The late card is for the owner only. Not on the hazri that night gives `hzNotOnNight`. **C5.** **Break it:** write on the mark row's tap after the end (C11 goes red); gate the rows on `hazri` (C12 goes red). |
| **2** | **HZ6: the month (`hazriMonth`), the file, Close, People's row** | sonnet | `next/sheets/hazrimonth.js` ✱, `test_next_hazri_month.js` ✱, `test_next_hazri_month_browser.js` ✱ | Sheet `hazriMonth` (`hazri`, `hazriClose`); `NextHazriMonth.stripStyle`, `NextHazriMonth.csv` (for tests); the `peopleTop` entry | HZ1 (`month`, `open`, `close`, `monthOf`); HZ2 (`bar`, `stateLine`, `note`, `state`, `monthName`, `markWord`); `W.tIn` (HZ2) | **C13:** with an item open the owner's footer reads `hzSettleFirst` and opens the oldest night; with none, the dialog appears, and after OK the state line is green. **C14:** the file starts with the BOM, uses CRLF, has the three head lines, one line per person by name and the key line; `D?` for an open item; `'=1+1` for a name `=1+1`; no ten-digit run anywhere. **C17:** 31 nights give two layers of 62 stops; night 14 `absent` is `var(--red)` between 41.935% and `calc(45.161% - 1px)`. **C18:** `.hz-scale` is `none` below 600px and `grid` from 600px; `.hz-head` is sticky, and its top equals the body's top after 3,000px of scroll. **C2:** no People row for office; no Close footer without `hazriClose`. **C5.** **Break it:** drop the 1 px gap (C17 goes red); draw Close whatever the count (C13 goes red); drop the apostrophe guard (C14 goes red). |
| **2** | **HZ7: a person's month (`hazriPersonMonth`), Send, the person sheet** | sonnet | `next/sheets/hazripersonmonth.js` ✱, `next/screens/fleet.js` (F1, F2 only), `test_next_hazri_personmonth.js` ✱, `test_next_hazri_personmonth_browser.js` ✱ | Sheet `hazriPersonMonth`; slot host `personHazri` and its entry; `NextHazriPersonMonth.message` (for tests) | HZ1 (`personMonth`, `ownNumber`, `onHazri`, `monthOf`); HZ2 (`bar`, `stateLine`, `note`, `state`, `badge`, `monthName`, `dayShort`, `dials`); `W.tIn` | **C15:** Send is `aria-disabled` in an open month and for a shared number; in a closed month it opens `https://wa.me/91` + 10 digits, and the text holds both blocks; on the desk the clipboard holds the same text. **C20:** a crew record's person sheet has no "Days in" and a garage-login record's does; the duty nights row shows only with `hazri`, and its figure equals the month's On duty total for him. A run of not-recorded nights is one muted row; a man who left gets `hzLeftOn`. **C5.** **Break it:** leave `n4FlAttendance` unconditional (C20 goes red); send in an open month (C15 goes red). |
| **3** | **HZ8: the ways through and the budgets** | opus | `test_next_hazri_paths_browser.js` ✱, `test_next_hazri_speed_browser.js` ✱ | nothing | Everything above, assembled | **C6:** Tonight's row, then the night, then a person, then "Put somebody on his seat": never more than two `.k-sheet:not(.k-page)`, only the top takes taps, and Back returns to the person's night as it was. **C21:** on the desk, by keyboard alone, month, then a row, then a night, then a mark, then a reason, then Save, landing on the person's night with the new mark. **C19:** under reduced motion `.hz-in` has no animation and `.hz-a:active` has no transform. **C4:** B1-B8 at 6x on 164 people (107 drivers, 57 conductors) with a year of stored nights (about 60,000 marks), fastest of five, "not judged" at load 6 or more, every figure printed with the machine named. **Break it:** open the seat picker without `page` (C6 goes red); remove `content-visibility` from `.hz-mrow` (B1, B4 go red). |

**8 slices, 32 files, each in exactly one row** (§3).

### 1.1 Who runs on which model
- **opus: HZ1, HZ3, HZ4, HZ5, HZ8.** HZ1 holds every rule and must mirror a contract written in parallel. HZ3 changes
  three live paths at the pump: the seat picker, the night boundary and the gate check's night. HZ4 does the in-place
  answer updates and the focus. HZ5's §6.2 table has three regimes. HZ8 must measure honestly on a shared machine.
- **sonnet: HZ2, HZ6, HZ7.** The spec gives their markup, CSS, words, strip builder, file format and message verbatim.

---

## 2. The seams, written out (the order-2 slices are written against these names)

### 2.1 `NextHazri` (HZ1, `next/sheets/hazri.js`): verbatim

Plain script, ES5, the house IIFE (`var NextHazri = (function (root) { ... })(...)`), `module.exports` for node, like
`dieselcal.js`. Everything is looked up at call time. The readers take `cache` (store name to array, as `S.cache` and
`ctx.rows` give) and `now`, and read no clock of their own.

```
NextHazri.END_HOUR          // 6: a night runs 06:00 IST to 06:00 IST, named by its evening (UX Q10). Every {t} in the words.
NextHazri.INBOX_HOUR        // 9: an ended night with an item open reaches the Inbox from 09:00 IST the morning after (UX Q12)
NextHazri.STORES            // contract §13: ['hazri','drivers','nightlist','gatechecks','buses','users'] ('users' for the roster rule's logins)
NextHazri.rules             // contract §13, verbatim: nightOf, nightStart, seatsOf, propose(inp), settle(stored, entries, month, now),
                            // kept(id, now, days), and NIGHT_END_HOUR, INBOX_HOUR, MAX_AHEAD, REASON_MAX, OVER_MAX. JSON in and out as
                            // contract §6/§7; every vector of hazri_vectors.json (the backend's file) passes through it

NextHazri.nightOf(ms)            -> 'YYYY-MM-DD'          // the one night function (UX §10). 00:30 IST on the 27th -> the 26th
NextHazri.nightBounds(date)      -> { start, end }        // ms: 06:00 IST on date, and on the next day
NextHazri.nightName(date)        -> 'Friday, 26 December' // in W.lang(); Tonight's dateLine says the same, word for word
NextHazri.monthOf(date)          -> 'YYYY-MM'
NextHazri.onHazri(rec, users)    -> boolean               // contract §6 rule 1 (UX §3.0); users: the `users` rows (id, role)

NextHazri.propose(cache, date, now) -> { people, items, buses, list }   // THE proposal function (§0.2). Internal shape is HZ1's.

NextHazri.night(cache, date, now)             -> Night
NextHazri.month(cache, ym, now)               -> Month
NextHazri.personMonth(cache, crewId, ym, now) -> MonthPerson   // === month(...).people[i] for him, built for him alone (B8)
NextHazri.open(cache, now)       -> { total, nights: [{ date, n, ended, endedAt }] }   // oldest first; tonight's included (ended false)
NextHazri.markOf(cache, crewId, date) -> 'duty'|'off'|'leave'|'absent'|null       // the latest HAND mark only (T4)
NextHazri.history(cache, crewId, date) -> [{ mark, byName, madeAt, receivedAt, replaced, reason, stored }]  // newest first, stored last
NextHazri.busChoices(cache, date, now) -> [{ busId, reg }]       // that night's list; once ended, also the buses let go at its gate
NextHazri.freeOn(cache, date, now, role) -> [{ crewId, name, rec }]   // on the hazri that night, that role, not On duty elsewhere
NextHazri.ranCandidates(cache, date) -> [{ busId, reg, model, ticked }]  // ticked: crew on the board at the night's end
NextHazri.ownNumber(rec, drivers) -> { last10: string|null, shared: [{ crewId, name }] }   // last ten digits, active records (UX §6)

NextHazri.write(ctx, o)          -> Promise<rec>   // o { crewId, date, mark, busId?, seat?, reason?, item? }; resolves at `early`
NextHazri.writeLeave(ctx, crewId, date, until) -> Promise   // Leave each night date..until; a shorter until clears his later HAND Leave
NextHazri.answer(ctx, item, i, extra) -> Promise   // writes what item.answers[i] means; extra { people: [{ crewId, seat }] } (hazriBus)
NextHazri.setRan(ctx, date, busIds) -> Promise     // the unset-list answer, and the item settled
NextHazri.markSeated(ctx, crewId, busId, seat) -> Promise<boolean>  // T5: On duty by the seater if he holds Absent/Leave tonight, else false
NextHazri.close(ctx, ym)         -> Promise<{ ok, why? }>   // waits for the SERVER's answer (D24); refused with an item open
NextHazri.leaveAsStored(ctx, late) -> Promise      // the owner leaves a late mark as stored (UI §6.3)
NextHazri.fetchMonth(ctx, ym)    -> Promise<boolean> // GET /hazri/month (contract §10.2) through Sync.hazriMonth (seam S15); holds the
                                                     // answer in memory, never in a store, so night/month/personMonth for that month stop
                                                     // being 'notHere'. false with no signal or on an error
```
`Item.id` is the contract's item id (§6.2: `unset`, `empty:<busId>`, `held:<busId>`, `offlist:<busId>`, `seated:<crewId>`,
`two:<crewId>`, `over:<crewId>`, `marks:<crewId>[:<entryId>]`, `late:<entryId>`). `kind` is the client's name for it:
`offlist` is `offList`, `two` is `twoGates`, `over` is `overflow`, `marks` is `twoMarks`, and the rest keep their names.

**Night**: what `night()` returns.
```
{ date, name,                                  // 'YYYY-MM-DD', nightName(date)
  state: 'ok' | 'loading' | 'before' | 'notHere',   // 'before': earlier than the hazri's first night; 'notHere': not on this phone
  first,                                       // the first night the hazri recorded ('YYYY-MM-DD')
  tonight, ended, endsAt,                      // booleans, and ms of 06:00 IST the next morning
  stored, wait,                                // stored: its hn- is on the phone. wait: ended && !stored (answers and marks
                                               // aria-disabled with hzWaitArrive until the server's stored night arrives, S12)
  closed: null | { byName, at },               // its month's close
  list: 'set' | 'unset' | 'none',              // Tonight's three states of the night list for this date
  items: [Item],                               // the unset-list item first, then person items by name, then bus items by registration
  people: [Person],                            // everyone on the hazri this night, by name
  counts: { all, duty, leave, absent, off },   // an open item counts under its counted-for-now mark
  buses: { noGate, emptySeat },
  late: [Late] }                               // marks that reached the server after the month closed and differ
Person = { crewId, name, role: 'driver'|'conductor', rec, mark, busId, reg, seat: 'd1'|'d2'|'con'|null,
           rests: { by: 'gate'|'end'|'now'|'mark'|'nothing', at, who }, until, item, unsent, gate: null | { at, photo } }
Late   = { id, crewId, name, date, mark, byName, madeAt, receivedAt, stored }
```

**Item**: what `itemCard` draws and `answer` writes. `answers[0]` is the proposed one (UX §3.1).
```
Item   = { id, kind, crewId, busId, title /* his name or the registration */, facts, answers: [Answer, Answer] }
Answer = { mark?, busId?, reg?, seat?, gateAt?, byName?, madeAt?, receivedAt?, replaced?, stored?, ran?, names?, opens? }
```
| `kind` | `facts` | `answers[0]` / `answers[1]` (UI §5.2 table) |
|---|---|---|
| `unset` | `{ n }` buses with crew on the board | `{ ran: true }` "Yes, all n ran" / `{ opens: 'hazriRan' }` |
| `seated` | `{ mark, byName, madeAt, readAt, reg, seat, gate }`; `readAt` the gate check's time or the night's end, null while the night runs and no gate check read his bus (the board now) | `{ mark }` / `{ mark: 'duty', busId, reg, seat }` |
| `twoGates` | `{ a: { reg, seat, gateAt }, b: { ... } }`, b the later | duty on b / duty on a, each `{ mark: 'duty', busId, reg, seat, gateAt }` |
| `overflow` | `{ role, reg }` | `{ mark: 'off' }` / `{ mark: 'duty', busId, reg, seat }` |
| `empty` | `{ reg }` | `{ ran: false }` / `{ opens: 'hazriBus' }` |
| `held` | `{ reg, gateAt }` | `{ ran: true, names }` / `{ ran: false, names }` |
| `offList` | `{ reg, gateAt }` | `{ ran: true, names }` / `{ ran: false }` |
| `twoMarks` | `{}` | `{ mark, byName, madeAt, receivedAt, replaced }` twice, the one made later first |
| `late` | `{}` | `{ stored: true, mark }` / `{ mark, byName, madeAt, receivedAt, replaced }` |

**Month** and **MonthPerson**: what `month()` and `personMonth()` return.
```
{ ym, name, n /* 28-31 */, state: 'ok'|'loading'|'before'|'notHere', first /* 'YYYY-MM' */, current, ended,
  closed: null | { byName, at }, open: [{ date, n }], people: [MonthPerson], totals: { duty, off, leave, absent },
  late: [Late], nr /* some night not recorded for anybody */ }
MonthPerson = { crewId, name, role, rec, reg /* the bus he holds now, or '' */, leftOn,
  nights: [{ date, s: 'duty'|'off'|'leave'|'absent'|'nr'|'future', open, reg?, seat?, until? }],   // s: the counted mark when open
  totals: { duty, off, leave, absent } }   // ended nights plus tonight's proposal; an open item under its counted mark
```

### 2.2 `NextHazriUi` (HZ2, `next/sheets/hazriui.js`): verbatim
```
NextHazriUi.WORDS                              // the table it registers (tests)
NextHazriUi.markWord(mark)   -> 'On duty'|'Off'|'Leave'|'Absent'|'To settle'      // mark 'settle' for the last
NextHazriUi.toneClass(mark)  -> 'hz-t-duty'|'hz-t-off'|'hz-t-leave'|'hz-t-absent'|'hz-t-settle'
NextHazriUi.badge(mark)      -> html   // hz-b-duty | k-b-grey | k-b-blue | k-b-red | k-b-orange "To settle" (UI §9.1 item 5)
NextHazriUi.clock(ms)        -> '06:00'          // IST, 24-hour, leading zero (UI §5.2 "Times")
NextHazriUi.dayShort(date)   -> '27 Dec'         // Kit.day
NextHazriUi.monthName(ym, lang?) -> 'December 2026'   // toLocaleDateString 'en-IN' / 'hi-IN'
NextHazriUi.madeSub(line)    -> 'Mohan · made 20:12 · reached 20:14' | 'Mohan · 20:12'   // UI §5.2 "made and reached"
NextHazriUi.names(list)      -> 'Ramesh Kumar, Ajay Saini and 2 more'                    // UI §5.2 "Names in an answer"
NextHazriUi.bar(o)           -> html   // UI §5.1 item 1, §8.1 item 1. o { title, before: { act, args, label, why }, after: { ... } }; why null = enabled
NextHazriUi.stateLine(o)     -> html   // o { text, icon: 'lock'|'check'|null, ok }
NextHazriUi.note(ctx, again) -> html   // UI §5.1 item 3: '' | no signal (cloud-off, hzOffline) | arriving (clock, ctx.arriving(again)); no signal wins
NextHazriUi.state(kind, o)   -> html   // shared states of UI §5.5/§8.5: 'notHere' { what }, 'before' { first }, 'noOpen', 'loadError' { act, what }
NextHazriUi.itemCard(item, o) -> html  // UI §5.2 markup + words for all nine kinds; o { wait, closed } disables both answers (hzWaitArrive / hzClosedOther)
NextHazriUi.answerItem(ctx, card, run, said) -> Promise<boolean>   // UI §5.2 "Answering" steps 1, 2, 3, 5, 6. Not step 4 (the host's)
NextHazriUi.askWhy(h, o)     -> Promise<'absent'|'leave'|'move'|null>   // UI §10; o { name, seatWord, reg, newName }
NextHazriUi.dials(ctx)       -> boolean   // the same rule as suppliers.js dials(): a phone dials, the desk and a mouse PC do not
```
`answerItem`: on the tap, both `.hz-a` of `card` get `aria-disabled`, and `run()` is called (the host passes
`function () { return NextHazri.answer(ctx, item, i); }`). When it resolves, the card gets `.sh-gone` and the toast is
`said` (`shSavedPhone` with no signal). When it rejects, the answers are enabled again and the toast is `shNotSaved`.
Removing the card after 150 ms, the in-place counts and the focus are the host's (HZ4, HZ5).
`askWhy`: draws into the seat picker's own sheet. It hides `#fl-sp-q` and replaces `#fl-sp-body`. A tap marks the three
rows `aria-disabled` and resolves. Back and closing resolve `null`, write nothing, and put the list back. The writes,
the toast and putting the list back after a failure are the seat picker's (HZ3).

### 2.3 `W.tIn` (HZ2, `next/words.js`)
`W.tIn(lang, id, args)`: the word in `'en'` or `'hi'`, whatever `W.lang()` is, with `W.t`'s fallback to English and its
`{n}` filling, and it throws on an unregistered id. It is exported beside `t` (UI §2.1 W1). HZ6 (the file, in English)
and HZ7 (the WhatsApp message, both languages) use it.

### 2.4 Sheets, their arguments, controls and slots
| Sheet | Opened with | Controls (`App.defineSheet` third argument) | Owner |
|---|---|---|---|
| `hazriNight` | `{ date?, page? }`: no date means tonight's night | `{ hazri: { id: 'hazri-night', where: 'sheet:hazriNight' } }` | HZ4 |
| `hazriBus` | `{ date, busId, itemId }` | `{ hazri: { id: 'hazri-bus', where: 'sheet:hazriBus' } }` | HZ4 |
| `hazriRan` | `{ date, itemId }` | `{ hazri: { id: 'hazri-ran', where: 'sheet:hazriRan' } }` | HZ4 |
| `hazriPerson` | `{ crewId, date, page? }`, as a page whenever it would be a third sheet (UI §3) | `{ hazri: { id: 'hazri-person', where: 'sheet:hazriPerson' } }` | HZ5 |
| `hazriMonth` | `{ ym?, page? }`: no ym means the current month | `{ hazri: { id: 'hazri-month', ... }, hazriClose: { id: 'hazri-close', where: 'sheet:hazriMonth' } }` | HZ6 |
| `hazriPersonMonth` | `{ crewId, ym?, page? }` | `{ hazri: { id: 'hazri-person-month', where: 'sheet:hazriPersonMonth' } }` | HZ7 |
| `seatPicker` (exists) | adds `{ why?: 'absent'\|'leave'\|'move', page?, backAs? }`. With `why` it does not ask and writes no mark | unchanged | HZ3 |

Each sheet's `data-control` is on its body wrapper, and `hazri-close` is on the Close button. Slots: `tonightTop` (new
host in `tonight.js`, HZ3; entry `{ cap: 'hazri', sheet: 'hazriNight', icon: 'people', order: 10, control: 'hazri-night' }`,
HZ4). `peopleTop` (host exists in `fleet.js`; entry `{ cap: 'hazri', sheet: 'hazriMonth', icon: 'calendar', order: 5,
control: 'hazri-month' }`, HZ6). `personHazri` (new host in `fleet.js` and its entry `{ cap: 'hazri', sheet:
'hazriPersonMonth', icon: 'calendar', order: 10, control: 'hazri-person-month' }`, both HZ7). The Inbox kind `hazri`
opens `hazriNight` with `{ date }` (HZ3). `test_next_caps.js` finds all of these with no edit (it loads every
`next/sheets/*.js` and walks slots and opens statically). It must stay green as it is.

### 2.5 Tonight's changed surface (HZ3)
`NextTonight.dateLine(date)` is exported (T6), equal to `NextHazri.nightName(date)`. `NextTonight.dayKey(ms)` becomes the
hazri night (`NextHazri.nightOf`) when `NextHazri` is loaded, and keeps today's calendar `Night.dayKey` only when it is
not, so node suites that load `tonight.js` alone still run. `rows()`, the list sheet's save, the gate check's `date`,
`currentCheck` (its 20-hour window goes, and the night decides) and `inbox.js`'s empty-seat rows (`:556`) all use it
(UX §10). `v2/night.js`'s `Night.dayKey` is not changed.

### 2.6 Word ids, partitioned (no id registered by two files)
All 186 ids of UI §14.1, checked mechanically: 186 assigned, 0 twice, 0 missing.
| Slice | File | Ids |
|---|---|---|
| HZ2 (70) | `hazriui.js` | hzTitle hzNightOf hzFirstNight hzClosedOther hzOffline hzWaitArrive hzNotOnPhone hzBegan hzThisNight hzToSettle hzNToSettle hzOneToSettle hzDuty hzOff hzLeave hzAbsent hzAll hzSearch hzMonthBefore hzMonthAfter hzThisMonth hzOpen hzClosedBy hzUntilShort hzShared hzNoNumber hzCounted hzCountedNotRun hzCountedRan hzWSeated hzAtGate hzWTwo hzWOver hzDriverLc hzConductorLc hzExtraDriver hzExtraConductor hzWEmpty hzWHeld hzWOffList hzWTwoMarks hzWLate hzWUnset hzAOnBus hzAGateAt hzADidNotRun hzAChooseWho hzAWentLater hzADidNotGo hzARan hzAAllRan hzAChooseRan hzAThey hzATheyOff hzAndMore hzAStored hzMade hzMadeReached hzSettled hzRanTitle hzTheList hzQ hzQSub hzQGoes hzQAbsent hzQAbsentS hzQLeave hzQLeaveS hzQMove hzQMoveS |
| HZ3 (6) | `tonight.js` (first 3), `inbox.js` (last 3) | hzMarkedTonight hzFreeAbsent hzFreeLeave · hzInbox hzInboxOne hzInboxMany |
| HZ4 (34 + 3) | `hazrinight.js` | hzNightBefore hzNightAfter hzIsTonight hzEnds hzEnded hzClosedOwner hzToSettleN hzSoFar hzNothing hzCounts hzNoGate hzNoGateOne hzEmptySeat hzEmptySeatOne hzGroupN hzSubGate hzSubEnd hzSubNow hzSubMarkedBus hzSubBy hzSubUntil hzUnsetSub hzMonthOf hzNobodyT hzNobodyS hzBusTitle hzNobody hzBusSave hzBusSaveOne hzChooseOne hzBusSaved hzRanSave hzRanSaveOne hzRanSaveNone; adPl_hazriNight adPl_hazriBus adPl_hazriRan |
| HZ5 (38 + 1) | `hazriperson.js` | hzWasOn hzRestsGate hzRestsEnd hzRestsNow hzRestsMark hzRestsNothing hzPicGate hzPicBank hzPicNoGate hzPicNoBank hzMarkHead hzDutySub hzOffSub hzLeaveSub hzAbsentSub hzNow hzWhichBus hzWhichSeat hzUntil hzTonightOnly hzThisNightOnly hzOtherDate hzLeaveSaved hzWhyQ hzWhyPh hzSaveChange hzPickFirst hzWriteWhy hzPutSeat hzCall hzNumber hzHistory hzHistWhy hzHistNone hzNotOnNight hzLateT hzLeaveIt hzTakeIt; adPl_hazriPerson |
| HZ6 (25 + 1) | `hazrimonth.js` | hzMonthTitle hzLateN hzLateSub hzTotals hzDownload hzDownloadSub hzDownloaded hzDrivers hzConductors hzName hzLD hzLO hzLL hzLA hzRowAria hzClose hzSettleFirst hzSettleFirstOne hzMonthNotEnded hzCloseQ hzCloseBody hzCloseOk hzNotNow hzClosing hzClosed; adPl_hazriMonth |
| HZ7 (13 + 1) | `hazripersonmonth.js` | hzNightsUnit hzEachNight hzNotEnded hzRunNr hzLeftOn hzSend hzSendWhy hzCopied hzMsgHead hzMsgDuty hzMsgOthers hzMsgDates hzDutyNights; adPl_hazriPersonMonth |

The `adPl_` labels are not in the UI spec (X7). Their words: `adPl_hazriNight` "Hazri: a night" / "हाज़िरी: एक रात";
`adPl_hazriBus` "Hazri: who was on a bus" / "हाज़िरी: बस पर कौन था"; `adPl_hazriRan` "Hazri: which buses ran" /
"हाज़िरी: कौन-सी बसें चलीं"; `adPl_hazriPerson` "Hazri: a person's night" / "हाज़िरी: एक व्यक्ति की रात";
`adPl_hazriMonth` "Hazri for the month" / "महीने की हाज़िरी"; `adPl_hazriPersonMonth` "Hazri: a person's month" /
"हाज़िरी: एक व्यक्ति का महीना". Words reused unchanged (UI §14.2) are read, never registered again.

### 2.7 What the client needs the contract (`crew-hazri-contract.md`) to answer
HZ1 implements these from the contract. No other slice reads a hazri record field.

| # | The client needs | Read by |
|---|---|---|
| R1 | The mark store: its name; the id scheme (minted on the device, so two people's marks both land, UX §6); fields for night, person, mark, bus, seat, reason, Leave's last night, the item it answers; the server's stamps for who (**and the marker's name**: the crew manager does not receive `users`), time made (corrected when ahead) and time received | HZ1 (`write`, `markOf`, `history`) |
| R2 | The stored night (written once when the night ends, lazily on the first request after 06:00 IST): who is on its hazri, each person's mark and what it rests on, the open items with what each answer writes, and the two bus counts. How an item is settled, and how the client knows a night's stored record has arrived | HZ1 (`night`, `open`) |
| R3 | The board reading at a gate check (by the server's clock): where it lives, and the gate check's server receipt stamp | HZ1 (`propose` for tonight) |
| R4 | The month close: where it is written, how the client gets the server's accept or refuse (D24), who closed and when. A late mark after the close, and the owner's "leave it as stored" | HZ1 (`close`, `leaveAsStored`, `month().late`) |
| R5 | The night boundary on the server: the gate check's night from the server's clock, and the night list accepting the evening's `nl-<date>` between 00:00 and 06:00 IST | HZ3 (relies on it) |
| R6 | The unset-list answer for an ended night (`hazriRan`): a past night's list, or a record of its own | HZ1 (`setRan`) |
| R7 | The bus items' answers (it ran, it did not, it went later): marks per person, or a bus answer | HZ1 (`answer`) |
| R8 | Older months: kept on the phone, or asked for (then the `notHere` state and the endpoint) | HZ1 (`state`), every sheet's states |
| R9 | "On the hazri": the exact rule, and how the client knows a crew record is linked to a **garage** login (the record holds `userId`, not the login's role) | HZ1 (`onHazri`) |
| R10 | The hazri's first night (the "Nights before 1 Jan were not recorded" date) | HZ1 (`first`) |
| R11 | Which hazri stores the server logs (WRITE_ROLES minus CHANGELOG_SKIP), and their `_CL_ABOUT` fields | HZ1 (`changelog.js` THINGS / FIELDS) |
| R12 | The client store registration: the stores in `v2/db.js` `STORES` (with `DB_VERSION`) and `v2/sync.js` `STORES`. See seam S1 | every browser check |

### 2.8 What the contract answered (read when it was published, 2026-12-26)
`crew-hazri-contract.md` landed while this cut was being written. Where it differs from a line above, **the contract
wins**, and the briefs in §8 already follow it.

| # | The contract's answer |
|---|---|
| R1 | One store, `hazri`. A phone writes only `hz-<night>-<id>` entries, never edited (§3.1). `over` names the heads it saw (§6.1). `by`, `byName`, `receivedAt` and `madeAt`'s correction are the server's (§3.1) |
| R2 | `hn-<night>`, written once by the server's `close_due` on the first request after 06:00 IST (the `/health` cron makes it about 06:02, §9). Ended nights are `rules.settle(stored, entries, month, now)` (§7). An ended night without its `hn-` is "being stored", never "nobody on duty" (§13) |
| R3 | The gate check's `night`, `receivedAt`, `board` and `boardAt`, by the server's clock (§8). `date` stays the phone's calendar day |
| R4 | `POST /hazri/close` `{ month }`: 200 `{ ok, already, record }`; 409 `items_open` `{ open, nights }`, `not_ended`, `not_stored` (§10.1). `hm-<YYYY-MM>` is the closed month. Late marks are `late:<entryId>` items; "Leave it as stored" is answer 0 (§4) |
| R5 | The server stamps the night (§8). The `nl-<evening>` at 00:30 is the client's half (§15's table) |
| R6 | Stored in `hazri`, not in the night list: one `{ item: 'unset', answer: 1, buses }` entry plus an `off` per unticked bus's crew (§4) |
| R7 | Every answer is one mark entry per person it changes, or one `mark: null` entry (§4, §6.2) |
| R8 | 70 nights are sent (`HAZRI_HISTORY_DAYS`); older months come from `GET /hazri/month?ym=` and are held in memory only (§10.2) |
| R9 | §6 rule 1. Logins come from `users`, which every role reads (`v2_perms.py` `STORE_READ_ROLES["users"]`) |
| R10 | `firstNight` from `GET /hazri/month`, or the earliest `hn-` held (§2) |
| R11 | `hazri` joins `CHANGELOG_NO_ADD`; a change (#14) logs `mark` and `reason`. `CL.THINGS.hazri` is owed by HZ1 (§5, §13) |
| R12 | The backend's slice H2 owns `v2/db.js`, `v2/sync.js` and `v2/cache.js` for the store rows, pending the thread lead's yes (§0 point 11, §16). See S1 |

---

## 3. Files owned by no slice, and the mechanical check

Owned by no builder: `next/index.html` and `next/sw.js` (wired in this cut, §4), `next/app.js`, `next/kit.js`,
`next/desk.js`, `next/icons.js`, `next/tokens.css`, `next/sheets/sheets.css`, `next/screens/me.js`, `next/screens/profile.js`,
`next/sheets/crew.js`, every other `next/` file not in §1, `test_next_caps.js`, `test_next_kit.js`, `test_next_frame.js`,
`test_next_s10.js`, `test_next_sw*.js`, `scripts/*`, every `v2/` file (`v2/caps.js` is the backend's), `sync_server.py`,
`v2_perms.py` and every server test (the backend's). A builder who needs a change in one of these **reports it and moves
on**.

The check of the cut, run on this file's §1 before dispatch:
```
32 paths across 8 rows, 32 unique: no file is claimed twice. None is sync_server.py, v2_perms.py, v2/caps.js or a server test.
```

---

## 4. Glue done in this cut, and what is owed

**Done here (glue, not a screen)**, so no builder touches the two shared lists and every builder's page loads its file
from the first run (the house's precedent: `index.html`'s "listed here up front so those slices never touch this file",
and insurance slice 5a's stubs):
- `next/index.html`: `<link rel="stylesheet" href="sheets/hazri.css">` after `sheets/dieselcal.css`; and after
  `sheets/dieselcal.js`, in dependency order: `sheets/hazri.js`, `sheets/hazriui.js`, `sheets/hazrinight.js`,
  `sheets/hazriperson.js`, `sheets/hazrimonth.js`, `sheets/hazripersonmonth.js`.
- `next/sw.js` `SHELL`: the same seven, in the same positions (`test_next_frame.js`: "sw.js's precache list is
  index.html's asset list, entry for entry").
- One stub per new file, a single comment naming its slice, so every file `index.html` names is on disk
  (`test_next_frame.js`) and loads as nothing (`test_next_caps.js`: "Empty stubs load as nothing").

**Owed by the integrator:** nothing in `index.html` or `sw.js`. The commit names the seams of §5.

---

## 5. Seams I am not certain about

- **S1. The phone's database rows for `hazri` wait on the thread lead's yes.** A new store needs `v2/db.js` `STORES`
  and a `DB_VERSION` bump, `v2/sync.js` `STORES` and `v2/cache.js` `LOCAL_HISTORY_DAYS`. The contract (§0 point 11,
  §16) puts them in the backend's slice H2 and asks the thread lead for a yes, because the brief says `v2/` is
  untouched except `v2/caps.js`. Without them `DB.put` of a mark throws "no store", nothing reaches a phone, and every
  browser check of HZ3-HZ8 that saves a mark fails. HZ1's node test does not depend on it, because it passes `cache`
  objects in.
- **S2. `test_next_caps.js` goes red** from the moment `v2/caps.js` holds `hazri` and `hazriClose` until HZ4 (`hazriNight`,
  reached through `tonightTop`) and HZ6 (`hazriMonth` and `hazri-close`, reached through `peopleTop`) land. This is a
  timing seam between the backend's order 0 and this cut's order 2, as in insurance's S2. The integrator lands them
  together.
- **S3. `test_next_changelog.js` goes red** from the moment `sync_server.py` `WRITE_ROLES` names a logged hazri store
  until HZ1's THINGS row lands (order 0, then order 1). This is the owner's change log line of UX §3.6.
- **S4. `test_next_s9.js:549` goes red** when the supervisor holds `hazri` and `inbox.js` has the whole `hazri` kind.
  HZ3 changes that list, on purpose, with the reason.
- **S5. Tonight without `NextHazri`** keeps the calendar night. Production always loads it. If `hazri.js` threw at load,
  Tonight would quietly go back to the calendar boundary. The cost is accepted so node suites that load `tonight.js`
  alone keep running.
- **S6. Two bodies name a night** (X3): `NextHazri.nightName` and Tonight's fallback `dateLine`. HZ3's check holds them
  equal in both languages.
- **S7. `onHazri` needs the linked login's role.** The contract's rule 1 reads it from the logins, and `users` is read by
  every role, so the mirror has it. What is not certain: whether a crew manager's phone holds every login's `role`
  in `users` as the server does. HZ1's vectors prove the rule, not the phone's copy of `users`.
- **S8. "Put somebody on his seat"** is HZ5 opening HZ3's `seatPicker` with `{ why, page }`, two order-2 slices. Each
  tests its half, and HZ8's C6 proves the joint.
- **S9. Me's refused-records list** (`profile.js` KINDS) has no word for a hazri store. A refused mark would be listed
  under a generic name. The UI spec does not draw it, and no slice is cut for it.
- **S10. Q11 is still open.** The default is built: the hazri follows the list as kept. Its answer is one clause in
  `NextHazri.propose` and the server function, plus a stage 2 addendum for any new item kind (UI §19).
- **S11. Older months** (R8) are asked for (`GET /hazri/month`, held in memory). The `notHere` state is still drawn with
  no signal, or when the answer fails.
- **S12. Between 06:00 and the stored night arriving** (offline at 06:05, say), the client shows the night as ended
  from its own proposal, with `wait` set so nothing is answered against item ids the server may not have. The stored
  night normally lands by about 06:02 (the `/health` cron), and the Inbox row waits until 09:00 anyway.
- **S13. WhatsApp Web on Chrome 109 / Windows 7** is UNKNOWN (UX §6). Send also copies on the desk. Nobody tells the
  office it works until someone has tried it there.
- **S15. The client calls for Close and older months come with H2.** Next cannot reach the session token, so every
  server route has a wrapper in `v2/sync.js`. The backend's H2 adds `Sync.hazriClose(ym)` and `Sync.hazriMonth(ym)`,
  each giving `{ ok: true, body } | { failed: status, body } | { offline: true }` (a 409 body is
  `{ error: 'items_open', open, nights }`), which is what HZ1 is written against. H2 waits on the same yes as S1. Until
  it lands, Close and older months show `shNotSaved` and "Needs a connection".
- **S16. `hazri_vectors.json` is the backend's** (slice H1). HZ1's vectors runner fails while the file is absent, on
  purpose. The integrator lands H1 first.
- **S17. The gate check's `date` stays the calendar day** (contract §8). The UI's T7 only moves Tonight's header. HZ3
  keeps `payload().date` as it is and reads a check's night from its `night` stamp, or `nightOf(startedAt)` for a check
  the server has not stamped yet.
- **S14. The baseline** run of `scripts/run-tests.py` before this cut's glue had failures not caused by it (§6). The
  backend lead was editing the same tree at the same time, so a red suite may be theirs, the machine's load, or the
  tree's.

---

## 6. The gate, as found and as left

`scripts/predeploy-gate.sh` exits 0 here without running: the gstack browse binary is not installed ("skipping (install
gstack to enable). Push allowed."). The real gate on this machine is `scripts/run-tests.py` with Chrome 109
(`CHROME_BIN=/tmp/c109/chrome109`). Measured on this machine, 2026-12-26, the whole tree each time:

| Run | Passed | Failed | Run | Load average during it |
|---|---|---|---|---|
| Before the glue | 284 | 25 | 309 | up to about 23 |
| After the glue (§4) | 283 | 26 | 309 | 10 to 16 |

The 25 baseline failures are the same 25 after the glue: `test_next_gate.js` (G3), `test_next_insurance.js` (Indian
commas: the locale), `test_next_tripcash_browser.js` (B5 timing), `test_ui_overlay.js`, the fifteen
`test_v2_layout_*_browser.js`, and seven other `test_v2_*_browser.js`. None of them names a hazri file. The one new
failure, `test_next_login_line_browser.js`, passed alone straight after (1 of 1, 46 s), so it is the machine's load,
not the glue. `test_next_frame.js`, `test_next_sw.js`, `test_next_caps.js`, `test_next_s10.js`, `test_next_kit.js` and
`check-css-floor.sh next` (86 files) pass with the glue. Moving `hazriui.js` away, or deleting `sheets/hazrimonth.js`
from `sw.js`, turns `test_next_frame.js` red; both were restored.

---

## 7. The rules every brief repeats

Chrome 109 floor (`scripts/check-css-floor.sh`): no `oklch()`, `color-mix()`, nesting, `:has()`, container queries,
`@starting-style` or view transitions. No polyfill, no library. Tokens only: no hex, no `rgba()`, no `inset` shorthand,
no new token, no new icon. Only `transform` and `opacity` move, with the kit's durations. No emoji and no `!` in any word.
No word outside a `W.register` table. Hindi for every id. `aria-disabled`, never `disabled`. A control a reader may not
hold is absent, not disabled. `ctx.open`, never `Kit.sheet.open`. `NextJob.pickInto`, never `Kit.picker`, inside a sheet.
Never more than two sheets. No phone number, licence number, PIN, token or secret in code, tests, fixtures or docs:
fixtures use obviously fake numbers like `9000000001` and registrations like `XX00 HZ 0001`. **No git command.** Browser
suites run on Chrome 109: `bash /mnt/project-files/garage-saathi-apple/tools-chrome-109/get-chrome109.sh /tmp/c109`, then
`CHROME_BIN=/tmp/c109/chrome109 python3 scripts/run-tests.py -q <names>`. Never search `/mnt/project-files`. A new browser
suite uses `v2_browser_kit.js` with its `<PREFIX>_PORT` unset (the server picks the port), and is not added to
`scripts/run-tests.py`. **A check that cannot fail is decoration:** break the thing each new check covers, watch it go
red, put it back, and say in the report how. Never weaken an existing check. If one is wrong, say so.

---

## 8. The briefs, as dispatched

Each brief below is the whole of what its builder is given, besides the files it names. The common rules (§7) are
repeated in each one, so it stands alone.

### HZ1: the night, the proposal and the marks (order 1, opus)

Slice HZ1 of crew-hazri (Saathi Next). Order 1. You build NextHazri: the night boundary, the one proposal function, the night and month models, and every read and write of a hazri record. The cut is docs/v2/plan/crew-hazri-frontend-slices.md. Read its §0.2, §2.1 (your exports, and the Night, Person, Late, Item, Answer, Month and MonthPerson shapes, verbatim), §2.7 and §2.8 (what you take from the contract, and what it answered) and §5 (S1, S3, S7, S10, S11, S12, S15, S16).

YOUR FILES (edit no other): next/sheets/hazri.js (a stub is there, already listed in next/index.html and next/sw.js: replace it); next/sheets/changelog.js (only the THINGS and FIELDS rows for `hazri`); test_next_hazri_model.js (new); test_next_changelog.js (only its GIVEN keys, and only if a logged hazri field needs one).

READ: docs/v2/plan/crew-hazri-ux.md §0, §3.0, §3.1, §3.3 ("He came after all"), §3.4, §3.6, §6, §10. docs/v2/plan/crew-hazri-ui.md §2.6, §5.2 (the item table and "Rules for the words", for what each item must carry), §5.3 (what a mark rests on), §8.2 ("Night states"), §8.4 (what counts), §15 B7, §17. Then read docs/v2/plan/crew-hazri-contract.md in full, above all §2, §3, §4, §5 (the refusals, shown as shNotSaved), §6, §7, §10, §11 and §13. The backend lead wrote it in parallel. **Wherever it names a store, a field, an id scheme or a path differently from this brief, the contract wins.** Report every difference. Where it does not answer something you need (cut §2.7 R1-R12), build nothing for that part and report it.

BUILD next/sheets/hazri.js: NextHazri, ES5, the house IIFE (`var NextHazri = (function (root) { ... })(...)`), with module.exports for node, like next/sheets/dieselcal.js. No word table, stylesheet, sheet or slot. Look everything outside the file up at call time.
EXPORTS, verbatim (five order-2 slices are written against these names):
```
END_HOUR (6, = rules.NIGHT_END_HOUR)  INBOX_HOUR (9)  STORES (['hazri','drivers','nightlist','gatechecks','buses','users'], contract §13)
rules (contract §13, verbatim: nightOf, nightStart, seatsOf, propose(inp), settle(stored, entries, month, now), kept(id, now, days), and the §2 constants)
nightOf(ms) -> 'YYYY-MM-DD'    nightBounds(date) -> { start, end }    nightName(date) -> 'Friday, 26 December'
monthOf(date) -> 'YYYY-MM'     onHazri(rec, users) -> boolean   (users: ctx.rows('users'); contract §6 rule 1, the same body rules.propose uses for the roster)
propose(cache, date, now) -> { people, items, buses, list }        (internal shape yours)
night(cache, date, now) -> Night     month(cache, ym, now) -> Month     personMonth(cache, crewId, ym, now) -> MonthPerson
open(cache, now) -> { total, nights: [{ date, n, ended, endedAt }] }  (oldest first; tonight's included with ended false)
markOf(cache, crewId, date) -> 'duty'|'off'|'leave'|'absent'|null    (the latest HAND mark only)
history(cache, crewId, date) -> [{ mark, byName, madeAt, receivedAt, replaced, reason, stored }]  (newest first, stored last)
busChoices(cache, date, now) -> [{ busId, reg }]     freeOn(cache, date, now, role) -> [{ crewId, name, rec }]
ranCandidates(cache, date) -> [{ busId, reg, model, ticked }]     ownNumber(rec, drivers) -> { last10, shared: [{ crewId, name }] }
write(ctx, { crewId, date, mark, busId?, seat?, reason?, item? }) -> Promise<rec>   (resolves at `early`)
writeLeave(ctx, crewId, date, until) -> Promise      answer(ctx, item, i, extra) -> Promise      setRan(ctx, date, busIds) -> Promise
markSeated(ctx, crewId, busId, seat) -> Promise<boolean>     close(ctx, ym) -> Promise<{ ok, why? }>     leaveAsStored(ctx, late) -> Promise
fetchMonth(ctx, ym) -> Promise<boolean>   (GET /hazri/month, held in memory only; false with no signal or on an error)
```
Night also carries `stored` (its hn- is on the phone) and `wait` (ended && !stored). Item.id is the contract's item id; Item.kind maps offlist to offList, two to twoGates, over to overflow and marks to twoMarks (cut §2.1).
RULES THAT BIND YOU:
1. **The one function.** Every proposal rule lives in `NextHazri.rules.propose(inp)` and `rules.settle(...)`, the contract's §6 and §7 ported exactly, with the same JSON in and out, and nowhere else in next/. `propose(cache, date, now)` only builds the contract's §6 input from the cache and calls `api.rules.propose`. Between them they cover UX §3.1 rule 1 (a hand mark; two different hand marks make a twoMarks item, with the one made later first), rule 2 (seated on a bus on the night's list as Driver 1, Driver 2 or Conductor is On duty; the board is read when the bus's gate check reached the server if it went through the gate (released or approved), else at the night's end; for tonight before either, the board now), rule 3 (otherwise Off), the overflow (always an item, never seated by rule 2), the unset list (asked first), and every item kind of the UX §3.1 table. night(), month(), personMonth() and open() reach the rules only through `api.propose` and `api.rules.settle`, looked up at call time. Q11 (return nights) is still open: build the default (the hazri follows the list as kept), so a later "bus away on a round trip" rule is one added clause in `propose`.
2. **The night.** nightOf is the hazri night: 06:00 IST to 06:00 IST, named by its evening, with IST a fixed +05:30 as in v2/night.js. nightName(date) says exactly what Tonight's dateLine says today (read next/screens/tonight.js dateLine): long weekday, day, long month, in 'hi-IN' or 'en-IN' by W.lang(). v2/night.js is not changed.
3. **Ended nights.** The server stores a night once, when it ends, as `hn-<night>`. There is no long-running server, so it is stored lazily on the first request after 06:00 IST (contract §9). An ended night is `rules.settle(hn-, that night's entries, hm- or null, now)`. Until its hn- arrives, it is your own proposal with `ended: true`, and `wait` is true. A night older than what the phone holds is `state: 'notHere'` until fetchMonth brings it. A night before the first night is `'before'`. Tonight is always computed from the cache, offline included.
4. **Times.** Give madeAt (the phone's, replaced by the server's when ahead), receivedAt and `replaced`. HZ2's words do the rest.
5. **ownNumber.** Match on the last ten digits of `phone` across ACTIVE crew records, as sync_server.py bus_by_phone does. `shared` names the others.
6. **markSeated (T5).** If he holds an Absent or Leave hand mark for tonight, write On duty on that bus and seat, by whoever seated him, and resolve true. The earlier mark stays in history. Otherwise resolve false and write nothing.
7. **Writes.** Every write is the contract's §4 table, row for row: `hz-<night>-<id>` entries in `hazri`, with the id minted on the device once, `over` set to his current heads (§6.1) and `via` set. write, markSeated and leaveAsStored go through `ctx.write('hazri', obj, { early })`; writeLeave, answer and setRan write all the entries of one act through `ctx.writeMany('hazri', objs, { early })` (next/app.js: one `DB.putMany` transaction and one read of the store again, added after review the-floor-1 and the-floor-3: a Leave of 61 nights had been 61 transactions and 61 whole re-reads); each resolves at early. writeLeave writes one Leave entry per night from date to until. A shorter until writes a `clear` entry for each night dropped. setRan writes the `unset` answer into `hazri`, never into the night list. You never write `hn-` or `hm-`, and never stamp `receivedAt`, `by` or `late` (§13). close calls `Sync.hazriClose(ym)` (the backend's slice H2, seam S15) and waits for the server (D24): `{ ok: true, body }` resolves { ok: true }, applying `body.record` as a pulled one; `{ failed: 409, body }` with `body.error === 'items_open'` resolves { ok: false, why: 'items_open', nights: body.nights }; anything else resolves { ok: false, why }. fetchMonth calls `Sync.hazriMonth(ym)` in the same way. When `Sync.hazriClose` or `Sync.hazriMonth` does not exist yet, resolve { ok: false, why: 'offline' } and false, and report it.
8. **Unsent.** Person.unsent is true while `Sync.pendingIds('hazri')` holds his entry for that night (next/sheets/busadmin.js unsent() shows the call).
9. **No file but this one** reads a field of a hazri record, a gate check or a seat to decide a mark.
10. **The change log** (UX §3.6, contract §5). Once sync_server.py WRITE_ROLES names `hazri`, test_next_changelog.js ("every store that is logged has a word of its own") goes red until next/sheets/changelog.js THINGS has `hazri: ['Hazri', 'हाज़िरी']`. Add it, and FIELDS rows (`['key', 'English', 'Hindi']`) for the two fields the log line names: mark ('Mark', 'हाज़िरी') and reason ('Reason', 'वजह'), unless FIELDS already has them.
11. **Speed.** HZ8 measures B7: month() for one month from a year of stored marks (about 60,000) in 50 ms at 6x. Build and cache so it holds. personMonth must be cheap enough that a person sheet opens no more than 5 ms slower with the row (B8).

CONSUMES: v2/seats.js (the seat rule your rules.seatsOf ports exactly, contract §6 rule 2; it is a check, not a dependency of the mirror); Night.dayKey (v2/night.js, unchanged); ctx.write(store, obj, { early }), ctx.writeMany(store, objs, { early }), ctx.rows(store), ctx.can(cap), ctx.user, ctx.now(); Sync.pendingIds(store); Sync.hazriClose(ym) and Sync.hazriMonth(ym) -> { ok: true, body } | { offline: true } | { failed: status, body } (added to v2/sync.js by the backend's slice H2, seam S15; stub them in node tests); W.lang(). From the contract: §2 the night and its vectors; §3 the records; §4 the writes; §5 the refusals; §6 propose; §7 settle; §8 the gate stamps (`night`, `board`, `boardAt`); §10 the endpoints; §11 the send window and `kept`; §13 the mirror and the vectors file.

THE CHECK YOU ADD, test_next_hazri_model.js: plain node, a non-zero exit on any failure, in the shape of test_next_dieselcal.js. Build its cache objects in the test. It must not depend on the phone's database (seam S1).
- **Vectors.** Read hazri_vectors.json at the repo root (the backend's file; never edit it) and run every vector of `nightOf`, `seats`, `propose` and `settle` through NextHazri.rules, comparing the output exactly. Fail, never skip, when the file is absent (seam S16). Also run `seats` through v2/seats.js itself.
- **Boundary.** The contract's §2 table, copied into your test: nightOf at 00:30 and at 05:59:59.999 IST on the 27th gives '2026-12-26', and at 06:00 gives '2026-12-27'; 1 Jan 2027 05:59:59.999 gives '2026-12-31'. nightBounds(date) gives 06:00 to 06:00. nightName in 'en' and 'hi'.
- **Rules.** Each rule and item kind of UX §3.1 appears under its condition and only then: an overflow man is an item; a man taken off with no "Why?" whose seat went to another is Off; Absent, then seated again by the seater, is On duty; a man moved from a held bus to a released one is On duty once, on the released one; two different marks are both kept, as a twoMarks item with the later first; a differing mark that arrives after the end is a `late` item; an unset list is the first item.
- **One function.** Replace NextHazri.propose (and then NextHazri.rules.settle) with a stub, and night(), month(), personMonth() and open() all change.
- **Writes.** Each row of the contract's §4 table writes exactly the entries it lists, to `hazri`, with `over` naming his heads. A shorter Leave writes `clear` entries. setRan touches no `nightlist` record. close maps 200, 409 `items_open` and an offline answer from a stubbed Sync.
- **Grep.** No other next/sheets/hazri*.js names a hazri store or 'gatechecks'.
- **The rest.** markOf returns the latest hand mark; history is newest first with the stored mark last; ownNumber matches '+91 90000 00001' with '9000000001' and names the second record; month totals count an open item under its counted-for-now mark; 'nr' before the first night or before he joined, and 'future' from tonight on; personMonth equals month().people[i] for three people; open() is oldest first, with tonight's items and ended false; an ended night without its hn- has wait true; onHazri is false for a record whose userId is a login with role 'mechanic', and true when the userId names no login; write() produces the contract's fields and resolves at early.
- **Break it,** each once, and say how in your report: END_HOUR = 0 (the boundary goes red); count the overflow as seated (the vectors or the rules go red); a second copy of a rule inside month() (one function goes red).
Also run node test_next_changelog.js.

COMMON RULES (cut §7): run NO git command (eight builders share this tree; the integrator commits). Edit only your files; report anything else you need. Chrome 109 floor: no oklch(), color-mix(), CSS nesting, :has(), container queries, @starting-style or view transitions; ES5; no library and no polyfill. Tokens only, and only transform and opacity move. Every rendered word is a W.register id with English and Hindi, with no emoji and no '!'. Use aria-disabled, never `disabled`. A control a reader may not hold is absent. ctx.open, never Kit.sheet.open; NextJob.pickInto, never Kit.picker, inside a sheet; never more than two sheets. No phone number, licence number, PIN, token or secret in code, tests, fixtures or docs: use 9000000001-style numbers and XX00 HZ 0001-style registrations. v2/caps.js holds hazri (owner, supervisor, crewmanager) and hazriClose (owner) from the backend's order-0 slice. If it does not yet, stub Caps in node tests and say so. Never edit v2/ or any server file. A check that cannot fail is decoration: break what each new check covers, watch it go red, restore it. Never weaken an existing check. Before you finish run your suite and: node test_next_caps.js, node test_next_kit.js, node test_next_frame.js, node test_next_s10.js, bash scripts/check-css-floor.sh next. REPORT: the files you changed (they must equal your list), each break-it, every contract difference, and what you could not do.

### HZ2: what the sheets share, the stylesheet, W.tIn (order 1, sonnet)

Slice HZ2 of crew-hazri (Saathi Next). Order 1. You build NextHazriUi (what two or more hazri sheets draw), next/sheets/hazri.css, and W.tIn. The cut is docs/v2/plan/crew-hazri-frontend-slices.md. Read its §0.1, §2.1 ("Item": the data you draw), §2.2 and §2.3 (your exports, verbatim), and §2.6 (your 70 word ids).

YOUR FILES (edit no other): next/sheets/hazriui.js (stub there, already wired into next/index.html and next/sw.js: replace it); next/sheets/hazri.css (stub there: replace it); next/words.js (add W.tIn only); test_next_hazri_ui.js (new); test_next_hazri_ui_browser.js (new, only if a behaviour check needs a real page).

READ: docs/v2/plan/crew-hazri-ui.md §1 (floor, tokens, icons), §2.1 (W1), §5.1 items 1-3 (bar, state line, note), §5.2 (the item card: markup, the item table, "Rules for the words", "Answering"), §5.5 (the shared states' words), §9.1 item 5 (the badges), §10 (the seat picker's question), §11 (the stylesheet), §12 (rows for answers, arrows, the "Why?" answers, Back to the list), §13, §14 (your ids), §17, D5, D17. You read no store, and you need no contract.

BUILD:
1. next/sheets/hazri.css: UI §11's block, as written ("Stage 3 ships it as is"). §17 lists what may change.
2. next/words.js: `W.tIn(lang, id, args)` gives the word in 'en' or 'hi' whatever W.lang() is, with W.t's fallback to English for a '' Hindi and W.t's {n} filling, and it throws on an unregistered id. Export it beside t.
3. next/sheets/hazriui.js: NextHazriUi, an ES5 house IIFE with module.exports. It registers exactly these 70 ids, words from UI §14.1, and no other file registers them: hzTitle hzNightOf hzFirstNight hzClosedOther hzOffline hzWaitArrive hzNotOnPhone hzBegan hzThisNight hzToSettle hzNToSettle hzOneToSettle hzDuty hzOff hzLeave hzAbsent hzAll hzSearch hzMonthBefore hzMonthAfter hzThisMonth hzOpen hzClosedBy hzUntilShort hzShared hzNoNumber hzCounted hzCountedNotRun hzCountedRan hzWSeated hzAtGate hzWTwo hzWOver hzDriverLc hzConductorLc hzExtraDriver hzExtraConductor hzWEmpty hzWHeld hzWOffList hzWTwoMarks hzWLate hzWUnset hzAOnBus hzAGateAt hzADidNotRun hzAChooseWho hzAWentLater hzADidNotGo hzARan hzAAllRan hzAChooseRan hzAThey hzATheyOff hzAndMore hzAStored hzMade hzMadeReached hzSettled hzRanTitle hzTheList hzQ hzQSub hzQGoes hzQAbsent hzQAbsentS hzQLeave hzQLeaveS hzQMove hzQMoveS.
EXPORTS, verbatim (four order-2 slices are written against them):
```
WORDS
markWord(mark) -> 'On duty'|'Off'|'Leave'|'Absent'|'To settle'     (mark 'settle' for the last)
toneClass(mark) -> 'hz-t-duty'|'hz-t-off'|'hz-t-leave'|'hz-t-absent'|'hz-t-settle'
badge(mark) -> html          (<span class="k-badge hz-b-duty">On duty</span> | k-b-grey | k-b-blue | k-b-red | k-b-orange "To settle")
clock(ms) -> '06:00'         (IST, 24-hour, leading zero)
dayShort(date) -> '27 Dec'   (Kit.day)
monthName(ym, lang?) -> 'December 2026'     (toLocaleDateString 'en-IN' / 'hi-IN')
madeSub({ byName, madeAt, receivedAt, replaced }) -> string
names(list) -> 'Ramesh Kumar, Ajay Saini and 2 more'
bar({ title, before: { act, args, label, why }, after: { act, args, label, why } }) -> html   (why null = enabled; else aria-disabled + data-why)
stateLine({ text, icon: 'lock'|'check'|null, ok }) -> html
note(ctx, again) -> html     ('' | no signal: cloud-off + hzOffline | still arriving: clock + ctx.arriving(again); no signal wins)
state(kind, o) -> html       ('notHere' { what } | 'before' { first } | 'noOpen' | 'loadError' { act, what }: the words of UI §5.5)
itemCard(item, { wait, closed }) -> html
answerItem(ctx, card, run, said) -> Promise<boolean>
askWhy(h, { name, seatWord, reg, newName }) -> Promise<'absent'|'leave'|'move'|null>
dials(ctx) -> boolean        (false when ctx.desk; else !matchMedia('(hover: hover) and (pointer: fine)').matches: suppliers.js dials(), which is not exported)
```
- **itemCard** draws UI §5.2's `<article class="hz-item" data-item>` from the Item shape (cut §2.1: `{ id, kind, crewId, busId, title, facts, answers: [Answer, Answer] }`, with the kinds unset, seated, twoGates, overflow, empty, held, offList, twoMarks and late, and their facts and answers in the cut's table). It uses the words of UI §5.2's table and rules. answers[0] comes first. `<small>` is left out when an answer has no sub. "Counted for now" is hzCounted(markWord(answers[0].mark)), or for a bus item hzCountedNotRun when answers[0].ran === false and hzCountedRan when it is true. Answers carry data-act "hzAns" and data-args "<item id>:<i>". An answer with `opens` draws like any other (the host opens the sheet). A person item gets Kit.avatar 34; a bus item gets the grey bus tile. `wait` makes both answers aria-disabled with data-why hzWaitArrive, and `closed` does the same with hzClosedOther.
- **answerItem.** Both .hz-a of the card become aria-disabled, then run() is called (the host passes `function () { return NextHazri.answer(ctx, item, i); }`). On resolve, the card gets .sh-gone and the toast is `said` (shSavedPhone with no signal). On reject, the answers are enabled again and the toast is shNotSaved. Removing the card, the in-place counts and the focus are the host's (UI §5.2 step 4).
- **askWhy** is UI §10's markup, drawn in place inside h.el: it hides #fl-sp-q and replaces #fl-sp-body. The back row "Back to the list" (kitBackTo with hzTheList); h3.hz-q-t with tabindex -1, focused on draw; hzQSub; hzQGoes only when newName; three Kit.rows with act "hzQ", args absent, leave and move, with icons close (red), calendar (blue) and bus (grey), and subs that wrap (sh-wrap). A tap makes the three rows aria-disabled and resolves the answer. Back puts the search and the list back as they were, resolves null and focuses the search. Closing the sheet resolves null. It never writes and never closes the sheet: the seat picker (HZ3) does the writes.
- **madeSub** (UI §5.2): when made and received fall in the same minute, hzMade (name · time). When `replaced`, the server's time only. When made is more than 10 minutes before received, hzMadeReached with both. Otherwise hzMadeReached.

THE CHECK YOU ADD, test_next_hazri_ui.js: plain node, a non-zero exit on failure.
- **C1.** bash scripts/check-css-floor.sh on hazri.css exits 0, and on a copy with a nested `.hz-a { &:active { ... } }` appended it exits non-zero. hazri.css, comments stripped, has no #hex, no rgba( and no `inset:`, and a copy with `inset: 0` fails your check. Every var(--x) is defined in next/tokens.css, except --n. Every selector of UI §11 is present: read the block out of docs/v2/plan/crew-hazri-ui.md §11.
- **C3** for your 70 ids: non-empty English and Hindi, no emoji or symbol (test_next_s1.js's regex), and no '!'.
- **W1.** W.tIn('hi', id) gives the Hindi while W.lang() is 'en'. A '' Hindi gives the English. An unregistered id throws.
- **itemCard,** for each of the nine kinds: the head, the why, both answers in order with their subs, and the counted line. No <small> where there is none. aria-disabled and data-why for `wait` and for `closed`.
- **madeSub's** three cases, and names() with 2, 3 and 5 names.
- **askWhy's markup:** absent, leave, move in that order, with the names filled in, and hzQGoes only with newName.
- **answerItem** with a stub card: both answers disabled before run resolves and .sh-gone after; on reject, enabled again with shNotSaved. Use a hand-made element stub in node, or test_next_hazri_ui_browser.js. A new browser suite is built on v2_browser_kit.js with its <PREFIX>_PORT unset, and is not added to scripts/run-tests.py.
- **Break it:** swap the answer order in itemCard (red); empty one Hindi word (C3 red).

COMMON RULES (cut §7): run NO git command (eight builders share this tree; the integrator commits). Edit only your files; report anything else you need. Chrome 109 floor: no oklch(), color-mix(), CSS nesting, :has(), container queries, @starting-style or view transitions; ES5; no library and no polyfill. Tokens only: no hex, rgba(), inset shorthand, new token or new icon. Only transform and opacity move, with the kit's durations. Every rendered word is a W.register id with English and Hindi, with no emoji and no '!'. Use aria-disabled, never `disabled`. No phone number, licence number, PIN, token or secret anywhere: use 9000000001-style numbers. Browser runs: bash /mnt/project-files/garage-saathi-apple/tools-chrome-109/get-chrome109.sh /tmp/c109 (an empty local folder; never search /mnt/project-files), then CHROME_BIN=/tmp/c109/chrome109 python3 scripts/run-tests.py -q <names>. A check that cannot fail is decoration: break what each new check covers, watch it go red, restore it. Never weaken an existing check. Before you finish run your suite and: node test_next_caps.js, node test_next_kit.js, node test_next_frame.js, node test_next_s10.js, bash scripts/check-css-floor.sh next. REPORT: the files you changed (they must equal your list), each break-it, and what you could not do.

### HZ3: the night on the screens that exist (order 2, opus)

Slice HZ3 of crew-hazri (Saathi Next). Order 2. You move Tonight, the seat picker, the gate check's night, the night list and the Inbox onto the hazri night, add the seat picker's "Why?", and add the Inbox's hazri row. The cut is docs/v2/plan/crew-hazri-frontend-slices.md. Read its §0.3 (X3, X5, X6), §2.4, §2.5 and §5 (S4, S5, S6).

YOUR FILES (edit no other): next/screens/tonight.js; next/screens/inbox.js; test_next_floor.js; test_next_gate.js; test_next_s9.js (only the list at line 549, which gains 'hazri'); test_next_away.js (only an assertion this changes); test_next_hazri_tonight.js (new); test_next_hazri_tonight_browser.js (new).

READ: docs/v2/plan/crew-hazri-ux.md §0 points 3 and 4, §3.0, §3.3, §3.5, and §10 (the one night function, the seat picker bullet, the checks bullet). docs/v2/plan/crew-hazri-ui.md §2.2 (T1-T7), §2.3 (I1, I2), §4.1 (only where the host draws), §4.2, §10 (the seat picker's side: the writes, their order, the toasts, a failure, the free list), §12 (the rows for the "Why?" answers and Back to the list), §14.1 (your six ids), §16 C7, C8, C9, C16, §17. Read docs/v2/plan/crew-hazri-contract.md §2 (the night and its vectors), §4 (the seat picker's rows), §7 (the Inbox uses settle's `open`) and §8 (the gate stamps): the server stamps a gate check's `night` from its own clock. You rely on that; you do not build it. Where the contract and this brief differ, the contract wins; report it.

BUILD:
- **The boundary (T7).** tonight.js dayKey(ms) returns NextHazri.nightOf(ms) when root.NextHazri is loaded, and today's Night.dayKey only when it is not, so node suites that load tonight.js alone still run. rows(), listSpec's save (Night.setRunning under the hazri night, so a bus ticked at 00:30 lands on the evening's list), currentCheck() and the header's date line all use it, so until 06:00 Tonight shows the evening. inbox.js seatRows (:556) uses it too. currentCheck: a check is tonight's when `(c.night || nightOf(startedAt)) === nightOf(now)`, where `night` is the server's stamp (contract §8) and `nightOf(startedAt)` covers a check the server has not stamped yet; the 20-hour WINDOW_MS goes. **payload()'s `date` does not change**: the contract keeps it as the phone's calendar day (`Night.dayKey(at)`), and readers of the night use `night`.
- **T6.** dateLine(date) returns NextHazri.nightName(date) when loaded, else its own body. Add dateLine to the exports.
- **T1.** App.slotGroup('tonightTop', ctx) goes after the crew manager's fuel button and before the loading, unset, none and list branches, only when !reading, in every state.
- **T2, T3, T5 and UI §10.** seatSpec(args, ctx) accepts { busId, seat, why?, page?, backAs? } and returns page: !!args.page and backAs when given. On flOff, and on flPick when the seat has a holder, ask when ctx.can('hazri'), the bus is on tonight's list (runningIn(recFor(...))) and !args.why: `NextHazriUi.askWhy(h, { name: holder.name, seatWord, reg, newName })`. For 'absent' or 'leave', first NextHazri.write(ctx, { crewId: holder.id, date: tonight, mark }), then emptySeat(holder), then (flPick only) fillSeat(new), then close, then one toast: flTSeated or flTTakenOff plus hzMarkedTonight. 'move' writes no mark. null does nothing (askWhy put the list back). For every role with assignDriver, picking a name for a held seat empties the holder first (T3), whether or not the question is asked. With args.why set there is no question and no mark (the person's night wrote it), and T3 still holds. On a failure the toast is flTSeatFail and the picker stays open on its list (draw it again). A mark already written stays.
- **T4 and T5.** freeList gives each person `mark: NextHazri.markOf(cache, id, tonight)` ('absent'|'leave'|null). Those with a mark sort after those without, by name within each, with sub hzFreeAbsent or hzFreeLeave. Picking one seats him and calls NextHazri.markSeated(ctx, crewId, busId, seat), and the toast adds hzMarkedTonight. Tonight loads NextHazri.STORES only for a reader with hazri.
- **I1 and I2, inbox.js.** Append to KINDS `{ key: 'hazri', cap: 'hazri', band: 3, chip: 'waiting', tone: 'warn', get stores() { return root.NextHazri ? NextHazri.STORES : []; }, whole: true, build: hazriRows }`. hazriRows makes one row while NextHazri.open(cache, now) has an ended night with an item open and now >= that night's end + (INBOX_HOUR - END_HOUR) hours, i.e. 09:00 IST the morning after. Its title is hzInbox / hzInboxOne with the total. Its why is hzNightOf with nightName for one night, or hzInboxMany for several. Its right is actHours(hours since the oldest of those nights ended). It has **no `was`**, so it cannot be put away, and ref { date: the oldest }. openItem: `r.kind === 'hazri'` gives `ctx.open('hazriNight', { date: ref.date }, el)`.
- **Words.** Register hzMarkedTonight, hzFreeAbsent and hzFreeLeave in tonight.js, and hzInbox, hzInboxOne and hzInboxMany in inbox.js (node suites load inbox.js without the sheets), with the words of UI §14.1.

CONSUMES (all at call time; exact): NextHazri.nightOf(ms) -> 'YYYY-MM-DD'; nightName(date) -> string; nightBounds(date) -> { start, end }; END_HOUR (6); INBOX_HOUR (9); STORES; markOf(cache, crewId, date) -> 'duty'|'off'|'leave'|'absent'|null; markSeated(ctx, crewId, busId, seat) -> Promise<boolean>; write(ctx, { crewId, date, mark }) -> Promise<rec> (resolves at the local write); open(cache, now) -> { total, nights: [{ date, n, ended, endedAt }] } (oldest first). NextHazriUi.askWhy(h, { name, seatWord, reg, newName }) -> Promise<'absent'|'leave'|'move'|null>: it draws in place (hides #fl-sp-q, replaces #fl-sp-body) and never writes. Reused words: flTSeated, flTTakenOff, flTSeatFail.

THE CHECKS YOU ADD:
- **test_next_hazri_tonight.js** (node, with a fake DB as test_next_floor.js has):
  - At 00:30 IST rows() gives the evening's date and board.
  - The list save at 00:30 writes nl-<evening>.
  - payload() at 01:00 IST on the 27th keeps date '…-27' (the calendar day, contract §8).
  - A gate check stamped night '…-26' (started at 01:00 on the 27th) is currentCheck at 05:00 on the 27th, and is not currentCheck at 21:00 on the 27th. An unstamped check falls back to nightOf(startedAt).
  - freeList puts the marked last, with their subs.
  - T3's write order: emptySeat before fillSeat, and the old holder ends with busId null.
  - dateLine(d) === NextHazri.nightName(d) in 'en' and 'hi', and without NextHazri it still names the night.
  - The hazri Inbox row: none at 08:59 IST the morning after; one at 09:00; no `was`; gone once the item is answered (C16); none for office or driver (C2). openItem opens hazriNight at the oldest date.
- **test_next_hazri_tonight_browser.js** (Chrome 109 against the real server, built on v2_browser_kit.js with its <PREFIX>_PORT unset, not added to scripts/run-tests.py; the crew manager on a 360x740 phone):
  - C7: the question is asked on Take off and on picking a name for a held seat of a bus on tonight's list. It is not asked for a bus off the list, an empty seat, args.why, or a reader without hazri.
  - C8: "Did not come" writes Absent for tonight and takes him off. Picking a name for a held seat leaves the old holder on no seat: not Driver 2, not the overflow.
  - C9: seating a man marked Absent writes On duty by the seater, and the Absent stays in the night's history.
  - C5: the seat question in English and Hindi at 360x740, a 600px sheet at 1366x768, and the desk at 1366x768 and 1280x720. Every text element has scrollWidth <= clientWidth + 1, and nothing scrolls sideways.
- **Existing assertions this changes:** test_next_floor.js currentCheck at :368-370, test_next_s9.js:549, any gate `date` in test_next_gate.js, and test_next_away.js's seat row if its night moves. Change each on purpose and say why. Note: test_next_gate.js G3 was already red in this cut's baseline run, under a load average near 20; check it alone before you blame yourself.
- **Break it:** fillSeat without emptySeat (C8 red); drop the running test (C7 red); give the Inbox row a `was` (C16 red).

SEAM S1: the backend's slice H2 adds the `hazri` store to the phone's database (v2/db.js, v2/sync.js, v2/cache.js) and Sync.hazriClose / Sync.hazriMonth, pending the thread lead's yes. Until it lands, a browser check that saves a mark cannot pass. Say so; never edit v2/.

COMMON RULES (cut §7): run NO git command (eight builders share this tree; the integrator commits). Edit only your files; report anything else you need. Chrome 109 floor: no oklch(), color-mix(), CSS nesting, :has(), container queries, @starting-style or view transitions; ES5; no library and no polyfill. Tokens only, and only transform and opacity move. Every rendered word is a W.register id with English and Hindi, with no emoji and no '!'. Use aria-disabled, never `disabled`. A control a reader may not hold is absent. ctx.open, never Kit.sheet.open; NextJob.pickInto, never Kit.picker, inside a sheet; never more than two sheets. No phone number, licence number, PIN, token or secret in code, tests, fixtures or docs: use 9000000001-style numbers and XX00 HZ 0001-style registrations. v2/caps.js holds hazri and hazriClose from the backend's order-0 slice. If it does not yet, stub Caps in node tests and say so. Never edit v2/ or any server file. Browser runs: bash /mnt/project-files/garage-saathi-apple/tools-chrome-109/get-chrome109.sh /tmp/c109 (an empty local folder; never search /mnt/project-files), then CHROME_BIN=/tmp/c109/chrome109 python3 scripts/run-tests.py -q <names>. A check that cannot fail is decoration: break what each new check covers, watch it go red, restore it. Never weaken an existing check. If one is wrong, say so. Before you finish run your suites and: node test_next_caps.js, node test_next_kit.js, node test_next_frame.js, node test_next_s10.js, bash scripts/check-css-floor.sh next. REPORT: the files you changed (they must equal your list), each break-it, each existing assertion you changed and why, and what you could not do.

### HZ4: the night: hazriNight, hazriBus, hazriRan, Tonight's row (order 2, opus)

Slice HZ4 of crew-hazri (Saathi Next). Order 2. You build the night ("Who worked that night?"), its two choosing sheets, and Tonight's Hazri row. The cut is docs/v2/plan/crew-hazri-frontend-slices.md. Read its §2.1 (Night, Person, Item: the data you draw), §2.2 (NextHazriUi), §2.4 (sheet names and arguments) and §2.6 (your words).

YOUR FILES (edit no other): next/sheets/hazrinight.js (a stub is there, already wired into next/index.html and next/sw.js: replace it); test_next_hazri_night.js (new); test_next_hazri_night_browser.js (new).

READ: docs/v2/plan/crew-hazri-ux.md §3.1 ("What is put in front of them"), §3.2, and §4 rows "The night" and "On Tonight". docs/v2/plan/crew-hazri-ui.md §3 (paths), §4.1, §5 whole (layout, cards and answering, rows, desk, states, keyboard), §7, §12, §13, §14.1, §16 (C2, C5, C10), §17, D6, D14, D19, D20, D21.

BUILD in hazrinight.js (NextHazriNight, an ES5 house IIFE with module.exports):
- **`App.defineSheet('hazriNight', spec, { hazri: { id: 'hazri-night', where: 'sheet:hazriNight' } })`.** Args { date?, page? }; with no date it opens tonight's night, NextHazri.nightOf(ctx.now()). Draw UI §5 as written from NextHazri.night(cache, date, now). data-control 'hazri-night' goes on the body wrapper.
  - Items: NextHazriUi.itemCard(item, { wait: night.wait || <first copy still arriving>, closed }). `night.wait` is true while an ended night's stored record has not reached the phone. A tap on an answer with `opens` calls ctx.open('hazriBus', { date, busId: item.busId, itemId: item.id }) or ctx.open('hazriRan', { date, itemId: item.id }). Any other answer: NextHazriUi.answerItem(ctx, card, function () { return NextHazri.answer(ctx, item, i); }, toast).
  - A night with state 'notHere': with a signal, the skeleton, then NextHazri.fetchMonth(ctx, NextHazri.monthOf(date)) and a redraw; with none, or when it resolves false, NextHazriUi.state('notHere', ...). Never an empty night.
  - Then UI §5.2 step 4 is yours: 150 ms later, remove the card and update in place the "To settle · n" head, the counts line, the chips' counts and his row in his group. **No ctx.redraw**, so the search box keeps its text and focus. Focus goes to the next card's first answer, or to the search once none is left (removing the head).
  - Rows: Kit.row with the UI §5.3 sub in '<span class="hz-l sh-wrap">'. A person who is an item gets Kit.badge To settle. An unsent mark gets shNotSent, amber, on the right. Each group draws 200 rows, then shMore. The search redraws only #hz-n-groups. Chips: hzMk.
  - The unset-list row (assignDriver only) opens the existing 'nightList'. A list that says no buses run is the information row.
  - The foot opens ctx.open('hazriMonth', { ym: NextHazri.monthOf(date), page: true }).
  - A row opens ctx.open('hazriPerson', { crewId, date }), with { page: true } whenever it would be a third sheet (UI §3).
  - Arrows step one night. They are disabled at the first recorded night (hzFirstNight) and on tonight (hzIsTonight). After a step, focus returns to the pressed arrow.
  - Without hazri, the sheet is NextHazriUi.state('noOpen') and nothing else.
- **`App.defineSheet('hazriBus', spec, { hazri: { id: 'hazri-bus', where: 'sheet:hazriBus' } })`.** Args { date, busId, itemId }; UI §7.1. Names come from NextHazri.freeOn(cache, date, now, role), shown through NextJob.pickInto(h, { items, placeholder: W.t('flTSeatSearch'), back, pick, backLabel }). Save calls NextHazri.answer(ctx, item, 1, { people: [{ crewId, seat }] }), then closes back to the night, where the card fades.
- **`App.defineSheet('hazriRan', spec, { hazri: { id: 'hazri-ran', where: 'sheet:hazriRan' } })`.** Args { date, itemId }; UI §7.2. Ticks come from NextHazri.ranCandidates(cache, date), as rows drawn like tonight.js listSpec's (Kit.row with the fl-check tick). Save calls NextHazri.setRan(ctx, date, busIds).
- **The Tonight row:** `App.slot('tonightTop', { cap: 'hazri', sheet: 'hazriNight', icon: 'people', order: 10, control: 'hazri-night', title, sub, right, args })`, all from NextHazri.open(cache, now).
  - title: hzTitle.
  - sub: hzNightOf + nightName of the oldest earlier night with an item, else hzSoFar, else hzNothing.
  - right: hzNToSettle / hzOneToSettle in k-tone-amber, or nothing.
  - args: { date: the oldest open night, else tonight }.
  The host is slice HZ3's. Test your entry through App.slotRows('tonightTop', ctx).
- **Words:** register your 34 ids (hzNightBefore hzNightAfter hzIsTonight hzEnds hzEnded hzClosedOwner hzToSettleN hzSoFar hzNothing hzCounts hzNoGate hzNoGateOne hzEmptySeat hzEmptySeatOne hzGroupN hzSubGate hzSubEnd hzSubNow hzSubMarkedBus hzSubBy hzSubUntil hzUnsetSub hzMonthOf hzNobodyT hzNobodyS hzBusTitle hzNobody hzBusSave hzBusSaveOne hzChooseOne hzBusSaved hzRanSave hzRanSaveOne hzRanSaveNone), plus adPl_hazriNight ("Hazri: a night" / "हाज़िरी: एक रात"), adPl_hazriBus ("Hazri: who was on a bus" / "हाज़िरी: बस पर कौन था") and adPl_hazriRan ("Hazri: which buses ran" / "हाज़िरी: कौन-सी बसें चलीं").

CONSUMES (call time; exact):
- **NextHazri:** night(cache, date, now) -> Night { date, name, state, first, tonight, ended, endsAt, stored, wait, closed, list, items, people, counts, buses, late } (cut §2.1); open(cache, now) -> { total, nights: [{ date, n, ended, endedAt }] }; answer(ctx, item, i, extra) -> Promise; setRan(ctx, date, busIds) -> Promise; fetchMonth(ctx, ym) -> Promise<boolean>; freeOn(cache, date, now, role) -> [{ crewId, name, rec }]; ranCandidates(cache, date) -> [{ busId, reg, model, ticked }]; nightOf(ms); nightName(date); monthOf(date); END_HOUR; STORES (ctx.load(NextHazri.STORES)).
- **NextHazriUi:** itemCard(item, { wait, closed }) -> html; answerItem(ctx, card, run, said) -> Promise<boolean>; bar({ title, before, after }) -> html; stateLine({ text, icon, ok }) -> html; note(ctx, again) -> html; state(kind, o) -> html; markWord(mark); badge(mark); clock(ms); dayShort(date); names(list).
- **Also:** NextJob.pickInto(h, o); NextFleet.faceOf(rec); Kit.row/group/search/chips/button/skeleton/toast/avatar; ctx.open/rows/can/now/arriving/load. Reused words: flTSeatD1, flTSeatD2, flTSeatCon, flTSeatSearch, flTListSearch, flTUnsetTitle, flTNoneTitle.
- You read no field of a hazri record yourself (cut §0.2).

THE CHECKS YOU ADD:
- **test_next_hazri_night.js** (node):
  - The tonightTop entry draws for the crew manager and the supervisor, with the right sub and right in each case, and not for the office or a driver (C2).
  - The sheet opened as the office is shNoOpen alone.
  - Groups run On duty, Leave, Absent, Off, by name, with UI §5.3's sub lines and singular words at one.
  - Your ids have English and Hindi, no emoji, no '!' (C3).
- **test_next_hazri_night_browser.js** (Chrome 109 against the real server, built on v2_browser_kit.js with its <PREFIX>_PORT unset, not added to scripts/run-tests.py; a night fixture with 3 items):
  - C10: an answered card gets .sh-gone and is gone within 300 ms. The counts, the chips and his row change in place. The search keeps its text and focus. Focus lands on the next card's first answer.
  - The UI §5.5 states: loading is a skeleton with no search; while arriving, answers are disabled with hzWaitArrive; with no signal, the note shows and the row shows shNotSent; a night not on the phone; a night before the hazri began.
  - "Choose who was on it" opens hazriBus, and Save writes On duty for each person chosen, and the card fades. hazriRan's Save works.
  - C5: hazriNight, hazriBus and hazriRan in English and Hindi at 360x740, a 600px sheet at 1366x768, and the desk at 1366x768 and 1280x720. Every text element has scrollWidth <= clientWidth + 1, and nothing scrolls sideways.
- **Break it:** a full ctx.redraw() on answer (C10 red); drop the cap from the tonightTop entry (C2 red).

SEAM S1: the backend's slice H2 adds the `hazri` store to the phone's database (v2/db.js, v2/sync.js, v2/cache.js) and Sync.hazriClose / Sync.hazriMonth, pending the thread lead's yes. Until it lands, a browser check that saves a mark cannot pass. Say so; never edit v2/.

COMMON RULES (cut §7): run NO git command (eight builders share this tree; the integrator commits). Edit only your files; report anything else you need. Chrome 109 floor: no oklch(), color-mix(), CSS nesting, :has(), container queries, @starting-style or view transitions; ES5; no library and no polyfill. Tokens only, and only transform and opacity move. Every rendered word is a W.register id with English and Hindi, with no emoji and no '!'. Use aria-disabled, never `disabled`. A control a reader may not hold is absent. ctx.open, never Kit.sheet.open; NextJob.pickInto, never Kit.picker, inside a sheet; never more than two sheets. No phone number, licence number, PIN, token or secret in code, tests, fixtures or docs: use 9000000001-style numbers and XX00 HZ 0001-style registrations. v2/caps.js holds hazri and hazriClose from the backend's order-0 slice. If it does not yet, stub Caps in node tests and say so. Never edit v2/ or any server file. Browser runs: bash /mnt/project-files/garage-saathi-apple/tools-chrome-109/get-chrome109.sh /tmp/c109 (an empty local folder; never search /mnt/project-files), then CHROME_BIN=/tmp/c109/chrome109 python3 scripts/run-tests.py -q <names>. A check that cannot fail is decoration: break what each new check covers, watch it go red, restore it. Never weaken an existing check. Before you finish run your suites and: node test_next_caps.js, node test_next_kit.js, node test_next_frame.js, node test_next_s10.js, bash scripts/check-css-floor.sh next. REPORT: the files you changed (they must equal your list), each break-it, and what you could not do.

### HZ5: a person's night, hazriPerson (order 2, opus)

Slice HZ5 of crew-hazri (Saathi Next). Order 2. You build a person's night ("Why is this his mark?"). The cut is docs/v2/plan/crew-hazri-frontend-slices.md. Read its §2.1 (Night, Person, Late, Item), §2.2, §2.4 (sheet arguments, including seatPicker's) and §2.6 (your words).

YOUR FILES (edit no other): next/sheets/hazriperson.js (a stub is there, already wired into next/index.html and next/sw.js: replace it); test_next_hazri_person.js (new); test_next_hazri_person_browser.js (new).

READ: docs/v2/plan/crew-hazri-ux.md §3.2 step 5, §3.3 (last paragraph), §3.4, §3.6, §3.8, §4 row "A person's night", and §6 ("One number, two people"; "A closed month and a late arrival"). docs/v2/plan/crew-hazri-ui.md §3 (a page when it would be a third sheet), §6 whole (layout, the tap table, the late card, states), §12 (its rows), §13, §14.1, §16 (C5, C11, C12), §17, D7, D8, D12, D22.

BUILD in hazriperson.js (NextHazriPerson). `App.defineSheet('hazriPerson', spec, { hazri: { id: 'hazri-person', where: 'sheet:hazriPerson' } })`, with args { crewId, date, page? } and page: !!args.page. Find his Person in NextHazri.night(cache, date, now). If he is not there, show hzNotOnNight and nothing else. Draw UI §6.1 items 1 to 9 and the footer, as written:
- **The mark card** (.hz-now): the mark in NextHazriUi.toneClass, the sub lines, and the rests-on line from Person.rests.
- **His item:** NextHazriUi.itemCard and answerItem. Once it is answered, it fades and the mark card redraws.
- **Photos:** Person.gate.photo, and his crew-bank photo (NextFleet.faceOf(rec)), each through Kit.pic. A missing one is hzPicNoGate or hzPicNoBank. Nothing is compared.
- **The four mark rows** (act hzMark, args duty, off, leave or absent), with the current one checked. UI §6.2:
  - Before the end, a tap writes at once (NextHazri.write).
  - Leave writes this night and draws "Leave until": chips for Tonight only (or This night only), the next 6 nights through Kit.day, and Other date (Kit.field type date, min the next night, max 60 nights on). A choice calls NextHazri.writeLeave(ctx, crewId, date, until). A shorter end clears his later hand Leave marks.
  - On duty: NextJob.pickInto "Which bus?" from NextHazri.busChoices(cache, date, now), then for a driver "Which seat on {reg}?" with Driver 1 or Driver 2. A conductor's seat is Conductor.
  - After the end, a tap only chooses, and the reason field (.hz-reason, maxlength 200) draws. The footer's "Save the change" is aria-disabled until a different mark is chosen (hzPickFirst) and the reason has a letter (hzWriteWhy). Save writes with the reason ("Saving" while it waits), then redraws with the new mark and history.
- **A closed month:** for a reader without hazriClose, the four rows become one muted lock row, hzClosedOther. The owner changes with a reason.
- **"Put somebody on his seat":** only for tonight, while he is marked Absent or Leave and still holds a seat on a bus on tonight's list. It calls `ctx.open('seatPicker', { busId, seat, why: 'absent'|'leave', page: true, backAs: his name })`. The seat picker (slice HZ3) then does not ask, and writes no mark.
- **Call,** from NextHazri.ownNumber(rec, drivers):
  - his number alone, on a phone (NextHazriUi.dials(ctx)): a row hzCall that sets root.location.href = 'tel:+91' + last10;
  - his number alone, on the desk: an information row hzNumber with the number;
  - a shared number: a muted hzShared with the other's name;
  - no number: a muted hzNoNumber.
- **History,** from NextHazri.history(cache, crewId, date): newest first, the stored mark last (hzAStored), reasons as hzHistWhy, and hzHistNone when there are none. The rows have no act.
- **The late card** (UI §6.3), only for a reader with hazriClose, from Night.late for him. "Leave it as stored" calls NextHazri.leaveAsStored(ctx, late). "Take it" chooses that mark and draws the reason.
- **Dirty:** typing a reason makes the sheet dirty, so the kit asks on close.
- **States:** UI §6.4, through NextHazriUi.state and note. While night.wait is true, the four mark rows and the item's answers are aria-disabled with hzWaitArrive, as for the first copy arriving. A night with state 'notHere' asks NextHazri.fetchMonth(ctx, NextHazri.monthOf(date)) when there is a signal, and shows the 'notHere' state otherwise.
- **Words:** register your 38 ids (hzWasOn hzRestsGate hzRestsEnd hzRestsNow hzRestsMark hzRestsNothing hzPicGate hzPicBank hzPicNoGate hzPicNoBank hzMarkHead hzDutySub hzOffSub hzLeaveSub hzAbsentSub hzNow hzWhichBus hzWhichSeat hzUntil hzTonightOnly hzThisNightOnly hzOtherDate hzLeaveSaved hzWhyQ hzWhyPh hzSaveChange hzPickFirst hzWriteWhy hzPutSeat hzCall hzNumber hzHistory hzHistWhy hzHistNone hzNotOnNight hzLateT hzLeaveIt hzTakeIt), plus adPl_hazriPerson ("Hazri: a person's night" / "हाज़िरी: एक व्यक्ति की रात").

CONSUMES (call time; exact):
- **NextHazri:** night(cache, date, now) -> Night with people: [Person { crewId, name, role, rec, mark, busId, reg, seat, rests, until, item, unsent, gate }], late: [Late], ended, tonight, closed, wait, state (cut §2.1); fetchMonth(ctx, ym) -> Promise<boolean>; history(cache, crewId, date) -> [{ mark, byName, madeAt, receivedAt, replaced, reason, stored }]; busChoices(cache, date, now) -> [{ busId, reg }]; ownNumber(rec, drivers) -> { last10, shared: [{ crewId, name }] }; write(ctx, { crewId, date, mark, busId?, seat?, reason? }) -> Promise<rec>; writeLeave(ctx, crewId, date, until) -> Promise; answer(ctx, item, i) -> Promise; leaveAsStored(ctx, late) -> Promise; nightName(date).
- **NextHazriUi:** itemCard, answerItem, markWord, toneClass, badge, madeSub, clock, dayShort, dials, note, state (signatures in cut §2.2).
- **Also:** NextJob.pickInto(h, { items, placeholder, back, pick, backLabel }); NextFleet.faceOf; Kit.pic/row/group/chips/field/button/toast. Reused words: flTSeatD1, flTSeatD2, flTSeatCon, flTListSearch, n4FlLoadError, kitBackTo. The seat picker's arguments (slice HZ3): { busId, seat, why, page: true, backAs }.

THE CHECKS YOU ADD:
- **test_next_hazri_person.js** (node):
  - Rows and states by role: a supervisor in a closed month has no mark rows; the owner has the rows and the late card; the office gets shNoOpen.
  - The Call row for own, shared and no number, on a phone and on the desk.
  - Your ids have English and Hindi, no emoji, no '!'.
- **test_next_hazri_person_browser.js** (Chrome 109 against the real server, built on v2_browser_kit.js with its <PREFIX>_PORT unset, not added to scripts/run-tests.py):
  - C11: on an ended night a mark row only chooses. Save is aria-disabled until a different mark and a reason exist, and then it writes the reason.
  - C12: in a closed month a supervisor sees no mark rows and no enabled answer. The owner sees them, and Save needs a reason.
  - Before the end a tap writes. A later Leave chip writes each night, and a shorter end clears the later ones. On duty asks for the bus, then the seat.
  - "Put somebody on his seat" opens the seat picker with page true and why (spy on App.sheet or ctx.open).
  - C5: hazriPerson in English and Hindi at 360x740, a 600px sheet at 1366x768, and the desk at 1366x768 and 1280x720. Every text element has scrollWidth <= clientWidth + 1, and nothing scrolls sideways.
- **Break it:** write on the mark row's tap after the end (C11 red); gate the rows on hazri instead of hazriClose (C12 red).

SEAM S1: the backend's slice H2 adds the `hazri` store to the phone's database (v2/db.js, v2/sync.js, v2/cache.js) and Sync.hazriClose / Sync.hazriMonth, pending the thread lead's yes. Until it lands, a browser check that saves a mark cannot pass. Say so; never edit v2/.

COMMON RULES (cut §7): run NO git command (eight builders share this tree; the integrator commits). Edit only your files; report anything else you need. Chrome 109 floor: no oklch(), color-mix(), CSS nesting, :has(), container queries, @starting-style or view transitions; ES5; no library and no polyfill. Tokens only, and only transform and opacity move. Every rendered word is a W.register id with English and Hindi, with no emoji and no '!'. Use aria-disabled, never `disabled`. A control a reader may not hold is absent. ctx.open, never Kit.sheet.open; NextJob.pickInto, never Kit.picker, inside a sheet; never more than two sheets. No phone number, licence number, PIN, token or secret in code, tests, fixtures or docs: use 9000000001-style numbers and XX00 HZ 0001-style registrations. v2/caps.js holds hazri and hazriClose from the backend's order-0 slice. If it does not yet, stub Caps in node tests and say so. Never edit v2/ or any server file. Browser runs: bash /mnt/project-files/garage-saathi-apple/tools-chrome-109/get-chrome109.sh /tmp/c109 (an empty local folder; never search /mnt/project-files), then CHROME_BIN=/tmp/c109/chrome109 python3 scripts/run-tests.py -q <names>. A check that cannot fail is decoration: break what each new check covers, watch it go red, restore it. Never weaken an existing check. Before you finish run your suites and: node test_next_caps.js, node test_next_kit.js, node test_next_frame.js, node test_next_s10.js, bash scripts/check-css-floor.sh next. REPORT: the files you changed (they must equal your list), each break-it, and what you could not do.

### HZ6: the month: hazriMonth, the file, Close, People's row (order 2, sonnet)

Slice HZ6 of crew-hazri (Saathi Next). Order 2. You build "Hazri for the month", its download, the owner's Close, and the row on People. The cut is docs/v2/plan/crew-hazri-frontend-slices.md. Read its §2.1 (Month, MonthPerson), §2.2, §2.3 (W.tIn), §2.4 and §2.6.

YOUR FILES (edit no other): next/sheets/hazrimonth.js (a stub is there, already wired into next/index.html and next/sw.js: replace it); test_next_hazri_month.js (new); test_next_hazri_month_browser.js (new).

READ: docs/v2/plan/crew-hazri-ux.md §3.7 steps 1, 3 and 4, §4 rows "Hazri for the month" and "On People", and §6 ("A closed month and a late arrival"; "The slowest machine in the office"). docs/v2/plan/crew-hazri-ui.md §3, §4.3, §8 whole (layout and the footer table; the strip, whose stripStyle you use as written; Close; the file; states; keyboard), §12, §13, §14.1, §15 (why one strip), §16 (C2, C5, C13, C14, C17, C18), §17, D4, D9, D10, D23, D24, D25.

BUILD in hazrimonth.js (NextHazriMonth). `App.defineSheet('hazriMonth', spec, { hazri: { id: 'hazri-month', where: 'sheet:hazriMonth' }, hazriClose: { id: 'hazri-close', where: 'sheet:hazriMonth' } })`, with args { ym?, page? }; with no ym it opens the current month. Draw UI §8.1 as written from NextHazri.month(cache, ym, now). A month with state 'notHere' (older than the phone holds) asks NextHazri.fetchMonth(ctx, ym) when there is a signal, showing the skeleton, then draws; with no signal, or when it resolves false, NextHazriUi.state('notHere', ...). Never 164 empty strips.
- **The wrapper:** the body sits in `<div style="--n:N">`.
- **The bar:** NextHazriUi.bar. "Month after" is disabled on the current month (hzThisMonth), and "Month before" on the hazri's first month (hzFirstNight).
- **The state line:** hzOpen, or when closed, the check icon with hzClosedBy, ok.
- **The note.**
- **Arrived after closing:** only for a reader with hazriClose. Each row opens hazriPerson { crewId, date, page: true }.
- **To settle:** a row per night, each opening hazriNight { date }.
- **The legend:** the "– Not recorded" key only when month.nr.
- **Totals:** hzTotals, with thousands grouped.
- **The Download row.**
- **Search and chips:** search hz-mq, and chips hzWho (All, Drivers, Conductors).
- **The sticky head,** aria-hidden, with the hz-scale numbers.
- **Rows:**
  - Each row is a button.hz-mrow, with its strip span styled by stripStyle(marks). The marks come from MonthPerson.nights: 'settle' when open, else s.
  - Totals use hz-z for 0 and hz-ab for Absent above 0. The aria-label is hzRowAria.
  - 200 rows draw, then shMore.
  - A row opens ctx.open('hazriPersonMonth', { crewId, ym }).
- **The footer,** for hazriClose only, per §8.1's table:
  - Close opens Kit.dialog (§8.3), then NextHazri.close(ctx, ym), which waits for the server. The button reads "Closing" and is disabled while it waits.
  - On OK, the state line turns green, the footer goes, the toast is hzClosed, and focus goes to the sheet title.
  - Refused or failed (close resolves { ok: false, why }, for example why 'items_open' when another phone answered late): the button comes back, the toast is shNotSaved, and the month is redrawn so the footer shows what blocks it. The month is never drawn as closed before { ok: true } (contract §13).
- **Download** (§8.4):
  - Build the file in the page and save it through a Blob link, as app.js exportCrewCsv does: a BOM, every cell quoted, CRLF.
  - English whatever the app's language (W.tIn('en', ...)), named hazri-YYYY-MM.csv.
  - Disabled with no signal (shOffline) and while the first copy arrives (hzWaitArrive).
  - Never a phone number, Aadhaar, salary, bus, reason or marker in it.
- **For tests,** export stripStyle(marks) and csv(month, o).
- **The People row:** `App.slot('peopleTop', { cap: 'hazri', sheet: 'hazriMonth', icon: 'calendar', order: 5, control: 'hazri-month', title, sub, right, args })`:
  - title: hzMonthTitle.
  - sub: NextHazriUi.monthName of the current month.
  - right: this month's open items as hzNToSettle / hzOneToSettle in k-tone-amber, or nothing.
  - args: { ym: current }.
  The host exists in next/screens/fleet.js (not yours).
- **Words:** register your 25 ids (hzMonthTitle hzLateN hzLateSub hzTotals hzDownload hzDownloadSub hzDownloaded hzDrivers hzConductors hzName hzLD hzLO hzLL hzLA hzRowAria hzClose hzSettleFirst hzSettleFirstOne hzMonthNotEnded hzCloseQ hzCloseBody hzCloseOk hzNotNow hzClosing hzClosed), plus adPl_hazriMonth ("Hazri for the month" / "महीने की हाज़िरी").

CONSUMES (call time; exact):
- **NextHazri:** month(cache, ym, now) -> Month { ym, name, n, state, first, current, ended, closed, open, people: [MonthPerson { crewId, name, role, rec, reg, leftOn, nights: [{ date, s, open, reg?, seat?, until? }], totals }], totals, late, nr } (cut §2.1); open(cache, now); close(ctx, ym) -> Promise<{ ok, why?, nights? }>; fetchMonth(ctx, ym) -> Promise<boolean>; monthOf(date); nightName(date); STORES.
- **NextHazriUi:** bar, stateLine, note, state, monthName, markWord, badge.
- **Also:** W.tIn(lang, id, args); Kit.dialog/row/group/search/chips/button/toast/skeleton.

THE CHECKS YOU ADD:
- **test_next_hazri_month.js** (node):
  - C17: stripStyle for 31 nights gives two layers of 62 stops, and night 14 'absent' gives var(--red) between 41.935% and calc(45.161% - 1px).
  - C14: csv starts with the BOM; CRLF; the three head lines; one line per person, by name; the key line; D? for an open item; '=1+1 for a name =1+1; no /\d{10}/ anywhere.
  - The footer for each state, for the owner; no footer without hazriClose.
  - The People row for the owner, the supervisor and the crew manager, and not for the office (C2).
  - Your ids have English and Hindi, no emoji, no '!'.
- **test_next_hazri_month_browser.js** (Chrome 109 against the real server, built on v2_browser_kit.js with its <PREFIX>_PORT unset, not added to scripts/run-tests.py):
  - C13: the owner with an item open gets hzSettleFirst, which opens the oldest night. With none open, the dialog appears, and after OK the state line is green.
  - C18: .hz-scale computes display none below 600px and grid from 600px. .hz-head is sticky, and its top equals the body's top after 3,000px of scroll.
  - Download is disabled with no signal.
  - C5: hazriMonth, the Close dialog and the footer, in English and Hindi at 360x740, a 600px sheet at 1366x768, and the desk at 1366x768 and 1280x720.
- **Break it:**
  - drop the 1px gap (C17 red);
  - draw Close whatever the count (C13 red);
  - remove the apostrophe guard (C14 red);
  - override the 600px .hz-scale rule from the page, never in hazri.css, which is HZ2's (C18 red).

SEAM S1: the backend's slice H2 adds the `hazri` store to the phone's database (v2/db.js, v2/sync.js, v2/cache.js) and Sync.hazriClose / Sync.hazriMonth, pending the thread lead's yes. Until it lands, a browser check that saves a mark cannot pass. Say so; never edit v2/.

COMMON RULES (cut §7): run NO git command (eight builders share this tree; the integrator commits). Edit only your files; report anything else you need. Chrome 109 floor: no oklch(), color-mix(), CSS nesting, :has(), container queries, @starting-style or view transitions; ES5; no library and no polyfill. Tokens only, and only transform and opacity move. Every rendered word is a W.register id with English and Hindi, with no emoji and no '!'. Use aria-disabled, never `disabled`. A control a reader may not hold is absent. ctx.open, never Kit.sheet.open; never more than two sheets. No phone number, licence number, PIN, token or secret in code, tests, fixtures or docs: use 9000000001-style numbers and XX00 HZ 0001-style registrations. v2/caps.js holds hazri and hazriClose from the backend's order-0 slice. If it does not yet, stub Caps in node tests and say so. Never edit v2/ or any server file. Browser runs: bash /mnt/project-files/garage-saathi-apple/tools-chrome-109/get-chrome109.sh /tmp/c109 (an empty local folder; never search /mnt/project-files), then CHROME_BIN=/tmp/c109/chrome109 python3 scripts/run-tests.py -q <names>. A check that cannot fail is decoration: break what each new check covers, watch it go red, restore it. Never weaken an existing check. Before you finish run your suites and: node test_next_caps.js, node test_next_kit.js, node test_next_frame.js, node test_next_s10.js, bash scripts/check-css-floor.sh next. REPORT: the files you changed (they must equal your list), each break-it, and what you could not do.

### HZ7: a person's month, Send, the person sheet (order 2, sonnet)

Slice HZ7 of crew-hazri (Saathi Next). Order 2. You build a person's month ("What did he do each night?"), Send on WhatsApp, and the person sheet's duty nights row, in place of "Days in" for crew. The cut is docs/v2/plan/crew-hazri-frontend-slices.md. Read its §2.1 (MonthPerson), §2.2, §2.3 (W.tIn), §2.4, §2.6 and §5 (S13).

YOUR FILES (edit no other): next/sheets/hazripersonmonth.js (a stub is there, already wired into next/index.html and next/sw.js: replace it); next/screens/fleet.js (F1 and F2 only); test_next_hazri_personmonth.js (new); test_next_hazri_personmonth_browser.js (new).

READ: docs/v2/plan/crew-hazri-ux.md §3.7 steps 2 and 5, §4 rows "A person's month" and "On the person sheet", §5 row 7, and §6 ("One number, two people"; "People who are not simple"; "WhatsApp where it cannot open"). docs/v2/plan/crew-hazri-ui.md §2.4 (F1, F2), §3, §4.4, §9 whole (layout and the Send table, states, desk, the message), §12, §14.1, §16 (C5, C15, C20), §17, D11, D15.

BUILD:
- **The sheet,** in hazripersonmonth.js (NextHazriPersonMonth): `App.defineSheet('hazriPersonMonth', spec, { hazri: { id: 'hazri-person-month', where: 'sheet:hazriPersonMonth' } })`, with args { crewId, ym?, page? }. Draw UI §9.1 from NextHazri.personMonth(cache, crewId, ym, now), with NextHazri.month(cache, ym, now) for closed, ended, first and current:
  - the bar and the state line;
  - tiles (Kit.tile, .hz-tiles): On duty with unit hzNightsUnit, Off, Leave, Absent;
  - To settle rows, each opening hazriPerson { crewId, date, page: true };
  - Each night rows: the title is the short weekday then Kit.day. The sub is bus · seat for On duty, hzUntilShort on the first night of a Leave run, or hzNotEnded tonight. The right is NextHazriUi.badge. The chevron opens hazriPerson as a page.
  - A run of 'nr' nights is one muted row, hzRunNr. A man who left ends with hzLeftOn.
  - A month with state 'notHere' asks NextHazri.fetchMonth(ctx, ym) when there is a signal, then draws; otherwise NextHazriUi.state('notHere', ...).
- **The footer:** Send (Kit.button, icon chat, act hzSend), per §9.1's table, from the month's close and NextHazri.ownNumber(rec, drivers). It is enabled only for a closed month and his own number; otherwise it is aria-disabled with hzSendWhy, hzShared (with the name) or hzNoNumber.
- **Send:**
  - Build the message of §9.4 with W.tIn('hi', ...), then a blank line, then W.tIn('en', ...). Month and weekday names come from toLocaleDateString 'hi-IN' / 'en-IN'.
  - Open it with root.open('https://wa.me/91' + last10 + '?text=' + encodeURIComponent(msg), '_blank', 'noopener').
  - When !NextHazriUi.dials(ctx), also navigator.clipboard.writeText(msg) and toast hzCopied.
  - It writes nothing.
  - Export message(...) for tests.
- **The row's entry:** `App.slot('personHazri', { cap: 'hazri', sheet: 'hazriPersonMonth', icon: 'calendar', order: 10, control: 'hazri-person-month', title, right, args })`:
  - title: function (ctx, d), giving NextHazri.onHazri(d, ctx.rows('users')) ? W.t('hzDutyNights', [month name]) : null.
  - right: his On duty total from personMonth (ended nights plus tonight's proposal).
  - args: { crewId: d.id, ym: current }.
- **fleet.js personSpec, F1:** draw App.slotGroup('personHazri', ctx, d, head) between the "Last 90 days" group and personSignin, with head W.t('hzTitle'). Evaluate that word only when a row survives: node suites load fleet.js without the hazri files, and W.t throws on an unregistered id.
- **fleet.js personSpec, F2:** draw the n4FlAttendance ("Days in") row only for a record NextHazri.onHazri(d, ctx.rows('users')) says is not on the hazri. When NextHazri is not loaded, draw it as today. Touch nothing else in fleet.js.
- **Words:** register your 13 ids (hzNightsUnit hzEachNight hzNotEnded hzRunNr hzLeftOn hzSend hzSendWhy hzCopied hzMsgHead hzMsgDuty hzMsgOthers hzMsgDates hzDutyNights), plus adPl_hazriPersonMonth ("Hazri: a person's month" / "हाज़िरी: एक व्यक्ति का महीना").

CONSUMES (call time; exact):
- **NextHazri:** personMonth(cache, crewId, ym, now) -> MonthPerson { crewId, name, role, rec, reg, leftOn, nights: [{ date, s, open, reg?, seat?, until? }], totals: { duty, off, leave, absent } } (cut §2.1); month(cache, ym, now) -> Month (state, closed: { byName, at } | null, ended, first, current); fetchMonth(ctx, ym) -> Promise<boolean>; ownNumber(rec, drivers) -> { last10, shared: [{ crewId, name }] }; onHazri(rec, users) -> boolean (the contract's roster rule; pass ctx.rows('users')); monthOf(date); nightName(date).
- **NextHazriUi:** bar, stateLine, note, state, badge, monthName, dayShort, dials, markWord.
- **Also:** W.tIn(lang, id, args); Kit.tile/row/group/button/toast; App.slotGroup. Role words already registered: n4FlRoleDriver / n4FlRoleConductor (fleet.js) or flTRoleDriver / flTRoleCon (tonight.js).

THE CHECKS YOU ADD:
- **test_next_hazri_personmonth.js** (node):
  - The message for a closed December equals UI §9.4's two blocks, for a fixture with obviously invented names. A mark with no nights has no dates line.
  - Send's state for each row of §9.1's table.
  - The personHazri entry: a null title for a garage-login record; drawn for a crew record, and only with hazri (C2, C20).
  - F2: a crew record's person sheet has no "Days in" and a garage-login record's does, with and without NextHazri loaded.
  - Your ids have English and Hindi, no emoji, no '!'.
- **test_next_hazri_personmonth_browser.js** (Chrome 109 against the real server, built on v2_browser_kit.js with its <PREFIX>_PORT unset, not added to scripts/run-tests.py):
  - C15: Send is aria-disabled in an open month, and for a shared number with hzShared. In a closed month window.open gets https://wa.me/91 plus 10 digits, with both blocks. On the desk the clipboard holds the same text. Stub window.open and the clipboard in the page.
  - C20: the duty nights figure equals the month's On duty total for him.
  - C5: hazriPersonMonth and its footer in English and Hindi at 360x740, a 600px sheet at 1366x768, and the desk at 1366x768 and 1280x720.
- **Break it:** leave n4FlAttendance unconditional (C20 red); send in an open month (C15 red).

SEAM S1: the backend's slice H2 adds the `hazri` store to the phone's database (v2/db.js, v2/sync.js, v2/cache.js) and Sync.hazriClose / Sync.hazriMonth, pending the thread lead's yes. Until it lands, a browser check that saves a mark cannot pass. Say so; never edit v2/.

COMMON RULES (cut §7): run NO git command (eight builders share this tree; the integrator commits). Edit only your files; report anything else you need. Chrome 109 floor: no oklch(), color-mix(), CSS nesting, :has(), container queries, @starting-style or view transitions; ES5; no library and no polyfill. Tokens only, and only transform and opacity move. Every rendered word is a W.register id with English and Hindi, with no emoji and no '!'. Use aria-disabled, never `disabled`. A control a reader may not hold is absent. ctx.open, never Kit.sheet.open; never more than two sheets. No phone number, licence number, PIN, token or secret in code, tests, fixtures or docs: use 9000000001-style numbers and XX00 HZ 0001-style registrations. v2/caps.js holds hazri and hazriClose from the backend's order-0 slice. If it does not yet, stub Caps in node tests and say so. Never edit v2/ or any server file. Browser runs: bash /mnt/project-files/garage-saathi-apple/tools-chrome-109/get-chrome109.sh /tmp/c109 (an empty local folder; never search /mnt/project-files), then CHROME_BIN=/tmp/c109/chrome109 python3 scripts/run-tests.py -q <names>. A check that cannot fail is decoration: break what each new check covers, watch it go red, restore it. Never weaken an existing check. Before you finish run your suites and: node test_next_caps.js, node test_next_kit.js, node test_next_frame.js, node test_next_s10.js, bash scripts/check-css-floor.sh next. REPORT: the files you changed (they must equal your list), each break-it, and what you could not do.

### HZ8: the ways through and the budgets (order 3, opus)

Slice HZ8 of crew-hazri (Saathi Next). Order 3. It runs on the assembled whole, after HZ1-HZ7. You add the checks that cross sheets, and the speed budgets. You change no app file: a check that finds a fault is reported against the slice that owns the code (the table in the cut, docs/v2/plan/crew-hazri-frontend-slices.md §1). Read the cut's §0.3 (X9, X10), §2.4 (sheet names and arguments) and §5 (S1, S8, S14).

YOUR FILES (edit no other): test_next_hazri_paths_browser.js (new); test_next_hazri_speed_browser.js (new).

READ: docs/v2/plan/crew-hazri-ux.md §6 ("The slowest machine in the office"; "Volume") and §7. docs/v2/plan/crew-hazri-ui.md §3 (paths; the two-sheet rule), §5.6, §6.2 ("Put somebody on his seat"), §8.6, §13 (reduced motion), §15 whole (method; B1-B8), and §16 (C4, C6, C19, C21). Read docs/v2/plan/crew-hazri-contract.md for the stores you seed.

BUILD (both suites run on Chrome 109 against the real server, built on v2_browser_kit.js with <PREFIX>_PORT unset, and are not added to scripts/run-tests.py):
- **test_next_hazri_paths_browser.js:**
  - **C6,** as the crew manager on a 360x740 phone: Tonight's Hazri row, then hazriNight, then a person, then "Put somebody on his seat". At every step there are at most two `.k-sheet:not(.k-page)`, and only the top entry takes taps. Back returns to the person's night as it was.
  - **C21,** as the owner on the desk at 1366x768, by keyboard alone, with keys given to the page as events as test_next_dieselcal_browser.js does: open the month, Tab to a row, Enter, Tab to a night, Enter, choose a mark, type a reason, Save, and land on the person's night with the new mark.
  - **C19,** with prefers-reduced-motion: reduce emulated: .hz-in computes no animation, and .hz-a:active no transform.
- **test_next_hazri_speed_browser.js (C4):** B1-B8 of UI §15 at 6x (t.throttle(6) from v2_browser_kit.js).
  - **The fixture:** 164 people (107 drivers, 57 conductors), enough buses, and a full year of stored nights (about 60,000 marks), seeded in the server's real stores (per the contract) through the kit's FIXTURE. Use UI §15's mix: On duty 70%, Off 19%, Leave 5%, Absent 4.5%, To settle 1.5%, every 37th person with 9 nights not recorded, and one night with 3 items.
  - **Each budget** is the fastest of five after one warm-up, timed to the next frame (requestAnimationFrame, then a task) as §15's method says. It is judged only when os.loadavg()[0] < 6; otherwise print "not judged: the machine is too busy (load x)" (the house rule, test_next_changelog_browser.js). Print every figure, with the machine named.
  - **The budgets:**
    - B1: a month stepped, to its 164 rows drawn: 150 ms or less.
    - B2: a night opened or stepped, with 164 people and 3 items: 200 ms or less.
    - B3: a person's month: 50 ms or less.
    - B4: a 600px scroll step of the month, 90th percentile: 60 ms or less.
    - B5: an answer tapped, to its card starting to fade: 100 ms or less.
    - B6: the seat picker's "Why?" drawn: 50 ms or less.
    - B7: NextHazri.month built from the year of marks for one month: 50 ms or less.
    - B8: the person sheet opened with and without the duty nights row: no more than 5 ms apart.

CONSUMES: the assembled app, and the sheet arguments in cut §2.4: hazriNight { date?, page? }, hazriPerson { crewId, date, page? }, hazriMonth { ym?, page? }, hazriPersonMonth { crewId, ym?, page? }, seatPicker { busId, seat, why?, page?, backAs? }. Also NextHazri.month(cache, ym, now) for B7, and the contract's stores for seeding.

BREAK IT, each once, by an override injected in the page (never by editing another slice's file), and say how:
- open the seat picker without page (C6 red);
- drop the focus restore after a redraw (C21 red);
- remove content-visibility from .hz-mrow (B1 and B4 red);
- delete the reduced-motion block (C19 red).
REPORT the measured numbers, the load during each run, which budgets were not judged, and each fault found and the slice that owns it.

SEAM S1: the backend's slice H2 adds the `hazri` store to the phone's database (v2/db.js, v2/sync.js, v2/cache.js), pending the thread lead's yes. Until it lands, your paths cannot save a mark and the fixture cannot reach a phone. Say so; never edit v2/.

COMMON RULES (cut §7): run NO git command (eight builders share this tree; the integrator commits). Edit only your files; report anything else you need. No phone number, licence number, PIN, token or secret in code, tests, fixtures or docs: use 9000000001-style numbers and XX00 HZ 0001-style registrations. Browser runs: bash /mnt/project-files/garage-saathi-apple/tools-chrome-109/get-chrome109.sh /tmp/c109 (an empty local folder; never search /mnt/project-files), then CHROME_BIN=/tmp/c109/chrome109 python3 scripts/run-tests.py -q <names>. A check that cannot fail is decoration: break what each new check covers, watch it go red, restore it. Never weaken an existing check. Before you finish run your suites and: node test_next_caps.js, node test_next_kit.js, node test_next_frame.js. REPORT: the files you changed (they must equal your list), each break-it, and every figure with its load.
