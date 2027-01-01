# Crew hazri: who worked last night, who did not come, and the month for salary (UX)

Slug: `crew-hazri`. Stage 1 of the pipeline (`docs/v2/PIPELINE.md`). Saathi Next only (`next/`, the app at `/`).
UI spec, to be written: `crew-hazri-ui.md`. Code read on 26 Dec 2026 from the working tree, and read again the same day
against two critiques. What changed and what was refused is in §11.

**The ask** (the owner, 26 Dec 2026): *"let me know when you complete a driver attendance process. which is powerful
and should be easy and makes sense. if you want pair whatsapp if you want."*

It keeps the rules of `saathi-next-ux.md` (one place, one question; detail is a sheet; no role has more than four
tabs; Hindi is first-class; no explanatory prose) and adds no tab for anybody. Garage staff (mechanics, the store,
supervisors, the office) keep today's selfie check-in exactly as it is. This is about drivers and conductors.

The feature is called **Hazri / हाज़िरी**: the word the thread lead says staff use, and the one the app's Hindi already
uses for attendance (`next/screens/me.js` `meAttendance`, `next/screens/profile.js` `pfAttendance`).

**Before stage 2 starts:** §8 Q11 (are buses running back from the far city on the night list?) must be answered.
It decides whether "the board proposes, people fix the exceptions" holds for half the fleet or turns into dozens of
hand marks a night. §10 names the read-only check that answers it from data the server already has.

---

## 0. What checking the thread lead's notes against the code changed

The lead's direction holds in its shape: one mark per person per night, proposed from what already happened, with a
person touching only what is wrong. These points move it.

1. **A gate check says when a bus went out, not who drove it.** The server refuses a gate check whose driver is not
   crewed to that bus (`sync_server.py:4066-4073`), and the gate sheet starts with Driver 1 already chosen
   (`next/screens/tonight.js:740`). So a gate check can only name somebody the board already had on that bus, and it
   often names him because nobody changed the default. Nothing compares its photograph with anyone (§5 row 13), and
   offline a gate round cannot start a check at all (`DECISIONS.md` §22). The hazri uses a gate check for two
   things: the moment the bus's crew are read off the board, and a photograph a person can look at. It never makes a
   man On duty because the check names him.
2. **The crew manager has no Inbox in Saathi Next.** His tabs are Tonight, Diesel, People, Reviews
   (`next/app.js:68`). Open items reach him on Tonight. The Inbox row goes to the owner and the supervisors.
3. **Tonight, tonight's list and the gate check all change date at midnight IST.** `rows()` and the list sheet read
   `dayKey(now)` (`tonight.js:292`, `:611`); a gate check files itself under the calendar day it started (`:270`);
   `currentCheck` counts any check from the last 20 hours as tonight's (`:209`). At 00:30 Tonight shows the next
   date's list, unset, with no seat to change. A bus ticked then lands on the next night's list. A check made at
   01:00 shows as checked out until 21:00 the next evening. The hazri night (§3.0) is therefore one boundary that
   all of them move to, not a second date beside them.
4. **A seat stays until somebody moves it, and replacing a man does not move him.** A seat is the crew record's
   `busId` and `driverSlot` (`v2/seats.js`), not a roster for one night. Putting a man on a seat somebody holds
   leaves the holder on the bus: the lower record id keeps the seat, the other goes to Driver 2 or, if both are
   filled, to an overflow (`tonight.js` `fillSeat`, `seats.js` header). Tonight never draws the overflow and counts
   the man in it as free (`tonight.js` `cardHtml`, `:326`, `freeList`). The manual's own workaround is
   `inventory/05` §4 row 26.
5. **The duty log cannot say who sat where on a night.** It records driver or conductor, never which of the two
   driver seats (`duty.js` `dutyRow`; `next/sheets/whowas.js` header). Its starting rows are written only by v1, on a
   manager's phone synced in the last two minutes (`app.js:1822-1837`). v1's route import seated crew with no row
   (`app.js:6955`). And its times are the phone's clock, which the server takes back to any past time
   (`sync_server.py:2760-2762`). The hazri reads the board itself, as the server holds it (§3.1).
6. **No manager can write a crew member's `attendance`.** The server sets `userId` from the token
   (`sync_server.py:2827-2830`). Marks are a record of their own.
7. **Today only the owner and the supervisors receive other people's check-ins** (`v2_perms.py`
   `OWN_ROWS_ONLY["attendance"]`, ALL_ROLES minus MANAGERS). Counting a crew member's selfie would send crew
   check-ins to the crew manager's phone: the owner's question (§8 Q6), not built by default.
8. **The crew manager cannot see bus timing** (`bus-timing-ux.md` "Owner's questions" (b), `v2/caps.js`
   `busTiming`). A departure time on the hazri would show to two of the three people who use it. Dropped (§5).
9. **Drivers and conductors have logins but do not use them** (`DECISIONS.md` §7), and their phones are sent none
   of what a night is made from: the duty log, the night list and gate checks reach the owner, the supervisors and
   the crew manager only (`v2_perms.py:100-102`). The manager's evening is the flow that has to work.
10. **Two places already answer "did he come?" wrongly for crew.** The person sheet's "Last 90 days: Days in" counts
    selfies, and the crew score's attendance part is lateness against the garage's opening time
    (`next/screens/fleet.js` `scores()`, 570-607, 1435-1440). For the crew manager and the office it reads "—" for
    every person (point 7).
11. **The capability table is shared with v2.** Next reads `v2/caps.js` `PERMS`; Next-only capabilities are a row
    there and listed in `RETIRED` for v2 (`busTiming`, `markPaid`). Hazri does the same.
