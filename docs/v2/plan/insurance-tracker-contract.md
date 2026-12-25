# Insurance tracker — the backend contract

**Stage 3 (build), server and sync side. Slug: `insurance-tracker`.**
Published 2026-12-14, **before any server code was written.**
Inputs: `insurance-tracker-ux.md` (7effd24) and `insurance-tracker-ui.md` (754e805), each with its owner-answered
section taken as binding over its earlier text; the five decisions the integrating session made for stage 3 (§0, items
2 to 6); `insurance-claim-mail-contract.md`, which this extends and does not restate; and the code it lands on
(`sync_server.py`, `v2_perms.py`, `claim_mail.py`, `v2/db.js`, `v2/sync.js`).

**This file is a promise.** The frontend builds Policies, the walk, the policy, renew, add and correct sheets, the
Attention kinds, the claim sheet's "What has happened since" and Claims against it. Anything changed after
publication goes in §12 and is told to the frontend lead in the same breath.

---

## 0. The ten things to read first

1. **No new HTTP route.** Every write in this feature rides `POST /push`, every read rides `GET /pull`. The two claim
   routes gain one refusal code, `not_claimed` (§2). `/upload` is used as it is.
2. **Two stores are added: `policies` and `claimnotes`.** v2's `DB_VERSION` goes **30 -> 31**; `policies: 'id'` and
   `claimnotes: 'id'` in `v2/db.js` `STORES`, both names in `v2/sync.js` `STORES`. v1 is not taught either:
   `sync.js:1040` discards a pulled record whose store it does not know, so the old app cannot read, write or clobber
   one. `claims` changes shape, additively (§4.3). `buses` and `meta/garage` do not change shape.
3. **One policy record per bus per policy term**, keyed **`po-<busId>-<expiry YYYY-MM-DD>`** (decision 2). A renewal
   is a new record and the old one stays as history. A fleet policy is one record per bus, sharing a number.
   Expiry, not start, is in the key because expiry is required and start is not (UX answer 4).
4. **The two per-bus marks live in `policies` too** (decision 4): "Not on the road" is `off-<busId>`, "In hand" is
   `hand-<busId>`, each with `kind` saying which. Never on the bus record.
5. **The policy document goes where its type allows** (decision 1). **A picture** goes on the bus's Insurance paper
   `photo`, exactly as today: every login can open it, a driver included. **A PDF** goes only on the policy record's
   `pdf` field, which only owner and supervisor receive; the paper's `photo` is left as it was. The server refuses a
   PDF on an Insurance paper's photo, so v1 never draws a PDF as an `<img>` (§6.4).
6. **Follow-up notes are their own records** in `claimnotes`, one id each, append-only (decision 3). Two devices adding
   notes offline both keep theirs; nothing merges a list.
7. **New capability `insurance` = owner + supervisor, deny by default** (decision 5). `policies` is read and written by
   exactly that set; `claimnotes` by exactly the claim's set. Asserted equal at import, reported by `/health`
   `permsOk`. Crew manager, office, store, mechanic, driver and conductor never receive a record of either store, and
   `/pull`'s SQL skips both for them (§3).
8. **Who and when are the server's word.** Every `by`/`at`, `enteredBy`/`enteredAt`, `changedBy`/`changedAt`, a claim
   step's `by`/`at`, and the claim's `closeLog` are stamped from the session token and the server clock. A client value
   is corrected away, never trusted (§6).
9. **One save is one `DB.putMany`** on the device: the bus's paper, the policy record and (on a renewal) the in-hand
   mark, in one IndexedDB transaction. On the server each record is judged on its own; §5.2 says what a partial
   landing looks like and why it fails closed.
10. **The usable document size is about 3 MB, not 4.** `/upload` measures the request body, which is the file in
    base64 inside JSON (4 bytes per 3). Vercel's 4 MiB cap therefore takes a file of at most about 3 MB. The UI's
    `DOC_MAX_MB` is **3** (§12.1 of this file records the change to UI 3.2).

---

## 1. Transport, auth, roles

Unchanged from `v2-contract.md` §1 and the claim mail contract §1.

| Role | What this feature gives it | What it may not do |
|---|---|---|
| `owner` | read and write `policies`; read and write `claimnotes`; the claim tracking fields on `claims` | — |
| `supervisor` | the same | — |
| `crewmanager`, `office`, `store`, `mechanic`, `driver`, `conductor` | nothing new. They keep receiving `buses` with its Insurance paper (number, expiry, picture link) as today | receive any `policies` or `claimnotes` record; write either (refused on push, "role may not write this store") |

