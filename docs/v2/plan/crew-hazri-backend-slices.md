# Crew hazri: the backend cut

Stage 3, server and sync side. The contract is `crew-hazri-contract.md` (published 2026-12-26, before any code). The
owner's read-only data check is `crew-hazri-datacheck.md`. Nobody but the owner runs it.

Six slices. No two list the same file. Auth and read scope (H0), the store's shape and rules (H1), and the store on
the device (H2) are order 0. Nothing here has been dispatched by the backend lead: the workflow dispatches from this
cut.

| Id | Order | Slice | Files it owns (nobody else edits these for this feature) | Its check (must go red when the slice is broken) | Verdict |
|---|---|---|---|---|---|
| H0 | 0 | Auth and read scope | `v2_perms.py`, `v2/caps.js`, `test_v2_router.js`, `test_readscope.py`, `test_pullscope.py`, `test_hazri_perms.py` (new) | `test_hazri_perms.py`: an office, store, mechanic, driver or conductor `pull()` receives no `hazri` record and the SQL skips the store. Widen `STORE_READ_ROLES["hazri"]` and it goes red | not dispatched |
| H1 | 0 | The store's shape and every rule | `hazri_rules.py` (new), `test_hazri_rules.py` (new), `hazri_vectors.json` (new), `test_hazri_seats_parity.js` (new) | `test_hazri_rules.py`: the UX §10 rule vectors, every refusal word for word, `kept` equal to `kept_sql`. Drop the `over` filter in `heads` and "taken off, then seated" goes red | not dispatched |
| H2 | 0 | The store on the device, and the two client calls (**needs the thread lead's yes**, contract §16) | `v2/db.js`, `v2/sync.js`, `v2/cache.js`, `test_v2_insurance_db.js`, `test_v2_outside_db.js`, `test_v2_boot.js`, `test_v2_own_state.js`, `test_hazri_device_store.js` (new) | `test_hazri_device_store.js`: a device at v31 opens at v32 with a `hazri` store and keeps its rows; a `hz-` entry goes out in a push; a copy that kept no store list reads `hazri` again from its beginning; `Sync.hazriClose` hands back a 409's body. Drop `hazri` from `v2/sync.js` `STORES` and it goes red | not dispatched |
| H3 | 1 | The night's end and the gate stamps | `hazri_close.py` (new), `test_hazri_close.py` (new) | `test_hazri_close.py`: the board is read at `now`, never at `startedAt`; 01:00 IST is the evening's night; a night is stored once; an entry received after 06:00 is not read. Make `stamp_gate` read `startedAt` and it goes red | not dispatched |
| H4 | 1 | Close the month | `hazri_month.py` (new), `test_hazri_month.py` (new) | `test_hazri_month.py`: Close with an item open gives `items_open` with its nights. Skip the open check and it goes red | not dispatched |
| H5 | 2 | The server wiring | `sync_server.py`, `test_hazri_server.py` (new), `test_hazri_pg.py` (new), `test_odd_values.py`, `test_sent_again.py`, `test_v2_own_answers.py`, `scripts/measure-hazri.py` (new) | `test_hazri_server.py`: through the real `push`, `pull` and routes, every UX §10 check the server owns. Remove `close_due` from `push()` and the 06:00:30 board change moves the stored night: red | not dispatched |

**Dependencies.**
- H0, H1 and H2 need nothing from each other.
- H3 and H4 import `hazri_rules` (H1).
- H5 imports all three modules and calls the `v2_perms` names from H0.
- H5 is reviewed and merged last.
- `test_v2_own_answers.js` holds the client's `/v2/data` paths equal to the server's. It is red from the moment one of
  H2 (`ownAnswer('/hazri/month`) or H5 (`"/hazri/month"` in `OWN_ANSWER_ROUTES`) lands until the other does. Both
  builders report it. The integrator lands them together.

**Not here, on purpose.**
- `next/**` is the frontend lead's: the mirror `NextHazri.rules`, the screens, and one word, `CL.THINGS.hazri` in
  `next/sheets/changelog.js`.
- Once H5 puts `hazri` in `WRITE_ROLES`, `test_next_changelog.js` is red until the frontend adds that word (contract
  §5, §13). The H5 builder reports this. They do not edit `next/`.
- `v2/pullapply.js` does not change: `hazri` is not a first-screen store. `v2/seats.js` and `v2/night.js` do not change.

**H2 is the one deviation from the brief** ("`v2/` untouched except `v2/caps.js`"). These are store-registration rows
in the data layer Next loads, as the insurance tracker's B3 was. There are no screen changes. If the thread lead says
no, H2 is dropped and the hazri is online-only, which UX §6 does not allow. Stage 1 then has to say what happens with
no signal.

---

## Every slice, the same rules

- **No git command, of any kind.** Builders work at once in one tree, and the integrator commits.
- **Only your own files.** If you find you need a line in a file that is not yours, stop and say which line and why.
- **Never production.**
  - Tests run in-process, or on a port the kernel picks (`("127.0.0.1", 0)`), against a temp SQLite file.
  - A Postgres test runs only where `GS_TEST_PG` names a local database (as `test_bustime_pg.py` does).
  - No suite gets a fixed port, so `scripts/run-tests.py` needs no new `PORT_VARS` entry.
- **No secrets, and no real numbers**, in code, tests, fixtures, docs or output. That means no phone number,
  licence, Aadhaar, PIN, token or connection string. Use fake people ("Test Arun") and obviously fake numbers
  (9000000001).
- **The gate**, before you say done:
  ```
  bash /mnt/project-files/garage-saathi-apple/tools-chrome-109/get-chrome109.sh /tmp/c109     # once; gives /tmp/c109/chrome109
  CHROME_BIN=/tmp/c109/chrome109 python3 scripts/run-tests.py -q <your suites>               # while working
  CHROME_BIN=/tmp/c109/chrome109 python3 scripts/run-tests.py -q                             # the whole run, at the end
  bash scripts/check-v2-isolation.sh
  bash scripts/predeploy-gate.sh
  ```
  - `predeploy-gate.sh` skips here, because the gstack browse binary is absent. Say that it skipped. Do not report
    it as green.
  - `/mnt/project-files` is a network mount. Run the one script above from it, and never search it.
  - A suite that was red before you started (check it at the start) is reported as such, not fixed in passing.
- **Red by.** Break the thing your check covers, run it, see it red, and put it back. Name the mutation and the
  failing line in your report.
- **Measure before you claim.** Any time or size you report is a number you measured, with the machine and the
  fixture named. If you did not measure it, say so in the same sentence.
- **Report**: files changed, each check with its red-by result, the gate's output summary, and anything in the
  contract you could not meet as written. Contract wording that seems wrong is reported to the backend lead. It is
  not changed in the code.

---

## H0: Auth and read scope (order 0)

**Goal.** `hazri` reaches owner, supervisor and crew manager only, deny by default, from the one table. The two
capabilities exist for Next.

**Contract:** §1 whole, §11 "Who", and §14 "Read scope".

**Exact changes.**

`v2_perms.py`:
```python
HAZRI_ROLES = frozenset({"owner", "supervisor", "crewmanager"})   # its own set, not an alias of PII: either may move
HAZRI_CLOSERS = frozenset({"owner"})
STORE_READ_ROLES["hazri"] = HAZRI_ROLES        # a row in the table literal, with a comment naming crew-hazri-contract.md §1
def may_hazri(role) -> bool                     # role in HAZRI_ROLES
def may_close_hazri(role) -> bool               # role in HAZRI_CLOSERS
def assert_hazri_roles(write_roles) -> None     # RuntimeError naming the sets that differ; the rules in contract §1
```
Nothing else in `v2_perms.py` names `hazri`.

`v2/caps.js`:
- `PERMS.hazri = ['owner', 'supervisor', 'crewmanager']` and `PERMS.hazriClose = ['owner']`, each with a one-line
  comment naming the contract.
- Both go in `RETIRED`, exactly as `busTiming` is.

`test_v2_router.js`:
- 54 capabilities become 56. Name the two in the check's text.
- Add two mirror checks, in the style of the existing server-mirrored rows: `PERMS.hazri` equals `HAZRI_ROLES`, and
  `PERMS.hazriClose` equals `HAZRI_CLOSERS`, both read out of `v2_perms.py`'s source.

`test_readscope.py`, `test_pullscope.py`: add `"hazri"` to each hand-written `STORES` list (spelled out, not imported).

**`test_hazri_perms.py` (new) must hold, each check named:**
1. `P.read_roles("hazri") == P.HAZRI_ROLES == {"owner", "supervisor", "crewmanager"}`. Check `may_hazri` and
   `may_close_hazri` for each of the nine roles.
2. For each of office, store, mechanic, driver and conductor:
   - `"hazri" in S._never_for({"id": "u-x", "role": role})`.
   - With one `hn-`, one `hm-` and one `hz-` record seeded by a server write (as `test_claim_guard.server_write`), at
     recent nights, `S.pull(0, actor=...)` returns no `hazri` record.
   - `S.pull(0, actor=..., only=["hazri"])` returns none either.

   For owner, supervisor and crewmanager, all three arrive.
3. `assert_hazri_roles` passes on `{"hazri": set(P.HAZRI_ROLES)}`. It raises in each of these cases, each restored
   after:
   - the write set gains `"office"`;
   - `STORE_READ_ROLES["hazri"]` is temporarily `P.ALL_ROLES`;
   - `hazri` is put into `V1_COMPAT_READ`, then into `OWN_ROWS_ONLY`, then into `FIELD_REDACT`;
   - `HAZRI_CLOSERS` temporarily holds `"office"`.
4. `P.read_scope_digest(role)` differs with and without the `hazri` row for the three roles, and is the same for
   driver and office.

Do not call `assert_hazri_roles(S.WRITE_ROLES)` here: `WRITE_ROLES` gains `hazri` in H5, which tests that wiring.

**The mutation to show red:** `STORE_READ_ROLES["hazri"] = ALL_ROLES` in a scratch run. Check 2 goes red for the
driver.

**Done when:** gate green; `test_readscope.py`, `test_pullscope.py`, `test_v2_router.js` and `test_next_caps.js`
green.

---

## H1: The store's shape and every rule (order 0)

**Goal.** One stdlib-only module that holds the night boundary, the seat rule, the roster, the proposal, settling, the
entry guard and the send window, as pure functions over dicts. H3, H4 and H5 are then a few calls each, and every rule
is tested without a database.

**Contract:** read §2 to §7, §11 "How much" and §12 whole. They are the specification. Every refusal string is §5's,
word for word.

**Exact signatures** (`hazri_rules.py`, standard library only, never imports `sync_server`):
```python
RULES = 1
NIGHT_END_HOUR, INBOX_HOUR, MAX_AHEAD, REASON_MAX, OVER_MAX, BUSES_MAX, ITEM_MAX = 6, 9, 60, 200, 50, 200, 200
TRUST_MS = 10 * 60 * 1000
MARKS = ("duty", "off", "leave", "absent")
SEATS = ("d1", "d2", "con", "extra")
VIA = ("seat", "night", "leave", "item", "bus", "ran")
REPLAY_STAMPED = ("madeAt", "madeAtUnverified", "receivedAt", "by", "byRole", "byName", "at", "late", "afterClose")
REFUSALS = {...}                        # every §5 string by a short key; guard_entry returns these and no other text

def night_of(ms) -> str                 # 'YYYY-MM-DD'
def night_start(date) -> int
def night_end(date) -> int
def add_nights(date, n) -> str
def is_day(v) -> bool                   # a real calendar day; '2026-02-30' is not
def month_of(date) -> str               # 'YYYY-MM'
def seats_of(crew) -> dict              # {busId: {"d1", "d2", "con", "over": [...]}}; v2/seats.js exactly
def roster(crew, logins) -> list        # crew ids, sorted
def heads(entries) -> list              # §6.1, for one person's entries of one night
def propose_night(inp) -> dict          # §6; inp as the contract's JSON
def settle(stored, entries, month, now) -> dict          # §7
def guard_entry(rid, data, actor, old, read, now) -> "str | None"   # §5; mutates data for the stamps
def history_days(raw) -> int            # env text -> days: 70 by default, never below 62
def window_floor(now, days) -> tuple    # (night_floor, month_floor)
def kept(rid, now, days) -> bool
def kept_sql(now, days) -> tuple        # (fragment, [month_floor, night_floor]), '?' placeholders, as §11
```
- `actor` is `{"id", "role", "name"}`.
- `read(kind, key)` is as contract §5.
- `old` is `{}` when nothing is stored.
- No function reads the clock: `now` is always passed in.
- Iteration order never depends on dict order from outside. Sort by id wherever the contract says "in id order", so
  that the server and the mirror give equal output.

**`hazri_vectors.json` (new)** is the parity seam with the frontend mirror (contract §13). Its shape:

`{"version": 1, "nightOf": [...], "seats": [...], "propose": [...], "settle": [...], "kept": [...]}`

- Each case has a `name`, its inputs as the contract's JSON, and `want`.
- For `propose`: `people`, item ids with their answers, `counts`, `busCounts`, `listSet` and `list`.
- For `settle`: `people`, `open`, item ids with `settled`, and `afterClose`.
- At least one case for every row of contract §15 that names H1, and one for every item kind in §6.2.
- Fake people and fake registrations only.

**`test_hazri_seats_parity.js` (new)** loads `v2/seats.js` unchanged (it is not yours, and you do not edit it). It
runs every `seats` vector through `Seats.of(...)` and compares with `want`. The Python seat rule and the screen's then
cannot drift.

**`test_hazri_rules.py` (new) must hold, at least:**
1. Every `nightOf` vector, and `night_start` and `night_end` around the 31 December to 1 January boundary.
2. Every `seats`, `propose`, `settle` and `kept` vector through the Python functions.
3. The UX §10 rules, each a named check:
   - Absent, then a duty entry whose `over` names it, then seated: On duty, no item.
   - A seat given to another: the man taken off is Off with `rests: "none"`.
   - A third driver: `over:<id>`, Off proposed.
   - Moved from a held bus to a released one: On duty once, on the released bus. No `two`, and `held:` does not name
     him.
   - Two different heads: `marks:<id>`, latest `madeAt` first. Two identical heads: no item.
   - A `clear` head is dropped beside another head.
4. Filters: an entry with `receivedAt >= end`, a list tick with `at >= end`, and an `afterClose` entry change nothing
   in `propose_night` with `ended: true`.
5. `guard_entry`:
   - Every refusal in contract §5, one case each, matched word for word.
   - Forged `by`, `receivedAt`, `late` and `afterClose` are replaced.
   - `madeAt` ahead becomes `now`; 11 minutes behind sets `madeAtUnverified`.
   - `busId` and `seat` are nulled on a non-duty mark.
   - A supervisor in a closed month: refused when made after `closedAt`, stored `afterClose` when made before. The
     owner is accepted with a reason.
   - The fake-item bypass: an item not on the night, or an answer that does not fit, made after the end, is refused
     with `a change to a night that has ended needs a reason`. Made before the end, it is accepted with `late: true`.
6. `kept` and `kept_sql` agree. Run the fragment in an in-memory `sqlite3` over a sweep of at least 500 ids (`hz-`,
   `hn-` and `hm-`, across a year) at several instants, and compare with `kept`.

**The mutations to show red:**
- `heads` ignores `over`: check 3's first case goes red.
- `guard_entry` skips the reason check: check 5's reason case goes red.

**Done when:** gate green. The module imports with the standard library alone. `python3 -c "import hazri_rules"`
takes under 50 ms (measured, and reported with the machine).

---

## H2: The store on the device (order 0, needs the thread lead's yes)

**Goal.** Every Next and v2 device can hold `hazri`. A mark made offline is kept and sent later. A device that
updates reads `hazri` from its beginning once. Next has the two calls it needs for Close and for an older month.

**Contract:** §0 point 11, §3 (`at`), §10.0, §11 "The phone", §14.

**Exact changes.**
- `v2/db.js`:
  - `const DB_VERSION = 32;`, with the version comment gaining "v32 adds hazri (crew-hazri-contract.md §3: marks
    hz-, stored nights hn-, closed months hm-)".
  - `hazri: 'id'` in `STORES`, with a two-line shape comment pointing at the contract. No index.
