# Review: insurance-tracker

**Verdict: FIX FIRST.** The read boundary holds, and I checked it on the server, not in the client. Drivers,
conductors, mechanics, the store login and the crew manager get no `policies` record from `/pull` or
`/pull?store=policies`. They get no Insurance-paper photo, and they get 403 from `/insurance/active`. "Not claiming" is
owner-only on the server, and the renewal takes 4 presses in a real Chrome. Two things need fixing before merge, plus
one scope question. (1) Saathi Next, which the live root serves, has no screen for any of this. The owner asked for it
in this pull request, and Next's own suites go redder on this branch. (2) A crafted push from any insurance login can
erase a policy for good, even though the design says a policy is never deleted. (3) One wrong number in
`INSURANCE_WA_TO` turns the AI-jobs scheduler red every 10 minutes, all day, every day. That hides failures of the other
seven jobs. Also: the policy PDF is protected only by its unguessable link. That is named in the contract, but the owner
asked for it in different words, so he should hear it again.

Branch `feature/insurance-tracker` at `8b49765`, 33 commits, `git diff origin/main...HEAD` (69 files). Reviewed
2026-12-17 against `insurance-tracker-ux.md`, `-ui.md`, `-contract.md`, `-backend-slices.md`, `-frontend-slices.md`,
`-next-ux.md` and `-next-ui.md`. `insurance-tracker-owner-answers.md` (15 Dec) is taken as binding where it differs.
**There is no `insurance-tracker-assembly.md`.** No integrator's assembly doc exists for this slug, so no assembly claim
was checked against one. Already known and not reported again: an empty policy number used to be drawn red when the
form opened (fixed in 8b49765).

---

## Findings, most severe first

### 1. MEDIUM-HIGH (scope): nothing of the tracker or the claim follow-up can be reached in Saathi Next, which is what the live root serves
`next/index.html:99-100`, `next/sw.js:67-68`. These are the only `next/` changes: they load `v2/claimrules.js` and
`v2/insure.js`, which draw nothing.

`insurance-tracker-next-ux.md` line 5-6: "The live root now serves Saathi Next, which has no link to v2, so nobody can
reach either. Harsh, 2026-12-15: build them in Saathi Next, one pull request." The Next UX and UI docs exist, and their
screens are not in this branch: no Insurance list, walk, policy sheet, Claims, or claim steps in `next/`. Next's own
checks say so. I ran them on this branch and on `origin/main`:

```
test_next_caps.js   main:   owner, supervisor fail (sendClaim has no control)
                    branch: owner, supervisor AND office fail
                            "owner holds sendClaim, notClaim, suggestNotClaim, insurance with no control"
                            "office holds insurance with no control on its screens or sheets"
test_next_owner.js  main and branch fail; on the branch the Inbox still gives 'busPaper:b1/Insurance', which v2 Attention
                    no longer gives (the two Inbox lists now disagree on insurance)
```

**Failing case.** The office clerk signs in at the live root to upload the current policies. Owner answers §0 says the
office will do this. Next gives the office no Insurance tab, so it cannot enter a policy. The owner and supervisors can
still attach an insurance picture through Next's bus paper sheet. Next-ux §2 says that sheet writes it onto the
Insurance paper, which owner answer §3 forbids. The server lets it through and hides it from the other roles (see
"checked" below). **Cost:** the feature is merged and deployed but used by nobody unless people type `/v2/` by hand.
The "0 of ~77 running buses with a current policy" target in UX §7 cannot move. The branch is honest about this in its
docs, but the PR must not be presented as "the insurance tracker, done". Either build the Next slices, or have the
owner agree that this PR is v2 plus the server and that Next follows.

### 2. MEDIUM: any insurance login can erase a policy term for good by naming a correction that does not exist
`insurance_rules.py:170-178` (the delete branch of `guard_policy`), as allowed by contract §4.1.3 and §6.1 item 2

A policy delete is accepted when `correctedTo` is any well-formed `po-<sameBus>-<YYYY-MM-DD>` id. The rule never checks
that a term with that id exists, or that one is arriving. The merge returns early for a `_deleted` body
(`_merge_stale_fields`), so the stored row becomes the tombstone body. The server keeps no record history. I checked
this through `push()` with a local throwaway database:

