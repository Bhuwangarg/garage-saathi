SHIP. Walked as the crew manager on a night and as the owner at month end, the flow holds what stage 1 promised; one should-fix and six nits, none of which loses or hides a mark.

# Crew hazri: review, the flow

**Stage 5 of `docs/v2/PIPELINE.md`. Slug: `crew-hazri`. One lens: the flow, as the person who does the job.**
Reviewed 2026-12-27 at `894f63b` on `claude/project-thread-knaref`, read against `crew-hazri-ux.md`,
`crew-hazri-ui.md`, `crew-hazri-contract.md` and `crew-hazri-assembly.md`. Read-only on source: nothing in the repo was
changed, nothing was pushed, production was not touched.

The promises held when walked: a clean night costs 0 taps, and a no-show at the board costs 3 taps both ways. The
owner's month end is 7 taps from the Fleet tab, which is the spec's "about 6". The 06:00 line falls in the right place
on Tonight, the list, the gate check and the Inbox. Offline marks land when the signal comes back. Two managers marking
one man both land, and the later mark is proposed. The listed states are built, and Hindi at 360 px has nothing cut or
overlapping. What is wrong is all in what the screens say. On a running night, a bus with no crew gets a "To settle" card
that speaks about 06:00 in the past tense. The singular cases ("1 nights") were missed in seven strings, one of which
goes out to a crew member on WhatsApp.

## How this was walked

Chrome 109 (`/tmp/c109/chrome109`) over CDP against the real `sync_server.py` on a port of my own, through the repo's
`v2_browser_kit.js`. Everything ran inside the server process, and every name and number was invented. Each login had a
random PIN that was never printed. **The server's clock and the page's clock moved together:** `time.time` was patched
to an offset read from a file, and `Date` was shifted in the page. This made 31 Dec 20:30, 1 Jan 05:59, 06:01, 08:59,
09:00:30 and 09:05 IST walkable for real, including the server's own `close_due` storing the night. Taps were counted by
pressing what a person presses. Scrolling and typing are not taps. All runs were at a load of 1 to 2.3 on the 4-core box
and were **not throttled**, because this lens counts taps and reads words, not milliseconds.

Fixtures, all in the session scratchpad (not the repo):
- **the night**: 5 buses, 10 crew (one with a Devanagari name), crew manager "Test Mohan", supervisor, owner, office.
  First night 20 Dec. Lists for 20 to 31 Dec. Walk: `.../scratchpad/flow/flow_walk_v2.js`, output `run4.txt`.
- **empty**: 2 buses, no crew, no lists. **one**: 1 bus, 1 driver. **many**: 164 crew (107 drivers, 57 conductors) on
  55 buses, 53 on the list. Walk: `.../scratchpad/flow/flow_states.js` (`FLOWV=empty|one|many`).

(`...` = `/tmp/claude-0/-home-user/0838ea12-bdbd-5caf-b888-e77b69fd450c`; screenshots are in `flow/out*/`.)

## Findings, most costly first

### the-flow-1 (should-fix): on a running night, a bus with no crew gets an ended-night card, and it swells Tonight's count

`next/sheets/hazriui.js:191` (`case 'empty': return tt('hzWEmpty', { t: endsAt() })`), word at `hazriui.js:50`. The
count is at `next/sheets/hazrinight.js:108-111`, over `NextHazri.open` (`next/sheets/hazri.js:805`), which includes
tonight.

- **Case.** On 1 Jan at 06:01 the crew manager ticks XX00 HZ 0005, which has nobody on any seat, onto tonight's list. At
  09:05 his Tonight row reads "आज रात अब तक · 2 तय करने हैं" ("Tonight so far · 2 to settle"). He opens it. The night is
  headed "Ends at 06:00 on 2 Jan", and a card under "To settle" says: "On the night's list. Nobody was on its seats at
  06:00, and it had no gate check. Counted for now: did not run". The Hindi has "सुबह 06:00 बजे इसकी सीटों पर कोई नहीं था".
  It is offered with "It did not run" / "Choose who was on it". That 06:00 is 21 hours away, and the bus has not had its
  evening yet. Screenshot: `flow/out/J-hi-night-tonight.png`.
