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
   newest first, with a filter by person and by kind of record (diesel, AdBlue, buses, crew, job cards, parts, money,
   logins, everything else).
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
- **A new check-in, a new move on the duty board, a new bus on tonight's list, a stock entry and a stop's time are not
  logged** (22 Dec). Those records are a log already: each says who wrote it and when, and nothing stood there before. A
  hundred people checking in every day would bury the changes the owner is looking for. Changing or removing one of them
  is logged like anything else.
- **A gate check is logged from the moment it has been sent.** While its driver fills it in, every item is a save of its
  own (a dozen or more for one check), and none of them replaces anything. What the office decides, and anything
  changed after the sending, is logged.
- **Logins are logged too** (22 Dec): made, renamed, deleted, given a new PIN, and by whom. The log says that a PIN is
  new. It never holds the PIN, nor anything a PIN could be worked out from.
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

1. **Every line says what it is about, and who did it, in names.** The bus and the day of a diesel fill, the fault on a
   job card, the part, the person. The server writes these beside the change when it happens, so a line still reads
   right after the record is deleted or the login is gone. No line ever shows a record's number.
2. **Every kind of record has a name in the log**: a breakdown, a supplier, a supplier's bill, a trip's cash, a gate
   check, a driver's report, a gate pass, a note about a person, a login. Nothing reads as the program's own word for it.
3. **Every field reads as words.** The usual ones have a word of their own in both languages. Any other is its own name in
   plain letters ("Parts used"). Nothing reads as program text.
4. **Of a list, only what came and what went.** "Parts used: added Brake pads × 2", not the whole list twice.
5. **The one paper, item or bus that moved is named.** "Licence, valid until: 3 Jan 2027 → 3 Jan 2032", not "Papers:
   changed".
6. **A deleted record's line keeps what it held**, so that "deleted a diesel fill" also says how many litres.
7. **Older changes can be reached**: "Show older changes" under the list brings the next 200. A day of another year says
   its year.
8. **When the log starts is told by the server**, not written into the page.
9. **What the server keeps for itself is not a change** (who used to be on a job card, when a part was last counted).
10. **The log never costs anybody their work.** It is written in the same moment as the change it is about. If it cannot
   be written, the change is saved all the same and the server's own messages say what is missing.

## Answered by the owner, 22 December

1. **Only the owner reads it.** Not the supervisor.
2. **Diesel and AdBlue changes are kept for ever, all others one year.**
