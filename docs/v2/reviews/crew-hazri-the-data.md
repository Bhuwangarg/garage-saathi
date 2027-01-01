# Crew hazri: review, the data

**Verdict: FIX FIRST, for one thing (the-data-1).** A gate check that first reaches the server after 06:00 is filed
under the next night. That evening Tonight treats it as the bus's check, so the bus cannot get its own check through
the app, and two stored nights read the wrong gate reading. At `99f77c3` the same check was not counted as tonight's.
Apart from that, the data holds under every race I could build. Storing a night is race-free and idempotent across
processes on Postgres. Nothing is lost when a month close races a late mark, or when a mark comes in after its night
ended. No server data is ever deleted. A quiet poll costs exactly what it cost before this branch. Nothing I found
shows data to the wrong role or loses a write that reports `applied`.

One lens only: the data. Branch `claude/project-thread-knaref`, tip `894f63b`, 27 Dec 2026. Reviewed against
`crew-hazri-ux.md`, `-ui.md`, `-contract.md` and `-assembly.md`. Read-only on source. I broke code only in throwaway
copies of the tree, made with `git archive` in the session scratchpad. At the end `git status` showed nothing of mine.
No production anything was touched.

**The database.** I used a throwaway Postgres 16.16 cluster on 127.0.0.1:47321, with trust auth, UTF8 and
`C.UTF-8`. It was stopped and its directory deleted afterwards. It lived in a `mktemp -d /tmp/gs-thedata-pg.*` directory
because the `postgres` user cannot traverse the scratchpad (`/tmp/claude-0` is mode 0700). The harness is
`seed.py`, `racer.py` and the scripts beside them, in
`/tmp/claude-0/-home-user/0838ea12-bdbd-5caf-b888-e77b69fd450c/scratchpad/thedata/work/`. That is session scratch,
not committed, and it may be cleared. Each racer is its own process with its own connection pool, its own `_lock` and
its own `_hazri_memo`, as a Vercel instance is. All racers start on a shared wall-clock instant, and the server clock
(`S.now_ms`) is pinned per process.

---

## Findings, most costly first

### the-data-1 (must-fix): a gate check first received after 06:00 is filed under the next night, and Tonight treats it as that night's check

`hazri_close.py:39` stamps `night = night_of(server now)` at the first write the server accepts.
`next/screens/tonight.js:219` takes a check whose `night` is tonight as the bus's check "in ANY status", and never
starts a second one.

**Constructed.** The scripts are `work/latecheck.py` (SQLite; the stamp does not depend on the database) and
`work/latecheck_tonight.js` (node, the real `tonight.js` and `hazri.js`).
1. A supervisor runs bus b1's check at 21:00 IST on 26 Dec, with the phone's clock correct, and passes it. The
   record first reaches the server at 07:00 on 27 Dec. The push gets `applied: 1`, and the server stores
   `night: "2026-12-27"` and `date: "2026-12-26"`.
2. `hn-2026-12-26` (stored at 07:00 by that same push, before the record) has b1 `counted: "end"` and no checks. The
   check that night is missing.
3. `hn-2026-12-27` (stored at 06:01 on the 28th) has b1 `counted: "gate"` and `checkId: "g-late"`. A reading from
   the evening before, with its board read at 07:00 on the 27th, counts as the 27th's.
4. `Tonight.currentCheck([that check], 'b1', 27 Dec 20:00 IST)` returns `g-late (released, started
   2026-12-26T21:00)`. The rule it replaced (date equals today, or started under 20 hours ago) returns `null` for the
   same check.

**How it happens on the floor.** The server expects checks to arrive late. `_gate_step` (`sync_server.py:3988`) says
a check "run with no signal" may first arrive as sent or passed. A check also arrives late when it was refused and
sent again from Profile's refused list the next day. A retry is a first receipt, so it gets the next night. For
example, the check was refused with "that driver is not crewed to this bus" because the board moved while the sheet
was open. A phone that went dark after the selfie upload does the same.

