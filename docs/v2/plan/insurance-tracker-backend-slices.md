# Insurance tracker — the backend cut

Stage 3, server and sync side. Contract: `insurance-tracker-contract.md` (published 2026-12-14, before any code).
Three slices. No two list the same file. Auth and redaction are order 0. Nothing here is dispatched yet.

| Id | Order | Slice | Files it owns (nobody else edits these for this feature) | Its check (must go red when the slice is broken) |
|---|---|---|---|---|
| B1 | 0 | Auth, redaction and the server wiring | `v2_perms.py`, `sync_server.py`, `test_readscope.py`, `test_pullscope.py`, `test_insurance_roles.py` (new) | `test_insurance_roles.py`: a driver's (and each other non-manager's) `pull()` receives no `policies` and no `claimnotes` record and the SQL skips both; widen `STORE_READ_ROLES["policies"]` and it goes red, and the import refuses |
| B2 | 0 | The rules: policy, marks, follow-ups, claim steps, the paper's PDF | `insurance_rules.py` (new), `test_insurance_rules.py` (new) | `test_insurance_rules.py`: forged `by`/`entered*` corrected, a PDF on an Insurance paper refused, a note edit refused, settle without paid refused, not-claimed on a told claim refused |
| B3 | 1 | The client data layer | `v2/db.js`, `v2/sync.js`, `test_v2_outside_db.js` (its two pinned counts), `test_v2_insurance_db.js` (new) | `test_v2_insurance_db.js`: a policy record's unsent PDF bytes never leave in a push and come back on the waiting list after a reload; drop `policies` from `JOINED` and it goes red |

**Landing order inside order 0: B2, then B1.** Neither needs the other's code to be *written* (both are written to the
signatures below), but B1's `sync_server.py` imports `insurance_rules` and B1's wired checks call through it, so B1
is reviewed and merged on top of B2. B3 is written against the contract only and can be built in parallel with
both; it is order 1 because nothing on a device should pull a store the server does not yet guard.

**Not here, on purpose:** `v2/caps.js` (the `insurance` capability and the two screens) is the frontend lead's file,
because their screens slice edits `SCREENS`, `NAV`, `RAIL_OFF` in the same file. The value it must hold is in contract
§1 and §8. `claim_mail.py` does not change (contract §7). `v2/cache.js` and `v2/pullapply.js` do not change.

Every slice: `scripts/run-tests.py` and `scripts/predeploy-gate.sh` green; each new check broken on purpose and seen
red, the mutation named in the report; tests run against the local server and a temp SQLite DB, never production; no
real policy number, name, phone or credential in a fixture; no git command run by the builder.

---

## B1 — Auth, redaction and the server wiring (order 0, merged after B2)

**Goal.** The two new stores reach owner and supervisor only, deny by default, from the one table; the server wires
the new rules module into push; the two claim routes refuse a not-claimed claim.

**Contract, quoted (§3):**

> | `policies` | owner, supervisor | owner, supervisor | `STORE_READ_ROLES["policies"] = INSURANCE_ROLES`; `WRITE_ROLES["policies"] = _INSURANCE_WRITERS`; `v2_perms.assert_insurance_roles(WRITE_ROLES)` raises at import unless `STORE_READ_ROLES["policies"]`, `read_roles("policies")`, `WRITE_ROLES["policies"]` and `INSURANCE_ROLES` are one set, and `policies` is in none of `V1_COMPAT_READ`, `OWN_ROWS_ONLY`, `OWN_ROWS_MEMBER`, `FIELD_REDACT` |
> | `claimnotes` | owner, supervisor | owner, supervisor | `STORE_READ_ROLES["claimnotes"] = CLAIM_DRAFTERS`; `WRITE_ROLES["claimnotes"]` is the **same set object** as `WRITE_ROLES["claims"]` (`_INCIDENT_WRITERS`); `assert_claim_roles` gains `STORE_READ_ROLES[claimnotes]`, `read_roles(claimnotes)` and `WRITE_ROLES[claimnotes]` in its one-set check |
>
> - **Derived, never restated.** `redact_for` and `never_for` read the table; nothing in `sync_server.py` names either new store in a read rule. For the six other roles both stores are in `never_for(actor)`, so `/pull`'s SQL skips them and a new device is never handed pages that redaction empties.
> - **`/pull?store=policies` by a driver** returns nothing.
> - **`/health` `permsOk`** calls `assert_insurance_roles` and the widened `assert_claim_roles`.

