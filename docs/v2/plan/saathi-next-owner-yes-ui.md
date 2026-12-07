# Saathi Next: what the owner said yes to (UI, stage 2)

Slug: `saathi-next-owner-yes`. Input: `saathi-next-owner-yes-ux.md` (slices S7-S10). Output for stage 3: this file.

**Precedence.** Structure, content and behaviour come from the owner-yes UX doc, then `saathi-next-gaps-ux.md`, then
`saathi-next-ux.md`. The look is what `next/` already draws. **`saathi-next-gaps-ui.md` §1-§3 apply in full** and are
not repeated here: the floor (§1), tokens (§1.1), anatomy (§3.1), fields (§3.2), save (§3.3), states (§3.4), desk
(§3.5), Hindi at 360px (§3.6) and motion (§3.7). This file names only what each new sheet puts into that frame.
**Nothing here adds a new look.** Every sheet is a `Kit.sheet` and every list a `Kit.group` of `Kit.row`. The only
new drawn object is the "around the garage" picture (§5.4). It is an inline SVG coloured by state tokens.

Section 9 lists the decisions this stage took that change or add to the UX doc.

---

## 1. Floor, tokens, icons, words

- `scripts/check-css-floor.sh next` exits 0. No `oklch()`, `color-mix()`, nesting, `@starting-style`, view
  transitions or `inset`. Colours only as `var(--token)`. No hex and no `rgba()` outside `tokens.css`. No emoji or
  U+2600-27BF characters in any string, **including the copied bill text** (§6.3).
- **No new tokens.** Every value below is an existing token from `next/tokens.css` or a px spacing value from the
  kit's set (2-24).
- **No new icons.** Reused from `next/icons.js`: `list` (Route), `pin` (stop, Where is it now, Use my location),
  `receipt` (Company, By company), `bus`, `box`, `truck`, `people`, `person`, `wrench`, `doc` (Copy bill),
  `cloud-off`, `lock`, `warning`, `check-circle`, `clock`.
- **Word prefixes, one per file:** S7 `rt` (routes.js), S8 `bm` (busmap.js), S9 `co` (company.js), S10 `gs`
  (setup.js), `ix` (importxl.js), `ad` (adoption.js). None of these collides with an existing id (checked with grep).
  The shared `sh*` words from app.js are reused (`shSaving`, `shNotSaved`, `shSavedPhone`, `shOffline`, `shNotSent`,
  `shMore`, `shCouldNot`, `shNoOpen`, `shAsk`).
- **Motion: this work adds no animation.** Sheets, dialogs, presses and toasts are the kit's (gaps-ui §3.7). The
  map refresh, the import progress, "Copied" and row re-ranking all change in place. Each of them repeats, or is a
  status readout, and neither kind animates. The import progress bar moves by `transform: scaleX()` **with no
  transition**: it is a readout, not a motion.
- Every stylesheet below is the slice's own file. Each is added to `next/index.html` after `sheets.css` and listed
  in `next/sw.js`.

### 1.1 Slot entries added by this work

| Slot | Slice, order | cap | Title (right / sub) | Opens |
|---|---|---|---|---|
| `busTop` | S8, 15 | `liveMap` | "Where is it now" | `busMap {reg, busId}` |
| `busTop` | S7, 40 | `manageRoutes` | "Route", sub "{n} stops, first at {time}" / "{n} stops" / "No route" | `route {busId}` |
| `busTop` | S9, 50 | `addBus` | "Company", right the company or "Not recorded" (`--text-2`) | `busCompany {busId}` |
| `busesTop` (**new**, D1) | S8, 10 | `liveMap` | "Where the buses are" | `busMap {}` |
| `tonightFoot` | S8, 30 | `liveMap` | "Where the buses are" | `busMap {}` |
| `moneyMore` (new, UX) | S9, 10 | `viewCompanyBilling` | "By company" | `byCompany {period}` |

Icons, in table order: `pin`, `list`, `receipt`, `pin`, `pin`, `receipt`. Existing `busTop` orders (10 Last seen, 20
Link GPS, 30 Log service) are unchanged, so Where is it now sits directly under Last seen.

**D1, `busesTop`.** `busesTool` cannot carry the map. `App.slotTool` draws only the **first** surviving entry, as the
`+` button (`app.js:188-194`), and busAdd's entry (cap `addBus`, order 10) wins for both the owner and the
supervisor. A second entry there would never draw. So S8 makes one two-line shared edit in `next/screens/fleet.js`
`busesBody`: after the toolbar and before `n4-count`, `slotGroup('busesTop', ctx)`. The row text is "Where the buses
are", the same words as `live-map-ux.md` §3.1. On the desk it draws at the top of the Buses list pane.

**`moneyMore`** (S9 shared edit, `next/screens/money.js`): in `moreGroup`,
`rows = rows.concat(App.slotRows('moneyMore', ctx))`, guarded as fleet.js guards `App`. The group is still drawn only
when `rows.length`. In `wire`, add `K.on(el, 'slot', App.slotOpen(ctx))`. The entry's `args` is a function returning
`{ period: NextMoney._state.period }`, read at draw time. Money redraws on a period change, so the args stay current.

---

## 2. Shared patterns these slices use

### 2.1 Place capture (S7 stop, S10 garage)

The fill form's pattern (gaps-ui §4.7), drawn the same way:
- A plain button `Kit.button({ kind: 'plain', icon: 'pin', label })`. Pressed state is the kit's. While it waits for
  `navigator.geolocation.getCurrentPosition` (`enableHighAccuracy: true`, `timeout: 15000`, `maximumAge: 0`), the label
  reads "Finding you" and the button is `aria-disabled`.
- The result goes in one line under the group. On success, `sh-fact`: "Place read: 26.91240, 75.78730 · within {n}
  m". On failure, `sh-err`: "Location is off on this phone" (code 1), "Could not find you. Try again outside." (codes 2
  and 3), or "Could not read a place from this" (bad paste).
- Pasted text is parsed by `NextBusAdmin.parsePlace` (exported by S1). It is not re-implemented.
- A pasted place has no accuracy, so the result line drops the "· within {n} m" part.

### 2.2 Time of day (S7 go-time, S10 late after)

The field is a text field, not `type="time"`. On Windows 7 Chrome 109, `type="time"` follows the system locale and
draws 12-hour AM/PM on most office PCs, but copy rule ui.md §5 is 24-hour.
- `Kit.field({ inputmode: 'numeric', maxlength: 5, placeholder: '06:30' })`.
- On `blur`, normalise: "630" or "0630" becomes "06:30", "6:30" becomes "06:30".
- Valid means `/^([01]\d|2[0-3]):[0-5]\d$/` after normalising. An invalid value is never rewritten. It stays as typed,
  and the hint names it.

### 2.3 Offline, for server-only sheets (`importExcel`, `garageSetup`)

The body is one group holding the `cloud-off` "Needs a connection" row (gaps-ui §3.4). There is no footer. The sheet
listens to `online` and redraws the full sheet in place. Both listeners are removed in `onClose`.

---

## 3. S7: routes (`next/sheets/routes.js`, `routes.css`, words `rt`)

Data: `routes` (one live row per bus, `{id 'rt-…', busId, name, stops:[{id 'st-…', name, lat, lng, radiusM,
schedTime}]}`), `triplog` (read only), `buses`. Controls: `App.defineSheet('route', fn, { manageRoutes: { id:
'route-add', where: 'sheet:route' } })` and `routeStop` with `{ manageRoutes: { id: 'route-stop-save', where:
'sheet:routeStop' } }`.

### 3.1 The bus sheet row

The `busTop` "Route" row from §1.1. Its sub is worked out from the route in the cache:
- "{n} stops, first at {time}": the first stop (by array order) that has a `schedTime`;
- "{n} stops": no stop has a time;
- "1 stop, first at {time}": singular;
- "No route": no live route.

The sub gets `sh-wrap`.

### 3.2 `route` (large)

Title "Route". Sub: the registration.
1. `Kit.badge('Not sent yet', 'grey')` first when `Sync.pendingIds('routes')` holds the route id.
2. One group, one row per stop in array order:
   - icon `pin` in a grey tile;
   - title: the stop name;
   - sub: "Stop {i} · {time}", or "Stop {i} · No time" when `schedTime` is blank;
   - when the stop has no `lat`/`lng`, the sub ends with " · No place set", and that part is wrapped in
     `<span class="k-tone-amber">`;
   - right, only when punctuality exists (§3.4): "{pct}% on time";
   - chevron; tap opens `routeStop {busId, stopId}`.
   - The sub gets `sh-wrap`. Cap 200 rows (a route will not get near it).
3. When any stop shows punctuality: `k-foot` "On time over the last 30 days."
4. Footer: primary "Add a stop", which opens `routeStop {busId}`. It is never disabled.

**Empty** (no live route): `Kit.empty({ icon: 'pin', title: 'No stops yet' })` over the same footer.
**Bus gone** (deleted while open): `Kit.empty({ icon: 'bus', title: 'This bus is no longer on the register' })`, no
footer.
**No cap:** gaps-ui §3.4 lock empty.
**Loading:** `Kit.skeleton(3)` after 150 ms if `routes` is not cached.
**Offline:** works (local first).
Desk: drawn in the detail pane. A stop opens in the same pane with "Back to Route".

### 3.3 `routeStop` (large)

Title "New stop", or the stop's name for an existing stop. Sub: the registration.
1. Group (no head): **Name**. `stack`, placeholder "Sindhi Camp gate", `maxlength 60`, required.
2. Group, head "Where":
   - an information row: icon `pin`, title "Place set" with right "26.9124, 75.7873" (4 decimals), or title "No place
     yet" in `--text-2`;
   - **Paste a place**: `stack`, placeholder "Paste a map link or 26.91, 75.78". On `input` it is parsed (§2.1), and
     a good parse replaces the row's right value at once.
   - Under the group: the "Use my location" plain button and its result line (§2.1).
