# Insurance claim mail — the backend contract

**Stage 3 (build), server and sync side. Slug: `insurance-claim-mail`.**
Published 2026-12-05, **before any server code was written.**
Inputs: `insurance-claim-mail-ux.md` and `insurance-claim-mail-ui.md`, each with its last section
("Answered on the owner's behalf", "13. Gaps settled before build") taken as binding over the earlier
text; `outside-repair-contract.md` for the shape of this file; and the code the feature lands on
(`sync_server.py`, `v2_perms.py`, `wa_client.py`, `v2/db.js`, `v2/sync.js`, `v2/caps.js`).
It does not restate `v2-contract.md`: where that decides something (the read boundary's mechanism, the
staleness refusal, the merge strategies) this names it and adds the delta.

**This file is a promise.** The frontend builds the claim sheet, the Attention kind, the insurer sheets and
the incident sheet's two new fields against it. Anything changed after publication goes in §12 and is told to
the frontend in the same breath.

---

## 0. The eight things to read first

1. **Two new HTTP routes, both POST, both authenticated:** `POST /claim/preview` (`claimPreview`) and
   `POST /claim/send` (`claimSend`). Every other write in this feature rides `POST /push`; every read rides
   `GET /pull`. One field is added to `GET /health`: `mailSet` (§2.4).
2. **One store is added: `claims`.** v2's `DB_VERSION` goes **29 -> 30**, `claims: 'id'` in `v2/db.js`'s
   `STORES` and `'claims'` in `v2/sync.js`'s. v1 is not taught the store: it has no object store for it and
   `sync.js:1040` discards a pulled record whose store it does not know, so the old app cannot read, write or
   clobber a claim.
3. **Two stores change shape, additively.** `incidents` gains `photos` (v2 writes `busId` too, as v1 already
   does). `meta/garage` gains `insurers` and `policyInsurer`. v1 carries both through its own saves
   (`saveGarage` starts from `Object.assign(... S.cache.garage)`; the server carries an omitted field over,
   `_merge_stale_fields`), so a v1 save never drops them.
4. **`claims` is read and written by owner and supervisor only, and nobody else receives a single record.**
   Deny by default, from the one table (`v2_perms.STORE_READ_ROLES`); `/pull`'s SQL skips the store for the
   other six roles. The read set is asserted equal to the write set at import (§3).
5. **"Sent" is the server's word, never the phone's.** `sentAt`, `sentBy` and every other `sent*` field are
   written by `claimSend` only, and only after the SMTP server has accepted the mail. A client value for any of
   them is corrected back to the stored one by the push guard (§6.2).
6. **One renderer.** `claim_mail.render()` builds the subject and body. `claimPreview` returns its output and
   `claimSend` sends its output, so the text the person saw and the text the insurer gets cannot differ
   (UI §13.6). `claimSend` takes the preview's `digest` and refuses with `preview_changed` if anything moved
   in between (§2.2).
7. **One mail per claim, whatever arrives twice.** A database lock in the server's private `sys` table makes
   two presses — two people, or one press retried by a flaky tunnel — send one mail; the second is answered
   with who sent it and when (§5).
8. **No secret anywhere but the server's environment.** The SMTP host, user, password and the from and copy
   addresses are env vars. `/health` reports `mailSet` as a yes/no. No password reaches a response, a log line,
   a record, a test or this file.

---

## 1. Transport, auth, roles

Unchanged from `v2-contract.md` §1: bearer session token, 12 h, HMAC; `/v1/<path>` stays an alias, so
`/v1/claim/send` is the same route.

| Role | What this feature gives it | What it may not do |
|---|---|---|
| `owner` | read and write `claims`; `claimPreview`; `claimSend`; edit insurers | — |
| `supervisor` | the same | — |
| `crewmanager`, `office`, `store`, `mechanic`, `driver`, `conductor` | nothing | receive any claim; reach either route (403 `no_permission`); write `claims` (refused on push) |

Two server-side rules, in `v2_perms.py`, mirrored by two client capabilities in `v2/caps.js`:

| Server (`v2_perms`) | Value | Client (`v2/caps.js`) | Gates |
|---|---|---|---|
| `CLAIM_DRAFTERS` | `{owner, supervisor}` — equal to `incidents`' write roles, asserted at import | `logIncident` (unchanged) | the claim sheet; `claimPreview`; `/push` to `claims` |
| `CLAIM_SENDERS` | `{owner, supervisor}` | **`sendClaim`** (new) | the Send button; `claimSend`; the Attention `claim` kind |

"Owner only may send" is one line in each file (`CLAIM_SENDERS = {"owner"}`, `sendClaim: ['owner']`); a
sender must also be a drafter, which `v2_perms` asserts.

---

## 2. Endpoints