- **The count.** At 06:01 the row read "Night of Thursday, 31 December · 4 to settle", but that night held 2. The other
  2 were tonight's, so the row named one night and gave the total of two.
- **Cost.** Mohan ji is asked whether a bus ran before it could run. The same bus is already on the Inbox as "No crew
  tonight · 2 empty". No mark is wrong and nothing is lost, but the first thing the hazri tells him each evening it
  happens is false. Contract §6 rule 5 raises `empty` on a running night by design, so the fix is in the words and
  perhaps the count. UI D20 gave running-night words to person rows ("board now"), but not to this card. I did not
  walk answering the card mid-evening.

### the-flow-2 (nit): singular words missing where one person, one night or one bus is counted

`next/sheets/hazripersonmonth.js:22` (`hzMsgDuty`) and `:13` (`hzNightsUnit`); `next/sheets/hazrimonth.js:17, 19, 34`
(`hzTotals`, `hzDownloadSub`, `hzCloseBody`); `next/sheets/hazriui.js:55, 63` (`hzWUnset`, `hzAAllRan`).

- **Case** (the "one" fixture: 1 driver; the 30 Dec list never set; he was off on the 31st; the owner settles and closes
  December). The night: "Nobody set the list for this night. 1 buses had crew on the board." and "Yes, all 1 ran". The
  month: "1 duty nights · 0 leave · 0 absent · 1 off", "December 2026 · 1 people". The dialog: "1 people, 31 nights."
  His month: tile "1 nights". **The WhatsApp message that goes to him:** "ड्यूटी पर: 1 रातें" / "On duty: 1 nights".
- **Cost.** UI §5.5 and §8.5 ask for singular words in the one-item, one-person state. Most of those are built
  (`hzOneToSettle`, `hzNoGateOne`, `hzEmptySeatOne`, `hzBusSaveOne`, `hzRanSaveOne`, `hzSettleFirstOne`,
  `hzInboxOne`), but these seven were missed. Only the message leaves the app. A crew member who joined on the 31st
  gets "1 रातें".

### the-flow-3 (nit): the close dialog counts the month's calendar nights, not the nights the hazri recorded

`next/sheets/hazrimonth.js:400` (`m.n`, from `next/sheets/hazri.js:843`, `n: dates.length`).

- **Case.** The hazri began on 30 Dec, so December has 2 recorded nights. The owner taps Close, and the dialog says "1
  people, 31 nights. After this, only you can change a mark in December 2026". Screenshot:
  `flow/out-one/O2-close-dialog.png`.
- **Cost.** Mahalaxmi's first month will start mid-month unless the hazri goes live on the 1st. In that month the owner
  confirms a number that is not what he is closing. The month grid itself shows the unrecorded nights correctly.

### the-flow-4 (nit): "The hazri began on the night of December 2026."

`next/sheets/hazriui.js:163` (`firstName` returns a month name), fed `first: w.first.slice(0, 7)` at
`next/sheets/hazri.js:843`.

- **Case.** In the empty fixture (first night 25 Dec), "Month before" from December opens November, which reads "Not
  recorded / The hazri began on the night of December 2026." The night sheet says it correctly: "…the night of 25
  December." UI §8.5 wants "The hazri began on the night of 1 January."
- **Cost.** One wrong sentence, seen by an owner who pages back past the start.

### the-flow-5 (nit): a garage with no crew gets a "Which buses ran?" question every morning

`hazri_rules.py:285-287` (mirror `next/sheets/hazri.js:209`): contract §6 rule 4 raises `unset` on every ended night
with no list, even when the proposed list is empty. Also `next/sheets/hazrimonth.js:226`.

- **Case.** In the empty fixture (2 buses, no crew, no lists, first night 25 Dec), at 27 Dec 20:30 the crew manager's
  Tonight row reads "Night of Friday, 25 December · 2 to settle". Each ended night asks "Nobody set the list for this
  night. 0 buses had crew on the board." with the answer "Yes, all 0 ran". The month says "Nothing matches" instead of
  UI §5.5's "Nobody is on the hazri", and Close stays blocked until every "all 0 ran" is tapped. Tonight's own night
  shows "Nobody is on the hazri" correctly.
