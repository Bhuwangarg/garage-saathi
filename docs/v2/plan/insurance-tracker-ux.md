# Insurance tracker — every bus insured, every claim carried to its money

> **Amended 2026-12-15 by the owner's answers:** see `insurance-tracker-owner-answers.md`. Where they disagree, that
> file wins. It also corrects the live-data counts below: 105 live bus records (not 273, which counted deleted ones),
> 77 buses in service, 30 Insurance papers, all expired.

**Stage 1 (UX) of `docs/v2/PIPELINE.md`. Slug: `insurance-tracker`.**
Written 2026-12-14. Input: the owner asked "what's the update on the insurance tracker" right after the claim mail
shipped (PRs #5, #11). His standing answer to design questions is "just dive in", so every default below is picked on
his behalf and says so; only questions the business must answer are under "Owner must decide". The defaults given with
the request were: (1) a policy register, (2) a claim tracker past "sent", (3) both in v2, reusing the Insurance paper,
the `claims` store and the garage insurers list. All three are kept. Where this doc changes a detail, it says why.

**What the live data says (live data, 2026-12-14, read as the owner, read-only):**
- 273 bus records. 30 have an Insurance paper; **243 have none**.
- All 30 Insurance papers are **already expired** (expiries in 2026-05, 2026-07, 2026-09 and so on). None has a policy
  number or a photo. The other paper types are just as sparse: no numbers and no photos anywhere.
- Garage settings have **no insurers**. The `claims` store has **0 records**, and no incidents came back to the
  owner's pull.

That changes the job. The claim mail was built for an accident. The real gap today is simpler and bigger: **the app
does not know if a single bus is insured.** The first thing this feature must do is get policies in for the fleet,
quickly, and then keep them current. The claim tracker is the second thing. It is small today (0 claims) and grows
with the first real accident.

---

## 0. Scope decided here, before anything else

**(a) v2 (`/v2`), not v1.** The reasons are the same as `insurance-claim-mail-ux.md` §0(a). v1 "keeps serving the office,
untouched". Both apps read the same `buses` store, so a policy entered in v2 shows up in v1 as an Insurance paper
with its date (see (c)). v1's own warnings stay at 15 days (`USECASE_REVIEW.md` line 138; `app.js` `docStatus`), and
this feature does not touch them.

**(b) What exists, checked against the code.**

| Thing | Where | What it means here |
|---|---|---|
| The Insurance paper | `buses.docs[]`, `{type, number, expiry, photo?}` plus round 9's `ver`/`removedAt`/`removedBy` (inventory `03 §3.2`; `round9-change-and-refuse-ux.md` §1) | This is what v1, Buses, Attention, the claim sheet and the agent's `/agent/bus-papers` all read. It stays the one place that says "insured until". |
| The paper in force | `v2/screens/buses.js` `paperInForce`: for each type, the paper that runs out last, skipping removed papers | A renewal under a new number adds a paper; the old one stays as history. Nothing new is needed here. |
| Paper add/change in v2 | Buses -> bus -> Papers -> Insurance row -> sheet: number, expiry, one photo (`buses.js` `paperSheet`, `savePaper`), gated on `addBus` (owner, supervisor) | This is the slow path that `USECASE_REVIEW.md` line 162 says people skip. The renewal (§3 C) replaces it for insurance. |
| "Expiring" window | v1: 15 days. v2 Buses: `PAPER_SOON_DAYS = 30` (`buses.js` 69). v2 Attention: `EXPIRY_DAYS = 30` (`attention.js` 98). Agent: 15 (inventory `04`, `/agent/bus-papers`) | v2 already warns earlier than v1. For insurance this doc moves it to 45 days (§3 D). |
| Attention for papers | `busPaperRows`: one row per paper **with a recorded expiry** within 30 days or past it, band 4 "Papers" (`attention.js` 342-346, 765-781) | A bus with **no** paper is never a row. So the 243 buses with no insurance are invisible on Attention today, and the 30 expired ones sit in band 4 for ever. |
| Upload | `/upload` takes JPEG, PNG **or PDF** (`sync_server.py` 5990-5996), up to 4 MiB on Vercel, and returns a public URL (inventory `04` row 29, LIVE-ISSUES 7) | A policy PDF from the insurer's mail can be attached as it is. Nobody has to print and photograph it. |
| Drive folders | `buses.docsFolderId`, a link to a Drive folder of RC/permit/fitness/insurance scans per bus (inventory `03 §3.2`, `04` "Google Drive document links"; `05 §5` "Bus papers... Google Drive folders, then expiry dates extracted by hand") | This is where the policies probably are today. The bulk entry (§3 B) puts the folder link beside each bus. |
| Insurers | `meta/garage.insurers` and `policyInsurer` (policy key -> insurer id), from the claim mail (`insurance-claim-mail-contract.md` §4.3) | Reused as they are. Choosing an insurer for a policy here writes the same `policyInsurer` link the claim sheet reads, so there is one link and not two. |
| Claims | `claims` store, `cl-<incidentId>`, owner + supervisor only, v1 does not know it (contract §0.2, §4.1) | The tracker's fields go on the claim record. v1 discards the store, so new fields cannot be lost to a v1 save. |
| Which buses are in service | **Nothing.** `buses.hidden`/`disabled` are "assigned in app.js but meaning not traced" (inventory `03 §3.2`, `§10`); `source: drive-doc` records were "soft-deleted by cleanup"; inventory `05 §1` puts the fleet at "about 100 buses (89 early, 92-103 later)" | 273 records against about 100 buses means many records are duplicates, retired buses or imports. This feature must not tell the owner that 243 buses are uninsured when most of them may not exist. See (e). |

**(c) The extra policy details do NOT go on the paper.** Insurer, start date, premium, IDV and cover type would be
lost: v1 writes a changed paper as a new object without fields it does not know, and the incoming copy wins
(`insurance-claim-mail-ux.md` §0(c); `round9-change-and-refuse-ux.md` §1). They also cannot go on the garage settings
row. That row reaches every role (contract §3), and a premium is company money. So:

- **The paper keeps what it has always kept**: type Insurance, number, expiry, the document. Both apps, Attention and
  the claim mail go on reading it.
- **A new policy record** holds the rest. There is one per policy, it names its bus and its policy number, and only
  the owner and supervisor receive it, as with `claims`. v1 does not know the store and drops it on pull, as it does
  `claims`. The policy record and the paper are written together in one save.
- **When the two disagree, the paper wins on number and dates**, because the paper is what v1 can change. The policy
  record then shows "Dates changed in the old app: check." This happens when somebody renews in v1 by typing a new
  date on the paper. That is still allowed and is never undone.
- **The insurer link is the garage's `policyInsurer`**, as the claim sheet already reads it. The policy record does
  not store a second copy.

**(d) Tracker fields go on the claim, not on the incident.** This follows `insurance-claim-mail-ux.md` §0(d). The
claim record already exists for every accident that was prepared, and v1 never sees it.

**(e) "Not on the road" is part of this feature, scoped to insurance.** The owner's question is "is every bus insured?",
and it cannot reach a true "yes" while the register counts buses the company does not run. There is no retired flag on
a bus, and adding one to the bus record is a fleet-wide change that both apps would have to learn. So this feature
lets the owner or supervisor mark a bus **"Not on the road: no policy needed"**, with a reason (sold, scrapped,
duplicate record, not ours). The mark lives with the policy records and not on the bus, and it can be undone. The
register and Attention leave a marked bus out. The bus stays everywhere else exactly as it is. Whether the 273
records should be cleaned up is a separate job for the owner, and the first question below.

**Not in scope:** Fitness, PUC, Permit and Road tax. They are just as stale, but they were not asked for, and the bulk
entry is built so another paper type could reuse it later. Also out of scope: third-party claims against us (as in the
claim mail), reading the insurer's mails, paying premiums, and v1.

---

## 1. The job

There are two people and two moments.

**Keeping the fleet insured.** A supervisor (Vajid or Latif, inventory `02 §1`) or the owner is at the office desk
PC, or on a phone, with the insurer's or agent's renewal mail and the Drive folder of scans. He needs to know which
buses run out in the next few weeks so he can ask the agent for quotes in time. Renewal in Jaipur means an agent, and
sometimes an inspection, and takes days (`USECASE_REVIEW.md` line 137). Once the new policy comes back he wants to
record it in under a minute so the bus stops showing red. **The first time, the job is bigger:** sit at the desk for an
afternoon and get every running bus's current policy in, bus after bus, from the Drive folders or the agent's list.

**Carrying a claim to its money.** Days or weeks after an accident was reported to the insurer, the same supervisor
takes a call from the surveyor, or the agent, or the insurer's mail with an approval. He wants to write down what just
happened in a few seconds: the claim number, the survey, the estimate, the approved amount, the money arriving. Then he
wants to forget about it until it needs him again. The owner wants one answer: **how much is the insurer holding of
ours, and which claim has gone quiet?** He reads that on Attention and on one list.

## 2. What they do today

- **Seeing which buses are insured:** there is no answer in the app. v2 Buses shows one bus at a time (five paper rows
  per bus, `screens-assets.md` §1.4 card 3). The register shows "the one most urgent thing" per bus and has **no filter
  by design** (§1.4: "Every candidate is another screen's question"). Attention lists expired and expiring papers in
  band 4, but only for papers that have an expiry recorded, so a bus with no policy is silent.
- **Entering or renewing a policy, v2:** Buses (1) -> find the bus (search, typing) -> the bus (1) -> the Insurance row
  (1) -> sheet: number, expiry (date picker, about 3), photo (2) -> Save (1). That is **about 9 taps plus typing over 2
  screens and a sheet, for each bus.** For 273 buses it means going back to the register 273 times. From an Attention
  paper row it is about 7 taps (it opens the bus on its papers). The insurer, premium, start date and IDV cannot be
  recorded anywhere.
- **v1:** Fleet -> bus -> the paper -> change the date -> save. That is "four steps per document on a small phone, so
  people skip it and the alert stays red" (`USECASE_REVIEW.md` line 162). The live data agrees: every Insurance paper
  recorded is expired.
- **Claims after "sent":** only the insurer's claim number can be recorded (claim mail UI §3.2). The survey, estimate,
  approval, money and rejection all live outside the app. `UNKNOWN: who follows up claims today (supervisor, agent,
  owner), and where is it written down: a register, WhatsApp, nowhere?`

## 3. The flow

### A. The policy register: "Is every bus insured right now?"

1. **He opens Policies** (owner or supervisor). First he sees the answer as counts: **insured**, **renew soon** (within
   45 days), **expired**, **no policy recorded**, and separately **not on the road**. On 2026-12-14 those would read
   0 insured, 0 soon, 30 expired, 243 no policy (live data).
2. Below the counts is **one list of buses, in the order they need him**: expired first (longest expired first), then
   no policy recorded, then renew soon (nearest expiry first), then insured (nearest expiry first). Each bus shows its
   registration, its insurer, when its policy runs out (or "No policy recorded"), and its renewal state ("In hand:
   Vajid, 3 days"). A policy entered with no document says so.
3. **Search by registration** narrows the list. There are no tabs. The order of the list is the filter. Buses marked
   not on the road are listed last, under their own heading.
4. **When there are buses with no current policy, the screen offers "Fill in policies"** (B), with the count.
5. **Pressing a bus opens that bus's policy** (C): the policy in force, its details and its document, the earlier
   policies on that bus, and the actions Renew, Mark "in hand" and Not on the road.
6. Nothing is written by looking.

### B. Fill in policies: the bulk path, one bus after another

This is the first-week job. It is also how the 30 expired papers get resolved, because most of those buses are almost
certainly insured and their renewals were simply never typed in (**inferred**: the buses are running).

1. **He presses "Fill in policies".** The app takes the buses with no current policy (expired, or none recorded) and
   leaves out the ones not on the road. It starts with expired, then works through registration order. He sees "Bus 1
   of 273" (or however many there are) and can stop at any time. Next time he presses it, the walk picks up at the
   first bus still without a policy.
2. **For each bus he sees:** its registration, make/model if known, who is seated on it (so he can recognise a bus that
   is really running), its last recorded policy if there is one, and **the bus's Drive folder** if it has one (opens in
   a new tab).
3. **He fills in the policy:** insurer (picked from the garage's list, or typed as a new insurer by name only; the claim
   address can come later, as UI 11.7 already allows), policy number, start date, expiry, premium, IDV, cover type
   (comprehensive / third party only / not known), and the document (a photo or the PDF). **Only the number and the
   expiry are required**, the same as the paper today. Everything else may be left empty and filled in later.
4. **The previous bus's insurer, cover type, start date and expiry are offered again** on the next bus. A fleet often
   renews together with one insurer, and retyping the same dates 100 times is how the walk gets abandoned. They are
   pre-filled, visibly, and can be changed. The number, premium, IDV and document are never carried over.
5. **He presses Save and next.** The system writes the policy record and the bus's Insurance paper (number, expiry,
   document) together. It links the policy number to the insurer in `policyInsurer`, and records who entered it and
   when. Then the next bus comes up.
