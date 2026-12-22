# Saathi Next small rules: eleven points (UX)

Slug: `saathi-next-small-rules`. Stage 1 of the pipeline (`docs/v2/PIPELINE.md`). Eleven small points, each decided
before this was written: two rules about who may do what (R1, R4), two things people could not do for themselves (R2,
R3), one word (R5) and six small faults (R6a to R6f). No tab is added. Code read at `76fe105`; how each is built is in
`saathi-next-small-rules-ui.md`. What was still open is answered under "Chosen", C1 to C19, at the end.

## R1. A supplier's bill is marked paid by the owner and the supervisors

**Who.** The owner, the two supervisors and the storekeeper.
**Today.** All of them find "Mark paid" on an unpaid bill, and the server takes it from all of them.
**What changes.** The owner or a supervisor marks a bill paid: from the bill in Bills, from the bill inside its
supplier's sheet, and from Money's list of unpaid bills, whose rows open the bill from now on. The storekeeper sees the
same bills, what is owed and which are paid, and no button; a bill they enter always starts as not paid. If their phone
is on an older version and still marks one, the server refuses it and says that only the owner or a supervisor does that.
**Not done.** No way to take a payment back, no part payments, and nobody loses sight of a bill they see today.

## R2. Everyone changes their own PIN

**Who.** Everyone who signs in, all eight roles, from their own page.
**Today.** Saathi Next has no way to do it: a manager makes them a new one, and so knows it. The server would take a
new PIN from whoever holds the unlocked phone, because it does not ask for the present one.
**What changes.** A row "Change your PIN" asks for the PIN they use now, the new one, and the new one again. A wrong
present PIN counts like a wrong sign-in: after five in five minutes they wait. They stay signed in on this phone; their
other phones ask for the new PIN. Two kinds of PIN are refused: four zeros for a driver or a conductor, the PIN all
crew once shared; and, for the few sample logins, the PIN printed for them in the app's public source.
**Not done.** No rule about easy PINs, no longer PINs, nothing new for a forgotten PIN (a manager still makes a new
one), and no change to the sheets where one person makes a PIN for another.

## R3. A driver or a conductor takes back a report

**Who.** The driver or conductor who reported the problem, on their own page under "My reports", the only place where
people see their own reports.
**Today.** The rows cannot be pressed. A report made by mistake stays in the supervisor's Inbox until somebody deals
with it, though the server already lets the reporter take it back.
**What changes.** A report that is open and has no job card says "Take back". One press, one question, and it reads
Cancelled and leaves the Inbox. It works without a signal, and for a report that has not gone out yet. Once a job card
is made the row is as it is today. If the card was made first and the phone had not heard, the person is told.
**Not done.** A report is not edited and not deleted, and a cancelled one is not opened again: it is reported anew.

## R4. The owner corrects an odometer that was typed too high

**Who.** The owner alone.
**Today.** The highest reading wins everywhere, so one digit too many stays for good. The server would take a lower
one from the owner or a supervisor, but no screen offers it.
**What changes.** The last row of the bus's sheet is "Correct the odometer". It shows the reading that stands, takes a
lower one, asks once and saves. If the last service was written at a higher reading too, it asks for that one as well,
because the next service is counted from it. A supervisor can no longer put a bus's reading down; job cards are as today.
**What it leaves.** Fills and job cards that hold the wrong number are listed, not changed: each is corrected on its
own page, and until then the pump's form still measures from the wrong fill. Gate checks hold no reading.
**Not done.** No page of past corrections, and no correction upwards: a higher reading is written as it is today.

## R5. "Check out" in Hindi is ड्यूटी खत्म

**Who.** Everyone who checks out in Hindi: on the driver's page, in Profile, and in the two older apps.
**Today.** The button says छुट्टी लगाएं, and छुट्टी is also the word for a day off.
**What changes.** The button says ड्यूटी खत्म, and the lines around it follow: when the duty ended, and that it is being
saved. The training manual quotes the new word.
**Not done.** The English stays, and nothing about attendance itself changes.

## R6a. Two people hand over the same part at the same moment

**Who.** The storekeeper, and an owner or supervisor who helps at the counter.
**Today.** Each phone sends the number it has left. Two people without a signal each take 2 of 10, both send 8, and the
book says 8 where the shelf holds 6.
**What changes.** The stock line, "2 out, to this job", decides, and each line moves the count once, whenever it
arrives: the book says 6. A shelf count still sets the number itself. What was taken after the count is taken off it;
what was taken before it and arrives late is not. No screen looks different.
**Not done.** Counts that went wrong before this are not worked out again: the next shelf count puts them right. A
phone on an older version is treated as today until it has updated.

