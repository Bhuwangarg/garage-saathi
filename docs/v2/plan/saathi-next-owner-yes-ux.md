# Saathi Next: what the owner said yes to (UX)

Slug: `saathi-next-owner-yes`. Stage 1. Builds on `saathi-next-gaps-ux.md` and keeps every principle of
`saathi-next-ux.md`: one home per role, no More tab, detail opens as a sheet, no explanatory prose on screens, and
sentence case.
Trigger: the owner's answers to `saathi-next-gaps-ux.md` §8, "1. Yes 2.yes4.yes". Read against §8, that means:
- **(1) Routes:** bring back stop lists and go-times.
- **(2) Live map:** bring it back.
- **(3) By company:** a "By company" figure on Money. The item-4 yes in his message lines up with this question.
- **(7) Profile rows:** build Import from Excel, Who opened what and Garage setup.

Still open and **not changed here**: driver `addFuel` (Q5), mechanic `requestPart` (Q6), salary visibility (Q9),
bulk archive (Q4).
`v2/caps.js` is **not** changed by this work (see §0.1).

## 0. What reading the code changed

1. **Un-retiring needs no edit to `v2/caps.js`.**
   - `RETIRED` (`v2/caps.js:470-479`) is bookkeeping only. `can()` never reads it (`caps.js:225-230`).
   - Its only consumer is `test_v2_router.js:312-317`, which asserts that RETIRED equals the set of caps with no
     *v2* screen.
   - v2 still has no routes screen and no map screen, so v2's RETIRED stays true. Deleting entries from it would turn
     that test red, or make v2 grow UI.
   - **Next-only path:** new sheets under `next/sheets/` declare `manageRoutes` and `liveMap`. `v2/caps.js` and v2's UI
     are untouched.
2. **The crew manager's `liveMap` is passing on a technicality.** `busGps` declares `liveMap`
   (`next/sheets/busadmin.js:1011`), and the caps test counts every sheet for every role (`test_next_caps.js:9`).
   He can never open `busGps`. This doc gives him a real place to tap.
3. **Nothing in v2 or Next writes the `usage` store.** Only v1 counts screens and actions
   (`app.js:12961-13000`, `trackScreen`/`trackAct`/`flushUsage`). v2 only reads the store (`v2/screens/me.js:1352-1420`).
   A "Who opened what" built on today's data would show v1 sessions and nobody using Saathi Next. **Slice S10 has to
   start the count before the report can mean anything.**
4. **No Saathi Next or v2 service worker handles a push.** Only v1's `sw.js:67-75` does. `next/sw.js` listens for
   install, activate and fetch only. So the "1 am night-movement push" moment in `live-map-ux.md` §1 cannot open Saathi
   Next today. The map is reached by a tap. A push handler is a separate feature (§8 Q3).
5. **v1's routes and company screens had no way in.** Both were reachable only from dead code
   (`inventory/01` §1.3 item 1, rows 26 and 37). v1's own usage report listed `routes` as "built but never opened"
   (`01:53`). The owner has now said yes. We build the smallest version that does the job, and §7 measures whether
   anyone opens it.
6. **Late-pickup warnings depended on a device being awake.** v1 found arrivals by polling every bus's position every
   60 s from *any signed-in device* (`app.js:12296-12370`, `startRouteMonitor`). Arrivals were recorded only while
   someone had the app open, and the poll went through `GpsProvider.live`. The owner's yes was to "stop lists and
   go-times" (gaps Q1), not to warnings. Warnings are dropped (§5) and asked about (§8 Q4).
7. **Every bus's company is blank in the seed.** It is an empty string on all 89 buses (`v2/screens/buses.js:35-37`).
   Neither v2 nor Next can set the company on an existing bus: v2 has "Add bus" only (`buses.js:1651`), and so does
   Next (`busadmin.js:343`).
   - A "By company" figure over blank companies is a single row that says "No company".
   - So S9 includes a way to set a bus's company. Import can fill it too, but only where it is blank.
   - Whether production data is also blank is UNKNOWN. S9 reads it on the first day (§7).
