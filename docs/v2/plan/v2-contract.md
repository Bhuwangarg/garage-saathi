# v2 backend contract

Stage 3, server side. **This file is a promise.** The frontend lead builds against
it; if anything here changes after they start, they are told in the same breath and
the change is logged in §10.

Written before any dispatch, from `v2-ux.md`, `DECISIONS.md` (all 14),
`LIVE-ISSUES.md`, `03-data-and-sync.md` and `04-server-and-integrations.md`, and
from the source itself — every line number below was read, not inferred.

**Scope rule that governs everything here.** v1 keeps serving the office against
the same server and the same database for the whole build (`DECISIONS.md §2`). So
this contract has two columns wherever the two clients disagree: what v2 is
entitled to, and what the shared server actually enforces today. Where they
differ, the difference is named, the removal is one edit in one place, and it is
the owner's to approve. A contract that quietly narrowed a live screen would be a
production change made by a document.

---

## 0. The seven things to read first

1. **The read boundary inverts.** `STORE_READ_ROLES` (new, one table) replaces
   "everything not named is sent to every authenticated role". A store absent from
   the table is sent to **nobody**. `_never_for` and `redact_for` are both derived
   from it; neither restates a rule. §3.
2. **The silent write loss is fixed by merging, not by asking.** `updatedAt` comes
   from the pushing device's clock — the same clock the bug depends on — so **no
   screen ever asks a person to adjudicate a clock**. The server merges where
   fields are independent, orders from server-issued facts where a real conflict
   exists, and names a refusal with a reason and a Retry for the residual. Four
   strategies, assigned per store, with one store where the honest answer is "last
   write wins and somebody loses data". §4.
3. **One new store, `nightlist`.** Accepted — §5 says why, and what was verified
   before accepting. Its ordering is **server-stamped**, so it is immune to a wrong
   clock by construction.
4. **No record v1 reads changes shape.** Not one field is added to an existing
   store. §6 says what that forbids.
5. **v2 gets its own IndexedDB name.** `garage-saathi-v2`, not `garage-saathi`.
   This is not tidiness; sharing the name makes v2's first `DB_VERSION` bump break
   v1 on every device that opened v2. §7.
6. **Every v2 write is checked against `_guard_write` before anything is built on
   it.** §10 is that table, and it exists because "Log service" has been
   half-failing for eight weeks (`LIVE-ISSUES.md` issue 8) for want of exactly this
   audit. One row in it is already red.
7. **The first pass is missing the two safety stores.** `gatechecks` and
   `driverreports` — the top band of Attention — arrive behind the full drain on a
   new device. §11.

---

## 1. Transport, envelope, auth

Unchanged from v1 and **frozen**: phones update lazily and old builds call these
paths for weeks (`04 §0.4`).

- Base: same origin. Every path also answers under `/v1/<path>`; any other version
  prefix is 404. v2 calls the **bare** paths.
- `Content-Type: application/json`, UTF-8, both directions.
- Auth: `Authorization: Bearer <uid>.<exp>.<hmacHex>` from `POST /auth/login`.
  12 h, no refresh endpoint, no revocation list, no logout endpoint. A PIN change
  invalidates every outstanding session for that account (the salt is inside the
  signed message, `sync_server.py` §4.3 of `04`).
- Errors: `{"error":"<message>"}` with the HTTP status. Some carry extra keys:
  `retryAfterSec`, `known`, `refused`, `storage`.
- Unknown path: `404 {"error":"not found","sawPath":...,"sawMethod":...}`.
- `OPTIONS` on any path: `204` with CORS headers. Allowed request headers are
  `Content-Type, Authorization` **only** — a browser cannot send `X-Import-Token`.
- Rate limit, keyed on **user id, never IP**: bucket `sync` = 120 req/min across
  `/pull`, `/push`, `/my/coaching`, `/my/reviews`; bucket `upload` = 240/hour on
  `/upload`. Over the line: `429 {"error":"too many requests","retryAfterSec":N}`
  plus `Retry-After`. **It fails open** — if the counter query throws, the request
  proceeds. v2 must not treat absence of a 429 as proof it is under the limit.
- Body: `Content-Length` validated before any read. Missing, negative or over
  6 MiB → `413`. `/push` also caps 1,000 records / 6 MiB. `/upload` caps 4 MiB on
  Vercel.
- Cold start is the dominant latency: ~10 s typical, **30–36 s measured** worst
  case, roughly 1 request in 25. v2 keeps v1's warm-up ping on the PIN pad and the
  60 s login timeout for owner/supervisor/crewmanager (they have no offline login
  at all).

### 1.1 Roles

`owner, supervisor, crewmanager, office, store, mechanic, driver, conductor`.
`MANAGER_ROLES = (owner, supervisor)`. `PII_ROLES = (owner, supervisor,
crewmanager)` — **PII_ROLES stops being a read-authorisation set in v2** and
becomes only the field-redaction set (§3.3).

---

## 2. Endpoints

44 API routes. **v2 calls 14 of them** (marked ★). The rest are listed because the
contract is the whole server surface and a slice must not invent a 45th.

Auth key: **S** = session bearer. **—** = none. **GPS** = `GPS_INGEST_TOKEN`.
**AK** = `Authorization: Agent <key>` + scope. **T** = trigger token
(`REDPRO_INGEST_TOKEN` or `AI_CRON_TOKEN`).

A body that is no JSON object, or a field in it of the wrong kind, is answered `400 {ok: false, error}` with the name of
the field, at every address (25 Dec 2026). In a list of records or rows only the one that cannot be read is left out or
refused. Text is stored without a NUL and without half an emoji; the id or key of a login and the address of a phone's
alerts are not mended so, they are refused.

| # | Method | Path | Auth | Roles | Request | Success | Errors | Idempotent |
|---|---|---|---|---|---|---|---|---|
| 1 ★ | GET | `/health` | — | anyone | — | `200 {ok,db,dbMode,dbOk,commit,build,schemaVersion,protocol,flags,rateLimit{},photos,r2{},gpsIngest,…}` | never non-200 — **the truth is in the body, not the status** | yes |
| 2 | GET | `/` + static | — | anyone | — | the shell; `s-maxage=600`, `sw.js` `no-cache`; the page of v2 and of Saathi Next says which build it is (`data-build`), by which one that is left open sees that a newer one is out (28 Dec 2026) | 404 | yes |
| 3 ★ | GET | `/photos/<32hex>.(jpg\|png\|pdf)`; `/uploads/<…>` the same (22 Dec 2026) | the picture pass, or S | anyone signed in | — | the file, `private, max-age=2592000, immutable`, no CORS header | 401 (a page that says to sign in, for a browser), 404, 502 when the photo store does not answer | yes |
| 3b ★ | POST | `/photos/out` | — or S, also an ended one | anyone | — | `200 {ok}`; takes the pass away, `Clear-Site-Data: "cache"`. With a good session the pass is that person's; with one that has only run its hours nothing goes: `{ok, kept:true}` | — | yes |
| 4 ★ | GET | `/roster` | — | anyone | — | `200 {users:[{id,name,role}]}` | — | yes |
| 5 ★ | GET | `/my/coaching` | S | all 8 | — | `200 {notes:[{week,hi,en,at}]}` ≤6, newest first; long numbers in the three lines are covered | 401, 429 | yes |
| 6 ★ | GET | `/my/reviews` | S | all 8 | — | `200 {crewId,reviews:[…],days:90}` ≤300, no PNR/seat/time; `{crewId:null,reviews:[]}` if the login has no crew record | 401, 429 | yes |
| 7 ★ | GET | `/pull` | S | all 8 | §2.1 | §2.1 | 401, 429; 400 for a `since` that is no whole number of 0 or more | yes (cursor) |
| 8 | GET | `/gps?busId=&odo=&reg=` | S | all 8 | query | `200` provider record, **or a simulated track** with `source:"simulated"` | `400 busId required`; non-numeric `odo` uncaught | yes |
| 9 | GET | `/push/vapid` | — | anyone | — | `200 {publicKey,enabled,webpush,keyEnv,secretFile}` | — | yes |
| 10 | GET | `/gps/latest?reg=` | GPS \| AK(`gps`) \| S | provider, agents, all 8 | query | `200` stored record | `404 no telemetry for reg`, `403` | yes |
| 11 | GET | `/gps/fleet` | AK(`gps`) \| S | agents, all 8 | — | `200 {buses:[{reg,odometer,lastPing,lat,lng,speedKph,ignition}]}` | `401` for the GPS token | yes |
| 12–14 | GET | `/agent/crew`, `/agent/coaching`, `/agent/bus-papers` | AK(`crew`\|`coaching`\|`papers`) | agents only | see `AGENT_API.md` | per `AGENT_API.md`, field by field | `401`, `403`, `404 unknown bus` | yes |
| 15 | GET | `/wa/webhook` | `WA_VERIFY_TOKEN` in query | Meta | handshake | `200` echo of `hub.challenge` | `403` | yes |
| 16 ★ | GET | `/challans?rc_no=&again=` | S | **owner** | query, plate padded server-side; `again` is the `fetchedAt` of the result the person was shown, or nothing | `200` + **writes** the `challans` snapshot. A stored result younger than 24 h whose `fetchedAt` is not `again` is the answer, with `held: true`, and no credit is spent. `providerUnavailable: true` is an outage: passed on, never stored | `400 rc_no required`, `402 credits exhausted`, `403 only the owner can check challans`, `501` key unset, `502` | a press sent twice costs one credit; a check with the newest `fetchedAt` bills one. The UI shows the price before the button (`ux §5.1`) |
| 17 ★ | POST | `/auth/login` | — | anyone | `{userId,pin}` | `200 {token,user:{id,name,role}}` | `401 {error:"invalid PIN",known}`, `403 demo_pin\|default_pin\|account_disabled` (all `known:true`), `429 {retryAfterSec}` | no — stamps `lastLoginAt`, writes a `users` revision |
| 18 | POST | `/odometer/submit` | S | owner, supervisor | `{phone,image,dry?}` | `200 {status:enrol\|unreadable\|held\|accepted,reply,…}` | `400` | no |
| 19 | POST | `/wa/webhook` | Meta HMAC | Meta | Meta payload | `200 {ok:true}` always | `403` bad sig, `503` no secret | no (no message-id dedupe) |
| 20 ★ | POST | `/auth/users` | S | owner any role; supervisor store/mechanic/driver/conductor | `{name,role,pin,key?}` | `200 {user:{id,name,role}}` | `400`, `403`, `409` made with this `key` and deleted since | with `key`, yes: below. **Without it no — a second call makes a second account** |
| 21 ★ | POST | `/auth/users/rename` | S | owner, supervisor (not an owner account) | `{id,name}` | `200 {ok,user:{id,was,name,role}}` | `404`, `403` | yes |
| 22 ★ | POST | `/auth/users/delete` | S | owner | `{id}` | `200 {ok,deleted:{…}}` + tombstone | `400` self/last owner, `404` there is no such login (any more) | yes; a `404` is a delete done |
| 23 ★ | POST | `/auth/setpin` | S | self any role; owner any; supervisor store/mechanic/driver/conductor | `{pin,userId?,old?}`; `old`, the PIN in use now, for oneself | `200 {ok}`; for oneself `200 {ok,token}` | `400` not 4 digits / retired / for oneself no `old`, `404`; for oneself `403` `old` is not right, `429 {retryAfterSec}` | for somebody else yes, with the same `pin` until it is answered: below; for oneself no: below |
| 24 | POST | `/admin/backfill-contacts` | S | owner, supervisor | `{records:[…]}` | `200 {ok,added,merged}` | `413` | yes (fills empty fields only) |
| 25 ★ | POST | `/auth/register-roster` | S | owner, supervisor | `{crew?:[…]}` | `200 {ok,created,pins:{id:pin},deleted:[id],reset}`, `no-store`; `deleted` names the logins it left alone because they were deleted (only the owner's roster row brings one back: `_guard_undelete`) | — | yes for existing; creating is one-shot | 
| 26 ★ | POST | `/push` | S | all 8, per-store matrix | §2.2 | §2.2 | `413`, 401, 429; `403` only for a **single-record** push where nothing applied | §4 |
| 27 ★ | POST | `/admin/import` | S **and** `X-Import-Token` | owner | `{records:[…],force?}` | `200` | `403`, `409` non-empty DB | yes; **bypasses the write matrix and every guard** |
| 28 | POST | `/upload/delete` | S | owner, supervisor, crewmanager | `{urls:[≤200]}` | `200 {ok,removed}`; one line of the change log for each picture that was there | — | yes |
| 29 ★ | POST | `/upload` | S | all 8 | `{data:"data:…;base64,…"}` | `200 {url}` | `400` bad base64 / not JPEG-PNG-PDF (magic bytes, declared MIME ignored), `413`, `503 {storage:true}` | **no — new random name each call** |
| 30 | POST | `/ai` | S | owner, supervisor | `{question≤2000,context,biz≤80}` | `200 {text,looked:[…]}` | `400`, `429`, `501`, `502` | no |
| 31 | POST | `/ai/vision` | S | owner, supervisor | `{image,prompt}` | `200 {text}` | as above | no |
| 32 ★ | POST | `/push/subscribe` | S | owner, supervisor | `{subscription:{endpoint,keys},lang}` | `200 {ok:true}`. From then this phone is told, in `lang`, of: a gate check that waits or is held, and a bus reported not safe to drive (the crew's tick, or the server's reading). A supervisor only while checked in (newest check-in under 16 h old); never whoever did it. The message is `{title,body,event,id,url,tag}`, `event` one of `waiting`, `held`, `unsafe`, `maybeUnsafe`. A new PIN, a disabled login or a changed role ends it | `400 {ok:false}` — endpoint must be https:443 on the push-host allow-list (SSRF guard); `403` another role | yes (upsert by endpoint, table `alertsubs`) |
| 32b | POST | `/push/unsubscribe` | S | all 8 | `{endpoint}` | `200 {ok:true}`; only the caller's own row | 401 | yes |
| 33 | POST | `/push/test` | S | all 8 | — | `200 {ok,sent,webpush}`; a test alert to the caller's own phones (the app at the root) | — | no |
| 34 | POST | `/its/lookup` | S | owner, supervisor (`diag`: owner) | `{pnrs:[≤10],diag?}` | `200 {ok,asked,lookedUp,found,driverMatched,skipped,left}` | `400`, `501`, `502`, `503` | yes in effect (per-PNR cache) |
| 35 ★ | POST | `/ai/bill` | S | owner, supervisor, store | `{photo}` | `200 {ok,bill:{…},checks:{…},model}` | `400`, `403`, `422` unreadable, `429`, `501`, `502` | no |
| 36–43 | POST | `/ai/digest`, `/ai/coaching`, `/ai/coaching/decide`, `/ai/reports`, `/ai/core`, `/ai/gate`, `/ai/names`, `/ai/reviews` | T \| S | per `04 §1` rows 36–43 | per `04 §6` | per `04 §6` | `501`, `502`, `429` | yes (hash/week keyed) except `decide` |
| 44 | POST | `/redpro/ingest` | `REDPRO_INGEST_TOKEN` only | office collector | `{kind,rows:[≤2000],capturedAt}` | `200 {ok,kind,written,skipped,maxRev}` | `400`, `401`, `503` | yes |
| 45 | POST | `/gps/ingest` | GPS only | provider | `{events:[…]}` | `200 {ok,accepted,events}` | `400`, `401`, `503` | **no — a retry duplicates events** |

**The calls that make or change a login (rows 20–23, 25) on a bad line.** They are never queued: whoever
pressed waits for the answer, 15 seconds at most, and 25 for row 25, whose PINs are answered once and
cannot be asked for again. A `4xx` is a no: nothing was done. Anything else that is not a `2xx` the phone
could read (no answer, the wait run out, a `5xx`) **may have been done**, and the screen says that no answer
came, never that nothing was saved. So each of them has to be safe to press again: a rename is the same
rename, and a delete answered `404` is done.

A new PIN (row 23) goes again, the **same** PIN, until the server has said yes, and only then is it shown.
With another in its place the person would be told one PIN and have the other, should the first request
reach the server after the second. The PINs in an answer to row 25 that is lost are lost with it. The way on
is row 23 for each of those people; a `404` there says that the login was never made, and then it is row 25
for that one.

**One's own PIN** (row 23, `userId` one's own or left out; 22 Dec 2026). A phone left open on a table is not its
owner, so the PIN in use now goes with the new one, as `old`. In this order: not four digits, `400`; no `old`,
`400` "type the PIN you use now as well"; a PIN that nobody may have, `400` "choose a different PIN", which costs
no try; too many tries, `429` with `retryAfterSec`, on the sign-in's own counters, so five wrong ones close the
sign-in too; `old` not right, `403` "the PIN you use now is not right", and not `401`, which the app takes for
the end of the session. Done, the answer has a `token` made with the new PIN: every session of before has ended,
this one and those of the person's other phones. Of two changes at once the second is told that `old` is not
right. The same request again after a lost answer is a `401`, its session having ended: the phone finds out by
signing in with the new PIN. The first app sends no `old`, and is refused.

