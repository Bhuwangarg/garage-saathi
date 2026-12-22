# Saathi Next: insurance claims, the UI

**Stage 2 (UI) of `docs/v2/PIPELINE.md`. Slug: `saathi-next-claims`.** Reads `saathi-next-claims-ux.md`.
Written 12 Dec 2026.

The words, the rules, the order of parts and the states are v2's (`insurance-claim-mail-ui.md`, sections 2 to 6
and 9; "v2 UI" below). This note says how each is drawn with Saathi Next's kit (`next/kit.js`), and where it lives.
Nothing here changes the server, the `claims` record or the mail.

Floor: Chrome 109, no framework, no polyfill, no `oklch()`, no `color-mix()`, no nesting, no emoji in strings.
Colours only through `next/tokens.css` variables. `scripts/check-css-floor.sh next` must stay clean.

---

## 0. Files

| File | What | New or changed |
|---|---|---|
| `next/sheets/claim.js` | global `NextClaim`; sheets `claim`, `claimTold`, `insurer`; the Inbox kind's row builder; words prefix `cl` | new |
| `next/sheets/claim.css` | prefix `cl-`, only what the kit has no part for (2.6, 2.9) | new |
| `next/index.html` | load `/v2/ui/claims.js` (after `/v2/caps.js`), then `sheets/claim.js` after `sheets/setup.js`; `sheets/claim.css` | changed |
| `next/sw.js` | the three files in SHELL, cache name +1 | changed |
| `v2/ui/claims.js` | **one guard only**: `register()` registers into `root.W` only when v2's `root.w` exists. Saathi Next's `W.register` refuses v2's plural word objects and would throw on load. In Saathi Next, `Claim.say` then falls back to English, which is never drawn: the sheet draws its own `cl*` words | changed (1 line) |
| `next/screens/inbox.js` | kind 13, `claim` | changed |
| `next/sheets/crew.js` | incident record gains `busId`; after an Accident, the offer | changed |
| `next/screens/fleet.js` | a person's page: the claim row (UX D) | changed |
| `next/sheets/setup.js` | Garage setup: the Insurers group | changed |
| `test_next_claim.js` | the new suite (section 8) | new |

The rules come from `root.Claim` (v2/ui/claims.js): `claimIdOf`, `policyKey`, `isAddress`, `paperInForce`,
`incidentPhotos`, `insurersOf`, `insurerFor`, `windowHours`, `stateOf`, `resolve`, `hours`, `attachmentsFor`,
`stoppersFor`, `attentionItems`, `rowState`, `insurerProblem`, `insurerRecord`. `NextClaim` never re-implements one.
Server calls: `root.Sync.claimPreview(incidentId, draft)` and `root.Sync.claimSend(incidentId, draft, digest)`,
as v2/ui/claims.js calls them (contract section 2).

## 1. Words

Every `pc*`, `pe*Claim*`, `att*Claim*` and `meIns*` word v2 draws for these parts is copied into `NextClaim`'s own
table under `cl` + the rest of its id (`pcStopNoBus` becomes `clStopNoBus`), English and Hindi exactly as v2 has
them, the Hindi still the owner's draft. v2's plural words (`pcHoursLeft` and others with `one`/`other`) become two
words each, `…1` and `…N` (`clHoursLeft1` "1 hour left", `clHoursLeftN` "{0} hours left"), because `W.register`
takes strings. `clHoursWords(h)` mirrors `Claim.hoursWords` with these words.

New words (not in v2):

| id | en | hi (draft) |
|---|---|---|
| `clOffer` | Prepare the insurance claim | बीमा क्लेम तैयार करें |
| `clRowT` | Accident: {0} | दुर्घटना: {0} |
| `clRowNoBus` | Accident, no bus | दुर्घटना, बस नहीं |
| `clRowWhy` | {0}. Insurer not told, {1}. | {0}। बीमा कंपनी को नहीं बताया, {1}। |
| `clRowWhyLate` | {0}. Insurer not told, {1}. | {0}। बीमा कंपनी को नहीं बताया, {1}। |
| `clPersonRow` | Insurance claim | बीमा क्लेम |
| `clPersonNotTold` | Not told, {0} | नहीं बताया, {0} |
| `clLink` | Open the claim | क्लेम खोलें |
| `clInsurers` | Insurers | बीमा कंपनियाँ |

