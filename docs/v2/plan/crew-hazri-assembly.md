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

**Final gate, 27 Dec 13:50-15:13 UTC, on `ac38863` (after the four reviews and their mends).** It supersedes the two
paragraphs above and the commit count: 45 commits on the branch before this document's own. The predeploy gate and the
floor checks are green. **The speed budgets are not met** and `run-tests.py` is not green. Read 4.4, 6.4 and 7.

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

### 4.4 The final gate, after the review and the mend (`ac38863`)

The four reviews are in `docs/v2/reviews/crew-hazri-*.md` (commit `90d6b51`). 4.1-4.3 above are the assembly's runs and
are kept as they were.

| Run | Tree | Suites | Passed | Failed | Timed out | Wall |
|---|---|---|---|---|---|---|
| Final, `CHROME_BIN` = Chrome 109, `run-tests.py -q`, 13:50-14:12 UTC | `ac38863` | 334 (2 serial) | **307** | **27** | **0** | 1359 s |

25 test files are new against `99f77c3` (309 + 25 = 334); two came with the mend
(`test_next_hazri_month_inplace_browser.js`, `test_next_hazri_month_strips_browser.js`). Checks per suite were not
recounted.

The 27 reds:

| Reds | What | Whose |
|---|---|---|
| 24 | Of the 25 suites red on `main` before the branch. The same checks fail by name as in the baseline run, with one difference, the next row | `main`'s |
| (in the 24) | `test_ui_overlay.js` also failed its mouse-wheel scroll-lock check, which the baseline run had not. Alone: red 3 of 3 on the tip and 3 of 3 on `99f77c3`, the same two checks. The branch changes nothing under `v2/ui` | `main`'s |
| 1 | `test_next_hazri_speed_browser.js`: see 6.4. It does not exist on `main`. Alone: red 3 of 3 | **this branch's** |
| 1 | `test_next_labels_browser.js`, L3 en, in the full run only. Alone: green 3 of 3 | a flake beside seven other suites |
| 1 | `test_v2_daily_work.js`, G1, in the full run only. Alone: green 3 of 3 | a flake beside seven other suites |

The 25th baseline red, `test_next_gate.js`, is **green**: `ac38863` mends G3 (red on Chrome 109 and older than this
branch). `test_next_me.js` is green, and the two flakes of 4.1 (login line L4, camera) passed in this run.

**The other gates, the same tree.**
- `GSTACK_CHROMIUM_PATH=/tmp/c109/chrome109 bash scripts/predeploy-gate.sh`: **`RESULT: 416 passed, 0 failed`, exit 0.**
  This time it ran; it did not skip.
- `check-css-floor.sh` (bare: 67 files; `v2 next`: 153), `check-floor.py` (`v2` 67, `next` 86) and
  `check-v2-isolation.sh`: all green, exit 0.
- The Postgres suites printed "skipped" in `run-tests.py` (no `GS_TEST_PG`) and were **not** run by hand in this final
  gate. The data reviewer and the mend ran them on a throwaway Postgres 16.16; 4.2's figures are not re-measured.

**What the review found and the mend changed.** Verdicts as written: authorization SHIP, the flow SHIP, the data FIX
FIRST, the floor FIX FIRST.

| Finding | What changed | Commit |
|---|---|---|
| data-1: a gate check reaching the server after 06:00 was filed under the next night | It keeps the night it was started in, when that start is 10 minutes to 20 hours before receipt | `d7576d5` |
| authorization-1: an ended night changed with no reason and no log line | Off through "which ran" fits only a man on a bus left unticked; taking a late mark writes a change line | `07d7d85` |
| data-2: an earlier first night left nights unstored while `/health` said ok | Nights are due from the first night, wherever the gap is | `4cb2ea7` |
| data-3: nothing went red without the lock on storing a night | The lock is its own step, with checks on SQLite and Postgres | `0421510` |
| data-4, data-5 | A stored night has ended whatever this container's clock says; the gate stamps are out of the change log | `498cda0`, `a884428` |
| authorization-2: a well-formed number as an example | An invented one, with a scan | `e608e0c` |
| floor-1: a mark made offline was never sent after a power cut | Unsent `hz-` entries are put back on the list at start (`v2/sync.js`) | `3fe3356` |
| floor-1 (part), floor-3: a long Leave was N transactions and N re-reads | One transaction, one re-read | `445fadc` |
| floor-4, floor-6 | ES5 and motion checks over the hazri files; the spec says what turns B4 red | `6fc2617`, `fc75675` |
| flow-1: a running night's card spoke of its 06:00 | Running-night words | `d8438e0` |
| flow-2, 3, 4, 5: singular words, the close count, "began on", no crew | Fixed | `d484a17`, `bcd127c` |
| flow-7: a conductor's bus number cut at 360 px | Narrower total columns, bus first | `75cd404` |
| floor-2, floor-5: B2 and B3 missed, B8 a coin toss | Night rows skipped off screen; the month's unseen rows reserved at true height; **B3 and B8 are now judged differently** (6.4) | `6877be5`, `aed6c96`, `1e2d545` |
| (not from the review) `test_next_gate.js` G3 | The reason's card comes into view whole | `ac38863` |

