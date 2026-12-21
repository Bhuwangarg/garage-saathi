# Bus timing: UI spec (stage 2)

**Stage 2 (UI) of `docs/v2/PIPELINE.md`. Slug: `bus-timing`.** Written 2026-12-21. Builds to `bus-timing-ux.md`
(cleared for stage 2 by Harsh, 21 Dec 2026, owner's questions open with the defaults in its last section). Saathi
Next only (`next/`); nothing in `v2/` draws this feature.

The floor holds: Chrome 109 on Windows 7, ES5 plain script, no framework, no polyfill, no `oklch()`, no
`color-mix()`, no CSS nesting, no `@starting-style`, no view transitions, no emoji in a rendered string, icons from
`next/icons.js` only, motion on `transform` and `opacity` only. Every colour is a token from `next/tokens.css`;
**no token is added**. Every Hindi line below is new, the author's draft, for the owner's review list (as
`next/words.js` says of its own drafts); none is left `''`.

Decided before this stage and not reopened here: one screen id `ontime`; three segments Now / Day / What to fix;
a trip drill-down as a sheet; entered from a row at the top of Fleet > Buses; capability `busTiming` (owner,
supervisor); data from `GET /bus/now`, `GET /bus/day?date=`, `GET /bus/fix`; corrections through
`POST /bus/assign {date, serviceId, reg|null}` and `POST /bus/map {rbId, itsId, confirm}`.

---

## 0. Files, globals and seams

| File | What | New or changed |
|---|---|---|
| `next/screens/ontime.js` | global `NextOnTime`; words (prefix `bt`); the `ontime` screen, the `ontime` and `btTrip` sheets, the `busesTop` slot entry; pure helpers `rowsNow(json, now)`, `rowsDay(json)`, `rowsFix(json)`, `pct(ok, n)`, `hm(ms)` that `test_next_ontime.js` calls with no DOM | new |
| `next/screens/ontime.css` | the `bt-` classes of section 7, tokens only | new |
| `next/index.html` | loads the two files above, after `kit.js`, `app.js` and before `desk.js` is mounted (order does not matter for correctness: every lookup is at draw time, as the other slices do) | changed |
| `next/desk.js` | **one** entry added to `ITEMS`, after `buses` (section 6.1) | changed, one line |
| `next/screens/fleet.js` | **not edited.** The entry row goes through the existing `busesTop` slot, which `busesBody` already draws (`fleet.js` line 347) and `busmap.js` already uses | unchanged |

Note for the frontend lead: `docs/superpowers/plans/2026-12-21-bus-timing.md` Task 8 lists `fleet.js` as modified.
It does not need to be; the slot seam is what it exists for, and editing the host for a row a slot can add is the
thing `app.js` "Slots" was written to stop.

### 0.1 Why a sheet on the phone and a screen on the desk

`App.go(id)` only reaches a role's home or tabs (`app.js` `go()`), and `ontime` is neither for the owner or the
supervisor (four tabs each, full). So, the same way `busMap` and `adoption` are reached:

- **Phone layout** (any width below 1280 px, and every width for a role without the desk): the entry row opens
  `App.defineSheet('ontime', fn)`, a **large** sheet. A trip row opens `btTrip`, the second sheet. That is two
  sheets, the kit's maximum, so nothing in this feature opens a third: the bus correction is a view **inside**
  `btTrip` (section 5.2), not `Kit.picker`.
- **Desk layout** (owner and supervisor from 1280 px): `App.screen('ontime', { word: 'btTitle', icon: 'clock',
  render })` is a sidebar place under Fleet (section 6.1). The list pane runs `render(el, ctx)`; `btTrip` opens in
  the detail pane through the desk's sheet host. The Fleet > Buses entry row still works on the desk: its
  `ontime` sheet lands in the detail pane, and a trip opened from there stacks on it with the desk's own
  "Back to On time".

One body function draws both: `drawBody(el, ctx, st)` where `st` is the open view's state object (section 8). The
sheet's `onOpen(handle)` and the screen's `render` both call it.

### 0.2 The data the screens read

The UX names five routes and no per-trip route, so **the trip drill-down draws from the payload already loaded**:
each trip in `/bus/now` and `/bus/day` carries its `stops`. This is the shape this spec draws from. The backend
lead owns the names; any rename is a seam to name at assembly (stage 4), not something a builder guesses.

- Instants are epoch milliseconds. Times of day in the timetable (`/bus/fix`) are `"HH:MM"` strings, IST.
- The client shows every instant as `HH:MM` **in IST whatever the phone's zone** (`hm(ms)`: add 19,800,000 ms,
  read UTC hours and minutes, two digits each). Dates are `YYYY-MM-DD`, IST.
- `null` means unknown. Unknown is drawn as a dash, never as `0`.

```
GET /bus/now -> {
  computedAt: ms,                      // when the scheduler last recomputed
  services: n,                         // timetable size; 0 = no timetable loaded
  nextDep: ms | null,                  // the next departure after the list, for the empty state
  trips: [Trip]
}
GET /bus/day?date=YYYY-MM-DD -> {
  date, computedAt, final: bool,       // final false for today (trips still running)
  services: n,
  headline: {
    dep:      { ok: n, n: n },         // left on time, of trips whose departure was measured
    arr:      { ok: n, n: n },         // arrived on time, of trips whose arrival was measured
    stops:    { ok: n, n: n },         // stops on time, of stops measured
    within15: { ok: n, n: n },         // arrived within 15 min, of trips whose arrival was measured
    ran: n, noBus: n, noGps: n,        // trips in the timetable that day; left out and why
    stopsNotMeasured: n                // stops "not measured" + "no GPS at stop"
  },
  trips: [Trip]
}
Trip = {
  serviceId, route: "Jaipur - Varanasi", date: "YYYY-MM-DD", depSched: ms,
  reg: "RJ14PA1023" | null, regText: "RJ14 PA 1023" | null,
  source: "office" | "gate" | "redbus" | "gps" | null,
  originName: "Jaipur",                // for the GPS-guess footnote
  state: "before" | "ontime" | "late" | "silent" | "nogps" | "nobus" | "running" | "measured" | "done",
  delayMin: number | null,             // the delay it carries now (Now) 
  lastPing: ms | null,
  next: { name, sched: ms, expected: ms | null } | null,
  dep: { status, delayMin } | null,    // Day: the origin's result
  arr: { status, delayMin } | null,    // Day: the last stop's result
  stopsOk: n, stopsMeasured: n,
  worst: { name, delayMin } | null,    // the measured stop with the largest delay
  stops: [Stop]
}
Stop = {
  seq, name, kind: "boarding" | "dropping",
  sched: ms, arrived: ms | null, left: ms | null,
  status: "on_time" | "late" | "early" | "missed" | "unmeasured" | "pending" | "at_stop",
  delayMin: number | null,             // measured delay; for pending, the projected delay
  expected: ms | null                  // pending only
}
GET /bus/fix -> {
  from: "YYYY-MM-DD", to: "YYYY-MM-DD", computedAt, daysMeasured: n,
  stops: [{ serviceId, route, dep: "HH:MM", stop, sched: "HH:MM", lateDays, days,
            medianMin, spreadMin, action: "retime" | "ops", suggested: "HH:MM" | null }],
  legs:  [{ serviceId, route, dep: "HH:MM", from, to, days, schedMin, actualMin, gapMin }],
  matches: [{ rbId, itsId, rbName, itsName, rbStart: "HH:MM", itsStart: "HH:MM" }]
}
POST /bus/assign {date, serviceId, reg|null} -> 200 { ok: true, reg, regText, source: "office" | null }
                                                 400 unknown service, 401, 403
POST /bus/map {rbId, itsId, confirm: bool}   -> 200 { ok: true }, 400, 401, 403
```