## 2. The `claim` sheet

`App.defineSheet('claim', spec, { sendClaim: { id: 'claim-send', where: 'sheet:claim' } })`. Args
`{ incidentId }`. Opens with `Kit.skeleton(4)` while it loads `incidents, claims, buses, drivers, meta, users` with
`ctx.load`, then draws once. `detent: 'large'`, title "Insurance claim: {reg}" (`clTitle`), or with no bus
"Insurance claim: {driver}". Locked (`ctx.can('logIncident')` false): the kit's no-open body, as other sheets.
Incident missing or deleted: `Kit.empty({ icon: 'warning', title: clGone })` (v2 `pcGone`).

The body, top to bottom (v2 UI 2.1 part numbers in brackets):

1. **State line** [1]. `Kit.badge` amber with `clock` "Not sent · 31 hours left", red with `warning` when late.
   Under it, when a draft is kept, `.k-foot` "Draft kept on this phone 10:42".
2. **Before it can go** [2], only with stoppers. `Kit.group({ head: clStopTitle, rows })`, one `Kit.row` per
   stopper from `Claim.stoppersFor`, in its order: `icon: { name: 'warning', tone: 'amber' }`, title = the stopper's
   words, and the fix as the row's tap (`chevron: true`) where v2 has a button:
   - no bus: tap opens `Kit.picker` over the live buses (title "Choose the bus", search on); the pick is kept on
     the draft (`draft.busId`), the incident is left as written.
   - no paper / no number: tap opens `App.open('busPaper', { busId, type: 'Insurance' })`; the claim is reopened
     when that sheet closes (the sheet stack does this: the claim is under it).
   - no insurers: tap opens `insurer` (section 5) with `{ forPolicy: <number>, back: incidentId }`.
   - not linked: no tap; `sub` "Choose it below."
   - no address: tap opens `insurer` with that insurer's id.
   - uploading, future time: no tap.
