# Old claims in the app: review, authorization only

**Verdict: SHIP, on authorization.** The server refuses every role that must not reach an old claim or the import. The
client's hidden buttons are not what keeps anyone out. This verdict covers this lens only. The assembly's own
FIX-FIRST items (the browser gate did not run, the misleading "Not a claim record" reason, the 360 px row height) belong
to other lenses and still stand.

Stage 5 of `docs/v2/PIPELINE.md`. Slug `old-claims-in-app`. One lens: who the **server** lets in. Reviewed 2026-12-26 at
`650fce9` on branch `old-claims-in-app`, against `old-claims-in-app-ux.md`, `-ui.md`, `-contract.md` and `-assembly.md`.

Every probe ran in-process or on loopback against a throwaway SQLite file. `DATABASE_URL` and `TURSO_*` were unset, and
the fixtures were made up. Logins were throwaway rows in a temp database, and no real PIN was minted or read. Every
mutation was made in a `git archive` copy in a scratch folder. The repository was not changed, apart from this file.

---

## Findings, worst first

There are no findings that let a role see or write something it should not. One finding is low: an invariant the contract
relies on is enforced only by the client. One observation is structural and older than this branch.

### 1. Low: the server does not reserve the `old-` incident id, so a device can attach an incident to an old claim

**Where.** The `incidents` guard (`sync_server.py:3020-3033`) checks only photos and `busId`. Nothing refuses an incident
whose id starts with `old-`. The contract (section 4.1, `incidentId`) says "The app never mints an `old-` incident id, so
it cannot meet a real one". Section 2 row 4 says `/claim/preview` and `/claim/send` answer 404
`incident_not_on_server` for an old claim "because no incident exists". UX 3.1 says an old claim "never gets an
incident". Only the client keeps these promises.

**The case, run over HTTP.**

```
owner        POST /claim/import-old  {trackerId "T-A", ...}                   -> added 1
supervisor   POST /push  incidents/old-T-A {type accident, driverId "d-madeup", busId "bus-x"}
                                                                             -> applied 1, refused []
supervisor   POST /push  incidents/old-T-NEW {...}                            -> applied 1
supervisor   POST /claim/preview {incidentId "old-T-A"}                       -> 200 ok, state "told", maySend true
supervisor   POST /claim/send    {incidentId "old-T-A"}                       -> 409 told_other_way, nothing sent
owner        POST /claim/import-old  {trackerId "T-NEW"}                       -> added (claim not blocked)
```

**What it costs.** Little, and nothing on the access side. Only the owner and supervisor write `incidents`, and either
can already log an accident against any driver under any id. Nothing is mailed, because `/claim/send` refuses a told
claim. What does break is the record's integrity. An imported old claim can be joined to a made-up incident, and that
incident counts against the named driver. That is the outcome UX 5 dropped "an incident made up for each old claim"
to avoid. Nothing stops `/claim/preview` from answering 200 on an old claim, although the contract says 404.

**I did not check what Next's claim sheet draws** for an old claim once a matching incident exists, for example whether
Send reappears. If it does, the 409 above still stops the mail.

**To change, if wanted.** In the `incidents` guard, refuse a new record whose id starts with `old-`, as the claim guard
already does for `cl-old-` ids. Add one line to `test_old_claims_auth.py` and confirm it goes red without the guard.

### Structural, older than this branch: a route with no permission entry is not closed by default

The server has **no route-to-role table**. `Handler.do_POST` and `do_GET` are 53 `if u.path == ...` branches, and each
one does its own `_auth_user()` and role check. An unknown path gets 404, so a route that does not exist is closed. A
**new** route, though, is protected only by the lines its own branch writes. Nothing in the gate lists the routes and
requires each to declare who may call it. `test_request_boundary.py` lists routes by hand, checks only that malformed
input gets no 5xx, and does not include `/claim/import-old`.

This branch is not at fault. Its one new route has its own check (below), and breaking that check turns the route test
red. The repo's history of leaks through routes with no permission entry comes from this structure, and this branch
leaves it as it was. A registry, plus a check that fails when a branch is missing from it, would be a change of its own,
made in its own commit.

---

## What I checked and found correct

Each item was driven over real HTTP (`ThreadingHTTPServer` on port 0, the real `S.Handler`) unless it says otherwise.

**The new route, `POST /claim/import-old` (`sync_server.py:3608`, check at `:3614`, dispatch at `:11945-11952`).**

- Supervisor, office, crew manager, store, mechanic, driver and conductor each got **403 `no_permission`** on
  `/claim/import-old`, `/v1/claim/import-old` and `//claim/import-old`. After each role, the whole `records` table was
  byte-identical.
- `/claim/import-old/`, `/CLAIM/import-old` and `/v2/data/claim/import-old` got 404 for every role. None of them reaches
  the handler.
- No token, and a garbage token, got **401** with nothing written. A GET got 404.
- The owner got 200 and the claims were added.
- The role comes from the `users` table on every request (`user_for_token`), and disabled logins are excluded. A demoted
  or disabled owner loses the import on the next request, not when the session runs out.
- `v2_perms.OLD_CLAIM_IMPORTERS = {"owner"}` (`v2_perms.py:152`) is the only place that decides. `assert_claim_roles`
  (`:205`) refuses to start if an importer is not a drafter.