3. Group, head "Details":
   - **Radius**: `inputmode numeric`, `unit` "m", value `150` for a new stop;
   - **Go-time** (optional) (§2.2).
4. For an existing stop, a group of rows, each drawn only when it applies:
   - "Move up" (absent on the first stop);
   - "Move down" (absent on the last stop).
   Each write happens at once: re-read the route with `DB.get`, swap the two stops, put the route. The toast is
   "Moved up" / "Moved down". The sheet stays open, and the `route` sheet behind it redraws.
5. For an existing stop, a last group with the destructive row "Remove this stop" (`fl-danger`). Tapping it opens a
   `Kit.dialog`, `danger: true`, cancel "Cancel", ok "Remove":
   - when other stops remain: title "Remove {name}?", body "The other stops keep their order.";
   - when it is the last stop: title "Remove the last stop?", body "The route for {reg} is removed too." The route is
     soft-deleted, as v1 did.
   Toast "Stop removed", then the sheet closes.
6. Footer: primary "Save the stop". Hints, in order:
   - "Type the stop name";
   - "Radius is at least 10 m" (empty, or under 10);
   - "Type the time as HH:MM, like 06:30" (only when something is typed).
   The place is optional, as in v1. A stop saved without one shows "No place set" (§3.2).

**Save:**
1. Re-read the bus's route with `DB.get('routes', id)`. When there is no live route, create
   `{ id: 'rt-' + uid, busId, name: reg, stops: [] }`.
2. Edit only the matching stop by `id`. A new stop is appended.
3. When the stop id has gone (removed on another phone): `sh-err` under group 1, "This stop was removed on another
   phone." Nothing is written.
4. Toast "Stop saved", or `shSavedPhone` when offline. Then the sheet closes.

**Half-finished.** Once a place has been captured or pasted and not saved, the sheet carries
`confirmClose: { title: 'Close without saving?', body: 'The place you took is not saved.', ok: 'Close', cancel: 'Keep
editing' }`. If the person closes anyway, the place is kept in a module variable keyed `busId|stopId` (or
`busId|new`) until it is saved or the page reloads. On reopen it fills the "Place set" row, and an `sh-fact` reads
"Place taken earlier". Typing into other fields uses the kit's ordinary dirty check.

### 3.4 Punctuality (read only)

For each stop, take the `triplog` rows with `stopId === stop.id`, `deltaMin != null`, and `at` in the last 30 days.
- With no such rows, nothing is drawn. Never "0%".
- "On time" uses v1's own threshold. Port `stopPunctuality` (`app.js:12287`) as written, and do not pick a new number.
- The average minutes late is computed but not drawn on the row: the 360px row has room for one figure. It goes in
  the stop's sheet as an information row in the Details group: "Average {n} min late" / "On average on time".
  Absent without data.

### 3.5 Copy (S7)

| Id | English | Hindi (draft, owner review) |
|---|---|---|
| rtRow / rtStopsFirst / rtStopsFirst1 / rtStops / rtStops1 / rtNone | Route / {0} stops, first at {1} / 1 stop, first at {0} / {0} stops / 1 stop / No route | रूट / {0} स्टॉप, पहला {1} बजे / 1 स्टॉप, {0} बजे / {0} स्टॉप / 1 स्टॉप / कोई रूट नहीं |
| rtTitle / rtStopSub / rtNoTime / rtNoPlace / rtOnTime | Route / Stop {0} · {1} / No time / No place set / {0}% on time | रूट / स्टॉप {0} · {1} / समय नहीं / जगह तय नहीं / {0}% समय पर |
| rtFoot / rtAdd / rtEmpty / rtBusGone | On time over the last 30 days. / Add a stop / No stops yet / This bus is no longer on the register | पिछले 30 दिनों में समय पर। / स्टॉप जोड़ें / अभी कोई स्टॉप नहीं / यह बस अब रजिस्टर में नहीं है |
| rtNew / rtName / rtNamePh / rtWhere | New stop / Name / Sindhi Camp gate / Where | नया स्टॉप / नाम / सिंधी कैंप गेट / कहाँ |
| rtPlaceSet / rtNoPlaceYet / rtPaste / rtPastePh | Place set / No place yet / Paste a place / Paste a map link or 26.91, 75.78 | जगह तय है / अभी जगह नहीं / जगह डालें / मैप लिंक या 26.91, 75.78 डालें |
| rtDetails / rtRadius / rtGoTime | Details / Radius / Go-time (optional) | ब्योरा / दायरा / चलने का समय (ज़रूरी नहीं) |
| rtUp / rtDown / rtMovedUp / rtMovedDown | Move up / Move down / Moved up / Moved down | ऊपर करें / नीचे करें / ऊपर किया / नीचे किया |
| rtRemove / rtRemoveQ / rtRemoveMsg / rtRemoveLastQ / rtRemoveLastMsg / rtRemoveOk | Remove this stop / Remove {0}? / The other stops keep their order. / Remove the last stop? / The route for {0} is removed too. / Remove | यह स्टॉप हटाएँ / {0} हटाएँ? / बाकी स्टॉप उसी क्रम में रहेंगे। / आख़िरी स्टॉप हटाएँ? / {0} का रूट भी हट जाएगा। / हटाएँ |
| rtSave / rtNeedName / rtNeedRadius / rtNeedTime | Save the stop / Type the stop name / Radius is at least 10 m / Type the time as HH:MM, like 06:30 | स्टॉप सहेजें / स्टॉप का नाम लिखें / दायरा कम से कम 10 m / समय HH:MM में लिखें, जैसे 06:30 |
| rtSaved / rtRemoved / rtGoneStop | Stop saved / Stop removed / This stop was removed on another phone. | स्टॉप सहेजा गया / स्टॉप हटाया गया / यह स्टॉप दूसरे फ़ोन से हटा दिया गया। |
| rtCloseQ / rtCloseMsg / rtClose / rtKeep / rtEarlier | Close without saving? / The place you took is not saved. / Close / Keep editing / Place taken earlier | बिना सहेजे बंद करें? / ली गई जगह सहेजी नहीं गई है। / बंद करें / बदलते रहें / पहले ली गई जगह |
| rtAvgLate / rtAvgOnTime | Average {0} min late / On average on time | औसतन {0} मिनट देर / औसतन समय पर |
| rtLocate / rtLocating / rtPlaceRead / rtWithin / rtGeoOff / rtGeoFail / rtBadPaste | Use my location / Finding you / Place read: {0} / within {0} m / Location is off on this phone / Could not find you. Try again outside. / Could not read a place from this | मेरी जगह लें / जगह ढूँढ रहे हैं / जगह: {0} / {0} m के अंदर / इस फ़ोन पर लोकेशन बंद है / जगह नहीं मिली। बाहर जाकर फिर कोशिश करें। / इससे जगह नहीं पढ़ी जा सकी |

---

## 4. S8: where the buses are (`next/sheets/busmap.js`, `busmap.css`, words `bm`)

Controls: `App.defineSheet('busMap', fn, { liveMap: { id: 'busmap-open', where: 'sheet:busMap' } })`. The slot rows
are in §1.1, all with `control: 'busmap-open'`.

### 4.1 Reading the data

- **Online:** one call to `Sync.fleet()`, which reads `/gps/fleet`. Rows are `{reg, lat, lng, speedKph, ignition,
  lastPing}`. **Never** `Sync.latest`, `Sync.gps` or any URL ending `/gps`.
- `Sync.fleet()` returns `[]` on any failure (`v2/sync.js:1500-1506`), and v2 is not edited. So an online read that
  returns `[]` is drawn as "No positions came back. Try again." (§4.6). It is never drawn as an empty fleet, and
  nothing falls back.
- **Matching:** `normReg(row.reg)` (`NextBusAdmin.normReg`) against live buses' `normReg(regNo)`. Build the map once
  per `buses` cache signature.
- **Per row:**
  - `age = now - lastPing`.
  - `fresh = age <= 30 min`.
  - **state:**
    - night: `fresh`, `speedKph >= 5`, and the device's local hour is 23-04;
    - moving: `fresh`, `speedKph >= 5`;
    - standing: `fresh`, `ignition === true`;
    - parked: anything else, including any fix older than 30 min.
  - A row with no usable `lat`/`lng` counts as no position.
- **Distance and direction** need `meta/garage` with `locSet === true`:
  - haversine distance in km;
  - initial bearing turned into 8 compass words;
  - within `garage.radiusM` (default 200) of the garage: "At the garage".
  - Without a garage location, both are left out (UX M1.3).
- **Offline, owner and supervisor:** the newest `gpsevents` row per `normReg(reg)` that has `lat`/`lng`. This is
  memoised on the `gpsevents` cache signature, one pass over about 40,000 rows, and never done per draw. Every such
  row's state is parked, with state word "Last event". The age is the event's `at`.
- **Offline, crew manager** (`ctx.role === 'crewmanager'`, or no `gpsevents` in the cache): §4.6.

### 4.2 Ranking and groups

The groups, in this order. Each is a `Kit.group` with head "{word} · {n}", and a group with no rows is not drawn.

| Group | Head | Sort inside | Dot (`k-dot-s k-bg-*`) |
|---|---|---|---|
| This bus (only when opened with `reg`) | "This bus" | the one row | its state's dot |
| night | "Moving at night" | newest fix first | `red` |
| moving | "Moving" | newest fix first | `green` |
| standing | "Engine on, standing" | newest fix first | `amber` |
| parked | "Parked" | newest fix first | `grey` |
| no position | "No position" | longest silent first, then never-heard-from by registration | none (icon `clock` grey tile) |
| plates with no bus | "Plates with no bus" | newest fix first | none (icon `warning` grey tile) |