6. **Or he presses Skip** (the next bus comes up and this one stays in the list), or **Not on the road** with a reason
   (sold / scrapped / duplicate record / not ours / other). That writes the mark from 0(e) and moves on.
7. **Desk first.** This job is done at the office PC with the Drive folder open in another tab, so it must work
   with the keyboard alone: type, tab, Save and next.
8. `UNKNOWN: does the office already keep a sheet of policies (insurer, number, expiry, premium) for the fleet?` If it
   does, **importing that sheet once** is worth more than this walk. Each row would be matched to a bus by registration
   and shown for checking before anything is written. The walk would still handle the buses the sheet does not cover.
   Import is not designed here until the owner says the sheet exists; see "Owner must decide" 2.

### C. One bus's policy, and the renewal

1. **He sees the policy in force:** insurer, number, period (start to expiry), premium, IDV, cover type, the document
   (opens), who entered it and when, and the renewal state. Below that are earlier policies, newest first.
2. **Mark "in hand"** (renew soon or expired only): one press, with an optional note ("agent asked for quotes"). It
   writes who and when. On the register and Attention the row then reads "In hand: Vajid, since 2 Dec" instead of
   untouched red. Anyone with the role can clear the mark. A new policy clears it too.
3. **Renew:** a sheet with the new policy, pre-filled from the old one: the same insurer and cover type, **start = the
   old expiry + 1 day, expiry = start + 1 year - 1 day**. Last year's IDV is shown beside an empty field and is **not**
   pre-filled, because IDV falls every year and a carried-over figure is a wrong figure. He types the new number and
   the premium, attaches the document, and presses Save. The system writes a new policy record and a **new** Insurance
   paper under the new number. The old paper is kept as history and is not marked removed: it was a real policy, and
   the paper in force is the later one anyway (round 9). The in-hand mark is cleared.
   - From the Attention row: open the row (1), the renewal sheet opens on that bus, type the number and premium,
     attach the document (2), Save (1). That is **4 taps plus typing**, against about 7-9 today.
