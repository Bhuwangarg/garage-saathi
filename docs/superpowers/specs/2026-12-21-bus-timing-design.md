# Bus timing inside Garage Saathi — design

Date: 2026-12-21. Author: Harsh (with Claude). Status: approved by Harsh 21 Dec. It is the input
to stage 1 (UX) and stage 2 (UI) of `docs/v2/PIPELINE.md`.

**Delivery (Harsh's decision, 21 Dec):** the UX doc, the UI doc and the code go to Bhuwan together
in one PR, rather than docs first and code after his answers. The UX and UI docs are still written
and committed before any code on the branch. The code assumes the proposed answers to the owner's
questions (positions kept 3 days; owner and supervisor only), each easy to change, and the PR
lists them for Bhuwan to confirm.

## Intent

Bhuwan asked on 8 Dec 2026 for a way to make "every bus reach every stop at the scheduled time,
like IndiGo": a number measured every day, and a list of what to fix when it is missed. A
standalone tracker was built for this (`harshutxo/gps_tracker`, Python standard library, sqlite,
its own web board) and piloted on Jaipur to Varanasi on 11-12 Dec. It never went live, because it
needs its own host (a Fly app nobody has agreed to pay for) and its own login.

The decision (Harsh, 21 Dec): **move the tracker into Garage Saathi and retire the standalone
repo.** Garage Saathi already receives every bus's GPS from AirFi, already has the logins, the
roles, the database, the scheduler and the mail settings. The tracker becomes a feature of the app
the office already uses.

## Goals

1. Garage Saathi measures, for every scheduled service, when its bus left the origin and reached
   every stop that has coordinates, against the ITS timetable.
2. Owner and supervisor see three things in the app:
   - **On time now**: every bus on a trip, how late it is now, when it is expected at its next stop,
     and buses whose GPS has gone silent for 15 minutes.
   - **Day**: one day's on-time departures and arrivals, the 15-minute figure, each trip's worst stop.
   - **What to fix** (last 14 days): stops late on most days (with a suggested new timetable time when
     the delay is steady, or "operations" when it varies) and legs where buses lose time.
3. Every morning (09:00 IST) yesterday's report is mailed to Mohan ji and Pawan ji.
4. The tracker's tested logic is carried over with its tests, so the pilot's behaviour is kept.
5. After Bhuwan merges, `harshutxo/gps_tracker` is archived (read-only) with a README pointing to
   Garage Saathi, and the public `harshutxo/bus-board` page and the empty Fly app are deleted.

## Non-goals

- Live alerts (WhatsApp to Pawan ji when a bus is projected 15+ minutes late). Bhuwan's 9 Dec
  answer: only after two weeks of real data. Not in this build.
- A map. The live-map plan (`docs/v2/plan/live-map-ux.md`) is a separate, still-open question to
  Bhuwan; this feature shows lists and numbers, not a map, and does not answer or reopen it.
- Buses on other GPS providers (Geo Track, Intangles, BlackBuck). Only buses whose GPS reaches
  Garage Saathi are measured.
- A traffic model. Predictions keep the tracker's rule: the current delay carries on, and a bus
  averages no more than 60 km/h over the distance left.

## Anti-goals (a failure even if it works)

- Making GPS ingest slower or less reliable. `/gps/ingest` is live and AirFi retries on errors;
  anything added there must be measured on the fleet fixture and must never make ingest fail.
- Sending position history to phones. Pings must not go into the synced `records` store or `/pull`
  (the `gpsevents` lesson in `test_gpshistory.py`: 42,000 rows made phones re-download for ever).
- Showing a punctuality number built on wrong stop coordinates as if it were true. Stops with no
  or suspect coordinates are shown as "not measured", never as late.
- Writing production data from a laptop. Importing the timetable into production is a command
  handed to Bhuwan, per the repo's CLAUDE.md.

## Constraints

- Garage Saathi's rules (`CLAUDE.md`): UX and UI docs in `docs/v2/plan/` before code; Chrome 109
  floor (no framework, no modern CSS, no emoji); `scripts/predeploy-gate.sh` green before any push;
  commits and pushes only when asked; production writes and deploys are Bhuwan's; no secrets in
  the repo. Delivered as a PR from the fork `harshutxo/garage-saathi`; Bhuwan merges.
- Server: Python standard library only (`sync_server.py` on Vercel, `bom1`, 300 s functions),
  database Turso or Postgres or local sqlite through the existing `db()` helper.
- **Garage Saathi keeps only each bus's latest position** (`gpslive`). `gpsevents` holds safety
  events (overspeed, harsh brake, night, idle), not positions. So position history is new storage.
  (Correction to what Harsh was told on 21 Dec: there is no 30-day GPS history to reuse.)
- Scheduling: the GitHub Actions scheduler (`.github/workflows/ai-jobs.yml`, every 10 minutes,
  `AI_CRON_TOKEN`) is how timed jobs run. Vercel's own cron only pings `/health`.
- Mail: `claim_mail.py` already reads `SMTP_*` settings; the daily report reuses them.

## Approaches considered

1. **Keep the tracker as its own service and link to it from Garage Saathi.** Least change, but
   it still needs a host, a second login and a second database, which is exactly what stopped it
   going live. Rejected.
2. **Copy the whole tracker repo into a folder of Garage Saathi and run it as is.** Keeps every
   file, but its collector polls `/gps/fleet` every minute (Garage Saathi would be polling itself),
   its web board duplicates the app's screens and login, and its sqlite file cannot live on Vercel.
   Rejected.
3. **Port the logic, not the shell (chosen).** The pure parts move into Garage Saathi as server
   modules with their tests: stop detection and prediction (`engine.py`, `geo.py`), the day and
   14-day reports (`report.py`), the daily mail text (`daily.py`), and the timetable import from
   the booking site and the Pickup Master export (`b2c.py`, `pickups.py`, `its.py`). The collector,
   web server, sqlite store, GitHub Pages publisher and Fly config are left behind. Pings come from
   `/gps/ingest` directly; screens are built in the app's own UI.

## The design

### Data

- **Positions** (new): on every accepted `/gps/ingest` event, store `(reg, at, lat, lng, speed)` in
  a new server-only table, outside `records`, never pulled. Proposed: kept 3 days (enough to
  recompute yesterday), results kept for good. Retention is the owner's call (CLAUDE.md), so the
  UX doc asks Bhuwan. The write must not break ingest: if it fails, ingest still
  answers 200 and the failure is logged. Volume to be measured on the 40,000-event fixture before
  claiming it is fine.
- **Timetable** (new): services (ITS RouteTimeID as `service_id`, route name) and their stops
  (sequence, name, kind boarding/dropping, ITS point id, lat, lng, scheduled time, day offset).
  Loaded by an owner-run import, from the same sources as the pilot: the booking site plus the
  Pickup Master export now, the ITS API once its key arrives, plus an overrides file the office
  fills in for missing or wrong coordinates.
- **Bus for each service on each day**: Garage Saathi already has two sources. The gate check
  (the driver picks the service at the gate, with a selfie at the bus) and redPro's assignments
  (`rbassign`). Use them in that order, then the tracker's GPS guess (one bus standing at the origin
  in the hour before departure), shown as a guess for the office to confirm. The office can set or
  correct it by hand. The operator-agents Departures endpoint is no longer needed.
  *Harsh's call (builder check):* the gate check and `rbassign` key on redBus's service id, not
  ITS's RouteTimeID. A small mapping table links them, filled automatically by matching route
  (origin and destination city) and start time, and shown to the owner to confirm. A service with
  no confirmed match falls back to the GPS guess and hand entry. Building it, first check the real
  `rbservices` rows: if redBus's ids or `serviceNo` turn out to equal ITS's, the table is not needed.
  *Harsh's call:* the bus correction is made in the app, by owner or supervisor, from the trip's
  row (one small write, guarded like other owner/supervisor writes). Stop-coordinate overrides stay
  a CSV read by the owner-run import, as in the pilot; there is no coordinate editing screen.
