# Crew hazri: assembly

**Stage 4 of `docs/v2/PIPELINE.md`. Slug: `crew-hazri`.** Assembled 27 Dec 2026, 00:05-01:45 UTC.

Inputs: `crew-hazri-ux.md` (stage 1), `crew-hazri-ui.md` (stage 2), `crew-hazri-contract.md`,
`crew-hazri-backend-slices.md` (H0-H5) and `crew-hazri-frontend-slices.md` (HZ1-HZ8).

**Branch: `claude/project-thread-knaref`**, from `origin/main` at `99f77c3`. 17 commits, nothing pushed, nothing
deployed. Production writes, the redeploy and the push are the owner's.

Every figure below was measured on this machine on this day, unless it says it was not. The machine is a 4-core Intel
Xeon at 2.10 GHz, Linux, Chrome 109.0.5414.119 (`/tmp/c109/chrome109`). It is **not an office PC**: the office's Core 2
Duos are stood in for by DevTools throttling at 6x, which is an assumption.

**Read section 7 first if you read one section.** The assembled feature works end to end for every role, with no
console error. It is **not fast enough**: 6 of the 8 speed budgets are missed, and the figure the UX doc promised (the
month on the desk with a year of stored nights) is about 2.2 times its budget. Two suites are red on the tip for reasons
that are not the machine.

**Update, 27 Dec, after the four speed commits (6.1, 7).** 3 of the 8 budgets are still missed: B2, B3 and B8. The
desk month with a year of nights reads 160.4 ms against 200 on this machine at 6x. Nobody has read it on an office
PC. `test_next_me.js` is green (item 3). `test_next_gate.js` G3 is red as before (item 6).

---

## 1. What is on the branch

| Commit | What |
|---|---|
| `6440060` | The plan: UX, UI, contract and the two slice cuts (stages 1-3, as the owner can read them) |
| `4e5cf4e` | **H0** who reads, marks and closes: `v2_perms.py`, `v2/caps.js` PERMS rows, the pull and read scopes |
| `a32e335` | **H1** `hazri_rules.py`, `hazri_vectors.json`: the night, the proposal, every write rule |
| `53bf96c` | **H2** the `hazri` store on the device: `v2/db.js`, `v2/sync.js`, `v2/cache.js`. **Needs the thread lead's yes** (section 7, item 4) |
| `43a4857` | **H3** `hazri_close.py`: a night stored when it ends, the gate check's server stamps |
| `c2446f9` | **H4** `hazri_month.py`: closing a month |
| `305b1ad` | **H5** `sync_server.py` wiring, `scripts/measure-hazri.py`, the server suites |
| `dba6e18` | **HZ1-HZ7** Saathi Next: `next/sheets/hazri*.js`, `hazri.css`, Tonight, Inbox, Fleet/People, the seat picker's "Why?", the changelog, `index.html`, `sw.js` |
| `f5d85cc` | **HZ8** `test_next_hazri_paths_browser.js`, `test_next_hazri_speed_browser.js` |
| `4fc1bb3` | At the join: `test_push_base_fields.py` learns the gate check's four server stamps |
| `a0c94fd` | At the join: `test_away.py` begins the hazri after its clock jump |
| `253df9a` | At the join: `test_next_frame.js` lists the slots `tonightTop`, `personHazri` |
| `ac7e109` | At the join: `test_v2_poll_hidden.js` seeds the store list a synced device holds |
| `d4975a5` | At the join: `test_seam_data_upgrade.js` leaves the four gate stamps out of an old-build comparison |
| `0bf0c03` | At the join: `hazriperson.js` names `Kit.pic` so the photo check can read it |
| `14b8e7c` | `scripts/run-tests.py`: the speed suite runs in the serial phase (section 4.3) |
| (next) | This document |

The order is dependency order: permissions, the pure rules, the device store, the night's storing, the month's close,
the server routes; then the client model and the sheets; then the suites that cross them; then the mends. Intermediate
commits are not all green: `305b1ad` leaves `test_next_changelog.js` red until `dba6e18` lands the client half of the
log, and the six at-the-join suites are red from the slice that broke them until their mend. Bisect from the tip.

**How the slices arrived.** All fourteen were built in one working tree on top of `99f77c3`, not on branches, so there
was no textual conflict to resolve. The conflicts were semantic: six existing suites went red where two slices met.
Each is mended in its own commit with its reason (section 3.2). No check was deleted, no budget changed, no assertion
loosened beyond the fields the contract says the server owns.

