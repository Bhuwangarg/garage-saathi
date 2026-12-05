# Insurance claim mail — the accident reaches the insurer, by one press

**Stage 1 (UX) of `docs/v2/PIPELINE.md`. Slug: `insurance-claim-mail`.**
Written 2026-12-05. Input: the owner's request, "automate the mailing to insurance company for claim", with the
calls made on his behalf ("just dive in"): the server sends over SMTP with its credentials in env vars; the app
prepares the claim intimation and an owner or supervisor presses one button to send it; nothing reaches an insurer
without that press; the sending is recorded and an accident whose claim is not sent in time shows on Attention.
None of those calls turned out impossible in the code. Two are changed in their detail, and each says so below
(section 0 (d) and (e)).

**Status: not ready for stage 2 until the owner answers the last section.** The flow below is complete and
buildable, but who the insurers are, where their mail goes and what each insists on decide what is on the claim
screen.

---

## 0. Scope decided here, before anything else

**(a) It belongs to v2 (`/v2`), not v1 (`/`).** DECISIONS.md §2: v1 "keeps serving the office, untouched", v2
becomes the default when the owner says so, and cutover is one line. All new work since 9 Nov has gone to v2
(GAPS-FROM-V1.md, outside-repair, rounds 3 to 9; `git log` to `ecc30a4`). A screen built in v1 now would be built
twice. This costs nothing in the meantime, because both apps write the same `incidents` store (DECISIONS §2,
"Data"): an accident logged in v1 today shows up in v2's Attention and can be sent from there. The cost: whoever
presses Send must open `/v2`. The owner and the supervisors are the logins that hold `logIncident` (inventory
`02 §3` row 18), and they are the people v2 is open to before cutover (DECISIONS §2: "the owner and a few
testers"; that both supervisors are among them is **inferred**). If the owner wants the office sending from v1
before cutover, that is his call and a second build.

**(b) What exists, checked against the code, not the brief.**

| Thing | v1 (`app.js`) | v2 | Consequence here |
|---|---|---|---|
| Logging an accident | `sheetIncident` (12122): type (accident is one of eight, `INCIDENT` 1709), note, cost, one photo; `saveIncident` writes `{id, driverId, busId: <driver's seat>, type, note, cost, photo, at: now, by}` | People -> a person -> Incidents -> "Log an incident" (`people.js` 2452 `incidentSheet`, 2468 `saveIncident`): kind, cost, note. **No photo, and no `busId`.** | v2's record cannot name the bus. That is a defect against v1's shape (inventory `03 §4` `incidents`) and is fixed as part of this feature, because a claim with no bus cannot be sent. |
| When and where it happened | `at` is the moment of logging, not of the accident; there is no place | the same | The claim asks for both. They are kept on the claim, not on the incident (see (d)). |
| Breakdowns | `breakdowns` has date, time, place, towed, but no driver and no "accident" system (`BREAKDOWN_SYSTEMS` 8574) | read on Attention, no write | Not used. An accident is an incident. |
| Bus papers | five types, `DOC_TYPES` 5761: Insurance, Fitness, PUC, Permit, Road tax; each `{type, number, expiry, photo?}` | the same five (`buses.js` 79), add/change/remove since round 9 | The policy number and its photo come from the Insurance paper in force (round 9's "the paper that runs out last, a removed one skipped"). **There is no RC paper.** The bus record has `chassis` and `engine` (inventory `03 §3.2`). |
| Driver's licence | crew `docs.license` `{number, photo, photoBack, expiry}` (inventory `03 §3.3`), sent whole to owner, supervisor, crew manager | the same | Attachable. |
| Insurer's name, claim address | nowhere | nowhere | New: section 3, Insurers. |
| Sending email | nowhere (no `smtp`/`email` in any `.py`) | nowhere | New on the server. `wa_client.py` is the shape to copy: stdlib only, one call, credentials in env vars read by `sync_server.py` (5616-5622), "not configured" is an answer, not a crash. |
| Photos | `/upload` stores on R2 and returns a **public** URL; an upload that failed leaves the picture inline in the record (inventory `04` row 29) | the same | The mail **attaches** files and never carries links: LIVE-ISSUES issue 7, a URL is the only credential, and a link in an insurer's inbox is a link nobody can take back. |

**(c) The insurer is remembered against the policy number, not written on the paper.** Putting the insurer on the
bus's Insurance paper was the obvious place and is rejected: the old app writes a changed paper as a new object
without fields it does not know, and for the same type and number the incoming copy wins (round9-change-and-refuse-
ux.md §1), so one change of expiry in v1 would silently drop the insurer. The garage settings row survives v1's
saves (`saveGarage` 7064 starts from `Object.assign(... S.cache.garage)`), so the list of insurers, and which
insurer each policy number belongs to, live there.

**(d) A claim is its own record, not more fields on the incident.** Same reason: no record-shape change v1 has not
been taught (DECISIONS §2). The claim points at the incident; the incident is left as v1 wrote it.

**(e) "Sent" is written by the server, not the phone.** The phone cannot know whether the mail went. The server
sends, and only on the mail server's acceptance does it write who sent it, when, from which address, to which
addresses, and what was attached. That is the change to "record that it was sent": it is not a button the person
presses afterwards.

**Not in scope, named so nobody waits for it:** reading the insurer's reply (no inbox is read; the claim number is
typed in), the surveyor's visit, the repair estimate and the settlement, follow-up mails, and third-party claims
against us. Each is its own feature if the owner wants it.

---

## 1. The job

A bus has hit something on the road at night. The next morning **a supervisor** is at the office desk (or the owner
on his phone) with the driver's account from a phone call and the photos the driver sent on WhatsApp. He has to
tell the insurer before the policy's intimation window closes, commonly 24 to 48 hours (**inferred**; the owner
must confirm per insurer), or the claim can be refused for late notice. What the insurer wants is the same every
time: the bus's registration, the policy number, when and where, who was driving and his licence, what happened,
and photos of the damage. Today he assembles that by hand from three places, and the policy number is on a paper in
a Drive folder. He wants to finish it in a few minutes and be sure it went.

