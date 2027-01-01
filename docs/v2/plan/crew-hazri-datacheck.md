# Crew hazri: the data check for Q10 and Q11 (for the owner to run)

Written 2026-12-26 by the backend lead for `crew-hazri-ux.md` §10 ("Before stage 2, the data check for Q10 and Q11")
and §8 Q10, Q11. **The owner runs these, and nobody else.** They are for production: Supabase Postgres, the same database
the server reaches through PgBouncer.

## What they are, and what they cannot do

- Four queries. Each is **one `SELECT`** (a `WITH ... SELECT`). None writes, creates, locks or sets anything.
- They use no temporary table, no prepared statement and no session setting. That way they work the same through
  PgBouncer's transaction pooling as in the Supabase SQL editor.
- They read four tables:
  - `bt_services`, `bt_stops` and `bt_assignments` (the bus timing tables);
  - `records`, only the rows of the stores `buses` and `nightlist`.

  They read no crew record, no name, no phone number and no money. Their output holds registrations, routes, cities,
  times and dates.
- **If you want the database itself to refuse any write**, run each one in psql inside a read-only transaction. Put
  `BEGIN READ ONLY;` before it and `ROLLBACK;` after it. This was checked on a local copy: `DELETE` inside one is
  refused with "cannot execute DELETE in a read-only transaction". The Supabase SQL editor shows the result of the last
  statement, so there run the `SELECT` on its own.
