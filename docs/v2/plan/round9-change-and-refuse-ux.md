# Round 9: records changed again, lists that go on, and what is refused (UX, short)

The audit's round 9 order (`evidence/round9-check/ORDER.md`; REPORT.md D8, D10, D15, D19, D20). Every item restores
what the old app does, so the old app is the specification; where a recorded decision says otherwise, it says so
below. The order asks for a note first on three things: who sees which field of a crew record (item 3), what "far" is
for an odometer reading (item 8), and where a gate decision is made (item 10). A fourth was decided by the audit on 29
Nov, and is written here too: what removing a bus's paper does (item 1). The shape of every item is in the UI spec
(`round9-change-and-refuse-ui.md`). The server is not changed in this round but in one rule, item 1's, for
`buses.docs` alone; the last section says where the server as it is stops an item short.

## 1. A bus's paper removed: what holds

**The decision.** The audit's, on 29 Nov, under the owner's "you decide what is right" of 24 Nov, and his to reverse:
remove is built, as a mark on the paper that holds.

**What the server did.** On every accepted write of a bus, its papers are the incoming list plus every stored paper
whose type and number the incoming list does not have; for two copies of one paper, the incoming copy wins. So a paper
left out of a write comes back: a removal on one phone was undone by the next write of that bus from any device that
still held the paper (a phone that had not pulled yet, the old app), and the old app's own "Remove document" has been
undone that way since 4 Nov.

**This round, as behaviour.**
- **A removal holds.** After a paper is removed on one device, no later write of that bus by any device, a stale one
  or the old app included, brings it back. The one exception is somebody adding that paper again on purpose.
- **Nothing is destroyed.** The removed paper stays on the bus's record, marked, with who removed it and when. The bus's
  page shows removed papers when asked ("Removed papers").
- **Every reader treats a removed paper as not there:** the bus's page and its badge, the paper in force for its type,
  the bus's "needs" list, Attention and its counts, and the server's own answer about a bus's papers (the agent's
  `agent_doc`, the only reader of `buses.docs` on the server).
- **The old app** knows nothing of the mark: it goes on listing a removed paper, and its own "Remove document" still
  comes back, as before. Its change to a paper (a new date on the same number) holds as before, unless that paper is
  removed: the old app cannot bring back a paper the new app removed.

**How, on the server, for `buses.docs` only.** Each paper may carry a counter (`ver`, missing counts as 0) and a mark
(`removedAt`, `removedBy`). Removing a paper and adding it again each raise its counter by one. For two copies of one
paper (the same type and number): when their counters differ and either copy is marked removed, the higher counter
wins; otherwise the incoming copy wins, as today. Whichever wins keeps the higher of the two counters, so a counter
never goes back. No clock decides anything. A paper only one side has is kept, as today, so two people adding two
papers at once both keep theirs.

Why not "the higher counter always wins": the old app writes a paper it changed as a new object, with no counter; a
paper removed and added again in the new app carries one, so every later change of it in the old app would be thrown
away without a word. With the counter deciding only where a removal is involved, the old app's changes hold as they
do today.

**What is checked** (each broken once): removed on phone A, then a stale phone B writes that bus (its odometer):
still removed; the old app, signed in, writes that bus: still removed; added again on purpose: back, once; two
different papers added on two phones at once: both there; Attention's count falls by one on a removal, and the
server's own answer about the bus's papers leaves it out.

## 3. A crew member's record: who sees which field

**The old app.** Edit, archive, restore, a document with its number and expiry, and the full joining form, for the
three logins that manage drivers (owner, supervisor, crew manager). Salary is drawn and asked only for the two money
logins (owner, supervisor).

**What the server sends** (v2_perms, the PII roles): the owner, the supervisor and the crew manager receive every crew
record whole, salary and every document number included; a crew member's own device receives his own record whole;
every other login receives other people's records without the private fields (salary, documents, Aadhaar, phones
beyond the work number, emergency contact, reference, address, date of birth).

**This round.** Edit, archive and restore, and the joining form with the old app's fields, for the owner, the
supervisor and the crew manager (the logins the server lets write a crew record):

