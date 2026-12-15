# Insurance and accident claims in Saathi Next (UX)

Stage 1. Slug `insurance-tracker-next`. 2026-12-15. Branch `feature/insurance-tracker`.

**Why.** The tracker and the claim mail were built in `/v2/`. The live root now serves Saathi Next, which has no link to
v2, so nobody can reach either. Harsh, 2026-12-15: build them in Saathi Next, one pull request.

**Not reopened here.** The jobs, rules and owner's answers stand as written. This document only says where they live in
Next and how many taps they cost. Short names used below:
- **OA** = `insurance-tracker-owner-answers.md` (wins over the others)
- **T-UX / T-UI / T-C** = `insurance-tracker-ux.md` / `-ui.md` / `-contract.md`
- **C-UX / C-UI / C-C** = `insurance-claim-mail-ux.md` / `-ui.md` / `-contract.md`
- **N-UX** = `saathi-next-ux.md`; **G-UX** = `saathi-next-gaps-ux.md`

No server behaviour is added. The v2 screens stay as built. Every tap count below is **by design, counted from this
document and the code, not measured in a browser**, unless it says otherwise.

---

## 1. The job

Three people, four moments (T-UX §1, C-UX §1; the office added by OA §2).

- **The office clerk, at the desk PC** (Windows 7, Chrome 109), the Drive folder open in another tab, hands on the
  keyboard: first get a current policy in for every running bus, then type in each renewal as it comes back.
- **The owner or a supervisor, on a phone:** an Inbox row says a bus runs out in 12 days. He has the new policy on
  WhatsApp and wants the row gone.
- **The supervisor, after an accident:** tell the insurer inside its window. Weeks later the surveyor rings, and he
  writes down what was said before he forgets it.
- **The owner:** how much is the insurer holding of ours, and is any claim standing still?

`UNKNOWN: the office PC's screen width. Next's desk layout starts at 1280 px (N-UX "Office: the desk"); narrower, the
clerk gets the phone layout. Everything below works by keyboard in both.`

## 2. What they do today, in Saathi Next

| Job | Today | Cost |
|---|---|---|
| Is every bus insured? | No answer. Buses shows one paper badge per bus (`next/screens/fleet.js` `urgentPaper`), and nothing for a bus with no paper. The office has no Buses at all | Not possible |
| Renew, from the Inbox | Row, "Open the bus", the Insurance row, Save (`inbox.js` `busPaperRows`, `busadmin.js` `paperSpec`) | 4 taps, 6 with a photo, 3 sheets. Insurer, premium, cover and start cannot be recorded |
| The same, office | No Inbox, no bus sheet, no `addBus` | Not possible |
| Where the document goes | The photo is written **onto the Insurance paper**, which OA §3 forbids | Wrong place |
| Claim after an accident | An incident can be logged, with **no bus and no photos** (`next/sheets/crew.js` `incidentRecord`), so a claim could not be sent from it | Not possible |
| Follow a claim; totals; insurers | Nothing | Not possible |

Two suites say the same. Run on 2026-12-15 on this working tree: `test_next_caps.js` has 3 failures (owner, supervisor
and office hold `insurance` and the claim capabilities with no control), and `test_next_owner.js` has 1 (Next still gives
an Insurance `busPaper` row, v2 no longer does).

Live data (OA §0): about 76 to 78 buses running, **0** with a current policy recorded, 9 of them not in the bus list;
0 claims; no insurers set up.

## 3. The flow

### 3.0 Where each thing lives

| | Owner, phone | Supervisor, phone | Office, phone | Desk (1280 px and up) |
|---|---|---|---|---|
| **Insurance** (the list) | Fleet, then the Insurance row above the buses | Same | A tab, first, and the screen he opens on | Sidebar item "Insurance" for all three; the office opens on it |
| **Fill in policies** | Button on Insurance; the Inbox's counted row | Same | Button on Insurance | Same |
| **One bus's policy** | From Insurance, the bus sheet, or the Inbox | Same | From Insurance | Same; opens in the detail pane |
| **Claims** (the list) | Fleet, then the Insurance claims row, under Insurance | Same | Never | Buses, then the same row |
| **One claim** | The Inbox; after logging an accident; Claims | Same | Never | Same |
| **Insurers** | Profile, Garage setup, Insurers; or from a claim that lacks one | Same | Never (OA §6a) | Same |