**A new login carries a `key`** (row 20): 16 to 64 characters the client draws at random, the same ones for
as long as the form is about the same login. The server works the login's id out of the person asking, the
key, the name and the role (an HMAC under its own secret; `u-` and sixteen hex digits, where a login made
without a key has six). So the same request again is the same login: answered as before, with the PIN typed
last, and with nothing written when that is the PIN it has. From somebody else, or for another name or
role, the same key is another request. A login deleted since stays deleted: `409`, and the client lets the
key go. The first app and v2's screens send no `key`, and for them the route is as it was.

**`503` from any route that needs the database**, with `Retry-After: 5`: every connection the container may
have was out for 20 seconds. Nothing was done. A phone keeps what it was sending and asks again as after
any `5xx`.

(Rows 1 and 3–45 are the 44; row 2 is the shell.) **No endpoint is added by v2.**
Every v2 need is served by `/pull`, `/push` and the existing account routes. A
slice that wants a 45th route escalates to the lead instead of adding one.

### 2.1 `GET /pull`

```
GET /pull?since=<int>&deviceId=<id>[&store=a,b][&defer=c,d]
→ 200 { records: [{store,id,data,updatedAt,rev}],
        maxRev: <int>, more: <bool>, tableMax: <int>,
        serverTime: <ms>, flags: [<string>], protocol: 1, hears: <bool> }
   Cache-Control: no-store
```

- `since` **must** be an integer. A non-integer raises uncaught in the handler and
  the connection drops — there is no 400 to handle.
- `store=` fetches only those; `defer=` skips those for now. Names must match
  `^[a-z][a-z0-9]{1,30}$`, ≤40 each. **Neither can widen what a role may see**, and
  asking for a store the role may not see returns nothing and leaves the cursor
  where it was.
- Paging: `ORDER BY rev`, `LIMIT 2000`, trimmed to ~2.5 MB **at a rev boundary**; a
  page never splits a rev group; if the first group alone is over budget it is sent
  whole. `MAX(rev)` is read **before** the page and the page clamped to it.
- `maxRev` is the cursor to store: the last rev actually sent, or the table maximum
  when the page did not fill. `more = cursor < maxrev`. `tableMax` is for progress
  only (`behind = tableMax - lastRev`).
- **A record withheld by redaction still advances the cursor.** Widening a role's
  entitlement therefore requires rewinding **both** client cursors (`lastRev` and
  `lastRevDeferred`), which is what `pullScope`/`SCOPE_V` exists for. §3.5.
- `flags` is the `FEATURE_FLAGS` env list; a flag is off unless named.
- `hears`, and `heard` on a record of the paired stores (§4.7), say which of the asker's
  own sendings the server has taken (§4.7, "One change, sent more than once").

### 2.2 `POST /push`

```
POST /push  { deviceId, records: [{store,id,data,updatedAt}] }   ≤1000 recs, ≤6 MiB
→ 200 { ok:true, applied:<int>, rejected:<int>,
        refused: [{store,id,reason, server?:{data,updatedAt}}],
        same?: [{store,id,updatedAt}],
        maxRev:<int> }
```

`same`, there only when it has an entry: a record that is the stored one but for a later
stamp of its own, with the stamp it is stored under, which the phone's row then takes
(§4.7, "Sent again").

Per record, in this order (do not reorder — each step depends on the one before):

1. `may_write(role, store)` — `SERVER_INGEST_ONLY` first, **owner included**, then
   the `WRITE_ROLES` allow-list; an unknown store is denied for every role except
   owner. Refusal reason: `role may not write this store`.
2. `id` is a string ≤200 chars with no `< > " ' \` &` or control characters; `data`
   is an object; `data[keyPath] == id` (`key` for `meta`, `rc` for `challans`, else
   `id`); `_redacted` copies are refused.
3. Server stamps from the token, overwriting the body: `_by`, `_byRole`,
   `_org="mahalaxmi"`, and `_createdBy`/`_createdRole` preserved from the first
   write. **v2 must tolerate these on read and never send them as truth.**
4. `updatedAt` clamped to now + 5 min.
5. `_guard_write` — may refuse, **or correct**. A corrected payload gets
   `updatedAt = max(upd+1, now)` so the author's own device pulls the correction.
6. **Write only if the row is new or `updatedAt` is strictly greater.** This is the
   step `LIVE-ISSUES.md` issue 1 lives in. §4 changes it.
7. Side effects: a `parts` qty change logs `stockmoves`; a `drivers` write syncs
   `disabledlogins`; a `gatechecks` record newly `awaiting` web-pushes
   owner/supervisor.

**New in v2 (§4).** Step 6 gains an else branch. A record that loses the comparison
is named in `refused` with `reason:"stale"` and, when it fits the byte cap, the
stored copy in `server`. It is **not** counted in `applied` and **is** counted in
`rejected`.

**A value of the wrong kind** in a field never fails the push. A job card whose `assignees` is not a list, and
a piece whose `history` is not one, are named in `refused` with the reason; where anything else is not the
list it should be, it counts as an empty one when lists are joined (§4.4), so the next good save puts it
right. The other records of the push land. (`test_odd_values.py`)

**Idempotency, per write.** Replaying an unchanged text record is harmless
(last-write-wins, equal timestamp does not apply). Replaying into an append-only
store (`ledger`, `dutylog`, `crewnotes`, and `fuel`/`def`/`audits`/`attendance` for
non-managers) is **refused today even though the first write landed** — a real gap
named in `04 §3.2`. **v2 closes it:** same store, same id, byte-identical payload
after server stamps are removed ⇒ `applied`, not `refused`. This is a server change
that also helps v1 (it only turns a refusal into a success) and it is slice B3. What
the server writes into a record as it lands is no difference either (§4.7, *sent again*).

---

## 3. The read boundary

> `LIVE-ISSUES.md` issue 2. `ux §4.3`: *"it is cosmetic unless the server changes."*
> This is the single largest item in stage 3.

### 3.1 What is wrong today, in one sentence

`redact_for` (`sync_server.py:3775`) names the stores it withholds and returns
**everything else to every authenticated role**, so a `conductor` token — which
holds **zero** capabilities in `PERMS` and reaches **zero** routes — can `/pull`
supplier bills, purchases, the vendor registry, parts, the stock ledger, job-card
costs, fuel, driver trip cash, challan liabilities, garage settings, all-staff
attendance, and gate checks with their selfies. Plus crew `emgPhone` and `refPhone`,
which are not in `_DRIVER_PRIVATE`.

### 3.2 The mechanism

One table, `STORE_READ_ROLES`, is the only place a read rule is written.

```python
# Deny by default. A store absent from this table is sent to NOBODY.
# `_never_for` and `redact_for` are both DERIVED from it; neither restates it.
STORE_READ_ROLES = { "<store>": frozenset({...roles...}), ... }
```

Derived, not duplicated:

- `_never_for(actor)` = every store whose read set does not contain the actor's
  role, **plus** every store in `OWN_ROWS_ONLY` is *kept* (it still needs reading;
  the per-record predicate narrows it in SQL, §3.4).
- `redact_for(actor, rec)` returns `None` when `role not in
  STORE_READ_ROLES[store]`, before anything else. The age window and the field
  redaction run after, unchanged in spirit.
- An **unknown** store is `None` for every role — the inverse of today. (A new
  store therefore reaches nobody until it is added to the table, which is the
  property that makes `nightlist` safe to add.)

The asymmetry that `_never_for`'s own docstring warns about still holds and is
preserved: naming one store too few in the SQL skip costs a little reading; naming
one too many means every device with that role silently never receives it. The
derivation removes the chance of the two disagreeing, which is the whole point.

### 3.3 The matrix

`v2` = what the v2 screens entitle a role to, derived from `ux §4.1`/`§4.2`.
`v1-compat` = extra roles kept **only** because a live v1 screen reads the store
(route lists from `02 §1`); every one is a row to delete at cutover and is the
owner's to approve early. `·` = same as `v2`.

| Store | v2 read roles | v1-compat adds | Why the compat row exists |
|---|---|---|---|
| `users` | all 8 | · | login roster, names everywhere |
| `meta` | all 8, money fields stripped below manager (§3.3a) | · | geofence + late cutoff for check-in |
| `buses` | all 8, `crewPhone` stripped below PII | · | bus picker on Me's "something is wrong with my bus" |
| `drivers` | owner, sup, crewmgr full; office stripped; **driver/conductor own row only** | · | — |
| `parts` | owner, sup, store, mechanic | · | mechanic reads Store |
| `jobcards` | owner, sup, store, mechanic | · | mechanic own-card narrowing is **deferred**, see §9 R3 |
| `ledger` | owner, sup, store | mechanic | v1 `store` route is in mechanic's 5; blanking its movement trail is a live regression |
| `purchases` | owner, sup, store | — | — |
| `vendors` | owner, sup, store | — | — |
| `audits` | owner, sup, store | — | unchanged from today |
| `stockmoves` | owner, sup, store | — | unchanged from today |
| `components` | owner, sup, store, crewmgr | — | — |
| `def` | owner, sup, store, crewmgr | — | — |
| `fuel` | owner, sup, store, crewmgr | — | — |
| `attendance` | owner, sup all rows; **every other role own rows only** | · | — |
| `usage` | **owner** all rows; every role own row only | supervisor | v1's `usage` route is a supervisor route; `ux §4.1 #5` and `§4.3` ask for owner-only |
| `incidents` | owner, sup, crewmgr, office | — | — |
| `driverreports` | owner, sup, store, mechanic all; **driver/conductor own only** | · | — |
| `routes` | owner, sup | — | screen dropped, data kept |
| `triplog` | owner, sup | driver (own rows) | v1 driver logs stop arrivals |
| `trips` | owner, sup | driver (own rows) | v1 driver's trip-cash card |
| `challans` | owner, sup | — | — |
| `breakdowns` | owner, sup | — | — |
| `gatepasses` | owner, sup, store | — | — |
| `gatechecks` | owner, sup, crewmgr | driver (own rows) | v1 driver's `gate` route — their **only** route |
| `dutylog` | owner, sup, crewmgr | — | today: all roles |
| `nightlist` | owner, sup, crewmgr | — | new (§5) |
| `gpsevents` | owner, sup | — | unchanged |
| `rbservices` | owner, sup, crewmgr, office | driver | v1 gate check's service picker |
| `rbreviews`, `rbcomplaints` | owner, sup, crewmgr; office with `pnr,tin,seats,fare,boardAt,doj,amount` stripped | — | unchanged |
| `rbassign`, `rbreviewai` | owner, sup, crewmgr, office | — | unchanged |
| `rbalias` | owner, sup, crewmgr, office | — | office displays traced reviews |
| `rbaliasai` | owner, sup, crewmgr | — | the name queue is `manageDrivers` |
| `itslookup` | owner, sup | — | carries a PNR; crewmgr loses it |
| `gateai` | owner, sup | — | unchanged |
| `coreai`, `reportai` | owner, sup, store | — | unchanged |
| `coachai` | owner, sup, crewmgr | — | crew read their own via `/my/coaching` |
| `crewnotes` | owner, sup, crewmgr, office | — | unchanged; **never reaches its subject** |
| `digest` | owner, sup | — | unchanged |
| `aimeta` | **nobody** | — | unchanged |
| `gpslive` | **nobody** | — | never was a client store |
| `odometerlogs` | **nobody** | — | not in any client's `STORES`; was being sent to PII roles and discarded |
| `waconv` | **nobody** | — | keyed by a crew member's phone number |

**What closes immediately, with zero v1 risk.** `conductor` reaches zero routes in
v1, so after this table a conductor token receives exactly `users`, `meta`, `buses`
(no `crewPhone`), its own `drivers` row, its own `attendance`, its own
`driverreports` and its own `usage` row. The headline of issue 2 is gone the day
this lands. `mechanic`, `office` and `crewmanager` lose most of the financial
stores on the same day — `crewmanager` stops receiving supplier bills and the stock
ledger, `office` stops receiving the entire workshop and money side, `mechanic`
stops receiving purchases, vendors, fuel, trips, challans and gate selfies.

**What does not close until the owner says so.** Six `v1-compat` rows. Each is one
line in one table; §9 hands over the list and what each role stops being able to
see on its v1 screens.

#### 3.3a Field redaction (second layer, after the store check)

| Applies to | Fields removed | For | Change |
|---|---|---|---|
| `drivers` (not own row) | `phone, altPhone, address, dob, bloodGroup, license, docs, salaryMonthly` **+ `emgPhone`, `emgName`, `emgRelation`, `refPhone`, `refName`**, and any field whose name begins `docs.` | roles below PII | **`emg*`/`ref*` added** — `LIVE-ISSUES.md` 2, `03 §9.26`, Q11; `docs.` added 22 Dec 2026 (§12) |
| `buses` | `crewPhone` | roles below PII | unchanged |
| `odometerlogs` | — | — | store now reaches nobody |
| `rbreviews`, `rbcomplaints` | `pnr, tin, seats, fare, boardAt, doj, amount` | `office` | unchanged |
| `meta` (`garage`) | `labourRate, latePenalty, lateGraceDays, latePenaltyCap, dailyRevenue` | roles below manager | **new** — one row currently hands the labour rate and daily revenue to every login |

Any record that lost a field carries `_redacted:true`, is never pushed back by the
client, and is refused by `/push` if it is. A full copy replaces a redacted one at
an **equal** timestamp (the un-redaction exception in `pullapply`).

### 3.4 Per-record ownership, in SQL not after it

Four stores are "own rows only" for some roles. These **must not** be filtered
after the page is read: `attendance` alone grows ~100 people × 2 × 365 rows a year,
and handing a driver's phone the whole table to drop 99% of it recreates exactly
the bug `_never_for` was written to cure — a new device spending its first sync on
pages that redaction empties.

```python
OWN_ROWS_ONLY = { "attendance":    ("userId",  <roles restricted>),
                  "usage":         ("userId",  ...),
                  "drivers":       ("userId",  ...),
                  "driverreports": ("_createdBy", ...),
                  "trips":         ("driverId", ...),
                  "triplog":       (<own bus>, ...),
                  "gatechecks":    ("userId",  ...) }
```

`pull()` adds a dialect-aware predicate to **both** of its statements (the bound
read and the page read — they must use the same filter or completing a rev group
readmits an excluded row). Postgres `(data::jsonb->>'<field>') = %s`, SQLite
`json_extract(data,'$.<field>') = ?`. `redact_for` enforces the same predicate as
the backstop, derived from the same map. `triplog`'s "own bus" needs the actor's
crew record, so it falls back to post-filtering with the store still in the page —
named as a known cost, not hidden.

### 3.5 Rewinding the cursor when entitlement changes

Narrowing is safe. **Widening is not**, because a record withheld by redaction
still advanced the cursor. So:

- `pullScope` gains `:v3`. Any login whose stored scope marker differs rewinds
  **both** `lastRev` and `lastRevDeferred` to 0. Both, together, always — rewinding
  one leaves the stores gained as the only ones not re-read (`03 §9.3`, `§9.4`).
- Switching user on a shared phone must **not** rewind. It is a marker, not a role
  flag.

### 3.6 The test that makes this real

`test_readscope.py`, extending `test_pullscope.py`'s pattern rather than restating
rules (the brief's instruction, and the existing file's own design):

1. For **all 8 roles × all 45 store names**: if the role is not in
   `STORE_READ_ROLES[store]`, `redact_for` returns `None` **and** the store is in
   `_never_for`. Both directions, every pair — 360 assertions.
2. The sweep list of store names is spelled out, not imported, so adding a store
   and forgetting it shows up as a gap rather than as silence (this is why
   `test_pullscope.py` does the same).
3. End to end: seed one record per store plus a wall of GPS events, drain `/pull`
   for each role, and assert the received set **equals** the entitled set — not
   merely that nothing extra arrived, which a scoping bug would also satisfy.
4. Named regressions, each its own check, each failing today:
   a conductor receives no `purchases`, no `ledger`, no `jobcards`, no `fuel`, no
   `trips`, no `challans`, no `meta.labourRate`, no `gatechecks`, no other
   person's `attendance`; a mechanic receives no `purchases`/`vendors`; an office
   login receives no `jobcards`/`ledger`; a crewmanager receives no
   `purchases`/`ledger`; `emgPhone` and `refPhone` are absent from every non-PII
   role's `drivers` records.
5. Per-record: role × store in `OWN_ROWS_ONLY` receives its own row and not a
   colleague's, **and the page it arrives in is not empty** (the scoping, not just
   the redaction).
6. The v1-compat rows are asserted **present**, each named with the v1 route that
   needs it. Deleting a compat row must be a deliberate edit in two places, so
   nobody removes one by accident mid-build.

Every Python test here pops `DATABASE_URL`/`TURSO_URL`/`TURSO_DATABASE_URL` and
points `DB_PATH` at a tempfile, exactly as the existing 38 do. No test touches
production.

---

## 4. The silent write loss, and the clock it depends on

> `LIVE-ISSUES.md` issue 1. `DECISIONS.md §14`: v2 starts from the same code, so
> **v2 starts with the same bug**, and fixing it is a stage-3 slice.

### 4.0 The correction that reshaped this whole section

