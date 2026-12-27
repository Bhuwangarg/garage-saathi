# Old claims in the app: assembly

**Stage 4 of `docs/v2/PIPELINE.md`. Slug: `old-claims-in-app`.** Assembled 2026-12-26 (server clock; India date 27 Dec).
Inputs: `old-claims-in-app-ux.md`, `old-claims-in-app-ui.md`, `old-claims-in-app-contract.md`, and the eleven slices of
`old-claims-in-app-frontend-slices.md` and `old-claims-in-app-backend-slices.md`. Every slice arrived
`DONE_WITH_CONCERNS`. None was discarded, and no check was deleted or loosened to make anything pass.

**Branch: `old-claims-in-app`**, cut from `99f77c3` (the tip of `claude/project-thread-zdf8dx` and of `origin/main`).
Nothing is pushed and nothing is deployed. Pressing "Bring in" on production is the production write, and only the owner
does it (contract 9b).

Every number below was measured on this machine today, unless the sentence it is in says otherwise. Read **section 6
first** if you read only one section.

---

## 1. What is on the branch

| Commit | What |
|---|---|
| `db1c013` | The UX doc, the UI spec, the contract and both cuts: the paperwork first, so the code can be read against it |
| `375eecd` | **BE-OC0** `v2_perms.py`, `insurance_rules.py`: only the owner imports; a device never writes `before`, never makes an `old-` claim or a `cn-old-` note |
| `5c078c9` | **BE-OC1** `old_claims.py` and the shared fixture `test_old_claims_terms.json` |
| `98ecf1d` | **BE-OC3** `ClaimRules` old-claim rules, with **both** cuts' checks of that file (see seam 1) |
| `eedb570` | **FE-OC2** the tracker's stage and cover codes in words (`InsureWords`) |
| `0e1c867` | **FE-OC3** the `oc-` classes and `Icon('folder')` |
| `e14f637` | **BE-OC4** `Sync.importOldClaims` |
| `a69a9cd` | **BE-OC2** `POST /claim/import-old` and the delete guard line |
| `9113923` | **FE-OC4** the `oldClaims` sheet, the Garage setup row, `importOldClaims`, router pin 54 to 55 |
| `d8ae76a` | **FE-OC5** Insurance claims' group 4 and the old claim's body, in Next |
| `46e4246` | **FE-OC6** `/v2/` opens a told old claim instead of calling it gone |
| `f651325` | **FE-OC7** `scripts/measure-oldclaims.js` and the browser checks |
| `24435de` | **Assembly** the `importOldClaims` and `OLD_CLAIM_IMPORTERS` equality check (seam 5); the `v2/sync.js` comment that said "the office" |
| `a577718` | **Assembly** `test_v2_claimrules.js` 10.3 had gone red. Check 9.10 added for the sixteen new exports; 10.3 untouched (4.2) |
| (this file) | **Assembly** this document |

The order is the dependency order: auth and rules first, then the shared client rules, the words and the classes, then the
client call and the route, then the screens that consume them. **The builders shared one working tree**, so there were
no textual conflicts to resolve. The one file two cuts both claimed (`v2/claimrules.js`) was settled before assembly by
one builder writing it (seam 1). Each slice was committed with exactly the files it listed. Intermediate commits were not
each run green on their own; the tip was. Bisect from the tip.

---

## 2. The slices