Why there:
- **Fleet, not a new tab:** owner and supervisor already have four tabs, and N-UX allows no fifth and no More.
- **A row, not a Fleet segment:** the supervisor already has six segments (`fleet.js` `segments`).
- **Claims beside Insurance, not under Money:** it costs the owner the same 2 taps and the supervisor one fewer
  (his Money is a segment inside Fleet), and one place to look is easier to teach than two.
- **The Claims row is drawn only once a claim has been told or closed.** Today it would open an empty list.
- **The office needs no Inbox.** Insurance is its only open work, and its tab carries the count.

### 3.1 Insurance: "which buses are not insured?"

1. **The count, before opening it.** The Fleet row, the office's tab and the sidebar item say how many running buses
   have **no policy in force** (expired plus none). "Renew soon" is not in that number: at 45 days it would never be 0,
   and a badge that is never 0 is ignored. Until the policies have loaded, no number is shown, never a 0.
2. **He sees** the five counts, then every bus in the order of T-UI §2.1: expired, none, renew soon, insured, not on the
   road, then "not seen in 30 days" (OA §1), which is in no count. The order is the filter. Search by registration.
3. **Holders of `addBus` also see** "{n} buses are running but are not in the bus list" (OA §1). Each registration opens
   the existing Add a bus with the number filled in (that sheet takes no number today, `busadmin.js` `addSpec`: a small
   addition). The office does not see this line.
4. **When the server has not said which buses run**, every bus counts and the list says so (OA §1).
5. **He does:** press a bus (3.3) or "Fill in policies ({n})" (3.2).

### 3.2 Fill in policies: one bus after another

The rules are T-UX §3B and T-UI §3: the order, what is carried, when Save cannot be pressed, what is passed over. In
Next:

1. **It opens over the list as a sheet, at the desk too** (see 3.8). One bus, one form.
2. **By keyboard only:** the cursor is in the policy number when something was carried, else in the insurer. Tab goes
   through the fields, Enter in a text or date field is **Save and next**, and the cursor lands in the next bus. The
   hand never needs the mouse except to choose the document.
3. **What is written:** one save per bus, as T-C §5.2. He never waits for the network; a document still uploading does
   not hold him.
4. **Skip** and **Not on the road** (with a reason) move on too.
5. **Stop** at any time. It asks only if this bus's number, premium, IDV or document has been touched, never because of
   buses already saved or details carried.
6. **At the end:** saved, skipped, marked off the road; "Go through the skipped again" if there are any; close.

### 3.3 One bus's policy, and renewing it

1. **He sees** whether it is insured and until when, the policy in force with what is missing, the document, and the
   earlier policies (T-UI §4.1).
2. **Renew** (or **Add** when there is none) opens the form. Dates are filled from the old expiry (OA §4); the number,
   premium and IDV are not.
3. **Save.** From the Inbox it returns to the Inbox with the row gone, because the next row is the next job. From
   anywhere else it returns to this bus's policy, showing the new one.
4. **Correct a mistake** edits the policy in force. It is how a wrong entry is put right; nothing is deleted (T-C §4.1.3).
5. **In hand** says the renewal is being arranged. It changes the words, not the row (T-UX §3D).
6. **Not on the road**, with a reason; later **Back on the road**. One press each way.

### 3.4 The bus sheet and the old paper sheet

1. The bus sheet keeps five paper rows. **Insurance opens 3.3**; its words and its 45 days come from the same rule as
   the list, so the two can never disagree. The other four papers open `busPaper` as today.