**And (§2.1):** `not_claimed`, 409, on `claimSend`, after "already sent?" and the incident checks, before
`told_other_way`; the first stopper in `claimPreview`; extra `by`, `at` (from the stored `closed`). A claim is not
claimed when its stored `closed.how == "notclaimed"`.

**Exact changes.**

`v2_perms.py`:
```python
INSURANCE_ROLES = MANAGERS
STORE_READ_ROLES["policies"]   = INSURANCE_ROLES     # in the table, with a comment naming the contract
STORE_READ_ROLES["claimnotes"] = MANAGERS            # asserted == CLAIM_DRAFTERS below
def may_insure(role) -> bool                          # role in INSURANCE_ROLES; THE one place
def assert_insurance_roles(write_roles) -> None       # raises RuntimeError, message names the odd sets
# assert_claim_roles(write_roles): its `sets` dict gains
#   "STORE_READ_ROLES[claimnotes]", "V1_COMPAT_READ[claimnotes]+read", "WRITE_ROLES[claimnotes]"
```

`sync_server.py`:
```python
import insurance_rules
_INSURANCE_WRITERS = {"owner", "supervisor"}
WRITE_ROLES["policies"]   = _INSURANCE_WRITERS
WRITE_ROLES["claimnotes"] = _INCIDENT_WRITERS        # the SAME object as claims/incidents
v2_perms.assert_insurance_roles(WRITE_ROLES)          # at import, beside assert_claim_roles; and inside perms_ok()

# _guard_rules(store, rid, data, actor, existing, c):
read = (lambda s, i: _store_row(c, s, i)) if c is not None else (lambda s, i: None)
if store == "policies":   return insurance_rules.guard_policy(rid, data, actor, old, read, now_ms())
if store == "claimnotes": return insurance_rules.guard_claimnote(rid, data, actor, old, read, now_ms())
if store == "buses":      # before any other bus rule; returns only on a problem
    why = insurance_rules.paper_pdf_problem(data.get("docs"), old.get("docs"))
    if why: return why
# _guard_claim: as its last step, before `return None`
why = insurance_rules.guard_claim_tracking(data, actor, old, sent or told or told_now, now_ms())

_MERGE_STORES |= {"policies"}                          # (edit the literal)
_MERGE_REFUSE["policies"]   = insurance_rules.MERGE_REFUSE_POLICIES
_REPLAY_STAMPED["policies"]   = insurance_rules.REPLAY_STAMPED["policies"]
_REPLAY_STAMPED["claimnotes"] = insurance_rules.REPLAY_STAMPED["claimnotes"]
_REPLAY_STAMPED["claims"]    += insurance_rules.CLAIM_REPLAY_EXTRA      # ("closeLog",)
# claim_preview / claim_send: the not_claimed refusal and stopper, above
```

`test_readscope.py`, `test_pullscope.py`: add `"policies"` and `"claimnotes"` to each hand-written `STORES` list
(spelled out, not imported: that is the point of those lists).

**`test_insurance_roles.py` (new) must hold, each check named:**
1. For each of crewmanager, office, store, mechanic, driver, conductor: `S.may_write(role, "policies")` and
   `(role, "claimnotes")` are false; both stores are in `S._never_for({"id": "u-"+role, "role": role})`; with one
   policy, one `off-` mark and one claim note seeded by a server write (as `test_claim_guard.server_write`), `S.pull(0,
   actor=...)` returns **no record** of either store, and `S.pull(0, actor=..., only=["policies", "claimnotes"])`
   returns none either. For owner and supervisor all three arrive.
2. The same seeded bus with an Insurance paper (number, expiry, picture URL) still reaches the driver whole: the
   paper's boundary did not move.
3. `P.read_roles("policies") == {"owner", "supervisor"} == P.INSURANCE_ROLES`; `S.WRITE_ROLES["claimnotes"] is
   S.WRITE_ROLES["claims"]`.
4. Drift is loud: with `S.WRITE_ROLES["policies"]` temporarily given `"office"`, `P.assert_insurance_roles` raises and
   `S.perms_ok()` is False; with `P.STORE_READ_ROLES["claimnotes"]` temporarily `REVIEWERS`, `assert_claim_roles`
   raises. Restore after each.
