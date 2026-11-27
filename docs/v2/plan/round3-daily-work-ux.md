# Round 3: the day's work in the new app — UX (stage 1)

**Scope.** Written 27 Nov 2026 for round 3 of the audit's fix plan
(`~/Downloads/garage-saathi-audit-2026-11-22/evidence/round3-check/ORDER.md`). Items 1, 3, 6 and 7 of that
order are fixes to screens whose purpose does not change and need no pipeline. Items **2, 4 and 5 change what
a screen is for**, and the one shared **picker** is a new primitive that item 3 and later rounds use; this
document is their stage 1. Stage 2 is `round3-daily-work-ui.md`.

**Where the requirement comes from.** The owner's word on 26 Nov: "complete the whole work". Where the old
app (`app.js`, which the garage has run on for three months) did a thing, its behaviour is the requirement,
and three months of real records are in the shape it writes, so the new app writes the same shape. Where there
was a choice, the choice is written here and in the owner's note `ROUND-3-FIXES.md`.

---

## A. More than one mechanic on a job card (order item 2; audit group G row 1)

### A1. The job

The supervisor, at the office PC or on his phone in the yard, has a bus with two faults on one card — the
wiring and the brakes — and two mechanics on it: one electrical, one mechanical. He wants both named on the
card, each with what he is doing, so each mechanic finds the card in his own list and the card says who did
what. The owner asked for this on 15 Sep. 64 of the 71 real cards carry the old app's crew list (`assignees`).

### A2. What they do today

- **Old app:** job card → Edit / Reassign (one sheet) → a row per mechanic: who (a drop-down of mechanics) and
  doing what (free text with ten trade suggestions); "+ Add mechanic" adds a row with somebody not already on
  it; ✕ removes a row; Save. 3 taps to add a second mechanic and save. Writes `assignees: [{userId, task}]` and
  `assignedTo` = the first one (`app.js:4193-4260`, `5862-5960`).
- **New app today:** a card is made with one mechanic. The card lists its crew, read-only. The only crew
  control is the next step "Put somebody on this job", drawn only when nobody is on the card; its sheet has one
  drop-down and **replaces** the list with one person (`v2/screens/jobcard.js:1739`). There is no way to add a
  second mechanic or to change the first.

### A3. The flow

1. On the card, the "Who is on it" block shows each mechanic and his task, and, for a person who may set the
   crew (the owner and the supervisor, who are also the ones who make cards), a **Change** control. With nobody
   on the card the next step "Put somebody on this job" opens the same sheet.
2. The sheet lists the crew as it stands, one row per mechanic: who, and what he is doing. Each row has
   **Remove**. **Add mechanic** adds a row with the first mechanic who is not on the card yet; when every
   mechanic is on it, it says so instead.
3. Save writes the list and the first person, and nothing else on the card. The block shows the new crew at
   once and says "Saved" once.
4. Each mechanic's Jobs list and Today now hold the card (the rule that narrows a mechanic's list already reads
   the whole crew, as the server does).

**Refusals, in the old app's own words:** the same mechanic twice ("The same mechanic is on the job twice");
nobody at all on a card that is not away ("Pick who to assign this to") — a bus away at another town's
workshop may have nobody of ours on it, as in the old app.

**Who appears in "who":** every account with the mechanic role, and anybody already on the card even if he is
no longer a mechanic (the old app keeps them pickable so that opening the sheet does not silently drop them).

### A4. Screens

| Screen | Job | Role | Must be on it | Must NOT be on it |
|---|---|---|---|---|
| Job card, crew sheet | Put one or more mechanics on a job, with their tasks | owner, supervisor (`addJob`) | the crew as it stands; who + task per row; Remove; Add mechanic; Save | a mechanic's own control to add or remove himself (the server carries the crew over a mechanic's write); any other field of the card |

### A5. Dropped

- The old app put the crew inside one big "Edit / Reassign" sheet with the bus, problem, priority, vendor,
  costs and notes. The new card has one sheet per thing (no whole-card form, `screens-work.md §3.1`), so the
  crew gets its own sheet and nothing else rides on its Save.
- Changing the bus of a card before sign-off (group G row 2) is not this round.

### A6. Edge cases

- **A mechanic taken off a card he has started:** his `startAt` stays on the card; he no longer sees it, and the
  server refuses his writes to it ("you are not on this job"). That is the old app's behaviour too.
- **Two supervisors changing the crew at once:** the sheet says "This card changed" only if the crew itself
  changed under it, not because the server re-stamped the card (order item 7).
