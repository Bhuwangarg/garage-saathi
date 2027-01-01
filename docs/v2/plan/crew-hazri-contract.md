# Crew hazri: the server and sync contract (stage 3)

Published 2026-12-26, before any code. Inputs: `crew-hazri-ux.md` (what is stored, who may see it), `crew-hazri-ui.md`
(what the client needs, and when), `docs/v2/inventory/03-data-and-sync.md` and `04-server-and-integrations.md`, and
the code at `99f77c3`. The frontend lead builds against this file. If anything here changes after they start, §17
says what, and they are told in the same message.

Owner of this file: the backend lead. The cut is `crew-hazri-backend-slices.md`. The two read-only queries for the
owner are `crew-hazri-datacheck.md`.

---

## 0. The things to read first

1. **One new synced store, `hazri`.** It holds three kinds of record, told apart by the id:
   - `hz-<night>-<id>`: one mark or answer, written by a phone. It is never edited or deleted.
   - `hn-<night>`: the stored night, written once by the server when the night ends.
   - `hm-<YYYY-MM>`: a closed month, written once by the server when the owner closes it.

   A phone may write only `hz-` records.
2. **Deny by default.** `v2_perms.STORE_READ_ROLES["hazri"]` is `HAZRI_ROLES`: owner, supervisor and crewmanager. No
   other role is sent a single hazri record, and `/pull`'s SQL skips the store for them. Write roles are the same set,
   and an import-time assert keeps the two equal.
3. **A night runs from 06:00 IST to 06:00 IST**, named by the evening it begins. `hazri_rules.night_of(ms)` is the
   function, and its client mirror must give the same answer on the vectors in §2. `Night.dayKey` is not changed.
4. **The night is stored once, by the server, from what reached the server.** It is not stored at exactly 06:00,
   because Vercel runs no process. It is stored by the first request after 06:00 that needs it. The `/health` cron (every
   2 minutes, already in `vercel.json`) is one such request, so in practice the night is stored by about 06:02. Inside
   `push()` this happens in the write's own transaction, before the write's records are applied. A board change that
   reaches the server at 06:00:30 therefore never moves the stored night.
5. **Marks change only through entries that name a person.** An item answer is written as one mark entry per person it
   changes. A stored night is never rewritten. What a person sees after the night ends is the stored night with the
   later entries laid over it (§7), worked out by one function on the server and its mirror on the phone.
6. **All proposal rules live in one server function, `hazri_rules.propose_night`, and its client mirror.** The parity
   between the two is proven on a shared vectors file, `hazri_vectors.json`. Owner question Q11 (are return nights on
   the list?) gets the default built: the hazri follows the list as kept. If he answers otherwise, "a bus away on a round
   trip" is one more clause in that function, one more item kind in §6, and nothing else in this file changes.
7. **The gate check gets four server stamps**: `night`, `receivedAt`, `board` and `boardAt`. The board is the seat rule
   (`v2/seats.js`, ported) over the crew records the server holds, read by the server's clock. A phone's clock never
   decides which night a check belongs to, or who was on the bus.
8. **Close needs the server's answer.** `POST /hazri/close` refuses, with the nights that block it, while any item in
   the month is open. A month closed by the owner is a record that everyone receives. After it, only the owner's
   entries change a mark there.
9. **A send window, by id.** The server sends the last 70 nights (`HAZRI_HISTORY_DAYS`, never below 62, so this month
   and last month are always on the phone). The window is judged on the night in the record's id, in the pull's SQL and
   in `redact_for`, both derived from one function. Older months come from `GET /hazri/month` ("Needs a connection").
   The phone prunes at 100 nights.
10. **Every write is safe to send twice.** §12 says what makes each one idempotent.
11. **One deviation from the brief, flagged for the thread lead.** The brief says `v2/` is untouched except
    `v2/caps.js`. But a store a phone can hold offline needs a row in `v2/db.js` (and `DB_VERSION` 31 to 32), in
    `v2/sync.js` `STORES`, and in `v2/cache.js` `LOCAL_HISTORY_DAYS`. These are the data layer Next itself loads
    (`next/index.html` 114-129). The insurance tracker added its stores the same way (its slice B3). Without these rows
    UX §6 ("everything in §3.2 to §3.4 works with no signal") cannot hold. The change is store registration only: no v2
    screen changes. It is slice H2, and it needs the thread lead's yes (§16).
12. **One check in UX §10 meets an existing rule.** "A gate check from a phone set 15 minutes fast" is refused today by
    the gate check's own guard (`a gate check needs a real start time`, more than 5 minutes ahead), and this build does
    not loosen it. The server tests instead prove the stamps on a phone 4 minutes fast, 15 minutes slow, and set to
    yesterday, and that the 15-minutes-fast check is still refused with nothing stamped (§15, §16).

---

## 1. Roles and capabilities

| Role | Capability `hazri` (read, mark, answer) | Capability `hazriClose` | Receives `hazri` records | May write `hz-` |
|---|---|---|---|---|
| owner | yes | yes | yes | yes |
| supervisor | yes | no | yes | yes; in a closed month, refused (§5) |
| crewmanager | yes | no | yes | yes; in a closed month, refused (§5) |
| office, store, mechanic, driver, conductor | no | no | **no record, ever** | no: `role may not write this store` |

- `v2_perms.py`:
  ```python
  HAZRI_ROLES = frozenset({"owner", "supervisor", "crewmanager"})
  HAZRI_CLOSERS = frozenset({"owner"})
  STORE_READ_ROLES["hazri"] = HAZRI_ROLES
  def may_hazri(role) -> bool          # role in HAZRI_ROLES; the one place
  def may_close_hazri(role) -> bool    # role in HAZRI_CLOSERS
  def assert_hazri_roles(write_roles) -> None
  ```
  `assert_hazri_roles` raises `RuntimeError`, naming the sets that disagree, unless:
  - `STORE_READ_ROLES["hazri"]`, `read_roles("hazri")`, `write_roles["hazri"]` and `HAZRI_ROLES` are one set;
  - `HAZRI_CLOSERS` is a subset of `HAZRI_ROLES`;
  - `hazri` is in none of `V1_COMPAT_READ`, `OWN_ROWS_ONLY`, `OWN_ROWS_MEMBER` or `FIELD_REDACT`.
- `sync_server.py`: `"hazri": set(v2_perms.HAZRI_ROLES),` as a row inside the `WRITE_ROLES = {` literal, where
  `test_next_changelog.js` and the sweeps in `test_odd_values.py` and `test_sent_again.py` read it.
  `v2_perms.assert_hazri_roles(WRITE_ROLES)` runs at import, beside `assert_insurance_roles`, and inside `perms_ok()`
  for `/health`.
- `v2/caps.js`: `PERMS.hazri = ['owner', 'supervisor', 'crewmanager']` and `PERMS.hazriClose = ['owner']`. Both are
  listed in `RETIRED`, the way `busTiming` is. `test_v2_router.js` reads both rows against `v2_perms.HAZRI_ROLES` and
  `HAZRI_CLOSERS` in the server's source, as it does for the other server-mirrored rows.
- **Derived, never restated.** `redact_for`, `never_for` and `read_scope_digest` read the table. Nothing in
  `sync_server.py` names `hazri` in a read rule, except the send window (§11), which is volume, not permission.
