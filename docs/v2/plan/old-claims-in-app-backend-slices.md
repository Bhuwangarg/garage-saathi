# Old claims in the app: the backend cut

Stage 3, server and sync side. Contract: `docs/v2/plan/old-claims-in-app-contract.md` (**the contract**). Every slice
is built against it; where a brief and the contract disagree, the contract wins and the builder says so in the report.

**Rules for every builder in this cut**

- Edit only the files your slice lists. Another builder is editing other files in the same tree at the same time.
- **Run no git command at all** (no status, diff, stash, add, commit). The integrator commits.
- Tests run against a local server or the module directly, with a temporary SQLite database (`DB_PATH` set to a temp
  file, `DATABASE_URL`/`TURSO_*` unset, as `test_claim_guard.py` does). Never production, never a real claim, name,
  registration, phone or Drive id: every fixture value is made up (UX 6, the repo is public).
- New test files are picked up by `scripts/run-tests.py` by their `test_*` name. A Python test that serves HTTP binds
  port 0 and reads back the port (as `test_its_lookup.py` does), so `run-tests.py` `PORT_VARS` is not touched.
- `scripts/predeploy-gate.sh` must be green with your check in the count. Then break your own behaviour on purpose,
  see your check go red, and put it back. Report the break you made.
- No secret, token, PIN or connection string in a file, a log line or the report.

## The table

| id | order | slice | files it owns (no other slice lists them) | consumes |
|---|---|---|---|---|
| **OC0** | **0** | Auth and the read boundary: the importer rule, and the push guard that keeps a device out of an old claim's server-only parts | `v2_perms.py`, `insurance_rules.py`, `test_old_claims_auth.py` (new) | the contract |
| **OC1** | 1 | The old-claim rules, server side, and the shared fixture | `old_claims.py` (new), `test_old_claims_rules.py` (new), `test_old_claims_terms.json` (new) | OC0: `insurance_rules.step_problem`, `insurance_rules.NOTE_MAX` |
| **OC4** | 1 | The client call `Sync.importOldClaims` | `v2/sync.js`, `test_v2_oldclaims_sync.js` (new) | the contract's wire shape only |
| **OC2** | 2 | The route `POST /claim/import-old`, its one-transaction write, and the delete guard line | `sync_server.py`, `test_old_claims_route.py` (new) | OC0: `v2_perms.may_import_old_claims`; OC1: `old_claims` |
| **OC3** | 2 | The old-claim rules, client side (`ClaimRules`) | `v2/claimrules.js`, `test_v2_oldclaims_rules.js` (new) | OC1: `test_old_claims_terms.json` (read only) |

**Not here, on purpose.** `v2/caps.js` (`importOldClaims: ['owner']`) is the frontend lead's file, as in every earlier
round; their caps slice holds the check that it equals `v2_perms.OLD_CLAIM_IMPORTERS`. `v2/db.js` does not change: no
new store, `DB_VERSION` stays 31. `claim_mail.py`, `test_readscope.py`, `test_pullscope.py`, `test_claim_guard.py`,
`test_insurance_rules.py` and `test_v2_claimrules.js` are not edited by anybody; each must stay green unchanged, and a
builder who finds one red because of their change reports it rather than editing it.

---

## OC0: Auth and the read boundary (order 0, lands first)

**Owns:** `v2_perms.py`, `insurance_rules.py`, `test_old_claims_auth.py` (new).

**Spec:** contract sections 1, 3 and 6 (6.1 rules 1 and 2, all of 6.2). Rule 6.1.3 (the delete line) is OC2's, because
it lives in `sync_server.py`.

**Build**