- **Offline:** a local write like every other; it sends when there is signal.

### A7. How we will know

The share of cards written by the new app that carry more than one mechanic, against the old app's share.

---

## B. One shared type-to-search picker (order item 3; audit D3, D4)

### B1. The job

A mechanic in a pit asks the store for a part from his card; a storekeeper with a mechanic waiting issues a
part. Both have to find one part in 2,401. The old app's request sheet was a drop-down of every part; the new
app's is the same, unsorted, with the first part already chosen (D3), and Store → Issue's search box keeps one
letter per tap (D4). The owner asked for search in the parts list on 10, 11 and 12 Sep.

### B2. The flow

1. The picker opens with **nothing chosen** and the cursor in its box.
2. Each letter narrows the list under the box: name or part number, anywhere in it, case ignored — the
   catalogue's own rule, no guessing. At most 20 rows are drawn, with "20 of 143 shown. Type more to narrow".
   Nothing matches: "Nothing matched {q}". The box is never redrawn while the person types in it.
3. A press on a row chooses it: the picker shows the chosen part and a **Change** control, and the screen
   that holds the picker hears which one.
4. The same picker is built so that a bus, a job card and a person can use it later (round 5). This round uses
   it for the part in "I need a part" and in Store → Issue, and for the part on each line of a received bill.

### B3. Must not

- Pre-choose anything. A pre-chosen part is how a part was charged to the wrong bus (d738a6e).
- Rebuild the box that has the cursor, or the quantity box next to it.

---

## C. Receive stock and record the bill (order item 4; audit D2)

### C1. The job

The storekeeper at the counter, a supplier's delivery on the floor and the paper bill in his hand. He wants the
stock up by what arrived, the bill recorded with its number and amount, and whether it is paid. Sometimes the
bill is clear enough for Claude to read; often it is handwritten or he just wants to type it. Sometimes a part on
the bill is not in the catalogue yet, or the supplier is new. On the real system exactly one purchase bill has
ever been recorded (audit §8); nothing new can enter the store or the yard in the new app (D2).

### C2. What they do today

- **Old app:** Store → Purchases → one sheet: Scan bill (Claude reads it, else an on-phone reader), Supplier
  (typed, suggestions from the vendor list), Amount, lines of part (a part search) + quantity + ₹ per unit, notes,
  paid or pending, Add bill photo, Save. Each line raises stock and writes a ledger row "Purchase from
  {supplier}" (`app.js:6568-6636`). A new part type: a separate "Add stock" sheet with "New part type — not in
  the list yet" (name, category, unit, reorder level) (`app.js:6488-6530`).
- **New app today:** "Receive stock" opens a sheet with one photo tile and a grey Save. Nothing adds the
  chosen photo to the sheet, so "Read the bill" and "Enter the bill by hand" are never drawn; the reading calls
  `Sync.bill`, which does not exist. Nothing can be saved.

### C3. The flow

1. **Receive stock** opens one sheet. At the top, the photo of the bill (optional). Under it, **Enter by hand**
   is always there: a bill does not need a photo to be recorded.
2. **With a photo:** the photo appears on the sheet as soon as it is chosen. **Read the bill** sends it to the
   reader (`Sync.aiBill`). What comes back fills the same fields as hand entry, every one of them editable, and
   says it was read by Claude and must be checked. Offline, the sheet says before anything is typed that the
   photo is kept and the reading needs signal; a reading that fails says "Enter it by hand" and keeps the photo.
3. **The bill:** supplier (typed; the vendor list is offered; a name that is not on it is said to be new and
   is added to the list on Save), bill number, amount, and **paid or unpaid**.
4. **The lines:** one row per part received: the part (the picker), quantity, ₹ each, Remove. **Add a line.**
   A line read from the bill whose part could not be matched stays on the sheet under "Not matched to a part —
   these do not change stock" with its own picker, never dropped.
5. **A part not in the catalogue:** under the picker's results, **Add "{typed}" as a new part**, with its unit.
   It is created with the line and enters stock with it.
6. Before Save the sheet says what Save will do: "Saving adds 5 items to stock." Save writes, in this order:
   the new supplier (if any), each new part (if any), the bill, then per line the part's stock up (₹ each
   averaged into its price) and a ledger row "Purchase from {supplier}". The catalogue, the part's own sheet and
   the Bills tab show it at once; the sheet says "Saved" once.

### C4. Screens

