# Round 8: what the old app could do and the new one still cannot (UX, short)

The audit's round 8 order (`evidence/round8-check/ORDER.md`; REPORT.md group G rows 2, 4, 6, 7, 9, 11, 12, 13, 20,
D13, D14). Every item restores something the old app did, so the old app's behaviour is the requirement; where a
recorded decision says otherwise, it says so below. Items 1, 8, 9 and 10 change who is offered a control or where a
thing lives, so each has a section here first. The others (2 to 7, 11) are the old app's controls put back, and their
shape is in the UI spec (`round8-old-app-features-ui.md`).

## 1. The bus on a job card (G2)

**Who asked, and why.** The owner, 5 Oct: "by mistake the supervisor put the wrong bus". A card on the wrong bus puts
its parts, labour and outside work on the wrong bus's cost, and its history on the wrong bus's page.

**The old app.** Two ways, by the card's state (`actionsForJob`, app.js):
- A card that is **not signed off** (open, being worked, closed and waiting for sign-off): the owner and the supervisor
  change its bus in "Edit / reassign" (`sheetEditJob`, `saveEditJob`). It records no move.
- A card that **is signed off**: the owner alone, in "Change the bus" (`sheetChangeJobBus`, `saveJobBus`). The sheet
  asks "Why (optional)", and the card keeps the move (`busMoves[] {from, to, by, at, reason}`) and shows it: "Bus
  corrected from {bus} · who · when · why".

**The new app until now.** "Move to another bus": the owner only, a signed-off card only, no reason, and nothing draws
the moves. So the case he asked for, a fresh card on the wrong bus, can be put right by nobody.

**This round.** One control, "Change the bus", on the card's list of actions:
- **Not signed off:** offered to the owner and the supervisor.
- **Signed off:** offered to the owner alone, and the sheet asks why ("Why (optional)", as the old app's).
- **Both** record the move on the card, with whatever reason was given. This is one step past the old app, whose Edit
  sheet moved the bus without a word: the order asks that "the card shows its moves", and a move nobody can see is the
  mistake he asked about, made twice. The old app draws the same lines from the same field, so both apps show them.
- **The card shows its moves**, one line each under its bus: "Bus corrected from RJ14 PB 1234 · Supervisor · 29 Nov".
- Everything on the card moves with it: its parts, labour and outside work are counted on the bus it now names.
- **Measured, not guessed: a card with a gate pass out.** A pass's bus is frozen once made (`v2_outside.py`, `FROZEN`:
  its number, bus, registration, engine and chassis numbers). The card's move is not refused because of a pass, and
  the pass keeps the bus it was made for, as printed, because the paper that left the gate says that bus. The pass
  stays on the card (it is linked by the card, not by the bus), still counts for the card's close, and its returned
  cost still becomes the card's outside cost, now on the new bus. The sheet says so before the move: "This card has a
  gate pass for RJ14 PB 1234. The pass stays as it was printed." The slip on screen now shows the pass's own bus,
  number and plate together; before, it showed the card's new plate beside the old bus's engine and chassis numbers.
- **Who else.** The server also lets the store and a mechanic on the card's crew change an open card's bus (it has no
  rule for an open card). The app does not offer it to them, as the old app did not. Whether the server should refuse
  them is permission policy, the owner's call, and is not changed here.

This replaces the line on the Move button in `screens-work.md` (§ the job card's actions: "absent for everybody but
the owner; absent on an unverified card") and widens DECISIONS.md §23 ruling 2's `moveJobBus` (the owner alone, after
sign-off) with the case the owner asked for: before sign-off, the owner and the supervisor.

## 2. "Odometer not working" (G4): who can mark it, and what the others see

