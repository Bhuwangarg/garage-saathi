# Saathi Next claims: the frontend slice cut

Slug: `saathi-next-claims`. Stage 3 (frontend). Inputs: `saathi-next-claims-ux.md`, `saathi-next-claims-ui.md`
(signed off). No backend slice: `Sync.claimPreview` / `Sync.claimSend` (v2/sync.js:1479) and `root.Claim`'s pure
rules (v2/ui/claims.js, exported at :1849) are used as they are.

Base: PR 12 head `c55d5d3`. Measured on that base, before any slice: `test_next_caps.js` 2 failed (owner,
supervisor: `sendClaim` has no control); `test_next_owner.js` 1 failed (Inbox skips kind `claim`);
`test_next_frame.js` all ok; `check-css-floor.sh next` clean; `check-floor.py v2 ui` clean.

## BLOCKER before any slice: the spec and a gate disagree

UI spec section 0 says `next/index.html` loads `/v2/ui/claims.js`. `test_next_frame.js` (lines 104-108,
"index.html loads no file of v2/ui/ or v2/screens/") fails on exactly that line, and the done criteria say that suite
must pass with no check weakened. Every slice below depends on `root.Claim` existing in the page. One of these has to
be chosen by the owner or the caller before G0 can land:

1. **Fix the check deliberately, in its own commit**: allow exactly `/v2/ui/claims.js` (by name, with the reason:
   its exported rules are pure and are the one rule both apps must share), keep every other v2/ui and v2/screens
   path forbidden, and confirm the check still goes red for `/v2/ui/people.js`. This is what the spec implies.
2. **Move the pure rules to a v2 data module** (`v2/claimrules.js`, `root.ClaimRules`) that both v2/ui/claims.js and
   Saathi Next load. No check changes, but v2/ui/claims.js changes far more than the "one guard" the spec allows,
   and v2's claim (live at `/v2/`) is touched.

Not acceptable: injecting the script at run time from `claim.js` (passes the check by hiding from it), or copying the
rules into `next/` (spec: "NextClaim never re-implements one").

## Order

```
order 0   G0 glue (lead)                                   needs the blocker decided
order 1   C1 claim sheets (primitive: NextClaim)
order 2   C2 inbox    C3 crew    C4 person page    C5 setup     (parallel; disjoint files)
```

C2-C5 consume only `NextClaim.*` (C1) and `App.open(name, args)` / `sheet:` links resolved at tap time.

## The table