## R6b. One new supplier typed on two phones

**Who.** Whoever enters a delivery, and whoever later looks up what a supplier is owed.
**Today.** Two phones without a signal each make the supplier. The list shows it twice and what is owed is split.
**What changes.** The server keeps the first and folds the second into it when it arrives. The bills stay as they were
entered and all stand under the one supplier. A phone number, GSTIN, town or note that only the second had is kept.
**Not done.** Suppliers that are double today stay so. Only the same name counts, capitals and spaces aside. Suppliers
that carry a number of the billing system are never folded.

## R6c. A list that moves as somebody is about to press

**Who.** Everyone who works down a list: Inbox, Counter, Yard.
**Today.** A press that has begun is safe. Between two presses, while a person scrolls or brings the finger down, a
record that arrives can still move the rows.
**What changes.** One thing: what arrives is drawn once the hand has been still for a little over half a second, and
after three seconds at the latest. What the person does themselves shows at once, as today.
**Why no more.** On these lists a press only opens a page that says which bus, part or job it is about. Nothing is saved
by it, so the wrong row costs one Back.
**Not done.** No "new items" bar, no row held in its place, no press thrown away. A finger that waits in the air without
moving cannot be seen by the app.

## R6d. "Someone else changed this first", for an issue that went through

**Who.** The storekeeper on a weak line.
**Today.** The issue is taken, the answer is lost, a colleague moves the same part, and the phone sends the issue again.
Its count is now the older one, so the person is told to look and save again, which would take the stock twice.
**What changes.** R6a ends it: a line that was counted is not counted again, and a part that comes with its lines is
never refused for being the older one. The message stays for what it is true of, two people changing a part's name or price.
**Not done.** No new message and no screen of its own.

## R6e. "Fix" on a change the server refused

**Who.** Whoever saved it, in Profile under "Not sent".
**Today.** The row names the record and gives the reason, mostly in English. "Fix" only sends the same record again, and
it is refused again. "Discard" drops the change.
**What changes.** Pressing the row opens one page: which record, why, in the person's language, and since when. It has
three buttons: open the record with the person's own change still in it, to put right and save; send it again; drop my
change, which asks first and brings back what the server has.
**Not done.** The changed fields are not listed. A record without a page of its own, a shelf count for one, has no
"Open it".

## R6f. A picture that cannot be opened

**Who.** Whoever photographs a bill in "Stock arrived", their face at check in, or a fault in "Report a problem".
**Today.** The picture is chosen and nothing happens: no picture and no word.
**What changes.** A line under the photo says that it could not be opened and to take it again. An earlier picture and
everything typed stay.
**Not done.** No other kind of picture is converted.

## Chosen

- C1. R1: a capability of its own, `markPaid`; nothing stands in the button's place for the storekeeper.
- C2. R1: the rows of Money's list of unpaid bills open the same bill sheet, because the two roles who pay look there.
- C3. R1: a storekeeper's new bill always starts as not paid; one that an older phone sends as paid is stored as not paid.
- C4. R2: the row is in Profile for every role; it needs a connection and is never kept to be sent later.
- C5. R2: after a lost answer the phone finds out by signing in once with the new PIN.
- C6. R2: the refused PINs stay the two kinds the server knows; no rule about easy PINs is added.
- C7. R2: the app at `/v2/` gets the same third field; the oldest app's form is refused, and the old PIN stays.
- C8. R3: the whole row is pressed and one question follows; no new sheet.
- C9. R4: a capability of its own, `correctOdometer`, as supervisors hold `writeBusOdometer`; one last row in the bus sheet.
- C10. R4: the correction names the reading it replaces, so the server refuses it when that has moved, and an older copy
  cannot bring the wrong number back.
- C11. R4: fills and job cards with a higher reading are listed, not changed.
- C12. R5: the other forms of the word change with it, in the two older apps and the training manual too.
- C13. R6a: a stock line moves the count once, when it lands. A phone says with one small mark that it works so; a phone
  without the mark is treated as today.
- C14. R6a: a shelf count stands for its moment: later movements are added to it, earlier ones that arrive late are not.
- C15. R6b: the server folds, not the phone, so older phones are covered too.
- C16. R6c: one thing only: what arrives waits for a still hand, 0.6 seconds, at most 3.
- C17. R6d: no change of its own; R6a ends it.
- C18. R6e: the changed fields are not listed; the record opens with the person's change in it.
- C19. R6f: the same sentence in the selfie sheet and in Report a problem.