**The read boundary (unchanged, re-driven with an imported old claim and its note on the server).**

- `/pull?since=0`, `/pull?since=0&store=claims` and `/v2/data/pull?since=0` gave the office, crew manager, store,
  mechanic, driver and conductor **0** `claims` and **0** `claimnotes` rows. I also searched each response body for the
  fixture's policy number and Drive id. Neither appeared for any of those six roles.
- The owner and supervisor received both records, as UX 3.1 says they should.
- `/changelog` and `/changelog?store=claims` gave 403 to everyone but the owner.
- No other server-side reader of `claims` or `claimnotes` hands them out. The only modules that touch them are
  `sync_server.py`, `insurance_rules.py`, `old_claims.py` and `v2_perms.py`. Within those, the AI, digest, agent and push
  code paths do not read either store.

**The push guard, attacked as the supervisor (and as the owner where it says so).**

| Attempt | Result |
|---|---|
| Plain push of an old claim with a forged `before` (another Drive id, another driver) | applied, `before` byte-equal to the import's |
| The same with a paired push (`base`, `touched: ["before"]`) | applied, `before` unchanged |
| The same with a stale `updatedAt` (merge path) | applied, `before` unchanged |
| `toldHow: "phone"`, `toldOtherWayBy`, another `busId` on an old claim | `toldHow` still `before`, `By` still null, bus unchanged |
| Delete a stored old claim | refused: "a sent or told claim is never deleted" |
| Delete `cl-old-T-Z`, never brought in (owner) | refused in the contract's sentence, no tombstone |
| Create `cl-old-T-Y` by push, `toldHow: "phone"` (owner) | refused in the contract's sentence, nothing stored |
| An ordinary told claim with a `before` block, plain and paired | stored **without** `before` |
| A new ordinary claim with `toldHow: "before"` | refused: "say how the insurer was told: phone, portal or agent" |
| A note with `from: "before"` and a `grievance` | stored without either, `by` the supervisor |
| A new note with a `cn-old-` id | refused: "that follow-up id is kept for the import" |
| Edit the imported note `cn-old-T-A` | refused: "a follow-up cannot be changed once written" |
| Each of the six other roles pushing a change to an old claim | refused: "role may not write this store", claim unchanged |

**The client mirror.** `v2/caps.js:227,546` give `importOldClaims: ['owner']`. The Garage setup row
(`next/sheets/setup.js:175`) and the sheet (`next/sheets/oldclaims.js:335,466,512`) both gate on it. This only hides
buttons. The server checks above are what hold.

**The checks go red when the rule they cover is broken.** Each rule was mutated in a scratch copy and the suites were run.

| Mutation | Red |
|---|---|
| Route's role check made `if False` | `test_old_claims_route.py`: supervisor, office, crew manager ... 403 |
| `OLD_CLAIM_IMPORTERS` widened to the supervisor | `test_old_claims_auth.py` and `test_old_claims_route.py` (including "records table byte-identical") |
| `before` correction removed | `test_old_claims_auth.py` (3 checks) |
| `old-` creation refusal removed | `test_old_claims_auth.py` (3 checks) |
| Note `from`/`grievance` removal removed | `test_old_claims_auth.py` |
| `cn-old-` refusal removed | `test_old_claims_auth.py` (2 checks) |
| Tombstone guard (`sync_server.py:3378`) removed | `test_old_claims_route.py` |
| Importer-must-be-drafter assertion emptied | `test_old_claims_auth.py` |
| `importOldClaims` widened in `v2/caps.js` only | `test_v2_router.js`: "the 55th is importOldClaims, its roles the server's OLD_CLAIM_IMPORTERS" |

Both Python suites and `test_v2_router.js` were green on the unmutated copy.

**By design, not findings.** These are the owner's decisions, recorded in UX and the contract:

- Supervisors see every field of an old claim, including the driver's name, the policy number and both Drive ids.
- Supervisors can withdraw an old claim.
- `/admin/import` (owner, `IMPORT_TOKEN`, `force`) can still write anything with no guards. UX 5 drops it for this job,
  and this branch does not change it.

---

## What I could not check, and why

- **Concurrent imports on Postgres.** Two owner devices importing at once depends on `_base_rev` taking the advisory
  lock. There is no local Postgres, so only the SQLite path ran. This concerns idempotency, not who gets in. The
  assembly reports the same gap.
- **A shared browser handing one login's claims to the next.** The assembly says each of the six roles signed in "after
  the import" and found 0 claims in IndexedDB. The `walk.js` that did this is not in the repo (assembly 6.9), so I could
  not re-run it. The server sends those roles no claims (checked above). What a device keeps from an earlier owner or
  supervisor session is the existing sign-out behaviour, which this branch does not change. I did not re-test it.
- **What Next draws for an old claim that a device has given an `old-` incident** (finding 1). I did not run a browser
  for this lens.
- **Drive's own sharing.** Whether a supervisor can open a link is decided by Drive (UX "For the owner"). The app does not
  check it, and I did not either.
- **The deployed routing (`vercel.json`, the live host's `__p` mapping).** I checked that every path reaching the
  handler either meets the role check or gets 404. I did not probe the deployed rewrite, because production is out of
  bounds.
