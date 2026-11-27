# Round 6: deleting a job card puts its parts back (UX and UI, short)

The audit's round-6 order, item 10 (`evidence/round6-check/ORDER.md`; REPORT.md E13). **The old app's behaviour is
the requirement.** Deleting stays the owner's alone.

## What the old app does (read, `app.js` at `e010c2f`)

- The sheet (`app.js:4125-4152`), titled "Delete this job card": the card's bus, fault, date and stage; "The card
  disappears from every phone. This cannot be undone."; when parts were issued to it, "{n} parts go back into the
  store" with their value; when a driver's report was answered by it, "{n} driver report(s) go back to waiting"; "If
  the work really happened, do not delete it -- the parts are gone and this card is the only record of where they
  went."; a box "Why (optional)", placeholder "e.g. made while testing"; the button "Yes, delete it".
- `doDeleteJob` (`app.js:4154-4183`), in this order, so an interruption never leaves the store short with nothing to
  say why:
  1. every part issued to the card goes back on the shelf: a ledger row `type: 'in'`, its quantity, cost 0, reason
     "Back from a deleted job card · {bus}" (`receiveStock`, `app.js:1599-1611`), and the part's stock up by as much;
  2. each driver's report and breakdown that the card was opened for gets `jobId: null`: waiting again;
  3. the card gets `deletedBy`, `deletedAt` and `deleteReason`, then is deleted.
- Only the owner (`canDeleteJob`); the server refuses anyone else.
- Its words have Hindi in `i18n-hi.js:186-194`.

## What the new card does now

`askDelete` (`v2/screens/jobcard.js`) asks "Delete this job card? The parts already issued stay on the ledger.", and
on yes marks the card deleted. The parts stay counted as used; the store is short by what was issued; a driver's
report stays "answered" by a card that no longer exists.

## The change

- **The question becomes the old app's sheet**: the same lines, in the same order, with the parts' count and value and
  the reports' count when there are any, the optional reason, and "Yes, delete it" (danger style). "Keep it" is the
  sheet's own Close. Owner only, as now.
- **Yes does what the old app does, in its order**: the parts back (ledger row, stock up), the reports and breakdowns
  waiting again, then the card marked deleted with who, when and why. Then the note "Job card deleted. Parts back in
  the store." once, and the trail goes back as now (round 5).
- Reused parts issued to the card go back the same way (a reused part was still taken off a shelf).
- A delete that fails part way says so ("Not deleted: try again"), and what was already put back stays put back, as in
  the old app: the card still stands to account for it.

## Words

The old app's, with its Hindi (`app.js:196-202`, `i18n-hi.js:187-194`): djTitle, djWarn, djParts, djReports, djKeep,
djReason, djReasonPh, djGo, djDone, djLedger, under the new app's own ids (`jcDj*`), the text unchanged.

## Checks

On the real-shaped records, as the owner: issue 2 of a part to a card and delete the card: the part's stock is back up
by 2, with a ledger row saying "Back from a deleted job card"; the driver's report it was opened for is waiting again;
the server holds the card deleted with its reason. Broken once each (no ledger row; the report left answered): red.
