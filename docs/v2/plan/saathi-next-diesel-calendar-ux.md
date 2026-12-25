# Diesel calendar: one bus's fills by date, to put the old ones right (UX)

Slug: `saathi-next-diesel-calendar`. Stage 1 of the pipeline (`docs/v2/PIPELINE.md`). It adds to Saathi Next's Fuel
place and bus sheet and redesigns neither. It builds on `saathi-next-diesel-ux.md` (7 Dec),
`saathi-next-diesel-v1-ux.md` (14 Dec), `saathi-next-gaps-ux.md` F4 and the change log of open PR 12
(`saathi-next-changelog-ux.md`). Code read at `bc79b27` (main).

**The ask** (owner, 18 Dec, voice-typed): *"Also, we've got to make something in the diesel fill log sheet where they
can see like a calendar for every bus and see the record of the fills and edit them on the date, because a lot of
previous data is not right is what they say. Once they do all of this correction, we'll reverse this. Or maybe we'll
keep it with, because we have the logs for it, I think."*

**How the ask is read here.** "They" are the people who may correct a fill today: `editFuelFill`, held by the owner,
the supervisor and the crew manager (`v2/caps.js:158`). They need one bus at a time, shown as the days of a month: which
days have a diesel fill, what each fill says, and a way to put a wrong one right on its own date. They also need to
add a fill that is missing and take out one that was typed twice. This is a correction tool first.

**What this depends on. Read this before the rest.** The owner's "we have the logs for it" is not true of the live app
today.
- A fill keeps two names and no old values. The server stamps the first writer (`_createdBy`) and the last writer
  (`_by`), and `_by` is overwritten on every save (`sync_server.py:4836-4876`). If a fill's litres go from 375 to
  357, nothing anywhere says they were ever 375 (`saathi-next-changelog-ux.md`, "What exists today").
- The change log would keep the old values. It is written by the server, read only by the owner through
  `GET /changelog`, and adds "Show changes" to a fill. It is commit `de70341`, on the branches of open PR 12. It is
  not on `main`, so it is not live.
- A clean-up means hundreds of overwrites, made by the same people who log the fills. The append-only rule was
  written against exactly this: "fuel that shows a mileage drop ... only a manager changes or removes them"
  (`sync_server.py:1557-1560`). Without the change log, each correction erases the old value for good.
- **Recommended order:** the change log goes live first, or in the same release. The calendar's corrections stay
  off until the change log is recording on the live server. A read-only calendar shipped first is not a way round
  this, because it puts every old fill two taps from today's "Edit this fill". This is owner question Q1. Stage 2
  can start from this doc's recommendations. Stage 3 must not ship corrections before Q1 is answered.
- **A correction that clears something must stay cleared. Today it does not.** This is a bug in existing code, to be
  fixed on its own before the clean-up starts. It is not part of this feature.
  - The edit form clears a tick or a field by leaving it out of the record: "Filled to full" on an old part fill,
    "Odometer not working", an emptied Pump or Where, and the "saved below the last" mark (`busadmin.js:951-953`,
    `816-817`).
  - The server puts back any field that a write to a fill leaves out (`_merge_stale_fields`,
    `sync_server.py:4672-4682`; `fuel` and `def` are both in `_MERGE_STORES`).
  - Measured on a temporary local database running the server code at `bc79b27` (a scratch script, not a repo test):
    a crew manager's correction and a supervisor's correction both kept the new litres. In both, `full: false`,
    `noKm: true`, the pump and `odoBelowLast` came back. The server re-stamps a merged write, so the next sync puts
    the old values back on the corrector's own device too.
  - Read from the code, not run: a fill whose "Odometer not working" comes back opens next time with no km field.
    Saving it then writes the reading as 0 (`busadmin.js:967, 978, 949`), so a reading added during the clean-up is
    lost the next time anyone corrects that fill.

## 1. The job

The person is the crew manager (the owner named Mohan ji for diesel, `saathi-next-diesel-ux.md`) or one of the two
supervisors (`inventory/05-user-needs.md` §2.2). They sit at the office PC (Windows 7, Chrome 109; a crew manager's
recording of 16 Dec shows fills being corrected there, `2b6991b`) or hold a phone, with the office's own record of
diesel fills beside them (commit `5720008` calls it "the office sheet"). They work through the fleet one bus at a
time. For each fill on the record, they find it in the app on its day and check its litres, rupees and km reading. If
the app has nothing on that day, they add the fill. If the app has the same fill twice, they take one out. If a fill
sits on the wrong date or the wrong bus, they move it. Then they go on to the next day and the next bus. They are
finished when every bus's fills agree with the record. Then the bus's trips and
km/l mean something again, the fill form at the pump stops saying "lower than the last fill" because of a typo from
weeks ago, and the diesel lines in Money and on each company's bill are right. This is a long sitting, not a moment at
the pump. The person has a keyboard or a phone, a pile of paper and about 100 buses to go through. Anything that costs
more taps than striking out a figure on paper will lose to the paper.

UNKNOWN: which logins will do the clean-up? What is the true record: the office sheet (paper or a spreadsheet?), the
pumps' bills, or the drivers' slips? (Q6.)

## 2. What they do today

