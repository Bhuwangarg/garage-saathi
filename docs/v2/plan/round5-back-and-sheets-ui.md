# Round 5 — Back, reload, scroll, and a sheet that holds typing (UI spec, stage 2)

Builds `round5-back-and-sheets-ux.md`. Numbers in brackets are that note's.

## 1. The trail: `v2/history.js`, one per tab

**No addresses per screen** (`v2-ux.md` 2.1 stands): the address stays `/`. The trail is the tab's own browser
history, and each entry carries its place as `history.state`:

```
{ gs2: 1, mark: '<sign-in mark>', n: <0 for the first place of this sign-in, +1 per step>,
  pos: <the entry's place in this sign-in's trail: +1 per entry added, a sheet's entry too>,
  id: '<router id>', params: {...} | null, sheet: true (only on a sheet's entry), y: <scrollY when left> }
```

**Nothing is added to the tab's history in answer to a Back** (round 5 returned, the audit's item 1). The Back
button, a phone's Back key and `chrome.tabs.goBack()` skip every entry of a page that added an entry with no touch
since the browser last moved the tab; one such entry, and the next Back leaves the app with what was typed (the audit's
`drivers/realback-probe.js`, T7). So a Back the trail must not follow is undone by moving **forward** (`history.go`),
an entry is added only after a touch (a press, a key that is not Esc) since the page started or the browser last moved
the tab, and each `popstate` is read from where the tab now is (`pos`), not by counting: Chrome drops a page's own move
when the person's next Back comes in the same instant, and runs it late at other times (`evidence/round5/returned/
probes/twoback-probe.txt`, F0 and F3fast).

Every `pushState` in `v2/history.js`, and the touch before it:

| Where | What it adds | The touch before it | With no touch since the browser moved the tab |
|---|---|---|---|
| `onRoute`, a step | the new place | the press or key that moved the router: the nav, a row, a link between screens, a screen's own button (every `Router.go` outside boot is in a click handler: shell.js, jobs.js, jobcard.js, buses.js, today.js, fuel.js, money.js, people.js, me.js, duty.js, attention.js) | written in place (`replaceState`) instead |
| `sheetOpened`, a sheet's entry | `{ ...here, sheet: true }` | the press that opened the sheet (every `V2.openSheet` is in a screen's click handler, or after an `await` inside one; none in boot) | no entry of its own: Back with it open moves forward again and closes it |

Every other write is a `replaceState` (the first place, a move in place, a move while a sheet's entry is on top, the
place being left keeping its `y`, a sign-out) or a move of the trail's own along entries that are there already
(`history.back`, `forward`, `go`: a sheet's entry taken off, the tab sent forward to the entry Back took, an entry
that is not ours walked past, a back control, a reload onto a sheet's entry). None of those adds an entry.

- **The sign-in mark** is made when a person signs in at the PIN pad from the door, kept on the device beside the
  session (`localStorage` `v2SignMark`, `{ user, mark }`), and removed at sign-out. The same person coming back
  through the PIN after their session ran out (`boot.js expire()`, `resumeAt`) keeps theirs: that is a pause, not a
  new start. An entry is **ours** when `gs2 === 1` and its mark is the device's mark now. [6]
- **A step** (`pushState`) when the router moves to another id, or to the same id with other params, because the
  person did something: the nav, a row, a detail's own back control, a link between screens. Not a step
  (`replaceState`): the first place after a sign-in or a page start, a move made while a sheet's entry is on top (More
  → a screen), and a move a screen marks as in place. [5]
- **A sheet** pushes `{ ...here, sheet: true }` when it opens. Closed by anything but Back (Save, Close after the
  question, the app), its entry is taken off with `history.back()`, and the `popstate` that answers is the trail's own
  (known by the position it arrives at). A sheet opened from a sheet replaces it and adds nothing. A question
  (`confirmDialog`) adds nothing. [1]
- **`popstate`**, in order:
  1. one this module caused, arriving where it was sent (`pos`): what waited for it is done (a move queued behind it,
     a sheet's entry left on top with the sheet gone);
  2. a question is open: it is answered No, and the tab goes **forward** again to the entry Back took;
  3. a sheet is open and holds something entered: the tab goes forward to the sheet's entry and the person is asked
     (section 3); "Close it" closes it, and its close takes the entry off. However often Back is pressed in a row, the
     sheet stays with every letter and the app is not left, until the person presses "Close it";
  4. a sheet is open with nothing entered: it closes. With its own entry on top, Back took that entry; otherwise (no
     entry of its own) the tab goes forward to its screen's entry again. A sheet whose exit is playing (150 to 180 ms)
     is closed already: a second Back in that time goes to the router (the audit's item 2);
  5. a sheet's entry with no sheet open (Forward onto a closed sheet): the tab goes back to its screen's own entry;
  6. the entry is ours: the router goes there (no new entry), and the scroll comes back to its `y` once it is drawn;
  7. the entry is not ours (another sign-in's, or the page's very first): Back goes on (`history.back()`), so it
     walks past entries it may not use and leaves the app. [3], [6]
- **From the first place of a sign-in** (`n === 0`) the browser's Back leaves the app: there is no entry of ours
  behind it, the page is not kept in. [3]
- **The job card's back arrow, and every detail's own back control** (the bus page's, the person page's) call
  `History.up(parentId)`: with an entry of ours behind (`n > 0`), `history.back()`; with none, the router goes to the
  parent and the entry is replaced, so the control never leaves the app. [4]
- **Reload and the update move** read one thing: `history.state` of the entry the page loads on. Ours, and the person
  signed in is its person: that screen and record come back (boot's `resumeAt`, which round 2b's move used). A sheet
  does not survive a reload: on a sheet's entry the tab goes back one, to its screen's own entry, so one Back leaves
  the screen (rewriting the sheet's entry as the screen's, round 5's first version, left the screen twice in the trail
  and the first Back did nothing: the audit's item 3). The move
  keeps writing `v2Moved` for when it last moved (its loop guard), not for where to. A sign-out removes the mark, so
  the next sign-in starts at the door. [8], [9]
- **Sign-out**: the mark goes; the entry under the sign-in screen is replaced by `{ gs2: 1, mark: null }`, which no
  sign-in owns. "A tab follows the device" reloads the tab; the mark is gone or another person's, so every entry the
  tab holds is not ours. [6] Dropping the mark is the second of two locks (round 5 returned, the audit's break 02):
  boot's first `enter()` after a start with no session already drops what the trail handed back, and a sign-in from
  the door makes a new mark. The same person signing in again on a tab that followed the device starts on their
  first screen; a check holds it, and goes red only with both locks taken out.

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
- **A phone's Back is a close request** to an open `<dialog>` (Chrome 120 and later), not a move in history, and Chrome
  lets a page refuse one only once per touch (the audit's `drivers/closewatch-probe.js`). Round 5 returned: a sheet
  carries `closedby="none"`, so the browser never closes it by itself (Chrome 134 and later) and a phone's Back moves
  the history as the Back button does, which the trail answers as above. On Chrome 120 to 133, which ignore the
  attribute, a request the page may not refuse arrives with `cancelable` false: it is let through and noted, and a
  sheet it closes while something is entered in it is shown again as it was, every letter kept and the cursor back in
  its box. A question keeps the browser's default: the browser closing a question is a "no". Chrome 109 has neither
  close requests nor the attribute: Esc is the overlay's own and Back is history. Not tried on a phone.
- **`V2.sheetOpen()`** is false once the sheet's exit has begun (the audit's item 2).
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

`test_v2_back_browser.js` (real Chrome, real server, real keys and presses, and **the browser's own Back**:
`chrome.tabs.goBack()` from a test extension the kit loads, since round 5 returned; DevTools' history jump skips nothing
and could not see the audit's items 1 to 3): Today, Jobs, a card, a sheet: Back four times — the sheet closes, then
Jobs, then Today, then the app is left; reload on a card: the same card; scroll then open: the top; the card's arrow
from Today and from a bus; a sign-out then another sign-in: Back reaches nothing of the first person; three sheets
typed in, Esc then a press outside: asked, kept, nothing lost. Round 5 returned: R1, three typed sheets, Back five times
in a row, open with every letter each time, then Close it and one more Back; R1b, two Backs at once on a typed sheet;
R2, two Backs 0, 100, 200 and 400 ms apart on an empty sheet; R2b, a screen chosen under More, then Back; R3, a reload
with a sheet open, then Back; R4, Esc as the browser's own close request five times, on this Chrome and as Chrome 120
to 133 sees the sheet. Node rules in `test_v2_history.js` for the trail and the question, and in
`test_v2_history_back.js` for the round-5-returned rules against a stub history that skips as the Back button does,
each broken once.