Server rules (`v2_perms.py`) and their client mirrors (`v2/caps.js`, the frontend's file):

| Server (`v2_perms`) | Value | Client (`v2/caps.js`) | Gates |
|---|---|---|---|
| **`INSURANCE_ROLES`** (new) | `MANAGERS` = `{owner, supervisor}` | **`insurance: ['owner', 'supervisor']`** (new, beside `fleet`) | Policies, the walk, the policy sheets, Attention's `insurance` kind, `/push` to `policies` |
| `CLAIM_DRAFTERS` (unchanged) | `{owner, supervisor}` | `logIncident` (unchanged) | the claim sheet incl. "What has happened since", Claims, Attention's `quietClaim`, `/push` to `claims` and `claimnotes` |
| `CLAIM_SENDERS` (unchanged) | `{owner, supervisor}` | `sendClaim` (unchanged) | unchanged |

`v2_perms.may_insure(role)` is THE one place the server asks "may this login keep policies". Narrowing to the owner
is one line in each file (`INSURANCE_ROLES = frozenset({"owner"})`, `insurance: ['owner']`); the import-time
assertion moves the read set and the write set with it or refuses to start.

"Not claiming this one" (UI 6.6) is gated on `logIncident` like the rest of the sheet. UX "Owner must decide" 7 may
narrow it to the owner later; that would be a new server set and a new capability, and a §12 entry.

---

## 2. Endpoints

| # | Method | Path | Auth | Roles | Change |
|---|---|---|---|---|---|
| 1 | GET | `/pull` | Session | per store | `policies` and `claimnotes` reach owner and supervisor only |
| 2 | POST | `/push` | Session | per store | guards for `policies` (§6.1), `claimnotes` (§6.2), the claim's tracking fields (§6.3), and the Insurance paper's photo (§6.4) |
| 3 | POST | `/claim/preview` | Session | `CLAIM_DRAFTERS` | a closed-as-not-claimed claim carries stopper `not_claimed` first |
| 4 | POST | `/claim/send` | Session | `CLAIM_SENDERS` | a closed-as-not-claimed claim is refused 409 `not_claimed`; nothing is sent |
| 5 | GET | `/health` | none | anyone | `permsOk` also goes false if the insurance or claim-note equality breaks |
| 6 | POST | `/upload` | Session | any login, as today | unchanged; takes `%PDF-` already. File ceiling about 3 MB on Vercel (§0.10) |

### 2.1 `not_claimed` (routes 3 and 4)

| Code | HTTP | Route | Meaning | Extra | UI |
|---|---|---|---|---|---|
| `not_claimed` | 409 | send; stopper in preview | the claim is closed as "not claiming this one"; reopen it first | `by`, `at` | the sheet draws the not-claimed state (UI 6.6) and offers no Send, so this is reached only by a stale sheet; draw with `pcFailOther` |

Order inside `claimSend`: after "already sent?" (step 2) and the incident checks (step 3), before `told_other_way`
(step 4). In the preview it is the first stopper.

### 2.2 Push refusals this feature adds

A push refusal is `{store, id, reason}` in the response's `refused`, as every store. The reasons are these sentences,
word for word (tests match them):

| Store | Reason |
|---|---|
| `policies` | `a policy record must be po-<bus>-<expiry>, off-<bus> or hand-<bus>` |
| `policies` | `a policy must have its number` |
| `policies` | `a policy number is at most 60 characters` |
| `policies` | `a policy must have the date it runs out, as YYYY-MM-DD` |
| `policies` | `a policy's start must be a date, as YYYY-MM-DD` |
| `policies` | `a policy cannot start after it runs out` |
| `policies` | `premium and IDV are whole rupees` |
| `policies` | `cover is comp, tp or not known` |
| `policies` | `a policy holds at most one document, and only as this server's upload` (a picture or a PDF, owner answers §3) |
| `policies` | `a policy is history: it is not deleted, only corrected` |
| `policies` | `a mark is on or off` |
| `policies` | `say why the bus is not on the road` |
| `policies` | `the reason is at most 120 characters` |
| `policies` | `a mark is cleared, not deleted` |
| `claimnotes` | `a follow-up must be cn-<id> on a claim` |
| `claimnotes` | `a follow-up goes on a claim the insurer has been told about` |
| `claimnotes` | `a follow-up must say what happened, in at most 500 characters` |
| `claimnotes` | `look again on must be a date, as YYYY-MM-DD` |
| `claimnotes` | `a follow-up cannot be changed once written` |
| `claimnotes` | `a follow-up cannot be deleted` |
| `claims` | `a claim's steps are written once the insurer has been told` |
| `claims` | `<step>: <what is wrong>` (one per step field, §4.3; e.g. `estimate: the amount is whole rupees`) |
| `claims` | `write what was paid before settling` |
| `claims` | `say why` (rejected, withdrawn, not claimed) |
| `claims` | `a claim already told cannot be marked not claimed; withdraw it` |
| `claims` | `reopen the claim before closing it another way` |
| `claims` | `reopen the claim first` (told another way on a not-claimed claim) |
| `buses` | `a paper's photo is a picture; a PDF goes on the policy` |

---

## 3. The read boundary

| Store | Readers | Writers | Mechanism |
|---|---|---|---|
| `policies` | owner, supervisor | owner, supervisor | `STORE_READ_ROLES["policies"] = INSURANCE_ROLES`; `WRITE_ROLES["policies"] = _INSURANCE_WRITERS`; `v2_perms.assert_insurance_roles(WRITE_ROLES)` raises at import unless `STORE_READ_ROLES["policies"]`, `read_roles("policies")`, `WRITE_ROLES["policies"]` and `INSURANCE_ROLES` are one set, and `policies` is in none of `V1_COMPAT_READ`, `OWN_ROWS_ONLY`, `OWN_ROWS_MEMBER`, `FIELD_REDACT` |
| `claimnotes` | owner, supervisor | owner, supervisor | `STORE_READ_ROLES["claimnotes"] = CLAIM_DRAFTERS`; `WRITE_ROLES["claimnotes"]` is the **same set object** as `WRITE_ROLES["claims"]` (`_INCIDENT_WRITERS`); `assert_claim_roles` gains `STORE_READ_ROLES[claimnotes]`, `read_roles(claimnotes)` and `WRITE_ROLES[claimnotes]` in its one-set check |
| `claims` | unchanged (owner, supervisor) | unchanged | — |
| `buses` | unchanged (every role; `crewPhone` stripped below PII) | unchanged | the Insurance paper keeps reaching every role, picture link included (UX §4) |
| `meta/garage` | unchanged (every role) | unchanged | `insurers`/`policyInsurer` unchanged (claim contract §3, §9b) |

- **Derived, never restated.** `redact_for` and `never_for` read the table; nothing in `sync_server.py` names either
  new store in a read rule. For the six other roles both stores are in `never_for(actor)`, so `/pull`'s SQL skips them
  and a new device is never handed pages that redaction empties.
- **`/pull?store=policies` by a driver** returns nothing (the `?store=` path subtracts `never_for` as well).
- **`/health` `permsOk`** calls `assert_insurance_roles` and the widened `assert_claim_roles`.
- **The read-scope digest moves for owner and supervisor only** (`read_scope_digest` lists the stores a role reads).
  Their devices rewind their cursors once after the deploy and re-drain, exactly as they did when `claims` landed.
  The other six roles' digests do not change, so roughly a hundred devices do nothing. Named for the owner (§9b).
- **What the boundary does not cover, named:** an uploaded file's URL is public and unguessable (LIVE-ISSUES 7).
  A policy PDF's link reaches only owner and supervisor devices, but anybody those two forward the link to can open
  it. A picture on the paper reaches every login by design.

---

## 4. The stores

### 4.1 `policies` — new

**Writers and readers:** owner, supervisor (`insurance`). **Retention:** client never pruned (not in `v2/cache.js`);
server stored for ever. **Deletion:** a policy term is never deleted except as the tombstone of a correction (§4.1.3);
a mark is never deleted, it is cleared.

Three kinds of record share the store, told apart by `kind` and by the id's prefix, which must agree.

#### 4.1.1 `kind: "policy"` — one policy term on one bus

```
{
  id            "po-<busId>-<expiry>"   DETERMINISTIC from the bus and the run-out day. Two people saving the same
                                         policy for the same bus write ONE record. A renewal has a new expiry, so a
                                         new id: history is kept by construction (decision 2)
  kind          "policy"
  busId         string, required          must agree with the id
  number        string, required, 1..60   trimmed; the policy number as written on the policy
  numberKey     string                    SERVER TRUTH: claim_mail.norm_policy(number) -- trimmed, upper-cased, inner
                                          spaces removed (" ab 12 / 34 " -> "AB12/34"); the client never writes it
  start         "YYYY-MM-DD" | null       the local day it starts; null = not known. <= expiry
  expiry        "YYYY-MM-DD", required    the local day it runs out; must agree with the id
  premium       whole rupees 0..100000000 | null
  idv           whole rupees 0..100000000 | null
  cover         "comp" | "tp" | null      comprehensive / third party only / not known
  pdf           [string], at most 1       the policy PDF, a link to this server's upload (a 32-hex name ending .pdf).
                                          A LIST of one, not a string, so the photo queue's joined-field machinery
                                          (v2/sync.js JOINED) keeps a waiting PDF's bytes off the wire and puts them
                                          back after a pull. Empty or absent = no PDF. A picture never goes here
                                          (since the owner answers §3 it does). A stored one stays until another is
                                          there: a push that leaves it empty keeps it (§12.3)
  how           "walk" | "add" | "renew" | "correct" | null      informational: which form wrote it
  renews        "po-..." | null           on a renewal, the record it follows
  correctedFrom "po-..." | null           on a correction that moved the expiry, the record it replaces (§4.1.3)
  enteredBy     string                    SERVER TRUTH: login id of the first write (taken from correctedFrom's
                                          record when that exists on the server)
  enteredAt     number (ms)               SERVER TRUTH, with enteredBy
  changedBy     string                    SERVER TRUTH: login id of the last write that changed number, start,
  changedAt     number (ms)                 expiry, premium, idv, cover or pdf. Absent until a change after the first
  -- standard: updatedAt, _by, _byRole, _org, _createdBy, _createdRole, _deleted
}
```

**Not on it, by rule:** the insurer. The insurer is the garage row's `policyInsurer[numberKey]` (claim contract
§4.3), written only online, after re-reading the row; a policy saved offline is "Details missing" until an insurer is
chosen (UI 12.4). A second copy here would be a second truth (UI §11 "Must not").