- `v2/sync.js`:
  - `'hazri'` in `STORES`, after `'policies', 'claimnotes'`, with a comment.
  - In `readNewStores`, the fallback for a copy with no list also leaves out `'hazri'` (that copy was filled before
    it existed).
  - Two calls beside `changelog`, exported on `Sync`, exactly as contract §10.0:
    - `hazriClose(ym)`: `POST baseUrl() + '/hazri/close'`;
    - `hazriMonth(ym)`: `GET ownAnswer('/hazri/month?ym=' + encodeURIComponent(ym))`.

    Each answers `{ok: true, body}`, `{failed: status, body}` (the parsed JSON, or null) or `{offline: true}`, and
    neither writes to the store.
  - No other change.
- `v2/cache.js`: `hazri: 100` in `LOCAL_HISTORY_DAYS`, commented "crew-hazri-contract.md §11: the server sends 70, so
  this is 100".
- `test_v2_insurance_db.js`: its checks that read "DB_VERSION is 31" become "at least 31", so they stop pinning the
  next store. The v30-to-current upgrade still holds.
- `test_v2_outside_db.js`: `DB_VERSION` 32 and `STORES.length === 47`, with the message naming hazri.
- `test_v2_boot.js`: `LOCAL_HISTORY_DAYS` holds eight rows, with `hazri: 100` in `WANT`.
- `test_v2_own_state.js`: the copy with no list now reads three stores again from their beginning,
  `[["claimnotes",0],["hazri",0],["policies",0]]`, and its comment says so.

