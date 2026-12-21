# Bus timing — is every bus reaching every stop on time, and what do we fix

**Stage 1 (UX) of `docs/v2/PIPELINE.md`. Slug: `bus-timing`.**
Written 2026-12-21. Input: the approved design `docs/superpowers/specs/2026-12-21-bus-timing-design.md` and
Bhuwan's request of 8 Dec 2026: make every bus reach every stop at the scheduled time, "like IndiGo" — a number
measured every day, and a list of what to fix when it is missed. The behaviour comes from the standalone tracker
piloted on Jaipur to Varanasi on 11-12 Dec (`harshutxo/gps_tracker`), which is being moved into Garage Saathi.

**Status: cleared for stage 2 by Harsh, 21 Dec 2026, with the owner's questions open.** Harsh chose to send the
docs and the code to Bhuwan together in one PR. The code is built with the defaults written in the last section
("Owner's questions"); each is a one-line change if Bhuwan answers differently.

---

## 1. The job

**The owner (Bhuwan)**, at his desk or on his phone, wants one answer each morning: *did our buses leave and
arrive on time yesterday, and is it getting better?* Once a week or so he wants the second answer: *which stops
are late again and again, and is that the timetable's fault or the road's?*

**The supervisor**, during the evening departures and the night, wants to know *which bus is running late right
now, and when will it reach its next stop* — so that a phone call to a driver, or to passengers waiting at a
stop, happens before the complaint does.

**Mohan ji and Pawan ji** (operations) do not open the app for this. They get yesterday's report in their mail at
09:00 IST and act on the late stops it names.

## 2. What they do today

- **In Garage Saathi: no measured punctuality per service.** The app knows each bus's latest position
  (`gpslive`, fed by AirFi through `/gps/ingest`) and shows it on the live map and the track screen
  (`inventory/01-screens-and-nav.md`, `livemap` / `track`), but it keeps no position history and has no
  timetable. The one thing close to it is the per-bus Route sheet and its `triplog` (see section 2a), which only
  sees a stop when someone happens to have the app open.
- **The standalone tracker** answered it on three pages — Live board (`/`), Day report (`/day`), What to fix
  (`/fix`) — plus a fourth page, `/buses`, to say which bus ran which trip. It ran on a laptop for the pilot and
  never went live: it needs its own host and its own login, and nobody agreed to either.
- UNKNOWN: how the owner and supervisor find out about a late bus today (phone calls from the driver, from
  passengers, redBus complaints?). Ask Bhuwan; it sets the baseline for section 7.

## 2a. How this relates to the existing Route sheet and `triplog`

Garage Saathi already has a per-bus **Route**: the `routes` store, stops entered by hand with a go-time each
(capability `manageRoutes`, `next/sheets/routes.js`, spec `saathi-next-owner-yes-ux.md` R1). Arrivals at those
stops are logged in the `triplog` store by `captureArrivals()` in `app.js`, but only when some device happens to
read that bus's live position while the app is open; the Route sheet shows "% on time over 30 days" from it.

Bus timing is a different measurement:

| | Route sheet + `triplog` (exists) | Bus timing (this build) |
|---|---|---|
| Unit | one **bus** | one **ITS service** (a scheduled trip), whichever bus runs it that day |
| Stops and times | typed in by hand per bus | the ITS timetable, loaded by an owner-run import |
| Arrivals seen | only while some phone or PC has the app open and reads the bus | every GPS ping, on the server, whether anyone is looking or not |
| Where computed | in the browser | on the server, every 10 minutes |

**In this build the Route sheet and `triplog` are left untouched** — same screens, same data, same figure. The two
are not merged and bus timing does not read from them. Whether to retire them later is the owner's question (d).

## 3. The flow

**A. Owner, morning, "how did yesterday go?"**
1. Opens the Fleet tab, Buses segment. At the top is one row: "On time", with yesterday's on-time departure
   figure. (Exact placement is stage 2's; the decision here is that it lives with the buses, not in a new tab.)
2. Taps it. The bus-timing screen opens on **Day**, showing yesterday.
3. Reads the headline figures and the list of trips, worst first. Taps a trip to see its stops one by one.
4. Can step to another date. Nothing is written.

**B. Supervisor, night, "who is late right now?"**
1. Same entry row; the screen opens on **On time now** when trips are running (otherwise on **Day**).
2. Sees every bus on a trip, the late ones first. Taps one to see its stops: done, and expected.
3. If the bus on a trip is wrong or missing, corrects it from that trip's row (flow D).

**C. Owner, weekly, "what do I fix?"**
1. Opens the screen, switches to **What to fix**.
2. Reads the stops late on most days, each with its suggested action: a new timetable time, or "operations".
3. Reads the legs where buses lose time. Changes to the timetable itself are made in ITS, not here.
4. At the bottom, confirms any redBus-to-ITS service matches waiting to be confirmed (flow E).

**D. Correcting the bus on a trip (owner or supervisor)**
1. On a trip row the bus is shown with where it came from: *office*, *gate check*, *redBus*, or *GPS guess* (one
   bus seen standing at the origin in the hour before departure — shown as a guess to confirm).
2. They pick the right bus (or "no bus" to clear it).
3. The system writes one office assignment for that date and service; office beats every other source. The trip
   is re-measured from that bus's positions at the next recompute (within 10 minutes).

**E. Confirming service matches (owner or supervisor)**
1. The gate check and redBus know a service by redBus's id; the timetable knows it by ITS's id. The system
   proposes matches by origin city, destination city and start time (within 15 minutes, one candidate only).
2. Each proposed match is listed: redBus service, ITS service, route, start time. They confirm or reject it.
3. Until a match is confirmed, that service's bus comes only from the GPS guess or a hand correction.

**F. The daily mail (nobody does anything)**
At 09:00 IST, once a day, the server mails yesterday's report to Mohan ji and Pawan ji (addresses in the
`BUS_REPORT_TO` setting): on-time departures and arrivals, every late or early trip with its worst stop, trips with
no bus or no GPS, and the stops late on most of the last 14 days with what to do about each.