The H5 commit message calls the mends "Crew hazri: mended at the join"; they landed as six commits titled
"Crew hazri, at the join: ...". The HZ8 message originally described the paths suite as counting taps; it does not
(it covers C6, C19 and C21), and the message was reworded before handover.

---

## 2. The seams, and how each was verified

"Walked" means the role walk of section 5: Chrome 109 against the real `sync_server.py`, the server's database read back
after each write. "Suite" means a committed suite, green on the tip unless section 4 says otherwise.

| # | Seam | Caller -> callee | Verified by |
|---|---|---|---|
| 1 | The rules, twice | `hazri_rules.py` <-> `NextHazri.rules` (`next/sheets/hazri.js`) | Both read `hazri_vectors.json`: `test_hazri_rules.py` (207 checks) and `test_next_hazri_model.js` (41). Same vectors, same answers |
| 2 | Who may | `v2_perms.py` <-> `v2/caps.js` PERMS <-> Next's `ctx.can` | `test_hazri_perms.py` (59), `test_next_caps.js` (14). Walked: office, store, mechanic, driver and conductor hold 0 hazri records, `/hazri/month` answers them 403, `hazriNight` opened directly says "You cannot open this". The supervisor's Close is 403 from the server |
| 3 | The store on the device (H2) | `v2/sync.js` STORES `hazri` -> `S.cache.hazri` -> `NextHazri` | `test_hazri_device_store.js` (16). Walked: the crew manager's answers and marks reach the server and come back; the office's device holds none |
| 4 | An entry's shape | `NextHazri.write/answer/writeLeave/markSeated` -> the push guard (contract 4) | Walked: four item answers on four ended nights accepted (nothing refused); a change to an ended night held until a reason is typed, then accepted with `by`, `byRole`, `byName`, `at`, `receivedAt` stamped by the server; the seat picker's "Did not come" stored as `absent`, `via: seat`, on tonight's night, and the man's seat emptied on the server |
| 5 | The night stored when it ends | `close_due` (H3, inside push/pull/health) -> `hn-` records -> the night and month sheets | Walked: 28 ended nights stored by the phones' own requests, from the first night on, each with the nine crew of the roster; the last is last night. The sheets draw them |
| 6 | The gate check's night | `hazri_close.stamp_gate` -> `night`, `receivedAt`, `board`, `boardAt` -> Tonight's `currentCheck` and the night model | `test_next_floor.js`, `test_next_gate.js` (G1, G2, G4 green; G3 red before this branch, section 7 item 6), `test_push_base_fields.py` (2688 pushes, 0 wrong) |
| 7 | Closing a month | hazriMonth Close -> `NextHazri.close` -> `Sync.hazriClose` -> `POST /hazri/close` | Walked, every answer the contract names: 400 `bad_month`; 409 `not_ended`; 409 `not_stored`; 409 `items_open` with `{open, nights:[{date,n}]}`, which the sheet turns into "Settle 4 items first" and a path to the oldest night; 200 with the record, the sheet shown closed only after it; a second close 200 `already: true`; 403 for the supervisor. 401 by `test_hazri_server.py` 10a. 429 is the server's general limiter and was not exercised; the client turns any other error into its failure line |
| 8 | Reading a month | hazriMonth / hazriNight -> `NextHazri.fetchMonth` -> `Sync.hazriMonth` -> `GET /hazri/month` | Walked: 200 with `records` and `firstNight`; 400 `bad_month`; 403 for the five roles without hazri |
| 9 | The change log | the server's `changelog` row for `hazri` -> `next/sheets/changelog.js` | Walked: the crew manager's change wrote one row (store `hazri`, action `change`, before/after `mark` and `reason`). `test_next_changelog.js` (27), `test_next_changelog_browser.js` (30) |
| 10 | The Inbox | Inbox kind `hazri` -> `hazriNight { date }` | Walked: owner and supervisor see "Hazri: N to settle" with the oldest night, which opens on it |
| 11 | The seat picker | hazriPerson -> `seatPicker { busId, seat, why, page, backAs }`, and the picker's "Why?" -> `NextHazriUi.askWhy` | Walked (take him off, Why?, Did not come). `test_next_hazri_paths_browser.js` C6: two sheets at most, Back returns the night as it was |
| 12 | The slots | `tonightTop`, `peopleTop`, `personHazri` -> the hosts | `test_next_frame.js` (mended, section 3.2); walked: each row drawn where the spec puts it |
| 13 | "Days in" | the person sheet (`fleet.js`) -> `NextHazri.onHazri` | Walked: gone from a crew record's person sheet for the owner, the crew manager and the office (F2) |
| 14 | Send on WhatsApp | hazriPersonMonth -> `NextHazri.ownNumber` | Walked: for a number two crew records share, Send is disabled |
| 15 | The send window | the pull's `kept_sql` (70 nights) <-> `redact_for`'s `kept` | `test_pullscope.py` (35), `test_readscope.py` (251), `scripts/measure-hazri.py` (section 6.3) |
| 16 | The old apps | v1 and `v2/` meeting a new store | v1 filters stores it does not know (read); `test_v2_*` suites green but for the pre-existing reds; `check-v2-isolation.sh` green |
| 17 | The worker | `next/sw.js` precache <-> `index.html` | Every hazri file is in both. `test_next_sw.js` (26) |