The first version of this contract fixed the drop by naming it in `refused` and
having the client re-apply its change on top. That is still the fallback, and it is
still needed — but it was the wrong *primary* answer, and the stage-2 Job card
designer caught why before anything was built: **`updatedAt` is stamped by the
pushing device's clock, and it is the same clock the bug depends on.**

```python
if row is None or upd > (row[0] or 0):   # upd comes from the phone
```

- A phone set **forward** wins every comparison. Its writes always land, everybody
  else's are dropped — silently today, and under a naive fix with a prompt blaming
  the wrong person.
- A phone set **back** loses every comparison. Its user is asked to confirm an
  overwrite on *every save*, learns the dialog means nothing, and clicks through. A
  confirmation people have been trained to dismiss is worse than none, because it
  launders data loss into consent.

So this section is now built on one rule:

> **No screen ever asks a person to adjudicate a clock.** There is no "Overwrite?",
> no "this changed on another device — keep mine or theirs?", no timestamp shown as
> a tie-break. A conflict a person must see is a **named refusal with a reason and
> a Retry**, nothing else. Both stage-2 designers have already written their screens
> that way and this contract does not require them to change.

And on one consequence: wherever ordering is genuinely needed, it comes from
**server-issued** facts — `rev`, server time, `_by` from the token — never from
`data.updatedAt`. The server already clamps future skew (`MAX_FUTURE_SKEW_MS`, 5
min) and already marks a suspicious clock (`attendance.atUnverified` when a stated
time is >10 min before receipt). Those are the signals to use; `updatedAt` is not
one.

### 4.1 The four strategies, and the fifth honest answer

Every store gets exactly one of these. §4.4 assigns them.

| | Strategy | When it applies | What it costs |
|---|---|---|---|
| **F** | **Field-level merge, by domain rule** | The fields are independent, so there is no ordering question to answer. The server merges and **re-stamps** — nothing is dropped and no clock is consulted. | A domain rule per store that is decidable without knowing intent. `_merge_parts_used` already is one: *"a missing line is a stale device, not a removal, because the stock already left the store."* |
| **S** | **Server-ordered sequencing** | A real conflict exists on one value, and the server can order the two writes from something it issued itself. | Only works where the server can see which value changed. |
| **A** | **Append-only** | The data allows restructuring so no two writers ever touch one row. `stockmoves` already demonstrates it in this codebase, as do `ledger`, `dutylog` and `crewnotes`. | Costs a shape, not a mechanism — and it is the only strategy with no conflict at all. |
| **R** | **Named refusal** | The residual: a genuine same-value collision that no domain rule decides. The server names it in `refused` with a distinct reason; the client re-reads the server's copy, re-applies, and after a bounded number of rounds surfaces it with a reason and a Retry. | Visible to a person — which is the point. Never a dialog. |
| **—** | **"Last write wins and somebody loses data"** | Nowhere this contract can honestly claim otherwise. | Said in those words, in §4.4, rather than left looking solved. |

### 4.2 Why **F** is the primary answer, and why it needs no new mechanism

The server already has the machine for this, and it is already live for one field.
`push()` step 5 runs `_guard_write`, which *"does not only accept or refuse: it
**corrects**"* — and step 5's own comment explains the rest:

> A changed payload gets a later timestamp so its author sees it too.
> `upd = max(upd + 1, now_ms())`

A payload corrected by `_guard_write` is **re-stamped above the stored row**, so
step 6's comparison cannot drop it. That is why `partsUsed` has never been lost to
staleness while the rest of the card has. **Extending the merge is therefore the
whole fix for every F store, and it changes the ordering condition not at all.**

Three things follow, and they are the reason this is better than what I published
first:

1. **Nothing is dropped and nothing is surfaced** for an F store. Two people on one
   job card touching different fields is the ordinary case, and *losing the whole
   record over one collision is the actual defect* — not the absence of a prompt.
2. **The client-side three-way merge mostly disappears.** It is needed only for R
   stores, and for those the honest client behaviour is re-read, re-apply, then
   surface — not a reconstruction from a base snapshot. The `outboxbase` store
   shrinks to the R stores and the merge classes collapse into the table below.
   This also retires the riskiest claim in the first draft of this contract (that a
   base snapshot is bounded by what the user edited — false for a job card photo
   array with a failed upload riding inline).
3. **It helps v1 too, in the direction of losing less.** Named as a behaviour
   change in §9(f), because it is one: a v1 push that loses the comparison today
   would be merged instead. It adds no new refusal and removes no data. The owner
   can veto it; nothing else in stage 3 depends on it.

### 4.3 What the server does, in order

`sync_server.py:3495` today, with **no else branch**:

```python
if row is None or upd > (row[0] or 0):
    ...
    applied += 1
# ← the record falls off the end of the loop and the response says 200
```

v2's server:

1. **`_guard_write` merges** per the F rule for that store (§4.4) and the payload is
   re-stamped by the existing `max(upd+1, now)` line. The record applies. **This is
   the path almost every write takes.**
2. If no F rule decides it, the else branch fires:

```python
else:
    rejected += 1
    entry = {"store": store, "id": rid, "reason": "stale"}
    if <stored copy under STALE_COPY_MAX_BYTES>:
        entry["server"] = {"data": <stored data>, "updatedAt": row[0], "rev": row[1]}
    refused.append(entry)
```

- `reason` is the literal string `"stale"`, distinct from every existing refusal
  reason (all of which are prose sentences). v2's client switches on it; v1, which
  is not changed, treats it as a refusal and quarantines — **strictly better than
  today**, where v1 loses the record silently and says it sent. That is the one way
  this fix touches v1's behaviour and it is an improvement.
- `rev` is returned beside the copy because it is the one ordering fact the client
  can trust. It is **not** used as a count or assumed unique (`03 §9.20`: the cursor
  136,050 already exceeds the row count 81,680; and issue 3's collision window is
  real). It is used only as "the server issued this after that".
- `server` is omitted above `STALE_COPY_MAX_BYTES` (256 KiB, env-overridable) so one
  stale job card with inline photos cannot become a 6 MiB response.
- **Idempotent replay** (§2.2) is checked before any of this: same store, same id,
  payload byte-identical after server stamps ⇒ `applied`. A retry into an
  append-only store after a lost response stops being a refusal.

### 4.4 Per store: the strategy, and the rule