2. **`busPaper` stops taking Insurance at all**, whoever calls it: no photo on that paper (OA §3), and no
   "Remove this paper" for it. Correct it instead.
3. The badge on a Buses row uses the same rule when the paper is Insurance. A bus that is not on the road, or not seen in
   30 days, gets no insurance badge.

`UNKNOWN: has anyone put a photo on an Insurance paper through Next since the root was switched? OA §0 counted none on
2026-12-15. One read-only count before release answers it.`

### 3.5 The accident, then the claim

1. **Log an incident** gains the **bus** (the one he is seated on, changeable, or "Not this bus") and **photos**
   (C-UX §3A, C-UI §1). It stays at Fleet, People, the person.
2. **After saving an Accident**, the same sheet offers **"Prepare the insurance claim"**. Not taking it is fine: the
   Inbox brings it back (3.7) and keeps it until somebody tells the insurer or decides not to.
3. **The claim, not yet told:** the mail as the insurer will read it, already filled; the hours left; what is missing,
   each with the way to fix it: no policy opens 3.3, no insurer is picked there, no claim address opens that insurer.
   Each fix returns to the claim. What he types is kept as he types.
4. **Send names the insurer and the address.** One press, no second question (C-UX §3B4). It needs a connection and is
   never queued. A refusal says why and the draft stays.
5. **Told the insurer another way** (phone, portal, agent) is beside it (C-UX §3D2).
6. **Not claiming** (OA §6): the owner marks it, with a reason. The supervisor has "Suggest not claiming" in the same
   place, also with a reason, and can take it back. The owner sees the suggestion on the claim, with "Mark not claiming"
   and "Claim it".

### 3.6 After the insurer knows, and Claims

1. **The same claim now shows** what has been done and what is next: claim number, survey, estimate, approved, paid
   (T-UX §3E, T-UI §6), our repair cost so far, and the follow-ups.
2. **Writing one thing is one small sheet:** press the step, fill it, Save. A follow-up is the same, with an optional
   "look again on". All of it works offline and tells nobody.
3. **Close it:** settled (only once paid is written), rejected or withdrawn (with a reason). It can be reopened; one marked
   not claiming, by the owner only.
4. **Claims** answers "how much is the insurer holding?": claimed, approved and received across open claims, with
   cashless named and kept out of received (T-UI §7.0); then open claims, quietest first; then closed ones.

### 3.7 The Inbox

The four kinds v2's Attention has and Next lacks, with v2's bands, order and words (T-UI §5, C-UI §4, OA §6). Insurance
leaves the `busPaper` kind. `test_next_owner.js` keeps Next's index equal to v2's for every role.

| Row | Who | A press opens |
|---|---|---|
| One bus: runs out within 45 days, or lapsed up to 60 | `insurance` | **Renew**, on that bus |
| "{n} buses have no current insurance" (one row) | `insurance` | **Fill in policies** |
| Accident, insurer not told, hours left or late | `sendClaim` | That claim |
| A claim gone quiet | `logIncident` | That claim |
| A supervisor suggests not claiming | `notClaim` (owner) | That claim |

**These open their own sheet, not the Inbox's detail sheet.** That sheet would repeat the row and add a tap. The same
holds for the three Inbox rows on the owner's Today.

### 3.8 One rule for typing

**Reading opens in the detail pane; typing opens over the page and asks before it is lost.** At the desk, a press on the
list or the sidebar empties the detail pane without asking (`next/desk.js` `clearStack`, called from `select` and
`host`; read in the code, not tried in a browser). A half-typed policy must not go that way. So every new form here
(Fill in policies, the policy form, a claim step, told another way, not claiming, one insurer) opens over the page at
every width, and closing it with something typed asks first. The claim itself may sit in the pane, because its draft
keeps itself.