### Where fills are today (Saathi Next)

- **Who reaches the fills.** The owner and the supervisor go to Fleet, then the Fuel segment, or to Fuel in the desk
  sidebar at 1280px and wider. The crew manager uses the Diesel tab, which shows the same Fuel page
  (`next/screens/fleet.js:1391`). He has the phone layout at every width, including on an office PC
  (`next/app.js:71-73`). The store has no Fuel page. It has only "Log diesel" on Counter
  (`next/sheets/busadmin.js:1060`), and it may not change a fill once it is saved.
- **The Fuel page**, from top to bottom: Log a fill; Last fill logged; this month's figures; By bus, last 30 days (8
  buses, then Show more); Readings to check; Fill history. Fill history mixes every bus's diesel and AdBlue fills,
  newest first. It shows 10, and "Show 20 more" adds 20 at a time (`fleet.js:675-685, 967`). It has no search and no
  filter by bus or by date (gaps report 17 Dec, B3).
- **The fill sheet.** A fill row opens the fill sheet: Bus, Litres, Amount, Km reading, Filled on, Logged, Trip and
  km/l, Part fill and Pump. Anyone who holds `editFuelFill` also sees "Edit this fill" (`fleet.js:1181-1209`,
  `busadmin.js:1056-1059`).
- **The edit form** (`fuelEdit`, `busadmin.js:958-1037`) changes the litres, the amount, the km reading, "Odometer not
  working", "Filled to full", the pump and Where.
  - The bus is a fixed row, there is no date field and there is no remove. `saathi-next-gaps-ux.md` §4 decided this:
    `fuelEdit` has the "bus fixed", and its "must NOT have" column says "delete".
  - A reading lower than the fill before needs the tick "The last reading ({km} km) is wrong. Save mine."
  - A reading higher than the fill after is not checked at all. `floorFor` looks only at earlier fills
    (`busadmin.js:905-919`), and `validateFill` is called without a ceiling (`busadmin.js:944`).
  - A tick or a field cleared on this form does not survive the server. See the opening section.
- **The bus sheet has no fills.** A "Recent fills" word is registered and never drawn (gaps report, word audit).
- **The server rules.** The owner, the supervisor and the crew manager may change any field of a diesel or AdBlue fill,
  or remove it. The store may only add fills (`sync_server.py:1556-1563, 1971-1976`). No field is protected, not even
  who logged the fill or when it was typed. The server never deletes a record. A removal only sets a flag
  (`inventory/README.md`). Inventory 02 §4.4 and 04 §3.2 still say "append-only for non-managers". They were written
  before 7 Dec, when the crew manager was added (`5832ccb`).

### What each part of the clean-up costs today