5. Wired through `S.push`: an owner's policy with a forged `enteredBy: "u-someone"` is stored with `enteredBy ==
   "u-own"`; a bus write putting `.../<32hex>.pdf` on an Insurance paper's photo is refused with `a paper's photo is
   a picture; a PDF goes on the policy`; a claim note pushed twice byte-identical is applied twice and stored once, a
   changed second push is refused `a follow-up cannot be changed once written`; a driver's push to `policies` is
   refused by role.
6. `claimSend` on a claim stored with `closed: {how: "notclaimed", ...}` answers 409 `not_claimed` and nothing is
   written as sent; `claimPreview` lists `not_claimed` first in `stoppers` (drive the route functions as
   `test_claim_mail.py` does, with its stub mail server or `mail_not_set`, whichever reaches the check first).

**The mutation to show red:** set `STORE_READ_ROLES["policies"] = ALL_ROLES` in a scratch run: check 1 goes red for
the driver (and the import raises). Report both.

**Done when:** gate green; `test_claim_guard.py`, `test_claim_mail.py`, `test_readscope.py`, `test_pullscope.py`
unchanged in result; `/health` `permsOk` true on a fresh local server.

---

## B2 — The rules (order 0, merged first)

**Goal.** One stdlib-only module holding every new write rule, as pure functions over dicts, so the server wiring
(B1) is a few dispatch lines and every rule is testable without a database.

**Contract, quoted (§6.1, §6.2, §6.3, §6.4, §4.1, §4.2, §4.3, §2.2).** The builder reads those sections whole; the
essentials:

> **§6.1 `policies`.** The id's prefix decides the kind: `po-` -> `policy`, `off-` -> `off`, `hand-` -> `hand`; `data.kind` must equal it; `busId` a non-empty string; for `off`/`hand` the id must be `<kind>-<busId>`; for `policy` it must be `po-<busId>-<expiry>`. **Delete.** `policy`: allowed only with `correctedTo` a different `po-<busId>-...` id; `off`/`hand`: refused. **`policy`:** `number` trimmed and 1..60; `expiry` a real calendar day `YYYY-MM-DD`; `start` null or a real day and `<= expiry`; `premium`/`idv` null or rupees; `cover` in `comp`, `tp`, null; `pdf` absent, `[]`, or one string whose last path segment is `^[0-9a-f]{32}\.pdf$` (never `data:`); `renews`/`correctedFrom` null or a `po-` id. Then the server writes `numberKey`; stamps `enteredBy`/`enteredAt` on a record with no stored copy (from `correctedFrom`'s stored record when there is one, through `read`), else carries them; stamps `changedBy`/`changedAt` when any of number, start, expiry, premium, idv, cover, pdf differs from the stored copy, else carries them. **`off`:** `on` a boolean; when on, `reason` one of the five; `other` needs `otherWhy` 1..120. `by`/`at` stamped when `on`, `reason` or `otherWhy` changed, else carried. **`hand`:** `on` a boolean; `note` absent or 0..120.
>
> **§6.2 `claimnotes`.** A stored copy exists: a delete -> `a follow-up cannot be deleted`; anything else -> `a follow-up cannot be changed once written`. `rid` is `cn-` + 6..64 of `[A-Za-z0-9_-]`; `claimId == "cl-" + incidentId`; `read("claims", claimId)` is a live record with `sentAt` or `toldOtherWayAt`; `text` trimmed 1..500; `lookAgain` null or a real day; `by` = the token's login id; `at` = the server's now.
>
> **§6.3 `claims`.** `closeLog` is set to the stored value. **Not told:** any step present and different from the stored one -> `a claim's steps are written once the insurer has been told`; `closed` may only become `notclaimed` (needs `why` 1..300) or be reopened to null. **Told:** each changed step checked against §4.3, refused by name, then stamped `by`/`at`; unchanged steps carry the stored `by`/`at`. `settled` needs `paid` (this write or stored); `rejected` needs `date` and `why`; `withdrawn` needs `why`; `notclaimed` -> `a claim already told cannot be marked not claimed; withdraw it`. **Transitions**, `closed` compared by `how`, `date`, `why` only: null -> X stamps and appends `{what: "close", how, date, why, by, at}`; X -> null appends `{what: "reopen", how: <X.how>, by, at}`; X -> Y with a different `how` -> `reopen the claim before closing it another way`. Told now on a stored not-claimed claim -> `reopen the claim first`. Steps on a closed claim are **not** frozen.
>
> **§6.4 `buses`.** For each Insurance paper (case-blind) whose `photo` differs from the stored paper with the same (type, number): a `data:application/pdf` photo, or one whose last path segment ends in `.pdf` -> `a paper's photo is a picture; a PDF goes on the policy`. Judged only on change.

