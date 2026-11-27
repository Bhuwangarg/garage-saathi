# Round 5 — Back, reload, scroll, and a sheet that holds typing (UX, stage 1)

Order: `~/Downloads/garage-saathi-audit-2026-11-22/evidence/round5-check/ORDER.md`, items 4 and 5 (audit D6, D7).
Items 1, 2, 3 and 6 of that order are fixes to screens whose purpose does not change and need no pipeline. Items 4
and 5 change how every screen behaves, so this note and its UI spec (`round5-back-and-sheets-ui.md`) come first.

## The job

The owner's sentence: **"I press Back and it goes back."** He raised the Back button on 2 Nov. Today, in the new app,
Back does nothing inside the app: on a phone it leaves it, from any screen, with a sheet open or not (audit D7, 8
places). A reload always lands on Today. A newly opened screen keeps the scroll of the one before, so a job card and
the sign-in screen open with their tops cut off. The job card's own back arrow always goes to Jobs, wherever the person
came from.

And the tester's twice-found loss: **one click outside a sheet, or Esc, throws away everything typed** (audit D6, the
owner's "job card data loss" of 11 Sep in a new form). No question asked; reopening shows empty boxes.

Who this is for: everybody, but most of all the supervisor on a phone in the yard (Back is the phone's main key), the
store at the counter (a sheet half-filled while a mechanic waits), and the office at a PC (a stray click beside a sheet).

## A. Back

What a person can expect, everywhere in the app:

1. **Back closes an open sheet first.** The screen under it stays as it was.
2. **Then it goes back to where the person was before**: a job card to the list or the bus or Today it was opened
   from; a screen chosen in the nav to the screen before it.
3. **From the first screen after signing in, Back leaves the app**, as the order says. (The old app instead kept the
   person in at its first screen: its `popstate` handler pushed the entry back, `app.js:12940-12945`. The order's own
   proof is "then the app is left", so that is what is built; the difference is in the owner's note.)
4. **The phone's Back, the browser's Back and the job card's own back arrow are the same thing.** The arrow goes where
   the person came from, not always to Jobs. Only when there is nothing to go back to in this sign-in (the card is the
   first screen, after a reload into it) does the arrow go to Jobs, the card's own parent; it never leaves the app.
5. **What counts as a step back** is a place the person went to: a screen chosen in the nav, a row that opened a
   detail, a sheet. Pressing the nav entry already on screen is not a step. A tab or a filter inside one screen (Jobs
   Open / Completed, the gate list and a bus's check) is not a step either: Back leaves the screen, as the Jobs code
   already says of its tabs ("a back press must leave the screen").
6. **A sign-in starts a fresh trail.** Nothing left in the tab from an earlier sign-in, of another person or of the
   same person before they signed out, can be reached with Back: Back walks past it and leaves the app. A tab that
   follows the PC's sign-in (round 2b) leaves its trail behind the same way.
7. **Duty board ticks and Back.** Back is a move to another screen like a press on the nav, through the same door, so
   unsaved ticks are treated exactly as they are when the person presses another nav entry (whatever that is today;
   the UI spec says what it is, read from the code).

## B. Reload

8. **A reload comes back to the same screen with the same record open**, still signed in. This is the same thing that
   brings a person back after an update moves the page (round 2b): one record of where the person is, kept with the
   tab, used by both.
9. A sign-out is a choice: the next sign-in starts at the front door, not where the last person was.

## C. Scroll

10. **A screen opened by going forward opens at its top.**
11. **A screen gone back to opens where it was left**, as near as it can (if the list is shorter now, as far down as
    it goes). That is what a browser does on its own Back, and what a person expects of a long list they drilled into.

## D. A sheet with something typed in it

One rule for the whole app, chosen: **the app asks before closing.**

12. A sheet that holds something the person entered and has not saved — text typed, a number, a choice in a list or
    a picker, a box ticked, a photo added — is not closed by Esc, a press outside it, Back, or its own Close without a
    question: **"Close without saving? What you entered here will be lost."** with **Keep entering** (the safe answer,
    and where the cursor starts) and **Close it**. Esc or a press outside the question is Keep entering (a dismissed
    question is "no", as every question in this app already is).
13. A sheet with nothing entered closes as it does today, with no question.
14. Typing in a search box alone is not something entered (round 2b's rule): it does not make a sheet ask.
15. A save that closes the sheet never asks. Nor does the app closing it after its own action.

Why ask rather than keep a draft for reopening:
- One rule that holds for every sheet. A kept draft would have to be rebuilt by each sheet from a saved copy — the crew
  rows, a bill's lines, the photos — and the 45 sheets were not written for that; a draft that half comes back is the
  same loss in a quieter form.
- On a shared PC a kept draft is the next person's surprise: a half-typed bill reappearing under somebody else's name.
  Round 2b already rules that a sign-out takes a half-typed sheet with it.
- The question costs one press, only when there is something to lose, and nothing when there is not.

## What could go wrong, and the answer

- **A question that comes up for nothing** trains people to press Close it without reading. So: only when something was
  entered since the sheet opened, measured against what the sheet showed when it opened — a sheet the app filled in
  (an odometer reading carried over) asks nothing until the person changes it.
- **Back on a phone is pressed twice quickly.** The first press closes the sheet (or asks); the second goes back a
  screen. Nothing is lost that was not asked about.
- **Back after a save.** The save already closed the sheet, so Back goes back a screen, as expected.
- **The browser's Forward.** Rarely pressed; it goes forward to the place it came back from, within this sign-in only.

## Owner must decide

Nothing new. Two things the owner may want to change later, written in his note: Back from the first screen leaves the
app (the order's choice; the old app stayed in), and asking before closing rather than keeping drafts.