| Task | Path today | Screens | Taps |
|---|---|---|---|
| Correct one fill from three weeks ago | Fuel or Diesel, then Fill history, then "Show 20 more" k times, the fill, Edit this fill, type, Save the change | 3 | 4 + k. k grows with the fill's age. At the fleet fixture's rate (1,500 fills over 90 days, about 17 a day, `v2_layout_fleet.py:305-316`), a fill 21 days old is about the 350th row. That means k is about 17, so about 21 taps. Each "Show 20 more" redraws the whole Fuel page, fleet figures included (`fleet.js:967`, then `fuelBody`, then `fuelStats`). The real rate is UNDETERMINED (`inventory/03-data-and-sync.md` §2, store 13). The person also has to pick one bus's row by eye out of every bus's rows. |
| See which days of a month one bus has fills | No path | — | — |
| Put a fill on its right date | No path. The edit form has no date | — | — |
| Put a fill on its right bus | No path. The bus is fixed | — | — |
| Add a missing fill up to 31 days back | Log a fill, Bus, search and pick, litres, amount, km (filled in with the bus's reading today, not the reading before that day, so it is retyped), Date of fill, Save (twice if the reading is out of order) | 2 + the bus list | About 7 + typing. This comes after the first row's hunt, to check that the day really has no fill. |
| Add a missing fill more than 31 days back | Refused: "Pick a date in the last 31 days." (`fleet.js:149, 712`) | — | — |
| Remove a fill typed twice | No path, not in Saathi Next, v2 or the original app. Litres cannot be set to 0 (`validateFill` needs more than 0). The store's form says the opposite: "A saved fill cannot be changed. Add a correcting fill if it is wrong." (`busadmin.js:103`, drawn at `fleet.js:1250`). Following it adds a second fill and doubles the litres. | — | — |

The owner and the supervisor at the desk take the same path. The list pane holds the Fuel page, and the fill and the
edit form open in the detail pane.

### Where the wrong data comes from (evidence, not a count)

- Until 7 Dec there was no Date of fill. A fill typed two or three days late carries the day it was typed
  (`saathi-next-diesel-ux.md`, addendum 7 Dec 2:32 PM).
- The original app is still opened from its installed icon (14 Dec photo, `saathi-next-diesel-v1-ux.md`). It still
  dates every fill by the moment it is typed (`app.js:8408`, `at: Date.now()`). It also raises the bus's own reading
  from a fill (`app.js:8413-8420`).
- Readings are out of order. One example is a 2 Dec fill at 4,53,634 km before a later fill at 4,51,978 km (`e03daaf`).
  Another is a same-day fill placed before its own earlier fill (`5720008`).
- A wrong high reading blocked every later fill for its bus (`df22aec`, owner 11 Dec).
- Copies came from double taps ("the same shape sat under fuel", fixed 9 Sep, `inventory/05` §3, `5e62874`) and from
  the store being told to "add a correcting fill".

## 3. The flow

A trip is the run between two diesel fills of one bus, as the app already counts it (`saathi-next-diesel-ux.md`,
item 4).

### A. To the bus's month

1. **Fuel place.**
   - Sees: the Fuel page as it is today, plus one new row, "Diesel calendar", for people who hold `editFuelFill`. It can
     be reached without scrolling past the fleet lists.
   - Does: taps it.
   - Writes: nothing.
2. **Which bus.**
   - Sees: every bus on the register, with a search by number. This is the same bus list the fill form uses, not only
     the buses with trips in the last 30 days.
   - Does: types a few digits and picks the bus.
   - Writes: nothing.
   - **Two other ways in.** Both land on step 3.
     - A new "Diesel calendar" row on the bus sheet opens this month.
     - A row under "Readings to check" now opens that bus's calendar at the month of its newest trip without a figure,
       not the bus sheet. This is the one existing row that changes where it goes. The row names a reading problem,
       and the calendar is where a reading is put right. Everyone who sees that group today holds `editFuelFill`. For
       anyone who does not, the row still opens the bus sheet.
3. **The bus's month.**
   - Sees:
     - The bus number and the month.
     - Every day of the month. Days with a diesel fill are clearly different from days without one, and each day
       shows how many fills it has.
     - Marks on days where something does not add up. Each mark gives its reason in words:
       - reading lower than the fill before, naming that fill's day and reading;
       - reading did not move;
       - does not fit ({km} km on {litres} L);
       - looks like a copy of another fill that day (same litres and same reading, or both without a reading).
     - For this bus this month: the litres, the number of fills and the km/l over the trips that have a figure, or a
       dash with its reason when none do. The rupees show only to people who hold `money`.
     - How many days this month are marked.
     - A way to the month before, the month after, and the next marked day in either direction.
     - While this device is still receiving fills, the calendar says so instead of showing empty days.
   - Does: chooses a day, or moves to another month or marked day.
   - Writes: nothing.
4. **The day.**
   - Sees: that day's diesel fills in the order they happened. Each fill shows:
     - litres, rupees, and the km reading or "no reading";
     - the trip it closes: km and km/l, or a dash with the reason;
     - "part fill" when it is one;
     - the pump and Where;
     - who logged it and when, with "{n} d after the fill" when it was typed later;
     - that it was saved past a reading warning, when it was;
     - that it was changed since it was logged, with who changed it last and when;
     - "not sent yet" while it waits on this device.

     Fills removed from that day are listed as removed, with who removed them and when, and Put back. After them
     comes "Add a fill on this day".
   - Does: opens a fill, adds one, or puts one back.
   - Writes: nothing.

### B. Correct a fill

5. **The fill, ready to correct.**
   - Does: taps a fill on the day.
   - Sees: the correction form straight away. The day already showed everything the read-only fill sheet would.
     - The fields are Date of fill, Bus (Q4), Litres, Amount, Km reading, "Odometer not working on this bus",
       "Filled to full", Pump and Where.
     - Next to the reading: the fill before and the fill after on this bus, each with its day and reading.
     - While the person types: every trip figure the change would alter, each as "now" and "after". A new reading
       touches two trips: this fill's, and the trip of the next fill that has a reading. A new date or bus touches at
       most three.
     - Who logged the fill and when. These are shown as facts, not as fields.
     - For the owner, once the change log is live: Show changes.
   - Writes: nothing.
6. **Save.**
   - Does: changes what is wrong and taps Save. The rules are the fill form's rules (owner, 14 Dec), checked against
     both neighbours:
     - The litres must be more than 0. The amount may be left empty, which saves 0.
     - A reading lower than the fill before or higher than the fill after is recorded only on a second Save. The first
       Save names that other fill and its day. The other fill is not touched, and its day stays marked until one of the
       two readings is right.
     - The date cannot be after today. A fill moved to another day is placed among that day's fills by its reading, as
       a back-dated fill is today (`fleet.js:838-857`). It is checked against its new neighbours.
     - A new bus (Q4): the reading is checked against that bus's fills on either side of the day. The fill keeps the
       day and the time it has.
     - The device may have learned that someone else changed this fill since the form opened. If so, Save first says
       who changed it and what it now says, and writes nothing yet. The person then saves over it or goes back.
   - Writes: this one fill, the same record in `fuel`, and only the fields that changed.
     - Who logged it (`by`) and when it was typed (`loggedAt`) never change.
     - A fill logged before 7 Dec has no `loggedAt`. When its date moves, its old date is kept as the moment it was
       logged.
     - The server stamps who saved it and when. The change log, once live, keeps each changed field as "was" and "now".
     - Nothing else is written: no other fill, and not the bus's own reading.
7. **Back on the month.**
   - Sees: the same bus and month, at the day where the fill now sits. The day shows the new figures and freshly worked
     marks, including the next fill's trip, and the app says "Fill corrected".
   - Writes: nothing.
   - **Taps** from an open month: the day, the fill and Save, which is 3 taps plus the typing. A reading out of order
     costs one more Save.

### C. Add a missing fill on a past day

8. **Add.**
   - Does: on a day, taps "Add a fill on this day".
   - Sees: the fill form everyone already uses, in the original app's order (14 Dec), with the bus and the date already
     set.
     - The km reading is filled in from the last fill before that day, not from the bus's reading today, which is what
       the form fills in now. Only the digits that moved need typing.
     - The live panel (last fill, run since it, this tank) works from that day's neighbours.
     - Opened from the calendar, the form accepts a date older than 31 days (Q3).
   - Does: types the litres, the amount, the reading and the pump, then taps Save. The back-dated rules apply: the
     reading must fall between the fill before and the fill after, and a reading out of order needs a second Save.
   - Writes: a new fill in `fuel`, dated that day and placed among that day's fills by its reading. `loggedAt` is now
     and `by` is this person.
9. **Back on the month** at that day, with the new fill on it. **Taps:** the day, Add and Save, which is 3 taps plus
   the typing.

### D. Remove a copy

10. **Remove.**
    - Does: opens the copy in the correction form and taps "Remove this fill".
    - Sees: one question that names the fill (bus, day, litres, reading, and who logged it and when). It says what
      removing does: the fill leaves this bus's figures, Money and the company bill, and the next fill's trip becomes
      {km} km over {litres} L.
    - Does: confirms.
    - Writes: the fill is marked removed (`_deleted`). The server keeps it, because it never deletes a record. The
      change log, once live, records the removal.
11. **Back on the day.**
    - The fill is listed as removed, with who removed it and when, and Put back.
    - The figures and marks are worked out again.
    - **Taps:** the day, the fill, Remove and confirm, which is 4.

### E. Put a removed fill back

12. **Put back.**
    - Does: taps Put back on a removed fill.
    - Writes: the removal is undone, and the fill is exactly as it was. If its reading no longer fits its neighbours,
      its day is marked like any other. The change log, once live, records it.

### On the desk, and the crew manager at the office PC

- **Owner and supervisor at 1280px and wider.** The Fuel page stays in the list pane. The bus list, the month and the
  correction form open in the detail pane beside it. Saving a correction brings the month back to that pane. It never
  leaves the pane empty and never jumps to the top of the Fuel page.
- **The crew manager** has the phone layout at every width (`next/app.js:71-73`). At the office PC he works in the
  centred phone column, with a mouse and a keyboard, and all of the steps above must work there.
- **Wherever the person came in from** (Fuel place, bus sheet or Readings to check), after a correction, an addition
  or a removal they are back on the same month. A phone shows at most two sheets at once (`saathi-next-ui.md` §4.13).
  Going from the bus sheet to the calendar to the correction makes three. Stage 2 decides how; the behaviour is fixed.

## 4. Screens

| Screen | The job it serves | Role | What must be on it | What must NOT be on it |
|---|---|---|---|---|
| Fuel place (existing: Fleet → Fuel, desk Fuel, the crew manager's Diesel tab) | Get to the bus whose fills need checking | Owner, supervisor, crew manager | One "Diesel calendar" row, which declares `editFuelFill` and can be reached without scrolling past the fleet lists. "Readings to check" rows open that bus's calendar at the problem's month. | A second list of fills. Any new figure. The row for anyone without `editFuelFill`. |
| Bus list (existing, the same one the fill form uses) | Choose the bus | Same | Every bus on the register, searchable by number | Buses taken off the register |
| Bus sheet (existing) | A door to this bus's fills | Owner and supervisor (from Buses), crew manager (from By bus) | One row to this bus's Diesel calendar (`editFuelFill`) | The fills themselves. A fill total. |
| **Diesel calendar, one bus and one month (new)** | "On which days did this bus take diesel, what does each fill say, and which ones look wrong?" | Owner, supervisor, crew manager (`editFuelFill`) | Every day of the month, with days that have fills told apart from days without. The number of fills on each day. Marks with their reasons in words. The month's litres, fill count and km/l, with rupees only for `money`. The months before and after, and the next marked day. For the chosen day: its fills with all their facts, removed fills with Put back, and "Add a fill on this day". When the fills last arrived, or that they are still arriving. | AdBlue (Q5). Other buses. Fleet figures and rankings. Boxes to type into. A km/l without a reading behind it (Odo rule 1: a dash with the reason). The change log's old values, which belong to the owner (PR 12). Explanatory sentences. |
| Correction form (existing `fuelEdit`, extended) | Put one fill right | Same | Date of fill, Bus (Q4), Litres, Amount, Km reading, the two ticks, Pump, Where. The fill before and the fill after, each with its day and reading. The trips this change alters, "now" and "after". Who logged the fill and when, as facts. Remove this fill (Q4). Save, with the second-Save rule. For the owner, once PR 12 is live: Show changes. | Editing who logged the fill or when it was typed. Any other fill's fields. The "… is wrong. Save mine." tick box. A required reason. |
| Remove question (new, a confirmation) | Make sure the right copy goes | Same | The fill named. What removing it does to the next trip and to the totals. That it can be put back. | A removal that does not name the fill |
| Fill form opened from a day (existing `fuelEntry`) | Add a missing fill | Same, from the calendar | The bus and the date already set. The reading filled in from the last fill before that day. The 31-day limit lifted on this path only (Q3). | A second, different form for the same act |
| Fill form at the counter (existing, store) | Log today's fill | Store | The line "A saved fill cannot be changed. Ask the crew manager or a supervisor to correct it." | "Add a correcting fill if it is wrong". That instruction makes a second fill and doubles the litres. |
| Fill sheet (existing `fuelFill`, opened from Fill history) | Read one fill | Owner, supervisor, crew manager | Unchanged | New rows. On 16 Dec this sheet was cut off below the window on the office PC. |

## 5. Dropped

1. **A calendar for the whole fleet.** About 100 buses a day on one calendar tells nothing about any one of them. The
   clean-up goes bus by bus against the record. Fill history stays the fleet-wide list.
2. **AdBlue on the calendar** (unless Q5 says otherwise). The ask is about diesel. AdBlue is a separate record with an
   optional reading and no trips (`fleet.js:701-704`), so showing both would make every day answer two questions.
   AdBlue keeps today's path: Fill history, then the fill, then Edit this fill.
3. **Typing straight into the calendar.** A correction has to be checked against the fill before and the fill after,
   and has to show what it does to the trips. That belongs in one fill's form, not in a day of a month.
4. **Changing many fills at once**, such as moving a week by a day or applying one fix to every fill at a pump. Nobody
   asked for it, and a bulk change is the silent rewrite this tool must never make. One fill means one check and one
   line in the log.
5. **Mending the km chain automatically.** When one reading is put right, the app never renumbers, raises or lowers
   the later readings. Other fills are only marked. A person changes each of them, or none.
6. **Clearing the marks stored on other fills.** A fill saved past a reading warning keeps that fact (`odoBelowLast`,
   `odoAboveNext`) after the chain is mended, because it records what the person was told at the time. The calendar's
   marks come from the readings as they stand now, so a mended chain shows no mark.
7. **Correcting the bus's own reading.** The bus record's odometer is a different record and needs a different right.
   Job cards, WhatsApp readings and the original app's fill form write it. Changing it needs `writeBusOdometer` (owner
   and supervisor), and the server refuses a bus write from the crew manager. Its "Correct the odometer" row is not
   built (gaps report A4). If a typo also went onto the bus, the pump's form keeps saying "lower than last" until the
   bus's reading is fixed there.
8. **A typed reason for each correction.** It would cost typing on each of hundreds of corrections. The change log
   already says who changed which field, from what to what, and when.
9. **A "checked against the record" mark for each bus or month.** Nobody asked for it, and it is a new kind of record.
   The change log shows how far each person got. Ask if a count of "buses done" is wanted.
10. **Undo from the change log.** PR 12 left it out ("not now"). A wrong correction is corrected again, and the owner
    can see the old value.
11. **A calendar for the storekeeper.** The store logs fills and may not change them: the server keeps fills
    append-only for staff (`sync_server.py:1971-1976`), and `editFuelFill` leaves the store out. The calendar is for
    correcting.
12. **A "this bus's month" row on the fill sheet.** That sheet was cut off below the window on the office PC on 16 Dec,
    so it gains no rows. It stays the read-only view from Fill history.
13. **The fill sheet before the correction form, from the calendar.** The day already shows what the fill sheet shows,
    so skipping it saves one tap per correction. The Fill history path keeps the fill sheet, then Edit this fill.
14. **Dropping the 31-day limit on the everyday fill form.** The limit stays. Nobody logging today's fill needs an older
    date, and a slip of the date picker there would bury a fill months back. Only "Add a fill on this day" in the
    calendar goes further back, and only for the three correcting roles (Q3).
15. **The edit form's tick box "The last reading ({km} km) is wrong. Save mine."** The second Save replaces it. That
    has been the fill form's rule since 14 Dec, so the same people now have one rule for one fact.
16. **A search box on Fill history** (gaps report B3). To find an old fill to correct, the calendar is the way in, by
    bus and by date. A second way to the same fill would be a second thing to learn. B3's other use, looking at one
    bus's consumption, is covered by the calendar's month figures.
17. **Rupee totals for the month without `money`.** The Fuel page already hides the month's rupees from the crew
    manager (`fleet.js:658`), and the calendar keeps the same rule. Each fill's amount stays visible, as it is today on
    Fill history and on the fill sheet.
18. **A rule that nobody corrects a fill they logged themselves.** The crew manager logs fills at the pump
    (`inventory/05` §2.3 job 2, from `2e5c4cd`) and is the person who knows his own typos, so the rule would stop the
    clean-up. The change log shows the owner every correction a person makes to their own fills.
19. **An Inbox row or a push notification for every correction.** Hundreds of them in a clean-up would bury the Inbox.
    The change log is where the owner looks.
20. **Recording that a meter was replaced.** When a bus's meter really was changed, its first lower reading stays
    marked for good. Nobody asked; ask if staff run into it.
21. **A fleet-wide list of buses with old marks.** "Readings to check" covers only the last 30 days. An all-time list
    would help put the clean-up in order, but it is a new figure nobody asked for. Ask if it is wanted.
22. **Moving a fill between diesel and AdBlue.** They are separate records with different rules. A fill logged as the
    wrong kind is removed here and logged again as the right kind. An AdBlue fill more than 31 days old cannot be
    logged again, which should be rare.
23. **Switching off only the calendar and keeping "Edit this fill"** (see Q2). That would keep the right while removing
    the only practical way to use it.

## 6. Edge cases that matter here

**Offline**
- Every fill is on every device that may read fuel. The fuel store has no send window (`sync_server.py:5200` has no
  `fuel` entry; `inventory/03` §2 store 13 says "stored forever"). So the calendar shows, and corrections save, with no
  signal. A correction waits on the device, its fill says "not sent yet", and it goes when there is a signal
  (`inventory/03` §6).
- The checks against the neighbours use what this device holds. If the server later holds a different neighbour, the
  day is marked after the next sync. Nothing is changed to make it fit.
- If the server refuses a correction, the person is told and the correction is kept on the device. It is not dropped
  without a word (`inventory/03` §6, "Not offline-safe").
- The owner's change log needs a signal (PR 12). Correcting a fill does not.
- A device may still be on its first sync, or its storage may have been cleared or evicted (`inventory/05` §1 on cheap
  phones; the full reset in the 16 Dec refresh guide). Its days must not read as "no fill" while fills are still
  arriving, or the person will add a fill that already exists.

**A half-finished entry**
- Nothing reaches a fill until Save, so closing the form changes nothing. If something was typed, closing asks before
  throwing it away (`saathi-next-gaps-ux.md` §6).
- If the clean-up stops halfway, every saved correction stays saved and every other fill stays as it was. A fill is
  never half corrected.
- Any change to the reading cancels a second Save that an out-of-order reading had set up, as on the fill form
  (`fleet.js:1271-1286`).

**Two people at once**
- **The same fill.** Today the later save wins for the fields it carries, and neither person is told. The whole
  record is last-write-wins (`inventory/03` §5.1-5.2), and a save that arrives stale is re-applied on top of the
  other one (`v2/sync.js:1818-1858`).
  - On the calendar, each fill must say who changed it last and when.
  - Save must say so when the fill has changed since the person opened it.
  - The change log keeps both changes.
  - Advice for the clean-up: split the fleet by bus between people.
- **The same bus, different fills.** Both corrections land. Each was checked against what its own device held. If
  together they disagree, the day is marked after sync.
- **Removed on one device, corrected on another** that had not yet seen the removal. The fill must stay removed, and
  the person who corrected it must be told. Today's sync can bring a removed record back in this case
  (`inventory/03` §5.2, item 5).
- **Someone at the pump logs today's fill** while a correction to last week is being typed. At Save, the correction is
  checked again against what the device now holds, as the fill form does (`fleet.js:1361-1371`).

**A role that must not see it**
- The calendar, its rows on the Fuel page and the bus sheet, adding a fill more than 31 days back, Remove and Put back
  all declare `editFuelFill` (owner, supervisor, crew manager). Nobody else reaches them, the store included. A screen
  that declares nothing is reachable by nobody.
- The store keeps "Log diesel" and gets the new line that says whom to ask. The server keeps refusing any change or
  removal from the store.
- Drivers, conductors, mechanics and the office have no Fuel place and get nothing from this.
- Rupee totals need `money`. The change log's old values are the owner's alone (PR 12).
- If the owner narrows Remove or "move to another bus" (Q4), it becomes its own capability in `v2/caps.js` and in the
  server's `FILL_EDITORS`. It is never a role test inside a screen (`v2/caps.js:126-129`).
- Today the server accepts any change to a fill from these three roles, including a change to who logged it. The form
  never changes who logged a fill or when it was typed, so the server must refuse those changes too. The one exception
  is a fill that has no logged moment yet (from before 7 Dec), which may be given its own old date once. That is deny
  by default: v1 leaked six times by trusting the screen (`inventory/02` §6.1).

**The slowest machine, the desk and the phone**
- **The office PC** (Windows 7, Chrome 109, some Core 2 Duos). Opening a bus's month, choosing a day and saving a
  correction must work from that bus's fills alone. Today the Fuel page works out every bus's trips each time it is
  drawn, and every "Show 20 more" draws it again (`fleet.js:621-647, 967`). A save on the calendar must not make the
  person wait for that before the next day opens. Stage 2 sets the time budget from a measurement on the fleet
  fixture. This doc claims no timing.
- **The desk, at 1280px and wider** (owner and supervisor). Everything opens in the detail pane. Every action,
  including Save, Remove and the second Save, must be reachable on the office screen, never cut off below the window.
  The Windows 7 office window is about 620px tall. On 16 Dec "Edit this fill" sat under the taskbar there; `2b6991b`
  fixed that for the fill sheet. UNKNOWN: the office PCs' width. The layout tests use 1366px and 1024px.
- **The crew manager at the office PC** has the phone layout at every width (`next/app.js:71-73`), so he uses the
  calendar there as he would on a phone, in a window about 620px tall. The month, the chosen day's fills and their
  actions must all be within reach at that height.
- **A phone at 360px.** The month and the chosen day's fills must both be usable without scrolling sideways. While the
  person types, the fill before and the fill after must be visible next to the km field. On 11 Dec a reason sat below
  the screen's edge and nobody saw it (`saathi-next-error-states.md`).
- Every new word exists in Hindi and English (`saathi-next-ux.md` principle 8). No emoji, and nothing in the styles
  beyond the Chrome 109 floor (CLAUDE.md).

**The records themselves**
- A tick unticked or a field emptied in a correction stays that way after every device has synced. Today the server
  puts it back (see the opening section).
- Fills from the original app have no `loggedAt` and are dated when they were typed (`app.js:8408`). Their first date
  is the moment they were logged, and that is kept when they are moved.
- A fill with no reading (odometer not working) is a fill, not a mistake. Its litres ride into the next trip, and
  adding a reading to it closes that trip.
- An old part fill (`full: false`) shows as one, and its "Filled to full" can be corrected.
- A bus may take several real fills on one day, at two pumps on a long route. They are never marked as copies unless
  the litres and the reading are both the same.
- A bus taken off the register keeps its fills. It is not in the bus list, so its fills are not corrected here.

## 7. How we will know it worked

1. **Taps to correct a fill three weeks old**, counted on the fleet fixture at 360px and at 1366px. Today it is 4 + k,
   about 21 at the fixture's rate, and more the older the fill. The target is at most 7 from the Fuel place (row, pick
   the bus, month before if needed, day, fill, Save) and at most 5 from a bus sheet. Each further month back adds one
   tap, and a reading out of order adds one more Save.
