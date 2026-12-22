# Saathi Next parity: what v1 and v2 did that Next lost (UX)

Slug: `saathi-next-parity`. Stage 1 of the pipeline (`docs/v2/PIPELINE.md`). Everything here is an addition to a tab
or sheet that Saathi Next already has. No role gains a tab and nothing is redesigned. It keeps the rules of
`saathi-next-ux.md` (one place, one question; detail is a sheet; search everywhere; numbers carry their time; Hindi is
first-class; no explanatory prose) and the slot seams of `saathi-next-gaps-ux.md`. It does not reopen
`saathi-next-diesel-calendar-ux.md`. Code read at `bc79b27`. This branch's two later commits are documents only.

**The ask.** The audit of 17 Dec (`sweep/gaps-report.md`, every finding cited file:line at `bc79b27`) listed what
Next lost. This doc brings back the items that need no new owner decision, because v2 (or v1) already did them under
rules the owner approved:

1. Store counter: add a part that is not on the list during stock-in, set a reorder level, read the bill photo (B8).
2. Job history: "See all {n}" on the bus sheet (A3), and finished jobs with search (B2).
3. Finding old records: fuel fills by bus and date (B3), reviews by bus, person and date (B4).
4. Who was on a bus on a given day (B5).
5. Logging a road breakdown (B10), which lets the Inbox breakdown row fire (A10).
6. Suppliers: a list, and one supplier's bills and dues (B11).
7. Trip cash for the owner and the supervisor (A2). Two parts of this are the owner's to decide: whether drivers enter
   their own, and who may close a trip (section 9). The owner and supervisor part below works whichever way he answers.

## 0. What reading the code changed

1. **v2 never set a reorder level.** v2's "Set a level" only filtered the catalogue to parts without one
   (`v2/screens/store.js:1085-1089`, `2145-2146`). Nothing in `v2/` writes `reorderLevel` except the `0` given to a
   new part (`store.js:2849`). v1 asked for a level only when a part was made, starting at 2 (`app.js:6457`, `6503`).
   No app has ever changed the level of a part already on the list. The 2,384 imported parts all have no level
   (`next/sheets/importxl.js:422`; `store.js:19-24`). So the level asked when a part is made is parity with v1.
   Setting a level on an existing part is new, and section 9 Q3 asks about it.
2. **v2's "Who was on a bus" answers wrongly for most buses.** It lists only the duty-log rows written on the chosen
   day (`v2/screens/duty.js:690-711`). A driver put on a bus last week and still on it has no row that day, so the
   lookup says "Nobody was recorded on that bus that day". v1 replays the log. It says who held each seat during the
   day ("all day", or from and until a time) and says "not recorded" for days before the log began
   (`app.js:9482-9512`, `duty.js:69-93`). This doc carries v1's answer in v2's place. That is the log's own
   definition (`duty.js:1-12`), not a new rule.
3. **Next saves a different "amount owed" from v2.** Next saves a bill's amount as the sum of quantity times price
   (`next/screens/counter.js:384-408`). v2 saved the bill's total and checked the items against it (`store.js:2877`,
   `1801-1807`). On a GST bill with pre-tax prices, the two differ by the tax. A supplier's dues (P6) are only as right
   as this figure, so P1 carries v2's total. This changes `saathi-next-ui.md` §7.7.4, which has no total.
   UNKNOWN: does the storekeeper type item prices with or without GST?
4. **The owner and the supervisor can already mark a bill paid in Next.** Fleet, then Stock, then Bills opens the
   store's bill list (`next/sheets/stock.js:272`, `291`). Its bill sheet offers Mark paid to every holder of `bills`
   (`counter.js:1272`), as v2 did (`store.js:1911`). Gaps A6 describes only Money's look-only list. P6 opens the same
   bill sheet and changes nothing about who marks a bill paid.
5. **The read boundary is now a table, and these screens match it.** In `v2_perms.py` `STORE_READ_ROLES`, trips and
   breakdowns reach the owner and the supervisor only; a v1-compat row gives a driver his own trips. Purchases and
   vendors reach the owner, the supervisor and the storekeeper. The duty log reaches the owner, the supervisor and the
   crew manager, plus the office through a v1-compat row. `inventory/02` §5.1 says "every other store is delivered in
   full to all eight roles". That is out of date for these stores.
6. **Fuel by bus and by date is already planned.** The diesel calendar (`saathi-next-diesel-calendar-ux.md`, UI at
   `110a4a4`) is the way to an old diesel fill by bus and by date. It dropped a search box on Fill history on purpose
   (its §5 item 16) and holds corrections back until the change log is live (its Q1). P3 adds nothing for fuel.
7. **Trip cash already has an owner and a promised place.** The owner moved trip cash off the driver and onto the
   supervisor's Money (`DECISIONS.md` §7, §11). `saathi-next-ui.md` §7.3.3 item 7 promised "Give allowance" and
   "Expenses back". Next shipped a look-only list (`next/screens/money.js:460-487`). What exists has two defects:
   - The list drops an open trip that started before the chosen period (`money.js:467`; v2 does the same,
     `v2/screens/money.js:774`).
   - Money's trip-cash entries read `e.category`, but every app writes `cat` (`money.js:213`). Every entry is
     labelled "Trip expense".
8. **The Inbox breakdown row has three problems once it can fire.**
   - It needs 3 or more breakdowns in 30 days and more than the fleet average (`next/screens/inbox.js:81`, `431`).
   - Its sentence prints the stored codes ("engine, brakes", `inbox.js:434`), not words, and no Hindi.
   - It opens the bus sheet, which says nothing about breakdowns.
