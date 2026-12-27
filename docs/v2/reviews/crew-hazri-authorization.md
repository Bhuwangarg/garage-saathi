# Crew hazri: review, authorization only

**Stage 5 of `docs/v2/PIPELINE.md`. Slug: `crew-hazri`. One lens: who the SERVER lets in, and to what.** Reviewed
2026-12-27 at `894f63b` on `claude/project-thread-knaref`. Read against `crew-hazri-ux.md`, `crew-hazri-ui.md`,
`crew-hazri-contract.md` and `crew-hazri-assembly.md`.

## Verdict: SHIP on this lens. Fix authorization-1 before the first month is closed

The role boundary holds, and the server holds it, not the screens. I sent every request below myself, as all eight
roles, over real HTTP to a local `sync_server.py`. No role outside owner, supervisor and crew manager gets a single
hazri record or a month, by any path or alias. Only the owner can close a month. Nobody but the owner can change a
closed month. Crew phone numbers reach only the three PII roles. Every server rule in UX §10 that I removed turned
its test red.

One should-fix: inside the three roles, the rule that a change to an ended night needs a reason, and puts a line in
the owner's change log (UX §3.6, §10), can be got round. You answer an item you raised yourself. It is not a role
crossing, and it cannot reach a closed month, but it is a hole in the salary evidence's audit trail.

How I ran it: a throwaway SQLite file outside the repo, eight throwaway logins whose tokens I made in that file, two
local servers on ports of my own (18797, 18798). Both are stopped. I broke rules only in a copy of the tree outside the
repo. `git status` on the repo is clean. Nothing touched production.

---

## Findings, worst first

### authorization-1 (should-fix): a supervisor or crew manager can change an ended night with no reason and no change-log line, by answering an item he raised himself

