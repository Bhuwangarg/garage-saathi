# Saathi Next small rules: eleven points (UI)

Slug: `saathi-next-small-rules`. Stage 2 of the pipeline (`docs/v2/PIPELINE.md`). It builds the points of
`saathi-next-small-rules-ux.md` and leaves a builder no decision. Code read at `76fe105`. Where it says nothing,
`saathi-next-ui.md` (components, states, copy) and `saathi-next-parity-ui.md` 2.2 (a step inside a sheet) hold. No
colour, token, animation, script file or tab is added. All words are in section 7.

## 0. True of every point

- **A save** goes to the phone first, through `ctx.write`, and is sent later. Without a signal the toast is
  `shSavedPhone`; a save the phone itself cannot make says `shNotSaved`. Only R2 needs a connection.
- **Refused by the server** shows as it does today: the note at the top, then Profile, Not sent (R6e). The server's
  sentences below are exact; `WHY` in `next/screens/profile.js` gives each its word.
- **Still arriving, and empty,** are as the screen has them today wherever a point does not name them. The desk draws
  every point from the same functions.
- **Two capabilities** join `PERMS` in `v2/caps.js`. `markPaid` also joins the `gates` of Store; `correctOdometer`, drawn in
  Next only, joins `RETIRED` as `busTiming` did. `test_v2_router.js` counts them (48 becomes 50), and `test_next_caps.js`
  wants a control for each. **Two sheets** are new, `pfPin` and `odoFix`; `test_next_s10.js` wants an `adPl_` label for
  each, registered beside the sheet's other words as `ontime.js` does it.
- **Every new check is broken once on purpose** and seen red; "red" below names the break. `test_small_rules.py` and
  `test_stock_lines.py` are new; the first asks for port 0, as `test_its_lookup.py` does. PINs in tests are made at random.

## 1. R1. Bill marked paid

- **Where.** `next/screens/counter.js` `billBody`: the button asks `ctx.can('markPaid')` where it asked `bills`, with
  `control: 'bill-markpaid'`, declared on `ctBill`. The step in `next/sheets/suppliers.js` draws the same body and
  follows. `next/screens/money.js` `billsSpec`: a row opens `ctBill` with the bill's id, and the sheet gets `fresh`, so a
  paid bill leaves the list. `v2/screens/store.js`, the older app, asks `markPaid` for its button (line 1912) and for the
  choice Unpaid or Paid in its delivery form (line 1889); without it the choice is not drawn and the bill is unpaid.
- **Who.** `markPaid: ['owner', 'supervisor']`. `bills` stays. The storekeeper has the badge Paid or Unpaid and every
  total as today, and nothing where the button was.
- **States.** Offline: the bill reads Paid on this phone. Done: the sheet closes, as today. Somebody else marked it
  meanwhile: `markPaid()` reads the bill again and writes nothing, as today.
- **Fields.** `purchases`, as today: `paymentStatus`, `paidAt`, `paidBy`, `updatedAt`.
- **Server.** `_guard_rules`, store `purchases`, not the owner or a supervisor. A bill that is here: a change of nothing
  but `PURCHASE_STAFF_FIELDS` is refused, "only the owner or a supervisor marks a bill as paid"; any other change, "a bill
  cannot be changed after it is entered"; a delete as today. A new bill is stored as `pending`, `paidAt` and `paidBy` empty.
  Contract 4.4, row `purchases`, and the line on bills in section 12 say so.
- **Two at once, answer lost.** Both mark it: it is paid, with the day and name that arrived last. A lost answer: the
  same `sending` comes again and is taken once.
- **Older phone.** A storekeeper's still has the button. The mark is refused with the first sentence, and the bill reads
  Paid on that phone until they drop the change.
- **Tests.** `test_small_rules.py`: storekeeper refused with that sentence, owner and supervisor taken, a new bill sent as
  paid stored as not paid (red: the clause taken out). `test_next_suppliers.js`: the body for all eight roles, a button
  for two; `test_v2_store.js`: no button and no choice for the storekeeper (both red: `bills` asked again).
  `test_next_owner.js`: a row of Money's list opens the bill (red: no act). Changed on purpose, they assert the old rule
  or its sentence: `test_blist.py`, `test_guardwrite_v2.py`, `test_push_base.py`, `test_push_base_fields.py`.