Contract and UX text was brought up to the server (`9d3f020`). **Not changed:** flow-6 (the words "server", "stored",
"reached", "rests on") and the second half of flow-1 (Tonight's Hazri row names the oldest night and gives the total
across nights).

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

### 6.4 The final figures (`ac38863`, 27 Dec 14:09-14:55 UTC)

**The budgets changed once during the mend, and it must be said first.** `1e2d545` changed how two are judged (UI
section 15 gives its reasons). B3 was "a person's month, 50 ms"; it is now his month **less an empty sheet** at most 50
ms **and** his month whole at most 150 ms. B8 was a 5 ms gap either way between two fastest-of-five; it is now the median
of 24 paired differences at most 5 ms, one-sided. By the old B3 figure every run below is far over.

`test_next_hazri_speed_browser.js`, Chrome 109 at 6x on this Xeon, fastest of five. Four full runs: the full gate's serial
phase (load 0.3-2.5), then three alone (load 0.1-1.3). Every figure was judged. **None is from an office PC.**

| # | Budget | Gate serial | Alone 1 | Alone 2 | Alone 3 | Over in |
|---|---|---|---|---|---|---|
| B1 phone, a month stepped | 150 | 134.8 | 130.3 | **182.3** | 135.5 | 1 of 4 |
| B1 desk | 150 | 146.9 | 132.4 | **162.1** | **177.8** | 2 of 4 |
| B2 phone, night opened | 200 | **210.2** | 173.0 | **221.0** | **296.7** | 3 of 4 |
| B2 phone, stepped | 200 | 144.0 | 134.8 | 132.3 | 198.9 | 0 of 4 |
| B2 desk, opened | 200 | 187.5 | **256.6** | **227.9** | 182.4 | 2 of 4 |
| B2 desk, stepped | 200 | 154.5 | 142.0 | 167.5 | **212.2** | 1 of 4 |
| B3 his month less an empty sheet | 50 | **74.2** | **83.1** | **143.0** | **102.7** | 4 of 4 |
| B3 his month whole | 150 | **213.5** | **220.6** | **320.3** | **244.8** | 4 of 4 |
| B4 phone, scroll step | 60 | 49.3 | 56.4 | **60.8** | **60.3** | 2 of 4 |
| B4 desk | 60 | 57.4 | **61.9** | 54.8 | **66.2** | 2 of 4 |
| B5 an answer tapped | 100 | 50.2 | 55.2 | 63.1 | 53.0 | 0 of 4 |
| B6 "Why?" drawn | 50 | 38.3 | **58.8** | **70.5** | 40.3 | 2 of 4 |
| B7 the month model from a year | 50 | 39.2 | 42.3 | 29.4 | 39.7 | 0 of 4 |
| B8 what the duty nights row adds | 5 | **12.2** | **9.4** | **10.5** | 2.3 | 3 of 4 |
| Checks failed | | 3 | 5 | 6 | 4 | |

**B3 is missed every time and every run fails B2 somewhere.** B1, B4 and B6 are inside in some runs and over in others.
B1 "as the app is" (the model built at the step, printed and not judged) read 170.1-217.7 desk and 161.5-181.8 phone in
the three alone runs.

This machine's figures swing widely between runs at low load (B2 phone opened 173.0 to 296.7 on one tree), and the cause
was not found. To tell that apart from the mend, `aed6c96` (the speed commit the reviews' mend built on) and the tip were
run in turn, twice each, up to B2: the tip's runs had B1, B2 and B4 all inside both times (B1 127.5-138.3, B2
124.1-180.8), while `aed6c96` had B1 over on the phone both times and on the desk once. No slowdown from the mend shows in B1, B2, B4 or B7.

**The desk month with a year of nights** (`month_open.js`, the integrator's measure, the model built in the draw), alone,
14:35-14:37 UTC, load 0.5-0.8:

| | Run 1: fastest / median | Run 2: fastest / median |
|---|---|---|
| Desk 1366, a year (365 records) | **208.8** / 239.3 | **200.1** / 218.4 |
| Desk 1366, 70 nights | 174.3 / 248.9 | 126.9 / 225.9 |
| Phone 360, a year | 200.0 / 223.6 | 193.7 / 218.5 |
| Phone 360, 70 nights | 207.9 / 230.7 | 228.0 / 244.8 |

In seven further runs of the desk, alternating with `aed6c96`, the tip's fastest with a year was 167.0-248.8 (middle
value 199.5) and `aed6c96`'s 172.7-217.1 (middle value 174.5). The tip was the higher in 5 of the 7 pairs. The ranges
overlap; a small slowdown on the desk can neither be shown nor ruled out from this, and it was not diagnosed. **So the
year on the desk is at the 200 ms line, not safely inside it:** over 9 runs of the tip it was at or under 200 in 4
(167.0-248.8), and under the 250 ms placeholder in all 9. The assembly's and the speed commits' 160.4-178.4 did not
reproduce reliably.