**`test_hazri_device_store.js` (new) must hold** (the fake-IndexedDB harness that `test_v2_insurance_db.js` uses):
1. A new device opens `hazri` keyed by `id` at version 32.
2. A device at v31, with a policy row, upgrades to 32. `hazri` is added and the policy is kept.
3. A `hz-` record put through the data layer goes out in the next push, unchanged. A pulled `hn-` record is stored.
4. `pruneBefore('hazri', ...)` drops a record whose `at` is 101 days old, and keeps one 99 days old.
5. A copy whose `v2Stores` list lacks `hazri` asks for `hazri` from 0 exactly once. A copy with no list does too.
6. With a stub `fetch`:
   - `Sync.hazriClose('2026-12')` posts `{"month": "2026-12"}` to `/hazri/close` with the session header;
   - a 409 gives `{failed: 409, body: {"error": "items_open", ...}}`;
   - offline gives `{offline: true}`;
   - `Sync.hazriMonth('2026-12')` asks `/v2/data/hazri/month?ym=2026-12`;
   - neither changes a store.

**The mutation to show red:** drop `'hazri'` from `v2/sync.js` `STORES`. Check 3 goes red.

**Done when:** gate green (except `test_v2_own_answers.js`, which stays red until H5 lists `/hazri/month`; report it),
including, with `CHROME_BIN` set, the browser suites that open IndexedDB:
`test_v2_one_build_browser.js`, `test_next_first_copy_browser.js`, `test_next_kept_browser.js` and
`test_v2_signin_browser.js`. Also `test_v2_night.js`, `test_v2_stale.js` and `test_seam_data_upgrade.js` unchanged in
result.

