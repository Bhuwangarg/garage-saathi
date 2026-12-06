# Saathi Next — frontend slice cut

Slug: `saathi-next`. Stage 3 (frontend). Inputs: `saathi-next-ux.md` (structure), `saathi-next-juice.md` (precedence
and look), `juice/*.html` + `/mnt/project-files/garage-saathi-apple/juice-*.png` (the look, 1:1), `saathi-next-ui.md`
(components, states, motion, Hindi, desk; its colour tokens are superseded by Juice). No backend slices: the app runs
on today's server API and v2's data modules.

Everything new is under `next/`. Nothing under `v2/` is edited. No `v2/ui/*` or `v2/screens/*` file is loaded or
copied; a v2 screen is read only to learn a business rule, and the re-implementation carries a comment naming its
v2 source (file and function).

## Order

```
order 0   N1 kit
order 1   N2 frame        N3 sign-in                     (parallel; N3 calls App.enter, resolved at call time)
order 2   N4 owner+fleet  N5 floor  N6 counter+me         (parallel; cross-calls only through App.sheet(name))
order 3   N7 desk         N8 tests                        (parallel)
```

A slice consumes only names from a lower order, or another same-order slice's `App.sheet` name listed below
(resolved when the person taps, never at load).

## The table

| Slice | Files it owns (only these) | Exports | Consumes | Check that proves it |
|---|---|---|---|---|
| **N1 kit** (opus) | `next/tokens.css`, `next/kit.css`, `next/kit.js`, `next/icons.js`, `next/words.js`, `next/fonts/inter-400.woff2`, `next/fonts/inter-500.woff2`, `next/fonts/inter-600.woff2`, `next/fonts/OFL.txt`, `test_next_kit.js` | globals `W`, `Icon`, `Kit` (signatures §N1) | nothing app-side | `test_next_kit.js`: every registered word has non-empty `en` and `hi`; avatar initials/colour deterministic per §4.16; `Kit.esc` escapes; no hex/rgba in `next/*.css` outside `tokens.css`; no `fonts.googleapis`; `check-css-floor.sh next` clean |
| **N2 frame** (opus) | `next/index.html`, `next/app.js`, `next/session.js`, `next/sw.js`, `next/manifest.webmanifest`, `next/frame.css`, `next/screens/profile.js`, `sync_server.py` (the `/next` + `NEXT_AT_ROOT` branch only), `vercel.json` (`next/**` in includeFiles only), `test_next_frame.js`, `test_next_serve.py` | global `App` (§N2), sheet `profile`, `Profile.checkIn/checkOut` | `Kit`, `W`, `Icon`; v2 data modules; `SignIn.mount` (N3, at call time) | `test_next_frame.js`: homes table = UX (max 4 tabs; none for mechanic/store/driver/conductor), index.html loads no `v2/ui/` or `v2/screens/`, sw precache list = index.html asset list. `test_next_serve.py`: `/next/` serves next/index.html; `/` serves v2 by default and next with `NEXT_AT_ROOT=1` |
| **N3 sign-in** (opus) | `next/signin.js`, `next/signin.css`, `test_next_signin.js` | global `SignIn` (§N3) | `Kit`, `W`, `Icon`, `Sync`, `DB`, `Cache`, `App.enter(user)` | `test_next_signin.js` (node, stubbed Sync): 4th digit submits with no button; wrong PIN clears dots + sets the shake + "Wrong passcode"; `locked` replaces keypad with "Try again in N minutes"; rejected+known drops the device PIN; offline accepts only a matching kept PIN for roles not in NO_DEVICE_PIN; device-used-before opens on B |
| **N4 owner + fleet** (opus) | `next/screens/today.js`, `next/screens/inbox.js`, `next/screens/money.js`, `next/screens/fleet.js`, `next/screens/owner.css`, `next/screens/fleet.css`, `test_next_owner.js` | screens `today`, `inbox`, `money`, `fleet`, `people`, `reviews`; sheets `bus`, `person`, `inboxItem`, `moneyCategory`, `fuelEntry`; pure `NextInbox.rows(cache, role, now)`, `NextMoney.totals(cache, period, now)`, `NextToday.figures(cache, now)` | `Kit`, `W`, `Icon`, `App`, `Caps`, `Cost`, `fmt`, `Odo`, `Outside`, `CrewRv`, `Seats` | `test_next_owner.js`: Inbox rows from a fixture match v2 Attention's rule (count, order worst-first, chip membership); Money six categories sum to total; Today figures; supervisor Fleet has segment Money, owner's does not |
| **N5 floor** (opus) | `next/screens/yard.js`, `next/screens/jobcard.js`, `next/screens/tonight.js`, `next/screens/mywork.js`, `next/screens/floor.css`, `test_next_floor.js` | screens `yard`, `tonight`, `mywork`; sheets `job`, `newJob`, `mechPicker`, `gate`, `needPart`, `done`, `seatPicker`; pure `NextYard.rows(cache, segment, now)`, `NextTonight.rows(cache, now)`, `NextMyWork.state(cache, userId)` | `Kit`, `W`, `Icon`, `App`, `Caps`, `Night`, `Seats`, `Outside`, `fmt`; `App.sheet('fuelEntry')`, `App.sheet('person')` (N4) | `test_next_floor.js`: Yard segments and age colouring; job card actions gated by `closeJob`/`verifyJob`/`deleteJob`/`moveJobBus`/`outsideJob`; Tonight rows and chip counts; mechanic hero's four states; "Need a part" absent without `requestPart` |
| **N6 counter + me** (opus) | `next/screens/counter.js`, `next/screens/me.js`, `next/screens/counter.css`, `test_next_counter.js` | screens `counter`, `me`; sheets `issue`, `part`, `stockIn`, `countShelf`, `bills`, `reportProblem` | `Kit`, `W`, `Icon`, `App`, `Caps`, `Cost`, `fmt`, `Profile.checkIn/checkOut` (N2); `App.sheet('fuelEntry')` (N4) | `test_next_counter.js`: waiting-at-counter oldest first; issue sheet shows before/after and writes the same records v2's store issue does; Me hero flips Check in -> time + Check out; "Add fuel" absent without `addFuel` |
| **N7 desk** (opus) | `next/desk.js`, `next/desk.css`, `test_next_desk.js` | global `Desk.mount(el, ctx)`, `Desk.unmount()`, `Desk.places(role)` | `App` registry and `ctx.desk`, `Kit.sheet.setHost` | `test_next_desk.js`: places per role from caps (office = People, Reviews only); a sheet opened while mounted renders into the detail pane, not a sheet; unmount restores sheets |
| **N8 tests** (sonnet) | `test_next_caps.js`, `test_next_browser.js`, `scripts/run-tests.py` (one `PORT_VARS` entry `NEXT_PORT`) | nothing | every screen's `controls` declaration via `App.controls()`; `Caps.PERMS`, `Caps.capsOf` | `test_next_caps.js` red when any held cap lacks a control (break once, confirm red). `test_next_browser.js`: each demo login through face grid + keypad lands on its home with the right tabs, opens one sheet, wrong PIN shakes and does not sign in; screenshots when `NEXT_SHOTS` is set |