- **Results**: per trip and stop, the measured time, delay, and flags (late, left early, not
  measured, GPS silent). Recomputed for today's trips by the scheduler; final for a day once it is over.

### Jobs

- Every 10 minutes (the existing scheduler): recompute today's open trips from their pings.
- 09:00 IST: build yesterday's report, mail it to the addresses in `BUS_REPORT_TO`, once a day.
- Daily: prune positions older than 3 days.

### Who sees it

Owner and supervisor, the same roles that see GPS history today (`GPS_HISTORY_ROLES`). Whether
anyone else (the crew manager, the office) should see it is Bhuwan's call, asked in the UX doc.

### Screens

Owner and supervisor get "On time now", "Day" and "What to fix" in the app. Which app shell they
live in (Saathi Next, v2, or both, as the insurance tracker did) and where the entry sits is decided
in the UX and UI stages, from the existing screens.

### Settings (Vercel, set by Bhuwan)

`BUS_REPORT_TO` (Mohan ji's and Pawan ji's addresses), the existing `SMTP_*`, and later
`ITS_API_KEY` / `ITS_RELAY_KEY` for the ITS import. The tracker's `GS_AGENT_KEY` (`bus-tracker`
agent) is no longer needed; Bhuwan can remove that entry from `AGENT_KEYS` after go-live.

## Left to the builder

- The exact table shapes, module names and where in `sync_server.py` routes sit.
- How the tracker's tests are adapted to the repo's test style.
- The import command's shape, as long as it can be handed to Bhuwan to run against production.

## Retiring the standalone repo (after merge, not before)

Archive `harshutxo/gps_tracker` with a README note pointing to Garage Saathi; delete the public
`harshutxo/bus-board` repo and its Pages site; destroy the never-deployed Fly app
`mahalaxmi-bus-tracker`. Each is done by Harsh after Bhuwan merges.