4. **Correct a typing mistake** (wrong number or wrong date on the policy in force): this is a change, not a renewal.
   It rewrites the same policy and its paper, as v2's paper sheet already does for a changed number.
5. **Not on the road** (and "Back on the road"): the mark from 0(e), with its reason, who and when.
6. Adding, changing and removing other papers stays on the bus's page, unchanged.

### D. Attention: insurance that needs somebody

The existing `busPaper` kind keeps the other four paper types exactly as they are. For **Insurance** it changes as
follows:

| Row | When | Band | Why |
|---|---|---|---|
| "Insurance runs out in {n} days" | 45 to 16 days before expiry | 4 Papers | Time to ask the agent. **45 days**: renewal takes an agent and days of waiting (`USECASE_REVIEW.md` 137-138 asks for 30/45 and puts amber at 45). The office may look only weekly, and 45 days gives six weekly looks before the date instead of two. |
| "Insurance runs out in {n} days" (urgent) | 15 to 0 days | 4 Papers, critical tone | The red band `USECASE_REVIEW.md` 138 keeps at 15. |
| "Insurance expired {n} days ago" | Past expiry by **60 days or less**, no newer policy | **1 Safety** | Running a bus with no insurance is an offence, and an accident on it is not covered. It is not paperwork. A lapse this recent is most likely real: a renewal that did not happen. |
| (folded into the counted row below) | Past expiry by **more than 60 days**, no newer policy | 4 Papers, counted | Amended at review (2026-12-14). All 30 live Insurance papers lapsed months ago and carry no number: almost certainly renewals nobody typed in. Thirty band-1 rows on day one would teach the owner to scroll past Safety (the rule at the head of `attention.js`). They are counted with "no insurance recorded" and cleared by the same walk. |
| "{n} buses have no current insurance recorded" | Any in-service bus with no Insurance paper at all, or one that lapsed more than 60 days ago | 4 Papers, **one row for all of them** | Silent today. A row per bus would be 243 rows and would teach people to scroll past red (the rule at the head of `attention.js`). One row opens Fill in policies (B), and it can reach zero by entering policies or marking buses not on the road. |

