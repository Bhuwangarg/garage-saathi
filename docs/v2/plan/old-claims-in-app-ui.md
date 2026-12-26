# Old insurance claims in Saathi Next (UI, stage 2)

Slug `old-claims-in-app`. 2026-12-26. Input: `old-claims-in-app-ux.md` (stage 1, called **UX** below). Output for stage 3:
this file.

**What wins when two documents disagree.** UX; then `insurance-tracker-next-ui.md` (**TN-UI**), which this file changes
only where it says so; then `saathi-next-error-states.md` for anything a Next sheet does that is not said here.

**What was checked, and what was not.** Read on 2026-12-26: UX, `PIPELINE.md`, TN-UI sections 1 to 9, the code in
`next/sheets/claims.js` (`listModel`, `listBody`, `toldBody`, `stepLine`, `titleSub`), `next/sheets/importxl.js` (the
file-import pattern this sheet copies), `next/sheets/setup.js` (`insurersRow`), `next/kit.js` (`row`, `group`, `hero`,
`button`, `empty`, `skeleton`, `error`), `next/kit.css`, `next/tokens.css`, `next/icons.js`, `v2/claimrules.js`
(`stateOf`, `isOpen`, `lastWritten`, `quietItems`). Run: `scripts/check-css-floor.sh` on the stylesheet in section 1.4
passes it (exit 0). With a nested rule and a `color-mix()` added to it, it fails with 3 violations (exit 1).
**Nothing here has been drawn in a browser. No time has been measured.** Every tap count is counted from these
layouts, not in a browser. `emil-design-eng` was loaded and used for section 4. `awwwards` was not loaded: this is a work
screen for the owner and two supervisors, not a public page.

---

## 1. Tokens, icons, classes

Nothing here is a new look. Every sheet is a `Kit.sheet`, every list a `Kit.group` of `Kit.row`, every button a `Kit.button`.

### 1.1 Tokens (all from `next/tokens.css`)

**No new token.** Spacing is in px from the set the kit already uses (2, 8, 10, 14, 28).

| Kind | Tokens used here |
|---|---|
| Surface | `--bg` (sheet), `--surface` (groups, cards), `--fill` (an opened list under a count) |
| Ink | `--ink`, `--text-2` (sub-lines, facts, the "more not shown" line), `--text-4` (disabled, through the kit) |
| Action | `--action`, `--on-action`, only through `Kit.button` and the reused `.ix-bar` |
| Lines | `--hairline` (between counts, above an opened list), `--border-card` (through the kit) |
| State | Through `Kit.badge` and `right.tone` only: `green` (to bring in, brought in), `amber` (a look-again day that has come), `grey`, `red` (did not go). Error lines use `.sh-err` (`--red`) |
| Type | `--fs-12` (two sub-lines, the cut line); everything else is the kit's own sizes |
| Radius, shadow | The kit's own, through `k-group`, `n4-card` |
| Motion | `--d-fast`, `--d-base`, `--e-out`. Press and sheet motion are the kit's |

### 1.2 Icons

Existing in `next/icons.js`: `doc`, `lock`, `cloud-off`, `warning`, `check-circle`, `clock`, `chevron`.

**One new icon, `folder`**, for the "Claim folder" row. No icon there says "folder": `doc` is already the claim file on
the row above it, and two rows with the same icon would read as one thing twice. Add it to `I` in `next/icons.js`, in
the same style as its neighbours (stroke icon, 24 box, stroke width 1.8):

```
folder: [D, 1.8, '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>'],
```

`test_next_kit.js` lists the icon names; add `folder` there in the same commit.

### 1.3 Existing classes reused by name

`k-row`, `k-row-tap`, `k-group`, `k-groupw`, `k-section`, `k-section-t`, `k-foot`, `k-link`, `k-vh`, `k-btn`
(`kit.css`); `sh-err`, `sh-fact`, `sh-wrap` (`sheets.css`); `gp-kv` (`passes.css`); `n4-card` (`owner.css`); `in-facts`
(`insurance.css`); `ix-pick`, `ix-bar` (`importxl.css`: the file button and the progress bar). Do not copy them under a
new name.

### 1.4 New CSS: appended to `next/sheets/insurance.css`, prefix `oc-`

Claims' own styles already live in that file (`cl-`). No new stylesheet, so `index.html` does not change. Copy it as it
stands.

```css
/* Old claims brought in from the insurance tracker (oc-). Appended to next/sheets/insurance.css. Tokens only.
   Nothing here moves but the result block's one arrival and the count rows' chevron; both are opacity and transform. */

/* a claim row's two sub-lines (Claims, group 3; the import's lists): cut, never wrapped, so every row is one height */
.oc-l { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.oc-l + .oc-l { margin-top: 2px; }

/* the import's four counts: a k-group of <details>, each summary a k-row */
.oc-counts > details:not(:last-child) { border-bottom: 1px solid var(--hairline); }
.oc-sum { list-style: none; cursor: pointer; }
.oc-sum::-webkit-details-marker { display: none; }
.oc-sum .k-chev { transition: transform var(--d-fast) var(--e-out); }
details[open] > .oc-sum .k-chev { transform: rotate(90deg); }
.oc-sum[aria-disabled="true"] { cursor: default; }
.oc-list { border-top: 1px solid var(--hairline); background-color: var(--fill); }
.oc-list .k-row { min-height: 44px; padding: 8px 14px 8px 28px; }
.oc-list .k-row::after { display: none; }
.oc-why { white-space: normal; overflow: visible; }
.oc-cut { margin: 0; padding: 8px 14px 10px 28px; font-size: var(--fs-12); line-height: 16px; color: var(--text-2); }

/* a Drive link drawn as a row: the kit's row, on an <a> */
.oc-link { text-decoration: none; }
.oc-link .k-row-title { text-decoration: underline; text-underline-offset: 2px; }

/* the result, once, when the import ends */
.oc-arrive { animation: oc-arrive var(--d-base) var(--e-out); }
@keyframes oc-arrive { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
@keyframes oc-fade { from { opacity: 0; } to { opacity: 1; } }

@media (prefers-reduced-motion: reduce) {
  .oc-sum .k-chev { transition: none; }
  .oc-arrive { animation: oc-fade var(--d-base) var(--e-out); }
}

:lang(hi) .oc-l { line-height: 18px; }
:lang(hi) .oc-cut { line-height: 20px; }
```

