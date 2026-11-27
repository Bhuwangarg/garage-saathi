# Round 6: closing a card asks for the labour hours (UX and UI, short)

The audit's round-6 order, item 3 (`evidence/round6-check/ORDER.md`). **The old app's behaviour is the requirement.**

## What the old app does (read, `app.js` at `e010c2f`)

- `sheetCloseJob` (`app.js:9191-9224`): Close on a card opens a sheet. Its last part is **"Labour hours worked"**, a
  stepper: a minus button, the figure, a plus button. It starts at the card's `labourHours`, or **2** when the card has
  none. Under it: "Confirm the hours you worked, then close." The sheet's button closes the card.
- `hrsStep` (`app.js:9225-9230`): each press moves the figure by **half an hour**; it never goes below **0.5**.
- `confirmCloseJob` (`app.js:9231-9256`): writes `labourHours` from the figure, then closes as before. (The same sheet
  also asks the date, the completion and out times, the odometer and a remark. Those are not this item: the new card
  already writes its own completion time and has its odometer sheet.)
- Hindi, the old app's own (`i18n-hi.js:157-158`): "Labour hours worked" = `काम के घंटे`, "Confirm the hours you
  worked, then close." = `काम के घंटे पक्के करें, फिर बंद करें।`

## What the new card does now

Close (`jobClose`, `v2/screens/jobcard.js` `closeCard` and `close()`) closes at once: nothing asks for the hours, so
`labourHours` is only ever on cards the old app closed, and a card closed in the new app adds no labour to any cost.

## The change

- **Close on a card done in the garage** (not one away at an outside garage, whose labour is in its bill) opens a
  sheet titled "Close this card" holding the stepper, as the old app: "Labour hours worked", minus, the figure, plus;
  the figure starts at the card's `labourHours` when it has one above 0, otherwise 2; each press half an hour; never
  below 0.5. Under it the old app's line. One button, "Close this card", closes the card with `labourHours` written in
  the same save as the close.
- Everything that stops a close today still stops it first (the photos, a card already closed, a refused role); the
  sheet does not open for a press that would not close.
- The stepper's buttons are real buttons (Tab reaches them, Enter presses them); the figure is read out with its unit.
- An outside card keeps its own way through (the bill, or "Close without the bill"); its hours are not asked.
- Nothing typed in the sheet: closing the sheet asks nothing (round 5's rule: the figure the app wrote is the sheet as
  opened). Changed with a press and then Esc: the question is asked, as for any sheet with something entered.

## Words

| id | English | Hindi |
|---|---|---|
| jcHoursTitle | Labour hours worked | काम के घंटे |
| jcHoursHint | Confirm the hours you worked, then close. | काम के घंटे पक्के करें, फिर बंद करें। |
| jcHoursLess | Half an hour less | आधा घंटा कम |
| jcHoursMore | Half an hour more | आधा घंटा ज़्यादा |
| jcHoursValue | {n} hours | {n} घंटे |

(The first two are the old app's, with its Hindi. The last three are new: from `hindi/HINDI-WORDS.md` where the
words are there, otherwise drafted for the owner to correct.)

## Checks

A real-browser check on the real-shaped records: a card with `labourHours: 3` closed through the sheet with one plus
press is closed on the server with `labourHours: 3.5`; a card with none opens on 2; the minus press stops at 0.5. Broken
once (the figure not written): the check goes red.