```
owner saves po-bus-1-2027-01-20 {number POL-1, premium 41000, pdf [..pdf]}
office pushes {id: po-bus-1-2027-01-20, kind: policy, busId: bus-1, _deleted: true, correctedTo: po-bus-1-2099-01-01}
-> refused: []   stored: {id, kind, busId, _deleted: true, correctedTo: 'po-bus-1-2099-01-01', enteredBy, enteredAt, ...}
```

The number, premium, IDV, cover and the document link are gone from every device. Nothing in the app can bring them
back, and the bus's Insurance paper still shows a number and date with no policy record behind them. **Cost:** this
breaks the design's own rule "a policy is history: it is not deleted, only corrected" (that is the refusal text). A
policy and its PDF are lost, and they are the evidence a claim needs. It needs an insurance-role token (owner,
supervisor, office) and a crafted push or a client bug. I read the shipped client's path and found it safe:
`v2/sync.js` holds a tombstone while its replacement is still in the outbox, and a quarantined replacement stays in
the outbox. **Fix shape:** accept the tombstone only when `correctedTo` is stored and live with
`correctedFrom == rid`. Or, if the device's order must stay free, refuse it until then. The "tombstone lands first"
case in `_guard_policy` would then need the other order.

### 3. LOW-MEDIUM: one bad reminder number turns the scheduler red every 10 minutes, all day, every day
`sync_server.py:6550-6554` and `:6571` (`insurance_tick`: the `_insurance_fails(...) >= _INS_TRIES_A_DAY` branch and the final
`502 if out["failed"]`), `.github/workflows/ai-jobs.yml:37-44`

After three failed sends to a number in one day, that number is no longer tried, which is right. But it still counts
as `failed`, so every later run that day answers 502. The workflow counts any non-200 and exits 1. I checked this with
`insurance_tick(send=...)`, where the second of two numbers always fails, run six times 10 minutes apart from 10:00 IST:

```
0 502 {'due': 1, 'sent': 1, 'failed': 1}
1..5 502 {'due': 1, 'sent': 0, 'failed': 1}     (runs 3..5 send nothing at all)
```

**Failing case.** The owner types the office number wrong in `INSURANCE_WA_TO`, or Meta pauses the template. The "AI
jobs" run then fails about 66 times a day for as long as any reminder is due, and that lasts weeks, because a bus stays
inside the 45-day window. **Cost:** this does not lose any data. But the run that also starts reviews, names, gate,
core, reports, coaching and digest is red all day, so a real failure of one of those is invisible. CLAUDE.md: "A check
that cannot fail is decoration". A check that is always red is the same thing. **Fix shape:** answer 200 with
`notReached: n` once the daily tries are used up. Or go red only on the run where a send actually failed.

### 4. LOW (owner should know, not a regression): the policy document's bytes are protected only by its link
`sync_server.py` `GET /uploads/<name>` (the route comment calls it LIVE-ISSUES issue 7). With R2 set, the file is at
`R2_PUBLIC_URL/<name>`.

The brief asks whether the server refuses the PDF to drivers, conductors and mechanics on the uploads route. **It does
not.** The route authenticates nothing. I checked it on a local server: `GET /uploads/<32 hex>.pdf` with no token gave
`200 %PDF-1.4`. The document is kept from those roles only because its link never reaches them. I checked that it
does not: `policies` is not sent to them, the Insurance paper's `photo` is removed from their bus copies, `claims` is
managers only, and the stale-refusal copy is redacted for the office's part-writes. Contract §3 and §9(e) name this
("public and unguessable"). The owner's answer 4 was "only the owner, the office and the supervisor", so he should know
that a forwarded link opens for anyone. Related: `/upload/delete` refuses the office (`owner, supervisor, crewmanager`
only), and v2 never deletes a replaced policy document. A superseded policy PDF stays reachable at its link with no
end date.

### 5. LOW: `/insurance/active` and every reminder run read the whole fuel and redBus history
`sync_server.py` `_insurance_active` (`_store_rows` of `buses`, `fuel`, `rbassign`, `policies`), and
`insurance_jobs.active_buses`, which then throws away everything older than 30 days.