9. **The bus sheet shows job history to people who do not hold job cards.** Its History group is drawn for anyone
   who opens a bus (`next/screens/fleet.js:1062-1071`), and the crew manager opens buses from Diesel (`fleet.js:662`,
   `958`). The capability table gives job cards to the owner, supervisor, storekeeper and mechanic (`v2/caps.js:200`,
   `viewJobs`). The crew manager receives job cards only through a v1-compat row, kept for v1's duty board
   (`v2_perms.py` `V1_COMPAT_READ`). P2 draws History for `viewJobs` only (section 9 Q6).

## 1. The job

**P1, the counter.** The storekeeper stands at the parts counter with a phone or a tablet (`inventory/05` §2.4). A
supplier's delivery man has put down a carton and a printed GST bill of several lines, and he is waiting for the bill
to be taken. The storekeeper is trying to finish three things: every line in the book at its price; the supplier owed
the bill's total; and a part the store has never stocked put on the list with a level, so that it shows as low before
it runs out (§2.4 jobs 3 and 4). Today each line costs about six taps and three typed figures. A part that is not on
the list cannot be entered at all. UNKNOWN: what does the storekeeper do today with a line whose part is not on the
list? Leave it off the bill, or book it against a similar part?

**P2, job history.** A supervisor (one of two, on alternate shifts, §2.2) stands by a bus that is back with a clutch
fault, phone in hand, or sits at the desk PC before he closes the card. He is deciding whether this is a comeback.
Was it fixed before, when, and by whom? Was it outside work under a vendor's warranty (gaps A3, B2)? The owner asks
the same before he pays for the repair (§2.1 job 2).

**P3, finding an old review.** The crew manager sits at the desk with a passenger's complaint about one trip. The
complaint gives a day, a route and perhaps a bus number (gaps B4). He needs that trip's reviews, and the crew the
server traced to them, out of a few thousand reviews. The office and the owner find reviews the same way. Finding a
diesel fill by bus and date has its own people and moment in the diesel calendar (its §1).

**P4, who was on a bus.** The crew manager, or the owner deciding on a challan (§2.1 job 3), holds a fine, an
accident report or a complaint. It names a bus and a day, and sometimes a time. He must name the driver and the
conductor: to deduct the fine, to answer the insurer, or to talk to the person (§2.3 job 6). The duty board says who
is on the bus tonight. It does not say who was on it on the 21st.

**P5, a road breakdown.** The supervisor on shift, often at night, is on the phone with a driver whose bus has stopped
on the highway. He is sending a mechanic or a tow. Writing the breakdown down does two things: the bus that keeps
stopping gets noticed (in Inbox), and the repair gets a job card. The owner takes the same calls. UNKNOWN: is a road
breakdown written down anywhere today? Nothing in the app has written one since v1 (gaps A10).

**P6, a supplier calls.** The storekeeper at the counter, or the owner on his phone, gets a call from a supplier about
a bill that is not paid. While the supplier is on the line, he needs that supplier's unpaid bills and their total.
Afterwards he needs the number to call back (gaps B11).

**P7, trip cash.** Before a trip, the supervisor at the office desk or in the yard hands a driver cash for the road.
When the bus comes back, he takes the receipts and whatever cash is left, and closes the trip (`DECISIONS.md` §5,
§11). The owner looks at which trips are open and what they have cost. UNKNOWN, for the owner:
- Is an allowance given for every departure, or only for long trips?
- Does the driver hand back what is left, or keep it as a float for the next trip?
- Is trip cash entered at `/v2/` today, on paper, or not at all?

## 2. What they do today

Tap counts below are read from the code. None was timed on a device.

| Job | Who | In Saathi Next today | Where it was before | Then | Planned |
|---|---|---|---|---|---|
| Book a bill line whose part is not on the list | Storekeeper (`05` §2.4 job 3) | Impossible. The part finder ends in "No results" (`counter.js:664`). Only Import Excel makes parts (`importxl.js:422`) | v2 receive, "Add {q} as a new part" (`store.js:222`, `1838`); v1 "New part type" (`app.js:6488-6550`) | v2: 2 taps on top of the line | 2 to 3 taps on top of the line |
| Give a part a reorder level | Storekeeper (§2.4 job 4) | Impossible. The level is shown and never written (`counter.js:890`) | v1, only when a part was made, starting at 2; v2 never | v1: 0 extra taps | 0 extra when a part is made; about 4 taps and a number from Counter for a part already on the list |
| Enter a supplier's bill | Storekeeper (§2.4 job 3) | By hand: about 6 taps and 3 typed figures per line, across 2 sheets | v2 read the bill (`store.js:2727`); "read by Claude since 18 Oct" (§2.4 job 3) | v2: 1 tap to read, then checking | 1 tap to read; 0 per matched line; 2 to 3 per unmatched line |
| Look past a bus's last five jobs | Supervisor, owner (gaps A3) | Impossible. Five rows only (`fleet.js:1067`) | v2 Jobs "Completed" (`v2/screens/jobs.js:51`, `76`); v1 `history` (`01` route 12) | v2: about 3 taps and typing | 1 tap from the bus sheet |
| Search finished jobs across the fleet | Supervisor, owner (gaps B2) | "Done today" only (`yard.js:119`, `280`) | as above | v2: about 3 taps and typing | about 3 taps and typing from the Yard |
| Find the reviews of one trip | Crew manager (§2.3), office (§2.8) | Three chips; 30 reviews, then See all (`fleet.js:888-922`) | v2 search over bus, names, words and date (`reviews.js:752`) | v2: 1 tap and typing | 1 tap and typing |
| See a person's older reviews | Crew manager, office, owner, supervisor | Three, on the person sheet (`fleet.js:1158`) | v2 "Reviews filtered to one person" (`reviews.js:173`) | v2: 1 tap | 1 tap |
| Find an old diesel fill | Supervisor, crew manager, owner | Fill history, 20 at a time | v2 fuel search | — | The diesel calendar (its §3) |
| Who was on bus X on day Y | Crew manager (§2.3 job 6), owner (§2.1 job 3) | Impossible. `tonight.js` has no lookup | v2 Duty, "Who was on a bus" (`duty.js:123`, `1014`); v1 (`app.js:9482`) | v2: about 6 taps and typing, on its own tab | about 5 taps and typing from Tonight; about 3 from a bus sheet |
| Record a road breakdown | Supervisor, owner (`01` route 33) | Impossible. Nothing has written one since v1 (gaps A10) | v1 `breakdowns` (`app.js:8814-8933`) | v1: about 8 taps and typing, 2 screens | about 8 taps and typing from Fleet, on 1 sheet |
| Answer a supplier about dues | Storekeeper, owner (gaps B11) | Impossible. There is no list; a supplier is only a name on a bill (`counter.js:318`) | v1 `vendors` (`app.js:6764-6827`, `01` route 20); v2 vendor card from a bill, store only | v1: 3 taps and typing | Storekeeper: 3 taps and typing. Owner: 4 |
| Give an allowance, take expenses back, close the trip | Supervisor (`DECISIONS.md` §11), owner | Look only. The rows do nothing (`money.js:460-487`). Writing means opening `/v2/` | v2 Money (`v2/screens/money.js:1580-2070`) | v2: about 6 taps and typing to give; about 5 per expense; 2 to close | About the same (P7) |

