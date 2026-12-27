# Old insurance claims in the app: the backend contract

**Stage 3 (build), server and sync side. Slug: `old-claims-in-app`.**
Published 2026-12-26, **before any server code was written.**
Inputs: `old-claims-in-app-ux.md` (**UX**) with its "Owner must decide" answer (b) taken as binding, and
`old-claims-in-app-ui.md` (**UI**), whose section 7 lists what it needs from the rules and the server. It extends
`insurance-claim-mail-contract.md` (**CM**) and `insurance-tracker-contract.md` (**T-C**) and does not restate them.
It was written against the code as it stands on 2026-12-26: `sync_server.py` (`_guard_claim`, `push`,
`_upsert_record`, `_base_rev`, the `/claim/*` dispatch), `v2_perms.py`, `insurance_rules.py`
(`guard_claimnote`, `guard_claim_tracking`, `_step_problem`), `claim_mail.py`, `insurance_jobs.canon_reg`,
`v2/claimrules.js`, `v2/sync.js` (`claimCall`), and inventory 03 and 04.

**This file is a promise.** The frontend builds the `oldClaims` sheet, the Garage setup row, Claims' new group and
the claim sheet's old-claim body against it. Anything changed after publication goes in section 12 and is told to the
frontend lead in the same breath.

---

## 0. The nine things to read first

1. **One new HTTP route: `POST /claim/import-old`** (`importOldClaims`), owner only. Every other read and write of
   an old claim rides `GET /pull` and `POST /push` as any claim does. No other route changes.
2. **No new store, no new IndexedDB version.** An old claim is one ordinary `claims` record; the tracker's next action
   is one ordinary `claimnotes` record. `v2/db.js` `DB_VERSION` stays **31**. `v2/sync.js` `STORES` does not change.
3. **The read boundary does not move.** `claims` and `claimnotes` already reach owner and supervisor only, and
   `/pull`'s SQL already skips both stores for the other six roles (`v2_perms.never_for`). The read-scope digest of
   every role is unchanged, so **no device rewinds or re-drains** for this feature.
4. **Ids are deterministic from the tracker's id:** claim `cl-old-<trackerId>`, incident id `old-<trackerId>`,
   note `cn-old-<trackerId>`. The same tracker id always gives the same three ids. That is the whole idempotency key.
5. **The import only creates.** A claim id that exists on the server in any state (live, closed, edited, a
   tombstone) is answered `already` and nothing about it is written. "Already in" is decided by the server inside the
   write transaction, never by the device's copy.
6. **One transaction per batch.** The device sends up to 20 claims per call (server cap 50). The server judges every
   claim in the batch, then writes every claim it accepts (claim and note together) in **one** database transaction.
   If that transaction fails, nothing of the batch lands and the call answers 503. A claim is never half written.
7. **The told way `before` is the import's alone.** `toldHow: "before"` is not in `claim_mail.TOLD_HOW`, so no device
   can choose it, and the push guard refuses any device write that would create a `cl-old-` claim. The `before` block
   on a claim and the `from`/`grievance` fields on a note are server-only: a device value is corrected away.
8. **Drive links are stored as Drive ids, never URLs**, and checked by one rule on both sides
   (`^[A-Za-z0-9_-]{10,100}$`). A value that fails it is dropped, not refused, and reported as `linksOff`.
9. **The rules that both sides need are written twice and held equal by one fixture**, `test_old_claims_terms.json`:
   the Python half in `old_claims.py` (server), the JS half in `v2/claimrules.js` (`ClaimRules`, which v2 and Next both
   load). Both are **backend files** in this round (section 7.3); the frontend consumes them and does not edit them.

---

## 1. Transport, auth, roles

Unchanged from `v2-contract.md` section 1 and CM section 1: bearer session token, 12 h, HMAC; `/v1/<path>` is an
alias, so `/v1/claim/import-old` is the same route; the sync rate-limit bucket (120 per user per minute) applies.

| Role | What this feature gives it | What it may not do |
|---|---|---|
| `owner` | `POST /claim/import-old`; reads and writes old claims as any claim | change a claim's `before`, or create a `cl-old-` claim through `/push` |
| `supervisor` | reads and writes old claims as any claim: steps, follow-ups, claim number, close (settle, reject, withdraw), reopen | reach `/claim/import-old` (403 `no_permission`); the rest as the owner |
| `crewmanager`, `office`, `store`, `mechanic`, `driver`, `conductor` | nothing | receive any claim or claim note (SQL-skipped, as today); reach the route (403); write either store (refused, as today) |