| Field | Owner | Supervisor | Crew manager | Anyone else |
|---|---|---|---|---|
| Name, role, bus, phone, joining date | sees, edits | sees, edits | sees, edits | sees what is sent: name, role, bus |
| Alternate phone, address, date of birth, blood group, emergency contact, reference | sees, edits | sees, edits | sees, edits | not drawn (not sent) |
| Licence number and expiry; other documents' numbers and expiry | sees, edits | sees, edits | sees, edits | not drawn (not sent) |
| Aadhaar number | masked until "Show full number"; edits | the same | masked and edits; not shown whole (the old app lets the crew manager, v2 does not: the open owner question, unchanged here) | not drawn |
| Monthly salary | sees, edits | sees, edits | **not drawn** (it is sent, but both apps keep salary to the money logins; on a crew manager's phone the hiding is on screen only, and the note says so) | not drawn |

- A field a login is not sent is not drawn for it, and an edit never writes it: the edit writes back the record as it
  was read, with only the fields the sheet drew changed.
- Archive asks first when he has open work (as the old app); restore puts him back in his seat and says, before it
  does, who it takes the seat from (the old app did it silently).
- A document takes its number and expiry with or without a new photo when it already has one (the old app demanded a
  photo even to type an expiry; the order asks for "a document's number and expiry").

## 8. An odometer reading far above the last one: what "far" is

**The old app** asks once about a reading lower than the last fill's ("tap Save again") and questions nothing above.
**The new app** refuses lower readings at the fuel form and the job card, checks nothing at Jobs -> New job card, and
questions nothing above anywhere. The testers saw one wrong entry, lakhs of km too high, move the fleet's cost per km
from Rs 50.1 to Rs 10.1, and the server keeps the larger reading for good.

**"Far" is more than 1,600 km for each day since the last reading** (the day of the last reading counts as day one;
with no day for the last reading, more than 1,600 km). Why 1,600: it is the server's own limit for a WhatsApp reading
(`ODO_MAX_DAILY_KM`, whose comment says long-haul night runs are about 550 km), so the two apps' doubt and the
server's agree; the real-shaped fills run about 240 km a day; a typing slip that adds a digit is ten times the
reading, far past it. A bus that really ran more than 1,600 km in a day is asked once, and saved on "Save it".

- **Asked once, before it is saved,** in words that give both readings and the day of the last: "This reading,
  1,95,240 km, is 1,80,000 km more than the last one, 15,240 km on 26 Nov. Save it anyway?" -- Save it, or Change it.
- **The same check** at the fuel form (and its fit and remove sheets), Jobs -> New job card, the job card's odometer
  sheet, and Buses -> Make a job and Log service. Going backwards stays refused where it is refused today, and the
  new-job sheet refuses it too.
- **Not done:** a wrong reading the server already holds cannot be lowered (the order puts it to the owner).

## 10. A failed gate check: where the decision is made

**Recorded decision.** DECISIONS.md §15 puts "the hold decision" on the Gate round (#13). The plan (`screens-work.md`
899-902) says the decision is "not on this screen" but an Attention row; the plan is changed to the decision, as the
order says a recorded decision wins.

**This round.** Go or Hold, each with a reason, on the Gate round's panel for that check, for a login that holds
`gateDecide` (the owner and the supervisor), only while the check is waiting, and never for the person who ran it (who
is told who decides, as today). Attention's row opens the Gate round on that bus's check -- the panel open, even when
the check is not tonight's (the board lists tonight's buses, §8; a waiting check from an earlier night is reached from
Attention only). The server already holds every rule (who, waiting only, not the runner, a reason) and stamps who and
when; the old app shows the bus held or let go.

## Where the server as it is stops an item short

- **Item 1, papers, renewed under a new number.** The server keeps a bus's papers by type and number, so a renewal
  under a new number (a new policy, a new PUC) leaves the old paper on the record. The new app therefore reads, for
  each type, the paper that runs out last (a removed one skipped), so a renewal under any number shows its new date
  and leaves Attention's count; the old app goes on showing the old paper "EXPIRED" beside the new one, as after its
  own renewals.
- **Item 4, hours.** The server keeps the larger of two hours for one card. Lowering hours is not offered; the sheet
  says the hours can only be raised, and why, and round 6's close sheet stops at the card's hours the same way.
- **Item 8.** A wrong high reading cannot be lowered (above).
- **Item 11, the seat.** A driver is sent only his own crew record, so the seat his record names is shown, with his
  bus.