2. **Buses under "Readings to check"** on the Fuel page, read on release day and again 14 days later.
3. **Trips without a figure for a reading reason** (lower than the fill before, did not move, does not fit) across the
   fleet over the last 90 days, counted from the records before the clean-up and 14 days after.
4. **New fills saved past a reading warning each week** (`odoBelowLast` or `odoAboveNext` set), comparing the two weeks
   before the clean-up with the two weeks after. A mended chain means fewer "tap Save again" moments at the pump.
5. **Look-alike copies** (same bus, same day, same litres, same reading), counted before and after.
6. **Who used it.** The number of different people who opened the calendar in its first week, from Who opened what.
   Today it counts sheets opened from slot rows (`next/app.js:198`), so stage 3 must make sure the calendar's openings
   are counted. The fills corrected, added, removed and put back, per person (change log).
7. **Pace.** The median time between one person's consecutive corrections in one sitting, read from the change log's
   times. Compare it with one timed session of correcting on paper.
8. **After the clean-up**, if the calendar is kept: corrections per week in weeks 3 to 8. The owner's "reverse this"
   should be decided on this number (Q2).
9. **Old screens emptied: none.** This adds one sheet, a row in two places and one changed row. What it removes is
   paging through Fill history to reach an old fill. "Show 20 more" taps are not counted today, so that saving cannot
   be read afterwards unless stage 3 starts counting them.