**The old app.** A tick, "Odometer not working on this bus", on the new job card and on the fuel form. Ticked, it
marks the bus (`odoBroken`, and on the job card's path the time, `odoBrokenAt`); unticked, it clears the mark. While a
bus is marked, a reading for it is not asked and not used. The tick comes up already ticked for a marked bus.

**The new app until now.** Five places read the mark; nothing sets it. And the job card said "Odometer is broken"
whenever its own reading was 0, which is also what the old app writes for a card made with no reading: a card for a bus
whose odometer works read "0 km · Odometer is broken".

**This round.**
- **The owner and the supervisor** get the tick on the new job card and on the fuel form, as in the old app, ticked
  already for a marked bus. Ticking it marks the bus with the time; unticking clears both. Both paths write the time
  (the old fuel form did not, so a bus marked there had no "since").
- **The store and the crew manager log fuel but may not write a bus** (the server refuses it: only the owner and the
  supervisor write a bus). The old app showed them the tick anyway, and the server threw their mark away while the
  fill saved. So they get no tick. They see the bus's state as it is: a marked bus asks no reading and says
  "Odometer broken since 12 Oct"; an unmarked bus asks the reading as before, with one line under it: "If this bus's
  odometer is not working, ask the supervisor to mark it."
- **The job card says "Odometer is broken" from the bus's mark, never from a reading of 0.** A 0 the old app wrote for
  a card made with no reading is no reading: the card shows the dash and "Not read", with the way to add one.

## 8. A new PIN for somebody else, and a new name on a login (G20)

**Who asked, and why.** The owner, 16 Sep, as the plan quotes him (`v2-ux.md`): "rename when the post changes, and
also New PIN, otherwise the leaver can still sign in." A store login handed from one storekeeper to the next keeps the
old storekeeper's name and PIN until somebody changes both.

**The old app.** On each row of its Staff sheet (every login, crew included): "Rename" for the owner and the supervisor
(the server refuses a supervisor renaming an owner), and "New PIN" for the owner on anybody but himself and for the
supervisor on the store, mechanics, drivers and conductors. The new PIN is made by the app (four random digits, never
an easy one) and shown once, in a box, to the person who pressed it. A second door, Crew logins & PINs, gave a driver
a new PIN, showed it in a passing note, and kept it in that phone's storage.

**The new app until now.** The Staff logins tab offers "Delete this login" to the owner and nothing else. Drivers and
conductors are not on it (Crew PINs makes PINs by bus, only for crew with no login yet). So a forgotten or leaked PIN
can be replaced by nobody, and a login keeps the name of whoever had the post first.

**This round.**
- **New PIN**, offered by the server's rule for PINs (`may_manage`): the owner on every login but his own; the
  supervisor on the store, mechanics, drivers and conductors. Never on one's own row: one's own PIN is changed in Me,
  typed twice, as now.
  - On the Staff logins tab, on each staff row it is offered for.
  - For a driver or a conductor, on their own page in People (the crew list), when they have a login. The Crew PINs
    tab stays what it is: PINs for a bus's crew who have none yet.
- **The new PIN is the old app's:** made by the app, four random digits that are never a run or one digit four times,
  sent to the server, and shown **once**, in a sheet, to the person who pressed it, with the old app's words: give it to
  them now, it is not saved on this phone, their old PIN no longer works. Closing the sheet removes it. It is not in a
  passing note (the old crew door's), not kept on the phone (the old crew door's), never logged, never put in a record
  or a note. The server signs that login out on every phone.
- **Before it is made,** a confirmation that names the person and the post: "Give Ramesh Kumar (Mechanic) a new PIN?
  Their current PIN stops working at once, and they are signed out on every phone."
- **Rename,** on the Staff logins tab, offered by the server's rule for names, which is not the PIN rule: the owner on
  every login, his own included; the supervisor on every login except an owner's. The sheet has the name box, filled
  with the name as it is, and the old app's line under it: "The PIN does not change. If this is a different person,
  give them a New PIN as well." Drivers and conductors are not on that tab, and their login is one person's own, so the
  post-change case does not arise for them; a new driver gets a new login from Crew PINs.
- **Both need the connection.** Offline, the row says so in place of the two controls, as Crew PINs already does.
- **Measured, not guessed: the server's two rules differ.** It lets a supervisor rename a supervisor's, a crew
  manager's or an office login (`/auth/users/rename` checks only "owner or supervisor; an owner's login only by an
  owner"), but give a new PIN only to the store, mechanics and crew. The app offers exactly what the server allows, as
  the order asks. Whether a supervisor should rename another supervisor's login is permission policy, the owner's call,
  and is not changed here.

## 9. The gate pass is the paper he specified, and every pass can be found again (D13, G7)

**Who asked, and why.** The owner's layout, 12 Sep: heading "Outside job — Mahalaxmi Travels", vendor name, date,
registration no., engine no., chassis no., unit serial no., unit name, remark, "Auth. Sig". The paper goes out of the
gate with the unit and comes back with it; the guard and the vendor read it, not the app.

**The old app.** The pass opened as that paper, each line labelled, the garage's name in the heading, a line to sign;
Print printed the paper and nothing else. A list of passes (at a vendor, out 14 days or more, back) with a search, and
every pass opened again from it.

**The new app until now.** The slip on screen draws icons where the vendor, the registration and the unit need words,
has no garage name, no date line and no line to sign. By its print rule, the sheet's title, the state and both buttons
would print with it. A pass made from Fuel & tyres → Pieces is shown once and can never be opened again; the job card
shows a card's newest three passes and not the rest; Attention's overdue unit opens the job card or Store without the
pass. There is no list of passes.

**This round.**
- **The paper is his layout,** in his order: "Outside job — {garage}", the pass number, then labelled lines: vendor name,
  date, registration no., engine no., chassis no., unit serial no., unit name, remark, and a ruled line "Auth. Sig". The
  garage's name is the garage's own (its settings record: the business name, else the garage's name; "Garage Saathi"
  when there is none), as the sign-in screen and Me already read it.
- **The line to sign is on the paper, and it is the only one.** The plan's "no signature box drawn on screen;
  signatures stay on paper" stands: nothing on the screen asks anybody to sign. The ruled line is part of the paper, to
  be signed in ink once printed, which is where he asked for it.
- **Only the paper prints:** the sheet's title, the state, who issued it and who took it back, what came back, the bill
  and the buttons are drawn under the paper on the screen and are not printed. Black on white whatever the screen's
  theme, as the old paper.
- **Every pass opens again from wherever its unit is shown:** the job card (all its passes: the newest three, and
  "Show all" for the rest, on the card), Fuel & tyres → Pieces (a unit at a vendor opens its pass), Store → Pieces (the
  history line of a pass opens it, for the logins that hold passes), Attention (an overdue unit opens its pass on Fuel &
  tyres → Gate passes), and the list. From each it prints again
  and, while out, is recorded back by whoever may (`gatePass`), as now.
- **One list of every pass: Fuel & tyres → "Gate passes",** a tab beside Pieces. The four logins that make passes (the
  owner, the supervisor, the store, the crew manager: `gatePass`) are exactly the four that have Fuel & tyres, so it is
  the one place all of them reach. At the top, three counts: at a vendor, out 14 days or more, back. Under them a search
  over every pass (the old app searched the returned ones only, and the plan called losing even that "a real loss"):
  vendor, unit, serial, registration or pass number. Then the passes at a vendor, longest out first, and the passes
  back, newest first. A row opens the paper.
- **The job card's passes still need `outsideJob`** (the owner and the supervisor) to be opened from the card, as now.
  In the list, the store and the crew manager see a whole bus's pass too: the server already lets them read and write
  every pass, and the paper is what the guard at the gate holds.

## 10. The supervisor's Today (the rest of D14)

**Who asked, and why.** The owner, 9 Nov: "make the supervisor do his work only what he was doing in v1". The tester's
supervisor saw his yard list as "Standing 940.6 h", and "What needs you" as one hundred papers that had run out, and
none of his garage work.

**The old app.** Time in the yard said days after two days (`timeAgo`). Its "Needs you now" was one row per kind with a
count, the work first (driver complaints, a bus at the gate, cards waiting for his sign-off, buses with no driver,
service due) and the papers after it, as one row.

**The new app until now.** Hours with one decimal, however long. "What needs you" is Attention's own list, first five
on a phone. Attention ranks in four bands: somebody standing still or unsafe; money leaving; a clock that ends in a fine
or a stopped bus (papers, and units 14 days or more at a vendor); work waiting on a person (sign-offs, breakdown
patterns, tonight's empty seats). Inside the clocks band the most overdue comes first. So a paper that ran out four
hundred days ago is above every sign-off and every empty seat tonight, and a hundred of them fill the card.

**This round.**
- **Standing time says days after two days:** "Standing 6.5 h" up to 48 hours, then "Standing 39 days", as Jobs and
  Store already say it.
- **Attention's order changes, in two ways, and "What needs you" with it** (it shows Attention's own list):
  - **Today's work before papers.** The band of work waiting on a person moves above the band of clocks. The bands are
    now: 1 somebody standing still or unsafe; 2 money leaving; **3 work waiting on a person** (cards waiting for a
    sign-off, a bus breaking down again and again, tonight's bus without its crew); **4 papers and units at a vendor**.
  - **How a paper long run out ranks:** inside the papers band, the date nearest to today comes first, on either side of
    today. A paper that ran out yesterday and one that runs out tomorrow come first; one that ran out a year ago comes
    last. A unit's date is the day it passed 14 days at the vendor. A paper long run out is either a bus off the road or
    a renewal nobody recorded; both are real, neither is today's, and it stays on the list until a new date is
    recorded. It is never hidden.
  - So for the tester's supervisor: his sign-offs and tonight's seats first, then the papers running out this week,
    then the hundred that ran out long ago.
- **What did not change.** What makes a row (a paper within 30 days of running out, or run out); who sees which kind;
  the first two bands. **Money still comes before work:** stock short at the count, parts off the book, challans and
  bills unpaid over 30 days. That order is the owner's band judgement for every login (`screens-shell.md` §3.3), and
  this round does not change it; for the supervisor, many old bills could still fill the phone's five rows ahead of his
  work. If he wants his work above money too, it is one number per kind, and his call.
- This replaces `screens-shell.md` §3.3's band order (3 and 4 swap) and its papers basis ("expired is negative, so most
  overdue first"), which the plan itself called "a judgement ... cheap to correct" (§ open questions, 2).