## 2. R2. Change your PIN

- **Where.** `next/screens/profile.js` `profileBody`: the row `pfPin`, icon `key`, `control: 'profile-pin'`, first in the
  group that holds Garage setup and Staff logins, so that group is drawn for everyone. It opens the sheet `pfPin`: three
  `K.field`s of type `password`, numeric, four digits, a red line under them (`sh-err`, `role="alert"`), one button.
  **Who:** whoever is signed in; no capability.
- **States.** Not filled in: button off, hint `pfPinNeed`. `pfPinDiffer` and `pfPinSame`: said on the phone, nothing sent.
  Offline: `shOffline` as the hint, button off until the phone is online. Asking: `pfPinSaving`; a sheet closed meanwhile
  still takes the answer and says it in a toast. Wrong (403): `pfPinWrong`, first field emptied and in focus. Too many
  (429): `pfPinLocked`, minutes rounded up. Forbidden (400): `pfPinNo`. Any other answer: `shNotSaved`. No answer, or one
  without a token: the phone signs in once with the new PIN; let in means done, refused means not changed (`shNotSaved`),
  no answer again `pfPinUnsure`. Done: the sheet closes, toast `pfPinDone`.
- **Written.** No record. Where the phone keeps a PIN for signing in without a signal (every role but owner, supervisor
  and crew manager) the kept one is replaced: `SignIn.keepPin`, which `next/signin.js` hands out in one line.
- **Server.** `/auth/setpin` for oneself, in this order. Four digits, as today. No `old`: 400, "type the PIN you use now
  as well". `pin_refusal`: 400, "choose a different PIN", which costs no try. `reserve_attempt` on the sign-in's own
  counters: 429 with `retryAfterSec`. Present PIN wrong: 403, "the PIN you use now is not right", and the try stays
  counted. Right: `release_attempt`, then a new `change_own_pin(uid, old, new)` beside `set_pin`, which writes only where the
  salt is still the one it checked. Answer: `ok` and `token`, made with the new salt. It is 403 and not 401 because the
  app takes a 401 for the end of the session. A PIN made for somebody else is as today.
- **The phone.** `Sync.changePin(old, pin)` in `v2/sync.js`, through `loginCall`, which hands on `retryAfterSec` too. No
  tick starts while it is out, and a 401 on the old token in that time is a late answer, not a sign-out. The new token goes
  into memory and storage first. `sessionDead` in another tab takes a newer token of the same person from storage.
- **Two at once, answer lost.** Of two changes at once the second reads `pfPinWrong`. The person's other phones get a 401,
  show the sign-in page (`siSignedOut`), and keep what waits there until they sign in.
- **Older phone.** The app at `/v2/`: `pinSheet` and `savePin` in `v2/screens/me.js` get the field `mePinNow` and call
  `changePin`. The oldest app's form is refused; it says that the server was not reached, and the PIN stays.
- **Tests.** `test_small_rules.py`: none, wrong, right and forbidden; five wrong ones close the sign-in too; the new token
  opens `/pull`, the old one does not (red: present PIN not compared; try not counted; old salt used).
  `test_next_login_line_browser.js`: the answer is lost and the person stays signed in, and later signs in offline with the
  new PIN (red: no sign-in to find out; `keepPin` not called). `test_next_frame.js`: the row for eight roles. Changed on
  purpose: `test_alist.py`, `test_request_boundary.py`, `test_v2_signin_browser.js`, `test_v2_me.js`.

## 3. R3. Take back a report

- **Where.** `next/screens/me.js` `reportsHtml`. A report that is `open` and has no `jobId` is a pressable row
  (`act: 'meTakeBack'`, its id) with `meTakeBack` in the tint of an action (`ct-tint`) before the badge Sent.
- **Who.** The driver and the conductor, whose page this is, for their own reports (`reports()`). No capability.
- **States.** Pressed: `K.dialog` with `meTakeBackT`, `meTakeBackMsg` (what was reported) and `meTakeBack`. Then the report is
  read again on the phone; answered or with a card by now: `meTooLate`, nothing written. Done: the badge reads
  Cancelled, toast `meTaken`. Never sent yet: it goes once, already cancelled, which the server takes. Refused:
  `pfWhyReport`. Empty: no group, as today.