- **The owner's write path.** Today the owner may write any store not in `SERVER_INGEST_ONLY`. For `hazri`, the owner
  goes through the same entry guard as everyone (§5). The `hn-` and `hm-` ids are refused to the owner as well.

---

## 2. The night

- `night_of(ms)`: the IST calendar date of `ms - 6 h`. In UTC terms, the date of `ms + 5 h 30 m - 6 h`.
- `night_start(date)`: `date` at 06:00 IST, which is `date` at 00:30 UTC. `night_end(date)` is `night_start(date) + 24 h`.
- A night has **ended** when `now >= night_end(date)`.
- Constants, the same on server and client: `NIGHT_END_HOUR = 6`, `INBOX_HOUR = 9` (the Inbox row shows from
  `night_end + 3 h`), `MAX_AHEAD = 60` nights, `REASON_MAX = 200` characters, `OVER_MAX = 50` ids.

**Vectors** (milliseconds since epoch; also in `hazri_vectors.json` under `"nightOf"`):

| Instant (IST) | ms | `night_of` |
|---|---|---|
| 26 Dec 2026 06:00:00.000 | 1798245000000 | 2026-12-26 |
| 26 Dec 2026 21:05 | 1798299300000 | 2026-12-26 |
| 27 Dec 2026 00:30 (a bus ticked) | 1798311600000 | 2026-12-26 |
| 27 Dec 2026 01:00 (a gate check) | 1798313400000 | 2026-12-26 |
| 27 Dec 2026 05:59:59.999 | 1798331399999 | 2026-12-26 |
| 27 Dec 2026 06:00:00.000 | 1798331400000 | 2026-12-27 |
| 1 Jan 2027 05:59:59.999 | 1798763399999 | 2026-12-31 |
| 1 Jan 2027 06:00:00.000 | 1798763400000 | 2027-01-01 |

- **The month of a night** is the month of its date. The night of 31 December belongs to December and ends at 06:00 on
  1 January.
- **The first night.** The hazri begins on the night that is running when this build first serves a request. The
  server keeps it in `sys` under the key `hazriFirstNight`, inserted once if absent. The env var `HAZRI_FIRST_NIGHT`
  (`YYYY-MM-DD`) overrides it, for tests, or for the owner if he wants another start. Nights before it are "not
  recorded" (`-` in the file). The client learns it from `GET /hazri/month` (`firstNight`), or as the earliest `hn-` it
  holds.

---

## 3. The store `hazri`

| Id | Written by | When | Changed later | Retention |
|---|---|---|---|---|
| `hz-<night>-<id>` | a phone, through `push` | whenever a mark or an answer is made | never: a different payload under the same id is refused; the same payload again is applied silently | for good (UX Q9) |
| `hn-<night>` | the server alone | once, when the night ends (§9) | never | for good |
| `hm-<YYYY-MM>` | the server alone (`POST /hazri/close`) | once, when the owner closes the month | never | for good |

- `<night>` is `YYYY-MM-DD`. `<id>` is 4 to 64 of `[A-Za-z0-9_-]`, minted by the device.
- Every hazri record carries `at`: for `hz-` and `hn-`, `night_start(night)`; for `hm-`, `night_start` of the month's
  last night. The phone's prune (`v2/db.js` `pruneBefore`) reads `at`.