I measured it on a local SQLite file on this laptop with 105 buses, 40,000 fuel rows and 15,000 `rbassign` rows, while
the full test suite was running on the same machine: **503, 388 and 552 ms** per call. That is local disk. On the
deploy's remote database it means moving those whole stores over the network on every call. Each insurance device can
call at most once per 10 minutes, and the scheduler calls it at most once per 10 minutes. I did not measure it on the
deploy. It is not a defect today. It will grow with every fill, and the date filter could go into the SQL.

---

## Checked and found correct (do not redo)

**Authorization (priority 1).** I checked each item on the server, mostly with my own probe through `pull()`, `push()`
and `insurance_active()`.
- `policies` is read by owner, supervisor and office only (`STORE_READ_ROLES["policies"] = INSURANCE_ROLES`). A full
  drain and `?store=policies` as driver, conductor, mechanic, store and crewmanager each return 0 policy records. Office
  and supervisor get 1.
- The Insurance paper's `photo` reaches only those three. `without_policy_photo` runs inside `redact_for` for `buses`,
  covers removed papers and any spelling of the type, and marks the copy `_redacted`. Probe: the five other roles got
  `photo: None`; office and supervisor got the URL. `assert_insurance_roles` refuses to start if anyone who may write a
  bus is outside INSURANCE_ROLES, so no stripped copy is written back.
- Writes: driver, crewmanager and mechanic pushing `policies` get "role may not write this store". The office writes
  `buses` and `meta/garage` only through `part_write`. That builds the record from the **stored** copy and takes only
  the Insurance papers' number and expiry, or only `policyInsurer`, and only links to insurers already in the list.
  The office cannot add a photo to a paper, add an insurer, or delete a bus. A `_redacted` body from a full writer is
  still refused.
- `/insurance/active`: 401 with no session (over HTTP), 403 for driver, mechanic, crewmanager, store and conductor, 200
  for office and owner. It is in `OWN_ANSWER_ROUTES` and rate-limited.
- `/ai/insurance` takes the cron token, or an owner or supervisor session. Anyone else gets 401 or 403.
- `claimnotes` is managers only (it is in `assert_claim_roles`). A note is append-only, needs a told claim, and its
  `by`/`at` are stamped from the token.
- Not claiming: `notClaimed` (`closed.how == "notclaimed"`) can be set, cleared or deleted only by the owner. A
  supervisor gets `ONLY_OWNER_MARKS` / `ONLY_OWNER_REOPENS`. The supervisor's `notClaimSuggest` is stamped by the
  server and logged in the server-only `suggestLog`. `claim_preview` and `claim_send` refuse a not-claimed claim
  (`not_claimed`, 409). An old offline copy can neither undo the mark nor bring a cleared suggestion back
  (`_is_old_copy`).
- Drift guards: `assert_insurance_roles` also refuses a `policies` entry in V1_COMPAT_READ, OWN_ROWS or FIELD_REDACT.
  `/health permsOk` asks it again.

