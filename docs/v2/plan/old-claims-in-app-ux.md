# Old insurance claims in Saathi Next (UX)

Stage 1 of `docs/v2/PIPELINE.md`. Slug `old-claims-in-app`. 2026-12-26.

**Input.** The owner's choice on 26 Dec 2026 (decision card): **"Only the open claims"** go into Garage Saathi. Settled,
closed and repudiated history stays in the tracker (a claude.ai artifact, outside this repo) and the owner's Drive.
Open = tracker stage not in {settled, closed, repudiated}: about 111 of 277 today.

**Not reopened here.** Short names:
- **OA** = `insurance-tracker-owner-answers.md`. It wins over the others.
- **TN** = `insurance-tracker-next-ux.md`: where claims live in Next, and the taps.
- **T-C** = `insurance-tracker-contract.md`: the claim's steps, notes, and the quiet rule.
- **C-UX** = `saathi-next-claims-ux.md`.

These stand as written: one claim record and one claim sheet (`next/sheets/claims.js`, rules in `v2/claimrules.js`).
Claims are seen by the owner and supervisors only, never the office (TN §3.0, §4; C-UX §3). Claims sit under Money
(TN "Decided"). The supervisor may write steps, follow-ups and close. Only the owner marks "not claiming" (OA §6). This
document decides only how a claim that **has no accident in the app** fits into that record, and how ~111 of them
arrive without burying everything else.

---

## 1. The job

Two people, two moments.

**A supervisor following up**, at the desk PC or on his phone in the yard. He has an insurer's office or a surveyor on
the line, or he is standing at the workshop with a list of documents still owed. He wants the claim in front of him:
which bus, which insurer, the claim number, what is still pending and the claim file. Then he writes down what just
happened (surveyed, estimate, approved, paid, or "they want the FIR copy again") or closes it as withdrawn. He wants
the next person to see where it stands without asking the owner.

**The owner, once**, at his own phone or PC, with the claims file the tracker produced. He brings the open claims in
with one press and knows that pressing it twice does no harm.

`UNKNOWN: which supervisor(s) will chase old claims, and whether they will do it from the desk PC or a phone. The tap
counts below give both.`

## 2. What they do today

| Who | Today | Cost |
|---|---|---|
| Supervisor: see an old claim | He can't. The tracker is the owner's claude.ai artifact and the Drive folder is private. The app has 0 claims from before 25 Dec (OA §7, "no open claims" when asked on 15 Dec). He asks the owner. | Not possible in the app. One phone call to the owner each time |
| Supervisor: write down what the insurer said | Nowhere he can reach. It reaches the tracker only if the owner types it in, or if a mail arrives and the tracker is read again. | Not possible |
| Owner: see an old claim | Opens the tracker on claude.ai, finds the claim, opens its Drive link | Outside the app. `UNKNOWN: taps; not counted` |
| Owner or supervisor: an accident since 25 Dec | Crew > person > Log an incident > Prepare the claim > Send or Told another way. Then the steps, from the Inbox or from Money > Insurance claims (TN §3.5 to 3.7) | As TN §3.9 |
| Bringing records in | `POST /admin/import` exists, for restoring a backup only. Needs an owner session, an `IMPORT_TOKEN` header and an empty database. With `force` it upserts with no guards (`inventory/04-server-and-integrations.md` §`/admin/import`; `inventory/02-roles-and-permissions.md` line 591) | Not fit for this. See §5 |

How claims are stored now, read from the code on 2026-12-26:
- A claim's id must be `cl-<incidentId>` (`sync_server._guard_claim`).
- "Told" is either `sentAt`, which only the server writes after a mail, or `toldOtherWayAt` with `toldHow` set to
  phone, portal or agent (`claim_mail.TOLD_HOW`).
- Steps can be written only once the claim is told (`insurance_rules.guard_claim_tracking`).
- A told claim with no incident on the device still opens in Next's claim sheet. Only an untold draft without its
  incident is treated as "gone" (`next/sheets/claims.js` `claimSpec` `load`).
- Drive links already exist for bus papers. The app stores the folder id and builds the link itself
  (`inventory/04-server-and-integrations.md`, "Google Drive document links").

## 3. The flow