## 8. Owner must decide

### Owner's answers (18 Dec 2026)

The owner took the recommendation on Q1 to Q5:
- **Q1.** The change log (PR 12) goes live first, or in the same release. The calendar's corrections stay switched off
  until the change log is recording on the live server.
- **Q2.** Keep the calendar after the clean-up.
- **Q3.** From the calendar, any past date: correct a fill of any age and add a fill on any past day. The everyday fill
  form keeps its 31 days.
- **Q4.** A correction may remove a fill or move it to another bus, for the owner, the supervisor and the crew manager.
- **Q5.** Diesel only. AdBlue fills keep today's correction path.

Still open, because the answer above did not name them:
- **Q6:** which logins do the clean-up, and what record they check against.
- **Q1, PR 12's own two questions:** who may read the change log, and how long changes are kept. The recommendation
  below stands, but retention and who may see it are the owner's to confirm when PR 12 is reviewed.
- **Q3, the month the clean-up starts from,** and whether a past month's company bill may change, and who tells the
  company.

The questions as they were put follow.

**Q1. Should the change log go live before the calendar?**
- **Today:** the owner believes "we have the logs for it", but the live app does not have them. A fill keeps only who
  logged it and who saved it last, and no old values. The change log that keeps old values is PR 12 (commit
  `de70341`), which is open and not merged.