| Slice | Files | Its own suites |
|---|---|---|
| BE-OC0 | `v2_perms.py`, `insurance_rules.py` | `test_old_claims_auth.py` |
| BE-OC1 | `old_claims.py`, `test_old_claims_terms.json` | `test_old_claims_rules.py` |
| BE-OC3 | `v2/claimrules.js` | `test_v2_oldclaims_rules.js` (backend cut), `test_v2_oldclaim_rules.js` (frontend cut's OC1) |
| FE-OC2 | `next/insurewords.js` | `test_next_oldclaim_words.js`; `test_next_insurewords.js` (NEW_IDS +13) |
| FE-OC3 | `next/sheets/insurance.css`, `next/icons.js` | `test_next_oc_look.js`; `test_next_kit.js` (icon list +`folder`) |
| BE-OC4 | `v2/sync.js` | `test_v2_oldclaims_sync.js` |
| BE-OC2 | `sync_server.py` | `test_old_claims_route.py` |
| FE-OC4 | `next/sheets/oldclaims.js`, `next/sheets/setup.js`, `v2/caps.js`, `next/index.html`, `next/sw.js` | `test_next_oldclaims.js`; `test_v2_router.js` (pin 54 to 55) |
| FE-OC5 | `next/sheets/claims.js`, `next_claims_harness.js` | `test_next_oldclaims_list.js` |
| FE-OC6 | `v2/ui/claims.js` | `test_v2_old_claim.js` |
| FE-OC7 | `scripts/measure-oldclaims.js` | `test_next_oldclaims_browser.js` |

The frontend cut's **OC1** has no row of its own. Its file was BE-OC3's in the backend cut, and BE-OC3 built it. OC1's
check, `test_v2_oldclaim_rules.js`, landed and runs against that file (seam 1).

---

## 3. The seams, and how each was verified

A seam is where one slice's output is another's input. Each was read on both sides on disk, and the ones that cross the
wire were also **driven for real**. A walk script (section 4.3) ran the real Next and the real `/v2/` in Chrome against the
real `sync_server.py` on a throwaway SQLite database, with nothing stubbed. The slices' own browser test stubs
`Sync.importOldClaims`, so before this walk no check had sent a real import from a browser to the real route.

### Seam 1: `v2/claimrules.js`, claimed by both cuts

**Holds, with one alias.** The frontend cut (OC1) and the backend cut (OC3) both listed this file, with different names:
`driveIdOf` in the frontend cut, `driveIdFrom` in the contract. One builder (BE-OC3) wrote it against the contract and
exports `driveIdOf` as a second name of `driveIdFrom`. That is a shim, and it is permanent. It is harmless because it is
the same function, not a translation. No application code calls `driveIdOf`. `grep` finds it only in three test files
(`test_v2_oldclaim_rules.js`, `test_v2_oldclaims_rules.js`, and assembly's 9.10 in `test_v2_claimrules.js`), so removing
it later means moving those to `driveIdFrom`. Both cuts' suites for this file run green on the tip.

### Seam 2: the preview (`ClaimRules.oldJudge`) and the server (`old_claims.judge`)

**Holds.** Both are held to `test_old_claims_terms.json` by their own suites. The walk then checked it across the wire.
A 9-record file was previewed on the device as 5 to bring, 0 already, 4 left out (settled, no told date, same claim
number, not a record) and 1 without a link. The server answered 5 added. A second run through the real call answered
0 added, 5 already, and 3 refused with **the same codes the device predicted, item by item** (`not_open`,
`no_told_date`, `same_claim_no`). `MAX(rev)` did not move.

### Seam 3: `oldclaims.js` to `Sync.importOldClaims` to `POST /claim/import-old`

**Holds.** `requestOf(it)` sends `ClaimRules.oldIn`'s item, which is the contract's `OldClaimIn`. `claimCall` wraps it as
`{ claims: [...] }`. The route reads `body.claims`. `answersOf` reads `results` in request order, which is what the route
returns. Whole-call refusals arrive as `{ ok: false, code, error, status }`, and the sheet shows `error` for those (one
sentence for the batch), or `ocWhyNoNet` for `no_answer`. Driven: one press, exactly one `POST /claim/import-old`
(5 claims, under the batch of 20). The Done counts were the server's (5 brought in, 0 already). Nothing reached the route
before the press.

### Seam 4: what `old_claims.build` writes, and what Next and `/v2/` read

**Holds in Next. In `/v2/` it holds only as far as the UX allows (section 6, item 3).** Read off the server's stored
record after the import:

- `toldHow: "before"`, `toldOtherWayBy: null`, `before.toldOn` = `intimatedOn`.
- The bus matched from `"zz 1 ab 123"` to `ZZ01AB0123`.
- The surveyor split into a name and the phone `98765 43210`. The estimate is dated `registeredOn`.
- Both Drive ids were taken out of full Drive URLs. A Gmail link in the file field was dropped, and the folder was kept.
- The note's `lookAgain` = `nextDue`, with `from: "before"` and the grievance.
- **Every import stamp equals `before.at`**: `claimNoAt`, `survey.at`, `estimate.at`, `note.at`, the claim's `updatedAt`
  and the note's `updatedAt`. That is the frontend cut's seam S2 (if any stamp were later, every old claim would read
  as picked up on arrival and the 111-row Inbox flood would come back). It holds by construction: `build` writes
  `now_ms` into each one, and `_upsert_record` leaves an `updatedAt` that is already at least as new as the write.

Next reads all of these through `ClaimRules.isOld/pickedUp/lookAgainOf/driveLink` and `cl.before`. One deviation from
contract 11 does no harm in this fleet. Next writes the told line's day and the row titles' accident day from
`toldOtherWayAt`/`accidentAt` (00:00 IST) through a device-local date format, not from `before.toldOn`/`before.accidentDay`.
On a device set to India time, which is every device in the fleet, the day is the same. On a device set west of India
it would show the day before.

### Seam 5: `importOldClaims` (client) and `OLD_CLAIM_IMPORTERS` (server)

**Was unguarded. Fixed in `24435de`, with a check that goes red.** Contract 11 says the frontend caps slice adds the check
that the two agree. The frontend cut (S4) says the integrator adds it once the backend has landed. Neither slice did. Both
values were `['owner']`, so nothing was wrong, but nothing would have noticed a widening made on one side only.
`test_v2_router.js` now holds them equal, written like `sendClaim`'s check beside it. **Broken on purpose**
(`OLD_CLAIM_IMPORTERS` widened to the supervisor in `v2_perms.py` only): red. Restored: green.

### Seam 6: the push guard (BE-OC0, BE-OC2) and the client's writes on an old claim (FE-OC5, BE-OC3)

**Holds, driven.** A supervisor in Next wrote a follow-up on old claim T-B through `ClaimRules.addNote`, the function the
claim sheet's Add calls. It reached the server stamped with the supervisor's id and **no `from`**. The claim then
moved out of group 4 into Open on the supervisor's device ("not picked up (4)"). An estimate written on T-C with
`ClaimRules.saveStep` landed on the server with `before` kept and `toldHow` still `before`. Nothing was quarantined. The
forged-`before`, forged-`from` and device-made-old-claim cases are in `test_old_claims_auth.py` and not repeated here.

### Seam 7: `quietItems` (BE-OC3) and Next's Inbox and v2's Attention

**Holds.** Inbox is unedited and reads the shared rule. Driven on the owner's device right after the import: the Inbox
drew **no** old-claim row. Over the same stores, `quietItems` at +14 and +15 days raised **only** T-A's look-again row
(its `nextDue` is 5 days out). At +400 days it still raised only that one. T-D's look-again day was already past at import,
so it raised nothing. The 14-day flood the UX forbids does not happen. `test_next_owner.js` parity is green on the tip.

### Seam 8: the Garage setup row (FE-OC4) and the capability

**Holds.** The owner reached the sheet by Profile > Garage setup > Bring in old claims, by real presses. The supervisor
holds `garageSetup` and not `importOldClaims`. His Garage setup has no such row. The sheet opened by name drew no file
button and no Bring in. His direct call to the route got `403 no_permission`.

### Seam 9: the read boundary for the other six roles

**Holds, driven.** Crew manager, office, store, mechanic, driver and conductor each signed in after the import. For
each: 0 claims and 0 claim notes on the device (S.cache and IndexedDB), `403 no_permission` from the route, and for
the roles with tabs (crew manager 4, office 3) no claim words on any tab.

---

## 4. The gate, on the assembled whole

### 4.1 The four commands

| Command | Result at the tip |
|---|---|
| `scripts/run-tests.py` | **321 suites. No single full run at the tip was 321 of 321.** Three full runs at `a577718` each had exactly one red suite, a different one each time, each outside this feature and green when run alone. Every one of the 321 suites passed in at least two of those three runs. Details and the one real break (run 1, fixed) in 4.2 |
| `scripts/check-css-floor.sh v2 next` | within the Chrome 109 floor, 147 files |
| `scripts/check-floor.py v2 ui` / `next` | within the floor, 75 files / green |
| `scripts/check-v2-isolation.sh` | v1 and v2 isolated |
| `scripts/predeploy-gate.sh` | **DID NOT RUN.** It printed "gstack browse binary not found -- skipping ... Push allowed." and exited 0. Its browser checks, including the `#perf-bed` desk budget the UI spec cites, were **not run on this branch**. An exit 0 here is not a pass. |

### 4.2 The counting

Baseline: `scripts/run-tests.py` at `99f77c3` in a clean worktree gave **309 suites, 309 passed, 13,302 counted checks**.
"Counted" is the runner's own count of lines that start with `ok`.

Four full runs of the assembled branch, with nothing else heavy running alongside (4 vCPU; the runner itself runs 8
suites at once):

| Run | At | Suites | Passed | Failed | Counted checks |
|---|---|---|---|---|---|
| 1 | `24435de` | 321 | 320 | **`test_v2_claimrules.js`**: 10.3 "every export is used by a check above". Real, caused by this branch, fixed in `a577718` | 13,443 |
| 2 | `a577718` | 321 | 320 | `test_v2_one_build_2_browser.js`: a v2 worker-takeover wait ran out at 40 s. Not this branch's (below) | 13,500 |
| 3 | `a577718` | 321 | 320 | `test_next_photos_browser.js`: the **test kit** crashed, not a check. A server log line ("request failed: GET /v2/pullapply.js -> BrokenPipeError") landed on the same stdout line as the kit's `{"done": "py"}` and `next_seam_kit.js` threw in `JSON.parse`. Run alone: **29 of 29 ok** | (n/a) |
| 4 | `a577718` | 321 | 320 | `test_v2_daily_work_browser.js`: "pressing Take photo (after 2) opened no file chooser" on a job card, then 7 checks skipped behind it. Run alone: **10 of 10 ok** | (n/a) |

**Run 1's failure, in full.** BE-OC3 added sixteen exports to `v2/claimrules.js`. `test_v2_claimrules.js` is the suite
that loads that file beside Next's data modules with no page, and 10.3 requires each export to be called by a check in
it. The backend cut told builders not to edit that file and to report a red instead, and no report reached assembly.
10.3 was left exactly as it was. Check **9.10** was added, calling each of the sixteen with no page and asserting real
values, plus a mutant in the suite's own form. Broken on purpose (`pickedUp`'s `claimNoAt > b.at` made `>=` in the
source): 9.10, its mutant and 10.3 all go red. Restored: green. 62 to 64 counted.

**Runs 2, 3 and 4.** Each went red on one suite this branch does not reach, a different one each time. None is about old claims, and each was
green run alone at the tip. The baseline's single run had none, so one baseline run is too few to say whether the
baseline flakes at the same rate. That is not measured. They are written down because the tip went red on them. `next_seam_kit.js`'s stdout race
is a real defect of the test kit (a log line and a control line share one pipe), and it will flake again for anyone.
It is not this feature's to fix.

**Run 2's failure.** "The old app open in another tab while the new worker takes over" waited 40 s with the page showing
the v2 sign-in and the root worker still in charge. The branch changes none of `sw.js`, `v2/sw.js`, `index.html`,
`v2/index.html` or `app.js` (`git diff 99f77c3` on them is empty). Run alone at the tip, twice: **7 passed, 0 failed, 1
NOT MEASURED** both times. It passed in run 1 and at baseline. This is a load-sensitive browser suite, written down
here because it went red on this branch's tip once.

**Suite by suite against the baseline** (run 2's counts):

- **No suite disappeared.** All 309 baseline suites ran at the tip.
- **12 new suites**, exactly the slices' new test files: `test_next_oc_look.js` 7, `test_next_oldclaim_words.js` 6,
  `test_next_oldclaims.js` 32, `test_next_oldclaims_browser.js` 13, `test_next_oldclaims_list.js` 28,
  `test_old_claims_auth.py` 24, `test_old_claims_route.py` 35, `test_v2_old_claim.js` 5, `test_v2_oldclaim_rules.js` 10,
  `test_v2_oldclaims_rules.js` 27, `test_v2_oldclaims_sync.js` 17, and `test_old_claims_rules.py`, which the runner
  counts as **0** because it prints only failures. Counted by hand (every `check()` call instrumented): **374 checks,
  all passing.** The runner cannot see that suite stop checking. That is a visibility weakness of that file, named
  here, not changed.
- **Grew:** `test_v2_router.js` 82 to 83 (seam 5's check), `test_v2_claimrules.js` 62 to 64 (9.10 and its mutant).
- **Changed without the count moving, checked by name:** `test_next_insurewords.js` (NEW_IDS +13 ids, the pin's own
  comment says why), `test_next_kit.js` (the icon list names `folder`), `test_v2_router.js` (the pin 54 to 55, with the
  55th named).
- **Moved by the machine, not the code:** `test_ui_overlay.js` read 102 at baseline and 100, 100 and 101 on the branch.
  Run alone at the baseline worktree and at the tip back to back, the two differ only in which frame-timing checks report
  NOT MEASURED (7 against 6). Every named check is present in both, as `ok` or as NOT MEASURED, and none failed. This
  branch touches no file it reads.
- `test_next_caps.js` and `test_next_owner.js` are unchanged and green: no allowlist entry was added, and Inbox and
  Attention parity holds.

### 4.3 Running it, as every role

`walk.js` (kept outside the repo; it is an integrator's instrument, not a suite) ran the real Next and the real `/v2/` in
headless Chrome against the real server, on made-up data, with nothing stubbed. **58 checks, 58 ok.**

- **Owner (phone):** Profile > Garage setup > Bring in old claims > choose file. The preview showed 5 / 0 / 4 / 1. The
  left-out list named each reason, including "Claim number test/cn/1 is already on the claim for ZZ02CD0456, accident 25
  Dec 2026". After Bring in, Done showed 5 brought in. Choosing the file again showed 0 to bring and 5 already, with the
  press off. Money > Insurance claims drew "₹1,30,000 of Claimed is on claims from before Saathi." and "From before
  Saathi, not picked up (5)" in UI 2.3's order: past look-again day first, then the coming one, then newest mail.
  The old claim drew "Told before Saathi", "Told the insurer before Saathi, on 1 Mar 2026.", the From before Saathi card
  with "Own damage, Third party", "Documents still owed (2)", two Drive links built from the ids, and the tracker note
  with no writer's name and its complaint line. It drew no Send, no Told another way and no Not claiming.
- **Supervisor (desk):** the 5 old claims arrived by pull. There was no import row. The sheet opened by name was locked
  and the route answered 403. T-B, which has no bus, was titled by the tracker's vehicle text, its file row said "No link
  was brought in" and its folder row was a link. A follow-up on it picked it up (group 4 went from 5 to 4).
- **Supervisor on `/v2/`:** `Claim.open('old-T-A')` drew the told body with "Told the insurer before Saathi, on 1 Mar
  2026.", not "gone". It also drew things section 6, item 3 lists.
- **Crew manager, office, store, mechanic, driver, conductor:** seam 9.
- **Console:** zero errors on every page of every role, the old app's included. The server was up for the whole walk,
  so not even the "no sync server" error appeared.

---

## 5. What the UX doc promised, measured

### 5.1 The number stage 1 said would be read afterwards: the Claims draw with ~120 old claims

UX 6 and UI 8.3: *"how long that draw takes. Measure it on the fleet fixture with 120 claims before release."* The budget
it was set against is the desk's 200-row figure in `predeploy-gate.sh`, 250 ms, which the UI spec calls a placeholder.

`node scripts/measure-oldclaims.js`, at the tip, on an idle machine (0% of cores in use before each view). The bed was
80,799 server rows, 40,000 of them GPS events, with 60 open, 30 closed, 120 old claims and 120 notes. The list draws
60 + 20 + 120 = 200 rows, the cap.

| View | Run 1 | Run 2 | Run 3 | Against 250 ms |
|---|---|---|---|---|
| Desk 1280 x 800 | 34.5 ms | 24.7 ms | 26.0 ms | 0 of 3 over |
| Phone 360 x 740 | 35.1 ms | 26.6 ms | 25.0 ms | 0 of 3 over |

**What this number is not.** It is not the office. It was taken on a 4-vCPU Xeon at 2.30 GHz in headless Chrome 158 with
the GPU off. The office runs Chrome 109 on Windows 7, some of it on Core 2 Duos, and **the ratio between the two is
unknown**. Painting is not in the figure. The script says all of this itself. A 7x to 10x margin on this machine is
encouraging and is **not** a measurement of the desk PC. Nobody has measured on office hardware.

**And the instrument exited 1.** At 360 px, 15 of the 120 group-4 rows were 92 px high and the rest 75 px. The 15 are
exactly the fixture's claims with a look-again day: the badge leaves the title too little room and it takes two lines.
UI 2.3 says every group-4 row is one fixed height, and the script refuses to call its figures the rows that were designed
when that fails: *"FAILED: the rows are not the rows this claims to time."* It happens **in English, not only in Hindi**
as FE-OC7's browser test noted. The desk rows were all one height. The times above were still printed and are real
times of the draw. What failed is the row-height promise (section 6, item 4). `measure-oldclaims.js` is not in the gate,
so the gate is green while its own instrument says FAILED.

### 5.2 The other numbers UX 7 named

| UX 7 | Target | Measured here |
|---|---|---|
| Old claims in the app after the import | equal to the preview's "to bring in" | walk: preview 5, server added 5, Claims group 4 showed 5, server table holds 5 `cl-old-` rows. Made-up file, not the real ~99 |
| A second run | 0 brought in, 0 changed | 0 added, 5 already, `MAX(rev)` unchanged; from the sheet: 0 to bring, press off |
| Inbox rows from old claims on import day, and 14 days later | 0; then only look-again days | 0 on the day (Inbox screen and `quietItems`). +14 and +15 days: 1, the one claim whose look-again day had come. +400 days: still 1 |
| Taps to write a step on an old claim | 6 or fewer on a supervisor's phone, 5 at the desk | **supervisor phone 6** (Fleet > Money > Insurance claims > claim > Estimate > Save); **supervisor desk 5**; **owner desk 5**; **owner phone 5**. The amount field had the focus on open each time. Real presses in Chrome, counted by script |
| Old claims picked up per week; closed in 60 days; "where is that claim?" calls | read after release | not measurable before release |

### 5.3 What the contract asked stage 3 to measure (contract 8)

| Number | Measured |
|---|---|
| Server time per batch of 20 (120-claim file, 300 buses, 40 claims), SQLite, over HTTP | **median 9 ms, worst 10 ms** (runs 10, 8, 9, 8, 9), from `test_old_claims_route.py` on an idle machine |
| The same on Postgres | **not measured**: no local Postgres |
| Pulled size, 111 claims and 111 notes | **computed, not measured on the wire**: a fully filled old claim is 1,291 bytes of record JSON and its note 318, so ~174 KiB for 111 of each, before gzip and the pull envelope |

---

## 6. What does not work, or does not work as promised

No crash, no wrong write, and no leak to a role that must not see a claim was found. Item 2 must be done **before the
merge to `main`**. Item 1 must be settled **before the owner presses Bring in on production**. Item 3 is what a
supervisor on the old app sees if this ships as it is. Item 4 is a promise of the UI spec that the build does not keep.

1. **A real claim with one malformed field is left out as "Not a claim record."** The UI spec has no sentence for three
   of the contract's refusal codes: `bad_record` on any field but the id, `told_later` and `accident_later`.
   `oldclaims.js` line 142 draws them all as `ocWhyNotRecord`. Measured on `ClaimRules.oldPlan`: an amount written as
   the string `"125000"` and an accident date written `28-02-2025` are each left out as "Not a claim record."; a told
   date written `01/03/2025` is left out as "No date for when the insurer was told." Nothing wrong is written; claims
   are left out with a reason that misleads. Whether it touches any of the ~99 real claims depends on the tracker file's
   real field names and formats, which **nobody has confirmed** (contract 9e, UI 8.3; the reader also assumes the links
   are in fields named `fileLink` and `folderLink`, a choice BE-OC3 made because the contract left them unnamed).
   **To change:** the UI spec (words for the three codes, naming the field), then FE-OC4. The owner confirming the file's
   names and formats (no values) settles whether it matters.
2. **The browser gate did not run.** `predeploy-gate.sh` needs the gstack `browse` binary, which is not on this machine.
   It printed that and exited 0. Its browser checks (392 at the last assembly that ran it,
   `outside-repair-assembly.md`, 9 Nov; **not counted here**) and the `#perf-bed` desk budget have not been run against
   this branch. The walk in 4.3 covers this feature's screens. It does not replace the gate's checks of everything else.
   Run the gate on a machine with gstack before the merge to `main`. Per `PIPELINE.md`, that merge is also the first time
   the hook will run it.
3. **`/v2/` shows an old claim as an ordinary told claim, and so credits the import to the owner.** This is what UX 4
   allows and the frontend cut chose (S8). Seen in the walk, as a supervisor on `/v2/`:
   - the state reads "Told another way", not "Told before Saathi";
   - the claim number reads "Written by {owner}, {import day}";
   - the tracker's next action is signed "{owner}, {import day} {time}", which is the misattribution UI 8.1.3 removed
     from Next;
   - the repair-cost foot is drawn. With no job cards in the walk's data it said "No job cards on ZZ01AB0123 since the
     accident". On real data it would add up every job card on that bus since the accident day, which UI 8.1.1 called a
     wrong money figure and left off in Next. **Not measured with job cards; that line follows from the code.**
   There is no "From before Saathi" card and there are no Drive links on v2. **To change, if the owner wants it:**
   FE-OC6. This is a decision, not a crash.
4. **A group-4 row with a look-again badge is taller than the others at 360 px, in English as well as Hindi**: 92 px
   against 75 px, on 15 of 120 rows in the measurement bed. `scripts/measure-oldclaims.js` **exits 1** on it (section 5.1).
   FE-OC7's browser test prints it and does not assert it, so nothing in the gate goes red. The kit lets a title take
   two lines, and a badge leaves the title no room. UI 2.3 says one fixed height. On a supervisor's phone, the rows that
   need him today are the ones that jump. **To change:** the UI spec decides (the badge on the sub-line, or a one-line
   title), then FE-OC5. Then the browser test should assert it.
5. **`ClaimRules.driveIdOf` is an alias that no application code calls**, only three test files (seam 1). Harmless,
   and removable with those.
6. **The told day and the accident day are drawn from the 00:00 IST timestamps through the device's local date**, not
   from `before.toldOn`/`before.accidentDay` as contract 11 says (seam 4). Correct on every device set to India time.
7. **Nobody re-measured on Postgres.** The route's batch time is measured on SQLite only (section 5), as the route slice
   also said. The rev lock it depends on is Postgres's advisory lock. Its ordering is tested by code reading and by the
   SQLite path, not on Postgres.
8. **Not this feature's, seen while assembling it: the full suite is not reliably green on this machine.** Three full
   runs of the same tip each reddened a different browser suite. `test_v2_one_build_2_browser.js` ran out its 40 s
   wait (run 2). `next_seam_kit.js` reads control messages and server log lines from one stdout, and a log line landed
   inside a control message (run 3; that one is a defect of the kit). `test_v2_daily_work_browser.js` saw no file chooser
   open (run 4). All three were green alone. Any of them can redden a push that has nothing to do with it, and the
   pre-push hook runs this whole suite.
9. **The walk and the tap count are not in the repo.** `walk.js` (58 checks) and `taps.js` were written for this
   assembly and live in the integrator's scratch folder, not on the branch. Every check they made is written out in
   sections 3, 4.3 and 5.2. They are not part of the gate, and nothing on the branch will rerun them.

## 7. For the owner

- **Before pressing Bring in:** send the tracker file's field names and one example of each date and amount format
  (made-up values are fine). Item 1 is decided by that.
- Still open from the plan: whether withdrawing an old claim should be yours alone (UX "For the owner"), and sharing
  the claims folder with supervisors' Google accounts, kept Restricted. Already answered: which claims go in the file
  (only ours, b). Worth knowing before the press: a claim brought in cannot be removed, only closed (contract 9c).
- Item 3: whether the old app (`/v2/`) should hide the importer's name on old claims, or whether supervisors move to
  Saathi Next for claims.

## 8. Fixes after review

Stage-5 reviews (the flow, the floor, authorization) and a run of the reader over the real tracker file. Each fix has a
check that goes red when the fix is broken (the mutant is named in the test file). Figures below are measured unless said.

1. **An absent field is now a line on Found.** `ClaimRules.oldPlan` returns `absent`: a field the reader knows (Drive file
   and folder link, accident date, told day, claim number, insurer, next-action day) that no record in the file names. Found
   draws "No record in this file has a Drive file link (fileLink). Check the file before bringing it in." and does not block
   the press. The server has no plan function, so there is no second half.
2. **A malformed field names itself.** A record `oldJudge` would refuse is left out as "Amount claimed is not a number." or
   "Accident date is not a date.", from the field code it returns, not "Not a claim record."
3. **The import is not a writer.** `quietItems` gives a blank `lastBy` and `byImport: true` for an old claim whose latest
   write is the import's stamp. Inbox and `/v2/` Attention say "Brought in from the old tracker {date}." (no "by", and no
   fall back to the reader's own name). `/v2/`'s claim sheet shows the imported claim number and the tracker's note as "From the
   old tracker, brought in {date}".
4. **"Run it again" keeps its label** after a fast failure: the saved "Bring in N claims" is put back only at Found.
5. **One row height.** Old-claim rows hold the title to one line (`.oc-row`), and `test_next_oldclaims_browser.js` now
   asserts all five rows, the badge row included, are one height. Broken (the CSS line removed) it went red: 108 px against 86.
6. **Fewer old rows drawn first.** `OLD_FIRST = 40`; the rest wait behind "Show N more". `scripts/measure-oldclaims.js` gained
   `MEASURE_OLDCLAIMS_THROTTLE` (CDP CPU slowdown), `_VIEWS` and `_OLD_FIRST`. Chromium 109.0.5414.119, desk 1280 x 800,
   **CPU throttled 4x**, rows drawn to laid out: before (200 rows) 307.5, 266.8, 291.1 ms; after (120 rows) 209.8, 174.3,
   188.8 ms and 212.1, 185.5, 190.9 ms in a second session. Not measured: the phone at 4x, any unthrottled figure after the
   change, and any Core 2 Duo.
7. **`old-` incident ids are reserved on the server.** A device write that makes an incident with an `old-` id is refused, so
   `/claim/preview` has no incident to find and answers the contract's 404.
8. **The real timeline is `{ d, t }`.** `toldDay` reads `d` as well as `date`.
9. **A claim with no told day comes in.** `no_told_date` is gone from the server and the reader (contract 2.1, 2.2 row 5; UI
   2.1 and 5.1). `toldOn` is null, `before.toldOn` is null, and `toldOtherWayAt` is the import's own time, so every "is it
   told" rule still holds. Screens say "Told the insurer before Saathi." with no day (`ClaimRules.oldToldKnown`). The estimate
   step's date, which must be a real day, falls back to the accident day, then the import day.

### 8.1 Fixes after the second review

- **A.** A told value that is there and unreadable ('01/03/2025', '1 Mar 2025', a timeline `d` of '2025-3-1') is kept as written, so
  the claim is left out as "Date the insurer was told is not a date." `toldOn` is null only when every told source is blank. The
  server already refused it; the table has both cases, so both halves answer alike.
- **B.** The absent-field check counts `timeline` as a told source, and names it (`intimatedOn / registeredOn / timeline`).
- **C.** A told or accident day after today has its own sentence ("The day the insurer was told is after today." / "The accident
  day is after today.") instead of "Not a claim record."
- **D.** The look-again badge moved off the title line to the end of the mail line (`.oc-lb`, never shrinks), so the title has the
  whole width and one fixed row height; the registration is whole. The browser check now measures it, English and Hindi, on the
  overdue, today and future rows, and that the badge is below the title.
- **E.** The saved label is put back only where nothing started (state found or done, button still saying "Bringing in"), so a
  press dragged off at Found or Done no longer leaves "Bringing in", and the fast-failure Done is still left alone.