No file appears twice in the "files" column. `next/screens/*.css` are loaded by `next/index.html` (N2 owns the
`<link>` list: it lists every path in this table up front, so the screen slices never touch index.html).

## Shared contracts (the names the screen slices are written against)

### N1 — `W`, `Icon`, `Kit` (classic scripts; each also `module.exports` for node)

```
W.register(table)            // table: { id: { en: '...', hi: '...' } }; each slice registers its own words at load
W.t(id, args?) -> string     // {0}, {1} placeholders
W.lang() -> 'en'|'hi'        W.setLang(l)   // persists localStorage 'nextLang', sets <html lang>
W.missing() -> [id]          // ids whose hi is empty

Icon(name, size?) -> svg string        Icon.names() -> [name]

Kit.esc(s)
Kit.on(root, act, fn(el, ev))          // one delegated click per root, by data-act
Kit.header({ title, sub, avatar: { id, name } | null })            // large title §4.1
Kit.search({ id, placeholder })                                     // §4.2
Kit.group({ head, foot, rows: [html] })                             // §4.4/4.5
Kit.row({ act, args, title, sub, right, dot, icon: { name, tone }, badge, chevron, control })
Kit.badge(text, tone)        // tone: green|amber|red|grey|blue|purple|orange
Kit.segmented({ id, items: [{ id, label }], on })                   // §4.7
Kit.chips({ id, items: [{ id, label, count }], on })                // §4.8
Kit.hero({ ... }) / Kit.tile({ label, value, unit, act, tone })    // §4.9/4.10
Kit.button({ label, kind: 'primary'|'secondary'|'plain', icon, act, control })
Kit.tabbar({ items: [{ id, label, icon }], on })                    // Juice floating white pill
Kit.avatar({ id, name, size })   Kit.avatarColour(name) -> {bg, fg}  Kit.initials(name)
Kit.empty({ icon, title }) / Kit.skeleton(n) / Kit.error({ title, act })   // §4.19
Kit.ago(ts, now) -> '4 min ago'
Kit.field({ id, label, type, value, inputmode }) / Kit.photo({ id, label })
Kit.dots(total, filled) / Kit.keypad()                              // §4.15
Kit.shake(el)
Kit.picker({ title, items: [{ id, title, sub }], search }) -> Promise<item|null>   // the bus/mechanic/part picker
Kit.sheet.open({ name, title, sub, body, actions, origin, detent }) -> { el, update(html), close() }
Kit.sheet.close()   Kit.sheet.top()   Kit.sheet.setHost(fn | null)  // desk: fn(spec) renders into the detail pane
Kit.dialog({ title, body, ok, cancel }) -> Promise<bool>
Kit.toast(text)
```