---

## H3: The night's end and the gate stamps (order 1)

**Goal.** Storing a night, and the gate check's stamps, as functions over a small data source. They are testable
without SQL. H5 supplies the SQL adapter.

**Contract:** §8, §9 and §2 "The first night", whole. §15's gate rows.

**Exact signatures** (`hazri_close.py`, which imports `hazri_rules` and the standard library only):
```python
GATE_STAMPS = ("night", "receivedAt", "board", "boardAt")
def restore_gate_stamps(data, old) -> None      # before the gate guard: copy the stored four onto data, or drop them
def stamp_gate(data, old, crew, now) -> None    # after the guard accepted: first receipt -> night, receivedAt;
                                                # first receipt or a status change -> board (seats_of(crew)[busId],
                                                # empty seats when none), boardAt
def due_nights(now, first, last_stored, cap=7) -> list
def build_night(src, night, now) -> dict        # the whole hn- record, contract §3.2
class Memo:                                     # per container: .done (last night known stored), .wait_until (ms)
    ...
def close_due(src, now, memo) -> tuple          # (stored nights, error type name or None); never raises
def health(src, now) -> dict                    # {"first", "last", "due", "behind", "ok"}, contract §9
```
`src` is duck-typed, and H5 implements it over SQL:
- `first_night()` and `set_first_night(date)` (insert-if-absent, and return what is stored);
- `last_stored()` and `exists(night)`;
- `crew()`, `logins()`, `buses()`, `nightlist(night)`, `checks(night)` and `entries(night)`;
- `write(night, record)`.