| Store | | The rule, stated so a builder cannot interpret it two ways |
|---|---|---|
| `jobcards` | **F** + R | Arrays union **by element id**, never replaced: `partRequests` (`pr-…`), `coreReturns` (`cr-…`), `busMoves` (by `at`+`by`), `beforePhotos`/`afterPhotos` (by URL string). `partsUsed` keeps the existing `_merge_parts_used` untouched. Scalars written by exactly one role resolve by **non-null wins, then larger**: `startAt`, `completeAt` (mechanic only — `DECISIONS.md §6`), `labourHours`, `odometer`, `enterAt`, `outAt`. Sign-off (`closedBy, closedAt, verifiedBy, verifiedAt`) and a mechanic's `assignees`/`assignedTo` are server-truth and are never taken from the body — unchanged. **R only** for `problem`, `priority`, `remark`, `notes`, `status` — free text and state two people genuinely can disagree on. With `base` and `touched` (§4.7) none of these is refused as stale: every field the edit did not change keeps the stored value, and an R field it changed takes the later arrival's value. This is safe *because* v2 divides the card's fields between people (`ux §6`); the division is not relaxed by the merge getting better. **A job sent back** (25 Dec 2026; `saathi-next-follow-up-ui.md` section 1). `reworks` and `reworkCount` are the server's: whatever is sent, the stored ones stand, but for this move. The owner or a supervisor takes a card from done or verified to a status that is neither, with an entry `{id, reason}` the card does not have: the server takes those two, writes the rest from the stored card and the token (`at`, `by`, `from`, `crew`, `after`, `labourHours`, `closedAt`, `closedBy`, `verifiedAt`, `verifiedBy`, `startAt`, `completeAt`, `outAt`), adds one to the count and empties the closing, the sign-off and the times. Without a reason: "sending a job back needs a reason". A larger `reworkCount` without an entry (the first app's button) does the same with no reason. An entry the card has already, or one about a closing that was sent back already, moves nothing and the closing stays; so does such a move from done by another role, and a closing or sign-off the job was sent back from that arrives late. A start, finish or out equal to one in an entry is emptied. A real closing after that, not of an outside job, needs more after photos than the last entry's `after`: "a job sent back needs new after photos to close". **Which repair a copy is about** is how often it says the job was sent back, the larger of `reworkCount` and the entries, and no clock. Lower than the stored card's: `status`, the closing, the sign-off and the times stay as stored, the rest lands, and a photo that comes raises the last entry's `after`. Higher, from the owner or a supervisor: the entries the server lacks are added, the first about the stored closing, a later one about the phone's own, and what the phone did since is taken, named or not, a closing judged as a new one. The same: as above. A second closing that arrives late on a closed card changes nothing of the first. |
| `parts` | **A line moves the count** | **From a phone that says `"lines": 1` beside a part or a stock line (§4.7), `qty` goes by the `ledger` and not by the part** (22 Dec 2026; `saathi-next-small-rules-ui.md` 6.1). A line stored for the first time moves its part once, whether the part is in that push or not; one that is here already moves nothing. A line with `counted`, the number a shelf count found, sets the count: that number, and on it every line the book has of the part whose time is later. Its time stays on the part (`countedAt`), and no line or count from before it moves anything. A line's time is its record's stamp: that is the moment it was saved by the server's clock, as the phone last heard it, and v2/db.js `putMany` puts it after the copy of the part the line was made on. So what is handed out after a count the phone had heard of is after it, whatever that phone's clock says; `at` is that clock as it stands, and is read only of a record without a stamp (25 Dec 2026). The `qty` a phone sends of a part that is here is not read; where it is another one, the part is stored above both stamps, so that the phone takes the right one. A part that comes with lines of its own is never `stale`: what else an older one says is left, the answer is `applied` (a delete is told). A part that is not here, or is deleted, is not moved: it is stored as sent, its lines in it, and `madeAt`, the stamp it was made with, tells a line of its maker's from before that when it comes alone: both apps list the lines of a delivery before its parts, in one write, so none of them is stamped later than the part. **The price goes by the lines too** (25 Dec 2026): a delivery's line has `rate`, what each cost, 0 when nobody typed it, and the average is worked out here on the count and price the part has at that moment, as the apps do it on what they knew; the `unitCost` a phone sends of a part that is here is not read. Only of a line that came in with neither `rate` nor `unitCost`, one saved before the update, is the part's own price taken as before. **A phone without the mark that counts a shelf** says when only in the `audits` record beside it: a line of the part from before that time, arriving after, moves nothing. Not where that count was refused as `stale`: the record of the count keeps those parts as `untaken`, the server's own field, and such a line counts; nor a line of the person who counted. A count saved before the update and sent after it has its number in that record alone, and is read from there. `stockmoves` and the change log get each count so moved, in the name of who sent the lines. `countedAt` and `madeAt` are the server's own, as `wholeAt` is. **From a phone without the mark, last write wins and somebody's decrement is lost, as before:** nothing decides between two counts, `stockmoves.justified=false` is what exposes it, and its whole count from before a line moved the part is `stale`. **`reorderLevel` has a time of its own, `levelAt`** (22 Dec 2026): when that was set. v2/db.js `put(store, obj, 'levelAt')` gives it the save's own stamp when the level is all the device still has to send of the part, and one just behind it when an earlier change waits too. A level set again before the first was answered is still that alone, and so is one set on the server's copy that has taken the place of a refused change. At the stamp, the server takes the level and leaves everything else as it has it, the count first of all; behind it, the part is judged whole as ever. Whatever else is saved, a level set later than the one it carries stands. Of two levels the later stands, and the earlier one is `stale`. **A level says nothing of the count, so it makes no count stale.** Where the record's stamp was lifted above that of the last whole write, the server keeps the latter beside it (`wholeAt`, its own field: what a phone has there is not read), and the next whole write is judged by that. So an issue made with no signal before somebody set a level is taken when it comes, with the level left as it is; one older than the last count is `stale` as ever, and so is a delete older than the level. **A deleted part stays deleted** (25 Dec 2026): a write that does not say `_deleted: false` is refused, "this part was deleted, so the change to it was not saved", and the stock line that came with it is kept. |
| `ledger`, `crewnotes`, `dutylog`, `stockmoves` | **A** | No conflict possible. A replay is now success (§2.2) rather than a refusal. A second `dl-base-<crewId>` is already a server no-op. |
| `audits`, `fuel`, `def` | **A** for non-managers (already enforced), **F** for managers and, for a fill, the crew manager | Independent scalar fields; `lines` union by `partId`. `fuel` and `def` travel with `base` and `touched` (§4.7) since the calendar puts old fills right. Nobody changes a fill's `by` or `loggedAt`: the stored ones are kept, and a fill without a `loggedAt` (from before 7 Dec) is given its old `at` when its day is moved, once. **A removed fill stays removed** until the owner, a supervisor or the crew manager puts it back: `_deleted: false`, named in `touched`. A write that names nothing puts none back: the older apps have no way to, and a fill that was put back once carries that value ever after. Any other change of it is refused, `this fill was removed, so the change to it was not saved`, whether its phone knew of the removal or not. The same fill sent again, or removed on a second phone too, is `applied` and changes nothing. **A removal, and a putting back, change nothing else of the fill** (25 Dec 2026): every other field keeps the stored value, whichever copy either was made on, and a slow clock does not make either stale. Sent again after the record has had it (`sending`, §4.7), either is `applied` and changes nothing, also where somebody has undone it since. **The whole copy an older app sends**, with no `touched`, is `stale` where it is not newer than the record, and, unless it is a removal, where its `at` or its `busId` is not the record's: that app changes neither, so its copy is from before the fill was moved. |
| `attendance` | **A** for non-managers (already enforced), **F** for managers | `userId`, `receivedAt`, `atUnverified` are server-truth. **Use `atUnverified`** — it is already the server's verdict on a suspicious clock; do not re-derive one. |
| `purchases` | **F**, narrowed | **A bill is marked paid by the owner and the supervisors** (`MARK_PAID_ROLES`; the owner's answer of 22 Dec 2026). A storekeeper enters a bill and changes nothing on it after that: a write that differs only in `paymentStatus, paidAt, paidBy` is refused, "only the owner or a supervisor marks a bill as paid", any other, "a bill cannot be changed after it is entered". A new bill of theirs is stored as `pending` with `paidAt` and `paidBy` null, whatever it says, and stamped above what they sent, so their phone hears it. With `base` and `touched` (§4.7) the change is judged and not the copy it was made on: a "paid" from before the owner corrected the amount lands beside the correction. `lines` union by `partId`. **A bill of a supplier that was folded is the first one's** (25 Dec 2026; the row `vendors`, a new one): `vendorId` is set to it as the bill comes, stamped above what was sent, and bills that are here already are stored again with it when the supplier is folded. |
| `buses` | **F** | The high-traffic store: odometer arrives from a fuel fill, a job card, the WhatsApp capture and document edits. `odometer`, `odometerAt`, `lastServiceOdo` merge as **max** — *a lower reading is never the newer truth*, which is a domain rule and needs no clock. **Only the owner puts these three down** (`ODOMETER_ROLES`; the owner's answer of 22 Dec 2026): on the latest copy as W2 has it (§4.7), and on any copy with `odoFix: { was, svcWas, at }` named in `touched`, the reading and the last service that were wrong and when. `odoFix.was`, or one of the numbers in its list `wasBefore`, equal to the stored `odometer`: the three stand as sent (`wasBefore` has what corrections still waiting on that phone had replaced: put right twice with no signal, `was` is a number the server never had). Not equal: refused, "the reading of this bus changed after it was opened". `odoFix` named by anybody else: refused, "only the owner corrects the odometer of a bus". The same `odoFix` again is no change any more. A supervisor's lower reading goes back to the stored one and the rest of their save lands. Every number so put down is kept in `odoWrong: { odometer: [], lastServiceOdo: [] }`, the server's own field: a record without `base` and `touched` that brings one of them again does not raise the reading to it, though it was the one before the last, and cannot change `odoFix`. **A last service above every reading of the bus was mistyped**: the next service named in `touched`, of the same day or later, stands though its reading is lower, whoever logs it (25 Dec 2026). `docs` union by `(type, number)`. `photos` union by URL. **R** for `regNo`, `company`, `model`, `chassis`, `engine`. |
| `drivers` | **F** + R | `docs` merge by document key; scalar profile fields independent. **R** for `busId`/`driverSlot` — a seat change is single-owner and a real collision; with `base` and `touched` (§4.7) every field the edit did not change keeps the stored value, these included. A `_redacted` copy is never pushed, so a non-PII device can never merge away a field it cannot see. **A departure stands against a copy from before it** (review of 18 Dec, R2-1): a write that says active for a record stored left or archived, with no new `rejoinedAt` (every way back stamps one), keeps the stored `status`, `leftAt`, `leftReasonKey`, `leftNote`, `leftReason`, `rehire` and `archivedAt` on an old copy sent with `base` and `touched`, even when `touched` names `status` (§4.7), and without them is refused `"stale"` when stamped older than the stored row, rather than made a correction by what the merge carried in. |
| `meta` (`garage`) | **F** | One row, rewritten whole from each editor's cache today. Every setting is an independent field, so field merge is the entire value here: two people changing the labour rate and the late cutoff stop overwriting each other. **An Inbox row put away** (25 Dec 2026; section 2 of the same plan) is its own row, `away:` and the Inbox row's id, which only the owner and the supervisors write and receive, and nobody once its `at` is 8 days old. The phone sends `state` (`away` or `back`), a `tap` new for each press, `row` and `was`; the server reads `kind` from the key, sets `at`, `by`, `until` (seven days) and keeps the last ten `taps`. A `tap` it has had leaves the stored row. Refused: "a gate check or a driver's report cannot be put away" (kinds `gateDecide`, `unsafe`), "an Inbox row is brought back, not deleted". |
| `users` | server-truth | Only `name` is client-written; `lastLoginAt` replaces the whole record on login (`03 §9.27`). `name` merges, nothing else. On Postgres a sign-in waits at most `LOGIN_STAMP_WAIT_MS` (100 ms) for the locks a rev needs; past that it is answered without the roster stamp, which the next sign-in writes, and the `users` table's `last_login` has the time either way (review of 18 Dec, R2-3). |
| `trips` | **F** + R | `expenses` union by element id. For a driver an expense already claimed cannot be changed or removed, bus, allowance and start are frozen, and a closed trip is refused. For the owner and a supervisor **a closed trip stays as it was closed** (22 Dec 2026): lines whose id is not on it are added at its end, whenever they arrive, and nothing else of a later push is taken, `status` included. `closedBy` is the server's: whoever's push closed it. |
| `triplog` | **A** | One arrival per stop per bus per day; never edited. |
| `components` | **F** | `history` union by element — append-only in effect. `state` is **R**. |
| `gatechecks` | **F** + R | `items` merge **per item key**, with the `_merge_parts_used` domain rule applied: *an item absent from the incoming write is a stale device, not an un-tick*, so it is restored from the stored copy. An item present in both with different content is **R** — rare by construction, since the gate round is one person with one phone (`DECISIONS.md §12`). `GATE_FIXED`, `releasedAt`, `sentAt`, `decision.*`, `failedBefore`, `pastDecisions` stay server-accumulated, whatever the phone of the one who ran the check sends. A go or a hold counts for one sending of the check, named by its `sentAt` (§4.7). A held check is gone over again as `open`: the app writes that status with the first answer changed, the decision left on it, and an answer on a check that still says `held` is refused. |
| `driverreports` | **F**, narrowed | A reporter may only move `status` to `cancelled` while open and unlinked; that is the whole surface. Their report sent again as they filed it, after it was answered, is taken in silence and stores nothing. **A job card made from a report before its reporter took it back answers it all the same** (25 Dec 2026): a manager's `addressed` with a `jobId`, older than the stored `cancelled` without one, is stored as that report with `status`, `jobId` and `resolvedAt` from the write, stamped above both. No other older copy of a report is taken in for what the merge carried into it: it is `stale`. `unsafe`, the reporter's tick that the bus is not safe to drive, is kept only when it is `true`, and alerts the people who decide (row 32 of §2). |
| `incidents`, `breakdowns`, `vendors`, `gatepasses` | **F** | Independent fields; `gatepasses` return fields are single-owner. `breakdowns` and `vendors` travel with `base` and `touched` (§4.7), the other two judged whole (§4.3). |
| `vendors`, a new one | **F** | **The same new supplier typed on two phones is one** (22 Dec 2026). A live supplier without `extId` whose id is not here, or is here as folded, and whose name (trimmed, inner spaces as one, lower case) is that of a live supplier, is stored as `{ id, name, _deleted: true, sameAs: <the id of the first> }`, above the stamp it came with; the answer is `applied`. **Two with two tax numbers are two shops**: when both have a `gstin` and they differ (capitals and spaces aside), neither is folded into the other. Of several live ones the one with the same `gstin` is the first, else the oldest by `createdAt`. `phone`, `gstin`, `city`, `email`, `category` and `notes` that the first lacks are filled in from it; what the first has stays, and what the second says otherwise is added to the end of the first one's `notes`, once. Its bills go to the first (the row `purchases`). Two that are both here already stay two. One that was folded stays so for as long as its phone calls it what it did, whatever tax number that phone gives it before it has heard and whatever the first is called by then: as a shop of its own it would have none of its bills (25 Dec 2026). `sameAs` is the server's word; it goes when such a record comes back under another name, and stays when it comes back deleted. |
| `routes` | **F** | `stops` union by stop `id`, less those in `stopsRemoved: [{id, removedAt, removedBy}]`, a list that only grows (22 Dec: a stop left out is one the phone has not heard of, so a removal has to be said). The server keeps the list for a phone that does not send it, and `removedBy` is its word. An older copy that takes a stop off or brings a new one gets just that onto the stored route. A route is deleted only with its last stop, so the stops on a deleted one count as taken off, and the route goes on when another phone has added one. Not covered: the old app's removal of any stop but the last is still only the shorter list, and comes back. |
| `usage` | **F** | `screens`, `acts` and `taps` keep the **higher number**, key by key, and are never added: the row on a device is a running total and is sent whole each time, so adding would count it again at every push. `slow` keeps the worse `worstMs`; `firstAt` min, `lastAt` max. That has no order and no clock, so **a row is never refused `stale`** (25 Dec 2026): of a person's two devices the one whose sending comes second is stored with what it adds, whatever its stamp. |
| `nightlist` | **S** | Per-bus entries, ordered by **server time**: `_guard_write` stamps each changed entry's `at` from the server and its `by` from the token, exactly as `attendance.receivedAt`, `dutylog.by` and `gatechecks.decision.at` are stamped today. So per-bus last-write-wins is **server-ordered, not clock-ordered**, and a phone with a wrong clock cannot win or lose a tick. The store is new, so there is no v1 copy to keep compatible — it is immune by construction, which is the advantage of adding a store rather than a field. §5. |
| `challans`, `gpsevents`, `gpslive`, `odometerlogs`, `waconv`, `itslookup`, `rb*` ingest, all `*ai`, `digest`, `aimeta` | — | Server-written; no client pushes them, so staleness cannot arise. |
| `rbalias` | **F** | A person's write clears the AI's `auto/reason/evidence`; `history` is server-accumulated. |

**What goes in one push, and how long it is waited for** (22 Dec 2026; the client's rule,
the server has no part in it). The records that wait go in the order they were first saved,
at most 250 of them or 1.5 MB. A push that has no answer after 15 seconds is given up on, and
the next one holds a quarter of its bytes, down to one record. After a push that was answered
the next may hold as much as the line has shown it carries in half that time, so a good line
is back to full pushes in two or three. One record bigger than that is given longer in the same
proportion, at most a minute and the time its bytes need at 2 KB a second: a small one a
minute, a megabyte nine.

- A push given up on may have been taken. Its records go again as they were, in smaller
  pushes, and are `applied` (§2.2).
- **A part's count and the stock lines waiting with it are never in two pushes**, whatever
  was saved between them: a changed `parts.qty` is accounted for (`stockmoves.justified`)
  only by the `ledger` rows stored in the same push. A client that sends them apart shows the
  owner a shortage that is none.

**An answer is waited for to its last byte** (22 Dec 2026; the client's rule). `/push`,
`/pull` and `/roster` are given up on when nothing of the answer has come for 25 seconds
(for a push, 15 or more until it begins, as above). A page that keeps coming is let finish,
however long it takes: it may hold 2.5 MB. A push whose answer stopped half way settles
nothing, and its records go again (§2.2). The sign-in and the login calls have one limit for
the whole of it. A push or a page that is still out when another person signs in on the
device is called off: nothing of it is kept, and what was in it stays on its owner's list.

### 4.5 What the client does (`v2/sync.js` only — v1's `sync.js` is not touched)

Today, `v2/sync.js:850` clears the whole batch under `// everything else landed`.
That comment is false for a staleness drop. Make it true:

- `reason === 'stale'` is **not** a refusal. Take `server.data`, re-apply this
  device's change, stamp `updatedAt = max(server.updatedAt + 1, Sync.now())` — the
  `+1` because the server compares **strictly** greater and an equal timestamp
  loses silently, which is the bug — write with `putRaw`, **keep the key in the
  outbox**, push on the next tick.
- `server` omitted (over the cap) ⇒ defer the key one tick and let the next `/pull`
  deliver the copy, inside the same retry budget.
- `STALE_RETRIES = 2` rounds, then quarantine with `reason:"stale-unresolved"` and
  surface through the existing `cbRefused` path with a reason and a Retry. **Never
  an unbounded loop, and never a dialog.** This is `ux §7` measure 7: *every one
  surfaced, with a reason and a retry.*
- Every other reason quarantines exactly as today. That path was fixed deliberately
  and its comment says why; do not regress it. For `meta`, one row of many settings, the entry in `Sync.refused()` also
  has `fields`: the names of those this device had changed, no values. For every other store it is `null`.

Because the server now merges the F stores, this client path carries only the R
cases — a much smaller surface than the first draft of this contract assumed.

### 4.6 The tests

`test_pushstale.py`: a losing push on an **R** field is in `refused` with
`reason:"stale"`, counted in `rejected`, not in `applied`, carries `server` under
the cap and omits it over; an identical replay into `ledger`, `dutylog` and
`crewnotes` returns `applied`.
`test_guardmerge.py`: for every **F** store, a stale push whose fields do not
collide **applies** and the stored record holds both devices' changes — and the
re-stamp means the author's own device pulls the merged copy. `buses.odometer`
merges as max **even when the newer write carries the lower reading**, which is
the clock-independence proof.
`test_v2_stale.js`: the client treats `"stale"` as re-apply, not quarantine;
stamps `server.updatedAt + 1`; quarantines with `stale-unresolved` after exactly 2
rounds; and **contains no confirmation path at all** — asserted by grepping the
module for a confirm/overwrite affordance, so a future builder cannot add one
quietly.

Break the else branch and `test_pushstale.py` goes red. Break a merge rule and
`test_guardmerge.py` goes red. Add a dialog and `test_v2_stale.js` goes red.

### 4.7 What an edit started from: `base` and `touched` (server bug D2, Dec 2026)

> Server-bugs report of 17 Dec, D2 and W2; review of 18 Dec, R2-2. Revised a third
> time on 19 Dec; the server half and the sync lane's client half are built against it.
> Amended on 22 Dec: a go or a hold on a gate check, a push sent again, and which
> sending of a change a push is. On 23 Dec: the stores of the insurance tracker, a
> bus's papers one by one, and a store the build before did not have.

§4.3's comparison misses the commonest loss. A phone pushes the **whole record**,
and its edit can be newer than a change its copy predates: the supervisor closed a
card, a mechanic's offline phone synced a note, and the card was open again, still
naming the supervisor as its closer. Where a guard or the merge had changed the
payload, §4.2's re-stamp applied the phone's old values even when its stamp lost.

**The wire.** A record of `jobcards`, `buses`, `drivers`, `components` or
`gatechecks`, since 22 Dec 2026 of `breakdowns`, `vendors` or `purchases`, and since
23 Dec of `policies`, `claims`, `meta`, `fuel` or `def` (the **paired stores**), may carry, beside `data`, a top-level `base` — a non-negative
integer, the server `updatedAt` of the copy the change started from — and `touched`,
the list of **top-level fields** where the record differs from that copy, possibly
empty. The two always travel together, and neither is ever stored. The server's stamps
(`updatedAt`, `_by`, `_byRole`, `_org`, `_createdBy`, `_createdRole`) are ignored if
listed. A field over 16 KB may be held on the phone as a hash and listed whenever it
may have changed. A phone with an older snapshot sends neither, and none sends a
`base` more than `FUTURE_MS` (five minutes) ahead of the server's clock.

**A record made on the phone** started from nothing. It goes the first time with
`base` 0 and every field it has, and after that, until an answer comes, with `base` 0
and the fields changed since that first sending. The server may have it without the
phone knowing, the answer lost: a server without the row takes the record whole
whatever `touched` names, as it takes any new one, and one with the row keeps what
others have written on it since. Naming every field each time, a card sent again hours
after the office had put a mechanic on it and closed it went back to an open card with
nobody on it (the seams' check, 22 Dec). A field with nothing in it (`null`, `""`, an
empty list or object) is not named: nobody typed it, and where the id says what the record
is, somebody else may have made the same one. A policy's id is its bus and its last day:
a document put on it from a phone that did not have the record yet made one with no
premium, and took the premium off the one everybody else had (23 Dec).

A gate check starts `open`. Run with no signal, the push of its start lost too, it comes
for the first time as `awaiting` or `released`: that is its start and that step, judged
by the rules of both and stamped (`sentAt`, `releasedAt`) as it lands, as two pushes
would have been. Refused for not being open, it was refused at every Retry, and its ten
answers had to be given again (22 Dec). One that comes for the first time as decided, or
with a decision on it, is still refused.

**A job sent back and an Inbox row put away, sent again (25 Dec 2026).** The same send-back twice counts once: by its
`sending`, and without one by the entry's id. Two people send one job back: the second finds it open, and the first
entry stands on both phones with both reasons in it, `"<the first> / <name>: <the second>"`, the same words once, up to
1,000 characters. The same press on an Inbox row is known by its `tap`, so the seven days do not start
again (§4.4 `jobcards`, `meta`). A pull puts none of `status`, the closing, the sign-off, the times and the entries back on
a job card that was sent back more often than the copy on the device (`gateSteps` in `v2/pullapply.js`): they are of the
repair before.

**The paired path.** When `base` is such an integer, `touched` a list of strings,
the record is not a delete and the stored row exists and is not deleted: after the
replay check (§2.2, which still compares what the device sent) and **before**
`_guard_write`, every top-level field `touched` does not name is set to the stored
row's value, or removed where the stored row has none — all but the server's stamps,
`_redacted`, `_deleted` and what only the server reads (`prevAssignees`). A field it
names keeps the device's value. One it names and the record leaves out stays out,
unless a rule of §4.4 decides it (the readings, the unions, the per-key maps,
`partsUsed`, a piece's `history`) or the sender's role never receives it (§3); a guard
that refuses a field being cleared refuses its removal. The guards then judge the
record as it will be stored, as they judge one sent from the latest copy, and the
merge and the write follow. **Nothing on this path is refused as `"stale"`** (but an edit
of a policy whose last day was corrected, below); a guard can still refuse. `base` below the stored stamp is an old copy: the write is
re-stamped above the stored row and its own stamp, so its author pulls the stored
record. `base` at or past it, with its own stamp not above the stored row: stamped
just above it. A field both this device and someone since changed takes this
device's value, the later arrival. A crew record's departure stands against an old
copy even when `touched` names `status` (§4.4 `drivers`), and a job card's sign-off
against the close it signed off, sent again: `done` with the stored `closedAt`.

**A count that goes by its lines (22 Dec).** A `parts` or `ledger` record may carry `"lines": 1`
beside `data`: this phone's counts go by its stock lines (§4.4 `parts`). It is said of the
phone, not of the change, so every part and line it sends has it; it is never stored, and a
server that does not know it judges the part whole, as before. Of a push with it, the other
records are taken first, then the counts are worked out from the lines just stored, then its
parts are taken, each judged by the stamp the record had before the push. `test_stock_lines.py`
has the table and days drawn from fixed seeds, `test_seam_data_line.js` 10h to 10k the real
phones, `test_pg_live.py` Postgres.

**Knowing the id is not knowing the record (22 Dec).** The server fills in what a push
does not name, so a guard can no longer lean on the sender having to send the whole
of a record to write on it. Whether a record is theirs to write on is judged on the
stored one. A driver fills in the gate check they started (`userId`), which is the one
they are sent (§3.4), and not a round the office runs that names them as the driver.

**The insurance stores (23 Dec).** A policy, a claim and the garage's settings were judged
whole, and what the server stamps into the first two (`changedAt`, a step's `at`) read as a
correction of the payload, so an OLDER save won: a premium typed with no signal took the
number, the premium and the document the owner had put on the policy since, and an estimate
that had been put right went back. They go field by field now, and `policyInsurer` of the
garage row by policy number as before. `insurers` is one list: of two people who change two
insurers at the same moment, the later list stands. What the office writes of a bus and of the
garage row is judged by `part_write` as before, whatever pair comes with it
(`insurance-tracker-owner-answers.md` §6a).

**A policy whose last day was corrected (23 Dec).** The day is in the id, so a correction of
it is a new record and a tombstone of the old one that names it (`correctedTo`). An edit of
the old one from a copy of before that, `base` (or, without the pair, the stamp) below the
tombstone's, is refused as `"stale"` and changes nothing; its author is told that somebody
changed the policy first. Written over the tombstone it brought the wrong day back beside the
right one, or was lost without a word. The first sending of the correction itself, sent again,
is `applied` as ever, and somebody who has the tombstone can take the correction back.

**A policy goes with its bus's refusal (25 Dec).** The office's correction or renewal is the bus with its paper and a
policy of a new day, and with a document the policy goes in a later push. When the bus was refused as `"stale"`, the
policy was taken: a second one that is on no bus. A new policy from somebody who may not write the whole bus is now
refused as `"stale"` too when the bus's paper of its number stands at a day that is neither its own nor the one it was
made from (`correctedFrom`, `renews`). A renewal under a new number is a paper more, and is taken.

**Everything else is as before** — no `base`, `base` without a list of strings in
`touched`, a delete, a write onto any other deleted record, and a pair on any other store:
§4.3 as it was, the D2 bug, the un-delete rule and the stale refusal of a departure
undone by an older copy (§4.4 `drivers`) included. v1 and older phones are unchanged.

**A reading put down (W2).** `base` is also the only way the server can know the
sender saw the reading it is changing. When `base` is at or past the stored stamp
(with `touched` beside it, not a delete) and the actor is the owner or a supervisor,
each reading §4.4 merges as max or non-null-then-larger that `touched` names stands
as sent when it is sent as a number, lower or not; an empty one keeps the stored
reading. Anyone else, or anyone on an old copy, gets the larger reading as before.
Which roles may do this is the owner's call: on 22 Dec 2026 the readings of a bus became
the owner's alone, and there `odoFix` makes a correction stand on an old copy too (§4.4,
`buses`).

**A go or a hold is about one sending (22 Dec).** Judged against the stored record, a
go given when only the AC had failed landed on the same check held, re-checked and
sent again since, with a worn tyre nobody in the office had seen. What a person
decided on is one sending of the check, and `sentAt`, which the server stamps each
time the check goes to the office, names it: while a check waits on a sending, its
items cannot change.

- **Server.** On the paired path, a write that decides a check stored as `awaiting`
  (status `approved` or `held`, by the owner or a supervisor who did not run it) is
  refused when the `sentAt` in the record as the phone sent it, read before the
  put-back, is not the stored one: `this check was sent again after you opened it:
  look at it again, then decide`. A missing `sentAt` equals only a missing one. Not
  `"stale"`, which has the client apply it again. Without the pair, as before. And no
  phone writes `sentAt`: a check starts without one, and a later write by the one who
  ran it keeps the stored value. So do `releasedAt` and `pastDecisions`; a `userId`
  that write leaves out is theirs.
- **Client**, where a pull or the re-apply after a stale refusal puts a pending
  change back on an arriving copy. A gate check's `status` and `decision` are steps,
  not text: each goes back only on a copy at the same `status` and the same `sentAt`
  as the snapshot the change started from. On any other the server's stand, and every
  other field is put back as before. When what is left out is an office decision, and
  the arriving copy does not carry that same decision by the same person, the change
  goes on the refused list: `this check changed after you decided: look at it again,
  then decide`. Nothing sends it again, and a new decision starts from the new copy.
- **Screens.** The sheet where a person decides remembers the `sentAt` it drew. If the
  check read again at the tap has another one, nothing is written: the sheet says the
  check changed and shows it as it now stands.

Not the stamp, because any save moves it: a service typed in after the sending would
refuse a decision on the very check that was looked at. Not `base`, because a phone
moves it onto each newer copy it pulls while the change is still owed, so a Retry
would pass for a decision on the latest sending.

**Sent again (22 Dec).** A phone whose answer was lost sends the same bytes again, with
the pair or without. §2.2 compares them with the stored record, and the server writes
into many records as they land: every step of a gate check was refused although it had
landed, and a hold was undone by the sending it answered. A push that is the stored
record but for what the server wrote is answered `applied` and changes nothing: no
stamp, no history, no alert. Beside §2.2's stamps this sets aside, and nothing else:

- `gatechecks`, for the one who ran it: `userId`, `sentAt`, `releasedAt`,
  `pastDecisions`, `failedBefore`, and the driver's name on a check the office started.
  For the one who decided: `by`, `byRole` and `at` in the decision, a `verdict` they
  did not send, and `pastDecisions`.
- `jobcards`: `closedBy`, `verifiedBy`, `verifiedAt`, `prevAssignees`. `rbalias`:
  `decidedBy`, `decidedAt`, `history` and the AI's three. `nightlist`: each bus's `at`
  and `by`, and the buses not sent. `attendance`: a time the server put its own over.

A record sent for the first time can be the stored one too: changed with no signal, and
changed back before it went. Nothing is stored for it, and the phone's row carries a later
stamp than the record keeps, so a change somebody else made before that and sent after it
was the older one to that phone and never came in. The answer names it in `same` (§2.2)
with the stamp the record keeps; the row takes that stamp, and so does the copy whatever
was saved meanwhile is measured from.

On a store judged by its stamp that answer had to be remembered too. A part's minimum made
9, the request held up on the way, then made 2 again: the 2 came first and was the record
as it stood, nothing was kept of it, and the 9 behind it was the later of the two by its
stamp. So the stamp a person last sent such a record as it stands under is kept beside it
(`records.heard`, below, under their name and no page), and a request of theirs from
before it is the older one: `stale`. Somebody else's change is judged by the record's own
stamp, as ever. Not on the paired path, where a sending says it.

What the server wrote is set aside only for the person whose write is the stored one, and
only while the stored row is newer than the copy sent, so that their next pull brings it.
Any other difference, or somebody else's write since, is judged as before: a tick or a
name on redBus sent again after somebody else changed it still lands over theirs (a
record of the paired stores does not: below). One exception: the sending of a
check the office has decided on since, known by the `sentAt` it came with, is `applied`
too, the decision stands, and the next pull brings it. An edit with the pair on an old
copy that comes to what is stored already has landed as well; without the pair, one the
merge completed from the stored row is applied again, the same record, a later stamp.

**One change, sent more than once (22 Dec).** All of that compares whole records, and a
person does not wait for the phone. A priority made high, taken, its answer lost, then
made normal again was no difference from the copy it started from: nothing was named, the
server kept high, and nobody was told. Naming the field all the same is wrong the other
way round: where the first sending never arrived nobody has changed anything, and a field
named for nothing undoes what somebody else wrote there since. Only the server knows
which it was, so every sending has a name and the server keeps which ones it took.

- **The wire.** Beside `base` and `touched`, `sending`, an object. `id`: `[page, number]`,
  a random name each opening of the app gives itself (each tab its own) and the count of
  its pushes; not a count kept on the phone, which a power cut can set back to one the
  server has had. A record unchanged since a sending that got no answer goes as that one
  again. `was`: `{field: id}`, for a field whose value a sending before this one carried,
  the first that did. `back`: `{field: id}`, for a field that is back at the value the
  copy had, the first sending that carried another. `over`: the last sending of this
  change from every other page. All but `id` are left out when empty.
- **What is named.** `touched` is every field that differs from the copy the change
  started from, and every field a sending with no answer has named. A sending is written
  into the phone's snapshot of that copy before its request goes out, so the next try says
  the same from another tab or after the app was closed. A record made on the phone names
  every field in its first sending and has them out of the list from then on (above).
- **A bus's papers one by one** (23 Dec). `docs` is one field with every paper of the bus
  in it, so naming it took the sender's old copy of each of the others along. A push of a
  bus whose `docs` it names carries `papers` beside `touched`: `[[type, number], …]`, every
  paper this change, or a sending of it with no answer, has changed, added or taken off.
  Every other paper is the stored one, there or not there as it is stored; of two stored
  papers with one type and number, both. The guards judge the record after that, as they do
  after `touched`. A push without `papers` (an older phone) is read as before, and so is a
  list that is not of pairs. The same for a crew member (25 Dec), whose `docs` is a map with
  one paper of a kind: `papers` is `[[kind, null], …]`, and every kind it does not name is the
  stored one. None is taken off a crew member this way: a kind left out comes back, as before.
- **The server** keeps, for each record of the paired stores, the last sending it took from
  each page: whose, its number, the stamp it left and whether it was stored as sent. The
  latest sixteen pages; in a column of its own, `records.heard`, which the server adds at
  its start, because the build before it would take a list in the record for a field the
  phone had left out. Of `touched` it then takes off a field whose `was` it has taken:
  what stands there came after it. And a field whose `back` it has not taken: nothing was
  changed. (If sixteen pages have written the record since `base`, one may have been
  forgotten, and the phone's word stands.) And every field, when it has taken this sending
  or a later one of the same page, those named in `over` counting as earlier ones: a
  request the phone gave up on can land after the next. When nothing is left, no guard is
  asked, the record stays as it is and whose it is, and the answer is `applied`. A record
  that stands just as this phone last sent it is not an old copy for it, so a reading its
  owner typed wrong and puts right goes down (W2). A refused sending is not kept.
- **A pull** says `hears: true` when the server keeps them, and beside a record `heard`,
  `{page: number}`: the last it took of each page of the person who asks, of nobody else's,
  and `null` when one of theirs may have been forgotten. On that copy the phone puts back
  a pending field only if the server has not had it: not one whose value was in a sending
  it took, and one that is back at the copy's value only if another value was taken.
- **When a name is dropped, and why that is safe.** With its snapshot, when a sending of
  the record is answered as taken and nothing was saved since, or the change is discarded.
  Up to the sending answered, when something was. When a copy the server sends becomes the
  one the change is measured from: each field whose present value that copy's `heard`
  covers, and a gate check's `status` and `decision` where the check has moved on (above).
  Each time the server has said what became of it. Until then the name stays, through a
  refusal and through a copy that cannot say, and that is safe too: whether there is
  anything in it is the server's to say, each time it arrives.

**One list, however many tabs (22 Dec).** A person's tabs share the records on the device
and the list of what waits to be sent, and each remembers what it saved itself.

- A tab writes only its own keys on the list and off it. It sends what it saved, and what
  it found on the list when it opened. A change another tab left there it sends after half
  a minute of good pulls with the key still on the list, that tab taken for closed: not one
  the server has refused, whose person has been told, and not a record that still holds a
  photo's bytes, which the tab with the photo sends.
- What is its to send, saved there or found, it forgets when another tab says that it is
  settled: taken by the server, overtaken, or thrown away. Each look a tab takes at the
  records to send or to settle them has a number (`v2Looks`), and beside the list stands
  the look that settled a key (`v2Settled`, the latest 500), written before the key goes
  off it. A save made before that look was in what it saw; one made since is not, and
  stays; what was found is settled by any word later than the one there was of it then. By
  count, for the device's clock may be put back in between. A key only gone from the list
  says nothing, a tab of an older build writes the list without it: it stays with the tab
  that has it, and is on the list again at its next push. A change that had gone from the
  other tab was sent again hours later, on a card others had changed since: refused, its
  person told; or, saved on top of, sent whole, over what they had changed.
- What the server refused is the person's as well, not the tab's: every tab lists it, with
  the reason and whose it is, and sent again or thrown away in one it is off the list of
  each. What waits (`info().pending`, `pendingIds`) is counted over all of them.
- A pull asks the list, not the tab: a record with a change waiting in any tab is one this
  device still owes. On a store that sends no pair such a record is not written over by the
  copy that comes. Nothing says which of its fields are ours, and the copy pushed back in
  the change's place reached the server as nobody's change, with nobody told. The two meet
  at the push: the later save stands, and the one that does not is told.
- A page is written only over the records it was decided on. One saved since, in this tab
  or another, is left as it is and decided again.
- When a push is answered and the record has been saved meanwhile in another tab, the key
  stays on the list, as when it was saved in this one; and the copy the change is measured
  from does not go back to the one that went when a newer has been pulled since. When it
  has not been saved, but the other tab's pull has taken the change in and settled it,
  nothing is owed.

**A phone whose clock was put back (22 Dec).** A save is stamped with the phone's clock put
right by the last pull (§4.0). Put back after it, or wrong from the start on a PC with a
flat battery, that reads earlier than the server's own time at that pull, and the phone
knows it. Until the next pull puts it right, a save is stamped just after the copy it is
made on. With its own stamp, hours before that copy's, a record of a store that sends no
pair was `"stale"` though nobody else had touched it, on every Retry. One somebody did
change since is told, as before. (A clock put back by less than the time since the last
pull cannot be told; its stamps are still later than any copy the pull brought.) The time
an answer was on its way is not taken for the clock's: how far the phone is from the
server is read anew only when what it goes by does not fit between the question and the
answer. Read off a poll's answer fifteen seconds late, the phone went by a clock fifteen
seconds slow, and a part saved twice in that time was refused the second time. A clock put
on ends the same way: a save stamped two minutes ahead, the phone put right by the next
pull, and its second save of the record older than its first. So over a copy stamped no
more than 5 minutes ahead, as far as the server lets a stamp be, a save goes just after
the copy whatever the clock is known to be.

**A change the server refused (22 Dec)** is told and stays on the phone until its author
sends it again, makes another or throws it away, and no push of it brings the record back.
So under a refused change a copy is news when it is newer than the one the change started
from, not than the change: it is taken, the change on top. A copy that came down while the
change was still on its way was left for the push to meet, and the cursor does not come
that way twice: the phone writes down where it lies (`v2Refetch`, with the record's `key`)
and reads that store again from there if the change is refused. A mechanic who wrote a note
while the pull with the card's move to somebody else was on its way back had the note
refused and the card in My work as it had been, until the note was let go. When the change
goes through, nothing is asked for.

**A store the build before did not have (23 Dec).** A pull goes past a record of a store its
build does not know, and the cursor does not come that way twice: what others saved in
`policies` while a phone still had the day before's page open never reached it, and it then
corrected policies without their premium and their document. So each person's copy keeps the
names of the stores it has been filled with (`v2Stores`), and the first start of a build with
more reads the new ones from their beginning, behind the cursor, as the store of a refused
change is (above). A copy with no such names was filled by a build that knew every
store but `policies` and `claimnotes`. **A build with new stores that was taken back and is
put live again must keep its names under another key**: a phone that had it once has the names
already, and the days it spent on the build before are what it has to read.

Without `sending`, or with one not of this shape, a record is judged by `base` and
`touched` alone, and so it is by a server that keeps none (`hears` false or missing: one
from before this, or one whose database would not take the column). The phone still names
what it once sent, so a value put back is kept there too, and a change sent again counts
as arriving then.

**Why `touched` names every field.** The 18 Dec version named only the R fields
(§4.4) and put back only those, so every other field of an old copy went in as the
phone held it: a storekeeper's part issue made offline, on a copy from before the
supervisor gave the card to another mechanic, gave it back to the first one, and the
same held for a card's bus, a bus's papers and broken odometer, a crew record brought
back (review of 18 Dec, R2-2). And the guards judged the phone's whole copy: a
mechanic's note on a copy of a card signed off since was refused as re-opening it, on
every Retry, while a supervisor's bus change on it went past the rule that only the
owner moves a verified card. Putting back every field not named, before the guards,
leaves them the device's own change on the record as it stands.

**Why not a refusal.** The first version of this section refused an old-copy write
as `"stale"` and left §4.5's client to re-apply the R fields it named. The sync
lane's probe of that, with the real `v2/sync.js` against a model of the server:
(A) notes and labour hours changed offline while the store added a part request —
the labour hours were lost, with nothing pending or quarantined; (B) labour hours
alone while the supervisor closed the card — quarantined `stale-unresolved`, and
every Retry refused again. And the corrected-payload path already applied a stale
push whose payload a guard or the merge had changed, old R values included, so the
refusal would not have been reached for most of these anyway.

**What it does not fix.** A field two people changed goes to whichever change first
arrives later, whatever either clock said; §4.4's rules still decide the readings,
lists and maps. A gate check's `items` is one field, so a phone that changed one item
sends them all, and another item changed since goes back to what that phone held. A paper
of a bus is one thing in the same way: two people who change the same paper at the same
time have the later copy of the whole paper, and its policy record, which goes field by
field, can then say something else until one of them saves it again.
Every other store still goes by whole record and stamp (§4.3). And a change made on a
phone before it took the build that sends the pair travels without it, as before.

**The tests.** `test_push_base.py` (SQLite, and the auditor's case through `/push`
and `/pull`), `test_push_base_fields.py` (every field of a record of each of the
paired stores, named and left out, by every role that writes it, on the latest copy and an
old one), the departure checks of `test_crew_login_link.py`, and the D2, W2 and sent
again sections of `test_pg_live.py` (Postgres). `test_gatecheck.py` and
`test_gateround.py` hold what the one who ran a check cannot write, and
`test_sent_again.py` pushes twice a save of every store a phone writes, by every role
that writes it, each guarded step of a gate check and a job card included.
`test_sync_sendings.js` holds what is said about a change sent more than once, the three
real files of the phone against the real server on a clock the checks move, and
`test_sendings_heard.py` what the server keeps of it, tells whom, and does without the
column. `test_sync_tabs.js` opens the app twice for one person, and saves while a page is
being written. `test_sync_days.js` draws whole days from fixed seeds -- fields one person
changes and fields several do, cards made on the phone, gate checks, refusals, a second
tab, signal and answers lost, clocks hours off -- and at the end of each everybody holds
what the server holds, a field has the value of the last change of it to arrive, and
whoever's change did not go through was told, and nobody else.
`test_insurance_seam.js` has two and three people change one bus's policy, its paper, the
garage's settings and a claim, one of them with no signal, and opens a phone that was on the
build before.
`test_push_base.py` also fails if the stores `v2/db.js` `R_FIELDS` keeps a base for
and the stores the server reads the pair on part.

## 5. The new store: `nightlist`

**Accepted.** The claim it rests on was verified in source before accepting, not
taken from the UX doc:

- `sync.js:1040` — `if (!STORES.includes(r.store) || !r.data) continue;`. A v1
  device **discards** a pulled record whose store it does not know.
- `sync.js:677` — `markDirty` returns early for a store not in `STORES`, so a v1
  device can never push it.
- `db.js` `STORES` has 41 keys and `onupgradeneeded` creates only those, so a v1
  device never even has the object store.
- `aimeta`, `odometerlogs` and `waconv` already behave exactly this way — they live
  in the server's `records` table and are applied by no client.

So: **no record v1 reads changes shape, and v1 cannot read, write or clobber the
new store.** It is the safest of the available changes, and the alternatives are
all worse for reasons that are properties of the system rather than preferences — a
field on `buses` is erased the next time any v1 device writes that bus (and `buses`
is written constantly); `dutylog` requires crew *and* seat *and* a real time and is
immutable, so it cannot say "this bus runs, nobody on it yet"; `meta` syncs only
the single `garage` row and a crewmanager may not write `meta` at all; deriving it
from filled seats is circular.

**One cost named honestly.** v1 devices in the roles that may read it will download
these records and throw them away. It is one record per night, so the cost is a
rounding error — but it is not zero, and it is only this small because the record
is one per night rather than one per bus per night. That shaped the record below.

```
store:  nightlist            keyPath: id        (matches ^[a-z][a-z0-9]{1,30}$)
id:     nl-<YYYY-MM-DD>      one per night, stable — two writers produce one record
{
  id:        "nl-2026-11-04",
  date:      "2026-11-04",          // IST day key, the same key the duty board uses
  buses:     { "<busId>": { running: true|false, at: <ms>, by: "<userId>" } },
  createdAt: <ms>,
  updatedAt: <ms>
}
```

- **Stable id** per `03 §9.25`: two people opening the board tonight write one
  record, not two.
- **A map, not a list.** A list of running buses can only be unioned, so a bus
  ticked by mistake could never be un-ticked, and the count could never reach
  zero — which is the one thing this record exists to make possible
  (`DECISIONS.md §8`). Per-bus entries give last-write-wins **per bus**: no tick is
  ever lost, and a tick can be taken back.
- **Each entry's `at` is stamped by the server, not by the phone.** This is the one
  thing that makes the store immune to §4.0's clock problem by construction: per-bus
  ordering comes from server time, so a phone set forward cannot win every tick and
  a phone set back cannot lose every one. The store is new, so there is no v1 copy
  to keep compatible — which is the quiet advantage of adding a store rather than a
  field. Strategy **S** in §4.4.
- **`DECISIONS.md §15` changes this record's consumer, not its shape.** The Duty
  board split in two — #9 Duty board (`assignDriver`) keeps tonight's running list
  and the seats; #13 Gate round (`gateCheck`) takes the ten items, the photograph
  and the hold decision. Thirteen screens, not twelve. `nightlist` is read by #9 and
  by #13 (to know which buses it is waiting on), and is written only by #9. Nothing
  in §5 moves.
- `running:false` is a real state and is **not** the same as absent. Absent means
  nobody has decided about that bus tonight; `false` means somebody said it does
  not run. "Unknown" and "no" must never look alike
  (`v2-foundation-ui.md §3.6`).

| Property | Value |
|---|---|
| `WRITE_ROLES["nightlist"]` | `{owner, supervisor, crewmanager}` — the duty board's three roles |
| `SERVER_INGEST_ONLY` | no |
| `STORE_READ_ROLES` | `{owner, supervisor, crewmanager}` |
| `_guard_write` | `date` must match `^\d{4}-\d{2}-\d{2}$` and equal the id's suffix; `buses` must be an object with ≤200 entries; each entry's `by` is **forced from the token** and each changed entry's `at` is **stamped from server time** (the pattern `attendance.receivedAt`, `dutylog.by` and `gatechecks.decision.at` already follow), so per-bus ordering never depends on a device clock. No delete (a night that happened happened). Not append-only: the whole point is that it is edited through the evening. |
| Server send window | `DUTYLOG_HISTORY_DAYS`-aligned: **365 days**, env `NIGHTLIST_HISTORY_DAYS`, in `HISTORY_DAYS` + `HISTORY_ROLES` |
| Client retention | **395 days** in `LOCAL_HISTORY_DAYS` — 30 more than the server's window, per the existing rule that the two must never fight (`03 §7`) |
| Idempotency | id is the night; a replay of an identical map is a no-op under §2.2 |
| v2 client | add to `v2/db.js` `STORES` and `v2/sync.js` `STORES`; **`v2/db.js` `DB_VERSION` 28 → 29**, which is only safe because of §7 |

**Measure 5 depends on this record existing** (`ux §7`): "buses on tonight's board
still showing an empty seat at departure" is read as `nightlist` against `dutylog`,
and measure 6 as `gatechecks._byRole` against `nightlist`. A `running:false` entry
must therefore be queryable, which is why it is stored rather than inferred from
absence.

---

## 6. What v2 may not change

From `DECISIONS.md §2` and `§14`, and `ux §6` — stated as rules a slice can be held
to, because each has a way of looking harmless in a diff.

1. **No new field on an existing store.** Under whole-record last-write-wins a
   field v2 invents is erased the next time a v1 device writes that record. Every
   v2 write lands in a field that exists today. `nightlist` is the only data
   addition in the plan and it is a new store, not a new field.
2. **No id-format change.** `dl-base-<crewId>`, `bus-<NORMREG>`, `rv-<id>`,
   `as-<svc>-<day>`, `<userId>|<date>`, `al-<REG>-<name>` are stable by design so
   two writers produce one record. Changing one forks production data.
3. **No change to `WRITE_ROLES` for an existing store.** Narrowing a write role
   breaks v1 (a v1 driver writes `trips`, `triplog`, `gatechecks` today). `v2` only
   *adds* `nightlist`.
4. **`_guard_write`'s jobcards verify clause is NOT tightened.** `sync_server.py:1668`
   reads `if closer and closer == actor["id"] and actor["role"] != "supervisor"`.
   `DECISIONS.md §10` wants `closedBy != verifiedBy` for every role — and says in
   the same breath that **v1 is deliberately not changed**, and `selfSignsOff` is
   live at `app.js:3873` with supervisors signing off their own work today.
   Tightening the shared guard is a production behaviour change for ~100 users. So
   v2's second signature **lives in the v2 client**, exactly as `ux §4.3` and
   `ux §6` already say, and the two-line server patch is handed over in §9 rather
   than applied. Named consequence, already in `ux §6`: while both apps run, a
   supervisor who wants to verify his own card can open v1 and do it. That is why
   measure 12 counts `closedBy == verifiedBy` across both clients instead of
   testing the v2 button.
5. **No change to `v1/sync.js`, `db.js`, `pullapply.js`, `app.js`, `sw.js` or
   `ui/`.** v2's copies are byte-identical to v1's today (verified: `diff` is
   empty for all three data-layer files). Every v2 fix lands in `v2/`. Anything v1
   also needs is back-ported deliberately, as its own commit with its own gate run.
6. **`scripts/check-v2-isolation.sh`'s eleven invariants are not weakened.** Read
   it before touching the static handler, `sw.js` or `vercel.json`. One invariant
   is **added** (§7); none is changed.
7. **The `/v1/` alias and the single-record `403` shape stay.** Old builds call
   both for weeks.

---

## 7. v2 gets its own IndexedDB — and why this is urgent

`v2/db.js:7-8` today:

```js
const DB_NAME = 'garage-saathi';   // ← the SAME database as v1
const DB_VERSION = 28;
```

v1 and v2 are the same origin, so this is one IndexedDB database with one version
number. `nightlist` needs `DB_VERSION` 29 (`onupgradeneeded` only fires on a bump,
and without it `tx('nightlist')` throws `NotFoundError`). The moment a tester opens
v2 and that upgrade runs, **v1's `indexedDB.open('garage-saathi', 28)` fails with a
`VersionError`**, `openDB` rejects (`db.js`, `req.onerror = () => reject(req.error)`),
and v1 comes up with no database on that device. Same shape as the service-worker
hazard `DECISIONS.md §2` calls "the single most dangerous detail in the cutover",
and it is not covered by any of the eleven isolation invariants.

**Decision: `v2/db.js` uses `DB_NAME = 'garage-saathi-v2'`**, with its own version
line starting at 1. This is squarely inside `DECISIONS.md §14` — v2 owns its copy
of the data layer, and *"the only shared surface is the server and the database"*
means the server's `records` table, which stays shared and is where both clients
meet.

Costs, named rather than discovered:

- A tester's device holds **two replicas**. Owner and supervisor replicas include
  `gpsevents`, so this is real storage, on a small number of machines.
- v2 does a **full first sync** rather than inheriting v1's. That is work v2 has to
  get right anyway, and §3.5's cursor rewind means it would largely happen even
  with a shared database.
- It also removes a whole class of divergence hazard: two code copies writing the
  same local rows.
- It protects the other direction too — a future v1 bump can no longer break v2.

**A twelfth isolation invariant** is added to `scripts/check-v2-isolation.sh`:
`v2/db.js`'s `DB_NAME` is not v1's, asserted by comparing the two literals rather
than matching a string, so renaming either one still trips it. Adding a check is
not re-doing the script; nothing existing is touched.

---

## 8. Performance, and the one measurement that is stage 3's

The budgets this contract must at least match are in `03 §8`. The ones a backend
slice can break:

| What | Budget | Where it comes from |
|---|---|---|
| `/pull` with nothing new | **0.1 ms** of DB time (94 ms without the `records_rev` index) | commit `8647a37` |
| Server first-screen pass | **195 ms** (888 ms without `records_store_rev`) | `sync_server.py:570` |
| Full first-sync drain | **536 ms**, 19 requests | commit `8647a37` |
| Next-rev allocation per push | **0.03 ms** | commit `8647a37` |
| `/pull` request overhead | 96 ms median before any DB work | `sync_server.py:3667` |
| Pull page | ≤2,000 records **and** ≤2.5 MB, ending on a rev boundary | `PULL_LIMIT`, `PULL_MAX_BYTES` |

Both `records` indexes are **required**, and in production they are created by hand
with `CREATE INDEX CONCURRENTLY` (`DEPLOY.md`). §3.4's per-record predicates are
`json_extract`/`->>` on an unindexed expression; they are applied **after** the
`store`/`rev` predicates that the composite index serves, so they filter a page,
not a table — but that is a claim, and slice B2 proves it on the fleet-sized
fixture rather than asserting it.

**`DECISIONS.md §9` assigns stage 3 one measurement**: the "200 dense desk rows
inside 250 ms" budget is a placeholder set on a developer's Mac, and every density
rule in `v2-foundation-ui.md` is sized against it. **It is a front-end reading on
an actual office PC**, and it needs a Windows 7 / Chrome 109 machine in the office,
which this session does not have. It is called out in `v2-backend-slices.md` as
the frontend lead's and the owner's, not silently dropped — it is the one number in
the plan that can move a published budget, and leaving it unassigned is how it
would be discovered in stage 5.

---

## 9. For the owner — nothing here is run from this session

**Never a production write, never a production deploy.** Each item below is the
command or the diff, for the owner to run.

**(a) Settle the rev collision before fixing it.** Read-only, from the Supabase SQL
editor. One push has one actor, so a rev holding two actors means two pushes
collided on it:

```sql
SELECT rev, COUNT(*) AS rows, COUNT(DISTINCT data::jsonb->>'_by') AS actors
FROM records
WHERE data::jsonb->>'_by' IS NOT NULL
GROUP BY rev
HAVING COUNT(DISTINCT data::jsonb->>'_by') > 1
ORDER BY rev DESC
LIMIT 20;
```

Rows returned is strong evidence. **Zero rows does not clear it** — two pushes from
the same person collide invisibly, so this is a lower bound. My verdict on what to
do either way is in §9(d).

**(b) The six `v1-compat` read rows.** Deleting each one closes a hole and costs a
live v1 screen. `ledger`→mechanic (v1 store screen's movement trail);
`usage`→supervisor (v1 supervisor's adoption screen — `ux` asks for this one);
`gatechecks`, `trips`, `triplog`, `rbservices`→driver (v1's `gate` route and the
trip-cash card, the driver's only screens) — and those four driver rows are
per-record "own rows" grants, not whole-store ones, so a v1 driver still never
receives a colleague's trip cash or gate selfie. Each is one line in
`V1_COMPAT_READ`. This is permission policy, which `CLAUDE.md` names as the
owner's call.

**(c) The second signature in v1.** Two lines in `_guard_write`
(`sync_server.py:1668-1673`): drop `and actor["role"] != "supervisor"` and drop the
close-and-verify-in-one-write shortcut below it. That makes the server enforce
`closedBy != verifiedBy` for every role, which is `DECISIONS.md §10` — and it
changes behaviour for supervisors signing off today. Its own branch, its own gate
run, the owner's deploy window.

**(d) The rev collision — my verdict: this is a v1 production fix to hand over, not
a v2 slice.** `rev = SELECT MAX(rev)+1` under a per-process `threading.Lock()`
(`sync_server.py:153`) on a platform running several containers. `/pull` already
refuses to split a rev group, so this is not the paging bug it looks like; the
residual hazard is narrower and real — push A reads max 500, spends time validating
and logging stock moves, push B commits 501, a pull drains 501 and advances, A then
commits at 501 and `WHERE rev > 501` excludes it for that device for ever. Why it
is handed over:

1. **It is not a v2 defect.** It is a shared-server defect affecting the ~100 people
   using v1 today. "Fixing it in v2" fixes it for nobody, because the cursor lives
   on the server.
2. **It is the hottest shared code path in the system** — `push()`, reached every
   4 s by every device. Changing rev allocation can silently break cursor semantics
   for every phone in the field, and the failure mode is a device that never asks
   again. That earns its own branch and its own deploy window, not a slot inside a
   twelve-screen rebuild.
3. **It is unconfirmed.** §9(a) is the query. `CLAUDE.md`: get the number, then fix
   the thing the number names.
4. **v2 does not depend on it.** Two things v2 owes it, and both are slices here:
   §4.1 returns the stored copy **in the refusal** rather than making the client
   re-read by cursor, so the write-loss fix is correct even when a rev is skipped;
   and nothing in v2 treats `rev` as unique or as a count (`03 §9.20`: the cursor
   136,050 already exceeds the row count 81,680).

The fix, when the owner wants it: allocate the rev inside the writing statement
rather than reading a maximum and adding one — a Postgres sequence, or
`INSERT … rev = (SELECT COALESCE(MAX(rev),0)+1 FROM records)` in one statement
inside one transaction — keeping `since`-cursor semantics and the rev-group paging
rule for phones already in the field. The same per-process-lock pattern also guards
the login lockout counter, the rate limiter and the AI daily counters (`04 §R1`),
and they want the same treatment in the same change.

**(f) `_guard_write` gains merge rules, which changes v1's conflict resolution — in
the direction of losing less.** §4.2: a v1 push that loses the `updatedAt`
comparison today is dropped silently; after this it is merged by the domain rule
for that store and re-stamped, exactly as `partsUsed` already is. It adds no new
refusal, removes no data, and needs no client change to benefit v1. It is still a
behaviour change on the shared server for ~100 live people, so it is named here and
the owner can veto it; nothing else in stage 3 depends on it. The `parts.qty` case
is **not** included and §4.4 says why in plain words.

**(g) Two retention/first-pass items that touch v1.** `gatechecks` has no server
send window at all (`03 §2` row 39, "stored forever"), so a first sync pulls every
gate check ever recorded with its selfie and item photos; a
`GATECHECKS_HISTORY_DAYS` window of 90 days would cover every screen that reads it.
And v1's `pullapply.js` has the identical `FIRST_STORES` gap as v2's (§11) — the
departure checks and the "something is wrong with my bus" reports arrive behind the
full drain on every v1 device too. **v1's `pullapply.js` is not changed by this
cut** (§6 rule 5); both go to the owner as separate production changes.

**(h) "Log service" (`LIVE-ISSUES.md` issue 8).** Not mine to fix — the fix is a
design question, because making v1 require a photograph and a second signature for
a preventive service means a supervisor can no longer log one in a single tap, and
that is a daily habit. What stage 3 does about it is in §10: v2's own service log
is specified to stop at `done` with a photo, and the audit table makes a v2 slice
unable to copy the failing shape by accident.

**(i) Not mine, recorded so it is not lost.** No documented database backup
(`04 §8.5.1`); no server test in CI, so `scripts/run-tests.py`'s 48 suites run only
by hand; two uncoordinated AI schedulers at Opus pricing with non-atomic counters;
`GET /uploads/<name>` and `GET /roster` need no login; the login lockout is
SELECT-then-INSERT so a parallel burst can all read "under the limit" — which for a
4-digit PIN matters more than the hash does.

---

## 10. Every v2 write, checked against `_guard_write` before anything is built on it

> The general lesson of `LIVE-ISSUES.md` issue 8, applied now because it is cheap
> now and expensive later.

**What issue 8 is.** `confirmLogService` (`app.js:9376`) writes a job card
**straight at `status:'verified'` with empty photo arrays**. The server has refused
that card since 10 September (`2299533`), word for word:
`job needs before and after photos (or a vendor bill) to close`. The bus's service
*date* lands, because that is a separate record and it is accepted. So for eight
weeks the screen has said "Service logged" while the cost, the hours and the audit
trail never left the device, and the running-cost total for that bus is short by the
amount. Nobody reported it because the client reports success from IndexedDB and the
refusal arrives later as a context-free toast beside a screen that has moved on.

The commit that added the photo rule was right. **What it did not do was audit the
client's write paths against the new rule.** That is the failure this section
exists to make impossible for v2, and it is why the table below is part of the
contract rather than a stage-5 finding.

**The rule.** No v2 slice, and no frontend screen, is built against a write that is
not in this table with its `_guard_write` clause named and its verdict recorded.
A write whose verdict is **REFUSED TODAY** is a design question for stage 1 or the
owner, not something to code around.

| v2 write | Store → fields | `_guard_write` clause it must satisfy | Verdict |
|---|---|---|---|
| Create a card at step 1 (`ux §3.1`) | `jobcards` → `status:'open'` | owner/supervisor/store may create; mechanic may not | ✅ allowed |
| **Mechanic's two taps** (`DECISIONS.md §6`) | `jobcards` → `startAt`, `completeAt` | mechanic must be on the card's crew, **read from the stored card**; cannot create or delete; cannot change `assignees`/`assignedTo` (carried over whatever is sent) | ✅ allowed, **no new capability, no shape change** — as `DECISIONS.md §6` claims. Verified against the clause, not assumed. |
| Supervisor closes a card | `jobcards` → `status:'done'` | owner/supervisor only; **before and after photos required** (or a vendor bill); `closedBy`/`closedAt` server-stamped | ✅ allowed |
| Second signature (`DECISIONS.md §10`) | `jobcards` → `status:'verified'` | owner/supervisor only; `closer == actor` refused **unless the actor is a supervisor** | ⚠️ **the server still permits a supervisor to self-verify.** v2's control is client-side; the patch is §9(c). Already in `ux §4.3` and `§6`; restated here because this table is where a builder will look. |
| **Log a scheduled service** (`ux §4.1` #5) | `jobcards` → a card carrying labour hours and cost; `buses` → `lastServiceOdo`, `lastServiceDate` | the photo rule above | 🔴 **REFUSED TODAY if written as v1 writes it.** This is issue 8. **v2's service log stops at `done` and requires a photo**, and must never write `verified` with empty photo arrays. A v2 slice or screen that copies `confirmLogService`'s shape ships the same eight-week silent failure. |
| Issue a part against a card | `ledger` → new row; `parts` → `qty`; `jobcards` → `partsUsed` | `ledger` append-only for everyone; `partsUsed` merged server-side | ✅ allowed. Ledger row written first, so an interruption leaves an issue to finish rather than stock short (`ux §6`). |
| Part request / fulfilment | `jobcards` → `partRequests[]` | verified cards freeze parts for non-managers | ✅ allowed while unverified |
| Old-part return | `jobcards` → `coreReturns[]` | as above | ✅ allowed |
| Receive stock, supplier bill | `parts`, `purchases`, `ledger`, `vendors` | a storekeeper changes nothing on a bill after entry, "paid" included (§4.4); no delete | ✅ allowed |
| Shelf count | `audits` | append-only for non-managers | ✅ allowed |
| **Supervisor's trip cash** (`DECISIONS.md §11`) | `trips` → bus, date, allowance, expenses | driver restrictions do not bind a supervisor; bus/allowance/start frozen after creation; closed trip frozen | ✅ allowed — `ux §4.3` says "no new capability and no server change" and that is **confirmed**: `WRITE_ROLES["trips"]` already holds supervisor. |
| **Gate round** (`DECISIONS.md §12`, now screen #13 per `§15`) | `gatechecks` → `items`, selfie, decision | starts `open`; `GATE_FIXED` frozen after creation; `released` only if all 10 pass; `awaiting` only if one failed; `approved`/`held` only from `awaiting`, with a reason, decided by owner/supervisor; `by/byRole/at/verdict` from the token | ⚠️ **allowed, with one thing to check in stage 1, not here.** The clause says *"driver fills only own check on own bus"*. The owner has moved the round to the supervisor (`§12`), and `WRITE_ROLES["gatechecks"]` holds owner/supervisor/driver — so a supervisor may write it. But the **selfie is now of the driver and taken by the supervisor**, and `driverId`/`driverName`/`selfie` are in `GATE_FIXED`, set at creation. A supervisor creating the check with the driver's identity in it is legal; a supervisor *amending* it afterwards is not. The flow must create the record once, with the driver already chosen. Flagged rather than assumed. |
| Fill a seat | `dutylog` → new row; `drivers` → `busId`, `driverSlot` | `dutylog` nobody edits or deletes, owner included; needs `crewId`, role, a real `at`; `by` from the token; a second baseline is a no-op | ✅ allowed |
| **Tonight's running list** (`DECISIONS.md §8`, `§15`) | `nightlist` → `buses{}` | new clause, §5 | ✅ by construction |
| Conversation log | `crewnotes` | write-once, no delete, needs `crewId` and `text`; `by` from the token | ✅ allowed |
| Approve a coaching note | — | `POST /ai/coaching/decide`, not `/push` | ✅ allowed (owner/supervisor/crewmanager) |
| Confirm a redBus name | `rbalias` | id must equal `al-<normreg>-<normname>`; crew must exist in `drivers`; no delete; a person's write clears the AI's `auto/reason/evidence` | ✅ allowed |
| Diesel, AdBlue, fit a tyre | `fuel`, `def`, `components` | `fuel`/`def` append-only for non-managers | ✅ allowed |
| Check in / out | `attendance` | `userId` forced from token; `receivedAt` server time; `at` clamped and marked `atUnverified` if >10 min stale; non-managers cannot change a row once written | ✅ allowed |
| "Something is wrong with my bus" | `driverreports` | reporter may only cancel while open and unlinked | ✅ allowed for driver and conductor |
| Garage settings | `meta` | only id `garage` syncs; owner/supervisor only | ✅ allowed |

**The check that keeps this table true.** `test_guardwrite_v2.py` replays one
representative push for **every row above** against `_guard_write` and asserts the
recorded verdict — so a row that says ✅ and is actually refused fails the build,
and the next commit that tightens a server rule breaks this file instead of
breaking a screen eight weeks later. That is the whole lesson of issue 8 turned
into a check. It belongs to slice B1.

---

## 11. The first pass is missing the two safety stores

`pullapply.js:144` — `FIRST_STORES` is sixteen names:

```
meta, users, buses, parts, jobcards, drivers, challans, fuel, rbreviews,
incidents, routes, vendors, components, attendance, stockmoves, breakdowns
```

It does **not** include `gatechecks`, `driverreports`, `dutylog` or `crewnotes`.
Verified in source.

So on a new or re-synced device the departure checks awaiting a hold decision and
the "something is wrong with my bus" reports arrive **behind the full drain** — and
those two are the top band of Attention, the first thing that screen exists to
show. A crew member's coaching conversation is in the same position, and for a
driver, Me is the entire app.

**Accepted, with the reasoning, and with `dutylog` left out as proposed.**

| Store | First pass? | Why |
|---|---|---|
| `gatechecks` | **add** | Attention's top band and screen #13's whole subject |
| `driverreports` | **add** | the other top-band row; it is also the one thing a driver or conductor writes |
| `crewnotes` | **add** | small, text-only, and People's append-only log reads as empty without it |
| `dutylog` | **leave out** | Append-only with a 365-day window, and its only consumer is the historical "who was on bus X on date Y" lookup. That is not a first-screen question, and adding it would slow the first screen to serve a query nobody makes on arrival. **Agreed, for that reason.** |

**One cost I am not going to leave unsaid.** `gatechecks` has **no server send
window** — `03 §2` row 39 says "stored forever", and it is not in `HISTORY_DAYS`.
So the first pass will pull *every gate check ever recorded*, each with a selfie and
up to three item photos, when the only ones Attention needs are those in
`awaiting`. Two mitigations, and I am taking the first and recommending the second:

1. The pull page is **byte**-governed (2.5 MB, trimmed on a rev boundary), so the
   failure mode is "the first screen takes an extra page or two", not a hang. The
   first pass already re-sends records the `defer` drain sends again and that extra
   bandwidth is intentional. Acceptable.
2. A `GATECHECKS_HISTORY_DAYS` send window (90 days would cover every screen that
   reads it) would make this strictly better. **That is retention policy, which
   `CLAUDE.md` names as the owner's call**, and it would change what v1's driver
   phones receive. It goes in §9(g), not into a slice.

**v1 has the identical gap and v1's `pullapply.js` is not changed** (contract §6
rule 5). It goes to the owner in §9(g) as a separate production change.

---

## 12. `/uploads` is not in this cut — and what v2 needs from whoever fixes it

**Fixed, 22 Dec 2026** (`saathi-next-photos-signed-in-ui.md`). A picture is asked of this server at `/photos/<name>`, and opens for
whoever has the **picture pass**: the cookie `gs_photos`, `<login id>.<good until>.<signature>`, HttpOnly, good for 36 hours, given
by `POST /auth/login` and by any `GET /pull` whose request has none, another login's, or one with less than a day left; taken
away by a pull that is answered 401 and by `POST /photos/out`. A pull answered 401 because the login is gone or has another PIN also
says `Clear-Site-Data: "cache"`: that phone drops the pictures it kept. It opens pictures and nothing else. The address stored in a
record is as it was, so it survives the record (below), and the app turns it into the one it asks (`Kit.pic`). Nothing changed
for `/upload`, `/upload/delete`, or a picture that travels inline. What was written in November:

`LIVE-ISSUES.md` issue 7: `GET /uploads/<name>` needs no login, and neither does
`GET /roster`. Fixing the first means either a service worker attaching a token to
every `<img>`, or short-lived signed URLs — and a wrong move stops photographs
rendering on a hundred devices. **Out of this cut, to the owner as a v1 decision.**
No slice touches `/upload`, `/upload/delete` or `/uploads/<name>`.

What v2 needs whoever fixes it to cover, stated now so it is not discovered after
the choice is made. **The Me screen alone hands out three upload URLs**, and all
three are own-record paths available to every one of the eight roles including the
two that hold zero capabilities:

| Me's upload | Store → field | Who |
|---|---|---|
| Check-in selfie | `attendance` → `selfie` | all 8 |
| Own identity documents | `drivers` → `docs.<key>.photo` / `photoBack` | all 8 (own record) |
| "Something is wrong with my bus" photo | `driverreports` → `photo` | all 8 |

Two consequences for any design:

- **A signed URL has to survive the record.** These URLs are stored *inside* synced
  records that live for ever, are pulled by other devices, and are read months
  later from a job card's history. A URL that expires makes the historical record
  unreadable rather than private — the photograph is the evidence.
- **It must work offline-first.** When an upload fails the photo stays **inline in
  the record as a `data:` URL** and travels in every pull and push (`03 §6`; a
  driver phone once failed to store crew because of 21 MB of it). Whatever replaces
  the open URL must not make that fallback path worse, because that path is the one
  a yard phone with no signal actually takes.
- **While a picture is on its way** (22 Dec 2026; the client's rule, the server has no
  part in it). The pictures a screen queues (`Sync.queuePhoto`) go up beside the sync,
  one at a time: no push and no pull waits for one. An upload is given up on when
  nothing of it has moved for a minute, and tried again after 15 seconds, then twice
  that, up to five minutes; one that moves is let finish however long it takes. What is
  sent meanwhile:
  - a **job card** (`beforePhotos`, `afterPhotos`, `billPhotos`) and a **bus**
    (`photos`) wait one tick for the link, then go without the picture and never with
    its bytes; the link follows. A card that closes waits for all of its pictures.
  - a **bill, an incident, a claim, a gate pass or a crew member's paper** waits for the
    link: the server lets a storekeeper change nothing on a bill that is entered, so a
    link that comes after the bill is refused. Only when the server has
    answered that it cannot keep the picture (any answer but 400, 401, 413 and 429) does
    such a record go with the bytes inside, the fallback above: alone, after everything
    else, and once in five minutes.

  The link is put where the bytes were. A photo inside a field is queued by its way there,
  in dots (`docs.license.photo` is `docs` → `license` → `photo`), and a paper that has been
  taken off meanwhile is not brought back by its photo.

---

## 13. Change log after publication

Nothing yet. Any change here is told to the frontend lead in the same breath, per
`backend-lead.md`.

| Date | What changed | Who was told |
|---|---|---|
| 2026-11-04 | **§4 rebuilt.** The staleness fix was published as "name it in `refused`, client re-applies". That is now the fallback (**R**) and not the primary answer, because `updatedAt` comes from the same device clock the bug depends on. Server-side field merge (**F**) is primary, server-ordered sequencing (**S**) covers `nightlist`, and `parts.qty` is stated as unfixed rather than left looking solved. **No screen adjudicates a clock.** The client-side base-snapshot machinery shrinks to the R stores, which retires the riskiest claim in the first draft. | Coordinator; both stage-2 designers (their screens already assumed this and are unaffected) |
| 2026-11-04 | The new store is **`nightlist`**, not `nightplan` — one name for one store, matching the coordinator's and stage 2's usage. Ids `nl-<YYYY-MM-DD>`. Shape unchanged. | Coordinator |
| 2026-11-04 | **§10 added** — every v2 write audited against `_guard_write`, with slice B1 owning `test_guardwrite_v2.py`. One row is red: v2's service log must stop at `done` with a photo and must never copy `confirmLogService`'s shape (`LIVE-ISSUES.md` issue 8). One row is flagged for stage 1: the gate round must create the record once with the driver already chosen, because `driverId`/`selfie` are in `GATE_FIXED`. | Coordinator; stage 1 for the gate-round row |
| 2026-11-04 | **§11 added** — `gatechecks`, `driverreports` and `crewnotes` join the first pass; `dutylog` stays out, for the reason given. Slice B3 owns it. | Coordinator |
| 2026-11-04 | **§12 added** — `/uploads` is out of this cut; what Me's three upload URLs need from whoever fixes it is written down now rather than after the choice. | Coordinator; shell designer |
| 2026-12-18 | **§4.7 added** — an edit made on an old copy carries `base` and `touched`; the R fields it did not touch keep the stored values and the write is applied, never refused as stale (server bugs D2, W2). The owner or a supervisor on the latest copy may put a max-merged reading down. Without the pair, nothing changes. | The sweep's lead; the sync lane builds the client half against it |
| 2026-12-19 | **§4.7 revised a third time** — `touched` names every top-level field an edit changed, not the R fields alone, and every field it does not name keeps the stored value, put back before the guards, which judge the record as it will be stored (review of 18 Dec, R2-2). An edit on the latest copy stamped behind the stored row lands just above it, no longer refused. A pair onto a deleted record, or on a store outside the five, is not read. §4.4's `jobcards` and `drivers` rows follow. | The sweep's lead; the sync lane builds the client half against it |
| 2026-12-22 | **§4.7 amended** — a go or a hold on a gate check counts for the sending it was decided on, named by `sentAt`: given on an earlier one it is refused, a pending one goes back only on a copy at the same status and sending, and the deciding sheet writes nothing when the check was sent again under it. **Sent again** (§2.2, §4.7) — a push repeated because its answer was lost is `applied` and changes nothing, whatever the server wrote into the record as it landed. The one who ran a check cannot write its `sentAt`, `releasedAt` or `pastDecisions` (§4.4 `gatechecks`). | The sweep's lead; the sync and screens lanes build their halves from the same text |
| 2026-12-22 | **§4.7, a record made on the phone** — it names every field the first time it is sent and, its answer lost, only what was changed since. No server change: a row that is not there is stored whole as before. | The sweep's lead (the seams' check, `test_seam_data_line.js` 10g) |
| 2026-12-22 | **§4.7, one change sent more than once** — a push says which sending it is (`sending`), the server keeps the last one it took of each page of the app beside the record (`records.heard`, a column it adds at its start), and a pull says which of the asker's own it has (`heard`, `hears`). A value put back after an answer was lost is kept; one put back where nothing had arrived undoes nobody's change; a change somebody has changed since is not brought back by sending it again; a request that lands behind a newer one changes nothing. Without `sending`, as before. | The sweep's lead (the review of the joined tree, 22 Dec) |
| 2026-12-22 | **§2.2, `same`** — a push that is the stored record under a later stamp of its own is answered with the stamp the record keeps, and the phone's row takes it. Without it the phone never took a change made before that stamp and sent after it. An older phone does not read it, and stays as it was. | The sweep's lead (the review of the joined tree, 22 Dec) |
| 2026-12-22 | **§4.7, one list, however many tabs** — a tab keeps what another has put on the list, sends what a closed one left there, and its pull writes over neither a change waiting in another tab nor a save that landed since the page was read; on a store that sends no pair a waiting change is not written over at all. No server change. | The sweep's lead (the review of the joined tree, 22 Dec) |
| 2026-12-22 | **§4.7, a phone whose clock was put back** — while it reads earlier than the server did at the last pull, a save is stamped just after the copy it is made on, so a store judged by the stamp takes it. No server change. | The sweep's lead (the review of the joined tree, 22 Dec) |
| 2026-12-22 | **§4.7, a gate check first seen as sent** — one run with no signal, its start never through, is taken as `awaiting` or `released` the first time it comes, by the rules of a start and of that step. It was refused, "a gate check starts open", however often it was sent. Server only; the live build refuses it too. | The sweep's lead (`test_sync_days.js`, gate days) |
| 2026-12-22 | **§4.7, a value put back on a store judged by its stamp** — the server keeps the stamp a person last sent a record as it stands under, and a request of theirs from before it that lands behind it is `stale`. It was the later of the two, since nothing was kept of the other: the value that had been put back came in, with nobody told. Server only; the live build does the same. | The sweep's lead (the review's days on a bad line, day 70194) |
| 2026-12-22 | **§4.7, a sign-off stands** against the close it signed off, when that close is sent again because its answer was lost. Told apart by `closedAt`; on an old copy only, so a sign-off can still be taken back by somebody who has seen it. | The sweep's lead (the seams' check, `test_seam_data_line.js` 10h) |
| 2026-12-22 | **§4.7, a driver's own check** is the one they started, judged on the stored record: with the pair the id alone was enough to release a round the supervisor was running for them. | The sweep's lead (server review, `test_gateround.py`) |
| 2026-12-22 | **§4.7, a change the server refused** — what somebody else changed on the record is on the phone under it, also when their copy came down while the change was still on its way: that store is read again from there once the change is refused. No server change. | The sweep's lead (the review of the joined tree, 22 Dec) |
| 2026-12-22 | **§4.7, what one tab has settled** the others of that person know, and what the server refused is on one list for all of them. A change that had gone from one tab was sent again by the other, whole, over what others had changed, or refused with its person told; a refusal thrown away in one stayed on the other's list. No server change. | The sweep's lead (`test_sync_days.js`, days with a second tab) |
| 2026-12-22 | **§4.7, what a tab found on the list** it lets go only when another tab says it is settled, as it does its own saves. Taken for settled once off the list, a change found by a tab reopened on this build was lost with nobody told when a tab of the build before, open beside it, saved anything. No server change. | The sweep's lead (the whole app's review, `test_sync_tabs.js` 11) |
| 2026-12-22 | **A copy an earlier build left wrong is read again, once** (`v2ReadAgain`, one for each person's copy) — a phone whose clock ran ahead kept its own copy of a record over what others changed after it, and the server's pulls passed over records two containers wrote at once. Both are mended (§4.3, §2.2), and the copies already wrong stayed so. A page a tick behind the cursor, without the GPS events: at the fleet's size 21 pages for the owner and the supervisor, 9 for the store, 5 for a mechanic, 1 for a driver. No server change. | The sweep's lead (the whole app's review, `test_seam_data_upgrade.js` 7) |
| 2026-12-22 | **§4.4, `parts`: `levelAt`; `trips`: a closed trip stays closed, and `closedBy`** — a level set on a phone that had not heard of the morning's issues put the count back to before them, and the difference stood as unexplained against whoever set it; expenses saved by a phone that had not heard of the close opened the trip again. | The parity build (saathi-next-parity-ui.md C14, C15; `test_level_and_close.js`, `test_level_and_close.py`) |
| 2026-12-22 | **§2, `503` when the database has no connection free; §2.2, a value of the wrong kind** — a request holds a connection for as long as its transaction and not for as long as it lasts, and none while it queues to write. One write that stood still for 20 s took 89 of a test database's 100 connections with 100 phones asking, and 22 of their requests were answered 500; now it takes 8 and all are answered. A job card whose crew was not a list, or a piece whose history was not, raised, and everything else its phone had to send waited behind it for good. | The sweep's lead (the whole app's review, `test_pgconn.py`, `test_pg_live.py`, `test_odd_values.py`) |
| 2026-12-22 | **§2 rows 3 and 3b, §12: pictures and papers open only for somebody signed in** — `/photos/<name>` with the picture pass that sign-in and the pull give; `/uploads/<name>` the same. | The owner's decision of 22 Dec (`test_photos_signed_in.py`) |
| 2026-12-22 | **§4.7, a slow answer does not move the phone's clock** — an offset that fits between the question and the answer stays. One taken as of the answer's arrival stamped the next saves early by the time it was on its way, and a second save of a part was refused as older. No server change. | The sweep's lead (`test_sync_days.js`, day 1020 of fields one person changes) |
| 2026-12-22 | **§4.4 `gatechecks`, a held check gone over again** — no server change: what `_guard_gatecheck` has asked for all along is written down. An answer changed on a held check is sent with `status: open`; both new apps sent it as `held` and had it refused, "invalid gate check status". | The sweep's lead (`test_next_gate.js` G4, `test_v2_gate.js`, `test_gatecheck.py`) |
| 2026-12-22 | **§12, a picture on its way** — no server change. The queued pictures were uploaded inside the sync's own tick, before its push and its pull: one upload that got no answer stopped everything on that phone, the next person's sign-in too. They go beside it now; what each kind of record does meanwhile is written down. A bill goes with its picture inside only when the server says it cannot keep the picture, no longer whenever an upload failed. | The sweep's lead (`test_next_photo_line_browser.js`) |
| 2026-12-22 | **§2, rows 20–23 and 25 on a bad line** — no server change. None of these calls had a limit, so a server that hung left the button at work for as long as it hung, and every failure was told as "not saved", the lost answer to a rename or a delete that was done too. What a phone knows, and may say, after each kind of failure is written down. | The sweep's lead (`test_next_login_line_browser.js`) |
| 2026-12-22 | **§2, row 20 takes a `key`** — a new login asked for again after a lost answer is the login already made. Every call made one, so the second press on a bad line left two logins of one name. Optional: without it nothing changes, and the first app and v2's screens stay in use without it. | The sweep's lead (`test_login_repeat.py`, `test_next_login_line_browser.js` L3, `test_pg_live.py` for two containers) |
| 2026-12-22 | **§2, row 23 repeats the same PIN** until it is answered — no server change. A new PIN whose answer was lost was told as "No new PIN was made": the person was locked out by a PIN that nobody had seen, and the next press made another. The way on after a row 25 answer that is lost is written down beside it. | The sweep's lead (`test_next_login_line_browser.js` L4–L6, `test_next_s3.js`) |
| 2026-12-22 | **§12, the photo of a crew member's paper** — no server change. Saved before its photo was up, a paper kept the photo's bytes for good, and the link went into a new field beside the papers, named `docs.<kind>.photo`, which the office was sent. The link is put in the paper now, where the bytes were. | The sweep's lead (`test_next_photo_line_browser.js` P8) |
| 2026-12-22 | **§3.3a, `drivers`: a field whose name begins `docs.` is taken off with `docs`.** Until today a paper's photo link could land in one (the row above), and a record keeps it for good. The stamp that makes a phone read everything again is left as it was: an office PC that holds such a link loses it when that person's record next changes, not before. | The sweep's lead (`test_office.py`) |
| 2026-12-22 | **§4.4, what goes in one push** — no server change. Every push had 15 seconds, whatever was in it, and was sent again whole, so what a slow line could not carry in that time never went: sixty saves of 1.5 KB at 6 KB a second, none on the server after 100 s. A push holds what the line has shown it carries now, and a record too big for that has longer. A part and its stock lines stay in one push. | The sweep's lead (`test_sync_line.js`, `test_sync_line_server.js`) |
| 2026-12-22 | **§4.4, an answer is waited for to its last byte** — no server change. The limit on a push came off when the headers came, and `/roster` had none: an answer that stopped after its first bytes held the sync, or the names of the sign-in screen, for as long as the phone kept the line open. A page had 25 seconds for the whole of it, so on a line of 6 KB a second one of 650 KB never came in. What is limited is silence now. | The sweep's lead (`test_sync_line.js` L9–L11) |
| 2026-12-22 | **§4.7, `breakdowns`, `vendors` and `purchases` take the pair** — §4.4 has called their fields independent all along, and they were judged whole: of twenty random days with three people at the same breakdown, supplier and bill, eighteen ended with a change lost or two copies apart, and none of 220 since. A job card linked to a breakdown on one phone was lost under the hours typed at the desk, and a storekeeper's "paid" on a copy from before the office corrected the bill was refused as a change of its amount. An older phone sends no pair and is judged as before; an older server ignores it. | The sweep's lead (`test_sync_days.js`, `test_push_base.py`, `test_push_base_fields.py`) |
| 2026-12-22 | **§4.4, `parts`: a level makes no count stale (`wholeAt`)** — an issue handed over with no signal was refused as older than the level the owner had set meanwhile: its stock line said four had gone, the shelf still had ten, and the storekeeper was told to save again, which would have issued them twice. A level set twice before its answer, or after a refused one, went as a whole part with that phone's old count; and a phone whose clock was put on by two minutes had its second save refused as older than its first. Of eight random days, seven ended with a wrong shelf; of ninety since, none. An older phone's level goes whole as before, and an older server ignores the field. | The sweep's lead (the review of the seven features, F1; `test_level_and_close.js`, `test_level_and_close.py`) |
| 2026-12-22 | **§4.4 and §4.7, `fuel` and `def`** — a fill says what was changed and from which copy, who logged it and when cannot be changed, and a removed one is not brought back by a correction. Judged whole, the later of two corrections took the other's back, and a write from a phone that did not know of a removal undid it. An older phone sends no pair: its correction is judged as before, but for these two rules. | The diesel calendar (saathi-next-diesel-calendar-ux.md; `test_fuel_corrections.py`, `test_push_base.py`) |
| 2026-12-22 | **§4.4, `purchases`: who marks a bill paid** — the owner and the supervisors; it was the storekeeper too. A storekeeper's mark is refused with a sentence of its own, and a new bill they send as paid is stored as not paid. An older phone still has the button: the mark is refused, and the bill reads Paid there until they drop the change. | The builders of the small rules (`saathi-next-small-rules-ui.md` 1; `test_small_rules.py`) |
| 2026-12-22 | **§2, row 23: one's own PIN** — the PIN in use now goes with it (`old`), a wrong one counts as a wrong sign-in, and the answer has the token the phone goes on with. Anybody who picked up a phone that was signed in could change its PIN, and the change signed that phone out. A PIN made for somebody else is as it was. | The builders of the small rules (`saathi-next-small-rules-ui.md` 2; `test_small_rules.py`, `test_pg_live.py`) |
| 2026-12-22 | **§4.4, `buses`: a reading that was typed too high** — the owner alone puts it down; a supervisor could, on the latest copy, and nobody could on an old one, where the correction was lost without a word. `odoFix` says which number was wrong, so that it stands on an old copy and an old phone's whole record does not bring the number back. No version has a form in which a supervisor puts the reading down; a service they log below a last service that was typed too high keeps its day, and the last service stays where it was until the owner corrects it. | The builders of the small rules (`saathi-next-small-rules-ui.md` 4; `test_small_rules.py`, `test_push_base.py`, `test_pg_live.py`) |
| 2026-12-22 | **§4.4, `vendors`: the same new supplier twice** — two phones that had not heard of each other each made one, and the bills of one shop stood under two. The second to arrive is folded into the first (`sameAs`). Server only; an older phone is covered too. | The builders of the small rules (`saathi-next-small-rules-ui.md` 6.2; `test_small_rules.py`, `test_pg_live.py`) |
| 2026-12-23 | **§4.7, `papers`: which papers of a bus a push changed** — two people who put two papers of one bus right, each on a copy from before the other's change, ended with the later phone's old date on the other's paper: `docs` is one field, and naming it named them all. An older phone sends no list and is judged as before; an older server ignores it. | The insurance join (`test_push_base.py`, `test_sync_sendings.js` 10–10c) |
| 2026-12-23 | **§4.5, the signal is back** — no server change. After a long time without signal the wait between two tries has grown to five minutes. The signal coming back ended the wait and not what it had grown to, so the first request to fail on the line that was just back cost five minutes more; and a request still out from before was counted when it gave up: six minutes to the server with the signal there, measured. It goes at once now, or after the first wait of four seconds. | The insurance join (`test_sync_line.js` L12) |
| 2026-12-23 | **§4.7, `policies`, `claims` and `meta` are paired stores** — an older save of a policy, a claim or the garage's settings no longer wins over a later one: the server keeps its own value of every field a push does not name. A record made on the phone names no field it has empty. | The sweep's lead (an independent check of the insurance tracker, `test_insurance_seam.js`) |
| 2026-12-23 | **§4.7, a policy whose last day was corrected** — an edit of the old term from a copy of before is refused as `"stale"` and its author told; it came back beside the right one, or was lost. Server only. | The sweep's lead (the same check, `test_insurance_seam.js` 9) |
| 2026-12-23 | **§4.7, a store the build before did not have** — each copy keeps the names of the stores it was filled with (`v2Stores`), and a build with more reads the new ones from their beginning: what was saved in one on its first day never reached a phone with the day before's page open. A build with new stores that is taken back and put live again needs another key. No server change. | The sweep's lead (the same check, `test_seam_data_upgrade.js`, `test_insurance_seam.js` 8) |
| 2026-12-25 | **§4.4, `parts`: a stock line's time is its stamp** — a line went by the phone's own clock, and by nothing it was made on: three parts handed out on a PC that had started an hour slow with no signal, after a count that PC had heard of, were from before the count and moved nothing, and nobody was told. The phone now stamps a line after the copy of the part it was made on. The parts of an older phone's count that was refused are kept on its `audits` record as `untaken`, so that what was taken before it still counts, and a count saved before the update and sent after it is read from its `audits` record, not as the difference on its line. And a supplier that was folded stays with the one that has its bills when its phone gives it another tax number before it has heard (`vendors`). | The independent check of the small rules (`test_stock_lines.py`, `test_seam_data_line.js` 10m, `test_small_rules.py`) |
| 2026-12-25 | **The follow-up's five** (`saathi-next-follow-up-ui.md`): a job sent back and an Inbox row put away (§4.4 `jobcards`, `meta`; §4.7), the crew's `unsafe` tick, challan checks by the owner alone, and alerts for the gate and an unsafe bus only (§2 rows 5, 16, 32, 32b, 33) | The join |
| 2026-12-25 | **§4.4, `fuel` and `def`: a removal and a putting back change nothing else** — a fill removed on a copy from before somebody's correction went into the log with that correction taken back, and came out of Removed with the old litres. A removal whose answer was lost, sent again after somebody had put the fill back, removed it a second time, and a putting back undid a later removal the same way; nobody was told. An older app's whole copy, late but newer by its stamp, moved a fill back to the day or the bus it had been corrected from, and one with an old putting back in it brought a removed fill back: the first is `stale` now, the second is refused as any change of a removed fill. | The independent check of the diesel calendar (`test_fuel_corrections.py`, `test_seam_data.js` 10, `test_fill_clears.py`) |
| 2026-12-25 | **§4.4, `jobcards`: how often a copy says the job was sent back says which repair it is about** — a supervisor's phone with no signal sent a job back, repaired and closed it again, and the server kept the closing and lost the sending back; a finish or a closing from before somebody had heard of a sending back counted for the next repair. The count each copy carries decides, on the server and, for a change that waits, on the phone; no clock | The check of the follow-up |
| 2026-12-25 | **§4.7, a crew member's papers one by one** — `papers` names them as it names a bus's: a licence day put right with no signal, sent after somebody else had put the police verification right, took the old verification home with it (11 of 30 random days of the office's papers before it, none of 180 since). No new route and no new field in the record; an older phone's push is read as before | The small faults (`test_push_base.py`, `test_sync_sendings.js` 10d, `test_sync_days.js`) |
| 2026-12-25 | **§4.4 and §4.7, five small rules** — `buses`: a correction names the readings before it that never arrived (`wasBefore`), and the service after a mistyped one counts; `parts`: a deleted one stays deleted; `jobcards`: both reasons of a job sent back twice; `policies`: one goes with its bus's refusal. An older phone needs nothing new: it sends no `wasBefore` and is judged by `was`. | The small faults (`test_push_base.py`, `test_small_rules.py`, `test_rework.py`, `test_insurance_rules.py`, `test_insurance_seam.js` 9c, `test_sync_sendings.js` 9f) |
| 2026-12-25 | **§2, a wrong kind of value is `400` everywhere, and `/upload/delete` writes to the change log** — eighteen addresses answered a server fault to a number where text belongs, a list that was none, half an emoji; and nothing said who had deleted a picture for good. | The small faults (`test_request_boundary.py`, `test_changelog.py`) |
| 2026-12-25 | **§4.5, the pull follows a push that was refused as a whole** — no server change. One change the server could not take, a 500 for it, stopped the round before the pull, and the phone went on with what it had. A push with no answer at all still ends the round. A request from before the signal was lost has 4 seconds left once it is back, where it had up to a minute. | The small faults (`test_sync_line.js` L12, L13) |