Every refusal string is §2.2's, word for word. A step's own refusal is `<step>: <what is wrong>` with `<step>` one of
`survey`, `estimate`, `approved`, `paid`, `closed`.

**Exact signatures** (`insurance_rules.py`, stdlib plus `claim_mail` for `norm_policy` only; never imports
`sync_server`):
```python
STORES = ("policies", "claimnotes")
MERGE_REFUSE_POLICIES = ("number", "start", "premium", "idv", "cover")
REPLAY_STAMPED = {"policies": ("numberKey", "enteredBy", "enteredAt", "changedBy", "changedAt", "by", "at"),
                  "claimnotes": ("by", "at")}
CLAIM_REPLAY_EXTRA = ("closeLog",)
OFF_REASONS = ("sold", "scrapped", "duplicate", "notours", "other")
COVERS = ("comp", "tp")
RUPEES_MAX = 100_000_000

def guard_policy(rid, data, actor, old, read, now_ms) -> "str | None"
def guard_claimnote(rid, data, actor, old, read, now_ms) -> "str | None"
def guard_claim_tracking(data, actor, old, told, now_ms) -> "str | None"
def paper_pdf_problem(new_docs, old_docs) -> "str | None"
def is_day(v) -> bool          # 'YYYY-MM-DD' and a real calendar day (2026-02-30 is not)
def is_rupees(v) -> bool       # int, not bool, 0..RUPEES_MAX
```
`old` is `{}` when nothing is stored. `read(store, id)` returns the stored dict or None. `actor` is `{"id", "role"}`.
Each guard **mutates `data`** for its stamps and corrections, as `_guard_claim` does, and returns a reason or None.

**`test_insurance_rules.py` (new) must hold, at least:**
1. Policy: the happy path stamps `numberKey` (`" ab 12 / 34 "` -> `"AB12/34"`), `enteredBy`/`enteredAt` from `actor`
   and `now_ms`, and ignores a forged value; a second write with a changed premium stamps `changedBy`/`changedAt` and
   carries `entered*`; an unchanged write carries both; a write with `correctedFrom` takes `entered*` from `read`.
2. Policy refusals, one each, matched word for word: wrong id shape, id/expiry mismatch, empty number, 61 characters,
   `2026-02-30`, start after expiry, premium `"5000"` and `True`, cover `"full"`, two PDFs, a `data:` PDF, an
   `https://x/a.jpg` in `pdf`, a delete without `correctedTo`, a delete whose `correctedTo` is another bus.
3. Marks: `off` on without a reason refused; `other` without `otherWhy` refused; 121 characters refused; a mark delete
   refused; `by`/`at` stamped on change, carried when unchanged.
4. Notes: a new note on a told claim stamps `by`/`at` over forged ones; on a draft claim, a missing claim, and a deleted
   claim refused; an edit and a delete of a stored note refused; 501 characters refused; a bad `lookAgain` refused.
5. Claims: a step on an untold claim refused; each step's required field missing refused by name; `settled` without
   `paid` refused and with stored `paid` accepted; close appends exactly one `closeLog` entry, the same close replayed
   appends none, reopen appends `reopen`, close-another-way refused; `notclaimed` on a draft accepted, on a told claim
   refused; told-now on a not-claimed claim refused; a forged `closeLog` replaced by the stored one.
6. Paper: an Insurance paper's photo newly `.../<32hex>.pdf` refused; the same on a Fitness paper accepted; an
   unchanged stored PDF photo not refused; a `.jpg` accepted.

**The mutation to show red:** make `paper_pdf_problem` return None always: check 6 goes red. And drop the
`by`/`at` overwrite in `guard_claimnote`: check 4 goes red.

