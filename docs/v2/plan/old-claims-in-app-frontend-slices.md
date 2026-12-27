# Old claims in the app: the frontend cut

**Stage 3, client side. Slug: `old-claims-in-app`. This is the cut, not the build.**
Written 2026-12-26. Inputs: `docs/v2/plan/old-claims-in-app-ux.md` (stage 1), `docs/v2/plan/old-claims-in-app-ui.md`
(stage 2, called **UI** below), and the code the feature lands on, read for this cut: `v2/claimrules.js`,
`v2/caps.js`, `next/sheets/claims.js`, `next/sheets/setup.js`, `next/sheets/importxl.js`, `next/insurewords.js`,
`next/icons.js`, `next/sheets/insurance.css`, `next/index.html`, `next/sw.js`, `v2/ui/claims.js`,
`v2/screens/claims.js`, `test_next_caps.js`, `test_v2_router.js`, `test_next_insurewords.js`, `test_next_s10.js`.
Precedent for the shape: `insurance-tracker-frontend-slices.md`, `outside-repair-frontend-slices.md`.

**There is no backend contract yet.** `old-claims-in-app-contract.md` does not exist when this is written. Every field
name below is UI §7's, and UI §7 says "if the contract names them differently, the UI follows the contract". Only three
files read a field the server writes for this feature: `v2/claimrules.js` (OC1), `next/sheets/oldclaims.js` (OC4) and
`next/sheets/claims.js` (OC5). A contract rename lands in those three.

This session dispatches no builder and writes no screen. **Builders run no git command at all.** Up to four of them
share one tree at a time and the integrator commits.

---

## 0. What decides the cut

### 0.1 What the code says that the spec does not

1. **The Claims list and the claim are one file.** `next/sheets/claims.js` holds `listModel`/`listBody`/`claimsSpec`
   (UI §2.3) *and* `toldBody`/`claimSpec` (UI §2.4). Two builders cannot share it, so UI §2.3 and §2.4 are **one
   slice** (OC5). It is the largest slice, and it goes on `opus`.
2. **The capability cannot land on its own.** `test_next_caps.js` reddens when a role holds a capability with no
   control on its way. `test_v2_router.js` reddens on a 55th capability without a v2 path, and its count pin is 54.
   So `v2/caps.js` and its v2 router pin go **with the control**. That puts the `oldClaims` sheet, its Garage setup row
   (UI §2.2) and the capability in one slice (OC4). The row is the sheet's only door, and neither is testable without
   the other. v2 draws nothing for this capability, so it goes in `Caps.RETIRED` with its `§5.2` citation. That is
   the existing path for a Saathi Next-only capability (`busTiming`, `correctOdometer`), not a new exception.