**Seams read, not run.**
- The night list's guard takes `nl-<evening>` at 00:30 (no date window); Tonight writes the evening's list until 06:00.
- A record written on the phone has no `at` until it is pulled back; the phone's prune falls back to `updatedAt`.
- A night with an item still open and older than the 70-night window is not counted on the phone; the month's Close
  still refuses it (409 `items_open`), so it cannot be closed past, only not seen until Close says so.
- The server reads the roster from the `users` table and the client from the `users` store; they agree while the store
  is fresh.
- The change log's action is `change`, which the log sheet draws with its "edited" word; nothing is lost.
- A night is stored before the records of the request that stores it are applied (`sync_server.py`, "before any
  record"). Its roster is the crew as they stand at that moment. Fine in production; it matters to a fixture that seeds
  crew after setting a first night in the past (the walk's second run had empty nights for this reason, section 5).

---

## 3. What was changed to make the slices meet

### 3.1 Nothing at a seam was shimmed

No caller was adapted to a callee by a translation layer. Where the shapes disagreed, the disagreement was in a test's
idea of the world, and the test was corrected to the contract.

### 3.2 The six mends, each its own commit

| Suite | Why it went red | What changed | Still bites? |
|---|---|---|---|
| `test_push_base_fields.py` | H3 stamps `night`, `receivedAt` on first receipt and `board`, `boardAt` on a status change (contract 8); the suite read them as a client's fields: 53 pushes wrong | `board`, `boardAt` join `failedBefore` as fields the server works out; `night`, `receivedAt` join `sentAt`, `releasedAt` as the server's own marks | Yes: with `stamp_gate` changed to restamp the night on every write, 76 wrong, red. Restored: 2688 pushes, 0 wrong |
| `test_away.py` | Its 8-day clock jump made `close_due` store 8 nights, which its "nothing old is sent to a new phone" count read as away rows | The fixture sets `HAZRI_FIRST_NIGHT` far ahead: the hazri has not begun there | Its own counts unchanged |
| `test_next_frame.js` | HZ3/HZ5 added two slots the list did not name | `tonightTop`, `personHazri` added, as `busFoot` and `fuelTop` were | The unlisted-slot check stands |
| `test_v2_poll_hidden.js` | H2 adds a store; the fixture had no `v2Stores`, so the one-time refetch of new stores added a pull to P3-P5 | The fixture holds the store list read from `v2/sync.js`, as a synced device does | Its MUTANT checks go red |
| `test_seam_data_upgrade.js` | The old build's gate check cannot hold the four server stamps | The comparison drops exactly those four, only when the older record lacks them | Every other field compared |
| `test_next_photos.js` | `hazriperson.js` called `Kit.pic` through a local `K()`, which check B cannot read | The code names `root.Kit.pic` | Check B unchanged |

---

## 4. The gate

### 4.1 `scripts/run-tests.py`, every suite, Chrome 109

| Run | Tree | Suites | Passed | Failed | Timed out | Wall |
|---|---|---|---|---|---|---|
| Baseline | `99f77c3` (main, before this branch) | 309 | 282 | 27 | 0 | 838 s |
| Assembled, as the slices landed | uncommitted, early mends only | 332 | 300 | 31 | 1 | 1017 s |
| Assembled, mended | `0bf0c03` (the tip but for the runner change) | 332 | 305 | 26 | 1 | 956 s |
| **Assembled, the tip** | `14b8e7c` | **332** (2 serial) | **303** | **29** | **0** | 1155 s |

**23 suites are new** (309 + 23 = 332), and all but one ran their checks in the gate: 8 server (`test_hazri_close` 44
checks, `_month` 33, `_perms` 59, `_pg` skipped there and run by hand, 27 (4.2), `_rules` 207, `_server` 55,
`_device_store` 16, `_seats_parity` 7) and 15 Next (`test_next_hazri_model` 41, `_month` 10, `_month_browser` 5,
`_night` 10, `_night_browser` 14, `_paths_browser` 3, `_person` 8, `_person_browser` 10, `_personmonth` 10,
`_personmonth_browser` 12, `_tonight` 15, `_tonight_browser` 8, `_ui` 25, `_ui_browser` 5, `_speed_browser` 9). That is
606 checks in the gate (421 server, 185 Next), and 27 more on Postgres by hand. No suite present at `99f77c3` is
missing, and none lost a check: of the suites green and counted in both runs, three grew (`test_sent_again.py`
638 -> 650, `test_v2_own_answers.py` 62 -> 64, `test_v2_router.js` 82 -> 84) and none shrank.

The tip's 29 reds are 2 + 2 + 25:

**Red because of this branch: two.**
- `test_next_me.js`: the Hindi word for Leave (section 7, item 3).
- `test_next_hazri_speed_browser.js`: six budgets missed. In the tip run's serial phase (load 0.7-2.3) the same six
  missed and the same two held; its figures were 6% faster to 43% slower than 6.1's (B2 phone opened 695.6 ms, B8
  18.7 ms). 6.1 gives the quieter run. Before the runner change it was a TIMEOUT in the pool.

**Red on the tip, and red on `main` too when run the same way: two flakes.**
- `test_next_login_line_browser.js` L4 ("a PIN is being made, and the row says so until it is said that no answer
  came"). Green in the baseline and the two earlier assembled runs, red in the tip run. Run alone six times at
  01:35 UTC, three on `99f77c3` and three on the tip, side by side: one red on each, the same check. Not this branch's.
- `test_next_camera_browser.js` ("timeout waiting for selector ... beforePhotos"): red in the baseline run and the tip
  run, green in the two others. This branch does not touch it.

`test_next_memory_browser.js` was red in the baseline run only and green in all three assembled runs; I claim nothing
for it.

**Red at the baseline and on the tip, the same check failing the same way: 25.**
- 15 `test_v2_layout_*_browser.js`, `test_v2_back_browser.js`, `test_v2_round6_return_browser.js`: "no Back presser
  in this Chrome ('Extensions.loadUnpacked' wasn't found)". This Chrome 109 build lacks the call the suites press Back
  with; they cannot run here.
- `test_next_gate.js` G3: "the reason typed for the first sending is still in the box, out of sight". HZ3 edited this
  suite (its list filed under the hazri night); G1, G2 and G4 pass, and G3 fails with the same words before and after.
- `test_next_insurance.js`: "Indian commas after leaving the box".
- `test_next_tripcash_browser.js`: its B5 budget (276 / 268 ms against 250) under load.
- `test_ui_overlay.js`: its Escape-with-a-toast checker stays green for a mutant.
- `test_v2_office_reviews_browser.js`, `test_v2_one_build_2_browser.js` (the new worker took over outside the hold),
  `test_v2_round8_browser.js`, `test_v2_round9_browser.js`: waits that time out in the old app.

None of these is in a file this branch changed, but for `test_next_gate.js`.

### 4.2 The other gates

- `scripts/predeploy-gate.sh`: **exit 0, but it skipped**: the gstack browse binary is not installed here, and the
  script allows the push when it is absent. That is not a green. It has to be run where gstack is.
- **Postgres**, which production runs. In `run-tests.py` the four Postgres suites print "skipped" and count as passed,
  because `GS_TEST_PG` is not set. I ran them by hand against a throwaway local Postgres 16.16 (not production's
  server, not over a network): `test_hazri_pg.py` 27 checks green (the send window's SQL, a night stored under the
  writers' lock before the write that moves the board, Close's and the month's LIKE reads), and `test_pg_live.py`,
  `test_read_traffic.py`, `test_bustime_pg.py` green. The cluster was removed afterwards.
- `scripts/check-css-floor.sh` (all, and `next`): green, 86 files under `next/`. `scripts/check-floor.py`: green,
  `v2` 67 files and `next` 86. `scripts/check-v2-isolation.sh`: green.

### 4.3 The speed suite and the runner

`test_next_hazri_speed_browser.js` takes 171-184 s by itself at load under 1.1. Beside seven other suites (load 12-27) it
passed the runner's 300 s limit in both assembled runs and was killed: a TIMEOUT, which says nothing about the code.
It also judges a figure only while the load is under 6, so in the pool it would have printed "not judged" for
anything it did finish.

It now runs in the runner's serial phase, beside `test_outside_cost.py`, for the reason that one does (`run-tests.py`'s
`TIMED`). No assertion and no budget changed. The effect is that the gate now reports the suite's real verdict, which
is **red** (section 6.1). This is a change to the runner, in its own commit, and it makes nothing pass.

---

## 5. Running it

`walk_hazri.js` (session scratchpad, not committed: it is the integrator's walk, not a check of a slice) signed in to
Saathi Next as all eight roles on Chrome 109 against the real server, on a fixture of 3 buses, 9 crew (two sharing one
phone number), tonight's list, and the hazri begun on the day before the month before's last, so the server itself
stored 28 ended nights. Console errors, uncaught errors, rejected promises and failed loads were collected from the
first script of every page.

| Role | Screens walked | Errors |
|---|---|---|
| Owner | Inbox (Hazri row), Fleet > People, the month this month and the month before (items open, "Settle first" to the night), the Close question, the month closed, a crew person sheet, a closed person month with a shared number | 0 |
| Crew manager | Tonight (Hazri row), the oldest open night and its answers, a person on an ended night with a reason, the seat picker and its "Why?", Tonight after it, tonight's night, People, the month, a person month, a person sheet | 0 |
| Supervisor | Tonight row, Inbox, the month on the phone and on the desk (1366), a night on the desk | 0 |
| Office | Home, insurance, reviews, people, a crew person sheet, `hazriNight` opened directly | 0 |
| Store, mechanic, driver, conductor | Home, `hazriNight` opened directly | 0 |

All 12 checks green on the fourth run. The three before were the walk's own mistakes, not the app's:
1. The fixture linked a crew record to a mechanic's login, which the server rightly refuses (a crew record may be linked
   only to a driver's or a conductor's login), and the walk read a field of the night model as a string where it is an
   object.
2. Green, but the closed month held 0 people: the fixture set a first night in the past before its crew existed, so the
   seed push stored the first seven nights with nobody on them (section 2, last note). The fixture now seeds the crew
   first, and the walk asserts nine people on every stored night and on the closed month.
3. Red on my expectation that a night with no list, answered "these buses ran", leaves the crew Off. The rules count
   the crew seated on those buses On duty, which is what the answer says. The walk now asserts two nights per person.

None of these changed the app.

**Not walked**, so resting on their own suites only: `hazriBus`, `hazriRan` (HZ4, `test_next_hazri_night_browser.js`),
Leave until and Call on the person sheet (HZ5, `test_next_hazri_person_browser.js`), the change log sheet as drawn (the
walk read its row on the server; `test_next_changelog_browser.js`), and the CSV download's file.

The only refused connections in any run were Chrome's own background calls to Google's update hosts, which this
sandbox's proxy does not allow. No load of the app's failed: the walk collects every failed resource, and found none.

---

## 6. What the UX doc promised, and what it measures

### 6.1 The speed budgets (UI section 15), the assembled app

`test_next_hazri_speed_browser.js` run alone, 27 Dec 00:45-00:48 UTC, load 0.2-1.1, Chrome 109 at 6x, fastest of five
after a warm-up. Fixture: 164 crew (107 drivers, 57 conductors), 55 buses, 365 stored nights (59,428 marks) on the
server; the phone holds the 70 nights the server sends, B7 is given the year.

| # | What | Budget | Measured | Verdict | Slice that has to change |
|---|---|---|---|---|---|
| B1 | A month stepped, 164 rows drawn, model already built | 150 ms | phone 347.6, desk 336.1 | **Missed, 2.3x** | HZ6 (`hazrimonth.js` draw), HZ2 (`hazri.css` row) |
| B1 as the app is | the same, model built at the step | (printed) | phone 435.4, desk 366.9 | | HZ6 and HZ1 |
| B2 | A night opened / stepped, 164 people, 3 items | 200 ms | phone 522.1 / 281.2, desk 601.3 / 358.7 | **Missed, up to 3x** | HZ4 (`hazrinight.js`) |
| B3 | A person's month drawn | 50 ms | 295.8 | **Missed, 5.9x** | HZ7 (`hazripersonmonth.js`) and HZ1 (`personMonth`) |
| B4 | A 600px scroll step, 90th percentile | 60 ms | phone 23.2, desk 133.3 | **Missed on the desk, 2.2x** | HZ2 (`hazri.css`), or the UI spec's own 15 |
| B5 | An answer tapped, to its card fading | 100 ms | 52.5 | Inside | |
| B6 | The seat picker's "Why?" drawn | 50 ms | 31.4 | Inside | |
| B7 | `NextHazri.month` for one month from a year | 50 ms | 77.0 (the call alone 74.5) | **Missed, 1.5x** | HZ1 (`hazri.js`) |
| B8 | The person sheet with and without the duty nights row | 5 ms apart | 13.1 | **Missed** | HZ7 / HZ5 (the `personHazri` row) |

**After the speed commits (27 Dec).** Four commits answer this table: `8413e26` (the model, `hazri.js`), `2f7c23d`
(the night, `hazrinight.js` and `hazriui.js`), `9b560b1` (the month, `hazrimonth.js` and `hazri.css`) and `cb85d81`
(the person's month, `hazripersonmonth.js`). The same suite was run alone in full on the tip at 27 Dec 09:31-09:34
UTC. The 1-minute load was 0.24 at the start, the suite printed 0.4-0.9 against each figure, and "not judged: none".
It ended **3 FAILED** (B2, B3, B8). The figures are for the four commits together, and none is split between them.
The earlier figures are kept beside the new ones.

| # | What | Budget | At assembly (00:45) | After (09:31) | Verdict now | Slice that has to change |
|---|---|---|---|---|---|---|
| B1 | A month stepped, 164 rows drawn, the slower direction (judged) | 150 ms | phone 347.6, desk 336.1 | phone 125.7, desk 145.0 | **Inside** (desk by 5 ms) | |
| B1 as the app is | the same, model built at the step (printed, not judged) | (150) | phone 435.4, desk 366.9 | phone 136.5, desk 167.8 | the desk is over 150 | HZ6 |
| B2 | A night opened / stepped, 164 people, 3 items | 200 ms | phone 522.1 / 281.2, desk 601.3 / 358.7 | phone 358.4 / 272.0, desk 327.3 / 370.2 | **Missed, up to 1.85x** (the desk step is 11.5 ms worse) | HZ4 / HZ2: the drawing of the rows |
| B3 | A person's month drawn | 50 ms | 295.8 | 118.3 | **Missed, 2.4x** | HZ7, and the kit (below) |
| B4 | A 600px scroll step, 90th percentile | 60 ms | phone 23.2, desk 133.3 | phone 38.1, desk 36.2 | **Inside** (the phone is worse, see below) | |
| B5 | An answer tapped, to its card fading | 100 ms | 52.5 | 43.7 | Inside | |
| B6 | The seat picker's "Why?" drawn | 50 ms | 31.4 | 29.0 | Inside | |
| B7 | `NextHazri.month` for one month from a year | 50 ms | 77.0 (the call alone 74.5) | 42.4 (the call alone 29.9) | **Inside** | |
| B8 | The person sheet with and without the duty nights row | 5 ms apart | 13.1 | 8.1, with the row the *faster* (73.9 against 82.0) | **Missed** (the suite judges the gap either way) | HZ7 / HZ5, or the check |
| M | The month before on the desk, a year of nights (`month_open.js`, 6.2) | 200 (250 placeholder) | desk 444.8 (median 476.1); 70 nights 364.7 | desk 160.4 (median 195.2); 70 nights 200.7 | **Inside 200** with the year. With 70 nights it is 0.7 ms over 200, inside 250 | |

M in full, run 1 (09:35, load 0.19-0.57): desk 1366 with the year, fastest 160.4 and median 195.2. Desk with 70 nights,
200.7 and 206.7. Phone 360 with the year, 196.7 and 204.5 (it was 406.9). Phone with 70 nights, 163.0 and 220.0 (it
was 338.6). A repeat, run 2 (load 0.35-0.43): desk with the year 178.4, desk with 70 nights 193.2, phone with the
year 190.8, phone with 70 nights 189.1. All of this is at 6x on this Xeon. None of it is from an office PC.

What these figures do not say, and where the rest of the time goes. The figures below are the builders', taken under
the load shown, and not re-measured alone:
- **B2.** The night model costs 0.6 ms a call and the body string 8 ms. What is left is one drawing of the body's
  1,645 elements (164 rows, 169 inline SVGs), about 180 ms at 6x on a quiet machine. The night builder put
  `content-visibility` on the night's rows, injected into the page only and **not in the tree**, and measured 83.8-149.9
  ms against 266.1-380.0 without, at load 1.75-2.77. That is indicative only. The change would be `hazri.css`'s, and it
  needs its own screenshots.
- **B3.** The model is now about 12-14 ms of it (the model builder's figure, round 1, load 0.8-0.9). The person builder's
  variants (round 3, load 1.0) measured 142.5 ms as the page is, 92.9 without `inert` on the month underneath, 111.8
  with his body bare, and 52.8 with both. Setting `inert` on the 2,124-element month behind the sheet (`kit.js`, the
  sheet stack) is the largest part, and it is the kit's, not a hazri slice's. None of it is in the tree.
- **B4 on the phone** went from 23.2 to 38.1 ms, still inside 60. This was not diagnosed. A guess, not measured: the
  month's strips now get their gradient as they come into view (`9b560b1`), and that falls inside the scroll step.
- **B8** is red on a gap in which the row's case is the faster one. Whether the check should judge only the row
  costing more is the check owner's call, in its own commit. It was not changed.

Where the time went at assembly. HZ8's builder diagnosed it; I confirmed two of the causes by reading the code and did not profile the rest:
- B2: `hazrinight.js` builds the night model and the body when the sheet is specified, then builds both again in
  `onOpen` ("the body may be an old one"). HZ8 measured skipping the second draw at 678 -> 368 ms (their figure, under
  load; not re-measured here).
- B3: `NextHazri.personMonth` goes through `world(cache)`, which indexes every stored record, a year of them, to read
  one person's month.
- B1, B4, B7, B8: not diagnosed here. Stage 2 measured a prototype at 93.6-121.5 ms for B1 on Chrome 159, not on
  Chrome 109 and without a model; the built draw is about three times that.

### 6.2 The UX doc's section 7

| Measure | Wanted | Measured | How |
|---|---|---|---|
| The month on the office PC, a year of stored nights | Inside the desk budget. The spec states no single figure; I read it as B7 + B1 = 200 ms. `DECISIONS.md` 9's desk placeholder is 250 ms | **Desk 1366: 444.8 ms** (median 476.1) with the year on the device; 364.7 ms (median 446.4) with the 70 nights the phone is sent. Phone 360: 406.9 / 338.6. **After the speed commits (27 Dec 09:35, 6.1 row M): desk 160.4 (median 195.2) / 200.7; phone 196.7 / 163.0** | `month_open.js` (session scratchpad): the month before opened as the app opens it, to its 164 rows and the next frame, 6x, load 0.4-0.5. **Not on an office PC**: nobody has measured that, and it is the number that decides |
| Taps, a night with nothing wrong | 0 | 0 | The server stores the night unasked, and a clean night proposes no item: 9 of the 16 proposal vectors, "a clean night" first, have none, and both rule sets pass them. Not walked on a clean night: the walk's ended nights all lacked a list |
| Taps, a no-show at the board, either way | 3 | 3 | Walked one way: the seat, "Take him off", "Did not come", and the server held `absent`. The other way (the seat, a name, "Did not come") counted from the code |
| Old places emptied | "Days in" gone for crew | Gone | Walked |
| Items open when a month is closed | 0 | 0, enforced | Walked: 409 `items_open` until the four were settled |
| Seconds from the seat to the no-show recorded | Under 10 | Not measured | Needs the crew manager on a real night |
| Items per night, hand marks, changes, adoption, salary from the download, WhatsApp sends, the paper register | as in the UX doc | Not measurable yet | Need a month of use |

The owner's month end, counted from the code: Fleet, People, the Hazri row, "Month before", Close, OK, Download: 7
taps from the Fleet tab, 6 once on People.

### 6.3 The server (`scripts/measure-hazri.py`, H5's)

Run on the assembled tree, 00:49 UTC, load 0.3, SQLite. Its fixture is 164 crew, 60 buses, 365 nights, 4,743 entries;
it is **not** the 80,700-row whole-fleet fixture of `scripts/measure-pull.py`, and Postgres over a network was not
measured.

| What | Figure |
|---|---|
| A crew manager's first sync, 70-night window | 10 pages, 18,346 records, 16.8 MB, of which hazri 2.7 MB |
| The same, 365 nights (no window) | 12 pages, 22,487 records, 28.1 MB, of which hazri 14.0 MB |
| Storing one night with a year behind it | median 11.8 ms, fastest 11.3 |
| A gate check's push, without / with the stamps | median 1.2 / 2.0 ms |
| `/pull` work, with / without the window's SQL | first sync 676,276 / 644,191 SQLite instructions; a poll with nothing new 431 / 409 |

---

## 7. What does not work

1. **The speed budgets: 3 of 8 missed** (6.1, measured alone on 27 Dec 09:31 after the four speed commits; at
   assembly it was 6 of 8). Still missed:
   - B2, a night opened or stepped: 272.0-370.2 ms against 200, on all four figures. Owner of the fix: HZ4 / HZ2, the
     drawing of the 164 rows.
   - B3, a person's month: 118.3 against 50. Owners: HZ7, and the kit's `inert` on the month behind the sheet.
   - B8: 8.1 against 5. Here the row's case is the faster one. Owners: HZ7 / HZ5, or the check, deliberately.

   B1, B4 and B7 moved inside, B1's desk by 5 ms. B1 as the app is, the model built at the step, is 167.8 ms on the
   desk, over 150; the suite prints that figure and does not judge it. B4 on the phone got worse, 23.2 -> 38.1 ms,
   still inside its budget, and the cause was not diagnosed. B2 desk stepped got worse too, 358.7 -> 370.2. The gate
   is red for the three, and should be.
2. **The month on the desk with a year of nights is now 160.4 ms (median 195.2) against 200** (6.1 row M,
   `month_open.js`, 27 Dec 09:35, 6x on this machine; it was 444.8). That is inside 200 and inside the 250 ms
   placeholder. With the 70 nights the phone is sent it is 200.7, 0.7 ms over 200. A repeat run gave 178.4 and 193.2.
   That meets the promise **on this machine at 6x only**. Nobody has read it on an office PC (item 7), and that is
   still the number that decides.
3. **Done: Leave reads अवकाश in Hindi** (commit `144d3cc`). The owner's check of 22 Dec (`test_next_me.js`, no
   छुट्टी anywhere in `next/`) was left as it is. `test_next_me.js` is green on the tip (all ok, run 27 Dec on
   `cb85d81`).
4. **H2 touches `v2/db.js`, `v2/sync.js` and `v2/cache.js`: accepted by the thread lead on 27 Dec.** The assembler
   was told of the yes in the brief for the speed commits. It is recorded here, and I found it nowhere else in the
   repo. If it is ever withdrawn, H2 goes and the hazri is online-only, and HZ1's reads of `S.cache.hazri` change with
   it.
5. **`scripts/predeploy-gate.sh` now runs here**, with `GSTACK_CHROMIUM_PATH=/tmp/c109/chrome109`. Its Linux fault
   was fixed in `2e5eaa2`: the gallery scan's self-test made its temporary file with BSD's `mktemp` form, which GNU
   refuses. **The final run on the tip comes later**, and it is not in this document. Until it is, nobody should
   read the gate as green.
6. **25 suites red on `main` before this branch are red on it after**, each the same check, and two more flake on
   both (4.1). `test_next_gate.js`
   was edited by HZ3, and its G3 fails the same way before and after ("the reason typed for the first sending is still
   in the box, out of sight").
7. **Not measured, and needed before anyone is told it works:** the month on an office PC; Send on WhatsApp from
   Chrome 109 on Windows 7 (it opens `wa.me`; unknown there); seconds to a no-show on a real night.
8. **Q11 (return nights) is answered: the office ticks return nights** on tonight's list, so there is no automatic
   round-trip rule. That is the default the build was made on (UX 8 Q11, `crew-hazri-datacheck.md`: "the office
   already ticks return nights. The default the build is made on holds"), so nothing changes. Every proposal rule is
   still in one server function and its client mirror, if the answer ever changes.
9. **Every night without a night list raises an item.** Designed (UX 3.1: a night whose list was never set cannot be
   proposed), but if the crew manager does not set the
   list every evening, the Inbox fills: the walk's fixture, with one night's list in 28, showed "Hazri: 54 to settle".

---

## 8. Handover

- The branch: `claude/project-thread-knaref`, not pushed.
- For the owner: when the office PC can be measured (item 7). Items 3, 4 and 8 (the word, H2's yes and Q11) are
  settled, as of 27 Dec.
- For the builders: the slice named against each missed budget in 6.1.
- Before a push: `scripts/predeploy-gate.sh` on a machine with gstack, and `scripts/run-tests.py` green but for the
  reds named here.