8. **The basis of the bill.** The inventory records the owner "bills each transport company" **for repairs**
   (`inventory/05` C4, §4 Q2). v1's bill was job cost only: parts, labour and outside work (`app.js:7612-7660`).
   Money's headline is the six-part running cost (`next/screens/money.js:128-166`). The default here is the repair
   figure. §8 Q1 asks him to confirm it.

## 1. The job

- **Supervisor, desk, evening:** a bus has a new pickup on its morning run. He adds the stop, standing at it or typing
  the place, with its go-time. Next week he needs to tell a new driver the stops in order.
- **Owner on his phone at night, supervisor at the desk, crew manager at the duty board:**
  - Where is each bus now, and when was it last heard from?
  - Which buses has the office lost sight of (dead tracker, wrong plate)?
  This is the default reading in the caller's brief and `live-map-ux.md` §1. It is not a new moment.
- **Owner or supervisor, month end:** what to bill each company whose buses this garage repairs, bus by bus, as text
  to paste into WhatsApp (v1's "Share / copy bill", `app.js:7648-7660`).
- **Owner, once, at set-up or when the billing system's books change:** load the Parts Master and the Vendor Master
  exported from the Excel billing system, and the bus roster (`inventory/05` §3 rows 305 and 307, item 41).
- **Owner, weekly:** who has actually started using the new app, who has a login and never signed in, and who opened
  the money (`v2/caps.js:215-217`, DECISIONS §5).
- **Owner or supervisor, once:** stand in the garage and capture its location for the attendance geofence; set the
  late cutoff, labour rate and late penalty (`inventory/05` item 41, `app.js:7022-7075`).

## 2. What they do today

| Feature | v1 / v2 place | Taps then | In Saathi Next now |
|---|---|---|---|
| Stops and go-times | v1 `routes` + `routes/<id>` + `sheetAddStop` (`app.js:12387-12500`) | unreachable (no opener) | absent |
| Fleet map | v1 `livemap`, 20 s poll, Leaflet + OSM tiles (`app.js:3561-3605`) | 1 from a home card | absent; "Last seen" row on bus sheet only |
| Follow one bus | v1 `track`, 1 s poll, speedometer (`app.js:3635-3670`) | 1 from bus, 2 via a pin | absent |
| Company bill | v1 `company` (`app.js:7619`), lifetime, jobs only | unreachable | absent; v2 reads cap, draws nothing (`v2/screens/money.js:901-905`) |
| Import from Excel | v1 `import` (`app.js:6855-7010`): parts, vendors, roster | Me, Import, choose = 3 | hollow row (`profile.js:279`); v2 a stub sheet (`v2/screens/me.js:2168-2176`) |
| Who opened what | v1 `usage` (`app.js:2655-2720`); v2 `usageSheet` (`me.js:1438`) | Me, row = 2 | hollow row (`profile.js:278`) |
| Garage setup | v1 `sheetGarageSetup`; v2 `setupSheet` (`me.js:2290-2370`) | Me, row = 2 | hollow row (`profile.js:280`) |

## 3. The flow, feature by feature

Every new sheet declares its controls with `App.defineSheet(name, fn, { cap: { id, where } })`. Every new row goes
through `App.slot` and names a capability. A row that names no capability is drawn for nobody
(`next/app.js:111-150`).

### R1 Stops and go-times (`manageRoutes`: owner, supervisor)
- **Where:** a "Route" row on the bus sheet (slot `busTop`). It shows "{n} stops, first at {go-time}", or "No route".
  It opens `route`.
- **`route`** answers "where does this bus stop, and when?"
  - The stops of one bus in order, each with its name and go-time.
  - "Add a stop" at the foot. A stop opens `routeStop`.
  - Order is the order they were added. Moving a stop up or down is a control in `routeStop`.
    UNKNOWN: does the order ever change once a route is set?
- **`routeStop`** holds:
  - name (required);
  - where: "Use my location", or paste a map link or "lat, lng" (the fill form already parses these, gaps F4);
  - radius in metres (default 150, minimum 10);
  - go-time as HH:MM (optional);
  - "Remove this stop".
- **Writes:** `routes` `{id 'rt-…', busId, name, stops:[{id 'st-…', name, lat, lng, radiusM, schedTime}]}`. This is
  v1's shape (`app.js:12475-12490`).
  - The route row is re-read from IndexedDB just before each put.
  - Removing the last stop soft-deletes the route, as v1 did.
  - The server lets owner and supervisor write (`sync_server.py:1362`). Its merge keeps stops by `id`
    (`sync_server.py:3934`), so two people editing different stops do not erase each other.
- **Punctuality:** shown only where `triplog` rows exist: on-time % and average minutes late per stop, read only.
  Nothing in Next writes `triplog` (§0.6). Where there are no rows, nothing is drawn: no "0%".
- **Taps:** 3 to a new stop (bus, Route, Add a stop), plus the fields.

### M1 Where the buses are (`liveMap`: owner, supervisor, crew manager)
The screen is the one specified in `live-map-ux.md` §3-§4, built as a sheet `busMap`. Its rules carry over unchanged:
- the list is the answer;
- every position carries its age;
- never the word "live" without that age;
- **never** call `GET /gps`, which invents a track for unknown plates (`sync_server.py:6460-6472`).
- **Ways in:**
  - Owner and supervisor: Fleet, Buses toolbar (slot `busesTool`, which already exists).
  - Supervisor and crew manager: a row at the foot of Tonight (slot `tonightFoot`).
  - All three: on the bus sheet, a "Where is it now" row under Last seen (slot `busTop`). It opens `busMap` centred
    on that bus, with its row first.
  - Office, store, mechanic, driver and conductor: none, because they do not hold the cap.
- **On open:**
  1. One read of `/gps/fleet` (`Sync.fleet`, `v2/sync.js:1500`). It returns about 100 rows: reg, lat, lng, speed,
     ignition, lastPing (`sync_server.py:6494-6505`).
  2. The list, ranked:
     - between 23:00 and 05:00, **moving at night** comes first;
     - then moving, newest fix first, with speed;
     - then engine on and standing;
     - then parked;
     - then **no position**, with how long it has been silent;
     - last, **plates with no bus**: positions whose `normReg` matches no bus on the register (`live-map-ux.md` §6).
  3. Each row: registration, the state in one word, the age of the fix, and the distance and direction from the
     garage ("38 km north-east of the garage"). That needs the garage location from G1; without it the distance is
     left out.
  4. "Open in Maps" on a row hands lat/lng to the phone's or PC's own map. It is a link, not an embedded tile service.
  5. A plate with no bus offers Link GPS (`busGps`, which already exists) to owner and supervisor only.
- **Refresh:**
  - It re-reads `/gps/fleet` every 60 s while the sheet is open and the page is visible.
  - It stops when the sheet closes or the page is hidden.
  - "Refresh" re-reads at once.
  - 60 s is a starting default and is **not measured**. Measure it on the office machine before stage 3 reports done.
- **The picture:** no map tiles by default. v2 never used a tile service, and v1's public OpenStreetMap tiles are a
  licence and money question (`live-map-ux.md` §8). Two options:
  - **Default:** the app draws, by itself, where the buses stand around the garage by bearing and distance. That is
    about 100 points; UI decides how they are drawn.
  - **If the owner approves a tile provider (§8 Q2):** a "Show on a map" control lazy-loads Leaflet. It is pinned by
    version and hash as v1 pinned it (`app.js:620-631`) and is never loaded on open.
- **Offline:**
  - Owner and supervisor see the newest `gpsevents` position this device holds per bus, with its age. The newest
    event per reg is worked out once per cache change, not per draw (40,000 rows).
  - The crew manager is sent no `gpsevents` (`sync_server.py:4656`). Offline, his sheet says "Needs a connection" and
    draws nothing.
- **Writes:** none. Link GPS is the existing `busGps`.
- **Taps:** 1 from Buses or Tonight; 2 from the bus ("where is this one").

### C1 By company (`viewCompanyBilling`: owner, supervisor)
- **Where:** a "By company" row in Money's lower group (a new slot, `moneyMore`). The owner sees it on the Money tab,
  the supervisor in Fleet's Money segment. It opens `byCompany` for Money's selected period (`NextMoney._state.period`).
- **`byCompany`** answers "what did each company's buses cost in repairs this period?"
  - One row per `bus.company`: the repair total (parts + labour + outside work, from `NextMoney.totals(...).perBus`
    `cost` parts), the number of buses, and the share of the fleet's repair total.
  - Last row: "No company recorded ({n} buses)".
  - Foot: the period and "updated {ago}".
  - A bus whose total could not be read (`complete:false`) is counted under "{n} buses could not be totalled". Its
    company total is withheld, never shown as a smaller number: Money's own rule (`money.js:17-19`).
  - Company names are grouped trimmed and case-folded, and shown as first written.
- **`companyBill`** opens from a row:
  - the company's buses with their totals;
  - each bus's job cards in the period: date, problem, parts, labour, outside, total;
  - "Copy bill" builds plain text (business name from `meta/garage`, company, period, per-bus lines, total) and uses
    the share sheet where there is one, otherwise the clipboard. This is v1's `companyBillText` (`app.js:7638-7647`),
    now per period instead of lifetime.
- **Setting a company:** a "Company" row on the bus sheet (slot `busTop`, cap `addBus`) opens `busCompany`.
  - One field, suggesting existing company names.
  - Writes `buses.company` after re-reading the bus row.
  - The server merges `company` field by field (`sync_server.py:3959`).
- **Taps:** 2 from Money to the figure; 3 to a copied bill.

### I1 Import from Excel (profile row; `viewAdoption` and `addPurchase`: owner)
- **Gate:** kept exactly as `profile.js:279` and v2's owner block decided (`v2/screens/me.js:1279-1302`). The sheet
  checks both caps again on open. v1 also let the supervisor and the store import (`inventory/01` row 21). See §8 Q5.
- **Step 1, choose:** one control, "Choose a file", accepting `.xlsx` and Excel 2003 XML `.xls`.
  - Binary `.xls` gets "Save it as .xlsx in Excel and choose it again".
  - Needs a connection: matching against stale records makes duplicates.
- **Step 2, what was found.** One screen, no writes yet:
  - the kind (Parts master / Vendor master / Bus roster), found from the headers as v1 did (`app.js:6925-6935`);
  - rows read, how many are new, how many are already here;
  - for a roster: buses new to the register, and existing buses where a blank company or route would be filled.
  This step is new. It costs one tap, and that tap is what stands between the owner and 2,407 unwanted records.
- **Step 3, "Add {n}":** writes in batches so the page never freezes, with "{done} of {n}" counting up. Then a result
  line: added, already present, refused.
- **Matching rules, from v1:**
  - parts by id `part-{extId}`, else name + part number;
  - vendors by id `vend-{extId}`, else name;
  - buses by `normReg` against every row including deleted ones (`DB._rawAll`, as gaps F1).
  - Existing parts are **never** touched: their quantity, cost and shelf are the store's.
  - Roster rows fill a bus's `company` and `routeLabel` **only where blank**.
- **Reading `.xlsx`:** it is a zip. v1 lazy-loaded `fflate` from a CDN, pinned by hash (`app.js:6856-6861`).
  Chrome 109 is believed to inflate zip entries natively (`DecompressionStream('deflate-raw')`, Chrome 103+), which
  would need no library. Stage 3 must confirm this on Chrome 109 before relying on it. If a library is used, it is
  pinned by hash as v1 did.

### A1 Who opened what (`viewAdoption`: owner)
- **First, the count:** Saathi Next starts writing `usage` in v1's row shape (`app.js:12969-12976`):
  - `{id userId|date, userId, name, role, date, screens{}, acts{}, slow{}, taps, firstAt, lastAt}`;
  - `screens` counts each screen and sheet name opened; `acts` counts slot rows and sheet saves;
  - written every 20 s and when the page is hidden.
  - **Never** a part name, an amount, a PIN or anything typed (v1's promise, `app.js:2678`).
  - The server merges these rows with max, not sum (`sync_server.py:4053-4080`). The same person on two devices on
    one day is under-counted. That is accepted and stated in the sheet's foot.
- **`adoption`** answers "who is using it?":
  - the headline: used today / this week / this month, out of everyone with a login;
  - "Never signed in": names and roles from `users` with no usage row and no `lastLoginAt`;
  - people sorted as v2 decided: opened Money first, then by last opened (`me.js:1395-1405`). Each row: role, days
    active, last opened, opened Money ({n}).
  - Period switch: 7 / 30 days (v2's windows, `me.js:112`).
  - A person opens `adoptionPerson`: the places they opened most, from `screens`.
- **`adoptionPlaces`** answers "which places does nobody open?":
  - a row at the foot of `adoption`;
  - the places are Saathi Next's own registry (`App.registry()`), not a hand-kept list. v1's copy missed 16 routes
    (`inventory/01:314`).
- **Taps:** 2 (avatar, row).

### G1 Garage setup (`garageSetup`: owner, supervisor)
- **`garageSetup`** holds v2's fields (`v2/screens/me.js:2274-2290`):
  - business name;
  - garage name;
  - garage location ("Use my location here", showing whether it is set);
  - geofence radius (m);
  - late after (HH:MM);
  - labour rate (₹/hr);
  - late penalty: ₹ per late, free lates a month, monthly cap.
- **Refusals, v2's `setupNeed`:** a radius above 0, a valid HH:MM, a labour rate above 0. Save stays disabled with the
  reason beside it.
- **Writes:** `meta` key `garage`.
  - The row is re-read, and only the drawn fields are changed (`setupRecord`, `me.js:2330-2345`).
  - The server allows owner and supervisor, and the `garage` key only (`sync_server.py:1361`, `2031-2037`).
  - A `_redacted` copy is never written back. The sheet shows the fields read only, with "Not on this phone's copy".
- **Needs a connection:** as in v2. Offline, the row opens a one-line sheet.

## 4. Screens and sheets

| Name | Job | Role | Must have | Must NOT have |
|---|---|---|---|---|
| `route` | this bus's stops and go-times | owner, sup | stops in order, add | a fleet-wide routes list; at-risk warnings |
| `routeStop` | one stop | owner, sup | name, where, radius, go-time, remove | an arrival log editor |
| `busMap` | where each bus is now, which are unseen | owner, sup, crew mgr | ranked list, age per row, Open in Maps, no-position and no-bus groups | "live" without an age; `/gps`; a speedometer; writes; a poll after closing |
| `byCompany` | repair cost per company this period | owner, sup | company, total, buses, share, no-company row | fuel and trip cash (pending Q1); lifetime totals |
| `companyBill` | the bill to send one company | owner, sup | per-bus lines, total, Copy bill | other companies' buses |
| `busCompany` | which company owns this bus | owner, sup | one field with suggestions | other bus fields |
| `importExcel` | load the billing system's masters | owner | choose, what was found, add, result | crew records; PINs; overwriting stock |
| `adoption`, `adoptionPerson`, `adoptionPlaces` | who uses it; what nobody opens | owner | A1 contents | anything a person typed; slow-action timings (§5) |
| `garageSetup` | garage location and attendance/labour rules | owner, sup | G1 fields and refusals | Start fresh |

## 5. Dropped

| Not carried forward | Why |
|---|---|
| v1 "Pickups at risk" monitor and toast (`app.js:12322-12360`) | It polled every bus every 60 s from every signed-in device and recorded only while one was awake. Not in the owner's yes. Q4. |
| Auto-learned go-times (median of 21 days of `triplog`) | Nothing writes `triplog` now. A learned time from no data is a blank pretending to be a schedule. |
| A fleet "Routes and timings" list | A route belongs to one bus. The bus is where people already look. |
| v1 `track` screen, 1 s poll, speedometer, full-screen takeover | `live-map-ux.md` §5, unchanged. |
| v1's 60-request fallback through `Sync.latest` | `live-map-ux.md` §5. `/gps/fleet` carries lat/lng. |
| Map tiles on open; offline tile cache | v2 never had a tile service. Tiles are a licence and money question (Q2). The list does the job offline. |
| Lifetime company bill | It makes a new bus look cheap and does not match a month's invoice. Per period, as Money already does. |
| Fuel, AdBlue, trip cash and misc on the company bill | v1's bill was repairs only (`app.js:7612`). Pending Q1. |
| Import creating crew records and logins (`app.js:6960-6975`, `createCrewLogins`) | It made "one Sumit became four" (`inventory/05` item 37). The crew bank has duplicate checks (gaps F7). Minting PINs is the owner's, through Logins. |
| Import overwriting an existing bus's route or company | Only blanks are filled. A roster is older than the register. |
| Usage "Slow actions" table | Next does not time actions. A blank table would claim speed nobody measured. |
| Garage setup "Start fresh" (`app.js:7077-7092`) | It wipes every store on the device and sets a known PIN in local storage. It must never be one tap from a profile. |
| v1's emoji in empty states and buttons | Windows 7 draws them as boxes (CLAUDE.md floor). |

## 6. Edge cases

- **Offline:**
  - `busMap`: the owner and supervisor see device-held positions with their age; the crew manager sees "Needs a
    connection". No timer runs offline. One tap asks again.
  - `importExcel` and `garageSetup` need a connection, and their rows say so.
  - Route, company and usage writes are local first and say "Not sent yet" when that applies.
- **Half-finished entry:**
  - A chosen file and its "what was found" stay with the open sheet. Closing asks first.
  - An import cut off mid-way leaves the batches already written. Running it again adds only the rest, because ids
    are deterministic or matched.
  - A stop with a captured location keeps it if the sheet is closed and reopened before saving. Closing asks first.
- **Two people at once:**
  - Routes merge stops by id.
  - `buses.company` merges by field.
  - Two imports of one file produce the same ids.
  - `meta/garage` is last-write-wins on the whole row, re-read first. Two people saving setup in the same minute is
    accepted.
- **A role that must not see it:**
  - `busMap` is absent for driver, conductor, mechanic, store and office: no colleague tracking.
  - The client gate is not a fence: `/gps/fleet` accepts any session (`sync_server.py:6494-6497`). Q6.
  - `adoption` is owner only, but the server sends `usage` to the supervisor as well (`v2/caps.js:218-220`,
    `sync_server.py:4691`). That is a client gate over data the supervisor's phone already holds. Q6.
- **Big fleets and the slowest machine:**
  - `busMap` draws about 100 rows from one request and updates rows in place on refresh, not the whole list.
  - The `gpsevents` scan (about 40,000 rows) is memoised on the cache signature.
  - Import of 2,407 parts writes in batches and yields between them. The time on the office Core 2 Duo is
    **unmeasured** and must be measured with the fleet fixture before it is claimed.
  - `adoption` aggregates once per `usage` signature, as v2 does (`me.js:1352-1365`). 100 people x 90 days is about
    9,000 rows.
- **Plates:** a bus with no matching tracker is listed as "no position". A tracker plate with no bus is listed by
  plate. Neither is silently dropped (v1 dropped them, `app.js:3588`).

## 7. How we will know it worked

- `test_next_caps.js` ALLOW loses `manageRoutes` and `viewCompanyBilling` (owner and supervisor). Left: `people` x2
  and `bulkArchiveCrew` (Q4 of the gaps doc).
- The three profile rows open real sheets: zero taps ending in "That is not available yet" (browser suite).
- A check goes red if `busMap` ever calls `/gps`. A check goes red if a timer still runs after `busMap` closes. Break
  each one on purpose and confirm.
- Read on day 1 (a fact, not a goal): how many live buses have a non-blank `company`, and `gpsLiveRegs` from `/health`
  against the bus count. A map showing 30 of 100 buses is a tracker-contract finding, reported as one.
- After a week, from the new `usage` rows:
  - who opened `busMap` (by role) and `route`;
  - how many bills were copied from `companyBill`;
  - how many Saathi Next users appear in `adoption`.
  If nobody opens `route` in 30 days, it goes back on the dropped list. That is v1's history repeating.
- Taps (to be measured in the browser suite, not claimed now): fleet position 1, one bus 2, company figure 2, new stop
  3 plus fields.

## 8. Owner must decide

1. **What goes on a company's bill?** Default: repairs only (parts, labour, outside work), as v1 did. Should fuel,
   AdBlue or trip cash be on it too?
2. **A map picture with streets?** It needs a tile provider: public OpenStreetMap tiles (licence limits) or a paid
   one (a key someone holds). Until then: the list, Open in Maps, and the app's own drawing around the garage.
3. **Night-movement push to Saathi Next?** Today only the old app receives it (§0.4). Building it is its own feature.
4. **Late-pickup warnings?** These need the server to watch arrivals as GPS arrives, not a phone left open. Building
   it is its own backend feature.
5. **Import:** owner only (as v2 decided), or also the supervisor and the store, as in v1?
6. **Server fences (your deploy):**
   - Narrow `/gps/fleet` to the three map roles (keeping the agent key with `gps` scope).
   - Narrow `usage` to the owner.
   Both are live behaviour changes.

Unchanged and still open: Q4 bulk archive, Q5 driver fuel, Q6 mechanic `requestPart`, Q9 salary.

## 9. Build slices

Each slice:
- owns its new files;
- registers its own words with its own prefix;
- defines its own sheets and their `controls`;
- deletes its own ALLOW lines;
- adds one failing-then-green check to a new `test_next_s{7..10}.js`.

Every slice adds its script tag to `next/index.html` and its entry to `next/sw.js`, and those lines conflict only by
adjacency. `test_next_caps.js` already loads every `next/sheets/*.js`.

**S7 Routes.** Owns `next/sheets/routes.js` (+ `.css`).
- Sheets: `route`, `routeStop`; the `busTop` "Route" row.
- Data: `routes`, `triplog` (read), `buses`.
- Shared edits: none.
- Closes `manageRoutes` x2 (delete its ALLOW entry).

**S8 Where the buses are.** Owns `next/sheets/busmap.js` (+ `.css`).
- Sheet: `busMap`; slots `busesTool`, `tonightFoot` and `busTop` ("Where is it now").
- Data: `Sync.fleet`; `gpsevents` (owner and supervisor offline); `buses`; `meta/garage`.
- Shared edits: none.
- Checks: no `/gps`; no timer after close.
- Gives the crew manager a real place to tap for `liveMap` (no ALLOW change: it was never listed, §0.2).

**S9 By company.** Owns `next/sheets/company.js` (+ `.css`).
- Sheets: `byCompany`, `companyBill`, `busCompany`; the `busTop` "Company" row; the `moneyMore` row.
- Shared edit, `next/screens/money.js` only:
  - `moreGroup` appends `App.slotRows('moneyMore', ctx)`;
  - `wire` adds the slot opener.
- Closes `viewCompanyBilling` x2 (delete its ALLOW entry).

**S10 The three profile rows.** Owns `next/sheets/setup.js`, `next/sheets/importxl.js` and `next/sheets/adoption.js`
(+ one `.css`).
- Sheets: `garageSetup`, `importExcel`, `adoption`, `adoptionPerson`, `adoptionPlaces`.
- Shared edit, `next/app.js` only: the usage counter (§3 A1), hooked where `App.screen` mounts and `App.sheet` opens.
- No change to `profile.js`: its rows already open these names.
- Data: `meta`, `parts`, `vendors`, `buses`, `usage`, `users`.
- Check: the counter never writes a typed value. A test types a marker string into a sheet and asserts it is absent
  from the `usage` row.

**Desk:** every new sheet opens in the detail pane for free (`Kit.sheet.setHost`). `busMap`, `byCompany` and
`adoption` draw as lists in the pane. A row opens its item in the same pane with "Back to {list}". No new sidebar
item.

## Done when

- `test_next_caps.js` ALLOW no longer holds `manageRoutes` or `viewCompanyBilling`.
- The Adoption, Import and Garage setup profile rows open real sheets for the owner (Garage setup also for the
  supervisor).
- Every `test_next_*` passes, `scripts/check-css-floor.sh` passes, and `scripts/predeploy-gate.sh` is green.
- `v2/` and `v2/caps.js` are unchanged.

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