3. **Both sheets turn the tracker's stage codes into words.** The import's "Left out" list says "Not open: {stage}" with
   `ocStSettled`/`ocStClosed`/`ocStRepudiated`. UI §5.2 lists those three in **claims.js's** table, but only the import
   uses them. The claim's "Where it stood" and group 4's second line use the rest. One code-to-word rule read by two
   screens is a primitive, and `next/insurewords.js` already exists for exactly that ("the one file that turns the
   insurance and claim rules' CODES into words"). So the **13 ids** `ocStIntimated`, `ocStRegistered`, `ocStSurvey`,
   `ocStDocs`, `ocStApproved`, `ocStPayment`, `ocStGrievance`, `ocStSettled`, `ocStClosed`, `ocStRepudiated`,
   `ocModeOD`, `ocModeTP`, `ocModeCashless` are registered there (OC2), **with UI §5.2's text unchanged**, and are not
   registered in `claims.js`. Only their location moves.
4. **`ocFile` is in both word tables with different text**: §5.1 has "File / फ़ाइल" and §5.2 has "Claim file / क्लेम
   फ़ाइल". `W.register` throws at load on that, so the app would not start. **The cut renames the import's id to
   `ocFileName`** (en `File`, hi `फ़ाइल`, the §5.1 row's text). `ocFile` stays "Claim file" for the claim's Drive row.
   This goes back to the UI designer (seam S5).
5. **The preview has to read a Drive link out of the tracker's file.** UX §3.1 says links are stored "as Drive ids, not
   URLs", and the tracker holds links. UI §7 gives `driveLink(id)` but nothing that gets an id out of a link. The
   preview's "Coming in without a link" count needs that rule. If it lived only in `oldclaims.js`, the regex would be
   spelled twice on the client. OC1 adds `ClaimRules.driveIdOf(s)` beside `driveLink`, over the same pattern. The
   server's own rule is the contract's, and the device's preview must match it (seam S2).
6. **/v2/ opens an old claim as "gone" today.** `v2/ui/claims.js` `open()` does `if (!o.inc) { c.gone = true; ...}`. UX §4 allows
   v2 to "show old claims as it shows any told claim, or leave them out". **Leaving them out is not possible without
   breaking parity.** `ClaimRules.quietItems` is shared, so v2's Attention raises an old claim's look-again row
   (`test_next_owner.js` holds Inbox and Attention to the same rows), and pressing it opens `Claim.open`. So this cut
   decides **"shown as any told claim"**, and OC6 builds that (UI §8.2 left the choice to the builder; it is taken
   here so the builder has none to make).

### 0.2 The layering

```
order 0   OC1 the old-claim rules (ClaimRules)   OC2 the tracker's codes in words (InsureWords)   OC3 the oc- classes and the folder mark
order 1   OC4 Bring in old claims + Garage setup row + capability     OC5 Insurance claims + the claim (Next)     OC6 the claim in /v2/
order 2   OC7 the draw measured, and the browser checks
```

A slice consumes only names from a lower order. The three order-1 slices never call each other. OC4 and OC5 meet only
through OC1, OC2 and OC3, and through the store (`claims`, `claimnotes`).

**One rule, one place.** No slice but OC1 decides whether a claim is old, whether it is picked up, whether a string is a
Drive id or what a Drive URL is. No slice but OC2 turns a tracker stage or cover code into words. Inbox
(`next/screens/inbox.js`) is **not edited by anyone**. UI §2.5 is a rule change in OC1, and OC1's check holds it.

---

## 1. The table

`✱` = new file. **Every file appears in exactly one row** (checked in §3). A slice owns the existing test files whose
assertions it may have to change, so that change is made by the builder whose change it is.
`scripts/predeploy-gate.sh` is the reviewer's check that no existing assertion was weakened instead.

| Order | Slice | Files it owns | Exports | Consumes | The check that proves it works |
|---|---|---|---|---|---|
| **0** | **OC1: the old-claim rules** | `v2/claimrules.js`, `test_v2_oldclaim_rules.js` ✱ | `ClaimRules.OLD_PREFIX`, `isOld`, `pickedUp`, `driveIdOf`, `driveLink`; `quietItems` changed (§2.1) | existing `ClaimRules.*` (`lastWritten`, `isOpen`, `noteAt`, `dayStr`, `resolve`) | `test_v2_oldclaim_rules.js`: `isOld` true only for a `cl-old-` id; `'before'` is **not** in `TOLD_HOW`; `pickedUp` false straight after import (every stamp at or before `before.at`, plus the `from:'before'` note) and true after a later step, a local unstamped step, a note, a `claimNoAt` or a close; `quietItems`: an old claim not picked up and 400 days quiet gives **no** row, its note's look-again day today gives the **look** row, a `lookAgain` already past at import gives none, once picked up 14 quiet days gives the ordinary row, no bus gives `reg` = `before.vehicle`, and an ordinary claim's rows do not change; `driveLink` gives the two exact URLs and `null` for a 9- or 101-char id, a `/`, a `javascript:` or a full URL; `driveIdOf` reads a bare id and the three Drive URL forms and gives `null` for any other host. **Break it:** drop the `pickedUp` guard from `quietItems`, and the 400-day claim raises a row (red). |
| **0** | **OC2: the tracker's codes in words** | `next/insurewords.js`, `test_next_insurewords.js` (the `NEW_IDS` pin only), `test_next_oldclaim_words.js` ✱ | `InsureWords.trackerStage(code)`, `InsureWords.cover(codes)`; the 13 ids of §0.1.3 registered (§2.2) | `W.register`, `W.t`, `W.lang` | `test_next_oldclaim_words.js`: each of the 13 ids is **exactly** its UI §5.2 row in English and in Hindi, read from the spec file; `trackerStage` maps all 11 codes (`survey` **and** `surveyed` give `ocStSurvey`); an unknown code comes back as written with the first letter capitalised and is **never** `''`; `cover(['od','tp'])` is `Own damage, Third party`; an unknown cover code is shown as written; Hindi in Hindi. `test_next_insurewords.js` stays green with `NEW_IDS` grown by exactly these 13. **Break it:** make an unknown stage code answer `''` (red). |
| **0** | **OC3: the oc- classes and the folder mark** | `next/sheets/insurance.css`, `next/icons.js`, `test_next_kit.js` (the icon names list only), `test_next_oc_look.js` ✱ | the class contract of UI §1.4 (§2.3); `Icon('folder')` | tokens in `next/tokens.css`; kit classes `k-row`, `k-chev`, `k-row-title` | `test_next_oc_look.js`: every selector of UI §1.4 is in `insurance.css`, appended after the existing rules; the only `transition`/`animation` in the `oc-` block are `.oc-sum .k-chev` (transform) and `.oc-arrive` (keyframes of opacity and transform only); the reduced-motion block is there; no hex, `rgb(a)`, `oklch`, `color-mix`, nesting or `@starting-style` in the file; `scripts/check-css-floor.sh` green; `Icon('folder')` is an svg with stroke 1.8 and UI §1.2's path; `test_next_kit.js` names `folder`. **Break it:** add `transition: height var(--d-fast)` to `.oc-list` (red). |
| **1** | **OC4: Bring in old claims, its Garage setup row, the capability** | `next/sheets/oldclaims.js` ✱, `next/sheets/setup.js`, `v2/caps.js`, `test_v2_router.js` (the capability count and its comment only), `next/index.html` (one `<script>`), `next/sw.js` (one `SHELL` entry), `test_next_oldclaims.js` ✱ | sheet `oldClaims`; `Caps.PERMS.importOldClaims = ['owner']` + its `RETIRED` entry; `root.NextOldClaims` for the test (§2.4) | OC1 (`isOld`, `driveIdOf`, `OLD_PREFIX`), OC2 (`trackerStage`), OC3 (`oc-*` classes); `Sync.importOldClaims(batch)` **at call time** (backend, seam S1); `NextImport.synced()`; `Kit.*`, `App.defineSheet`, `App.swap`, `W.register`, `InsureWords.say` | `test_next_oldclaims.js`: **nothing is written before Bring in**, so neither `DB.put*` nor `Sync.importOldClaims` is called through choose, a refusal or found; the five refusals (5 MB, 2,000, empty, unreadable, not the tracker's) each draw their line and write nothing; on a made-up eight-record file the four counts are exact and each "left out" reason is the right one; a count's list is **not in the DOM** until its `details` first opens, a count of 0 is `aria-disabled` with no chevron, and 250 rows draw 200 then `ocCut`; Bring in is disabled with `ocNothing` at n = 0 and `ocNoNet` offline (n = 0 wins); **45 to bring makes 3 calls of 20, 20, 5**; offline after the first batch leaves 25 "did not go" with `ocWhyNoNet` and no third call; the Done counts are the **server's** (a stub answer `already` for one the device counted as to bring); Run it again sends only the ones that did not go; no confirm before Bring in; the supervisor gets the lock body and no `setup-old-claims` row; `Caps.PERMS.importOldClaims` deep-equals `['owner']`; `test_next_caps.js` green with **nothing added to its allowlist**; `test_v2_router.js` green at 55. **Break it:** change the batch to 21 (red); build the lists at Found (red). |
| **1** | **OC5: Insurance claims and the claim, in Next** | `next/sheets/claims.js`, `next_claims_harness.js`, `test_next_claims.js`, `test_next_oldclaims_list.js` ✱ | nothing new to another slice; `NextClaims.listModel` keeps its name and gains `old` (§2.5) | OC1 (`isOld`, `pickedUp`, `driveLink`), OC2 (`trackerStage`, `cover`), OC3 (`oc-l`, `oc-link`, `Icon('folder')`); existing `ClaimRules.*`, `InsureWords.*`, `Kit.*` | `test_next_oldclaims_list.js`: group 4 is drawn only at n > 0, holds only old claims **not picked up**, and a picked-up one is in Open; order is look-again day soonest (past first), then newest last mail, then no mail, then incident id; badge `amber` today or past and `grey` ahead; every row has exactly two `span.oc-l`, the first starting with the claim number; no bus gives the vehicle text, and a blank vehicle gives `ocNoVehicle`; `ocClaimedBefore` sums open old claims only and is absent at 0; **150 open + 30 closed + 100 old draws 150 + 20 + 30 + `shMore`, never more than 200**; the old claim draws `ocToldBefore` and **no user's name** in part 2, and **no** Send, Told another way or Not claiming; the kv rows are in UI order with the missing ones left out, and none is an input; a Drive id draws `a.oc-link` with `href` exactly `driveLink(...)`, `target="_blank"` and `rel="noopener noreferrer"`; a stored URL in `fileId` draws the `ocNoLink` div, and the URL is **nowhere** in the markup; no `pcRepairSoFar` on an old claim (still there on a new one); no hero sub at stage `number`; `cl.before` missing leaves out parts 3 to 5 and throws nothing. **Break it:** build the `href` from the stored value (red); draw the repair foot on an old claim (red). |
| **1** | **OC6: the old claim in /v2/** | `v2/ui/claims.js`, `test_v2_old_claim.js` ✱ | nothing new | OC1 (`ClaimRules.isOld`); existing `Claim.*`, v2 `say` | `test_v2_old_claim.js`: `Claim.open('old-x')` on a told-before claim with **no incident** draws the told body, **not** `pcGone`; its told line is `ocToldBefore` with the day and **no** user's name (the importer's name is in `users` and absent from the markup); no Send, Told another way or Not claiming control; step, note and close controls are there as on any told claim; nothing reads `inc.driverId` off a missing incident (no throw); `v2/screens/claims.js` `listHtml` with an old claim and no bus draws a row and throws nothing; an ordinary told claim's told line is unchanged. **Break it:** put back `if (!o.inc) gone` for every claim (red). |
| **2** | **OC7: the draw measured, and the browser checks** | `scripts/measure-oldclaims.js` ✱, `test_next_oldclaims_browser.js` ✱ | nothing | everything above, wired | `scripts/measure-oldclaims.js` prints **three runs**, in the order taken, of Claims' first draw with 120 made-up old claims and 120 notes on the fleet fixture, at a 1280 px desk and a 360 px phone, with the machine named. No time threshold. It exits 1 when a run drew other than `min(200, n)` rows, or a group-4 row is not one fixed height. `test_next_oldclaims_browser.js` (real Chrome): at 360 px in Hindi a group-4 row with a 90-character insurer is the same height as one with a short one, and its `.oc-l` lines do not wrap; the Claim file row is an `<a>` that opens a new tab; `oc-bring`'s label is `ocBringing` **before** the first `Sync.importOldClaims` call (pointerdown); Escape while bringing in asks `ocStopQ`. **Break it:** let `.oc-l` wrap (`white-space: normal`), and both the measure script (exit 1) and the browser test fail. |

**7 slices, 24 files, each in exactly one row.**

### 1.1 Who runs on which model

- **`sonnet`: OC1, OC2, OC3.** The spec leaves them no decision. Their rules are written out in UI §7, §2.4.3 and §1.4,
  and every edge case is pinned in §2 below.
- **`opus`: OC4, OC5, OC6, OC7.**
  - OC4 is a five-state machine with batching, a stop in the middle and a server that answers per claim. It also
    moves a capability pin.
  - OC5 changes a live sheet's list and its told body in a 1,600-line file that the supervisors use daily.
  - OC6 changes how the old app's live claim sheet opens. The decision is made (§0.1.6), but the change is to `open()`.
  - OC7 must measure honestly on a shared machine.

---

## 2. The seams, written out (the later slices are written against these names)

### 2.1 OC1: additions to `v2/claimrules.js`, verbatim

Same file rules as today: no words, nothing at load, each neighbour looked up at call time.

```
ClaimRules.OLD_PREFIX = 'cl-old-'
ClaimRules.isOld(cl) -> boolean
    // !!cl && typeof cl.id === 'string' && cl.id.indexOf('cl-old-') === 0
ClaimRules.pickedUp(cl, notes) -> boolean
    // false unless isOld(cl) and cl.before has a numeric `at`.
    // true when lastWritten(cl, notes') .at > cl.before.at, where notes' = this claim's notes WITHOUT any note whose
    // `from === 'before'` (the tracker's next action is not a pick-up). lastWritten already counts an unstamped local
    // step as cl.updatedAt and an unpushed note as its updatedAt, so a write made offline picks the claim up on this
    // device at once. ASSUMES every stamp the import writes (claimNoAt, step at) is <= before.at (seam S2).
ClaimRules.DRIVE_ID = /^[A-Za-z0-9_-]{10,100}$/
ClaimRules.driveLink(id, kind) -> string | null
    // kind 'file'   -> 'https://drive.google.com/file/d/' + id + '/view'
    // kind 'folder' -> 'https://drive.google.com/drive/folders/' + id
    // null unless typeof id === 'string' && DRIVE_ID.test(id) and kind is one of the two
ClaimRules.driveIdOf(s) -> string | null
    // s trimmed. A bare id passing DRIVE_ID -> s. Else only https://drive.google.com/ or https://docs.google.com/ URLs:
    // '/file/d/<id>', '/drive/folders/<id>', '/document/d/<id>' or '/spreadsheets/d/<id>' path segment, or '?id=<id>' /
    // '&id=<id>' -> <id> when it passes DRIVE_ID. Anything else -> null.
ClaimRules.quietItems(read, now)   // CHANGED, same signature and item shape:
    // - an old claim that is not pickedUp gives no 14-day row (the `days >= QUIET_DAYS` branch is skipped for it);
    //   its look-again row is kept, by the existing rule, unchanged
    // - `reg` is the bus's regNo, else text(cl.before && cl.before.vehicle), else ''
```

Nothing else in the file changes. `stateOf` already answers `'told'` for a claim with `toldOtherWayAt`, and `'before'`
is **not** added to `TOLD_HOW`, so no device can choose it (UI §7, UX §3.1).

### 2.2 OC2: additions to `next/insurewords.js`, verbatim

```
// in var WORDS, text exactly UI 5.2's rows:
ocStIntimated ocStRegistered ocStSurvey ocStDocs ocStApproved ocStPayment ocStGrievance
ocStSettled ocStClosed ocStRepudiated ocModeOD ocModeTP ocModeCashless

InsureWords.trackerStage(code) -> string
    // code trimmed and lower-cased for the lookup: intimated, registered, survey|surveyed, docs, approved, payment,
    // grievance, settled, closed, repudiated -> W.t(its id). Any other non-empty code -> the code AS WRITTEN with its
    // first letter capitalised (never hidden). Empty or null -> ''.
InsureWords.cover(codes) -> string
    // codes: an array, or one string (a string containing commas is split on commas). Each trimmed:
    // od -> ocModeOD, tp -> ocModeTP, cashless -> ocModeCashless (lookup lower-cased); any other -> as written.
    // Empty items dropped; joined with ', '. Nothing -> ''.
```

`test_next_insurewords.js`'s `NEW_IDS` grows by exactly these 13 ids, with a comment naming this slug and §0.1.3.
No other line of that test moves.

### 2.3 OC3: the class contract (UI §1.4, appended verbatim to `next/sheets/insurance.css`)

`.oc-l` (a cut sub-line, one line each, 2 px between), `.oc-counts` (the group of four `details`), `.oc-sum` (a
`summary` drawn as a row; `[aria-disabled="true"]` for a count of 0), `.oc-list` (the opened list, rows 44 px, indented
28 px), `.oc-why` (a reason line that wraps), `.oc-cut` (the "{n} more not shown" line), `.oc-link` (a kit row on an
`<a>`), `.oc-arrive` (Done's one arrival), keyframes `oc-arrive` and `oc-fade`. Plus `Icon('folder')`, UI §1.2's path,
`[D, 1.8, ...]`.

### 2.4 OC4: `next/sheets/oldclaims.js`

Plain script, ES5, `var NextOldClaims = (function (root) { ... })(...)`, `module.exports` as `importxl.js`. Defines the
sheet `oldClaims` through `App.defineSheet` with
`controls: { importOldClaims: { id: 'oc-bring', where: 'sheet:oldClaims' } }`. Exported **for its own test only**.
No other slice calls these:

```
NextOldClaims.MAX_BYTES = 5 * 1024 * 1024   NextOldClaims.MAX_RECORDS = 2000   NextOldClaims.BATCH = 20   NextOldClaims.LIST_MAX = 200
NextOldClaims.read(text, bytes) -> { ok: true, records } | { ok: false, code: 'bad'|'notClaims'|'tooBig'|'tooMany'|'empty', n? }
NextOldClaims.count(records, claims, buses) -> { inFile, toBring: [item], already: [item], leftOut: [item], linksOff: [item] }
    // item: { rec, index, trackerId, reg, vehicle, accidentDay, claimNo, insurer, why, whyVals }
    // claims = the device's `claims` rows, deleted ones included (UI 2.1)
NextOldClaims.batches(items) -> [[item]]          // BATCH at a time, in order
```

Garage setup (`setup.js`) gains one function, `oldClaimsRow(ctx)`, drawn directly under `insurersRow(g)`, and one
handler `gsOldClaims -> App.swap(h, 'oldClaims', {}, { el: b })`. It registers no word: `ocRow`, `ocRowSub`,
`ocRowSubDone`, `ocRowSubDoneOne` are `oldclaims.js`'s, and the row is drawn only when `W.all().ocRow` exists, as
`insurersRow` does with `meIns`.

### 2.5 OC5: `next/sheets/claims.js`

`listModel(read, at)` keeps its name and existing keys and gains `old: [row]` (group 4, ordered) and `claimedBefore: n`.
Open's rows now include picked-up old claims. Old claims not picked up are in `old` and nowhere else. The claim's told
body branches on `ClaimRules.isOld(cl)` and nothing else. Registers UI §5.2's words **except** the 13 of §0.1.3, and
registers `ocRowNo`, `ocRowNoNone`, `ocNoVehicle` with the same text as `oldclaims.js`. A difference throws at load, and
that is the tripwire.

### 2.6 What crosses to the backend (not this cut's files)

| Name | Owner | Shape this cut builds against (UI §7) |
|---|---|---|
| `Sync.importOldClaims(batch)` | backend, `v2/sync.js` | online only; `Promise` of one answer per claim: `added`, `already`, or `refused` with the server's sentence. Batch shape: **the contract's** (S1) |
| `cl.before` | backend import | `{ trackerId, vehicle, insurer, office, policyNo, driver, mode, workshop, stage, docsPending: [], lastMailOn, fileId, folderId, by, at }`, written once, never by a device |
| the told way | backend import | `toldHow: 'before'`, `toldOtherWayAt` = told day, `toldOtherWayBy: null` |
| the tracker's next action | backend import | one `claimnotes` row with `from: 'before'`, `lookAgain`, and `grievance: { token, filed, replyDue }` when there is one |
| server role list for `importOldClaims` | backend, `v2_perms.py` / `sync_server.py` | `owner` only. Not cross-checked by this cut (S4) |

---

## 3. Every file in exactly one row

Checked mechanically over §1's "Files it owns" column: 24 paths, 24 unique.

```
OC1  v2/claimrules.js  test_v2_oldclaim_rules.js
OC2  next/insurewords.js  test_next_insurewords.js  test_next_oldclaim_words.js
OC3  next/sheets/insurance.css  next/icons.js  test_next_kit.js  test_next_oc_look.js
OC4  next/sheets/oldclaims.js  next/sheets/setup.js  v2/caps.js  test_v2_router.js  next/index.html  next/sw.js  test_next_oldclaims.js
OC5  next/sheets/claims.js  next_claims_harness.js  test_next_claims.js  test_next_oldclaims_list.js
OC6  v2/ui/claims.js  test_v2_old_claim.js
OC7  scripts/measure-oldclaims.js  test_next_oldclaims_browser.js
```

**Files nobody owns, on purpose:** `next/screens/inbox.js` (UI §2.5: "nothing changes"), `next/screens/money.js`
(UI §2.6), `next/sheets/importxl.js` (OC4 calls `NextImport.synced()`, already exported), `v2/screens/claims.js`
(OC6's test reads it and does not change it), `test_next_caps.js` (must stay green with nothing added),
`test_next_owner.js` (parity must hold unchanged), `v2/sync.js`, `v2/db.js` and every server file (backend).
A builder that finds it must edit one of these stops and reports. That means the cut was wrong.

## 4. Glue

None left unowned. The two wiring files a new sheet needs, `next/index.html` (`<script src="sheets/oldclaims.js">`
after `importxl.js`) and `next/sw.js` (`'sheets/oldclaims.js'` in `SHELL` after `'sheets/importxl.js'`), are OC4's.
No stylesheet is added (UI §1.4), so no `<link>` changes.

---

## 5. Seams this cut is not certain about

- **S1: the batch shape of `Sync.importOldClaims`.** The contract is unpublished. OC4 keeps the tracker-record-to-request
  mapping in **one** function, so a contract change lands in one place. The integrator checks it against the real
  `v2/sync.js` before the gate on the assembled branch. OC4's test stubs it.
- **S2: what the import stamps.** `pickedUp` is true when anything is later than `before.at`. If the server stamps the
  import's own claim number or steps **after** `before.at`, or leaves them unstamped (then `lastWritten` reads
  `cl.updatedAt`), every old claim reads as picked up on arrival. Group 4 is then empty, and the flood of 111 quiet
  rows that UX §3.5 forbids comes back. The backend contract must say every import stamp is `<= before.at`. The same
  goes for the Drive id rule: the server's id extraction must match `driveIdOf`, or the preview's "Coming in without a
  link" count is wrong.
- **S3: `v2/claimrules.js` is the frontend's.** Backend slices must not edit it. That needs confirming with the
  backend lead in the same breath as the contract.
- **S4: the server's role list is not cross-checked.** `test_v2_router.js` checks `busTiming`, `sendClaim`, `markPaid`
  and `correctOdometer` against the server's own lists. No server name exists yet for `importOldClaims`, so OC4 pins
  `['owner']` only. Once the backend lands, the integrator adds the cross-check in its own commit.
- **S5: `ocFile` renamed `ocFileName` in the import.** This is a spec defect (the app would throw at load), resolved
  here. It needs to go back into `old-claims-in-app-ui.md` §2.1 and §5.1.
- **S6: 13 words moved to `insurewords.js`.** Their text is unchanged and only their file changes. The UI spec's §5.2
  heading no longer says where they live.
- **S7: the capability count 54 -> 55 in `test_v2_router.js`.** If any other branch in flight adds a capability, the two
  pins collide at assembly.
- **S8: /v2/ shows an old claim as a told claim, without "From before Saathi" or the Drive links.** That is the UX's
  allowed minimum. A supervisor on v2 then sees less than on Next. This is a decision for the owner to see, not a bug.
- **S9: the tracker's file.** JSON is assumed, and the stage and cover codes are read from the UX's wording (UI §8.3).
  Every test fixture is **made up**: no real claim, Drive id, phone, name or registration (UI §6). OC4's builder
  confirms the format against the owner's file **without** copying any of it into the repo, and says what was found.
- **S10: the draw time is not known.** OC7 prints it and judges nothing. If the desk figure is over the 250 ms
  placeholder, group 4's share drops in a follow-up, measured again.