**Cost.** On the next evening Tonight shows b1 as already released and opens that old check instead of a new one. The
bus's departure checklist for that night cannot be done through the app. The hazri is wrong on two nights: the night
the bus really went has no gate reading, and the next night has one whose crew were read at 07:00 that morning. That
can mark crew On duty, or raise `offlist:`/`two:` items, against the wrong night. These marks feed salary.
`test_next_floor.js:372-373` and `test_next_hazri_tonight.js:129` assert "the stamp is over the phone's clock", so the
gate stays green. The contract (§8) and UX §10 thought about phones with a wrong clock, not checks that arrive late.

Fixing this needs a decision, and it is not mine. One option: take the night from `startedAt` when it lies between
receipt minus some hours and receipt plus 5 minutes (the clock guard already refuses more than 5 minutes ahead), and
from the receipt otherwise. Another option: keep the stamp, and have Tonight ignore a check whose `startedAt` falls in
an earlier night.

### the-data-2 (should-fix): an earlier `HAZRI_FIRST_NIGHT` leaves nights unstored for good while /health says all is well

`hazri_close.py:52` (`due_nights`) and `:128` (`health`) both start from `max(first, last stored + 1)`. The first night
comes from the env before `sys` (`sync_server.py:7713`). Contract §2 and §14 offer `HAZRI_FIRST_NIGHT` to the owner
"if he wants another start".

**Constructed on Postgres.**
1. `sys` holds `2026-11-25`, and nights 25 to 30 Nov are stored.
2. The env is set to `HAZRI_FIRST_NIGHT=2026-11-20`, with server time 1 Dec 10:00 IST.
3. A pull stores nothing. The records are still `hn-2026-11-25` to `hn-2026-11-30`.
4. `_hazri_health()`, which is what `/health` returns under `hazri`, answers `{"first": "2026-11-20", "last": "2026-11-30", "behind": 0, "ok": true}`.
5. `POST /hazri/close {"month": "2026-11"}` answers **409 `not_stored`**, and keeps answering it. Nights 20 to 24
   are before the last stored night, so nothing ever stores them.

The other direction is also a dead end. With the env set to `2027-01-01` after December's nights were stored, an
answer for 28 Dec is refused ("the hazri began on 2027-01-01") and Close for December answers 409 `not_stored`, with 6
stored December nights on the server.

**Cost.** The owner cannot close the month he pays salaries from. The health check that should have told somebody says
ok. Either restrict the knob to before the first request (and say so in the contract), or have `due_nights` and
`health` walk from `first` rather than from the last stored night.

### the-data-3 (should-fix): no committed check fails when the night's store loses its lock

The only thing that makes two instances' stores race-free is `_base_rev(self)` in `_HazriSrc.last_stored`
(`sync_server.py:7663-7664`). In a throwaway copy I replaced it with a plain `SELECT MAX(rev)`, with no advisory lock.
`test_hazri_close.py`, `test_hazri_server.py`, `test_hazri_month.py` and **`test_hazri_pg.py` on Postgres** all stayed
green.

The mutant does break. A process stores seven nights while another server writer (any `_base_rev` + `_upsert_record`
caller, for example GPS ingest) commits once. The result is **rev 14 held by both `gpsevents/g-w1` and
`hazri/hn-2026-12-20`**: 21 rows, 20 distinct revs. That is the server-bugs D4 shape: a phone whose cursor passed 14
on the first row never gets the second. The real tip, same race, same timing: the writer waits 533 ms for the lock, and
21 rows have 21 distinct revs.

**Cost.** The race-freedom the contract promises (§9, §12) rests on one line that no check covers. The harness that
shows it is in the scratchpad (`racer.py` actions `pull` and `write`, with `RACE_SLOW`). The check that is missing is
two processes against `GS_TEST_PG`.

### the-data-4 (nit): a mark stamped before 06:00 by one instance and committed after another instance stored the night is never counted

The guard (`hazri_rules.py:557`) and `build_night` (`hazri_close.py:72`) agree on `receivedAt < night_end`. Writes are
serialized by the advisory lock. On one clock the two cannot disagree. Across instances whose clocks differ, they can.