- **Cost.** None at Mahalaxmi today, because it has crew. A new or demo garage starts with a pile of nonsense questions.

### the-flow-6 (nit): words Mohan ji will not read as meant

`next/sheets/hazriui.js:54` (`hzWLate`), `:68` (`hzAStored`), `:70` (`hzMadeReached`), `next/sheets/hazriperson.js:10`
(`hzRestsGate`). These are the spec's own words (UI §14).

- **Case.** Seen in the walk: "Rests on Test Mohan's mark, 20:30" and "Stored at 06:00" on Mahesh's ended night, and
  "board at the gate check, 05:59" on rows. Read from the code and not triggered: "This mark reached the server after
  the night ended." and "… · made 05:40 · reached 08:12".
- **Cost.** "Server", "stored", "reached" and "rests on" are how the system thinks, not how a crew manager talks. Each
  card still offers the right two answers, so he can act without reading them. The fix is a spec change (§14), then the
  words.

### the-flow-7 (nit): the month list cuts the bus number at 360 px in English

`next/sheets/hazri.css:86` (`.hz-mname span` nowrap and ellipsis), as UI line 965 specifies.

- **Case.** 164-crew fixture, 360 px, English. Every conductor row's sub "Conductor · XX00 HZ 0001" needs 149 to 155 px
  in a 146 px column and shows as "Conductor · XX00 HZ 0…". The distinguishing digits are the part that is cut, and real
  registrations ("RJ14 PA 1023") are the same length. Screenshot: `flow/out-many/M1-month.png`. Hindi fits
  ("कंडक्टर · XX00 HZ 0001"), and the night's rows wrap as the spec asks.
- **Cost.** On a phone the owner cannot tell a conductor's bus from the month list. The desk is wide enough, and the name
  is the key.

## What was checked and held

- **Clean night: 0 taps.** Nights 20 to 30 Dec were stored by the server unasked, with 0 items each (8 on duty, 2 off),
  and the Tonight row read "Hazri / Nothing to settle". This held at fleet size too: 164 crew and 53 listed buses gave 7
  stored nights with 0 items, and "Nothing to settle". The assembly had not walked a clean night; this walk did.
- **No-show at the board: 3 taps, both ways.** Taking him off: the seat, "Take Test Mahesh Meena off this seat", "…
  did not come". The server holds `absent`, and the seat is empty. Replacing him: the seat, a free name, "… did not
  come". The server holds Om `absent` and off the seat, with Gopal on XX00 HZ 0003 Driver 1. The question reads "Test
  Gopal Singh goes on the seat." In the free list, marked men are last, under "Marked Absent tonight". "He came after
  all": the empty seat, then his name, is 2 taps, writes `duty` and asks nothing. The assembly counted the second way
  from the code; this walk pressed it.
- **Owner's month end: 7 taps from the Fleet tab.** The taps were Fleet, People, the Hazri row, Month before, Close,
  "Close the month", Download (6 if already on Fleet), against the UX's "about 6". Settling first took 3 more: the Inbox
  row, then the night's two answers. `hm-2026-12` was written. The month line reads "Closed on 1 Jan 2027 by Bhuwan
  (Owner)". The CSV `hazri-2026-12.csv` came with a BOM, the closed line, "-" for nights before the start, letters,
  totals and the downloaded-by line, and has no phone numbers. The close dialog matched UI §8.3.
- **The 06:00 line.** At 05:59 on 1 Jan, Tonight still reads "Thursday, 31 December". A list tick lands on
  `nl-2026-12-31`. A gate check pushed then is stamped `night 2026-12-31`, `date 2027-01-01`, with the board. The
  supervisor's Inbox shows the ticked bus's empty seats as the evening's. At 06:01, Tonight reads "Friday, 1 January".
  `hn-2026-12-31` is stored, with `empty:b-f-4` and `marks:c-f-03` and counts of 7, 1, 2. A tick lands on
  `nl-2027-01-01`. A gate check is stamped `night 2027-01-01`. The ended night reads "Ended at 06:00 on 1 Jan. A change
  now needs a reason." and "3 buses on the list had no gate check".