The "This bus" row is not repeated in its own state group below.

### 4.3 The row

Every row is a `div.k-row`, not tappable as a whole: there are two different actions, and a button cannot hold a
link. The row carries `data-reg="{normReg}"` for in-place updates.
- **Title:** the registration as recorded on the bus. For a plate with no bus: the plate as the tracker sends it.
- **Sub** (`sh-wrap`), the parts that apply joined with " · ":
  - the state word ("Moving at night" / "Moving" / "Standing" / "Parked" / "Last event");
  - "{n} km/h", only for night and moving, rounded;
  - the age of the fix, `Kit.ago(lastPing, now)`, wrapped in `k-tone-amber` when older than 30 min and `k-tone-red`
    when older than 24 h;
  - "{d} km {dir} of the garage" or "At the garage". `d` is rounded: one decimal under 10 km, whole km from 10 up.
- **No position row sub:** "Silent for {ago}" (from the newest `gpsevents.at` this phone holds for the bus, else no
  age), or "Never heard from". A bus that matches no tracker plate reads "Not matched to a tracker", in v2's words.
- **Right**, for a row with a position: the link
  `<a class="bm-go" href="{maps}" target="_blank" rel="noopener noreferrer" data-control="busmap-maps">` holding
  `Icon('pin', 15)` and "Maps".
- **Right**, for a plate with no bus, owner or supervisor (`ctx.can('addBus')`): a
  `<button type="button" class="bm-go" data-act="bmLink" data-args="{plate}">` "Link GPS". The crew manager gets no
  right.

**"Open in Maps" link format:**
`https://www.google.com/maps/search/?api=1&query={lat},{lng}`, with lat and lng as `Number(x).toFixed(6)`.
- One URL works everywhere. On an Android phone it opens the Maps app. On the office PC it opens a browser tab.
- `geo:` URIs do nothing in desktop Chrome on Windows 7, so they are not used.
- Nothing is sent to that service except the two numbers, and only when tapped.

**Link GPS from a plate:**
1. `Kit.picker({ title: 'Which bus is {plate}?', search: true, items })`. Items are the live buses that match no
   tracker plate: title the registration, sub the company.
2. On a choice, `ctx.open('busGps', { busId, regNo: plate })`.
3. busGps prefills its field from `args.regNo` when given. That is a one-line shared edit in `busadmin.js` `gpsSpec`:
   `value: String(args.regNo || bus.regNo || '')`. It is S8's.