#### 4.1.2 The document of a policy, one rule

`policyDoc(record, paper)` = `record.pdf[0]` when the record has one, else `paper.photo` when the matching paper has
one, else none. Its kind is `pdf` when it came from `record.pdf`, else `image`.

- **Picture chosen** (a photo taken, or an image file): uploaded through `/upload` as today and written to the
  **paper's `photo`**. The record's `pdf` is left as it was.
- **PDF chosen**: uploaded through `/upload` and written to **the record's `pdf`** as `[url]`. The paper's `photo` is
  **left as it was** (on a new paper, a renewal's, that means no photo: a driver then has the number and the date, not
  the document; that is decision 1's cost and is named for the owner, §9c).
- "Details missing: document" (UI 4.1) is `policyDoc` returning none.

#### 4.1.3 Correcting a policy

"Correct a mistake" (UI 4.4) rewrites the same term.

- **Expiry unchanged:** one write to the same id (and the paper), as any change.
- **Expiry changed:** the id changes. One `DB.putMany` writes the new record (`correctedFrom: <old id>`), a
  **tombstone** of the old one `{id, kind: "policy", busId, _deleted: true, correctedTo: <new id>}`, and the paper.
  The server accepts a policy delete only with a `correctedTo` that is another `po-<sameBus>-...` id AND names a live term
  that exists on that bus (stored, or in the same push, either order); any other delete is refused (`a policy is history: ...`).
- A number changed on a correction is round 9's "changed number" on the paper (one paper, not two). The record keeps
  its id when the expiry did not change.
- **What somebody else typed on the old term goes along** (2026-12-23): where the new record has no premium, IDV, cover or
  document, the server gives it the stored old one's, for the phone that corrected the day may not have had it. An edit of
  the old term that comes after the correction is refused (v2 contract §4.7, "A policy whose last day was corrected").

A renewal under the **same number** (UI 12.3) is a new record (new expiry, new id), so the earlier term's record is
kept. The paper is keyed by type and number (round 9), so there it is one paper whose expiry moves forward; that is
the paper's rule today and is not changed.

#### 4.1.4 `kind: "off"` — not on the road

```
{ id "off-<busId>", kind "off", busId,
  on        boolean, required             true = marked not on the road; false = back on the road
  reason    "sold" | "scrapped" | "duplicate" | "notours" | "other"     required when on
  otherWhy  string, 1..120                required when reason is "other"
  by, at    SERVER TRUTH: who set the current value of `on` (or changed reason/otherWhy), and when }
```

One per bus, deterministic id: two people marking one bus write one record. "Back on the road" writes `on: false`
(the reason stays as written, for "it was marked sold by X"), never a delete.

#### 4.1.5 `kind: "hand"` — renewal in hand

```
{ id "hand-<busId>", kind "hand", busId,
  on    boolean, required
  note  string, 0..120
  by, at   SERVER TRUTH, as above }
```

Cleared by "Clear" (`on: false`) and by every renewal or add: the save's `putMany` carries `{..., on: false}` for
`hand-<busId>` when the mark is on.

#### 4.1.6 Reading it back: the state of one bus (for `Policy.stateOf`)

The server computes no state. This is the one rule the client implements (UI §0 "One rule, one place"), stated here
because it is a rule about these records:

1. `off-<busId>` with `on: true` -> **`offroad`**, whatever else.
2. The paper in force: the bus's `docs` of type Insurance (case-blind), `removedAt` skipped, the one whose expiry runs
   out last (round 9; `claim_mail.paper_in_force` is the server's copy). None -> **`none`**.
3. Its record: `policies` rows with `kind: "policy"`, this `busId`, not `_deleted`, and `numberKey ==
   norm_policy(paper.number)`. If one has `expiry` equal to the paper's expiry as a local day, that one. Otherwise the
   one with the latest `expiry`, and **`oldAppDates: true`** ("Dates changed in the old app": the paper wins on number
   and dates, UX 0(c)). None -> the paper alone ("Only a paper, no record", UI 4.1).
4. Days from today to the paper's expiry, whole local days: `< 0` -> `expired`; `0..45` -> `soon`; else `insured`.
5. `inHand` = `hand-<busId>.on`; `detailsMissing` = no insurer link for `numberKey`, or `policyDoc` none, or no premium
   (UI 12.5).

A record whose paper did not land (§5.2) matches no paper and therefore changes no state: the bus keeps reading as not
insured. That is the direction to fail in.

### 4.2 `claimnotes` — new

**Writers and readers:** owner, supervisor (`logIncident`'s set). **Retention:** client never pruned; server for
ever. **Deletion:** never. **Edits:** never (UX §5).

```
{
  id          "cn-<device id>"     minted on the device when the note box is first typed into after it was last
                                   cleared, and reused for every retry of that press: a double press, or a retry
                                   after a lost response, is ONE note. [A-Za-z0-9_-], 6..64 after the prefix
  claimId     "cl-<incidentId>"    the claim it is on; the claim must exist on the server, live, and be sent or told
  incidentId  string               must agree with claimId
  text        string, 1..500       trimmed; line breaks kept
  lookAgain   "YYYY-MM-DD" | null  "look again on"; the UI offers today or later, the server takes any valid day
  by          string               SERVER TRUTH: login id
  at          number (ms)          SERVER TRUTH: the server's clock when it first landed
}
```

A note on a **closed** claim is accepted. The sheet offers no box on a closed claim (UI 13), but a note typed offline
before the close arrived must not be lost to a quarantine; it shows in the list like any note.

### 4.3 `claims` — the delta

All fields are additive; v1 does not know the store. Every step is an object or absent/`null` (not written). Every
step's `by` and `at` are **SERVER TRUTH**, stamped when the step's own fields change and carried otherwise.

| Field | Shape | Rule |
|---|---|---|
| `survey` | `{ name: string 0..80, phone: string 0..15 of [0-9 +-], date: "YYYY-MM-DD" \| null, by, at }` | the name or the date is required. A date after today is "planned" (UI 6.2); the server does not care |
| `estimate` | `{ amount: rupees, date: "YYYY-MM-DD", by, at }` | amount and date required |
| `approved` | `{ amount: rupees, date: "YYYY-MM-DD", note: string 0..200, by, at }` | amount and date required |
| `paid` | `{ how: "us", amount: rupees, date, ref: string 0..60, by, at }` or `{ how: "cashless", garage: string 1..80, amount: rupees \| null, date, by, at }` | for `us` the amount is required; for `cashless` the garage is. Date required either way |
| `closed` | `null` or `{ how: "settled" \| "rejected" \| "withdrawn" \| "notclaimed", date: "YYYY-MM-DD" \| null, why: string 0..300, by, at }` | §6.3 |
| `closeLog` | `[ { what: "close" \| "reopen", how, date, why, by, at } ]` | **SERVER ONLY.** Appended by the server on every close and reopen; a client value is replaced by the stored one before the append |

`rupees` = a whole number 0..100,000,000 (not a boolean, not a string). Steps may be written in any order; the stage is
worked out from which are present (UI 6.1), never stored.

**Open** = (`sentAt` or `toldOtherWayAt`) and `closed` is null (UI 6.5). **Not claimed** = `closed.how ==
"notclaimed"`, possible only on a claim neither sent nor told.

**Last written** (Attention's quiet rule, Claims' "days since"), computed on the device, never stored: the latest of
`sentAt`, `toldOtherWayAt`, `claimNoAt`, every step's `at`, every `closeLog[].at`, and every `claimnotes` `at` with
this `claimId`. Every one of those is a server stamp, so two devices compute the same answer once both have pulled.
A note written on this device and not yet pushed has no `at`; the device counts its local `updatedAt` until the
server's arrives.

---

## 5. Idempotency and the one save

### 5.1 What makes each write safe to arrive twice

| Write | Key | A replay must not |
|---|---|---|
| A policy (walk, add, renew) | the deterministic id `po-<busId>-<expiry>`; values, not increments | make a second record for one term; move `enteredBy`/`enteredAt` (stamped on the first write only) |
| A correction | the new id, plus the old id's tombstone (a delete of a deleted record is a no-op) | delete anything else |
| The paper | round 9's paper key (type, number) and `_union_papers` | make a second paper for one number |
| Not on the road / back | the id `off-<busId>`; `on` is a value | restamp `by`/`at` (stamped only when `on`, `reason` or `otherWhy` changes) |
| In hand / clear | the id `hand-<busId>`; `on` is a value | restamp (stamped only when `on` or `note` changes) |
| The insurer link | `policyInsurer` key, merged by key (claim contract §4.3) | drop another person's link |
| A follow-up | the id `cn-<...>`, minted before the press | add a second note; the byte-identical replay is accepted by push's replay rule with `by` and `at` set aside (`_REPLAY_STAMPED["claimnotes"] = ("by", "at")`) and never reaches the "cannot be changed" refusal |
| A claim step | values on the deterministic claim id | restamp `by`/`at` (stamped only when the step's own fields differ from the stored ones) |
| Close / reopen | the transition, judged against the stored `closed` | append a second `closeLog` entry: an incoming `closed` whose `how`, `date` and `why` equal the stored one is no transition |

### 5.2 One save, three records

The walk's Save and next, Add, Renew and Correct write on the device in **one `DB.putMany`** (v2/db.js; one IndexedDB
transaction, one outbox entry per record, one dirty mark per store):

1. `buses/<busId>` with the Insurance paper changed as round 9's write does (the bus re-read in the same transaction
   is the frontend's `DB.patch`-or-`putMany` choice; the paper rule is `paperDocsSaved`). **A paper whose number, last day
   and picture nobody typed is left exactly as it was** (2026-12-23): written anew, with midnight for the hour it had, it
   went as changed, and a premium typed with no signal put the last day of before back over a renewal under the same
   number;
2. `policies/po-<busId>-<expiry>` (and the old id's tombstone, on a correction that moved the expiry);
3. `policies/hand-<busId>` with `on: false`, when the mark was on (renew, add).

Then, **only online**, `meta/garage` re-read and written with `policyInsurer[numberKey]` set (the claim sheet's rule).
Offline the insurer select is disabled (UI 3.2) and this write is not made.

On the server each record is judged on its own; there is no cross-record transaction from one device's outbox.

| Landed | Not landed | What every device then shows |
|---|---|---|
| paper and record | — | insured (or soon/expired), with its details |
| paper | record (refused or quarantined) | "Only a paper, no record": the bus counts as insured, "Details missing". True and recoverable: the quarantine says why |
| record | paper (refused or quarantined) | **not insured**: the record matches no paper and changes no state (§4.1.6). Fails closed: the register never says insured without the paper every other screen and v1 read |
| record and paper | garage link | "Details missing: insurer" until chosen online |

### 5.3 The walk and two people

The walk re-reads each bus from the device before drawing it (UI 3). It does not pull per bus. After each Save and
next it calls the existing `Sync.kick()` (push, then pull), which is what lets two people walking on two PCs see each
other's saves within one sync turn. If both save the same bus for the same term, they write one id, and each keeps what
only they typed: `policies` is a paired store (v2 contract §4.7, since 2026-12-23), so a push names the fields its writer
changed and the server keeps its own value of every other. A field both typed has the later one to arrive. A phone of
before that sends no pair, and is judged whole: `number`, `start`, `premium`, `idv` and `cover` are in `_MERGE_REFUSE`, so
its write that lost the race on one of those is refused as `stale` and re-applied or shown, never silently merged.

---

## 6. The push guard

### 6.1 `policies`

Step 1, `may_write`: `WRITE_ROLES["policies"]`. Then, in `insurance_rules.guard_policy(rid, data, actor, old, read)`,
in order on the payload as sent:

1. The id's prefix decides the kind: `po-` -> `policy`, `off-` -> `off`, `hand-` -> `hand`; `data.kind` must equal it;
   `busId` a non-empty string; for `off`/`hand` the id must be `<kind>-<busId>`; for `policy` it must be
   `po-<busId>-<expiry>`. Else the first reason in §2.2.
2. **Delete.** `policy`: allowed only with `correctedTo` a different `po-<busId>-...` id; `off`/`hand`: refused.
3. **`policy`:** `number` trimmed and 1..60; `expiry` a real calendar day `YYYY-MM-DD`; `start` null or a real day and
   `<= expiry`; `premium`/`idv` null or rupees; `cover` in `comp`, `tp`, null; `pdf` absent, `[]`, or one string whose
   last path segment is `^[0-9a-f]{32}\.pdf$` (this server's upload name; never `data:`); `renews`/`correctedFrom`
   null or a `po-` id. Then the server writes `numberKey`; stamps `enteredBy`/`enteredAt` on a record with no stored
   copy (from `correctedFrom`'s stored record when there is one, through `read`), else carries them; stamps
   `changedBy`/`changedAt` when any of number, start, expiry, premium, idv, cover, pdf differs from the stored copy,
   else carries them.
4. **`off`:** `on` a boolean; when on, `reason` one of the five; `other` needs `otherWhy` 1..120. `by`/`at` stamped
   when `on`, `reason` or `otherWhy` changed, else carried.
5. **`hand`:** `on` a boolean; `note` absent or 0..120. `by`/`at` as for `off`.

Merge: `policies` is in `_MERGE_STORES` (a field the body omits is carried from the stored copy), with
`_MERGE_REFUSE["policies"] = ("number", "start", "premium", "idv", "cover")`. Server stamps
(`numberKey`, `enteredBy`, `enteredAt`, `changedBy`, `changedAt`, `by`, `at`) are in `_REPLAY_STAMPED["policies"]`.

### 6.2 `claimnotes`

Step 1: `WRITE_ROLES["claimnotes"]`. Then `insurance_rules.guard_claimnote(rid, data, actor, old, read)`:

1. A stored copy exists: a delete -> `a follow-up cannot be deleted`; anything else -> `a follow-up cannot be changed
   once written`. (The byte-identical replay never reaches here, §5.1.)
2. A delete with no stored copy: `a follow-up cannot be deleted`.
3. `rid` is `cn-` + 6..64 of `[A-Za-z0-9_-]`; `claimId == "cl-" + incidentId`.
4. `read("claims", claimId)` is a live record with `sentAt` or `toldOtherWayAt`.
5. `text` trimmed 1..500; `lookAgain` null or a real day.
6. `by` = the token's login id; `at` = the server's now. Whatever the body said.

Not in `_MERGE_STORES` (append-only, nothing to merge), as `crewnotes`.

### 6.3 `claims` (the delta, after `_guard_claim`'s existing steps)

`_guard_claim` calls `insurance_rules.guard_claim_tracking(data, actor, old, told)` last, where `told` is true when
the claim is sent, was told, or is told in this same write. In order:

1. `closeLog` is set to the stored value (or removed).
2. **Not told** (`told` false): any step present and different from the stored one -> `a claim's steps are written once
   the insurer has been told`. `closed`, if it changes, may only become `notclaimed` (needs `why` 1..300) or be
   reopened to null.
3. **Told** (`told` true): each step present and changed is checked against §4.3, refused by name, then stamped
   `by`/`at`; unchanged steps carry the stored `by`/`at`. `closed` may become `settled` (needs `paid` in this write
   or stored: `write what was paid before settling`), `rejected` (`date` a real day and `why` 1..300), or `withdrawn`
   (`why` 1..300); `notclaimed` -> `a claim already told cannot be marked not claimed; withdraw it`.
4. **Transitions**, `closed` compared by `how`, `date`, `why` only: null -> X stamps `closed.by`/`at` and appends
   `{what: "close", how, date, why, by, at}`; X -> null appends `{what: "reopen", how: <X.how>, by, at}`; X -> Y with
   a different `how` -> `reopen the claim before closing it another way`; unchanged -> stored `by`/`at` carried.
5. **Told now on a not-claimed claim** (stored `closed.how == "notclaimed"`, payload sets `toldOtherWayAt`) ->
   `reopen the claim first`.

Steps on a **closed** claim are **not** frozen by the server: the UI offers no Write on a closed claim, and a step
typed offline before the close arrived lands rather than being quarantined. A closed claim's facts can only grow.

`_REPLAY_STAMPED["claims"]` gains `closeLog`. `claims` stays in `_MERGE_STORES`, so a step the body omits is carried.

### 6.4 `buses` — the Insurance paper's photo

`insurance_rules.paper_pdf_problem(new_docs, old_docs)`, called from `_guard_rules` for `buses`: for each paper of
type Insurance (case-blind) whose `photo` **differs** from the stored paper with the same (type, number), a photo
that is a `data:application/pdf` URL or whose last path segment ends in `.pdf` -> `a paper's photo is a picture; a PDF
goes on the policy`. Judged only on change, so a stored paper is never the reason a write is refused. v1 cannot hit it:
its bus-paper picker takes images only (`app.js` `uploadDocFile(false)`, line 11532).

---

## 7. The claim mail

Unchanged. Decision 1 keeps a PDF off the Insurance paper, so `claim_mail`'s "paper" attachment is still a picture,
and §6.4 holds that on the server. The policy PDF is **not** attached to a claim mail in this round (nothing asked for
it; it is one tick and one fetch rule later, named for the owner, §9d). The claim mail's `paper_in_force` and the
client's `Policy.stateOf` read the same paper by the same rule (§4.1.6 step 2). **Superseded for an accident by §12.2.**

---

## 8. What the v2 client does

| Piece | Owner (file) | What |
|---|---|---|
| `v2/db.js` | backend slice B3 | `policies: 'id'`, `claimnotes: 'id'`, `DB_VERSION` **31** |
| `v2/sync.js` | backend slice B3 | both names in `STORES`; `'policies'` in `PHOTO_STORES`; `JOINED.policies = ['pdf']`; no new call |
| `v2/caps.js` | **frontend** | `insurance: ['owner', 'supervisor']` beside `fleet`; the two screens; `RAIL_OFF.supervisor` (UI §1) |
| `v2/cache.js`, `v2/pullapply.js` | nobody | not changed: both stores never pruned; `FIRST_STORES` not changed (adding to it is a measured decision). **Superseded:** `PullApply` lays an office save and a waiting document on the copy that comes (§12.3) |

- **Every write is an ordinary record write** (`DB.putMany`, `DB.put`, `DB.patch`) pushed by sync; all of them work
  offline except the garage link (§5.2).
- **The PDF** is attached by `Sync.queuePhoto('policies', id, 'pdf', dataUrl)` when the upload cannot go now, exactly
  as a job card's photo: the record holds the bytes in `pdf` until the hosted URL replaces them, `outgoing()` keeps
  them off the wire (JOINED), and `requeueUnsent` puts them back on the list after a reload (PHOTO_STORES). Online it
  is `Sync.uploadPhoto(dataUrl)` then the URL written in the save. A PDF is never made smaller (`smaller()` only takes
  `data:image/`), so a refusal for size is final and the tile says "Not sent" (UI 3.2).
- **A picture** is the paper sheet's path today, unchanged.
- **The walk** calls `Sync.kick()` after each save (§5.3).
- **"Our repair cost so far"** has no server part: the device holds `jobcards` for owner and supervisor (WORKSHOP), and
  the frontend reuses Buses card 5's per-card cost function.

---

## 9. For the owner

- (a) **Who keeps policies:** owner and supervisor (`INSURANCE_ROLES`, `insurance`). The office clerk is not given it
  (UX "Owner must decide" 3); one line each to widen, and the office role then writes for the first time.
- (b) **Your and the supervisors' devices re-drain once** after this deploys (read-scope digest, §3). Nobody else's.
- (c) **A PDF policy is managers-only; a photographed one reaches every login** (decision 1 answers UX question 4 this
  way). A renewal entered with a PDF leaves the bus's paper with no picture, so a driver at a police check has the
  number and the date but not the document. If drivers must carry it, attach a photo of the first page as well.
- (d) **The claim mail does not attach the policy PDF.** One tick later if wanted.
- (e) **Uploaded links are public and unguessable** (LIVE-ISSUES 7), a PDF's as much as a photo's.
- (f) **The usable document size is about 3 MB** on the deploy (§0.10). A larger PDF: photograph the first page.

## 10. Tests

`test_insurance_rules.py` (every rule in §6 called directly, each reason matched word for word, every server stamp
corrected), `test_insurance_roles.py` (the read boundary through `pull()` and `redact_for` for all eight roles, the
SQL skip, the write refusal, the import-time equalities, and the guard wired through `push()`), the two store lists in
`test_readscope.py` and `test_pullscope.py`, and `test_v2_insurance_db.js` (DB version, stores, the PDF kept off the
wire and requeued). Each new check is broken on purpose and seen to fail before the slice is accepted. No production
data, no real policy number, no credential in any of them.

## 11. Seams for the frontend

| Seam | Value |
|---|---|
| policy id | `'po-' + busId + '-' + expiryDay` (`expiryDay` the local day, `YYYY-MM-DD`) |
| mark ids | `'off-' + busId`, `'hand-' + busId`; `kind` `'off'` / `'hand'`; `on` boolean |
| policy key | `norm_policy`: trimmed, upper-cased, inner spaces removed; the server writes it as `numberKey` |
| the document | `pdf[0]` when present (a PDF), else the paper's `photo` (a picture) |
| state of a bus | §4.1.6, implemented once as `Policy.stateOf` |
| cover values | `'comp'`, `'tp'`, `null` (not known) |
| off reasons | `'sold'`, `'scrapped'`, `'duplicate'`, `'notours'`, `'other'` (+ `otherWhy`) |
| amounts | whole rupees as numbers, never strings |
| follow-up id | `'cn-' + <device id>` minted when the box is first typed into; reused on retry |
| claim open | (`sentAt` or `toldOtherWayAt`) and not `closed` |
| last written | §4.3, computed on the device from server stamps |
| close history | `closeLog`, server-written; never written by the client |
| who and when | every `by`/`at` and `entered*`/`changed*` from the pulled record; the device's own value until it is |
| size ceiling | `DOC_MAX_MB = 3` |
| not claimed on send | 409 `not_claimed` |

## 12. Changes after publication

1. **(At publication, to the UI spec.) `DOC_MAX_MB` is 3, not 4** (UI 3.2 and 12.9). The server's 4 MiB limit is on the
   request body, which carries the file in base64; a 3.5 MB PDF passes a 4 MB device check and is then refused. Told
   to the frontend lead with this file.
2. **(2026-12-23.) A claim goes by the policy in force on the day of the accident**, not by the paper that runs out last.
   A bus is renewed up to 45 days ahead, and from then on its paper is the next policy: an accident in the old policy's last
   weeks was mailed with the new number, to the new insurer, with the new document. `claim_mail.policy_on` and
   `ClaimRules.policyOn` answer it, from the bus's live policy records and the Insurance papers still on it:
   - the paper in force stays the answer when its record's `start` is on or before the day, when it had run out before it, when
     nobody has said when the accident was, and when nothing below fits;
   - else the term whose `start` and `expiry` hold the day (the last to end, if two do);
   - else, of the terms with no `start`, the one that ends first on or after the day.
   A removed paper with no record is no term. When the policy answered begins after the accident, the preview's `warnings`
   carry `{ code: "policy_not_begun", start, accidentDate }` and the page says so with "Send anyway", as it does of a policy
   that had run out: it never stops Send. The number, the insurer, his hours, the stoppers, the claim's Attention row and the
   document all follow from the one answer. `test_claim_terms.json` holds the two sides to the same cases.
3. **(2026-12-23.) What an independent check with several phones on one server found**, and how it stands now:
   - *Two people on one policy, one claim, or the garage's settings*: field by field (§5.3; v2 contract §4.7). The server's
     own stamps on a record had made an older save win over a later one.
   - *A new document*: the one that is there stays until another is. The record went before its file, so the old document was
     gone meanwhile, and for good where the new file was refused. The server keeps `pdf` when a push names it and leaves it
     empty; the phone that chose the refused file says "Document not sent" beside the one before it, which still opens.
   - *A policy saved on the first day* reaches a phone that had the version before open (v2 contract §4.7, `v2Stores`).
   - *A registration with two live bus records*, one marked as the duplicate: running, it is named as the one that is not
     marked (`insurance_jobs.marked_off`), so the bus gets its reminder and its row in the Inbox. Marked both, or the only
     record marked, it is off the road as before.
   - *Papers from before numbers were kept* have none: where several share a number, the one of the same last day is meant,
     on the device and in the office's part.
   - *The owner's "not claimed"* outlives its accident, whoever deletes the accident: the claim record stays, with its mark.
   - *A row of the garage that is no list*, or an insurer with no text for an id, reads as none; it stopped every record of
     the office from coming.
