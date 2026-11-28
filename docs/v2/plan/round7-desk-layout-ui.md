# Round 7 — the desk is not a wide phone (UI note)

**Stage 2 of the pipeline for the one part of round 7 that changes how something is laid out rather than fixing it**
(`~/Downloads/garage-saathi-audit-2026-11-22/evidence/round7-check/ORDER.md`, item 3; the audit's F3). What each
screen is for, who sees it and what each control does are unchanged: this note moves and sizes things. Items 1, 2 and 4
of the order are fixes to existing components and are not in this note.

The owner, 9 Sep: "view according to desktop, not phone". The office PC is 1024×768 or 1366×768, Windows 7, Chrome
109. "Desk" below means what the app already means by it: `data-density="desk"`, which `boot.js` sets at 1024 px and
wider with a fine pointer (a mouse). A phone, and a desk-density page narrower than 1024 px, keep everything as it is.

Every "before" figure here was measured on `465a085` (round 6b as it stood when this note was written) by the round's
own sweep at 1366 (now the five `test_v2_layout_1366_*_browser.js` files), except where it says "the audit" (its 22 Nov
figures, which the sweep has no rule to repeat). Each "after" is the rule the sweep now holds. Round 7 now starts from
round 6b's return (`fb420fb`); the sweep's before measured there is in the owner's note, ROUND-7-FIXES.md.

## 1. A button is as wide as what it holds

| | before (1366) | rule at desk |
|---|---|---|
| "New job card" (Jobs) | 1,198 px | as wide as its icon and words, at most **320 px** |
| "Sign off" on a job card | 1,198 px | the same |
| a sheet's Save | 566 to 582 px ("Send", "Change my PIN", Fuel's "Save") | the same |

A `.btn` at desk gets `width: auto` and `max-width: var(--btn-max)` (a new token, 320 px at desk, `none` at yard).
The screens' own "full width" classes (`.jc-wide`, `.jc-big`, `.pe-wide`, `.me-wide`, `.bs-wideb` and the like) say
`width: 100%` for the phone, where a full-width button is a thumb's target; at desk they yield to this rule and the
button sits at the start of its line. Words that need more than 320 px wrap inside the button rather than cut.

## 2. A search box is as wide as what is typed into it

| | before (1366) | rule at desk |
|---|---|---|
| Store's search | 1,182 px | at most **480 px** |
| People's "Find a person" | 1,198 px | the same |
| Attention's question box | its button 1,180 px | the same |

A one-line text field outside a sheet (`input.field`) gets `max-width: var(--field-max)` at desk: 480 px, room for
about 50 letters of a name, a bus number or a part, which is longer than anything the garage types into one. Where the
box a person sees is a `label.field` with the search input inside it (Jobs, Fuel & tyres, Buses, the Duty board), the
limit is the label's, and the input draws no second box inside it (on `465a085` Jobs' box was 856 px wide at 1024
around a white input of 154 px). Inside a sheet the dialog's own width bounds it (section 3).

## 3. A sheet at desk is a dialog in the middle of the window

| | before (1366×768) | rule at desk |
|---|---|---|
| where | glued to the bottom edge, 600 px wide | centred in the window, both ways |
| its corners | rounded at the top only | rounded all round, a border all round |
| its height | up to 90% of the window, from the bottom | up to the window less 32 px above and below; the body scrolls |
| its button | 566 to 582 px | section 1's rule |

On a phone it stays the bottom panel it is. This changes `v2-foundation-ui.md` §3.2, which said a sheet is a
bottom-anchored panel at every width; the change is written there too. Nothing in `ui/overlay.js` changes: the same
dialog, the same focus rules, and round 5's rules for a sheet hold at both widths exactly as before — something typed is
not thrown away by a stray click outside, by Esc, or by Back. (A press outside is still a press on the dimmed page:
there is now room above and below the dialog as well as beside it.)

## 4. One action, one place

A job card draws "Close this card" and "Sign off" twice: in the next-step slot at its top, and in the list of actions
at its bottom. **The bottom one stays, at every width; the slot says the step in words and draws no second button.**

- **Why the list.** It is the card's one list of actions: away or back, send a unit out, close, sign off, move,
  delete, in the same place on every card at every width. And round 5's real-browser checks, which this round's
  order says must pass unchanged, close a card from that list (`test_v2_save_browser.js`). A first build kept the top
  one instead; those checks could no longer find a Close to press, and the decision was turned round.
- **What the slot says.** A card ready to close has nothing in the slot: its own gate line just below it already says
  "Ready to close". A card waiting for the second signature says "Waiting for sign-off". An away card ready to close
  says "Ready to close" with its reason. No new words: all three are the card's existing ones.
- **Not a button that is a label.** The slot's words are a plain row, not drawn as a button: the fault the audit found
  on the mechanic's Today, where "Start" and "Done" looked like buttons and were labels, is not repeated here.
- **The cost.** At a desk the list is below the fold of a 768 px screen: one scroll to Close or Sign off.

Measured by the sweep: on a job card, no two visible controls carry the same action.

## 5. An action is not under its list

Attention's question box ("Ask about the business") sits under every row of the list: 118 rows, about 7,000 (the audit) px down
at 1366. It moves above the list, under the filter strip, at every width. What it does is unchanged.

## 6. A two-column page fills its columns

| page (1366) | before | rule |
|---|---|---|
| Money | the left column blank for 1,500 px beside the right, supplier names cut to 170 of 397 px (the audit; on `465a085` the right column still holds five cards and the left two) | the cards flow down two balanced columns of equal width (CSS columns, each card kept whole), in the order they read on a phone, with the per-bus table across both under them. A column can end no more than one card's height before the other, and the suppliers' column is half the page, not 455 px. |
| A bus's page | cards in rows of two: a 154 px box beside a 334 px one, the gap left blank (the audit) | the cards flow down two columns (CSS columns, each card kept whole) instead of sitting in rows of two, so a short card no longer leaves the height of its taller neighbour blank beside it. |
| People | beside a person, the count, "Updated", Find a person, the views and "Add a person" stacked in a 320 px column, the views cut (on `465a085`: "Archived" hidden); the first name 355 px down (the audit) | the tabs, the count and "Find a person" run across both columns above the list and the person, so the list starts under them; the first name no further down than the views' line. |

## 7. Money's six cost lines are figures

"6701288" under a total written "₹75,32,723". Each of the six lines is written the way the total is (`fmt.js`'s
rupee figure: the sign and the Indian grouping).

## Not in this round

The words "this phone" on a PC are round 10's (words). Who sees Money, People and Reviews is the owner's decision
(`DECISIONS.md` §24) and does not move.
