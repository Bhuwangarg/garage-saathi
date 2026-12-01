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

## 8. Seen by the audit before the report (29 Nov), and put right

The audit's own look at the round's work (`evidence/round7-check/SEEN-BEFORE-THE-REPORT.md`) found four faults a
person sees and four smaller ones. Each is now held by a rule of the layout sweep that was red on `4b111b1`.

| What | Was | Now |
|---|---|---|
| A picker's results ("Issue a part", and every other picker: a job card, a bus, a person, a trip) | a result's second line lay on the next result's name, at every width (its rows were squeezed to the row height in a list of fixed height) | a result keeps its own height and the list scrolls. The sweep types into every picker. |
| A row's words on a phone, beside a badge or a button | given what the badge left, down to 42 px of a 262 px row, the words broken inside the word ("Dies / el / leak") and a badge drawn as an oval of three lines | the words never get less room than their longest word; when the badge or button leaves less, it goes under the words, at the right. A word breaks only when it is wider than the whole row. |
| The bottom bar | a short label's slot as narrow as its word: the crew manager's "Me" 30 px at 360 | no slot narrower than a tap (48 px on a phone; the audit asks for 44 at least), for any login, in either language; a label's longest word still sets a wider one. |
| Store's search on a phone | what it found started 367 px under the box, behind the tab strip, the no-level notice, "Set a level", the "search is the only way" hint and Filter | Filter is beside the box, the notice and the hint are not drawn while a search is typed, and the first letter brings the box to the top of the screen (the header is not fixed): once a search is typed, its first result starts in the top half of the screen, under only the tab strip. |
| Every other page's own search on a phone (found below the middle: Jobs, People, Fuel's pieces and fills) | what it found started below the middle too (Jobs 425 px of 740, People 454, Fuel 406 and 370), found once the sweep typed into every search | the first letter typed into a page's search box (not a sheet's) brings the box to the top of the screen, as Store's does, only on the first letter. |
| A bill's line in "Receive stock", at a desk | its part picker has half the sheet (the line is part, how many, price and Remove side by side), and its results cut a part's name to about half ("Release Bearing (front LH") | its results wrap, as a row does in a column of a two-column page. |
| A photo held on this phone (a bill's, a card's), the audit's note of 29 Nov | "On this phone only" the tile's own line above its picture, 56 px wide at a desk and 72 on a phone: four words, one to a line | the mark alone over the picture's corner, its words read for a screen reader; under the tiles the grid says "On this phone only" once, in full, with the mark, above "Sends when there is wifi". |
| Duty board's "Search a bus number" | its words 1 px from the box's edge | the box's own padding. |
| A person's incident lines at a desk | cut sideways in a column of the two-column page | a row's second line wraps there, as its title already did. |
| People's four views at 1024 | three lines, in the column between the box and "Add a person" | a line of their own under the box and the button. |
| Money on a phone | the first card on the tab strip's rule | room under the strip. |

## 9. Seen by the audit on the return (29 Nov), and put right

The audit's own look at the return (`evidence/round7-check/SEEN-ON-THE-RETURN.md`), on the records the old app itself
wrote, found two of section 8's faults put right only in part, and four more things. Each is now held by a rule of the
layout sweep that is red on `35ba9ac`.

| What | Was | Now |
|---|---|---|
| A row's words beside its button or badge, on a phone | a bus's "What this bus needs" and "Driver reports" are ranked rows, and kept their old columns: "Radiator overheating on highway after 200 km" had 75 px beside "Make a job" ("overheati / ng"); where the words kept their longest word they could still take four lines ("This bus is / not / matched to / a tracker" beside "Link GPS") | beside a button or a badge the words keep one line each; when they would take more, the button or badge goes under them, at the right, and they have the row's width. A ranked row is in the rule. The audit asked for at most two lines beside; one is what CSS can hold without measuring, and it is stricter: a title that would take two lines beside its button now has the button under it |
| A page's search that leaves one or two rows, on a phone | the page grew shorter than the screen and fell back with the box: the first result at 443 px on Jobs, 454 on People, 368 on the Duty board, 335 on Buses, of 740 | while the search holds letters the screen keeps the height that holds the box at the top; emptied, or left for another screen, it is its own height again |
| A page's search box | drawn three ways: the input in Buses', Jobs', the Duty board's and Fuel's boxes kept the browser's own ring inside the box's orange one; People's letters started at the right, 293 px into 328 | one ring, the box's; the letters from the left |
| Store's catalogue on a phone | a part's quantity and its badge side by side: beside "Not counted yet" its name had two lines of the five it needed (42 px high of 105), "Coolant (LH) —…" | the badge under the quantity, so the name has the width the wider of the two leaves; and the badge, which is what gives first in a catalogue row (`screens-assets.md` §2.5), 4 px at its sides, not 8, and 8 px from the name, not 12: the audit's part reads "Coolant (LH) — / Volvo 9600…" (113 px; with the badge under the quantity alone, 101 px, "Coolant (LH) / — Volvo 96…"). The badge keeps its edge, its mark and its word, and the row its mark |
| People's list beside an open person, at a desk | a row's second line cut: "licence expires in 10 days · Score 67 · 3 incidents · D…" | it wraps |
| A row's words and its button, on a phone | touching: "Kesar Jangid9882168672" | --s3 between them |

Seen, not changed: Jobs' four tabs take three lines at 360, and the first card starts at 443 px. Every tab is shown,
which is the rule; a shorter shape is shorter words, which are round 10's.

## Not in this round

The words "this phone" on a PC are round 10's (words). Who sees Money, People and Reviews is the owner's decision
(`DECISIONS.md` §24) and does not move.