3. **To** [3]. `Kit.group({ head: clTo })`: row "Insurer" with the name and a plain "Change" right-text tap; not
   linked or changing: a `<select class="k-field-in">` in a `Kit.field` labelled "Which insurer is policy {0}
   with?", first option "Choose an insurer" selected and disabled. Choosing writes the link to `meta/garage` at
   once (v2's write, `insurers[].policies`) and puts `.k-foot` "Kept for policy {0} from now on." Offline: the
   select is disabled, foot "Choosing needs a connection." Rows "Claim address" (or "Not set" grey) and "Copy to".
   Group foot: "From Garage setup > Insurers."
4. **The bus** [4]. `Kit.group({ head: clBus, foot: clSrcBus })`, rows with `right: { text }`: Registration, Make
   and model, Chassis number, Engine number, Policy number, Insurance runs to. Missing: right text "Not recorded"
   in grey. Read only.
5. **When and where** [5]. `Kit.field` type `date` and `time` side by side (`.cl-when`, 2.6), pre-set to the
   incident's `at`; an emptied box gets the incident's value back on `blur`. Foot `clSrcWhen`. Then
   `Kit.field` "Where it happened" (text, maxlength 200, placeholder `clPlacePh`).
6. **The driver** [6]. Group as 4: Name, Licence number, Licence valid to. No licence: one row with
   `icon: { name: 'warning', tone: 'amber' }`, title "No licence on file. The mail will say so."
7. **What happened** [7]. Foot-first caption (`.k-foot` above), then a `textarea` (5 rows, maxlength 2000) in a
   `Kit.field`, pre-filled with the incident's note.
8. **Attachments** [8]. `Kit.group({ head: clAttach })`, one row per item from `Claim.attachmentsFor`: a `label`
   row (the whole row is the tick's target) with the thumbnail (`Kit.photo` 40 px) or a `doc` icon, the name, a sub,
   and a native checkbox at the right (`.cl-tick`, 2.6). Licence rows off by default, sub "Goes only if you tick
   it.", not loaded until ticked. Not held: no checkbox, sub "Not kept in the app". Under the group, a plain button
   "Add a photo" through the same upload path the bus papers use (`next/sheets/busadmin.js`), at most 12 damage
   photos. Foot: "No RC is kept in the app…". Too large (from the preview): sub "Will not go: too large" in red,
   and a red foot naming them.
9. **The mail** [9]. Row "Subject" with the subject; then a native `<details class="cl-mail">` "See the mail as
   the insurer gets it" holding `<pre>` with the server's preview body (2.9). Before the preview answers: the body
   reads "Checking…" (`clChecking`).
10. **Send** [10]. In the sheet's `actions` (the kit's sticky footer, as every Saathi Next form):
    - the refused block (v2 UI 2.5), as a red `.k-foot` line above, when the last press was refused;
    - the expired-before-the-accident warning (v2 UI 2.4), amber `.k-foot`;
    - `Kit.button({ label: "Send to {insurer} ({address})", icon: 'send', act: 'clSend', control: 'claim-send' })`,
      `aria-disabled` with the reason in its `hint` (v2 UI 2.6) until: no stoppers, online, the preview has
      answered for the current draft. A tap while disabled shows the reason, as the kit does everywhere (error
      states, `saathi-next-error-states.md`);
    - `Kit.button({ kind: 'plain', label: clToldBtn, act: 'clTold' })`, always pressable, opens `claimTold`.

**Drafts.** As v2: what is typed is kept on the phone (the same local draft key v2 uses, so a draft started in v2
opens in Saathi Next) at most every 500 ms; the preview is asked 300 ms after the last change.

**Send.** One press, `Sync.claimSend(incidentId, draft, digest)`; the button reads "Sending…" and is disabled until
the answer. Accepted: the sheet redraws as **sent** (2.7) from the server's answer, toast "Claim sent".
Refused: the reason in words (v2 `failWords`), the draft untouched. No retry, no queue: offline the button is
disabled with "Needs a connection".

### 2.7 Sent, and told

As v2 UI 2.7 and 3: a green badge "Sent 9 Dec, 10:42 by Vajid", the group "Sent to" (to, copy, from), the
attachments as sent (names only), "Sent means the mail server accepted it." foot, and **Claim number** as a
`Kit.field` with its own Save (v2 UI 3.2). Told: green badge "Told the insurer 9 Dec by phone", the reference, and
the claim number field. No Send on either.

### 2.6 CSS (`next/sheets/claim.css`)

- `.cl-when` : `display: flex; flex-wrap: wrap; gap: var(--s-2);` each field `flex: 1 1 140px; min-width: 0;`
- `.cl-tick` : the native checkbox at the tap size (`width: 22px; height: 22px; accent-color: var(--action);`)
- `.cl-mail pre` : `white-space: pre-wrap; overflow-wrap: anywhere; font-size: var(--fs-13); max-height: 320px;
  overflow: auto;`

Tokens only; check the names against `next/tokens.css` when building (`--s-2`, `--fs-13`, `--action` are the
intent).

## 3. `claimTold`

v2 UI 3.1 as a `detent: 'medium'` sheet: chips Phone / Portal / Agent, a "Reference (optional)" field, a date and
time pre-set to now, Save "Mark as told". Writes the claim's told fields as v2 does. Back to the claim on save.

## 4. The Inbox kind

In `next/screens/inbox.js` `KINDS`, thirteenth, after `oldBill` (v2 Attention's order: `claim` is its kind 12,
index 12):

```
{ key: 'claim', cap: 'sendClaim', band: 3, chip: 'waiting', tone: 'warn',
  stores: ['incidents', 'claims', 'buses', 'drivers', 'meta'], build: claimRows }
```

`claimRows(read, me, now)` mirrors v2 `attention.js claimRows`: rows from `Claim.attentionItems(read, now)`; id the
incident id; late: `band: 1` (Safety chip), `tone: 'crit'`, basis the hours late; else band 3, basis the hours
since the accident; no time: unranked. `row()` gains an optional `band`/`chip` override for this (the others keep
the kind's). Title `clRowT` (or `clRowNoBus`), why `clRowWhy`, act the hours (`actHours`), facts Bus, Driver,
Insurer, links `[{ word: 'clLink', sheet: 'claim', args: { incidentId } }]`. Without `root.Claim` loaded: no rows
(as v2).

## 5. Insurers in Garage setup, and the `insurer` sheet

Garage setup (`setup.js`) gains, under its existing groups, `Kit.group({ head: clInsurers })`: one tap row per
insurer (name, sub the claim address or "No claim address" in amber), then a row "Add an insurer" with the `plus`
icon. Each opens `insurer` (`detent: 'medium'`): fields Name, Claim email address, Copy to (comma-separated),
Window in hours (placeholder 48); Save; on an existing one a red plain "Remove" that asks once (`Kit.dialog`).
Validation and the record are `Claim.insurerProblem` / `Claim.insurerRecord`; the write is the garage row, as
Garage setup writes it. Opened from a claim with `forPolicy`, Save also links that policy and returns to the claim.
Offline: fields disabled, foot "Needs a connection", as Garage setup.

## 6. Log an incident, and the person's page

- `crew.js incidentRecord` takes the person's seated bus (`v2/seats.js`, the seat the person holds tonight or
  last) as `busId`; none, no field.
- After saving an Accident, instead of closing straight away the sheet shows a toast "Incident logged" with an
  action "Prepare the insurance claim" (`Kit.toast` with `action`), which opens `claim`. If the kit's toast has no
  action, the sheet stays open for one more step with that button and "Done".
- `fleet.js` a person's page, after the Incidents row, for `logIncident` and an untold accident:
  `Kit.row({ act: 'n4Claim', icon: { name: 'warning', tone: late ? 'red' : 'amber' }, title: clPersonRow,
  sub: clPersonNotTold(hours), chevron: true })`, the newest untold accident only.

## 7. States

| State | Claim sheet | Inbox row |
|---|---|---|
| Loading | `Kit.skeleton(4)` | the Inbox's own skeleton |
| Offline | fill yes; insurer select and Send disabled, with the reason | shown from the cache |
| Server mail not set up | Send refused with v2's words; "told" works | unchanged |
| Preview slow (9 s) | the mail part says "Still checking", Send still waits | — |
| Sent / told | 2.7 | gone on the next pull |
| Locked role | no-open body | not built (cap) |

## 8. Tests (`test_next_claim.js`, plus the two that are red now)

- `test_next_caps.js`: `sendClaim` has the control `claim-send` on `sheet:claim`, reachable from the Inbox; no
  ALLOWLIST entry.
- `test_next_owner.js`: the Inbox equals v2 Attention for every role, `claim` included (load `v2/ui/claims.js` in
  both the oracle and the Inbox side of the test).
- New: with a fixture accident, a bus with an Insurance paper, a linked insurer: no stoppers, Send disabled until a
  stubbed `claimPreview` answers, one tap calls `claimSend` once with the draft and digest, the sent state is drawn
  from the stubbed answer. Each stopper in turn shows its row and its tap opens the right sheet. Licence ticks off
  by default. Offline: Send disabled with "Needs a connection". Hindi: every `cl*` word has `hi`.
- `check-css-floor.sh next` clean; `test_next_frame.js` (SHELL equals index.html).