12. **The export pattern is v1's crew-bank CSV** (`app.js:11889-11915`; `inventory/01` §4.6 `crewbank`).
13. **Some conductor logins belong to a bus, and they are linked to a crew record.** v1 makes `u-cond-<reg>` for a
    bus's conductor (`app.js:11017`), and its conductor backfill writes that login onto the record `con-<reg>`
    (`app.js:11929-11935`). Logins follow the post (`inventory/05` §4 row 27), so after the conductor changes,
    whoever signs in is linked to the record of the man before him. `inventory/05` §7 Q14 asks whether a login
    should follow the post or the person. UNKNOWN: how many `con-<reg>` records carry a `u-cond-*` login.
14. **A driver's number may be the bus's number.** The route import gave the bus's one contact number to Driver 1
    (`app.js:6955`) and the conductor backfill gave the same number to the conductor (`app.js:11935`). On every bus
    imported with a number, the two share it.
15. **The crew bank may hold records for garage staff** (`v2-contract.md` §12; a record with no `crewRole` counts as
    a driver, `seats.js`). Hazri leaves them out. UNKNOWN: how many.
16. **Crew records carry a monthly salary** (`salaryMonthly`, set at `app.js:10995` and in Next's crew edit sheet),
    and trips carry an allowance (`app.js:10898-10900`). So pay is at least partly monthly. How an absent night
    changes it is UNKNOWN (§1).

---

## 1. The job

**The crew manager (Mohan ji, as the thread lead names him; `inventory/02` §crewmanager names nobody)** is at the
diesel pump or at his desk with his phone (`inventory/05` §2.3: "usually the one standing at the pump") while the
night's buses go out. His evening is the duty board: every bus that runs tonight needs a driver and a conductor, and
when a man on the board does not come, he takes him off the seat or puts somebody free on it (§2.3 job 1, `tonight.js`
seat picker). That moment is the only time anybody knows who did not come. By the 1st of the month nobody does, and
nothing in any app keeps it (§2 below). He wants a normal night to cost him nothing extra, and each thing he knows is
wrong to cost one tap at the moment he knows it. **The owner** has the second moment: the 1st of the month, at his
desk, working out drivers' and conductors' pay. The crew bank was seeded with 107 drivers and 57 conductors
(`inventory/03` row 8; the sources disagree, `inventory/05` §6 C6). He needs each person's duty nights, leave and
absences for the month, settled, and not moving because somebody changed the duty board later. **The driver or
conductor** has the third: before salary day he asks what he was marked, and is answered from the same record.

UNKNOWN, for the owner and the crew manager:
- Is crew attendance kept on paper today? Who keeps it, and is it what salary is worked out from? (`inventory/05` §7
  Q8 asks "is the attendance record what decides it?" and has no answer.)
- How does an absent night or a leave night change a monthly salary (point 16)? Is a night a man came and got no bus
  paid differently from a night off? (§8 Q13.)
- At about what time has the last bus of the night left? (§8 Q10.)

---

## 2. What they do today

Tap counts are read from the code. None was timed on a device.

| Job | Who | In Saathi Next today | Cost now |
|---|---|---|---|
| Know who worked last night, every bus | Crew manager (`inventory/05` §2.3 job 6), owner | Tonight shows only the current calendar night (§0 point 3). The only way to an earlier night is "Who was on a bus that day", one bus at a time (`next/sheets/whowas.js`; `saathi-next-parity-ux.md` P4) | About 4 taps and typing a bus number, per bus, per night. Nobody does it |
| Record that a man did not come | Crew manager | Nothing records it. Taking him off writes the same duty-log row as moving him (`tonight.js` `emptySeat`). Putting somebody on his seat leaves him on the bus (§0 point 4) | 2 taps either way. The absence is lost, and after a replacement he still looks seated |
| Count a person's nights for a month, for salary | Owner | Not served (`inventory/05` §5 "Crew pay: Not served") | No path in any app |
| Check in, if he has a login | Driver, conductor | Me: Check in, selfie, location (`profile.js` `begin`). Marked late against the garage's opening time (`next/sheets/setup.js` `lateCutoff`) | About 5 taps. Most crew never do it (`DECISIONS.md` §7) |
| See how often a person comes | Owner, supervisor, crew manager, office | Person sheet, "Last 90 days: Days in" (`fleet.js:1435-1440`) | 2 to 3 taps. "—" for crew who never check in, and for everyone when read by the crew manager or the office |

Screens that serve crew hazri today: **none**. The paper, if there is one, is UNKNOWN (§1).

---

## 3. The flow

### 3.0 Words used below

- **A night** is named by the evening it begins and runs from 06:00 IST to 06:00 IST the next morning (§8 Q10). A
  bus that leaves at 01:30 on the 27th leaves on the night of the 26th. Tonight, tonight's list, the Inbox's empty
  seats and the gate check all use this night: until 06:00 Tonight keeps showing the evening's list and board, and a
  bus ticked at 00:30 goes on the evening's list. Which night a gate check belongs to is taken from the server's
  clock, never a phone's. A mark names its night because the person chose it on the screen.
- **The marks**: **On duty** (with the bus and the seat), **Off**, **Leave**, **Absent**. One mark per person per
  night. Nothing else is counted: no hours, no lateness. (No Standby in this build, §8 Q13.)
- **On the hazri**: every crew-bank record that is a driver or a conductor, active when the night ends, and not
  linked to a garage login (§0 point 15). This set of people is stored with the night when it ends. Bringing
  somebody back or changing his joining date later does not add him to nights that have ended.
- **The night ends** at 06:00. Each person's mark is stored as it stands then. It is worked out once, from
  everything that reached the server, so every phone then shows the same night. After that, nothing that happens to
  the board, the list or the gate changes a stored mark. Only a person's mark does, with a reason (§3.6). There is no
  confirm step.

### 3.1 How the app proposes a night

Nobody marks 164 people. For each person on the hazri, the app proposes one mark:

1. **Somebody marked him for this night** (leave marked ahead included): that mark. If two people marked him
   differently, he is an item to settle (below).
2. **He sat on a bus on the night's list**, in the seat of Driver 1, Driver 2 or the conductor: On duty, on that bus
   and seat. Where he sat is read off the board as the server holds it, by the server's clock: one bus's seats when
   its gate check reaches the server, and every bus's seats when the night ends. If a bus he sat on went through the
   gate (released or approved), that reading counts. Otherwise the reading at the night's end counts. The mark
   rests on the board, read at that time.
3. **Otherwise**: Off.

A man in a bus's overflow (a third driver, a second conductor) is not seated by rule 2. He is an item.

A night whose list was never set ("nobody has decided", which `v2/night.js` keeps apart from "no buses run") cannot
use rule 2. It asks one thing first: which of the buses that had crew on the board ran. Every such bus is ticked to
begin with, as the night list is. When no bus had crew on the board, there is nothing to ask, and it asks nothing.

**What is put in front of them to settle.** Each item has its answers, the proposed one first, and is settled with
one tap. An item still open when the night ends keeps its proposed answer for now. It stays on Tonight and in the
Inbox (§3.5) until somebody answers it, and the month cannot close while it is open.

| Item | Answers, proposed first |
|---|---|
| He is marked Absent or Leave, but he sat on a bus on the list when it was read | The mark · On duty on that bus |
| He sat on two buses that both went through the gate | The later · the earlier |
| He sat in a bus's overflow | Off · On duty on that bus |
| A bus on the list had nobody seated at the night's end and no gate check | It did not run · choose who was on it |
| A bus's gate check held it, and nothing let it go | It went later (those on it at the night's end On duty) · it did not go (they are Off) |
| A gate check let a bus go that is not on the night's list | It ran (those on it when it was read On duty) · it did not run |
| Two people marked him differently | The one made later · the other (each with who, when it was made, and when it reached the server) |
| A mark reached the server after the night ended and differs from what was stored | What was stored · the one that arrived |