`close_due` holds the order of contract §9: memo first; then the first night (set if absent); then each due night
that does not exist, built and written; and on any exception, `memo.wait_until = now + 60000`, the error's type name
returned, and nothing re-raised.

**`test_hazri_close.py` (new), over an in-memory fake `src`, must hold:**
1. `stamp_gate` with `now` = 27 Dec 01:00 IST gives `night: "2026-12-26"`. The same with `startedAt` 4 minutes ahead,
   15 minutes behind, and on the day before: `night`, `receivedAt` and `boardAt` all come from `now`.
2. A later write with the same status keeps the stored board, even though the crew moved. A status change
   (`open` to `released`) reads the board again. `restore_gate_stamps` replaces forged stamps, and removes them when
   there is no stored check.
3. `due_nights`: nothing due on the first night itself; a gap of 10 nights gives 7, then 3; nothing before the first
   night.
4. `build_night`:
   - reads entries with `receivedAt < end` only, and lists each one read in `entries`;
   - sets `storedLate` when it is more than an hour after the end;
   - gives the `hn-` shape of contract §3.2 (check the keys).
5. `close_due`:
   - A second call stores nothing.
   - With `memo.done` current, the second call makes no `src` call at all (count them).
   - A raising `src.crew()` returns the error type, sets `wait_until`, and stores nothing. A call before
     `wait_until` does nothing; after it, the call retries and stores.