- **Fields, server.** `driverreports`: `status: 'cancelled'`, `resolvedAt`, `updatedAt`. `_guard_rules` takes this from the
  reporter already, and refuses it once the report is answered or has a card: "this report is already being dealt with".
- **Two at once, answer lost.** Card first: refused. Taken back first, and a card made on a phone that had not heard:
  `answerReport` writes `addressed` and the card's id, that stands, and the row reads Job card made. So it is too when the
  card was made earlier than the take-back and comes after it (`push()`, `_answered_all_the_same`): the card is there, and
  the report has to lead to it. The Inbox drops the report when the cancel arrives (`unsafeRows` wants `open`). A lost
  answer: the same record again is taken once, also a report that was filed, answered since and sent again.
- **Older phone.** It has no such row. Every version knows the status: the oldest app has always written it.
- **Tests.** `test_next_me.js` (new): open without a card pressable, with a card, answered or cancelled not; read again
  before the write (red: `jobId` not looked at; the second read left out). `test_small_rules.py`: a take-back after the
  card is refused, one before it stands (red: the clause taken out); a card from before the take-back, arriving after it.

## 4. R4. Correct the odometer

- **Where.** A new slot `busFoot`, one line in `next/screens/fleet.js` `busSpec`: the last thing in the body, after New job
  card, where `saathi-next-ui.md` 7.4.2 puts the owner's last group. `next/sheets/busadmin.js` fills it with one row
  (`baOdoFix`, icon `wrench`, `control: 'bus-odofix'`, none for a bus without a reading) and defines the sheet `odoFix`.
  **Who:** `correctOdometer: ['owner']`.
- **The sheet.** `baOdoNow` with the reading and its day; the field `baOdoRight`. When `lastServiceOdo` is above what is
  typed: `baOdoSvcWhy` and the field `baOdoSvc`, filled with what was typed. Then `baOdoHigher`: the newest five diesel
  fills, AdBlue fills and job cards of this bus above what is typed, with day and reading, not pressable. One button.
- **States.** Nothing typed, 0, or not lower: button off, `baOdoLower`. Service above the reading: `baOdoSvcHigh`. Fills and
  cards still arriving: one quiet row `kitLoading`, the field works. None higher: no group. Pressed: `K.dialog` with
  `baOdoAsk` and `baOdoAskMsg`; then the bus is read again, and when its reading is not the one shown, `baOdoMoved`, the
  sheet drawn anew, nothing written. Done: `baOdoSaved`. Refused: `pfWhyOdoMoved`.
- **Fields.** `buses`: `odometer`; `odometerAt`, now; `lastServiceOdo`, only when it was asked; `odoFix: { was, svcWas,
  at }`, and `wasBefore`, what the corrections of this bus that still wait on this phone had replaced; `updatedAt`.
- **What else holds the wrong number.** A fill keeps it until "Edit this fill"; the pump's form (`lastReading`) takes the
  highest of the bus and its fills, so until then it asks for a reading above the wrong one. A job card keeps it until it
  is put right on the card, and holds up the next card in the same way (`lastOdo`). Gate checks hold no reading. The next
  service is the last service plus the interval, so it is right as soon as both readings are.
- **Server.** `push()`, store `buses`: `lowering` is the owner's alone; for `jobcards` it stays as it is. A supervisor's lower
  reading goes back to the stored one and the rest of the record lands. `odoFix` in `touched` from anyone else is
  refused, "only the owner corrects the odometer of a bus". From the owner, `odoFix.was` or one of `wasBefore` equal to the stored reading: the
  three readings stand as sent, even from an old copy, which today loses them without a word. Not equal: refused, "the
  reading of this bus changed after it was opened". `_merge_stale_fields`: a record without `base` and `touched` that brings
  `was` or `svcWas` again does not raise the reading, nor does one with a number put down before that: the server keeps them
  all (`odoWrong`, its own field). Contract 4.4, row `buses`, says so.
- **Two at once, answer lost.** A fill with a right, lower reading in between changes nothing: the wrong one is still the
  larger, so the correction stands. Sent twice: nothing is left of the second (`sending`).
- **Older phone.** No version offers a supervisor a lower bus reading, so no screen loses anything. It shows the wrong
  number until its next pull.
