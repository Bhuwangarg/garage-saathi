# Saathi Next: the missing features (UX)

Slug: `saathi-next-gaps`. This is stage 1 of the pipeline. It builds on `saathi-next-ux.md` and keeps every principle in it:
one home per role, no More tab, detail opens as a sheet, no explanatory prose on screens, and sentence case.
Trigger: the owner, after using the preview: *"there are some features which are missing in this design, build them."*
The list of gaps is `test_next_caps.js` ALLOW (lines 36-67): 52 role/capability pairs where a role holds the
capability in `v2/caps.js` but `next/` gives it no control. `v2/caps.js` is **not** changed by this work.

## 0. What reading the code changed

Four findings change the scope. Section 8 lists the questions they raise for the owner.

1. **Four of the "gaps" are not features in v2 either.** There is nothing to port for these:
   - `manageRoutes` (owner, supervisor): v2 retired it on purpose (`v2/caps.js:470` `RETIRED`, `DECISIONS.md` §16).
   - `liveMap` for the crew manager: also in `RETIRED` (`v2/caps.js:478`). `live-map-ux.md` is "NOT cleared for stage 2".
   - `viewCompanyBilling`: v2 reads the capability and draws nothing (`v2/screens/money.js:901`, "no per-company split
     in any record"). v1's `company` screen was "lifetime repair bill per owning company" (`inventory/01:263`).
   - `bulkArchiveCrew`: v2 never calls `can()` for it. It was v1's crew-bank button (`inventory/01:269`).
2. **Some places are declared but hollow, and the test cannot see it.** The profile rows "Who opened what", "Import
   from Excel", "Garage setup" and "Staff logins" (`next/screens/profile.js:278-281`) open the sheets `adoption`,
   `importExcel`, `garageSetup` and `staffLogins`. None of these sheets is defined, so each tap shows "That is not
   available yet". The control ids exist, so the caps test passes.
3. **The test counts every sheet as reachable by every role** (`test_next_caps.js:9`). Two consequences:
   - The storekeeper "holds" `addFuel` through `fuelEntry`, but Counter has no button that opens it.
   - The storekeeper and the crew manager "hold" `manageComponents` through the part sheet, but neither can fit a tyre
     anywhere in `next/`. Their inventory jobs say they do this (`inventory/05` §2.3 job 2, §2.4 job 6).
   This doc covers both. The test hole itself is a separate fix, done deliberately in its own commit (section 9).
4. **The mechanic never sees "Need a part" on My work.** `next/screens/mywork.js:148` gates the button on
   `can('requestPart')`, and a mechanic does not hold that capability. v2 allows it by role
   (`v2/screens/jobcard.js:1487`: `isMech || can(role,'requestPart')`), and `next/screens/jobcard.js:562` copies that
   rule. This is a bug fix that makes My work match the job sheet. It is not a permission change. Slice S0 does it.
   Also: the driver's "Add fuel" on Me (`next/screens/me.js:224`) never draws, because no driver holds `addFuel` and
   the server refuses a driver's fuel writes (`sync_server.py:1354`). That is a question for the owner (section 8).

## 1. The job

The people are already in `saathi-next-ux.md`. These are the moments the missing controls fail them:
- **Supervisor, desk or floor:** a new bus arrives and goes on the register with its papers. A service done on Saturday
  goes in with its before and after photos, so "service due" clears. A wrong diesel slip gets corrected. An alternator
  leaves for rewinding on a printed gate pass and is checked back in by serial number (`inventory/05` §2.2 jobs 7-8).
  A driver who scratched a bus gets the incident written down, and the talk with him gets recorded.
- **Owner, phone or MacBook:** the rare admin jobs: a new staff login, a New PIN, PINs for a bus's new crew
  (`inventory/05` §2.1 job 5). Looking at what stands in the workshop and for how long (job 4).
- **Crew manager:** a new joiner with his licence and Aadhaar, a leaver, the weekly coaching note, and which crew
  member a typed redBus name means (`inventory/05` §2.3 jobs 3-5). Tyres at the tyre shop (job 2).
- **Storekeeper:** diesel and tyre entries (§2.4 job 6). Which fitted parts are still under supplier warranty.
- **Mechanic:** looking a part up before asking for it, and his own score (§2.5 jobs 3-4).

## 2. What they do today

| Feature | v2 place (file:line) | Taps in v2 | In Saathi Next now |
|---|---|---|---|
| Add a bus | Buses, "Add bus" sheet (`buses.js:1648`) | 2 + typing | absent |
| Bus papers, link GPS | bus page, papers card / "Link GPS" (`buses.js:2047`, `2536`) | 3 | papers read only |
| Log service | bus page, "Log service" (`buses.js:1700`, `2268`) | 3 + 2 photos | absent |
| Last seen | bus page, card 9 (`buses.js:1500`) | 1 | absent |
| Correct a fill | Fuel & tyres, Fills, "Edit" (`fuel.js:1123`) | 3 | fill sheet read only |
| Pump and place on a fill | fill sheet (`fuel.js:1606`) | 0 extra | not on the form |
| Tyres and batteries: fit, remove, send out, back | Fuel & tyres, Pieces (`fuel.js` fitSheet) | 3-4 | piece list in the part sheet only |
| Crew PINs per bus | People, "Crew PINs" tab (`people.js:1840`, `3275`) | 3 | absent |
| New PIN / rename a login | People, Staff logins (`people.js:1920`) | 3 | absent (profile row is hollow) |
| Staff logins: add, delete | People, Staff logins (`people.js` §2.9) | 3 | hollow profile row |
| Add / edit crew, documents, left, archive | People, person (`people.js:352-502`) | 2-3 | read only |
| Write what was said | person, conversation log (`people.js:2434`) | 2 | notes read only |
| Log an incident | person (`people.js:2479`), review (`reviews.js:1881`) | 2 | absent |
| Names to confirm | Reviews, "Names to confirm" (`reviews.js:574`) | 2 | absent |
| Coaching note approve | person (`people.js:298-316`) | 2 | absent |
| Gate passes | Fuel & tyres, Gate passes tab (`fuel.js:776`); job card send-out (`jobcard.js:2651`) | 2-3 | absent |
| Stock (owner, supervisor, mechanic) | Store tab, read only (`store.js:543`) | 1 | Counter only (store) |
| Warranty | line on a piece (`store.js:661`) | 2 | absent |
| Workshop list (owner, store) | Jobs tab (`caps.js` NAV_SLOTS) | 1 | owner: tile filters buses; store: absent |
| Mechanic leaderboard | Jobs, Workload (`jobs.js:529`, `647`) | 2 | Yard group, open count only |
| Own score (mechanic) | Me row (`me.js:1064`), Today card (`today.js:1059`) | 1 | absent |
| Weekly summary (supervisor) | Today (`today.js:779`) | 0 | absent (owner only) |

## 3. The flow, feature by feature

Every new sheet below declares its own controls: `App.defineSheet(name, fn, { cap: { id, where } })`.
Every row added to an existing screen goes through the slot seam from S0 (section 9) and names its capability.
A slot row that names no capability is drawn for nobody.

### F1 Add a bus (`addBus`: owner, supervisor)
- **Where:** a "+" in the toolbar of Fleet's Buses segment. It opens the sheet `busAdd`.
- **Steps:**
  1. The person types the registration. Save stays disabled, with the reason next to it, until a registration is
     typed. The other fields are optional: company, model, chassis, engine, service interval in km (usually
     10,000 km).
  2. On save, the app checks for a duplicate against every bus row, including deleted ones (`DB._rawAll`, `normReg`).
     A duplicate shows "{reg} is already on the register" and writes nothing.
  3. The app writes `buses` with `{id 'b-…', regNo, company, model, chassis, engine, serviceIntervalKm, docs:[],
     photos:[], createdAt, updatedAt}`, and only those fields. Under last-write-wins, a field v2 does not know is
     erased the next time a v2 device writes the row. The cache is re-read, then the bus sheet opens on the new bus.
- **Papers** (also `addBus`, as in v2): each of the five papers on the bus sheet becomes tappable and opens
  `busPaper`. The sheet holds the paper number, the expiry date (required), a photo of the document, and "Remove this
  paper". Removing a paper keeps the record with `removedAt` (`buses.js:2345-2401`). The bus is re-read from IndexedDB
  just before the write.
- **Link GPS** (also `addBus`): when the bus matches no tracker, the bus sheet shows a "Link GPS" row that opens
  `busGps`. The sheet holds one field, "Registration as the tracker reports it", and writes `bus.regNo`.
- **Desk:** the sheet opens in the detail pane. The same applies to every sheet below.

### F2 Log service (`logService`: owner, supervisor)
- **Where:** the Service tile on the bus sheet gets a "Log service" row. It opens `busService`.
- **Fields kept from v2:** date; odometer reading; what was done; labour hours; parts used (text); outside vendor.
  - The reading is forward-only (`Odo.check`). A reading far above the last one asks once (`Odo.far`). A bus with a
    broken odometer is never asked for one (`Odo.mayAsk`).
  - Photos: one before and one after for a service done here. Once a vendor is typed, a photo of the vendor's bill
    replaces them. Save stays disabled, with the reason in words, until the photos are there (`buses.js:1688`).
- **Writes, in this order** (`buses.js:2223-2343`):
  1. Each photo is marked as taken on this phone and queued for upload (`Sync.markTaken`, `Sync.queuePhoto`).
  2. Then `jobcards` gets a card with `status 'done'` (never `verified`), `problem 'Service — …'`,
     `closedBy` = me, and `_closedHere`.
  3. Then the bus is re-read and stamped with `lastServiceDate` and `lastServiceOdo`. `odometer` moves only if the new
     reading is higher.
- **What follows:** the card appears in the other manager's Inbox under "verifyJob". Nobody signs off their own close.

### F3 Last seen (`liveMap`: owner, supervisor)
- **Where:** a row on the bus sheet: "Last seen 3 hours ago". It is not a separate screen.
- **Data:** the `gpsevents` store, newest event whose `reg` matches `normReg(bus.regNo)` (`buses.js:988`).
  - No match: "This bus is not matched to a tracker", plus Link GPS from F1.
  - Matched but no event: "No position recorded".
- **Must not:** call `GET /gps`, which returns a simulated track for registrations it does not know
  (`live-map-ux.md` §0). It must not say "live" or show coordinates.
- **The full fleet map** waits for the owner (section 8, Q2).

### F4 Correct a fill, and pump and place (`editFuelFill`: owner, supervisor; `addFuel`)
- **Where:** the `fuelFill` sheet gets "Edit" for `editFuelFill` holders. It opens `fuelEdit`.
- **Fields kept from v2:** the bus is fixed. Diesel: litres, rupees, odometer, full or part, pump, place. AdBlue:
  litres and rupees.
- **Writes:** the same record id in `fuel` or `def`, validated by `NextFleet.validateFill`.
- **For everyone else:** the person who logged a fill cannot edit it. "Edit" is absent, not disabled. After saving a
  fill, a non-editor is told "A fill cannot be changed. Add a correcting fill if this was wrong." (`fuel.js:2762`).
- **Fill form (new fills):** gets the two v2 fields it lacks:
  - pump / filling station, suggesting the pumps of earlier fills (a datalist, which works offline);
  - where (optional): paste a map link or "lat, lng", or "Use my location". This writes `point` (`fuel.js:1606`).
- **Storekeeper:** a "Log diesel" row at the bottom of Counter opens `fuelEntry` (hidden gap 3).

### F5 Logins and PINs (`manageCrewLogins`, `manageStaff`: owner, supervisor)
- **Person sheet:** gets a "Signing in" group (`sheet:loginsPerson` declares the controls).
  - It shows "Signs in as {name}", or that the person has no login.
  - **New PIN:** asks first: "Give {name} a new PIN? Their current PIN stops working at once." Then
    `Sync.setPin(userId)` runs and the PIN is shown once, large, in a sheet.
  - The PIN is never put in a row, a toast, `usage`, `localStorage` or a log. Closing the sheet drops it; closing
    before the person has read it asks first.
  - Who may reset whom is the server's rule (`people.js:1920`). The owner may reset any login. The supervisor may
    reset the store, mechanics, drivers and conductors. Nobody resets their own PIN here.
  - **Rename:** `Sync.renameStaff`.
- **Bus sheet, crew group:** a "Make PINs for this bus ({n})" row for crew members without a login.
  - It calls `Sync.registerRoster([{id,name,role}])` (`POST /auth/register-roster`).
  - The minted PINs are shown once, in the same once-only sheet.
  - It is one batch per bus because that is how the manager hands PINs out (`people.js:1840`).
- **Profile row "Staff logins":** now opens a real `staffLogins` sheet.
  - It lists logins that are not crew, grouped by role, each with New PIN and Rename.
  - "Add a login": name, role, and a four-digit PIN typed by the owner (`Sync.addStaff`, `POST /auth/users`).
  - Delete: owner only, never your own login, asked first (`Sync.deleteStaff`).
- **Offline:** every control here needs the network. Offline, it is absent and one line says "Needs a connection".

### F6 Archive the whole roll (`bulkArchiveCrew`: owner)
Nothing is built until the owner answers Q4. If he says yes: the person sheet has no place for this, because it acts
on everyone. It would be the last row on People's "Left" filter, owner only. A confirmation sheet would give the count
of people, the buses that become empty tonight, and the open trips and job cards. Each person is written
`status 'archived'` exactly as single archive does, so their logins stop.

### F7 Crew records (`manageDrivers`: owner, supervisor, crew manager)
- **Add a person:** a "+" on People opens `crewAdd`.
  - Fields: name; driver or conductor; phone; licence number and expiry (a driver needs the number); Aadhaar number;
    assign to bus (a taken seat asks "{seat} on {bus} is {other}'s now…"); photo; emergency contact (name, phone,
    relation); reference (name, phone).
  - Duplicates by phone or name offer: open this person, bring back, or add anyway (`people.js:357-360`).
  - Writes `drivers`, plus `dutylog` when a seat is given.
- **Person sheet** gets these rows:
  - **Edit details** (`crewEdit`): full name, phone, alternate phone, joining date, date of birth, address, blood
    group, emergency contact x3, reference x2. Salary only for `money` holders (v2 `SALARY_GATE`). A duplicate phone
    asks "Save anyway?".
  - **Documents:** each row opens `crewDoc`. Fields: kind (licence, Aadhaar, photograph, PAN, police verification,
    medical), photo, number, expiry. Needs a connection. The same per-record "manageDrivers or self" rule guards the
    read and the write.
  - **Mark as left** (`crewLeft`): reason (left, dismissed, retired, other), last day, note, take back again (yes,
    maybe, no). The person's seat empties for tonight.
  - **Archive / Bring back:** warns about an open trip or job cards still assigned (`people.js:465-475`). The login
    stops until the person is brought back.
  - **This week's coaching note** (`coachNote`): what went well, what to fix, one tip; "Approve and send" or "Skip
    this week" (`Sync.coachDecide`).
- **People screen:** a "Names to confirm ({n})" row, for `manageDrivers` holders. It opens `rvNames`, the typed redBus
  names grouped by bus with Claude's suggestion. The answers are "Yes, {name}", "Someone else" or "Not a person", and
  they write `rbalias` (`reviews.js:1665`, `1734`).
- **Reviews (crew manager):** the reviews group on the person sheet declares `crewReviews`, as the UX said: "reviews
  as a section of a person".

### F8 Write what was said (`crewNote`: owner, supervisor, crew manager, office)
- **Where:** a "Write what was said" row under Notes on the person sheet. It opens `crewNote`.
- **Fields:** kind (talked, warned, praised, other) and the text.
- **Writes:** `crewnotes` with `{id 'cn-…', crewId, at, by, kind, text, scoreAt, starsAt:null, reviewsAt:0, createdAt,
  updatedAt}`, in v1's shape (`people.js:2447`).
- **Rules:**
  - Notes are append-only: no edit and no delete control.
  - The group and the row are absent when the person on screen is the reader's own crew record (`people.js` rule 2).
  - The sheet says once, as a footnote, that a saved note cannot be changed. That is the only prose allowed.
- **Also from a review:** "Write what was said" on a review row in Reviews writes the same record (`reviews.js:1812`).

### F9 Log an incident (`logIncident`: owner, supervisor)
- **Where:** a row on the person sheet, and on a review. It opens `incident`.
- **Fields:** kind (scratch, dent, harsh braking, overspeeding, late trip, cleanliness, accident, other), what it cost
  (whole rupees), note.
- **Writes:** `incidents` with `{id 'inc-…', driverId, type, at, cost, note, by}`. The server allows only the owner and
  the supervisor (`sync_server.py:1366`).
- **Inbox:** the breakdown row (`inbox.js:483`) gets its control id. That is a declaration only.

### F10 Gate passes (`gatePass`: owner, supervisor, store, crew manager)
- **Register** (`passes`): the counts at vendor / out 14+ days (`Outside.OVERDUE_DAYS`) / back. Below them, the list:
  out first and oldest first, then back and newest first. It searches vendor, unit, serial and bus. A tap opens the
  slip.
- **Where each role reaches it:**
  - Supervisor: Yard, the Away segment, a "Gate passes" row at the top.
  - Owner: the same row inside the `workshop` sheet (F12).
  - Storekeeper: a row at the bottom of Counter.
  - Crew manager: a row at the bottom of Tonight.
  - All four: Inbox's outside-unit row opens that pass's slip.
- **Issue** (`passNew`): from the job sheet, "Send a unit out" (needs `outsideJob` and `gatePass`, `jobcard.js:2651`);
  or from a piece, "Send out for repair".
  - Fields: vendor (suggesting known vendors), unit name, unit serial, tracked piece (optional), remark.
  - Frozen from the bus: registration, engine number, chassis number.
  - `id 'gp-…'` and `no` (`Outside.passNo`) are minted when the sheet **opens**, so a second save updates the same
    row. The record starts as `status 'out'`, with `issuedBy` and `issuedAt`.
- **Slip** (`pass`): garage name (`meta`), pass number, date, registration, engine, chassis, unit, serial, vendor,
  remark, the job it is for, issued by / received by, and "Auth. Sig".
  - Print uses the browser's print with a print stylesheet. The slip is paper the unit leaves with.
  - The vendor's money shows only to `outsideJob` holders.
- **Received back** (`passBack`): the serial on the returned unit, the vendor's bill photo, what they charged, and a
  remark. For a piece, also where it goes: back on {reg}, or onto the shelf as a spare.
  - A serial mismatch asks "Record it and flag it" or "Look again" (`Outside.mismatch`).
  - Writes `returnedAt`, `returnedBy`, `returnSerial`, `serialMismatch`, `cost`, `returnRemark`, `billPhoto`, and the
    piece's state in `components`.
  - `out -> returned` is one-way, and the server enforces it (`sync_server.py:1371`).

### F11 Tyres and batteries (`manageComponents`: owner, supervisor, store, crew manager)
- **Register** (`pieces`): every piece with its state (in service, removed, sent out, refurbished, scrapped), bus and
  position, and when it last changed. It searches piece, serial or bus.
- **Where each role reaches it:**
  - Owner and supervisor: a "Tyres and batteries" row in Fleet's Fuel segment.
  - Crew manager: a row on Tonight, next to fuel.
  - Storekeeper: a row on Counter.
- **Actions per piece:** Fit (which piece, or "a new tyre, not on the list" with the number on it, cost, and for a
  battery its warranty months; which position), Remove, Send out for repair (opens F10's `passNew`), Back from the
  vendor.
- **Writes:** `components`.

### F12 Stock, warranty and purchases (`viewStore`, `viewWarranty`, `addPurchase`)
- **Owner and supervisor:** a new **Stock** segment in Fleet ("What do I have?" covers stock).
  - It holds the parts search, then low stock, then an "Under warranty" row. A part opens the existing `part` sheet.
  - A "+" for `receiveStock` holders opens the existing `stockIn` ("Stock arrived", photograph the bill).
  - It needs a desk sidebar item.
- **Mechanic:** My work's search also finds parts. A part opens `part` read only: on the shelf, shelf location. This
  covers "look a part up before asking for it".
- **Storekeeper:** an "Under warranty" row at the bottom of Counter.
- **Warranty** (`warranty`): pieces with `warrantyMonths` and `boughtAt`. Each shows "In warranty to {date}" or
  "Warranty ended {date}", with the piece, serial, and bus/position. It answers v1's question, "which fitted parts are
  still under supplier warranty so a failure should be a free claim?" (`inventory/01:250`).
  - A piece with no warranty recorded is left out of the list. It is never counted as "ended" (`store.js:661`).
- **`addPurchase`:** `stockIn` already writes `purchases` (`counter.js:1107`), and Bills' "Mark paid" writes it too
  (`counter.js:1279`). Both declare `addPurchase` next to their current capability. Import from Excel is in section 8.

### F13 Workshop and scoreboard (`viewJobs`, `viewScoreboard`)
- **Supervisor:** Yard *is* the jobs list, so it declares `viewJobs`. Its Mechanics group gets "See all", which opens
  `mechBoard`.
  - `mechBoard` columns, as v2 Workload has them: mechanic, open, away, sent back (rework), average days in the bay.
    An unknown is a dash (`jobs.js:529`, `647`).
  - A row opens the existing `yardMech`. `mechBoard` declares `viewScoreboard`.
- **Owner:** the Today tile "In the workshop" opens the `workshop` sheet. Yard's body as a sheet: open cards oldest
  first, Away, Done today, Mechanics. "+ New job card" shows only for `addJob` holders. This serves `inventory/05`
  §2.1 job 4.
- **Storekeeper:** a "Job cards" row on Counter opens `workshop`, without "+".
- **Mechanic:** My work is his job list, so it declares `viewJobs`. A "Your score" row at its foot opens `myScore`:
  open, sent back (90 days), average days in the bay (`today.js:1059`), as three facts and not a blended number.

### F14 Declaration-only (code exists; S0 gives each one a control id)
- `viewSpendTotals`: the Money total (owner tab, supervisor's Money segment).
- `dashboard` for the supervisor: Inbox shows "This week, in a sentence" (Today's summary) when the reader's home is
  not Today.
- `manageDrivers`: the documents chip and the papers group on the person sheet.
- `logIncident`: the breakdown row.

## 4. Screens and sheets

| Name | Job | Role | Must have | Must NOT have |
|---|---|---|---|---|
| `busAdd` | put a new bus on the register | owner, sup | the six fields, duplicate check | odometer, papers (they are added after) |
| `busPaper` | record or renew one paper | owner, sup | number, expiry, photo, remove | other papers |
| `busGps` | match a bus to its tracker | owner, sup | one field | coordinates |
| `busService` | log a service so "due" clears | owner, sup | fields and photo rules of F2 | a sign-off button |
| `fuelEdit` | correct a wrong slip | owner, sup | F4 fields, bus fixed | delete |
| `loginsPerson` group, `pinOnce` | give a person a PIN | owner, sup | the once-only PIN | any stored or logged PIN |
| `staffLogins` | manage office/workshop logins | owner, sup | list, add, New PIN, rename, delete (owner) | crew members |
| `crewAdd`, `crewEdit`, `crewDoc`, `crewLeft` | keep the crew bank | owner, sup, crew mgr | F7 fields | salary without `money` |
| `coachNote`, `rvNames` | approve the note; name a typed redBus name | owner, sup, crew mgr | approve/skip; yes/someone else/not a person | passenger journey details (PNR, seat, fare) |
| `crewNote` | record a conversation | owner, sup, crew mgr, office | kind, text | edit, delete; the subject's own record |
| `incident` | record a driving incident | owner, sup | kind, cost, note | anything for the office |
| `passes`, `passNew`, `pass`, `passBack` | send a unit out and get it back | owner, sup, store, crew mgr | F10 contents, print | vendor money without `outsideJob` |
| `pieces` | fit, remove, send out tyres and batteries | owner, sup, store, crew mgr | F11 actions | stock issue (that is Counter's) |
| Fleet "Stock" segment | what is on the shelf | owner, sup | search, low stock, warranty row | issue (the store issues) |
| `warranty` | which fitted parts can be claimed | owner, sup, store | in/ended with dates | pieces with no warranty |
| `workshop` | what stands in the workshop | owner, store | Yard's body | "+" without `addJob` |
| `mechBoard` | who is carrying what | owner, sup, store | five columns | a blended score |
| `myScore` | my own month | mechanic | three facts | other mechanics |

## 5. Dropped

| Not carried forward | Why |
|---|---|
| A Routes screen | Retired in v2 (`caps.js:470`); "which buses run today" is the duty board's job. Owner may reopen it (Q1). |
| Full-screen live map, crew manager's map | Retired in v2 (Q9). Nobody named the moment. The honest "last seen" row replaces it (F3). |
| v1's lifetime company bill | v2 has no per-company split. A lifetime figure makes new buses look cheap. Owner decides (Q3). |
| Bulk archive | v2 never built it. It empties every bus. Owner decides (Q4). |
| A separate Jobs tab, Store tab, Gate passes tab, Warranty screen | Each folds into an existing home as a segment, row or sheet. No role gains a tab. |
| v2's Crew PINs tab listing every bus | Replaced by the per-bus row on the bus sheet, where the crew already are. |
| v2's "open it to fix it" for refused records | Unchanged from `saathi-next-ux.md`; out of scope here. |
| Reviews' Complaints tab, ITS lookup | Not in the ALLOW list and no inventory job names them. Flagged for the owner (Q8), not built. |
| Export CSV of the crew bank (v1) | v2 did not carry it. No job names it. |

## 6. Edge cases

- **Offline:**
  - PINs, logins, crew documents and "Names to confirm" need the server. Offline, each control is absent and one line
    says so. Nothing is queued.
  - Every other write here is local first: it is saved on the phone and sent when there is signal, and the sheet
    says "Not sent yet" when that applies.
- **Half-finished entry:**
  - Photos chosen on `busService` or `passBack` stay with the open sheet.
  - Closing the sheet asks before throwing typed text away.
  - A gate pass's id exists from the moment its sheet opens, so a retry cannot make two slips.
- **Two people at once:**
  - Bus and person writes re-read the row from IndexedDB just before the put (last-write-wins on the whole row).
  - A fill edit re-reads the fills, so a lower reading saved meanwhile still blocks.
  - A pass returned on another phone shows as returned, and its "Received back" disappears.
- **A role that must not see it:**
  - Salary needs `money`.
  - Another person's documents need `manageDrivers`, unless it is the reader's own record.
  - Notes never reach the person they are about.
  - Vendor money needs `outsideJob`.
  - An office login never reaches incidents, logins or passes.
- **Slowest machine:**
  - The register lists (passes, pieces, warranty, Stock) cap at 200 rows, with "Show {n} more".
  - The stock search uses the Counter's existing index and does not rebuild it.
  - No list draws its whole store on open.

## 7. How we will know it worked

- ALLOW in `test_next_caps.js` drops from 52 role/capability pairs to at most 8, all of them owner questions:
  `manageRoutes` x2, crew manager `liveMap`, `viewCompanyBilling` x2, `bulkArchiveCrew`, and `people` x2 (a v2 tab
  name). It reaches zero if the owner answers.
- The four hollow profile rows: zero taps that end in "That is not available yet" (browser suite).
- The taps match v2 or beat it (to be measured in the browser suite after build, not claimed now):
  - add a bus: 2;
  - log a service: 3 plus photos;
  - New PIN: 3 from the person;
  - gate pass from a card: 3 plus fields.
- In the first week after deploy, from `usage` (the owner can see it in "Who opened what"):
  - how many people opened `passes`, `busService` and `crewNote`;
  - how many fills the storekeeper logged from Counter.

## 8. Owner must decide

1. **Routes:** v2 retired the routes screen. Do you want stop lists and go-times back? If not, its ALLOW entry is
   re-worded to "retired in v2".
2. **Live map:** which moment it serves (`live-map-ux.md` §8): a night-movement alert, a breakdown, or the crew manager
   watching buses come back. Until then: the last-seen row only, and the crew manager stays without a map.
3. **Company bill:** do you still bill the companies whose buses you run? If yes, the next step is a Money row "By
   company", per period, grouped by `bus.company`, with copy/share. Otherwise it stays allowlisted.
4. **Bulk archive:** build it (owner only, F6), or drop the capability.
5. **Driver "Add fuel" on Me:** the Saathi Next UX promised it. A driver does not hold `addFuel`, and the server
   refuses driver fuel writes. Grant it (server and caps), or remove the row from the UX.
6. **Mechanic part requests** work by role, not by capability (as in v2). Should `requestPart` include `mechanic`?
   That is a permission change, and it is yours.
7. **Import from Excel, Who opened what, Garage setup:** these profile rows are hollow today. Build each one (each
   needs its own UX doc), or hide the row until then.
8. **Storekeeper's job board and leaderboard, Reviews' Complaints and ITS lookup:** v2 had them, and no inventory job
   names them. We build the store's "Job cards" row for parity, and leave Complaints and ITS lookup out unless you say
   otherwise.
9. **Salary on a crew record:** it stays behind `money` (v2's open Q4). If pay is a people matter, the crew manager
   would see it too.

## 9. Build slices

S0 lands first, alone, and is small. After it, S1-S6 run in parallel, and each owns only new files. Each slice:
- registers its own words in its own file with its own prefix (no edits to `words.js`);
- defines its own sheets and their `controls`;
- deletes its own ALLOW lines in `test_next_caps.js` (adjacent-line conflicts are the integrator's to resolve);
- adds one failing-then-green check for its own feature to the matching `test_next_*` file.

**S0: seams and declarations.**
- Owns:
  - `App.slot(name, fn)` / `App.slotRows(name, ctx, rec)` in `next/app.js`. A slot row is
    `{cap, sheet, args, title, icon, control}`, and a row with no `cap` is dropped (deny by default).
  - Empty stubs: `next/sheets/{busadmin,crew,logins,passes,stock,workshop}.js`.
  - Script tags in `next/index.html`, entries in `next/sw.js`.
  - `test_next_caps.js` requiring every `next/sheets/*.js`.
- Hosts get one slot call each:
  - `fleet.js`: the bus sheet, the person sheet, Buses toolbar, People toolbar, the fill sheet, the Fuel segment;
  - `yard.js`: Away head, Mechanics;
  - `counter.js`: more-rows, part sheet;
  - `tonight.js`: foot;
  - `mywork.js`: foot;
  - `jobcard.js`: job actions;
  - `today.js`: the shop tile opens `workshop` when that sheet is defined;
  - `inbox.js`: the supervisor's summary card, the breakdown id.
- Declarations (F14): `viewJobs` on yard and mywork, `viewSpendTotals`, `addPurchase` on stockIn and bills,
  `crewReviews`/`manageDrivers`/`crewNote` group ids on the person sheet.
- Bug fix: mywork's "Need a part" gate (finding 4).

**S1: buses and fuel.** Owns `next/sheets/busadmin.js` (+ `.css`): `busAdd`, `busPaper`, `busGps`, `busService`, the
last-seen slot row, `fuelEdit`, the Counter "Log diesel" slot row.
- Shared edit: `fleet.js` `entrySpec` only, to add pump and place.
- Data: `buses`, `jobcards`, `fuel`, `def`, `gpsevents`; `Odo`, `Sync.queuePhoto`.
- Closes `addBus`, `logService`, `liveMap` (owner/sup), `editFuelFill`.

**S2: crew records.** Owns `next/sheets/crew.js` (+ `.css`): `crewAdd`, `crewEdit`, `crewDoc`, `crewLeft`, archive,
`coachNote`, `crewNote`, `incident`, `rvNames`, and the review-row slot entries for note and incident.
- Data: `drivers`, `dutylog`, `crewnotes`, `incidents`, `rbalias`/`rbassign`/`rbaliasai`, `coachai`;
  `Seats`, `CrewRv`, `Sync.coachDecide`.
- Closes `manageDrivers`, `crewNote`, `logIncident`, crew manager `crewReviews`.

**S3: logins.** Owns `next/sheets/logins.js` (+ `.css`): the person-sheet "Signing in" group, `pinOnce`, the bus-sheet
"Make PINs" row, `staffLogins` (it fills the hollow profile row), and F6 only if the owner says yes.
- Data: `Sync.registerRoster`, `setPin`, `addStaff`, `renameStaff`, `deleteStaff`; `users`.
- Closes `manageCrewLogins`, `manageStaff` (for real), `bulkArchiveCrew` (if answered yes).

**S4: pieces and gate passes.** Owns `next/sheets/passes.js` (+ `.css`, including the print stylesheet): `passes`,
`passNew`, `pass`, `passBack`, `pieces`, and the slot rows on Yard Away, Counter, Tonight, the job sheet and the part
sheet.
- Data: `gatepasses`, `components`, `buses`, `meta`, `vendors`; `Outside`.
- Closes `gatePass` x4, and `manageComponents` for real for the store and the crew manager.

**S5: stock and warranty.** Owns `next/sheets/stock.js` (+ `.css`): the Stock segment body, `warranty`, the Counter
warranty slot row, and the part search inside My work.
- Shared edits:
  - `fleet.js` `segments()` plus one body case;
  - `desk.js` one `ITEMS` line;
  - `mywork.js` `searchHtml` only.
- Data: `parts`, `components`, `ledger`, `purchases`; Counter's exported search.
- Closes `viewStore` x3, `viewWarranty` x3, owner/supervisor `addPurchase` reachability.
- UI must check that five segments fit at 360 px in Hindi. If they do not, UI stage decides the fold, not the builder.

**S6: workshop and scoreboard.** Owns `next/sheets/workshop.js` (+ `.css`): `workshop`, `mechBoard`, `myScore`.
- Shared edit: `yard.js` exports `body(ctx, opts)` so the sheet draws the same Yard.
- Data: `jobcards`, `users`, `buses`; `NextJob`.
- Closes `viewJobs` (owner, store), `viewScoreboard` x4.

**Desk:** the owner, the supervisor and the office get every new sheet in the detail pane for free
(`Kit.sheet.setHost`). Only S5 adds a sidebar place. The register sheets (`passes`, `pieces`, `warranty`,
`staffLogins`, `mechBoard`) render as a list in the detail pane. A row opens its item in the same pane, with
"Back to {list}" (ui.md 9.5).

**Follow-up, its own commit:** the caps test should count a sheet for a role only when a screen that role reaches can
open it (an `opens` list per screen). That would have caught hidden gaps 2-3, and it would go red on today's code.

## Done when

- `test_next_caps.js` ALLOW holds only the section 8 entries, each with its reason re-worded to name the open question.
- Every `test_next_*` is green, `scripts/check-css-floor.sh` passes, and `scripts/predeploy-gate.sh` is green.
- The browser suite taps each new row for each role that holds its capability and reaches the sheet. No tap shows
  "That is not available yet".
- `v2/` and `v2/caps.js` are unchanged.