- An "in hand" policy keeps its row with "In hand: {name}, since {date}" in the reason. The row does not go away.
  Renewing is the only thing that clears it.
- A bus marked not on the road is no row at all.
- Only holders of the policy capability (owner, supervisor) see these rows. That is the same pair as `fleet`, which
  the paper rows already need.

### E. The claim, after the insurer was told

This is the existing claim sheet (`v2/ui/claims.js`, claim mail UI §2.7 and §3), which already shows "sent" or "told"
and the claim number. It grows **one more part below the claim number: "What has happened since."** Everything in it
can be written offline (it is the team's record, not a send) and is written with who and when.

1. **The steps, in the order a motor claim usually goes** (**inferred** for Indian motor own-damage claims; owner to
   correct the order or names). Each step is a date plus its own facts, and each can be filled in whenever it happens:
   - **Surveyor**: name and phone, and the date of the survey (planned or done).
   - **Estimate sent**: the amount we claimed and the date. The app shows the cost of this bus's job cards opened on or
     after the accident date as **"Our repair cost so far"**, from records the app already holds, so he can see
     whether the claim covers it. It is a figure shown for comparison and never a copied-in value.
   - **Approved**: the approved amount and the date, with a note for deductions (depreciation, excess).
   - **Paid**: the amount received, the date and the payment reference, **or "Cashless: the insurer paid the garage"**
     with the garage named. In a cashless claim the money never reaches us.
2. **The claim's stage comes from what is filled in** (told -> claim number -> surveyed -> estimate sent -> approved ->
   paid). There is no stage dropdown to keep up to date, so the stage cannot say one thing while the facts say another.