| # | Method | Path | Auth | Roles | Idempotent? |
|---|---|---|---|---|---|
| 1 | POST | `/claim/preview` (`claimPreview`) | Session | `CLAIM_DRAFTERS` | yes: a read, writes nothing |
| 2 | POST | `/claim/send` (`claimSend`) | Session | `CLAIM_SENDERS` | yes: one mail per claim (§5) |
| 3 | GET | `/pull` | Session | per store | `claims` reaches two roles |
| 4 | POST | `/push` | Session | per store | `claims` guard (§6.2), `incidents` and `meta/garage` additions (§6.3, §6.4) |
| 5 | GET | `/health` | none | anyone | body gains `mailSet`, `mailMaxMb` |

Every refusal from routes 1 and 2 has one shape, so the client switches on `code` and never parses prose:

```
{ ok: false, code: "<code>", error: "<an English sentence>", ...extra }
```

### 2.1 `POST /claim/preview`

**Request**

```
{ incidentId: "inc-…",
  draft: {                      optional, and every key in it optional
    busId:      string | null,  the bus chosen on the claim (UI 2.1 "No bus on this accident" fix)
    accidentAt: number (ms),
    place:      string,
    note:       string,         present, even "", means "this text"; absent means "the incident's note"
    photos:     [string],       photos added on the claim (URL, or a data: URL)
    attach:     { "<key>": bool }   the ticks (§4.1)
  } }
```

The claim the server renders is **the stored `claims` record, with every key present in `draft` laid over
it**, with defaults for what neither holds (§4.1). So the preview follows what is typed before the draft has
synced, and a preview with no `draft` at all renders what the server holds.

**200**

```
{ ok: true,
  state:     "draft" | "sent" | "told",
  incidentId, claimId: "cl-<incidentId>",
  mailSet:   bool,                     the same value /health reports
  maySend:   bool,                     the caller holds CLAIM_SENDERS
  stoppers:  [ { code, ...detail } ],  in the UI's order, §2.3; [] when nothing stops Send
  warnings:  [ { code: "policy_expired", expiry: "YYYY-MM-DD", accidentDate: "YYYY-MM-DD" }
             | { code: "policy_not_begun", start: "YYYY-MM-DD", accidentDate: "YYYY-MM-DD" } ],   insurance-tracker-contract.md 12.2
  insurer:   { id, name, email, cc: [string], hours: number } | null,
  windowHours: number,                 the insurer's hours, else 48
  policy:    { number: string, expiry: "YYYY-MM-DD" | null } | null,
  to:        string | null,            the insurer's claim address
  cc:        [string],                 the insurer's copy addresses (the company copy is NOT listed)
  companyCopy: bool,                   CLAIM_MAIL_CC is set on the server
  subject:   string,
  body:      string,                   plain text, exactly what claimSend would send
  attachments: [ { key, name, kind: "damage"|"paper"|"licFront"|"licBack",
                   held: bool, ticked: bool } ],
  digest:    "<16 lowercase hex>" }
```

- On a **sent** claim, `subject` and `body` are the stored `sentSubject`/`sentBody` (what went), `stoppers`
  is `[]`, and the sent record arrives through `/pull` as the claim itself.
- `held: false` is an item the app does not hold ("Not kept in the app"); it is never `ticked`.
- No photo URL is ever in this response. The phone already holds the records it draws thumbnails from.
- **Refusals:** 401 `unauthorized`; 403 `no_permission`; 400 `bad_request`; 404 `incident_not_on_server`;
  410 `incident_gone`; 409 `not_an_accident` (§2.3). A stopper is **not** a refusal here: the preview is drawn
  with it.

### 2.2 `POST /claim/send`

**Request:** the same as preview, plus `digest`, the value the last preview returned. The client **must** send
it: a send with no digest, or an empty one, is refused like a changed one (step 7, §12.5).

**What the server does, in this order**, the first failure answering:

1. 401 / 403 / 400.
2. **Already sent?** -> 200 `already: true` (below). Checked before the incident, so a retry after the
   incident was deleted still learns that its mail went.
3. Incident missing -> 404 `incident_not_on_server`; deleted -> 410 `incident_gone`; not an accident -> 409.
4. Told another way already -> 409 `told_other_way`.
5. Mail not configured -> 503 `mail_not_set`.
6. Any stopper (§2.3) -> 409 with that stopper's code (the first one) and `stoppers` (all of them).
7. `digest` missing, empty, or different from the render -> 409 `preview_changed` with `preview` (a full §2.1
   body), so the client redraws what will really go and the person presses again. Nothing is sent.
8. Take the send lock (§5) or 409 `sending`. Re-check "already sent" inside it.
9. Fetch every ticked attachment (§4.3); a value that is not ours -> 422 `photo_not_on_server`; our storage
   not answering -> 502 `attachment_unreachable`.
10. Size against `CLAIM_MAIL_MAX_MB` -> 413 `too_large`, naming each item that will not fit. Nothing is sent.
11. SMTP. Refused -> the `smtp_*` codes; nothing is written.
12. **Accepted** -> the claim is written as sent (§4.1), in one write with a fresh rev, so every owner and
    supervisor device pulls it; the lock is released; 200.

