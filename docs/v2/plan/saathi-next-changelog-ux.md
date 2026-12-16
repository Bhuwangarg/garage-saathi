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
- A photo or a long text is not copied into the log: a photo is shown as "photo changed", text is cut at 200 letters.

## Who sees it

- **Owner only**, by default. This is the owner's call (CLAUDE.md: permission policy). The supervisor could be given
  it later with one line in `v2_perms.py`.
- The crew manager, store and others never receive it.

## How long it is kept

- **365 days** on the server, by default (an env var changes it). The owner's call. Phones never download the log:
  the page asks the server when it opens, so it needs a signal.

## What is dropped from the ask

- Undo from the log ("put the old value back"): not now. The owner edits the record as today.
- A log of sign-ins and failed PINs: not this; the server already keeps failed logins separately.

## Questions for the owner (built with the defaults meanwhile)

1. Owner only, or the supervisor too?
2. Keep 365 days?