## 3. The flow

Every new sheet declares the capability it needs. Every new row on an existing screen or sheet names its capability
through the slot seams (`saathi-next-gaps-ui.md` §2.2). A row that names none is drawn for nobody.

### P1. Stock arrived: reading the bill, new parts, levels (storekeeper; owner and supervisor through Fleet, then Stock; `receiveStock`)

**Reading the bill**

1. **Start.** Counter, then "Stock arrived" (as today). He photographs the bill (required, as today).
2. **"Read the bill."**
   - He sees "Read the bill" once there is a photo and the phone has signal.
   - Without signal it is not offered, and the sheet says that reading needs signal. Everything else works by hand,
     as today (v2: "only the reading needs signal").
3. **He reads it.** He taps Read the bill. He sees that the bill is being read, and he can keep typing meanwhile.
   Nothing is written.
4. **What the reading fills in:**
   - The supplier. If the name matches a known supplier, that supplier is chosen. If not, a new supplier is filled in
     with the bill's name and GSTIN, and is marked as new.
   - The bill number, the bill's date and the bill's total.
   - The items. Each bill line is matched to a part by part number, then by exact name (v2 `matchPart`). Quantity and
     price each are filled in.
   - The lines that matched no part, listed apart, in the bill's own words.
   - Whatever does not add up, one sentence each. These are the server's checks (`bill_ai.py:96-118`): quantity
     times rate against the line, the lines against the subtotal, subtotal plus GST against the total, and no total
     read.
   - Nothing he typed before the answer came back is replaced. Every filled field can be changed.
5. **If the reading fails**, or he has used up the day's readings (60 per person, `sync_server.py:3737`), one line
   says so. The photo stays, and he enters the bill by hand.

**Lines that matched nothing**

6. He taps a line that matched nothing. He chooses the part it is (the finder), or "Add as a new part" (the name comes
   from the bill), or he leaves it. A line left alone stays in the bill's list of items and changes no stock. This is
   v2's rule, and it covers lines such as labour and freight.

**A part that is not on the list** (also by hand, without a reading)

