# The buses' positions to Mahalaxmi OS

Garage Saathi tells Mahalaxmi OS every 2 minutes where our buses are, and once where each stop is. Mahalaxmi OS learns
from it how long each road takes. No screen changes and nobody here sees anything of it.

The contract is in the `mahalaxmi-gds` repo: `docs/tools/bus-track.md` and `docs/tools-api.md`. The code is
`bus_track.py`; the checks are `test_bus_track.py` and, on Postgres, `test_bus_track_pg.py`.

## Switch it on

It is **off** until both of the first two are set. Off, it asks the database nothing, makes no table and sends nothing.

| Setting (Vercel, **Production only**) | Value |
|---|---|
| `MAHALAXMI_OS_URL` | the address of Mahalaxmi OS with `/from/tools` behind it. This repository is public, so it does not stand here |
| `MAHALAXMI_OS_KEY` | the key that `python -m book tool-key garage-saathi` shows once on the Mahalaxmi OS server (`tl_...`) |
| `CRON_SECRET` | any random text of 16 signs or more, for example `openssl rand -hex 32`. Vercel sends it with every call of its timer, and the sender lets in nobody without it |

1. Ask first whether the version of Mahalaxmi OS with `bus_track` is on its server. Before that every message is refused.
2. Set the three, mark them Sensitive, and redeploy. Settings reach the server only with a deployment.
3. Within 4 minutes `/health` shows `busTrack` with `"on": true, "timer": true` and a `lastAnswer`.

The tables (`bt_track_run`, `bt_track_cursor`, `bt_track_out`, `bt_track_stops`) are made and closed to Supabase's web
address by the server itself at its first start with the settings. There is no SQL to run.

The first run starts with the positions of the last 47 hours: about 50 minutes at 20 messages a minute, worked out from
80 buses with one position a minute, not measured on the real fleet.

**Switch it off:** remove `MAHALAXMI_OS_KEY` and redeploy. What was not sent waits; switched on again within 47 hours,
nothing is lost.

## See that it works

- `https://garage-saathi-sync.vercel.app/health`, under `busTrack`: `lastAnswer` (milliseconds) is under 5 minutes old,
  `waiting` 0, `refused` 0, `alarm` null.
- Vercel's log of `/bus/track`: one line a run, such as `bus-track: {"ok": true, "sent": 2, "points": 160, ...}`.
- What Mahalaxmi OS did not take, and why, is in that log. For the stops it is also kept:
  `SELECT * FROM bt_track_stops WHERE why IS NOT NULL`. Once a name is put right over there, delete those rows and they
  are told again within the hour: `DELETE FROM bt_track_stops WHERE why IS NOT NULL`.

## How it runs

Vercel's timer calls `GET /bus/track` every 2 minutes (`vercel.json`). `/gps/ingest` knows nothing of it. A run takes
the turn (one row in the database, so two containers never send at once), and then, one message at a time:

1. sends again what has had no answer and is due,
2. sends the new positions of every other bus, the oldest first, until there are none,
3. once an hour looks whether a stop is new or has moved, and tells those.

A message is stored before it is first sent, and sent again as the same bytes. A bus's place moves on only with an answer
of 200, in the same transaction that takes the message away. While a message is on its way the run holds no connection
and no lock. A run begins nothing after 100 seconds; the next one goes on.

It reads each bus's new positions through the key of `bt_pings` and nothing that was sent before: about 240 rows a run
for 80 buses with 2 new positions each.

## When it breaks

| What happens | What it does | What a person does |
|---|---|---|
| No answer, 429, or 500 and above | The same message after 30 s, 1, 2, 5 and then every 5 minutes. Other buses go on. After an hour: alarm | Look whether Mahalaxmi OS runs |
| 401, 403: the key | Stops. Alarm | Set a new key and redeploy |
| 422, 413 or another refusal | That message is never sent again, its buses wait, the others go on. Alarm | Fix the program. Each new deployment tries those buses once more |
| 409: a used number | The same positions go under a new number 2 minutes later. Alarm | Look why, if it comes again |
| The timer does not come in (`"timer": false`) | Nothing is sent | Set `CRON_SECRET`, redeploy |
| The run is killed half way | Within 4 minutes another run sends the same message again | Nothing |
| Down for more than 47 hours | Older positions are given up | Nothing |

An alarm is a line `ALARM` in the log and `alarm` in `/health`. For its first hour it also fails the GitHub check
"Health", which mails the repository's owner; after that it stays in `/health` until it is put right.

A retry can come up to 2 minutes later than its time, because a run comes every 2 minutes. Never sooner.

## What does not arrive

- A position that reaches us after a later one of the same bus was sent. The contract moves on by time, so an older one
  is never looked for. It happens when the tracker company sends a failed batch again after the next one.
- A position with a time ahead of our clock waits until that time has come.
- A device that sends a name of more than 20 signs instead of a number plate.
- Positions that `/bus/tick` has deleted already. It keeps `BUS_PING_DAYS` days, 3 unless set; below 2, a break of two
  days loses some.

## Stops: nothing to tell until the timetable is loaded

`stop_where` reads `bt_stops`, which only `scripts/bustime-import.py` fills, started by hand by whoever has the production
`DATABASE_URL`. It takes the services, stops and times from mahalaxmibus.in, and the coordinates from the Pickup Master
export of ITS (office.mahalaxmibus.in, Company, Pickup Master, export as CSV; the columns `City Name`, `Pickup Name`,
`Latitude`, `Longitude`). Coordinates that are missing there go into a second CSV, `point_id,name,lat,lng,skip`:

```
python3 scripts/bustime-import.py check  --source site --pickups pickup-master.csv --cache services.json --out points.csv
python3 scripts/bustime-import.py import --source site --pickups pickup-master.csv --cache services.json --overrides stop-coords.csv
```

`check` needs no database and shows what is missing. `import` leaves out stops without coordinates and services with
fewer than two stops that have them, so the place told for a town is its first one **that has coordinates**, not always
its first. The sender notices a new timetable within an hour.