Server rule and its client mirror:

| Server (`v2_perms.py`) | Value | Client (`v2/caps.js`, the **frontend's** file) | Gates |
|---|---|---|---|
| **`OLD_CLAIM_IMPORTERS`** (new) | `frozenset({"owner"})` | **`importOldClaims: ['owner']`** (new) | `POST /claim/import-old`; the Garage setup row; the `oldClaims` sheet's `oc-bring` control |
| `CLAIM_DRAFTERS` (unchanged) | `{owner, supervisor}` | `logIncident` (unchanged) | Claims, the claim sheet, pushes to `claims` and `claimnotes` |

`v2_perms.may_import_old_claims(role)` is THE one place the server asks "may this login bring in old claims".
`assert_claim_roles` gains one line: every importer must be a drafter, or the server refuses to start and `/health`
`permsOk` goes false. Widening to a supervisor is one line in each file and is the owner's call (UX section 4).

---

## 2. Endpoints

| # | Method | Path | Auth | Roles | Change |
|---|---|---|---|---|---|
| 1 | POST | `/claim/import-old` (`importOldClaims`) | Session | `OLD_CLAIM_IMPORTERS` | **new** |
| 2 | GET | `/pull` | Session | per store | none: old claims and their notes ride `claims` and `claimnotes` to owner and supervisor |
| 3 | POST | `/push` | Session | per store | the guard deltas in section 6 |
| 4 | POST | `/claim/preview`, `/claim/send` | Session | as CM | **no change.** Called with an `old-` incident id they answer 404 `incident_not_on_server`, because no incident exists, and nothing is sent. The claim sheet never calls them on an old claim (UI 2.4) |
| 5 | GET | `/health` | none | anyone | none in shape; `permsOk` also goes false if an importer is not a drafter |

### 2.1 `POST /claim/import-old`

**Request**

```
{ claims: [ OldClaimIn, ... ] }          1..50 items; the device sends 20 per call (UI 2.1 "Bringing in")
```

**`OldClaimIn`**, one tracker claim as the device read it from the file (`ClaimRules.oldIn`, section 7.3). Every key
is listed; a key not listed is ignored and not stored. Strings are trimmed by the server before any check. `day` means a
real calendar day as `"YYYY-MM-DD"`. `rupees` means a whole number 0..100,000,000 (not a string, not a boolean).

| Key | Type | Rule | Becomes |
|---|---|---|---|
| `trackerId` | string, required | `^[A-Za-z0-9][A-Za-z0-9_-]{1,59}$` after trimming. Case is kept | the three ids (section 0.4); `before.trackerId` |
| `stage` | string, required, 1..40 | the tracker's stage code; compared lower-cased | `before.stage` (lower-cased). `settled`, `closed`, `repudiated` are refused `not_open` |
| `toldOn` | day or null | not after today (India date). The device chose it: `intimatedOn`, else `registeredOn`, else the earliest timeline date (`{ d }` or `{ date }`). Null is allowed: 32 of the real file's open claims hold no told day at all, and the insurer knows them (changed after review) | `toldOtherWayAt` = 00:00 IST of that day, or the import's own time when null (so the claim stays told); `before.toldOn` (null when none) |
| `registeredOn` | day or null | | the estimate step's date, when there is an estimate |
| `accidentDay` | day or null | not after today | `accidentAt` = 00:00 IST of that day (absent when null); `before.accidentDay` |
| `vehicle` | string 0..40 | the tracker's vehicle text; `""` when not stated | `before.vehicle`; the bus match (below) |
| `place` | string 0..200 | | `place` |
| `claimNo` | string 0..60 or null | `""` and null both mean none | `claimNo`, with `claimNoBy`/`claimNoAt` stamped |
| `insurer`, `office`, `workshop` | string 0..120 each | | `before.insurer`, `before.office`, `before.workshop` |
| `policyNo` | string 0..60 | | `before.policyNo` |
| `driver` | string 0..80 | free text; never matched to a crew record (UX 5) | `before.driver` |
| `mode` | list of 0..5 strings, each 1..20 | the tracker's cover codes (`od`, `tp`, `cashless`, or others as written) | `before.mode` (lower-cased) |
| `docsPending` | list of 0..30 strings, each 1..200 | in the tracker's order | `before.docsPending` |
| `lastMailOn` | day or null | | `before.lastMailOn` |
| `fileId`, `folderId` | string or null | a Drive id, `^[A-Za-z0-9_-]{10,100}$`. A value that fails is **dropped and reported** in `linksOff`, never a refusal (UX 6) | `before.fileId`, `before.folderId` (null when dropped) |
| `surveyor` | `{ name: string 1..80, phone: string 0..15 of [0-9 +-] }` or null | the device split the tracker's one string (UX 3.1) | the `survey` step `{ name, phone, date: null }` |
| `amountClaimed` | rupees or null | | the `estimate` step `{ amount, date: registeredOn or toldOn }` |
| `nextAction` | `{ text: 1..500, due: day or null, grievance: { token: 0..60, filed: day or null, replyDue: day or null } or null }` or null | | one `claimnotes` record (section 4.2) |

**What the server works out, so the rule lives in one place:**

- **The bus.** `insurance_jobs.canon_reg(vehicle)` against `canon_reg(regNo)` of every live `buses` record. No match:
  no `busId`. One match: that bus. Several: the record whose `regNo` is already written canonically, else the lowest
  id. A bus record is never created (UX 3.1).
- **The note's look-again day:** `nextAction.due`, else `nextAction.grievance.replyDue`, else null.
- **The estimate's date:** `registeredOn`, else `toldOn`.
- **Who and when:** every `by` is the token's login id and every `at` is **one** server time for the whole batch
  (section 4.3 explains why they must be equal).

**200**

```
{ ok: true,
  at: number (ms),                      the batch's server time, = before.at of every claim added
  added: n, already: n, refused: n,
  results: [                            one per request item, IN REQUEST ORDER
    { trackerId: string,                as sent (trimmed), or "" when it was not a string
      claimId: "cl-old-<trackerId>" | null,
      outcome: "added" | "already" | "refused",
      linksOff: ["file"] | ["folder"] | ["file", "folder"],   only on "added", only when a link was dropped
      code, reason, field, match         only on "refused" (section 2.2)
    } ] }
```

The device shows these counts in Done; they are the server's, never the device's (UI 2.1). The client **must not**
`DB.put` anything from this answer. The claims arrive by the next pull (section 7.1).

**Refusals of the whole call** (nothing in the batch is written), one shape, as CM section 2:
`{ ok: false, code, error }`.

| Code | HTTP | Meaning |
|---|---|---|
| `unauthorized` | 401 | no session, or it ran out |
| `no_permission` | 403 | the login is not in `OLD_CLAIM_IMPORTERS` (a supervisor, the office, anyone else) |
| `bad_request` | 400 | the body is not an object, `claims` is not a list, or it holds 0 or more than 50 items |
| `rate_limited` | 429 | the sync bucket; the router's own answer `{error, retryAfterSec}`, which `v2/sync.js` turns into this code |
| `unavailable` | 503 | the database refused the batch's transaction; nothing of this batch landed; running it again is safe |

Any other failure (a crash, the router's 413 for a body over 6 MiB) reaches the device as `server_error` (CM 12.1).

### 2.2 One claim refused: `code`, `reason`, `field`, `match`

Checked in this order, the first that holds answering. **The device's preview (`ClaimRules.oldJudge`) uses the same
order**, so a claim is in the same group on the device and in the result.

| # | Outcome / code | When | `reason` (English, word for word; the UI draws it as it came, UI 2.1 Done) | Extra |
|---|---|---|---|---|
| 1 | `refused` / `bad_record` | the item is not an object, or `trackerId` fails its rule | `trackerId: the tracker id must be 2 to 60 letters, digits, - or _` (or `this is not a claim record`) | `field: "trackerId"` |
| 2 | `already` | a `claims` row with id `cl-old-<trackerId>` exists on the server, in any state; or the same id came earlier in this batch | none | |
| 3 | `refused` / `bad_record` | any other key of the wrong type, length or format | `<key>: <what is wrong>`, e.g. `amountClaimed: the amount is whole rupees`, `toldOn: the date must be a real day, as YYYY-MM-DD`; a step's own refusal from `insurance_rules.step_problem` as it reads (`survey: the phone is at most 15 digits, spaces, + or -`) | `field` |
| 4 | `refused` / `not_open` | `stage` lower-cased is `settled`, `closed` or `repudiated` (the owner's decision of 26 Dec) | `not open: the tracker has it as <stage>` | `stage` |
| 5 | (none) | was `no_told_date`. Removed after review: a claim with no told day is not refused, it falls through to row 6 onward | | |
| 6 | `refused` / `told_later` | `toldOn` after today (India date) | `the day the insurer was told is later than today` | |
| 7 | `refused` / `accident_later` | `accidentDay` after today | `the accident day is later than today` | |
| 8 | `refused` / `same_claim_no` | `claimNo` is not empty and its key (trimmed, upper-cased) equals the key of a **live, non-old** claim's `claimNo` on the server | `claim number <claimNo> is already on the claim for <reg>, accident <D Mon YYYY>` (`<reg>` the bus's `regNo`, else `no bus`; the accident as `claim_mail.fmt_date`, else `day not known`) | `match: { claimId, reg: string or null, accidentDay: day or null }` |
| 9 | `added` | none of the above | | `linksOff` when a link was dropped |

A claim number already on **another old claim** is not a refusal: the tracker is one file, and two tracker rows with
one number are the tracker's to explain. Not refused is not hidden: both show in Claims with the same number.

---

## 3. The read boundary

| Store | Readers | Writers | Mechanism | Change |
|---|---|---|---|---|
| `claims` | owner, supervisor | owner, supervisor; the import (owner) | `STORE_READ_ROLES["claims"] = MANAGERS`; `never_for` skips it in SQL for the other six | none |
| `claimnotes` | owner, supervisor | owner, supervisor; the import (owner) | `STORE_READ_ROLES["claimnotes"] = MANAGERS`; SQL-skipped for the other six | none |

- **Deny by default, server-side.** An old claim carries a driver's name as text, a policy number and two Drive ids.
  It is a `claims` record, so the office and the four floor roles are never handed a page containing one: `/pull`
  scopes the query with `never_for` before reading, which is derived from the same table `redact_for` reads (no second
  rule written). `?store=claims` from those roles returns nothing, as today.
- **No field redaction is added.** Owner and supervisor see every field of an old claim, Drive ids included (UX 3.1:
  "shown to whoever may open the claim"). Whether a Drive link opens is Drive's sharing, not this app's (UX "For the
  owner").
- **No digest moves**, so no device re-drains (section 0.3).

---

## 4. The records

No new store. Two existing stores gain one kind of record each. Both are **additive**: every field an ordinary claim
has keeps its meaning, so v2's and Next's existing claim code reads an old claim as a told claim with no incident.

### 4.1 `claims`: an old claim

**Writer:** the import only creates it; afterwards owner and supervisor write it through `/push` as any told claim.
**Readers:** owner, supervisor. **Retention:** client never pruned; server stored for ever. **Deletion:** never (it
is told; `_guard_claim` already refuses "a sent or told claim is never deleted"; section 6.1 adds a delete of a `cl-old-`
id that is not stored).

```
{
  id              "cl-old-<trackerId>"       deterministic (0.4)
  incidentId      "old-<trackerId>"          names no incident. The app never mints an `old-` incident id, so it
                                             cannot meet a real one. No incident record is ever written
  busId           string                     only when the vehicle matched a live bus (2.1); absent otherwise
  accidentAt      number (ms)                00:00 IST of before.accidentDay; absent when the day is not known.
                                             SHOWN AS A DAY, never a time: read before.accidentDay for the words
  place           string                     "" when none
  -- told before Saathi (CM 4.1's told fields, a fourth way)
  toldOtherWayAt  number (ms)                00:00 IST of before.toldOn
  toldHow         "before"                   the import's alone; not in TOLD_HOW (0.7)
  toldOtherWayBy  null                       names no person: the importer did not tell the insurer (UX 3.1)
  -- the claim number, as on any claim
  claimNo         string                     absent when the tracker had none
  claimNoBy       string                     the importer's login id   } absent with claimNo
  claimNoAt       number (ms)                = before.at              }
  -- steps (T-C 4.3 shapes, written by the import, judged by insurance_rules.step_problem)
  survey          { name, phone, date: null, by, at }      only when the tracker named a surveyor
  estimate        { amount, date, by, at }                 only when amountClaimed was given
                                             every step's by = importer, at = before.at
  -- what only the tracker knew: SERVER ONLY, written once by the import, never by a device (6.1)
  before {
    trackerId     string
    vehicle       string                     the tracker's vehicle text, "" when not stated
    reg           string | null              canon_reg(vehicle), whether or not a bus matched
    insurer, office, policyNo, driver, workshop     string, "" when none
    mode          [string]                   lower-cased codes, [] when none
    stage         string                     lower-cased: "where it stood when brought in"
    docsPending   [string]                   [] when none
    lastMailOn    day | null
    accidentDay   day | null
    toldOn        day
    fileId        string | null              a Drive id (the claim file, a PDF)
    folderId      string | null              a Drive id (the claim folder)
    by            string                     the importer's login id: "Brought in by {name}"
    at            number (ms)                the batch's server time: "on {date}", and the line for "picked up"
  }
  -- standard: updatedAt (= before.at), _by, _byRole, _org, _createdBy, _createdRole, as push would stamp them
}
```

Not on it, ever: `driverId`, `photos`, `attach`, `toldRef`, any `sent*` field, `paid`, `approved`, `closed`,
`closeLog`, `notClaimSuggest`. The tracker's "approved" stage has no amount, and T-C 4.3 requires one (UX 3.1).

### 4.2 `claimnotes`: the tracker's next action

One per old claim that had a next action. **Writer:** the import, in the same transaction as its claim.
**Readers:** owner, supervisor. **Retention:** for ever. **Edits, deletes:** never, as every note (T-C 4.2).

```
{
  id          "cn-old-<trackerId>"     deterministic; matches T-C's cn- id rule
  claimId     "cl-old-<trackerId>"
  incidentId  "old-<trackerId>"
  text        string 1..500            nextAction.text
  lookAgain   day | null               nextAction.due, else grievance.replyDue (2.1)
  from        "before"                 SERVER ONLY: "From the old tracker, brought in {date}", never a person's name
  grievance   { token, filed, replyDue } | absent      SERVER ONLY, only when the tracker had one
  by          string                   the importer's login id (server truth, as every note)
  at          number (ms)              = before.at
}
```

A note written later in the app on an old claim is an ordinary note: no `from`, no `grievance`.

### 4.3 "Picked up", and why every import stamp is the same number

**Picked up** (UX 3.3) = anything written on the claim in the app after it came in. It is computed on the device,
never stored, by `ClaimRules.pickedUp(cl, notes)` (section 7.3):

- any note on the claim that has no `from: "before"` (stamped or not yet stamped); or
- `claimNoAt > before.at`; or
- any step whose `at` is missing (written on this device, not stamped yet) or `> before.at`; or
- `closed` is not null, or `closeLog` has an entry.

The import gives `before.at`, `claimNoAt`, every step's `at` and the note's `at` **the same server time**, so the
strict comparison above is false for everything the import wrote and true for anything written after it. A claim with
no `before` (a damaged record, UI 2.4.4) counts as picked up: it then follows the ordinary rules, which is the
direction that raises rows rather than hides them.

**The quiet rule** (UX 3.5, in `ClaimRules.quietItems` only): an old claim not picked up never raises the 14-day kind;
its look-again kind is unchanged (a `lookAgain` already past at import raises nothing, because the note was written
after that day began). Picked up, it follows the ordinary 14-day rule. `reg` falls back to `before.vehicle`, then
`before.reg`, when there is no bus.

---

## 5. Idempotency: what makes each write safe to arrive twice

| Write | Key | A replay must not |
|---|---|---|
| **Import, one claim** | the id `cl-old-<trackerId>`. Inside the batch's transaction, after taking the rev lock (`_base_rev`, which on Postgres takes the advisory lock every writer of a rev takes), the server reads which of the batch's ids exist; only ids with no row at all are written | change a claim already in, in any state, edited or not (UX 6); write a second note |
| Import, two devices at once | the same rev lock: the second batch's existence read happens after the first batch committed | write a claim twice; the second run answers `already` |
| Import, a retry after a lost answer | the same ids | anything: every claim that landed is `already` |
| Import, a dropped connection mid-batch | the batch is one transaction | leave a claim without its note, or a note without its claim |
| A step, a follow-up, the claim number, a close or reopen on an old claim | unchanged from T-C 5.1 | as T-C |

The import is never queued on the device and never retried on its own (section 7.1). "Run it again" is a person's
press, and is safe by the first row.

---

## 6. The push guard

Old claims and their notes are written afterwards through `/push` by owner and supervisor, exactly as any told claim
(T-C 6.2, 6.3). These are the only deltas.

### 6.1 `claims`

1. **`before` is server-only, on every claim.** It is set to the stored value, and removed when the stored copy has
   none. A correction, never a refusal (the CM 6.2 pattern), so a device pushing back a pulled old claim is never
   quarantined and a forged `before` never lands. Lives in `insurance_rules.guard_claim_tracking`.
2. **A device cannot create an old claim.** A push of a claim whose `incidentId` starts with `old-` and that has no
   stored copy is refused: **`an old claim is brought in by the owner's import, not written on a device`** (in
   `guard_claim_tracking`, so it holds for owner and supervisor alike). A new one sent with `toldHow: "before"` is
   refused one step earlier by the existing rule, `say how the insurer was told: phone, portal or agent`; either way
   nothing lands.
3. **A delete of a `cl-old-` id with no stored copy is refused** with the same sentence (in `_guard_claim`'s delete
   path, `sync_server.py`), so no push can leave a tombstone that would make the import answer `already` for a claim
   that was never brought in. A delete of a stored old claim is already refused (told).
4. Everything else is the existing rule: on a told claim `toldOtherWayAt`, `toldHow` and `toldOtherWayBy` are kept
   as stored, and so are `busId`, `accidentAt` and `place` (CM 6.2 step 5). So an old claim's bus cannot be attached
   later; named for the owner (section 9).

### 6.2 `claimnotes`

1. `from` and `grievance` are **removed** from any note a device writes (a correction).
2. A note id starting `cn-old-` written by a device is refused: **`that follow-up id is kept for the import`**.
3. Everything else is T-C 6.2, unchanged.

---

## 7. What the client calls and reads

### 7.1 `Sync.importOldClaims(items)` (`v2/sync.js`, loaded by Next)

| | |
|---|---|
| Does | one `POST /claim/import-old` with `{ claims: items }` |
| Gives up | after **60 s** (cold starts are measured at 30 to 36 s, inventory 04 section 8.3) |
| Returns | the 200 body with `status: 200`; or the refusal body plus `status`; a non-2xx without a `code` gets one exactly as `claimCall` does (`unauthorized`, `rate_limited`, `server_error`); a request that throws or times out is `{ ok: false, code: "no_answer", status: 0 }` |
| Never | queued, retried on its own, or written to IndexedDB. A `no_answer` batch may have landed: the sheet draws its claims as "did not go" with `ocWhyNoNet`, and "Run it again" answers `already` for the ones that did |
| After | the sheet calls the existing `Sync.kick()` once when Done is drawn, so the owner's own device pulls the claims |

The sheet splits the claims into batches of 20 and calls this once per batch, in order, stopping after the batch in
flight when told to stop (UI 2.1). The split and the stop are the sheet's; the call is one batch.

### 7.2 What arrives by pull

On the next pull after the import, every owner and supervisor device receives about 111 `claims` records and about
111 `claimnotes` records (UX 6), each a few kilobytes at most. They are applied in one IndexedDB transaction per store
per page by the existing `PullApply` path. Nothing in `FIRST_STORES` changes (adding a store there is a measured
decision, CM 8).

### 7.3 The rules, both sides (`v2/claimrules.js` and `old_claims.py`)

**Ownership: both files are the backend's in this round.** The frontend calls `ClaimRules`; it does not edit
`v2/claimrules.js`. A rule a screen needs that is missing here is asked for, not written in `next/`.

`test_old_claims_terms.json` holds the cases both halves must answer the same: tracker ids, Drive ids, stage codes,
claim-number keys, and whole items through `judge`/`oldJudge` (outcome, code, field, match).

**Python, `old_claims.py` (new), stdlib plus `insurance_jobs.canon_reg` and `insurance_rules.step_problem`:**

| Name | Answers |
|---|---|
| `TOLD_BEFORE = "before"`, `CLOSED_STAGES = ("settled", "closed", "repudiated")`, `BATCH_MAX = 50` | constants |
| `tracker_id_ok(s)`, `old_claim_id(tid)`, `old_incident_id(tid)`, `old_note_id(tid)`, `is_old_claim_id(cid)` | the id rule (0.4) |
| `drive_id_ok(v)` | the Drive id rule (0.8) |
| `is_open_stage(stage)` | false for the three closed stages, compared trimmed and lower-cased |
| `claim_no_key(no)` | trimmed and upper-cased; `""` for none |
| `bus_for(vehicle, buses)` | a `busId` or None (2.1) |
| `item_problem(item, today)` | `(field, reason)` or None: section 2.2 rows 1 and 3 |
| `judge(item, ctx)` | `{outcome, code, reason, field, match}` in section 2.2's order. `ctx = {exists: set of claim ids, seen: set, claims: live non-old claims, buses, today}` |
| `build(item, actor, now_ms, buses)` | `(claim, note or None, links_off)`: the records of section 4, ready to write |

**JS, `ClaimRules` (additions; ES5, no words, nothing runs at load, as the file's header requires):**

| Name | Answers |
|---|---|
| `isOld(cl)` | true for an id starting `cl-old-` |
| `oldIdOf(trackerId)` | `'cl-old-' + trimmed id`, or null when the id fails its rule |
| `driveIdOk(id)`; `driveIdFrom(v)` | the rule; and the id out of a bare id or a Google Drive or Docs URL (`/d/<id>`, `/folders/<id>`, `?id=<id>`), else null |
| `driveLink(id, 'file' or 'folder')` | `https://drive.google.com/file/d/<id>/view` or `https://drive.google.com/drive/folders/<id>`, or null unless `driveIdOk(id)`. **The only place a Drive link is built** (UI 6) |
| `openStage(stage)`, `claimNoKey(no)` | as the Python |
| `oldRead(text)` | `{ ok: true, records }` or `{ ok: false, code: 'bad_file' \| 'not_claims' \| 'empty' \| 'too_many', n }` (UI 2.1: `ocBadFile`, `ocNotClaims`, `ocEmptyFile`, `ocTooMany` at more than 2,000 records). The 5 MB file check is the sheet's, before reading |
| `oldIn(rec, index)` | `{ ok: true, item: OldClaimIn, linksOff: [...] }` or `{ ok: false, code: 'not_record', index }`. **The one place the tracker's field names are read** (section 9e) |
| `oldJudge(item, ctx)` | the device's preview of section 2.2: `{ outcome: 'bring' \| 'already' \| 'left', code, match }`. `ctx = { claims: every claims row on the device, deleted ones included, buses, now }` |
| `oldPlan(records, ctx)` | `{ inFile, toBring, already, leftOut, linksOff }`, each a list of `{ index, item, code, stage, match, which, view: { reg, vehicle, accidentDay, claimNo, insurer } }`, in UI 2.1's order (accident day newest first, no day last, then tracker id). Built from `oldIn` and `oldJudge`; the sheet draws it and counts nothing itself |
| `pickedUp(cl, notes)` | section 4.3 |
| `lookAgainOf(cl, notes)` | the latest `lookAgain` among the claim's notes, or null (UI 2.3 group 4's order and badge) |
| `quietItems(read, now)` | **changed** as section 4.3 says; nothing else about it changes |

---

## 8. Measurements and budgets

Nothing here has been measured yet. These are the numbers stage 3 must produce, each from a local server and a
made-up fixture, never production:

| Number | Fixture | Reported by |
|---|---|---|
| Server time per batch of 20, median and worst of 5 runs | 120 old claims in the file, 300 bus records, 40 existing claims | the route slice, in its report |
| The same batch on the Postgres path, if a local Postgres is available; else said not measured | as above | the route slice |
| The pulled records' size on the wire for 111 claims and 111 notes | as above | the route slice |

The route reads two stores per batch (`claims` for the claim-number check and `buses` for the bus match), each by
`WHERE store=?` on the `(store, rev)` index, never all records. If the measured time says that is the cost, the fix
is chosen then, not now. The Claims list's draw time is the frontend's measurement (UI 8.3).

---

## 9. For the owner

- **(a) Only you can bring claims in** (`OLD_CLAIM_IMPORTERS`, `importOldClaims`). One line in each file to widen.
- **(b) Pressing "Bring in" is the production write.** It goes through the server's rules like any other claim write.
  Nobody runs it for you, and no SQL is needed.
- **(c) A claim brought in cannot be removed from the app**, only closed (withdrawn, rejected or settled), like any
  told claim. Check the file before pressing. Running it twice is safe; running it on a wrong file is not undoable.
- **(d) Nobody's device re-downloads anything** because of this change. Supervisors' devices get the claims on their
  next sync.
- **(e) Confirm the tracker file's field names before the import is used.** The reader assumes JSON with these names
  per claim, read from UX 3.1: `id`, `stage`, `intimatedOn`, `registeredOn`, `timeline` (dates), `vehicle`,
  `accidentDate`, `place`, `claimNo`, `insurer`, `office`, `policyNo`, `driver`, `mode`, `workshop`, `docsPending`,
  `lastMail`, `surveyor`, `amountClaimed`, `nextAction`, `nextDue`, `grievance` (`token`, `filed`, `replyDue`), and the
  claim file and claim folder links. A list of the real names (no values) is enough; they change one function.
- **(f) An old claim whose vehicle did not match a bus keeps the tracker's vehicle text for good.** The app has no way
  to attach a bus to a told claim later (that is today's rule for every told claim).
- **(g) A supervisor can withdraw an old claim** with a reason, as any claim (UX "For the owner").

## 10. Tests

`test_old_claims_auth.py` (the role rule and its assertion, the read boundary for all eight roles with an old claim
and its note seeded, the push-guard corrections and refusals of section 6), `test_old_claims_rules.py` (every rule of
`old_claims.py`, and the shared fixture), `test_old_claims_route.py` (the route through a real local HTTP server on
port 0: owner adds, supervisor and the other six get 403 and nothing is written, a second run is `already`, an edited
claim is never touched, one transaction per batch, every refusal code), `test_v2_oldclaims_rules.js` (`ClaimRules`
additions and the shared fixture), `test_v2_oldclaims_sync.js` (the call's shape, codes and that it writes nothing).
Each check is broken on purpose and seen to fail before the slice is accepted. Every id, name, registration, phone and
Drive id in them is made up (UX 6: the repo is public).

## 11. Seams for the frontend

| Seam | Value |
|---|---|
| route | `POST /claim/import-old`, through `Sync.importOldClaims(items)` only |
| capability | `importOldClaims: ['owner']` in `v2/caps.js` (the frontend's file); equal to `v2_perms.OLD_CLAIM_IMPORTERS`. The frontend's caps slice adds the check that the two agree |
| ids | claim `cl-old-<trackerId>`, incident `old-<trackerId>`, note `cn-old-<trackerId>` |
| is it old | `ClaimRules.isOld(cl)` |
| told line | `toldHow === 'before'`; the day is `before.toldOn`; `toldOtherWayBy` is null |
| accident | a day: `before.accidentDay`; `accidentAt` exists only for sorting and the existing code |
| the tracker's facts | `cl.before` (section 4.1); never edited, never written by a device |
| the tracker's note | `from === 'before'`; `grievance` on it when there was one |
| Drive links | `ClaimRules.driveLink(before.fileId, 'file')`, `(before.folderId, 'folder')`; null draws the "has none" row |
| picked up | `ClaimRules.pickedUp(cl, notes)` |
| look-again day | `ClaimRules.lookAgainOf(cl, notes)` |
| preview | `ClaimRules.oldRead`, then `ClaimRules.oldPlan` |
| batch | 20 per call (UI); the server takes up to 50 |
| Done counts | the server's `added`, `already`, `refused`; "did not go" = `refused` items plus every item of a batch that did not answer 200 |
| refused words | `reason` as it came (UI 2.1 Done); the batch's `code` for a whole-call refusal |

## 12. Changes after publication

None yet.