`control` on a row/button renders `data-control="<id>"`; N8 looks for it.

### N2 — `App`

```
App.screen(id, {
  word,                    // W id of the large title
  icon,                    // Icon name for the tab
  render(el, ctx),         // draws into el; ctx.desk true = no large title, no avatar, no tab padding
  controls: { capName: { id: 'control-id', where: 'screen' | 'sheet:<name>' } },
})
App.defineSheet(name, fn(args, ctx) -> Kit.sheet.open spec)
App.sheet(name, args, originEl)        // opens any module's sheet by name
App.homes(role) -> { home: screenId, tabs: [screenId] | null }
App.controls() -> { screenId: controls }      // also the sheet modules' controls
App.enter(user)  App.signOut()  App.isDesk()
ctx = { user, role, can(cap), now(), rows(store) -> [], load([stores]) -> Promise,
        write(store, obj) -> Promise, open(name, args, originEl), go(screenId), redraw(), desk }
Profile.checkIn(ctx) / Profile.checkOut(ctx) -> Promise    // attendance, shared by profile sheet and driver Me
```

Homes (from the UX, fixed here):

| role | tabs (in order) | home |
|---|---|---|
| owner | today, inbox, money, fleet | today |
| supervisor | yard, tonight, inbox, fleet (Fleet segments: Buses, People, Fuel, Money) | yard |
| crewmanager | tonight, people | tonight |
| office (phone width) | people, reviews | people |
| mechanic | none | mywork |
| store | none | counter |
| driver, conductor | none | me |

Owner, supervisor and office at >= 1280px: `Desk.mount` instead of the tab frame (N7).

### N3 — `SignIn`

```
SignIn.mount(el, { step: 'welcome' | 'who' | 'back', userId?, note? })
SignIn.recent() -> [userId]      // people who signed in on this device, newest first (max 6 shown)
```

## Briefs

Each builder reads `.claude/agents/builder.md` first and follows it (no git; the lead commits). Each brief below
names only the spec ranges that builder reads. Line numbers are of `docs/v2/plan/saathi-next-ui.md` at commit
`00f39fd`.

### N1 kit
- Spec: `saathi-next-juice.md` (whole, 60 lines); ui.md §1 (44-84), §2.2-2.8 (160-291, ignore colour hues), §3 Icons
  (292-334), §4 Components (335-777), §8.1-8.4 Hindi fonts and word table (1534-1641).
- Look: extract tokens from `juice/*.html` CSS into `next/tokens.css` (custom properties only; one page background
  `#f7f5f4`). Tab bar = owner.html's floating pill. Sheet = floor.html's job card sheet.
- Fonts: Inter 400/500/600 woff2 via `npm pack @fontsource/inter` (or registry / jsdelivr). Unpack in its own empty
  temp dir. If every source is blocked: system stack, and say so.
- Must export exactly the signatures above.

### N2 frame
- Spec: ux.md "Principles" and "Sign-in D"; ui.md §1 (44-84), §4.12 tab bar (549-570), §4.13 sheet (571-633), §6
  Motion (800-853), §7.2 Profile sheet (954-982), §9.1 (1644-1652).
- Startup: read `v2/boot.js` (`start`, `enter`, `restoreSession`, `wireSync`, `refresh`, `expire`, `signOut`,
  service worker) and reproduce the non-UI half in `next/session.js`, comments naming each boot.js function. `Cache`
  needs a global `S` with `S.cache` (v2/cache.js `state()`); scope the replica with `Cache.scopeTo` before any read,
  as boot.enter does.
- Script order in index.html: kit, words, icons, v2 data modules (db, sync, pullapply, night, fmt, odo, cost,
  outside, seats, crewrv, caps, history, cache) via `/v2/...`, then session, app, signin, every `next/screens/*.js`
  in the table, desk. `<base href="/next/">`.
- Server: smallest change. `/next` and `/next/` serve `next/index.html` (other `/next/*` already pass
  `_serve_static`; verify). `NEXT_AT_ROOT=1` env, default off, makes `/` serve `next/index.html` — added as a new
  branch above the two V2_AT_ROOT lines, which stay as they are (check-v2-isolation.sh reads them). vercel.json:
  add `next/**` to includeFiles. Run `scripts/check-v2-isolation.sh`.