6. `health`: at 06:10 IST with the night unstored, `ok` is true and `behind` is 1. At 06:20 it is false. Once stored,
   it is true and `behind` is 0.

**The mutations to show red:**
- `stamp_gate` uses `data["startedAt"]`: check 1 goes red.
- `build_night` drops the `receivedAt` filter: check 4 goes red.

**Done when:** gate green.

---

## H4: Close the month (order 1)

**Goal.** The month's close as a pure function, and the id ranges the month endpoint reads.

**Contract:** §3.3, §10.1 and §10.2.

**Exact signatures** (`hazri_month.py`, which imports `hazri_rules` and the standard library only):
```python
def is_month(ym) -> bool                         # 'YYYY-MM', a real month
def last_night(ym) -> str
def month_nights(ym, first) -> list              # from max(first, ym-01) to the last night; [] if wholly before first
def close_month(ym, now, first, nights, entries, existing, actor) -> tuple
    # nights: {date: hn record or None}; entries: {date: [hz records]}; existing: hm record or None
    # -> (code, body, record or None): 200 {"ok", "already", ...}, 400 bad_month, 409 not_ended / not_stored /
    #    items_open {"open", "nights": [{"date", "n"}]}, oldest first. Never decides the role (H5's route does).
def month_ranges(ym) -> tuple                    # ("hn-YYYY-MM-%", "hz-YYYY-MM-%", "hm-YYYY-MM") for the LIKE reads
```

**`test_hazri_month.py` (new) must hold:**
1. December 2026 is `not_ended` at 1 Jan 2027 05:59:59.999 IST, and closable at 06:00.
2. A night of the month with no `hn-` gives `not_stored`. A month wholly before the first night gives `not_stored`. A
   month that begins before the first night is closed from the first night.
3. One open item on 3 December and two on 9 December give `items_open`, `open: 3`, with
   `nights: [{"date": "2026-12-03", "n": 1}, {"date": "2026-12-09", "n": 2}]`. An `afterClose` entry blocks nothing.
4. All settled gives 200. The record's per-person totals equal `settle`'s effective marks, a change made after the
   night included. `existing` gives 200 `already: true` with that record.
5. `bad_month` for `2026-13`, `2026-1` and `""`.

**The mutation to show red:** skip the open check. Check 3 goes red.

**Done when:** gate green.

---

## H5: The server wiring (order 2)

**Goal.** The server's real paths call H0, H1, H3 and H4. Every UX §10 check the server owns is proven through
`push`, `pull` and the routes. The cost is measured.

**Contract:** all of it. These are the places in `sync_server.py` at `99f77c3`; find them by name, since lines move.

**Exact changes in `sync_server.py`.**
- **Imports:** `import hazri_rules, hazri_close, hazri_month`.
- **`WRITE_ROLES`:** `"hazri": set(v2_perms.HAZRI_ROLES),` as a row inside the `WRITE_ROLES = {` literal. Call
  `v2_perms.assert_hazri_roles(WRITE_ROLES)` at import, beside `assert_insurance_roles`, and inside `perms_ok()`.