**Constructed on Postgres, 1 ms apart.** Instance C, at 06:00:00.000, stores night 26. Then instance D, at
05:59:59.999, pushes `absent` for d-arun on night 26. The push gets `applied: 1`, and the stored entry has
`receivedAt` 1 ms before the end and no `late`. `settle` over the stored records gives `duty` (rests `end`), items
`[]`, open 0. The mark is not in the stored night, is not late, has no reason and no item, so nothing ever reads it.

It also happened unforced once in the four-way first-night race, whose clocks were pinned 1 ms apart (trial 2):
`hz-2026-12-26-dddd2` rev 11 after `hn-2026-12-26` rev 9.

**Cost.** One person's mark silently does not count. It needs a write inside the few milliseconds of clock skew
between two instances right at 06:00, so it is unlikely. A cheap guard: in `guard_entry`, treat `now < end` as ended
when `read("night", night)` already exists.

### the-data-5 (nit): every gate-check decision now writes a "Board at" line into the owner's change log

`_CL_SKIP_KEYS` (`sync_server.py:7280`) does not hold the four gate stamps. `stamp_gate` restamps `boardAt`, and
`board` when the seats moved, on every status change.

**Constructed** (`work/cl_gate.py`). A check goes awaiting, then the owner approves it 10 minutes later. The change
log fields are
`{"boardAt":[1798313400000,1798314000000],"decision":...,"pastDecisions":...,"status":["awaiting","approved"]}`.
`changelog.js` draws an unknown key ending in `At` as a date ("Board at"), so every go or hold carries a line nobody
made.

**Cost.** Noise in the log the owner reads for who-changed-what. Nothing is lost.

---

## What I checked and found holding

**Storing a night, two or more instances at once (Postgres, separate processes).**
- **Two `/pull` paths.** Seven nights were due, and each `build_night` was slowed by 0.2 s to widen the window. Result:
  exactly one `hn-` per night (`hn-2026-12-20` to `-26`, revs 14 to 20). 20 rows had 20 distinct revs. The second
  process waited 1.43 s on the lock, then found everything stored.
- **A pull, two pushes and a Close at once.** One `hn-` per night. Both marks were applied. Close answered 409
  `not_ended` (December was running). 22 rows had 22 distinct revs.

**The first night (`sys hazriFirstNight`).** Four trials of four processes at once: pull and push at 05:59:59.999,
pull and push at 06:00:00.000, with no row and no env. Every trial left one value in `sys` (`2026-12-26` three times,
`2026-12-27` once), with no deadlock and no error. The nights stored were consistent with the value that won. Where
`2026-12-27` won, the push for the 26th was refused by name ("the hazri began on 2026-12-27"); nothing was taken
silently. The pull path only inserts `sys` when `due < first`, and so never waits for the advisory lock holding a
`sys` row. The push path takes the lock first. I found no lock-order cycle.

**Month close racing a late mark.** Ten trials, two processes, server time 1 Dec 10:00 IST. The mark was `absent`,
made on 28 Nov before its end and sent late.
- **Push first (6 trials):** Close answered 409 `items_open` `[{"date":"2026-11-28","n":1}]`.
- **Close first, the push 2 to 10 ms behind (4 trials):** `hm-2026-11` was written, and the mark was stored with
  `afterClose: true`, for the owner.

Neither order lost the mark or closed over it.

**A mark made offline for a night that ended meanwhile.** `absent` made at 23:00 and sent at 07:00 is accepted with
`late: true` and raises `late:hz-2026-12-26-off1` (open 1). A `clear` made at 05:50 and sent at 07:00 is refused
("a night that has ended takes one of the four marks"), as contract §5 #11 says, and lands on the refused list. On
one clock, 05:59:59.999 against 06:00:00.000 is consistent: the guard, `build_night` and `propose_night` all compare
`receivedAt < night_end`, under the writers' lock (see the-data-4 for two clocks).

**Marks kept for good.**
- There is no `DELETE FROM records` in `sync_server.py`.
- The guard refuses a change or a delete of an `hz-` for every role, the owner included (`hazri_rules.py:520-530`).
  `hn-` and `hm-` are refused to all.
- The 70-night window is a `WHERE` in `pull()` plus an id test in `redact_for`. It filters what is sent and never
  writes.
