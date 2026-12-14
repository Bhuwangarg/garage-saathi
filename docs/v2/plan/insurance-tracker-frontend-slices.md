# Insurance tracker: the frontend cut

**Stage 3, client side. Slug: `insurance-tracker`. This is the cut, not the build.**
Written 2026-12-14. Inputs: `docs/v2/plan/insurance-tracker-ux.md` (stage 1, 7effd24) and
`docs/v2/plan/insurance-tracker-ui.md` (stage 2, 754e805), both signed off; the six decisions the integrating session
made for stage 3 (§0.1); and the code the feature lands on, read for this cut. Precedent for the shape:
`outside-repair-frontend-slices.md`.

**The backend contract is `insurance-tracker-contract.md`.** It was absent when this cut was first drafted and was
published before it was finished. The cut was then aligned to it: store names, ids, field names, the document rule,
the one save and `DOC_MAX_MB = 3`. Wherever this file cites a contract section, the contract wins over the UI spec. Only two files read a policy or claim field directly, `v2/ui/policy.js` (IN2) and
`v2/ui/claims.js` (IN1). So a later contract change (its §12) lands in those two and nowhere else.

This session dispatches no builder, writes no screen and runs no git command. **Builders run no git command either.**
Up to five of them share one tree at a time, and the integrator commits.

---

## 0. What decides the cut

### 0.1 The six decisions this cut builds to (integrating session, 2026-12-14)

1. **The policy document.** An **image** goes on the bus's Insurance paper `photo`, as today, and only there; the
   record's `pdf` is left as it was. A **PDF** goes **only** on the policy record's `pdf` (`[url]`, a list of one,
   owner and supervisor only), and the paper's `photo` is left as it was (contract §4.1.2). The document of a policy
   is `record.pdf[0]`, else `paper.photo`. v2's policy sheet draws a document tile for a PDF. The server refuses a
   PDF on a paper (contract §6.4), so v1 never sees one. This replaces UI §4.1's "writes the document onto the policy
   in force and its paper".
2. **One policy record per bus per policy term**, id **`po-<busId>-<expiry YYYY-MM-DD>`** (contract §4.1.1). A renewal
   has a new expiry and so a new id, and the history is kept. This answers UI §12.3. A correction that moves the
   expiry writes the new id and a **tombstone** of the old one with `correctedTo` (contract §4.1.3).
3. **Claim follow-up notes are their own append-only records** in **`claimnotes`**, ids `cn-<device id>` minted when
   the box is first typed into and reused on retry (contract §4.2). This answers UI §13's "merged as an append-only
   list by id".
4. **"Not on the road" lives with the policy records**: `off-<busId>`, `kind: 'off'`, `on` boolean. In hand is
   `hand-<busId>`, `kind: 'hand'` (contract §4.1.4, §4.1.5). Neither is ever on the bus.
5. **New capability `insurance`** (owner, supervisor). Screens go from **13 to 15** (Policies, Claims). The tests that
   pin the count are changed on purpose, in their own slice (IN0), with the reason.
6. **Stage 3 measures** the Policies draw at 273 buses and at a 3x fixture (819). One slice (IN7) exists for that.

**From the contract, binding on this cut** (contract §0, §5, §12):
- **`DOC_MAX_MB` is 3, not 4.** The 4 MiB limit is on the base64 body. This replaces UI §3.2's `poDocBig` limit.
- **One save is one `DB.putMany`**: the bus (its paper changed by round 9's rule), `po-...` (plus the old id's
  tombstone on an expiry-moving correction), and `hand-<busId>` with `on: false` when the mark was on (renew and add).
  Then, online only, `meta/garage`'s `policyInsurer[numberKey]`.
- **The walk calls `Sync.kick()` after each save** (contract §5.3).
- **Who and when are the server's.** `enteredBy/At`, `changedBy/At`, every `by/at`, `numberKey` and `closeLog` are
  never trusted from the client, and `closeLog` is never written by it.

### 0.2 What the code says, measured for this cut, that the specs do not

