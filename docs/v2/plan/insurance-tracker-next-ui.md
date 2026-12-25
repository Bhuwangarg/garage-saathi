# Insurance and accident claims in Saathi Next (UI, stage 2)

Slug `insurance-tracker-next`. 2026-12-15. Branch `feature/insurance-tracker`. Input: `insurance-tracker-next-ux.md`
(stage 1). Output for stage 3: this file. Its last part (section 11) is the build slices.

**What wins when two documents disagree.** The UX doc's "Decided, 2026-12-15" and "Integrator's rulings"; then the rest of
the UX doc; then `insurance-tracker-owner-answers.md`; then the tracker's and the claim mail's UI and contract; then
`saathi-next-gaps-ui.md` and `saathi-next-error-states.md` for anything a Next sheet does that is not said here.

**Two decisions this file is built on.** The office still opens on People; Insurance is a tab after it. Claims sit under
Money, as one row.

**What was checked, and what was not.** Read: the code in `next/`, and the rules as they now stand in `v2/insure.js` and
`v2/claimrules.js` (both uncommitted, another builder's). Run on this working tree, 2026-12-15: `test_next_caps.js` 3
failures, `test_next_owner.js` 1 failure, `test_next_frame.js` none. Run on the stylesheet in section 1.4:
`scripts/check-floor.py` passes it, and goes red when a `color-mix()` line is added. **Nothing here has been drawn in a
browser, and no time has been measured.** The two design skills the agent definition names (`emil-design-eng`, `awwwards`)
are not installed in this session and were not used.

---

## 1. The look: what is reused, what is new

Nothing here is a new look. Every sheet is a `Kit.sheet`, every list a `Kit.group` of `Kit.row`, every button a `Kit.button`.

### 1.1 Tokens

All from `next/tokens.css`. **No new token.** Spacing is in px from the set the kit uses (2, 4, 6, 8, 10, 12, 14, 16, 22).

| Kind | Tokens used here |
|---|---|
| Surface | `--bg`, `--surface`, `--fill` |
| Ink | `--ink`, `--text-2`, `--text-4` (disabled) |
| Action | `--action`, `--on-action` (through `Kit.button` only), `--action` for a tick box |
| Lines | `--hairline`, `--border-card` |
| State, as text of 12 px | `--age-warn`, `--age-old`. Not `--amber`: on `--bg` it is 3.5:1, and `--age-warn` is 5.0:1 (worked out from the token values) |
| State, through the kit | dots and badges: red, amber, green, grey |
| Type | `--fs-11`, `--fs-12`, `--fs-13`, `--fs-15`, `--fs-16`, `--fs-19`, `--fs-20`; the kit's own sizes elsewhere |
| Radius, shadow | `--r-10`, `--r-12`, `--r-20`, `--sh-card` |
| Motion | none added. The kit's `--d-*` and `--e-*` through its own parts |

### 1.2 Icons

All exist in `next/icons.js`: `shield`, `doc`, `warning`, `clock`, `check-circle`, `camera`, `cloud-off`, `lock`, `search`,
`bus`, `plus`, `chevron`, `close`, `back`. **None is added.** No state is told by colour alone: every dot and badge has words beside it.

### 1.3 Existing classes reused by name

`sh-stack`, `sh-err`, `sh-fact`, `sh-wrap` (`sheets.css`); `gp-kv` (`passes.css`, the label and value list); `n4-card`
(`owner.css`); `me-text` (`counter.css`, long text); `fl-thumbs`, `fl-thumb`, `fl-add`, `fl-icard`, `fl-iname`, `fl-iwhat`,
`fl-ibtns`, `fl-ib` (`floor.css`: photo grid, and the card with two buttons); `k-vh` (hidden file input). Do not copy them
under a new name.

### 1.4 New CSS: one file, `next/sheets/insurance.css`

New only where the kit has nothing: a strip of counts, two fields side by side, a native select, a warning line, the walk's
bus card, a tick row for an attachment, the mail text. Both prefixes live in this one file, so no slice but the foundation
(section 11) touches a stylesheet. Copy it as it stands.

```css
/* Saathi Next -- insurance policies and accident claims. Prefixes: in- (policies), cl- (claims). Colours only as tokens.
   Everything else on these sheets is the kit's (k-), the shared sheet pieces (sh-, gp-kv), or an owner-screen card (n4-card). */

/* five counts, or a claim's three totals, in one strip */
.in-counts { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); margin-bottom: 12px; background-color: var(--surface); border: 1px solid var(--border-card); border-radius: var(--r-20); box-shadow: var(--sh-card); overflow: hidden; }
.in-counts-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.in-count { display: flex; flex-direction: column; align-items: center; gap: 2px; min-height: 60px; padding: 10px 2px 8px; text-align: center; color: var(--ink); }
.in-count + .in-count { border-left: 1px solid var(--hairline); }
.in-count-n { font-size: var(--fs-19); line-height: 22px; font-weight: 600; font-variant-numeric: tabular-nums; }
.in-counts-3 .in-count-n { font-size: var(--fs-16); }
.in-count-l { font-size: var(--fs-11); line-height: 14px; font-weight: 500; color: var(--text-2); }
button.in-count:active { opacity: 0.6; }
.in-counts :focus-visible { outline-offset: -2px; }

/* form pieces the kit has no component for */
.in-two { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); background-color: var(--surface); }
.in-two > .k-field + .k-field { border-top: 0; border-left: 1px solid var(--hairline); }
.k-field + .in-two, .in-two + .k-field, .in-two + .in-two, .k-row + .in-two { border-top: 1px solid var(--hairline); }
.in-sel { display: block; width: 100%; height: 24px; padding: 0; border: 0; background-color: transparent; color: var(--ink); font-family: inherit; font-size: var(--fs-15); line-height: 20px; }
.in-sel:disabled { color: var(--text-4); opacity: 1; }
.in-form .k-field:focus-within, .in-file:focus-within { outline: 2px solid var(--ink); outline-offset: -2px; }
.in-file { cursor: pointer; }
/* chips that are a form's question, not a filter over a list: a full tap target */
.in-chips .k-chip { min-height: var(--hit); padding: 0 16px; border-radius: var(--r-pill); font-size: var(--fs-13); line-height: 18px; }
.in-warn { display: flex; align-items: flex-start; gap: 6px; margin: 8px 4px 0; font-size: var(--fs-12); line-height: 16px; color: var(--age-warn); }
.in-warn .k-icon { flex-shrink: 0; margin-top: 1px; }
.in-warn-bad { color: var(--age-old); }

/* the walk. The bus card is last in the markup (its Drive link is the last Tab stop) and drawn above the form */
.in-walk { display: flex; flex-direction: column; }
.in-walk > .in-last { order: -2; }
.in-walk > .in-bus { order: -1; }
.in-last { min-height: 20px; margin: 0 4px 10px; font-size: var(--fs-13); line-height: 20px; color: var(--text-2); }
.in-bus { margin-bottom: 14px; padding: 14px 16px; }
.in-bus-r { font-size: var(--fs-20); line-height: 24px; font-weight: 600; letter-spacing: -0.4px; }
.in-bus-l { margin-top: 2px; font-size: var(--fs-13); line-height: 18px; color: var(--text-2); }
.in-drive { display: inline-flex; align-items: center; min-height: var(--hit); margin-bottom: -10px; font-size: var(--fs-13); line-height: 18px; font-weight: 600; color: var(--ink); text-decoration: underline; }

/* facts in a card, and the document */
.in-facts { padding: 14px 16px; }
.in-facts .gp-kv { margin-top: 0; }
.in-doc { display: block; width: 100%; height: 72vh; border: 0; border-radius: var(--r-12); background-color: var(--fill); }
.in-doc-img { height: auto; }

/* the claim */
.cl-att-i { display: inline-flex; align-items: center; justify-content: center; width: 40px; height: 40px; flex-shrink: 0; border-radius: var(--r-10); object-fit: cover; background-color: var(--fill); color: var(--text-2); }
.cl-tick { width: 22px; height: 22px; margin: 0; flex-shrink: 0; accent-color: var(--action); }
.cl-mail { margin: 0; padding: 4px 14px 14px; white-space: pre-wrap; word-break: break-word; font-family: inherit; font-size: var(--fs-13); line-height: 19px; color: var(--ink); }
.cl-more > summary { list-style: none; }
.cl-more > summary::-webkit-details-marker { display: none; }
.cl-send { display: flex; flex-direction: column; align-items: center; max-width: min(calc(100vw - 88px), 480px); }
.cl-send > span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cl-send-b { font-size: var(--fs-12); line-height: 16px; font-weight: 500; }

:lang(hi) .in-warn { line-height: 20px; }
:lang(hi) .in-count-l { line-height: 16px; }
```

### 1.5 Widths

| | What he gets |
|---|---|
| **360 px phone** | A list fills 316 px inside the gutters; so does a sheet's body (22 px each side). Every layout below is for this width first |
| **1024 to 1279 px office PC** | The phone layout in a centred column of at most 600 px (`--phone-max`), tab bar at the bottom. No sidebar, no panes. Sheets are 600 px wide, so a form gets 556 px. Everything works by keyboard. This is today's rule for every office screen, not a new one |
| **1280 px and up** | The desk: sidebar 220, list 400, detail the rest. Reading opens in the detail pane. A form opens over the page as a 600 px sheet (`modal: true`) |

A select, a date box and a file box are the browser's own at every width.

---

## 2. The parts every sheet here shares

### 2.1 The kit learns "this sheet is clean"

In `next/kit.js`, the handle a sheet gets gains two methods, and `Kit.sheet` one.

```
handle.clean()        e.dirty = false. The next `input` inside the sheet makes it dirty again.
                      On a sheet opened with confirmClose too, whose words are then used for the next question.
handle.dirty()        -> true or false
Kit.sheet.depth()     -> how many kit sheets are open now (a dialog is not one)
```

- `close()` keeps its meaning: it never asks. `clean()` is for a sheet that stays open after saving.
- The desk's pane handle (`next/desk.js` `handleFor`) gets the same names, so no caller needs to know where it is:
  `clean()` does nothing, `dirty()` answers false. It also gets `pane: true`.
- Order matters and is already right: the kit's own `input` listener is attached before `onOpen` runs, so a sheet's
  listener that calls `clean()` runs after the kit has set the flag.

Who calls it:

| Sheet | When |
|---|---|
| Fill in policies | After each bus is drawn. After any `input` that leaves number, premium, IDV and document all empty and no off-the-road reason picked. After the last bus |
| The claim, not yet told | After every `input`: the draft keeps itself, so closing never asks. Closing writes a keep that is still waiting. **Not** after a keep that failed: then closing asks |
| Every other form | Never needs it: it closes itself with `close()` after a save |

### 2.2 Two small additions to `next/app.js`

**`App.onData(fn) -> off()`.** Today an open sheet is not told when a sync lands. `draw()` calls every `fn` once it has
drawn. A sheet subscribes in `onOpen` and unsubscribes in `onClose`.

**`App.swap(h, name, args, opts)`.** Opens a sheet from inside a sheet. Needed because the kit's third sheet only replaces
the second's body: it is not wired, and nothing comes back (`next/kit.js` `openSheet`).

1. If `h.pane`, or fewer than two kit sheets are open: `App.sheet(name, args, opts.el)`. Done.
2. Else, if `h.dirty()`, ask with the kit's own words. "Keep editing" stops here.
3. Close `h`, wait 300 ms (the kit takes 270), open the new one in its place.
4. When the new one closes, by any way, wait 300 ms and open again what was there, with the same name and args. If the one
   beneath had itself come through a swap, its own way back is kept.
5. `opts.back === false`: close `h` first whatever the depth, and do not come back.

`App.sheet` writes `name` and `args` on the handle so step 4 has them. The name is a literal at every call, so
`test_next_caps.js` sees the edge (its pattern already matches `swap(h, 'name'`).

### 2.3 Redraw when a sync lands

| Part | On a sync |
|---|---|
| Insurance list, Claims list, Insurers list, Inbox | Drawn again, scroll kept. The search box and what is typed in it stay: only the results below it are replaced |
| One bus's policy, a claim after it was told | Body drawn again, scroll kept |
| A claim not yet told | Only its read-only regions (4.8). Never a field, never the region that has the focus |
| Any form, the walk | **Nothing is redrawn.** The walk's status line and counter are the only parts that change |

- Build the string, compare it with the last one, and touch the page only if it differs.
- **While the walk is open the Insurance list beneath is not drawn at all**, screen or sheet. It notes that it is behind and
  draws once when the walk closes. About 105 rows behind a form on a Core 2 Duo would be felt in every key.
- On the desk, coming back to a sheet runs `onOpen` again on the same handle (`next/desk.js` `showTop`), with the first
  body. So every `onOpen` here draws from the data now and drops its old subscription first.

### 2.4 When a number may be shown

`NextInsurance.number(ctx)` answers the count of running buses with no policy in force (`counts.expired + counts.none` of
`Insure.listOf`), or `null`. It is `null` until `buses`, `policies` and `meta` have each been read, none of the three is in
`Cache.unread()`, there is at least one bus, and `Sync.info().lastSyncAt` is set. `null` draws no number. **A 0 is only ever
drawn from a list that has buses in it.** The answer is kept per (the three row arrays, today's date), so three places
asking in one draw cost one pass.

The tab and the sidebar are drawn before anybody has opened Insurance, and the office starts on People, which reads no
policy: the screen's `count` asks for the three stores itself, once for each copy in memory.

### 2.5 `next/insurewords.js` (global `InsureWords`): codes in, words out

`Insure` and `ClaimRules` answer in codes on purpose. One file turns them into words, so the Inbox, the list and the claim
cannot word the same thing three ways. It draws nothing, reads nothing but its arguments and `S.user`, and decides nothing.

| Function | From | To |
|---|---|---|
| `say(id, vals, n)` | a word id | `W.t(id + 'One')` when `n === 1` and that id exists, else `W.t(id)`; `{n}` filled |
| `date(ms)`, `day('YYYY-MM-DD')`, `time(ms)` | a moment or a day | "14 Mar 2027" in the language shown; `HH:MM` |
| `period(start, expiry)` | two days | `poPeriod`, or `poPeriodTo` without a start |
| `state(st)` | `Insure.stateOf` | `{ line, badge: { text, tone } or null, tone }`. Tones: expired red; none amber; soon amber, red when `urgent`; insured green; off the road and not seen grey |
| `missing(st)` | `st.missing` | `poMissing` with `poMissIns`, `poMissDoc`, `poMissPrem`, or '' |
| `offReason(reason, other)` | `OFF_REASONS` | the word, or what was typed for "other" |
| `formWhy(p)`, `formWarning(w)`, `offWhy(code)` | `Insure.formReason`, `formWarnings`, `offProblem` | the sentence |
| `insurerWhy(p)` | `ClaimRules.insurerProblem` | the sentence, with the address it names |
| `stepWhy(code)` | `ClaimRules.stepProblem` | the sentence |
| `stage(info)` | `ClaimRules.stageInfo` | `{ text, tone }`: ok green, bad red, neutral grey |
| `hours(h)` | `ClaimRules.hours` | "31 hours left", "Less than an hour left", "5 hours late" |
| `refusals(list, buses)` | `Sync.refused()` | section 2.6 |

The codes and their words, so nobody has to guess:

| Code | Word |
|---|---|
| `Insure.stateOf` line: expired, none, soon, insured, off the road | `poSubExpired` (no date `poSubNoExpiry`), `poSubNone`, `poSubSoon` (0 days `poSubToday`), `poSubInsured`, `poSubOff` |
| `Insure.stateOf` badge: the same, then not seen | `poBExpired`, `poBNone`, `poBDays`, `poBInsured`, `poBOff`, `poBNotSeen` |
| Form reasons: `needNumber`, `needExpiry`, `startAfter`, `needRupees`, `noName`, `sameName` | `poNeedNumber`, `poNeedExpiry`, `poStartAfter`, `poNeedRupees`, `meInsNeedName`, `meInsSame` |
| Form warnings: `sameNumber`, `sameAsOld`, `past`, `oddLength` | `poSameNumber`, `poSameAsOld`, `poPast`, `poOddLength` |
| Off the road: `needReason`, `needWhy` | `poOffNeed`, `poOffOtherWhy` |
| Stage: `told`, `number`, `surveyed`, `estimate`, `approved`, `paid` | `pcStateToldShort`, `pcStageNo`, `pcStageSurveyed`, `pcStageEstimate`, `pcStageApproved`, `pcStagePaid` |
| Closed: `settled`, `rejected`, `withdrawn`, `notclaimed` | `pcClosedSettled`, `pcClosedRejected`, `pcClosedWithdrawn`, `pcClosedNot` |
| Step problems: `needSurvey`, `badPhone`, `needEstimate`, `needApproved`, `needPaid`, `badAmount`, `needDate`, `needGarage`, `needWhy` | `pcSurveyNeed`, `pcSurveyPhoneBad`, `pcEstNeed`, `pcApprNeed`, `pcPaidNeed`, `pcAmountBad`, `pcStepNeedDate`, `pcPaidNeedGarage`, `pcNeedWhy` |
| Insurer problems: `noName`, `sameName`, `badMail`, `badCopy`, `badHours` | `meInsNeedName`, `meInsSame`, `meInsBadMail`, `meInsBadCc`, `meInsBadHours` |

### 2.6 "Somebody else changed that policy first"

Today this reaches the person as `stale-unresolved`. What is on the device afterwards differs by who saved
(`v2/sync.js`, the push loop and `reapplyStale`), and the words must not mix the two up:

- **The office.** The server's copy of the bus has taken the place of what he typed. What he now sees **is** what is stored.
- **Owner, supervisor.** The app has already tried twice to put his change on top of the newer copy. His own version is
  **still on the device**, and is what he sees. The stored one comes only when his is thrown away.

In both, "send it again" means nothing.

`InsureWords.refusals(list, buses, role, me)` groups the refused keys by bus and answers
`[{ busId, reg, keys, kind, line, more, reason }]`. A key whose `by` is somebody else (a shared PC) is left out: only its author
can clear it (`Sync.discard`).

| Refused key | Bus | kind | line | more |
|---|---|---|---|---|
| `buses\|<id>`, reason `stale-unresolved`, the office | that id | `changed` | `inRefChanged` | `inRefNow`, unless a `policies` key of the same bus is refused too |
| the same, owner or supervisor | that id | `own` | `inRefChanged` | `inRefOwn` |
| `policies\|po-<id>-<day>`, `policies\|off-<id>`, `policies\|hand-<id>`, the same reason | that id | as the bus's | `inRefChanged` | office: none. Owner, supervisor: `inRefOwn`. This device holds its own copy of that record until it is let go |
| `meta\|garage`, the same reason | none | `insurer` | `inRefIns` | none |
| any of them, any other reason | as above | `plain` | `inRefPlain` | the server's sentence, small, as it came. The owner may need to read it out |

A `buses` key is only counted here when its bus has, or is refused with, a policy. Any other refused record keeps the
wording Profile gives it.

**Where it is said, and what he can press**

| Place | What is drawn |
|---|---|
| **The bus's policy**, first thing in the body | A `fl-icard` with the line and, for `changed`, two buttons: `inRefAgain` (opens the policy form, Renew when there is a policy, Add when there is none) and `inRefLeave`. For `own`, one: `inRefTake`. For `plain`, `inRefLeave`. The last three call `Sync.discard(key)` for each key, then `ctx.load` and redraw; Renew and Correct are right there below |
| **Insurance**, first group under the counts | Head `inRefHead`, one row per bus: registration, the short line, chevron to its policy. The insurer one is a row with no chevron; a tap asks through `Kit.dialog` (body `inRefIns`, ok `inRefLeave`) |
| **The walk**, if the bus is one he has already left | The status line says `inRefChanged`. Nothing stops him. The bus is in the group above when he closes |
| **Profile, "not accepted by the server"** | `pfRefused`: one row for all that was refused of a bus, title `inRefRow` or `inRefInsRow`, sub `inRefShort`. It opens the step every refused change has (`saathi-next-small-rules-ui.md` 6.4): the line and `more` as the reason; `pfOpenIt` opens the policy for who holds `insurance`; no `pfAgain` when somebody else was first, for sending it again cannot work; `pfDropMine` lets go of every key of that bus. (Until 25 Dec: the pills "Fix" and "Discard" on the row, which itself opened the policy) |

- `inRefLeave` and `inRefTake` need a connection: `Sync.discard` takes the row off the device until the next pull brings the
  server's. Offline they are `aria-disabled` with `shOffline` under them. Online, until the row is back, the sheet shows
  `Kit.skeleton(4)`, not "the record is gone". `inRefAgain` works offline; saving clears the refusal by itself.
- Never `Sync.retry` here, never the raw reason as the main line.

### 2.7 States every sheet here has

Only what differs from this table is written again in section 4.

| State | What is drawn |
|---|---|
| Not permitted | `Kit.empty({ icon: 'lock', title: shNoOpen, sub: shAsk })`, no footer. Every sheet function tests its cap first, whoever opened it |
| Loading | Nothing for 150 ms, then `Kit.skeleton(4)`. A sheet opened from a list already has its rows and never shows this |
| The first copy of the records is still arriving (`ctx.arriving`, `next/app.js`) | `Kit.skeleton(4)` and that word as the sub-line, in the list, a bus's policy, the claims, a claim and the insurers; drawn by itself when the copy is here. A bus whose policy has not come reads "No policy recorded", a claim that was told as one that was not, and an insurer added to a list that has not come would take its place (`ClaimRules.writeGarage` refuses that write) |
| Could not read the device | `Kit.error({ title, act: 'inRetry' })`. It wins over loading |
| The record is gone | Policy: `Kit.empty({ icon: 'bus', title: rtBusGone })`. Claim: `pcGone` with `doc`. No footer |
| Offline | Reading: the sheet's sub-line becomes `poAsOf`. Writing: section 4 says which single control is off; the rest works |
| Saving | The primary button's label is `shSaving` and it is `aria-disabled`. The fields stay as they are. A second press does nothing |
| Saved | `Kit.toast` with the sheet's own word. Offline: `shSavedPhone` instead |
| Not saved on the device | `Kit.toast(shNotSaved)`, the button as before, everything typed kept, the sheet still dirty |
| Waiting to be sent | Badge `shNotSent`, grey, in the state card, while `Sync.pendingIds('policies')` or `('claims')` holds the record |
| Refused by the server | 2.6 for a policy. Any other: Profile's list, as today |
| Half-filled | The primary is `aria-disabled` and its hint is **one** reason, the first the rule gives. A press on it shakes it (`Kit.shake`) and puts the cursor in the field the reason is about |

### 2.8 Keyboard

- **Enter** in a one-line text, number, date or time box presses the sheet's primary button, with the same result as a
  click. Not in a `textarea`, a select, a tick box, a file box or a button. Ignored while `ev.isComposing` (Hindi typing) and
  on `ev.repeat`. `preventDefault` always, so a held key cannot save two buses.
- **Escape** closes the top sheet through the kit, which asks when something was typed. While a date picker is open,
  Escape belongs to the browser.
- **Tab** runs in the order drawn and stays in the sheet (the kit's trap). Focus after a close goes back to the row it came from.
- **On open**, a form puts the cursor in the field section 4 names. On a touch screen (`(pointer: coarse)`) it stays on the
  title, as every Next sheet does: a keyboard that jumps up hides the form.
- The ring is the kit's. In a form it is drawn on the whole field (`.in-form`), because the kit's input has none and a date
  or a select with no ring looks dead.

### 2.9 Pressed, disabled, tap size

Pressed: rows, buttons and chips are the kit's. A count dims to 0.6 while held; a photo tile as `fl-add`. Disabled: `aria-disabled`, never
`disabled`, so the reason can still be reached; the one exception is the insurer select offline, which is `disabled` and
has its reason beside it. Rows are at least 48 px high, fields 52, counts 60, footer buttons 52. The kit's
chip is 31 px high, right for a filter and small for an answer: wherever chips are a form's question here, they sit in
`.in-chips`, which makes them 44. Two controls never touch: 8 px or a hairline between them.

---

## 3. Where it lives

| Place | Change | File |
|---|---|---|
| Office, tabs | `office: { home: 'people', tabs: ['people', 'insurance', 'reviews'] }`. Home unchanged. The badge is the screen's `count(ctx)`: the number, or 0 when it is `null`, which draws no badge | `app.js` |
| Desk, sidebar | `{ id: 'insurance', screen: 'insurance', word: 'insurance', icon: 'shield', roles: ['owner','supervisor','office'], caps: ['insurance'], sec: { owner: 'fleet', supervisor: 'fleet', office: 'fleet' }, urgent: true }`, placed right after `people`. `urgent` gives it the dark pill, as the Inbox: here the number is work, where Buses' is a total. `countOf` asks the screen's `count`. The office's list starts with People, so the desk still opens there | `desk.js` |
| Owner's and supervisor's phone, Fleet, Buses | One row in the `busesTop` slot: icon `shield`, title "Insurance", right the number (red above 0), control `fleet-insurance`, opens `insuranceList`. Order 20, under "Where the buses are". Not drawn when `ctx.desk`: the sidebar has it | `screens/insurance.js` |
| Money, and the supervisor's Money segment | One row in the last group, "Insurance claims", sub "3 open claims" or "No open claims", opens `claims`. A `moneyMore` slot entry, cap `logIncident`, order 30. Its title is `null` until a claim has been told or closed, so it is not drawn before | `sheets/claims.js` |
| Money, loading | `NextMoney.body` asks for `claims` when `ctx.can('logIncident')`, **apart from** its own stores: the money total must not wait for a claim | `screens/money.js` |
| Garage setup | One row "Insurers", sub the number of them, opens `insurers` | `sheets/setup.js` |

The office never gets the Claims row: it holds neither `logIncident` nor, in `v2/caps.js` today, `money`.

**Taps.** Counted from these layouts, not in a browser, they are the UX doc's 3.9: renew from the Inbox 2 (row, Save), 4 with
the document; from Insurance at the desk 4, on a phone 5; the next bus 1, or Enter; start the walk 2; send a claim from the
Inbox 2, after logging the accident 2; a claim step from a quiet row 3, from Money 5, the supervisor 6; what the insurer
holds 2, the supervisor 3; not claiming 3 and the reason. A change that adds a press to one of these is a change of UX.

**Names.** One screen: `insurance`. Thirteen sheets: `insuranceList`, `insWalk`, `policy`, `insForm`, `insMark`,
`policyDoc`, `claims`, `claim`, `claimStep`, `claimTold`, `claimNot`, `insurers`, `insurer`. The list's sheet is not called
`insurance`: `test_next_caps.js` keys a screen and a sheet in one table. Over the page at every width (`modal: true`):
`insWalk`, `insForm`, `insMark`, `policyDoc`, `claimStep`, `claimTold`, `claimNot`, `insurer`.

---

## 4. Screens and sheets

Order of the parts in each: what is drawn top to bottom at 360 px; the desk; states that differ from 2.7; keys; redraw;
what it writes. Names in backticks that start with `po`, `pc`, `cs`, `in`, `cl` and so on are word ids; their text is in section 8. "Row" is always `Kit.row`, "group" `Kit.group`, "button" `Kit.button`.

### 4.1 Insurance (`insurance` screen, `insuranceList` sheet)

One function draws both bodies: `NextInsurance.body(el, ctx, frame)`, `frame` = `'screen'`, `'sheet'` or `'desk'`. Data:
`Insure.listOf(read, now)`, once per draw.

**360 px, top to bottom**

| Part | Drawn with | Words, data |
|---|---|---|
| 1. Title | `Kit.header` on the screen (avatar, as People). The sheet's own title in a sheet. Nothing at the desk | `insurance`; sub `poCountBuses`, or `poAsOf` offline |
| 2. Five counts | `.in-counts`, five `button.in-count` with `data-act="inJump"`, `data-args=<section>` and an `aria-label` of label and number. A count of 0 is a `span`: nothing to jump to. 63 px a cell | `poCExpired`, `poBNone`, `inSoon`, `poCInsured`, `poBOff` |
| 3. Saves refused | group, head `inRefHead`, at most 5 rows then a `shMore` row (2.6) | |
| 4. Fill in | button, primary, icon `plus`, control `ins-fill`. Not drawn at 0 | `poFillN`, n = `Insure.walkList(read, now).length` |
| 5. Running, not in the list | Only for `addBus`, only when `unlisted` is not empty. Group with head `inUnlisted`; a row per registration, right `inAdd` (tone `blue`), opens `busAdd` with `{ reg }`. First 3, then `shMore` | |
| 6. Not checked | `p.k-foot`, only when `checked` is false | `poNotChecked` |
| 7. Search | `Kit.search({ id: 'in-q' })`. Filters on registration, spaces and dashes ignored. Sections with no hit are left out | `poSearch` |
| 8. Sections | One group per section of `listOf`, in its order, `id="in-s-<key>"` on the wrapper | Heads `poSecExpired`, `poSecNone`, `poSecSoon`, `poSecInsured`, `poSecOff`; `poSecNotSeen` is last and in no count |

**A bus row.** `dot` = the tone; title the registration; sub `InsureWords.state(st).line`, then each of these that is true,
joined with " · ": `poInHand`, `poDetailsMissing`, `poDocSending`. The sub wraps (`sh-wrap` on the group): at 316 px two
facts are two lines. Right: for "soon" only, a badge `poBDays` in the state's tone. Chevron. `data-act="inBus"`,
`data-args=<busId>`, opens `policy`.

More than 200 rows in a section: 200, then one `shMore` row that draws the rest.

**Jump.** `scrollIntoView({ block: 'start' })`, no smooth scroll; focus goes to the section's `h2` (`tabindex="-1"`).

**Desk, list pane 400 px.** Parts 2 to 8 in the pane, no header (the sidebar names it). Desk rows are 62 px with one line of
sub (`next/desk.css`), so the sub there is the state line and only the **first** of the other facts; the policy beside it
has them all. Counts are 73 px wide. A press on a row opens the policy in the pane and marks the row. Up, Down and Enter
are the desk's own list keys.

**States.** Loading: counts strip with "-" in each cell, then `Kit.skeleton(6)`; never a 0. Could not read: `poReadFail`.
No bus on the device after a pull: `Kit.empty({ icon: 'bus', title: poEmpty })`. No match: `poNoMatch`. All insured:
part 4 is simply absent and the first three sections are too; no congratulation is drawn.

**Keys.** Tab order: counts, Fill in, unlisted rows, search, rows. "/" focuses the search at the desk, as elsewhere.

**Redraw.** Parts 2 to 6 and 8 each compared and replaced on their own; the search box never. Not at all while the walk is open.

### 4.2 Fill in policies (`insWalk`)

`modal: true`, `detent: 'large'`, title `poFill`, sub `poWalkN` (the counter, `aria-live="polite"`).

**360 px, top to bottom**

| Part | Drawn with |
|---|---|
| 1. Status line | `p.in-last`, `aria-live="polite"`, height kept when empty so nothing jumps. One of `poSavedLine`, `poSkippedLine`, `poOffLine`, `poPassed`, `poPassedAnon`, `inRefChanged`; then `poDocsUp` while a document is going |
| 2. The bus | `.n4-card.in-bus`: registration `.in-bus-r`; `.in-bus-l` lines: make or `poNoMake`; `poSeated` or `poNobody`; `poLast` or `poNever`; `a.in-drive` `poDrive` (`target="_blank" rel="noopener"`) or `poNoDrive`. In the markup the card comes **last** and `.in-walk` draws it above the form, so its Drive link is the last Tab stop and an Enter there cannot lose his place |
| 3. The form | 4.4, mode `walk` |
| 4. Off the road | group with one row, icon `bus`, title `poOffBtn`. A press opens the panel in place: `Kit.chips` in `.in-chips` with the five reasons, the box `poOffOtherWhy` when "Other" is picked, two buttons `poOffSaveNext` (primary) and `poOffCancel` (secondary). While it is open the form above is `hidden` and the footer is not drawn |
| 5. Stop | group with one row, title `poStop`, icon `close`. The same as Escape |
| Footer | `poSkip` (secondary) and `poSaveNext` (primary, control `ins-walk-save`) side by side (`k-n2`), then the one reason as hint |

The parts sit in one `div.in-walk` (1.4).

**Desk.** The same sheet over the page, 600 px wide. The list behind keeps its place and is not redrawn.
**1024 to 1279 px.** The same.

**One bus to the next.** Save: `Insure.save({ mode: 'add' or 'renew', busId, vals })`, then straight on; nothing waits for the
network. The next bus is **read from the device again** first (`Insure.load`): if somebody filled it meanwhile it is
passed over and the status line says who. Carried to the next: insurer, cover, start, expiry. Never number, premium, IDV
or document. Skip once puts the bus at the end, twice leaves it. The sheet body is replaced in place (the sheet does not
play its entry again), scroll to top, then `h.clean()`, then focus.

**Focus on each bus.** The number, if an insurer was carried; else the insurer; offline the number. On a touch screen: the
sheet's title, once, when it opens; afterwards focus is left on nothing (`blur`) so the keyboard closes.

**Keys for a whole bus.** Number, Tab, Starts, Tab, Runs out, Tab, Premium, Tab, IDV, Enter. Enter in any of those saves.
Tab order: insurer, (new insurer), number, starts, runs out, premium, IDV, cover, attach, clear carried, off the road, stop,
skip, save, Drive link.

**Leaving.** `confirmClose` = `poLeaveAsk`, `poLeaveYes`, `poLeaveNo`. It asks only when this bus's number, premium, IDV or
document, or an off-the-road reason, has been touched (2.1).

**End.** Body replaced by `Kit.empty({ icon: 'check-circle', title: poWalkDone, sub: poWalkTally })`; footer: `poWalkAgain`
(secondary, only when some were skipped) and `inBackList` (primary), which has the focus. Nothing to do at all:
`poWalkNone` with the same button. `h.clean()`.

**States.** The device would not write: `shNotSaved` toast, the same bus stays, everything typed kept. A document that failed
after he moved on: `poDocFailedLater` as a toast, by registration. Offline: insurer select off; the rest as normal.

**Redraw on a sync.** Nothing but part 1 and the counter.

### 4.3 One bus's policy (`policy`)

Args `{ busId }`. Title the registration, sub `insurance`. `detent: 'large'`. At the desk it opens in the pane.
Data: `Insure.load(busId)`, then `Insure.stateOf`.

**360 px, top to bottom**

| Part | Drawn with |
|---|---|
| 1. A refused save | `fl-icard` (2.6) |
| 2. State | `Kit.hero`. Expired: label `poBExpired`, value the expiry date, sub `inDaysAgo`, red. Soon: label `poExpiry`, value the date, sub `poBDays` or `poSubToday`, amber (red when urgent). Insured: label `inInsuredTo`, value the date, sub `poBDays`. None: label `insurance`, value `poBNone`, sub `poSubNone`. Off the road: label `poBOff`, value the reason, sub `inMarkedBy`. Not seen: a grey badge `poBNotSeen` in `aside`, on top of any of these |
| 3. In hand | group, one row, icon `clock` amber, title `poInHandLine`, sub the note; right a `k-link` button `poHandClear` |
| 4. Old app's date | When `st.oldAppDates`: `p.in-warn` with `poOldAppWhy`, and a row `poOldAppFix` (opens `insForm` mode `correct`) |
| 5. Policy in force | head `poInForce`; `.n4-card.in-facts` with a `dl.gp-kv`: `poInsurer`, `poNumber`, `poPeriodH`, `poPremium`, `poIdv`, `poCover`, `poEnteredBy` (`poByOn`). A fact that is not known has no line. Then `p.in-warn` `poMissing` when something is missing. Badge `shNotSent` in the head while it waits |
| 6. Document | group head `poDoc`, one row: sent `poDocOpen` (icon `doc`, chevron, opens `policyDoc`); sending `poDocSending`; failed or too big `poDocNotSent`, red, with `poDocAgain`; none `poDocAttach`, sub `poDocNone`. Attaching here is a `label.k-row.in-file` with a hidden file box; it calls `Insure.attachDoc` at once. No number yet (`Insure.canAttach` false): the row is off and its sub is `poDocNeedsNumber`, wrapped. No policy at all: no such group, for `poAdd` takes the document with it |
| 7. Actions | group: `poCorrect` (only with a policy), `poHandMark` (only when it is expired or soon, and not yet in hand), `poOffBtn`. Each with a chevron. Off the road: none of these |
| 8. Earlier policies | group head `poEarlier`; a row each: title the number or `poNoNumber`, sub the period, badge `poRemoved` grey when removed; with a document it opens it. 10, then `shMore` |
| Footer | One primary, control `ins-renew`: `poRenew` with a policy; `poAdd` without; `poBackOn` when off the road (writes at once, toast `poBackOnDone`) |

Opens: `poRenew` and `poAdd` open `insForm` through `App.swap`; `poHandMark` and `poOffBtn` open `insMark`; documents open `policyDoc`.

**Desk.** The facts list at 600 px and up in the pane keeps 40/60 columns; no second column is made. "Back" above the title
is the desk's own.

**States.** Half-filled (an expiry and no number): part 2 is right, part 5 shows `poNoNumber`, footer `poRenew`, and `poCorrect`
is where the number goes. Offline: everything works; a document waits.

**Keys.** No field here, so Enter is the button that has the focus. On open: the title.

**Redraw.** Whole body on a sync, scroll kept, unless the file chooser is open.

**Writes.** `Insure.attachDoc`, `clearInHand`, `backOn`. After each: `ctx.load(['policies'])`, `ctx.redraw()`.

### 4.4 The policy form (`insForm`; the same form inside `insWalk`)

Args `{ busId, mode }`, mode `renew`, `add`, `correct`. `modal: true`, `detent: 'large'`. Title `poRenewTitle`, `poAddTitle`,
`poCorrectTitle`. Start values: `Insure.valuesFor(mode, st, garage, online, preset)`. `mode: 'add'` is the answer when a
"renew" arrives for a bus with no policy.

One wrapper `div.in-form`, one `Kit.group` with these rows, in this order:

| # | Field | Drawn with | Notes |
|---|---|---|---|
| 1 | `poInsurer` | `.k-field.sh-stack` with `select.in-sel#in-ins` | Options: `poInsNotKnown`, the insurers by name, and `poInsNew` only if `Insure.mayAddInsurer()`. Offline: `disabled`, and `shOffline` as `sh-fact` under it |
| 2 | `poInsNewName` | `Kit.field` stack, `maxlength 60` | Only after "A new insurer" |
| 3 | `poNumber` | `Kit.field` stack, `autocap: 'characters'`, `maxlength 60` | |
| 4 | `poStart`, `poExpiry` | `.in-two` of two `Kit.field` stack, `type: 'date'` | In renew: start the day after the old expiry, expiry a year on |
| 5 | `poPremium`, `poIdv` | `.in-two`, `inputmode: 'numeric'` | Shown with Indian commas after leaving the field; digits only inside it |
| 6 | `poCover` | `.in-sel#in-cover` | `poCoverNK`, `poCoverComp`, `poCoverTP` |
| 7 | `poDoc` | `label.k-row.in-file`, title `poDocAttach`, file box `accept="image/*,application/pdf"` | On a touch screen a second row `poDocPhoto` with `accept="image/*" capture="environment"`. Once chosen: one row with `poDocName`, sub `poDocSending` or `shNotSent`, right a button `poDocRemove`. Too big: `poDocBig`, red. Unreadable: `inDocUnread`, red. The file goes through `Insure.takeDoc(file, { onState, shrink: NextJob.shrink })`; `onState` redraws this row only |

Below the group, in this order, each only when true: last year's figures `inWas`, `inWasPrem` or `inWasIdv` (renew only, as a
`k-foot`: read, never filled in); `poRenewHint` (renew, until a date is changed); in the walk `poCarriedHint` with a
`k-link` `poCarriedClear`; then every warning of `Insure.formWarnings` as `p.in-warn` with the `warning` icon. A warning never
stops a save.

**Footer.** One primary, control `ins-save`: `poRenewSave` in renew, `poSave` otherwise. Hint: the first reason of
`Insure.formReason`, in this order of fields, or nothing.

**Desk and 1024 to 1279 px.** Same order, 556 px wide. No two-column form beyond the two pairs: Tab order stays one line down.

**Saving.** `Insure.save(...)`. Then `ctx.load(['buses','policies','meta'])`, toast `poRenewed` or `poCorrected`, `h.close()`,
`ctx.redraw()`. Back to where it was opened from: the Inbox (its row has gone), or the policy with the new state.
`{ ok: false, reason: { code: 'notSaved' } }` is the "not saved on the device" state. Any other code is drawn as a reason.

**A refused save of the form he has open** does not exist: he saved, the sheet closed, and the refusal is told on the policy (2.6).
"Enter it again" opens the form on what is stored **now**, not on what he typed.

**Focus on open.** Renew and Correct: the number. Add: the insurer, or the number when offline.

**States.** The document is being read: its row says `shSaving` and Save is still allowed; `Insure.save` takes the document as it
stands. He can save with no document at all.

### 4.5 In hand, or not on the road (`insMark`)

Args `{ busId, what: 'hand' | 'off' }`. `modal: true`, `detent: 'medium'`, sub the registration.

- **hand.** Title `poHandMark`. One stack field `poHandNote`, placeholder `poHandNotePh`, `maxlength 120`. Primary `poHandMark`,
  control `ins-mark-save`, never disabled: the note is optional. Focus: the note. Enter saves.
- **off.** Title `poOffBtn`. Section head `poOffReason`, `.in-chips` with `Kit.chips` id `inOff`: `poOffSold`, `poOffScrap`, `poOffDup`, `poOffNotOurs`,
  `poOffOther`. "Other" adds a stack field `poOffOtherWhy`, `maxlength 120`, focused. Primary `poOffSave`; hint `poOffNeed` until a
  reason is picked, then `poOffOtherWhy` until it is written (`Insure.offProblem`).

After a save: toast (`poInHand`, or `poOffLine`), close, the policy drawn again. Offline it works.

### 4.6 The policy document (`policyDoc`)

Args `{ busId, policyId }`. `modal: true`, `detent: 'large'`, title `poDocViewTitle`, sub `poDocViewWhat`. Body: an image
(`img.in-doc.in-doc-img`, `referrerpolicy="no-referrer"`, `alt` the title) or, for a PDF, `iframe.in-doc` with
`#toolbar=0&navpanes=0`, `referrerpolicy="no-referrer"` and a `title`. Never a link to the file's address. Offline with the
document only on the server: `Kit.empty({ icon: 'cloud-off', title: shOffline })`. No footer.

### 4.7 Claims (`claims`)

Title `clRow`, sub `csCountOpen` or `csNoOpen`, or `poAsOf` offline. `detent: 'large'`; in the pane at the desk.
The list is v2's (`v2/screens/claims.js`): a claim is in it once told or closed. An accident not yet told is the Inbox's.

| Part | Drawn with |
|---|---|
| 1. Totals over open claims | `.in-counts.in-counts-3`, three spans, `₹` and Indian grouping: `csClaimed`, `csApproved`, `csReceived`. A total with nothing in it is "-", not 0 |
| 2. What they leave out | `k-foot` lines: `csNoAmount` (n open claims have no amount), `csCashless` (went to garages, not in Received) |
| 3. Open | group head `csOpen`, quietest first. Row: title `csRowT`, sub the stage and the amounts (`csAmounts`, only those it has), wrapped; badge `csDaysQuiet`, amber once `ClaimRules.quietItems` lists it, else grey. Opens `claim` |
| 4. Closed | group head `csClosed`, newest first; badge how it closed. 20, then `shMore` |

At the desk the row's sub is one line: stage, then claimed. A total has 105 px at 360 px and is set in `--fs-16`, which by
the digit widths holds "₹99,99,999" (worked out, not drawn); from a crore up the app's own `lakh()` writes it short, as Money
does. States: `csReadFail`; empty `csEmpty` with icon `doc` (only reachable when the
one claim was reopened while it was open). Redraw: whole body. Never drawn for the office (2.7, no permission).

### 4.8 The claim (`claim`)

Args `{ incidentId }`. Title `clTitle`, sub `csRowT` (or the driver's name when there is no bus). `detent: 'large'`, pane at the
desk. `ClaimRules.stateOf` decides which of three bodies.

#### A. Not told yet (`draft`)

Each block is a region `data-cl-r="<name>"`, so it can be replaced alone.

| Region | Drawn with | Fields |
|---|---|---|
| `state` | group, one row, icon `clock`: title the hours (`pcHoursLeft`, `pcUnderHour`, `pcHoursLate`), icon tile red when late, else amber; sub `pcStateDraft`, then `clKept` after the first keep. With no insurer, `attClaimNoIns` as the group's foot | |
| `suggest` | When a suggestion waits: `fl-icard` with `pcSuggestLine`. Owner: two buttons `pcMarkNot` (opens `claimNot` with the reason filled in) and `pcClaimIt` (clears it, toast `pcClaimingIt`). Supervisor, his own: `pcSuggestMine` and `pcSuggestDrop` (toast `pcSuggestDropped`) | |
| `stop` | group head `pcStopTitle`, a row per `ClaimRules.stoppersOf`, icon `warning` amber, title the stop's words, wrapped, sub the fix's own words, chevron when there is one (table below) | |
| `to` | group head `pcTo`. Linked: rows `pcInsurer`, `pcClaimAddress` (none: `pcNotSet`), `pcCopyTo`, the last wrapped; foot `clCopyCompany`; head link `pcChange` (cap `garageSetup`) opens `insurer`. Not linked: `.in-sel#cl-ins` under `pcInsurerPick`, first option `pcInsurerPickPh`; a choice links the policy number for good and the foot says `pcInsurerKept`. Offline the choice is `disabled` with `shOffline` under it | insurer |
| `when` | group head `pcWhen`: `.in-two` `pcDate`, `pcTime`; stack field `pcPlace`, placeholder `pcPlacePh`, 200; foot `pcSrcWhen` until the date or time is changed | date, time, place |
| `what` | group head `pcWhat`, `textarea.me-text#cl-note`, 5 rows, 2,000 characters | what happened |
| `att` | group head `pcAttach`, a `label.k-row` each: `.cl-att-i` picture or `doc` icon, title (`pcAttDamage`, `pcAttPaper`, `pcAttLicFront`, `pcAttLicBack`), sub, `input.cl-tick`. Sub: `pcAttLicWhy`, `pcAttSending`, `pcAttTooBig`. Not held: no tick box; `pcAttNotHeld`, for a licence and for an Insurance paper with no document held. Last row `label.k-row.in-file` `pcAttAdd`, until 12 damage photos. A licence picture is not fetched until it is ticked | ticks, photos |
| `facts` | Two `.n4-card.in-facts` with `gp-kv`, heads `pcBus` and `pcDriver`: `pcReg`, `pcMake`, `pcChassis`, `pcEngine`, `pcPolicy`, then `pcPolicyRuns`; `pcDriverName`, `pcLicNo`, `pcLicExp`, or `pcNoLicence` as `in-warn`; no record of him: `pcNoDriverRec`. A value not held says `pcNotRecorded`. Read only: they are the records' own | |
| `mail` | group head `pcMail`: row `pcSubject`; `details.cl-more` with `pcSeeMail`, `pre.cl-mail`. Waiting `pcMailWait`, offline `pcMailOffline` | |
| `other` | group, two rows: `pcToldBtn` (control `cl-told`, opens `claimTold`), and, unless a suggestion waits, `pcNotClaim` for who holds `notClaim` or `pcSuggest` for who holds only `suggestNotClaim` (opens `claimNot`) | |
| Footer | Above the button: the result of the last Send, or `pcExpiredWhy` (`pcBeginsWhy` when the only policy recorded begins after the accident), as `p.in-warn` (`in-warn-bad` for a failure). Button primary, control `cl-send`: two lines in `.cl-send`: "Send to {insurer}" (`pcSendNoAddress`; `clSendExpired` when the policy had run out or had not begun; `pcSendNoInsurer` with none), then the address in `.cl-send-b`. Hint: the first reason of `ClaimRules.whyNot`, then `pcAskAgain` as a `k-link` when asking again may help | |

**Why Send is off**, from `ClaimRules.whyNot`, one at a time: `noPermission` `pcWhyPerm`; `offline` `pcWhyOffline`; `mailNotSet` `clWhyNoMail`;
`noInsurer` `pcWhyNoInsurer`; `noAddress` `pcStopNoAddress`; `stopped` the stop's own words; `checking` `pcWhyChecking`; `noPreview` `pcWhyNoPreview`
with `pcAskAgain`.

| Stop | Words | Its fix: words, and what it opens |
|---|---|---|
| no bus | `pcStopNoBus` | `pcFixBus`: `Kit.picker`, title `peIncFindBus`, the bus list; kept on the claim |
| no policy recorded | `clStopNoPolicy` | `poAdd`: `insForm` add |
| the policy has no number | `clStopNoNumber` | `poCorrect`: `insForm` correct |
| no insurers at all | `pcStopNoInsurers` | `meInsAdd`: `insurer`, new, with this policy number to link |
| policy linked to none | `pcStopNoInsurer` | no chevron; puts the cursor in the choice below |
| insurer has no address | `pcStopNoAddress` | `pcFixInsurer`: `insurer`, that one |
| photos uploading | `pcStopUploading` | none |
| accident in the future | `pcStopFuture` | none; focus to the date |
| over 12 photos | `pcStopTooMany` | none; scroll to the attachments |

Each fix opens through `App.swap` and returns here with the claim's new state.

**Keeping the draft.** 500 ms after the last change: `ClaimRules.keepDraft`, `ClaimRules.kick()`, `clKept` in `state`.
300 ms later the server is asked for the mail (`Sync.claimPreview`); after 9 s of silence the mail region says
`pcMailWait` still and the reason `pcWhyChecking`. While the server is behind this device (`ClaimRules.serverBehind`)
ask again, at most 5 times, 3 s apart. Closing with a keep pending writes it first and asks nothing (2.1). A keep that fails: toast
`shNotSaved`, and the sheet stays dirty until one succeeds.

**Send.** One press. Write a pending keep, then `Sync.claimSend(incidentId, draft, digest)`. Meanwhile every field is
`aria-disabled`, the button says `pcSending`. The answer is kept per accident for as long as the app is open, so closing and opening
again still shows it. **The device never writes a sent claim itself**: it kicks a sync and the server's record arrives.

| Answer | What he sees |
|---|---|
| Sent | Toast `pcSentToast`; body B as soon as the record is here, `pcStateSent` until then |
| Already sent | Toast `pcAlreadySent`, the same |
| It went, and the server could not save it | State `pcStateWent` red, `pcWent` with the address. **Send, Told and Not claiming are not drawn** |
| No answer | `pcNoAnswer`. Send can be pressed again: the server answers "already sent" if it did go |
| Something changed since the mail was shown | `pcChanged`, the new mail in `mail`, opened |
| Too large | `pcTooBig`, and `pcAttTooBig` on those rows |
| Told another way meanwhile, or the accident deleted | Body B, or `pcGone` |
| Any refusal | Its sentence (section 8.4), draft kept |

**Focus.** On open: the title. After Send: the result line, `tabindex="-1"`. Enter in date, time or place does **not** send: a mail
cannot be taken back, so Enter there only leaves the field. This is the one form where 2.8's Enter rule does not hold.

**Redraw on a sync.** `state`, `stop`, `att` (unless it holds the focus), `facts`, `mail`, the footer. Never `when`, `what`, or `to`
while its select is open. If the stored claim is no longer a draft, the whole body becomes B.

**Photos.** Shrunk to 900 px with `NextJob.shrink`, kept at once on the claim, then `ClaimRules.queuePhoto`. Uploads are read
again every 3 s while any is pending and the sheet is open.

#### B. Told (`sent` or `told`)

| Part | Drawn with |
|---|---|
| State | `Kit.hero`: label `pcStateSent` or `pcStateTold`, value the stage in `InsureWords.stage`'s words, sub the date it was reached, in the stage's tone |
| What went | Sent: `.n4-card.in-facts` with `pcSentBy`, `pcSentAt`, `pcFrom`, `pcToAddr`, `pcCopyTo`, `pcSubject`, `pcAttached` (or `pcAttNone`); foot `clBounce`; `details.cl-more` `clSent` with the body as it went. Told: `pcToldBy`, `pcToldRefIs` |
| What has happened since | group head `pcSince`, five rows, each icon `check-circle` green when filled, `clock` grey when not, sub its facts or `pcNotYet`, chevron, opens `claimStep`: `pcClaimNo`, `pcStepSurvey`, `pcStepEstimate`, `pcStepApproved`, `pcStepPaid`. Under them `pcRepairSoFar` or `pcRepairNone` as foot, with `n4NotComplete` when a card's cost is not complete; `pcShort` as `in-warn` |
| Follow-ups | group head `pcFollow`, head link `clNoteNew` (opens `claimStep` with `note`). Rows newest first: the note wrapped, sub who and when and `pcLookOn`. 10, then `shMore`. Not drawn when empty, except the link |
| Close | group head `pcCloseH`, three rows: `pcSettle` (off with sub `pcSettleNeedPaid` until paid is written; then one press closes it, toast `pcClosedToast`), `pcReject`, `pcWithdraw` (open `claimStep`) |

Facts of a filled step: `pcSurveyDone` or `pcSurveyPlanned` by date, with empty parts left out; `pcAmountOn`; `pcPaidLine` or
`pcCashLine`. The surveyor's phone is a `tel:` link in the row's sub on a phone, and plain text at the desk. No footer.

**Closed.** The hero says how (`pcClosedSettled`, `pcClosedRejected`, `pcClosedWithdrawn`); the steps lose their chevrons; follow-ups
keep the list and lose the link; in place of Close: `pcClosedBy`, the reason, and a row `pcReopen` (`ClaimRules.mayReopen`), toast `pcReopened`.

#### C. Not claimed (`notclaimed`)

Hero `pcClosedNot`, `pcNotClaimLine`, and for who holds `notClaim` only a row `pcReopen`. No Send, no steps.

### 4.9 One step (`claimStep`)

Args `{ incidentId, step }`. `modal: true`, `detent: 'medium'`, title the step's word, sub the registration and claim number. Values
from `ClaimRules.formStart`, checked by `ClaimRules.stepProblem`, first problem as the hint. Control `cl-step-save`.

| step | Fields, in order | Primary |
|---|---|---|
| `claimNo` | `pcClaimNo` stack, 60, placeholder `pcClaimNoPh`. Off until it differs from what is stored | `pcStepSave` |
| `survey` | `pcSurveyName` 80; `pcSurveyPhone` `type="tel"` 15; `pcSurveyDate` | `pcStepSave` |
| `estimate` | `.in-two` `pcEstAmount`, `pcStepDate` | `pcStepSave` |
| `approved` | `.in-two` `pcApprAmount`, `pcStepDate`; `pcApprNote` 200, placeholder `pcApprNotePh` | `pcStepSave` |
| `paid` | `Kit.segmented` `pcPaidUs` / `clCash`. To us: `.in-two` `pcPaidAmount`, `pcStepDate`; `pcPaidRef` 60. Cashless: `pcPaidGarage` 80; `.in-two` `pcPaidCashAmt`, `pcStepDate`. What was typed on one side is kept when switching | `pcStepSave` |
| `note` | `textarea.me-text` `pcFollowWhat`, 500, placeholder `pcFollowPh`; `pcLookAgain` date, from today on | `pcFollowAdd` |
| `reject` | `pcStepDate`; `textarea` `pcRejectWhy`, 300 | `pcRejectSave` |
| `withdraw` | `textarea` `pcWithdrawWhy`, 300, placeholder `pcWithdrawPh` | `pcWithdrawSave` |

Our repair cost is never put in the estimate box. Focus: the first field. After a save: toast (`pcClaimNoSaved`,
`pcStepSaved`, `pcFollowAdded`, `pcClosedToast`), `h.close()`, `ClaimRules.kick()`, the claim drawn again with focus on that row. All
of it works offline.

### 4.10 Told another way (`claimTold`)

Args `{ incidentId }`. `modal: true`, `detent: 'medium'`, title `pcToldBtn`. Section head `pcToldHow`, `.in-chips` with `Kit.chips` id `clHow`: `pcToldPhone`,
`pcToldPortal`, `pcToldAgent`. `pcToldRef` stack, 120, placeholder `pcToldRefPh`. `.in-two` under the head `pcToldWhen`: `pcDate`, `pcTime`, starting at now.
Primary `pcToldSave`, control `cl-told-save`; hint `pcToldNeedHow`, then `pcToldFuture` (`ClaimRules.toldProblem`). Toast `pcToldSaved`. Works offline.
If the claim was sent meanwhile, `saveTold` writes nothing and gives back the claim as it is: it is drawn as sent, with no toast.
`saveNotClaim` (4.11) does the same.

### 4.11 Not claiming (`claimNot`)

Args `{ incidentId, why }`. `modal: true`, `detent: 'medium'`. Who holds `notClaim`: title `pcNotClaim`, primary `pcNotClaimSave`, control
`cl-not-mark`, toast `pcNotClaimed`. Who holds only `suggestNotClaim`: title `pcSuggest`, primary `pcSuggestSave`, control `cl-not-suggest`, toast
`pcSuggested`. One `textarea.me-text`, 300, placeholder `pcNotClaimPh`, filled with the suggested reason when there is one; hint
`pcNeedWhy`. Writes `ClaimRules.saveNotClaim(id, 'mark' | 'suggest', why)`. Focus: the reason. Closes to where he came from.

### 4.12 Insurers (`insurers`) and one insurer (`insurer`)

**`insurers`.** Title `meIns`. Rows: name; sub `meInsRowSub`, or `meInsNoMail` in amber; chevron. Empty: `Kit.empty({ icon: 'shield', title: meInsNone })`.
Footer: primary `meInsAdd`, control `insurers-add`.

**`insurer`.** Args `{ id }`, or `{ id: null, linkNumber }` for a new one. `modal: true`, `detent: 'large'`. Title the name, or `meInsAdd`.
One group: `meInsName` stack 60, placeholder `meInsNamePh`; `meInsMail` stack `type="email"` `inputmode="email"`; `meInsCc` stack, foot `meInsCcHint`;
`meInsHours` `inputmode="numeric"`, foot `meInsHoursHint`. Then, for an existing one, group `meInsPolicies`: number, bus or `meInsPolicyNoBus`; 10, then
`shMore`; read only. Last, a plain red row `meInsRemove`: `Kit.dialog({ danger: true })` with `meInsRemoveAsk` or `meInsRemoveAskNone`, ok `meInsRemoveYes`.
Footer: primary `meInsSave`, control `insurer-save`, hint the first of `ClaimRules.insurerProblem`. Toast `meInsSaved`, `meInsRemoved`.

**Offline.** Both can be read. Save, Remove and Add are off with `shOffline`: this is one shared record, and two copies of it would
overwrite each other (UX 6). **No permission**, and the office: lock. If the device holds the office's copy of the garage record,
`ClaimRules.writeGarage` refuses, and the sheet says `shNotSaved`.

### 4.13 Inbox, and the three rows on Today

Four kinds join `next/screens/inbox.js` after `oldBill`: `claim`, `insurance`, `quietClaim`, `notClaim`. Bands, order and words are v2's
(`v2/screens/attention.js` KINDS 12 to 15), and the rows are drawn by the Inbox's own `row(kind, o)`. `band` becomes a function of
the item where v2's is (`claim`: late is 1, else 3; `insurance`: expired 1, else 4).

| Kind | Title | Sub | A press opens |
|---|---|---|---|
| `claim` | `attClaimT`, `attClaimTNoBus` | `attClaimLate` or `attClaimLeft` (insurer unknown: `attClaimInsurerFirst` or `attClaimTheInsurer`), then `attClaimNoIns` | `claim` |
| `insurance`, one bus | registration and `insurance` | `attInsExpired`, `attInsToday`, `attInsSoon` or `poSubNoExpiry`, then `attInsHand` | `insForm` renew |
| `insurance`, the counted row | `attInsNoneT` | `attInsNoneWhy`, `attInsNoneA`, `attInsNoneB` | `insWalk` |
| `quietClaim` | `attClaimQuiet`, `attClaimLook`; no claim number yet: `attClaimQuietNoNo`, `attClaimLookNoNo` | `attClaimQuietWhy`, or `attClaimLookNote` | `claim` |
| `notClaim` | `attClaimSuggest` | `attClaimSuggestWhy` | `claim` |

- The press handler looks at the kind first and calls `ctx.open('insForm' ...)` and so on with literal names; every other
  kind opens `inboxItem` as today. The same function serves Today's three rows (`NextInbox.openItem(ctx, item, el)`).
- `busPaperRows` skips the insurance paper. Both facts come from one rule, so a bus is never in the Inbox twice.
- A kind whose rows are not read yet is left out, and the Inbox's "still loading" line shows as it does now.
- The office has no Inbox and gets none.

### 4.14 Bus sheet, `busPaper`, and the Buses badge (changed)

- **Bus sheet, paper rows.** Five rows as today. Insurance: title its word, sub `InsureWords.state(st).line`, `dot` its tone,
  opens `policy` for who holds `insurance`, else not pressable. The other four unchanged.
- **`busPaper` with `kind: 'insurance'`**, whoever calls it: for who holds `insurance`, `ctx.open('policy', { busId })` and returns `null`
  (as `incidentSpec` does when it picks a person first); else the lock state. No photo box, no Remove, no date box. The other four kinds are untouched.
- **Badge on a Buses row.** The most urgent of the five as today, but Insurance is judged by `Insure.stateOf`: no badge from it when
  the bus is off the road or not seen in 30 days.
- **Add a bus** (`busAdd`) takes `{ reg }` and starts the field with it. Nothing else changes; the sheet is then dirty only if he types.

### 4.15 Log an incident (`incident`, changed)

Additions to the sheet that exists, in this order: kind (as today), **bus**, cost, what happened, **photos**.

- **Bus.** group head `peIncBus`, `.in-chips` with `Kit.chips` id `crBus`: `peIncBusSeat` (picked, when he has a seat), `peIncBusOther`, `peIncFindBus`. The third opens
  `Kit.picker` with the bus list, searchable; the chip then carries that registration. No seat: nothing is picked and `busId` is
  `null`, which is what "Not this bus" saves.
- **Photos.** group head `peIncPhotos`, `.fl-thumbs` grid, last tile `.fl-add` with the camera, `aria-label` `crIncPhotoN`, up to 6. Shrunk to
  900 px with `NextJob.shrink`. A tap on a picture removes it through `Kit.dialog`.
- **Saving.** `incidentRecord` gains `busId` and `photos`. Each photo is marked as this device's in the same write
  (`Sync.markTaken`), then queued (`Sync.queuePhoto('incidents', id, 'photos', p)`), as v2 does.
- **After an Accident**, for who holds `logIncident`, the same sheet's body becomes a `Kit.empty` with `check-circle` and `pcAccidentSaved`; footer
  `pcNotNow` (secondary, closes) and `pcPrepare` (primary, `App.swap(h, 'claim', { incidentId }, { back: false })`). `h.clean()` first. Any other
  kind closes with `crIncLogged`, as today.
- Offline: all of it works. Sub-line of the claim then says the accident has not reached the server (`pcFailNotYet`) if he sends.

### 4.16 Garage setup and Profile (changed)

- **`garageSetup`.** One row "Insurers" (`meIns`), sub the number of insurers, chevron, opens `insurers`. Above the Save button.
- **Profile, refused records.** Section 2.6's last table row.

---

## 5. Who may, and the control each declares

`App.screen` / `App.defineSheet` third argument, `{ cap: { id, where } }`. `where` is `'screen'` or `'sheet:<name>'`.

| Screen or sheet | cap: control id |
|---|---|
| `insurance` (screen) | `insurance`: `ins-fill` |
| `insuranceList` | `insurance`: `ins-list-fill` |
| `insWalk` | `insurance`: `ins-walk-save` |
| `policy` | `insurance`: `ins-renew` |
| `insForm` | `insurance`: `ins-save` |
| `insMark` | `insurance`: `ins-mark-save` |
| `policyDoc` | `insurance`: `ins-doc` (on the viewer) |
| `claims` | `logIncident`: `cl-row` |
| `claim` | `sendClaim`: `cl-send`; `logIncident`: `cl-told` |
| `claimStep` | `logIncident`: `cl-step-save` |
| `claimTold` | `logIncident`: `cl-told-save` |
| `claimNot` | `notClaim`: `cl-not-mark`; `suggestNotClaim`: `cl-not-suggest` |
| `insurers` | `garageSetup`: `insurers-add` |
| `insurer` | `garageSetup`: `insurer-save` |

The ways in the static test follows: office to `insurance` (its tab) to everything policy; owner and supervisor to
`insuranceList` by the `busesTop` slot's `sheet:`; to `claims` by the `moneyMore` slot's; to `claim`, `insForm` and `insWalk` by
the Inbox's literal `ctx.open(...)`; to `claimNot` and `claimStep` by `App.swap(h, '...')` in `claim`; to `insurers` by the setup row.
Nothing is added to ALLOWLIST, and the owner's `suggestNotClaim` is covered by the sheet he marks it on.

Every sheet function tests its cap first and draws the lock if it is missing; every act that writes tests it again. The
server is the one that decides; this only keeps the app from offering what would be refused.

---

## 6. Motion

Nothing new moves. Every sheet, dialog, toast, shake and press is the kit's, transform and opacity only, with the kit's
tokens, and the kit's `prefers-reduced-motion` rule.

| What | Why | Property, time, easing |
|---|---|---|
| A sheet opens, closes | It came from there, it went back | the kit: `transform`, `--d-sheet` / `--d-exit`, `--e-sheet` / `--e-out` |
| Save pressed while it is off | It cannot, and here is why | `Kit.shake`, `--d-shake` |
| The next bus in the walk | **No movement.** It happens up to 76 times in a row; the registration and the counter change | none |
| A jump to a section; a region drawn again | **No movement** | none |

---

## 7. Hindi

Set in the same boxes. Text goes 2 px taller in line (`:lang(hi)` rules in 1.4 and the kit's own). **Check on a real Hindi
phone, at 360 px:** the five count labels in 63 px cells; the two-button footer of the walk (it may need one column, as
`passes.css` does for the pass: allowed); chips, which scroll sideways rather than wrap. All Hindi in section 8 is a draft
for Bhuwan or the office to read before release. IDV, PDF and MB stay in Latin letters.

---

## 8. Words

Registered with `W.register`, each in the file named. `<id>` is the form for many, `<id>One` for one. An id carried from v2 keeps
v2's text exactly: changed text means a new id (`in`, `cl`). Two files may register the same id with the same text; a different
text throws at load, which is the tripwire. The long dash and the middle dot in v2's words stay as they are.

### 8.1 `next/insurewords.js`

| id | English | Hindi (draft) |
|---|---|---|
| `poBExpired` | Expired | खत्म |
| `poBDays` | {n} days | {n} दिन |
| `poBDaysOne` | 1 day | {n} दिन |
| `poBInsured` | Insured | बीमा है |
| `poBNone` | None | नहीं |
| `poBOff` | Off road | सड़क से बाहर |
| `poBNotSeen` | Not seen | नहीं दिखी |
| `poSubExpired` | Expired {date}, {n} days ago | {date} को खत्म, {n} दिन पहले |
| `poSubExpiredOne` | Expired {date}, 1 day ago | {date} को खत्म, {n} दिन पहले |
| `poSubNoExpiry` | Run-out date not recorded | खत्म होने की तारीख़ दर्ज नहीं |
| `poSubNone` | No policy recorded | कोई पॉलिसी दर्ज नहीं |
| `poSubSoon` | Runs out {date}, in {n} days | {date} को खत्म, {n} दिन में |
| `poSubSoonOne` | Runs out {date}, in 1 day | {date} को खत्म, {n} दिन में |
| `poSubToday` | Runs out today | आज खत्म |
| `poSubInsured` | Insured to {date} | {date} तक बीमा |
| `poSubOff` | Not on the road: {reason} | सड़क पर नहीं: {reason} |
| `poInHand` | In hand: {name}, since {date} | काम चालू: {name}, {date} से |
| `poDetailsMissing` | Details missing | जानकारी अधूरी |
| `poDocSending` | Document still uploading | कागज़ अभी अपलोड हो रहा है |
| `poMissing` | Missing: {list}. | अधूरा: {list}। |
| `poMissIns` | insurer | बीमा कंपनी |
| `poMissDoc` | document | कागज़ |
| `poMissPrem` | premium | प्रीमियम |
| `poPeriod` | {start} to {expiry} | {start} से {expiry} तक |
| `poPeriodTo` | to {expiry} | {expiry} तक |
| `poNoNumber` | (no number) | (नंबर नहीं) |
| `poOffSold` | Sold | बिक गई |
| `poOffScrap` | Scrapped | कबाड़ हो गई |
| `poOffDup` | Duplicate record | दोहरा रिकॉर्ड |
| `poOffNotOurs` | Not ours | हमारी नहीं |
| `poOffOther` | Other | और कुछ |
| `poOffNeed` | Choose why. | कारण चुनिए। |
| `poOffOtherWhy` | Say why | कारण लिखिए |
| `poNeedNumber` | Type the policy number. | पॉलिसी नंबर लिखिए। |
| `poNeedExpiry` | A policy needs the date it runs out. | पॉलिसी के खत्म होने की तारीख़ डालिए। |
| `poStartAfter` | It cannot start after it runs out. | यह खत्म होने के बाद शुरू नहीं हो सकती। |
| `poNeedRupees` | Write the amount in whole rupees. | रकम पूरे रुपयों में लिखिए। |
| `poSameNumber` | This number is also on {reg}. Save it if one policy covers both. | यह नंबर {reg} पर भी है। अगर एक पॉलिसी दोनों बसों की है तो सेव कीजिए। |
| `poSameAsOld` | This is the old policy's number. A renewal usually has a new one. Check it. | यह पुरानी पॉलिसी का नंबर है। रिन्यू पर आमतौर पर नया नंबर मिलता है। जाँचिए। |
| `poPast` | This policy has already run out. The bus will still show as expired. | यह पॉलिसी पहले ही खत्म हो चुकी है। बस अब भी खत्म दिखेगी। |
| `poOddLength` | That is {n} days of cover. Check the dates. | यह {n} दिन का कवर है। तारीख़ें जाँचिए। |
| `pcHoursLeft` | {n} hours left | {n} घंटे बाकी |
| `pcHoursLeftOne` | 1 hour left | {n} घंटे बाकी |
| `pcUnderHour` | Less than an hour left | एक घंटे से कम बाकी |
| `pcHoursLate` | {n} hours late | {n} घंटे देर |
| `pcHoursLateOne` | 1 hour late | {n} घंटे देर |
| `pcStateToldShort` | Told | बताया |
| `pcStageNo` | Claim number in | क्लेम नंबर मिला |
| `pcStageSurveyed` | Surveyed | सर्वे हुआ |
| `pcStageEstimate` | Estimate sent | एस्टीमेट भेजा |
| `pcStageApproved` | Approved | मंज़ूर |
| `pcStagePaid` | Paid | भुगतान हुआ |
| `pcClosedSettled` | Settled {date} | निपटा {date} |
| `pcClosedRejected` | Rejected {date} | नामंज़ूर {date} |
| `pcClosedWithdrawn` | Withdrawn {date} | वापस लिया {date} |
| `pcClosedNot` | Not claimed | क्लेम नहीं किया |
| `pcNotRecorded` | Not recorded | दर्ज नहीं |
| `pcSurveyNeed` | Write the surveyor's name or the survey date. | सर्वेयर का नाम या सर्वे की तारीख़ लिखिए। |
| `pcSurveyPhoneBad` | Write the phone in digits. | फ़ोन अंकों में लिखिए। |
| `pcEstNeed` | Write the amount we claimed. | क्लेम की रकम लिखिए। |
| `pcApprNeed` | Write the approved amount. | मंज़ूर रकम लिखिए। |
| `pcPaidNeed` | Write the amount received. | मिली रकम लिखिए। |
| `pcPaidNeedGarage` | Write which garage. | कौन सा गैराज, लिखिए। |
| `pcAmountBad` | Write the amount in whole rupees. | रकम पूरे रुपयों में लिखिए। |
| `pcStepNeedDate` | Choose the date. | तारीख़ चुनिए। |
| `pcNeedWhy` | Write why. | कारण लिखिए। |
| `meInsNeedName` | Write the insurer's name. | बीमा कंपनी का नाम लिखिए। |
| `meInsSame` | An insurer with this name is already in the list. | इस नाम की बीमा कंपनी पहले से सूची में है। |
| `meInsBadMail` | This does not look like one email address: {mail} | यह एक ईमेल पता नहीं लगता: {mail} |
| `meInsBadCc` | This copy address does not look right: {mail} | यह कॉपी वाला पता सही नहीं लगता: {mail} |
| `meInsBadHours` | Write the hours as a whole number, 1 to 720. | घंटे पूरी संख्या में लिखिए, 1 से 720। |
| `inRefChanged` new | Not saved: somebody else changed {reg}'s policy first. | सेव नहीं हुआ: {reg} की पॉलिसी पहले किसी और ने बदल दी। |
| `inRefNow` new | This is what is stored now. | अब जो सेव है, वह यही है। |
| `inRefPlain` new | Not saved: the server did not accept this change to {reg}. | सेव नहीं हुआ: सर्वर ने {reg} का यह बदलाव नहीं माना। |
| `inRefOwn` new | This device still shows what you entered. | इस डिवाइस पर अभी वही दिख रहा है जो आपने भरा था। |
| `inRefTake` new | Show what is stored | जो सेव है वह दिखाइए |
| `inRefIns` new | The insurer was not saved: somebody else changed the insurers first. Choose it again. | बीमा कंपनी सेव नहीं हुई: पहले किसी और ने बीमा कंपनियाँ बदल दीं। फिर से चुनिए। |
| `inRefAgain` new | Enter it again | फिर से भरिए |
| `inRefLeave` new | Leave it as it is | ऐसे ही रहने दीजिए |
| `inRefHead` new | Not saved ({n}) | सेव नहीं हुआ ({n}) |
| `inRefShort` new | Somebody else changed it first | पहले किसी और ने बदल दिया |
| `inRefRow` new | {reg}'s policy | {reg} की पॉलिसी |
| `inRefInsRow` new | An insurer choice | बीमा कंपनी का चुनाव |

### 8.2 `next/screens/insurance.js` and `next/sheets/insurance.js`

| id | English | Hindi (draft) |
|---|---|---|
| `poCountBuses` | {n} buses | {n} बसें |
| `poCountBusesOne` | 1 bus | {n} बसें |
| `poAsOf` | No connection. Last updated {time}. | कनेक्शन नहीं। आख़िरी अपडेट {time}। |
| `poCExpired` | Expired | खत्म हो चुकी |
| `poCInsured` | Insured | बीमा है |
| `poFillN` | Fill in policies ({n} buses) | पॉलिसियाँ भरें ({n} बसें) |
| `poFillNOne` | Fill in policies (1 bus) | पॉलिसियाँ भरें ({n} बसें) |
| `poSearch` | Search registration | रजिस्ट्रेशन खोजें |
| `poSecExpired` | Expired ({n}) | खत्म हो चुकी ({n}) |
| `poSecNone` | No policy recorded ({n}) | कोई पॉलिसी दर्ज नहीं ({n}) |
| `poSecSoon` | Renew soon ({n}) | जल्दी रिन्यू करें ({n}) |
| `poSecInsured` | Insured ({n}) | बीमा है ({n}) |
| `poSecOff` | Not on the road ({n}) | सड़क पर नहीं ({n}) |
| `poSecNotSeen` | Not seen in 30 days ({n}) | 30 दिन से नहीं दिखीं ({n}) |
| `poNotChecked` | Could not check which buses are running, so every bus is counted. | कौन सी बसें चल रही हैं, यह पता नहीं चल सका, इसलिए हर बस गिनी गई है। |
| `poNoMatch` | Nothing matched {q} | {q} से कुछ नहीं मिला |
| `poEmpty` | No buses yet | अभी कोई बस नहीं |
| `poReadFail` | Could not read the buses on this device. | इस डिवाइस पर बसें नहीं पढ़ सके। |
| `poFill` | Fill in policies | पॉलिसियाँ भरें |
| `poWalkN` | Bus {n} of {m} | बस {n} / {m} |
| `poSavedLine` | Saved {reg}. | {reg} सेव हुई। |
| `poSkippedLine` | Skipped {reg}. | {reg} छोड़ी। |
| `poOffLine` | {reg} marked not on the road. | {reg} सड़क पर नहीं, दर्ज हुआ। |
| `poPassed` | Passed over {reg}: {name} entered it at {time}. | {reg} छोड़ी: {name} ने {time} बजे भर दी। |
| `poPassedAnon` | Passed over {reg}: it was filled in meanwhile. | {reg} छोड़ी: इसे इस बीच भर दिया गया। |
| `poDocsUp` | {n} documents still uploading. You can go on. | {n} कागज़ अभी अपलोड हो रहे हैं। आप आगे बढ़ सकते हैं। |
| `poDocsUpOne` | 1 document still uploading. You can go on. | {n} कागज़ अभी अपलोड हो रहे हैं। आप आगे बढ़ सकते हैं। |
| `poDocFailedLater` | {reg}: the document did not send. Attach it again from its policy. | {reg}: कागज़ नहीं गया। उसकी पॉलिसी से फिर लगाइए। |
| `poNoMake` | Make not recorded | मेक दर्ज नहीं |
| `poSeated` | Seated: {names} | सीट पर: {names} |
| `poNobody` | Nobody seated | कोई सीट पर नहीं |
| `poLast` | Last policy: {number}, ran to {date} | पिछली पॉलिसी: {number}, {date} तक |
| `poNever` | No policy ever recorded | कभी कोई पॉलिसी दर्ज नहीं |
| `poDrive` | Open its Drive folder | इसका ड्राइव फ़ोल्डर खोलें |
| `poNoDrive` | No Drive folder linked. | कोई ड्राइव फ़ोल्डर नहीं जुड़ा। |
| `poSaveNext` | Save and next | सेव करें और अगली |
| `poSkip` | Skip | छोड़िए |
| `poStop` | Stop for now | अभी रुकिए |
| `poOffBtn` | Not on the road | सड़क पर नहीं |
| `poOffReason` | Why | क्यों |
| `poOffSave` | Mark not on the road | सड़क पर नहीं, दर्ज करें |
| `poOffSaveNext` | Mark and next | दर्ज करें और अगली |
| `poOffCancel` | Cancel | रद्द |
| `poLeaveAsk` | Leave {reg} without saving? | {reg} को बिना सेव किए छोड़ें? |
| `poLeaveYes` | Leave | छोड़ दीजिए |
| `poLeaveNo` | Stay | रुकिए |
| `poWalkDone` | Done for now | अभी के लिए हो गया |
| `poWalkTally` | {saved} saved, {skipped} skipped, {off} marked not on the road. | {saved} सेव हुईं, {skipped} छोड़ी गईं, {off} सड़क पर नहीं। |
| `poWalkAgain` | Go through the {n} skipped again | छोड़ी गई {n} बसें फिर से देखिए |
| `poWalkAgainOne` | Go through the 1 skipped again | छोड़ी गई {n} बसें फिर से देखिए |
| `poWalkNone` | Every bus on the road has a policy recorded. | सड़क पर चल रही हर बस की पॉलिसी दर्ज है। |
| `poInsurer` | Insurer | बीमा कंपनी |
| `poInsNotKnown` | Not known yet | अभी पता नहीं |
| `poInsNew` | A new insurer... | नई बीमा कंपनी... |
| `poInsNewName` | New insurer's name | नई बीमा कंपनी का नाम |
| `poNumber` | Policy number | पॉलिसी नंबर |
| `poStart` | Starts | शुरू |
| `poExpiry` | Runs out | खत्म होने की तारीख़ |
| `poPremium` | Premium (₹) | प्रीमियम (₹) |
| `poIdv` | IDV (₹) | IDV (₹) |
| `poCover` | Cover | कवर |
| `poCoverNK` | Not known | पता नहीं |
| `poCoverComp` | Comprehensive (own damage and third party) | कॉम्प्रिहेंसिव (अपना नुकसान और थर्ड पार्टी) |
| `poCoverTP` | Third party only | सिर्फ़ थर्ड पार्टी |
| `poDoc` | Policy document | पॉलिसी का कागज़ |
| `poDocAttach` | Attach the policy (photo or PDF) | पॉलिसी लगाइए (फोटो या PDF) |
| `poDocPhoto` | Take a photo of it | इसकी फोटो लीजिए |
| `poDocName` | {name}, {size} MB | {name}, {size} MB |
| `poDocRemove` | Remove | हटाइए |
| `poDocBig` | Too large to send: {size} MB. The limit is 3 MB. Take a photo of the first page instead. | भेजने के लिए बहुत बड़ा: {size} MB। सीमा 3 MB है। इसकी जगह पहले पन्ने की फोटो लीजिए। |
| `poCarriedHint` | Insurer, cover and dates are from {reg}. Check them against this bus's policy. | बीमा कंपनी, कवर और तारीख़ें {reg} से ली गई हैं। इस बस की पॉलिसी से मिलाइए। |
| `poCarriedClear` | Clear them | इन्हें हटाइए |
| `poRenewHint` | Dates are worked out from the old policy. Check them against the new one. | तारीख़ें पुरानी पॉलिसी से निकाली गई हैं। नई पॉलिसी से मिलाइए। |
| `poRenewTitle` | Renew: {reg} | रिन्यू: {reg} |
| `poAddTitle` | Add the policy: {reg} | पॉलिसी जोड़ें: {reg} |
| `poCorrectTitle` | Correct the policy: {reg} | पॉलिसी ठीक कीजिए: {reg} |
| `poRenewSave` | Save the new policy | नई पॉलिसी सेव करें |
| `poSave` | Save | सेव करें |
| `poRenewed` | Saved: {reg} insured to {date} | सेव हुई: {reg} का बीमा {date} तक |
| `poCorrected` | Corrected | ठीक हो गया |
| `poRenew` | Renew | रिन्यू करें |
| `poAdd` | Add the policy | पॉलिसी जोड़ें |
| `poInForce` | Policy in force | चालू पॉलिसी |
| `poPeriodH` | Period | अवधि |
| `poEnteredBy` | Entered by | दर्ज किया |
| `poByOn` | {name}, {date} | {name}, {date} |
| `poOldAppWhy` | The old app shows this policy running to {paperDate}. The record here says {recordDate}. The old app's date is used. | पुराना ऐप यह पॉलिसी {paperDate} तक दिखाता है। यहाँ के रिकॉर्ड में {recordDate} है। पुराने ऐप की तारीख़ मानी गई है। |
| `poOldAppFix` | Correct the dates | तारीख़ें ठीक कीजिए |
| `poDocOpen` | Open the policy | पॉलिसी खोलिए |
| `poDocNone` | No document | कोई कागज़ नहीं |
| `poDocNotSent` | Document not sent | कागज़ नहीं गया |
| `poDocAgain` | Attach it again | फिर लगाइए |
| `poDocNeedsNumber` | To attach it, first fill in the number and the date with Correct a mistake. | इसे लगाने के लिए पहले "गलती ठीक कीजिए" से नंबर और तारीख़ भरिए। |
| `poCorrect` | Correct a mistake | गलती ठीक कीजिए |
| `poHandMark` | Mark in hand | काम चालू दर्ज करें |
| `poHandNote` | Note (optional) | नोट (ज़रूरी नहीं) |
| `poHandNotePh` | e.g. agent asked for quotes | जैसे एजेंट से कोटेशन माँगे |
| `poHandClear` | Clear | हटाइए |
| `poInHandLine` | In hand: {name}, since {date}. | काम चालू: {name}, {date} से। |
| `poBackOn` | Back on the road | फिर से सड़क पर |
| `poBackOnDone` | {reg} is back in the counts | {reg} फिर से गिनती में |
| `poEarlier` | Earlier policies | पिछली पॉलिसियाँ |
| `poRemoved` | Removed | हटाई गई |
| `poDocViewTitle` | Policy document: {reg} | पॉलिसी का कागज़: {reg} |
| `poDocViewWhat` | Policy {number} | पॉलिसी {number} |
| `inSoon` new | Soon | जल्दी |
| `inUnlisted` new | {n} buses are running but are not in the bus list | {n} बसें चल रही हैं पर बसों की सूची में नहीं हैं |
| `inUnlistedOne` new | 1 bus is running but is not in the bus list | 1 बस चल रही है पर बसों की सूची में नहीं है |
| `inAdd` new | Add | जोड़ें |
| `inInsuredTo` new | Insured to | बीमा इस तारीख तक |
| `inDaysAgo` new | {n} days ago | {n} दिन पहले |
| `inDaysAgoOne` new | 1 day ago | 1 दिन पहले |
| `inMarkedBy` new | Marked by {name}, {date} | {name} ने दर्ज किया, {date} |
| `inWas` new | Last policy: premium ₹{p}, IDV ₹{i} | पिछली पॉलिसी: प्रीमियम ₹{p}, IDV ₹{i} |
| `inWasPrem` new | Last policy: premium ₹{n} | पिछली पॉलिसी: प्रीमियम ₹{n} |
| `inWasIdv` new | Last policy: IDV ₹{n} | पिछली पॉलिसी: IDV ₹{n} |
| `inDocUnread` new | Could not open that file. Choose it again. | वह फ़ाइल नहीं खुली। फिर से चुनिए। |
| `inBackList` new | Back to Insurance | बीमा पर वापस |

### 8.3 `next/sheets/claims.js`

| id | English | Hindi (draft) |
|---|---|---|
| `csCountOpen` | {n} open claims | {n} खुले क्लेम |
| `csCountOpenOne` | 1 open claim | {n} खुले क्लेम |
| `csNoOpen` | No open claims. | कोई खुला क्लेम नहीं। |
| `csClaimed` | Claimed | क्लेम किया |
| `csApproved` | Approved | मंज़ूर |
| `csReceived` | Received | मिला |
| `csNoAmount` | {n} open claims have no amount yet. | {n} खुले क्लेम में अभी कोई रकम नहीं। |
| `csNoAmountOne` | 1 open claim has no amount yet. | {n} खुले क्लेम में अभी कोई रकम नहीं। |
| `csCashless` | Cashless ₹{n} went to garages and is not in Received. | कैशलेस ₹{n} गैराज को गया, मिला में नहीं जोड़ा। |
| `csOpen` | Open ({n}) | खुले ({n}) |
| `csClosed` | Closed ({n}) | बंद ({n}) |
| `csRowT` | {reg} · accident {date} | {reg} · दुर्घटना {date} |
| `csAmounts` |  · claimed ₹{a} · approved ₹{b} · received ₹{c} |  · क्लेम ₹{a} · मंज़ूर ₹{b} · मिला ₹{c} |
| `csDaysQuiet` | {n} days | {n} दिन |
| `csDaysQuietOne` | 1 day | {n} दिन |
| `csEmpty` | No claims yet | अभी कोई क्लेम नहीं |
| `csReadFail` | Could not read the claims on this device. | इस डिवाइस पर क्लेम नहीं पढ़ सके। |
| `poAsOf` | No connection. Last updated {time}. | कनेक्शन नहीं। आख़िरी अपडेट {time}। |
| `pcStateDraft` | Not sent | नहीं भेजा |
| `pcStateSent` | Sent | भेजा गया |
| `pcStateTold` | Told another way | दूसरे तरीके से बताया |
| `pcStateWent` | Went, not saved | चला गया, सेव नहीं हुआ |
| `pcNoDriverRec` | His record is not on this device. | उसका रिकॉर्ड इस डिवाइस पर नहीं है। |
| `pcGone` | This accident was deleted. Its draft went with it. | यह दुर्घटना मिटा दी गई। उसका ड्राफ़्ट भी गया। |
| `pcSuggestLine` | {name} suggests not claiming: {why} | {name} का सुझाव, क्लेम न करें: {why} |
| `pcSuggestMine` | You suggested not claiming: {why} | आपने क्लेम न करने का सुझाव दिया: {why} |
| `pcMarkNot` | Mark not claiming | क्लेम नहीं, दर्ज करें |
| `pcClaimIt` | Claim it | क्लेम करें |
| `pcSuggestDrop` | Withdraw the suggestion | सुझाव वापस लें |
| `pcClaimingIt` | Suggestion cleared. The claim goes ahead. | सुझाव हटाया। क्लेम आगे बढ़ेगा। |
| `pcSuggestDropped` | Suggestion withdrawn | सुझाव वापस लिया |
| `pcStopTitle` | Before it can go | भेजने से पहले |
| `pcStopNoBus` | No bus on this accident. | इस दुर्घटना पर कोई बस नहीं है। |
| `pcFixBus` | Choose the bus | बस चुनें |
| `pcStopNoInsurers` | No insurers are set up yet. | अभी कोई बीमा कंपनी जोड़ी नहीं गई है। |
| `pcStopNoInsurer` | Policy {policy} is not linked to an insurer yet. | पॉलिसी {policy} अभी किसी बीमा कंपनी से जुड़ी नहीं है। |
| `pcStopNoAddress` | {insurer} has no claim email address. | {insurer} का क्लेम ईमेल पता नहीं है। |
| `pcFixInsurer` | Open {insurer} | {insurer} खोलें |
| `pcStopUploading` | {n} photos are still uploading from this phone. | {n} फोटो अभी इस फ़ोन से अपलोड हो रही है। |
| `pcStopUploadingOne` | 1 photo is still uploading from this phone. | {n} फोटो अभी इस फ़ोन से अपलोड हो रही है। |
| `pcStopFuture` | The accident time is later than now. | दुर्घटना का समय अभी से बाद का है। |
| `pcStopTooMany` | More than 12 damage photos. Untick or remove some. | नुकसान की 12 से ज़्यादा फोटो हैं। कुछ हटाइए। |
| `poAdd` | Add the policy | पॉलिसी जोड़ें |
| `poCorrect` | Correct a mistake | गलती ठीक कीजिए |
| `meInsAdd` | Add an insurer | बीमा कंपनी जोड़ें |
| `peIncFindBus` | Type the bus number | बस नंबर लिखिए |
| `pcTo` | To | किसको |
| `pcInsurer` | Insurer | बीमा कंपनी |
| `pcInsurerPick` | Which insurer is policy {policy} with? | पॉलिसी {policy} किस बीमा कंपनी की है? |
| `pcInsurerPickPh` | Choose an insurer | बीमा कंपनी चुनें |
| `pcInsurerKept` | Kept for policy {policy} from now on. | अब से पॉलिसी {policy} के लिए यही रहेगी। |
| `pcClaimAddress` | Claim address | क्लेम का पता |
| `pcCopyTo` | Copy to | कॉपी |
| `clCopyCompany` | A copy also goes to the company's mailbox. | एक कॉपी कंपनी के मेलबॉक्स को भी जाती है। |
| `pcNotSet` | Not set | तय नहीं |
| `pcChange` | Change | बदलें |
| `pcWhen` | When and where | कब और कहाँ |
| `pcDate` | Date of the accident | दुर्घटना की तारीख़ |
| `pcTime` | Time | समय |
| `pcSrcWhen` | Set to when the incident was logged. Change it if the accident was earlier. | जब घटना दर्ज हुई तब का समय है। अगर दुर्घटना पहले हुई तो बदलिए। |
| `pcPlace` | Where it happened | कहाँ हुई |
| `pcPlacePh` | e.g. NH 48 near Shahpura, towards Jaipur | जैसे NH 48, शाहपुरा के पास, जयपुर की तरफ़ |
| `pcWhat` | What happened | क्या हुआ |
| `pcAttach` | Attachments | साथ में भेजी जाने वाली चीज़ें |
| `pcAttDamage` | Damage photo {n} | नुकसान की फोटो {n} |
| `pcAttPaper` | Insurance paper | बीमा कागज़ |
| `pcAttLicFront` | Driving licence, front | ड्राइविंग लाइसेंस, आगे |
| `pcAttLicBack` | Driving licence, back | ड्राइविंग लाइसेंस, पीछे |
| `pcAttLicWhy` | Goes only if you tick it. | टिक करेंगे तभी जाएगा। |
| `pcAttNotHeld` | Not kept in the app | ऐप में नहीं रखा |
| `pcAttAdd` | Add a photo | फोटो जोड़ें |
| `pcAttSending` | Sending | भेज रहे हैं |
| `pcAttTooBig` | Will not go: too large | नहीं जाएगी: बहुत बड़ी |
| `pcBus` | The bus | बस |
| `pcReg` | Registration | रजिस्ट्रेशन |
| `pcMake` | Make and model | मेक और मॉडल |
| `pcChassis` | Chassis number | चेसिस नंबर |
| `pcEngine` | Engine number | इंजन नंबर |
| `pcPolicy` | Policy number | पॉलिसी नंबर |
| `pcPolicyRuns` | Insurance paper runs to {date} | बीमा कागज़ {date} तक है |
| `pcDriver` | The driver | ड्राइवर |
| `pcDriverName` | Name | नाम |
| `pcLicNo` | Licence number | लाइसेंस नंबर |
| `pcLicExp` | Licence valid to | लाइसेंस वैधता |
| `pcNoLicence` | No licence on file. The mail will say so. | फ़ाइल में लाइसेंस नहीं है। मेल में यही लिखा जाएगा। |
| `pcMail` | The mail | मेल |
| `pcSubject` | Subject | विषय |
| `pcSeeMail` | See the mail as the insurer gets it | मेल वैसा देखिए जैसा बीमा कंपनी को मिलेगा |
| `pcMailWait` | The mail is shown here once the server answers. | सर्वर का जवाब आते ही मेल यहाँ दिखेगा। |
| `pcMailOffline` | The mail is shown here when there is a connection. | इंटरनेट होने पर मेल यहाँ दिखेगा। |
| `pcSendNoInsurer` | Send to the insurer | बीमा कंपनी को भेजें |
| `pcSendNoAddress` | Send to {insurer} | {insurer} को भेजें |
| `pcExpiredWhy` | The Insurance paper ran out on {expiry}, before the accident on {date}. | बीमा कागज़ {expiry} को खत्म हो गया था, दुर्घटना ({date}) से पहले। |
| `pcBeginsWhy` | This policy starts on {start}, after the accident on {date}. The one before it is not recorded here. | यह पॉलिसी {start} से शुरू होती है, दुर्घटना ({date}) के बाद। इससे पहले की पॉलिसी यहाँ दर्ज नहीं है। |
| `pcSending` | Sending to {insurer}... | {insurer} को भेज रहे हैं... |
| `pcSentToast` | Sent to {insurer} | {insurer} को भेजा गया |
| `pcAlreadySent` | Sent by {name} at {time}. | {name} ने {time} बजे भेजा। |
| `pcWhyPerm` | Only the owner or a supervisor can send a claim. You can still prepare it. | क्लेम सिर्फ़ मालिक या सुपरवाइज़र भेज सकते हैं। आप इसे तैयार कर सकते हैं। |
| `pcWhyOffline` | Needs a connection. Nothing is sent from this phone later on its own. | इंटरनेट चाहिए। यह फ़ोन बाद में अपने-आप कुछ नहीं भेजेगा। |
| `pcWhyNoInsurer` | Choose the insurer first. | पहले बीमा कंपनी चुनिए। |
| `pcWhyChecking` | Checking the server... | सर्वर देख रहे हैं... |
| `pcWhyNoPreview` | The mail could not be shown, so it cannot be sent yet. | मेल दिखाया नहीं जा सका, इसलिए अभी भेजा नहीं जा सकता। |
| `pcAskAgain` | Try again | फिर कोशिश करें |
| `pcChanged` | Something changed since the mail was shown. Check it and press Send again. | मेल दिखाने के बाद कुछ बदल गया। देखिए और फिर से भेजें दबाइए। |
| `pcNoAnswer` | No answer from the server. It may still have gone. Open this claim again in a minute: it will say Sent if it did. | सर्वर से जवाब नहीं आया। हो सकता है मेल चला गया हो। एक मिनट बाद क्लेम फिर खोलिए: गया होगा तो 'भेजा गया' दिखेगा। |
| `pcWent` | The mail went to {address} but was not saved. Do not send again; ask the owner. | मेल {address} पर चला गया, पर सेव नहीं हुआ। दोबारा मत भेजिए; मालिक से पूछिए। |
| `pcTooBig` | Too large for one mail ({mb} MB is the limit). Untick some, or these will not go: {names}. | एक मेल के लिए बहुत बड़ा ({mb} MB सीमा है)। कुछ हटाइए, नहीं तो ये नहीं जाएँगी: {names}। |
| `pcFailAuth` | Not sent. The mail server refused the password. | नहीं भेजा। मेल सर्वर ने पासवर्ड नहीं माना। |
| `pcFailNoTls` | Not sent. The connection to the mail server was not safe, so the password and the claim were not sent to it. Ask whoever runs the server. | नहीं भेजा। मेल सर्वर से कनेक्शन सुरक्षित नहीं था, इसलिए पासवर्ड और क्लेम उसे नहीं भेजे गए। सर्वर चलाने वाले से कहिए। |
| `pcFailReach` | Not sent. The mail server could not be reached. | नहीं भेजा। मेल सर्वर तक नहीं पहुँच सके। |
| `pcFailAddress` | Not sent. The mail server would not take the address {address}. | नहीं भेजा। मेल सर्वर ने पता {address} नहीं लिया। |
| `pcFailBig` | Not sent. The attachments are too large for the mail server. Untick some and send again. | नहीं भेजा। अटैचमेंट मेल सर्वर के लिए बहुत बड़े हैं। कुछ हटाकर फिर भेजिए। |
| `pcFailNoMail` | Not sent. Email is not set up on the server. | नहीं भेजा। सर्वर पर ईमेल सेट नहीं है। |
| `pcFailPerm` | Not sent. This login may not send claims. | नहीं भेजा। यह लॉगिन क्लेम नहीं भेज सकता। |
| `pcFailTooLarge` | Not sent. Too large for one mail ({mb} MB is the limit). Untick some and send again. | नहीं भेजा। एक मेल के लिए बहुत बड़ा ({mb} MB सीमा है)। कुछ हटाकर फिर भेजिए। |
| `pcFailSending` | Not sent from here. {name} is sending this claim right now. | {name} अभी यह क्लेम भेज रहे हैं। यहाँ से नहीं भेजा। |
| `pcFailSendingAnon` | Not sent from here. Someone else is sending this claim right now. | कोई और अभी यह क्लेम भेज रहा है। यहाँ से नहीं भेजा। |
| `pcFailNotOurs` | Not sent. Not on the server yet: {names}. Let them finish uploading, then send again. | नहीं भेजा। ये अभी सर्वर पर नहीं हैं: {names}। अपलोड पूरा होने दीजिए, फिर भेजिए। |
| `pcFailUnreach` | Not sent. The photo store did not answer for: {names}. Try again in a minute. | नहीं भेजा। फोटो स्टोर ने इनके लिए जवाब नहीं दिया: {names}। एक मिनट बाद फिर कोशिश कीजिए। |
| `pcItems` | {n} attachments | {n} अटैचमेंट |
| `pcItemsOne` | 1 attachment | {n} अटैचमेंट |
| `pcFailBad` | Not sent. The server could not take this claim as it is ({field}). Check it and send again. | नहीं भेजा। सर्वर ने यह क्लेम ऐसे नहीं लिया ({field})। देखकर फिर भेजिए। |
| `pcFailBadNone` | Not sent. The server could not take this claim as it is. Check it and send again. | नहीं भेजा। सर्वर ने यह क्लेम ऐसे नहीं लिया। देखकर फिर भेजिए। |
| `pcFailNotYet` | Not sent. This accident has not reached the server yet. Wait for it to send, then try again. | नहीं भेजा। यह दुर्घटना अभी सर्वर तक नहीं पहुँची। उसके जाने तक रुकिए, फिर कोशिश कीजिए। |
| `pcFailNotAcc` | Not sent. Only an accident has an insurance claim. | नहीं भेजा। बीमा क्लेम सिर्फ़ दुर्घटना का होता है। |
| `pcFailTold` | Not sent. This claim is already recorded as told another way. | नहीं भेजा। यह क्लेम पहले ही दूसरे तरीके से बताया दर्ज है। |
| `pcFailMailOther` | Not sent. The mail server refused the mail. Try again later, or ask whoever runs the server. | नहीं भेजा। मेल सर्वर ने मेल नहीं लिया। बाद में फिर कोशिश कीजिए, या सर्वर चलाने वाले से कहिए। |
| `pcFailSignIn` | Not sent. You are signed out. Sign in again; the claim stays as you left it. | नहीं भेजा। आप साइन आउट हो गए हैं। फिर से साइन इन कीजिए; क्लेम वैसा ही रहेगा। |
| `pcFailBusy` | Not sent. The server is busy. Try again in a minute. | नहीं भेजा। सर्वर व्यस्त है। एक मिनट बाद फिर कोशिश कीजिए। |
| `pcFailServer` | Not sent. The server had a problem. Try again in a minute. | नहीं भेजा। सर्वर में दिक्कत आई। एक मिनट बाद फिर कोशिश कीजिए। |
| `pcFailOther` | Not sent: {words} | नहीं भेजा: {words} |
| `pcFailUnknown` | Not sent. The server refused it ({code}). | नहीं भेजा। सर्वर ने मना किया ({code})। |
| `pcToldBtn` | Told the insurer another way | बीमा कंपनी को दूसरे तरीके से बताया |
| `pcToldHow` | How | कैसे |
| `pcToldPhone` | Phone | फ़ोन |
| `pcToldPortal` | Their website (portal) | उनकी वेबसाइट (पोर्टल) |
| `pcToldAgent` | The agent | एजेंट |
| `pcToldRef` | Reference (optional) | रेफ़रेंस (ज़रूरी नहीं) |
| `pcToldRefPh` | Call reference, portal number or the agent's name | कॉल रेफ़रेंस, पोर्टल नंबर या एजेंट का नाम |
| `pcToldWhen` | When you told them | कब बताया |
| `pcToldFuture` | That is later than now. | यह अभी से बाद का समय है। |
| `pcToldNeedHow` | Choose how you told them. | चुनिए कि कैसे बताया। |
| `pcToldSave` | Record as told | बताया दर्ज करें |
| `pcToldSaved` | Recorded: insurer told | दर्ज हुआ: बीमा कंपनी को बताया |
| `pcToldBy` | Told by {name}, {date} {time}, by {how}. | {name} ने बताया, {date} {time}, {how} से। |
| `pcToldRefIs` | Reference: {ref} | रेफ़रेंस: {ref} |
| `pcNotClaim` | Not claiming this one | इसका क्लेम नहीं करेंगे |
| `pcNotClaimPh` | e.g. a scratch, cheaper to repair ourselves | जैसे खरोंच, खुद ठीक कराना सस्ता |
| `pcNotClaimSave` | Record: not claiming | दर्ज करें: क्लेम नहीं |
| `pcNotClaimed` | Recorded: not claiming | दर्ज हुआ: क्लेम नहीं |
| `pcNotClaimLine` | Not claimed: {why}. {name}, {date}. | क्लेम नहीं: {why}। {name}, {date}। |
| `pcSuggest` | Suggest not claiming | क्लेम न करने का सुझाव दें |
| `pcSuggestSave` | Suggest it to the owner | मालिक को सुझाव दें |
| `pcSuggested` | Suggested to the owner | मालिक को सुझाव दिया |
| `pcSince` | What has happened since | तब से क्या हुआ |
| `pcNotYet` | Not yet | अभी नहीं |
| `pcClaimNo` | Insurer's claim number | बीमा कंपनी का क्लेम नंबर |
| `pcClaimNoPh` | As the insurer gave it, by mail or phone | जैसा बीमा कंपनी ने मेल या फ़ोन पर दिया |
| `pcClaimNoSaved` | Claim number saved | क्लेम नंबर सेव हुआ |
| `pcStepSurvey` | Surveyor | सर्वेयर |
| `pcStepEstimate` | Estimate sent | एस्टीमेट भेजा |
| `pcStepApproved` | Approved | मंज़ूर हुआ |
| `pcStepPaid` | Paid | भुगतान |
| `pcSurveyName` | Surveyor's name | सर्वेयर का नाम |
| `pcSurveyPhone` | Phone | फ़ोन |
| `pcSurveyDate` | Survey date | सर्वे की तारीख़ |
| `pcSurveyDone` | {name}, {phone} · surveyed {date} | {name}, {phone} · सर्वे {date} |
| `pcSurveyPlanned` | {name}, {phone} · survey planned {date} | {name}, {phone} · सर्वे तय {date} |
| `pcEstAmount` | Amount we claimed (₹) | हमने जितना क्लेम किया (₹) |
| `pcStepDate` | Date | तारीख़ |
| `pcAmountOn` | ₹{amount} on {date} | ₹{amount}, {date} |
| `pcApprAmount` | Approved amount (₹) | मंज़ूर रकम (₹) |
| `pcApprNote` | Deductions (optional) | कटौती (ज़रूरी नहीं) |
| `pcApprNotePh` | e.g. depreciation ₹12,000, excess ₹1,000 | जैसे डेप्रिसिएशन ₹12,000, एक्सेस ₹1,000 |
| `pcPaidUs` | Paid to us | हमें मिला |
| `pcPaidAmount` | Amount received (₹) | मिली रकम (₹) |
| `pcPaidRef` | Payment reference (optional) | भुगतान रेफ़रेंस (ज़रूरी नहीं) |
| `pcPaidGarage` | Which garage | कौन सा गैराज |
| `pcPaidCashAmt` | Amount (optional) | रकम (ज़रूरी नहीं) |
| `pcPaidLine` | ₹{amount} received {date} · ref {ref} | ₹{amount} मिले {date} · रेफ़ {ref} |
| `pcCashLine` | Cashless to {garage}, {date} | कैशलेस, {garage} को, {date} |
| `pcShort` | Received ₹{diff} less than approved. | मंज़ूर से ₹{diff} कम मिले। |
| `pcRepairSoFar` | Our repair cost so far: ₹{amount}, from {n} job cards on {reg} since {date}. | अब तक हमारा मरम्मत खर्च: ₹{amount}, {date} से {reg} के {n} जॉब कार्ड से। |
| `pcRepairSoFarOne` | Our repair cost so far: ₹{amount}, from 1 job card on {reg} since {date}. | अब तक हमारा मरम्मत खर्च: ₹{amount}, {date} से {reg} के {n} जॉब कार्ड से। |
| `pcRepairNone` | No job cards on {reg} since the accident. | दुर्घटना के बाद {reg} पर कोई जॉब कार्ड नहीं। |
| `pcStepSave` | Save | सेव करें |
| `pcStepSaved` | Saved | सेव हुआ |
| `pcFollow` | Follow-ups | फ़ॉलो-अप |
| `pcFollowWhat` | What happened | क्या हुआ |
| `pcFollowPh` | e.g. called the surveyor, he wants the FIR copy | जैसे सर्वेयर को फ़ोन किया, उन्हें FIR की कॉपी चाहिए |
| `pcLookAgain` | Look again on (optional) | फिर कब देखें (ज़रूरी नहीं) |
| `pcFollowAdd` | Add the note | नोट जोड़िए |
| `pcFollowAdded` | Note added | नोट जुड़ा |
| `pcLookOn` |  · look again {date} |  · {date} को फिर देखें |
| `pcCloseH` | Close the claim | क्लेम बंद कीजिए |
| `pcSettle` | Settled | निपट गया |
| `pcSettleNeedPaid` | Write what was paid first. | पहले भुगतान लिखिए। |
| `pcReject` | Rejected | नामंज़ूर |
| `pcRejectWhy` | The insurer's reason | बीमा कंपनी का कारण |
| `pcRejectSave` | Record as rejected | नामंज़ूर दर्ज करें |
| `pcWithdraw` | Withdrawn | वापस लिया |
| `pcWithdrawWhy` | Why | क्यों |
| `pcWithdrawPh` | e.g. below the excess, not worth the no-claim bonus | जैसे एक्सेस से कम, नो-क्लेम बोनस के लायक नहीं |
| `pcWithdrawSave` | Record as withdrawn | वापस लिया दर्ज करें |
| `pcClosedToast` | Claim closed | क्लेम बंद हुआ |
| `pcClosedBy` | Closed by {name}, {date}. | {name} ने बंद किया, {date}। |
| `pcReopen` | Reopen this claim | क्लेम फिर खोलिए |
| `pcReopened` | Claim reopened | क्लेम फिर खुला |
| `pcSentBy` | Sent by | किसने भेजा |
| `pcSentAt` | When | कब |
| `pcFrom` | From | किस पते से |
| `pcToAddr` | To | किस पते पर |
| `pcAttached` | Attached | साथ भेजा |
| `pcAttNone` | Nothing attached | कुछ नहीं भेजा |
| `clRow` new | Insurance claims | बीमा क्लेम |
| `clTitle` new | Insurance claim | बीमा क्लेम |
| `clKept` new | Draft kept {time} | ड्राफ़्ट सेव {time} |
| `clStopNoPolicy` new | {reg} has no policy recorded. | {reg} की कोई पॉलिसी दर्ज नहीं। |
| `clStopNoNumber` new | The policy has no number. | पॉलिसी पर नंबर नहीं है। |
| `clWhyNoMail` new | Email is not set up on the server. | सर्वर पर ईमेल सेट नहीं है। |
| `clSendExpired` new | Send anyway to {insurer} | फिर भी {insurer} को भेजिए |
| `clBounce` new | If the mail bounces, the bounce comes to the company's mailbox. | अगर मेल लौटता है तो वह कंपनी के मेलबॉक्स में आएगा। |
| `clSent` new | The mail that went | जो मेल गया |
| `clCash` new | Cashless | कैशलेस |
| `clNoteNew` new | Add | जोड़ें |

### 8.4 What a refused Send says

`next/sheets/claims.js`, from the server's code. Anything not here: `pcFailUnknown` with the code.

| Code | Word | Code | Word |
|---|---|---|---|
| `smtp_auth` | `pcFailAuth` | `sending` | `pcFailSending`, `pcFailSendingAnon` |
| `smtp_no_tls` | `pcFailNoTls` | `photo_not_on_server` | `pcFailNotOurs` |
| `smtp_unreachable` | `pcFailReach` | `attachment_unreachable` | `pcFailUnreach` (more than 3 names: `pcItems`) |
| `smtp_address` | `pcFailAddress` | `bad_request` | `pcFailBad`, `pcFailBadNone` |
| `smtp_too_large` | `pcFailBig` | `incident_not_on_server` | `pcFailNotYet` |
| `smtp_other` | `pcFailMailOther` | `not_an_accident` | `pcFailNotAcc` |
| `too_large` | `pcFailTooLarge` | `not_claimed` | `pcFailOther` with `pcClosedNot` |
| `mail_not_set` | `pcFailNoMail` | `told_other_way` | `pcFailTold`, then the claim drawn again |
| `no_permission` | `pcFailPerm` | `rate_limited` | `pcFailBusy` |
| `unauthorized` | `pcFailSignIn`; the app's own sign-in follows | `server_error` | `pcFailServer` |
| `incident_gone` | `pcGone` | one of `ClaimRules.STOP_CODES` | `pcFailOther` with the stop's words |

### 8.5 `next/sheets/insurers.js`, `next/sheets/crew.js`

| id | English | Hindi (draft) |
|---|---|---|
| `meIns` | Insurers | बीमा कंपनियाँ |
| `meInsRowSub` | {address} · {hours} hours to tell them | {address} · बताने के लिए {hours} घंटे |
| `meInsNoMail` | No claim email address | क्लेम ईमेल पता नहीं |
| `meInsAdd` | Add an insurer | बीमा कंपनी जोड़ें |
| `meInsNone` | No insurers yet | अभी कोई बीमा कंपनी नहीं |
| `meInsName` | Insurer's name | बीमा कंपनी का नाम |
| `meInsNamePh` | As it is written on the policy | जैसा पॉलिसी पर लिखा है |
| `meInsMail` | Claim email address | क्लेम का ईमेल पता |
| `meInsCc` | Copy to (optional) | कॉपी (ज़रूरी नहीं) |
| `meInsCcHint` | The agent or broker. More than one: put a comma between them. | एजेंट या ब्रोकर। एक से ज़्यादा हों तो बीच में कॉमा लगाइए। |
| `meInsHours` | Hours to tell them after an accident | दुर्घटना के बाद बताने के घंटे |
| `meInsHoursHint` | From the policy. 48 if left empty. | पॉलिसी से। खाली छोड़ें तो 48। |
| `meInsPolicies` | Policies with this insurer | इस बीमा कंपनी की पॉलिसियाँ |
| `meInsPolicyNoBus` | On no bus now | अभी किसी बस पर नहीं |
| `meInsSave` | Save | सेव |
| `meInsSaved` | Insurer saved | बीमा कंपनी सेव हुई |
| `meInsRemove` | Remove this insurer | यह बीमा कंपनी हटाएं |
| `meInsRemoveAsk` | Remove {name}? {n} policies point at it; their next claim will ask for an insurer again. Claims already sent keep what was sent. | {name} हटाएं? {n} पॉलिसी इससे जुड़ी हैं; उनके अगले क्लेम में फिर से बीमा कंपनी पूछी जाएगी। भेजे जा चुके क्लेम वैसे ही रहेंगे। |
| `meInsRemoveAskOne` | Remove {name}? 1 policy points at it; its next claim will ask for an insurer again. Claims already sent keep what was sent. | {name} हटाएं? {n} पॉलिसी इससे जुड़ी हैं; उनके अगले क्लेम में फिर से बीमा कंपनी पूछी जाएगी। भेजे जा चुके क्लेम वैसे ही रहेंगे। |
| `meInsRemoveAskNone` | Remove {name}? | {name} हटाएं? |
| `meInsRemoveYes` | Remove | हटाएं |
| `meInsRemoved` | Insurer removed | बीमा कंपनी हटाई गई |
| `peIncBus` | Bus | बस |
| `peIncBusSeat` | {reg} (his seat) | {reg} (उसकी सीट) |
| `peIncBusOther` | Not this bus | यह बस नहीं |
| `peIncFindBus` | Type the bus number | बस नंबर लिखिए |
| `peIncPhotos` | Photos | फोटो |
| `pcAccidentSaved` | Accident saved. The insurer has not been told yet. | दुर्घटना सेव हुई। बीमा कंपनी को अभी नहीं बताया गया है। |
| `pcPrepare` | Prepare the insurance claim | बीमा क्लेम तैयार करें |
| `pcNotNow` | Not now | अभी नहीं |
| `crIncPhotoN` new | Photo {n} of 6 | फ़ोटो {n}, कुल 6 |

### 8.6 `next/screens/inbox.js`

| id | English | Hindi (draft) |
|---|---|---|
| `attInsSoon` | Insurance runs out in {n} days. | बीमा {n} दिन में खत्म होगा। |
| `attInsSoonOne` | Insurance runs out in {n} day. | बीमा {n} दिन में खत्म होगा। |
| `attInsToday` | Insurance runs out today. | बीमा आज खत्म होगा। |
| `attInsExpired` | Insurance expired {n} days ago. No newer policy is recorded. | बीमा {n} दिन पहले खत्म हुआ। कोई नई पॉलिसी दर्ज नहीं है। |
| `attInsExpiredOne` | Insurance expired {n} day ago. No newer policy is recorded. | बीमा {n} दिन पहले खत्म हुआ। कोई नई पॉलिसी दर्ज नहीं है। |
| `attInsHand` | In hand: {name}, since {date}. | काम चालू: {name}, {date} से। |
| `attInsNoneT` | {n} buses have no current insurance recorded | {n} बसों का कोई चालू बीमा दर्ज नहीं |
| `attInsNoneTOne` | {n} bus has no current insurance recorded | {n} बसों का कोई चालू बीमा दर्ज नहीं |
| `attInsNoneWhy` | {a} with none at all, {b} lapsed more than 60 days ago. Fill them in, or mark the ones not on the road. | {a} का कोई बीमा नहीं, {b} का 60 दिन से ज़्यादा पहले खत्म। भरिए, या जो बसें सड़क पर नहीं हैं उन्हें दर्ज कीजिए। |
| `attInsNoneA` | {a} with none at all. | {a} का कोई बीमा नहीं। |
| `attInsNoneB` | {b} lapsed more than 60 days ago. | {b} का 60 दिन से ज़्यादा पहले खत्म। |
| `poSubNoExpiry` | Run-out date not recorded | खत्म होने की तारीख़ दर्ज नहीं |
| `attClaimT` | Accident, {0}, {1}: insurer not told | दुर्घटना, {0}, {1}: बीमा कंपनी को नहीं बताया |
| `attClaimTNoBus` | Accident, {0}: insurer not told | दुर्घटना, {0}: बीमा कंपनी को नहीं बताया |
| `attClaimLeft` | {0} to tell {1}. Accident {2}, {3}. | {1} को बताने के लिए {0}। दुर्घटना {2}, {3}। |
| `attClaimLate` | {0}. {1} gives {2} hours. | {0}। {1} {2} घंटे देती है। |
| `attClaimTheInsurer` | the insurer | बीमा कंपनी |
| `attClaimInsurerFirst` | The insurer | बीमा कंपनी |
| `attClaimNoIns` | No insurer chosen yet: 48 hours assumed. | अभी बीमा कंपनी नहीं चुनी: 48 घंटे माने गए। |
| `attClaimQuiet` | Claim {claimNo}, {reg}: nothing for {n} days | क्लेम {claimNo}, {reg}: {n} दिन से कुछ नहीं |
| `attClaimQuietNoNo` | Claim on {reg}: nothing for {n} days | {reg} का क्लेम: {n} दिन से कुछ नहीं |
| `attClaimLook` | Claim {claimNo}, {reg}: look again today | क्लेम {claimNo}, {reg}: आज फिर देखिए |
| `attClaimLookNoNo` | Claim on {reg}: look again today | {reg} का क्लेम: आज फिर देखिए |
| `attClaimQuietWhy` | {stage}. Last written {date} by {name}. | {stage}। आख़िरी बार {date} को {name} ने लिखा। |
| `attClaimLookNote` | Note: {text} | नोट: {text} |
| `attClaimSuggest` | Claim on {reg}: {name} suggests not claiming | {reg} का क्लेम: {name} का सुझाव, क्लेम न करें |
| `attClaimSuggestWhy` | Suggested {date}. Reason: {why} | {date} को सुझाव दिया। कारण: {why} |

### 8.7 `next/words.js`, and the sheet names in "Who opened what"

| id | English | Hindi (draft) |
|---|---|---|
| `insurance` new | Insurance | बीमा |

"Who opened what" shows a sheet by `adPl_<sheet>`. Each file registers its own:

| File | id | English | Hindi (draft) |
|---|---|---|---|
| sheets/insurance.js | `adPl_insuranceList` | Insurance | बीमा |
| sheets/insurance.js | `adPl_insWalk` | Fill in policies | पॉलिसियाँ भरिए |
| sheets/insurance.js | `adPl_policy` | One bus's policy | एक बस की पॉलिसी |
| sheets/insurance.js | `adPl_insForm` | Renew, add or correct a policy | पॉलिसी रिन्यू, जोड़ना या सुधारना |
| sheets/insurance.js | `adPl_insMark` | In hand, or not on the road | काम चालू, या सड़क पर नहीं |
| sheets/insurance.js | `adPl_policyDoc` | Policy document | पॉलिसी का कागज़ |
| sheets/claims.js | `adPl_claims` | Insurance claims | बीमा क्लेम |
| sheets/claims.js | `adPl_claim` | One claim | एक क्लेम |
| sheets/claims.js | `adPl_claimStep` | A step on a claim | क्लेम का एक कदम |
| sheets/claims.js | `adPl_claimTold` | Told the insurer another way | बीमा कंपनी को दूसरे तरीके से बताया |
| sheets/claims.js | `adPl_claimNot` | Not claiming | क्लेम नहीं कर रहे |
| sheets/insurers.js | `adPl_insurers` | Insurers | बीमा कंपनियाँ |
| sheets/insurers.js | `adPl_insurer` | One insurer | एक बीमा कंपनी |

Existing Next words used as they are: `shSaving`, `shNotSaved`, `shSavedPhone`, `shOffline`, `shNotSent`, `shMore`, `shNoOpen`, `shAsk`, `crIncLogged`,
`n4NotComplete`, `rtBusGone`.

---

## 9. What a builder must not change, and what he may

**Must not**
- State a rule again. What is insured, soon, missing, late, quiet, stopped, allowed to save: `Insure` and `ClaimRules` answer. A date
  sum, a 45, a 60, a 14 or a 48 in a `next/` file is a mistake.
- Put a number where the data is not read yet, or write 0 for "not known".
- Redraw a form, or move the cursor, because a sync arrived.
- Say a document or a photo is attached before the server has it.
- Write a sent claim on the device. Offer Send after "it went and was not saved".
- Fill in last year's number, premium or IDV. Show the office the "new insurer" choice.
- Show a server code or `stale-unresolved` as the main line. Offer "send it again" for it.
- Add a confirm after a save, or a second question before Send.
- Put an `href` on a document's address, or a colour, hex or rgba in a component.
- Weaken a test to go green: the office's tabs and the desk's places change on purpose (11.6); nothing else does.

**May**
- Split a file's inside as he likes, if the exports in section 11 hold.
- Stack the walk's two footer buttons when the Hindi does not fit.
- Show fewer than 10 earlier policies or 20 closed claims before "Show more".
- Leave out the `aria-live` words for a passed-over bus if a screen reader test shows them read twice.

---

## 10. Decided here, and raised

### 10.1 Where this differs from the UX doc, and why

1. **`App.swap` and `App.onData` are added**, which the UX doc does not name. Its "a third takes the second's place and returns"
   (3.8) cannot be done with the kit as it is: the third sheet only replaces the second's body, unwired, and nothing comes
   back. And nothing tells an open sheet that a sync landed, which 3.8 and 6 both need.
2. **Enter saves in every form here, not only in the walk.** The UX doc says it for Fill in policies. The same rule is
   given to every form, so it is learned once, **except the claim**, where Enter does not send: a mail cannot be taken back.
3. **A refused save has a way to let it go, and reads differently for the owner.** UX 6 says the bus shows what is stored now. In the code that
   is true for the office only; an owner's or supervisor's own version stays on his device (2.6), so he is told that, and has "Show what is
   stored". For the office, "Leave it as it is" stands beside "Enter it again": without a way to say "fine", the line would stay for good.
4. **A refused save is also a group on Insurance**, not only on its bus: he may not open that bus again.
5. **The document has two rows on a phone** (attach a photo or PDF; take a photo of it) and one on a PC. Whether one file box offers the
   camera, photos and PDFs together on Android was not tested, and the second row costs nothing.
6. **Claims and the claim open in the desk's pane; only their small forms are modal.** UX 3.8 allows it for the claim, because its draft
   keeps itself.

### 10.2 Raised

- **No server change is needed.** Nothing found, and nothing here asks for one.
- **The claim mail carries the policy's document** (integrator's ruling, 2026-12-15, after this file was written; it was
  never the owner's decision that it should not: `insurance-tracker-owner-answers.md` section 3). The `paper` attachment is
  the document on the policy in force, else an old photo on the paper. The integrator changes the server and
  `ClaimRules.attachmentsFor`; the claim draws what that answers, and `clAttNotSent` is not built.
- **`v2/insure.js` and `v2/claimrules.js` are not committed**, and Next does not work without them. Slice 5a lands after them.
- **For the owner, before the first mail** (UX "Decided"): each insurer's claim address, and the mail settings on the server.

### 10.3 Not known

`UNKNOWN: the office PC's screen width (phone layout below 1280 px, everything works in it).`
`UNKNOWN: how long the first draw of Insurance and Save and next take on the office PC. Measure both on a fleet-sized fixture: about 105 buses, 105 policies.`
`UNKNOWN: whether Android's file chooser offers photos and PDFs together with accept="image/*,application/pdf". If not, the second row is the way to a photo and the first stays for files.`
`UNKNOWN: whether a PDF shows inside an iframe in Chrome on Android. If it does not, the viewer offers the first page as a picture only where one exists, else says the document is held.`
`UNKNOWN: whether anybody has put a photo on an Insurance paper through Next since the root was switched (UX 3.4).`

---

## 11. Build slices

Five. Slice 5 is the integration slice and is done in two commits: **5a first** (the parts every other slice stands on), then 1 to 4
in parallel, then **5b last**. No file is in two slices. One exception, on purpose: 5a creates each new file as an empty stub and
lists it in `index.html` and `sw.js`, so slices 1 to 4 never touch those two.

```
5a foundation  ->  1 Insurance    2 Claims    3 Insurers, bus, crew    4 Inbox  (parallel)  ->  5b integration
```

### 11.1 The table

| Slice | Files it owns | Exports | Consumes | Its check |
|---|---|---|---|---|
| **1. Insurance** | `next/screens/insurance.js`, `next/sheets/insurance.js`, `test_next_insurance.js` | global `NextInsurance` `{ body(el, ctx, frame), number(ctx) }`; screen `insurance`; sheets `insuranceList`, `insWalk`, `policy`, `insForm`, `insMark`, `policyDoc`; the `busesTop` slot entry | `Insure.*`, `InsureWords`, `App.swap`, `App.onData`, `handle.clean`, `insurance.css`, sheet `busAdd` by name, `NextJob.shrink` | `test_next_insurance.js` |
| **2. Claims** | `next/sheets/claims.js`, `next/screens/money.js`, `test_next_claims.js` | sheets `claims`, `claim`, `claimStep`, `claimTold`, `claimNot`; the `moneyMore` slot entry; `NextMoney` as it is today | `ClaimRules.*`, `Sync.claimPreview`, `Sync.claimSend`, `InsureWords`, `App.swap`, `App.onData`, sheets `insForm` and `insurer` by name, `NextJob.shrink` | `test_next_claims.js`; `test_next_s9.js` stays green |
| **3. Insurers, bus, crew** | `next/sheets/insurers.js`, `next/sheets/setup.js`, `next/sheets/crew.js`, `next/sheets/busadmin.js`, `next/screens/fleet.js`, `test_next_insurers.js` | sheets `insurers`, `insurer`; `busAdd` takes `{ reg }`; `busPaper` refuses insurance; `incident` saves `busId` and `photos` | `ClaimRules` insurer calls, `Insure.stateOf`, `InsureWords`, `App.swap`, sheets `policy` and `claim` by name, `Sync.markTaken`, `Sync.queuePhoto` | `test_next_insurers.js`; `test_next_s1.js`, `test_next_s2.js`, `test_next_s10.js` stay green |
| **4. Inbox** | `next/screens/inbox.js`, `next/screens/today.js`, `test_next_owner.js` | `NextInbox.openItem(ctx, item, el)`; the four kinds | `Insure.attentionItems`, `ClaimRules.attentionItems`, `quietItems`, `suggestItems`, `InsureWords`, sheets `insForm`, `insWalk`, `claim` by name | `test_next_owner.js` |
| **5. Integration** | `next/index.html`, `next/sw.js`, `next/app.js`, `next/desk.js`, `next/kit.js`, `next/words.js`, `next/insurewords.js`, `next/sheets/insurance.css`, `next/screens/profile.js`, `test_next_frame.js`, `test_next_desk.js`, `test_next_caps.js`, `test_next_kit.js`, `test_next_insurewords.js` | `handle.clean`, `handle.dirty`, `Kit.sheet.depth`, `App.onData`, `App.swap`, `InsureWords`, the stylesheet | Everything above, at 5b | All of `test_next_*.js` |

Not touched by anybody: `next/sheets/adoption.js` (each file registers its own sheet words), `next/icons.js`, `next/tokens.css`,
`next/kit.css`, and everything under `v2/`. The rule modules are already in `next/index.html`, `next/sw.js` and `test_next_frame.js` in the working tree,
put there by the rules builder; do not add them twice.

### 11.2 Slice 1

Data it reads: `buses`, `policies`, `meta`, `users`, `drivers` (who is seated). It writes only through `Insure`. After a write,
`ctx.load([...])`, then `ctx.redraw()`.

Tests, each one shown to go red once:
- Number: `null` before a pull, with an unread store, and with no buses; expired plus none after. **Tripwire:** a store marked unread draws no 0 anywhere.
- Section order, the sixth section outside the counts, `addBus` gate on the unlisted group.
- Walk: carried fields only; a bus filled meanwhile is passed over, with the name; skip twice; Enter saves from each field;
  `ev.isComposing` and `ev.repeat` do not; after 3 saves Stop does not ask; after typing a number it does, in the walk's own words.
- Form: each reason as the hint, in `Insure`'s order; the office never sees `poInsNew`; nothing from last year in the fields.
- A sync during the walk: the form's element is the same node, the cursor is where it was, the list behind is not drawn.
- Policy: each state's hero; a refused save as the office (two buttons) and as the owner (one, and "still shows what you entered"); letting go is off offline, entering again is not.
- Every id in section 5 for these sheets is in the body they draw.

### 11.3 Slice 2

Data it reads: `claims`, `incidents`, `claimnotes`, `buses`, `drivers`, `users`, `meta`, `policies`, `jobcards`, `ledger`. Claims writes do not kick
by themselves: call `ClaimRules.kick()` after each. `money.js` gets one line for the store, and the rest of it stays as it is.

Tests:
- Draft kept 500 ms after typing; closing 100 ms after a key asks nothing and the words are on the device; after a failed keep it asks.
- Send waits for a preview with a digest of the draft shown; a change after it blocks Send until the new one.
- Each row of 4.8's answer table, and every code of 8.4. **Tripwire:** "went, not saved" draws no Send, no Told, no Not claiming, and it
  survives closing and opening again.
- A sync while he types in "What happened": same node, same cursor. The stored claim becoming "sent" while he types shows body B.
- Body B: a step opens its sheet, the hint order, reject and withdraw, settle off until paid, reopen rules.
- `claims` list: totals over open claims only, cashless out of received, "-" for nothing, quiet badge from `quietItems`.
- Money: the row is not drawn with no told claim, nor for the office; once one is told, it is, for the owner and for the supervisor. The money total does not wait for
  `claims`. **Tripwire:** the claims store held back for good, and the total still draws.

### 11.4 Slice 3

- `insurers`: add, change, remove with its question, problems in order, offline off, the office locked, a garage copy without its
  money fields refuses to save.
- `busPaper` with insurance opens the policy for `insurance`, locks for the others. **Tripwire:** no file box and no Remove in what it draws.
- `fleet.js`: insurance row and badge from `Insure.stateOf`; no badge when off the road or not seen.
- `incident`: seat picked, changed, none; 6 photos; `markTaken` in the same write; an accident shows Prepare and no second incident is
  written; another kind closes. `busAdd` with `{ reg }`.
- The existing suites for these files stay green with no change; where one pins the old behaviour on purpose, say so in the commit.

### 11.5 Slice 4

- `loadAttention` in `test_next_owner.js` gains `claimrules.js`, `insure.js`, `ui/policy.js`, `ui/claims.js`, in the order v2's index.html loads them. The fixture gets one bus
  expired, one soon, one with nothing, a claim not told (one late, one not), a quiet one, one to look at again, and a suggestion.
- The parity test then compares ids, order, unranked and count for every role. **Tripwire:** remove one of each new kind from the fixture and it
  goes red, so the parity is not between two empty lists.
- Each new row opens its own sheet, from the Inbox and from Today; every other kind still opens `inboxItem`; no insurance row from `busPaperRows`.

### 11.6 Slice 5

**5a, first commit.** `kit.js` (`clean`, `dirty`, `depth`), `app.js` (`onData`, `swap`, name and args on the handle), `desk.js` (the same names on the pane's handle),
`insurewords.js`, `insurance.css` from 1.4 as it stands, stubs for the five new files, the list in `index.html` (stylesheet with the others; `insurewords.js` after
`words.js`; then the screens and sheets) and in `sw.js`. `test_next_insurewords.js`: every code of every rule module has words; every word id from v2 is
identical to v2's table; a refusal as the office and as the owner gives different words. **Tripwire:** change one letter of one word and it goes red.

Tests for 5a in `test_next_kit.js` and `test_next_desk.js`: `clean()` then close asks nothing; typing after `clean()` asks again; a `confirmClose` sheet asks in its own words after `clean()`
and typing; a third sheet opens, saves, and the second is back with its own data; `back: false` does not; the pane's handle has the
three names; `onData` runs once per draw and not after `off()`.

**5b, last commit.**
- `app.js`: office tabs. `desk.js`: the item after `people`, `countOf`. `words.js`: `insurance`. `profile.js`: 2.6. `sw.js`: the cache name up by one.
- Tests changed on purpose, and only these: `test_next_frame.js` UX table, office tabs `['people', 'insurance', 'reviews']`, home unchanged; `test_next_desk.js` `ids('office')` `['people', 'insurance', 'reviews']` and
  `['people', 'insurance']` without `crewReviews`, the item in the owner's and supervisor's lists, "two places" in its browser part becomes three;
  `test_next_caps.js` gains the screen `insurance` and the two modules in its lists. **Nothing is added to ALLOWLIST.**
- One walk-through in a real Chrome (`next_cdp.js`), at 360 x 740, 1024 x 768 and 1366 x 768, office and owner: start the walk, three buses by keyboard only, Stop asks nothing; renew from
  the Inbox in two presses; an accident to a prepared claim; a save refused as `stale-unresolved` read on the policy and in Profile. Screenshots at each width. The fixture needs a bus with no policy, or `ins-fill` is not drawn.
- `scripts/predeploy-gate.sh` green. Measure the first draw of Insurance and Save and next on the fixture and write the numbers with the commit;
  no target is claimed here.

### 11.7 Where the tests stood on 2026-12-15

| Suite | Result on this working tree | After 5b |
|---|---|---|
| `test_next_caps.js` | 3 failures: owner, supervisor, office hold the insurance and claim caps with no control | 0 |
| `test_next_owner.js` | 1 failure: Next still draws an Insurance `busPaper` row, v2 does not | 0, with the fixture raising all four kinds |
| `test_next_frame.js` | 0 | 0, with the office's tabs changed on purpose |
| The rest of `test_next_*.js`, the v2 suites, the predeploy gate | Not run for this document | All green |
