# Old claims in the app: review, the flow

# FIX FIRST. Do not let the owner press "Bring in" on production until the tracker file's field names are checked against the reader.

**Stage 5 of `docs/v2/PIPELINE.md`. Slug: `old-claims-in-app`. One lens: the flow.**
Reviewed 2026-12-26 (India date 27 Dec) at `650fce9` on branch `old-claims-in-app`. Read-only on source: nothing in the tree was
changed, nothing was committed or pushed, and nothing touched production.

Every tap count stage 1 promised holds when you press through it in a browser, and none of the flows got longer. Nearly every
state the UI spec listed is built and behaves as written. One thing has to happen before the single production press. The press
cannot be undone (contract 9c), and **the preview reports "all clear" when a field in the real file has a different name from
the one the reader assumes**. Claims then land permanently without their Drive links, accident day or look-again day, and
nothing on screen says so (finding 1). That is not a code defect today. It becomes one on the day of the press if the owner's
file differs, and the flow gives him no way to notice. The other four findings are small.

---

## How this was walked

Real Chrome (headless, over `next_cdp.js`) against the real `sync_server.py` on a throwaway SQLite database, started through
`next_seam_kit.js`'s `Server`. Nothing was stubbed except where a finding says so: a hold on one `Sync.importOldClaims` call,
used to stop the import part-way and to drop the network between two batches. Browser timezone `Asia/Kolkata` (the fleet's),
except walk 1, which ran in UTC (finding 5). Two made-up buses `ZZ01AB0123` and `ZZ02CD0456`. Every tracker record was made up
in the tracker's own key names, as `ClaimRules.oldIn` reads them. Signed in as the **owner** (phone 360 px and desk 1366 px),
the **supervisor** (phone and desk) and an **office** login made for the run. A tap is a press on a control. Typing is not a
tap, and the file picker is counted as the press that opens it, which is the UX doc's own basis.

The scripts are in `/tmp/claude-0/-home-user/361374ec-96cb-5a4a-899f-89a39d9d81fd/scratchpad/walk/`. `common.js` is the
driver. `w1.js` to `w10.js` are the walks, and `silent.js` is finding 1, run in node. They are kept outside the repo, so
nothing on the branch will run them again.

---

## Findings, most costly first

### 1. A tracker field under a different name is dropped without a word, and the drop can never be repaired

**`v2/claimrules.js:430-435`** (the `TRACKER` name table, links assumed to be `fileLink` / `folderLink`) and **`:486-488`**
(`link()`: a field that is absent returns `null` and is **not** added to `linksOff`). The same holds for every other key in the
table: `oldIn` reads `r[name]`, and an absent key is the same as an empty one.

**The concrete case** (`silent.js`, run on `ClaimRules.oldPlan`, the function the preview draws). One open claim, every field
good, three versions of the file:

| The file names the fields | To bring in | Coming in without a link | Left out | What lands |
|---|---|---|---|---|
| `fileLink`, `folderLink` (what the reader assumes) | 1 | 0 | 0 | both Drive ids, accident day, look-again day |
| `claimFile`, `claimFolder` | 1 | **0** | **0** | `fileId: null`, `folderId: null` |
| `accident_date`, `next_due` as well | 1 | **0** | **0** | no links, `accidentDay: null`, no look-again day |

The owner sees "Coming in without a link: 0" and a green count, presses Bring in, and every claim's sheet says "No link was
brought in". The claims sort to the bottom of group 3 with "accident day not known", and none of them ever raises an Inbox row.

**Why it cannot be repaired afterwards (walked).** The import only creates (contract 0.5). I wrote an estimate on
`cl-old-RE-1` as the supervisor, then sent the same tracker id again from the owner's device through the real route with a
different amount and insurer. The answer was `already`, and the stored record was byte for byte the same (`w7.js`). `before`
is server-only (contract 6.1.1), so no device can add the link later. The only thing left is a supervisor pasting a URL into a
follow-up note.

**What it costs.** The claim file in Drive is the one thing UX §1 says the supervisor wants in front of him. "The claim file in
Drive carries" the timeline, threads and notes the import drops on purpose (UX §5). Losing it on ~99 claims, permanently,
defeats the reason for the feature. It is a single press, and the preview is the owner's only look before it (UI 2.1).

**What would settle it.** Either the owner sends the real field names (no values) and someone checks `TRACKER` against them
before the press, which is assembly §7's request and still open. Or the preview warns when a field the reader knows is absent
from every record in the file, so a wrong name shows up as a count instead of nothing. The first is the owner's answer. The
second is a UI-spec line, then FE-OC4 and BE-OC3.

### 2. A real open claim with one wrongly-formatted field is left out as "Not a claim record."

**`next/sheets/oldclaims.js:142`.** This is assembly §6 item 1, **reproduced in the browser through the sheet** (`w1.js`):

- amount written as the string `"125000"`: title "ZZ01AB0123 · accident 20 Feb 2026", reason **"Not a claim record."**
- accident date written `28-02-2025`: title "ZZ01AB0123 · accident day not known", reason **"Not a claim record."**

Nothing wrong is written, and the claim is visibly left out, which makes this less costly than finding 1. But the sentence
tells the owner the record is not a claim, when it is an open claim with one field he could fix in the file. It belongs with
finding 1: both are decided by the real file's names and formats, which nobody has seen.

### 3. Every old claim's Inbox look-again row says the owner last wrote on it, on the import day

**`v2/claimrules.js:726`** (`lastBy` from `lastWritten`, which for an untouched old claim is the import's own stamp) and
**`next/screens/inbox.js:656`** (`attClaimQuietWhy`). The same words and code are in `v2/screens/attention.js:1141-1142`.
v2's Attention was read in code only, not walked.

**The concrete case** (`w9.js`, a real import through `POST /claim/import-old`). The owner brings in `IB-1` with a next action
due in 5 days. On the supervisor's device, `ClaimRules.quietItems` on that day answers
`{look: true, lastBy: "Bhuwan (Owner)", lastAt: <the import time>}`, and the Inbox draws it, as seen in a real Inbox in
`w3.js`:

> **Claim TCN/IB-1, ZZ01AB0123: look again today**
> Estimate sent. Last written 27 December by Bhuwan (Owner). Note: Test ask the surveyor for the report

The owner wrote nothing on that claim. He pressed an import. UI 8.1.3 took the owner's name off this same note in the claim
sheet for exactly this reason ("as if he had written it on that day"), and UX 3.1 says the told line names nobody. The Inbox
row was not in scope for either (UI 2.5: "Nothing in `next/screens/inbox.js` changes"), so this is a gap in the spec, not a
build error.

**What it costs.** The look-again row is the old-claim backlog's only way into the supervisor's day (UX 3.5). The row he sees
tells him the owner has been at this claim lately, which is the opposite of the truth and gives him a reason to leave it or ring
the owner. It is not a leak or a lost write. **To change:** UI 2.5, then `quietItems` (blank `lastBy` for a write that is the
import's own) or the Inbox row.

### 4. The "Run it again" button relabels itself "Bring in {n} claims" half a second after a fast failure

**`next/sheets/oldclaims.js:446-460`.** On `pointerdown` the sheet saves the button's label ("Bring in 5 claims") and shows
"Bringing in". On `pointerup` it sets a 500 ms timer that writes the saved label back onto whatever `[data-act="ocBring"]`
button is there **if the state is `found` or `done`**. When the whole import ends inside those 500 ms with something that did
not go, the Done footer's "Run it again" (also `act: 'ocBring'`) gets the old label.

**The concrete case** (`w5.js` A). 5-claim file. The server answers the one call 503 (the kit's rule, as a session that has
run out or a refused database transaction would answer, instantly). Done: "Brought in 0, Did not go 5", footer
**"Run it again" | "Done"**. One second later the footer reads **"Bring in 5 claims" | "Done"**. In `w4.js` the same thing,
with the network dropped between batches of a 60-claim file: "Did not go 40", button **"Bring in 60 claims"**. It re-sends
40, not 60.

Pressing it does the right thing (only the claims that did not go, and the totals add up: 20 + 40 = 60 brought in, server
holds 60). The label is false, and when part of the import went through, the number on it is false too. It costs little,
because the press is safe, but it is the one press in this feature the owner is told to be careful with. **To change:** FE-OC4
(clear the saved label when the press starts work, or restore it only in `found`).

### 5. Small, already in the assembly doc, confirmed

- **A group-3 row with a look-again badge is 93 px at 360 px; the others are 75 to 76 px. This is in English, not only in
  Hindi** (`w1.js`, `w10.js` at device scale 1: `old-E-1` 93 / title 34 px with "Look again 1 Jan 2027"; `old-E-2` 76;
  `old-E-3` 75). The cause is the kit's two-line title (`next/kit.css:72`, `-webkit-line-clamp: 2`) next to the badge
  (`next/sheets/claims.js:616`). UI 2.3 promised one fixed height. The rows that need him today are the tall ones. This is
  assembly item 4. Nothing in the gate asserts it.
- **The told day and accident day are one day early on a device not set to India time.** In UTC (`w1.js`) the preview said
  "accident 20 Feb 2026", while the list and the sheet said "accident 19 Feb 2026" and "Told ... on 1 Mar 2026" for a told day
  of 2 Mar. With `Asia/Kolkata` (`w2.js` onward) all three agree. This is assembly item 6. It is harmless if every office PC and
  phone is on IST, and I did not check that.

---

## What I checked and found correct. Do not redo this.

### The tap counts, pressed in the browser

| UX §3.4 / §7 promise | Measured | |
|---|---|---|
| Bring them all in: **5 plus the file picker** (owner) | **5**: Profile > Garage setup > Bring in old claims > Choose the claims file (picker) > Bring in 3 claims | exactly |
| Find an old claim, owner phone: **3** | **3**: Money > Insurance claims > the claim | exactly |
| Find an old claim, supervisor phone: **4** | **4**: Fleet > Money (segment) > Insurance claims > the claim | exactly |
| Find an old claim, desk: **3** | **3** for both supervisor (rail "Money") and owner: the claim opens in the detail pane at x = 620 | exactly |
| Write a step, supervisor phone: **6** | **6**: ... > the claim > Surveyor > Save (the survey date is the one field to fill: an existing surveyor with no date opens with name and phone filled, as on any claim) | exactly |
| Write a step, desk: **5** | **5** for supervisor and owner: ... > Estimate > Save. The amount field has the focus on open, and the date defaults to today | exactly |
| From an Inbox look-again row: **1 to the claim** | **1**: the row opened "ZZ99 OD 0001 · accident ..." with its From-before-Saathi body | exactly |
| A follow-up offline | **2** from the open claim (Add > Add follow-up), toast "Saved on this phone. It will send when there is a signal." | |
| Open its claim file: **+1** | The two Drive rows are `<a>` links built from the ids; not followed to Drive | as built |

Owner, write a step on his phone: not walked end to end. It is the measured 3 to find plus the measured 2 (step, Save).

### The states the UI spec listed

- **Empty.** Money draws no Insurance claims row before any claim is told, and draws it after the import (`w10.js`). A file
  whose every claim is already in shows To bring in 0 / Already in Saathi 3, the button disabled with "Nothing to bring in.
  Every claim in this file is already in Saathi or left out."
- **One.** A 1-claim file shows "Bring in 1 claim", Done "Brought in 1", Claims "1 open claim" and "From before Saathi, not
  picked up (1)", and Garage setup's row sub reads "N brought in" (`w6.js`; "120 brought in" in `w4.js`).
- **Far too many.** 250 old, 60 open and 30 closed: the list drew exactly **200 rows**, "Show 130 more" in group 3, and
  "Show 10 more" in Closed. Pressing it drew 330, with focus on `old-M121`, the first new row. Group 3's order was the past
  look-again day, then today's, then newest last mail (`w3.js`). A 300-record file: the To bring in list built on open,
  **200 rows**, then "100 more not shown." A 2,001-record file was refused ("This file has 2,001 claims. The most at once is
  2,000."), and so was a 5 MB + 10 byte file ("The most is 5 MB."). So were `[]`, `{"hello":1}` and broken JSON, each with its
  own sentence, and each time the picker was back for another try.
- **Offline.** At Found: the button is disabled with "No connection. Bringing claims in needs a connection.", the opened list
  stays open, a press does nothing, and back online the button comes back. Dropped between batches: Done drew "Brought in 20,
  Did not go 40", each with "The connection dropped. Run it again." Run it again was disabled offline and enabled online. After
  it, "Brought in 60", and the server held 60. Afterwards, offline on an old claim: the Drive rows stay links, a follow-up
  saves on the device, the claim moves out of group 3 into Open **at once on that device**, and it syncs on reconnect with
  `by: u-sup` and no `from` (`w8.js`).
- **Half-finished.** Escape while bringing in asks "Stop bringing them in? 0 are in. ..." and nothing stops until it is
  answered. Stop finished the batch in flight, sent no other batch (1 call), closed, and toasted "Stopped. 20 of 60 brought
  in." The server held 20. Closing with a file read asks "Close without bringing them in? The file is read. Nothing is brought
  in yet." (`w5.js` B, `w10.js`).
- **Two devices at once.** Two owner pages pressed Bring in on the same 45-claim file together. One drew "Brought in 45,
  Already 0", the other "Brought in 0, Already in Saathi 45", and the server held 45 (`w5.js` C). An old claim edited by the
  supervisor and then sent again by the owner: `already`, record unchanged (`w7.js`).
- **No permission.** Supervisor: Garage setup lists only "Location, Insurers", and `oldClaims` opened by name draws "You cannot
  open this / Ask the owner if you need it." with no file button. His direct `Sync.importOldClaims` got `403 no_permission`,
  with nothing written. Office: 0 claims and 0 claim notes on the device, and `claims`, `claim` (by an `old-` id) and
  `oldClaims` opened by name each draw the lock (`w5.js` D).

### The flow's own correctness

- The preview and the server agree item by item, and Done's counts are the server's. A whole-call refusal puts every claim of
  the batch under "Did not go" with the server's sentence.
- **Picked up** works through the real path. A survey step saved by the supervisor (with a server-stamped `at` after
  `before.at`) moved T-A from group 3 to Open ("Open (1)", "0 days"). An estimate on T-G and a follow-up on OF-1 did the same.
  `toldHow` stayed `before` and `before` was kept.
- The old claim's sheet draws "Told before Saathi", "Told the insurer before Saathi, on {day}.", the From-before-Saathi card,
  "Documents still owed (2)", two Drive links, the tracker's note as "From the old tracker, brought in {day}" with no name, and
  Settled / Rejected / Withdrawn. It draws **no** Send, no Told another way and no Not claiming. A Gmail URL in the file field
  was counted under "Coming in without a link" and the claim came in with the folder only.
- Inbox: an old claim not picked up raises no 14-day row. A `nextDue` already past at import raises nothing. A look-again day
  set before today on a note written before it raises the row.
- Zero script errors on every page of every walk.

---

## What I could not check, and why

- **The real tracker file.** It is the owner's and is not in the repo. Findings 1 and 2 hinge on it.
- **Windows 7 / Chrome 109 / a Core 2 Duo.** This was headless Chrome on a Linux VM. I timed nothing; the draw budget is
  another lens's. The 93 px rows are layout, not time, and are the same on any machine at 360 px.
- **What Drive shows a supervisor without access.** No Drive link was followed. The app cannot detect it (UX 6), and
  `ocLinksFoot` says what to do.
- **`/v2/` as a supervisor** (assembly item 3: "Told another way", the owner named on the claim number and note, the
  repair-cost foot). It is not walked here, and v2's Attention is read in code only (finding 3).
- **Hindi.** Not walked in Hindi; the assembly's FE-OC7 test covers it. The Hindi is draft until checked (UX 6).
- **`predeploy-gate.sh`'s browser checks.** Assembly item 2 says they did not run on this branch. That belongs to the gate
  lens, and it still has to happen before the merge.
- **Breaking the feature's checks to see them go red.** Not in this lens. No check asserts the row height (finding 5) or
  the Run it again label (finding 4), and none asserts that an absent field shows up in the preview (finding 1).