Buses on the list that never went through the gate, and buses that ran with an empty seat, are shown as counts. They
are not items: the board can still be right about who was on them.

### 3.2 The evening (crew manager; the supervisor on shift does the same)

1. **Tonight, as he opens it every evening.** Besides the board, Tonight says how many items are open: on an earlier
   night first, oldest first, else tonight's so far. *Writes nothing.*
2. **A no-show is recorded at the board** (§3.3). That is the main way a mark is made.
3. **He opens the night when he wants (1 tap).** He sees the night's date and weekday, the items, how many people are
   under each mark, and then everybody under his mark: the On duty people with their bus and seat and what the mark
   rests on (the board read at the gate at 21:05, the board at the night's end, or the name of whoever marked him);
   then Leave, Absent and Off. Search finds a name. *Writes nothing.*
4. **He settles each item (1 tap each).** *Writes a mark for that person and night: the mark, the bus and seat when
   On duty, who made it, when it was made and when it reached the server.*
5. **He fixes what he knows is wrong (2 taps each).** He opens a person and picks another mark: a conductor who asked
   for the night off becomes Leave. Leave asks "until when?" and is tonight only unless he picks a later night
   (§3.4). Before the night ends no reason is asked. *Writes a mark.*

**A night with nothing wrong costs 0 taps.** Each thing wrong costs 1 or 2. Every mark is saved as it is made.

### 3.3 A no-show caught on the board (whoever holds `assignDriver` and `hazri`: the crew manager, a supervisor, the owner)

This is where a no-show is first known, so this is where it is recorded. Both of today's ways of replacing a man now
ask the same question, only for a bus on tonight's list.

1. He taps the seat. Either he picks a free name for it (as today), or he taps "Take Ramesh off this seat" (as today).
2. **New: "Why is Ramesh leaving the seat?"** Three answers: **Did not come** (Absent), **On leave** (Leave, tonight
   only), **Only moving him** (no mark). 1 tap. *Writes the seat change and, for the first two answers, a mark for
   tonight.* When a free name was picked, Ramesh is now taken off the seat before the new man is put on it, so he
   is no longer left on the bus as Driver 2 or in the overflow.
3. The replacement is seated, so he is proposed On duty with nobody marking him.

**Replacing or taking off a man costs 3 taps instead of 2, and the absence is on record with no other step.** The
quick way and the honest way are now the same way.

**He came after all.** Seating a man who holds an Absent or Leave mark for tonight writes On duty for him, by
whoever seated him. The earlier mark stays in that night's history. No extra tap.

From the person's night (§3.2 step 5), marking a seated man Absent or Leave for tonight also offers "Put somebody on
his seat", which opens the seat picker on his seat. For a night that has ended there is no seat to change. The
replacement gets his own mark (On duty, that bus) from his own row.

### 3.4 Leave for coming nights (crew manager)

A driver asks for three nights off. (UNKNOWN: how crew ask for leave today. The thread lead says they phone the crew
manager; nothing in the inventory says.) The crew manager opens tonight's hazri and the driver (2 taps), then picks
Leave and "until 29 Dec" (2 taps). *Writes a Leave mark for each of those nights.* The board is not changed. Each of
those nights on which he still sits on a bus on the list is an item, with Leave proposed first (1 tap), until
somebody puts another man on his seat or takes him off it (§3.3). A seat freed for leave stays free until somebody
puts him back, as the board works today.

### 3.5 Next morning: items left open

1. **From 09:00 IST the morning after** (§8 Q12), a night that ended with items open is a row in the **Inbox of the
   owner and the supervisors**: "Hazri: 3 to settle", with the night, opening the oldest. The **crew manager** sees
   the same on Tonight. A night with nothing open makes no row.
2. The row cannot be put away. It goes when the items are settled.
3. Whoever opens it settles as in §3.2.

### 3.6 A change after the night ended (any of the three; in a closed month, the owner alone)

1. From the night, or from a person's month (§3.7), he opens the person's night. He sees the mark, what it rested on,
   the photograph from his bus's gate check (when there was one) beside the crew bank's own photograph of him (when
   there is one), and every mark made for this night with who, when and why.
2. He picks another mark and gives a reason, a few words. 2 taps and the reason. *Writes the new mark with his name,
   the time and the reason. The stored mark it replaces stays in that night's history. The owner's change log gets a
   line* (`next/sheets/changelog.js`, the owner's alone). Answering an item is not a change and asks no reason, but for
   one: a supervisor or the crew manager who takes a late mark he made himself gives a reason, as for a change (decided
   28 Dec; keeping the stored mark, another's late mark and the owner need none).

### 3.7 The month (the owner at month end; the crew manager and the supervisors any time)

1. **Hazri for the month.** The owner reaches it from Fleet, People (2 to 3 taps); the crew manager and the
   supervisors from People, and from tonight's hazri. They see the month: every person on the hazri that month, with
   each night's mark and his totals (duty nights, off, leave, absent). They also see which nights still have items
   open and whether the month is closed. Search finds a name. *Writes nothing.*
2. **A person's month (1 tap on a person).** Each night with its mark and bus, his totals, nights with an open item
   shown as such. A night opens the person's night (§3.6).
3. **Close the month (owner only, 1 tap and one question).** Offered only when every night of the month has ended
   and no item is open. Until then it says how many items are open and opens the first. *Writes the month as closed,
   by the owner, at that time.* After this, only the owner changes a mark in that month, always with a reason.
4. **Download (1 tap).** A file for the month that opens in Excel: one line per person, his name, driver or
   conductor, each night's letter, his totals, and at the top whether the month is closed and by whom, or that it is
   not closed and may still change. English, as v1's crew-bank file is (§0 point 12). No phone number, Aadhaar or
   salary is in it.
5. **Send on WhatsApp (1 tap, then Send inside WhatsApp)**, for when a crew member asks. Offered only for a closed
   month, and only when his number belongs to him alone (§6). It opens WhatsApp on this phone or computer, to his
   number, with his month already typed: the month, his totals, the dates of nights that were not On duty, and
   "closed on <date> by <name>". *Writes nothing; the app does not know whether it was sent.*

The owner's month end: about 6 taps from Fleet to a closed month and a downloaded file.

### 3.8 Call a person who has not come (crew manager, supervisor, owner)

In the person's night, when his number belongs to him alone: **Call** opens the phone's dialler (as
`next/sheets/suppliers.js` does). 1 tap. *Writes nothing.*

---

## 4. Screens

Capabilities, both new (§10): **`hazri`** (owner, supervisor, crewmanager): read the hazri, mark, settle.
**`hazriClose`** (owner): close a month, and change a month that is closed. A piece below that names no capability is
drawn for nobody.

| Screen | The job it serves | Role | What must be on it | What must NOT be on it |
|---|---|---|---|---|
| **The night** ("Who worked that night?") · `hazri` | See a night and settle its items | Crew manager in the evening, the supervisor on shift, the owner from the Inbox | The night's date and weekday, named by its evening; ended or not; the items, each with its answers, proposed first; how many under each mark; every person under his mark, On duty with bus, seat and what it rests on (the board and when it was read, or who marked him); the counts of buses on the list with no gate check and with an empty seat; search | A confirm step; money or salary; phone numbers written out; departure times; lateness; garage staff; reviews or scores; other nights' marks; selfie check-ins (§8 Q6) |
| **A person's night** ("Why is this his mark?") · `hazri` | See what a mark rests on; change it; reach him | The same three | Person, night, mark; bus and seat; what the board said and when it was read; the gate check's photograph and time beside his crew-bank photograph; every mark made for this night with who, when it was made, when it reached the server, and why; the four marks; "until when" for Leave; a reason once the night has ended; tonight, for a seated man, put somebody on his seat; Call when the number is his alone | Salary; documents; reviews; anybody else's photograph; WhatsApp; any change in a closed month for anyone but the owner |
| **Hazri for the month** ("How many nights did each person do?") · `hazri`, close needs `hazriClose` | Count for salary; close; download | Owner (closes), crew manager and supervisors (read, change open months) | The month; every person on the hazri in it, each night's mark and his totals per mark; the nights with items open, by date; closed or not, by whom and when; Close the month; Download; search | Money, salary, phone numbers, Aadhaar; garage staff; people not on the hazri that month; the change log |
| **A person's month** ("What did he do each night?") · `hazri` | One person's month; answer him when he asks | The same three | Each night with mark and bus; totals; nights with an open item shown as such; the month before and after; Send on WhatsApp for a closed month when the number is his alone, else the name of whoever shares the number | Anybody else; the reasons managers typed (they are in a person's night) |
| *On the seat picker:* "Why is he leaving the seat?" · `hazri` | Record a no-show the moment it is known | Holders of `assignDriver` and `hazri` (the same three) | Did not come, On leave, Only moving him; asked when a man is taken off and when somebody is put on his seat; only for a bus on tonight's list | A reason field; "until when" (that is in a person's night) |
| *Tonight itself:* the night it shows | Keep the evening's board in reach after midnight | Crew manager, supervisor, owner | Until 06:00, the evening's list, board and gate checks, and its date | A second date beside it |
| *On Tonight:* where the hazri stands · `hazri` | Not let an item go unanswered | Crew manager, supervisor | Open items on an earlier night, oldest first; else tonight's open items | Totals; anything about a month |
| *In the Inbox:* "Hazri: N to settle" · `hazri` | Not let an item go unanswered | Owner, supervisor | The night, or how many nights; opens the oldest; only while an item is open | A way to put it away |
| *On People:* Hazri for the month · `hazri` | Reach the month | Owner and supervisor (Fleet, People), crew manager (People) | This month's open items, as a number | Anything for the office |
| *On the person sheet:* duty nights · `hazri` | Answer "does he come?" with the hazri | The same three | His duty nights this month so far, opening his month. "Days in" from selfies is no longer drawn for a crew member | For anyone without `hazri`, nothing: the row is not drawn |

Four new sheets. Five additions to screens that exist, and Tonight's night boundary. No tab.

---

## 5. Dropped

| # | What | Why |
|---|---|---|
| 1 | **"Your hazri" on the crew's own Me** | Crew do not sign in (`DECISIONS.md` §7), and their phones receive none of what a night is made from (§0 point 9). It would need its own server path for few readers. A per-bus conductor login would show the month of the man before him (§0 point 13). Crew ask, and are answered from the month (§3.7 step 5). The owner's question, §8 Q3 |
| 2 | **A confirm step for each night** | It would cost 2 taps on every clean night and could be done by somebody who saw nothing of the night. Everything that arrived after it would have needed a second queue. The night ends by itself and stores what it has; the items are the only human queue, and the owner closing the month is the one sign-off |
| 3 | **Standby** (came, no bus) | It must be marked by hand for each spare, at the pump, at the busiest moment, so it would be skipped and read Off anyway. Pay is at least partly a monthly salary (§0 point 16). The owner's question, §8 Q13 |
| 4 | **Lateness for crew** | No reporting time per bus is known. The late time is the garage's morning time (`setup.js` `lateCutoff`, 09:30 when none is set), compared by time of day (`profile.js` `isLate`). It means nothing for a night crew |
| 5 | **A departure time on the hazri** (the lead's "information only") | The crew manager does not see bus timing (§0 point 8), and the time answers no question on a screen about who worked |
| 6 | **A crew member's own check-in as evidence** | It would send crew check-ins to the crew manager's phone, which today receives only his own (`v2_perms.py` `OWN_ROWS_ONLY`), to serve the few crew who sign in. The owner's question, §8 Q6 |
| 7 | **"Days in" from selfies on a crew member's person sheet** | Two answers to one question. It reads "—" for the crew manager and the office for every person (§0 point 10). Duty nights replace it for those who hold `hazri`; for the office, which only ever saw "—", nothing replaces it |
| 8 | **The gate check as evidence of who drove** | It names a default, and only from the board (§0 point 1). Its photograph is shown for a person to look at |
| 9 | **The duty log as the board's history** | It lacks the seat, misses people, and takes the phone's clock (§0 point 5). The server reads the board itself |
| 10 | **Asking for leave from Me, and approving it** | A new kind of record with its own server rule, a sheet on Me, a place for the crew manager to answer though he has no Inbox, a notice back, and about 30 more strings in two languages. Reach: only crew who sign in. §3.4 records it in 4 taps. §8 Q7 |
| 11 | **Any approval step for leave** | Whoever marks Leave records it, and his name is on the mark. A change after the night has ended also reaches the owner's change log |
| 12 | **Changing the board from a past night** | The board is for the night still to come. A past night is put right through its marks |
| 13 | **Matching the gate photograph to the person's face** | No face matching is built. Imported crew records start with no photograph (`app.js:6955`, `:11935`) |
| 14 | **Re-opening an ended night; re-opening a closed month for others** | An ended night changes mark by mark, each with a name and a reason. A closed month changes by the owner alone |
| 15 | **Filling in nights from before the hazri began** | Nobody can say who did not come on a night nobody recorded. Those nights read "not recorded", never Absent |
| 16 | **Hours, check-out times, half nights** | One mark per night. A night duty ends in another city; an hour count would be invented |
| 17 | **Salary amounts, deductions, any rupee figure** | The hazri counts nights. What a night is worth is the owner's, and the crew manager "deliberately has no money" (`v2/caps.js`, `manageDrivers` comment) |
| 18 | **GPS as evidence that a bus left** | Bus timing's position history is kept for days, and reaches the owner and supervisors only (`2026-12-21-bus-timing-design.md`) |
| 19 | **"Who was on a bus" reading the hazri** | It keeps reading the duty log. Where the board was wrong and the hazri was corrected, the two disagree, and a challan settled from it can name a man the hazri says was absent. Joining them is its own change, if the owner wants one answer |
| 20 | **The crew score's lateness part** | Not changed here. §8 Q8 |
| 21 | **WhatsApp to a no-show** | At the pump a call does that job (§3.8) |
| 22 | **Sending every crew member his month** | About four actions a person, for about 164 people, reaching only those with a number of their own and a data pack. Send is for when one asks (§3.7 step 5) |
| 23 | **Automatic WhatsApp** (a driver sends "hazri", a reminder goes out, the app sends the month) | Needs the owner's WhatsApp Business set-up, which production does not have (§9) |
| 24 | **A printed register** | The download opens in Excel, which prints |
| 25 | **Garage staff on the hazri** | They keep today's selfie check-in, unchanged |
| 26 | **Phone notifications for open items** | Tonight and the Inbox say it. No push |
| 27 | **An everybody's-attendance list for the owner and supervisor** (`ROLES.md` describes one; the code has none: `inventory/01` §7.1 R13) | For crew, the month answers it. Garage staff are outside this request |

---

## 6. Edge cases that matter here

**No signal at the pump.** Everything in §3.2 to §3.4 works with no signal. The night is proposed from what the phone
holds, and each mark is saved on the phone, says it is waiting to be sent, and goes when there is signal. What is
stored when the night ends is worked out from what reached the server. A phone that was offline can show a different
proposal until it catches up. A mark that reaches the server after the night ended and differs from what was stored
becomes an item on that night. Nothing is lost, and nothing quietly replaces a stored mark.

**Two people at once.** A mark is never lost to another person's mark. Both land. The one made later is proposed
first, by the time it was made. A time ahead of the server's is replaced by the server's. A time more than ten
minutes before the server received it is shown as such. Both are what a check-in gets today
(`sync_server.py:2831-2840`). The person is an item with
both names and both times. When a bus's crew were read off the board is always the server's clock, and so is which
night a gate check belongs to, but for one case: a phone set fast or set to yesterday cannot move a man to another bus
or another night. The one case is a check that sat on the phone, made with no signal at the gate and first reaching
the server after its night has ended: when it was started more than ten minutes and less than twenty hours before it
arrived, it keeps the night it was started in. That night was stored before the check arrived, so it changes nothing
stored, and it is not taken as the next night's check.

**A closed month and a late arrival.** A mark that arrives after the close does not change the month. It is shown to
the owner on that month as arrived after closing, to take or leave.

**Half finished.** Every mark is saved when it is made. A sheet left open, a call, a dead battery: nothing is lost and
nothing is half saved. Leave with no "until" chosen is tonight only.

**The night boundary.** 06:00 IST (§3.0). The night is written out in words on every screen, so a wrong date shows
where anyone can see it.

**Return nights on long routes.** A bus that leaves Jaipur on the 26th for Varanasi may run back on the 27th from the
far end. If the 27th's list does not tick it, its crew are proposed Off that night with nothing raised. The list sheet
draws a bus with no entry as unticked and never writes "not running" for it (`tonight.js:646`), so an unticked bus is
what the person saw and saved. Whether the list carries return nights decides whether this design holds: §8 Q11,
answered before stage 2.

**A crew left with a broken bus away from the garage.** The bus is not on the list, so its crew are proposed Off.
They are On duty only if somebody marks them.

**The board kept loosely.** Putting a man on a held seat now takes the holder off (§3.3). A man still in a bus's
overflow, from v1 or from before this build, is an item. Driver 2 is proposed On duty whenever he is seated, and
nothing checks that seat, so how many proposals people change is measured (§7): if it is high, the board is not
being kept, and that is the finding.

**One number, two people.** A number is offered for Call or Send only when its last ten digits are on exactly one
active crew record. Otherwise the screen names who shares it and points to the crew bank (§0 point 14). Numbers are
matched by their last ten digits, because crew give them a different way each time (`sync_server.py` `bus_by_phone`).

**People who are not simple.**
- Joined mid-month: on the hazri from the first night that ended with him active. Left: until the night he left.
  Brought back: the nights while he was away stay as they were stored.
- A person who quietly stopped coming but is still active: Off every night. Off is not a judgment.
- Two records for one man (the "four Sumits", `inventory/05` §3): two lines on the month. A record reused for a new
  man (renamed, not added as a different person, `inventory/05` §4 row 28) carries both men's nights under the new
  name. The crew bank is where either is fixed.
- A garage login's own record in the crew bank (§0 point 15): not on the hazri.

**A role that must not see it.**
- **Store, mechanic:** nothing. No capability, and the server sends them no marks.
- **Office:** no hazri, no month, no row on the person sheet, no marks sent (§8 Q2).
- **Driver, conductor:** no marks sent in this build (§8 Q3).
- **Phone numbers** (Call, Send): only for those who receive them today, the owner, the supervisors and the crew
  manager (`sync_server.py` `PII_ROLES`).

**The slowest machine in the office.** The supervisor's desk PC is Windows 7, Chrome 109, perhaps a Core 2 Duo. The
month (about 164 people by 31 nights) must open inside the desk budget (`DECISIONS.md` §9, itself a placeholder until
measured), measured on the fleet fixture with a full year of stored nights. The person sheet must cost no more to
open than it does today.

**Volume.** One stored mark per person per night is about 60,000 a year (164 x 365), beside 28,568 duty-log rows a
year (`whowas.js` header). Hand marks are a few a night. Tonight and this month must work with no signal. Whether
older months are kept on the phone or asked for is stage 3's, decided by a first sync measured on the fixture. If
they are asked for, the screen says it needs a signal and never shows an empty month as if nobody worked.

**WhatsApp where it cannot open.** On the crew manager's Android and the owner's iPhone it opens the WhatsApp app. On
the office PC it would open WhatsApp in the browser. UNKNOWN: does WhatsApp Web still run on Chrome 109 on Windows 7?
Check on the office PC before anyone is told it works there.

**Hindi.** छुट्टी already means a day off (`saathi-next-small-rules-ux.md` R5), so Off and Leave need two words that
cannot be read as each other, and four letters for the month that are distinct in both languages. हाज़िरी already
labels the garage check-in (`me.js` `meCheckIn`); the hazri's screens are not reached from Me. (27 Dec: the owner's check of 22 Dec keeps छुट्टी off every screen of `next/`, so Leave reads अवकाश and Off खाली.)

---

## 7. How we will know it worked

| Measure | Today | Wanted | Read from |
|---|---|---|---|
| Taps for a night with nothing wrong | No path | 0 | Counted from the built code |
| Taps to record a no-show at the board, by either way | 2, and the absence is lost | 3, and it is recorded | Counted from the built code |
| Seconds from tapping the seat to the no-show recorded | — | Under 10 | Watched once with the crew manager on a real night; not measured until someone does |
| Nights with an item still open 24 hours after the night ended, first full month | — | 3 of 31 or fewer | The items' own times |
| Items per night | — | Median 2 or fewer | The night |
| Hand marks per night, besides the "Why?" answers and items | — | Fewer than 10 of about 164 | The marks. Above that, the board is not kept, or return nights are missing from the list (§8 Q11) |
| Changes after a night ended, per month | — | Fewer than 20 | Marks with a reason |
| Items open when the month is closed | — | 0 | Enforced (§3.7 step 3) |
| People who open the hazri in a week | 0 | Crew manager on 6 days or more; both supervisors; the owner at month end | "Who opened what" (`next/sheets/adoption.js`) |
| The month used for salary | Not served | The owner pays January 2027 from the download: yes or no | Ask the owner |
| Months sent on WhatsApp | 0 | Read it. Expected to be few: closed months only, on asking, numbers a person's own | Taps on Send |
| Old places emptied | "Days in" on the person sheet for crew | Gone for crew | The build |
| A paper register, if there is one | UNKNOWN (§1) | Stopped after one month | Ask the crew manager |
| The month on the office PC | — | Inside the desk budget, a year of stored nights | Measured on the fixture, on the PC |

---

## 8. Owner must decide

Each is built with the default marked **(built)**. **Q11 must be answered before stage 2 starts.** Each of the others
is a small change if he answers otherwise.

| # | Question | Default **(built)** | If he answers otherwise |
|---|---|---|---|
| Q1 | Who marks and settles a night? | **The owner, the crew manager, either supervisor (built).** | One capability row |
| Q2 | Who reads the hazri and the month, and may download it? Today the owner and the supervisors read everyone's check-ins; the crew manager and the office read only their own (`v2_perms.py` `OWN_ROWS_ONLY`) | **The owner, the crew manager, the supervisors. Not the office (built).** In a business that handles cash, whether the supervisors see crew absences is his call | The office would need its own read row and a capability split between reading and marking |
| Q3 | Should a driver or conductor see his own month on his phone? | **Not in this build (built).** He asks, and is sent his closed month (§3.7 step 5). §5 row 1 | A server path that works out his month for the crew record linked to his login, a section of Me, and never for a bus's conductor login (§0 point 13) |
| Q4 | Who closes a month, and who may change it after? | **The owner closes; after that only the owner changes a mark, with a reason (built).** | One capability row |
| Q5 | Are conductors on the hazri? | **Yes, on the same month as drivers (built).** | A filter |
| Q6 | Should a crew member's own selfie check-in count on his hazri? It would send crew check-ins (time, location, selfie) to the crew manager's phone | **No (built).** | A server read rule for crew check-ins to the crew manager, and one more proposal rule |
| Q7 | Should drivers and conductors ask for leave from their own phone? | **No, not in this build (built).** They ask the crew manager; he marks it (§3.4) | A sheet on Me, a request record, an answer place on Tonight |
| Q8 | The crew score has an attendance part worked out from lateness against the garage's opening time (`fleet.js` `scores()`). Keep it for crew, drop it, or count hazri absences instead? | **Unchanged in this build (built).** | A change to the score, its own small doc |
| Q9 | How long are marks kept? | **For good, like fuel fills (built).** They are salary evidence | A retention rule |
| Q10 | When does a night end? | **06:00 IST the next morning (built).** A bus leaving between midnight and 06:00 is the evening's; the board is read at a bus's gate check, else at 06:00. The data check in §10 shows whether any service starts near 06:00 | One constant |
| Q11 | **Before stage 2.** Does tonight's list include a bus running back from the far city on a long route? | **The hazri follows the list as kept (built).** If return nights are not ticked, their crew are proposed Off with nothing raised, and "exceptions only" fails | Either the office ticks return nights, or a rule for "a bus away on a round trip" is designed with him before stage 2 |
| Q12 | When does a night with open items reach the Inbox? | **09:00 IST the next morning (built).** | One constant |
| Q13 | Are four marks what salary needs (On duty, Off, Leave, Absent)? Is a night a man came and got no bus paid differently from Off? Is Leave paid? Crew records hold a monthly salary (§0 point 16) | **The four, counted; the app never values them (built).** | A Standby mark, with a quick way to mark the night's spares, before the first month closes |

---

## 9. Not built now: an automatic WhatsApp, and what it needs from the owner

What works with no set-up, and is built: a WhatsApp link that opens WhatsApp on the sender's own phone or PC with a
closed month already typed to the crew member's number, and a call link (§3.7, §3.8).

A WhatsApp that sends by itself would need the following. The server already has the client (`wa_client.py`) and an
inbound webhook that finds crew by phone number (`sync_server.py` `bus_by_phone`). Every send returns early when the
sender is not set up (`sync_server.py:9813`, `:9830`). Per the thread lead, who read the production setting names on
26 Dec (not re-checked here), the sender is not set up. It would need:

1. A WhatsApp Business account for Mahalaxmi Travels, verified with Meta, and a phone number given over to it. That
   number then no longer works in the ordinary WhatsApp app.
2. The account's permanent access and the number's id put into production's settings by the owner. Their names are
   in `sync_server.py`; their values never go into a document or the repo.
3. Message templates approved by Meta for anything the business starts. Free text is allowed only within 24 hours of
   the crew member's own last message (`wa_client.py` header).
4. Meta's charge per conversation the business starts, paid by the owner.
5. One correct ten-digit number per person in the crew bank. Today Driver 1 and the conductor of an imported bus
   share the bus's number (§0 point 14).
6. His choice of what is sent and when. Each is its own feature with its own UX doc.

---

## 10. Notes for stages 2 and 3

- **Before stage 2, the data check for Q10 and Q11.** The bus timing tables already hold the answer
  (`bustime_store.py` `bt_services` origin, destination and start; `bt_assignments` date, service and registration
  from the office, the gate, redBus or GPS, never pruned). Two read-only queries, written by stage 3's backend and
  handed to the owner to run on production: (a) services whose start is between 00:00 and 12:00; (b) for one past
  month, each registration that ran a service on a date, set against that date's night list. Nobody runs either on
  production but the owner.
- Two capabilities, rows in `v2/caps.js` `PERMS` and in `RETIRED` for v2, the way `busTiming` was added.
- Marks are a new store, deny by default in `v2_perms.py`: read by the `hazri` roles only. The server stamps who and
  when it received each mark. The time it was made comes from the phone, replaced by the server's when ahead and
  flagged when well before receipt, as `attendance` is (`sync_server.py:2831-2840`).
- When a night ends, the server stores, once: who is on its hazri, each person's mark, and the open items.
- Board readings are the seat rule (`v2/seats.js`) over the crew records the server holds: one bus at the moment its
  gate check reaches the server, every bus at the night's end. Gate checks need a server receipt stamp for this,
  as `nightlist` entries have. The duty log is not read.
- One function gives the hazri night (06:00 to 06:00 IST). Tonight's `rows()`, the list sheet's save, the gate
  check's night, `currentCheck` (whose 20-hour window goes with it) and the Inbox's empty-seat rows
  (`next/screens/inbox.js:556`) use it. `Night.dayKey` itself is shared with v2 and the server's id guard and is not
  changed. v2's own duty screen still saves under the calendar date (`v2/screens/duty.js:1567`).
- The seat picker: the "Why?" on taking off and on picking a name for a held seat. Picking takes the holder off
  first (`emptySeat`, then `fillSeat`). Seating a man marked Absent or Leave tonight writes On duty for him.
- The Inbox row is a new kind gated on `hazri`, present only while an item is open.
- Slots that exist and fit: `tonightFoot` and Tonight itself, `peopleTop`, `personActions`, the person sheet's
  90-day group (`fleet.js:1435`). The download follows `app.js:11889-11915`.
- For the gate check's owner, not built here: the gate sheet chooses Driver 1 before anyone does (`tonight.js:740`),
  so `DECISIONS.md` §12's "the record still evidences who took which bus out" holds only when the supervisor changes
  it.
- Checks that must go red when broken: the office's and a driver's token pull no marks; a supervisor's change to a
  closed month, a change to an ended night without a reason, and Close with an item open are refused; two different
  marks for one person and night both land and make an item; a man taken off with "Did not come" and seated again
  is On duty; a man whose seat was given to another is not On duty unless a "Why?" said so; a man in the overflow is
  an item; a man moved from a held bus to a released one is On duty once, on the released one; a gate check from a
  phone set 15 minutes fast reads the board at the server's time; a bus ticked at 00:30 lands on the evening's
  list; a gate check started at 01:00 does not show as tonight's the next evening; Call and Send are not offered
  for a number on two crew records.

---

## 11. Critique answered

Findings are numbered in the order they were received (1 to 12 on data and rules, 13 to 25 on the real night).

**Accepted and changed:** 1 and 16 (§3.3 "He came after all"; first item row). 2, 15, 19 and 21 (no confirm step;
the night ends by itself; open items stay on Tonight and in the Inbox and stop Close; §3.0, §3.5, §3.7, §5 row 2).
3 (one night boundary for Tonight, list, gate and Inbox; §0 point 3, §3.0, §10). 4 (one mark per person; a released
gate reading wins; two released buses is an item). 6 (time made and time received, both shown). 7 (server time for
every reading and every gate check's night). 8 (the board is read, not the log; §0 point 5). 9 (who is on a night is
stored when it ends). 12 (the data check, §10). 13 (picking a name for a held seat asks "Why?" and takes the holder
off; overflow is an item). 14 (the gate is not evidence of who drove; the mark is proposed first against it). 17 (one
number, one person). 18 (§0 point 13 corrected). 22 (Standby not built until Q13). 24 (Send for a closed month, on
asking; no WhatsApp to a no-show). 25 (§3.4 states the per-night item and the freed seat honestly).

**Refused, or the part of a finding refused:**
- 3: the boundary is 06:00, not midday, because a list ticked in the morning for that evening would file under the
  night before.
- 5: Driver 2 is not an item. It is a normal night seat, and "named by a gate check" proves nothing when the name is
  a default. §7 measures it instead.
- 5 and 14: removing the gate sheet's preselected driver is the gate check's change. The hazri no longer reads who a
  check names, so it is noted for the gate's owner in §10 rather than built here.
- 6: no confirmation record shape is needed, because there is no confirmation.
- 8: no count of crew missing from the duty log, because the hazri no longer reads the log.
- 9: no status history. Only tonight is worked out from the records as they are now, and every ended night keeps
  its own list of people.
- 10: no server path for the crew's month. "Your hazri" leaves this build (§5 row 1, Q3) instead, since crew do not
  sign in.
- 11: a bus with no entry on a set list is not an item. The list sheet shows it unticked and never writes "not
  running" (`tonight.js:646`), so it is what the person saved. Making it an item would be dozens a night if return
  legs are missing, which is Q11, now blocking.
- 20: Q13 and the paper register stay non-blocking. Four marks, counted and never valued, serve any pay basis, and
  the paper question changes adoption, not what is built. Q11 is made blocking.
- 22: no check-in hint on a person's night. With no Standby, a check-in would change no mark.
- 23: "Who was on a bus" is not changed. It already disagrees with the truth whenever the board was wrong, and
  joining it to the hazri is its own change (§5 row 19 now names the challan risk).
- 25: no "tonight only" substitute seat. It would change the seat rule that v1 still writes and the server's gate
  driver check. The leave item is 1 tap a night, and it stops once his seat is given to somebody.