4. An empty picker reads "Every bus is matched to a tracker" (the kit's no-results row with that text).

```
.bm-go { display: flex; align-items: center; gap: 4px; min-height: var(--hit); padding: 0 10px; margin-right: -10px; border-radius: var(--r-12); font-size: var(--fs-13); line-height: 18px; font-weight: 500; color: var(--ink); text-decoration: none; white-space: nowrap; transition: transform var(--d-press) var(--e-press); }
.bm-go:active { transform: scale(0.94); background-color: var(--fill); }
.bm-go:focus-visible { outline: 2px solid var(--action); outline-offset: 2px; }
.bm-go[aria-disabled="true"] { color: var(--text-4); }
@media (prefers-reduced-motion: reduce) { .bm-go:active { transform: none; } }
```

### 4.4 The "around the garage" picture (no tiles, no library)

An inline SVG that `busmap.js` builds as one string. It is drawn only when the garage location is set and at least
one row has a position.

**Geometry:**
- `viewBox="-160 -160 320 320"`, `width="100%"`, no fixed height. It is square through `aspect-ratio` on the wrapper.
- The garage is at (0, 0). North is up. Outer radius `R = 140`.
- **Radial scale, logarithmic and fixed:** `r(d) = 140 * log10(1 + d) / log10(601)`, with `d` in km clamped to 600.
- Fixed, so the picture never rescales between refreshes. City yards (1-10 km) and Jaipur-Dehradun runs (300+ km)
  share one picture.
- Rings at 1, 10, 50, 200 and 600 km sit at r ≈ 15, 52, 86, 116 and 140.
- **Position:** `x = r * sin(θ)`, `y = -r * cos(θ)`, where `θ` is the bearing from the garage in radians. Coordinates
  are rounded to 0.1.

**Drawn, in this order** (later paints on top):
1. Rings: five `<circle class="bm-ring" r=…>`.
2. Two hairline axes: `<line class="bm-axis">` from (0,-140) to (0,140) and from (-140,0) to (140,0).
3. Ring labels on the 10, 50 and 200 rings and the outer ring: `<text class="bm-rl" x="{r+3}" y="-3">` reading "10
   km", "50 km", "200 km" and "600 km+". They sit along the east axis, just above the line.
4. Compass letters at r = 152: N, E, S, W (`bm-cmp`). These stay the same letters in Hindi too: they are map
   conventions, like "km".
5. The garage: `<rect class="bm-home" x="-5" y="-5" width="10" height="10" rx="2">`. Under it,
   `<text class="bm-hl" y="18">`: "{n} at the garage" when n > 0.
6. Buses that are **at the garage are not drawn as dots**. Forty dots on one spot read as one; the label carries the
   count.
7. The other buses, one `<circle r="4.5" class="bm-p bm-p-{state}" data-reg="{normReg}">` each. Drawn parked first,
   then standing, moving and night, so the urgent ones are on top. There is no jitter: two buses at one place are
   one place.
8. The selected bus (opened with `reg`): its dot is drawn last, with `r="6.5"` and class `bm-p-sel`. A
   `<text class="bm-sl">` with its registration sits at (x + 9, y + 4). That becomes text-anchor `end` at (x - 9, y +
   4) when x > 60, so the label stays inside the picture.

**Legend**, under the SVG, `<div class="bm-leg">`: four items, each a `k-dot-s` plus "{word} {n}", for Moving at
night, Moving, Standing and Parked. Items with n = 0 are left out. `bm-leg` wraps, so the Hindi words never cut.

**Accessibility:** `role="img"`, `aria-label` "Picture of {n} buses around the garage. Every bus is in the list."
Every dot is `aria-hidden`. The dots are not tappable on the phone: a 9px dot is no target, and the list is the way in.

**Desk hover:** `mouseover` and `focusin` on a row add `bm-p-hi` to the dot with the same `data-reg`. `mouseout` and
`focusout` remove it. There is no transition, because it follows the pointer and repeats constantly.

**Cost:** about 100 circles plus 15 other nodes, built as one string and set once per read. It must be measured on
`#perf-bed` with the 89-bus fixture, and the figure goes in the commit. The budget is the desk's 200-row draw budget
from `saathi-next-ui.md` §9.

```
.bm-pic { padding: 12px; background-color: var(--surface); border: 1px solid var(--border-card); border-radius: var(--r-20); }
.bm-sq { position: relative; width: 100%; aspect-ratio: 1 / 1; }
.bm-svg { display: block; width: 100%; height: 100%; }
.bm-ring { fill: none; stroke: var(--hairline); stroke-width: 1; }
.bm-axis { stroke: var(--hairline); stroke-width: 1; }
.bm-rl { font-size: var(--fs-10); fill: var(--text-3); }
.bm-cmp { font-size: var(--fs-11); font-weight: 600; fill: var(--text-2); text-anchor: middle; dominant-baseline: middle; }
.bm-home { fill: var(--ink); }
.bm-hl { font-size: var(--fs-11); fill: var(--text-2); text-anchor: middle; }
.bm-p { stroke: var(--surface); stroke-width: 1.5; }
.bm-p-night { fill: var(--red); }
.bm-p-moving { fill: var(--green); }
.bm-p-standing { fill: var(--amber); }
.bm-p-parked { fill: var(--slate); }
.bm-p-sel, .bm-p-hi { stroke: var(--ink); stroke-width: 2; }
.bm-sl { font-size: var(--fs-11); font-weight: 600; fill: var(--ink); paint-order: stroke; stroke: var(--surface); stroke-width: 3px; }
.bm-leg { display: flex; flex-wrap: wrap; gap: 6px 14px; margin-top: 10px; font-size: var(--fs-12); line-height: 16px; color: var(--text-2); }
.bm-leg span { display: flex; align-items: center; gap: 6px; }
:lang(hi) .bm-leg { line-height: 20px; }
```
(`aspect-ratio` is Chrome 88+. `paint-order` is Chrome 35+. Both are inside the floor.)

### 4.5 `busMap` (large)

Title "Where the buses are". No sub; the read time is in the body.

**Phone (below 1280px, or a non-desk role):**
1. The status bar, `<div class="bm-bar">`:
   - left, `<p class="sh-fact bm-when" aria-live="polite">`: "Read at 14:32 · {n} with a position". Offline:
     "This phone's copy · {n} with a position".
   - right, `Kit.button({ kind: 'plain', label: 'Refresh', act: 'bmRefresh' })`. While a read is in flight its label
     is "Reading" and it is `aria-disabled`. A tap then does nothing; there is no shake, because it is working, not
     refused.
2. When the garage location is set: `Kit.segmented({ id: 'bmView', items: [List, Picture], on: 'list' })`. Both
   Hindi labels are 5 characters or fewer, so a segment is allowed (gaps-ui §3.1.4).
   - **List** shows the groups (§4.2).
   - **Picture** shows `bm-pic` and then, under it, only the "This bus" group (if any) and the "No position" count
     row ("{n} buses have no position", not tappable). The person can see what the picture leaves out.
   - The choice lives in a module variable for the session.
3. When the garage location is **not** set: no segment and no picture. One row above the groups:
   - icon `pin`, title "Garage location not set";
   - for `garageSetup` holders: chevron, opens `garageSetup`;
   - for the crew manager: sub "Distances need it. Ask the owner.", not tappable.
4. The groups (§4.2). Cap 200 rows across all groups, then the `shMore` button (gaps-ui §1).

**Desk (detail pane, `.dk`):** no segment. The list and the picture sit side by side:
```
.bm-split { display: block; }
.bm-side { margin-bottom: 14px; }
.dk .bm-split { display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: 16px; align-items: start; }
.dk .bm-side { position: sticky; top: 0; margin-bottom: 0; order: 2; }
.dk .bm-view { display: none; }
.bm-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
.bm-bar .bm-when { margin: 0; }
```
On the phone, `bm-side` (the picture) and the list are toggled by the segment with the `hidden` attribute. On the
desk both are drawn and `hidden` is never set. The segment wrapper carries `bm-view`. A desk pane narrower than 660px
(the kit's breakpoint) keeps the phone layout. Here "narrower" means the pane's `clientWidth`, read once per open.

### 4.6 States

| State | Drawn |
|---|---|
| Loading (first read, nothing cached for this sheet) | status bar with "Reading", then `Kit.skeleton(4)`. Static. |
| Read OK, some rows | as §4.5. |
| Online read returned `[]` | status bar, then `Kit.error({ title: 'No positions came back. Try again.', act: 'bmRefresh' })`. The "No position" group still lists every bus by registration ("Never heard from", or silent age from `gpsevents`). Nothing falls back. |
| Refresh failed after a good read | the previous rows stay; the status line reads `shRefresh` with the old read time, in `--red`. |
| Offline, owner or supervisor | status "This phone's copy · {n} with a position"; groups from `gpsevents` (§4.1); no timer. |
| Offline, crew manager | one group: the `cloud-off` row "Needs a connection" with sub "Positions are not kept on this phone." No picture, no groups, and the Refresh button stays (one tap asks again). |
| Opened with a `reg` the register no longer has | "This bus" group absent; the rest as normal. |
| No cap | gaps-ui §3.4 lock empty. |
| Too much data | 200-row cap; a fleet of ~100 never reaches it. |

### 4.7 Refresh (the timer rule)

- **One timer, a `setTimeout` chain, never `setInterval`.** It is armed only after a read settles, for 60,000 ms, and
  only when all of these hold:
  - the sheet is open (a module flag `open`, set in `onOpen` and cleared first thing in `onClose`);
  - `document.visibilityState === 'visible'`;
  - `navigator.onLine`.
- **Cleared:**
  - in `onClose` (`clearTimeout`, then the timer handle is set to `null`);
  - on `visibilitychange` to hidden;
  - on `offline`.
- **Visible again** (`visibilitychange`) or **online**: when the last read is more than 60 s old, read at once.
  Otherwise arm the timer for the rest of the 60 s.
- **In flight:** one read at a time (a `reading` flag). A read that settles after `onClose` draws nothing and arms
  nothing. Both the `then` and the error handler check `open` first.
- **Listeners:** `visibilitychange`, `online` and `offline` are added in `onOpen` and removed in `onClose`.
- **Redraw on refresh, in place:**
  - for each row whose text changed, replace that row's `outerHTML`, found by `data-reg`;
  - when a row changes group, or the order inside a group changes, re-append the existing nodes in the new order
    (`appendChild` moves them; nothing is rebuilt and nothing animates);
  - recount the group heads;
  - replace the SVG string once;
  - keep scroll position and focus.
- 60 s is the UX default and is **not measured**. Stage 3 measures it on the office machine (UX M1).
- **The S8 check (red when broken):** open `busMap` with a stubbed `Sync.fleet`, close it, advance fake timers by
  600,000 ms, and assert zero further calls. Then delete the `clearTimeout` and confirm the check goes red. A second
  check asserts that no code path in `busmap.js` requests a URL ending `/gps` or calls `Sync.latest` / `Sync.gps`.

### 4.8 Copy (S8)

| Id | English | Hindi (draft) |
|---|---|---|
| bmTitle / bmWhereNow | Where the buses are / Where is it now | बसें कहाँ हैं / अभी कहाँ है |
| bmReadAt / bmCopy / bmRefresh / bmReading | Read at {0} · {1} with a position / This phone's copy · {0} with a position / Refresh / Reading | {0} बजे पढ़ा · {1} की जगह मिली / इस फ़ोन की कॉपी · {0} की जगह मिली / ताज़ा करें / पढ़ रहे हैं |
| bmList / bmPicture | List / Picture | सूची / तस्वीर |
| bmThis / bmNight / bmMoving / bmStanding / bmParked / bmNoPos / bmNoBus | This bus / Moving at night / Moving / Engine on, standing / Parked / No position / Plates with no bus | यह बस / रात में चल रही / चल रही / इंजन चालू, खड़ी / खड़ी / कोई जगह नहीं / बिना बस वाले नंबर |
| bmHead | {0} · {1} | {0} · {1} |
| bmWStanding / bmWLastEvent / bmKmh | Standing / Last event / {0} km/h | खड़ी / आख़िरी घटना / {0} km/h |
| bmFrom / bmAtGarage | {0} km {1} of the garage / At the garage | गैराज से {0} km {1} / गैराज पर |
| bmDirs | north / north-east / east / south-east / south / south-west / west / north-west | उत्तर / उत्तर-पूर्व / पूर्व / दक्षिण-पूर्व / दक्षिण / दक्षिण-पश्चिम / पश्चिम / उत्तर-पश्चिम |
| bmSilent / bmNever / bmNoMatch | Silent for {0} / Never heard from / Not matched to a tracker | {0} से कोई ख़बर नहीं / कभी ख़बर नहीं आई / ट्रैकर से नहीं जुड़ी |
| bmMaps / bmLink / bmWhich / bmAllMatched | Maps / Link GPS / Which bus is {0}? / Every bus is matched to a tracker | मैप / GPS जोड़ें / {0} कौन सी बस है? / हर बस ट्रैकर से जुड़ी है |
| bmAtGarageN / bmNoPosN / bmPicLabel | {0} at the garage / {0} buses have no position / Picture of {0} buses around the garage. Every bus is in the list. | {0} गैराज पर / {0} बसों की जगह नहीं / गैराज के आसपास {0} बसों की तस्वीर। हर बस सूची में है। |
| bmNoGarage / bmNoGarageSub | Garage location not set / Distances need it. Ask the owner. | गैराज की जगह तय नहीं / दूरी के लिए ज़रूरी है। मालिक से पूछें। |
| bmNoneBack / bmNotKept | No positions came back. Try again. / Positions are not kept on this phone. | कोई जगह नहीं आई। फिर कोशिश करें। / जगहें इस फ़ोन पर नहीं रखी जातीं। |

The ring labels ("10 km") and compass letters (N E S W) are drawn as-is in both languages (§4.4) and are not word ids.

---

## 5. S9: by company (`next/sheets/company.js`, `company.css`, words `co`)

Controls: `byCompany` and `companyBill` declare `{ viewCompanyBilling: { id: 'company-open' / 'company-copy', where }
}`. `busCompany` declares `{ addBus: { id: 'bus-company', where: 'sheet:busCompany' } }`.

### 5.1 Grouping (shared by both sheets)

- **Key:** `company.trim().replace(/\s+/g, ' ').toLowerCase()`. **Label:** the spelling on the earliest-created bus in
  the group.
- **Per bus:** `NextMoney.totals(cache, period, now).perBus` gives the repair cost as parts + labour + outside, and
  never fuel, AdBlue or trip cash (UX C1, Q1 open).
- A company holding any bus with `complete:false` gets no total (UX: withheld, never smaller).
- Share = company total / sum of complete company totals, as a whole percent. It is "<1%" when the share is above 0
  and under 1.

### 5.2 `byCompany` (large)

Title "By company". Sub: Money's period name, as Money writes it ("December 2026", "Last 3 months").
1. One group, sorted by total, high first. Withheld companies come after the totalled ones, then the no-company row.
   - Row: icon `receipt` grey tile; title the company label; sub "{n} buses · {share} of repairs" (`sh-wrap`;
     singular "1 bus"); right `fmt.rupees(total)`; chevron; opens `companyBill {key, period}`.
   - Withheld company: sub "{n} buses", right "Not totalled" in `--text-2`, still tappable.
   - Last row: "No company recorded ({n} buses)", right the total, tappable. Its bill has no Copy (§5.3).
2. When any bus is incomplete: one more group with a row, icon `warning` amber tile, title "{n} buses could not be
   totalled" (singular "1 bus could not be totalled"). It is not tappable.
3. `k-foot`: "Repairs only: parts, labour and outside work · updated {ago}". The basis is stated because Q1 is open.
   `ago` is computed at draw and does not tick.

**States:**
- Loading: `Kit.skeleton(3)`.
- No repair cost in the period: `Kit.empty({ icon: 'receipt', title: 'No repair costs in this period' })`.
- Every bus blank: the single "No company recorded (89 buses)" row, as the UX says.
- Load error: `Kit.error({ title: shCouldNot('repair costs') })`.
- No cap: lock.
- Offline: works from cache, plus the usual "Not sent yet" rules.

Desk: in the pane. A row opens `companyBill` in the same pane with "Back to By company".

### 5.3 `companyBill` (large)

Title: the company label (or "No company recorded"). Sub: the period name.
1. Per bus with any cost in the period, a `Kit.group({ head: reg })`:
   - one row per job card in the period, oldest first: title the problem (the kit clamps it at two lines); sub "{date}
     · parts {₹} · labour {₹} · outside {₹}" (`sh-wrap`, a zero part left out); right the card total; chevron,
     opening the job card sheet by its existing name in `jobcard.js`;
   - a last row: title "Bus total", right the bus total, weight 600 (class `co-strong`).
2. Buses with no cost in the period: one muted row in a final group, "{n} buses had no repairs".
3. Group: row "Total", right the grand total in `co-strong` with `--fs-15`.
4. The fallback box (only after a failed copy, §5.4): `<div class="k-group"><textarea class="me-text co-text" rows="10"
   readonly>` holding the bill text, then `sh-fact` "Select it all and copy."
5. Footer: primary "Copy bill" (icon `doc`). It is absent for the no-company bill and when the company is withheld,
   because a bill without a true total must not be sent.

```
.co-strong { font-weight: 600; color: var(--ink); }
.co-strong.co-big { font-size: var(--fs-15); }
.co-text { font-variant-numeric: tabular-nums; white-space: pre; overflow-x: auto; }
```

### 5.4 Copy bill

The button is pressed at once (the kit's 0.97). The label stays.
1. Build the text (§5.5).
2. If `navigator.share` exists, call `navigator.share({ title: 'Repair bill: ' + company, text })`. Resolved: no toast,
   because the share sheet was the feedback. `AbortError` (the person cancelled): nothing.
3. Otherwise, or when share throws something else: `navigator.clipboard.writeText(text)`. Resolved: the button label
   becomes "Copied" for 2,000 ms and then returns to "Copy bill", and toast "Bill copied. Paste it in WhatsApp."
4. Clipboard rejected: draw the fallback box (§5.3.4) in place, focus the textarea, and call `select()`.
5. Each successful copy or share counts as an act in `usage` under the key `companyBill:copy` (UX §7). The text is
   never counted.

### 5.5 The bill text (English, always)

Like the gate pass print (gaps D10), the bill goes outside the garage, so it uses a fixed English label table and not
`W`. Plain ASCII apart from `₹`. Hyphens only, with no bullets or dashes outside ASCII:
```
{business name}
Repair bill for {company}
{period name}: {1 Nov 2026} to {30 Nov 2026}

{RJ14 PB 8117}
- {03 Nov} {Clutch plate replaced}: {₹4,250}
- {18 Nov} {Brake shoes}: {₹5,550}
Bus total: {₹9,800}

{RJ14 PB 9021}
...

Total: {₹23,450} for {3} buses, {7} job cards
```
- Business name: `meta/garage.biz`, else `.name`, else the line is left out.
- Amounts: `fmt.rupees`.
- Dates: `DD Mon`, with the year only when the period crosses a year.
- A problem longer than 60 characters is cut at 60 with "...". The test asserts that no character in the text falls
  in U+2600-27BF or U+2022.

### 5.6 `busCompany` (medium)

Title "Company". Sub: the registration.
1. `Kit.badge('Not sent yet')` when the bus is pending.
2. Group: **Company**. `stack`, `list="co-names"`, `maxlength 60`, value the current company. The
   `<datalist id="co-names">` holds the distinct company labels (§5.1), sorted A-Z, and is drawn inside the body.
3. Footer: primary "Save the company". It is disabled while the trimmed value equals the current one, with hint "No
   change yet". An empty value is allowed: it clears the company.

**Save:**
1. When the typed value case-folds equal to an existing label with a different spelling, write the **existing**
   spelling, so grouping stays clean. `sh-fact` "Saved as {label}" shows for the toast's duration before the sheet
   closes. Toast "Company saved".
2. Re-read the bus with `DB.get('buses', id)` and change `company` only.
3. Offline: `shSavedPhone`.

### 5.7 Copy (S9)

| Id | English | Hindi (draft) |
|---|---|---|
| coRow / coNotRecorded / coBy | Company / Not recorded / By company | कंपनी / दर्ज नहीं / कंपनी के हिसाब से |
| coSub / coSub1 / coShareLt1 | {0} buses · {1} of repairs / 1 bus · {0} of repairs / <1% | {0} बसें · मरम्मत का {1} / 1 बस · मरम्मत का {0} / 1% से कम |
| coBuses / coBus1 / coWithheld / coNone | {0} buses / 1 bus / Not totalled / No company recorded ({0} buses) | {0} बसें / 1 बस / जोड़ नहीं हुआ / कंपनी दर्ज नहीं ({0} बसें) |
| coNoneTitle / coCouldNot / coCouldNot1 | No company recorded / {0} buses could not be totalled / 1 bus could not be totalled | कंपनी दर्ज नहीं / {0} बसों का जोड़ नहीं हो सका / 1 बस का जोड़ नहीं हो सका |
| coFoot / coEmpty / coCosts | Repairs only: parts, labour and outside work · updated {0} / No repair costs in this period / repair costs | सिर्फ़ मरम्मत: पुर्ज़े, मज़दूरी और बाहर का काम · {0} अपडेट / इस अवधि में मरम्मत का कोई ख़र्च नहीं / मरम्मत का ख़र्च |
| coJobSub / coParts / coLabour / coOutside | {0} · {1} / parts {0} / labour {0} / outside {0} | {0} · {1} / पुर्ज़े {0} / मज़दूरी {0} / बाहर {0} |
| coBusTotal / coTotal / coNoRepairs | Bus total / Total / {0} buses had no repairs | बस का जोड़ / कुल / {0} बसों की कोई मरम्मत नहीं |
| coCopy / coCopied / coCopiedToast / coSelect | Copy bill / Copied / Bill copied. Paste it in WhatsApp. / Select it all and copy. | बिल कॉपी करें / कॉपी हो गया / बिल कॉपी हुआ। WhatsApp में पेस्ट करें। / सब चुनकर कॉपी करें। |
| coSave / coNoChange / coSavedAs / coSaved | Save the company / No change yet / Saved as {0} / Company saved | कंपनी सहेजें / अभी कोई बदलाव नहीं / {0} के रूप में सहेजा / कंपनी सहेजी गई |

The bill text labels ("Repair bill for", "Bus total", "Total", "to", "for", "buses", "job cards") are a fixed
English table in `company.js`, not word ids.

---

## 6. S10: the three profile rows

The profile rows already exist (`profile.js:278-280`) and are not edited. Each sheet checks its own caps again on
open, before anything else.

### 6.1 `garageSetup` (large; `setup.js`, words `gs`)

Controls: `{ garageSetup: { id: 'setup-save', where: 'sheet:garageSetup' } }`. Offline: §2.3.

Title "Garage setup". No sub.
1. Group (no head):
   - **Business name** (`stack`, `maxlength 80`);
   - **Garage name** (`stack`, `maxlength 80`).
2. Group, head "Garage location":
   - an information row, icon `pin`, title "Location", right "Set" (`k-tone-green`) or "Not set" (`k-tone-amber`);
   - **Geofence radius**: `numeric`, `unit` "m", value `radiusM`, else `200`.
   - Under the group: the plain button "Use my location here" and its result line (§2.1).
   - When a fix's accuracy is worse than 100 m, it is **not taken**. `sh-err` reads "Only accurate to {n} m. Step into
     the open yard and try again." (D7).
3. Group, head "Attendance":
   - **Late after** (§2.2), value `lateCutoff`, else `09:30`.
4. Group, head "Labour":
   - **Labour rate**: `numeric`, `unit` "₹/hr".
5. Group, head "Late penalty":
   - **₹ per late**: `numeric`, `unit` "₹";
   - **Free lates a month**: `numeric`;
   - **Monthly cap**: `numeric`, `unit` "₹".
6. Footer: primary "Save the setup". Hints follow v2's `setupNeed`, in field order:
   - "Type a radius above 0";
   - "Type the late time as HH:MM, like 09:30";
   - "Type a labour rate above 0".

**Save:**
1. Re-read `meta` key `garage` with `DB.get`.
2. Copy every field from it, and change only the drawn fields. This is v2's `setupRecord`, ported, and the location
   is changed only when captured in this sheet.
3. Put the row. Toast "Setup saved". Close.
4. Server refusal (403 / 400): label back to the verb, toast `shNotSaved`, and `sh-err` above the footer "The server
   did not accept this. Ask the owner."

**`_redacted` copy:** no fields and no footer. One group of information rows (business name, garage name,
Location Set / Not set, radius, late after) with right values. Fields missing from the copy read "Not on this phone's
copy" in `--text-2`. Nothing is ever written from a redacted row.

Desk: in the pane. Footer as the pane's action bar.

### 6.2 `importExcel` (large; `importxl.js`, words `ix`)

Controls: `{ addPurchase: { id: 'import-add', where: 'sheet:importExcel' }, viewAdoption: { id: 'import-open', where:
'sheet:importExcel' } }`. Opens only when `ctx.can('viewAdoption') && ctx.can('addPurchase')`; otherwise the lock
empty. Offline at open: §2.3.

The sheet is one state machine: **choose → reading → found → adding → done**, plus **refused**. Each state redraws
the body with `h.update` and the footer with its own button. The state lives in the sheet's closure, so it stays
with the open sheet (UX edge case).

**Choose:**
1. Group, head "It can read": three information rows, not tappable: icon `box` "Parts master"; icon `truck` "Vendor
   master"; icon `bus` "Bus roster".
2. The file control: `<label class="k-btn k-btn-secondary ix-pick" data-control="import-open">`, containing the label
   text "Choose a file" and `<input type="file" class="k-vh" accept=".xlsx,.xls,.xml,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv">`.
   It is the kit's secondary button, so press and focus come from `k-btn`. Focus lands on the visually hidden input,
   so `.ix-pick:focus-within { outline: 2px solid var(--action); outline-offset: 2px; }`.
3. No footer.

**Reading:** the file control's label becomes "Reading the file", with `aria-disabled` and `pointer-events: none`.
Under it, `Kit.skeleton(2)`. See §6.3 for how the file is read.

**Found** (nothing written yet):
1. Group, information rows with right values:
   - "What it is": Parts master / Vendor master / Bus roster;
   - "File": the file name, as a sub with `sh-wrap` and no right;
   - "Rows read": n;
   - "New": n (`k-tone-green` when above 0);
   - "Already here": n;
   - "Skipped": n, only when above 0. Rows with no name, or with no registration for a roster. The sub gives the first
     three sheet row numbers ("Rows 14, 15, 212").
2. For a roster only, a second group:
   - "New buses": n;
   - "Company to fill in": n;
   - "Route to fill in": n.
   These count existing buses where the field is blank and the file has a value (UX I1).
3. When New > 0: group, head "First {k} new" (k ≤ 5). Rows: parts as title the name with sub "Part no. {partNo}";
   vendors as title the name with sub the city; buses as title the registration with sub the company.
4. Group with one plain row "Choose another file", which goes back to Choose.
5. Footer: primary "Add {n}", where n = new rows + roster fills. When n = 0 it is disabled, with hint "Nothing new to
   add". Online is required at tap time: offline, `sh-err` "Needs a connection to add" and nothing is written.
6. `confirmClose` is set from this state on: title "Close without adding?", body "The file is read but nothing is
   added.", ok "Close", cancel "Keep it open".

**Adding:**
1. The footer button reads "Adding" and is `aria-disabled`.
2. Body: a group with one information row, title "{done} of {n}" (`aria-live="polite"`, updated once per batch). Under
   it, the bar `<div class="ix-bar"><i style="transform: scaleX({done/n})"></i></div>`.
3. `confirmClose` changes to: title "Stop adding?", body "{done} are added. The rest are not. Choosing the file again
   adds only the rest.", ok "Stop", cancel "Keep adding". "Stop" finishes the batch in flight, then halts and goes to
   Done.

```
.ix-bar { height: 4px; margin: 0 14px 12px; overflow: hidden; border-radius: var(--r-pill); background-color: var(--track); }
.ix-bar i { display: block; height: 100%; background-color: var(--action); transform-origin: left center; transform: scaleX(0); }
.ix-pick { width: 100%; margin-top: 14px; cursor: pointer; }
.ix-pick:focus-within { outline: 2px solid var(--action); outline-offset: 2px; }
.ix-pick[aria-disabled="true"] { pointer-events: none; }
```

**Batches** (the cap the brief asks for):
- **100 rows per batch**, through one `DB.bulkPut(store, batch)` call per batch.
- Between batches, `setTimeout(next, 0)`, so the progress row and bar paint and input is not starved.
- `Cache.load([store])` runs **once** at the end, followed by one `ctx.redraw()`. It never runs per row: `ctx.write`
  reloads the store on every call and must not be used here.
- 100 is a starting value and **not measured**. Stage 3 times one batch on `#perf-bed` (Core 2 Duo profile) with the
  2,407-row Parts Master fixture. If one batch is over 50 ms, the batch drops to 50, and the figure goes in the commit.
- Write order: parts or vendors as one run; a roster writes new buses first, then the fills.
- Each fill re-reads the bus from `DB.get` and sets `company` or `routeLabel` only while it is still blank.

**Done:**
1. Body: a group with "Added": n, "Already here": n, and "Refused": n. Refused covers rows the write rejected, plus
   blanks that were filled elsewhere meanwhile. "Refused" is drawn in `--red` only when above 0.
2. When stopped early: `sh-fact` "Stopped after {done} of {n}."
3. Footer: primary "Done", which closes without asking.
4. One act is counted in `usage` under `importExcel:add`. Never the file name or any value.

**Refused** (any read failure). The body is the Choose state plus one `sh-err` line under the file control, with the
reason:

| Cause | `sh-err` text |
|---|---|
| Binary `.xls` (first 4 bytes `D0 CF 11 E0`) | "This is an old .xls file. Save it as .xlsx in Excel and choose it again." |
| No `deflate-raw` in this browser (§6.3) and the file is `.xlsx` | "This browser cannot open .xlsx. In Excel, save it as CSV and choose that." |
| Zip or XML unreadable, encrypted, or ZIP64 | "Could not read this file. Save it again in Excel and choose it again." |
| Headers match no kind | "This does not look like a parts master, vendor master or bus roster." |
| Over 15 MB | "This file is too big. The most is 15 MB." |
| Over 5,000 data rows | "This file has {n} rows. The most at once is 5,000. Split it and choose each part." |
| Fewer than 1 data row | "This file has no rows under the headings." |

### 6.3 Reading `.xlsx` on Chrome 109 without a library

**Is `DecompressionStream('deflate-raw')` in Chrome 109?** Yes, by the shipping record.
- `CompressionStream` and `DecompressionStream` shipped in **Chrome 80** with the formats `"gzip"` and `"deflate"`.
- The `"deflate-raw"` format was added in **Chrome 103**.
- 109 is later than 103, so the API and the format are both present on the office machines.
- A zip entry with method 8 is raw DEFLATE, with no zlib header, so `'deflate-raw'` is exactly the right format.
  Plain `'deflate'` expects the zlib header and would fail.
- This is reasoning from release notes, **not a run on the office PC**. Stage 3 must confirm it on a Windows 7 Chrome
  109 machine before the commit claims it. A feature test guards it at runtime anyway:
  ```
  function canInflate() { try { new DecompressionStream('deflate-raw'); return true; } catch (e) { return false; } }
  ```
  The constructor throws a `TypeError` for an unknown format, so the test is exact.

**The plan (about 150 lines in `importxl.js`, no dependency):**
1. Check the size limit (15 MB), then read the file with `file.arrayBuffer()` (Chrome 76+).
2. Sniff the first 4 bytes:
   - `50 4B 03 04` is a zip (`.xlsx`);
   - `D0 CF 11 E0` is binary `.xls` (refused);
   - text starting with `<?xml` that contains `urn:schemas-microsoft-com:office:spreadsheet` is Excel 2003 XML
     (step 6);
   - anything else is tried as CSV (step 7).
3. **Zip directory:**
   - Find the End of Central Directory record, signature `0x06054b50`, scanning back from the end over at most
     65,557 bytes.
   - Read the entry count and the central directory offset. Walk the central directory (`0x02014b50`), taking from
     each entry the name (UTF-8), compression method, compressed size, flags and local header offset.
   - Sizes come from the central directory, never from the local header. Bit 3 (data descriptor) leaves the local
     sizes at zero.
   - An entry count of `0xFFFF` or an offset of `0xFFFFFFFF` means ZIP64: refused. Flag bit 0 means encrypted:
     refused.
   - The data start is `localOffset + 30 + nameLen + extraLen`, using the **local** header's own name and extra
     lengths, which can differ from the central ones.
4. **Inflate one entry:**
   - method 0: `bytes.subarray(start, start + size)`;
   - method 8: `new Response(new Blob([slice]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()`;
   - then `new TextDecoder('utf-8').decode(buf)`.
   Only the entries needed are inflated, never the whole archive.
5. **The first sheet:**
   - `xl/workbook.xml`: the first `<sheet>`'s `r:id`;
   - `xl/_rels/workbook.xml.rels`: its `Target`, which is normally `worksheets/sheet1.xml` and is resolved against
     `xl/`;
   - `xl/sharedStrings.xml` (optional): each `<si>`, joining the text of every `<t>` inside it, so rich text works;
   - then the sheet XML.
   Parse each with `new DOMParser().parseFromString(text, 'application/xml')`. A `<parsererror>` is refused.

   Cells come from `<row>` / `<c r="C5" t="…">`. The column index comes from the letters of `r`, so gaps are kept.

   | `t` | Value |
   |---|---|
   | `s` | the shared string at `<v>` |
   | `inlineStr` | text of `<is>` |
   | `str` or `b` | `<v>` as text |
   | none (number) | `String(Number(v))`, then a value with more than 10 decimal places is rounded to 10 significant digits ("1.1000000000000001" becomes "1.1") |
6. **Excel 2003 XML:** DOMParser, the first `Worksheet/Table`, `Row/Cell/Data`. `ss:Index` on a cell skips columns.
   Same row model.
7. **CSV fallback:**
   - The text is decoded as UTF-8, with a leading BOM stripped.
   - An RFC 4180 parser handles quoted fields, doubled quotes and newlines inside quotes. It is about 40 lines.
   - The separator is a comma, or a semicolon when the header line has more semicolons than commas (some Excel locales
     save that way).
   - This is the path for any machine where `canInflate()` is false: Excel's "Save as CSV" gives the same rows.
8. **Kind and mapping:** port v1 exactly. Header row search: the first 10 rows, `/vendor name|parts name|bus\s?no/`
   (`app.js:6925-6935`). Then `mapPartRows`, `mapVendorRows` and the roster column finder (`app.js:6900-6960`):
   - Parts keep the "ID {oem} {desc}" split. New parts get `qty 0`, `unitCost 0`, `reorderLevel 0`.
   - Rows without an `id` column value get **no** random id. They are matched by name + part number (parts) or name
     (vendors). A truly new one gets a deterministic id `part-n-{hash(normName|partNo)}`, so a second run of the same
     file matches itself (UX: "two imports of one file produce the same ids").
   - Roster: a new bus gets `id 'bus-' + normReg`, as v1. The company column is the first header matching
     `/company|operator/`, and the route column is `/route/`. **The roster's driver and conductor columns are read and
     ignored** (UX §5).
9. **Matching** runs at Found, against `DB._rawAll` for `parts`, `vendors` and `buses`, deleted rows included. An id
   that exists as a deleted row counts as "Already here" and is not written. This stops a re-import resurrecting a
   deleted part through its deterministic id.

**Main-thread cost:** DOMParser on a 2,407-row sheet is one synchronous call. It is shown under "Reading the file" and
cannot yield. Stage 3 measures it on `#perf-bed` with the fixture. If it is over 1,000 ms, the sheet parse moves to a
plain `Worker` built from a Blob of the same functions. That adds no library, but DOMParser is not available in a
worker, so the worker version uses a regex row scanner. That fallback is the builder's to choose only if the number
says so.

### 6.4 The usage counter (S10, in `next/app.js`)

There is no UI. It is listed here because `adoption` reads only what it writes.
- **Hooks:** `App.screen` mount, and `App.sheet` open, which counts the sheet name.
- A slot tap counts `acts['slot:' + sheet]`. A sheet save counts `acts[sheetName + ':save']` when the primary button
  is tapped and succeeds. The two named acts in §5.4 and §6.2 are counted too.
- **Keys are code names only:** screen ids, sheet names and fixed suffixes. **Never** a value, a label, an argument,
  an id from `args`, or anything typed.
- **Key prefix `n:`** on every screen and sheet key (`screens['n:today']`, `screens['n:busMap']`). This tells Saathi
  Next use apart from v1 rows in the same store and the same shape (D8). Acts carry the same prefix.
- **Writes:** every 20 s while there is anything new, and on `visibilitychange` to hidden. Row id `userId|YYYY-MM-DD`.
  Re-read before the put, then add to the counts in it (the server merges with max).
- **The S10 check:** type the marker `ZQX-7731` into a field in three sheets, save one, and assert that the `usage`
  row's JSON does not contain the marker. Then make the counter count `ev.target.value` and confirm the check goes red.

### 6.5 `adoption` (large; `adoption.js`, words `ad`)

Controls: `{ viewAdoption: { id: 'adoption-open', where: 'sheet:adoption' } }`, plus the same for `adoptionPerson` and
`adoptionPlaces`.

Title "Who opened what". Sub: "{n} people have a login".
1. `Kit.tiles`: three `Kit.tile` with label and value:
   - "Used today": n;
   - "This week": n;
   - "This month": n.
   A person counts when they have a usage row with at least one `n:` key in that window. The tiles never write "out
   of"; the total is in the sub, and the Hindi word order would differ.
2. `Kit.segmented({ id: 'adWin', items: [7 days, 30 days], on: '7' })`. It changes groups 3 and 4 in place.
3. Group, head "Never signed in · {n}". Only when n > 0. Rows: avatar, title the name, sub the role. Not tappable.
   Cap 200.
4. Group, head "People · {n}": everyone with any `n:` usage in the window.
   - Order: opened Money in the window first (most first), then last opened (newest first).
   - Row: avatar; title the name; sub "{role} · {d} days · last {ago}" (`sh-wrap`; singular "1 day"); right "Money
     {n}" in `k-tone-amber` when above 0, else nothing; chevron, opening `adoptionPerson {userId, win}`.
   - "Opened Money" counts the keys `n:money`, plus `n:fleet` sessions where the Money segment was opened. That second
     key is `acts['n:seg:money']`, counted by the counter on that segment's open.
5. Group with one row "Places nobody opened", right the count, chevron, opening `adoptionPlaces {win}`.
6. `k-foot`: "Counting started {date}. One person on two phones on one day counts once." The date is the earliest `n:`
   row.

**States:**
- No `n:` rows at all: `Kit.empty({ icon: 'people', title: 'No one has used Saathi Next yet', sub: 'Counting started
  {date}.' })`, with today's date on the very first day. Never-signed-in is still drawn under it.
- Loading: `Kit.skeleton(4)`.
- No cap: lock.
- Offline: works from cache; the foot gains " · this phone's copy".

**Cost:** aggregate once per `usage` cache signature (about 9,000 rows) and memoise. The window switch re-filters the
memo and does not rescan.

Desk: in the pane; rows open in the same pane with "Back to Who opened what".

**`adoptionPerson`** (large): title the name; sub "{role} · last {win} days".
- Group, head "Opened most": the person's top 20 places by count. Row: title the place label (below); right "{n}
  times" (singular "Once").
- Empty: muted row "Nothing opened in {win} days".

**`adoptionPlaces`** (large): title "Places nobody opened"; sub "Last {win} days".
- One group: every registry name (`App.registry()` screens + sheets) with zero `n:` opens across everyone in the
  window. Exclude `picker` and `pinOnce`, which are not places.
- Row: title the place label. Not tappable.
- Empty: `Kit.empty({ icon: 'check-circle', title: 'Every place was opened' })`.

**Place labels:** a screen uses its `def.word`. A sheet uses the word `adPl_{name}`. `adoption.js` registers these for
every sheet known when S10 lands, in both languages, using the sheet's own title words. A name with no label shows its
code name. **The S10 test fails when any registry name lacks a label**, so a later slice that adds a sheet adds its
label in the same change.

### 6.6 Copy (S10)

| Id | English | Hindi (draft) |
|---|---|---|
| gsTitle / gsBiz / gsName / gsLoc / gsLocRow / gsSet / gsNotSet | Garage setup / Business name / Garage name / Garage location / Location / Set / Not set | गैराज सेटअप / कारोबार का नाम / गैराज का नाम / गैराज की जगह / जगह / तय है / तय नहीं |
| gsRadius / gsHere / gsAttend / gsLate / gsLabour / gsRate | Geofence radius / Use my location here / Attendance / Late after / Labour / Labour rate | हाज़िरी का दायरा / यहीं की जगह लें / हाज़िरी / इसके बाद देर / मज़दूरी / मज़दूरी दर |
| gsPenalty / gsPerLate / gsFree / gsCap | Late penalty / ₹ per late / Free lates a month / Monthly cap | देरी का जुर्माना / हर देरी पर ₹ / महीने में माफ़ देरी / महीने की सीमा |
| gsSave / gsNeedRadius / gsNeedLate / gsNeedRate / gsSaved | Save the setup / Type a radius above 0 / Type the late time as HH:MM, like 09:30 / Type a labour rate above 0 / Setup saved | सेटअप सहेजें / 0 से ज़्यादा दायरा लिखें / देर का समय HH:MM में लिखें, जैसे 09:30 / 0 से ज़्यादा मज़दूरी दर लिखें / सेटअप सहेजा गया |
| gsAccuracy / gsRefused / gsNotOnCopy | Only accurate to {0} m. Step into the open yard and try again. / The server did not accept this. Ask the owner. / Not on this phone's copy | सिर्फ़ {0} m तक सही। खुले आँगन में जाकर फिर कोशिश करें। / सर्वर ने इसे नहीं माना। मालिक से पूछें। / इस फ़ोन की कॉपी में नहीं |
| ixTitle / ixCanRead / ixParts / ixVendors / ixRoster | Import from Excel / It can read / Parts master / Vendor master / Bus roster | Excel से लाएँ / यह पढ़ सकता है / पुर्ज़ों की सूची / मिस्त्री/विक्रेता सूची / बसों की सूची |
| ixChoose / ixReading / ixWhat / ixFile / ixRows / ixNew / ixHere / ixSkipped / ixRowNos | Choose a file / Reading the file / What it is / File / Rows read / New / Already here / Skipped / Rows {0} | फ़ाइल चुनें / फ़ाइल पढ़ रहे हैं / यह क्या है / फ़ाइल / पढ़ी गई पंक्तियाँ / नए / पहले से हैं / छोड़े गए / पंक्ति {0} |
| ixNewBuses / ixFillCo / ixFillRoute / ixFirst / ixPartNo | New buses / Company to fill in / Route to fill in / First {0} new / Part no. {0} | नई बसें / कंपनी भरनी है / रूट भरना है / पहले {0} नए / पुर्ज़ा नं. {0} |
| ixAnother / ixAdd / ixNothing / ixNeedNet | Choose another file / Add {0} / Nothing new to add / Needs a connection to add | दूसरी फ़ाइल चुनें / {0} जोड़ें / जोड़ने को कुछ नया नहीं / जोड़ने के लिए इंटरनेट चाहिए |
| ixAdding / ixProgress / ixAdded / ixRefusedN / ixStopped / ixDone | Adding / {0} of {1} / Added / Refused / Stopped after {0} of {1}. / Done | जोड़ रहे हैं / {1} में से {0} / जोड़े गए / नहीं माने गए / {1} में से {0} के बाद रोका। / हो गया |
| ixCloseQ / ixCloseMsg / ixClose / ixKeep | Close without adding? / The file is read but nothing is added. / Close / Keep it open | बिना जोड़े बंद करें? / फ़ाइल पढ़ी गई पर कुछ जोड़ा नहीं गया। / बंद करें / खुला रखें |
| ixStopQ / ixStopMsg / ixStop / ixKeepAdding | Stop adding? / {0} are added. The rest are not. Choosing the file again adds only the rest. / Stop / Keep adding | जोड़ना रोकें? / {0} जुड़ गए। बाकी नहीं। फ़ाइल फिर चुनने पर सिर्फ़ बाकी जुड़ेंगे। / रोकें / जोड़ते रहें |
| ixOldXls / ixNoInflate / ixBad / ixUnknown | This is an old .xls file. Save it as .xlsx in Excel and choose it again. / This browser cannot open .xlsx. In Excel, save it as CSV and choose that. / Could not read this file. Save it again in Excel and choose it again. / This does not look like a parts master, vendor master or bus roster. | यह पुरानी .xls फ़ाइल है। Excel में .xlsx में सहेजकर फिर चुनें। / यह ब्राउज़र .xlsx नहीं खोल सकता। Excel में CSV में सहेजकर वह चुनें। / यह फ़ाइल नहीं पढ़ी जा सकी। Excel में फिर सहेजकर चुनें। / यह पुर्ज़ों, विक्रेताओं या बसों की सूची नहीं लगती। |
| ixBig / ixTooMany / ixEmpty | This file is too big. The most is 15 MB. / This file has {0} rows. The most at once is 5,000. Split it and choose each part. / This file has no rows under the headings. | फ़ाइल बहुत बड़ी है। ज़्यादा से ज़्यादा 15 MB। / इस फ़ाइल में {0} पंक्तियाँ हैं। एक बार में ज़्यादा से ज़्यादा 5,000। बाँटकर हर हिस्सा चुनें। / शीर्षकों के नीचे कोई पंक्ति नहीं है। |
| adTitle / adLogins / adToday / adWeek / adMonth / ad7 / ad30 | Who opened what / {0} people have a login / Used today / This week / This month / 7 days / 30 days | किसने क्या खोला / {0} लोगों का लॉगिन है / आज इस्तेमाल / इस हफ़्ते / इस महीने / 7 दिन / 30 दिन |
| adNever / adPeople / adSub / adSub1 / adMoney | Never signed in · {0} / People · {0} / {0} · {1} days · last {2} / {0} · 1 day · last {1} / Money {0} | कभी लॉगिन नहीं · {0} / लोग · {0} / {0} · {1} दिन · आख़िरी {2} / {0} · 1 दिन · आख़िरी {1} / पैसा {0} |
| adPlaces / adFoot / adCopy / adNone / adStarted | Places nobody opened / Counting started {0}. One person on two phones on one day counts once. / this phone's copy / No one has used Saathi Next yet / Counting started {0}. | जो किसी ने नहीं खोले / गिनती {0} से शुरू। एक दिन में दो फ़ोन पर एक व्यक्ति एक ही गिना जाता है। / इस फ़ोन की कॉपी / अभी किसी ने Saathi Next इस्तेमाल नहीं किया / गिनती {0} से शुरू। |
| adMost / adTimes / adOnce / adNothing / adLastN / adAllOpened | Opened most / {0} times / Once / Nothing opened in {0} days / Last {0} days / Every place was opened | सबसे ज़्यादा खोला / {0} बार / एक बार / {0} दिन में कुछ नहीं खोला / पिछले {0} दिन / हर जगह खोली गई |

---

## 7. Hindi at 360px (gaps-ui §3.6 applies; the cases named here)

- Every `k-row-sub` joined with " · " gets `sh-wrap`. That covers the `route`, `busMap`, `byCompany`, `companyBill`
  and `adoption` rows.
- `bm-go` holds "Maps" / "मैप" (3 clusters) and "Link GPS" / "GPS जोड़ें" (about 70px). It is `nowrap` and sits in the
  row's right slot. The title and sub share the remaining ~200px and wrap.
- `bmView` ("सूची" | "तस्वीर") and `adWin` ("7 दिन" | "30 दिन") are segments. Both fit in 158px halves.
- Group heads that carry a count ("इंजन चालू, खड़ी · 12") wrap. `k-section-t` has no `nowrap`. The S8 test asserts it at
  360px.
- The bill text is English (§5.5), so it is not subject to Hindi width.
- **Per-slice browser test:** at 360x740 with `lang="hi"`, open each new sheet with a fixture that has the longest
  real values (the longest company name in the seed, a 60-character stop name), and assert gaps-ui §3.6's
  `scrollWidth <= clientWidth + 1` on `.k-btn span`, `.k-seg-b`, `.k-chip`, `.k-field-l`, `.k-row-sub`, `.bm-go` and
  `.bm-leg span`.

---

## 8. What a builder must not change, and what they may

**Must not change:**
- The Kit component named for each place, the slot names, orders and caps in §1.1, and the copy in either language
  without the owner's review.
- `busMap`:
  - no `/gps`, `Sync.latest` or `Sync.gps`;
  - the `setTimeout` chain and its three stop conditions;
  - the no-draw-after-close guard;
  - an empty read is drawn as "No positions came back";
  - never the word "live";
  - an age on every position;
  - the fixed log scale and its rings;
  - at-the-garage buses counted, not dotted;
  - the Maps URL format.
- Import:
  - preview before any write;
  - 100-row batches through `DB.bulkPut` with a yield between, and one `Cache.load` at the end;
  - matching against `_rawAll` including deleted rows;
  - existing parts never touched;
  - roster fills only blanks;
  - crew columns ignored;
  - the 15 MB and 5,000-row limits.
- The bill text: English, ASCII hyphens, no bullets, and no Copy on a withheld or no-company bill.
- The usage counter's code-names-only rule, the `n:` prefix, and the marker test.
- No new animation (§1).

**May:**
- Internal function names, file layout inside the slice's own files, and the zip reader's internal structure.
- The batch size, downward only, on a measured number in the commit.
- The Worker fallback for the sheet parse, only on a measured number (§6.3).
- `:lang(hi)` line-height tweaks inside the slice's own css, if the 360px test needs them.

---

## 9. Decisions this stage made that change or add to the UX doc

| # | Decision | UX reference |
|---|---|---|
| D1 | The Buses toolbar slot `busesTool` cannot carry the map row. `slotTool` draws only the first entry as the `+`, and that is Add a bus. S8 adds a new slot `busesTop` (one row, "Where the buses are") with a two-line shared edit to `fleet.js`. The UX said S8 had no shared edits. | M1 Ways in; §9 S8 |
| D2 | Link GPS from a plate with no bus first asks which bus (picker), then opens `busGps` prefilled with the plate. That needs a one-line `args.regNo` prefill in `busadmin.js`, a second S8 shared edit. | M1.5 |
| D3 | Map states: moving means speed of 5 km/h or more; a fix older than 30 min is never "moving" or "standing" and ranks as parked, with its age in amber (over 30 min) or red (over 24 h). Offline `gpsevents` positions read "Last event". These thresholds are this stage's and not measured. | M1.2 |
| D4 | `Sync.fleet()` hides errors as `[]` and v2 is frozen, so an online empty read is drawn as "No positions came back. Try again." and never as an empty fleet. | M1 On open; live-map §3.4 |
| D5 | The picture is a fixed log-distance polar plot (1/10/50/200/600 km rings, north up). Buses within the geofence are a count under the garage mark, not dots. On the phone it is behind a List / Picture segment, with List the default; on the desk it sits beside the list. | M1 picture default |
| D6 | The company bill text is always English, ASCII, `₹` amounts. Copy bill is withheld for the no-company group and for any company with an untotalled bus. A typed company that matches an existing one except for case is saved in the existing spelling. | C1 |
| D7 | Garage location capture refuses a fix less accurate than 100 m (the geofence would be wrong by more than its own radius). | G1 |
| D8 | Saathi Next's usage keys carry an `n:` prefix, so `adoption` can count Next use apart from v1 rows in the same store and shape. Money opened through Fleet's segment counts as an act `n:seg:money`. | A1, §0.3 |
| D9 | `adoptionPlaces` labels come from a word per sheet (`adPl_{name}`), and S10's test fails when a registry name has no label. Every later slice that adds a sheet adds its label. | A1 |
| D10 | Import also accepts CSV, both as the fallback where `deflate-raw` is missing and for any Excel locale. Deterministic ids for id-less rows (`part-n-{hash}`) make a re-run match itself. Limits: 15 MB and 5,000 rows per file. | I1 |
| D11 | "Needs a connection" for Import and Garage setup is shown **inside** the sheet, not on the profile row: the UX says the rows say so, but `profile.js` is not edited (UX §9 S10). | §6 Offline |
| D12 | Route stop order changes write immediately from `routeStop` ("Move up" / "Move down"), outside the Save button. Average minutes late is shown in the stop sheet, not on the 360px row. | R1 |
| D13 | Time fields (go-time, late after) are numeric text fields normalised to HH:MM, not `type="time"`, which draws AM/PM on Windows 7 locales. | R1, G1 |

## Owner's answers (7 Dec)

**A. The company bill basis is now repairs + fuel + AdBlue.** `byCompany` and `companyBill` total parts + labour +
outside work, plus the fuel fills and the AdBlue (DEF) fills of the company's buses in the period (stores `fuel` and
`def`, the same window and rules as `Cost.forBus`). Each bus's bill shows Fuel and AdBlue as their own rows with litres
and rupees, and the copied text carries `Repairs`, `Fuel: 100 L, ₹x` and `AdBlue: 11.5 L, ₹y` lines and a closing
breakdown. "Not totalled" is unchanged: one fill with no rupee figure, no litres or no date makes that bus, and so
its company, withheld, never a smaller number. Trip cash is still not in it. Words changed: "of all bills",
"had no costs", the foot line, and the text opens "Bill for {company}".

**B. Where the buses are gets a street map.** In `busMap`, the picture segment (now labelled Map) shows a Leaflet
1.9.4 map (BSD-2, vendored in `next/vendor/leaflet/`) with OpenStreetMap's public tiles, maxZoom 19, attribution
"© OpenStreetMap contributors" linked to openstreetmap.org/copyright. Leaflet is injected once, only when the sheet
is open and the Map side is showing; it is not in `index.html` or the service worker's SHELL, and tiles are never kept
or fetched ahead. One marker per bus with a fix (colour from the D3 state, label the bus number), the garage marker,
bounds fitted on the first draw only; a refresh moves markers; closing the sheet calls `map.remove()`. A marker tap
opens the row's own words with its Maps link (the rows have no other tap). The ring picture stays as the fallback
whenever Leaflet or the tiles fail, or the phone is offline. Phone: List / Map. Desk: map beside the list.
