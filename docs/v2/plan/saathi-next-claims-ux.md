# Saathi Next: insurance claims, brought over from the old app

**Stage 1 (UX) of `docs/v2/PIPELINE.md`. Slug: `saathi-next-claims`.** Written 12 Dec 2026.
Input: the owner's choice on 12 Dec, "Bring claims into the new app", after the CI suites `test_next_caps.js`
(`sendClaim` held by owner and supervisor with no control in Saathi Next) and `test_next_owner.js` (the Inbox has
no `claim` kind, which v2 Attention has) went red with PR 5.

The feature itself is not new. It was designed and built for v2 (`insurance-claim-mail-{ux,ui,contract}.md`,
`v2/ui/claims.js`, `claim_mail.py`, `/claim/preview`, `/claim/send`) and reviewed
(`docs/v2/reviews/insurance-claim-mail.md`). This note decides only **where it lives in Saathi Next and what
changes on the way**. Everything not named here is as the v2 UX says, and it is not re-argued.

---

## 0. Why this matters now

Since 7 Dec, `/` is Saathi Next. The claim lives only at `/v2/`, behind People > a person > an Accident row,
which nobody in the office opens any more. So today:

- an accident logged in Saathi Next (Crew > a person > Log an incident) raises nothing anywhere a person looks;
- the insurer's intimation window (commonly 24 to 48 hours, set per insurer) passes unseen;
- the only way to send is to know that `/v2/` exists and where the claim is in it.

That is the job the v2 feature was built to stop ("no accident goes uninsured because nobody wrote to the insurer in
time"), undone by the move to the new app.

## 1. The job (unchanged)

The morning after a bus hits something, the owner or a supervisor has the driver's account and photos on
WhatsApp. They must tell the insurer, with the registration, policy number, when and where, the driver and licence,
what happened, and photos, before the window closes. They want to do it in a few minutes and be sure it went.

## 2. The flow in Saathi Next

**A. The accident is logged** (Crew > a person > Log an incident, `next/sheets/crew.js`, existing sheet).
1. Kind, cost, note, as today. **New:** the bus the person is seated on is written into the record as `busId`
   (v1 and v2 both do; Saathi Next does not, so its accidents reach the claim with "No bus on this accident").
   Photos on the incident are **not** added here: the claim sheet takes damage photos itself (v2 UI 2.1 part 7),
   and a second photo picker on the incident is a second place to look.
2. After saving an **Accident**, the toast is followed by one offer: **"Prepare the insurance claim"**, a button
   that opens the claim (B). Not taking it leaves the Inbox row (C) to bring it back.

**B. The claim** (one sheet, `claim`, new in Saathi Next). Same parts, same order, same rules as v2 UI 2:
state line, what stops it (each with where to fix it), the bus and policy, when and where, the driver, what
happened, attachments, the mail as the insurer gets it (the server's preview), and one Send button that names the
insurer and address. Sent and "told another way" states as v2. Drafts are kept on the phone as v2 keeps them.

What is different in Saathi Next:
- It is a Kit sheet (`detent: 'large'`), drawn with Saathi Next's rows, groups, fields and buttons, not v2's
  `.v2row` markup. It uses v2's **rules** unchanged by loading `v2/ui/claims.js`'s pure functions (`rowState`,
  `stoppersFor`, `attachmentsFor`, `hours`, `insurerFor`, `resolve`, ...) and v2's server calls
  (`Sync.claimPreview`, `Sync.claimSend`). One rule, two drawings: a claim cannot be sendable in one app and
  stopped in the other.
- "Open the bus's papers" opens Saathi Next's own bus papers sheet (`busPaper`), not v2's Buses screen.
- "Choose the bus" uses Saathi Next's picker (`Kit.picker`), as the fuel form picks a bus.

**C. The Inbox brings back an accident nobody has told the insurer about** (`next/screens/inbox.js`).
1. A thirteenth kind, `claim`, exactly v2 Attention's: cap `sendClaim`, stores `incidents, claims, buses,
   drivers, meta`, one row per live Accident with no claim sent or told, ranked in band 3 (waiting) while inside
   the window and band 1 once late, basis = hours left. Rows from `Claim.attentionItems`, so the Inbox and v2's
   Attention list the same accidents in the same order (that is what `test_next_owner.js` checks).
2. Row: "Accident: <reg>" with "<driver>. Insurer not told, <hours left>" (or "<hours> late" in red). Chip:
   Waiting (Safety once late, as band 1 is). Tapping it opens B.
3. It leaves the Inbox when the claim is sent or marked told, or the incident is deleted.

**D. A person's page** (Crew > a person, `next/screens/fleet.js`). Saathi Next shows a person's incidents only as a
count ("Incidents 3"), not as a list, so there is no Accident row to carry the claim's state as v2's People does.
For a holder of `logIncident`, a person with an untold accident gets one row under the count: "Insurance claim:
not told, <hours left>" (red when late), which opens that claim. A person with none gets nothing. A full incident
list on the person is not part of this change.

**E. Insurers** (Me > Garage setup, `next/sheets/setup.js`, existing sheet). A new group, **Insurers**: one row per
insurer (name, claim address); tap to change; "Add an insurer". Fields as v2 UI 5.3: name, claim address, copy
addresses, window in hours. Removing one asks once. Policy numbers are linked to an insurer from the claim sheet
(B), as in v2, and nowhere else.

## 3. Who

Unchanged from v2, and enforced by the server, not only the screen:

| What | Who (capability) |
|---|---|
| Open a claim, fill the draft, link a policy to an insurer | `logIncident`: owner, supervisor |
| Send | `sendClaim`: owner, supervisor |
| The Inbox `claim` row | `sendClaim` |
| Insurers in Garage setup | `garageSetup`: owner, supervisor |

Store, mechanic, driver, crew manager and office never see a claim, its row, or an insurer.

## 4. Dropped, or left in v2

- **Nothing about the mail, the server or the record shape changes.** `claim_mail.py`, `/claim/*` and the `claims`
  store are used as they are. No migration.
- **The bus page's claim row** (v2 Buses shows an untold accident on the bus): not ported. In Saathi Next the
  Inbox and the person's incidents are where an accident is seen; a third place is a third thing to keep in step.
- **Photos on the incident sheet**: dropped (A1).
- **v2's claim stays working at `/v2/`.** Both apps write the same records, so a claim started in one can be
  finished in the other.

## 5. Edge cases

As v2 UX section 6 (offline: fill yes, Send says "Needs a connection" and never queues; server mail not set up;
two people press Send; a photo still uploading; incident deleted after send; no licence on file). Plus:

- **An accident logged in Saathi Next before this ships has no `busId`.** The claim shows "No bus on this
  accident" with "Choose the bus", exactly as v2 does for its own bus-less incidents. Nothing is back-filled.
- **A phone that has the Inbox open when the claim is sent elsewhere** loses the row on its next pull, as every
  Inbox row does.

## 6. How we will know it works

- `test_next_caps.js` and `test_next_owner.js` go green with no ALLOWLIST entry: `sendClaim` has a real control
  (the claim sheet's Send) and the Inbox `claim` kind matches v2 Attention row for row.
- A new suite drives the claim sheet: stoppers shown and their fixes opened, preview drawn from a stubbed server
  answer, Send disabled until the preview answers, one press calls `claimSend` once, the sent state drawn from the
  server's answer.
- Taps from the Inbox to a sent claim (to be measured in the browser after build, not claimed now).

## 7. For the owner (no answer needed to build)

- The Hindi in v2's claim words is still marked draft. The Saathi Next copies reuse them as they are.