- **Checked here, on a throwaway local Postgres 16 with a made-up fixture of six services, eight runs and five buses.
  Never on production.**
  - Every query ran, and each answer matched the fixture by hand: a 01:30 departure on the 11th falls on the night of
    the 10th, a duplicate bus record counts once, and a deleted bus is left out.
  - One fixture bus held half an emoji in a note. A cast of that whole record to `jsonb` fails ("Unicode low surrogate
    must follow a high surrogate"). That is why these queries read a bus's registration out of the text instead.
  - They were not run through PgBouncer here, and not on the production volume. `bt_assignments` is never pruned, so on
    a long history Q11 may take some seconds. It reads only the dates of one month and the days next to it.

## Q0. What the tables hold (run first)

The date range of the runs and of the night lists. If the night lists start after the month Q11 checks, Q11 can only
say "no list that night".

```sql
SELECT 'bt_assignments' AS what,
       MIN(date) AS first_date, MAX(date) AS last_date,
       COUNT(*) AS rows_all, COUNT(*) FILTER (WHERE reg <> '') AS rows_with_a_bus
FROM bt_assignments
UNION ALL
SELECT 'night lists', MIN(substr(id, 4, 10)), MAX(substr(id, 4, 10)), COUNT(*), NULL
FROM records
WHERE store = 'nightlist' AND id LIKE 'nl-%'
UNION ALL
SELECT 'services (active)', NULL, NULL, COUNT(*), COUNT(*) FILTER (WHERE active = 1)
FROM bt_services;
```

## Q10. Services that leave between 00:00 and 12:00

UX §8 Q10: the night ends at 06:00 IST. A bus that leaves before 06:00 counts on the evening before. A service that
leaves near 06:00 is where the boundary could split one trip's crew across two nights.

- **`departs`** is the first stop's time when the service has stops, else the service's own start, written `HH:MM`.
- **`hazri_night_at_0600`** says which night a departure at that time belongs to.
- **`within_an_hour_of_0600`** flags 05:00 to 06:59.
- The last-30-days columns say whether the service actually runs.

```sql
WITH first_stop AS (
  SELECT DISTINCT ON (service_id) service_id, sched, day
  FROM bt_stops
  ORDER BY service_id, seq
),
svc AS (
  SELECT s.service_id, s.route, s.origin, s.dest, s.active,
         NULLIF(s.start, '') AS start_listed,
         f.sched AS first_stop_time, f.day AS first_stop_day,
         -- 'H:MM' and 'HH:MM' alike, as 'HH:MM', so the text comparisons below are right
         CASE WHEN COALESCE(f.sched, NULLIF(s.start, '')) ~ '^[0-9]{1,2}:[0-9]{2}$'
              THEN lpad(split_part(COALESCE(f.sched, s.start), ':', 1), 2, '0') || ':' ||
                   split_part(COALESCE(f.sched, s.start), ':', 2)
         END AS departs
  FROM bt_services s
  LEFT JOIN first_stop f USING (service_id)
),
last30 AS (
  SELECT service_id,
         COUNT(*) FILTER (WHERE reg <> '') AS trips_last_30_days,
         COUNT(DISTINCT reg) FILTER (WHERE reg <> '') AS buses_last_30_days
  FROM bt_assignments
  WHERE date >= to_char((now() AT TIME ZONE 'Asia/Kolkata')::date - 30, 'YYYY-MM-DD')
  GROUP BY service_id
)
SELECT svc.departs, svc.route, svc.origin, svc.dest,
       CASE svc.active WHEN 1 THEN 'yes' ELSE 'no' END AS active,
       svc.start_listed, svc.first_stop_time, svc.first_stop_day,
       CASE WHEN svc.departs < '06:00' THEN 'the evening before'
            ELSE 'its own date' END AS hazri_night_at_0600,
       (svc.departs >= '05:00' AND svc.departs < '07:00') AS within_an_hour_of_0600,
       COALESCE(last30.trips_last_30_days, 0) AS trips_last_30_days,
       COALESCE(last30.buses_last_30_days, 0) AS buses_last_30_days,
       svc.service_id
FROM svc
LEFT JOIN last30 USING (service_id)
WHERE svc.departs >= '00:00' AND svc.departs < '12:00'
ORDER BY svc.departs, svc.route;
```

**Reading it.**
- No rows with `within_an_hour_of_0600 = true` and recent trips means 06:00 is safe.
- Rows there are the services to talk about before the build ships. Moving the boundary is one constant (UX §8 Q10).

## Q11. Last month: every bus that ran, against that night's list

UX §8 Q11: does tonight's list include a bus running back from the far city on a long route? If it does not, the
hazri proposes that crew Off, with nothing raised.

How the queries decide each case:
- **Which month.** Last calendar month in IST. To check another, change the two dates in `params` (the comment there
  shows how).
- **Which night a run belongs to.** Its date, plus the first stop's day offset, less one when it left before 06:00.
  This is the same 06:00 rule the hazri uses.
- **How a run is matched to a bus.** Its registration is set against each live bus record's `regNo`, normalised as the
  server's `norm_reg` does: capitals, no spaces or dashes, and the district and number padded when a series letter
  separates them.
- **How a bus is matched to the list.** That night's list is the record `nl-<the night's date>`.

The answer for each bus-night is one of:
- **ticked**: on the list as running;
- **marked not running**: on the list, unticked by somebody;
- **not on the list**: the list was set that night, and this bus is not on it, which is what the list sheet saves for
  a bus nobody touched;
- **no list that night**: nobody set the list;
- **registration not in the bus list**: the run's registration matches no live bus (a hired bus, or a typo in one of
  the two places).

`ran_the_night_before` names the routes the same bus ran the night before. `looks_like_a_return` is true when last
night's destination is tonight's origin. That is the shape of a return leg.

### Q11a. The detail, one row per bus per night

```sql
WITH params AS (
  -- The month checked: last calendar month in IST. To check another, replace both lines with dates, e.g.
  --   SELECT DATE '2026-11-01' AS from_night, DATE '2026-11-30' AS to_night
  SELECT date_trunc('month', (now() AT TIME ZONE 'Asia/Kolkata') - INTERVAL '1 month')::date AS from_night,
         (date_trunc('month', (now() AT TIME ZONE 'Asia/Kolkata')) - INTERVAL '1 day')::date AS to_night
),
first_stop AS (
  SELECT DISTINCT ON (service_id) service_id, sched, day
  FROM bt_stops
  ORDER BY service_id, seq
),
svc AS (
  SELECT s.service_id, s.route, s.origin, s.dest,
         COALESCE(f.day, 0) AS first_day,
         CASE WHEN COALESCE(f.sched, NULLIF(s.start, '')) ~ '^[0-9]{1,2}:[0-9]{2}$'
              THEN lpad(split_part(COALESCE(f.sched, s.start), ':', 1), 2, '0') || ':' ||
                   split_part(COALESCE(f.sched, s.start), ':', 2)
         END AS departs
  FROM bt_services s
  LEFT JOIN first_stop f USING (service_id)
),
runs AS (
  -- One row per service a bus ran. Its hazri night: the day it left, less one if it left before 06:00.
  SELECT a.reg, a.service_id, a.source, svc.route, svc.origin, svc.dest, svc.departs,
         (a.date::date + svc.first_day - CASE WHEN svc.departs < '06:00' THEN 1 ELSE 0 END) AS night
  FROM bt_assignments a
  JOIN svc USING (service_id)
  CROSS JOIN params p
  WHERE a.reg <> ''
    AND a.date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    AND a.date >= to_char(p.from_night - 3, 'YYYY-MM-DD')
    AND a.date <= to_char(p.to_night + 1, 'YYYY-MM-DD')
),
bus_raw AS (
  -- Each live bus's registration, read out of the record's text (no cast of the whole record).
  SELECT id AS bus_id,
         upper(regexp_replace(COALESCE(substring(data FROM '"regNo": *"([^"]*)"'), ''), '[ -]', '', 'g')) AS raw
  FROM records
  WHERE store = 'buses' AND data !~ '"_deleted": *true'
),
bus AS (
  -- The server's norm_reg: the district padded to 2 digits and the number to 4, when a series letter separates them.
  SELECT reg, array_agg(bus_id ORDER BY bus_id) AS bus_ids
  FROM (
    SELECT bus_id,
           CASE WHEN m IS NULL THEN raw ELSE m[1] || lpad(m[2], 2, '0') || m[3] || lpad(m[4], 4, '0') END AS reg
    FROM (SELECT bus_id, raw, regexp_match(raw, '^([A-Z]{2})([0-9]{1,2})([A-Z]{1,3})([0-9]{1,4})$') AS m
          FROM bus_raw) x
  ) y
  WHERE reg <> ''
  GROUP BY reg
),
lists AS (
  -- The night lists of the month. Only bus ids, booleans and stamps are in them, so the cast is safe.
  SELECT substr(r.id, 4, 10)::date AS night, (r.data::jsonb) -> 'buses' AS buses
  FROM records r
  CROSS JOIN params p
  WHERE r.store = 'nightlist' AND r.id ~ '^nl-[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    AND substr(r.id, 4, 10) >= to_char(p.from_night - 1, 'YYYY-MM-DD')
    AND substr(r.id, 4, 10) <= to_char(p.to_night, 'YYYY-MM-DD')
),
per_night AS (
  SELECT r.night, r.reg,
         string_agg(DISTINCT r.route, ' + ') AS routes,
         string_agg(DISTINCT r.origin, ' + ') AS origins,
         string_agg(DISTINCT r.source, ' + ') AS sources,
         min(r.departs) AS departs
  FROM runs r
  GROUP BY r.night, r.reg
),
detail AS (
  SELECT n.night, to_char(n.night, 'Dy') AS weekday, n.reg, n.routes, n.departs, n.sources,
         CASE
           WHEN b.bus_ids IS NULL THEN 'registration not in the bus list'
           WHEN l.night IS NULL THEN 'no list that night'
           WHEN EXISTS (SELECT 1 FROM unnest(b.bus_ids) x WHERE l.buses -> x ->> 'running' = 'true') THEN 'ticked'
           WHEN EXISTS (SELECT 1 FROM unnest(b.bus_ids) x WHERE l.buses -> x ->> 'running' = 'false') THEN 'marked not running'
           ELSE 'not on the list'
         END AS list_state,
         prev.routes AS ran_the_night_before,
         COALESCE(prev.dests LIKE '%' || n.origins || '%', false) AS looks_like_a_return
  FROM per_night n
  CROSS JOIN params p
  LEFT JOIN bus b ON b.reg = n.reg
  LEFT JOIN lists l ON l.night = n.night
  LEFT JOIN LATERAL (
    SELECT string_agg(DISTINCT r2.route, ' + ') AS routes, string_agg(DISTINCT r2.dest, ' + ') AS dests
    FROM runs r2
    WHERE r2.reg = n.reg AND r2.night = n.night - 1
  ) prev ON true
  WHERE n.night BETWEEN p.from_night AND p.to_night
)
SELECT * FROM detail ORDER BY night, list_state, reg;
```

### Q11b. The summary

The same reading, counted. This one decides Q11.

```sql
WITH params AS (
  -- The month checked: last calendar month in IST. To check another, replace both lines with dates, e.g.
  --   SELECT DATE '2026-11-01' AS from_night, DATE '2026-11-30' AS to_night
  SELECT date_trunc('month', (now() AT TIME ZONE 'Asia/Kolkata') - INTERVAL '1 month')::date AS from_night,
         (date_trunc('month', (now() AT TIME ZONE 'Asia/Kolkata')) - INTERVAL '1 day')::date AS to_night
),
first_stop AS (
  SELECT DISTINCT ON (service_id) service_id, sched, day
  FROM bt_stops
  ORDER BY service_id, seq
),
svc AS (
  SELECT s.service_id, s.route, s.origin, s.dest,
         COALESCE(f.day, 0) AS first_day,
         CASE WHEN COALESCE(f.sched, NULLIF(s.start, '')) ~ '^[0-9]{1,2}:[0-9]{2}$'
              THEN lpad(split_part(COALESCE(f.sched, s.start), ':', 1), 2, '0') || ':' ||
                   split_part(COALESCE(f.sched, s.start), ':', 2)
         END AS departs
  FROM bt_services s
  LEFT JOIN first_stop f USING (service_id)
),
runs AS (
  -- One row per service a bus ran. Its hazri night: the day it left, less one if it left before 06:00.
  SELECT a.reg, a.service_id, a.source, svc.route, svc.origin, svc.dest, svc.departs,
         (a.date::date + svc.first_day - CASE WHEN svc.departs < '06:00' THEN 1 ELSE 0 END) AS night
  FROM bt_assignments a
  JOIN svc USING (service_id)
  CROSS JOIN params p
  WHERE a.reg <> ''
    AND a.date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    AND a.date >= to_char(p.from_night - 3, 'YYYY-MM-DD')
    AND a.date <= to_char(p.to_night + 1, 'YYYY-MM-DD')
),
bus_raw AS (
  -- Each live bus's registration, read out of the record's text (no cast of the whole record).
  SELECT id AS bus_id,
         upper(regexp_replace(COALESCE(substring(data FROM '"regNo": *"([^"]*)"'), ''), '[ -]', '', 'g')) AS raw
  FROM records
  WHERE store = 'buses' AND data !~ '"_deleted": *true'
),
bus AS (
  -- The server's norm_reg: the district padded to 2 digits and the number to 4, when a series letter separates them.
  SELECT reg, array_agg(bus_id ORDER BY bus_id) AS bus_ids
  FROM (
    SELECT bus_id,
           CASE WHEN m IS NULL THEN raw ELSE m[1] || lpad(m[2], 2, '0') || m[3] || lpad(m[4], 4, '0') END AS reg
    FROM (SELECT bus_id, raw, regexp_match(raw, '^([A-Z]{2})([0-9]{1,2})([A-Z]{1,3})([0-9]{1,4})$') AS m
          FROM bus_raw) x
  ) y
  WHERE reg <> ''
  GROUP BY reg
),
lists AS (
  -- The night lists of the month. Only bus ids, booleans and stamps are in them, so the cast is safe.
  SELECT substr(r.id, 4, 10)::date AS night, (r.data::jsonb) -> 'buses' AS buses
  FROM records r
  CROSS JOIN params p
  WHERE r.store = 'nightlist' AND r.id ~ '^nl-[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    AND substr(r.id, 4, 10) >= to_char(p.from_night - 1, 'YYYY-MM-DD')
    AND substr(r.id, 4, 10) <= to_char(p.to_night, 'YYYY-MM-DD')
),
per_night AS (
  SELECT r.night, r.reg,
         string_agg(DISTINCT r.route, ' + ') AS routes,
         string_agg(DISTINCT r.origin, ' + ') AS origins,
         string_agg(DISTINCT r.source, ' + ') AS sources,
         min(r.departs) AS departs
  FROM runs r
  GROUP BY r.night, r.reg
),
detail AS (
  SELECT n.night, to_char(n.night, 'Dy') AS weekday, n.reg, n.routes, n.departs, n.sources,
         CASE
           WHEN b.bus_ids IS NULL THEN 'registration not in the bus list'
           WHEN l.night IS NULL THEN 'no list that night'
           WHEN EXISTS (SELECT 1 FROM unnest(b.bus_ids) x WHERE l.buses -> x ->> 'running' = 'true') THEN 'ticked'
           WHEN EXISTS (SELECT 1 FROM unnest(b.bus_ids) x WHERE l.buses -> x ->> 'running' = 'false') THEN 'marked not running'
           ELSE 'not on the list'
         END AS list_state,
         prev.routes AS ran_the_night_before,
         COALESCE(prev.dests LIKE '%' || n.origins || '%', false) AS looks_like_a_return
  FROM per_night n
  CROSS JOIN params p
  LEFT JOIN bus b ON b.reg = n.reg
  LEFT JOIN lists l ON l.night = n.night
  LEFT JOIN LATERAL (
    SELECT string_agg(DISTINCT r2.route, ' + ') AS routes, string_agg(DISTINCT r2.dest, ' + ') AS dests
    FROM runs r2
    WHERE r2.reg = n.reg AND r2.night = n.night - 1
  ) prev ON true
  WHERE n.night BETWEEN p.from_night AND p.to_night
)
SELECT list_state,
       (ran_the_night_before IS NOT NULL) AS ran_the_night_before,
       looks_like_a_return,
       COUNT(*) AS bus_nights,
       COUNT(DISTINCT reg) AS buses,
       COUNT(DISTINCT night) AS nights
FROM detail
GROUP BY 1, 2, 3
ORDER BY 1, 2, 3;
```

**Reading it.**
- The row that answers Q11 is `looks_like_a_return = true`:
  - Mostly `ticked`: the office already ticks return nights. The default the build is made on holds (UX §8 Q11, UI
    §19).
  - Mostly `not on the list` or `marked not running`: return nights are not ticked. Either the office starts ticking
    them, or a "bus away on a round trip" rule is designed with you. The rule is one clause in the server's proposal
    function, and one more kind of item to settle (contract §0 point 6).
- A large `no list that night` count means the list is not set every night, and the hazri would ask "Which buses
  ran?" each morning.
- A large `registration not in the bus list` count means the timing tables and the bus list spell registrations
  differently. Tell the backend lead.
- If a query stops with "invalid input syntax for type json", one night-list record holds something the server never
  writes. Nothing was changed by the query. Send the backend lead the error's first line, and leave out the record's
  text.

**What to send back to the thread lead.** The Q11b table, and from Q10 any rows with
`within_an_hour_of_0600 = true` and recent trips. No other output is needed. None of it is secret, but it names the
fleet's routes, so share it only in the thread.