- **The guard.** In `_guard_rules`, add `if store == "hazri": return hazri_rules.guard_entry(rid, data, actor, old,
  read, now_ms())`, where `read` is built from `c`:
  - `("night", d)` is `_store_row(c, "hazri", "hn-" + d)`;
  - `("month", ym)` is `"hm-" + ym`;
  - `("entries", d)` is the rows with `id LIKE 'hz-<d>-%'`;
  - `("crew", id)` is `_crew_by_id`;
  - `("first", None)` is the first night.

  Confirm that push's generic replay check (`_same_except` with `_REPLAY_STAMPED`) runs before `_guard_rules` for this
  store. If it does not, say so and do not work around it.
- **Replay:** `_REPLAY_STAMPED["hazri"] = hazri_rules.REPLAY_STAMPED`. `_REPLAY_STAMPED["gatechecks"]` gains
  `hazri_close.GATE_STAMPS` (add the key if absent).
- **Gate stamps:**
  - `hazri_close.restore_gate_stamps(data, old)` runs before `_guard_gatecheck`.
  - `hazri_close.stamp_gate(data, old, <the crew the server holds>, now_ms())` runs when it returns None.
  - Use the existing crew read, and measure it (below).
- **The night's end:**
  - A SQL `src` for `hazri_close` (contract §9 lists what it reads), and one container-wide `Memo`.
  - The first night: `sys` key `hazriFirstNight`, insert-if-absent. `HAZRI_FIRST_NIGHT` overrides it.
  - A wrapper runs `close_due` behind a savepoint, rolls back to the savepoint when an error type comes back, and
    logs only that type.
  - It is called in `push()` right after `_base_rev` and before the record loop. It is also called before the work
    of `/pull`, `/health`, `GET /hazri/month` and `POST /hazri/close`.
  - `grep` for every other server write to `drivers`, `nightlist` and `gatechecks`, and call it inside each one's
    transaction, before the write. List them in your report.
- **The send window:**
  - `HAZRI_HISTORY_DAYS = hazri_rules.history_days(os.environ.get("HAZRI_HISTORY_DAYS"))`.
  - In `pull()`, when `hazri` is not in the skip list, add `hazri_rules.kept_sql(now_ms(), HAZRI_HISTORY_DAYS)` to
    `gap` and its two values to `gap_args`, after the own-rows fragments, so both statements and the `only` path carry
    it.
  - In `redact_for`, for `hazri`, return None when `not hazri_rules.kept(...)`.
  - `hazri` is not in `HISTORY_DAYS`.
- **The change log:**
  - `hazri` goes in `CHANGELOG_NO_ADD`.
  - `"hazri": ("crewId", "date")` goes in the `_CL_ABOUT` literal.
  - An entry accepted with a reason appends one `_log_line(actor, "hazri", rid, "change", {"crewId", "date": night},
    {"mark": [before, now], "reason": [None, reason]})` to the push's lines. `before` is the effective mark from
    `settle`.
- **Routes:**
  - `POST /hazri/close`: 401, then 403 unless `may_close_hazri`, then `_rate_limited(me, "sync")`, then `close_due`,
    then `hazri_month.close_month`. On 200 with a new record, `_upsert_record` under `_base_rev`, insert-if-absent.
  - `GET /hazri/month`: 401, 403 unless `may_hazri`, rate, `close_due`, a read by `month_ranges`, never through the
    window.
  - `"/hazri/month"` joins `OWN_ANSWER_ROUTES`. Both routes work under `/v1/` as every route does.
- **`/health`:** `"hazri": hazri_close.health(src, now)`, beside `permsOk`. The body stays 200, as always.

**Also yours:**
- `test_odd_values.py`: a `REAL["hazri"]` entry. The suite requires one for every store in `WRITE_ROLES`.
- `test_sent_again.py`: an entry sent twice by each of owner, supervisor and crewmanager, applied once. The suite
  requires every pair.
- `test_v2_own_answers.py`: `("/hazri/month?ym=2026-12", "body")` in `ASKED`.

**`test_hazri_server.py` (new; in-process `S.push` and `S.pull`, and the real `Handler` on port 0 for the routes;
`S.now_ms` patched to set the clock) must hold, each named:**
1. `S.WRITE_ROLES["hazri"] == P.HAZRI_ROLES`. `S.perms_ok()` is true, and false with `WRITE_ROLES["hazri"]` given
   `"office"` (restored after).