At most two sheets deep (the kit's own limit, `next/kit.js` `open`). Where a third would be needed, it takes the second's
place, and saving or going back returns to what was there.

### 3.9 Taps

| Job | Taps, plus typing | Today in Next |
|---|---|---|
| **Renew from the Inbox** | **2** (row, Save); **4** with the document | 4; 6 with a photo |
| Renew from Insurance, office at the desk | 3 (bus, Renew, Save); 5 with the document | Not possible |
| Renew from Insurance, owner or supervisor, phone | 5 (Fleet, Insurance, bus, Renew, Save); 7 with it | Not possible |
| **Next bus in the walk** | **1** (Save and next), or Enter; 3 with the document | Not possible |
| Start the walk, office | 1 | Not possible |
| **Send a claim, from the Inbox** | **2** (row, Send) when nothing is missing | Not possible |
| Send a claim, straight after logging the accident | 2 (Prepare, Send) | Not possible |
| Write a claim step, from a quiet row | 3 (row, step, Save) | Not possible |
| Write a claim step, the surveyor has just rung | 5 (Fleet, Insurance claims, claim, step, Save) | Not possible |
| See what the insurer is holding | 2 (Fleet, Insurance claims) | Not possible |
| Owner marks not claiming, plus the reason | 3 (row, Not claiming, Save) | Not possible |

## 4. Screens

Only **Insurance** is a screen (the office's tab; the desk's item). On an owner's or supervisor's phone the same body
opens as a sheet: one body in two frames, as People is a Fleet segment on a phone and its own place at the desk.
Everything else is a sheet. "Cap" is what it declares; a sheet that declares nothing opens for nobody.

| Name | Job | Role (cap) | Must have | Must not have |
|---|---|---|---|---|
| **Insurance** (new) | Which buses are not insured? | Owner, supervisor, office (`insurance`) | The five counts; the list in need order; search; Fill in with its count; not seen in 30 days, uncounted; for `addBus`, running buses not in the list | Filters, sorts, premium totals, the other four papers, claims |
| **Fill in policies** (new) | Get this bus's policy in, then the next | Same | One bus (number, make, who is seated, last policy, its Drive folder); the form; Save and next, Skip, Not on the road, Stop; which of how many | The list; a summary between buses; a confirmation after each save |
| **One bus's policy** (new) | Is this bus insured, and by what? | Same | State and date; the policy in force; what is missing; the document; Renew or Add; Correct; In hand; Not on / Back on the road; earlier policies | Other papers; claims; Delete |
| **The policy form** (new; renew, add, correct) | Write one policy | Same | T-UI §3.2's fields; the one reason Save is off; the document's real upload state | "New insurer" for the office (OA §6a); last year's number, premium or IDV filled in |
| **Claims** (new) | How much is the insurer holding? | Owner, supervisor (`logIncident`) | Totals with what they leave out; open, quietest first; closed | Accidents not yet told; Send; the office |
| **The claim** (new) | Tell the insurer; then carry it to its money | `logIncident`; Send needs `sendClaim` | Before: the mail as it will be read, hours left, what is missing and its fix, Send naming the address, Told another way, not claiming. After: what was sent and by whom, the steps, follow-ups, Close, Reopen | A second Send; cost or score before it is sent; the driver's other incidents |
| **One step** (new) | Write down what just happened | `logIncident` | One of: claim number, survey, estimate, approved, paid, follow-up, close | A second step; a chosen stage (T-UX §5) |
| **Told another way** (new) | Record a phone or portal intimation | `logIncident` | The way, the reference | The mail |
| **Not claiming** (new) | Decide it, or suggest it | Owner marks (`notClaim`); supervisor suggests (`suggestNotClaim`) | The reason, required; whose decision it is | "Mark" for the supervisor |
| **Insurers**, and one insurer (new) | Where does each insurer's claim go? | Owner, supervisor (`garageSetup`) | C-UI §5's fields | Any mail server setting; the office |
| **Inbox**, Today's rows (changed) | What needs me? | `viewAttention` | The kinds in 3.7 | Insurance as a `busPaper` row |
| **Bus sheet** (changed) | One bus | `fleet` | Insurance row opens its policy | A claims list |
| **`busPaper`** (changed) | The other four papers | `addBus` | Fitness, PUC, permit, road tax | Insurance, in any form |
| **Log an incident** (changed) | Record what happened | `logIncident` | The bus; photos; after an Accident, Prepare the claim | Any part of the claim |

**Every capability has a control** (so `test_next_caps.js` goes green with nothing added to its allowlist):

| Cap | Held by | Control |
|---|---|---|
| `insurance` | Owner, supervisor, office | Insurance, Fill in, the policy and its form |
| `sendClaim` | Owner, supervisor | Send, on the claim |
| `notClaim` | Owner | Mark not claiming |
| `suggestNotClaim` | Owner, supervisor | Suggest not claiming. The owner's control is the same sheet, where he marks it instead: a suggestion to himself is a wasted tap |

## 5. Dropped

From v2, not carried into Next:
- **Policies and Claims as places in the bar for owner and supervisor.** Four tabs are full, and there is no More.
- **Claims as a sidebar item.** There are 0 claims; a row that appears with the first one is enough. Revisit at ten open.
- **"This bus's claims" on the bus sheet, and a claim's state on the person's incidents.** Untold accidents stay in the
  Inbox until settled, and told ones are all in Claims. Two more lists would repeat those.
- **Suggestions at the top of Claims.** The owner meets each one in the Inbox and on the claim. A third place is noise.
- **Steps that open in place under their row**, and the follow-up box on the claim. Each is its own small sheet, so one
  question is on screen and closing one asks.
- **The claim's jump to the bus page, with "Back to the claim".** It goes to that bus's policy, which is the thing that
  was missing.
- **Explaining sentences** (how the walk works, what "not on the road" means, how a claim starts). N-UX allows no
  explanatory prose. What stays is what changes a decision: where a carried detail came from, why Save is off, what a
  total leaves out.

From Next today:
- **The photo on the Insurance paper, and removing that paper.** OA §3; Correct replaces Remove.
- **The Inbox's detail sheet for these kinds.** One tap that says nothing new.

Considered, not built:
- **A Fleet segment for Insurance.** The supervisor has six already.
- **An insurance tile on Today.** The Inbox already ranks it, and Today shows the top three.
- **An Inbox for the office.** It would hold insurance only, which is its home screen.
- **Entering several policies from a sheet or reading the PDF by AI.** OA §7 and T-UX §5 stand. The seconds per bus in
  §7 decide whether that comes next.

## 6. Edge cases

The rules are in T-UX §6 and C-UX §6. What Next must do about them:

- **Offline.** Everything saves except choosing an insurer (T-UI §3.2), changing Insurers, and sending a claim. Each of
  those says it needs a connection, in its place. A document waits on the device and says so; it is never called attached
  before the server has it.
- **Half-finished.** A policy needs a number and an expiry; the rest can follow, and the list says what is missing. A
  claim draft keeps itself. Any other form asks before closing. **Closing after a save must not ask:** today the kit
  cannot be told a sheet is clean (`next/sheets/passes.js`, the note at `gpIssue`), so after thirty saved buses Stop
  would say "Discard this?". That would teach the clerk that his work was lost. The claim draft, which keeps itself, has
  the same problem on a phone.
- **Two people at once.** The walk reads each bus again and passes over one that somebody else has filled, saying who
  (T-UI §3). If an office save is refused because someone changed that policy since (OA §6a), the bus shows what is
  stored now and says the save did not go.
- **A sync arriving while he types** redraws the list, never the form or the cursor.
- **A role that must not see it.** Store, mechanic, crew manager, driver, conductor: no row, no sheet, and the server
  sends them no policy and no claim. The office: no claim, no adding or
  changing an insurer, no bus sheet. A sheet opened by name
  without its capability says it cannot open, as every Next sheet does.
- **Data not loaded yet.** The list waits. It never says "all insured" or "0" from an empty store, and the Inbox leaves
  a kind out rather than counting it as none.
- **The mail is not set up on the server** (C-C `mail_not_set`). Send says so; Told another way still works. `UNKNOWN:
  is it set on the live server?`
- **No insurers yet** (today). The office can save policies without one, and the list says "Details missing". Claims
  need one, and the claim offers to add it.
- **The slowest machine.** About 105 buses and as many policies. Redrawing the list must not hold up typing in the
  walk over it. `UNKNOWN: how long the first draw and Save and next take on the office PC; nobody has measured either in Next.`

## 7. How we will know it worked

| Number | Today | Target |
|---|---|---|
| Running buses with a policy in force, read from Insurance's counts | 0 of about 76 to 78 | All of them, or marked not on the road, within 14 days of release. The 9 with no bus record wait for someone to add them |
| Seconds per bus in the walk, timed on the office PC, with the document | None | 60 or less. Over that, build AI reading next |
| Taps to renew from the Inbox | 4; 6 with a photo (from the code) | 2; 4 with the document, counted in a browser |
| Accidents told to the insurer inside its window | 0 claims | All |
| Insurance papers that gain a photo after release | Possible | 0 |
| People who opened Insurance in a week ("Who opened what") | 0 | The office every working week; owner or a supervisor at least once |
| `test_next_caps.js` and the Inbox parity test | 3 and 1 failing | 0, with the parity fixture raising all four new kinds |

## Owner must decide

Nothing waits on these. The default is built unless he says otherwise.

1. **Should the office open on Insurance?** It opens on People today. **Default: yes**, with People and Reviews one tap
   away. It is the office's only open work, and it has no Inbox to remind it. Undoing it is one line.
2. **Should Claims sit under Fleet, beside Insurance, or under Money?** **Default: Fleet.** It is 2 taps for the owner
   either way, and one fewer for the supervisor, who does the writing.

Needed from him before the first claim can be mailed (not a decision): each insurer's name and claim address, entered in
Insurers, and the mail settings on the server.

## For the integrator

**Integrator's rulings, 2026-12-15 (these win over the points below):**
- **Point 1: one copy of the rules.** They move out of `v2/ui/policy.js` and `v2/ui/claims.js` into data modules in `v2/`
  that draw nothing, and both apps load those. Two copies of what counts as insured, or of how a correction is saved,
  would drift apart.
- **Points 2 to 5: as written.**
- **A renewal must survive a refresh for every role**, not only the office: a bus's state is read from its paper, and a
  pull that arrives before an owner's or a supervisor's save has gone replaces that paper today, on `main` too.

1. **Where the rules live.** Next loads only v2's data files, and a test forbids the rest (`test_next_frame.js`). The
   insurance and claim rules sit in `v2/ui/policy.js` and `v2/ui/claims.js`, which also draw. **Default:** write them
   again in Next with v2 as the oracle, as the Inbox did, one test per rule. Moving them to shared data files is cleaner
   but edits files another builder has open.
2. **The kit needs a way to call a sheet clean** (§6), or neither the walk nor the claim draft can use its "Discard this?". Small, and shared.
3. **Forms over the page at the desk** can use the existing `modal: true` (`next/desk.js` `host`), so no change to the
   desk is needed.
4. **The parity test proves nothing about the new kinds yet.** Its v2 sandbox loads neither `policy.js` nor `claims.js`
   (`test_next_owner.js` `loadAttention`), so v2 gives no rows for them. Load both, and give the fixture one of each kind.
5. **Tests that change on purpose:** the office's home and tabs (`test_next_frame.js` `UX`), the desk's places for all
   three roles (`test_next_desk.js`). Both Claims and Insurance use the existing `busesTop` slot, so no new slot name.
6. **The server:** no change found to be needed. Next already shares `v2/sync.js`, which has the calls for which buses
   run, the claim preview and Send, and the office's narrow save.