Contrast, worked out from the token values and not measured: `--text-2` on `--fill` is about 5.2:1 and on
`--surface` 5.7:1. Both pass for 12 px text.

### 1.5 Widths

As TN-UI 1.5, unchanged: **360 px phone** first (a list is 316 px inside the gutters). **1024 to 1279 px** is the phone
layout in a 600 px column. **1280 px and up** is the desk: Claims and the claim open in the detail pane, and
`oldClaims` opens over the page as a 600 px sheet (`modal: true`).

---

## 2. Screens

The order in each: what is drawn top to bottom at 360 px; what changes at the desk; the states. Where a state is not
named here it is TN-UI 2.7's, unchanged.

### 2.1 Bring in old claims (new sheet `oldClaims`, file `next/sheets/oldclaims.js`)

Owner only. Cap `importOldClaims`. `detent: 'large'`, `modal: true` at every width. Title `ocTitle`. The sub-line is
empty (`' '`). It is a state machine like `importExcel`: **choose -> reading -> found -> bringing -> done**. A refused
file goes back to choose, with one line under the button.

**Nothing is written until "Bring in".** The found state is a preview. Do not remove that one press to save a tap.
The preview is the owner's only look at what is about to reach every supervisor's phone.

#### Choose (also the state after a refused file)

| # | Element | Built with | Content |
|---|---|---|---|
| 1 | What this does | `Kit.group({ head: ocWhat, rows })`, four `div.k-row`, each with `icon: { name, tone: 'grey' }` and a title in `span.sh-wrap` | `doc` `ocWhat1`; `check-circle` `ocWhat2`; `clock` `ocWhat3`; `lock` `ocWhat4` |
| 2 | The file button | `label.k-btn.k-btn-secondary.ix-pick`, holding `span` `ocChoose` and `input.k-vh type="file" accept=".json,application/json"` | |
| 3 | Why the last file was refused | `p.sh-err role="alert"`, drawn only after a refusal | One of `ocBadFile`, `ocNotClaims`, `ocTooBig`, `ocTooMany`, `ocEmptyFile` |
| Footer | none | `.k-sheet-act` hidden, as `importExcel` | |

The file is read on the device. It is refused at more than **5 MB** (`ocTooBig`), or more than **2,000** claims
(`ocTooMany`). The tracker holds 277 today, so 2,000 only catches a wrong file. These two limits keep a Core 2 Duo from
parsing something it cannot finish. They are not a policy.

#### Reading

Items 1 and 2 as above, with the button label `ocReading`, `aria-disabled="true"` and no file input. Under it
`Kit.skeleton(2)`. Yield once (`setTimeout 0`) before parsing, so the label paints first. No footer.

#### Found (the preview)

| # | Element | Built with | Content |
|---|---|---|---|
| 1 | The file | `Kit.group`, two `div.k-row` | Row `ocFile`, sub the file name in `span.sh-wrap`. Row `ocInFile`, `right` the number of records in the file |
| 2 | The four counts | `section.k-groupw` > `div.k-group.oc-counts` > four `details`, each with `summary.k-row.k-row-tap.oc-sum` | In this order: `ocToBring` (`right` n, tone `green` when n > 0); `ocAlready` (n); `ocLeftOut` (n); `ocLinksOff` (n). Each summary has the kit's `k-chev` |
| 3 | Not loaded yet | `p.sh-fact`, only while the device has not finished its first pull (`NextImport.synced()` false) | `ocNotSynced` |
| 4 | Another file | `Kit.group`, one `button.k-row.k-row-tap`, title `span.k-link` | `ocAnother` |
| 5 | Error line | `p.sh-err#oc-err role="alert" hidden` | Filled by a press that cannot go (section 3) |
| Footer | Bring in | `Kit.button` primary, act `ocBring`, control **`oc-bring`** | `ocBring` with n, or `ocBringOne`. Disabled, with its hint: n = 0, `ocNothing`; offline, `ocNoNet`. Only one hint shows, the first that holds, in that order |

**An opened count.** The list under a count is built the first time its `details` opens (`toggle` event), never
before. A file of 277 then costs nothing until somebody looks. It is `div.oc-list` holding `div.k-row`s (not
pressable), at most **200**, then `p.oc-cut` with `ocCut`.

| Count | Row title | Row sub (`span.oc-l` lines) |
|---|---|---|
| To bring in, Already in Saathi | `csRowT` with the registration if it matches a bus, else the tracker's vehicle text (blank: `ocNoVehicle`), and the accident day. No accident day: `ocRowTNoDate` | Line 1: `ocRowNo` (`ocRowNoNone` with no number), then ` · ` and the insurer |
| Left out | As above | One line, `span.oc-why` (wraps): its reason, `ocWhyNotOpen` with the tracker's stage in words (section 2.4.3), `ocWhyNoTold`, `ocWhySameNo`, or `ocWhyNotRecord`. A record with no vehicle and no date has the title `ocWhyNotRecordT` with its place in the file |
| Links left off | As above | One line, `span.oc-why`: `ocLinkFileOff`, `ocLinkFolderOff` or `ocLinkBothOff` |

A count of 0 cannot open. Its summary has `aria-disabled="true"`, no chevron, and a click calls `preventDefault`.
Order inside each list: by accident day, newest first; no day last; then by tracker id.

Counting is done on the device, from the file and the device's own `claims` rows, deleted ones included. "Already in"
is an id `cl-old-<tracker id>` that exists on the device in any state. "Same claim number" is the number compared after
trimming spaces and ignoring case, against every claim that is not an old one. That is only a preview. The server
decides again on the press (section 3).

#### Bringing in

| # | Element | Built with | Content |
|---|---|---|---|
| 1 | Progress | `Kit.group`, one `div.k-row`, title `span#oc-prog aria-live="polite"` | `ocProgress`: "{done} of {n}" |
| 2 | Bar | `div.ix-bar > i#oc-bar`, `transform: scaleX(done / n)`, set inline, no transition | |
| 3 | Keep it open | `p.sh-fact` | `ocKeepOpen` |
| Footer | | `Kit.button` primary, label `ocBringing`, `aria-disabled="true"` | |