`status` mapping (engine `StopResult.status` plus the two the import adds): `missed` is drawn as **No GPS at stop**,
never late; `unmeasured` (no or suspect coordinates) is **Not measured**, never late; `early` is "left N min early",
drawn only at a `boarding` stop (the engine sets it only there; the client still checks `kind`, so a dropping point
is never flagged).

### 0.3 One read call

A builder needs one call that tells apart: answered (`{ ok: true, body }`), offline (no request made or a network
failure), refused (401, 403) and server error (other status). `Sync.fleet()` collapses every failure to `[]` and
must not be the model. Whether the call lives in `v2/sync.js` (as `Sync.bus(path, body)`, reusing `authHeaders()`
and `ownAnswer()`) or in `ontime.js` is the frontend lead's choice; the states in section 4 need the four answers.

---

## 1. Tokens used (all exist; none added)

| Use | Token |
|---|---|
| Page behind the sheet / desk pane; sheet surface | `--bg` |
| Groups, figure tiles, date-step buttons | `--surface`, `--border-card`, `--sh-card` |
| Row pressed overlay, secondary button | `--fill`, `--fill-hover` |
| Segmented track | `--track` (via `.k-seg`) |
| Text: titles, values | `--ink` |
| Text: subs, counts, footnotes, untoned right text | `--text-2` |
| Text: a dash value, a disabled step button | `--text-4` |
| Hairlines between rows and match blocks | `--hairline` |
| Late, left early, a late count, a red dot | `--red` (`.k-tone-red`, `.k-bg-red`) |
| Expected late, GPS silent, "Operations", "Guess" | `--amber`, `--amber-soft`, `--age-warn`, `--age-warn-soft` (`.k-tone-amber`, `.k-bg-amber`, `.k-b-amber`, `.k-b-orange`) |
| On time, all on time | `--green` (`.k-tone-green`, `.k-bg-green`) |
| "New time" badge | `--blue-soft`, `--blue` (`.k-b-blue`) |
| No bus, No GPS, Not measured, Not yet, current-bus badge | `--text-2`, `--slate`, `--slate-soft` (`.k-tone-grey`, `.k-bg-grey`, `.k-b-grey`) |
| Type | `--fs-11` (tile counts), `--fs-12` (subs, right text, segment labels), `--fs-13` (row titles, counts), `--fs-14` (match buttons), `--fs-16` (date), `--fs-19` (figure values), `--fs-22` (sheet title, empty title) |
| Radius | `--r-full` (step buttons), `--r-18` (tiles), `--r-20` (groups), `--r-pill` (buttons) |
| Size | `--hit` (44: every control's smallest side) |
| Motion | `--d-press`, `--e-press` (step-button press) |

State is never colour alone: every toned right text is a word ("12 min late"), every dot sits beside one.
Percentages are **not** toned: which figure is "good" is the owner's call and the UX doc sets no threshold.

---

## 2. Entry row: top of Fleet > Buses

Registered from `ontime.js`:

```
App.slot('busesTop', { cap: 'busTiming', title: fn -> W.t('btTitle'), sub: fn, right: fn, icon: 'clock',
                       sheet: 'ontime', args: fn -> { seg: <see below> }, order: 5, control: 'bt-open' })
```

Order 5 puts it **above** "Where the buses are" (`busmap.js`, order 10), so it is the first row, as UX flow A
says. A role without `busTiming` gets no row: the slot drops it (deny by default), and with no `liveMap` either the
whole group is absent.

**What the row says** (from a module-level cache, never a read on every draw):

| Case | `sub` | `right` |
|---|---|---|
| Trips running (any trip on `/bus/now` with `depSched <= now` and state not `before`/`done`) and some late | `btEntryRunning` "Running now · Trips: 12" | `{ text: btEntryLate "3 late", tone: 'red' }` |
| Trips running, none late | `btEntryRunning` | `{ text: btEntryAllOk "All on time", tone: 'green' }` |
| Nothing running; yesterday measured (`headline.dep.n > 0`) | `btEntryYday` "Yesterday · left on time" | `"82%"` untoned |
| Nothing running; yesterday nothing measured | `btEntryNoneYday` "Yesterday · nothing measured" | `"—"` |
| Not loaded yet | none (title only) | none |
| Offline | `shOffline` "Needs a connection" | none |
| Read failed / refused | `btEntryNoFig` "Figures did not load" | none |

`args.seg` is `'now'` when the cache says trips are running, `'day'` when it says none are, and `'auto'` when
unknown (section 3.0).

**When it reads.** On a Fleet > Buses draw for a role with `busTiming`, if the cache is older than 10 minutes (the
recompute period) and no read is in flight and `navigator.onLine` is not `false`: read `/bus/now`; if nothing is
running, read `/bus/day?date=<yesterday IST>`. When the answer changes what the row says, call `ctx.redraw()`
**once**. Two reads per 10 minutes at most per open app; nothing is stored on the phone.

The row is a normal `Kit.row` with icon tile (`k-t-grey`, `clock`) and chevron: its press, focus and motion are the
kit's (overlay `--fill`, opacity 0 to 1 on press, `--d-release` back).

---

## 3. The `ontime` view (sheet on the phone, list pane on the desk)

### 3.0 Frame

**Phone (360 px), large sheet.** Body width 360 - 2 x 22 = 316 px.

```
 ─────  (grab)
 On time                                    (x)     k-sheet-title  btTitle
 Figures as of 21:40                                k-sheet-sub    btAsOf, or btAsOfOld (below)
 ┌──────────────────────────────────────────┐
 │  Now   │   Day   │  What to fix          │      Kit.segmented id 'btSeg', 3 items
 └──────────────────────────────────────────┘
 <segment content>
```

**Desk list pane (400 px).** `Kit.header({ title: btTitle, sub: btAsOf })`, then the same segmented control and
content. No avatar button (the desk sidebar carries the person).

- Sheet sub / header sub: `btAsOf` "Figures as of {HH:MM of computedAt}". When `now - computedAt > 25 min`
  (two missed recomputes and a margin), `btAsOfOld` "Figures as of 21:10 · not updated for 30 min", the sub drawn
  in `k-tone-amber`. Before the first answer: no sub.
- **Which segment opens.** `args.seg` `'now'` or `'day'` as given. `'auto'`: draw the segmented control on Now with
  the skeleton, read `/bus/now`; if no trip is running (as in section 2), switch to Day for yesterday (thumb moves,
  `data-i` 1) and read it. The desk sidebar place opens with `'auto'`.
- Switching segment: the thumb slides (kit), the content below it is replaced at once (no animation: it is a
  frequent action). A segment already read in this open view is drawn from memory; Now is re-read if older than
  2 minutes.

### 3.1 Now

**Top line** `p.bt-count`: `btNowCount` "Trips: 12 · Running late: 3".

**Groups, in this order, each drawn only if it has rows** (`Kit.group` with head):

| Group head | Rows (state) | Order inside |
|---|---|---|
| `btGrpLate` "Running late · 3" | `late` | `delayMin` descending, then `depSched` |
| `btGrpTrouble` "No bus or no GPS · 2" | `silent`, `nogps`, `nobus` | that order, then `depSched` |
| `btGrpOk` "On time · 5" | `ontime`, `running` | `depSched` |
| `btGrpBefore` "Not left yet · 2" | `before` | `depSched` |

`done` trips are not drawn on Now (they are on Day). The first group's head carries the link
`btRefresh` "Refresh" (`act: 'btRefresh'`); while a read is in flight its label is `btReading` "Reading" and a tap
does nothing.

**Row** (`button.k-row.k-row-tap`, `act: 'btTrip'`, `args: { serviceId, date }`), drawn by `btRow(o)` in
`ontime.js`: Kit.row's markup with up to three `span.k-row-sub` lines inside `k-row-main` (Kit.row has one). Lead:
`k-dot-s` toned as the right text. Chevron.

```
 ● 21:30 Jaipur - Varanasi                    12 min late  >
   RJ14 PA 1023 · Gate check
   Next Agra at 02:52 · GPS 2 min ago
```

| Part | Content |
|---|---|
| title | `hm(depSched) + ' ' + route` |
| sub 1 | `regText + ' · ' + source word` (`btSrcOffice` "Office", `btSrcGate` "Gate check", `btSrcRedbus` "redBus", `btSrcGps` "GPS guess"); no bus: `btNoBusKnown` "No bus known" |
| sub 2 | `btNext` "Next Agra at 02:52" (expected, else sched), then ` · ` + `btGpsAgo` "GPS 2 min ago" (`Kit.ago(lastPing, now)`); no ping ever: `btNoGpsYet` "No GPS from this bus yet". `before`: the GPS part only. `nobus`: no sub 2 |
| right, dot | `late`: `btLateN` "12 min late", red. `ontime`/`running`: `btOnTime` "On time", green. `silent`: `btSilent` "GPS silent", amber. `nogps`: `btNoGps` "No GPS", grey. `nobus`: `btNoBus` "No bus", grey. `before`: `btLeaves` "Leaves 22:15", grey |

`delayMin` shown is `Math.round`; a late row never shows less than 6 (late means more than 5).

**Auto-refresh.** One `setTimeout` chain, 120 s, never `setInterval`; armed only after a read settles, and only
while Now is the segment shown, the view is open (sheet open or desk place selected), the page is visible and the
browser is online. Cleared on segment change, close, `visibilitychange` to hidden and `offline`. The busmap rule
(`busmap.js` "THE TIMER RULE") applies word for word: each open view owns its state object and every callback checks
it first, so a read that settles after close draws nothing and arms nothing.

### 3.2 Day

```
 ( < )        Sat 20 Dec        ( > )               .bt-date
              Yesterday
 ┌────────────────┐ ┌────────────────┐
 │ Left on time   │ │ Arrived on time│            .k-tiles.bt-figs, 2 x 2
 │ 82%            │ │ 64%            │
 │ of 40 trips    │ │ of 38 trips    │
 │ measured       │ │ measured       │
 └────────────────┘ └────────────────┘
 ┌────────────────┐ ┌────────────────┐
 │ Stops on time  │ │ Within 15 min  │
 │ 71%            │ │ 87%            │
 │ of 412 stops…  │ │ of 38 trips…   │
 └────────────────┘ └────────────────┘
 48 trips ran. Left out: 5 with no bus, 3 with no GPS.       k-foot
 34 stops not measured (no map point, or no GPS near the stop).  k-foot
 Trips, worst first · 40
 [rows]
 Left out · 8
 [rows]
```

**Date stepper** `.bt-date`: `button.bt-step` (`act: 'btPrev'`, icon `back` 18, `aria-label` `btPrevDay`
"Previous day"), the date block, `button.bt-step` (`act: 'btNext'`, icon `chevron` 18, `aria-label` `btNextDay`
"Next day"). Date line `btDate` "{weekday} {day} {month}" with `btDow0..6` and the kit's `kitMon0..11`; under it
`btYesterday` "Yesterday", `btToday` "Today, so far", or nothing. Next is `aria-disabled="true"` on today with
`data-why` = `btNoNext` "Figures for the next day are not in yet." (the kit's disabled-tap rule shows it). There is
no lower bound: a date before any data answers with nothing measured, drawn as dashes.

**Figures.** Four tiles, markup by hand (Kit.tile has no third line):
`<div class="k-tile"><span class="k-tile-label">{label}</span><span class="k-tile-value">{v}<span class="k-tile-unit">%</span></span><span class="bt-fig-n">{of}</span></div>`.

| Tile | label | value | of-line |
|---|---|---|---|
| 1 | `btFigDep` "Left on time" | `pct(dep.ok, dep.n)` | `btOfTrips` "of {n} trips measured" |
| 2 | `btFigArr` "Arrived on time" | `pct(arr.ok, arr.n)` | `btOfTrips` |
| 3 | `btFigStops` "Stops on time" | `pct(stops.ok, stops.n)` | `btOfStops` "of {n} stops measured" |
| 4 | `btFig15` "Within 15 min" | `pct(within15.ok, within15.n)` | `btOfTrips` |

`pct(ok, n)`: `n` 0, null or missing gives `null`, drawn as the dash `"—"` (U+2014) in `.bt-dash`, no `%` unit, and
the of-line `btNoneMeasured` "nothing measured". Otherwise `Math.round(100 * ok / n)`; `0%` is drawn only when
`n > 0` and `ok` is 0. `test_next_ontime.js` must fail if `pct(0, 0)` is anything but `null`.

**Foot lines** (`p.k-foot`, under the tiles): `btLeftOut` "48 trips ran. Left out: 5 with no bus, 3 with no GPS."
(when `noBus + noGps` is 0: `btLeftOutNone` "48 trips ran. None left out."); `btStopsUnmeasured` when
`stopsNotMeasured > 0`; `btTodaySoFar` "Trips still running are counted when they finish." when `final` is false.

**Groups.**

| Group head | Rows | Order |
|---|---|---|
| `btGrpTrips` "Trips, worst first · 40" | every trip not `nobus`/`nogps` | `worst.delayMin` descending; trips with no `worst` after, by `depSched` |
| `btGrpLeftOut` "Left out · 8" | `nobus`, then `nogps` | `depSched` |

**Trip row** (same `btRow`, `act: 'btTrip'`):

```
 ● 21:30 Jaipur - Varanasi                    35 min late  >
   RJ14 PA 1023 · Gate check
   Left on time · Arrived 22 min late
   9 of 12 stops on time · Worst Agra
```

| Part | Content |
|---|---|
| sub 1 | as Now |
| sub 2 | departure: `btDepOk` "Left on time" / `btDepLate` "Left {n} min late" / `btDepEarly` "Left {n} min early" / `btDepNone` "Leaving not measured"; ` · ` arrival: `btArrOk` "Arrived on time" / `btArrLate` "Arrived {n} min late" / `btArrNotYet` "Not arrived yet" (running) / `btArrNone` "Arrival not measured" |
| sub 3 | `btStopsOk` "9 of 12 stops on time" + (worst late) ` · ` `btWorst` "Worst Agra"; `stopsMeasured` 0: `btNoStopsMeasured` "No stops measured" |
| right, dot | worst `delayMin > 5`: `btLateN` red. All measured on time: `btOnTime` green. `running`: `btRunning` "Running", grey. Nothing measured: `"—"` grey |

**Left-out row**: title as above; sub 1 `btNoBusKnown` (nobus) or `regText · source` (nogps); sub 2 for nogps
`btNoGpsWhy` "No GPS from this bus. Buses on other GPS companies cannot be measured."; right `btNoBus` / `btNoGps`
grey; chevron (tapping it is how the bus gets corrected).

**Size.** The first 100 trip rows are drawn; a `Kit.button({ kind: 'plain', label: shMore "Show 60 more" })` after
the group draws the rest. The UX doc leaves the number of daily services UNKNOWN; this cut is the one this spec
fixes until it is measured. The draw time of 200 trips x 15 stops on the slowest office PC is **not measured
here**; the builder measures it on a fixture of that size and writes the figure in the commit.

### 3.3 What to fix

Top line `p.bt-count`: `btFixRange` "Last 14 days · 7 Dec to 20 Dec" (dates as `{day} {kitMon}`).

**Group 1** `btGrpStops` "Stops late on most days · 6", order as the server sends (it ranks). Information rows
(`div.k-row`, no act, no chevron):

```
 Agra · 21:30 Jaipur - Varanasi                  [New time]
 Late 9 of 12 days · usually 18 min late
 Due 02:40. Try 03:00 in the timetable.
```

| Part | Content |
|---|---|
| title | `stop + ' · ' + dep + ' ' + route` |
| sub 1 | `btLateDays` "Late {lateDays} of {days} days · usually {medianMin} min late" |
| sub 2 | retime: `btRetime` "Due {sched}. Try {suggested} in the timetable." ops: `btOps` "Due {sched}. The delay varies by {spreadMin} min: for operations." |
| right | `Kit.badge(btBadgeRetime "New time", 'blue')` or `Kit.badge(btBadgeOps "Operations", 'orange')` |

Foot under the group: `btFixFoot` "Timetable times are changed in ITS, not here."

**Group 2** `btGrpLegs` "Legs where buses lose time · 4". Information rows:

```
 Agra to Kanpur                                   +25 min
 21:30 Jaipur - Varanasi · 10 days
 Timetable 4 h 10 min · actually 4 h 35 min
```

title `btLeg` "{from} to {to}"; sub 1 `btLegDays` "{dep route} · {days} days"; sub 2 `btLegTimes` "Timetable {d1} ·
actually {d2}" with durations `btHm` "{h} h {m} min" (or `btM` "{m} min" under an hour); right `btGap` "+{gapMin} min",
tone red.

**Group 3** `btGrpMatch` "Service matches to confirm · 2". One `div.bt-match` per proposal:

```
 redBus: Jaipur - Varanasi 21:30
 ITS: Jaipur - Varanasi 21:35
 Same cities, starts 5 min apart
 ┌──────────────────┐ ┌──────────────────┐
 │  Not the same    │ │  Same service    │      .bt-match-act
 └──────────────────┘ └──────────────────┘
```

A `div.k-row` (title `btMatchRb` "redBus: {rbName} {rbStart}", sub `btMatchIts` "ITS: {itsName} {itsStart}", sub 2
`btMatchWhy` "Same cities, starts {n} min apart") then `.bt-match-act` with `Kit.button({ kind: 'secondary', label:
btMatchNo, act: 'btMatchNo', args: {rbId, itsId} })` and `Kit.button({ kind: 'primary', label: btMatchYes, act:
'btMatchYes', args })`. Foot under the group: `btMatchFoot` "Until a match is confirmed, that trip's bus comes only
from a GPS guess or the office."

**The service-match confirm control.**
1. Tap "Same service": `Kit.dialog({ title: btMatchYesQ "Confirm this match?", body: btMatchYesMsg "Buses picked
   for {rbName} at the gate or on redBus will count for {itsName}.", ok: btMatchYesOk "Confirm", cancel: cancel })`.
   Tap "Not the same": `Kit.dialog({ title: btMatchNoQ "Mark as not the same?", body: btMatchNoMsg "This pair is
   taken off the list.", ok: btMatchNoOk "Not the same", danger: true })`.
2. On OK: both buttons of that block get `aria-disabled="true"`, the tapped one's label becomes `shSaving`
   "Saving". `POST /bus/map {rbId, itsId, confirm: true|false}`.
3. 200: the block is removed from the group (head count updated; group removed when empty), toast `btMatched` "Match
   confirmed" or `btUnmatched` "Marked as not the same". The Now and Day caches of this open view are dropped
   (the next show re-reads them).
4. Failure: buttons back to normal, toast `shNotSaved` "Not saved. Try again." Offline before sending: toast
   `shOffline`, nothing sent, no dialog.

**Empty.** All three groups empty and `daysMeasured >= 3`: `Kit.empty({ icon: 'check-circle', title: btFixNone
"Nothing to fix in the last 14 days", sub: btFixNoneSub "No stop was late on most days." })`. `daysMeasured < 3`
and no matches: `Kit.empty({ icon: 'clock', title: btFixFew "Not enough days measured yet", sub: btFixFewSub "A stop
shows here once it has 3 measured days." })`. A single empty group is simply not drawn.

---

## 4. States, every segment

Drawn in place of the segment content; the segmented control (and on Day the date stepper) stays drawn and usable.

| State | When | What is drawn |
|---|---|---|
| Loading | first read of a segment or date | `Kit.skeleton(5)` (static, nothing moves). Day: the tiles area is not drawn, the stepper's date already shows the new date |
| Offline | `navigator.onLine === false` before a read, or the read fails at the network | `Kit.empty({ icon: 'cloud-off', title: shOffline "Needs a connection", sub: btOfflineSub "These figures come from the server. Connect and try again." })` + `Kit.button({ kind: 'secondary', label: btRetry "Try again", act: 'btRetry' })` |
| Error | the server answers 5xx or unreadable JSON | `Kit.error({ title: btLoadFail "Could not load the figures", act: 'btRetry' })` (its sub is the kit's "Tap to try again") |
| Refused 403 | role lacks `busTiming` on the server | `Kit.empty({ icon: 'lock', title: shNoOpen, sub: shAsk })`. No retry |
| Refused 401 | session gone | `Kit.empty({ icon: 'lock', title: btSignInAgain "Sign in again to see this" })`. No auto-retry |
| Refresh failed, data on screen | a re-read (timer or Refresh) fails | the data stays; toast `shRefresh` "Could not refresh · 21:40" (arg: `hm(computedAt)` of what is shown) |
| No timetable | `services === 0` | Now and Day: `Kit.empty({ icon: 'clock', title: btNoTt "No timetable loaded yet", sub: btNoTtSub "The owner loads it from ITS. Until then there is nothing to measure." })` |
| Now, nothing running | `trips` empty, `services > 0` | `Kit.empty({ icon: 'clock', title: btNowNone "No trips running now", sub: btNowNoneNext "The next one leaves at 22:15." or, with no `nextDep`, btNowNoneSub "Trips show here from an hour before they leave." })` + `Kit.button({ kind: 'secondary', label: btSeeYday "See yesterday", act: 'btSeeYday' })` |
| Day, no trips | `trips` empty, `services > 0` | `Kit.empty({ icon: 'clock', title: btDayNone "No trips on this day", sub: btDayNoneSub "No timetable was loaded for {date}." })` |
| Day, nothing measured | trips but every `n` 0 | tiles with dashes and "nothing measured", foot lines, rows as normal |
| Not measured (stop) | `unmeasured` | `btNotMeasured` "Not measured", grey. Never late, never in a figure |
| No GPS at stop | `missed` | `btNoGpsAtStop` "No GPS at stop", grey. Never late |
| No bus (trip) | `nobus` | `btNoBus`, grey; left out of figures; in Left out |
| No GPS (trip) | `nogps` | `btNoGps`, grey; left out; in Left out |
| GPS silent (trip, Now) | `silent` | `btSilent`, amber; sub 2 says how long ago |
| Unknown figure | any `null` number | `"—"` in `.bt-dash` (`--text-4`), never `0` |
| One item | one trip | drawn like many; group head "· 1" |
| Too much data | > 100 trips in a group, > 50 fix stops, > 30 legs | first N drawn, `shMore` button draws the rest |

---

## 5. Trip sheet `btTrip`

Opened with `ctx.open('btTrip', { serviceId, date, from: 'now' | 'day' }, rowEl)`. Reads the trip from the open
view's loaded payload (never a read of its own). If the trip is no longer in the payload after a refresh:
`Kit.empty({ icon: 'warning', title: btTripGone "This trip is no longer in the list" })`.

### 5.1 Stops view

```
 21:30 Jaipur - Varanasi                       (x)     title
 Sat 20 Dec                                            sub (btYesterday / btToday / btDate)
 Bus
 ┌────────────────────────────────────────────────┐
 │ [bus] RJ14 PA 1023                   Change  > │    act 'btChange'
 │       From the gate check                      │
 └────────────────────────────────────────────────┘
 Running 12 min late · GPS 2 min ago                   k-foot (Now only)
 Stops · 12
 ┌────────────────────────────────────────────────┐
 │ ● Jaipur                         On time       │
 │   Due 21:30 · left 21:33                       │
 │ ● Dausa                          18 min late   │
 │   Due 22:40 · arrived 22:58 · left 23:02       │
 │ ● Bharatpur                      Not measured  │
 │   Due 23:50                                    │
 │ ● Agra                           Expected 12 … │
 │   Due 01:40 · expected 01:52                   │
 └────────────────────────────────────────────────┘
 On time means within 5 minutes of the timetable.      k-foot
```

**Bus group** (`btBusHead` "Bus"), one `Kit.row`, `act: 'btChange'`, icon `bus` tone grey, chevron:

| Source | title | sub | right |
|---|---|---|---|
| office | regText | `btFromOffice` "Set by the office" | `btChange` "Change" |
| gate | regText | `btFromGate` "From the gate check" | `btChange` |
| redbus | regText | `btFromRedbus` "From redBus" | `btChange` |
| gps | regText | `btFromGps` "GPS guess, not confirmed" | `Kit.badge(btGuess "Guess", 'amber')` |
| none | `btNoBusKnown` "No bus known" | `btPickBus` "Pick the bus that ran this trip" | `btChange` |

For a GPS guess, foot under the group: `btGuessFoot` "It was the only bus at {originName} in the hour before the
trip. Tap it to confirm or change."

**Now-only foot** under the bus group: the row's right word + ` · ` + `btGpsAgo`, e.g. "Running 12 min late · GPS
2 min ago" (`btRunLate` "Running {n} min late" for late; otherwise the right word as on the row).

**Stops group** (`btStopsHead` "Stops · 12"), one `div.k-row` per stop in `seq` order, lead `k-dot-s`:

| status | right (tone) | dot | sub |
|---|---|---|---|
| `on_time` | `btOnTime` (green) | green | `btDueAt` "Due 21:30" · `btArrAt` "arrived 22:58" · `btLeftAt` "left 23:02", each part only when known; the origin shows due and left only |
| `late` | `btLateN` (red) | red | same |
| `early` (boarding only) | `btLeftEarlyN` "Left 6 min early" (red) | red | same |
| `at_stop` (origin, bus there, not left) | `btAtStop` "At the stop" (grey) | grey | due · arrived |
| `pending`, projected delay <= 5 | `btNotYet` "Not yet" (grey) | grey | due · `btExpAt` "expected 01:52" |
| `pending`, projected delay > 5 | `btExpLate` "Expected 12 min late" (amber) | amber | due · expected |
| `missed` | `btNoGpsAtStop` (grey) | grey | due |
| `unmeasured` | `btNotMeasured` (grey) | grey | due |

A `dropping` stop's sub starts with `btDropPt` "Drop point · ". A dropping stop is never drawn as left early,
whatever the server sends.

Foot: `btStopsFoot` "On time means within 5 minutes of the timetable." For `nobus`: `btNoBusFoot` "No bus is known
for this trip, so its stops are not measured." For `nogps`: `btNoGpsFoot` "This bus sent no GPS, so its stops are
not measured." In those two cases every stop row shows its due time only and no right text.

### 5.2 The bus-correction view (same sheet)

Tap the bus row: the sheet's body is replaced in place (`handle.update(html)`), no animation (instant; the changed
sub tells the person where they are). Sheet sub becomes `btWhichBus` "Which bus ran this trip?". `ctx.load(['buses'])`
first; the list is the replica's `buses` rows that are not archived, sorted by `regNo`.

```
 ( < Back to the stops )                              k-btn-plain, act 'btBack', icon back
 [ Search bus number                       ]          Kit.search id 'bt-q'
 ┌────────────────────────────────────────────────┐
 │ No bus                                         │    act 'btPick', args { reg: null }
 │ Clear it. The trip is left out until a bus...  │
 │ RJ14 PA 1023                          [Now]    │    current bus first, badge btCurrent grey
 │ RJ14 PA 1024                                   │
 │ …                                              │
 └────────────────────────────────────────────────┘
```

- Search: matching as `Kit.picker` does (case and spaces ignored, "rj14pa10" finds "RJ14 PA 1023"); filtering
  redraws the list group only. No match: one muted row `kitNoResults`. The "No bus" row is always first and is not
  filtered out. No buses in the replica: `Kit.empty({ icon: 'bus', title: btNoBuses "No buses on the register" })`.
- Tap a bus (or "No bus"): no confirm dialog (it is undone by the same control). The tapped row's right text becomes
  `shSaving` "Saving" (grey); every row in the list is `aria-disabled` until the answer. `POST /bus/assign {date,
  serviceId, reg}`; `reg` is the bus's `regNo` as on the register (the server normalises).
- 200: back to the stops view; the trip in the loaded payload takes `reg`, `regText`, `source` from the answer (the
  bus row now reads "Set by the office", or "No bus known"); the list row behind (Now or Day) is redrawn with the
  same; toast `btSaved` "Saved. The trip is measured again within 10 minutes." The figures are not touched: they
  change at the next recompute, and the sheet sub "Figures as of" says how old they are.
- Picking the GPS-guessed bus itself is how a guess is confirmed: same call, source becomes `office`.
- 400: toast `btSaveGone` "This trip is not in the timetable any more."; stays on the list. 401/403: toast `shNoOpen`.
  Other failure: toast `shNotSaved`, the row's right text `shNotSaved` in `k-tone-red`, list enabled again.
  Offline: toast `shOffline`, nothing sent.
- Two people correcting at once: last write wins (UX 6); what the answer returns is what is drawn.

---

## 6. Desk (>= 1280 px, owner and supervisor)

### 6.1 Sidebar place

Added to `Desk.ITEMS` after `buses`:

```
{ id: 'ontime', screen: 'ontime', word: 'btTitle', icon: 'clock', roles: ['owner', 'supervisor'],
  caps: ['busTiming'], sec: { owner: 'fleet', supervisor: 'fleet' } }
```

No count beside it (`countOf` has no rule for it, so none is drawn: unknown is no number, never zero).

### 6.2 The three panes

```
 ┌ sidebar 220 ┬ list 400 ─────────────────────┬ detail (the rest, >= 660) ──────────────────┐
 │ FLEET       │ On time                       │ 21:30 Jaipur - Varanasi                      │
 │  Buses      │ Figures as of 21:40           │ Sat 20 Dec                                   │
 │ >On time    │ [ Now | Day | What to fix ]   │ Bus  ...                                     │
 │  People     │ Trips: 12 · Running late: 3   │ Stops · 12  ...                              │
 │  ...        │ Running late · 3     Refresh  │                                              │
 │             │ [rows]                        │                                              │
 └─────────────┴───────────────────────────────┴──────────────────────────────────────────────┘
```

- List pane: `render(el, ctx)` (section 3, with `Kit.header` instead of the sheet title). Rows are the same rows.
- Detail: a trip row opens `btTrip` there (the desk host). The selected row is marked by the desk as for any list.
  The bus-correction view replaces the detail's body in place as on the phone.
- What to fix has no drill-down: its rows are information rows, so the detail shows the desk's `dkNothing`
  "Nothing selected".
- Desk keyboard (ui.md 9.4): Up/Down/Enter move through and open trip rows (`button.k-row-tap`); `/` has no search
  box to focus on this place, so it does nothing.
- Entered from Fleet > Buses on the desk: the `ontime` sheet opens in the detail pane (the host), a trip from there
  stacks on it with the desk's "Back to On time".

Phone and desk draw the same rows at the same sizes; the desk's density comes from showing the trip beside the
list, not from smaller rows.

---

## 7. New CSS: `next/screens/ontime.css` (whole)

Tokens only; no hex, no `rgba()`; nothing animates but `transform` on the step button.

```css
.bt-count { margin: 0 4px 10px; font-size: var(--fs-13); line-height: 18px; color: var(--text-2); font-variant-numeric: tabular-nums; }
.bt-date { display: flex; align-items: center; gap: 8px; margin: 0 0 12px; }
.bt-step { width: var(--hit); height: var(--hit); flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; border-radius: var(--r-full); background-color: var(--surface); border: 1px solid var(--border-card); box-shadow: var(--sh-card); color: var(--ink); transition: transform var(--d-press) var(--e-press); }
.bt-step:active { transform: scale(0.97); }
.bt-step[aria-disabled="true"] { color: var(--text-4); box-shadow: none; cursor: default; }
.bt-step[aria-disabled="true"]:active { transform: none; }
.bt-date-t { flex: 1; min-width: 0; text-align: center; }
.bt-date-d { display: block; font-size: var(--fs-16); line-height: 22px; font-weight: 600; font-variant-numeric: tabular-nums; }
.bt-date-s { display: block; font-size: var(--fs-12); line-height: 16px; color: var(--text-2); }
.k-tiles.bt-figs { margin-top: 0; margin-bottom: 8px; }
.bt-fig-n { font-size: var(--fs-11); line-height: 14px; color: var(--text-2); font-variant-numeric: tabular-nums; }
.bt-dash { color: var(--text-4); }
.bt-match:not(:last-child) { border-bottom: 1px solid var(--hairline); }
.bt-match .k-row { border-bottom: 0; }
.bt-match-act { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; padding: 0 14px 12px; }
.bt-match-act .k-btn { height: var(--hit); padding: 0 12px; font-size: var(--fs-14); }
.bt-back { margin: -6px 0 6px -12px; }
:lang(hi) .bt-date-d { line-height: 26px; }
:lang(hi) .bt-fig-n { line-height: 18px; }
@media (prefers-reduced-motion: reduce) {
  .bt-step:active { transform: none; opacity: 0.7; }
}
```

Hindi lines in rows, groups and sheets take the kit's existing `:lang(hi)` rules.

---

## 8. Interaction, per control

| Control | Does | Pressed | Focus | Disabled rule | While working |
|---|---|---|---|---|---|
| Entry row (Fleet) | opens `ontime` (sheet / desk detail) with `args.seg` | kit row overlay | global 2 px `--ink` ring | never (absent without `busTiming`) | n/a |
| Segmented Now / Day / What to fix | switches segment; Now arms the timer, others clear it | kit (thumb slides `--d-base`) | ring | never | skeleton under it |
| Refresh link (Now) | re-reads `/bus/now` | kit link opacity 0.5 | ring | label `btReading` and inert while a read is in flight | data stays on screen |
| Previous / next day | date -1 / +1 day (IST), reads `/bus/day` | `scale(0.97)` | ring | next on today: `aria-disabled` + `data-why` `btNoNext` | skeleton; a newer request supersedes an older one (request counter), so fast taps never draw an older day over a newer one |
| Trip row (Now, Day, Left out) | opens `btTrip` | kit row overlay | ring | never | n/a (no read) |
| Bus row (trip sheet) | shows the correction view | kit row overlay | ring | never | n/a |
| Back to the stops | stops view, nothing saved | kit plain button | ring | never | n/a |
| Bus / No bus row (correction) | `POST /bus/assign` | kit row overlay | ring | `aria-disabled` on all rows while a save is out | tapped row's right text `shSaving` |
| Same service / Not the same | dialog, then `POST /bus/map` | `scale(0.97)` (kit button) | ring | both `aria-disabled` while out | tapped label `shSaving` |
| Try again | re-reads the segment | kit | ring | never | skeleton |
| See yesterday | switches to Day, yesterday | kit | ring | never | skeleton |
| Show N more | draws the next rows from memory | kit plain | ring | never | none (no read) |

**State kept.** Each open view (one sheet open, or the desk place selected) owns one `st` object: `{ seg, date, now,
days: { 'YYYY-MM-DD': json }, fix, timer, req, alive }`. Closing the sheet or leaving the place sets `alive` false and
clears the timer; nothing is written to IndexedDB or `localStorage` (UX 6: nothing is kept on the phone). The entry
row's cache is separate, in memory, 10 minutes.

**Usage counting.** The sheets go through `App.sheet`, so "who opened what" counts `ontime` and `btTrip` with no
extra code. Add `adPl_ontime` "On time" / "समय पर" and `adPl_btTrip` "Trip stops" / "ट्रिप के स्टॉप" to the
`ontime.js` word block (the adoption test fails on a sheet with no label).

---

## 9. Motion

Nothing new moves. Everything that moves is the kit's, already justified there: the sheet sliding up (where it came
from), the segmented thumb (which segment is on), the row press overlay and the button/step `scale(0.97)` (the tap
was felt on a slow PC), the toast and the dialog. The segment content swap, the day step, the correction-view swap
and "Show more" are instant, on purpose: they are repeated actions, and an animation on each would only slow the
person down.

---

## 10. Who sees what

| Control / view | Capability | Owner | Supervisor | Everyone else |
|---|---|---|---|---|
| Entry row in Fleet > Buses | `busTiming` | yes | yes | no row |
| Desk sidebar "On time" | `busTiming` | yes | yes | no place |
| Now, Day, What to fix (read) | `busTiming` | yes | yes | server 403 |
| Trip sheet | `busTiming` | yes | yes | n/a |
| Bus correction ("Change", `/bus/assign`) | `busTiming` | yes | yes | n/a |
| Service match Confirm / Not the same (`/bus/map`) | `busTiming` | yes | yes | n/a |

One capability gates everything; there is no second, owner-only capability, because the UX gives correction and
match confirmation to both roles (flows D and E). Every `ctx.can('busTiming')` check is a convenience: the server's
`BUS_TIMING_ROLES` is the boundary. `test_next_ontime.js` checks that a ctx without `busTiming` gets no entry row
and that the correction control is drawn only for a ctx holding it.

---

## 11. Words (register in `ontime.js`, prefix `bt`)

Shared words reused, not re-registered: `shSaving`, `shNotSaved`, `shOffline`, `shMore`, `shRefresh`, `shNoOpen`,
`shAsk`, `cancel`, `kitNoResults`, `kitMon0..11`, `justNow` / `minAgo` / `hAgo` (through `Kit.ago`), `dkNothing`.

| Key | English | Hindi (draft) |
|---|---|---|
| btTitle | On time | समय पर |
| btEntryRunning | Running now · Trips: {0} | अभी चल रहीं · ट्रिप: {0} |
| btEntryLate | {0} late | {0} देर से |
| btEntryAllOk | All on time | सब समय पर |
| btEntryYday | Yesterday · left on time | कल · समय पर निकलीं |
| btEntryNoneYday | Yesterday · nothing measured | कल · कुछ मापा नहीं गया |
| btEntryNoFig | Figures did not load | आंकड़े लोड नहीं हुए |
| btSegNow | Now | अभी |
| btSegDay | Day | दिन |
| btSegFix | What to fix | क्या सुधारें |
| btAsOf | Figures as of {0} | {0} बजे तक के आंकड़े |
| btAsOfOld | Figures as of {0} · not updated for {1} min | {0} बजे तक के आंकड़े · {1} मिनट से अपडेट नहीं |
| btRefresh | Refresh | ताज़ा करें |
| btReading | Reading | पढ़ रहे हैं |
| btNowCount | Trips: {0} · Running late: {1} | ट्रिप: {0} · देर से: {1} |
| btGrpLate | Running late · {0} | देर से चल रहीं · {0} |
| btGrpTrouble | No bus or no GPS · {0} | बस या GPS नहीं · {0} |
| btGrpOk | On time · {0} | समय पर · {0} |
| btGrpBefore | Not left yet · {0} | अभी निकली नहीं · {0} |
| btSrcOffice | Office | ऑफ़िस |
| btSrcGate | Gate check | गेट चेक |
| btSrcRedbus | redBus | redBus |
| btSrcGps | GPS guess | GPS अंदाज़ा |
| btNoBusKnown | No bus known | कोई बस पता नहीं |
| btNext | Next {0} at {1} | अगला {0} · {1} बजे |
| btGpsAgo | GPS {0} | GPS {0} |
| btNoGpsYet | No GPS from this bus yet | इस बस से अभी कोई GPS नहीं |
| btLateN | {0} min late | {0} मिनट देर |
| btOnTime | On time | समय पर |
| btSilent | GPS silent | GPS बंद |
| btNoGps | No GPS | GPS नहीं |
| btNoBus | No bus | बस नहीं |
| btLeaves | Leaves {0} | {0} बजे निकलेगी |
| btRunning | Running | चल रही |
| btRunLate | Running {0} min late | {0} मिनट देर से चल रही |
| btNowNone | No trips running now | अभी कोई ट्रिप नहीं चल रही |
| btNowNoneNext | The next one leaves at {0}. | अगली ट्रिप {0} बजे निकलेगी। |
| btNowNoneSub | Trips show here from an hour before they leave. | ट्रिप निकलने से एक घंटा पहले यहाँ दिखती हैं। |
| btSeeYday | See yesterday | कल का देखें |
| btNoTt | No timetable loaded yet | अभी कोई टाइमटेबल लोड नहीं |
| btNoTtSub | The owner loads it from ITS. Until then there is nothing to measure. | मालिक इसे ITS से लोड करते हैं। तब तक मापने को कुछ नहीं। |
| btPrevDay | Previous day | पिछला दिन |
| btNextDay | Next day | अगला दिन |
| btNoNext | Figures for the next day are not in yet. | अगले दिन के आंकड़े अभी नहीं आए। |
| btDate | {0} {1} {2} | {0} {1} {2} |
| btDow0 .. btDow6 | Sun, Mon, Tue, Wed, Thu, Fri, Sat | रवि, सोम, मंगल, बुध, गुरु, शुक्र, शनि |
| btYesterday | Yesterday | कल |
| btToday | Today, so far | आज, अब तक |
| btFigDep | Left on time | समय पर निकलीं |
| btFigArr | Arrived on time | समय पर पहुँचीं |
| btFigStops | Stops on time | स्टॉप समय पर |
| btFig15 | Within 15 min | 15 मिनट के अंदर |
| btOfTrips | of {0} trips measured | {0} मापी गई ट्रिप में से |
| btOfStops | of {0} stops measured | {0} मापे गए स्टॉप में से |
| btNoneMeasured | nothing measured | कुछ मापा नहीं गया |
| btLeftOut | {0} trips ran. Left out: {1} with no bus, {2} with no GPS. | {0} ट्रिप चलीं। गिनी नहीं गईं: {1} बिना बस, {2} बिना GPS। |
| btLeftOutNone | {0} trips ran. None left out. | {0} ट्रिप चलीं। सब गिनी गईं। |
| btStopsUnmeasured | {0} stops not measured (no map point, or no GPS near the stop). | {0} स्टॉप मापे नहीं गए (नक्शे पर जगह नहीं, या स्टॉप के पास GPS नहीं)। |
| btTodaySoFar | Trips still running are counted when they finish. | चल रही ट्रिप खत्म होने पर गिनी जाएँगी। |
| btGrpTrips | Trips, worst first · {0} | ट्रिप, सबसे खराब पहले · {0} |
| btGrpLeftOut | Left out · {0} | गिनी नहीं गईं · {0} |
| btDepOk | Left on time | समय पर निकली |
| btDepLate | Left {0} min late | {0} मिनट देर से निकली |
| btDepEarly | Left {0} min early | {0} मिनट पहले निकली |
| btDepNone | Leaving not measured | निकलना मापा नहीं गया |
| btArrOk | Arrived on time | समय पर पहुँची |
| btArrLate | Arrived {0} min late | {0} मिनट देर से पहुँची |
| btArrNotYet | Not arrived yet | अभी पहुँची नहीं |
| btArrNone | Arrival not measured | पहुँचना मापा नहीं गया |
| btStopsOk | {0} of {1} stops on time | {1} में से {0} स्टॉप समय पर |
| btWorst | Worst {0} | सबसे देर {0} |
| btNoStopsMeasured | No stops measured | कोई स्टॉप मापा नहीं गया |
| btNoGpsWhy | No GPS from this bus. Buses on other GPS companies cannot be measured. | इस बस से GPS नहीं आया। दूसरी GPS कंपनी वाली बसें मापी नहीं जा सकतीं। |
| btDayNone | No trips on this day | इस दिन कोई ट्रिप नहीं |
| btDayNoneSub | No timetable was loaded for {0}. | {0} का टाइमटेबल लोड नहीं था। |
| btFixRange | Last 14 days · {0} to {1} | पिछले 14 दिन · {0} से {1} |
| btGrpStops | Stops late on most days · {0} | ज़्यादातर दिन देर वाले स्टॉप · {0} |
| btLateDays | Late {0} of {1} days · usually {2} min late | {1} में से {0} दिन देर · आमतौर पर {2} मिनट |
| btRetime | Due {0}. Try {1} in the timetable. | समय {0}। टाइमटेबल में {1} करके देखें। |
| btOps | Due {0}. The delay varies by {1} min: for operations. | समय {0}। देरी {1} मिनट तक बदलती है: ऑपरेशन देखें। |
| btBadgeRetime | New time | नया समय |
| btBadgeOps | Operations | ऑपरेशन |
| btFixFoot | Timetable times are changed in ITS, not here. | टाइमटेबल का समय ITS में बदलता है, यहाँ नहीं। |
| btGrpLegs | Legs where buses lose time · {0} | जहाँ बसें समय खोती हैं · {0} |
| btLeg | {0} to {1} | {0} से {1} |
| btLegDays | {0} · {1} days | {0} · {1} दिन |
| btLegTimes | Timetable {0} · actually {1} | टाइमटेबल {0} · असल में {1} |
| btHm | {0} h {1} min | {0} घंटे {1} मिनट |
| btM | {0} min | {0} मिनट |
| btGap | +{0} min | +{0} मिनट |
| btGrpMatch | Service matches to confirm · {0} | पक्का करने वाले सर्विस मिलान · {0} |
| btMatchRb | redBus: {0} | redBus: {0} |
| btMatchIts | ITS: {0} | ITS: {0} |
| btMatchWhy | Same cities, starts {0} min apart | वही शहर, {0} मिनट के अंतर पर शुरू |
| btMatchYes | Same service | एक ही सर्विस |
| btMatchNo | Not the same | अलग सर्विस |
| btMatchYesQ | Confirm this match? | यह मिलान पक्का करें? |
| btMatchYesMsg | Buses picked for {0} at the gate or on redBus will count for {1}. | गेट या redBus पर {0} के लिए चुनी गई बसें {1} में गिनी जाएँगी। |
| btMatchYesOk | Confirm | पक्का करें |
| btMatchNoQ | Mark as not the same? | अलग सर्विस मानें? |
| btMatchNoMsg | This pair is taken off the list. | यह जोड़ी सूची से हट जाएगी। |
| btMatchNoOk | Not the same | अलग सर्विस |
| btMatched | Match confirmed | मिलान पक्का हुआ |
| btUnmatched | Marked as not the same | अलग सर्विस माना गया |
| btMatchFoot | Until a match is confirmed, that trip's bus comes only from a GPS guess or the office. | मिलान पक्का होने तक उस ट्रिप की बस सिर्फ़ GPS अंदाज़े या ऑफ़िस से आती है। |
| btFixNone | Nothing to fix in the last 14 days | पिछले 14 दिनों में सुधारने को कुछ नहीं |
| btFixNoneSub | No stop was late on most days. | कोई स्टॉप ज़्यादातर दिन देर नहीं रहा। |
| btFixFew | Not enough days measured yet | अभी काफ़ी दिन मापे नहीं गए |
| btFixFewSub | A stop shows here once it has 3 measured days. | 3 मापे गए दिन होने पर स्टॉप यहाँ दिखता है। |
| btBusHead | Bus | बस |
| btFromOffice | Set by the office | ऑफ़िस ने लगाई |
| btFromGate | From the gate check | गेट चेक से |
| btFromRedbus | From redBus | redBus से |
| btFromGps | GPS guess, not confirmed | GPS अंदाज़ा, पक्का नहीं |
| btGuess | Guess | अंदाज़ा |
| btGuessFoot | It was the only bus at {0} in the hour before the trip. Tap it to confirm or change. | ट्रिप से पहले के घंटे में {0} पर यही अकेली बस थी। पक्का करने या बदलने के लिए छुएँ। |
| btChange | Change | बदलें |
| btPickBus | Pick the bus that ran this trip | यह ट्रिप चलाने वाली बस चुनें |
| btStopsHead | Stops · {0} | स्टॉप · {0} |
| btDueAt | Due {0} | समय {0} |
| btArrAt | arrived {0} | पहुँची {0} |
| btLeftAt | left {0} | निकली {0} |
| btExpAt | expected {0} | अनुमान {0} |
| btDropPt | Drop point | उतरने की जगह |
| btLeftEarlyN | Left {0} min early | {0} मिनट पहले निकली |
| btAtStop | At the stop | स्टॉप पर |
| btNotYet | Not yet | अभी नहीं |
| btExpLate | Expected {0} min late | {0} मिनट देर का अनुमान |
| btNotMeasured | Not measured | मापा नहीं गया |
| btNoGpsAtStop | No GPS at stop | स्टॉप पर GPS नहीं |
| btStopsFoot | On time means within 5 minutes of the timetable. | समय पर यानी टाइमटेबल से 5 मिनट के अंदर। |
| btNoBusFoot | No bus is known for this trip, so its stops are not measured. | इस ट्रिप की बस पता नहीं, इसलिए स्टॉप मापे नहीं गए। |
| btNoGpsFoot | This bus sent no GPS, so its stops are not measured. | इस बस ने GPS नहीं भेजा, इसलिए स्टॉप मापे नहीं गए। |
| btTripGone | This trip is no longer in the list | यह ट्रिप अब सूची में नहीं है |
| btWhichBus | Which bus ran this trip? | यह ट्रिप किस बस ने चलाई? |
| btBackStops | Back to the stops | स्टॉप पर वापस |
| btSearchBus | Search bus number | बस नंबर खोजें |
| btClearBus | No bus | कोई बस नहीं |
| btClearSub | Clear it. The trip is left out until a bus is known. | हटा दें। बस पता होने तक ट्रिप गिनी नहीं जाएगी। |
| btCurrent | Now | अभी |
| btNoBuses | No buses on the register | रजिस्टर में कोई बस नहीं |
| btSaved | Saved. The trip is measured again within 10 minutes. | सहेजा। ट्रिप 10 मिनट में फिर से मापी जाएगी। |
| btSaveGone | This trip is not in the timetable any more. | यह ट्रिप अब टाइमटेबल में नहीं है। |
| btLoadFail | Could not load the figures | आंकड़े लोड नहीं हुए |
| btOfflineSub | These figures come from the server. Connect and try again. | ये आंकड़े सर्वर से आते हैं। इंटरनेट जोड़कर फिर कोशिश करें। |
| btRetry | Try again | फिर कोशिश करें |
| btSignInAgain | Sign in again to see this | इसे देखने के लिए फिर से लॉगिन करें |
| adPl_ontime | On time | समय पर |
| adPl_btTrip | Trip stops | ट्रिप के स्टॉप |

`btDow0..6` are seven keys (Sunday = 0, as `Date.getUTCDay()`). The dash `"—"` and `"%"` are constants, not words.
Nothing above contains an emoji or an exclamation mark.

---

## 12. What a builder must not change, and what they may

**Must not change:**
- A `null` or zero-denominator figure is a dash, never `0`; `unmeasured` and `missed` are never late and never toned
  red; a dropping point is never "left early"; left-out trips never enter a figure.
- A GPS-guessed bus always says it is a guess (row sub 1 "GPS guess", sheet "Guess" badge).
- The sheet sub always says how old the figures are.
- One capability, `busTiming`, on the slot entry, the desk item and every control; the server stays the boundary.
- No third sheet; the correction is inside `btTrip`.
- Nothing is stored on the phone; no `setInterval`; the timer rule of section 3.1.
- No new token, no hex or `rgba()` outside `tokens.css`, no animation beyond the kit's.
- The copy. A change to a word is a change for the owner's review list, not a builder's call.

**May change:**
- Where the read call lives (section 0.3) and the internal names of helpers, provided `rowsNow`, `rowsDay`, `rowsFix`
  and `pct` stay exported for the test.
- The 100 / 50 / 30 "show more" cuts, **after** measuring draw time on a fleet-sized fixture, with the figure in the
  commit.
- The JSON field names, if the backend lead names the change as a seam at assembly and both sides move together.

---

## 13. Decisions this spec had to make (back to the UX doc)

1. **Phone: sheet; desk: screen plus sidebar place.** `App.go` cannot reach a non-tab screen, so `ontime` is a sheet
   on the phone and an `App.screen` with a `Desk.ITEMS` entry on the desk (section 0.1).
2. **Entry row through the existing `busesTop` slot, order 5**, above "Where the buses are"; `fleet.js` is not edited.
3. **Trip stops come inside the `/bus/now` and `/bus/day` payloads** (no per-trip route in the UX's list); the JSON
   shape in section 0.2 is proposed for the backend lead.
4. **Now groups trips** (late / no bus or GPS / on time / not left) rather than one sorted list, and drops finished
   trips; it re-reads every 2 minutes while shown.
5. **Day can step to any date up to today**; today is labelled "Today, so far".
6. **Percentages are not coloured**: no threshold for "good" is in the UX doc; that is the owner's to set.
7. **A GPS guess is confirmed by picking the same bus** in the correction view (writes an office assignment); no
   separate "confirm guess" button.
8. **Match "Not the same" takes the pair off the list.** Whether the server stops proposing it again is the backend's
   to decide; the copy says only that it leaves the list.
9. **List size**: UNKNOWN in the UX; this spec cuts at 100 trips / 50 stops / 30 legs pending a measurement.
10. **Skill not loaded**: the role definition asks for the `emil-design-eng` skill; it is not installed in this
    session, so the motion section rests on the kit's existing rules (saathi-next-ui.md section 1.3) and adds none.