`scripts/measure-hazri.py` (6.3) was not re-run.

**UX section 7, two rows the review moved.** The flow reviewer walked a clean night (11 stored nights with 0 items, 0
taps) and a no-show at the board both ways (3 taps each). The owner's month end walked at 7 taps from the Fleet tab.
Those are the reviewer's walk at `894f63b`, not repeated here.

---

## 7. What does not work

As of the final gate on `ac38863`. The assembly's version of this list is in this file's history.

1. **The speed budgets are not met** (6.4). B3, a person's month, was over in all four full runs: 74.2-143.0 ms over an
   empty sheet against 50, and 213.5-320.3 ms whole against 150. B2, a night, failed in all four on at least one figure
   (up to 296.7 against 200). B1, B4, B6 and B8 were over in some runs and inside in others. B5 and B7 were inside in
   all. The gate's speed suite is red, and should be. Owners of the fix as in 6.1: HZ7 and the kit's `inert` for B3,
   HZ4 / HZ2 for B2.
2. **The month on the desk with a year of nights sits on the 200 ms line** (6.4): 208.8 and 200.1 in the two final
   runs, 167.0-248.8 over nine. Inside the 250 ms placeholder. Nobody has read it on an office PC, which is the number
   that decides.
3. **Not measured, and needed before anyone is told it works:** anything on an office PC (6x on a Xeon is an
   assumption); Send on WhatsApp from Chrome 109 on Windows 7; seconds to a no-show on a real night; Supabase over a
   network; an Android phone whose Chrome is killed in the background, and a real power cut (floor-1 was proved by
   killing the process).
4. **The first sign-in after the deploy** pulls everything again once on every owner, supervisor and crew manager device
   (contract 14, the new read scope). Its cost on the office line was not measured.
5. **`run-tests.py` is not green:** 24 suites red on `main` before this branch are still red (4.4; 15 layout suites and
   two Back suites cannot run in this Chrome 109 build), two suites flaked in the full run and are green alone, and the
   speed suite is this branch's.
6. **Words the flow review would change** (flow-6, UI section 14): "server", "stored", "reached", "rests on". Not
   changed. Tonight's Hazri row names the oldest night and counts every night's items (flow-1, second half).
7. **Read by the data reviewer, not built end to end, and not mended:** a night held 70-100 days on a device does not
   get marks written after it left the send window; a refused (quarantined) `hz-` is still counted by that phone's
   month, with no "not sent" on the row (the refused list does say it).
8. **Every night without a night list raises an item** when there is crew on the proposed buses (UX 3.1). If the list is
   not set every evening, the Inbox fills.
9. **For the owner to decide** (raised by the mend, not decided by it):
   - May a person take his own late mark without giving a reason? **Decided 28 Dec:** no. A supervisor or crew manager
     who takes (answer 1) a late mark whose entry's server-stamped `by` is his own id, or that has none, gives a reason,
     as for any change to an ended night; without one it is refused, "taking a late mark you made yourself needs a
     reason" (contract 5 #15a, `hazri_rules._own_late`, in `c4b2b73`). Keeping the stored mark, another person's late
     mark and the owner need none. Each take writes a change line, as since `07d7d85`, and this one's carries the
     reason. A page that does not ask the reason has that take refused, and it is on the person's refused list with
     that sentence.
   - If the first night is moved **later** than nights already stored, those nights can no longer be answered and their
     month cannot close. Do they still count? (`4cb2ea7`)
   - B3 and B8 are judged differently from what stage 2 first wrote (`1e2d545`, 6.4). If the first B3 figure is the
     promise, it is not met by a wide margin.

Settled: Leave reads अवकाश (`144d3cc`); H2's device store is accepted by the thread lead; Q11, the office ticks return
nights and there is no automatic round-trip rule.

---

## 8. Handover

- The branch: `claude/project-thread-knaref`, not pushed.
- For the owner: when the office PC can be measured (item 7). Items 3, 4 and 8 (the word, H2's yes and Q11) are
  settled, as of 27 Dec.
- For the builders: the slice named against each missed budget in 6.1.
- Before a push: `scripts/predeploy-gate.sh` (green here on `ac38863`, 4.4; the pre-push hook runs it again), and
  `scripts/run-tests.py` green but for the reds named in 4.4.