## 4. Screens

One screen, three views. Each view answers one question.

| Screen / view | The job it serves | Role | What must be on it | What must NOT be on it |
|---|---|---|---|---|
| **Entry row** (top of Fleet › Buses) | "Is there anything about timing I should look at?" | owner, supervisor | Yesterday's on-time departure figure, or "running late now: N" when trips are running | Anything for roles without the capability (the row is not drawn at all) |
| **On time now** | "Which bus is late right now, and when will it reach its next stop?" | owner, supervisor | One row per trip running or about to depart: departure time, route, bus (and its source), now — *not departed*, *on time*, *running N min late*, *GPS silent* (no position for 15 min), *no bus* —, next stop and its expected time, when the GPS last reported. When the figures were last computed. Tap → the trip's stops | A map. Positions as coordinates. Any guess presented as fact (a GPS-guessed bus is marked as a guess) |
| **Day** | "Did yesterday's (or that day's) trips run on time?" | owner, supervisor | Date. Headline: on-time departures %, on-time arrivals %, all stops on time %, within 15 minutes % (the airline figure), each with "of N trips measured". How many trips were left out and why (no bus, no GPS). Trip rows: departure time, route, bus, departure result, arrival result, stops on time "x of y measured", worst stop. Tap → stops | A percentage that silently counts unmeasured trips or stops. A 0 % where nothing was measured (a dash instead) |
| **What to fix** (last 14 days) | "Which stops and legs are late again and again, and is it the timetable or the road?" | owner, supervisor | Stops late on most days (late on at least 60% of at least 3 measured days): service, stop, late days of days measured, median delay, spread, scheduled time, and the action — *suggested new time* when the delay is steady, *operations* when it varies. Legs: service, from, to, days, scheduled minutes, actual median, gap. Service matches waiting to be confirmed | A timetable editor. A stop-coordinate editor (coordinates stay a CSV, read by the owner-run import) |
| **Trip stops** (opens from a trip row in Now or Day) | "Where exactly did this trip lose time?" | owner, supervisor | Each stop in order: scheduled, arrived, left, result (*on time*, *N min late*, *left N min early* at a boarding stop, *not measured*, *no GPS at stop*, *not yet*, expected time if still to come). The bus correction (flow D) | Leaving a dropping point early flagged as a fault (nobody waits there) |

**What a "result" means** (from the tracker, unchanged): on time is within 5 minutes of the scheduled time. At the
origin the departure is measured; at every other stop the arrival. Leaving a boarding stop more than 2 minutes
early is flagged separately, because passengers who came on time miss the bus. A bus "reaches" a stop when it
comes within 300 m of it. Predictions assume today's delay carries on and the bus averages no more than 60 km/h
over the distance left; there is no traffic model.

**Not measured, never late.** A stop with no coordinates, or with coordinates the import marked suspect, is shown
as *not measured*. It is left out of every percentage and never shown as late. A stop the bus should have passed
but no GPS ping came near is shown as *no GPS at stop* — not late — because when it happens on trip after trip it
almost always means the stop's coordinates are wrong.

**No bus, no GPS: left out.** A trip with no bus known (*no bus*) or a bus with no positions at all (*no GPS*,
e.g. a bus on Geo Track, Intangles or BlackBuck, whose GPS does not reach Garage Saathi) is listed, so the gap is
visible, but excluded from all on-time percentages and never counted late. The headline says how many were left
out.

## 5. Dropped