| Slice | Files it owns (only these) | Exports | Consumes | Check that proves it |
|---|---|---|---|---|
| **G0 glue** (lead) | `next/index.html`, `next/sw.js`, `v2/ui/claims.js` (the one guard in `register()`: return unless `typeof root.w === 'function'`), and, per the blocker, `test_next_frame.js` (option 1, own commit) | `<script src="/v2/ui/claims.js">` after `/v2/cache.js`'s restore line (so Saathi Next's own `W.register` is in force and the guard is what keeps the load from throwing), `sheets/claim.js` after `sheets/setup.js`, `sheets/claim.css` in the gaps list; the same three in sw.js SHELL in the same order; `CACHE` `garage-saathi-next-4` -> `-5` | nothing | `test_next_frame.js` green (SHELL equals index.html); `node -e` load of v2/ui/claims.js with a W whose `register` throws on objects and no `root.w`: no throw, `Claim.stoppersFor` defined; `check-floor.py v2 ui` clean; `test_v2_claims.js` still green |
| **C1 claim sheets** (opus) | `next/sheets/claim.js`, `next/sheets/claim.css`, `test_next_claim.js` | global `NextClaim` (signatures below); sheets `claim`, `claimTold`, `insurer`; controls `{ sendClaim: { id: 'claim-send', where: 'sheet:claim' } }` on `claim` | `Kit`, `W`, `Icon`, `App` (`defineSheet`, ctx `load/write/can/now/open/user`), `root.Claim.*`, `root.Sync.claimPreview/claimSend/uploadPhoto`, `App.open('busPaper', { busId, type: 'Insurance' })` (exists, busadmin.js:1045) | `test_next_claim.js`, UI section 8 "New": fixture accident + Insurance paper + linked insurer -> no stoppers; Send `aria-disabled` until stubbed `claimPreview` resolves; one tap -> `claimSend` called once with `(incidentId, draft, digest)`; sent state drawn from the stub's answer; each stopper's row and its tap target; licence ticks off by default; offline -> Send disabled "Needs a connection"; every `cl*` word has `hi`; `check-css-floor.sh next` clean. Mutation: remove the preview gate on Send, suite goes red |
| **C2 inbox** (sonnet) | `next/screens/inbox.js`, `test_next_owner.js` | kind 13 `claim` in `KINDS` (UI section 4 literal); `row()` takes optional `o.band` / `o.chip` | `NextClaim.inboxItems(read, now)`; `W.t('clRowT'...)` registered by C1 | `test_next_owner.js`: load `v2/ui/claims.js` and `next/sheets/claim.js` on both the oracle and the Inbox side; the existing "Inbox is v2 Attention.index" test goes green for every role with `claim` included; no other assertion edited. `test_next_caps.js` green with `ALLOWLIST = {}`. Mutation: drop the late band override, owner test red |
| **C3 crew** (sonnet) | `next/sheets/crew.js`, `test_next_s2.js` (the crew sheet's existing suite; add cases only) | `incidentRecord` writes `busId` when the person's `busId` names a live bus; after saving an Accident the sheet shows `clOffer` + Done (the kit's `toast(text)` has no action, so the spec's fallback applies) | `NextClaim` words; `App.open('claim', { incidentId })` | new cases: record has `busId` for a seated person and no key for an unseated one; Accident save draws the offer, other kinds close as before; offer opens `claim` with the new id. Mutation: drop `busId`, red |
| **C4 person page** (sonnet) | `next/screens/fleet.js`, `test_next_person_claim.js` (new) | row after Incidents for `logIncident` + untold accident: `Kit.row({ act: 'n4Claim', ... })` per UI section 6; handler opens `claim` | `NextClaim.untoldFor(read, driverId, now)` | new suite: the row appears for the newest untold accident only, red icon when late, absent without `logIncident` or with none, tap opens `claim`. Mutation: ignore the cap, red. (Does not edit `test_next_owner.js`, which C2 owns) |
| **C5 setup** (sonnet) | `next/sheets/setup.js`, `test_next_s10.js` (setup's existing suite; add cases only) | `Kit.group({ head: W.t('clInsurers') })` under the existing groups: one row per insurer, then "Add an insurer"; each opens `insurer` | `root.Claim.insurersOf(garage)`; `App.open('insurer', { id } | {})` (C1) | new cases: one row per insurer, amber sub with no address, add row opens `insurer` with `{}`; hidden offline as the rest of setup. Mutation: drop the group, red |

No file appears twice in the files column.

## C1's exports (what C2-C5 are written against)

```
NextClaim.WORDS                                   // { clX: { en, hi } }, registered into W at load (strings only)
NextClaim.hoursWords(h) -> string                 // Claim.hoursWords with clHoursLeft1/N, clHoursLate1/N
NextClaim.inboxItems(read, now) -> [{             // from Claim.attentionItems(read, now); [] when root.Claim absent
    incidentId, driverId, late: bool,
    basis: number|null,                           // late: h.n; else (now - from) / 3600000; no time: null
    hours: number|null,                           // h.n, for actHours
    title, why,                                   // clRowT / clRowNoBus, clRowWhy / clRowWhyLate, already filled
    facts: [{ word, value }]                      // Bus, Driver, Insurer
  }]
NextClaim.untoldFor(read, driverId, now) -> { incidentId, late, sub } | null   // newest untold accident only
sheets: 'claim' { incidentId }   'claimTold' { incidentId }   'insurer' { id? , forPolicy?, back? }
```

`read` is the Inbox's reader shape (`read(store) -> rows`), the same one `Claim.attentionItems` takes.

## Seams I am not certain about

- The blocker above.
- `Kit.photo` is a camera input, not a 40 px thumbnail: C1 draws the attachment thumbnail as a plain `<img>` in
  `claim.css` (`cl-`), not through `Kit.photo`.
- `Kit.field` has no textarea and no select: C1 writes those two as raw markup with the kit's classes
  (`k-field`, `k-field-in`), as the spec's own select line already does.
- Drafts: v2 keeps them in IndexedDB through `D.put` (claims.js:1192), not localStorage. "The same local draft key"
  means the same store and key; C1 must read claims.js for it, not invent one.
- Words: the index.html shim registers v2 plurals as `<id>` / `<id>One` only while v2 data modules load; claims.js
  loads after the restore, so with the guard its words are never registered in Saathi Next and `Claim.say` returns
  English. Any `Claim.*` function that returns words (`stopWords`, `hoursWords`, `failWords`) must not be drawn
  directly by C1; C1 maps to `cl*` itself.
- `test_next_caps.js` loads every `next/sheets/*.js` in node with no `root.Claim`: `claim.js` must load without it.
- Reachability for `sendClaim`: relies on the static walk seeing `sheet: 'claim'` in inbox.js's links. If the walk
  does not read Inbox link objects, C2 reports it rather than adding an ALLOWLIST entry.
