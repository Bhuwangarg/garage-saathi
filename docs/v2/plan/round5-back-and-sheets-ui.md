# Round 5 — Back, reload, scroll, and a sheet that holds typing (UI spec, stage 2)

Builds `round5-back-and-sheets-ux.md`. Numbers in brackets are that note's.

## 1. The trail: `v2/history.js`, one per tab

**No addresses per screen** (`v2-ux.md` 2.1 stands): the address stays `/`. The trail is the tab's own browser
history, and each entry carries its place as `history.state`:

```
{ gs2: 1, mark: '<sign-in mark>', n: <0 for the first place of this sign-in, +1 per step>,
  id: '<router id>', params: {...} | null, sheet: true (only on a sheet's entry), y: <scrollY when left> }
```

- **The sign-in mark** is made when a person signs in at the PIN pad from the door, kept on the device beside the
  session (`localStorage` `v2SignMark`, `{ user, mark }`), and removed at sign-out. The same person coming back
  through the PIN after their session ran out (`boot.js expire()`, `resumeAt`) keeps theirs: that is a pause, not a
  new start. An entry is **ours** when `gs2 === 1` and its mark is the device's mark now. [6]
- **A step** (`pushState`) when the router moves to another id, or to the same id with other params, because the
  person did something: the nav, a row, a detail's own back control, a link between screens. Not a step
  (`replaceState`): the first place after a sign-in or a page start, a move made while a sheet's entry is on top (More
  → a screen), and a move a screen marks as in place. [5]
- **A sheet** pushes `{ ...here, sheet: true }` when it opens. Closed by anything but Back (Save, Close after the
  question, the app), its entry is taken off with `history.back()`, and the `popstate` that answers is ignored. A sheet
  opened from a sheet replaces it and adds nothing. A question (`confirmDialog`) adds nothing. [1]
- **`popstate`**, in order:
  1. one this module caused (`history.back()` above): ignored;
  2. a question is open: it is answered No, and the entry Back took is put back;
  3. a sheet is open: it is asked to close (section 2); if it stays, its entry is put back;
  4. the entry is ours: the router goes there (no new entry), and the scroll comes back to its `y` once it is drawn;
  5. the entry is not ours (another sign-in's, or the page's very first): Back goes on (`history.back()`), so it
     walks past entries it may not use and leaves the app. [3], [6]
- **From the first place of a sign-in** (`n === 0`) the browser's Back leaves the app: there is no entry of ours
  behind it, the page is not kept in. [3]
- **The job card's back arrow, and every detail's own back control** (the bus page's, the person page's) call
  `History.up(parentId)`: with an entry of ours behind (`n > 0`), `history.back()`; with none, the router goes to the
  parent and the entry is replaced, so the control never leaves the app. [4]
- **Reload and the update move** read one thing: `history.state` of the entry the page loads on. Ours, and the person
  signed in is its person: that screen and record come back (boot's `resumeAt`, which round 2b's move used). The move
  keeps writing `v2Moved` for when it last moved (its loop guard), not for where to. A sign-out removes the mark, so
  the next sign-in starts at the door. [8], [9]
- **Sign-out**: the mark goes; the entry under the sign-in screen is replaced by `{ gs2: 1, mark: null }`, which no
  sign-in owns. "A tab follows the device" reloads the tab; the mark is gone or another person's, so every entry the
  tab holds is not ours. [6]

## 2. Scroll

- A place reached by a step opens at its top: after the new screen is drawn, `scrollTo(0, 0)`. The sign-in screen
  too. [10]
- Before a step, the place being left is rewritten with its `y`; a place reached by Back is scrolled to that `y` after
  it is drawn (the browser clamps it if the list is shorter now). [11]
- `history.scrollRestoration = 'manual'`, so the browser does not scroll on its own as well.

## 3. A sheet that holds something entered: `v2/ui/overlay.js`

- **What counts** [12], [14]: the sheet's entry fields — `input` (not `type=search`, `hidden`, `button`, `submit`,
  `file`), `textarea`, `select` — by value or checked state; the picker's chosen value (`[data-pk][data-value]`); and
  how many photo tiles it holds (`.photos .photo`). The picker's own query box is `type=search` and so not counted.
