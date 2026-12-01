# Round 8: what the old app could do (UI spec, short)

Builds to `round8-old-app-features-ux.md`. The floor holds: Chrome 109, no framework, no emoji in rendered strings.
Words are the old app's, English and Hindi (`app.js`, `i18n-hi.js`), where it had them; the rest come from
`hindi/HINDI-WORDS.md` where it has the word, and are drafts for the owner otherwise. A word id already registered in
v2 is never registered again (`v2/ui/words.js` throws), so an old key that clashes gets a new id here.

## 1. The bus on a job card (`v2/screens/jobcard.js`)

- **The control:** "Change the bus" / "बस बदलें" (the old app's `jbChangeBus`), in the card's list of actions, with the
  existing act `jobMove`. Offered when the card is not deleted and either not signed off and the login is the owner or
  the supervisor, or signed off and the login is the owner.
- **The sheet:** title "Correct the bus on this job card" / "इस जॉब कार्ड की बस ठीक कीजिए".
  - The first line: "Everything on this card — parts, labour, outside work — moves to the bus you pick." On a
    signed-off card, the old app's line whole, adding "Nothing else on a verified card changes."
  - With a gate pass out: "This card has a gate pass for {reg}. The pass stays as it was printed."
  - The bus: the type-to-search picker it has (`jcFindBus`), without the card's own bus or a deleted one.
  - Signed off only: "Why (optional)" / "वजह (ज़रूरी नहीं)", placeholder "e.g. logged against the wrong bus" /
    "जैसे ग़लत बस पर लिख दिया था", at most 200 characters.
- **Saving:** the confirmation naming both buses ("RJ14 PB 1234 → RJ14 PB 5678"), then one write of the card:
  `busMoves` gains `{from, to, by, at, reason}` and `busId` becomes the new bus; then the note "Moved to RJ14 PB 5678" /
  "भेजा गया RJ14 PB 5678" (the old app's `jbMoved` and the bus).
- **The moves:** under the card's bus, one quiet line per move, oldest first: "Bus corrected from {bus} · {who} · {date}"
  and " · {why}" when there is one ("बस ठीक की गई — {bus} से", the old app's `jbCorrected`).
- **The slip:** `slipSheet` names the pass's own bus (its `regNo`, else its `busId`'s), never the card's bus now.

## 2. "Odometer not working" (`v2/screens/jobs.js` new card, `v2/screens/fuel.js` fuel form, `jobcard.js`)

- **The tick,** for the owner and the supervisor (the logins that write a bus): "Odometer not working on this bus" /
  "इस बस का ओडोमीटर काम नहीं कर रहा" (the old app's `odoBroken`; here `jbOdoNotWorking`, because `odoBroken` is
  `v2/odo.js`'s). Under the reading on the new card sheet and on the fuel form, already ticked for a marked bus, and
  set again when the bus is changed.
- **Ticked:** the reading is not asked (the fuel form's broken state already hides it; the new card hides its field),
  and the save writes the bus: `odoBroken: true, odoBrokenAt: now`. Unticked on a marked bus: `odoBroken: false,
  odoBrokenAt: null`. Unchanged: the bus is not written.
- **The store and the crew manager:** no tick; under the reading, "If this bus's odometer is not working, ask the
  supervisor to mark it."
- **The job card:** "Odometer is broken" when the card's bus is marked. A reading of 0 is no reading (the old app's
  blank): the dash and "Not read", as for a card with none.

## 3. "Reused / second-hand" when a part is issued (`v2/screens/store.js` issue sheet, `jobcard.js`)

- **The tick,** for every part: "Reused / second-hand part" / "पुराना / सेकंड-हैंड पुर्जा" (`isReused`). Ticked, a
  number box opens: "What it is worth ₹" / "इसकी असली कीमत" (`isReusedCost`), 0 to begin with, and the old app's hint
  under it (`isReusedHint`).
- **Changing the part** clears the tick and the worth.
- **Saving:** the ledger row carries `reused: true` and the worth as `unitCost`, with the reason "Issued to job
  (reused)"; the card's line is its own, `{partId, qty, cost: qty × worth, reused: true}`, beside the new line of the
  same part.
- **The card:** its parts list and its "all parts" sheet mark a reused line "reused" / "पुराना" (`isReusedShort`). The
  ledger sheet behind a line shows each row's money (`qty × unitCost`) and who by name.

## 4. The mechanics' workload (`v2/screens/jobs.js`)

- **A row opens that mechanic's cards:** the Open list for him alone (`params: { list: 'open', who: <id> }`, his by
  `Jobcard.onJob`), named "Open cards of {name}" with the "Show every job" it has, on a phone (the row) and at a desk
  (the table row is pressable, the same act).
- **Rework** is the sum of the old app's `reworkCount` over his cards.
- **Days** is the old app's turnaround, per closed card: out minus enter when the card has both, else closed minus
  created, averaged over his closed cards, one decimal ("2.4 days"). Under the list, once: "Days could not be worked
  out for {n} closed cards: no time they came in or were closed." when there are any.
- The sub-line keeps its shape, "{open} open · {rework} rework · {days} days average turnaround" / "{open} खुले ·
  {rework} दोबारा · औसत {days} दिन में पूरा" (the glossary's).

## 5. The fuel form: which pump, and where (`v2/screens/fuel.js`)

- **Pump:** "Pump / filling station" / "पंप / फ़िलिंग स्टेशन", placeholder "e.g. Jio-bp, Ajmer Road" / "जैसे जियो-बीपी,
  अजमेर रोड" (`fuPump`, `fuPumpPh`), with the pumps of earlier fills as suggestions (a `datalist`: newest first,
  trimmed, the same name once whatever its case, the newest spelling kept, at most 40: the old app's `knownPumps`).
- **Where:** "Where (optional)" / "कहाँ (ज़रूरी नहीं)", placeholder "paste a Google Maps link, or 26.9124, 75.7873"
  (`fuWhere`, `fuWherePh`). A pasted map link or "lat, lng" in it is read as a position (the old app's four shapes).
- **"Use my location"** / "मेरी लोकेशन लीजिए" (`fuHere`), a button beside the box (outside its label): the phone's
  position (high accuracy, 8 s), written into the box as "26.91240, 75.78730", and "Location captured" / "लोकेशन ले
  ली". Refused, timed out or not there: "Could not get the location — check GPS permission" / "लोकेशन नहीं मिली — GPS
  की अनुमति देखिए" (`fuLocFail`), and the fill still saves.
- **The write:** `lat` and `lng` only when there is a position, so a fill without one has the keys it always had.

## 6. Tyres and batteries several at once, with the one coming off (`v2/screens/fuel.js`)

- **The door:** the Pieces tab's top buttons, now the old app's words: "Fit tyres to a bus" / "बस पर टायर लगाएँ" and
  "Fit batteries to a bus" / "बस पर बैटरी लगाएँ" (`ftFitTyre`, `ftFitBattery`, changed; `tyFit`, `btFit`). For
  `manageComponents`, as now. A piece's own "Fit" (a removed or refurbished piece) keeps its one-piece sheet; it gains
  the position list.
- **The sheet:** the bus (the type-to-search picker it has), the odometer (as now: one reading for the sheet, the bus's
  own when none is typed), then rows: four for tyres, two for batteries, and "+ Add another tyre" / "+ एक और टायर"
  ("+ Add another battery" / "+ एक और बैटरी"), at most ten. Each row:
  - its heading, "Tyre 2" / "टायर 2" ("Battery 1" / "बैटरी 1"), and "Remove" / "हटाएँ";
  - "New tyre number" / "नए टायर का नंबर" ("New battery number" / "नई बैटरी का नंबर");
  - "Which position on the bus", with the old app's list as suggestions (a `datalist`): FR, FL, RR-outer, RR-inner,
    RL-outer, RL-inner, Spare; for batteries Battery 1, Battery 2, Spare;
  - "Old tyre coming off" / "जो पुराना टायर उतरा" ("Old battery coming off" / "जो पुरानी बैटरी उतरी"): "— none /
    first fitting —" / "— कोई नहीं / पहली बार —", then the chosen bus's pieces of that kind in service ("{number} ·
    {position}"), then "Not tracked — type the number" / "दर्ज नहीं है — नंबर लिखिए", which opens "Old tyre number" /
    "पुराने टायर का नंबर" ("Old battery number" / "पुरानी बैटरी का नंबर");
  - "What it cost (₹)" and, for a battery, "Warranty (months)", as the one-piece sheet has them.
- **Changing the bus** redraws each row's "coming off" list for the new bus and keeps what was typed; a chosen piece
  that is not on the new bus goes back to "none". **Choosing a piece coming off** fills the row's position with its
  position when the position is empty.
- **Saving is all rows or none.** Refused, nothing written, with the reason: no bus; no row with a new number ("Fill in
  at least one tyre number" / "कम से कम एक टायर नंबर भरिए", the old app's); a row with a number and no position (the
  position stays required, as in v2: `screens-assets.md`); the same old piece chosen in two rows; the same new number
  in two rows; a piece coming off that is no longer on that bus (re-read before the write). A number already on the
  register is said, not refused, as the one-piece sheet says it.
- **The write:** one local transaction (`DB.putMany`) of every record. Each new piece is the old app's shape
  (`newPiece`), with `replacedId` (a piece chosen from the list) and `replacedSerial` (its number, or the typed one),
  and its first history line "Fitted, replacing {number}". Each piece coming off: `state: 'removed'`, `busId: null`,
  `replacedById` (the new piece), and a remove entry in its history (`{type: 'remove', at, odo, busId, position}`, the
  shape Remove writes) with the note "Replaced by {number}". A typed old number touches no record.
- **The note after:** "2 tyres fitted · 2 old tyres moved to the store" / "2 टायर लगे · 2 पुराने टायर स्टोर में गए"
  (the old app's `tyFitted`, `tyOldStored`, counted; the old app put an icon's markup in that note as text).

## 7. Every kind of piece, and scrap (`v2/screens/fuel.js`)

- **"Add a piece"** / "पुर्जा जोड़ें", a button on the Pieces tab beside the two Fit buttons, for `manageComponents`.
  The sheet: the kind (Tyre, Battery, Alternator, Starter, Injector, Other: the old app's six), "The number on it"
  (required, as for a new tyre: two pieces in the store with no number cannot be told apart), "What it cost (₹)",
  "Warranty (months)", then "Fit it to a bus now" / "Keep it in the store" (the old app's "Fit to bus now?", "— keep in
  store —"). Fitting now asks the bus, the position and the odometer, as the fit sheet does.
- **The record** is the old app's (`saveComponent`): life numbers from the kind (`COMP_KINDS`: a tyre 60,000 km and 2
  remoulds, an alternator 5 rewinds, a starter 4 repairs, a battery 36 months and 2, an injector 3, other 3), not
  asked; "Added & fitted" or "Added to store" as its first history line. Kept in the store it is `state: 'removed'` with
  no bus, as the old app writes it, and the row says "In the store" rather than "Removed" for a piece never fitted.
- **Fitting a piece of any kind** from its own row works as before; for a kind with no position list the position is a
  plain box.
- **Scrap** / "स्क्रैप", on a piece's row, for `manageComponents`, when it is not scrapped and not at a vendor. The
  confirmation: "Scrap this piece? It will be marked end-of-life." and, for a piece on a bus, "It comes off {reg}." The
  write: `state: 'scrapped'`, `busId: null`, `position: ''`, a history line `{type: 'scrap', at, note: 'Scrapped'}`
  (`scrapComp`). Then "Scrapped" / "स्क्रैप किया". **Not while at a vendor:** the pass is still out, and recording it
  back puts the piece back in service; record it back first, then scrap.

## 8. New PIN and Rename (`v2/screens/people.js`)

- **On the Staff logins tab,** each row, beside Delete: "Rename" / "नाम बदलें" and "New PIN" / "नया पिन", each
  present only where the server allows it (UX section 8) and the device is online; offline, one line, "Needs a
  connection" (`peNeedsNet`). They sit on their own line under the login's row, wrapping, as a piece's actions do: three
  controls do not fit beside a name on a 360 px phone.
- **On a driver's or a conductor's page** (the crew list), when they have a login (`drivers.userId` is a login on
  this device): "New PIN" / "नया पिन", for the owner and the supervisor.
- **New PIN:** the confirmation "Give {name} ({post}) a new PIN? Their current PIN stops working at once, and they are
  signed out on every phone." Then the PIN is made (four digits from `crypto.getRandomValues`; never 0001, 0002, 0003,
  0010, 0123, 1234, 2345, 3456, 4567, 5678, 6789, 9876, 4321, nor one digit four times: the old app's `freshPin`) and
  sent (`POST /auth/setpin`). The server's "choose a different PIN" makes another, at most three times. Then a sheet:
  "New PIN for {name}" / "{name} का नया पिन", the four digits large, and "Give it to {name} now — it is not saved on
  this phone. Their old PIN no longer works." / "{name} को अभी दे दीजिए — यह इस फ़ोन पर सेव नहीं है। उनका पुराना पिन अब
  काम नहीं करेगा।", and "Done". The digits are in that sheet's text only: no attribute, no toast, no storage, no log;
  closing the sheet removes them. Refused by the server: "Not allowed to reset this account" / "इस खाते का पिन बदलने की
  अनुमति नहीं"; no connection: "Could not reset — check you are online" / "पिन नहीं बदला — इंटरनेट देखिए".
- **Rename:** a sheet "New name for this login" / "इस लॉगिन का नया नाम", the box filled with the name as it is, the old
  app's line under it ("The PIN does not change. If this is a different person, give them a New PIN as well." / "पिन
  नहीं बदलता। अगर आदमी बदला है तो नया पिन भी दीजिए।"), and Save. Spaces are collapsed, as the server does; empty: "Type a
  name" / "नाम लिखिए"; unchanged: "That is already the name" / "यही नाम पहले से है". Saved (`POST /auth/users/rename`):
  this device's copy of the login takes the new name, and "Renamed to {name}" / "नाम बदला: {name}". The server's own
  refusal is shown in its words.

## 9. The gate pass paper and the list of passes (`v2/ui/passes.js`, `v2/screens/fuel.js`, `work.css`)

- **The paper** (`.gp-paper`, the first thing in the slip): "Outside job — {garage}" / "बाहर का काम — {garage}"
  (`ojTitle`) with the pass number on its right; then one labelled line each: "Vendor name", a line of its own as
  wide as the paper (the audit's look of 29 Nov: beside the date, as the old paper had it, its field was narrow and
  three words went onto three lines), "Date" (`ojDate` "Date" / "तारीख़", the day it was issued),
  "Registration no." / "रजिस्ट्रेशन नं." (`ojReg`), "Engine no." / "इंजन नं." (`ojEngineNo`), "Chassis no." / "चेसिस नं." (`ojChassisNo`; `ojChassis` and
  `ojEngine` are taken by the slip's short words), "Unit serial no." (`ojSerial`), "Unit name" (`ojUnitName`),
  "Remark" (`ojRemark`); a value not recorded is a line left blank to write on. At the foot, a ruled line and "Auth.
  Sig" / "अधि. हस्ताक्षर" (`ojAuthSig`). Black on white in every theme, labels bold, values on a dotted line; one column
  under 520 px (the old paper's CSS). In the app's language, as the old paper was.
- **The garage's name:** `Cost.garageOf` gives the garage's record; its name is `biz`, else `name`, else the app's
  title ("Garage Saathi"), the rule `login.js` and Me already use. The job card and Fuel & tyres add `meta` to what
  they read. The two colours are tokens defined once, outside the dark blocks (`--paper`, `--paper-ink`).
- **Under the paper, on the screen only** (`.gp-screen`): the state badge, issued by, what came back, the bill, received
  by, Print, and Record it back.
- **Print** marks the page (`data-print="gp"` on the root, cleared on `afterprint`; also set on `beforeprint` when a
  slip is open, so the browser's own Print gives the same page) and prints. With the mark, the print shows the paper
  and nothing else: no sheet title, no badge, no button, no app around it, and no panel height that cuts it off. Other
  pages that print (Money's) are untouched.
- **Every pass opens again:**
  - the job card draws its newest three passes and, past three, a row "Show all {n} gate passes" that draws the rest
    in place (the card's own list, so the card stays around them);
  - Fuel & tyres → Pieces: a unit at a vendor gets "See the gate pass" / "गेट पास देखें", which opens its paper
    (`openPassOf`), beside "Back from the vendor";
  - Store → Pieces: a history line of a pass becomes pressable and opens its paper, for `gatePass` (a mechanic, who
    has Store and not passes, keeps the plain line); Store reads every store on its list before it draws, so the
    garage's record is not added to it: the paper asks for it once when opened there;
  - Attention: an overdue unit opens Fuel & tyres → Gate passes with that pass's paper open (`params: { tab: 'passes',
    pass: <id> }`).
- **The list, Fuel & tyres → "Gate passes"** / "गेट पास" (a tab after Pieces, for `gatePass`, reading `gatepasses`,
  `components`, `buses`, `jobcards`, `users`, `meta`): three counts ("At vendor", "Out 14+ days", "Back": `ojAtVendor`,
  `ojOverdue`, `ojBack`); a search box, "Search vendor, unit, serial, bus or pass number" / "वेंडर, यूनिट, सीरियल, बस
  या पास नंबर खोजें"; then rows, at a vendor longest out first, then back newest first, 50 at a time, with "Show 50 more". A row: "{unit} — {vendor}", under it "{no} · {reg} · {serial} · {date}", and the
  badge ("Back", "Serial does not match", "{d} days out", red from 14 days). A row opens the paper. Nothing at all:
  "No gate passes yet" / "अभी कोई गेट पास नहीं".

## 10. The supervisor's Today and Attention's order (`v2/screens/today.js`, `v2/screens/attention.js`)

- **Standing time** (`standingRow`): under 48 hours, as now, "Standing 6.5 h"; from 48 hours, whole days, "Standing 39
  days" / "39 दिन से खड़ी", and the row's figure in days.
- **The bands** (`KINDS`): `verifyJob`, `breakdown` and `seat` become band 3; `busPaper`, `crewPaper` and
  `outsideUnit` become band 4. Bands 1 and 2 are unchanged.
- **The ranking** (`row()`): band 4 ranks by how far its date is from today, nearest first, `rank = |basis|` (a
  paper's days to its expiry, negative once run out; a unit's days past its 14th day out). Bands 1 to 3 rank as before,
  longest standing or largest first (`rank = -basis`). The comparator is unchanged: band, then rank, then id.
- **"What needs you"** is unchanged in shape: Attention's own list, first five on a phone, twelve at a desk.

## 11. The card's hours and what the job cost (`jobcard.js`, `v2/cost.js`)

- **A "Cost" block** on the card, for the owner, the supervisor and the store (the plan keeps labour hours from the
  mechanic: `screens-work.md` §3.2): "Parts" ₹, "Labour ({h} hr)" ₹, "Outside work" ₹ when there is any, and "Repair
  cost" ₹ under a rule. Hindi: पुर्जे, "मज़दूरी ({h} घंटे)", बाहर का काम, मरम्मत की लागत.
- **From the one cost module:** a new `Cost.forCard(card, rows)` on `forBus`'s own rules (parts healed from the ledger,
  labour = hours × the garage's rate, outside = the card's outside cost and its pieces' costs). A part it cannot count
  makes the total "Not complete" with the reason it already words ("Labour on 1 card not counted: no rate set").

## 12. Seen by the audit's early look at `02c4504` (29 Nov), and put right

The audit's own look at round 8 before its report (`evidence/round8-check/on-02c4504-early-look/`, on the records the
old app itself wrote) found five items right and two things to put right, and left one wording to the builder.

| What | Was | Now |
|---|---|---|
| A mechanic's row on the workload (item 4), at a desk and on a phone | "Vijay 11" opened "Open cards of Vijay (9)": the two not listed were his cards away for repair, which the Open list leaves out by its own rule (standing in the yard) | his row counts what it opens, the cards in the yard. His cards away for repair are counted apart and said where his count is: on a phone "{open} open · {away} away for repair · {rework} rework · {days} days average turnaround" when he has any; at a desk a column of its own, "Away for repair" (बाहर मरम्मत पर, the old app's `owAway`); and under his list's name, "Not in this list: {n} more of {name}'s cards, away for repair." His numbers stay side by side, never one score (`screens-work.md` §2.1) |
| His list's own line (item 4, found while putting the above right) | "— No data": the list's "{n} standing" was written over by his list of cards (one name for two things in `jobs.js`) | the yard's count, as on the Open tab: "{n} standing, Updated …" |
| The fuel form for the store, the crew manager (item 2), on a bus already marked "Odometer not working" | the tick is not theirs (the server refuses it) and nothing said who could take the mark off | one line, as the bus not marked has: "If this bus's odometer works again, ask the supervisor to take the mark off." The two lines are never both shown |
| A card's labour with no hours recorded (item 11; the builder's call) | "Labour (0 hr) ₹0", as the old app | "Labour (hours not recorded) ₹0". A close in the garage records at least half an hour since round 6, so a 0 is a card not closed yet, an old app's close or one away for repair. The figure and every total still count it as ₹0, as the old app: calling it not known would change Money's totals, which nobody asked |