- Nothing is ever deleted. A Leave taken back is a `clear` entry (§4), not a deletion.
- **Size** (an estimate from the shapes, to be replaced by S3's measurement, §11). An `hn-` record for 164 people and
  about 60 buses is roughly 20 KB of JSON. Entries are a few hundred bytes each, and a few to a few dozen are written per
  night.

### 3.1 An entry, `hz-<night>-<id>`

| Field | Type | Written by | Rule |
|---|---|---|---|
| `id` | string | phone | `hz-<night>-<id>`, and its `<night>` equals `night` |
| `night` | `YYYY-MM-DD` | phone | a real date; on or after the first night; at most `MAX_AHEAD` nights after the running night |
| `crewId` | string or null | phone | a crew record id. Null only for an answer that names nobody (§4) |
| `mark` | `"duty"`, `"off"`, `"leave"`, `"absent"`, `"clear"` or null | phone | `clear` takes back his hand mark (before the night ends only). Null only on an item answer that changes nobody |
| `busId`, `seat` | string or null; `"d1"`, `"d2"`, `"con"` or `"extra"` | phone | required with `duty`. For any other mark, the server sets both to null |
| `until` | `YYYY-MM-DD` or null | phone | only with `leave`: the last night the Leave covers, from `night` to `night + 60`. Informational: each night has its own entry |
| `reason` | string or null | phone | trimmed; at most `REASON_MAX`. Required for a change after the night ends (§5) |
| `item` | string or null | phone | the item this entry answers (§6 ids) |
| `answer` | 0, 1, or null | phone | which answer of `item`, proposed first = 0. Required with `item` |
| `buses` | list of bus ids, or null | phone | only on the `unset` item's answer 1: the buses that ran, at most 200 |
| `over` | list of `hz-` ids | phone | the entries for this person and night that the writer saw as current (the "heads", §6.1). At most `OVER_MAX`. `[]` when none |
| `via` | `"seat"`, `"night"`, `"leave"`, `"item"`, `"bus"`, `"ran"` or null | phone | where it was made (UX §7 measures). Not a rule |
| `madeAt` | ms | phone, corrected | the phone's clock. If it is ahead of the server, it is replaced by `receivedAt` |
| `madeAtUnverified` | true or absent | **server** | set when `madeAt` is more than 10 minutes before `receivedAt` (`ATTENDANCE_TRUST_MS`) |
| `receivedAt` | ms | **server** | the server's clock at first receipt |
| `by`, `byRole`, `byName` | strings | **server** | from the token: login id, role, and the login's name at the time |
| `at` | ms | **server** | `night_start(night)` |
| `late` | true or absent | **server** | a mark made before the night ended that reached the server after it, with no reason (§5 #16) |
| `afterClose` | true or absent | **server** | a non-owner's entry for a closed month, made before the close, received after it. Inert until the owner takes it (§7) |

The server's fields are overwritten on every write, whatever the phone sent. On a replay, they are set aside when the
two payloads are compared (§12).

### 3.2 The stored night, `hn-<night>`

```
{ id: "hn-2026-12-26", night: "2026-12-26", rules: 1,
  at: <night_start>, endAt: <night_end>, storedAt: <server ms>, storedLate: true | absent,
  listSet: true | false,
  list: [busId, ...],                 // the list the rules used: the buses ticked running at the end,
                                      // or, when the list was never set, the proposed one (§6)
  entries: [hz- id, ...],             // every entry of this night that the rules read
  people: { <crewId>: { mark: "duty"|"off"|"leave"|"absent",
                        busId?, seat?,                  // with duty
                        rests: "gate"|"end"|"mark"|"none",
                        entryId?,                       // with rests "mark"
                        item? } },                      // the item his mark comes from, if any
  buses:  { <busId>: { reg,                             // norm_reg of the bus's regNo when stored
                       onList: true | false | null,     // null when the list was never set
                       end: { d1, d2, con, over: [] },  // the board at the night's end
                       checks: [ { id, status, at, board: { d1, d2, con, over: [] } } ],   // this night's, by at
                       counted: "gate" | "end",
                       checkId: <id> | null } },        // the check whose reading counts, when "gate"
  items: [ { id, kind, crewId?, busId?, ref: {...}, answers: [ <answer>, <answer> ] } ],
  counts: { duty, off, leave, absent },
  busCounts: { noGate, emptySeat } }
```

- `people` holds exactly the people on the hazri that night (the roster, §6). A person not in it was not on the hazri
  that night (UI §6.2 `hzNotOnNight`).
- `buses` holds every live bus that was on the list, had a check that night, or had anybody on its seats at the end.
- A seat value is a crew id or null. `over` is a list of crew ids.
- `rests` for a running night, in the client's model only, is `"now"` (UI D20).
- `storedLate` is set when the night was stored more than an hour after it ended. The board was then read later than
  06:00 (§9).
- An `<answer>` is either `{ effects: [ { crewId, mark, busId?, seat? }, ... ] }` (possibly `[]`), or
  `{ choose: "bus" }`, or `{ choose: "buses" }`. Item kinds, answers and `ref` are listed in §6.2.

### 3.3 A closed month, `hm-<YYYY-MM>`

```
{ id: "hm-2026-12", month: "2026-12", rules: 1, at: <night_start of the month's last night>,
  closedAt: <server ms>, closedBy: <login id>, closedByName: <name>,
  nights: ["2026-12-01", "2026-12-31"],      // first and last night the close covered (from the first night on)
  people: { <crewId>: { duty, off, leave, absent } } }      // each person's totals at the close
```

---

## 4. What the client writes, for each thing a person does

Every row writes `hz-` entries only, each with `over` set to the person's current heads for that night (§6.1). "Tonight"
is the running night.

| Action (UI ref) | Entries |
|---|---|
| Seat picker "Why?": Did not come (UI §10, T2) | `{crewId, mark: "absent", via: "seat"}` for tonight |
| "Why?": On leave | `{crewId, mark: "leave", until: null, via: "seat"}` for tonight |
| "Why?": Only moving him | none |
| Seating a man marked Absent or Leave tonight (T5, `markSeated`) | `{crewId, mark: "duty", busId, seat, via: "seat"}` |
| Person's night, before it ends: Off, Absent (UI §6.2) | `{crewId, mark, via: "night"}` |
| Leave until a later night (D7) | one `{crewId, mark: "leave", until, via: "leave"}` per night, from this one to `until` |
| A shorter "until" | for each night dropped: `{crewId, mark: "clear", via: "leave"}`, its `over` naming that night's Leave entry |
| On duty, before the night ends | `{crewId, mark: "duty", busId, seat, via: "night"}` |
| A change after the night ended (UI §6.1 Save) | `{crewId, mark, busId?, seat?, reason, via: "night"}` |
| An item answered (UI §5.2) | for each effect of the chosen answer: `{crewId, mark, busId?, seat?, item, answer, via: "item"}`. If the answer has no effects: one entry with `mark: null`, with `crewId` set for a person's item and null for a bus item |
| `hazriBus` Save (UI §7.1) | per person chosen: `{crewId, mark: "duty", busId, seat, item: "empty:<busId>", answer: 1, via: "bus"}` |
| `hazriRan` Save (UI §7.2) | one `{crewId: null, mark: null, item: "unset", answer: 1, buses: [the ticked], via: "ran"}`, then, for each person seated in a counted reading of a bus left unticked, `{crewId, mark: "off", item: "unset", answer: 1, via: "ran"}` |
| "Yes, all 38 ran" | `{crewId: null, mark: null, item: "unset", answer: 0, via: "item"}` |
| Owner, a late mark in a closed month: "Leave it as stored" (UI §6.3) | `{crewId, mark: null, item: "late:<entryId>", answer: 0, via: "item"}` |
| Owner: "Take it" | `{crewId, mark, busId?, seat?, reason, item: "late:<entryId>", answer: 1, via: "night"}` |
| A supervisor or crew manager: "Take it" on a late mark he made himself (its `by` is his id, or it has none; §5 #15a) | the same, with a `reason`. Another's late mark is answered as any item, with no reason |

- Where the `hazriRan` answer is stored: in `hazri`, not in the night list. The UI left this to stage 3. The night list
  is kept as it was. A past night's list is history, and a closed month must govern the answer.
- The client writes the mark first and the seat change second (UI D17). The server never ties the two together.

---

## 5. The write rules for an entry, in order

`hazri_rules.guard_entry(rid, data, actor, old, read, now)` returns a reason or None, and corrects `data` in place.
`read(kind, key)` gives `("night", date)` the stored `hn-` or None, `("month", ym)` the `hm-` or None,
`("entries", date)` the night's stored entries, `("crew", id)` the crew record or None, and `("first", None)` the first
night. Refusals are word for word. The server answers each as any refused write is answered today: per record, in the
push response's `refused` list, as `{store: "hazri", id, reason}`, with `reason` being this string.

| # | Check | Refusal |
|---|---|---|
| 1 | role not in `HAZRI_ROLES` (`WRITE_ROLES`, before the guard) | `role may not write this store` |
| 2 | `rid` starts `hn-` or `hm-` | `the server writes the stored night and the month` |
| 3 | `old` exists: a delete, or a payload that differs beyond §12's stamped fields | `a hazri mark cannot be changed or deleted once written` |
| 4 | `rid` is not `hz-<YYYY-MM-DD>-<4..64 of [A-Za-z0-9_-]>` | `a hazri mark needs an id hz-<night>-<id>` |
| 5 | `night` is not a real date, or differs from the id's | `a hazri mark needs a night` |
| 6 | `night` before the first night | `the hazri began on <first night>` (the date written `YYYY-MM-DD`) |
| 7 | `night` more than `MAX_AHEAD` after the running night | `a hazri mark is for no more than 60 nights ahead` |
| 8 | shapes: `mark` not one of the six values; `duty` without a `busId` string and a seat in `d1 d2 con extra`; `until` on a non-Leave mark or outside `night..night+60`; `reason` not a string or over `REASON_MAX` after trim; `item` set without `answer` 0 or 1, or longer than 200; `buses` not a list of strings, or longer than 200, or on anything but `item: "unset"` with `answer: 1`; `over` not a list of `hz-` ids, or longer than `OVER_MAX`; `crewId` and `item` both null; `mark` null without `item` | `a hazri mark is not in the shape the app writes` |
| 9 | Server stamps set (§3.1). `madeAt` not a number: refused with #8's reason. Ahead of `now`: set to `now`. | — |
| 10 | **Before the night ends.** `crewId`, when set, names a live crew record (not `_deleted`) | `a mark names a person in the crew bank` |
| | Anything else goes, `clear` included. Accepted. | — |
| 11 | **After the night ends.** `mark: "clear"` | `a night that has ended takes one of the four marks` |
| 12 | `crewId` set, the stored night exists, and he is not in its `people` | `he was not on the hazri that night` |
| 13 | **The month is closed** (`hm-` exists), and the writer is not the owner: `madeAt < closedAt` stamps `afterClose` and is accepted (inert, §7); otherwise refused | `this month is closed; only the owner can change it` |
| 14 | **A change**: `reason` non-empty. `mark` must be one of the four (#11). With `duty`, `busId` must be in the stored night's `list`, or a bus with a released or approved check in its `buses` | `that bus was not on the night's list or let go at its gate` |
| | Accepted as a change. | — |
| 15 | **An answer**: `item` set, no reason. It must fit an item of the night as `settle` gives it (§7), open or settled: the item exists, `answer` indexes one of its answers, and the entry is either one of that answer's effects (same `crewId`, `mark`, `busId`, `seat`), or `mark: null` with `crewId` null or the item's person. For `choose: "bus"`: `mark: "duty"`, `busId` the item's bus, `seat` in `d1 d2 con`, and the person on the roster. For `choose: "buses"`: `mark: null` with `buses`, or `mark: "off"` for a man on the roster who, in the night as `settle` gives it, is on duty on a bus the item asked about (`ref.buses`) that the latest "which ran" answer left unticked. The latest is the item's `mark: null` answer-1 entry with `buses` that is neither deleted nor `afterClose`, by `receivedAt` and then id; with none, no Off fits. That Off is exactly what `setRan` writes (`next/sheets/hazri.js`), and any other is a change that needs a reason (#17) | (if it does not fit, go to #16) |
| 15a | **His own late mark**: an answer that fits (#15) and takes a `late:` item, `answer` 1, from a supervisor or a crew manager, when the late entry's `by` (stamped by the server, §3.1) is the writer's own id, or the entry has no `by`. Refused, and not sent on to #16: a `madeAt` before the end does not make it another late mark. With a reason it is #14's change: the bus check applies, the mark moves, its line carries the reason, and the item goes, since what it offered now stands. Answer 0 (keep the stored mark), another person's late mark and the owner are not held to it. An `afterClose` late item is the owner's: in a closed month a supervisor's or crew manager's answer is stopped at #13 first | `taking a late mark you made yourself needs a reason` |
| | Accepted as an answer. | — |
| 16 | **A late arrival**: no reason, and `madeAt` (as corrected) before the night's end. Stamped `late: true` and accepted. It changes nothing by itself. If it differs, it becomes a `late:` item (§7) | — |
| 17 | Anything else after the night ends | `a change to a night that has ended needs a reason` |

- If the stored night does not exist yet after the night has ended (the close has failed, §9), steps 12, 14 and 15
  judge against nothing. #12 and #14 are skipped. #15 fits only nothing, so the entry goes to #16 or #17. `settle`
  later shows anything for a person not on the roster as not on the hazri.
- The owner's entries in a closed month follow #14 to #17, as in an open month. An owner's change still needs a
  reason.
- **The change log.** `hazri` joins `CHANGELOG_NO_ADD`: a mark is a log already. An entry accepted at #14 writes one
  line itself, action `"change"`, store `hazri`, in the push's own transaction. Its about is
  `{"crewId": <crewId>, "date": <night>}`, and `_CL_ABOUT["hazri"] = ("crewId", "date")` says so. Its fields are
  `{"mark": [<the effective mark before>, <the new mark>], "reason": [null, <reason>]}`. An entry that takes a `late:` item
  (§7: no reason, `mark` set, its answer 1) writes a line too, for of all the answers it alone can set any mark on any
  bus: the same action and about, fields `{"mark": [<before>, <new>]}` and no reason. A supervisor's or crew manager's
  take of his own late mark carries a reason (#15a), and its line is #14's, the reason with it. Its answer 0 says what
  already stood, and writes none; so does a taken late mark whose mark and bus are what stood. In either line, when
  both marks are `duty` the fields add `"busId": [<the bus before>, <the new bus>]`. Only the owner reads the log
  (unchanged). The owner's log sheet needs a word for the store: `CL.THINGS.hazri` in `next/sheets/changelog.js`, in
  English and Hindi (§13). `test_next_changelog.js` stays red until it is there.

---

## 6. How a night is proposed

`hazri_rules.propose_night(inp) -> dict` is the one function. Its output is the `hn-` body of §3.2, without `id`,
`storedAt`, `storedLate` and `entries`. The server calls it once, at the night's end. The client mirror calls it for a
running night, with `ended: false`. A future rule ("a bus away on a round trip", Q11) is a clause here and a row in
§6.2.

**Input** (JSON; the same on both sides, and the shape of each vector in `hazri_vectors.json`):

```
{ night, ended: bool, at: <ms; night_end when ended, now when running>,
  crew:    [drivers records as stored: { id, name, crewRole, busId, driverSlot, status, userId, _deleted }],
  logins:  { <login id>: <role> },
  buses:   [buses records: { id, regNo, _deleted }],
  list:    <the nl-<night> record> | null,
  checks:  [gate check records whose stamped `night` is this night],
  entries: [hz- records of this night] }
```

The function filters for itself, so both sides filter alike. When `ended`, it reads only the list's bus entries whose
`at` is before the input's `at`, and only hz- entries whose `receivedAt` is before it. It never reads an entry stamped
`afterClose`.

**Rules, in order.**

1. **The roster.** Each crew record that is not `_deleted`, whose `status` is neither `left` nor `archived`, whose
   `crewRole` is `driver`, `conductor` or absent (absent counts as a driver, as in `seats.js`), and whose `userId` is not
   the id of a login with a role other than `driver` or `conductor`. A login id that names no login does not take
   anyone off. Read at the night's end (or now, for a running night).
2. **The board at the end.** `seats_of(crew)` is the seat rule of `v2/seats.js`, ported exactly. Only active, live
   records with a `busId` sit. No `crewRole` means a driver. The conductor is the first active conductor in id order,
   and later conductors overflow. Drivers, in id order: `driverSlot` 1 or 2 takes that seat if free, the rest fill free
   seats, and a third driver overflows. This gives each bus `{d1, d2, con, over}`.
3. **Each bus's readings.**
   - Its gate readings are its checks with status `released` or `approved`, each with its stamped `board` and
     `boardAt`.
   - It is **held** when it has a check with status `held` or `awaiting`, and no gate reading.
   - A bus with only `open` checks counts as having no check.
   - `counted` is `"gate"` with the latest gate reading (by `boardAt`) when it has one. Otherwise it is `"end"`, with the
     board at the end.
4. **The list.** `listSet` is true when the `nl-` record exists. The list is then its buses with `running: true`
   (and, when ended, a stamp before the input's `at`). When the list is unset, the proposed list is every bus with anybody in d1, d2 or con at the
   end, plus every bus with a gate reading. An ended night with an unset list raises the `unset` item when that
   proposed list has a bus. An empty one asks nothing: neither answer could move anybody, since "which ran" writes Off
   only for a man on a bus the item asked about (§5 #15), and a garage with no crew on a bus would be asked every
   morning and could not close its month.
5. **Bus items** (a set list only):
   - **`offlist:<busId>`**: a bus with a gate reading that is not on the list.
   - **`held:<busId>`**: a held bus on the list.
   - **`empty:<busId>`**: a bus on the list with no check (or only open ones) and nobody in d1, d2 or con at the end.
6. **Each person on the roster.** First, his hand mark (§6.1). Then:
   - **Two or more different heads**: item `marks:<crewId>`. The latest head by `madeAt` is proposed (ties broken by
     `receivedAt`, then by id).
   - **Head `duty`**: On duty, `rests: "mark"`. The bus and seat are where he sits in a counted reading of a bus on the
     list (or an off-list bus with a gate reading). Otherwise they are the entry's.
   - **Head `absent` or `leave`**, while he sits in d1, d2 or con of a counted reading of a bus on the list: item
     `seated:<crewId>`, with his mark proposed. Otherwise that mark, `rests: "mark"`.
   - **Head `off`**: Off, `rests: "mark"`.
   - **No hand mark**: his places are the (bus, seat) pairs where he sits in d1, d2 or con of a counted reading, on a
     bus on the list or an off-list bus with a gate reading.
     - Two places from two gate readings: item `two:<crewId>`, with the later reading proposed.
     - A gate place and an end place: the gate place, with no item. A gate reading beats an end reading.
     - One place: On duty there, with `rests` set to the reading's kind. If the bus is held or off-list, its bus item
       covers him, and he takes its proposed answer.
     - No place, but he is in `over` of a counted reading on a list bus: item `over:<crewId>`, Off proposed.
     - Otherwise: Off, `rests: "none"`.
7. **Counts.** `counts` comes from the proposed marks. `busCounts.noGate` is the buses on the list with no gate
   reading. `busCounts.emptySeat` is the buses that ran (with a gate reading, or on the list with anybody seated) whose
   counted reading has d1 or con empty.
8. **Order of `items`.** `unset` first, then bus items by `reg`, then person items by crew id. The screen may reorder,
   as long as `unset` stays first (UI §17).

### 6.1 Heads

A person's **heads** for a night are his entries (with `mark` not null) that no other of his entries for that night
lists in `over`.

- A `clear` head is dropped when another head exists.
- If only `clear` heads are left, he has no hand mark.
- Two heads are **different** when their marks differ, or when both are `duty` and their `busId` differ.
- Identical heads agree, so a duplicate is harmless.

The client sets `over` to the ids of the heads it holds when it writes. The server checks only the shape of `over`.

### 6.2 Items, their ids, answers and effects

An item's id is `<kind>:<subject>`. Crew and bus ids never contain `:`. Effects name exactly the entries an answer
writes (§4).

| Kind, id | Raised when | `ref` | Answer 0 (proposed, and what is stored) | Answer 1 |
|---|---|---|---|---|
| `unset` | ended night, list never set, and the proposed list has a bus | `{buses: [proposed list]}` | `{effects: []}`: all those buses ran | `{choose: "buses"}` |
| `empty:<busId>` | §6 rule 5 | `{}` | `{effects: []}`: it did not run | `{choose: "bus"}` |
| `held:<busId>` | §6 rule 5 | `{checkId}` (the latest held or awaiting) | It went later: d1, d2, con at the end, each `duty` on this bus and their seat | It did not go: the same people, each `off` |
| `offlist:<busId>` | §6 rule 5 | `{checkId}` | It ran: d1, d2, con of the counted gate reading, each `duty` | It did not run: the same people, `off` |
| `seated:<crewId>` | head `absent` or `leave`, and seated | `{entryId, busId, seat, counted, checkId?}` | `[{crewId, mark: <head>}]` | `[{crewId, mark: "duty", busId, seat}]` |
| `two:<crewId>` | two gate places | `{checks: [later id, earlier id]}` | `duty` on the later bus and seat | `duty` on the earlier |
| `over:<crewId>` | only in an overflow | `{busId, counted, checkId?}` | `[{crewId, mark: "off"}]` | `[{crewId, mark: "duty", busId, seat: "extra"}]` |
| `marks:<crewId>` | two or more different heads before the end | `{entries: [head ids, latest made first]}` | the latest head's mark (with its bus and seat) | the next head's mark |
| `marks:<crewId>:<entryId>` | after the end, two or more different heads among the changes and answers (§7) | the same | the same; `<entryId>` is the latest head | the same |
| `late:<entryId>` | after the end, a late arrival that differs from his effective mark (§7) | `{entryId, afterClose?: true}` | `[{crewId, mark: <effective>, busId?, seat?}]`: what was stored | `[{crewId, <the late entry's mark, busId, seat>}]` |

- `empty`, `unset` and `late` answers with `{effects: []}` are written as one `mark: null` entry.
- A held bus that is not on the list raises nothing, and its crew follow §6 rule 6.
- A bus let go at the gate is never `empty` or `held`.

---

## 7. After the night ends: `settle`

`hazri_rules.settle(stored, entries, month, now) -> dict`. The server uses it for the guard (§5 #15) and for Close. The
client mirror uses it for every ended night it draws.

```
{ people: { <crewId>: { mark, busId?, seat?, rests, entryId? } },
  items:  [ <§3.2 item> + { settled: <entry id> | null, derived?: true, afterClose?: true } ],
  open: <number of items with settled null and no afterClose>,
  afterClose: [entry ids still waiting for the owner],
  counts: { duty, off, leave, absent } }
```

1. **Post entries** are this night's entries whose id is not in `stored.entries`.
2. **Settled.** An item (stored or derived) is settled by the first entry, by `receivedAt` then id, that names it in
   `item`. Pre-end entries count: a running-night answer settles the same item if the stored night raised it.
3. **Effective marks.** For each person in `stored.people`, look at his post entries that are not `late` and not
   `afterClose`, and that carry a mark and either a reason or an item.
   - None: the stored mark stands.
   - Otherwise take their heads (§6.1). With one head, or heads that agree, his mark is that head's, with
     `rests: "mark"` and its `entryId`.
   - With different heads, he gets the derived item `marks:<crewId>:<latest head id>`, and the latest is counted.
4. **Late arrivals.** Each post entry stamped `late` (or `afterClose`) whose mark is not null, and differs from his
   effective mark (by mark, and by `busId` for duty), raises `late:<entryId>`. An `afterClose` one is marked
   `afterClose: true`: it is listed for the owner and never counts in `open`.
5. **Counts** come from the effective marks.

Close counts `open` over every night of the month (§10.1). The Inbox (owner and supervisors, from 09:00 the morning
after) and the Tonight row use the same `open`.

---

## 8. Gate checks: the server's stamps

On every write to `gatechecks` that the gate guard accepts:

| Field | Set | Then |
|---|---|---|
| `night` | at first receipt: `night_of(server now)`, but for a check that sat on the phone: when its `startedAt` is more than 10 minutes (`TRUST_MS`) and less than 20 hours before that first receipt, and falls in a night that has ended, it keeps `night_of(startedAt)` (`hazri_close.night_at_receipt`) | kept from the stored check, whatever a phone sends |
| `receivedAt` | at first receipt: server now | kept |
| `board`, `boardAt` | at first receipt, and on every accepted write whose `status` differs from the stored one: `seats_of(crew the server holds)` for this bus, and server now | kept when the status does not change |

- Before the gate guard runs, these four fields in `data` are replaced by the stored values, or removed when there is no
  stored check. A phone can neither forge them nor be refused for lacking them. The office's go-or-hold check ("the
  office decides go or hold; it does not change the check") therefore compares like with like.
- They are not in `GATE_FIXED`. They join `_REPLAY_STAMPED["gatechecks"]`.
- `date` (the phone's calendar day) is unchanged. Readers of the night use `night`. For a check from before this build,
  with no `night`, the close uses `night_of(startedAt)`.
- The existing refusal of a `startedAt` more than 5 minutes ahead is unchanged (§0 point 12).
- **A check that sat on the phone** (passed at 21:00 with no signal, first received at 07:00) keeps the night it was
  started in. Stamped with the server's night it would be the next night's gate reading of that bus, its board read at
  07:00, and Tonight would take it as that night's check. The night it keeps was stored before the push applied the
  check (§9: the close runs first), so it changes no stored night. The phone's clock can only move a check back, and
  by less than a day: a start 20 hours or more before receipt, a phone a whole day behind, or one in the running night
  takes the server's night. A resend the next evening cannot be told from a phone a day behind.
- Next's Tonight takes a check as tonight's when its `night` equals the running night. That replaces the 20-hour
  window (UX §10). This is the frontend's change, and this field is what makes it possible.

---

## 9. The night is stored

`hazri_close.close_due(src, now)` stores every night from the first night up to `night_of(now) - 1` that has no `hn-`,
oldest first, at most 7 per call, wherever the gap is: when the owner moves the first night earlier, the nights before
the stored ones are due too.

- **Who calls it.**
  - `push()`, inside its transaction, right after `_base_rev`, before any record is applied.
  - `/pull`, `GET /hazri/month`, `POST /hazri/close`, and `/health` (whose cron runs every 2 minutes), each before its
    own work.
  - Any other server route that writes `drivers`, `nightlist` or `gatechecks`, inside its transaction before it writes.
- **Cheap when done.** Each container remembers the last night it knows is stored, and calls after that return at once.
  The first call in a container after 06:00 reads one count: the stored nights from the first night to the one due, by
  the primary key's range (`hn-<first>` to `hn-<due>`). Measured in `4cb2ea7`, median of 200 with three years of nights
  and 80,700 other rows: 0.034 ms on SQLite and 0.401 ms on Postgres 16, against 0.004 and 0.098 for the one row.
- **Never costs a request.** It runs behind a savepoint (SQLite and Postgres). An exception rolls back to the savepoint,
  is logged by its type only, and leaves the request to go on. The container then waits 60 seconds before trying again.
- **Under the write lock.** It takes the writers' lock, `src.lock()` (`_base_rev`: the advisory lock on Postgres, held
  to the end of the transaction), before it reads which nights to store, so that read includes whatever another
  container has just stored and every night it writes takes its rev under the lock. It then checks that `hn-<night>` is
  absent and writes with `_upsert_record`. `_HazriSrc.write` refuses a night written without the lock. Two containers
  cannot both store a night (the second finds the first's record), and no stored night takes a rev below one a phone
  has already read past.
- **What it reads, for night N**:
  - every crew record;
  - the logins from the `users` table (id and role);
  - every live bus;
  - `nl-N`;
  - the gate checks whose `night` is N, read by the row's `updatedAt >= night_start(N) - 1 h` and then filtered on
    `night` (or on `night_of(startedAt)` when there is no `night`);
  - the entries whose id starts `hz-N-`, by the primary key.
- **What it writes**: `propose_night(...)` with `ended: true` and `at = night_end(N)`, plus `id`, `storedAt`, `entries`
  (the ids it read) and `storedLate` when `now - night_end(N) > 1 h`.
- **The board is read as the server holds it when the night is stored.** With the cron and the close-before-write in
  `push()`, that is the board at 06:00. When a night is stored late (the server was down), `storedLate` says so.
- **`/health`** gains `"hazri": {"first", "last", "due", "behind", "ok"}`. `behind` is the number of ended nights since
  the first night that have no `hn-`, counted from the first night wherever they fall, not from the last stored one. `ok` is false when `behind > 0` and it is more than 15 minutes past 06:00 IST. The
  body's other fields are unchanged, and `permsOk` includes `assert_hazri_roles`. A green `ok` is read from the stored
  records, never from "the call returned".

---

## 10. Endpoints

All of these are new. The existing routes do not change, except as §8, §9 and §11 say.

| Method, path | Auth | Roles | Request | 200 answer | Errors |
|---|---|---|---|---|---|
| `POST /hazri/close` (and `/v1/hazri/close`) | session | `HAZRI_CLOSERS` (owner) | `{"month": "YYYY-MM"}` | `{"ok": true, "already": false, "record": {store, id, data, updatedAt, rev}}`. Closed before: `already: true` with the stored record | 401 `unauthorized`; 403 `forbidden`; 429 `too many requests` (the existing limiter's answer); 400 `bad_month`; 409 `not_ended` (the month's last night has not ended); 409 `not_stored` (a night from the first night to the month's end has no `hn-`, or the month is wholly before the first night); 409 `items_open` with `{"open": n, "nights": [{"date", "n"}]}`, oldest first |
| `GET /hazri/month?ym=YYYY-MM` (and `/v2/data/hazri/month`) | session | `HAZRI_ROLES` | — | `{"month", "firstNight", "records": [{store, id, data, updatedAt, rev}], "serverTime"}`: the month's `hn-`, `hz-` (every `hz-<night>-` of its nights) and `hm-` | 401 `unauthorized`; 403 `forbidden`; 429 `too many requests`; 400 `bad_month` |

### 10.0 The client's two calls (slice H2, in `v2/sync.js`)

Next cannot reach the session token, and no file of the app but `v2/sync.js` may ask the network
(`test_v2_own_answers.js`). So the two routes have wrappers there, in the shape of `Sync.changelog`:

| Call | Asks | Answers |
|---|---|---|
| `Sync.hazriClose(ym)` | `POST baseUrl() + '/hazri/close'`, body `{"month": ym}`, `authHeaders` | `{ok: true, body}` on 200; `{failed: status, body}` on any other status, with `body` the parsed JSON or null (the 409 `items_open` body included); `{offline: true}` when the browser is offline or the request throws |
| `Sync.hazriMonth(ym)` | `GET ownAnswer('/hazri/month?ym=' + ym)`, `authHeaders`, `cache: 'no-store'` | the same three shapes |

- Both are exported on `Sync` beside `changelog`. Neither writes anything to the device's store.
- `test_v2_own_answers.js` holds the client's `/v2/data` paths equal to `OWN_ANSWER_ROUTES`. It is red from the moment
  one of H2 (`ownAnswer('/hazri/month`) or H5 (`"/hazri/month"` in the list) lands until the other does. The integrator
  lands them together.

### 10.1 Close

1. Run `close_due`.
2. If `hm-<month>` exists, answer 200 with `already: true`.
3. Check, in order, `not_ended`, then `not_stored`.
4. Run `settle` on each night from `max(first night, the 1st)` to the month's end, with that night's entries. If any
   has `open > 0`, answer `items_open`.
5. Otherwise, under the write lock, write `hm-` (§3.3) if it is still absent, and answer 200 with the record.
   - The totals come from the effective marks.
   - The write takes no change-log line. The record is the log.

The client applies the returned record as it applies a pulled record, or waits for its next pull. The UI shows "closed"
only after this 200 (UI §8.3, D24).

### 10.2 The month

- `/v2/data/hazri/month` joins `OWN_ANSWER_ROUTES`.
- It is read by id prefix on the primary key: `id LIKE 'hn-YYYY-MM-%'`, `id LIKE 'hz-YYYY-MM-%'`, `id = 'hm-YYYY-MM'`.
  It never goes through the send window.
- The client holds the answer in memory for the open sheet, and does not write it to its store. It would be pruned
  anyway, and never pushed.
- Rate bucket: `sync`.

---

## 11. Reading: who receives what, and how much

- **Who.** §1. For the six other roles, `hazri` is in `never_for(actor)`, so `pull()` leaves it out in SQL, on both
  statements. `/pull?store=hazri` gives them nothing.
- **How much.** `HAZRI_HISTORY_DAYS`, from the env, default 70, raised to 62 if set lower.
  - `hazri_rules.window_floor(now, days)` returns `(night_floor, month_floor)`, where
    `night_floor = night_of(now - days * 86400000)` and `month_floor` is its first 7 characters.
  - `hazri_rules.kept(id, now, days)`: an `hm-` id when `id[3:10] >= month_floor`; any other id when
    `id[3:13] >= night_floor`.
  - `hazri_rules.kept_sql(now, days)` gives the same rule as SQL on the `id` column, with its two bound values:
    `(store<>'hazri' OR (substr(id,1,3)='hm-' AND substr(id,4,7)>=?) OR (substr(id,1,3)<>'hm-' AND substr(id,4,10)>=?))`.
  - `pull()` adds it to both statements, after the own-rows fragments, in the main and the `only` paths alike.
    `redact_for` calls `kept` for `hazri` as the backstop.
  - A test proves the two agree over a sweep of ids and instants.
  - `hazri` is **not** in `HISTORY_DAYS`, so the rule has one home.
- **The phone.** `v2/cache.js` `LOCAL_HISTORY_DAYS.hazri = 100` (70 + 30, per that file's rule).
- **A mark the server never took.** At start and when a person's copy opens, `v2/sync.js` puts back on the list to
  send each `hz-` entry of the copy that has no `receivedAt`, before the first tick, except one the server refused
  (`requeueMarks`). The list is in the small storage, which Chrome writes to the disk well after IndexedDB has the
  record: a power cut in between kept the mark on the phone and off the list. It relies on two things the server
  does (`test_hazri_server.py` 3c and 3d): a mark it takes is stored above the phone's own stamp, so the next pull
  brings it back with its `receivedAt`; and the phone's copy sent again is the same write (§12).
- **Measured in slice H5, on the fleet fixture**, before this window is called right:
  - the first sync's bytes and pages for a crew manager with 70 nights stored, and with 365;
  - the time to store one night;
  - a gate check push, before and after the stamps.

  If the numbers name a different window, it is an env value. The contract's shapes do not change.

---

## 12. Idempotency, per write

| Write | Sent twice, or retried after a lost answer | Why |
|---|---|---|
| A `hz-` entry | Applied silently: stored once | Its id is minted once on the device and travels with every retry. `_REPLAY_STAMPED["hazri"]` = `("madeAt", "madeAtUnverified", "receivedAt", "by", "byRole", "byName", "at", "late", "afterClose")`, so a retry that differs only in the server's fields is the same write, a phone's start-up sending again (§11) included. Any other difference is refused (§5 #3) |
| A double tap, or two phones answering the same item | Both land, as two entries | Identical heads agree (§6.1). The second entry fits the settled item (§5 #15 takes settled items too), so it is not refused |
| A gate check's stamps | Kept from the first receipt | §8; they join `_REPLAY_STAMPED["gatechecks"]` |
| Storing a night | One `hn-` | Insert-if-absent under the write lock (§9) |
| `POST /hazri/close` | 200 `already: true` | Insert-if-absent under the write lock (§10.1) |
| `hazriFirstNight` | One value | `INSERT ... ON CONFLICT(k) DO NOTHING` |

---

## 13. The seam with the frontend

- **What the frontend lead builds against.**
  - One word, in a file of theirs that the server's change makes red: `CL.THINGS.hazri` in
    `next/sheets/changelog.js` (English "Hazri", Hindi of their choice). Without it, `test_next_changelog.js` fails as
    soon as `WRITE_ROLES` holds `hazri` (§5).
  - The record shapes (§3).
  - The write table (§4).
  - The refusal strings (§5), which are shown as `shNotSaved` (with no new words).
  - The endpoints (§10).
  - `NextHazri.STORES`: `['hazri', 'drivers', 'nightlist', 'gatechecks', 'buses']`, plus `users` for the roster rule's
    logins (whatever store or roster the client already reads them from).
- **The two calls**, `Sync.hazriClose(ym)` and `Sync.hazriMonth(ym)` (§10.0).
- **The logins for the roster rule** come from the `users` store: the server writes `{id, name, role}` for each login
  it makes, and every role receives it (`STORE_READ_ROLES["users"]` is all roles).
- **The mirror.** `NextHazri.rules` in `next/sheets/hazri.js` (the frontend lead's file) holds `nightOf`, `nightStart`,
  `seatsOf`, `propose(inp)`, `settle(stored, entries, month, now)`, `kept(id, now, days)` and the §2 constants, with the
  same JSON in and out as §6 and §7.
- **The vectors.** `hazri_vectors.json` at the repo root is written by slice H1 and owned by the backend. It holds:
  - `nightOf` (§2);
  - `seats` (the seat rule, also checked against `v2/seats.js` itself);
  - `propose`: inputs, and the expected `people`, `items`, `counts` and `busCounts`;
  - `settle`: the stored night, the entries and the month, and the expected output.

  The server's test runs every vector through `hazri_rules`. The frontend's test runs every vector through the mirror.
  A rule change is a vector change first, and both go red until both sides follow.
- **What the client must not do.**
  - Write `hn-` or `hm-`.
  - Stamp `receivedAt`, `by` or `late`.
  - Take a phone's clock as a gate check's night.
  - Show a month as closed before Close's 200.
  - Draw an `hn-` it does not hold as a night with nobody on duty. A missing ended night after the first night is
    "being stored", and a night older than the window is "Needs a connection".

---

## 14. Rollout cost, and what the owner does

- **Read scope.** Adding `hazri` changes `read_scope_digest` for owner, supervisor and crewmanager. Each of their
  devices rewinds both cursors at its next sign-in and drains everything again once (`v2/sync.js` 1352-1371). That is
  the same cost the insurance tracker had. The other six roles see no change.
- **`DB_VERSION` 31 to 32.** As in every store before it, an upgrade waits while the app is open twice in one browser
  (`v2/db.js` handles `blocked`).
- **The first night** is the night running at the first request after deploy. Nothing needs setting. If the owner
  wants another start, he sets `HAZRI_FIRST_NIGHT`; that is his call.
- **No SQL to run, and no new infrastructure.** The cron is the existing `/health` one.
- Deploying is the owner's step.
- The two data-check queries (`crew-hazri-datacheck.md`) are read-only, and he alone runs them on production.

---

## 15. Server tests for UX §10's checks

Each is written before the code it covers and fails until then. "Where" names the slice and the file.

| UX §10 check | Where | How |
|---|---|---|
| The office's and a driver's token pull no marks | H0 `test_hazri_perms.py`; H5 `test_hazri_server.py` | Server-written `hz-`, `hn-` and `hm-` records. `pull(0, actor=office/driver/...)` and `pull(..., only=["hazri"])` return none, and the SQL skip list holds `hazri`. Owner, supervisor and crew manager get all three |
| A supervisor's change to a closed month is refused | H1 `test_hazri_rules.py`; H5 | `guard_entry` returns `this month is closed; only the owner can change it`. Through `push`: refused; the owner's with a reason is accepted |
| A change to an ended night without a reason is refused | H1; H5 | #17, including the fake-item bypass: an `item` that is not on the night, or an answer that does not fit, with `madeAt` after the end, is refused. With `madeAt` before the end, it is stored `late` and changes no mark |
| Close with an item open is refused | H4 `test_hazri_month.py`; H5 | `close_month` gives `items_open` with the nights. The route answers 409 and writes no `hm-` |
| Two different marks for one person and night both land and make an item | H1; H5 | Two entries, neither in the other's `over`: both stored, and the stored night has `marks:<crewId>`. After the end, two changes: the derived `marks:<crewId>:<id>` |
| A man taken off with "Did not come" and seated again is On duty | H1 | Absent, then duty with `over: [absent]`, then seated: On duty, no item |
| A man whose seat was given to another is not On duty unless a "Why?" said so | H1 | The board has B on d1 and A unseated: A Off (`rests: "none"`), B On duty |
| A man in the overflow is an item | H1 | Third driver: `over:<id>`, Off proposed |
| A man moved from a held bus to a released one is On duty once, on the released one | H1; H5 | Held bus X (end reading without him), released bus Y (gate reading with him): duty on Y, no `two`, and `held:X` without him |
| A gate check from a phone set 15 minutes fast reads the board at the server's time | H3 `test_hazri_close.py`; H5 | `stamp_gate` takes the board, `boardAt` and `receivedAt` from its `now`, and reads `startedAt` only for the night of a check that sat on the phone (§8). Through `push`: 4 minutes fast and 15 minutes slow give `boardAt` equal to server now. 15 minutes fast is refused by the existing rule, with nothing stored (§0 point 12). Started 21:00 and first received 07:00: the night it was started in, and the next night's stored record does not count it; 4 minutes slow at 06:02, a day behind, or received 21 hours after its start: the server's night |
| A gate check started at 01:00 does not show as tonight's the next evening | H3; H5 | Server now = 27 Dec 01:00 IST gives `night: "2026-12-26"`; a phone set to yesterday gives the same |
| A bus ticked at 00:30 lands on the evening's list | client test (frontend); H5 server half | A tick with server `at` = 27 Dec 00:30 into `nl-2026-12-26` counts in that night's stored list |
| Call and Send are not offered for a number on two crew records | client only | — |

Beside these, each slice has its own red-by check (`crew-hazri-backend-slices.md`).

---

## 16. Decisions made here, and what needs a yes

**For the thread lead (needs a yes before H2 merges):**
- **H2 touches `v2/db.js`, `v2/sync.js` and `v2/cache.js`** (§0 point 11): store rows, `DB_VERSION` 32, the
  `readNewStores` fallback, and one prune row. Without them there is no offline hazri. The insurance tracker set the
  precedent. If the answer is no, the hazri is online-only, and UX §6's first paragraph must be rewritten by stage 1.

**For the owner, through the thread lead (nothing is built differently until he answers):**
- **A phone more than 5 minutes fast cannot start a gate check today** (§0 point 12). Loosening that is a gate-check
  change, not a hazri one.

**Left to stage 3 by the UI, decided here:**
- The store's name and shape (§3), and where the `hazriRan` answer lives (§4: in `hazri`).
- That item answers are mark entries (§0 point 5).
- That a check's reading is re-read on each status change, so a release's reading is the board when it was released.
- Older months come from `GET /hazri/month`. Seventy nights stay on the phone, pending H5's measurement.
- The first night is automatic (§2).

---

## 17. Changes after publishing

| Date | Change | Why | Who was told |
|---|---|---|---|
| 2026-12-26 | **Added §10.0**: `Sync.hazriClose(ym)` and `Sync.hazriMonth(ym)` in `v2/sync.js` (slice H2), and the note that `test_v2_own_answers.js` ties H2 to H5. In §13, a pointer to them and where the logins come from. Nothing published before was changed | The frontend lead's cut (`crew-hazri-frontend-slices.md` §5 S15) is written against these two calls. Next cannot reach the token itself | The frontend lead, through this table and the same message that hands over the cut |
| 2026-12-27 | **§6 rule 4 and §6.2**: an ended night with an unset list raises `unset` only when the proposed list has a bus. Both sides (`hazri_rules.py`, `next/sheets/hazri.js`) and two vectors | Review the-flow-5: a garage with buses and no crew on them was asked "Yes, all 0 ran" for every ended night, and its month could not close until each was tapped. No answer to such an item could change a mark | The frontend lead, through this table: the mirror changed in the same commit |
| 2026-12-27 | **§5 #15**: Off through a `choose: "buses"` answer fits only a man on duty on a bus the item asked about that the latest "which ran" answer left unticked (`hazri_rules._left_unticked`, in `07d7d85`). The text said any man on the roster | Review authorization-1: with the old fit, anybody in the three hazri roles could move a stored night's mark to Off with no reason and no line in the log | The frontend lead, through this table: `setRan` already writes exactly this, nothing on the phone changes |
| 2026-12-27 | **§5, the change log**: taking a `late:` item (answer 1) writes a `change` line with the mark before and after, and none when it says what stood; a line between two `duty` marks adds `busId` before and after (`sync_server._hazri_change_line`, in `07d7d85`). The text named #14's line only | Review authorization-1: a taken late mark asks no reason and can set any mark on any bus, so a made-up `madeAt` could move a stored mark with nothing in the owner's log | The owner's log sheet reads the fields it is given; nothing to change there |
| 2026-12-27 | **§8 and the §15 row on a phone 15 minutes fast**: a gate check that sat on the phone (its start more than 10 minutes and less than 20 hours before its first receipt, in a night that has ended) keeps the night it was started in (`hazri_close.night_at_receipt`, in `d7576d5`). The text said the night was always the server's and `startedAt` never read | Review the-data-1: a check passed at 21:00 and first received at 07:00 was the next night's gate reading of that bus, read at 07:00, and Tonight took it as that night's check | The frontend lead, through this table: Tonight reads `night` as before |
| 2026-12-27 | **§9**: the first call after 06:00 reads a count of the stored nights by the primary key's range, not one row (`4cb2ea7`); `close_due` takes `src.lock()` before it reads what to store, and a night written without it is refused (`0421510`); due nights and `behind` count from the first night wherever the gap is (`4cb2ea7`) | Reviews the-data-2 and the-data-3: a first night moved earlier left its nights unstored with `/health` ok and Close refused for good; and nothing went red when a stored night took its rev outside the lock | Nobody outside the server: no shape changed |
| 2026-12-27 | **UX §6, "Two people at once"**: a gate check's night is the server's clock but for a check that sat on the phone, as §8 above (`d7576d5`). The UX said always the server's clock | The same change as §8; the UX is where the owner reads it | The owner, through the UX |
| 2026-12-27 | **§11, a mark the server never took, and §12**: at start and when a copy opens, `v2/sync.js` sends again each `hz-` entry of its copy that has no `receivedAt` and was not refused (`requeueMarks`) | Review the-floor-1: the list of what is still to send is in the small storage, written to the disk well after IndexedDB; a mark made with no signal and a power cut in between was on the phone, shown as made, and never sent. The fault is the data layer's and older than the hazri | Nobody: no shape changed, and the server already took a mark sent twice as one |
| 2026-12-28 | **§5 #15a, and a row in §4**: a supervisor or crew manager who takes (answer 1) a `late:` mark whose entry's `by` is his own id, or that has none, gives a reason: refused without one, `taking a late mark you made yourself needs a reason`; with one it is #14's change and its line carries the reason (`hazri_rules._own_late`, in `c4b2b73`). Keeping the stored mark, another's late mark and the owner are as before | The owner's decision on review authorization-1's question (assembly 7.9): without it a person could mark after the end with an earlier `madeAt` and approve his own late mark with no reason | The frontend lead, through this table: the late card asks a reason when the entry's `by` is `ctx.user.id` or missing and the user is not the owner. Until it does, that take is refused and lands on the person's refused list with this sentence |