- **Against what**: the sheet as it was when the person first touched it (the first `pointerdown`, `keydown` or
  `input` inside it). What the app wrote into it before that is the sheet as opened. No touch, nothing entered. [12]
- **Which closings ask**: Esc, a press on the dimmed page, the browser's Back, and the sheet's own Close button. Not
  `V2.closeSheet()` (a screen closing its sheet after a save or its own action), not a sheet replaced by another, not
  the page leaving for a sign-out elsewhere. [12], [15]
- **The question** is the app's own `confirmDialog`, over the sheet: text `ovAskClose`, No = `ovKeepEntering` (focus,
  the safe answer), Yes = `ovCloseIt` (danger style). Its own Esc or a press outside it is No. One question at a time:
  a second Esc while it is up does nothing more.
- **API**: `V2.sheetHolds()` -> boolean; `V2.askCloseSheet(how)` -> Promise of boolean (true when it closed);
  `V2.sheetOpen()`, `V2.questionOpen()`, `V2.answerNo()` for Back; `V2.onSheet(fn)` for `history.js`:
  `fn('open' | 'close' | 'replace', how)`, `how` being `'back'` when Back closed it.

Words (English here; Hindi in the screen's table, from `hindi/HINDI-WORDS.md`):

| id | English | Hindi |
|---|---|---|
| ovAskClose | Close without saving? What you entered here will be lost. | सेव किए बिना बंद करें? यहाँ जो भरा है, वह मिट जाएगा। |
| ovKeepEntering | Keep entering | भरते रहें |
| ovCloseIt | Close it | बंद करें |

## 4. Notes: one place for the whole app (order item 3)

- The note lane is at the **top** edge, under the device's own bar (`top: var(--s4) + safe-area-inset-top`), not the
  bottom: the bottom is where the phone's nav, the sticky Save bars (Duty, Fuel, the gate round) and a sheet's last
  button are.
- A note **lets presses through**: only its own Close takes one. A finger on a button the note happens to lie over
  reaches the button.
- Added in the v2-only part of `v2/ui/components.css` (the part above it stays the same as `ui/components.css`).
- It comes down from the top edge it sits on, and only where motion is wanted (`prefers-reduced-motion:
  no-preference`); under reduced motion the overlay's own block keeps it still.

### 4b. A note that is no longer true goes when its opposite is said (order item 3, added to the order on 27 Nov)

Measured by the audit: "Not closed yet. Still needed: 2 before, 2 after." stayed on screen beside "Card closed.
Waiting for sign-off.". Two ways, one rule, in `v2/ui/overlay.js`:
- **A note may say what it is about** (`V2.toast(text, { about: 'jc-close:<card>' })`). A later note about the same
  thing replaces it: the card's close says both of its notes about the card.
- **A warning raised in a sheet is about that sheet.** A sheet counts the person's presses and keys. When the app
  closes the sheet (`V2.closeSheet()`, which a screen does after its save went through), the warnings raised before
  the press that saved it go ("Choose a role", "Not saved: try again"); what that press said itself stays. Fuel's save
  offline says "Saved" and "Not sent yet" in the same press, and both are true then: a rule of "the opposite kind of
  note replaces the other" would have dropped one, which is why it is the press and not the kind. When the person
  closes the sheet (Esc, outside, Back, Close), nothing was settled and the warnings stay.
- **A note about nothing** (`about: null`, the frame's own: an update waiting, a refusal) is never sent away by either.

## 5. Duty board ticks and Back [7]

Read from the code (`v2/screens/duty.js:750`, `:1014`, `:1390`): the ticks a person has made and not saved live in the
page (`picks`), so leaving the board by the nav and coming back the same night shows them still ticked until Save;
a reload, or an update that moves the page once the person has left the board (round 2b), drops them. Back is the
same router move, through the same unmount, so Back does exactly that too. Nothing else is added.

## 6. Checks

`test_v2_back_browser.js` (real Chrome, real server, the browser's own Back, real keys and presses): Today, Jobs, a
card, a sheet: Back four times — the sheet closes, then Jobs, then Today, then the app is left; reload on a card: the
same card; scroll then open: the top; the card's arrow from Today and from a bus; a sign-out then another sign-in:
Back reaches nothing of the first person; three sheets typed in, Esc then a press outside: asked, kept, nothing lost.
Node rules in `test_v2_history.js` for the trail and the question, each broken once.