The owner is the second person here and not the user: he wants no accident to go uninsured because nobody wrote to
the insurer in time, and he reads that on Attention.

## 2. What they do today

- **In the app:** log the accident against the driver. v1: People/Drivers -> the driver -> Add incident -> type
  Accident, note, cost, photo, Save: about 7 taps over 3 screens. v2: People -> the person -> Log an incident ->
  kind, cost, note -> Save: about 6 taps over 2 screens, and no photo or bus is recorded.
- **The claim itself:** entirely outside the app. `UNKNOWN: how does the office intimate a claim today -- an email
  from someone's own mailbox, a call to the agent, the insurer's portal or toll-free number? Who does it, and how
  often has one been late?` Nothing in the inventory records it; `05 §5` (jobs the app does not serve) does not
  list it.
- **Cost now, measured in steps rather than taps:** open the bus's Insurance paper (Buses -> bus -> Papers, or the
  Drive folder) for the number, find which insurer that policy is with, find the driver's licence photo (People ->
  person -> Documents), save the damage photos off WhatsApp, write the mail, attach, send. Four places, none linked.

## 3. The flow

**A. The accident is logged** (unchanged in v1; in v2 with two fixes).
1. Owner or supervisor logs an incident of kind **Accident** on the person's page. v2 now also takes photos (as
   v1's one photo, and more than one) and writes the bus the person is seated on, as v1 does.
2. The system writes the incident as today. Nothing is drafted yet and nothing is sent; the accident is now a
   claim waiting to be sent.
3. On saving an Accident in v2, the sheet offers **"Prepare the insurance claim"**. Taking it opens the claim (B);
   not taking it leaves the Attention row (C) to bring it back.