- The device's 100-night prune is a raw IndexedDB `delete` in `v2/db.js` `pruneBefore` (1407-1427). It never goes
  through the outbox, so nothing reaches the server.
- A mark written on the phone carries no `at` until it is pulled back, so prune falls back to its `updatedAt` (now).
  An unsent mark cannot be pruned.
- The only path past the guard is `/admin/import` (owner, `IMPORT_TOKEN`, refuses a non-empty database unless
  `force`). It is as it was.

**Gate-check stamps.**
- **Put back before the replay test and the guard.** In a copy, I removed `restore_gate_stamps` from push.
  `test_hazri_server.py` and `test_push_base_fields.py` went red. That check works.
- **Checks from before this build.** They keep no `night`. They gain `board`/`boardAt` only on a status change.
  Tonight and `build_night` fall back to the night of `startedAt`.
- **A phone 10 minutes slow.** Its whole-record second save (no `base`/`touched`, as v1 sends) still lands, at the tip
  as at `99f77c3`, although the first save is now stamped at server time.

**A quiet poll pays nothing new (Postgres, statements and rows counted at `_PgConn._run`).** The fixture was 64,239
rows, including 40,000 GPS events and 365 stored nights.

| What | `99f77c3` | Tip |
|---|---|---|
| A crew manager's poll with nothing new, in a warm container | 2 statements, 1 row, 5 bytes | The same 2 statements, 1 row, 5 bytes |
| `only=hazri` | 2 statements | 2 statements |
| A driver's poll | 4 statements | 4 statements |
| The first poll of a fresh container | 2 statements | 2 + 4 (`SAVEPOINT`, the `sys` row, one primary-key row, `RELEASE`), 2 more rows, once per container per day |
| A push of an unrelated record | | No hazri statement |

`test_read_traffic.py` is green on SQLite and on Postgres. It covers the background jobs, not `/pull`, which is why I
counted the poll myself.

**Storing a night, timed on Postgres.** Local socket, not Supabase over a network. The data was a year behind it:
25,477 rows, of which 20,130 were gate checks and 366 night lists, plus 164 crew with 20 KB inline photos. Fastest
37.3 ms, median 45.4 ms, over five runs. The `hn-` record is 29.6 KB. This time is held under the writers' lock, once a
day (up to 7 nights after an outage). The assembly's 11.8 ms was SQLite.

**Suites, run here.**
- `test_hazri_pg.py`: 27 checks, green on my cluster.
- `test_hazri_close`, `_month`, `_rules`, `_server`, `_perms`, `test_pullscope`, `test_readscope`,
  `test_push_base_fields`, `test_pg_live`, `test_odd_values`, `test_sent_again`, `test_hazri_device_store.js`: green.

A trap for whoever runs the Postgres suites next: a cluster made by `initdb` under a `POSIX` locale is `SQL_ASCII`. On
it psycopg returns `bytes`, and `test_hazri_pg.py` fails 20 checks for no reason in the code. Use `-E UTF8`.

---

## What I could not check, and why

- **Supabase over a network.** Its latency under the writers' lock, and its collation. Under `en_US` the `id LIKE
  'hn-%'` reads cannot use the primary key as a range; the hazri store is small, but I did not measure it there.
- **Real clock skew between Vercel instances.** It decides how often the-data-4 can happen. I cannot measure it.
- **Tonight drawn in Chrome 109 with the late check of the-data-1.** I built the model's answer in node with the real
  files, but not the screen, so I do not know what time it prints beside the old check.
- **The 80,700-row fleet fixture.** I did not use it for the night-store timing. My fixture is described above.
- **Two things I read in the code but did not build end to end, so they are not findings:**
  - A device draws a night it still holds (70 to 100 nights old) from its own store, while entries and `hm-` written
    after that night left the send window never reach it (`hazri.js:487-488`). For a whole month view that band lasts
    about a day per month.
  - A refused (quarantined) `hz-` stays in the phone's store and the hazri model counts it. `unsentIds` reads
    `pendingIds`, which excludes the quarantine, so the person row shows no "not sent". The person is told through
    the refused list.