**Where:** `hazri_rules.py:581-587` (`guard_entry`: an entry whose `madeAt` is before the night's end and has no
reason is stored `late` and accepted. An answer that fits any item of the night, open or settled, needs no reason).
`hazri_rules.py:499` (`_fits`: for the `unset` item's `choose: "buses"`, `mark: "off"` fits *anyone on the roster*).
`hazri_rules.py:417` (`settle`: any entry with an `item` and a mark is a change). `sync_server.py:7847`
(`_hazri_change_line` writes nothing for an entry without a reason). Contract §5 #15 and #16 say exactly this, so the
gap is in the contract as well as the code.

**Case A: a late mark made up, then taken.** December is open. The night of 2026-12-25 has ended and is stored with
Test Bala On duty (b1, the board at the end). As the crew manager:
1. Push `hz-2026-12-25-fk0001` `{crewId: d-bala, mark: absent}`, no reason, `madeAt` now. Refused: "a change to a
   night that has ended needs a reason". The rule holds this far.
2. Push the same as `hz-2026-12-25-fk0002` with `madeAt` = the night's end minus 60 s. **200.** It is stored
   `late: true, madeAtUnverified: true` and raises the item `late:hz-2026-12-25-fk0002`.
3. The same crew manager pushes `{crewId: d-bala, mark: absent, item: "late:hz-2026-12-25-fk0002", answer: 1}`, no
   reason. **200.**

Result, read back from `GET /hazri/month` and run through `hazri_rules.settle`: Test Bala is **Absent** on the 25th
(stored: On duty), there are no open items, and the owner's `/changelog` has **no line** for that night.

The same path with `{mark: duty, busId: "b-none", seat: d1}` on 2026-12-24, as the supervisor, is accepted too. Test
Chand's effective mark becomes On duty on `b-none`, which is not on the list and is not a bus at all. With a reason,
the same change is refused: "that bus was not on the night's list or let go at its gate". So this path gets round both
§5 #14 (the bus) and #17 (the reason).

**Case B: the `unset` answer used on anybody.** This was a second fixture, in which the night of 2026-12-25 has no
night list. The supervisor answers the `unset` item "Yes, all ran" (answer 0). Then the crew manager pushes
`{crewId: d-deep, mark: off, item: "unset", answer: 1}` with no reason. **200.** Test Deep sat on b2, a bus that answer
said ran, and he becomes **Off** (stored: On duty). The item still shows settled by the supervisor's "all ran". No
change-log line. The UI's `hazriRan` writes Off only for people seated on a bus left unticked (contract §4), but the
server accepts Off for anyone on the roster. Assembly §7 item 9 says nights without a list are common if the list is
not set every evening.

**What it costs.** This is salary evidence. Before the owner closes a month, a supervisor or crew manager can move any
man on any ended night:
- down, to Absent or Off;
- up, to On duty on any bus id.

He gives no reason, and nothing reaches the change log the owner reads for changes made after the night (UX §3.6).
The owner then closes the month and pays from it.

**What limits it:**
- Each entry carries the server's `by`/`byName`, so the person's night history names who did it.
- The forged entry is stamped `madeAtUnverified`, but no client file reads that field. The item card's
  "made … · reached …" sub-line is the only hint.
- Next takes `madeAt` from `Sync.now()` (`hazri.js:1041`), so this takes a hand-made push, not an ordinary tap.
- It cannot reach a closed month. A non-owner's entry there is refused, or is stored `afterClose` and is inert, and I
  tested both below.

**Test gap:** no test covers either path. `test_hazri_server.py` 8b and `test_hazri_rules.py`'s "fake item" cover only
an item id that is not on the night.

**Direction, not a fix:** one of these.
- Refuse an answer to a `late:` item from the login that made the late entry.
- Or treat any post-night answer that changes a mark as a change: log it the way #14 is logged.

Separately, limit `choose: "buses"` Off to people seated in a counted reading of a bus left out of `buses`. That is a
contract change (§5 #15) before it is a code change.

### authorization-2 (nit): a well-formed mobile number in the public UI spec

`docs/v2/plan/crew-hazri-ui.md:493`: "Ramesh Kumar's number: [number not repeated here]". It is copied from the placeholder at
`next/sheets/crew.js:679`, which was there before `99f77c3` and is outside this diff. I could not tell whether the
number is assigned to anyone. CLAUDE.md says never to put a phone number in a document, and the build's own brief asks
for 9000000001-style numbers. If it is assigned, a stranger's number sits in a public repo as the example of what the
app dials. Use `90000 00001`.

---

## What I checked and found correct

**1. The five roles that must not reach it**: office, store, mechanic, driver, conductor. Over HTTP, each one:
- Full `/pull` drain from 0: **0** hazri records.
- `/pull?store=hazri`, `/pull?store=hazri,drivers`, `/v2/data/pull?store=hazri` and `/v1/pull`: **0**.
- `GET /hazri/month` on `/hazri/month`, `/v2/data/hazri/month`, `/v1/hazri/month` and Vercel's
  `/api/index?__p=/v2/data/hazri/month`: **403**.
- `POST /hazri/close`, plain and through `__p`: **403**.
- An `hz-` push: refused, "role may not write this store", before the stored row is read.
- `GET /hazri/close` and `POST /hazri/month`: 404.

The owner, the supervisor and the crew manager receive all of it. **Crew read no month, not even their own:** there is
no `/my/` route, Me has no section for it, and the driver's and conductor's tokens get 403 and 0 records like the
other three roles.

**2. Closing a month.** Supervisor and crew manager get **403** on `/hazri/close`, `/v1/hazri/close` and through
`__p`. The owner gets 200, and a second close answers `already: true`. Bad inputs get 400 `bad_month`: a list, a
number, `2026-1_`, `____-__` (so no LIKE wildcard reaches `month_ranges`).

**3. A closed month (`hm-2026-11`).**
- Supervisor and crew manager, a change with a reason: refused, "this month is closed; only the owner can change it".
  An item-shaped answer with no reason: the same.
- `madeAt` set before the close: stored `afterClose`. It is inert. `settle` leaves it out of the marks and out of
  settled items, on the server (`hazri_rules.py:416-417`) and in the client (`hazri.js:162`, `:343`, `:385`), so it
  waits for the owner.
- The owner with no reason: refused. With a reason: accepted, with one change-log line `{mark: [duty, absent],
  reason: [null, …]}`.
- `hn-` and `hm-` ids, as a write, an overwrite of `hm-2026-11` or a delete: refused to the owner and the supervisor,
  "the server writes the stored night and the month".
- Deleting a stored `hz-`: refused.

**4. Phone numbers.**
- Crew records' `phone` reaches the owner, the supervisor and the crew manager. The office receives `phone: null`.
  The store and the mechanic receive no crew record. The driver and the conductor get their own record only, which is
  the rule from before this branch.
- Every `/hazri/month` answer and every pulled `hn-`, `hz-` and `hm-` record was searched for the fixture's numbers
  and its salary: none found.
- **CSV:** `hazrimonth.js:135-152` writes name, role, a letter per night and the totals, nothing else.
  `test_next_hazri_month.js` puts a phone, an Aadhaar and a salary on every person and asserts that none is in the
  file. It passes.
- **Change log:** `/changelog` answers 403 to all seven roles other than the owner. The hazri line holds `crewId`,
  `date`, the mark before and after, and the reason.
- **Call and WhatsApp** are built only from the crew record the device already holds (`hazri.js:1005-1016`). They are
  offered only when the last ten digits are on exactly one active record. The message text (`hazripersonmonth.js`
  `message()`) carries no number.
- `/hazri/month` (both paths) and `/hazri/close` answer `Cache-Control: no-store`.

**5. Deny by default.**
- `STORE_READ_ROLES["hazri"]` is `HAZRI_ROLES`.
- `assert_hazri_roles` runs at import and in `perms_ok()`, and refuses a widened row, a v1-compat row, any own-rows or
  redaction row, and a closer outside the readers.
- `redact_for` asks `may_read` before the send window. `never_for` is derived from the table.
- Both new routes check the session, then the role, before the rate limit and before any read.
- `/v2/data/` maps only `OWN_ANSWER_ROUTES`.

**6. Rules removed in a copy: does the gate go red?** Each was put back afterwards, and the copy compared equal to
the repo.

| Rule removed | Red |
|---|---|
| `/hazri/close` checks `may_hazri` instead of `may_close_hazri` (`sync_server.py:11803`) | `test_hazri_server.py` 10b, supervisor and crew manager |
| The closed-month guard (`hazri_rules.py:567`) | `test_hazri_rules.py` (2 checks); `test_hazri_server.py` 10f, 10g |
| `/hazri/month`'s role check (`sync_server.py:11306`) | `test_hazri_server.py` 11c on all three paths |
| The read row widened to the office (`v2_perms.py:106`) | `test_hazri_perms.py` and `test_hazri_server.py`, at import |
| The reason rule (`hazri_rules.py:588`) | `test_hazri_rules.py` (4); `test_hazri_server.py` 8a, 8b, 8c |
| Close with items open (`hazri_month.py:51`) | `test_hazri_month.py` 3; `test_hazri_server.py` 10c, 10d |
| The shared-number rule (`hazri.js:1014`) | `test_next_hazri_person.js` (Call); `test_next_hazri_personmonth.js` (Send) |

Before the breaks, `test_hazri_perms.py`, `test_hazri_rules.py`, `test_hazri_server.py` and `test_hazri_month.py` were
green, and so were `test_next_hazri_month.js`, `test_next_hazri_person.js`, `test_next_hazri_personmonth.js`,
`test_v2_router.js` and `test_next_caps.js`.

**7. Secrets in `git diff 99f77c3..HEAD`.**
- Phone-shaped strings: only the `900000000x` fixtures, and the nit above.
- No PIN, token, key or password.
- One connection string: `postgresql://postgres@127.0.0.1:55432/postgres`, a local test database with no password,
  written the same way as `test_bustime_pg.py` and `test_pg_live.py`.

**8. Looked at and not a finding.**
- The gate check's new `board`/`night` stamps reach the office (its v1-compat row) and a driver (his own checks).
  `board` is the crew ids per seat when the gate check was made, which the office already reads from `drivers` and the
  duty log. It carries no mark and no number.
- `/health`'s `hazri` block is unauthenticated. It holds first, last, due, behind and ok: dates, and nobody's data.
- A driver can only start and release the gate check for his own bus, and the board is read from crew records he
  cannot write.

## What I could not check

- **Postgres.** I ran SQLite only. The SQL skip and the send window on Postgres (`test_hazri_pg.py`, which needs
  `GS_TEST_PG`) I did not run.
- **The 429 path.** My fixture ran with `RATE_LIMIT_OFF=1`.
- **Whether `[number not repeated here]` is assigned to anyone.**
- **The screens as each role in Chrome 109.** I did not repeat the assembly's walk. The server refusing is the
  boundary, and I verified that.
- **Production.** Not probed, by rule.