| Screen | Job | Role | Must be on it | Must NOT be on it |
|---|---|---|---|---|
| Store, Receive stock sheet | Raise stock from a delivery and record its bill | owner, supervisor, store (`receiveStock`) | photo (optional), Read the bill, Enter by hand, supplier, bill number, amount, paid/unpaid, lines (part, qty, ₹ each), add a line, add a new part, the stock consequence in words | a period spend total, fleet stock value (Money's, `screens-assets.md §2.1`); a pre-chosen part |

### C5. Dropped

- The old app's on-phone reader (Tesseract) when Claude cannot be reached: the new app has no on-device OCR;
  the fallback is hand entry, which always works.
- The old app's blocking `confirm()` when the lines do not add up to the amount: the sheet says it in words
  ("The lines add up to ₹X. The bill says ₹Y.") and Save still works, because the bill is often pre-tax.
- Category and reorder level for a new part: the line asks the name and the unit only; the part's own sheet and
  the catalogue's "Set a level" are where the rest is set. Fewer fields at a counter with a delivery waiting.
- The separate "Add stock" sheet for stock with no bill: receiving is the one way stock enters.

### C6. Edge cases

- **Offline:** hand entry saves on this phone and sends when there is signal, like every other write; only the
  reading needs signal, and the sheet says so first.
- **A duplicate bill:** the same bill number from the same supplier already recorded — said on the sheet
  ("This bill number from this supplier was already entered on 24 Nov."), not refused.
- **Two storekeepers receiving at once:** `parts.qty` is a scalar the later write replaces (`03 §5.5`); the
  ledger keeps both rows, which is what the count is checked against. Not fixed here; said so.
- **A part that exists under another spelling:** the new-part control is under the search results, so the
  catalogue has been searched first.

### C7. How we will know

Purchase bills recorded per week (one ever, today), and the share with lines that moved stock.

---

## D. Fitting a tyre or a battery that is not on the register yet (order item 5; audit D2 second half)

### D1. The job

The crew manager or the supervisor at the tyre shop or in the yard, a new tyre going on a bus. The tyre has
never been in the app — it was just bought. He wants it on the bus in the app, with its number, so its life is
counted from today. The old app created the piece on fitting (`app.js:5403-5456`); in the new app "Fit tyre"
and "Fit battery" only offer pieces already on the list that were taken off another bus, so a new tyre can
never be entered and the register can only shrink.

### D2. The flow

1. **Fit tyre** (or **Fit battery**) opens its sheet. The piece drop-down offers, first, **"A new tyre, not on
   the list"** (battery: "A new battery, not on the list"), then the pieces waiting to be fitted, as before.
   With nothing waiting, the new piece is chosen already, because it is the only thing to fit.
2. For a new piece: the number on it (the serial), what it cost (₹, optional), and for a battery its warranty in
   months (optional), then the bus, the position and the odometer, as for any fit.
3. Save creates the piece in the old app's shape, on the bus, in service, with one "Fitted" history entry, and
   the Pieces list and the bus show it at once.

### D3. Screens

| Screen | Job | Role | Must be on it | Must NOT be on it |
|---|---|---|---|---|
| Fuel & tyres, Fit tyre / Fit battery sheet | Put a tyre or battery on a bus | owner, supervisor, crew manager, store (`manageComponents`) | new piece or a waiting one; serial; cost; warranty (battery); bus; position; odometer | several tyres at once, and the old tyre that came off (round 8, the fuller tyre flow) |

### D4. Dropped (to round 8, by the order)

The old app's sheet took several rows at once and, per row, which old tyre came off (marking it removed and
linking the two). One piece per save here.

### D5. Edge cases

- **The same serial typed twice:** said ("A tyre with this number is already on the register"), not refused —
  two makers can print the same number. **UNKNOWN for the owner:** whether a serial must be unique.
- **Offline:** a local write; sends when there is signal.

---

## Owner must decide (written into `ROUND-3-FIXES.md` as his to change)

1. **Photos to close a card: two before and two after**, which is the new app's written design
   (`screens-work.md §3.7`). The old app asked for one of each. One line changes it.
2. **A serial typed twice** on a new tyre or battery is said, not refused.
3. **A duplicate bill number** from the same supplier is said, not refused.

## The three things in this document most likely to be wrong

1. That "Change" on the crew block belongs to the owner and the supervisor only (the roles that make cards).
   The old app let anyone who could edit a card change its crew; the server lets the store role write job cards
   too, but the new app's store role never sets a crew.
2. That a new part needs only a name and a unit at the counter.
3. That paid/unpaid belongs on the receive sheet rather than only on the bill afterwards (the old app had it on
   the sheet; kept).