3. **Follow-ups:** a short dated note ("called surveyor, he wants the FIR copy"). These are kept newest first and are
   never edited or deleted, because they are a record of who said what. Each may set **"look again on {date}"**.
4. **Closing:** **Settled** (once paid is written he confirms it is closed), **Rejected** (date and the insurer's
   reason), or **Withdrawn** (reason, for example "below the excess, not worth the no-claim bonus"). A closed claim
   leaves Attention and the open list. It can be reopened, and the reopening is written.
5. **Not claiming this one** (new, for an accident before anyone tells the insurer): a reason, who and when. This
   closes the claim mail's Attention row, which today can only be cleared by sending, telling another way, or deleting
   the incident. Without it, a scratch that nobody will ever claim sits on Attention for ever, or somebody deletes a
   true incident to clear it. Who may do this is "Owner must decide" 7. The default is owner and supervisor, with the
   reason required.
6. Nothing here sends anything to the insurer. The claim mail's "one accepted intimation per accident" stands.

### F. Claims: "How much is the insurer holding of ours?"

1. **He opens Claims** (owner or supervisor). He sees the open claims, the ones that have gone quiet first (most days
   since anything was written), each with the bus, the accident date, the stage, the amount claimed, approved and
   received, and the days since the last step. Above the list are **three totals across open claims: claimed,
   approved, received.**
2. Closed claims sit below under their own heading (settled, rejected, withdrawn, not claimed), newest first, with
   the same figures. This is the only door to a closed claim apart from its bus page (claim mail UI §13.7).
3. Pressing a claim opens the claim sheet (E).
4. Today it shows "No claims yet". Live data has 0 claims. `UNKNOWN: are there claims open today, from accidents
   before the app, that should be entered?` If so, they go in the existing way: log the accident on the person (dated
   when it happened), "Told the insurer another way", and then the steps in E.

### G. Attention: a claim gone quiet

One new kind, beside the claim mail's `claim` kind:

- **"Claim {claim no / bus}: nothing for {n} days"** for an open, told claim where nothing (no step and no follow-up)
  has been written for **14 days**, or **"Claim {...}: look again today"** once its "look again on" date arrives.
- **Band 3 "Waiting"**, with the claim standing still longest first, as band 3 already reads. It is not the Money band:
  a claim with no amount yet has nothing to rank by there.
- Opening it opens the claim sheet. Writing any step or follow-up, or closing the claim, takes it off the list until
  the next 14 days or the next "look again" date.
- **Why 14 days:** it is two weekly office looks. It is also shorter than the 30-day settlement and survey-report
  periods that Indian insurers commonly work to (**inferred**; check with the agent). A claim nobody has touched for
  two weeks is usually a claim waiting on a document from us. This is the same for every insurer and is not a setting:
  with 0 claims today, a per-insurer setting would be configuration nobody fills in.