1. `v2_perms.py`: `OLD_CLAIM_IMPORTERS = frozenset({"owner"})` beside `CLAIM_SENDERS`, with a comment saying why
   (UX section 4: the import is the production write; the owner's call to widen). `def may_import_old_claims(role)`:
   THE single place, docstring in the style of `may_send_claim`. In `assert_claim_roles`, add
   `("old-claim importer", OLD_CLAIM_IMPORTERS)` to the loop that requires each set to be inside `CLAIM_DRAFTERS`.
   Do not touch `STORE_READ_ROLES`, `FIELD_REDACT` or `never_for`: the read boundary does not move (contract 3).
2. `insurance_rules.py`:
   - `step_problem = _step_problem` as a public name (one line, a comment that `old_claims.py` judges the import's
     steps with the same rule a push gets). `_step_problem` itself is unchanged.
   - In `guard_claim_tracking`, before anything is judged: if `str(data.get("incidentId") or "").startswith("old-")`
     and `old` has no stored copy (`not old` or `old.get("_deleted")`), return exactly
     `an old claim is brought in by the owner's import, not written on a device` (a module constant).
     Then `before` is set to `old["before"]` when the stored copy has one, else popped from `data`. Correct, never
     refuse. It must happen before any early return so no path skips it.
   - In `guard_claimnote`, for a new note (after the stored-copy checks): an id starting `cn-old-` returns exactly
     `that follow-up id is kept for the import`; then `data.pop("from", None)` and `data.pop("grievance", None)`
     before the `by`/`at` stamp.
3. `test_old_claims_auth.py`, built like `test_claim_guard.py` (temp SQLite, `import sync_server as S`, `S.push`,
   a `server_write` helper using `S._upsert_record` to seed an old claim `cl-old-test-001` (incidentId `old-test-001`,
   `toldHow: "before"`, `toldOtherWayAt`, `toldOtherWayBy: None`, a `before` block per contract 4.1) and its note
   `cn-old-test-001` (`from: "before"`). Checks:
   - `P.may_import_old_claims` is true for `owner` only, false for the other seven roles.
   - With `P.OLD_CLAIM_IMPORTERS` temporarily set to `{"owner", "office"}`, `P.assert_claim_roles(S.WRITE_ROLES)`
     raises; restored, it does not.
   - **The forbidden roles are refused the data:** for each of crewmanager, office, store, mechanic, driver,
     conductor, `claims` and `claimnotes` are in `P.never_for(actor)`, and `S.pull(...)` from rev 0 (use the same call
     `test_claim_guard.py` uses for its read-boundary check) returns no record of either store; for owner and
     supervisor it returns the seeded claim and note.
   - Owner and supervisor each pushing a new `cl-old-test-002` draft (no `toldHow`): refused with the exact sentence.
     Pushing a new one with `toldHow: "before"`: refused (either sentence), nothing stored.
   - A supervisor pushing the seeded claim back with `before.stage` changed and a `survey` step added: the step lands
     (stamped by the supervisor), `before` is byte-equal to the seeded one, `toldHow` is still `before`.
   - A supervisor pushing an ordinary claim (`cl-inc-x`, told by phone) with a `before` block: stored without `before`.
   - A supervisor pushing a new note `cn-dev123456` on the seeded claim with `from: "before"` and a `grievance`:
     stored without either. A new note `cn-old-test-009`: refused with the exact sentence.
   - The existing suites stay green unchanged: `test_claim_guard.py`, `test_insurance_rules.py`,
     `test_insurance_roles.py`, `test_readscope.py`, `test_pullscope.py`.

**Break it to prove it:** remove the `before` correction -> the "before byte-equal" check goes red; add `"office"`
to `OLD_CLAIM_IMPORTERS` -> the importer check goes red.

---

## OC1: The old-claim rules, server side (order 1)

**Owns:** `old_claims.py` (new), `test_old_claims_rules.py` (new), `test_old_claims_terms.json` (new).

**Spec:** contract 2.1 (every key, every derived value), 2.2 (the order, every code and every reason word for word),
4.1, 4.2, and 7.3's Python table. Consumes `insurance_rules.step_problem` and `insurance_rules.NOTE_MAX` (OC0) and
`insurance_jobs.canon_reg`, `claim_mail.fmt_date`, `claim_mail.iso_day`/`day_ms` (existing).

**Build**

1. `old_claims.py`: pure functions, standard library only beyond the three modules above, no database, no clock read
   (`now_ms` and `today` are arguments). A module docstring in the codebase's style: why each rule is what it is,
   citing UX and the contract. Exports exactly the contract 7.3 Python table:
   `TOLD_BEFORE`, `CLOSED_STAGES`, `BATCH_MAX`, `tracker_id_ok`, `old_claim_id`, `old_incident_id`, `old_note_id`,
   `is_old_claim_id`, `drive_id_ok`, `is_open_stage`, `claim_no_key`, `bus_for`, `item_problem`, `judge`, `build`.
   - Use `[0-9]` and `[A-Za-z]` in regexes, never `\d`/`\w` (they match other scripts; see `insurance_jobs._REG`),
     and `fullmatch`.
   - Days: a "real day" check equal to `insurance_rules.is_day`. 00:00 IST of a day is
     `day_ms(day) - 5.5 h` in UTC ms; "today" is the India date passed in by the caller.
   - `judge(item, ctx)` follows contract 2.2's nine rows in order. `ctx["seen"]` is the set of claim ids already
     judged in this batch (row 2's "earlier in this batch"); `judge` adds to it when it answers `added`.
   - `build(item, actor, now_ms, buses)` returns `(claim, note_or_None, links_off)` exactly as contract 4.1 and 4.2:
     every `by` is `actor["id"]`, every `at` and `updatedAt` is `now_ms` (the same number, contract 4.3), plus
     `_by`, `_byRole`, `_org` (`"mahalaxmi"`), `_createdBy`, `_createdRole` from the actor. A dropped Drive value
     appears in `links_off` and as null in `before`.
2. `test_old_claims_terms.json`: the shared cases, made-up values only. Sections: `trackerIds` (`{in, ok}` with at
   least: a normal id, one char, 60 and 61 chars, a leading dash, a space inside, a non-Latin digit), `driveIds`
   (`{in, ok}`: 9, 10, 100, 101 chars, a `/`, a `?`), `stages` (`{in, open}` including `" Settled "`, `REPUDIATED`,
   `survey`, an unknown code), `claimNoKeys` (`{in, key}`), and `judge` (`{item, ctx: {exists, claims, buses, today},
   expect: {outcome, code, field?, match?}}`), at least one case per row of contract 2.2 and one where two rows hold at
   once to pin the order. `ctx.claims` and `ctx.buses` are record lists in the stores' shapes. Write the file so a JS
   test can read it as is (plain JSON, no comments).
3. `test_old_claims_rules.py`: every function on its own; every case in the fixture through the Python half; and
   `build` checked field by field against contract 4.1/4.2 for an item with every key, and for a minimal one (no bus
   match, no claim number, no surveyor, no amount, no next action: no `busId`, `accidentAt`, `claimNo`, `survey`,
   `estimate`, and no note). A `survey` with a bad phone and an estimate with `"1000"` (a string) are refused by
   `item_problem` with the same words `insurance_rules.step_problem` gives a push.

**Break it to prove it:** take `repudiated` out of `CLOSED_STAGES` -> a fixture case goes red; swap rows 2 and 4 of
the order -> the order-pinning case goes red.

---

## OC4: The client call (order 1)

**Owns:** `v2/sync.js`, `test_v2_oldclaims_sync.js` (new).

**Spec:** contract 7.1 and 2.1 (request and response shapes, the codes).

**Build**

1. In `v2/sync.js`, beside `claimPreview`/`claimSend`: 
   `const importOldClaims = (items) => claimCall('/claim/import-old', { claims: Array.isArray(items) ? items : [] }, 60000);`
   with a comment saying why it is never queued or retried (the sheet's "Run it again" is the retry, and a queued
   import landing hours later unseen is what UX 6 refused), and that it writes nothing to IndexedDB. Export it on the
   returned `Sync` object. Change nothing else in the file; `STORES`, `PHOTO_STORES`, `JOINED` stay as they are.
2. `test_v2_oldclaims_sync.js`: load `v2/sync.js` in a `vm` context with a stubbed `fetch` and `localStorage`, as
   `test_next_ontime.js` and `test_v2_insurance_db.js` load it. Checks: the request is `POST` to
   `<base>/claim/import-old` with the bearer header and body `{ claims: [...] }`; a 200 body comes back whole with
   `status: 200`; a 403 `{ ok:false, code:'no_permission' }` comes back with its code; a 429 with no code becomes
   `rate_limited` with `retryAfterSec`; a 500 with no code becomes `server_error`; a thrown fetch and a stalled one
   (fake timers, past 60 s) become `{ ok:false, code:'no_answer', status:0 }`; and no `DB.put`/`putMany`/outbox write
   happens in any case (spy on the `DB` object the harness provides). A source check that `importOldClaims` is in the
   exported object.

**Break it to prove it:** send `{ items }` instead of `{ claims }` -> the body check goes red; drop the export -> the
export check goes red.

---

## OC2: The route (order 2)

**Owns:** `sync_server.py`, `test_old_claims_route.py` (new).

**Spec:** contract 2.1, 2.2, 5, 6.1 rule 3, 8. Consumes `v2_perms.may_import_old_claims` (OC0) and `old_claims`
(OC1). Read `claim_preview`, `_claim_refusal`, `_base_rev`, `_upsert_record`, the `/claim/preview` dispatch block and
`_guard_claim` before writing.

**Build**

1. `import old_claims` at the top with the other module imports.
2. `def claim_import_old(me, body)` -> `(status, body)`, beside `claim_preview`:
   - 401 `unauthorized` with no `me`; 403 `no_permission` unless `v2_perms.may_import_old_claims(me["role"])`;
     400 `bad_request` unless `body` is a dict and `body["claims"]` a list of 1..`old_claims.BATCH_MAX` items. All
     through `_claim_refusal`, so the shape is `{ok:false, code, error}`.
   - **One transaction for the batch.** `with _lock:` and one `c = db()`; take `rev = _base_rev(c)` **first** (it
     takes the cross-container rev lock on Postgres; the existence read must happen after it). Then read, scoped by
     store only: the ids among this batch's `cl-old-` ids that exist in `records` (any state:
     `SELECT id FROM records WHERE store='claims' AND id IN (...)`), the live non-old `claims` rows, and the live
     `buses` rows. Judge every item with `old_claims.judge`, build each `added` one with `old_claims.build`, write
     the claim and its note with `_upsert_record` (each write takes the next rev, as `push` does), then one
     `c.commit()`. Any exception: roll back, close, answer 503 `unavailable` with nothing written. Today's India date
     and `now_ms()` are read once per batch and passed in.
   - 200 body exactly as contract 2.1, results in request order.
3. Dispatch: extend the `/claim/preview`, `/claim/send` block (or add one beside it) so `/claim/import-old` gets
   `_auth_user`, the `sync` rate limit, and `claim_import_old(me, self._body())`. `/v1/claim/import-old` works through
   the existing version stripping; check it, do not add a second path.
4. `_guard_claim`, delete path, first line: a delete of a claim whose `incidentId` starts `old-` with no stored copy
   returns `insurance_rules`' sentence `an old claim is brought in by the owner's import, not written on a device`
   (use OC0's constant; do not retype it).
5. `test_old_claims_route.py`: start `S.Handler` on `127.0.0.1` port 0 in a thread (read back the port), temp SQLite,
   log in made-up owner and supervisor accounts the way existing route tests do (or mint tokens with the server's own
   token function), seed 3 made-up buses and 2 ordinary told claims (one with claim number `TEST/CN/1`). Checks:
   - owner, a batch of 5 made-up items covering every outcome: `added` x2 (one with a bad Drive id -> `linksOff`),
     `not_open`, `same_claim_no` (number ` test/cn/1 `) with its `match`, `bad_record` with `field`; counts right;
     stored records equal contract 4.1/4.2 (bus matched by a registration written with different spacing and padding;
     every import stamp equal to `before.at`).
   - **supervisor, office, crewmanager, store, mechanic, driver, conductor: 403 `no_permission`, and the records table
     is byte-identical before and after.** No token: 401.
   - the same batch again: `added: 0`, the two are `already`, and both rows' `rev` and data are unchanged.
   - a supervisor pushes a step on one imported claim; the owner runs the batch a third time: still `already`, the
     step is still there.
   - a batch whose second write is made to fail (monkeypatch `_upsert_record` to raise on its 2nd call): 503
     `unavailable`, and neither claim of that batch is in the table.
   - 51 items: 400. A supervisor pushing a delete of `cl-old-never` (not stored): refused with the sentence, no row.
   - `/v1/claim/import-old` answers as the bare path.
   - **Measure** (contract 8): a batch of 20 from a made-up file of 120 claims against 300 buses and 40 claims, median
     and worst of 5, on SQLite; Postgres only if a local one is available, else say "not measured on Postgres". Print
     the numbers; put them in the report. Not a pass/fail check.

**Break it to prove it:** make the existence read ignore tombstones (`AND data NOT LIKE '%_deleted%'`) or move it
before `_base_rev` and seed a tombstoned `cl-old-` id -> the "any state" check goes red; let a supervisor through
-> the 403 check goes red; write per claim with a commit each -> the failed-batch check goes red.

---

## OC3: The old-claim rules, client side (order 2)

**Owns:** `v2/claimrules.js`, `test_v2_oldclaims_rules.js` (new).

**Spec:** contract 4.3, 7.3's JS table, 9e (the assumed tracker field names), and UI 2.1 (the preview's groups and
order), 2.3 (group 4's order), 2.5 (the Inbox), 7. Consumes `test_old_claims_terms.json` (OC1), read only.
Read the whole header comment of `v2/claimrules.js` first: no words, nothing at load, ES5, Chrome 109.

**Build**

1. Add, in the file's idiom, and export on the returned object: `isOld`, `oldIdOf`, `driveIdOk`, `driveIdFrom`,
   `driveLink`, `openStage`, `claimNoKey`, `oldRead`, `oldIn`, `oldJudge`, `oldPlan`, `pickedUp`, `lookAgainOf`.
   - `oldIn` is the only function that reads the tracker's field names (contract 9e). Write them as one table at its
     top so a different real name is a one-line change. The told day: `intimatedOn`, else `registeredOn`, else the
     earliest valid date in `timeline`. The surveyor: a trailing run of 10 to 15 characters of `[0-9 +-]` with at
     least 10 digits is the phone, the rest trimmed is the name. Drive links through `driveIdFrom`; a value present
     but not a Drive id goes in `linksOff`. Codes lower-cased. A record that is not an object or has no usable `id`
     is `not_record`.
   - `oldJudge` gives the same outcome and code as `old_claims.judge` for every `judge` case in the shared fixture
     (map `added` to `bring` and `refused` to `left`). "Already" on the device counts every `claims` row in `ctx`,
     deleted ones included.
   - `oldRead`: `JSON.parse`; an array, or an object with a `claims` array; empty -> `empty`; over 2,000 -> `too_many`
     with `n`; parsed but no element passes `oldIn`'s record test -> `not_claims`; anything that throws -> `bad_file`.
   - `pickedUp` exactly as contract 4.3; `lookAgainOf` the latest valid `lookAgain` among the claim's live notes.
   - `quietItems`: one added condition: when `isOld(cl)` and not `pickedUp(cl, mine)`, the 14-day kind is not raised
     (the look-again kind still is). `reg` falls back to `cl.before.vehicle`, then `cl.before.reg`, when no bus. No
     other line of `quietItems` changes; Next's Inbox and v2's Attention both read it, so parity holds by construction.
2. `test_v2_oldclaims_rules.js`, loading the file in a `vm` context as `test_v2_claimrules.js` does. Checks: every
   case of `test_old_claims_terms.json` through the JS half; `driveLink` builds both URLs and gives null for every
   failing id; `oldRead` on each refusal; `oldIn` on a made-up full record and on each told-day fallback; `oldPlan` on
   a made-up file of 8 records against a device with one `cl-old-` tombstone, groups and order as UI 2.1;
   `pickedUp` false for a fresh import and true for each of its four triggers, including an unstamped local note and
   an unstamped step; `quietItems` with a fresh import 20 days old (no row), the same with a look-again day of today
   (one look row), with a look-again day before the import (no row), and picked up 20 days ago (one quiet row);
   `reg` from `before.vehicle` when there is no bus. `test_v2_claimrules.js`, `test_next_owner.js` and
   `test_v2_attention.js` must stay green unchanged.

**Break it to prove it:** drop the old-claim condition in `quietItems` -> the 20-day check goes red; make `pickedUp`
compare with `>=` -> the fresh-import check goes red; let `driveLink` accept 9 characters -> a fixture case goes red.

---

## Seams between slices

| Seam | From -> to | Value |
|---|---|---|
| importer rule | OC0 -> OC2 | `v2_perms.may_import_old_claims(role)`; owner only |
| step validation | OC0 -> OC1 | `insurance_rules.step_problem(step, s)`, same words as a push |
| refusal sentence | OC0 -> OC2 | the `insurance_rules` constant for "an old claim is brought in ..." |
| rules | OC1 -> OC2 | `old_claims.judge`, `old_claims.build`, `BATCH_MAX` |
| shared cases | OC1 -> OC3 | `test_old_claims_terms.json`, read only by OC3 |
| wire | contract -> OC4, OC2 | `POST /claim/import-old`, `{claims: [...]}`, contract 2.1 response |
| frontend | OC3, OC4 -> frontend | contract 11 |