### 3.1 How an old claim fits the claim record

Every old claim becomes **one ordinary `claims` record**, already told. It never gets an incident.

| Question | Decision |
|---|---|
| **Id** | `cl-old-<tracker id>`, with `incidentId` = `old-<tracker id>` (e.g. `cl-old-nic-967997`). It names no incident, and an `old-` incident id can never be minted by the app, so it cannot clash with a real one. The same tracker id always gives the same claim id. That is what makes a second run harmless. |
| **No incident** | None is made. A made-up incident would add to a driver's incident count, would need a driver record the tracker does not have, and would enter the "accident, insurer not told" rule. The claim sheet already opens a told claim without its incident. |
| **Told** | Told **before Saathi**, on the tracker's date: `intimatedOn`, else `registeredOn`, else the earliest timeline date. A claim with none of these is left out and named (§3.2). This is a fourth way of being told, next to mail, phone/portal/agent. The claim says "Told the insurer before Saathi, on {date}". It names no person, because the person who imported it did not tell the insurer. A device can never choose this "how" for a new claim. Only the import writes it. |
| **Bus** | If the registration matches a live bus by OA §1's canonical form, the claim carries that `busId`, and the bus's number shows as it does on any claim. Otherwise the bus is empty and the tracker's vehicle text is shown (including "Not stated"). A bus record is never created. |
| **Accident** | `accidentDate` becomes the accident day. It is shown as a day, never a time. `place` carries over. |
| **Claim number** | Written as the claim number, so it is the first step on the sheet, already done, as on any claim. |
| **Steps** | **Survey** is written when the tracker names a surveyor: the name, plus the phone if the tracker's one string ends in one, and no date. **Estimate** is written when `amountClaimed` is present, dated `registeredOn` (else the told date). It then counts in Claims' "Claimed" total, as any estimate does (`ClaimRules.amountsOf`). Nothing else becomes a step. The tracker's "approved" stage has no approved amount, and the contract requires one (T-C §4.3). |
| **What only the tracker knew** | One read-only block on the claim, **"From before Saathi"**, with: insurer and office; policy number; driver (as text); mode (own damage, third party, cashless); workshop; where it stood when brought in (the tracker's stage, in words); documents pending; last mail (a date); the claim file and the claim folder in Drive; brought in by whom and on which day. The import writes it once. No device can change it. |
| **Next action** | When the tracker has a `nextAction`, it becomes one follow-up on the claim, with the grievance (token, filed, reply due) when there is one. `nextDue`, or the grievance's reply due, becomes its "look again on" day. |
| **Drive links** | Stored as Drive ids, not URLs, and turned into links by the app, as `docsFolderId` already is. That way anything that is not a Drive link cannot get in. There are two links, **Claim file** (the printable PDF) and **Claim folder**. They are shown to whoever may open the claim: owner and supervisor. Whether the link opens is decided by Drive's own sharing (see "For the owner"). |
| **Marking progress afterwards** | Exactly as any told claim: press a step, fill it, Save. Add a follow-up. Close it as settled (once paid), rejected or withdrawn, or reopen it (TN §3.6). Nothing new. |

### 3.2 The owner brings them in (once)

1. **Profile > Garage setup > Bring in old claims.** Only the owner sees this row (§4, new capability).
2. **He chooses the file.** The app reads it on the device and writes nothing yet.
3. **He sees what would happen**, as counts, each one able to open its list:
   - **To bring in: {n}.**
   - **Already in the app: {n}.** The same tracker id already exists on the server, in any state, edited or not.
     Nothing about it will change.
   - **Left out: {n}**, each with its reason:
     - not open (settled, closed, repudiated), per the owner's decision of 26 Dec;
     - no date for when the insurer was told;
     - the same claim number is already on a claim in the app, named by its bus and accident day;
     - not a claim record.
   - **Links left off: {n}.** A claim comes in without a link that is not a Google Drive id.

   If the file is not a claims file at all, it says so and the press is off.
4. **He presses "Bring in {n}".** It needs a connection, and says so when there is none. Each claim lands whole or not
   at all. The server decides "already in", not the device's copy.
5. **He sees the result:** brought in {n}; already in {n}; did not go {n}, with "Run it again", which is safe.
6. The **Insurance claims** row under Money now appears (TN §3.0: it is drawn once a claim is told). Supervisors' devices
   get the claims on their next pull.

### 3.3 Claims: where the old ones are found

Money > Insurance claims (TN §3.6.4), in this order:

1. **The totals**, as today, over every open claim, old ones included. One added line: "₹{n} of Claimed is on claims
   from before Saathi." That is the line that changes a decision, because many of those have been quiet for over two
   years.
2. **Open ({n})**, as today: claims made in the app, and old claims once **picked up**, quietest first.
3. **From before Saathi, not picked up ({n})**: each old claim nobody has written anything on since it was brought in.
   Each shows the bus (or the vehicle text), accident day, insurer, the claim number, where it stood, and last mail.
   Order: a "look again" day that has come or is coming, soonest first. Then most recent last mail first, so the ones
   still alive are at the top and the ones silent since 2023 sink.
4. **Closed ({n})**, as today.

**Picked up** means anything written on it in the app after it came in: a step, a follow-up, the claim number changed,
or a close. From then on it is an ordinary open claim in every way, including the 14-day quiet rule. The number in
group 3 going down is the measure of the backlog being worked (§7).

### 3.4 One old claim

The claim sheet as it is for any told claim (TN §3.6), with these differences:

1. **The told line** says "Told the insurer before Saathi, on {date}", not "Told another way by {name}".
2. **"From before Saathi"** sits under the told line. It holds the facts in §3.1, the two Drive links, and the documents
   pending.
3. **Steps, follow-ups, close**: unchanged. The tracker's next action is the first follow-up.
4. **No Send, no "Told another way", no "Not claiming".** It is told already. The server already refuses "not claimed"
   on a told claim (`_close_problem`). Giving up on one is Withdraw, with a reason.

Taps (by design, counted from TN §3.9 and this doc, not measured):

| Job | Owner | Supervisor (phone) | Desk |
|---|---|---|---|
| Find an old claim | 3: Money, Insurance claims, the claim | 4: Fleet, Money, Insurance claims, the claim | 3: Money, Insurance claims, the claim (in the pane) |
| Write a step on it (surveyor just rang) | 5 | 6 | 5 |
| Open its claim file | +1 from the claim | +1 | +1 |
| From an Inbox "look again" row | 1 to the claim, 3 to a saved step | same | same |
| Bring them all in | 5 plus the file picker: Profile, Garage setup, Bring in old claims, choose, Bring in | never | same |

### 3.5 The Inbox: no flood

- **An old claim not yet picked up never raises the 14-day "gone quiet" row.** If it did, every old claim would land
  in the Inbox together, 14 days after the import, about 111 rows with the same age. A list that long is a list nobody
  opens. They are found in Claims' group 3 instead.
- **Its "look again" day does raise the row**, as for any claim, once, on that day. A `nextDue` already past when the
  import runs raises nothing: the follow-up was written after that day began, which is how the shared rule already
  reads it (`ClaimRules.quietItems`).
- **Once picked up**, it follows the ordinary 14-day rule.
- The rule lives in the shared `v2/claimrules.js`, so Next's Inbox and v2's Attention still list the same rows
  (`test_next_owner.js` parity).
- No old claim ever enters the "accident, insurer not told" kind. It has no incident, and it is told.

`UNKNOWN: how many open claims have a nextDue still in the future, and on which days. If dozens share a day, that day's
Inbox will be long. One count from the file before the import answers it.`

## 4. Screens

No new screen. One new sheet. Three existing ones change.

| Name | Job | Role (cap) | Must have | Must not have |
|---|---|---|---|---|
| **Bring in old claims** (new sheet, from Garage setup) | Get the tracker's open claims into the app, once, safely | **Owner only**, a new capability `importOldClaims`. It is declared by the sheet and the Garage setup row. Held by nobody else, so the supervisor never sees the row. | Choose a file; the four counts, each opening its list with reasons; "Bring in {n}" (off when offline or {n} is 0); the result with "Run it again" | Any edit of a claim; any change to a claim already in; a choice of which fields to bring; claims that are not open; the office or supervisor |
| **Insurance claims** (changed) | How much is the insurer holding, and which claim is next? | Owner, supervisor (`logIncident`), as TN | The "of Claimed, before Saathi" line; group "From before Saathi, not picked up" in the §3.3 order | Old claims mixed into Open before they are picked up; the tracker's settled history |
| **The claim** (changed) | Where does this claim stand, and write what just happened | `logIncident`, as TN | For an old claim: the told-before-Saathi line; "From before Saathi" with the two Drive links and the documents pending; the steps, follow-ups and close as for any told claim | Send, Told another way, Not claiming on an old claim; the tracker's timeline, Gmail threads, risks and notes; any way to edit "From before Saathi" |
| **Inbox** (changed rule, no new kind) | What needs me? | `viewAttention`, as today | A look-again row for an old claim on its day | A quiet row for an old claim not yet picked up; any row for the office |
| **Garage setup** (changed) | Owner's setup | `garageSetup`; the new row needs `importOldClaims` | The "Bring in old claims" row, for the owner | That row for the supervisor |

**Every capability has a control.** `importOldClaims` (owner) is the "Bring in {n}" press. `test_next_caps.js` must
stay green with nothing added to its allowlist.

**/v2/ (the old app, still live)** reads the same claims store. It must not break on a claim with no incident. It may
show old claims as it shows any told claim, or leave them out. It needs no new screen.
`UNKNOWN: does v2's Claims screen open a told claim with no incident? Not checked; the builder checks it.`

## 5. Dropped

- **Settled, closed and repudiated claims (about 166).** The owner's decision of 26 Dec: they stay in the tracker and
  Drive. The import leaves them out even if they are in the file, so a full export is safe to give it.
- **An incident made up for each old claim.** It would add to drivers' incident counts, needs driver records the tracker
  does not have, and would put old claims in the "insurer not told" rule.
- **A second claim system, or an "old claims" screen of its own.** One record, one sheet, one list (the request, and TN).
- **The tracker's timeline, Gmail thread links, risks and free notes.** The claim file in Drive carries them. Gmail links
  open only for the owner's own accounts and would show supervisors a sign-in wall. Copying history into the app makes a
  second copy to keep in step.
- **The tracker's stage written as steps.** "Approved" without an amount, or "docs" (which is not a step), cannot be
  written truthfully. It is shown as "where it stood when brought in". The supervisor writes the real steps as they happen.
- **Linking each old claim's insurer to the app's Insurers list, and making policy records.** Insurers decide where a
  claim mail goes, and an old claim is never mailed. A policy record for a lapsed term would put buses into the insurance
  register's counts (TN §3.1). The insurer and policy number are shown as text.
- **Matching the tracker's driver names to people in the app.** The names are free text. A wrong match would put an
  accident on the wrong man's record.
- **Editing "From before Saathi" in the app.** It is what the tracker said on the day. A correction is written as a
  follow-up, which keeps who said what.
- **Re-importing to update.** The import only creates. Once a claim is in, the app is where it moves, and the tracker is
  history for it. Updating would mean deciding whose edit wins against a supervisor's step. That is the exact overwrite
  the request forbids.
- **`/admin/import`.** It upserts with no guards, needs a token set in the server's environment, and refuses a non-empty
  database unless forced. Forced, it would overwrite a supervisor's edits.
- **A script that prints SQL for the owner to run.** It would need a production database connection on his machine and
  SQL he must trust blind. It would also skip the server's claim rules. One owner-only press through the server is
  lighter for him and is checked by the same rules as every other claim write.
- **The 14-day quiet row for old claims not picked up.** That would be about 111 Inbox rows on one day (§3.5).
- **Send, Told another way and Not claiming on old claims.** They are told already. Withdraw covers giving up.
- **Old claims for the office, store, mechanic, crew manager, driver and conductor.** As every claim (TN §3.0).

## 6. Edge cases that matter here

- **Run twice, or on two devices at once.** The same tracker id gives the same claim id. The server writes only claims it
  does not have. The second run reports them as already in and changes nothing.
- **A claim edited in the app since it came in.** It is already in, so it is never touched. That holds for a step, a
  follow-up, a close, even a reopen.
- **The connection drops halfway.** Each claim lands whole or not at all. What landed stays. Running again brings the
  rest. The import is never queued for later: it needs a connection, and says so.
- **A claim already started in the app for the same accident** (logged since 25 Dec): caught by the same claim number
  and left out, naming the claim it matches. If that claim has no number yet, it is not caught.
  `UNKNOWN: has any accident in the tracker's open list also been logged in the app since 25 Dec?`
- **A file that is not the tracker's, or is broken.** Nothing is written. The sheet says what it could not read.
- **A link that is not a Drive id**, for example a Gmail link in the wrong field. The claim still comes in without that
  link, and the preview counts it.
- **A role that must not see it.** The office and the four floor roles: the server sends no claim, so there is no row,
  no sheet, no link. The supervisor gets no import row. A sheet opened by name without its capability says it cannot
  open, as every Next sheet does.
- **A Drive link the viewer cannot open.** Drive shows "request access". The app cannot detect this (inventory 04, Drive
  links) and does not try.
- **Offline, afterwards.** An old claim is followed offline like any claim: steps and follow-ups save and sync later.
  Only the import needs a connection.
- **The slowest machine.** About 111 claims and about 111 follow-ups land on each owner and supervisor device on the
  next pull. The Claims list then draws about 115 rows on a Core 2 Duo at the desk.
  `UNKNOWN: how long that draw takes. Measure it on the fleet fixture with 120 claims before release, not after.`
- **Hindi.** The new words go through `W.register`, as the claim sheet's do. The Hindi is draft until checked, as
  C-UX §7 says of the rest.
- **The repo is public.** No claim, Drive id, phone number, name or registration from the real file goes into the repo,
  a test, a log or a commit. Test fixtures use made-up ids, names and Drive ids. The real file stays with the owner.

## 7. How we will know it worked

| Number | How it is read | Target |
|---|---|---|
| Old claims in the app | Claims, open + "not picked up" + closed, after the import | Equal to the preview's "to bring in" (about 111, less any the owner's answer below leaves out) |
| A second run | The result line | 0 brought in, 0 changed |
| Inbox rows from old claims on import day, and 14 days later | The owner's Inbox | 0 on import day. 14 days later: only look-again days come due. Not ~111 |
| Old claims picked up | Group 3's count, read weekly | Falling every week. `UNKNOWN: the owner's target, e.g. all 111 touched or closed within 60 days` |
| Old claims closed (withdrawn, rejected or settled) in 60 days | Closed group, old ids | Read and reported. No target is set; it is the owner's money |
| Times the owner is asked "where is that claim?" | Not measurable in the app | Reported by the owner, if he wishes |
| Taps to write a step on an old claim | Counted in a browser after build | 6 or fewer for a supervisor on a phone, 5 at the desk |

## Owner must decide

1. **Claims from your personal Gmail, or on a vehicle that is not one of the buses.** Once in the app, every supervisor
   sees them, with the driver, amounts and the Drive file link. Should they come in?
   - (a) All open claims, whatever the source.
   - (b) Only claims on a registration that is one of our buses; the rest stay in the tracker.
   - (c) None from the personal Gmail.

   The import applies whichever you choose. This decides what the file holds and what the import filters, not the
   screens, but it must be answered before the import runs.

   **Answered (owner, 2026-12-26, card): (b), only claims on our buses.** 99 of the 104 open claims; the 5 car claims stay in the tracker and Drive. It changes only which claims are put in the
   import file, which is made outside this repo, so the UI and the build go ahead without it. The import itself treats
   every claim in the file the same; no source or vehicle filter is built into the app.

## For the owner (no answer needed to build)

- **The Drive files open only for people you share them with.** A supervisor pressing "Claim file" without access sees
  Drive's "request access". If supervisors are to use them, share the claims folder with their Google accounts. Keep it
  "Restricted", not "Anyone with the link": the links reach the supervisors' phones, and anyone they forward a link to
  could then open it.
- **A supervisor can withdraw an old claim himself**, with a reason, as he can any claim today (TN §3.6). If writing off
  an old claim should be yours alone, say so. That would be a change to the existing rule, made deliberately.
- **Pressing "Bring in" is the production write.** Nobody else runs it for you.