## 4. Screens

| Screen | The job it serves | Role | Must be on it | Must NOT be on it |
|---|---|---|---|---|
| **Policies** (new, the register) | "Is every bus insured right now, and which run out soon?" | Owner, supervisor: a new capability **`insurance`** (owner, supervisor), declared by the screen; deny by default | The five counts; one list in need order; search by registration; renewal state; "Fill in policies" with its count | Other paper types; claims; money totals (premium totals are a Money question nobody asked); a filter tab strip |
| **Fill in policies** (new, a walk over Policies, not a nav entry) | Get the fleet's policies in, one bus after another | `insurance` | Bus N of M; the bus's identity, seat and Drive folder; last policy; the policy fields with the previous bus's insurer/cover/dates offered; Save and next, Skip, Not on the road | Anything that slows the next bus: no confirmation dialogs, no summary between buses; nothing that needs the network to move on (only the document upload does) |
| **One bus's policy** (new, a sheet from Policies, Attention and the bus page's Insurance row) | See the cover, renew it, or mark it in hand or off the road | `insurance` to read and write; the bus page shows its Insurance row to `fleet` as today | The policy in force with every field and the document; earlier policies; Renew, In hand, Not on the road; "Dates changed in the old app" when the paper disagrees | Claims; other papers; the insurer's claim address (that is Garage setup) |
| **Renew** (new, a sheet) | Record the new policy in under a minute | `insurance` | Pre-filled insurer, cover, dates; empty number, premium, IDV (last year's beside it); document; Save | A second confirmation; IDV carried over |
| **Attention** (existing, Insurance rows changed, one claim kind added) | Not let a bus run uninsured, and not let a claim go quiet | `insurance` for the policy rows; `logIncident` for the quiet-claim rows (the claims store's read set, contract §3) | §3 D and §3 G rows | Premium or amounts on the policy rows; a row per uninsured bus |
| **The claim** (existing sheet, one part added) | Write down what happened since the insurer was told; close it | `logIncident` (owner, supervisor), as the claim sheet today | The steps, "Our repair cost so far", follow-ups with "look again", Settled/Rejected/Withdrawn/Not claiming | A second send; editing what was sent; the driver's score |
| **Claims** (new, the list) | "How much is the insurer holding of ours, and which claim has gone quiet?" | `logIncident` (declared; the claims store reaches nobody else) | Open claims, quiet first, with stage and the three amounts; the three totals; closed claims below | Accidents not yet told (those are Attention's claim-mail rows); drafting or sending |
| **Insurers** (existing, Me -> Garage setup) | Unchanged, except an insurer typed by name in the walk appears here to get its address | `garageSetup` | As claim mail UI §5 | Premiums |

Both new list screens sit in **More** for owner and supervisor. They are not in the six nav slots, which are full
(`caps.js` `NAV_SLOTS`). Attention is the daily door to both.

**Deny by default.** Policy records, with premium and IDV, reach only holders of `insurance`. The new store's read
roles must equal its write roles and the capability, asserted the same way `claims` is (contract §3). The bus's
Insurance paper keeps reaching every role, as it does today, because a driver at a police check shows the certificate
(`USECASE_REVIEW.md` line 147). That means **the document attached to the paper reaches every login** as a link; see
"Owner must decide" 4.

## 5. Dropped

- **Policy fields on the Insurance paper.** v1 drops them on its next change of that paper (0(c)).
- **Premium and IDV on the garage settings row.** Every role receives that row, and a premium is company money.
- **A retired flag on the bus record.** It is fleet-wide, both apps would have to learn it, and it is not this
  feature's call. The insurance-only "not on the road" mark (0(e)) does the job here without changing the bus.
- **A row per uninsured bus on Attention.** That would be 243 rows on day one. One counted row opens the walk instead.
- **Changing v1's 15-day warning, or the agent's 15-day `bus-papers` status.** v1 is untouched (0(a)). The agent answer
  is someone else's contract (`AGENT_API.md`). The difference is named here so nobody reports it as a bug.
- **The other four paper types** in the register and the walk. They were not asked for, and the walk can be reused
  for them later.
- **Reading the policy PDF with AI to fill in the fields.** The server already reads bills this way (`/ai/bill`), and
  it would make the walk faster. It is dropped from this round because every read needs checking by a person, each
  call costs money, and the walk is not yet measured. If the walk turns out slow (§7), this is the next feature. The
  same goes for a sheet import until the owner says a sheet exists.
- **Premium totals, cost of insurance per bus or per km.** That is a Money question nobody asked. The premium is
  recorded so it can be answered later.
- **A stage dropdown on the claim.** The stage comes from the facts (§3 E2).
- **Editing or deleting a follow-up.** They are a record of what was said, kept like crew notes.
- **Reminders by WhatsApp or SMS** for renewals and quiet claims. Attention is where these people already look, and a
  second channel is its own feature. Owner question 8.
- **No-claim bonus, agent commission, premium financing, fleet-policy splitting.** None appears in any inventory or
  request.
- **A per-insurer "quiet after" setting.** There are 0 claims today; 14 days for everyone (§3 G).
- **Building it in v1.** See 0(a).

## 6. Edge cases that matter here

- **Offline.** The walk, the renewal, "in hand", not on the road, claim steps and follow-ups all save offline and sync
  later, as papers and incidents do today. **The document upload needs the network.** A policy saved with its document
  still uploading says "Document still uploading" and is never shown as having one until it does (the same pattern as
  the paper sheet's `bsPaperPhotoSending`). The walk moves on to the next bus while it uploads.
- **Half-finished entry.** A policy with a number and an expiry is a policy. Insurer, premium, IDV, cover and document
  may follow. The register says "Details missing" for such a policy, and that is never counted as uninsured. A number
  with no expiry cannot be saved, as today.
- **Two people walking at once** (owner and supervisor on two machines). Before each bus is shown, the walk reads it
  again and skips any bus that has gained a current policy since the walk began. If both save the same bus at once,
  the two writes are two papers (two numbers) or the same paper (one number): the server's round 9 merge keeps both
  papers, and the one that runs out last is in force. Two policy records for the same number and bus should be
  impossible: one policy, one record, decided by bus and policy number, not by who saved first.
- **The old app changes the paper.** v1 types a new expiry on the Insurance paper. The paper wins on dates, the policy
  record keeps its extras, and the policy screen says "Dates changed in the old app: check" (0(c)).
- **The old app removes the paper.** It does not hold (round 9). The v2 "remove" holds, and the policy record stays as
  history.
- **A policy number shared across buses** (a fleet policy). `UNKNOWN: does any policy cover more than one bus?` The
  walk allows the same number on two buses and says so ("This number is also on RJ..."), but does not refuse it. The
  claim sheet's `policyInsurer` link is per number, so it works either way.
- **A bus re-registered or a duplicate record.** It is marked not on the road ("duplicate record"), and the real record
  gets the policy.
- **A role that must not see it.** Store, mechanic, crew manager, office, driver and conductor receive no policy
  records and no claim records. They keep receiving the Insurance paper (number, expiry, document link) as today.
- **The slowest machine in the office.** The register reads every bus and every policy record once, about 273 of
  each, plus the garage row. That is a few hundred records against the 80,700-row fixture the floor is measured on.
  Stage 2 measures the register's draw against the 200-row cap Attention uses. The walk draws one bus at a time.
- **A 4 MiB policy PDF.** Upload refuses above `MAX_UPLOAD_MB` on Vercel (inventory `04`). The refusal names the
  limit, and a photo of the first page is the fallback.
- **The claim mail attaches "the Insurance paper's photo".** After this feature that may be a PDF. The server already
  accepts PDFs, and stage 3 must confirm the mail attaches it with the right type.
- **Claim money in two currencies of truth.** "Our repair cost so far" is computed from job cards and changes as cards
  change. The claimed, approved and received amounts are typed and never computed. The two are always labelled as
  different things.

## 7. How we will know it worked

- **Buses with a current policy recorded, among buses on the road.** Today (live data, 2026-12-14): **0 of 273**. Target:
  every bus not marked off the road, **within 14 days of release**. Read from the register's counts.
- **"No insurance recorded" on Attention reaches 0** and stays there. **Expired-insurance rows** (band 1): 30 on
  day one, then 0. After that, an expired row should last only as long as the renewal takes to type in.
- **Days from a policy's expiry to its renewal being entered.** Median at most 3 days, read from the policy records
  (entered at vs. the old expiry). This is the "badges go stale" number from `USECASE_REVIEW.md` 162.
- **Seconds per bus in the walk**, timed on the office PC: target **60 s or less** with the document. If the median is
  well above that, AI reading of the policy (Dropped) becomes the next feature.
- **Taps to renew from Attention:** 4 plus typing (count in the real browser check), against about 7-9 today.
- **Policies with a document attached:** share of current policies. This is the "show the police" need.
- **Claims:** the number open, the median days from told to paid, the number gone quiet (G) at month end, and the
  received-vs-approved gap. All are read from the claim records.
- **Use:** distinct people who opened Policies or wrote a claim step in a week. Expected 1-3: the owner and two
  supervisors.

---

## Answered on the owner's behalf (2026-12-14) — build to these unless he overturns them

Each is a constant or a one-line change. None hard-codes an insurer, a number or an address.

1. **Where:** v2 only.
2. **Lead time:** insurance warns at **45 days**, urgent at 15, and expired goes to **Safety (band 1)** for 60 days after the lapse; older lapses are counted in the one "no current insurance" row (amended at review). Other papers
   are unchanged.
3. **Who:** owner and supervisor enter and see policies (`insurance`) and claims (`logIncident`, as today).
4. **Required fields:** policy number and expiry only, as the paper today. Everything else is optional.
5. **Carried to the next bus in the walk:** insurer, cover type, start, expiry. Never number, premium, IDV or document.
6. **Renewal dates:** start = old expiry + 1 day; expiry = start + 1 year - 1 day; IDV never pre-filled.
7. **Quiet claim:** 14 days with nothing written, or the "look again" date, in band 3.
8. **"Not on the road"** exists, scoped to insurance, with a reason, and can be undone.
9. **"Not claiming this one"** exists, for owner and supervisor, with a reason.
10. **The policy document rides on the Insurance paper**, so every login can open it as today.

## Owner must decide

1. **Which of the 273 bus records are buses you run today?** The app has no "in service" mark (inventory `03 §3.2`:
   `hidden`/`disabled` are untraced), and older records say the fleet is about 100. Is there a list (ITS, the route
   sheet) we can check against? Until then each record is answered in the walk, insured or "not on the road".
2. **Does the office already keep a sheet of the fleet's policies** (insurer, number, expiry, premium)? If yes, send
   it. One import beats typing in 273 policies, and it gets designed then.
3. **Who should enter policies: you and the supervisors only, or also the office login?** The office role is read-only
   today (inventory `02 §1`, "a window, not a desk"). If the person with the policy papers is the office clerk, he
   would need this one write.
4. **May every login, drivers included, open the policy document?** A driver needs it at a police check, but the
   schedule usually shows the premium and the company's address, and the link is public (LIVE-ISSUES 7). The other
   choice is to keep the document on the managers-only policy record, so the driver has only the number and date.
5. **Who renews insurance today, and through whom?** One agent or broker for the whole fleet, or per bus? Is it one
   renewal date for the fleet or spread through the year? This decides whether "in hand" is per bus or per batch, and
   whether a fleet policy covers several buses.
6. **In a claim, does the money come to the company, or does the insurer pay the garage directly (cashless)?** Both
   are allowed per claim. If it is always one, the other goes.
7. **May the supervisor mark an accident "not claiming"**, or only you? It decides whether a claim is ever made, and
   the no-claim bonus rides on it.
8. **Do you want renewal and quiet-claim reminders on WhatsApp** as well as Attention? (Dropped for now.)
9. **Are any claims open right now**, from accidents before the app, that should be entered so they are followed up?

## The three things in this doc most likely to be wrong

1. **The 273 records.** The whole "insured / not insured" count rests on knowing which buses run. With about 100
   real buses (inventory `05 §1`) and no in-service flag, the walk may spend most of its time marking duplicates "not
   on the road". If so, cleaning up the bus list first (owner question 1) is the real first step, and this feature's
   day-one numbers will look far worse than the truth.
2. **Expired insurance in Safety (band 1) on day one.** Thirty band-1 rows that are probably stale data could teach the
   owner to ignore the Safety tab in its first week. That is the failure the Attention rules exist to prevent. The
   bet is that the walk clears them within days; if it does not, they belong back in band 4 until the data is
   trustworthy.
3. **The claim steps and the 14-day "quiet" rule** are inferred from how Indian motor claims usually run (surveyor,
   estimate, approval, payment or cashless), not from anything this office has said. There are 0 claims to learn
   from. The order, the names and the 14 days may not match how Mahalaxmi's agent works, and the whole of §3 E should
   be checked with whoever follows up claims today.