- **The Inbox from 09:00.** The owner, signed in that morning, had no hazri row at 08:59. At 09:00:30 the row read
  "Hazri: 2 to settle / Night of Thursday, 31 December", and it opened that night.
- **Offline.** The night shows "No signal. This is what this phone holds. Marks you make are sent when there is a
  signal." A Leave marked offline toasts "Saved on this phone. It will send when there is a signal." and its row shows
  "Not sent yet". After the signal returned, the mark was on the server with the time it was made.
- **Two managers, one man.** The crew manager marked Leave offline while the supervisor marked Absent online. Both landed,
  neither in the other's `over`. Both phones show "Two different marks for this night" with Absent (the later `madeAt`)
  proposed first, and "Counted for now: Absent".
- **Half-finished.** With the seat question open, Esc closed the picker and wrote nothing: no mark, and Ramesh was still on
  his seat. On an ended night with a reason typed, the sheet's X asks "Discard this? / What you typed will be lost. / Keep
  editing / Discard". Keep editing kept it, and Save wrote `leave` with the reason and `byRole owner`.
- **An ended night changed with a reason, in a closed month.** For the owner: the state line, then Save
  `aria-disabled` with "Pick another mark first." until a mark is picked and a reason typed. The history shows "Why: He
  had asked on the 30th". For a freshly signed-in crew manager: no marks, "December 2026 is closed. Only the owner can
  change it.", and the history visible.
- **No permission.** The office login (`can('hazri')` false), opening `hazriNight` (tonight and an ended night),
  `hazriMonth`, `hazriPerson` and `hazriPersonMonth` directly, gets "You cannot open this / Ask the owner if you need it."
  and nothing else. Its tabs are People, Insurance and Reviews, with no Hazri row. The server side is the authorization
  lens's job.
- **Empty and before-the-start nights.** Tonight with no crew reads "Nobody is on the hazri / Add drivers and conductors
  in the crew bank." A night before the first reads "Not recorded / The hazri began on the night of 25 December."
- **Far too many.** With 164 crew and 53 buses on the list, the night drew 164 rows in its groups and the month 164
  rows. The night at 360 px had nothing cut or overlapping (for the month see the-flow-7). The wall time to open the
  night was 215 ms, unthrottled. That figure is **not** a budget measurement.
- **Hindi at 360 px, nothing cut or overlapping.** Scanned with a text-box overflow check and a sibling-overlap check,
  plus screenshots: Tonight, the ended night of 31 Dec, a person's ended night in a closed month, tonight's night, a
  person's tonight, the December month, and a person's December. The only hits were the visually-hidden `.k-vh` label
  and the fixed footer button over scrolled content, which are expected, not defects. Leave reads अवकाश throughout.
- **The floor.** `check-css-floor.sh`, `check-floor.py` and `check-v2-isolation.sh` are all green on this tree.

## What I could not check

- **The speed budgets.** Not re-measured in this lens. The assembly records B2, B3 and B8 as still over after the speed
  commits, and that stands unverified by me.
- **Seconds from the seat to a no-show recorded (UX §7, under 10).** This needs a real crew manager on a real night.
- **Answering tonight's `empty` card mid-evening** (the-flow-1), and what that answer does if crew are then seated. Not
  walked.
- **Hindi at 360 for the seat question and the Inbox row.** These were seen in English only.
- **The desk at 1366 px.** Not walked in this lens.
- **WhatsApp itself.** `window.open` was captured and the message read. Whether WhatsApp Web opens on the office PC, and
  whether the clipboard copy works there, I could not verify.
- **A real radio drop.** Offline was CDP's network emulation on one phone, not a phone losing signal mid-request.
- **The first night after go-live**, before the first `hn-` arrives on a phone. Not walked.

## Not from this branch, noticed on the way

Tonight's unset-list notice says "Tonight's list is not set / Ask the office." (`next/screens/tonight.js:46-47, 554`,
from 18 Dec) to the crew manager, who has "Choose tonight's buses" right under it. With the hazri, an unset list now
means everyone counts as Off and raises a question the next morning, so the stakes of that sentence went up.