**Done when:** gate green; the module imports with the standard library and `claim_mail` alone.

---

## B3 — The client data layer (order 1)

**Goal.** Every v2 device can hold the two new stores, and a policy PDF taken offline waits on the device and is sent
later exactly as a job card's photo is.

**Contract, quoted (§0.2, §8):**

> **Two stores are added: `policies` and `claimnotes`.** v2's `DB_VERSION` goes **30 -> 31**; `policies: 'id'` and `claimnotes: 'id'` in `v2/db.js` `STORES`, both names in `v2/sync.js` `STORES`.
>
> | `v2/db.js` | backend slice B3 | `policies: 'id'`, `claimnotes: 'id'`, `DB_VERSION` **31** |
> | `v2/sync.js` | backend slice B3 | both names in `STORES`; `'policies'` in `PHOTO_STORES`; `JOINED.policies = ['pdf']`; no new call |
>
> **The PDF** is attached by `Sync.queuePhoto('policies', id, 'pdf', dataUrl)` when the upload cannot go now, exactly as a job card's photo: the record holds the bytes in `pdf` until the hosted URL replaces them, `outgoing()` keeps them off the wire (JOINED), and `requeueUnsent` puts them back on the list after a reload (PHOTO_STORES). A PDF is never made smaller (`smaller()` only takes `data:image/`), so a refusal for size is final.

**Exact changes.**
- `v2/db.js`: `const DB_VERSION = 31;` with the version comment gaining "v31 adds policies (insurance policy terms and
  per-bus marks) and claimnotes (claim follow-ups, append-only)"; `policies: 'id'` and `claimnotes: 'id'` in `STORES`
  with one-line shape comments pointing at the contract (§4.1, §4.2). No index (`createIndex` stays absent).
- `v2/sync.js`: `'policies', 'claimnotes'` in `STORES` with a comment; `const PHOTO_STORES = [..., 'claims',
  'policies'];` `const JOINED = { ..., policies: ['pdf'] };`. Nothing else. If `markOn`/`swapMarked` need a change to
  carry a list field on a store they have not seen, make it generic, not `policies`-specific, and say so.
- `test_v2_outside_db.js`: its two pins move on purpose, with the comment extended to say why: `DB_VERSION = 31`,
  `STORES.length === 46` and both new names present.

**`test_v2_insurance_db.js` (new) must hold, using the existing `load()` harness of `test_v2_outside_db.js` /
`test_v2_claims.js` (fake IndexedDB, fake storage):**
1. `DB_VERSION` is 31 and above v1's; both stores open.
2. A `policies` record whose `pdf` holds `[<data:application/pdf;base64,...>]` queued with `Sync.queuePhoto('policies',
   id, 'pdf', dataUrl)`: the record the next push sends has `pdf: []` (no bytes on the wire) while the device's copy
   keeps them.
3. After a simulated reload with the small storage's queue lost, `requeueUnsent` puts the PDF back on the list.
4. With an upload stub answering a URL, the flush swaps the bytes for the URL in `pdf` and the next push carries
   `pdf: [url]`.
5. A stub answering 413 for the PDF takes it off the list as refused and never calls `smaller()` for it.

**The mutation to show red:** remove `policies` from `JOINED`: check 2 goes red. Remove it from `PHOTO_STORES`:
check 3 goes red.

**Done when:** gate green, including `test_v2_claims.js` 5.1 (`PHOTO_STORES` still holds incidents and claims) and
`test_v2_stale.js` (v2's version above v1's).

---

## Seams (named for the integrator)

| Seam | Between | Value |
|---|---|---|
| `insurance_rules` import | B2 -> B1 | the module and its constants exactly as B2's signatures |
| reasons | B2 -> frontend quarantine words | contract §2.2, word for word |
| `insurance` capability | B1 `v2_perms.INSURANCE_ROLES` <-> frontend `v2/caps.js` | `{owner, supervisor}`; the frontend's caps slice adds a source check that the two agree |
| PDF field | B3 `JOINED.policies` <-> frontend's save | field name `pdf`, a list of at most one |
| `DOC_MAX_MB` | contract §12.1 -> frontend UI 3.2 | 3 |
| store names | B1 (server lists) <-> B3 (`STORES` in db.js and sync.js) | `policies`, `claimnotes` |
