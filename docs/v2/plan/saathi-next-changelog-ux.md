# Change log: who changed what (UX)

Asked by the owner, 16 Dec: "build his changing logs in system, in backends", after a crew manager (Vajid bhai)
could not reach "Edit this fill". The owner wants every change anyone makes to be kept on the server, so that
when a figure looks wrong, the question "who changed it, when, and what was it before?" has an answer.

## What exists today, and why it is not enough

- Every record carries `_by` (the last person who wrote it) and `_createdBy` (the first). Both are stamped by the
  server from the login, so they can be trusted, but they keep only two names and **no old values**. When a diesel
  fill's litres go from 375 to 357, nothing anywhere says it was ever 375.
- `stockmoves` is the one store that already keeps a trail: every change to a part's quantity, server-written.
  It is the model for this.
- "Who opened what" (`usage`) counts screens opened. It does not say what was changed.

## The job

1. **The owner looks at a record and asks what happened to it.** On a diesel fill: "Show changes" lists every
   save of that fill, newest first: who, when, and each field that changed from what to what.
2. **The owner asks what one person did.** From Me: "Change log" lists the latest changes across the app,
   newest first, with a filter by person and by kind of record (diesel, AdBlue, buses, crew, job cards, parts,
   everything else).
3. **Nobody can hide a change.** The log is written by the server at the moment a change is accepted. No phone can
   add to it, edit it or delete it, the owner's included (same rule as `stockmoves`).

## What counts as a change

- **Added**: a record the server had never seen.
- **Changed**: an existing record whose content differs. Only the fields that moved are kept, with old and new values.
- **Deleted** and **Restored**: `_deleted` turning on or off.
- Not counted: a phone re-sending what the server already has; a write the server refused; the server's own stamps
  (`updatedAt`, `_by`, `rev` and other `_` fields); writes made by the server itself (GPS, redBus, AI readings).
- Not logged at all: `usage` (screen-open counts: thousands a day, and not a change to the business), and the stores
  the server alone writes.
- **A new check-in, a new move on the duty board and a new bus on tonight's list are not logged** (22 Dec). Those records
  are a log already: each says who wrote it and when, and nothing stood there before. A hundred people checking in every
  day would bury the changes the owner is looking for. Changing or removing one of them is logged like anything else.
- A photo or a long text is not copied into the log: a photo is shown as "photo changed", text is cut at 200 letters.

## Who sees it

- **Owner only**, by default. This is the owner's call (CLAUDE.md: permission policy). The supervisor could be given
  it later with one line in `v2_perms.py`.
- The crew manager, store and others never receive it.

## How long it is kept

- **Diesel and AdBlue: for ever. Everything else: 365 days** (an env var changes the number). The fills themselves are
  kept for ever, and a corrected figure can be questioned long after it was put right: a dispute with a pump, a driver's
  mileage, a company's bill (diesel calendar, Q1). The owner's call. Phones never download the log: the page asks the
  server when it opens, so it needs a signal.

## What is dropped from the ask

- Undo from the log ("put the old value back"): not now. The owner edits the record as today.
- A log of sign-ins and failed PINs: not this; the server already keeps failed logins separately.

## Brought up to the version of 22 December

The log was built on 16 December, before Saathi Next had stock arrivals, trip cash, breakdowns and suppliers. Since then:

1. **Every kind of record has a name in the log**: a breakdown, a supplier, a supplier's bill, a trip's cash, a gate
   check, a driver's report, a gate pass, a note about a person. Nothing reads as the program's own word for it.
2. **Every field reads as words.** The usual ones have a word of their own in both languages. Any other is its own name in
   plain letters ("Parts used"). A list reads as how many it holds, never as program text.
3. **Older changes can be reached**: "Show older changes" under the list brings the next 200. A day of another year says
   its year.
4. **When the log starts is told by the server**, not written into the page.
5. **What the server keeps for itself is not a change** (who used to be on a job card, when a part was last counted).

## Questions for the owner (built with the defaults meanwhile)

1. Owner only, or the supervisor too?
2. Diesel and AdBlue for ever, everything else 365 days?