**Checks broken on purpose** (in a throwaway `git archive` copy, not this tree):
- Making `without_policy_photo` never strip turns `test_insurance_roles.py` red ("a crewmanager a full drain: the number
  and the expiry, no photo", and more).
- Removing the owner-only branch in `guard_claim_tracking` turns both `test_insurance_roles.py` and
  `test_insurance_rules.py` red ("a supervisor marking it not claimed is refused").

Both checks are real.

**In service (owner answer 1).** `insurance_jobs.active_buses` uses fuel (`at`, live bus), `rbassign` (`date` in the
window, `obs[].vehicleNo`) and `gpslive`, all within 30 days. Registrations are read from the start of the name
(`NL07B0684 - hault` counts), and a duplicate record is resolved fuelled first, then canonical, then lowest id. On the
device, an answer that names no bus counts as "never had an answer" (`activeFrom` returns null), so every bus counts:
the safe direction.

**Reminders (owner answer 5).** Thresholds are 45 and 15 days, sent once per (bus, expiry, threshold) and per
recipient, recorded in `sys` (never pulled) only after WhatsApp accepts. Sends happen only 09:00-20:00 IST. A lapsed
policy is skipped, and so is a bus marked not on the road. One message goes per recipient, its list kept to one line of
at most 700 characters, and the rest waits for the next run. A run lock stops a manual press racing the scheduler.
`configured: false` and `/health insuranceWaSet` hold no number. `wa_client.send_template` takes `body_params`. Probe:
a bus 20 days out produced `['1', 'MP44ZD0471 on 6 Jan 2027 (20 days left)']`.

**Claim mail.** `policy_document` takes the policy record's document for the paper in force, else an old paper photo.
It is read only by `claim_preview`/`claim_send`, which are managers only. `test_claim_mail.py` and
`test_claim_guard.py` pass.

**The flow as a person.** `test_v2_insurance_browser.js` in the installed Chrome against the real server, re-run here:
renewal from Attention in **4 presses** plus typing (UX §7 promises 4). The walk works by keyboard alone with Tab in the
order UI §3.5 gives. Bus 2's empty number is not drawn red when the form opens. All 3 checks passed, with 0 repeated
presses.

**Hardware floor.** `scripts/check-css-floor.sh`: "within the Chrome 109 floor" (67 files). The one new transition is
`transform`, with a reduced-motion override. No emoji in the new screen, sheet and rule files (I scanned for
U+2600-27BF and U+1F300-1FAFF). No framework arrived.

**Measured budget, re-run** (`scripts/measure-policies.js`, this laptop, headless current Chrome, not Chrome 109 and
not a Core 2 Duo). First draw of 200 rows: 273 buses with policies took 291, 302 and 253 ms. 819 buses in the plan's
shape took 212, 193 and 180 ms. 819 with policies took 332, 258 and 235 ms. This matches the commit's figures within
noise. The fleet is 105 live buses, so the 200-row cap is not reached in real use.

**Tests run here, all pass:** `test_insurance_roles.py`, `test_insurance_rules.py`, `test_insurance_jobs.py`,
`test_readscope.py`, `test_pullscope.py`, `test_claim_mail.py`, `test_claim_guard.py`, `test_v2_policy.js`,
`test_v2_policies.js`, `test_v2_insurance_attention.js`, `test_v2_claims_screen.js`, `test_v2_claim_since.js`,
`test_v2_insure.js`, `test_v2_caps_insurance.js`, `test_v2_insurance_db.js`, `test_v2_insurance_buses.js`,
`test_v2_insurance_browser.js`, `test_next_frame.js`. **Fail:** `test_next_caps.js` and `test_next_owner.js` (finding 1;
both already failed on `origin/main` and fail more widely here). The full `scripts/run-tests.py` was being run
separately in this checkout, so I did not run it.

## What I could not check

- **Chrome 109 on Windows 7 and the Core 2 Duo.** Every browser figure above is from current Chrome on an i5.
- **A real WhatsApp send**, Meta template approval, and the 1,024-character template limit with the approved words
  included. All were stubbed.
- **`/insurance/active` and the reminder run on the deploy's remote database, and on Postgres under several
  containers.** The run lock and the `sys` sent-rows were only exercised on SQLite.
- **The Hindi words** for the new strings, and a phone-width walk of the Policies and Claims screens. I did not drive
  these beyond the existing layout and browser suites.
- **Whether a quarantined policy replacement can ever release its tombstone** in some client path I did not read.
  Finding 2 is shown only with a crafted push.
- **The 9 running buses with no record and the duplicate list.** These are data work for the owner (owner answers §1)
  and outside this review.

## After this review (added 2026-12-17)

- (1) Saathi Next screens: built in slices 5a, 1, 2, 3, 4 and 5b per `insurance-tracker-next-ui.md` section 11; each
  slice task-reviewed. `test_next_caps.js` and `test_next_owner.js` are back to 0 failures.
- (2) Policy erase by a crafted push: fixed. A policy tombstone is accepted only when its `correctedTo` names a live
  policy on the same bus, and policy tombstones are judged after the rest of the push is stored, so a replacement that
  `push()` refuses on its earlier checks cannot vouch for the delete.
- (3) Scheduler red all day: fixed. A number that has used its 3 daily tries is reported as `gaveUp`, not `failed`;
  the run answers 502 only when a send failed in that run.
- The PDF link (no token on `/uploads/`) and `_insurance_active` reading the whole fuel/redBus history are unchanged
  and are raised to the owner in the pull request.