**200, sent now:** `{ ok: true, sent: true, already: false, claim: <the stored claims record> }`

**200, sent before** (by somebody else, or by this press's retry):
`{ ok: true, sent: true, already: true, claim, sentByName, sentAt }` — the UI's "Sent by {name} at {time}".

The client may draw from `claim` at once, but must **not** `DB.put` it as its own write (that would mark it
dirty and push it back). It kicks a pull, which delivers the same record.

### 2.3 Every refusal code, and what it means

The UI column is where `insurance-claim-mail-ui.md` draws it. "Stopper" codes are also returned, without a
refusal, in a preview's `stoppers`, in this order (UI 2.1 part 2's table):

| Code | HTTP | Route | Meaning | Extra | UI |
|---|---|---|---|---|---|
| `unauthorized` | 401 | both | no session, or it ran out | — | `pcFailSignIn` with "Sign in again" (closes the sheet, `Boot.signInAgain()`) |
| `no_permission` | 403 | both | the login is not a drafter (preview) or not a sender (send) | — | `pcFailPerm` |
| `bad_request` | 400 | both | no `incidentId`, or a `draft` field of the wrong type or over its limit; on send also a value the mail cannot carry (a line break in an address or a header, §12.7) | `field` (for the last: `sender`, `insurer email`, `copy addresses`, `subject`, `note`, `address`, or an attachment's name) | `pcFailBad` |
| `incident_not_on_server` | 404 | both | the accident has not reached the server yet (still in this phone's outbox) | — | `pcFailNotYet` |
| `incident_gone` | 410 | both | the incident was deleted; an unsent claim went with it | — | `pcGone` |
| `not_an_accident` | 409 | both | the incident's `type` is not `accident` | — | `pcFailNotAcc` |
| `told_other_way` | 409 | send | the claim is already recorded as told another way; no mail goes after that | `toldOtherWayAt` | draw the told claim |
| `mail_not_set` | 503 | send | `SMTP_HOST` or `CLAIM_MAIL_FROM` is not set on the server | — | `pcFailNoMail` |
| `no_bus` | 409 | stopper | no bus on the incident and none chosen on the claim | — | `pcStopNoBus` |
| `no_paper` | 409 | stopper | the bus has no Insurance paper in force (removed papers skipped; the one that runs out last) | `reg` | `pcStopNoPaper` |
| `no_policy_number` | 409 | stopper | the paper in force has no number | `reg` | `pcStopNoNumber` |
| `no_insurers` | 409 | stopper | the garage settings hold no insurer at all | — | `pcStopNoInsurers` |
| `no_insurer` | 409 | stopper | insurers exist; this policy number is not linked to one (or is linked to a removed one) | `policy` | `pcStopNoInsurer` |
| `no_address` | 409 | stopper | the linked insurer has no claim email address | `insurer` | `pcStopNoAddress` |
| `accident_in_future` | 409 | stopper | the claim's accident time is more than 5 minutes after the server's now | — | `pcStopFuture` |
| `too_many_photos` | 409 | stopper | more than 12 damage photos, the incident's and the claim's together | `limit: 12` | `pcFailOther` |
| `preview_changed` | 409 | send | what would be sent now differs from the preview the client showed, or the send carried no digest (nothing was shown) | `preview` | redraw, press again |
| `sending` | 409 | send | another press of this claim is being sent right now | `byName`, `since` | `pcFailSending` ("{name} is sending this claim right now"), `pcFailSendingAnon` without a name |
| `photo_not_on_server` | 422 | send | a ticked attachment is neither a `data:` picture nor one of this server's own uploads | `items: [{key, name}]` | `pcFailNotOurs`, each item in the sheet's words |
| `too_large` | 413 | send | the ticked attachments, as mailed, are over `CLAIM_MAIL_MAX_MB` | `limitMb`, `items: [{key, name, mb}]` | `pcTooBig` / `pcAttTooBig` per item, and `pcFailTooLarge` |
| `attachment_unreachable` | 502 | send | the photo store did not answer for an item (timeout or error) | `items: [{key, name}]` | `pcFailUnreach`, each item in the sheet's words |
| `smtp_auth` | 502 | send | the mail server refused the login or password | — | `pcFailAuth` |
| `smtp_no_tls` | 502 | send | the connection could not be encrypted: on a port other than 465 the server's reply had no STARTTLS (a wrong host, or a downgrade on the path), or its certificate did not check out. Refused **before the login**: neither the password nor the mail went | — | `pcFailNoTls` |
| `smtp_unreachable` | 504 | send | the mail server could not be reached: refused, unknown host, or no answer within 30 s | — | `pcFailReach` |
| `smtp_address` | 502 | send | the mail server would not take the insurer's address. The insurer is the first `RCPT`; refused, the envelope is reset before any copy address or `DATA`, so **no copy goes either** (§12.6) | `address` | `pcFailAddress` |
| `smtp_too_large` | 502 | send | the mail server said the message is too large | — | `pcFailBig` |
| `smtp_other` | 502 | send | any other refusal; `error` carries the server's reply code and text, with no credential in it (for the log and a reader of the response, not drawn) | — | `pcFailMailOther` |
| `sent_not_recorded` | 500, then 409 | send | the mail was accepted but the claim could not be recorded after 3 tries; **do not send again**. The send lock becomes a "went" marker that never expires (§5, §12.4): every later press gets 409 with this code until the record is written | `address`, `sentAt`, `byName` | `pcWent` ("The mail went to {address} but was not saved. Do not send again; ask the owner."), Send and Told hidden |

"Offline" and "no answer in 60 s" are the client's own (`v2/sync.js` returns `{ ok: false, code: "no_answer" }`
when the request throws or times out; UI 2.5 `pcNoAnswer`). A photo **still uploading from this phone** is the
client's own stopper too: only the phone knows its queue (UI 2.1 part 2). A photo whose upload failed and that
travels inline in the record is attached from the record (UX §6).

### 2.4 `GET /health`

Body gains `mailSet: bool` (both `SMTP_HOST` and `CLAIM_MAIL_FROM` are set) and `mailMaxMb: number`. Booleans
and a number only: never a host, a user, an address or a password. The claim sheet reads `mailSet` from the
preview (§2.1) and does not need its own health request.

---

## 3. The read boundary

| Store | Readers | Writers | Mechanism |
|---|---|---|---|
| `claims` | owner, supervisor | owner, supervisor | `STORE_READ_ROLES["claims"] = MANAGERS`; `WRITE_ROLES["claims"]` is assigned from `WRITE_ROLES["incidents"]`; `v2_perms.assert_claim_roles(WRITE_ROLES)` raises at import unless the claim's read roles, its write roles, the incident's write roles and `CLAIM_DRAFTERS` are one set, and `CLAIM_SENDERS` is inside it |
| `incidents` | unchanged (REVIEWERS) | unchanged | — |
| `meta/garage` | unchanged (every role) | unchanged (owner, supervisor) | — |

- For the six other roles `claims` is in `never_for(actor)`, so `/pull`'s SQL skips it and no device is handed
  pages that redaction then empties.
- `/health`'s `permsOk` also goes false if the claim equality breaks.
- **The insurer list is not field-redacted**, a decision named for the owner rather than slipped in. It rides
  the garage settings row, which every role receives for the geofence. What it adds is insurer names, claim
  addresses and which insurer a policy number is with; the policy numbers themselves already reach every role
  on the bus's papers. Redacting it would change `readScope` for six roles and rewind roughly a hundred devices
  for a full re-drain. If the owner wants it withheld, it is one entry in `FIELD_REDACT` plus that rewind.
- **`claims` carries a licence number only inside `sentBody`**, the mail as sent. That is why the store is
  manager-only and not REVIEWERS like `incidents`: the office receives incidents and must not receive claims
  (UX §6).

---

## 4. The stores

### 4.1 `claims` — new

**Writers:** owner, supervisor (and the server, for `sent*`). **Readers:** owner, supervisor.
**Retention:** client never pruned; server stored for ever. **Deletion:** an unsent, untold claim may be
deleted, and is deleted by the server when its incident is (§6.5); a claim with `sentAt` or `toldOtherWayAt`
is never deleted, by anyone (UI §13.5).

```
{
  id            "cl-<incidentId>"   DETERMINISTIC: one claim per incident, so two devices that both open
                                    the claim write one record, and no id is minted
  incidentId    string, required    must agree with the id
  driverId      string              the incident's driverId (crew-bank id), copied when first written
  -- the draft (kept while typing, UI 2's 500 ms rule; synced, so the office PC sees the phone's draft)
  busId         string | null       the bus chosen on the claim; absent or null -> the incident's busId
  accidentAt    number (ms)         absent -> the incident's `at`
  place         string, <= 200      absent -> "" (the mail says "not given")
  note          string, <= 2000     ABSENT -> the incident's note; PRESENT, even "", -> this text
  photos        [string], <= 12     damage photos added on the claim: a URL, or a data: URL while it uploads
                                    (the ordinary photo queue: field "photos", as every v2 photo list)
  attach        { key: bool }       the ticks. Keys:
                                      "inc:<n>"  the incident's n-th damage photo (0-based, §4.2's order)
                                      "cl:<n>"   the claim's n-th photo
                                      "paper"    the Insurance paper's photo
                                      "licFront", "licBack"
                                    An absent key takes its default: damage photos and the paper ON,
                                    the licence front and back OFF (owner's answer 7)
  -- told another way (client writes it once; UI 3.1)
  toldOtherWayAt  number (ms)       when they were told; <= now + 5 min
  toldHow         "phone" | "portal" | "agent"
  toldRef         string, <= 120
  toldOtherWayBy  string            SERVER TRUTH: the login id from the token
  -- the insurer's claim number (client writes it; changeable, latest kept; UI 3.2, §11 decision 8)
  claimNo       string, <= 60       only once the claim is sent or told
  claimNoBy     string              SERVER TRUTH
  claimNoAt     number (ms)         SERVER TRUTH: when claimNo last changed
  -- sent: SERVER ONLY, written by claimSend after the SMTP server accepted the mail
  sentAt        number (ms)
  sentBy        string              login id
  sentByName    string              the sender's name, as the mail signed it
  sentFrom      string              CLAIM_MAIL_FROM
  sentTo        [string]            the insurer's address
  sentCc        [string]            the insurer's copy addresses, then CLAIM_MAIL_CC if set
  sentRefused   [string]            copy addresses the mail server refused while accepting the mail (rare)
  sentSubject   string
  sentBody      string              the body exactly as sent
  sentAttached  [string]            the attachment names, in order ("Damage photo 1", "Insurance paper", ...)
  sentMessageId string              the Message-ID header, for finding it in the company mailbox
  sentInsurerId string, sentPolicy string     which insurer and policy the mail went under
  -- standard: updatedAt, _by, _byRole, _org, _createdBy, _createdRole, _deleted, as every store
}
```

**Defaults, one rule for preview, send and the client's own drawing:** each field is the draft's value if the
request's `draft` has the key, else the stored claim's if the record has the key, else the default above.

### 4.2 `incidents` — the delta

| Field | Type | New? | Rule |
|---|---|---|---|
| `type` | string | no | the claim needs `"accident"` (v1's `INCIDENT` key) |
| `busId` | string \| null | no (v1 writes it) | **v2 now writes it** too: the seat's bus, or the one picked ("Not this bus") |
| `photo` | string | no (v1's single photo) | v2 never writes it; kept and carried |
| `photos` | [string], **max 6** | **yes** | v2's damage photos, through the photo queue (field `photos`) |
| `at` | number | no | the default accident time |

**The incident's damage photos, in order, are `[photo]` (when set) followed by `photos`, with duplicates
dropped.** That order is what `inc:<n>` counts, on the server and on the client.

### 4.3 `meta/garage` — the delta

```
insurers: [ {
  id     "ins-…"   minted on the device WHEN THE SHEET OPENS (UI 5.3), so a double save is one insurer
  name   string, required, <= 120, unique ignoring case and spaces
  email  string: "" or exactly one address of the shape x@y.z
  cc     [string], <= 5, each one address
  hours  null | whole number 1..720      null -> 48
} ]                                       at most 50
policyInsurer: { "<policy key>": "<insurer id>" | null }
```

- **Policy key** = the paper's number with surrounding space trimmed, upper-cased, and every space inside
  removed: `" ab 12 / 34 "` -> `"AB12/34"`. The client keys the map the same way (`v2/sync.js` exports nothing
  for this; it is one line in the claim sheet, and this example is the shared test).
- A link to an insurer id that is no longer in `insurers` reads as **no link** (UI 5.3: removing an insurer
  makes its policies ask again; the map is not rewritten).
- `policyInsurer` **merges by key** on the server (`_MERGE_BY_KEY`): two people linking two different policies
  at once both keep their link. A value of `null` unlinks.
- `insurers` is the whole list, written back whole after re-reading the row (UI 5.3 "The write"), last write
  wins, as Garage setup's own fields.
- The server validates both **only when they differ from the stored copy**, so a v1 save that carries them
  through unchanged is never refused for them (§6.4).

---

## 5. Idempotency — what makes each write safe to arrive twice

| Write | Key | A replay must not |
|---|---|---|
| Draft (any field) | the deterministic id `cl-<incidentId>`; values, not increments | create a second claim for one accident |
| Told another way | `toldOtherWayAt` frozen once stored | change who told, when or how |
| Claim number | a value; `claimNoBy`/`claimNoAt` re-stamped only when the number changes | move "written by" on a byte-identical replay |
| Insurer | `id` minted when the sheet opens | add a second insurer for one save |
| Policy link | a key in a map, merged by key | drop another person's link |
| **Send** | **the claim id.** Before the SMTP call the server inserts `claimsend:<claimId>` into its private `sys` table with `ON CONFLICT DO NOTHING` and reads the row back: only the request whose value is in it may send. Every other press gets 409 `sending`, or, once the mail is recorded, 200 `already: true`. The row is deleted when the send ends either way. A row older than **10 minutes** (a request that died mid-send) is taken over. | send a second mail |

**A write that fails after the mail went (§12.4).** The record is tried 3 times. If every try fails the lock row
is turned into a **"went" marker** carrying the sent record: `_claim_lock` never takes it over, however old, so no
press sends a second mail. The next preview or press writes the claim as sent from the marker and deletes it; that
is the only thing that clears it, apart from the owner deleting the row by hand
(`DELETE FROM sys WHERE k='claimsend:cl-<incidentId>'`, the owner's call, never the app's).

**The one residual, named:** if a request dies after the mail server accepted the mail and before the claim is
written or the marker is (the process killed, or the database refusing even the marker), the lock row stays for 10
minutes and then a new press would send a second mail. The SMTP accept and
the database write are on different systems; no stdlib arrangement closes that gap. The company copy
(`CLAIM_MAIL_CC`) is where a duplicate would be seen.

---

## 6. The push guard

### 6.1 Step 1, `may_write`

`WRITE_ROLES["claims"]` is `WRITE_ROLES["incidents"]` (the same set object). Any other role: "role may not
write this store", as every store.

### 6.2 `claims`

In order, on the payload as sent:

1. The id must be `cl-<incidentId>` with a non-empty `incidentId`: else **"a claim must name its incident, as
   cl-<incident id>"**.
2. A delete of a claim with `sentAt` or `toldOtherWayAt`: **"a sent or told claim is never deleted"**. Any
   other delete is accepted.
3. Every `sent*` field is **set to the stored value** (removed when the stored copy has none): a correction, not
   a refusal, so a device that pushes back a pulled sent claim is never quarantined, and a forged `sentAt`
   never lands. The corrected payload is re-stamped by the existing line, so its author pulls the correction.
4. **Sent** (stored `sentAt`): every draft and told field is set back to the stored value. Only `claimNo` may
   change. A draft that was still in the outbox when the mail went therefore lands as a no-op, not a refusal.
5. **Told** (stored `toldOtherWayAt`): every told field and every draft field is set back to the stored value.
   Only `claimNo` may change.
6. **Told now** (no stored `toldOtherWayAt`, one in the payload): `toldHow` must be one of the three, else
   **"say how the insurer was told: phone, portal or agent"**; `toldOtherWayAt` a number no later than now + 5
   min, else **"the time the insurer was told is later than now"**. `toldOtherWayBy` is stamped from the token.
7. `claimNo` changed: allowed only on a sent or told claim (including told in this same write), else **"a
   claim number is written once the insurer has been told"**; at most 60 characters. `claimNoBy`/`claimNoAt`
   are stamped from the token and the server clock. Unchanged: both carried from the stored copy whatever the
   body said.
8. Shape and limits, each refused by name: `place` over 200, `note` over 2,000, `toldRef` over 120, `photos`
   not a list of strings or over 12, `attach` not an object of booleans, `accidentAt` not a number,
   `busId` not a string or null.

Merge: `claims` is in `_MERGE_STORES`, so a field the body omits is carried from the stored copy (a phone that
loaded the claim before the claim number was written does not erase it).

### 6.3 `incidents`

`photos`, when present, must be a list of at most 6 strings: **"an incident holds at most 6 photos"**. `busId`
must be a string or null. Nothing else changes; v1's writes are untouched.

### 6.4 `meta/garage`

When `insurers` differs from the stored copy, each refused by name: not a list or over 50 entries; an entry
without an `id` or a `name`; a name over 120 characters; two names the same ignoring case and spaces; an
`email` that is not empty and not exactly one address; a `cc` that is not a list of at most 5 addresses; `hours`
not null and not a whole number from 1 to 720. When `policyInsurer` differs: not an object, or a value that is
not a string or null.

### 6.5 Deleting an incident

When a push deletes an incident (sets `_deleted` on a live one), the server, in the same transaction, writes a
tombstone `{id, incidentId, _deleted: true}` for `cl-<incidentId>` if that claim exists, is live, and has neither
`sentAt` nor `toldOtherWayAt`, nor the owner's "not claimed" (2026-12-23: a supervisor may delete an accident, and only
the owner takes that mark off). A sent or told claim stays (UX §6): its door is the bus page's claim list
(UI §13.7), which reads `claims` by `busId`, not through the incident. So `busId` is always on a sent or told
claim: `claimSend` writes the resolved draft (bus, time, place, note) with the `sent*` fields, and the client
writes the resolved `busId` (the claim's, else the incident's) in the same write that records "told another
way".

---

## 7. The mail

### 7.1 Configuration (env only)

| Var | Required | Meaning |
|---|---|---|
| `SMTP_HOST` | yes | the mail server |
| `SMTP_PORT` | no, 587 | 465 means implicit TLS (`SMTP_SSL`); anything else is SMTP that **must** be upgraded with STARTTLS before anything is said: a server that does not offer it is refused with `smtp_no_tls` before the login (§12.3). The certificate and host name are checked either way (`ssl.create_default_context()`) |
| `SMTP_USER`, `SMTP_PASS` | no | when `SMTP_USER` is set the server logs in; an app password, never a person's own |
| `CLAIM_MAIL_FROM` | yes | the From address |
| `CLAIM_MAIL_CC` | no | the company mailbox, copied on every claim (comma-separated for more than one) |
| `CLAIM_MAIL_MAX_MB` | no, 20 | the attachment limit, §7.3 |

Read at the moment of each request, not at import, so a value changed in the environment takes effect on the
next cold start without a code change. With `SMTP_HOST` or `CLAIM_MAIL_FROM` missing, `mailSet` is false and
`claimSend` answers 503 `mail_not_set`; a preview still works.

### 7.2 The template

UI §6, verbatim, rendered by `claim_mail.render()`; English only; plain text; no link of any kind. Dates
`4 Dec 2026`, times `23:40`, both in India time (UTC+5:30). A missing value is said ("not recorded", "not
given", "nothing", "Details to follow by phone.", "Driving licence: not on our file"), never left out. The
licence number and expiry are in the text whether or not the licence photo is ticked (UI §11.10). The sender's
name is the signed-in login's; the business name is `meta/garage`'s `biz`, else its `name`. Header values have
every line break removed before they reach the message.

### 7.3 Attachments

- **Attached, never linked.** Every ticked, held item is fetched by the server and attached as a file:
  `damage-photo-1.jpg`, `insurance-paper.jpg`, `driving-licence-front.jpg`, `driving-licence-back.jpg` (the
  extension follows the picture's type).
- **What the server will fetch:** a `data:` picture (decoded from the record); a URL under `R2_PUBLIC_URL`
  (fetched, 15 s each); an `/uploads/<name>` URL whose file is on this server's disk. **Nothing else** — any other
  URL is `photo_not_on_server`, so a record cannot make the server fetch an arbitrary address.
- **The limit** is on the attachments **as mailed** (base64, 4 bytes per 3), so `CLAIM_MAIL_MAX_MB=20` fits under
  a 25 MB provider cap with room for the text. Items are taken in order and an item that would take the total
  past the limit is named; any named item refuses the send with `too_large` before the SMTP call.
- **Time:** the whole send runs inside one request (Vercel `maxDuration` 300 s; the client gives up at 60 s and
  says "it may still have gone"). **Not measured against production** — UX §6 asks stage 3 to measure a send
  with the largest real set before shipping, and that needs the owner's mailbox and a real photo set. **Measured
  locally** (2026-12-05, this repo's Windows build machine, SQLite, a stub mail server on 127.0.0.1): 15
  attachments of 0.95 MB each, held inline in the records, making a 19.5 MB mail: median **1,986 ms**, worst
  **2,389 ms** over 5 sends. That number excludes the network to a real mail server and the R2 fetches, which are
  the parts likely to dominate; the production measurement is the owner's.

---

## 8. What the v2 client calls

| Call (in `v2/sync.js`, exported on `Sync`) | Does | Returns |
|---|---|---|
| `Sync.claimPreview(incidentId, draft)` | `POST /claim/preview`, gives up after 20 s | the 200 body, or the refusal body plus `status`, or `{ ok: false, code: "no_answer" }` |
| `Sync.claimSend(incidentId, draft, digest)` | `POST /claim/send`, gives up after **60 s**; never retried, never queued | the same |

- The draft, told-another-way, claim number and the incident's `busId`/`photos` are **ordinary record writes**
  (`DB.put('claims', …)`, `DB.put('incidents', …)`) that sync pushes like any other; they work offline.
- Insurers and policy links are `DB.put('meta', garage)` after re-reading the row, as Garage setup.
- Neither call is made offline; the claim sheet says "Needs a connection" (UI 2.6 row 2) without calling.
- `v2/caps.js` gains `sendClaim: ['owner', 'supervisor']`, gated on People (and read by Attention's `claim`
  kind, UI §4).
- `v2/db.js`: `claims: 'id'`, `DB_VERSION` 30. `v2/sync.js`: `'claims'` in `STORES`. `v2/cache.js`: not listed,
  so never pruned locally. `PullApply.FIRST_STORES` is **not** changed: `claims` is tiny, but adding a name to the
  first-screen pass is a measured decision (that list's own comment) and Attention's `claim` rows read fine from
  the ordinary drain; the frontend may propose it with a measurement.

---

## 9. For the owner

- (a) **Who may send:** owner and supervisor (`CLAIM_SENDERS`, `sendClaim`). One line each to narrow.
- (b) **The insurer list reaches every login** with the garage settings (§3). Withholding it is one
  `FIELD_REDACT` entry and a one-time re-drain for six roles.
- (c) **Set the six env vars** on the deploy (§7.1) from a company mailbox's app password. Until then Send says
  "Email is not set up on the server" and "Told the insurer another way" still works.
- (d) **Measure one real send** with the largest photo set before relying on it (UX §6).

## 10. Tests

`test_claim_mail.py` (renderer, attachments, size, SMTP through a local stub mail server and through smtplib
failures, both routes, the lock, roles), `test_claim_guard.py` (the push guard, incident and garage deltas, the
incident-delete cascade, the read boundary). Each new check was broken on purpose and seen to fail. No real
mailbox, no real address, no credential in either.

## 11. Seams for the frontend

| Seam | Value |
|---|---|
| claim id | `"cl-" + incident.id` |
| incident damage photo order | `[photo]` then `photos`, duplicates dropped; `inc:<n>` counts it |
| tick defaults | damage and paper on, licence off; an absent `attach` key is its default |
| policy key | trimmed, upper-cased, spaces removed |
| a link to a removed insurer | no link |
| hours window | the insurer's `hours`, else 48 |
| the sent record | read from `claims` (`sent*`), never from the draft |

## 12. Changes after publication

Made while building, before the frontend started; each is additive.

1. **Two client-side codes.** A failure the claim routes do not word themselves now reaches the sheet with a code
   from `v2/sync.js`: `rate_limited` (429 from the sync rate limit, with `retryAfterSec`) and `server_error`
   (anything else without a `code`: the router's own 413 for a request body over its cap, or a crash). Draw both
   with `pcFailOther`.
2. **A preview of a sent claim is shorter.** With `state: "sent"` the body carries `subject`, `body` (as sent),
   `to`, `cc` (as sent), `stoppers: []`, `warnings: []`, `attachments: []` and `digest: ""`; it has no `insurer`,
   `policy` or `windowHours`. The sent record itself (`sent*` on the claim) is what the sent sheet draws (UI 2.7).

Made after the stage 5 review (`docs/v2/reviews/insurance-claim-mail.md`), each told to the frontend in the same
commit that made it:

3. **`smtp_no_tls`, a new refusal (review finding 1).** The mail server is never spoken to in the clear: port 465
   is TLS from the first byte, any other port must offer STARTTLS, and the certificate is checked. A server that
   does not offer STARTTLS, or whose certificate does not check out, is refused with 502 `smtp_no_tls` before the
   login, so the app password never crosses an open connection. There is no opt-out. Drawn with `pcFailNoTls`.

4. **"Went, not saved" holds the claim (review finding 2).** `sent_not_recorded` was drawn as "Not sent" and the
   lock let a press send again after 10 minutes. Now the server tries the record 3 times; if all fail it turns the
   send lock into a marker that never expires (§5) and answers 500 `sent_not_recorded` with `address`, `sentAt`
   and `byName`; a later press gets 409 with the same code. The next preview or press writes the claim as sent
   from the marker (a preview may therefore write, for this one case) and answers as a sent claim. While it still
   cannot, a preview carries `wentNotRecorded: {to, at, byName}` with `digest: ""`. The sheet draws `pcWent`, with
   neither Send nor "Told another way" (which would record a falsehood).

5. **No digest, no mail (review finding 3).** Send could be pressed before the preview came back (a slow line, a
   refused preview) and went with `digest: ""`, which the server read as "no check". Now the server refuses a send
   whose `digest` is missing or empty with 409 `preview_changed` and the full preview, as for a changed one. The
   sheet keeps Send off until a preview with a digest has come back for the draft as it is now: any edit, a
   linked insurer or an upload finishing makes the held preview stale until the next one arrives (`pcWhyChecking`),
   and a refused preview says so (`pcWhyNoPreview`) with "Try again". UI 2.6 row 5's nine seconds no longer let
   Send go ahead; they only mark the preview slow.

6. **Insurer refused, nobody gets it (review finding 4).** smtplib's `sendmail` gave every address before checking
   any, so with the insurer's address refused the agent and the company mailbox still got the claim, and got it again
   after the address was fixed. The envelope is now the server's own: `MAIL`, the insurer's `RCPT` first, and if that
   is refused `RSET` and quit, before any copy address and before `DATA`. A refused copy address still does not stop
   the mail (`sentRefused`, as before).

7. **A crafted value is a 400, not a crash (review finding 5).** Addresses are matched whole (`fullmatch`), so
   `a@b.example` followed by a line break is not an address, in the insurer list's `email` and `cc` alike; a
   `data:` picture's media type is passed on only when it is one plain `type/subtype`, else as
   `application/octet-stream`; and a value the email library still refuses while the message is built, or smtplib
   refuses in a command, answers 400 `bad_request` with `field` naming it, the lock released and nothing sent.

8. **Every refusal its own words (review finding 6).** The sheet no longer draws any server `error` text: each code
   in §2.3, and the client's `rate_limited` (`pcFailBusy`), `server_error` (`pcFailServer`) and `no_answer`, has its
   own word with a Hindi draft, and an unknown code is named in `pcFailUnknown`. `sending` names the person from
   `byName`; attachments in `items` and a `bad_request`'s `field` are drawn in the sheet's own words (by key, and
   the damage photo's number); `unauthorized` offers "Sign in again", which closes the sheet (the draft is kept as
   typed) and asks `Boot.signInAgain()` for the PIN pad. `too_large` (our limit, `pcFailTooLarge`) and
   `smtp_too_large` (the mail server's, `pcFailBig`) are told apart.