- **Tests.** `test_small_rules.py`: owner, supervisor, moved reading, old copy, a whole record of the oldest app (red: the
  owner alone not asked; `was` not compared; the wrong number raised again). `test_next_s1.js`: the row for one role, the
  second field, the fields written (red: the service not asked). Changed on purpose: the lower bus reading of a
  supervisor in `test_push_base.py` and `test_pg_live.py`; the one on a job card there stays.

## 5. R5. ड्यूटी खत्म

Words only: no state, field or server rule. An older phone shows the old word until it has updated.

| Place | Today | New |
|---|---|---|
| `next/screens/me.js` `meCheckOut`; `next/screens/profile.js` `pfCheckOut` | छुट्टी लगाएं | ड्यूटी खत्म |
| `me.js` `meNoteCheckedOut`; `profile.js` `pfCheckedOutToast` | {0} बजे छुट्टी लगी | {0} बजे ड्यूटी खत्म हुई |
| `profile.js` `pfCheckingOut`; `v2/screens/me.js` `meCheckingOut` | छुट्टी लग रही है | ड्यूटी खत्म हो रही है |
| `v2/screens/me.js` `meCheckOut`, `meOut`; `i18n-hi.js` `checkout` | छुट्टी | ड्यूटी खत्म |
| `v2/screens/me.js` `meCheckedOutAt` | {0} पर छुट्टी लगी | {0} पर ड्यूटी खत्म हुई |
| `TRAINING_MANUAL.html` lines 527, 787, 971, 1052 | the old button | the new one |

**Test.** `test_next_me.js`: no Hindi word registered in Next, `v2/screens/me.js` or `i18n-hi.js` holds छुट्टी (red: one put back).

## 6. R6. Six small faults

### 6.1 R6a, and with it R6d. A stock line moves the count once

- **Where, who.** No screen, role or word changes. Every flow that changes a count already writes a stock line: issue,
  stock arrived, shelf count, the parts of a deleted job card.
- **What the phone sends.** `v2/sync.js` `push()` puts `"lines": 1` beside `data` on every `parts` and `ledger` record: this
  phone's counts go by its lines. `countWrites` in `next/screens/counter.js` and `v2/screens/store.js` gives the line of a
  shelf count one more field, `counted`, the number that was counted; `receiveWrites` in both gives each line of a delivery
  `rate`, what each cost, 0 when nobody typed it. A count and a delivery are saved in one write (`DB.putMany`), all of it or
  none, and listed lines first: audit, lines, parts; lines, supplier, bill, parts.
- **Server.** `push()`, only for records with the mark, in the one lock that already makes pushes wait for each other:
  1. The push's other records go first, then the counts are worked out, then its `parts` are taken.
  2. A `ledger` row stored for the first time moves its part: `in` adds, `out` takes off. A row that is here already moves
     nothing, nor does one without a time or a number above 0. A part that is not in the push is stored at once, with a
     new stamp.
  3. A row with `counted` sets the count: that number, and on it every row of the part in the book, this push's too, whose
     time is later. Its time stays on the part as `countedAt`, the server's own field like `wholeAt` (`_SERVER_ONLY`), kept
     over every write. A row, or a count, whose time is not later than `countedAt` moves nothing. A row's time is its stamp,
     and the phone stamps it after the copy of the part it was made on (`putMany` in `v2/db.js`), whatever its clock says.
  4. Of a part the server holds, the `qty` sent is not read. The count just worked out goes in before the replay check, and
     the part is judged by the stamp it had before this push. Where the phone sent another number the part is stored above
     both stamps, replay or not, so that phone takes it with its next pull. Nor is the `unitCost` sent: the average is worked
     out from `rate`, on the count and the price the part has when the line comes. A line without `rate`, saved before the
     update, leaves the price as the part says it.
  5. A part that comes with lines of its own is never `stale`: when it is the older one its other fields are left, and the
     answer is `applied`. An older one without lines, a name or a price, is `stale` as today.
  6. A part that is not here, or is here as deleted, is not moved by a row; it is stored as sent, its lines in it. Later
     such a line of its maker's moves nothing when it is stamped no later than the part (`madeAt`).
  7. `stockmoves` is written as today, from the lines that moved the count; a line with `counted` accounts for all it
     changed. `wholeAt` goes when lines move it, so a whole count of an older phone from before is `stale`, as today.
- **States.** The phone shows its own count at once and the right one after its next pull. Refused: only what is refused today.
- **Two at once, answer lost.** These cases are the test, from a book of 10:

| Case | The book after |
|---|---|
| Two phones each take 2, both send 8 | 6, and both phones show 6 |
| The same request twice | 8 |
| 2 taken, the answer lost, 3 more taken, all sent again | 5 |
| 2 taken before a count of 9, arriving after it | 9 |
| 2 taken after a count of 9, arriving before it, with it or after it | 7 |
| A lost answer, a colleague's change, sent again (R6d) | both counted, nothing under Not sent |
| Two tabs of one phone: the part goes with one line, the other line goes alone | both counted |
| An older phone sends its whole part | judged whole by its stamp, as today |
| An older phone counts 9; 2 taken before that arrive later | 9: when it counted is in its audit |
| The same, that count refused because a colleague had taken 1 since; 10 were there | 7: the count was not taken, so all 3 are |
| Counted at 9; then 3 taken on a PC that started an hour slow, with no signal | 6 |
| Two deliveries of one part, 10 at 100, from two phones without signal | both prices in the average, whichever comes first |

- **Older phone.** No mark, so nothing changes for it; until it has updated it can still overwrite a count. A shelf count
  saved before the update and sent after it has no `counted` on its line: the number is read from its `audits` record, or,
  where that comes later, the line moves the count by the difference it found.
- **Limits.** Of a count this phone had not heard of, only the clocks say whether a line came before it: a clock that was put
  wrong since the last pull can put the line on the wrong side, and the next count puts it right. A count that finds no
  difference writes no line, as today. The average goes by what is on
  the shelf when a delivery comes, so parts taken before it on a phone without signal count in it as still there.
- **Contract.** 4.4, row `parts`: "last write wins and somebody's decrement is lost" makes way for these rules; 4.7: `lines`.
- **Tests.** `test_stock_lines.py`: the table (red: a row here already moves again; `qty` read from the part; `countedAt` not
  compared; a line without its part ignored; the book read before this push's rows are in it). `test_seam_data_line.js`:
  the first three and R6d with real phones and lost answers (red: rule 5 taken out). `test_pg_live.py`: the first two.
  `test_next_counter.js`, `test_v2_store.js`: `counted`.

### 6.2 R6b. The same new supplier twice

- **Server.** `push()`, before the replay check: a live `vendors` record without `extId`, whose id is not here, or is here as
  folded. When a live supplier has the same name (trimmed, inner spaces as one, lower case: `sameName` in `counter.js`)
  and not another tax number, this id is stored as `{ id, name, _deleted: true, sameAs }`, above the stamp it came with, so
  its phone takes it. `phone`, `gstin`, `city`, `email`, `category` and `notes` that the first lacks are filled in; what it
  has stays, and what the second says otherwise goes to the end of its `notes`. Answer: `applied`. No role is refused. One
  that was folded stays with the first, which has its bills, though its phone gives it another tax number before it hears.
- **Its bills** go to the first: those that are here are stored again under it, and one that comes later, its picture having
  taken its time, is put under it as it comes. So a name put right on the first loses no bill.
- **States.** The phone shows two suppliers until its next pull, then one. No word. Until then `finder()` in `suppliers.js`
  finds a supplier by the name on the bill when the id is of a deleted one, so all stand under the first.
- **Two at once, answer lost.** The second push waits for the first and is folded. Sent again: folded already, nothing to
  fill in, nothing stored. An older phone is covered too: the rule is the server's.
- **Tests.** `test_small_rules.py`: two phones, one live supplier; details filled, others noted; another name, another tax
  number, an `extId` and existing doubles left alone; its bills, before, with and after it; sent twice (red: capitals
  compared; `extId` not looked at; the bills left where they were). `test_next_suppliers.js`: a bill with
  the folded id counts for the first (red: `finder()` without the name).

### 6.3 R6c. A list that moves

- **First the proof.** A new check in `test_next_press_browser.js`: the Inbox is scrolled, a record arrives, the finger comes
  down 200 ms later. It must open the row that was under the finger. If it is green on today's code, nothing is built.
- **Where.** `next/session.js`: `refresh()`, which draws what a pull brought, asks `redraw({ arrived: true })`. That draw waits
  until no `pointermove`, `scroll` or `wheel` has come for 600 ms, at most 3 seconds, then goes through `Kit.afterPress` as
  today. Any other redraw asked for meanwhile, a save or a tab, draws at once and takes this one with it. Since 25 December
  what sync has to say asks the same way: the signal gone or back, a change refused, a photo that could not be sent. It drew
  at once, and the moment the signal is back is the one in which the most arrives: that went with it, under a moving finger.
- **A page just opened** (25 December). It drew its rows from the first of its stores and moved them when the others were
  read: the buses by number, and then by who is in the workshop; what stands at the foot of Money, Tonight and the Counter by
  a row or by a screen. Now such a page is grey until all its stores have been read once, which is a moment: `ensureLoaded`
  in `next/screens/today.js` says whether it still waits. A read that is refused is no reason to wait, and the Counter's two
  tiles never do. Insurance says that it could not be checked which buses run once the asking is over, not while it goes on;
  and what the server answers by itself (which buses run, the reviews) and the GPS events put a list that stands in another
  order only under a still hand.
- **Signed in again on the page left open** (25 December). What a page has asked for belongs to the copy in memory,
  `S.cache`, and every sign-in begins a new one. It was remembered for as long as the page was open, so after the session's
  12 hours nothing was read again: Today and Money said "Loading", the Inbox missed rows, and the Counter said that no shelf
  had been counted, until the app was closed and opened.
- **A login being made** (25 December). Its records are saved first and the sheet is drawn again for that, so "Working" went
  within a moment. The row that stands there then, New PIN or the bus's own, says it until the answer comes (`making` in
  `next/sheets/logins.js`; `test_next_login_line_browser.js` L5, L6).
