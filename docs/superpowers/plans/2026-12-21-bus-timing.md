# Bus Timing in Garage Saathi Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Measure every scheduled service's departure and stop arrivals against the ITS timetable inside Garage Saathi, show owner and supervisor "On time now", "Day" and "What to fix" in Saathi Next, and mail yesterday's report at 09:00 IST, by porting the logic of `harshutxo/gps_tracker`.

**Architecture:** The tracker's pure logic moves into flat root-level Python modules (`bustime_*.py`, standard library only, like `claim_mail.py`). Positions are captured inside `ingest_gps()` into a server-only table. A scheduler-triggered route recomputes today's trips; read-only routes feed one new Saathi Next screen. The timetable is loaded by an owner-run script.

**Tech Stack:** Python 3 standard library (`sync_server.py`, Vercel `bom1`), sqlite/Turso/Postgres through `db()`, ES5 plain-script Saathi Next (Chrome 109), GitHub Actions scheduler (`ai-jobs.yml`).

**Spec:** `docs/superpowers/specs/2026-12-21-bus-timing-design.md`. Source being ported: `C:\Users\LENOVO\projects\gps_tracker\bustrack\` (read each source file before porting it; keep its docstrings' reasoning).

## Global Constraints

- Repo rules in `CLAUDE.md` apply to every task: Chrome 109 floor (no framework, no `oklch()`, no `color-mix()`, no CSS nesting, no emoji in rendered strings), no secret in code, tests, docs or commit messages, `scripts/predeploy-gate.sh` green before the push.
- No application code is committed before Task 1's UX and UI docs are committed on the branch.
- Server code is standard library only. New modules live at repo root (Vercel's `includeFiles` takes `*.py` from root only).
- SQL must run on sqlite, Turso and Postgres through `db()`: `?` placeholders, `ON CONFLICT ... DO UPDATE/DO NOTHING` (never `INSERT OR REPLACE/IGNORE`), epoch-ms columns `BIGINT` (Postgres `INTEGER` is 32-bit), no `executemany`, no `row_factory` (rows are tuples).
- New tables are server-only: never in `records`, never sent by `/pull`.
- Values from the spec, used verbatim: stop radius 300 m; on time = within 5 min; left early = more than 2 min before schedule at a boarding stop; GPS silent after 15 min; prediction caps 60 km/h, road factor 1.3; GPS guess = exactly one bus at the origin within 1 h before departure; daily report 09:00 IST, once a day, to `BUS_REPORT_TO`; "What to fix" covers the last 14 days, a stop is chronic when late on at least 60% of at least 3 days; positions kept 3 days (proposed, `BUS_PING_DAYS`, default 3); visible to owner and supervisor only (proposed).
- Dates are IST calendar dates (`YYYY-MM-DD`); instants are epoch ms UTC.
- Registrations are compared only after `norm_reg()` (`sync_server.norm_reg`).
- Tests follow repo style: a root-level `test_bustime_*.py` runnable as `python3 test_bustime_x.py`, popping `DATABASE_URL`/`TURSO_*` and using a temp `DB_PATH` like `test_gpshistory.py`; Next tests as `node test_next_ontime.js` like `test_next_owner.js`. Run Python tests on this PC with `PYTHONUTF8=1`.
- Commits by path only (`git commit -m ... -- <paths>`), identity Harsh Goyal <94974231+harshutxo@users.noreply.github.com>, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. No push until Task 9.

## Review Focus

1. AirFi sends duplicate or out-of-order pings → stored once per `(reg, at)`, and the engine sorts by time; a trip's result is the same whatever order pings arrived in. (Task 3, Task 2)
2. A service that runs past midnight (stop `day` = 1) → its stops are dated from the departure date, and it belongs to the departure date's day report. (Task 2, Task 6)
3. A trip with no bus or no GPS at all → shown "no bus" / "no GPS" and left out of on-time percentages, never counted late. (Task 6)
4. The position write fails (database error) → `/gps/ingest` still answers 200 with the same `accepted` count, and the error is printed once. (Task 3)
5. The same registration written differently by AirFi, the gate check and redBus (`RJ14 PA 1023`, `RJ14PA1023`) → treated as one bus. (Task 5)

---

### Task 1: UX and UI docs (pipeline stages 1 and 2)

**Files:**
- Create: `docs/v2/plan/bus-timing-ux.md`, `docs/v2/plan/bus-timing-ui.md`

- [ ] **Step 1:** Write the UX doc by dispatching `.claude/agents/` product-planner (read `docs/v2/PIPELINE.md` first) with the spec as input. It must contain: who opens it (owner, supervisor) and to answer what; the three views (On time now, Day, What to fix); the trip row's bus correction; the daily mail; and a section "Owner's questions" listing (a) positions kept 3 days, (b) owner and supervisor only, (c) the redBus-to-ITS service matches to confirm, each with the default the build uses.
- [ ] **Step 2:** Write the UI doc with the ui-designer agent from the UX doc and `docs/v2/plan/saathi-next-ui.md`. Decided here: one Saathi Next screen `ontime` with three segments (Now, Day, Fix), entered from a row at the top of Fleet's Buses segment; Hindi for every string; desk (≥1280 px) and phone layouts; empty, loading, "not measured" and error states.
- [ ] **Step 3:** Commit: `git commit -m "Bus timing: UX and UI (stages 1-2)" -- docs/v2/plan/bus-timing-ux.md docs/v2/plan/bus-timing-ui.md docs/superpowers/specs/2026-12-21-bus-timing-design.md docs/superpowers/plans/2026-12-21-bus-timing.md`

### Task 2: Engine (stop detection and prediction)

**Files:**
- Create: `bustime_engine.py` (port of `bustrack/geo.py` + `bustrack/engine.py`, one file)
- Test: `test_bustime_engine.py` (port of `gps_tracker/tests/test_engine.py`, every case)

**Interfaces:**
- Produces: `Settings`, `Stop(seq, name, lat, lng, sched_ms, boarding=True)`, `Ping(ts, lat, lng, ...)` (fields as in the source), `StopResult`, `TripResult`, `evaluate_trip(stops: list[Stop], pings: list[Ping], now_ms: int, s: Settings = Settings()) -> TripResult`, `haversine_m(lat1, lng1, lat2, lng2) -> float`.

- [ ] **Step 1:** Port the tests; add `test_unsorted_pings_same_result` (shuffle the pings of an existing case; `evaluate_trip` result equals the sorted one) and `test_past_midnight_stop` (a stop with `sched_ms` on the next day is matched by a ping after 00:00 IST).
- [ ] **Step 2:** Run `PYTHONUTF8=1 python test_bustime_engine.py` → fails (module missing).
- [ ] **Step 3:** Port the code unchanged in behaviour; sort pings by `ts` at the top of `evaluate_trip`. Settings defaults are the Global Constraints values.
- [ ] **Step 4:** Run the test → all `ok`.
- [ ] **Step 5:** Commit `bustime_engine.py test_bustime_engine.py`.

### Task 3: Storage and position capture

**Files:**
- Create: `bustime_store.py` (port of `bustrack/store.py` against `db()`)
- Modify: `sync_server.py` (`db()` schema block: call `bustime_store.ensure_schema(c)`; `ingest_gps()`: record positions)
- Test: `test_bustime_store.py`

**Interfaces:**
- Consumes: `sync_server.db()`, `sync_server.norm_reg()`.
- Produces (all take an open connection `c` first): `ensure_schema(c)`; `import_schedule(c, rows) -> int`; `service_stops(c, service_id, date) -> list[Stop]`; `set_assignment(c, date, service_id, reg, source)`, `clear_assignment(c, date, service_id)`, `assignments(c, date) -> dict[service_id, (reg, source)]`; `add_pings(c, reg, pings: list[tuple[at, lat, lng, speed]]) -> int`; `pings_for(c, reg, lo_ms, hi_ms) -> list[Ping]`; `regs_near(c, lat, lng, lo_ms, hi_ms) -> list[str]`; `prune_pings(c, older_than_ms) -> int`; `save_trip(c, date, service_id, reg, result, now_ms)`; `stop_events(c, date_from, date_to, service_id=None) -> list[dict]`; `report_sent(c, date) -> bool`, `mark_report_sent(c, date, at_ms)`; `ist_ms(date, hhmm, day=0) -> int`; `today_ist() -> str`.
- Tables: `bt_services`, `bt_stops`, `bt_assignments`, `bt_pings`, `bt_stop_events`, `bt_trip_state`, `bt_reports_sent`, `bt_service_map` (redBus service id → ITS service id, `confirmed` 0/1, `at`). Index `bt_pings(reg, at)`.

- [ ] **Step 1:** Write tests: schedule round-trip incl. a `day=1` stop; `add_pings` twice with the same `(reg, at)` stores one row; `pings_for` returns time order; `prune_pings` removes only older rows; `ingest_gps` of 3 events stores 3 positions under `norm_reg`; `test_ingest_survives_ping_write_failure` (monkeypatch `bustime_store.add_pings` to raise → `ingest_gps` returns `{"ok": True, "accepted": 3, ...}`); after ingest, `/pull`'s store list has no `bt_` store (assert no `records` row with store starting `bt_`).
- [ ] **Step 2:** Run → fails.
- [ ] **Step 3:** Implement. In `ingest_gps()`, after the `gpslive` write, call `add_pings` per reg for that batch inside its own `try/except`, printing `bus-timing: ping write skipped: <ExcType>` and continuing.
- [ ] **Step 4:** Run → `ok`. Run `test_gpshistory.py` and `test_agent_endpoints.py` → still pass.
- [ ] **Step 5:** Measure: time 40,000 ingest events (fixture style of `test_pullindex.py`) on local sqlite with and without the ping write; record both figures in the commit message, labelled as measured on this PC.
- [ ] **Step 6:** Commit.

### Task 4: Timetable import (owner-run)

**Files:**
- Create: `bustime_import.py` (port of `bustrack/b2c.py`, `bustrack/pickups.py`, `bustrack/its.py`), `scripts/bustime-import.py` (CLI)
- Test: `test_bustime_import.py` (port of `tests/test_site_pickups.py` and the ITS parts of `tests/test_its_departures_daily.py`)

**Interfaces:**
- Consumes: `bustime_store.import_schedule`.
- Produces: `schedule_rows(services, overrides=None, lookup=None) -> list[dict]`; CLI `python3 scripts/bustime-import.py check|import --source site|its --pickups <csv> [--overrides <csv>] [--cache <json>]` that writes through `db()`, so it targets whatever `DATABASE_URL`/`TURSO_URL` the person running it sets (local sqlite when unset).

- [ ] **Step 1:** Port tests; keep their fixtures (no phone numbers in any fixture).
- [ ] **Step 2:** Run → fails.
- [ ] **Step 3:** Port. `ITS_API_KEY`, `ITS_API_BASE`, `ITS_RELAY_KEY` read from the environment only. `check` prints coverage and writes no data.
- [ ] **Step 4:** Run → `ok`.
- [ ] **Step 5:** Commit.

### Task 5: Which bus runs which service

**Files:**
- Create: `bustime_assign.py`
- Test: `test_bustime_assign.py`

**Interfaces:**
- Consumes: store functions; Garage Saathi stores `gatechecks` (service id + bus), `rbassign` (`as-<serviceId>-<IST day>`, `obs`), `rbservices`, read with the server's existing `_store_rows(c, name)`.
- Produces: `suggest_service_map(rbservices_rows, bt_services) -> list[(rb_id, its_id)]` (match on origin city, destination city and start time within 15 min; one candidate only); `resolve(c, date, now_ms, rows) -> dict[its_service_id, (reg, source)]` where source is `office` > `gate` > `redbus` > `gps`, and `gps` only if exactly one registration is within 300 m of the origin in the hour before departure.

- [ ] **Step 1:** Tests: priority order (office beats gate beats redbus beats gps); unconfirmed map rows are ignored; two buses at the origin → no gps guess; `RJ14 PA 1023` from the gate and `RJ14PA1023` from AirFi resolve to the same bus; one service id with two candidates → not suggested.
- [ ] **Step 2:** Run → fails. **Step 3:** Implement. Before choosing the matcher, read 20 real-shaped `rbservices` rows from `REDPRO_TRACE.md`/tests; if their ids equal ITS RouteTimeIDs, make `suggest_service_map` the identity and say so in the commit.
- [ ] **Step 4:** Run → `ok`. **Step 5:** Commit.

### Task 6: Recompute, reports and daily mail

**Files:**
- Create: `bustime_jobs.py` (port of `bustrack/tracker.py` recompute + `bustrack/report.py` + `bustrack/daily.py`)
- Modify: `sync_server.py` (route `POST /bus/tick`, trigger `_ai_trigger_ok`), `.github/workflows/ai-jobs.yml` (add `bus` to the job loop as `POST $BASE/bus/tick`)
- Test: `test_bustime_jobs.py` (port of `tests/test_system.py` scenarios that do not need the web server, plus the daily-report tests)

**Interfaces:**
- Consumes: Tasks 2, 3, 5; `claim_mail`'s SMTP settings reader (`SMTP_HOST/PORT/USER/PASS`, sender `CLAIM_MAIL_FROM`, or `BUS_REPORT_FROM` when set).
- Produces: `tick(c, now_ms, rows) -> dict` (recompute open trips of today and yesterday's still-running ones, apply `resolve`, prune pings older than `BUS_PING_DAYS`, send the daily report when due; returns counts); `now_board(c, now_ms) -> list[dict]`; `day_report(c, date) -> dict`; `fix_report(c, today) -> dict`; `daily_mail(c, date) -> (subject, body)`.

- [ ] **Step 1:** Tests: a trip with no bus → status `no bus`, excluded from percentages; a trip with no pings → `no GPS`, excluded; past-midnight trip counted on its departure date; report mailed once when `tick` runs twice after 09:00 IST (fake mailer); not mailed when `BUS_REPORT_TO` is empty (returns a reason, no error); `/bus/tick` without the scheduler token → 401.
- [ ] **Step 2:** Run → fails. **Step 3:** Implement. **Step 4:** Run → `ok`.
- [ ] **Step 5:** Commit.

### Task 7: Read and correct routes

**Files:**
- Modify: `sync_server.py`, `v2/caps.js` (new cap `busTiming: ['owner', 'supervisor']`, comment pointing to the UX doc's owner question)
- Test: `test_bustime_routes.py`

**Interfaces:**
- Produces: `GET /bus/now`, `GET /bus/day?date=YYYY-MM-DD`, `GET /bus/fix` (JSON from Task 6 functions); `POST /bus/assign {date, serviceId, reg|null}` (sets or clears an office assignment); `POST /bus/map {rbId, itsId, confirm: bool}`. All: 401 without a session, 403 unless role in `BUS_TIMING_ROLES = ("owner", "supervisor")`, rate-limited like `/claim/*`.

- [ ] **Step 1:** Tests: each route 401/403/200 by role (mechanic, driver, crewmanager get 403); `/bus/assign` with an unknown service → 400; response bodies carry no phone numbers.
- [ ] **Step 2:** Run → fails. **Step 3:** Implement. **Step 4:** Run → `ok`; `node test_v2_*caps*.js` still pass. **Step 5:** Commit.

### Task 8: Saathi Next "On time" screen

**Files:**
- Create: `next/screens/ontime.js`, `next/screens/ontime.css`
- Modify: `next/index.html` (load both), `next/screens/fleet.js` (entry row at the top of Buses, behind `busTiming`), `vercel.json` only if `next/**` does not already cover them (it does)
- Test: `test_next_ontime.js`

**Interfaces:**
- Consumes: Task 7 routes; `App.screen('ontime', {render})`, `W.register` for words; the UI doc from Task 1 for layout and copy.
- Produces: global `NextOnTime` with pure helpers `rowsNow(json)`, `rowsDay(json)`, `rowsFix(json)` that the test calls without a browser.

- [ ] **Step 1:** Tests: entry row drawn for owner and supervisor only; a "not measured" stop is never drawn as late; an unknown percentage is a dash, never 0; every registered word has `en` and `hi`; no emoji; the bus-correction control appears only to roles holding `busTiming`.
- [ ] **Step 2:** Run `node test_next_ontime.js` → fails. **Step 3:** Implement per the UI doc (ES5, no framework). **Step 4:** Run → pass; `bash scripts/check-css-floor.sh` green.
- [ ] **Step 5:** Check in real Chrome at 360, 1024 and 1366 px against a local server with the Task 6 fixture; screenshot each segment. **Step 6:** Commit.

### Task 9: Gate, review, PR

- [ ] **Step 1:** Run `python3 scripts/run-tests.py` and `scripts/predeploy-gate.sh` (on this PC, note which failures also fail on `origin/main`; they must be the same set).
- [ ] **Step 2:** Whole-branch review (requesting-code-review), write `docs/v2/reviews/bus-timing.md`, fix what it finds.
- [ ] **Step 3:** When Harsh asks, push `feature/bus-timing` to the fork and open the PR to `Bhuwangarg/garage-saathi`. The description lists: what's new; the owner's questions with the defaults built (3 days, owner+supervisor, service matches to confirm); settings to add in Vercel (`BUS_REPORT_TO`, optional `BUS_REPORT_FROM`, `BUS_PING_DAYS`; later `ITS_API_KEY`, `ITS_RELAY_KEY`); the import command for Bhuwan to run against production; that the `bus-tracker` agent key can be removed after go-live.
- [ ] **Step 4 (after Bhuwan merges, Harsh's go-ahead):** archive `harshutxo/gps_tracker` with a README pointer, delete `harshutxo/bus-board`, destroy the Fly app `mahalaxmi-bus-tracker`.