2. Through `push`:
   - office and driver are refused `role may not write this store`;
   - a crew manager's entry is stored with `by`, `byRole` and `receivedAt` from the server, forged values replaced;
   - an owner's `hn-` is refused `the server writes the stored night and the month`.
3. The same entry pushed twice is stored once, and the second answer is not a refusal. A changed second payload is
   refused `a hazri mark cannot be changed or deleted once written`.
4. `pull`:
   - office, store, mechanic, driver and conductor get no `hazri` record; the three roles get them.
   - An `hn-` 100 nights old is not sent to the owner, **and is not read**: patch `hazri_rules.kept` to count calls by
     id, and show the old id is never passed to it. The SQL left it out.
5. Gate checks, through `push`, as a supervisor's round, with the server clock at 27 Dec 01:00 IST:
   - stamped `night: "2026-12-26"`;
   - `startedAt` 4 minutes ahead, and 15 minutes behind: `boardAt` equals server now;
   - 15 minutes ahead: refused `a gate check needs a real start time`, with nothing stored;
   - another manager's go-or-hold write whose payload lacks the stamps is accepted, and the board is read again.
6. Close-before-write: with the clock at 27 Dec 06:00:30 IST, one push carries a crew change that takes a man off his
   seat. The `hn-2026-12-26` it stores has him On duty, from the 06:00 board.
7. Lazy close: a `pull` after 06:00 stores the night. `/health`'s `hazri` block is `ok: false` at 06:20 with the night
   unstored (the close made to fail), and `ok: true` once it is stored.
8. An ended night:
   - a change without a reason is refused, with the exact string;
   - the fake-item bypass is refused;
   - a late arrival is stored `late: true`, and `settle` shows `late:<id>`.
9. Two different entries before the end both land, and `hn-` holds `marks:<crewId>`.
10. Close:
    - 401 with no session, 403 for a supervisor and for a crew manager;
    - 409 `items_open` naming the nights;
    - 200 once settled, then `already: true`;
    - a supervisor's entry made after the close is refused `this month is closed; only the owner can change it`;
    - one made before it, arriving after, is stored `afterClose`.
11. `GET /hazri/month` and `/v2/data/hazri/month`: 403 for office. The owner gets the month's records, including an
    `hn-` outside the window.
12. The change log: a change with a reason writes exactly one `change` line, with about `{crewId, date}`. An entry
    without a reason writes none.
13. A tick into `nl-2026-12-26` with server `at` = 27 Dec 00:30 IST is in that night's stored `list`.
14. Moved from a held bus to a released one, end to end: one On duty, on the released bus.

**`test_hazri_pg.py` (new)** runs only when `GS_TEST_PG` names a local database; otherwise it prints "skipped" and
exits 0. It runs checks 4, 6, 10 and 11 on Postgres: the window SQL, the close under the advisory lock, and the
`LIKE` reads.

**`scripts/measure-hazri.py` (new)** builds the fleet-sized fixture in a temp file (as `scripts/measure-pull.py`
does, and never against anything else). The fixture: 164 crew, 60 buses, 365 stored nights and their entries. It
reports:
- a crew manager's first-sync bytes and page count with `HAZRI_HISTORY_DAYS` 70 and 365;
- the time to store one night;
- a gate check push before and after the stamps (median and fastest of 9);
- the `/pull` work count with and without the window fragment.

Put the numbers in your report. If they argue for a different window, say so: it is an env value, and the backend
lead decides.

**The mutations to show red:**
- Remove the `close_due` call from `push()`: check 6 goes red.
- Remove the window fragment from `pull()`: check 4's "not read" goes red.

**Done when:**
- The gate is green, with two exceptions to report and not to work around:
  - `test_next_changelog.js` stays red until the frontend adds `CL.THINGS.hazri`. Do not edit `next/`.
  - `test_v2_own_answers.js` stays red until H2's `Sync.hazriMonth` is in the tree.
- `test_pullcost.py`, `test_readscope.py`, `test_pullscope.py`, `test_claim_guard.py`, `test_insurance_roles.py`,
  `test_nightplan.py` and `test_guardwrite_v2.py` are unchanged in result.
- `/health` on a fresh local server shows `permsOk: true` and a `hazri` block.