**B. The claim: prepare, check, send** (one screen; the person holding `logIncident` opens it).
1. **He sees the mail the insurer will get, already filled**, each part saying where it came from:
   - To: the insurer's claim address; the policy number and insurer; the registration, make/model, chassis and
     engine numbers.
   - When and where it happened: when is pre-set to the incident's time and is changed if the accident was earlier
     (it usually was: the incident is logged afterwards); where is typed.
   - The driver: name, licence number and expiry.
   - What happened: the incident's note, editable here; the change stays on the claim, not the incident.
   - Attachments: the damage photos from the incident, and he may add more; the Insurance paper's photo; the
     licence photo, front and back. Each can be left out. What the app does not hold is said, not hidden: "No RC is
     kept in the app."
2. **What stops a send is said in place, with where to fix it:** no Insurance paper or no policy number on this bus
   (opens the bus's papers); the policy is not linked to an insurer yet (pick one from the list, once; it is then
   remembered for that policy number); the insurer has no claim address (owner, in Garage setup); a photo that is
   still on this phone and has not reached the server ("1 photo still uploading").
3. **What warns but does not stop:** the Insurance paper had run out before the accident date ("Expired 3 Nov,
   before the accident on 4 Dec. Send anyway?" is the button's own text, not a second dialog); the attachments are
   larger than the mail limit, in which case the ones that will not go are named before the press.
4. **He presses one button, which names where it goes:** "Send to <insurer> (<address>)". There is no second
   confirmation; the button is the confirmation.
5. **The server sends it**, from the company's address, with a copy to the company's own mailbox (so a human
   inbox has it and replies arrive there), and on acceptance writes the claim as sent: by whom, when, to which
   addresses, from which, the subject, and the list of attachments. The screen turns into the sent claim.
   If the mail server refuses, nothing is written as sent; the reason is shown in words ("The mail server refused
   the password" / "could not be reached") and the draft is kept as it was.

**C. Attention brings back an accident nobody has sent** (existing screen, one new kind).
1. For every Accident incident without a sent claim: one row, "Accident, <reg>, <driver>: insurer not told,
   <hours> left" for the people who may send. Its time runs from the accident's time as typed on the claim, or the
   incident's time if no claim has been opened.
2. Inside the window it ranks with today's work; once the window has passed it ranks with the things only the
   owner settles ("<hours> late"). Opening it opens B.
3. It leaves Attention when the claim is sent, or marked as told another way (D2), or when the incident is
   deleted.

**D. After sending** (the same claim, now sent).
1. He sees the record of the send (B5) and one field: **the insurer's claim number**, typed when the insurer
   replies by mail or phone. Writes it, with who and when.
2. **"Told the insurer another way"**: for an insurer who takes intimation only by phone or portal. He gives the
   way (phone, portal, agent) and any reference, and the claim is recorded as told, by him, then. This exists
   because "Nothing reaches an insurer without that press" must not turn into "an accident sits on Attention for
   ever because this insurer does not read email". Whether it is offered at all depends on the owner's answer
   about each insurer.

**E. Insurers** (owner, once per insurer, in Garage setup).
1. A short list: the insurer's name, claim address, any copy addresses (the agent), and the intimation window in
   hours. Per policy number, which insurer, set from the claim screen (B2) and seen here.

## 4. Screens

| Screen | The job it serves | Role | Must be on it | Must NOT be on it |
|---|---|---|---|---|
| **Log an incident** (v2 People, existing sheet, changed) | Record an accident against the driver and bus | Owner, supervisor (`logIncident`) | Kind, note, cost, photos (new), the bus written from his seat (new); after an Accident, "Prepare the insurance claim" | Any part of the claim; a send |
| **The claim, before sending** (new) | Check what the insurer will get and send it | Owner, supervisor: drafting on `logIncident`; the Send button on a new capability, `sendClaim`, held by owner and supervisor unless the owner says otherwise | Everything in B1, the stoppers and warnings in B2-B3, the one Send that names the address | Cost or money of any kind; the driver's score or penalty; links to photos; any other accident |
| **The claim, sent** (the same screen, after) | Know it went, and keep the insurer's claim number | Same as above | Who sent, when, to and from which address, what was attached; the claim number field; "Told the insurer another way" (only before a send) | A second Send (there is no re-send of an accepted mail in this feature); editing what was sent |
| **Attention** (existing, new kind) | Not let an accident pass its window untold | Holders of `sendClaim` | One row per untold accident, hours left or hours late | Accidents already told; the claim's content |
| **Insurers** (Garage setup on Me, existing block, new rows) | Tell the app where each insurer's claims go | Owner, supervisor (`garageSetup`, today's writers of the settings row); **inferred** that the supervisor should also edit it, owner to confirm | Name, claim address, copy addresses, window in hours; which policy numbers point at it | SMTP passwords or any server credential (those are env vars, set by whoever deploys) |

Deny by default: the claim screen declares `logIncident`; the Send declares `sendClaim`; a role that holds neither
(store, mechanic, driver, conductor, crew manager, office) never reaches either. The claim carries a driver's
licence and a policy number, so the claim record is also withheld from those roles by the server, not only by the
screen (DECISIONS: a field withheld by a screen's discipline is not withheld; HANDOVER §1).

## 5. Dropped

- **Fire-and-forget on logging.** Rejected on the owner's behalf: a mis-typed bus or a scratch logged as an
  accident would reach an insurer, and a sent mail cannot be unsent.
- **A re-send / follow-up mail.** One accepted intimation per accident. A second mail to an insurer about the same
  claim is a conversation, done from the company mailbox that holds the copy. Add it if the owner asks.
- **Reading the insurer's reply automatically.** Needs an inbox the server logs into; the claim number is typed.
- **Links to photos instead of attachments.** Public URLs (LIVE-ISSUES 7).
- **The RC.** The app holds no RC (five paper types, `DOC_TYPES`). Adding a sixth type changes what both apps show
  for papers and is its own change; until then the claim says "No RC is kept in the app". Owner question 4.
- **Insurer on the bus's Insurance paper.** Dropped by v1's paper writes (section 0 (c)).
- **Breakdowns as the source.** No driver on them, no accident type; an accident is an incident.
- **Building it in v1.** Section 0 (a).
- **Hindi in the mail.** The mail is English (inferred: what insurers read). The screens are bilingual as every v2
  screen.
- **Cost, score and penalty on the claim.** The insurer gets facts, not our internal figures; the incident's
  repair cost is our estimate and not for the insurer unless the owner says so.
- **A confirmation dialog after Send.** The button names the address; a second tap is a tap the paper method did
  not cost.

## 6. Edge cases that matter here

- **Offline.** The claim can be opened and filled on a phone with no signal (what is typed is kept); Send is a
  server act and says "Needs a connection" until there is one. It never queues a send to go later on its own: a
  mail that leaves when the phone finds signal three hours later, unseen, is fire-and-forget by another route.
- **Server not set up.** No SMTP credentials in the env: Send says "Email is not set up on the server" and the
  draft stays. "Told the insurer another way" still works. Health reports whether mail is configured (as it does
  for WhatsApp and R2), as a yes/no only.
- **Two people press Send at once.** One mail goes. The server takes the first and answers the second with "Sent
  by <name> at <time>". The same if one press is retried by a flaky connection.
- **The mail server accepted it but the insurer never got it** (bounce later). The app cannot know; the copy in the
  company mailbox is where a bounce lands. Said on the sent screen: "Sent means the mail server accepted it."
- **A photo still uploading** from the phone that took it: Send waits and says so (B2), because the server can only
  attach what it holds. An inline picture already inside the record (an upload that failed) is attached from the
  record.
- **The accident's incident is deleted after the claim was sent.** The sent claim stays: it is a record of what
  the company told a third party. Before sending, deleting the incident removes the draft and the Attention row.
- **The driver had no licence on file**, or the bus no Insurance paper: the first is said and does not stop the
  send; the second stops it (no policy number, no claim).
- **A role that must not see it.** Crew manager holds the licence but not `logIncident`, so does not see claims;
  office receives incidents today (inventory `02 §6` item 3) but must not receive claims.
- **The slowest machine in the office.** The claim screen reads one incident, one bus, one person and the settings
  row; it lists nothing fleet-wide. The attachments are sent by the server; the PC uploads nothing at Send.
- **Time on the server.** Fetching every attachment and handing them to the mail server happens inside one request
  on Vercel, which has a time limit. Not measured; stage 3 must measure a send with the largest real set of
  attachments before shipping (CLAUDE.md, "Measure before you claim").

## 7. How we will know it worked

- **Accidents told in time:** of Accident incidents logged in a month, how many have a claim sent or told within
  the insurer's window. Read from the claim records. Target: all of them.
- **Hours from accident to insurer told:** median and worst, per month.
- **Taps from the Attention row to sent:** 2 (open the row, press Send) when nothing is missing. Counted in the
  real browser check.
- **Claims sent from the app vs. told another way:** if "another way" is most of them, the mail is the wrong
  channel for this fleet's insurers and the owner should hear that.
- **Sends refused by the mail server in the first month:** expected near zero after setup; anything else is a
  credentials or limits problem to fix, not to retry.

---

## Owner must answer before UI/build

1. **Which insurers cover the fleet, and the claim-intimation email address for each?** (And any agent or broker to
   copy.) Without these nothing can be sent.
2. **Does each insurer accept intimation by email, or does it need its portal, toll-free number or the agent?** If
   any need the phone or portal, "Told the insurer another way" is built; if all take email, it is dropped.
3. **What is each insurer's intimation window?** (Inferred 24 to 48 hours.) It sets when Attention says "late".
4. **What documents does each insurer insist on in the first mail?** Policy copy, RC, driver's licence, FIR, photos,
   permit, fitness? The RC is not held in the app today; if it is required, adding RC as a sixth bus paper becomes
   part of this feature (and touches what v1 shows).
5. **Which address does the mail go out from?** A company mailbox (and on which provider: Gmail/Workspace,
   Zoho, the domain's host) that you set up with an app password, kept in the server's environment. Should every
   claim also copy that mailbox, or another (yours)?
6. **Who may press Send?** Proposed: owner and both supervisors. Owner only is one line different.
7. **May the driver's licence photo, and the incident note as written, go to the insurer as they are?** The note
   is what the supervisor typed for us, not for an outside party.
8. **Is v2 the right place now?** Built in v2, so sending needs `/v2` until cutover. If the office must send from
   the old app before then, that is a second build.

Inferred, not established, and marked where used: the 24-48 hour window, that both supervisors use `/v2` today, that
the supervisor should edit the insurer list, that insurers want English, and that the mail is accepted by email at
all.

## Answered on the owner's behalf (2026-12-05) — build to these

The requester asked for the build to go ahead without answering the list above. Each answer below is the safe
default; every one is a setting or a one-line change, so the owner can overturn it without a rebuild. None of them
hard-codes an insurer, an address or a credential.

1. **Insurers and addresses:** nothing is seeded. The insurer list (name, claim email, optional CC such as an agent
   or broker, intimation window) is edited by the owner/supervisor in the garage settings. Until an insurer with an
   address is chosen for the bus, Send is disabled and says why.
2. **Email or another way:** build "Told the insurer another way" (phone / portal / agent, with a reference
   field). It costs little and it is the only honest record when an insurer will not take mail.
3. **Window:** per insurer, default **48 hours** when not set.
4. **Documents:** attach what the app holds: damage photos, the Insurance paper's photo, the driver's licence
   photo when held (see 7). RC is **not** added as a sixth paper in this feature (it would change v1); the mail
   body asks the insurer to say if they need further documents. FIR is out of scope.
5. **From address:** the server's environment (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`,
   `CLAIM_MAIL_FROM`, optional `CLAIM_MAIL_CC`). With no SMTP configured, Send is refused with a plain message;
   the claim stays a draft. Every claim copies `CLAIM_MAIL_CC` when set.
6. **Who may send:** owner and supervisor (`sendClaim`).
7. **Licence photo and note:** the note is pre-filled from the incident but **editable on the claim screen** before
   send — what goes to the insurer is what the sender saw. The licence photo is a tick-box, **off by default**.
8. **Where:** v2 only.