- **The icon set is already at 34 of 34, not 31.** UI §0 says "the set goes from 31 to 32 of its 34". That is wrong.
  `node -e` over `v2/ui/icons.js` counts **34** (`seat`, `challan` and `count` came after the spec's count was taken).
  `shield` is the **35th**. Two tests pin exactly 34: `test_v2_buses.js:1519` ("the set is 34 marks and this slice spent
  none of a 35th") and `test_v2_fuel.js:412` ("the icon set is at its cap and this slice may not grow it"). Adding
  `shield` means moving both pins to 35 on purpose. This cut does that in IN0, with the reason (UI §0: two `doc` marks
  side by side on the owner's rail is the `tyre`/`battery` problem). **Seam S1 says the owner or integrator should
  confirm a 35th mark.** If refused, the only change is that IN0 does not add `shield`, and Policies and the insurance
  rows draw `doc`.
- **The paper write already exists, in one place, and is exported.** `Buses.paperDocsSaved(docs, { word, oldNumber,
  had, number, expiry, photo, who, now })` (`v2/screens/buses.js`, exported at :2699) is round 9's change/new-number/
  re-add rule, mutation-tested in `test_v2_buses.js` R9.2. The policy save calls it at call time and does not write a
  second copy of that rule.
- **The garage-row write exists, privately.** `writeGarage(change)` in `v2/ui/claims.js:~1793` does "read again,
  change one key, write back whole", and it refuses a `_redacted` copy. The walk's "new insurer by name" and the
  `policyInsurer` link need exactly that. IN1 exports it, so there is one writer of `meta/garage`. That is why IN1 is
  order 0 and the policy sheets (IN2) are order 1.
- **One card's repair cost exists.** `Cost.forCard(card, rows)` (`v2/cost.js:328`) is "the old app's jobCost", the
  per-card cost Buses card 5 adds up. "Our repair cost so far" (UI §6.2) is a sum of it, with its "not complete" left
  list carried.
- **A not-claimed claim would be drawn as a live draft in two places.** `Claim.rowState` feeds People's Incidents card
  (`people.js:1627-1640`) and the bus page's claims card (`buses.js:1636-1650`), and both treat every state that is not
  `sent` or `told` as a draft with hours left. After UI §6.6 a "Not claimed" accident would read "N hours left to tell
  the insurer". So `people.js` (that one function) goes to IN1, and `buses.js` is IN5's.
- **Adding two `Caps.SCREENS` entries turns `test_v2_browserpath.js` red until the two screen modules exist and are
  wired.** ("every screen registered itself": `Router.moduleFor(id)` for every SCREENS id.) That is a seam with a
  timing, not a cut error (S2): `caps.js` is one file and cannot be split between IN0 and the screens.

### 0.3 The layering

```
order 0   IN0 capability, icon, screen count            IN1 the claim: "what has happened since" + its rules
order 1   IN2 the policy rules and sheets (policy.js, insurance.css)
order 2   IN3 Policies + the walk    IN4 Claims    IN5 Buses    IN6 Attention
order 3   IN7 the measurement, the layout sweep entries, the browser path
```

A slice consumes only names from a lower order. The screens (order 2) never call each other: they meet through
`Policy.*` (IN2), `Claim.*` (IN1) and `Router.go(id, params)`.

**One rule, one place** (UI §0, "every reader of 'is this bus insured' calls `Policy.stateOf`"). Here that means:
**no slice but IN2 reads a field of a policy record, and no slice but IN1 reads a claim step field or a follow-up
note.** Screens get data from `Policy.*` and `Claim.*` and words from their own tables. That is what keeps a later contract
change (its §12) to two files.

---

## 1. The table

`✱` = new file. **Every file appears in exactly one row**, checked in §3. Each slice owns its existing test file as
well as its new one, so an assertion this feature **changes** is changed by the builder whose change it is.
`scripts/predeploy-gate.sh` is the reviewer's check that none was weakened instead.

| Order | Slice | Files it owns | Exports | Consumes | The check that proves it works |
|---|---|---|---|---|---|
| **0** | **IN0: the capability, the mark, the count 13 -> 15** | `v2/caps.js`, `v2/ui/icons.js`, `v2/ui/tokens.css` (one comment only), `test_v2_router.js`, `test_v2_shell.js`, `test_v2_ui.js`, `test_v2_fuel.js` (line 412 only), `test_v2_buses.js` (line 1519 only), `test_v2_caps_insurance.js` ✱ | `Caps.PERMS.insurance`; `Caps.SCREENS.policies`, `Caps.SCREENS.claims`; `RAIL_OFF.supervisor` + `'policies','claims'`; `icon('shield')` | nothing | `test_v2_caps_insurance.js`: `insurance` is exactly `['owner','supervisor']` **and equals `fleet` as a set**; Policies declares `['insurance']` and Claims `['logIncident']`; orders 6 and 7, Me 15; for **store, mechanic, crewmanager, office, driver, conductor**, `Caps.holds(r,'policies')` and `Caps.holds(r,'claims')` are false. Router: 15 screens, 14 destinations, owner desk 14 items and no More, supervisor desk More = `policies, claims, money, people, reviews`. Break it: add `'office'` to `insurance` -> red; drop `'claims'` from `RAIL_OFF` -> red. |
| **0** | **IN1: the claim after the insurer was told** | `v2/ui/claims.js`, `v2/ui/claims.css` (append §9.2 only), `v2/screens/people.js` (`claimRow` only), `test_v2_claims.js`, `test_v2_people.js`, `test_v2_claim_since.js` ✱ | `Claim.QUIET_DAYS`, `Claim.NOTE_STORE`, `Claim.addNote`, `Claim.stageOf`, `Claim.stageWords`, `Claim.isOpen`, `Claim.isClosed`, `Claim.lastWritten`, `Claim.amountsOf`, `Claim.repairSoFar`, `Claim.quietItems`, `Claim.notesOf`, `Claim.writeGarage`; `Claim.stateOf`/`rowState` gain `'notclaimed'` (§2.1) | existing `Claim.*`; `Cost.forCard`; `V2.*`; `W.register`; `claimnotes` and the `claims` delta (contract §4.2, §4.3) | `test_v2_claim_since.js`: the stage is the furthest step filled and **there is no `<select>` in the since region**; a follow-up has **no** edit or delete control and two notes with the same text and different ids are both kept; `quietItems` gives a row at 14 days and none at 13, a row on the look-again day, and none for a closed claim; Settled is `aria-disabled` until Paid; "Our repair cost so far" is never written into `estimate.amount`; a not-claimed accident leaves `Claim.attentionItems` and People's Incidents card says "Not claimed", not hours. Break it: make `stageOf` return `'told'` always -> red. |
| **1** | **IN2: the policy rules, the four sheets, the off-road panel, `insurance.css`** | `v2/ui/policy.js` ✱, `v2/ui/insurance.css` ✱, `test_v2_policy.js` ✱ | `Policy.*` (§2.2): constants, `idOf`, `offId`, `handId`, `docOf`, `stateOf`, `listOf`, `walkList`, `attentionItems`, `renewDates`, `badgeHtml`, `stateSentence`, `docTile`, `isPdf`, `formHtml`, `formVals`, `formReason`, `formWarnings`, `save`, `markOff`, `backOn`, `markInHand`, `clearInHand`, `offPanelHtml`, `open`, `renew`, `add`, `correct`, `STORE`, `say`; the class contract of §2.4 | IN0 (`insurance`, `shield`); IN1 (`Claim.policyKey`, `Claim.paperInForce`, `Claim.insurersOf`, `Claim.insurerFor`, `Claim.insurerProblem`, `Claim.writeGarage`); `Buses.paperDocsSaved` (call time); `V2.openSheet/closeSheet/confirmDialog/toast/shrinkPhoto`, `photoCapture`, `Sync.uploadPhoto/queuePhoto/kick`, `figure`; `DB.putMany`; `policies` (contract §4.1) | `test_v2_policy.js`: `stateOf` is `expired` at -1 day, `soon` at 45 and 0, `insured` at 46, `none` with no paper, `offroad` when `off-<bus>.on` whatever the paper says; the record chosen and `oldAppDates` exactly per contract §4.1.6 step 3; "Details missing" for a paper with no record, never counted `none`; a `po-` record whose paper is missing changes **no** state (contract §5.2, fails closed); `renewDates` of an expiry of 15 Mar 2026 gives 16 Mar 2026 to 15 Mar 2027; the Renew form's IDV is **empty** with `poIdvWas` beside it; **a PDF save writes `record.pdf = [url]` and leaves `paper.photo` as it was, and an image save writes `paper.photo` and leaves `record.pdf`**; a renewal is one `putMany` of the bus, a **new** `po-` id and `hand-<bus>` `on:false`, and the old paper is **not** removed; a correction that moves the expiry writes the old id's tombstone with `correctedTo`; offline, the insurer select is `disabled` and `save` writes no `meta/garage`; a 3.1 MB file is refused on the device (`DOC_MAX_MB = 3`); `attentionItems` gives band-1 `expired` at 60 days past and the counted `none` row at 61. Break it: set `SOON_DAYS = 30` -> red; pre-fill the IDV -> red; write a PDF to `paper.photo` -> red. |
| **2** | **IN3: Policies (the register) and the walk** | `v2/screens/policies.js` ✱, `test_v2_policies.js` ✱ | the screen `policies`; `root.Policies` = `{ render, mount, unmount, listHtml, walkHtml, _walk }` for the tests | IN0, IN2 (`Policy.*`, §2.4 classes); `Seats`, `Cache`, `Router`, `Shell.into`, `emptyState`, `errorState`, `offlineState`, `skeleton` | `test_v2_policies.js`: on the live shape (30 lapsed papers with no number, 243 none) the tiles read **30, 243, 0, 0, 0** and the Fill button says **273**; the list order is expired (longest first), none, soon, insured, off road; 273 rows draw in **one** `insertAdjacentHTML` with the 200 cap and "Show 73 more"; the markup has **no** `role="tab"`, filter or sort; the walk carries insurer, cover, start and expiry and **never** number, premium, IDV or document; Skip puts the bus at the end once; a bus that gained a policy since the walk began is passed over with `poPassed`; there is no `V2.confirmDialog` between buses. Break it: carry the number -> red; drop the cap -> red. |
| **2** | **IN4: Claims (the list)** | `v2/screens/claims.js` ✱, `test_v2_claims_screen.js` ✱ | the screen `claims`; `root.Claims` = `{ render, mount, unmount, listHtml }` | IN0, IN1 (`Claim.isOpen/isClosed/stageOf/stageWords/amountsOf/lastWritten/QUIET_DAYS/open`), IN2's §2.4 classes (`.cs*`, `.po-sec`, `.po-row`) | `test_v2_claims_screen.js`: open claims are ordered by days since last written, most first; the three totals add only **open** claims, and **Received leaves cashless out** and says so (`csCashless`); a total is never drawn without the count line; closed claims sit below under their own heading; 0 claims draws `csEmpty` and **no totals**; route param `claim` calls `Claim.open(id)`. Break it: add a cashless amount into Received -> red. |
| **2** | **IN5: Buses, the Insurance row** | `v2/screens/buses.js`, `test_v2_insurance_buses.js` ✱ | nothing new | IN0, IN1 (`'notclaimed'` in `rowState`), IN2 (`Policy.open`, `Policy.SOON_DAYS`, `Policy.docTile`, `Policy.isPdf`) | `test_v2_insurance_buses.js`: for owner and supervisor, pressing the Insurance row calls `Policy.open(busId)` and the other four rows still open round 9's paper sheet; an Insurance paper 40 days out is "expiring" and a Fitness paper 40 days out is **not**; a `.pdf` paper photo draws `Policy.docTile`, never an `<img>`; a not-claimed accident on the claims card reads `pcClosedNot`, not hours. **`test_v2_buses.js` stays green unchanged** (IN0 holds its one icon pin). Break it: use 30 for Insurance -> red. |
| **2** | **IN6: Attention, insurance rows and quiet claims** | `v2/screens/attention.js`, `test_v2_attention.js`, `test_v2_insurance_attention.js` ✱ | nothing | IN0, IN1 (`Claim.quietItems`, `Claim.stageWords`), IN2 (`Policy.attentionItems`) | `test_v2_insurance_attention.js`: on the live shape **exactly one** insurance row, "273 buses have no current insurance recorded", and **no band-1 row**; a policy lapsed 10 days is band 1 `crit`, lapsed 61 days is folded into the counted row; 30 days left is band 4 `warn`, 10 days left is band 4 `crit`; an in-hand bus keeps its row with `attInsHand` in the reason; an off-road bus gives no row; `busPaper` gives **no Insurance row** and a Fitness row as before; a store login gets neither kind; a quiet claim is band 3 and presses to `claims` with `{ claim }`. Break it: drop the 60-day split -> red (30 band-1 rows). |
| **3** | **IN7: measure the draw; sweep and walk the new screens** | `scripts/measure-policies.js` ✱, `v2_layout_screens.js`, `test_v2_insurance_browser.js` ✱ | nothing | everything above, wired (§4) | `scripts/measure-policies.js` prints **three runs** each for the register's first draw at **273** and **819** buses (live shape and all-insured shape), at 1024x768 desk, with the machine named. No time threshold. It exits 1 when a run drew other than `min(200, n)` rows or a row lacks its shield, badge or sub. `test_v2_insurance_browser.js`: owner, from Attention's per-bus row to a saved renewal in **4 presses** plus typing (UX §7), and the walk's Save and next by keyboard alone (Tab order of UI §3.5, Enter submits). Break it: a render that skips `.badge` -> exit 1. |

**8 slices, 31 files, each in exactly one row.**

### 1.1 Who runs on which model

- **`sonnet`: IN0, IN4, IN5.** The spec leaves them no decision: table edits and pins, one list with one sort, one row's
  branch and one constant.
- **`opus`: IN1, IN2, IN3, IN6, IN7.**
  - IN1 adds four in-place step forms, the close and reopen, and a new state to a live sheet, and touches People.
  - IN2 is the one place for every policy rule, plus four sheets and the two-write save.
  - IN3 is the walk: focus, the carry, re-reading before each bus, the upload running on behind.
  - IN6 changes a live kind's meaning and adds the per-row band split.
  - IN7 must measure honestly on a shared machine.

---

## 2. The seams, written out (the later slices are written against these names)

### 2.1 IN1's additions to `v2/ui/claims.js`, verbatim

The existing exports stay, with the same names and meanings. Added:

```
Claim.QUIET_DAYS                         // 14 (UI 5.2; UX 3 G "not a setting")
Claim.stateOf(cl)       -> 'draft' | 'sent' | 'told' | 'notclaimed'      // 'notclaimed' NEW (UI 6.6)
Claim.rowState(inc, cl, garage, buses, now)
                        -> as today, plus { state: 'notclaimed', at, why }   // People and Buses draw it (IN1, IN5)
Claim.NOTE_STORE = 'claimnotes'         // the one place the name is spelled (contract 4.2)
Claim.isOpen(cl)        -> boolean       // (sentAt or toldOtherWayAt) and closed == null (contract 4.3, UI 6.5)
Claim.isClosed(cl)      -> null | cl.closed   // { how: 'settled'|'rejected'|'withdrawn'|'notclaimed', date, why, by, at }
Claim.addNote(incidentId, text, lookAgain) -> Promise<note>
                        // DB.put('claimnotes', { id: 'cn-<device id>', claimId: 'cl-<incidentId>', incidentId, text,
                        // lookAgain }) -- the id minted when the box is first typed into after a clear, REUSED on retry
                        // (contract 4.2, 5.1); by/at left to the server
Claim.stageOf(cl, now)  -> 'told' | 'number' | 'surveyed' | 'estimate' | 'approved' | 'paid'   // the furthest filled (UI 6.1)
Claim.stageWords(cl, now) -> { text, tone }  // the badge words: stage, or the closing ("Settled {date}") when closed;
                                             // 'told' -> pcStateToldShort. Used by Claims and Attention.
Claim.notesOf(incidentId, notes) -> [note]   // newest first; notes = claimnotes rows with claimId 'cl-<incidentId>'
Claim.lastWritten(cl, notes) -> { at, by } | null
                        // contract 4.3 exactly: latest of sentAt, toldOtherWayAt, claimNoAt, every step's at, every
                        // closeLog[].at, every note's at; a note not yet pushed counts its local updatedAt
Claim.amountsOf(cl)     -> { claimed: n|null, approved: n|null, received: n|null, cashless: n|null }
                        // estimate.amount, approved.amount, paid.amount when paid.how=='us', paid.amount when 'cashless'
Claim.repairSoFar(cl, inc, rows) -> { total, cards, since, complete, left } | null
                        // sum of Cost.forCard over jobcards on the claim's bus with enterAt >= the accident's day;
                        // null with no bus. Shown, never copied (UI 6.2).
Claim.quietItems(read, now) -> [{ incidentId, claimNo, reg, driver, stageText, lastAt, lastBy, days, look, note }]
                        // open claims only; days >= QUIET_DAYS since lastWritten, or a note's lookAgain <= today
                        // with nothing written since it. `look` true for the second kind. (UI 5.2)
Claim.writeGarage(change) -> Promise<garage>   // the existing private function, exported unchanged
```

`stageWords` registers and owns every `pcStage*` and `pcClosed*` id. Attention and Claims draw the stage only through
it. That way "the same words are the stage in Claims and in Attention's reason" (UI §6.1) is one table.

### 2.2 IN2's `v2/ui/policy.js`, verbatim

Plain script, ES5, `(function (root) { ... })(window)`, `root.Policy` plus `module.exports`, as `claims.js`. The pure
half takes rows and `now` and reads no `DB`, no `S.cache` and no clock. The sheet half resolves every neighbour at
call time.

```
Policy.SOON_DAYS = 45   Policy.URGENT_DAYS = 15   Policy.SAFETY_DAYS = 60   Policy.DOC_MAX_MB = 3   // contract 12.1
Policy.STORE = 'policies'          // the ONE place it is spelled (contract 4.1)
Policy.idOf(busId, expiryDay) -> 'po-<busId>-<YYYY-MM-DD>'   Policy.offId(busId)   Policy.handId(busId)
Policy.docOf(record, paper) -> { url, type: 'pdf'|'image' } | null   // record.pdf[0], else paper.photo (contract 4.1.2)
Policy.say(id, vals, n)            // its own words, for the screens that draw its badges

// pure: read = function (storeName) -> rows | null, as Attention's read
Policy.stateOf(bus, records, now, garage?)
    -> { state: 'offroad'|'none'|'expired'|'soon'|'insured', days: n|null, urgent: bool,
         paper: doc|null, record: rec|null, insurer: {id,name}|null,
         inHand: { by, at, note }|null, offroad: { reason, otherWhy, by, at }|null,
         detailsMissing: bool, missing: ['insurer'|'document'|'premium'], oldAppDates: bool,
         docState: 'none'|'sent'|'sending'|'failed', doc: { url, type: 'pdf'|'image' }|null }
    // contract 4.1.6, steps 1-5, in that order and nothing else. `records` = this bus's `policies` rows (all three
    // kinds); a `po-` row matches the paper by numberKey (server-written; fall back to Claim.policyKey(number) for a
    // row not yet pulled back). garage absent => insurer null => 'insurer' missing
Policy.listOf(read, now)  -> { counts: { expired, none, soon, insured, offroad },
                               sections: [ { key, rows: [ { bus, st } ] } ] }   // UI 2.1 order and ties
Policy.walkList(read, now) -> [busId]          // expired then none, by registration inside each, offroad left out (UI 3)
Policy.attentionItems(read, now)
    -> [ { kind: 'soon'|'urgent'|'expired', busId, reg, days, inHand: { name, at }|null } ...,
         { kind: 'none', count, a, b } ]       // the counted row only when count > 0 (UI 5.1)
Policy.renewDates(oldExpiryMs) -> { start, expiry }   // start = old + 1 day; expiry = start + 1 year - 1 day, local days

// drawing pieces the screens reuse
Policy.badgeHtml(st)               -> '<span class="badge ...">'   (UI 2.2 .act)
Policy.stateSentence(st)           -> string                        (UI 2.2 "state sentence" + the " · " parts)
Policy.docTile(doc, o)             -> html   // a photo -> .photo-img at --thumb; a PDF -> the `doc` mark, name, size
Policy.isPdf(urlOrType)            -> boolean

// the one form (UI 3.2), used by the walk, Renew, Add and Correct
Policy.formHtml(o)   // o: { mode: 'walk'|'renew'|'add'|'correct', bus, st, garage, online,
                     //      carried: { fromReg, insurerId, cover, start, expiry }|null, values }
Policy.formVals(formEl)            -> { insurer, newInsurer, number, start, expiry, premium, idv, cover, doc }
Policy.formReason(vals, ctx)       -> null | { id, field }      // UI 3.3, the first that applies
Policy.formWarnings(vals, ctx)     -> [ { id, vals } ]          // poPast, poOddLength, poSameNumber, poSameAsOld

// writes: all local, all stamped who/when; none waits for the network
Policy.save(o) -> Promise<{ ok, record, paper, reason? }>
    // o: { mode, busId, vals, now, who }. ONE DB.putMany (contract 5.2): the bus with its Insurance paper through
    // Buses.paperDocsSaved (an image rides as `photo`; a PDF NEVER does and leaves `photo` as it was); the record
    // `po-<busId>-<expiry>` (new for walk/add/renew; for correct the same id, or a new id + the old id's tombstone
    // { id, kind:'policy', busId, _deleted:true, correctedTo } when the expiry moved); `hand-<busId>` { on:false }
    // when it was on (renew, add). `pdf: [url]` for a PDF; `how`, `renews`, `correctedFrom` as contract 4.1.1;
    // never numberKey, enteredBy/At, changedBy/At. THEN, online and an insurer chosen: Claim.writeGarage sets
    // policyInsurer[policyKey(number)] (and adds a new insurer by name). Then Sync.kick(). Renew never marks the
    // old paper removed.
Policy.markOff(busId, reason, other) / Policy.backOn(busId) -> Promise
Policy.markInHand(busId, note) / Policy.clearInHand(busId)   -> Promise
Policy.offPanelHtml(o)             // o: { walk: bool } -> the .po-off panel (UI 7.1)

// the sheets (UI 4); each a V2.openSheet, data-sheet as the spec names
Policy.open(busId)   Policy.renew(busId)   Policy.add(busId)   Policy.correct(busId)
```

**The document** (contract §8):
- **A picture** takes the paper sheet's path as it is today: shrunk (`V2.shrinkPhoto`, 1,400 px), sent through
  `Sync.uploadPhoto`, written to the paper's `photo`.
- **A PDF** is sent as it is, as a `data:application/pdf` URL. It is checked against `DOC_MAX_MB = 3` on the device
  first. Online it goes through `Sync.uploadPhoto`, and the URL is written as `pdf: [url]` in the save. If the upload
  cannot go now, `Sync.queuePhoto('policies', id, 'pdf', dataUrl)` holds it. The backend's B3 puts `policies` in
  `PHOTO_STORES` and `JOINED.policies = ['pdf']`, so the bytes stay off the wire and come back on the list after a
  reload.
- A PDF is never made smaller, so a size refusal is final, and the tile says "Not sent".
- A document is never shown as attached before the upload answers.

### 2.3 What the screens call on each other: nothing. Routes and params only

| From | To | Call |
|---|---|---|
| Policies Fill button, Attention's counted row | the walk | `Router.go('policies', { walk: 1 })` |
| Attention's per-bus insurance row | Renew over the register | `Router.go('policies', { bus: id, sheet: 'renew' })` |
| Policies row, the bus page's Insurance row | the policy sheet | `Policy.open(busId)` |
| Attention's quiet-claim row | Claims, then the claim | `Router.go('claims', { claim: incidentId })` |
| Claims row | the claim sheet | `Claim.open(incidentId)` |

### 2.4 The CSS class contract. IN2 writes `insurance.css`, IN3/IN4 consume it

`v2/ui/insurance.css` is UI §9.1 **verbatim**: `.po`, `.po-counts`, `.po-count` (+ `.bad|.warn|.ok|.dim`), `.po-bar`,
`.po-sec`, `.po-row` (+ the `.lead` tones and the desk two-column `.txt`), `.po-hand`, `.po-walk`, `.po-walk-top`,
`.po-walk-n`, `.po-who`, `.po-reg`, `.po-carried`, `.po-acts`, `.po-two`, `.po-was`, `.po-docbox`, `.po-off`, `.cs`,
`.cs-totals`, `.cs-row` (+ tones). The Claims row carries **both** `.cs-row` and `.po-row` (UI §9.1's last line).
`claims.css` gains UI §9.2 verbatim (IN1): `.pc-step`, `.pc-step-form`, `.pc-pay`, `.pc-close`, `.pc-note-t`.
Reused unchanged: `.bs-fresh`, `.bs-find`, `.pe-claim-*`, `.pe-docnum`, every `components.css` class. **No token, no
literal colour, and no icon beyond `shield`.**

### 2.5 Where the backend contract binds this cut (aligned to `insurance-tracker-contract.md`)

| Question | The contract's answer | Read or written only in |
|---|---|---|
| Policy store | `policies`, keyed `id` (§0.2, §4.1) | `policy.js` (`Policy.STORE`); IN3/IN6's `stores:` lists read `Policy.STORE`, never a literal |
| A policy term | `{ id: 'po-<busId>-<expiry>', kind: 'policy', busId, number, start: 'YYYY-MM-DD'\|null, expiry: 'YYYY-MM-DD', premium, idv, cover: 'comp'\|'tp'\|null, pdf: [url] (0..1), how, renews, correctedFrom }` + server-only `numberKey`, `enteredBy/At`, `changedBy/At` (§4.1.1) | `policy.js` |
| Dates | the local day as `YYYY-MM-DD` strings on the record. The paper keeps round 9's ms expiry. `Policy.idOf` turns the paper's expiry into the local day | `policy.js` |
| The marks | `off-<busId>` `{ kind:'off', on, reason: 'sold'\|'scrapped'\|'duplicate'\|'notours'\|'other', otherWhy }`; `hand-<busId>` `{ kind:'hand', on, note }`; cleared by `on:false`, never deleted (§4.1.4-5) | `policy.js` |
| The document | `record.pdf[0]`, else `paper.photo` (§4.1.2). A PDF on a paper is refused by the server (§6.4) | `policy.js` (`Policy.docOf`); IN5's guard tile |
| Correction | same id when the expiry is unchanged; else new id + tombstone `{ _deleted:true, correctedTo }` (§4.1.3) | `policy.js` |
| The state of a bus | §4.1.6, steps 1-5: the client's one rule | `Policy.stateOf` only |
| Follow-ups | `claimnotes`: `{ id: 'cn-<device id>', claimId: 'cl-<incidentId>', incidentId, text 1..500, lookAgain: 'YYYY-MM-DD'\|null }` + server `by`, `at`; never edited or deleted (§4.2) | `claims.js` |
| The claim delta | `survey {name, phone, date}`, `estimate {amount, date}`, `approved {amount, date, note}`, `paid {how:'us', amount, date, ref}` or `{how:'cashless', garage, amount\|null, date}`, `closed {how, date, why}`\|null; server-only `by/at` per step and `closeLog` (§4.3). Reopen writes `closed: null`. "Not claimed" is `closed.how == 'notclaimed'`, only on a claim neither sent nor told | `claims.js` |
| Not-claimed on send | 409 `not_claimed`, drawn with `pcFailOther` (§2.1) | `claims.js` |
| Read roles | `policies` = `insurance` = owner, supervisor; `claimnotes` = the claim's set (§3) | server; IN0 asserts the client half |

The client data layer is the **backend's slice B3**: `v2/db.js` (`policies`, `claimnotes`, `DB_VERSION` 30 -> 31),
`v2/sync.js` (`STORES`, `PHOTO_STORES` + `'policies'`, `JOINED.policies = ['pdf']`) and `test_v2_outside_db.js`. **No
frontend slice lists those files.** `v2/caps.js` is **IN0's** (contract §8). The backend does not touch it, and its
`v2_perms.INSURANCE_ROLES` equals `Caps.PERMS.insurance` (contract §1).

### 2.6 Word ids, partitioned (`W.register` throws on a second registration of an id)

| Slice | Ids it registers (UI spec ids; Hindi as `[HI DRAFT]` with `// NEW (draft)`) |
|---|---|
| IN1 | every new `pc*` in UI §6 (`pcStage*`, `pcClosed*`, `pcSince`, `pcNotYet`, `pcStepWrite`, `pcStep*`, `pcSurvey*`, `pcEst*`, `pcAmountOn`, `pcRepairSoFar`, `pcRepairNone`, `pcAppr*`, `pcPaid*`, `pcCashLine`, `pcShort`, `pcFollow*`, `pcLookAgain`, `pcLookOn`, `pcMore`, `pcCloseH`, `pcSettle*`, `pcReject*`, `pcWithdraw*`, `pcClosedToast`, `pcClosedBy`, `pcReopen*`, `pcNotClaim*`, `pcNeedWhy`, `pcBackToClaim`, the `pc` copy of `peSaveFailed`) |
| IN2 | every `po*` drawn by the sheets, the form, the off panel, the badges and the state sentence: `poB*`, `poSub*`, `poNoInsurer`, `poInHand`, `poDetailsMissing`, `poOldApp`, `poDocSending`, `poInsurer`, `poIns*`, `poNumber`, `poSameNumber`, `poStart`, `poExpiry`, `poPremium`, `poIdv`, `poIdvWas`, `poPremWas`, `poCover*`, `poDoc*`, `poFrom`, `poCarriedHint`, `poCarriedClear`, `poNeed*`, `poStartAfter`, `poPast`, `poOddLength`, `poSaving`, `poNotSaved`, `poSheetTitle`, `poOldAppWhy`, `poOldAppFix`, `poHand*`, `poInHandLine`, `poRenew*`, `poAdd*`, `poInForce`, `poPeriod*`, `poEnteredBy`, `poByOn`, `poPaperOnly`, `poMissing`, `poMiss*`, `poCorrect*`, `poEarlier`, `poRemoved`, `poOpen`, `poMore`, `poOffBtn`, `poBackOn*`, `poOff*` (UI 7.1/7.2), `poNoNumber`, `poSameAsOld`, `poBackToPolicy`, `poRenewed`, `poSave`, `poCorrected` |
| IN3 | `scPolicies`, `poCountBuses`, `poC*` (tiles), `poFill*`, `poSearch`, `poSec*`, `poShown`, `poEmpty*`, `poNoMatch`, `poReadFail`, and the walk's own: `poStop`, `poPassed`, `poWalkN`, `poSavedLine`, `poSkippedLine`, `poOffLine`, `poDocsUp`, `poNoMake`, `poSeated`, `poNobody`, `poLast`, `poNever`, `poDrive`, `poNoDrive`, `poSaveNext`, `poSkip`, `poLeave*`, `poDocFailedLater`, `poWalkDone`, `poWalkTally`, `poWalkAgain`, `poBack`, `poWalkNone` |
| IN4 | `scClaims`, every `cs*` in UI §7.0 |
| IN5 | none (the not-claimed badge draws `Claim.say('pcClosedNot')`) |
| IN6 | `attInsSoon`, `attInsToday`, `attInsExpired`, `attUnitBus`, `attInsHand`, `attInsNoneT`, `attInsNoneWhy`, `attInsNoneA`, `attInsNoneB`, `attClaimQuiet`, `attClaimQuietNoNo`, `attClaimLook`, `attClaimLookNoNo`, `attClaimQuietWhy`, `attClaimLookNote` |

**Overlaps: none, checked by hand.** `poMore`, `poOffBtn`, `poNoNumber` and `poFrom` are each drawn by both the sheet
and the walk, so they are IN2's, and IN3 draws them through `Policy.say`.

---

## 3. Files owned by no slice

`v2/index.html`, `v2/sw.js`, `test_v2_boot.js`, `v2/db.js`, `v2/sync.js`, `test_v2_outside_db.js` (those three are
the backend's B3), `v2/cache.js`, `v2/pullapply.js`, `v2/router.js`, `v2/shell.js`,
`v2/ui/components.css`, `v2/ui/photos.js`, `v2/ui/overlay.js`, `v2/ui/words.js`, `v2/cost.js`, `v2/seats.js`,
`test_v2_browserpath.js`, `test_v2_login.js`, every other `v2/screens/*.js` and its tests, `scripts/*` except
`scripts/measure-policies.js`, `sync_server.py`, `v2_perms.py`, `claim_mail.py`, `i18n-hi.js`, and every v1 file.

A builder that needs a change in one of these **reports it and moves on**. It does not edit it.

**The mechanical check of the cut**, by listing the "Files it owns" column, one path per line, `sort | uniq -d`:

```
IN0 10   IN1 6   IN2 3   IN3 2   IN4 2   IN5 2   IN6 3   IN7 3   = 31 entries
```

This was run over §1 as written: 31 paths, 31 distinct, and `uniq -d` prints **nothing**, so no path is claimed twice.
`test_v2_fuel.js` and `test_v2_buses.js` are each IN0's alone, for one line each. IN5 writes its checks in its own new
file **because** `test_v2_buses.js` is IN0's. None of B3's files (`v2/db.js`, `v2/sync.js`, `test_v2_outside_db.js`)
appears.

The comment-only edits are a deliberate cost:
- `tokens.css`: the `--rail-w` arithmetic comment, which `test_v2_ui.js:189` greps for "twelve items at --tap 32px".
  It becomes "fourteen items at --tap 32px = 448px".
- The two one-line icon pins.

Each goes with the slice whose change makes it false.

---

## 4. The glue: the integrator's, not a builder's

**Owed once IN1, IN2, IN3 and IN4 have landed, in one commit** (`test_v2_boot.js` already turns red when a file
lands unwired: it filters `ORDER` to what exists and reads `screens/` from disk):

```
test_v2_boot.js  ORDER : 'ui/policy.js' after 'ui/claims.js' (it calls Claim.* and Buses.* at call time)
                 STYLES: 'ui/insurance.css'
                 DEPS  : 'ui/policy.js': ['ui/icons.js', 'ui/words.js', 'ui/overlay.js', 'ui/photos.js', 'ui/claims.js']
v2/index.html    <script src="ui/policy.js"> after ui/claims.js; screens/policies.js and screens/claims.js in the
                 screens slot (alphabetical, as test_v2_boot.js reads the directory); <link> ui/insurance.css
v2/sw.js         the same three paths in SHELL, same positions; the cache name bumped as every release does
```

Until this commit lands, `test_v2_browserpath.js` "every screen registered itself" is **red by construction** (S2).
The integrator wires before running the gate on the assembly, and IN0 is accepted on its own tests plus the gate's
unit layer.

**Owed by the backend lead and not glue** (contract §8):
- B3's `db.js`/`sync.js`: `DB_VERSION` 31, `STORES`, `PHOTO_STORES`, `JOINED`;
- the read boundary;
- the paper-PDF refusal (§6.4).

The claim mail is unchanged (contract §7): the paper only ever carries a picture now, and a policy PDF is not
attached in this round. Every frontend test builds its own rows, so no slice waits on B3. In the assembled app,
`policies` and `claimnotes` exist only once B3 lands.

---

## 5. The briefs

Each brief below is what its builder receives, with the rows of §1 and §2 that name it. Every builder also gets §6.
The quoted spec text is the spec's own words. The builder reads the named spec sections in full and nothing else.

### IN0: the capability, the mark, the count 13 -> 15 (sonnet, order 0)

**Owns:** `v2/caps.js`, `v2/ui/icons.js`, `v2/ui/tokens.css` (the `--rail-w` comment only), `test_v2_router.js`,
`test_v2_shell.js`, `test_v2_ui.js`, `test_v2_fuel.js` (line 412 only), `test_v2_buses.js` (line 1519 only),
`test_v2_caps_insurance.js` ✱.

**Spec:** UI §1 whole; UI §0 "New capability" and "Icons". Quoted:
> `insurance: ['owner', 'supervisor']` in `v2/caps.js` PERMS beside `fleet`. Policies declares it; Buses and Attention
> list it in their `gates`.
> | `Caps.SCREENS` id | `policies` | `claims` | ... `declares` | `['insurance']` | `['logIncident']` | `gates` |
> `['addBus']` | `['sendClaim']` | `order` | directly after Buses (6); every later screen's `order` moves down by 2
> (Store 8 ... Me 15) | directly after Policies (7) | `nav` | true | true |
> `RAIL_OFF.supervisor` gains `'policies', 'claims'` ... This changes a pinned number on purpose. caps.js says
> "thirteen screens" ... Those assertions move to fifteen in the same commit as the entries, with this line as the
> reason.
> `shield: 'M12 2.6 4.2 5.6v6c0 4.7 3.3 8.5 7.8 9.8 4.5-1.3 7.8-5.1 7.8-9.8v-6z M8.6 12l2.4 2.4 4.4-4.6'`

Titles "Policies" (`scPolicies`) and "Claims" (`scClaims`), marks `shield` and `doc`. Add `'insurance'` to the `gates`
of `buses` and `attention`. Do **not** add the policy or note store anywhere (the backend's). Do **not** register the
screen words (IN3 and IN4 do; the shell falls back to `title` until then).

**The pins you move, each with a `CHANGED ON PURPOSE, insurance-tracker (14 Dec 2026)` comment citing UI §1:**
- `test_v2_router.js`:
  - `ALL13` becomes `ALL15`, with `policies, claims` after `buses`.
  - "thirteen screens" becomes 15, and "twelve destinations" becomes 14.
  - `EXPECTED_MORE` and the yard check "5 slots + 7 More = 12" become 5 + 9 = 14.
  - The owner's desk becomes 14 items.
  - The supervisor's desk rail stays `today, attention, jobs, buses, store, duty, gate, fuel, more, me`, and its More
    becomes `policies, claims, money, people, reviews`.
  - "supervisor still HOLDS" adds the two.
- `test_v2_shell.js:573`: 13 becomes 15 ("five bar slots plus More plus nine rows").
- `test_v2_ui.js:573-600`: the owner's desk goes to fourteen slots. The supervisor's desk becomes "nine screens plus
  More" with **five** drawn in More. `:189`'s needle follows the new `tokens.css` comment.
- `test_v2_fuel.js:412` and `test_v2_buses.js:1519`: 34 becomes 35, and the message names `shield` and this spec.

**The comments that say "thirteen"** in `caps.js` are updated. Comments in files you do not own are left alone.

**Your check, `test_v2_caps_insurance.js`:** the assertions in §1's row. Then break it (add `office` to `insurance`;
drop `claims` from `RAIL_OFF`; set Policies' `order` to 5) and see red each time.

**Known and expected:** `test_v2_browserpath.js` "every screen registered itself" goes red until IN3 and IN4 land and
are wired (S2). Report it. Do not touch that file.

### IN1: the claim after the insurer was told (opus, order 0)

**Owns:** `v2/ui/claims.js`, `v2/ui/claims.css` (append UI §9.2 verbatim, nothing else), `v2/screens/people.js`
(`claimRow` only), `test_v2_claims.js`, `test_v2_people.js`, `test_v2_claim_since.js` ✱.

**Spec:** UI §6 whole (6.1 to 6.6), §5.2 (the quiet rule, which `Claim.quietItems` implements), §8's rows for the
step, note and close controls, §9.2, §10's "Claim: since" row, §11's claim rules. UX §3 E. Quoted, the rules a
reviewer will hold you to:
> The claim's stage comes from what is filled in ... There is no stage dropdown.
> These are kept newest first and are never edited or deleted.
> Every write here is an ordinary record write on the device (works offline, sent with the next sync, sends nothing to
> anyone), stamped with who and when, and redraws only its own region.
> "Our repair cost so far" ... It is a figure shown for comparison and is never copied into the amount.
> Open = sent or told, and not closed. A draft (not yet told) is the claim mail's Attention row, not this. "Not
> claimed" (6.6) is closed.

**Exports:** §2.1 verbatim. `Claim.writeGarage` is the existing private function exported **unchanged**. IN2 calls it
for the policy-insurer link, so there is one writer of `meta/garage`.

**Data** (contract §4.2, §4.3, §6.3; the shapes are in §2.5 of this file):
- **Follow-ups.** Each is a `claimnotes` record, `cn-<device id>`, minted when the box is first typed into after a
  clear and **reused** for every retry of that press (a double press is one note). Write it with `DB.put` and never
  rewrite it.
- **Steps and closing.** These are fields on the `claims` record: `survey`, `estimate`, `approved`, `paid` (`how: 'us'`
  or `'cashless'`) and `closed` (`how`, `date`, `why`). Write them as the existing claim-number write does
  (`claims.js:~1505`: read again, change, put).
- **Reopen** writes `closed: null`.
- **Never write** a step's `by`/`at`, nor `closeLog`. They are the server's. Draw who and when from the pulled record,
  and the device's own value until it arrives.
- **"Not claiming this one"** writes `closed: { how: 'notclaimed', why }`. It exists only on a claim neither sent nor
  told; the server refuses it on a told claim.
- **A 409 `not_claimed`** from a stale Send is drawn with `pcFailOther` (contract §2.1).

**Not claimed (UI 6.6)** makes `stateOf` `'notclaimed'` (`closed.how == 'notclaimed'`). `attentionItems` must then
skip it (its draft row leaves). `rowState` returns `{ state: 'notclaimed', at, why }`.
- In `people.js` `claimRow`, add the `notclaimed` branch: words `Claim.say('pcClosedNot')`, a neutral badge. **Nothing
  else in `people.js` changes.**
- Reopen takes the claim back to draft, and the claim mail's row returns if the window still runs.

**"Our repair cost so far"** is `Claim.repairSoFar`: `Cost.forCard` summed over this bus's job cards whose `enterAt` is
on or after the accident's local day. It carries `forCard`'s "not complete" as card 5 does.

**Your check, `test_v2_claim_since.js`:** §1's row, each with a mutant run inline (the `r9Mutant` pattern in
`test_v2_buses.js`):
- `stageOf` always `'told'`;
- a follow-up getting a `data-act` containing `Edit` or `Delete`;
- `quietItems` counting a closed claim;
- `estimate.amount` defaulting to `repairSoFar.total`.

Each must go red. Existing `test_v2_claims.js` and `test_v2_people.js` stay green. Where one must change (the Send bar
gains a button), change it with a `CHANGED ON PURPOSE` line.

### IN2: the policy rules, the sheets, the off-road panel, `insurance.css` (opus, order 1)

**Owns:** `v2/ui/policy.js` ✱, `v2/ui/insurance.css` ✱, `test_v2_policy.js` ✱.

**Spec:** UI §0 "One rule, one place"; §2.2 (the row's badge and state sentence: you own them, and the register draws
them through you); §3.2 and §3.3 (the form and its refusals); §4 whole (the policy sheet, Renew, Add, Correct); §5.1's
table (the items, not the rows: Attention words them); §7.1 and §7.2; §8's rows for the sheet and form controls;
§9.1 verbatim as `insurance.css`; §10's sheet rows; §11. Quoted:
> `Policy.stateOf` ... reads round 9's paper in force for type Insurance (a removed paper skipped) and the matching
> policy record (same bus, same policy number by `policyKey`) ... returns one of `offroad`, `none`, `expired`, `soon`,
> `insured`, plus `days` (to or since expiry, whole local days), `inHand`, `detailsMissing` and `oldAppDates`.
> `SOON_DAYS = 45`, `URGENT_DAYS = 15`, `SAFETY_DAYS = 60`: constants beside it, nowhere else.
> "Details missing" means the policy in force lacks any of: an insurer link, a document, a premium ... A paper with no
> policy record behind it ... is always "Details missing". It is never counted as uninsured.
> Renew: start = the old expiry + 1 day; runs out = the new start + 1 year - 1 day. IDV: **never** pre-filled.
> Offline, the select is `disabled` ... the insurer link is the garage row's `policyInsurer`, which is not written
> offline.

**Overrides the spec predates (follow these, not the spec; contract sections named):**
- **Decision 1** (§4.1.2). A PDF goes on `record.pdf = [url]` only, and `Buses.paperDocsSaved` is given the paper's
  existing `photo` (none on a renewal's new paper). A picture goes on `paper.photo` only, and `record.pdf` is left as
  it was. The document drawn is `Policy.docOf(record, paper)` through `Policy.docTile`. "Attaching here writes the
  document onto the policy in force and its paper" becomes "onto the paper when it is a picture, onto the record when
  it is a PDF".
- **Decision 2** (§4.1.1). The id is `po-<busId>-<expiry>`. A renewal under the same number has a new expiry and so a
  new record. `poSameAsOld` stays a warning. A correction that moves the expiry writes a tombstone (§4.1.3).
- **`DOC_MAX_MB = 3`** (§12.1). `poDocBig`'s English and Hindi say 3 MB.
- **The state rule** is contract §4.1.6, steps 1-5 verbatim. A `po-` record whose paper did not land changes no state
  (fails closed, §5.2).
- **Who and when.** Write no `numberKey`, `enteredBy/At`, `changedBy/At` or mark `by/at`. Draw them from the pulled
  record. `poEnteredBy` reads "Not recorded" until the record has been pulled back.

**Exports:** §2.2 verbatim. **Consumes:** IN0's `insurance` and `shield`; IN1's `Claim.policyKey`, `paperInForce`,
`insurersOf`, `insurerFor`, `insurerProblem`, `writeGarage`; `Buses.paperDocsSaved` at call time (round 9's paper
rule: do not reimplement it); `V2.openSheet/closeSheet/confirmDialog/toast/shrinkPhoto`, `photoCapture`,
`Sync.uploadPhoto`, `Sync.queuePhoto`, `Sync.uploadError`, `figure`.

**The save is one `DB.putMany`** (contract §5.2; `v2/db.js:414`): the bus, the `po-` record (and a tombstone), and
`hand-<bus>` `on:false` when it was on. It lands whole or not at all on the device. A failure means the toast
`poNotSaved`, and nothing typed is lost. Then, online only, the garage link through `Claim.writeGarage`, then
`Sync.kick()`. The server judges each record on its own; contract §5.2's table says what a partial landing shows, and
`stateOf` already reads it correctly.

**Your check, `test_v2_policy.js`:** §1's row. Every pure function is tested with rows and `now` passed in, and no
clock. Mutants inline:
- `SOON_DAYS = 30`;
- the IDV pre-filled;
- a PDF written to `paper.photo`;
- the old paper marked removed on renew;
- `SAFETY_DAYS` dropped (every lapse band 1).

Each must go red. Also run `scripts/check-css-floor.sh v2 ui` on `insurance.css`: green. A `color-mix()` line added
to it must go red.

### IN3: Policies (the register) and the walk (opus, order 2)

**Owns:** `v2/screens/policies.js` ✱, `test_v2_policies.js` ✱.

**Spec:** UI §2 whole and §3 whole (§3.2 is IN2's form: you call `Policy.formHtml` with `mode: 'walk'` and `carried`).
UI §8's rows for tiles, search, Show more and the walk's buttons, §10's Policies and Walk rows, §11. UX §3 A and B.
Quoted:
> No tabs, no filter, no sort: the list's order is the filter.
> Cap: 200 rows drawn across all sections ... Draw budget: one string, one `insertAdjacentHTML`, as Attention.
> The list it walks is built once when the walk opens ... M = that count, fixed for the walk. A skipped bus is put at
> the end of the list, once.
> Before each bus is drawn it is read again from the device (`DB.get('buses', id)` and its policy records); a bus that
> has gained a current policy or an off-the-road mark since the walk began is passed over.
> after a Save and next, the next bus's form opens with the previous bus's insurer, cover, start and expiry ... A Skip
> or a Not on the road does not change what is carried. Offline, the insurer is not carried.
> What deliberately does not animate: the walk's next bus.

**The screen module** follows `v2/screens/reviews.js`'s shape and passes `scripts/predeploy-gate.sh`'s per-screen
loops (the "v2 screen lifecycle" and "v2 screen reads" sections, from line ~1463):
- `render(m)`, `mount()`, `unmount()` exported as `unmount: unmount`;
- `mount()` calls `load(...)` on a line of its own;
- every listener it adds, it removes;
- it never calls its own `mount()` at load;
- it never reads `[data-nav]`;
- the field guard before `[data-act]` in its delegated listener (`predeploy-gate.sh:508`).

Its stores: `['buses', Policy.STORE, 'meta', 'users', 'drivers', 'dutylog']`. `Policy.STORE` is `policies`.
Drivers and dutylog are for `Seats.of`'s "Seated" line; check `v2/seats.js` for what it reads. It registers
`Router.register('policies', api)` and `root.Policies = api`. **Save and next goes through `Policy.save`, which calls
`Sync.kick()`** (contract §5.3), so two people walking see each other's saves within a sync turn. The walk re-reads
each bus from the device before drawing it.
- **Params:** `walk: 1` draws the walk in place of the register. `bus` + `sheet: 'renew'` draws the register and then
  calls `Policy.renew(bus)`.
- **The walk stays in this file.** UI §11 "May" allows a `ui/` file, but that file would need its own wiring. With the
  form and the panel in `policy.js` there is no need.

**Your check, `test_v2_policies.js`:** §1's row. Build the live-shape fixture in the test (273 buses: 30 with an
Insurance paper lapsed 100+ days and no number, 243 with none) and stub `Policy.STORE` rows. Do not wait on a seed.
Mutants inline:
- carry the number;
- drop the cap;
- draw a `role="tab"`;
- `V2.confirmDialog` on Save and next.

Each must go red.

### IN4: Claims (the list) (sonnet, order 2)

**Owns:** `v2/screens/claims.js` ✱, `test_v2_claims_screen.js` ✱.

**Spec:** UI §7.0 whole; §10's Claims row; §8's row control. Quoted:
> Open: quiet first, i.e. by days since anything was written, most first; ties by accident date, oldest first.
> Closed: settled, rejected, withdrawn and not claimed together, newest closing first.
> "Cashless ₹{n} went to garages and is not in Received." A total is never drawn without its count beside it.
> Not on it: accidents not yet told; drafting or sending; a search or a filter.

**Watch the name:**
- `v2/ui/claims.js` is `root.Claim`, the sheet, and is **not yours**.
- Your file is `v2/screens/claims.js`, `root.Claims`, registered as `Router.register('claims', api)`.

Same screen-module rules as IN3 (reviews.js shape, the gate's per-screen loops). Its stores: `['claims',
Claim.NOTE_STORE, 'incidents', 'buses', 'drivers', 'users']`. `Claim.NOTE_STORE` is `claimnotes`: take it from
`Claim`, never a literal. Everything about
a claim's state, stage, amounts and quietness comes from §2.1's `Claim.*`. **Read no step field yourself.** Rows carry
`.cs-row.po-row`. Route param `claim` opens `Claim.open(id)` over the list.

**Your check:** §1's row. Mutant: cashless added into Received must go red.

### IN5: Buses, the Insurance row (sonnet, order 2)

**Owns:** `v2/screens/buses.js`, `test_v2_insurance_buses.js` ✱.

**Spec:** UI §4 "Opened from" (the bus page's Insurance row), §7.2 "Buses: nothing changes on the bus page", §12.7
and §12.8. Quoted:
> the bus page's Insurance row (Buses card 3) for a holder of `insurance` (the other four paper rows keep round 9's
> paper sheet, unchanged)
> Buses' "expiring" window for Insurance moves to 45 days (one constant, `Policy.SOON_DAYS`), so the bus page and the
> register never disagree. The other four papers keep 30.

What changes, and nothing else:
1. **The Insurance row's press.** In the `busPaper` handler, when the type is Insurance and `can('insurance')`, call
   `Policy.open(busId)`. Keep the row's markup (`data-act="busPaper" data-bs-type=...`): `test_v2_buses.js` R9.3
   counts five such rows and is not yours to change.
2. **The window.** `papersOf` uses `Policy.SOON_DAYS` for Insurance (read at call time, falling back to 45 if `Policy`
   is absent) and `PAPER_SOON_DAYS` (30) for the rest.
3. **A `.pdf` paper photo.** Wherever a paper's photo is drawn, a `.pdf` draws `Policy.docTile`, never an `<img>`.
   Decision 1 and the server's refusal (contract §6.4) mean none should exist. This is the guard for a stored one.
4. **The claims card** (`cardClaims`, :1636): a `notclaimed` branch, `Claim.say('pcClosedNot')` with a neutral badge.

**`test_v2_buses.js` is IN0's and must stay green unchanged.** If your change breaks an assertion in it, the change
is wrong or the cut is: report it. Do not edit that file.

**Your check:** §1's row. Mutant: Insurance at 30 days must go red.

### IN6: Attention, insurance rows and quiet claims (opus, order 2)

**Owns:** `v2/screens/attention.js`, `test_v2_attention.js`, `test_v2_insurance_attention.js` ✱.

**Spec:** UI §5 whole. UX §3 D (with the 60-day amendment) and §3 G. Quoted:
> Two new kinds, appended last to `KINDS` so the builders' `KINDS[n]` indexes hold:
> `{ key: 'insurance', cap: 'insurance', band: 4, mark: 'shield', tone: 'warn', stores: ['buses', <policy records>, 'meta', 'users'] }`
> `{ key: 'quietClaim', cap: 'logIncident', band: 3, mark: 'doc', tone: 'warn', stores: ['claims', 'incidents', 'buses', 'users'] }`
> `busPaper` skips type Insurance (types matched case-blind, as round 9). The other four papers keep the 30-day window.
> On 2026-12-14 this draws one row: "273 buses have no current insurance recorded" ... and no band 1 rows.

- **Per-row band.** As the `claim` kind does (`claimRows`, :954): `expired` rows are band 1 `crit`. `urgent` is band
  4 `crit`, `soon` band 4 `warn`, and the counted row band 4 `warn` with basis 0 and the fixed id `insurance/none`.
- **Stores.** Use `Policy.STORE` (`policies`) for `<policy records>`. `quietClaim`'s stores also need
  `Claim.NOTE_STORE` (`claimnotes`).
- **Rows.** Build them from `Policy.attentionItems` and `Claim.quietItems` with the existing `row()` and `figureOf()`.
  Words are yours (§2.6). The stage text comes from `Claim.stageWords`.
- **Presses.** Per §2.3.

**The pins you move** in `test_v2_attention.js`, each `CHANGED ON PURPOSE`:
- `K.length` 13 becomes 15, and the two new keys are last;
- the distinct-mark count 9 becomes 10 (`shield` is new; `doc` is shared again);
- the owner and supervisor store lists gain the two stores;
- the `p1` case at :900-909 (an Insurance row from `busPaper`) now expects **no** `busPaper` Insurance row and **one**
  `insurance` row.

**Your check:** §1's row. Mutants:
- the 60-day split dropped (30 band-1 rows on the live shape);
- `busPaper` not skipping Insurance (two rows for one paper);
- a row per uninsured bus.

Each must go red.

### IN7: measure the draw; sweep and walk the new screens (opus, order 3, after §4's glue)

**Owns:** `scripts/measure-policies.js` ✱, `v2_layout_screens.js`, `test_v2_insurance_browser.js` ✱.

**Why this slice exists:** decision 6 and CLAUDE.md "Measure before you claim". UI §2.4:
> **Not measured here**: stage 3 measures the register's first draw at 273 buses (and at the fixture's fleet) on the
> desk budget Attention's 200-row cap was set against, and reports the figure in its commit. If it is over, the cap
> drops; the cap is the one knob.

**`scripts/measure-policies.js`** is an instrument, not a gate. Model its stance on `scripts/measure-v2-rows.sh`:
- **No time threshold.**
- Three runs per bed, printed in the order taken, never only the best.
- The machine named.
- It refuses to print numbers on a busy machine unless forced, and says so.

It drives the real `/v2` through `v2_browser_kit.js` (as `test_v2_back_browser.js` does, with a python `FIXTURE`) at
1024x768, signed in as the owner. Four beds:
- (a) 273 buses, live shape (30 lapsed papers, 243 none);
- (b) 273 buses each with a policy record and paper, mixed states (the longest row text);
- (c) and (d) the same at 819 (3x).

Each bed times `Router.go('policies')` to the rows laid out (read `offsetHeight`), and separately the model build
(`Policy.listOf`) so a slow number names its part.
- **Exit 1** when a run drew other than `min(200, n)` rows, or a row lacks its `shield` lead, `.badge` or `.sub`.
- **Exit 2** when it cannot run.
- **The figures go in the assembly commit** against DECISIONS.md §9's 250 ms desk placeholder (gate:1369), labelled as
  this machine's reading and not the office PC's.

If the fastest of three is over 250 ms, that goes back to IN3's builder as "lower the cap", with the figure. This slice
does not change the cap.

**`v2_layout_screens.js`:** two entries, `policies` and `claims`, roles `[OWN, SUP]`, places per that file's header:
- the five count tiles;
- the search (`find(...)` with `ONE_BUS`);
- a row -> `sheet: true` (the policy sheet), with `inner` Renew, Add and Correct;
- Fill in policies -> `ready: '.po-walk'`;
- in the walk, "Not on the road" (the panel in place);
- Claims: a row -> `sheet: true`.

Add to its NEVER PRESSED list: `poSaveNext`, `poRenewSave`, `poSave`, `poOffSave`, `poOffSaveNext`, `poHandMark`,
`poHandClear`, `poBackOn`, `pcStepSave`, `pcFollowAdd`, `pcSettle`, `pcRejectSave`, `pcWithdrawSave`, `pcReopen`,
`pcNotClaimSave` (each writes). These are the spec's ids. Confirm each `data-act` against the landed code.

**`test_v2_insurance_browser.js`:**
- The owner on the live shape plus one bus 10 days past expiry. Attention shows its band-1 row.
- From that row: press (1), Renew is open with the number focused, type the number and premium, attach a file through
  the hidden input (2), Save (1). That is 4 presses, counted. The policy sheet re-opens with the new policy in force,
  and the bus's Insurance paper has the new number.
- The walk by keyboard alone: Tab order is UI §3.5's, and Enter in the number field saves and draws "Bus 2 of M" with
  focus on the number (an insurer carried).

Run each heavy browser file the way the repo runs its others (`scripts/run-tests.py` and `PORT_VARS`). The port is
not one already taken.

**Your check:** the two exits, each proved by breaking: a stubbed render without `.badge` gives exit 1. The browser
test fails when the Renew sheet opens with focus on the insurer while an insurer is filled.

---

## 6. The rules every brief repeats (UI §11, CLAUDE.md, the gate)

- No new token, no literal colour, no icon beyond `shield`.
- Nothing outside the Chrome 109 floor (`scripts/check-css-floor.sh v2 ui`).
- `transform`/`opacity` only, and no new animation: the walk's next bus never animates.
- No emoji in any rendered string.
- No English outside a `W.register` table. Every new Hindi is `[HI DRAFT]` with `// NEW (draft)`.
- **Absent, not disabled**, for a control a login may not hold. `aria-disabled` plus one reason only where UI §3.3 and
  §8 say so.
- One string and one insert for every list of rows.
- The field guard before `[data-act]` in every delegated listener.
- The IDV is never pre-filled.
- Number, premium, IDV and document are never carried.
- No row per uninsured bus.
- No stage control, and no edit or delete on a follow-up.
- "Our repair cost so far" is never copied.
- The off-road mark is never on the bus.
- The garage row is never written offline.
- **A PDF is never on the paper** (decision 1).

And: **a check that cannot fail is decoration. After adding one, break the thing it covers and confirm it goes red**
(CLAUDE.md). Report the measured draw figures as measured, and anything not measured as not measured, in the same
sentence.

---

## 7. Seams this cut is not certain about

- **S1. The 35th icon.** UI §0's arithmetic is wrong: the set is at 34 of 34. IN0 moves two pins to 35 on the spec's
  reasoning. The owner or integrator should confirm. Refusing costs nothing but `shield` becoming `doc` in IN3 and IN6.
- **S2. `test_v2_browserpath.js` is red between IN0 and the glue.** By construction: SCREENS gains two ids before
  their modules exist. The integrator lands §4's glue before the assembled gate run.
- **S3. The contract was read late.** It was published while this cut was being drafted and was aligned in one pass
  (§0.1, §2.1, §2.2, §2.5, the IN1/IN2/IN3/IN4/IN6 briefs).
  - Settled by it: `caps.js` is IN0's, and the backend's B3 owns `db.js`, `sync.js` and `test_v2_outside_db.js`.
  - Not yet checked: whether any later §12 entry lands. Every one would land in `policy.js` or `claims.js`.
- **S4. The offline PDF queue is B3's promise, not yet code.**
  - Contract §8 puts `policies` in `PHOTO_STORES` with `JOINED.policies = ['pdf']`. `pdf` is a list of one so the
    queue's joined-field path carries it.
  - Whether a `data:application/pdf` URL passes `isBytes`/`printOf` in `sync.js` (written for `data:image/`) is
    unverified from this side. IN2's offline-PDF test can only stub `Sync.queuePhoto`.
  - `test_v2_insurance_db.js` (B3) is where it is proved. The integrator should see that test red-then-green before
    trusting IN2's offline path.
- **S5. A partial landing on the server is named, not prevented.** The device writes one `putMany` (contract §5.2). On
  the server, a record that lands without its paper changes no state (fails closed), and a paper without its record
  reads "Details missing". IN2's check asserts the first. The second is the existing paper-only case.
- **S6. People is touched for one function.** `claimRow` gets a `notclaimed` branch (IN1). Without it, a not-claimed
  accident reads "N hours left" on the person's Incidents card. The People screen has no other change.
- **S7. The draw figure decides the cap after the screens are built.** If IN7 measures over budget, IN3 is re-opened
  for one constant. That is the order the spec asks for (measure, then the knob), not a defect.
- **S8. The walk re-reads only the device** (UI §13). The contract answers it with `Sync.kick()` after each save
  (§5.3). A same-term race on `number`, `start`, `premium`, `idv` or `cover` comes back as a `stale` refusal
  (`_MERGE_REFUSE`), which v2's existing quarantine shows. The walk does not handle it itself.
- **S9. Record dates are strings, paper dates are ms.** A policy record holds `start` and `expiry` as `YYYY-MM-DD`
  local days, while the paper keeps round 9's ms expiry. `Policy.idOf` and `stateOf`'s "expiry equal as a local day"
  convert between the two in one place. A builder that compares them anywhere else will be off by the time zone
  (Asia/Kolkata). IN2's test runs with `TZ=Asia/Kolkata`.