The claims go to the server in **batches of 20**, one call each. Each claim lands whole or not at all (UX 3.2.4).
20 is a starting value, not a measured one. After each batch, the line and the bar change. Nothing else is redrawn.

#### Done

The whole body is wrapped in `div.oc-arrive` (section 4).

| # | Element | Built with | Content |
|---|---|---|---|
| 1 | Result | `Kit.group`: `div.k-row` `ocBrought` (`right` n, tone `green` when n > 0); `div.k-row` `ocAlready` (n); and, only when some did not go, a `details` whose summary is `summary.k-row.k-row-tap.oc-sum` `ocNotGone` (`right` n, tone `red`), opening to `div.oc-list` with one row per claim: title as the preview, sub `span.oc-why` its reason (`ocWhyNoNet`, or the server's own sentence as it came) | |
| 2 | Where they are | `p.sh-fact` | `ocDoneFoot` |
| 3 | Again | `p.sh-fact`, only when some did not go | `ocRunAgainSafe` |
| Footer | | Some did not go: primary `ocRunAgain` (act `ocBring`, no `control`), then secondary `ocClose`, stacked by the kit's footer grid. Otherwise primary `ocClose` alone | |

"Run it again" sends again only the claims that did not go, through the same server call. A claim that did go after
all comes back as "already in". The counts in Done are the server's, never the device's. Focus moves to the first
result row (`tabindex="-1"`) once Done is drawn.

#### States

| State | What is drawn |
|---|---|
| No permission (supervisor, office, anyone without `importOldClaims`, even if opened by name) | `Kit.empty({ icon: 'lock', title: shNoOpen, sub: shAsk })`, no footer |
| Offline, choose or found | Everything works except the press. The footer button is disabled with hint `ocNoNet`. The `online` and `offline` events redraw **only the footer** (through `Kit.afterPress`, as `importExcel`) |
| Offline in the middle of bringing in | The batch in flight fails. The rest are not sent. Done is drawn with those as "did not go", reason `ocWhyNoNet` |
| Device not finished loading | Found shows `ocNotSynced`. The press is **not** blocked, because the server decides "already in" |
| Too much data | A count's list stops at 200 rows, then `ocCut`. The file stops at 5 MB or 2,000 records |
| One item | Every counted word has a `One` form, chosen by `InsureWords.say` (section 5) |
| Empty file | Refused: `ocEmptyFile` |
| Nothing to bring in | Found as normal, with the button disabled and hint `ocNothing` |
| A file that is not the tracker's | Refused: `ocNotClaims`. Nothing written |
| Closing with a file read | The kit asks (`confirmClose`): `ocCloseQ`, `ocCloseMsg`, ok `ocCloseOk`, cancel `ocKeep`. Made dirty as `importExcel` does: one synthetic `input` event after Found draws |
| Closing while bringing in | The kit asks with words swapped in place: `ocStopQ`, `ocStopMsg` (with the count in so far), ok `ocStop`, cancel `ocKeepGoing`. Stop finishes the batch in flight, then stops. When the sheet has closed: `Kit.toast(ocStopped)` |
| Closing on Done | Closes without asking (`h.clean()` once Done is drawn) |

### 2.2 Garage setup (changed: one row)

In `next/sheets/setup.js`, directly under `insurersRow(g)` and drawn the same way: one group, one row.

| | |
|---|---|
| Drawn | Only when `ctx.can('importOldClaims')` and the `ocRow` word is registered. The supervisor never gets it |
| Row | `Kit.row({ act: 'gsOldClaims', control: 'setup-old-claims', icon: { name: 'doc', tone: 'grey' }, title: ocRow, sub, chevron: true })` |
| Sub | Before any old claim is on the device: `ocRowSub`. After: `ocRowSubDone` with the count of `cl-old-` claims on the device |
| Press | `App.swap(h, 'oldClaims', {}, { el: b })`, as `gsInsurers` |
| Offline | Garage setup already draws only its offline row when offline (`setup.js` line 121). Nothing to add |

### 2.3 Insurance claims (`claims`, changed)

TN-UI 4.7 stands. Changes, in the order drawn:

| # | Part | Change |
|---|---|---|
| 1 | Totals | Unchanged. Old claims are counted in them, as any open claim |
| 2 | Totals' foot lines | After `csNoAmount` and `csCashless`, a third `p.k-foot`: `ocClaimedBefore`, with the claimed sum over **open** old claims (picked up or not). Drawn only when that sum is above 0 |
| 3 | Open | Unchanged, and old claims **once picked up** are in it, in its order (quietest first). A picked-up old claim with no bus has the tracker's vehicle text where the registration goes |
| 4 | **New group: From before Saathi, not picked up** | Head `ocGroupH` with n. Foot `ocGroupFoot`. Not drawn when n = 0. Rows below |
| 5 | Closed | Unchanged. Old claims closed in the app are in it |

**A row in group 4**, built with `Kit.row`:

| Part | Value |
|---|---|
| act, args, control | `clOpen`, the incident id (`old-<tracker id>`), `cl-row`. Same handler as every claim row |
| Title | `csRowT`: the bus's registration, else the vehicle text (blank: `ocNoVehicle`), and the accident day |
| Sub | `{ html }` with two `span.oc-l`. Line 1: `ocRowNo` (`ocRowNoNone`), then ` · `, then the insurer. Line 2: `ocRowMail` (`ocRowMailNone`): the last mail date, then ` · `, then where it stood (2.4.3). The short, fixed things come first, so an ellipsis can only cut the insurer's name or the stage |
| Badge | Only when the claim has a look-again day: `ocLookBadge` (`ocLookToday` when it is today), `amber` when the day is today or past, `grey` when it is still to come |
| Chevron | yes |

**Order in group 4.** First, claims with a look-again day, soonest day first (days already past come first). Then
claims without one, newest last mail first. No last mail comes last. Ties go by incident id. The look-again day is the
latest `lookAgain` among the claim's notes.

**The same at the desk.** Same rows. Two sub-lines at every width: the lines are cut, never wrapped, so each row has
one fixed height (17 + 2 + 15 + 2 + 15 + 24 px padding = 75 px). The desk's list then lays out at a known cost.

**How many rows are drawn.** The Claims list never draws more than **200 rows**. That is the row count of the
measured desk budget (`saathi-next-ui.md` item 8, the `#perf-bed` block in `predeploy-gate.sh`). Open is drawn whole.
Closed is 20 as today. Group 4 gets what is left, at least 20, then a row `shMore` (act `ocMore`) that draws the rest.
Today's numbers (about 111 old, a few open, a few closed) stay under 200, so nothing is cut.

**States** (TN-UI 4.7's, plus):

| State | What is drawn |
|---|---|
| Only old claims, none picked up | Totals, the foot lines, group 4, no Open group (as today when Open is empty) |
| All old claims picked up | Group 4 is not drawn. Nothing replaces it |
| One old claim | Head `ocGroupH` with 1. Same row |
| Not permitted, the office | Lock, as today |

### 2.4 The claim (`claim`), for an old claim

TN-UI 4.8 body B (told) stands. An old claim is always told, so A (draft) and C (not claimed) are never drawn for one,
and Send, "Told another way" and "Not claiming" never appear (UX 3.4.4). `ClaimRules.isOld(cl)` decides (section 7).

Title `clTitle`. Sub: `csRowT` with the registration, or the vehicle text when there is no bus (today's `titleSub`
falls back to the driver record, which an old claim does not have).

#### 2.4.1 The body, top to bottom

| # | Part | Built with | Content |
|---|---|---|---|
| 1 | State | `Kit.hero` | Label `ocStateBefore`. Value: the stage in `InsureWords.stage` words, as any claim. Sub: the stage's day as `stageDay` gives it, **except** when the stage is `number`: then no sub. The claim number came with the tracker, and the day it was given is not known. Tone: the stage's |
| 2 | Told line | `div.n4-card.in-facts > p` | `ocToldBefore` with the told day. Replaces `pcToldBy`. Names no person (UX 3.1) |
| 3 | From before Saathi | `div.k-section > h2.k-section-t` `ocBeforeH`, then `div.n4-card.in-facts > dl.gp-kv` | Rows in this order, each **left out** when the tracker had nothing: `ocBInsurer` (insurer, then `, ` and the office); `ocBPolicy`; `ocBDriver`; `ocBCover` (2.4.3); `ocBWorkshop`; `ocBStood` (2.4.3); `ocBLastMail` (a day). Under the `dl`, `p.sh-fact` `ocBroughtBy` |
| 4 | Documents still owed | List: `Kit.group({ head: ocDocsH with n, rows })`, one `div.k-row` per document, title in `span.sh-wrap`. Empty: no group. `p.sh-fact` `ocDocsNone` goes under the card in part 3 instead | The tracker's documents pending, one per row, in the tracker's order |
| 5 | Drive links | `Kit.group({ rows, foot: ocLinksFoot })` with two rows | See 2.4.2 |
| 6 | What has happened since | As TN-UI 4.8 B | The five step rows as for any claim. **The repair-cost foot (`pcRepairSoFar`) is not drawn on an old claim** (section 8.1) |
| 7 | Follow-ups | As TN-UI 4.8 B | The tracker's next action is a note like any other. Its sub is `ocNoteFrom`, not a person's name, then `pcLookOn` if it has a day. A note with a grievance draws `ocGrievance` as a second line, in a `span.sh-wrap` inside the title |
| 8 | Close | As TN-UI 4.8 B | Settle (once paid), Rejected, Withdrawn. Closed: as TN-UI, with Reopen |

**At the desk** it is the same body in the detail pane. `gp-kv` is already 40% and 60%.

#### 2.4.2 The two Drive links

| Link | Has a Drive id | Has none |
|---|---|---|
| Claim file | `a.k-row.k-row-tap.oc-link` with `href` = `ClaimRules.driveLink(id, 'file')`, `target="_blank" rel="noopener noreferrer"`. Inside: the kit row's markup: `icon: { name: 'doc', tone: 'grey' }`, title `ocFile`, sub `ocOpensDrive`, chevron | `div.k-row`, same icon, title `ocFile`, sub `ocNoLink`, no chevron |
| Claim folder | The same, icon `folder`, title `ocFolder`, `driveLink(id, 'folder')` | The same, `ocFolder`, `ocNoLink` |

The link is built only by `ClaimRules.driveLink`, never from a stored URL. It answers `null` for anything that is not a
Drive id, and then the "has none" row is drawn. The phone number in a surveyor step stays a `tel:` link on a phone, as
today.

#### 2.4.3 Words for the tracker's codes

Stage, the tracker's code -> word: `intimated` `ocStIntimated`; `registered` `ocStRegistered`; `survey` or `surveyed`
`ocStSurvey`; `docs` `ocStDocs`; `approved` `ocStApproved`; `payment` `ocStPayment`; `grievance` `ocStGrievance`; and for
the left-out list only, `settled` `ocStSettled`, `closed` `ocStClosed`, `repudiated` `ocStRepudiated`. **Any other code
is shown as the tracker wrote it**, first letter capitalised. It is never hidden.

Cover: `od` `ocModeOD`, `tp` `ocModeTP`, `cashless` `ocModeCashless`. A list of codes is joined with `, `. Any other
code is shown as written.

`UNKNOWN: the tracker's exact stage and mode codes. These are read from UX's wording. The import's builder checks them
against the real file and adds a word for each code found. Until then, an unmapped code shows as written, which is
readable, so nothing breaks.`

#### 2.4.4 States (TN-UI 2.7, plus)

| State | What is drawn |
|---|---|
| `cl.before` missing on an old id (a damaged record) | Parts 1 and 2 as above; parts 3, 4 and 5 not drawn; the rest as any told claim |
| Offline | As any told claim. Steps, notes and closing save on the device and sync later. The Drive rows stay pressable: the app cannot know whether Drive will open, and does not pretend to (UX 6) |
| Drive says "request access" | Not detectable. `ocLinksFoot` says what to do, before it happens |
| Closed | As TN-UI 4.8 B, closed. Parts 3 to 5 stay: what the tracker said is still true of a closed claim |
| No permission (office, floor roles) | Lock, as every claim |

### 2.5 Inbox (changed rule, no new kind, no new words)

| Case | What is drawn |
|---|---|
| An old claim not picked up, 14 days after anything | **Nothing.** `ClaimRules.quietItems` leaves it out (section 7) |
| An old claim's look-again day comes | The existing `quietClaim` row, the look kind: title `attClaimLook` (no claim number: `attClaimLookNoNo`), sub `attClaimLookNote` with the note's text. A press opens `claim` |
| An old claim with no bus | `quietItems` gives the vehicle text as `reg`, so the title reads "Claim 4471, MH 12 AB 1234: look again today", never "Claim 4471, : look again today" |
| An old claim once picked up | The ordinary 14-day rule, the ordinary row |

The Inbox draws what the rule answers. Nothing in `next/screens/inbox.js` changes.

### 2.6 Money (unchanged)

The "Insurance claims" row appears once a claim is told (TN-UI 3), so it appears after the import. Its sub
(`csCountOpen`) counts old open claims with the others. No new word.

---

## 3. Interaction, per control

Pressed, focus and disabled are the kit's unless a row says otherwise. Pressed: a `k-row-tap` lays `--fill` over
itself at once on `:active` and fades it out over `--d-release`. A `k-btn` goes to `scale(0.97)` over `--d-press`.
Focus: the kit's 2 px `--ink` ring (`:focus-visible`), drawn inside a group (`outline-offset: -2px`). Disabled:
`aria-disabled="true"`, never `disabled`, with its reason as the hint. A disabled `k-btn` does not scale.

| Control | Does | Pressed | Disabled when | While it works |
|---|---|---|---|---|
| Garage setup, "Bring in old claims" (`setup-old-claims`) | Opens `oldClaims` through `App.swap` | Row overlay | Never drawn without `importOldClaims` | The sheet opens (the kit's motion) |
| "Choose the claims file" (`label.ix-pick`) | Opens the browser's file picker. A chosen file starts Reading | Scale 0.97. Ring: `.ix-pick:focus-within`, already in `importxl.css` | During Reading (`aria-disabled`, no input inside) | Label `ocReading`, skeleton below |
| A count (`summary.oc-sum`) | Opens or closes its list. The first open builds it | Row overlay | Count 0: `aria-disabled`, no chevron, click ignored | Nothing: building ≤ 200 plain rows is one paint |
| "Choose another file" | Back to Choose, file forgotten | Row overlay, `k-link` text | Never | Instant |
| **Bring in {n}** (`oc-bring`, cap `importOldClaims`) | Sends the claims to the server in batches of 20 | Scale 0.97 | n = 0 (`ocNothing`); offline (`ocNoNet`). A press on it while disabled calls `Kit.shake` and shows nothing more: the hint already says why | Label `ocBringing`, `aria-disabled`; the progress line and bar move per batch; a second press does nothing. **On `pointerdown` the label changes before any work starts**, so a slow PC shows the press inside 100 ms |
| A press that can no longer go (the connection dropped between drawing and pressing) | `#oc-err` shows `ocNoNet`. No write | | | |
| Run it again | The same server call with only the claims that did not go | Scale 0.97 | Offline (`ocNoNet`) | As Bring in |
| Done (`ocClose`) | Closes the sheet | Scale 0.97 | Never | |
| Keyboard | Enter on a focused button presses it. Escape closes through the kit (which asks, per 2.1). Space or Enter on a focused summary opens it. Focus on open: the title. On Found: the `ocToBring` summary. On Done: the first result row | | | |
| Group 4 row (`cl-row`) | Opens the claim (pane at the desk) | Row overlay | Never | The sheet or pane opens |
| `shMore` in group 4 | Draws the rest of the group in place; focus stays on the first new row | Row overlay | Never | Instant |
| Claim file, Claim folder (`a.oc-link`) | Opens Google Drive in a new tab | Row overlay (the `::after` works on an `a`) | No Drive id: a plain `div`, not focusable | The browser's own. The app adds nothing, because it cannot know what Drive shows |
| A step, a note, close, reopen on an old claim | As TN-UI 4.9, unchanged | | | |

**No confirm dialog before Bring in.** The preview is the confirmation. A second question after one would be a
second press on every run for nothing. TN-UI 9 forbids a confirm after a save. This is its twin before one.

---

## 4. Motion

Almost nothing new moves. The import is used about once. The claim and the list are opened tens of times a day, and
those get no new motion at all.

| What moves | Property | Duration | Easing | Why it animates |
|---|---|---|---|---|
| The Done result arriving after the last batch | `opacity` 0 to 1, `transform` `translateY(6px)` to none (`.oc-arrive`, keyframes, runs once) | `--d-base` (200 ms) | `--e-out` | The body changes all at once after a wait of seconds on a slow PC. Without it the owner cannot tell "finished" from "redrawn". It happens about once ever, so it does not cost anyone's time. Reduced motion: opacity only (`oc-fade`), the same 200 ms |
| A count's chevron when its list opens or closes | `transform: rotate(90deg)` | `--d-fast` (150 ms) | `--e-out` | Shows the open or closed state of the row that was pressed. A rotation of something already on screen, never a scale from nothing. Reduced motion: no transition, the chevron just turns |
| Sheet open and close, dialog, toast, shake, button press, row press | The kit's: transform and opacity | The kit's tokens | The kit's | Unchanged |

**Deliberately not animated:**

| What | Why not |
|---|---|
| The list under a count opening | It would have to animate `height`, which is layout. It appears at once, under the row that was pressed |
| The progress bar | `scaleX` set per batch with no transition. It reads out a count that moves in steps, and a tween would show numbers that are not true (as `ix-bar` today) |
| A claim moving from group 4 to Open after a step | It happens out of sight, on the next draw of the list, and a list that rearranges itself under the hand would be worse |
| The "From before Saathi" card, the Drive rows, group 4's rows | Opened tens of times a day by the same two people |

---

## 5. Copy

Plain English for someone in a hurry whose first language may not be English. No exclamation marks, no jargon. Hindi
is a draft for the office or Bhuwan to check before release (UX 6, C-UX 7). An id ending in `One` is the form for
exactly one, chosen by `InsureWords.say`. Ids already in the app are used as they are: `csRowT`, `shMore`, `shNoOpen`,
`shAsk`, `pcLookOn`, `clTitle`, `attClaimLook`, `attClaimLookNoNo`, `attClaimLookNote`, `csCountOpen`.

### 5.1 `next/sheets/oldclaims.js`

| id | English | Hindi (draft) |
|---|---|---|
| `ocTitle` | Bring in old claims | पुराने क्लेम लाइए |
| `ocRow` | Bring in old claims | पुराने क्लेम लाइए |
| `ocRowSub` | Open claims from the insurance tracker | बीमा ट्रैकर से खुले क्लेम |
| `ocRowSubDone` | {n} brought in | {n} लाए गए |
| `ocRowSubDoneOne` | 1 brought in | {n} लाया गया |
| `ocWhat` | What this does | यह क्या करता है |
| `ocWhat1` | Brings the open claims in the tracker's claims file into Saathi. | ट्रैकर की क्लेम फ़ाइल के खुले क्लेम सारथी में लाता है। |
| `ocWhat2` | Settled, closed and rejected claims stay in the tracker. | सेटल, बंद और खारिज क्लेम ट्रैकर में ही रहते हैं। |
| `ocWhat3` | A claim already in Saathi is never changed. Running it twice is safe. | जो क्लेम सारथी में पहले से है, वह नहीं बदलता। दो बार चलाना सुरक्षित है। |
| `ocWhat4` | Supervisors will see these claims and their Drive links. | सुपरवाइज़र ये क्लेम और इनके Drive लिंक देखेंगे। |
| `ocChoose` | Choose the claims file | क्लेम फ़ाइल चुनिए |
| `ocReading` | Reading the file | फ़ाइल पढ़ रहे हैं |
| `ocFile` | File | फ़ाइल |
| `ocInFile` | Claims in the file | फ़ाइल में क्लेम |
| `ocToBring` | To bring in | लाने हैं |
| `ocAlready` | Already in Saathi | सारथी में पहले से |
| `ocLeftOut` | Left out | छोड़े गए |
| `ocLinksOff` | Coming in without a link | बिना लिंक के आएँगे |
| `ocRowNo` | No. {no} | नं. {no} |
| `ocRowNoNone` | No claim number | क्लेम नंबर नहीं |
| `ocRowTNoDate` | {reg} · accident day not known | {reg} · दुर्घटना की तारीख़ पता नहीं |
| `ocNoVehicle` | Vehicle not stated | गाड़ी नहीं लिखी |
| `ocWhyNotOpen` | Not open: {stage}. | खुला नहीं: {stage}। |
| `ocWhyNoTold` | No date for when the insurer was told. | बीमा कंपनी को कब बताया, इसकी तारीख़ नहीं। |
| `ocWhySameNo` | Claim number {no} is already on the claim for {reg}, accident {date}. | क्लेम नंबर {no} पहले से {reg} के क्लेम पर है, दुर्घटना {date}। |
| `ocWhyNotRecord` | Not a claim record. | यह क्लेम का रिकॉर्ड नहीं है। |
| `ocWhyNotRecordT` | Record {n} in the file | फ़ाइल का रिकॉर्ड {n} |
| `ocLinkFileOff` | The claim file link is not a Google Drive link. The claim comes in without it. | क्लेम फ़ाइल का लिंक Google Drive का नहीं है। क्लेम उसके बिना आएगा। |
| `ocLinkFolderOff` | The claim folder link is not a Google Drive link. The claim comes in without it. | क्लेम फ़ोल्डर का लिंक Google Drive का नहीं है। क्लेम उसके बिना आएगा। |
| `ocLinkBothOff` | Neither link is a Google Drive link. The claim comes in without them. | कोई भी लिंक Google Drive का नहीं है। क्लेम उनके बिना आएगा। |
| `ocCut` | {n} more not shown. | {n} और नहीं दिखाए। |
| `ocNotSynced` | This device has not finished loading the claims, so "Already in Saathi" may be too low. The server checks every claim again when you press Bring in. | इस डिवाइस पर क्लेम पूरे नहीं आए, इसलिए "सारथी में पहले से" कम हो सकता है। "लाइए" दबाने पर सर्वर हर क्लेम फिर जाँचेगा। |
| `ocAnother` | Choose another file | दूसरी फ़ाइल चुनिए |
| `ocBring` | Bring in {n} claims | {n} क्लेम लाइए |
| `ocBringOne` | Bring in 1 claim | 1 क्लेम लाइए |
| `ocNothing` | Nothing to bring in. Every claim in this file is already in Saathi or left out. | लाने को कुछ नहीं। इस फ़ाइल का हर क्लेम सारथी में पहले से है या छोड़ा गया। |
| `ocNoNet` | No connection. Bringing claims in needs a connection. | कनेक्शन नहीं। क्लेम लाने के लिए कनेक्शन चाहिए। |
| `ocBringing` | Bringing in | ला रहे हैं |
| `ocProgress` | {done} of {n} | {n} में से {done} |
| `ocKeepOpen` | Keep this open until it finishes. | पूरा होने तक इसे खुला रखिए। |
| `ocBrought` | Brought in | लाए गए |
| `ocNotGone` | Did not go | नहीं गए |
| `ocWhyNoNet` | The connection dropped. Run it again. | कनेक्शन टूट गया। फिर चलाइए। |
| `ocDoneFoot` | The claims are in Money, Insurance claims. Supervisors get them the next time their phone connects. | क्लेम पैसा, बीमा क्लेम में हैं। सुपरवाइज़र को अगली बार फ़ोन जुड़ने पर मिलेंगे। |
| `ocRunAgainSafe` | Running it again sends only the claims that did not go. | फिर चलाने पर सिर्फ़ वही क्लेम जाएँगे जो नहीं गए। |
| `ocRunAgain` | Run it again | फिर चलाइए |
| `ocClose` | Done | हो गया |
| `ocCloseQ` | Close without bringing them in? | बिना लाए बंद करें? |
| `ocCloseMsg` | The file is read. Nothing is brought in yet. | फ़ाइल पढ़ ली गई। अभी कुछ नहीं लाया गया। |
| `ocCloseOk` | Close | बंद कीजिए |
| `ocKeep` | Keep it open | खुला रखिए |
| `ocStopQ` | Stop bringing them in? | लाना रोकें? |
| `ocStopMsg` | {n} are in. The rest are not. Run it again later to bring in the rest. | {n} आ गए। बाकी नहीं। बाकी लाने के लिए बाद में फिर चलाइए। |
| `ocStop` | Stop | रोकिए |
| `ocKeepGoing` | Keep going | चलने दीजिए |
| `ocStopped` | Stopped. {done} of {n} brought in. | रोका। {n} में से {done} लाए गए। |
| `ocBadFile` | Could not read this file. Get the claims file from the tracker again and choose it. | यह फ़ाइल नहीं पढ़ी जा सकी। ट्रैकर से क्लेम फ़ाइल फिर लेकर चुनिए। |
| `ocNotClaims` | This is not a claims file from the insurance tracker. | यह बीमा ट्रैकर की क्लेम फ़ाइल नहीं है। |
| `ocTooBig` | This file is too big. The most is 5 MB. | फ़ाइल बहुत बड़ी है। ज़्यादा से ज़्यादा 5 MB। |
| `ocTooMany` | This file has {n} claims. The most at once is 2,000. | इस फ़ाइल में {n} क्लेम हैं। एक बार में ज़्यादा से ज़्यादा 2,000। |
| `ocEmptyFile` | This file has no claims in it. | इस फ़ाइल में कोई क्लेम नहीं है। |
| `adPl_oldClaims` | Bring in old claims | पुराने क्लेम लाइए |

### 5.2 `next/sheets/claims.js`

| id | English | Hindi (draft) |
|---|---|---|
| `ocClaimedBefore` | ₹{n} of Claimed is on claims from before Saathi. | क्लेम किए में से ₹{n} सारथी से पहले के क्लेम पर है। |
| `ocGroupH` | From before Saathi, not picked up ({n}) | सारथी से पहले के, अभी उठाए नहीं ({n}) |
| `ocGroupFoot` | Write a step or a note on one and it moves up to Open. | किसी पर कदम या नोट लिखिए, वह ऊपर खुले में चला जाएगा। |
| `ocRowNo` | No. {no} | नं. {no} |
| `ocRowNoNone` | No claim number | क्लेम नंबर नहीं |
| `ocNoVehicle` | Vehicle not stated | गाड़ी नहीं लिखी |
| `ocRowMail` | Last mail {date} · {stage} | आख़िरी मेल {date} · {stage} |
| `ocRowMailNone` | No mail date · {stage} | मेल की तारीख़ नहीं · {stage} |
| `ocLookBadge` | Look again {date} | {date} को फिर देखें |
| `ocLookToday` | Look again today | आज फिर देखें |
| `ocStateBefore` | Told before Saathi | सारथी से पहले बताया |
| `ocToldBefore` | Told the insurer before Saathi, on {date}. | सारथी से पहले बीमा कंपनी को बताया, {date} को। |
| `ocBeforeH` | From before Saathi | सारथी से पहले का |
| `ocBInsurer` | Insurer | बीमा कंपनी |
| `ocBPolicy` | Policy number | पॉलिसी नंबर |
| `ocBDriver` | Driver | ड्राइवर |
| `ocBCover` | Cover | कवर |
| `ocBWorkshop` | Workshop | वर्कशॉप |
| `ocBStood` | Where it stood | कहाँ तक पहुँचा था |
| `ocBLastMail` | Last mail | आख़िरी मेल |
| `ocBroughtBy` | Brought in by {name} on {date}. This part cannot be changed. Write a correction as a note. | {name} ने {date} को लाया। यह हिस्सा बदला नहीं जा सकता। सुधार नोट में लिखिए। |
| `ocDocsH` | Documents still owed ({n}) | अभी देने बाकी कागज़ ({n}) |
| `ocDocsNone` | No documents were listed as owed. | कोई कागज़ बाकी नहीं लिखा था। |
| `ocFile` | Claim file | क्लेम फ़ाइल |
| `ocFolder` | Claim folder | क्लेम फ़ोल्डर |
| `ocOpensDrive` | Opens in Google Drive | Google Drive में खुलेगा |
| `ocNoLink` | No link was brought in | कोई लिंक नहीं आया |
| `ocLinksFoot` | If Drive asks you to request access, ask the owner to share the claims folder with you. | अगर Drive एक्सेस माँगे, तो मालिक से क्लेम फ़ोल्डर शेयर करने को कहिए। |
| `ocNoteFrom` | From the old tracker, brought in {date} | पुराने ट्रैकर से, {date} को लाया |
| `ocGrievance` | Complaint {token}, filed {filed}, reply due {due}. | शिकायत {token}, {filed} को दर्ज, जवाब {due} तक। |
| `ocStIntimated` | Insurer told | बीमा कंपनी को बताया |
| `ocStRegistered` | Claim registered | क्लेम दर्ज |
| `ocStSurvey` | Survey | सर्वे |
| `ocStDocs` | Documents asked for | कागज़ माँगे गए |
| `ocStApproved` | Approved | मंज़ूर |
| `ocStPayment` | Waiting for payment | भुगतान का इंतज़ार |
| `ocStGrievance` | Complaint filed | शिकायत दर्ज |
| `ocStSettled` | settled | सेटल |
| `ocStClosed` | closed | बंद |
| `ocStRepudiated` | rejected by the insurer | बीमा कंपनी ने खारिज किया |
| `ocModeOD` | Own damage | अपना नुकसान |
| `ocModeTP` | Third party | थर्ड पार्टी |
| `ocModeCashless` | Cashless | कैशलेस |

`ocRowNo`, `ocRowNoNone` and `ocNoVehicle` are registered in both files with the same text. A different text throws
at load, which is the tripwire (TN-UI 8). `ocStSettled`, `ocStClosed` and `ocStRepudiated` are lower case because they
only follow "Not open:" in the import's left-out list. "Repudiated" is the insurer's word. "Rejected by the insurer"
is the one a supervisor uses.

---

## 6. What a builder must not change, and what he may

**Must not**
- Write anything before "Bring in" is pressed, or add a confirm before or after it.
- Count "already in" on the device as the final answer. The Done counts are the server's.
- Let a re-run change a claim that is already in. Not even a field the tracker has newer, and not "only if nobody
  edited it".
- Build a Drive link anywhere but `ClaimRules.driveLink`, or put a stored URL in an `href`.
- Draw Send, "Told another way" or "Not claiming" on an old claim. Make "From before Saathi" editable.
- Name a person in the told line of an old claim.
- Show an old claim, a Drive link or the import row to the office, the floor roles or the supervisor's Garage setup.
- Raise a 14-day quiet row for an old claim not picked up, or state that rule again in `next/`. It is
  `ClaimRules`' alone.
- Draw more than 200 rows in the Claims list, or build a count's list before it is opened.
- Animate anything else, or put a transition on the progress bar.
- Put a real claim, Drive id, phone, name or registration from the owner's file into a test, a fixture, a log or a
  commit (UX 6). Fixtures are made up.
- Inline a colour, a hex or an rgba. Tokens only.

**May**
- Change the `accept` attribute if the tracker's file turns out not to be JSON. The states stay as written.
- Change the batch size of 20 after measuring a run on a real connection. Write the measured number in the commit.
- Add a word for any tracker stage or cover code found in the real file (2.4.3).
- Split `oldclaims.js` inside as he likes, and share code with `importxl.js` (for example `synced()`) instead of
  copying it.
- Stack the Done footer's two buttons differently if the Hindi does not fit, as long as Run it again stays first.

---

## 7. What the UI needs from the rules and the server (for stage 3; these are not UI decisions)

The field names below let this file be written. If the contract names them differently, the UI follows the contract.
The meanings do not change.

| Need | Shape |
|---|---|
| The told way of an old claim | `toldHow: 'before'`, `toldOtherWayAt` = the told day, `toldOtherWayBy: null`. Not in `TOLD_HOW`, so no device can choose it (UX 3.1) |
| The tracker's facts | `cl.before = { trackerId, vehicle, insurer, office, policyNo, driver, mode, workshop, stage, docsPending: [], lastMailOn, fileId, folderId, by, at }`. Written once by the server's import, never by a device |
| The tracker's next action | One note on the claim with `from: 'before'`, `lookAgain` (`nextDue` or the grievance's reply due) and, when there is one, `grievance: { token, filed, replyDue }` |
| `ClaimRules.isOld(cl)` | true for `cl-old-` ids |
| `ClaimRules.pickedUp(cl, notes)` | true once anything was written on it after `cl.before.at`: a step, a note, a claim number change, a close (UX 3.3) |
| `ClaimRules.quietItems` | Leaves out old claims not picked up from the 14-day kind, keeps their look-again kind. `reg` falls back to `cl.before.vehicle` (2.5) |
| `ClaimRules.driveLink(id, 'file' or 'folder')` | `https://drive.google.com/file/d/<id>/view` or `https://drive.google.com/drive/folders/<id>`, or `null` unless `id` matches `^[A-Za-z0-9_-]{10,100}$` |
| `Sync.importOldClaims(batch)` | Online only. Answers, per claim: `added`, `already`, or `refused` with the server's sentence. Writes only ids the server does not have |
| Capability `importOldClaims` | Owner only, in `v2/caps.js`. Sheet `oldClaims` declares `{ importOldClaims: { id: 'oc-bring', where: 'sheet:oldClaims' } }`. The way in is `App.swap(h, 'oldClaims'` in `setup.js`. `test_next_caps.js` stays green with nothing added to its allowlist |

---

## 8. Decided here, raised, not known

### 8.1 UX decisions this spec had to make (they belong back in the UX doc)

1. **The repair-cost foot is left off an old claim.** UX 3.4 says the sheet is "as it is for any told claim". But
   `pcRepairSoFar` adds up every job card on that bus since the accident day. For a 2023 accident that is years of
   unrelated work, shown as "Our repair cost so far" next to the claimed amount. That is a wrong money figure in a
   business that runs on cash, so it is not drawn. If the planner disagrees, it is one line to put back.
2. **The hero's date is left off when an old claim's stage is "claim number".** That date would be the import day,
   which reads as the day the insurer gave the number.
3. **The tracker's next-action note names no writer.** It says "From the old tracker, brought in {date}". Otherwise
   it would carry the owner's name, as if he had written it on that day.
4. **Group 4's two sub-lines put the claim number and the last mail date first.** UX 3.3 lists six facts for a row
   that is 316 px wide. Something gets cut, and it should be the insurer's name or the stage, never the number.
5. **The Claims list is capped at 200 drawn rows.** That number comes from the desk budget's row count. Group 4 takes
   what is left, at least 20. Today's numbers are not cut.
6. **The import refuses files over 5 MB or 2,000 records**, and sends in batches of 20. These are guards and a
   starting value, not policy.
7. **Supervisors are told ahead of time how to get Drive access** (`ocLinksFoot`), because the app cannot detect the
   "request access" wall (UX 6).

### 8.2 Raised

- **The owner's open question in UX ("Owner must decide" 1: which claims go in the file)** does not touch this spec.
  The import treats every claim in the file the same, as UX says. It must still be answered before the owner presses
  Bring in.
- **`/v2/` must not break on a claim with no incident** (UX 4). Not in this spec's screens. The builder checks
  `v2/screens/claims.js` and chooses either way UX allows.

### 8.3 Not known

`UNKNOWN: the tracker's file format. JSON is assumed from the field names in UX 3.1. The builder confirms it with the owner's file before building the reader.`
`UNKNOWN: the tracker's exact stage and mode codes (2.4.3).`
`UNKNOWN: how long the Claims list takes to draw with 120 claims and 120 notes on an office PC (Core 2 Duo, Chrome 109). Measure it before release on the fleet fixture with made-up old claims. The budget is the desk's 200-row figure in predeploy-gate.sh (250 ms, still a placeholder). If it is over, lower group 4's share and measure again. Not measured here.`
`UNKNOWN: how many look-again days share one date (UX 3.5). One count from the file before the import answers it. It decides how long that day's Inbox is, not anything drawn here.`