| From the standalone tracker / today | Why it is not carried forward |
|---|---|
| The tracker's own web board, its login (`BUSTRACK_TOKEN`, basic auth) and its host | Garage Saathi already has the logins and roles; a second login is what stopped the tracker going live |
| The `/buses` page ("which bus runs which trip") | Replaced by the correction on the trip row (flow D). A separate page for it would be a fourth view nobody opens |
| The collector polling `/gps/fleet` every minute, and the `bus-tracker` agent key | Positions are now kept as they arrive at `/gps/ingest`; the app would otherwise be polling itself. Bhuwan can remove the key after go-live |
| The operator-agents Departures endpoint (`departures-sync`) | The gate check and redBus assignments already in Garage Saathi give the bus; the endpoint is no longer needed |
| The public `bus-board` GitHub Pages site | Punctuality and bus numbers on a public page; the app is the only place it is shown |
| Keeping raw positions 60 days (`prune --days 60`) | Positions are kept 3 days by default (owner's question a); results are kept for good, which is all the reports need |
| A screen to edit stop coordinates | Stays a CSV read by the owner-run import, as in the pilot. A coordinate editor is a big screen for a job done a few times a year |
| Live alerts (WhatsApp to Pawan ji when a bus is projected 15+ minutes late) | Bhuwan's 9 Dec answer: only after two weeks of real data. Not in this build |
| A map of buses | The live-map plan (`docs/v2/plan/live-map-ux.md`) is a separate, still-open question to Bhuwan. This feature is lists and numbers; it does not answer or reopen that plan |
| Buses on other GPS providers | Only buses whose GPS reaches Garage Saathi (AirFi today) can be measured; the rest show as *no GPS* |
| Merging with the per-bus Route sheet and `triplog` | Different unit (bus vs service) and source (hand-typed vs ITS timetable); left as they are (section 2a, owner's question d) |
| Visibility for crew manager, office, mechanics, drivers | Not in this build (owner's question b) |

## 6. Edge cases that matter here

- **Wrong stop coordinates.** Shown as *not measured* (no or suspect coordinates) or *no GPS at stop*; never as
  late, never in a percentage. The headline counts how many stops were not measured, so a bad import is visible.
- **A trip past midnight.** Stops after midnight belong to the departure date's trip and that date's Day report.
- **Duplicate or out-of-order pings from AirFi.** Stored once; a trip's result is the same whatever order they came.
- **The same bus written two ways** (`RJ14 PA 1023`, `RJ14PA1023`) by AirFi, the gate and redBus: one bus.
- **Two buses standing at the origin.** No GPS guess; the trip shows *no bus* until someone corrects it.
- **Two people correcting the same trip.** The last correction wins; the row shows the bus and its source as saved.
- **The figures are up to 10 minutes old.** They are recomputed every 10 minutes by the scheduler; the screen says
  when they were last computed, so "running 12 min late" is never read as this second's truth.
- **Saving a position fails.** GPS ingest must still succeed; bus timing loses those pings, nothing else breaks.
- **No connection.** The screen needs the server; it says it could not load and offers to try again. Nothing is
  kept on the phone, and positions are never synced to phones.
- **Mail settings empty** (`BUS_REPORT_TO` not set). No mail is sent, nothing errors; the scheduler's answer says
  why. The mail is sent once a day even if the scheduler runs twice after 09:00, and at the first run after 09:00
  if it runs late.
- **A role that must not see it.** Mechanic, store, driver, conductor, crew manager and office get no entry row and
  are refused by the server (deny by default).
- **Two "on time" figures for one bus.** The Route sheet's 30-day figure (per bus, hand-typed stops, partial
  arrivals) and bus timing's figures (per service, ITS timetable, every ping) can disagree. They measure different
  things; neither screen links to or quotes the other in this build.
- **The slowest office PC.** Each view is one list for one day (or 14 days, summarised by the server); nothing is
  computed in the browser. UNKNOWN: how many services run on a typical day once the full timetable is imported —
  stage 2 should size the lists from that number.

## 7. How we will know it worked

- **The mail arrives:** 14 of the first 14 mornings, at or shortly after 09:00 IST (read from the reports-sent log).
- **Trips measured:** share of scheduled trips with a bus and GPS, read from Day's "of N measured". Rising over the
  first two weeks as service matches are confirmed; the gap that remains is the non-AirFi buses.
- **Stops measured:** count of *not measured* and *no GPS at stop* stops falling as the coordinates CSV is fixed.
- **Used:** how many times owner and supervisor opened it in a week (the existing "who opened what" view).
- **The point of it:** on-time departure % and within-15-minutes % week over week, and the number of stops on
  "What to fix" going down. This is the IndiGo number Bhuwan asked for.
- **Retired:** after merge, the standalone repo is archived and the public board and Fly app are deleted — 0
  separate hosts, 0 separate logins.

## Owner's questions

The code in this PR is built with the default shown for each. Each is easy to change; Bhuwan, please confirm or
correct.

| | Question | Default the build uses |
|---|---|---|
| **(a)** | How long to keep each bus's raw GPS positions? Results (measured times, delays) are kept for good either way. | **3 days** (enough to recompute yesterday). Setting `BUS_PING_DAYS`, default 3. |
| **(b)** | Who may see bus timing? | **Owner and supervisor only** — the same roles that see GPS history today. Crew manager, office and everyone else: no. (Capability `busTiming`; server list `BUS_TIMING_ROLES`.) |
| **(c)** | The redBus-to-ITS service matches: are the proposed pairs right? | **Proposed automatically** (same origin, destination, start within 15 min, one candidate only) **and used only once confirmed** by owner or supervisor in "What to fix". Unconfirmed services fall back to the GPS guess or a hand correction. |
| **(d)** | Once bus timing has run for a while, retire the per-bus Route sheet and its `triplog` "% on time"? | **Keep both, untouched.** Nothing in this build changes, reads or hides them. |