- **Recommendation:** review and deploy PR 12 first, or in the same release. Switch the calendar's corrections on only
  once the change log is recording on the live server. Every correction made before then erases the old value for
  good, and a clean-up is hundreds of corrections. Shipping a read-only calendar first does not get round this,
  because it brings every old fill within two taps of today's "Edit this fill".
- **PR 12's own two questions.**
  - Owner only, or the supervisor too? Owner only, as built.
  - Keep 365 days? Keep changes to diesel and AdBlue with no time limit, because the fills themselves are kept for
    ever and a cleaned figure can be questioned long after the clean-up (a dispute with a pump, a driver's mileage).
    Keep 365 days for everything else.
- **If the answer is "calendar first":** the rest of this doc still stands, but the clean-up will leave no record of
  what any figure was before.

**Q2. After the clean-up, should the calendar stay or be switched off?**
- **Recommendation: keep it, with the change log live.**
  1. The causes have not stopped. The original app is still opened (14 Dec) and dates every fill by the moment it is
     typed. Fills are still typed in days late. Copies and typos will happen again.
  2. Without the calendar, old fills are out of reach again: Fill history pages 20 at a time across every bus (gaps
     report B3). Switching it off brings back the problem the clean-up fixed, with no way to fix it the next time.
  3. The owner's own reason for keeping it, the logs, is true once Q1 is done. From then on, every correction carries
     who made it, when, and the old value.
- **Decide on §7 item 8 in weeks 3 to 8.** If corrections fall to almost none, keeping the calendar costs nothing. If
  they stay high, the errors are still being made, and the calendar is where they get caught.
- **To switch it off anyway:** this is a permission, not a separate switch.
  - For the crew manager, it means taking him out of `editFuelFill` (`v2/caps.js`) and out of `FILL_EDITORS` on the
    server, together. That removes the calendar and "Edit this fill" for him at once.
  - The owner and the supervisor would keep both, as they had before 7 Dec. On the server, the supervisor's right
    comes from being a manager (`MANAGER_ROLES`), not from `FILL_EDITORS`.
  - Switching off only the calendar is dropped (§5 item 23).
- **A middle course, if wanted:** after the clean-up, only the owner and the supervisor may correct fills older than
  31 days. That needs a new capability.

**Q3. How far back may the clean-up go?**
- **Today:** a correction has no age limit, but a new fill can be dated at most 31 days back.
- **Recommendation:** from the calendar, the three correcting roles may correct a fill of any age and add a fill on any
  past day. The everyday fill form keeps its 31 days. Name the month the clean-up starts from, so nobody spends a day
  on months nobody will check. The fuel log was built in June (`0f5cdae`). When the first real fills were typed is
  UNKNOWN.
- **What this touches:** when old fills change, Money's diesel totals and each company's bill for those past months
  change too. Company bills have included fuel and AdBlue since 7 Dec (`saathi-next-owner-yes-ux.md`, Owner's answers
  A). A bill already copied and sent for one of those months will no longer match what Money says. Is a changed past
  month acceptable, and who tells a company that its sent bill has changed? Both are business calls.

**Q4. May a correction remove a fill or move it to another bus? And may the crew manager do these?**
- These reopen a decision in `saathi-next-gaps-ux.md` §4, which built the correction form with the bus fixed and no
  delete.
- Moving a fill to another day is not asked. It is settled in this doc, for all three roles, like any other field:
  every fill logged before 7 Dec, and every fill logged in the original app since, carries the day it was typed.
- **Remove: recommend yes, for all three.**
  - Copies are among the known errors: double taps before 9 Sep (`5e62874`), and the store being told to "add a
    correcting fill". There is no other way to take one out.
  - The server already allows these three to remove a fill (`sync_server.py:1561-1563`).
  - A removed fill stays on its day as removed, with who and when, and can be put back.
- **Another bus: recommend yes, for all three.**
  - The person at the pump knows which bus took the diesel. Without this, the fix is to remove the fill and retype it,
    which leaves two records instead of one.
  - The precedent to weigh: only the owner may move a verified job card to another bus, because that moves money
    after sign-off (`v2/caps.js:132-137`). A fill has no sign-off. But moving one moves its rupees between two buses
    and, when their companies differ, between two companies' bills.
  - If the answer is owner and supervisor only, this gets its own capability.

**Q5. AdBlue too, or diesel only?**
- **Recommendation: diesel only, for now.** The ask names diesel, and AdBlue fills keep today's correction path.
- If the staff say the AdBlue records are wrong too, a later round can add AdBlue to the same calendar.

**Q6. Who does the clean-up, and what do they check against?**
- **Which logins:** the crew manager, the supervisors, someone else? The office and the store cannot correct fills.
  Giving either of them `editFuelFill` just for the clean-up is the owner's call, not this doc's.
- **The true record:** the office sheet (paper or a spreadsheet?), the pumps' bills, or the drivers' slips? If it is
  the pumps' bills, the bill number is the thing to match on, and no fill records one today. That would be a separate
  small ask.
- **Recommendation:** answer both early. The calendar is built for a record kept by date, which is what the ask
  describes. If the true record is not kept by date, say so before stage 2 starts.

**Where this doc answers the six things it was asked to settle**
1. **What a correction may change, and what happens to later fills.** It may change the litres, the amount, the km
   reading, the two ticks, the pump and Where, as today. It may also change the date (settled here) and the bus (Q4). A
   corrected reading changes only the trips worked out from it, at most three, and never another fill. Fills that end
   up out of order are marked, never rewritten (§3 B, §5 items 5 and 6).
2. **Adding a missing fill and removing a copy:** §3 C to E. The date limit is Q3; removal is Q4.
3. **AdBlue:** Q5, which recommends diesel only.
4. **The audit trail:** the opening section and Q1, which recommends the change log first.
5. **Keep or switch off:** Q2, which recommends keeping the calendar.
6. **Office PCs and phones:** §3 "On the desk", and §6 "The slowest machine, the desk and the phone".