### N3 sign-in
- Spec: ux.md "Sign-in" A-D; ui.md §4.15 (655-669), §4.16 (670-700), §7.1 (859-953), §6 rows for unlock/shake.
- Look: `juice/signin.html` 1:1 (65px avatars, 4 across, 62px keys, 30px dots).
- Rules: from `v2/login.js` `attempt()`, `enter()`, `askRoster()`, `keepRoster()`, `keepPin/dropPin/devicePin`,
  NO_DEVICE_PIN. Re-implement with comments naming each. Decide whether the kept-PIN map shares v2's `creds` key
  (offline sign-in works across both apps) and say which in the report.

### N4 owner + fleet
- Spec: ux.md "Owner"; ui.md §7.3 (983-1126), §7.4 (1127-1203).
- Look: `juice/owner.html` 1:1.
- Rules from: `v2/screens/attention.js` (Inbox rows and chips), `today.js` (figures), `money.js` (categories,
  cost per km, owed), `buses.js` / `people.js` / `fuel.js` / `reviews.js` (sheets, writes). Every cap gated with
  `ctx.can`. Declare `controls` for every cap reached.

### N5 floor
- Spec: ux.md "Supervisor", "Mechanic", "Crew manager"; ui.md §7.5 (1204-1366), §7.6 (1367-1412), §7.9 (1517-1525).
- Look: `juice/floor.html` (Yard, Job card, My work) and `juice/desk-driver-tonight.html` (Tonight) 1:1. Tab bar is
  the kit's pill, not floor.html's full-width bar.
- Rules from: `v2/screens/jobs.js`, `jobcard.js`, `duty.js`, `gate.js`, `v2/night.js`, `v2/outside.js`.
- Crew manager's Tonight carries the "Add fuel" button (`addFuel`) opening `App.sheet('fuelEntry')`.

### N6 counter + me
- Spec: ux.md "Store", "Driver and conductor"; ui.md §7.7 (1413-1478), §7.8 (1479-1516).
- Look: `juice/floor.html` (Counter), `juice/desk-driver-tonight.html` (Driver Me) 1:1.
- Rules from: `v2/screens/store.js` (issue, receive, count, bills), `v2/screens/me.js` (attendance, report).

### N7 desk
- Spec: ux.md "Office"; ui.md §7.10 (1526-1533), §9 (1642-1722).
- Look: `juice/desk-driver-tonight.html` desk window 1:1, without the window chrome.

### N8 tests
- `test_next_caps.js`: plain node; load `v2/caps.js` and every `next/screens/*.js`, `next/screens/profile.js`,
  `next/desk.js` against a stub `App` that records `screen()`/`defineSheet()` controls; for every role in PERMS,
  each cap in `Caps.capsOf(role)` must map to a control on a screen or sheet that role can reach from its home.
  Any unreachable cap is listed in an explicit `UNREACHABLE = { cap: 'reason' }` table at the top of the file, empty
  unless a reason is written. Break once (delete one control) and confirm red.
- `test_next_browser.js`: as the caller specified (server on `NEXT_PORT`, temp `DB_PATH`, `ENABLE_DEMO_SEED=1`,
  `DEMO_FLEET=1`; demo logins u-owner, u-sup, u-store, u-m1, u-d1; screenshots 390x844 and 1366x768 to
  `/mnt/project-files/garage-saathi-apple/next/` when `NEXT_SHOTS` is set). Also assert every `where: 'screen'`
  control of the role's tabs exists as `[data-control]` on that tab.

## Gates (every slice)

`python3 scripts/run-tests.py`, `scripts/check-css-floor.sh next`, `scripts/check-v2-isolation.sh`,
`scripts/predeploy-gate.sh`. Note: `predeploy-gate.sh` exits 0 without running anything when the gstack browse binary
is missing, which it is in this container, so its "green" proves nothing here; `run-tests.py` and the floor check are
the gates that actually run.

## Seams this cut is not certain about

1. **Kept-PIN storage shared with v2** (`creds` key). Sharing gives offline sign-in across both apps; not sharing
   means a device that only ever used v2 cannot sign into next/ offline. N3 decides and reports.
2. **Two service workers** (`/v2/sw.js`, `/next/sw.js`) on one origin, and next/ under `NEXT_AT_ROOT=1` with
   `<base href="/next/">`: the worker's scope must still cover `/`.
3. **`S` global**: v2/cache.js reads `S`; next/session.js must provide it before any `Cache` call.
4. **Crew manager's People and office's People/Reviews** are N4's `people` / `reviews` screens standing alone; N4
   must render them without the Fleet segmented control.
5. **Cross-slice sheets** (`fuelEntry`, `person`) are called by name from N5/N6; a typo surfaces only on tap. N8's
   browser test opens one sheet per role, not every cross-slice one.
6. **Supervisor Money** reachable only as a Fleet segment (juice.md decision 17); owner-only Money items
   (`viewAdoption` is Profile) must not leak into it.