7. In the item's part finder, whenever something is typed, the last choice is "Add “{typed}” as a new part" (v2
   `store.js:222`, `1838`). If the typed words are exactly the name of a part on the list, that part is offered
   instead (v1's same-name check, `app.js:6466-6470`).
8. **What it asks:**
   - The unit: pc, set, L, kg, m or box (v2's list).
   - "Reorder at", starting at 2 (v1, `app.js:6503`).
   - The part number is taken from the bill when the reading has one. The next bill from that supplier then matches
     the part by itself.
9. Until the bill is saved, the line is marked as a new part. Nothing is written yet.

**Changing an item**

10. Tapping an item opens it, to change the part, the quantity or the price. Removing an item is its own action.
    Today one tap removes an item with no way back (gaps A9, `counter.js:1089`, `1211`). A bill filled in by the
    reading makes that tap far more likely, so the fix is part of this work.

**Saving**

11. **Above Save he sees:**
    - The bill's total. It is the one the reading found, or one he types. By hand, it starts as the sum of the items.
    - A line when the items add up to more than ₹50 or 5% away from the total (v2 `store.js:1801-1807`).
    - A line when this supplier already has a bill with this number, with that bill's date. It is a warning only.
      Saving is not refused (v2 `store.js:1792-1798`).
12. **He taps "Save the bill".** Save needs the photo, the supplier, at least one item with a part and a quantity,
    and a total above zero. That is Next's rule plus v2's total.
13. **What is written, all at once, and nothing before:**
    - Each new part: name, unit, level, part number if one was read, and shelf count and price from its line.
    - The new supplier, with the GSTIN if one was read.
    - The bill: supplier, bill number, date, photo, amount (the total), unpaid, every line's words including the
      unmatched ones, and a mark that Claude read it.
    - One stock-in row per item, and each part's shelf count and weighted price (as today).
    - Closing the sheet before Save asks first, and writes nothing.

**A level on a part already on the list** (new: section 0 item 1, Q3)

14. Counter, then find the part, then the part sheet. He sees "Reorder at", either a number or "Not set" (as today).
15. The owner, the supervisor or the storekeeper (`receiveStock`) taps it, types a number and saves. Zero means not
    set.
16. Only the level is written, nothing else on the part. From then on, the part shows in "Running low" whenever its
    count is at or under the level (`counter.js:263`, unchanged).

### P2. Job history (supervisor, owner; `viewJobs`)

**From one bus**

1. On the bus sheet, History shows the bus's five newest job cards (as today). When there are more, "See all {n}"
   follows them.
2. He taps See all. He sees every job card of this bus, newest first by the day each card was opened. That is the
   same order as the five, so the list carries on from them.
   - Each row: the day; what was wrong; who worked on it, or the outside vendor; and where it stands (in the yard,
     away, done and waiting for sign-off, or signed off on a given day).
   - A search over the fault, the mechanic, the vendor and the card number.
3. He taps a row and sees the job sheet (as today, with its own rules). Nothing is written.

**Across the fleet**

4. In the Yard, under "Done today", there is "Every job card", with its count. This is the supervisor's place. The
   owner and the storekeeper see the same thing in the workshop sheet, which shows the Yard's body.
5. He sees the same list for every bus, with the bus on each row. The search also matches the bus number, using the
   Yard's own matching ("Bus, fault or mechanic", `yard.js:27`). The newest 200 rows show. The list says how many
   match in all, and shows more when asked. Nothing is written.

**Who sees it**

6. The bus sheet's History, and its See all, are drawn only for `viewJobs` (section 0 item 9). The mechanic holds
   `viewJobs` but reaches neither the bus sheet nor the Yard. That is unchanged.

### P3. Finding old reviews (crew manager, office, owner, supervisor; `crewReviews`)

1. **Where.** Reviews: a tab for the crew manager and the office; a Fleet segment for the owner and the supervisor.
   Above the chips there is a search, "Bus, name or words".
2. **Searching.** He types, for example, a bus number and a day: "8117 3 Dec".
   - He sees only the reviews where every word typed matches something on the review. That can be the bus number
     (spaces ignored), a crew member traced to the review, the passenger's words, or the day as the review shows it.
   - The chips (All, Low ratings, Not traced) still narrow the list, and their counts follow the search.
   - The rule of 30 reviews, then See all, stays.
3. **One person.** Person sheet, then Reviews (three, as today), then "See all {n}". He sees every review traced to
   that person, newest first, with the same search and no chips (v2 round 6b, `reviews.js:173`). Nothing is written.
4. **Where the reviews come from.** The list is the server's answer (`GET /crew/reviews`, every live review,
   `sync_server.py:1719-1791`). As today, it needs signal the first time in a session. Old reviews are in it. Only
   the counts per person are limited to 90 days.

Fuel fills by bus and by date: the diesel calendar, as planned (section 0 item 6). AdBlue keeps Fill history (the
calendar's Q5).

### P4. Who was on a bus (crew manager, supervisor, owner; `assignDriver`)

1. **Where it starts.**
   - The crew manager and the supervisor: Tonight, then "Who was on a bus" at the foot.
   - Anyone holding `assignDriver` who opens a bus sheet (the owner from Money, then Challans; the crew manager from
     Diesel): in the Crew group, "On another day", with the bus already chosen.
2. **Choosing.** He chooses the bus (type to find; there are about 100) and the day (not after today). The answer
   shows as soon as both are chosen. There is no Show step; v1 and v2 had one.
3. **The answer.** It covers that day from midnight to midnight. A night service is looked up by the day it left
   (v1, `app.js:9479-9481`).
   - Each driver, and the conductor, who held a seat during the day, with "all day", "from 14:10", "until 09:30", or
     both. Drivers are not split into Driver 1 and Driver 2, because the log does not record which seat a driver held
     (`v2/screens/duty.js:1041-1042`).
   - For a seat the log shows empty all day: "Nobody on this seat that day".
   - If the duty log on this phone begins after that day: "Not recorded. The duty log starts on {date}." If it
     begins part-way through the day, the answer says from what time it can speak.
   - The gate check for that bus on that day, if there was one: the time, the driver named on it, and whether the bus
     was released, held or allowed out. It is shown as a line, and does not open.
4. **A name.** Holders of `crewPerf` can tap a name to see the person sheet. Nothing is written, anywhere.

### P5. A road breakdown (supervisor, owner; `logIncident`)

1. **Where.** Fleet, then the bus (search), then the bus sheet. He sees "Log a breakdown". Below it are this bus's
   breakdowns of the last 90 days, newest first. Each shows the day, what failed, where, hours off the road, and
   whether a job card was made.
2. **Logging it.** He taps Log a breakdown. He sees v1's fields (`app.js:8872-8899`); v1's Hindi words exist
   (`i18n-hi.js:124-137`):
   - The bus, already chosen.
   - What failed: engine, brakes, tyre, gearbox, electrical, suspension, AC, fuel or other.
   - What happened (required).
   - When: now, which can be changed to another day and time.
   - Where.
   - The odometer (optional), hours off the road (optional, usually known later), and whether it was towed.
3. **Saving.** He taps Save, which needs the bus and what happened (v1, `app.js:8904-8906`). A breakdown is written:
   bus, what failed, what happened, when, where, odometer, hours, towed, and who logged it. Without signal, it is kept
   on the phone and sent later.
4. **The job card.** After saving he sees "Make the job card for this" (`addJob`).
   - Tapping it opens New job card with the bus, "{what failed}: {what happened}" and Urgent filled in (v1,
     `app.js:8929-8933`).
   - If the bus already has an open card, New job card says so and offers it, as it does today. Choosing that card
     links the breakdown to it.
   - When the card is saved or chosen, the card is written onto the breakdown.
5. **Later.** He taps the breakdown on the bus sheet, adds the hours off the road, the tow or the odometer, and saves.
6. **Inbox** (owner, supervisor). The breakdown row (existing) can now fire. It names what failed in words, in the
   reader's language, and it opens the bus sheet, where the breakdowns are.
7. A driving accident or a scratch is still an incident, recorded on the person (gaps-ux F9). A breakdown is the bus
   stopping.

### P6. Suppliers (storekeeper, owner; supervisor through Money; `bills`)

1. **Where it starts.**
   - The storekeeper: Counter, then "Suppliers", next to Bills.
   - The owner and the supervisor: Money, then Owed, then "By supplier".
   - Anyone on a bill sheet: the supplier's name opens that supplier.
2. **The list.** Suppliers who are owed money come first, most owed first. The rest follow, A to Z.
   - Each shows its name, city, and what is unpaid (total and number of bills), or that nothing is owed.
   - A search over name, city, phone number and GSTIN, so the number of a phone that is ringing finds the supplier.
3. **One supplier.** He taps one and sees:
   - Name, city, phone (tap to call), GSTIN, contact notes, and whether it is a repair or a parts supplier.
   - What is unpaid: the total, the number of bills, and the age of the oldest.
   - The bills, unpaid first. Each shows its day, number, amount, and paid or unpaid.
   - A bill belongs to the supplier when it was entered against it. An old bill with no link belongs to it when the
     name on the bill is the supplier's name (v1, `app.js:6764`).
4. **A bill.** He taps a bill and sees the bill sheet as it is today. Mark paid is there for the same people as today
   (section 0 item 4).
5. **Correcting details.** The owner, the supervisor or the storekeeper (`addPurchase`) can use "Correct the details"
   for the phone, GSTIN, city and notes. Only those fields are written. The name is not changed here (section 5).
6. The unpaid figures say when the phone last heard from the server. A bill marked paid on another phone may not have
   arrived yet.

### P7. Trip cash (supervisor, owner; `money`)

**The list**

1. Money, then "Trip cash" (as today; the supervisor's Money is a Fleet segment). He sees:
   - Every open trip, whatever the period, newest first. Then the period's closed trips, most recently closed first
     (v2, `money.js:768-790`).
   - On each: the bus, the driver if one is named, and one of "Open since {day time}, expenses not back", "Open since
     {day time}, {n} expenses back so far", "Closed {day}" or "Closed, nothing spent" (v2's words, `money.js:207-211`).
   - A search, "Find a bus".
   - At the foot, "Give allowance".

**Giving an allowance** (v2's first sheet)

2. He taps Give allowance and sees:
   - The bus (required; type to find).
   - The driver (optional). Each name shows the bus he is on. No driver is filled in for him (v2).
   - The day: today. An earlier day is recorded at its midday (v2).
   - The allowance in rupees (required, above zero).
   - If the bus already has an open trip, one line says since when and offers that trip. It is not refused.
3. He taps Save allowance. A trip is written: open, bus, driver or none, day, allowance, who gave it, and no expenses
   (v2, `money.js:1953`).

**One trip**

4. He taps a trip and sees:
   - The bus, the driver, given on {day} by {name}, and the allowance.
   - Each expense: what for, cash or card, amount, who entered it and when.
   - Spent in cash, and spent on card.
   - What the cash expenses written down so far leave of the allowance. v1 showed this as "Cash left"
     (`app.js:10885-10889`). A minus figure is said in words, as spent beyond the allowance.
   - An open trip offers "Add expenses" and "Close this trip". A closed trip says when it was closed, and by whom.

**Adding expenses** (v2's second sheet)

5. He taps Add expenses and sees one row: what for, cash or card, and amount, with "Add another". The kinds are
   Diesel on the road, FASTag, Food, Breakdown, Police, RTO, Toll in cash and Other (v1's eight, in v2's words).
6. He taps Save expenses. Each row is added to the trip. A line someone else wrote is never rewritten (v2). Closing
   the sheet with rows not yet saved asks first.

**Closing**

7. He taps Close this trip and sees "Close this trip? Expenses cannot be added here afterwards." The safe answer is
   the default (v2). Written: closed, when, and who. The trip then shows as closed and offers nothing more.
8. **This works either way for section 9.** If drivers enter their own trip cash, their trips and lines arrive in the
   same list with their names on them. If closing is restricted, the only change is who sees "Close this trip".

## 4. Screens

| Name | The job it serves | Role | Must be on it | Must NOT be on it |
|---|---|---|---|---|
| Stock arrived (`stockIn`, changed) | Get a supplier's delivery and bill into the book | Storekeeper (owner, supervisor through Stock) | Photo; "Read the bill" when there is signal; supplier; bill number; date; items; unmatched lines; bill total; the duplicate-bill and does-not-add-up lines | Payment; the supplier's dues; older prices (the part sheet has them) |
| Item (`ctItem`, changed) | Put one bill line right | Storekeeper | The part, with "Add as a new part"; quantity; price each; remove | Other parts' figures; removing an item with a single tap |
| New part (inside the item) | Put a part the store never stocked on the list | Storekeeper | Name; unit; Reorder at (starts at 2) | Opening stock (the bill is the stock); category; typing a part number |
| Part (`part`, changed) | How many are on the shelf, and when to reorder | Storekeeper; owner, supervisor and mechanic read it | Reorder at, which `receiveStock` holders can set | A level a mechanic can change |
| Job history (new) | Was this done before, when, by whom | Supervisor, owner (storekeeper through the workshop list) | Every job card, newest first; its state and who worked on it; search; one bus or every bus | Costs; any control that changes a card (the job sheet has those) |
| Reviews (changed) | Find the reviews of one trip | Crew manager, office, owner, supervisor | Search; chips; reviews as today | Passenger identity (PNR, phone, seat; the server already strips these) |
| A person's reviews (new) | Everything passengers said about one person | Crew manager, office, owner, supervisor | That person's reviews, newest first; search | Other people's reviews; chips; any figure other than their page's |
| Who was on a bus (new) | Name a bus's crew on a past day | Crew manager; owner; supervisor | Bus; day; people for each kind of seat, with times; where the log starts; the gate check line | Anything that changes a seat; gate-check photos; Driver 1 and Driver 2 labels |
| Breakdown (new) | Record a road breakdown and what came of it | Supervisor, owner | v1's fields; the job card link | Delete; the bus's odometer; cost |
| Bus sheet (changed) | Everything about one bus | Owner, supervisor (crew manager from Diesel) | See all {n} (`viewJobs`); breakdowns and Log a breakdown (`logIncident`); On another day (`assignDriver`); History only for `viewJobs` | Any of these for a role without the capability |
| Suppliers (new) | Who do we owe, and finding one supplier | Storekeeper, owner (supervisor through Money) | Each supplier's unpaid total; search by name, city, phone or GSTIN | A total across suppliers for the storekeeper (Money has one for the owner and supervisor); lifetime totals |
| Supplier (new) | What we owe this supplier, and how to reach them | Storekeeper, owner | Details; call; unpaid total, count and oldest; bills; correct the details | A new Mark paid; delete; rename; merge |
| Trip cash (`n4Trips`, changed) | Which trips are open, and what each cost | Supervisor, owner | Every open trip; the period's closed trips; search; Give allowance | Other money; anything about a driver beyond his name |
| Trip (new) | Where this trip's cash went | Supervisor, owner | The facts; each expense and who entered it; cash and card totals; what is left; Add expenses; Close | Changing or deleting an expense; reopening |
| Give allowance (new) | Record cash handed to a driver | Supervisor, owner | Bus, driver, day, amount | Expenses; closing |
| Add expenses (new) | Record what came back | Supervisor, owner | Rows of what for, cash or card, and amount; Add another; Save | Closing (it is separate); the allowance |
| Inbox breakdown row (existing) | Which bus breaks down more than the rest | Owner, supervisor | What failed, in words | Stored codes |

## 5. Dropped

| Not carried forward | Why |
|---|---|
| A search box on Fill history (gaps B3) | The diesel calendar decided this (its §5 item 16): diesel by bus and by date is the calendar. Not reopened. |
| Finding an old AdBlue fill by bus or date | The calendar's Q5 keeps AdBlue on today's Fill history path. A second tool for the rarer record would be a second thing to learn. |
| A separate "Expenses back" entry with its own trip picker (`saathi-next-ui.md` §7.3.3 item 7, v2) | The list of open trips already is the picker. Tapping the trip then "Add expenses" is the same number of taps, and leaves one way in. |
| The driver's own trip-cash screen (v1 `driverTripCard`, `app.js:10903`) | The owner took it away (`DECISIONS.md` §7, §11). Q1 asks again. |
| v1's ₹5,000 allowance filled in by default (`app.js:10872`) | v2 dropped it. A figure nobody typed is a figure nobody checked. |
| A bill photo on each trip expense (v1) | v2 did not carry it. The supervisor enters expenses at settlement from paper receipts, and a photo per line would add taps to every line. |
| The trip's route, "from → to" (v1) | v2 writes it empty. No job asks for it. |
| Running cost per bus with trip cash (v1 `accounting`, `busacct`, `01` routes 22-23) | Money's cost per bus already has it, with trip cash counted as expenses (`DECISIONS.md` §19). |
| The fleet-wide breakdowns page with 180-day figures, and the owner's "Fleet health" row (v1 route 33) | "What is wrong?" is Inbox's ranked list; five screens each answering it became one (`01` §5.2). The bus sheet lists each bus's own breakdowns. |
| A breakdown's odometer moving the bus's odometer (v1 `noteOdometer`) | A reading typed at the roadside, often relayed by phone, becomes a floor that every later reading must beat (gaps A4; the server keeps the higher reading, `sync_server.py:4470`). The breakdown keeps its own reading. |
| One record for a breakdown, a driver's report and a job card (`05` §4 row 31) | That changes three stores that v1 and the server read. The bus sheet shows the bus's breakdowns beside its job history; one record is a later, larger piece of work. |
| Removing a breakdown | Neither v1 nor the server ever removed one. A wrong one is corrected (any field, by the owner or supervisor). |
| "Add a supplier" on its own (v1 "+") | A supplier is made with its first bill, or arrives from the billing system's list through Import Excel. A supplier with no bill has nothing to show. |
| Renaming or merging suppliers | Bills keep the name they were entered with, and a storekeeper may not change a bill after entry (`sync_server.py:1982`). A rename would split a supplier from its old bills. |
| A supplier's lifetime total (v1 "Total billed") | No job asks for it. Dues are the question, and spending over time is Money's. |
| "+ Bill" on a supplier (v1) | Stock arrived is the one way a bill comes in, with its photo. |
| A supplier category picker (v1 `VENDOR_CATS`) | No screen reads it. Imported suppliers carry repair or parts. |
| Cost on each job-history row (`saathi-next-ui.md` §7.4.2 lists cost for the bus sheet's five rows) | A bus's cost is Money's. The storekeeper and mechanic who hold `viewJobs` do not hold `money`. The job sheet shows what it shows today. |
| A mechanic's list of his own finished jobs (v2 Jobs, "Completed", mechanic's view) | No mechanic job names it (`05` §2.5). My work has Done today, and the score covers the rest. |
| Searching job cards by the part fitted | v2 did not. The part sheet's History shows where a part went. |
| Notes beyond five on the person sheet (gaps A3) | Not in this ask. v2 showed 20 with no See all. It is a small fix of its own. |
| Reviews' Complaints tab and the ITS lookup (gaps B12) | gaps-ux Q8 is still open. |
| v2's "sources disagree" filter on reviews | Next already counts those reviews under Not traced, because the server names nobody for them (`sync_server.py:1752-1756`). |
| A date picker on Reviews | The search matches the day as each review shows it. One field, not two. |
| Opening the old gate check from the lookup (v1, a dead tap for the crew manager, `01` §1.3 item 7) | Shown as a line. Next's gate sheet is tonight's round. |
| The lookup for the office | The office does not hold `assignDriver`, and its reviews arrive already traced by the server. |
| v2's "parts with no level" filter, and its line "{v} parts have no reorder level" (`store.js:79`, `1085-1089`) | A list of 2,384 parts to fix is not a to-do list anyone will finish. The level is set where the part is: on its sheet, and when it is made. |
| Reorder levels from Excel | The billing system's parts list has no such column (`importxl.js` parts master). |
| v2's separate choice "Enter the bill by hand" | In Next, entering by hand is what the sheet already is. Reading is the extra step. |
| A bill with no photo (v2 allowed one) | Next requires the photo (`saathi-next-ui.md` §7.7.4), and reading needs it. |
| Removing an item with a single tap (Next today, gaps A9) | Replaced. A tap opens the item; removing it is its own action. |

## 6. Edge cases that matter here

**Offline**
- Reading a bill needs signal. Without it, the bill is entered by hand and saved like every Next write: kept on the
  phone and sent when there is signal.
- Allowances, expenses, closing a trip, breakdowns, supplier details and levels are all kept on the phone and sent
  later. Each says it has not been sent yet, in v2's words: "Not sent. The entry is saved on this phone. It will send
  when there is signal." (`v2/screens/money.js:311`).
- The lookup, job history, suppliers and the part sheet read what is on the phone. Each answer says when the phone
  last heard from the server.
- Reviews need the server's answer once per session, as today. Search works on an answer already fetched.

**Half-finished entry**
- Stock arrived writes nothing until Save. A new part made in a bill that is never saved does not exist. Closing
  asks first.
- A reading that comes back after the sheet has closed is thrown away.
- Expenses typed and not saved: closing the sheet asks first.
- A breakdown saved with only the bus and what happened is complete. Hours, tow and odometer can come later.
- A trip given and never closed stays among the open trips, with its age showing. Nothing reminds anyone about it
  (section 5).

**Two people at once**
- Two people add expenses to the same trip at the same time: both sets of lines are kept. The server joins a trip's
  expense lines by their ids (`sync_server.py:4463`).
- One person closes a trip while a phone that has not seen the close saves expenses to it. The expenses are kept,
  the trip stays closed, and those lines show as entered after closing. **Today that later save would reopen the
  trip**: only the expense lines are joined, and every other field follows the later write (`sync_server.py:4625-4683`).
  This is a stage-3 server item.
- The two supervisors (on alternate shifts) give the same bus an allowance: the second one sees the first open trip,
  if his phone has heard of it. If not, there are two trips. One of them can be closed with nothing spent. Only
  expenses count as cost (`DECISIONS.md` §19), so cost does not change.
- The owner and the supervisor both log the same breakdown. If the bus already has one logged in the last 12 hours,
  Log a breakdown says so, with how long ago, and offers it. It is not refused. Without that line, the double would
  count towards the Inbox row.
- The same bill entered twice: the duplicate-bill line (P1 step 11).
- A level saved from a phone that has not seen today's issues must not move the shelf count. It must not appear as an
  unexplained stock change against the storekeeper (`inventory/05` §2.4: "never be the person blamed for a shortage"). The server
  leaves `parts.qty` outside its merge on purpose (`sync_server.py:4441-4445`). A whole-part write would carry the
  old count back. This is a stage-3 item.

**A role that must not see it**
- Trip cash: `money` only (owner, supervisor). The data reaches only them, plus a driver's own trips through v1-compat
  (`v2_perms.py`).
- Supplier dues: `bills` only (owner, supervisor, storekeeper). The storekeeper sees one supplier's figures at a time.
  A total across suppliers stays in Money (v2's rule, in the comment on `store.js` `vendorCard`).
- Breakdowns: `logIncident` only (owner, supervisor). The crew manager who opens a bus from Diesel sees neither the
  breakdowns nor Log a breakdown.
- Who was on a bus: `assignDriver` only. The office receives the duty log for tracing, but gets no lookup.
- Job history: `viewJobs` only. The crew manager no longer sees the five History rows (Q6).
- Levels and new parts: `receiveStock` only. A mechanic sees the level and cannot set it.
- Reading a bill: owner, supervisor and storekeeper; the server refuses anyone else (`sync_server.py:3743`).
- Reviews search: `crewReviews`. The office's copy has no passenger details, so its search cannot find any.
- Nothing in this doc reaches a driver or a conductor (Q1).

**The slowest machine in the office** (Windows 7, Chrome 109, Core 2 Duo, a window about 620 px tall)
- Every list here shows at most 200 rows and says how many more there are. Search covers everything on the device
  without drawing it all.
- Job history searches thousands of cards while he types. The lookup replays up to 365 days of the duty log. Supplier
  dues need a pass over every bill. Measure each on the fleet-sized fixture before claiming it is fast (`CLAUDE.md`).
- Reading a bill sends a photo over yard signal and can take many seconds. The sheet stays usable while it waits.

**What the answers can and cannot say**
- The lookup says what the duty board recorded, not who drove. A swap made without changing the board is not in it.
  The gate check line is the second witness (the selfie, `DECISIONS.md` §12).
- A supplier's dues are only as right as the bill totals: section 0 item 3, and UNKNOWN on GST.
- "What is left of the allowance" is true only if every cash expense was written down (`DECISIONS.md` §19's
  warning). That is why the words say "written down".

**Words**
- Breakdown words have v1 Hindi (`i18n-hi.js:124-137`). v2's trip-cash words have none (`v2/screens/money.js:200-260`,
  `hi: ''`). Stage 2 drafts them for the owner (`DECISIONS.md` §21).
- The Inbox breakdown row names what failed in words, in the reader's language. It never shows the stored code.

## 7. How we will know it worked

| Measure | Today | Target | Where to read it |
|---|---|---|---|
| Taps to enter a 10-line bill | about 60, and 30 typed figures (read from code) | under 15 when it is read | A timed run on the fleet-sized fixture, before and after |
| Bills read by Claude | 0 in Next | 6 in 10 bills saved with signal, within 4 weeks | `purchases` marked as read, per week |
| Parts made at the counter | 0 (only Import Excel makes parts) | counted each month; UNKNOWN baseline (see P1) | `parts` with no import id |
| Parts with a reorder level | 0 of the 2,384 imported | counted at 30 and 90 days; "Running low" is not empty | `parts` |
| Trips written in Next | 0 (look only) | every trip of the week; no open trip older than 7 days after a month | `trips`; "Who opened what" for the trip sheets |
| Breakdowns logged | 0 since v1 | at least 1 a month; the Inbox row fires on the fixture with 3 in 30 days | `breakdowns`; a test |
| Who was on a bus | impossible in Next | about 5 taps from Tonight, about 3 from a bus sheet; opened every week by the crew manager | "Who opened what" |
| One trip's reviews found | scrolling 30, then See all | 1 tap and typing | A timed run on the fixture |
| Job history used | 5 rows, then nothing | See all and Every job card opened every week | "Who opened what" |
| Suppliers used | no list | opened every week; the number of suppliers with a phone number rises | "Who opened what"; `vendors` |
| Reasons to open `/v2/` for these jobs | 4 (trip cash, reading a bill, the lookup, finished jobs) | 0 | This doc. v2 writes no usage rows, so `/v2/` visits cannot be counted (`v2/screens/me.js:1354-1382`). UNKNOWN: whether a server log can show them. |

"Who opened what" (`next/sheets/adoption.js`) counts each sheet only when the sheet has a label (`test_next_s10.js`),
so every new sheet here gets one.

## 8. Notes for stages 2 and 3

- **Where things go.** Use existing seams where one exists:
  - `counterMore`: Suppliers.
  - `tonightFoot`: Who was on a bus.
  - `busCrew`: On another day.
  - Money's Owed group gains one row, by a shared edit, as `moneyMore` was made.
  - The bus sheet's breakdowns, the Yard's "Every job card" under Done today, and the person sheet's See all need
    seams or shared edits. Stage 2 names them.
- **Server, stage 3.** Three items:
  - A closed trip stays closed for every role. v2 named this (`v2/screens/money.js:1586-1591`). A late save of
    expenses must not reopen it.
  - Saving a level must never move `parts.qty`.
  - Who closed a trip is kept with the trip. This adds a field and changes none that v1 reads.
  Everything else already exists with these roles: `/ai/bill`, `breakdowns`, `vendors` and `dutylog`.
- **Bugs to fix on their own, outside this feature:**
  - Money's trip-cash label reads `e.category` (`money.js:213`).
  - The open trip dropped before the chosen period (`money.js:467`) is fixed inside P7, because P7's list is that
    same list.
- **The gate.** `test_next_caps.js` and `test_next_owner.js` exit 1 at `bc79b27` (gaps report, part F). Stage 3
  starts from a green gate.
- **Fuel.** P3 for fuel is the diesel calendar, and it waits on that doc's Q1.
- **Order.** P1 (the storekeeper, every delivery) and P7 (cash, every trip) carry the most daily weight. The rest are
  small and independent of each other.

## 9. Owner must decide

**Q1. Do drivers enter their own trip cash?**
- **Recommendation: no, not now.** You decided on 4 Nov that drivers have logins but do not use them, and that the
  supervisor records trip cash on Money (`DECISIONS.md` §7, §11). Next's driver screen has no trip cash.
- Look again if "Who opened what" shows drivers signing in to Next every week.
- If the answer is yes, the server already lets a driver write only his own trip. The allowance and the expenses he
  claimed stay fixed, a closed trip is frozen, and lines can only be added (`inventory/02` §4.4).
- A yes would need three things: a driver's screen of its own (a separate UX doc); Hindi words; and keeping the
  driver's own-trips read row (`v2_perms.py` `V1_COMPAT_READ`) when the v1-compat rows are deleted at cutover.
- Nothing in P7 changes either way.

**Q2. Who may close a trip?**
- (a) The owner or either supervisor, as in v2 (`money`).
- (b) Only the owner.
- (c) Anyone with `money`, but not the person who gave that trip's allowance. In a shop with two supervisors on
  alternate shifts, this costs nobody extra work.
- **Recommendation: (a), with names on everything.** The trip shows who gave the allowance, who entered each expense,
  and who closed it. You chose one person entering and reconciling the cash knowing that (`DECISIONS.md` §11). If
  you want a check, (c) is the cheap one.
- **And: may a closed trip ever be reopened?** Recommendation: no, as in v1 and v2. UNKNOWN: how often does a receipt
  turn up after the trip is closed?

**Q3. Reorder levels: who sets them, and where do the numbers come from?**
- **Recommendation:**
  - Whoever may receive stock (owner, supervisors, storekeeper) sets a level on the part's sheet.
  - A new part starts at 2, as in v1.
  - No bulk import, because the billing system's Excel has no such column.
- Levels then arrive one part at a time, as parts are received and looked at.
- UNKNOWN: does the storekeeper keep a list of levels anywhere today, on paper or in the billing system? If so, that
  list should be entered once, and is a different job.

**Q4. Who may make a new part?** (light; gaps B8)
- **Recommendation:** whoever may receive stock, as in v2. The server already allows the owner, the supervisor and
  the storekeeper to write parts.

**Q5. Who logs a road breakdown, every time?**
- **Recommendation:** the supervisor on shift who takes the driver's call, on the bus sheet.
- If nobody will log every breakdown, remove the Inbox breakdown row instead (gaps A10). A row fed by occasional
  entries ranks the buses whose breakdowns got typed, not the buses that break down.

**Q6. The crew manager stops seeing a bus's last five job cards.**
- Today he sees them on a bus opened from Diesel. The capability table has never given him job cards (`v2/caps.js:200`).
- **Recommendation:** follow the table. He gets Who was on a bus on that same sheet instead.

**Not decided here:** who marks a bill paid (gaps A6). This doc changes nothing about it (section 0 item 4).