- **Who, words, fields, server.** Everyone; none. On a page nobody touches nothing is later than today. An older phone: as today.
- **Tests.** The check above (red: the wait taken out), once more with the signal going in that moment (red: the status drawn
  at once); a still page draws at once (red: the wait made unconditional). `test_next_memory_browser.js`: every place of
  every role after a second sign-in against a fresh open, and what stands on a page before and after its data is read.

### 6.4 R6e. A refused change

- **Where.** `next/screens/profile.js` `refusedBody`: the row is pressed, the two pills go. It opens a step (`NextStep`) in
  `pfRefused`: the record's name, `pfWhyHead` with the reason, `pfWhenHead` with day and time, `pfMineShown`, and three
  buttons. `pfOpenIt` closes this sheet and Profile, then opens the record 300 ms later, as the counter's `swap` does:
  job card `job`; bus `bus`; crew record, incident, crew note `person`; part, stock line `part`; fuel fill `fuelFill`; bill
  `ctBill`; supplier `supplier`; trip `trip`; breakdown `breakdown`; with insurance in the app, a policy `policy` and a claim or
  a note on one `claim` (what was refused of one bus's policy is one row: insurance UI 2.6). `pfAgain` is `Sync.retry`. `pfDropMine` asks as
  Discard does today, then `Sync.discard`, which fetches the server's copy again.
- **Who.** Whoever's change it is. No capability; a sheet that is not for them says so itself.
- **States.** Another kind of record, or one deleted on this phone: no `pfOpenIt` and no `pfMineShown`. A sentence the app does
  not know: shown as it came. Offline: all three work, the server is asked later. Dropped or sent again: back to the list;
  settled in another tab: the same. List empty: `pfNotSent`, as today.
- **Fields, server, older phone.** None of its own: the page is about this phone. Saving the opened record takes it off the
  list, as every save does.
- **Tests.** `test_next_refused.js`: each kind opens its sheet with its id; the known sentences in Hindi; dropping asks first (red:
  a kind left out; `WHY` without a sentence, compared with the sentences in `sync_server.py`; no question).

### 6.5 R6f. A picture that cannot be opened

- **Where.** The `change` handler of `stockSpec` in `next/screens/counter.js`, which returns without a word when `shrink`
  gives nothing. It now shows `ctPhotoBad` under the photo (`sh-err`, `role="alert"`) and empties the file box, so the same
  picture can be chosen again. The next good picture takes the line away. The same in `checkSpec` (`profile.js`,
  `pfPhotoBad`) and `reportSpec` (`me.js`, `mePhotoBad`).
- **Who, states.** Whoever has the form; offline the same. An earlier picture and all typing stay. Nothing is written or
  sent, so the server and older phones have no part in it.
- **Tests.** `test_next_stockin.js` and `test_next_me.js`: a file that is no picture (red: the handler returns silently).

## 7. Words

Hindi is a draft. Words that exist stay: `shSavedPhone`, `shNotSaved`, `shOffline`, `kitLoading`, `siSignedOut`,
`pfSentAgain`, `pfDiscardTitle`, `pfDiscardMsg`, `pfNotSent`. `pfFix` goes. In a row each id stands beside its own words.

| Id | English | Hindi |
|---|---|---|
| `pfWhyPaid`<br>`pfWhyBill` | Only the owner or a supervisor marks a bill as paid.<br>A bill cannot be changed after it is entered. | बिल चुकाया गया है, यह सिर्फ़ मालिक या सुपरवाइज़र लिखते हैं।<br>दर्ज होने के बाद बिल नहीं बदला जा सकता। |
| `pfPin`, `adPl_pfPin` | Change your PIN | अपना PIN बदलें |
| `pfPinNow`, `mePinNow` | The PIN you use now | अभी का PIN |
| `pfPinNew`<br>`pfPinAgain` | New PIN<br>New PIN again | नया PIN<br>नया PIN फिर से |
| `pfPinSave`<br>`pfPinSaving` | Change the PIN<br>Changing | PIN बदलें<br>बदल रहे हैं |
| `pfPinNeed` | Type all three, four digits each. | तीनों भरिए, हर एक में चार अंक। |
| `pfPinDiffer`<br>`pfPinSame`<br>`pfPinWrong` | The two new PINs are not the same.<br>That is the PIN you have now.<br>The PIN you use now is not right. | दोनों नए PIN एक जैसे नहीं हैं।<br>यह तो आपका अभी का PIN है।<br>अभी का PIN सही नहीं है। |
| `pfPinLocked`<br>`pfPinNo` | Too many wrong PINs. Try again in {0} min.<br>This PIN cannot be used. Choose another. | कई बार गलत PIN डाला गया। {0} मिनट बाद फिर कोशिश कीजिए।<br>यह PIN नहीं रखा जा सकता। दूसरा चुनिए। |
| `pfPinUnsure` | No answer came. The PIN may have changed. When asked to sign in, try the new PIN first, then the old one. | जवाब नहीं आया। PIN शायद बदल चुका है। लॉगिन माँगा जाए तो पहले नया PIN डालिए, फिर पुराना। |
| `pfPinDone` | PIN changed. Your other phones will ask for the new one. | PIN बदल गया। आपके दूसरे फ़ोन नया PIN माँगेंगे। |
| `meTakeBack`<br>`meTakeBackT` | Take back<br>Take back this report? | वापस लें<br>यह रिपोर्ट वापस लें? |
| `meTakeBackMsg`<br>`meTaken` | {0}. The supervisor will no longer see it.<br>Report taken back | {0}। सुपरवाइज़र को यह अब नहीं दिखेगी।<br>रिपोर्ट वापस ली गई |
| `meTooLate`<br>`pfWhyReport` | This report is already being dealt with. It cannot be taken back now.<br>This report is already being dealt with, so it was not taken back. | इस रिपोर्ट पर काम शुरू हो चुका है। अब वापस नहीं ली जा सकती।<br>इस रिपोर्ट पर काम शुरू हो चुका है, इसलिए यह वापस नहीं ली गई। |
| `baOdoFix`, `adPl_odoFix` | Correct the odometer | मीटर की रीडिंग ठीक करें |
| `baOdoNow`<br>`baOdoRight`<br>`baOdoSvc` | Written now<br>Right reading, km<br>Reading at the last service, km | अभी दर्ज<br>सही रीडिंग, किमी<br>पिछली सर्विस की रीडिंग, किमी |
| `baOdoLower`<br>`baOdoSvcHigh` | Type a reading lower than {0} km.<br>The last service cannot be above the right reading. | {0} किमी से कम रीडिंग लिखिए।<br>पिछली सर्विस सही रीडिंग से ऊपर नहीं हो सकती। |
| `baOdoSvcWhy` | The last service is written at {0} km, which is higher. The next one is counted from it. | पिछली सर्विस {0} किमी पर दर्ज है, जो ज़्यादा है। अगली सर्विस उसी से गिनी जाती है। |
| `baOdoHigher` | Also higher; each is corrected on its own page | ये भी ऊपर हैं; हर एक उसी के पन्ने पर ठीक होता है |
| `baOdoSave`<br>`baOdoAsk`<br>`baOdoSaved` | Save the reading<br>Correct it to {0} km?<br>Reading corrected | रीडिंग दर्ज करें<br>{0} किमी लिखें?<br>रीडिंग ठीक हुई |
| `baOdoAskMsg` | {0} had {1} km. Fills and job cards are not changed. | {0} पर {1} किमी दर्ज था। डीज़ल और जॉब कार्ड नहीं बदलते। |
| `baOdoMoved` | The reading changed while this was open. Look again. | यह खुला था तब रीडिंग बदल गई। फिर देखिए। |
| `pfWhyOdoOwner`<br>`pfWhyOdoMoved` | Only the owner corrects the odometer of a bus.<br>The reading of this bus changed after you opened it. Drop your change, look at the bus, then correct it again. | बस के मीटर की रीडिंग सिर्फ़ मालिक ठीक करते हैं।<br>आपके खोलने के बाद इस बस की रीडिंग बदल गई। अपना बदलाव हटाइए, बस देखिए, फिर ठीक कीजिए। |
| `pfWhyHead`<br>`pfWhenHead` | Why<br>When | वजह<br>कब |
| `pfOpenIt`<br>`pfAgain`<br>`pfDropMine` | Open it<br>Send again<br>Drop my change | खोलें<br>फिर भेजें<br>मेरा बदलाव हटाएं |
| `pfMineShown` | It opens with your change in it. Put it right and save, or drop it. | यह आपके बदलाव के साथ खुलेगा। ठीक करके दर्ज कीजिए, या बदलाव हटाइए। |
| `ctPhotoBad`, `pfPhotoBad`, `mePhotoBad` | This picture could not be opened. Take it again. | यह फ़ोटो खुल नहीं सकी। फिर से लीजिए। |

## 8. Build cut

Four slices. No file is in two of them, so four builders can work at once after the first step.

**First step, by the builder of slice 1, alone:** the two capabilities in `v2/caps.js` and the count in `test_v2_router.js`.
`test_next_caps.js` is red from then until slices 2 and 4 are in.

| Slice | Points | Files it owns |
|---|---|---|
| 1. Server | R1, R2, R4, R6b, then R6a, one after another | `sync_server.py`, `docs/v2/plan/v2-contract.md`, `v2/caps.js`; tests: `test_small_rules.py`, `test_stock_lines.py`, `test_v2_router.js`, `test_blist.py`, `test_guardwrite_v2.py`, `test_push_base.py`, `test_push_base_fields.py`, `test_alist.py`, `test_request_boundary.py`, `test_pg_live.py`, `test_seam_data_line.js` |
| 2. Store | R1, the field `counted` of R6a, R6f in Stock arrived | `next/screens/counter.js`, `next/screens/money.js`, `v2/screens/store.js`; tests: `test_next_counter.js`, `test_next_suppliers.js`, `test_next_owner.js`, `test_next_stockin.js`, `test_v2_store.js` |
| 3. The person's own page | R2, R3, R5, R6e, R6f in the other two forms, the mark `lines` of R6a | `next/screens/profile.js`, `next/screens/me.js`, `next/signin.js`, `v2/sync.js`, `v2/screens/me.js`, `i18n-hi.js`, `TRAINING_MANUAL.html`; tests: `test_next_me.js`, `test_next_refused.js`, `test_next_frame.js`, `test_next_login_line_browser.js`, `test_v2_me.js`, `test_v2_signin_browser.js` |
| 4. Bus and lists | R4, R6c | `next/sheets/busadmin.js`, `next/screens/fleet.js`, `next/session.js`; tests: `test_next_s1.js`, `test_next_press_browser.js` |

**Shared lines.** `next/index.html` and the file list in `next/sw.js`: none, because no script is added. Words: each file
registers its own, the `adPl_` labels too. `WHY` in `profile.js`: slice 3 adds every sentence of this doc, R1's and R4's too.

**At the join.** Slice 1 is merged first, then 2, 3 and 4 in any order, then `scripts/predeploy-gate.sh`. Two suites need
two slices and are green only there: `test_seam_data_line.js` (the mark of slice 3) and `test_next_login_line_browser.js`
(the server of slice 1). Server and phone files go live in one deploy; an old server ignores the mark and nothing is lost.
