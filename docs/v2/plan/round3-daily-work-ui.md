# Round 3: the day's work in the new app — UI (stage 2)

Reads `round3-daily-work-ux.md`. Written 27 Nov 2026. Every primitive below already exists in
`v2/ui/components.css` and `v2/ui/tokens.css` except the picker (§1), which is new and shared. No new token.
No new motion: every control inherits the press feedback (`scale(0.97)`, 120 ms, `ease-out`) and every sheet the
overlay's own enter and exit; nothing here animates for its own sake, so `emil-design-eng` had nothing to add
and was not loaded. Chrome 109 floor: nothing below uses `oklch()`, `color-mix()`, nesting, `@starting-style`,
`:has()` or view transitions; `scripts/check-css-floor.sh` is the gate.

## 0. Tokens and primitives used

Spacing `--s1`..`--s4`, type `--t4`..`--t6`, `--ink`, `--ink-dim`, `--ok`, `--warn`, `--bad`, `--line`,
`--surface-raised`, `--row-h`, `--tap`, `--accent`. Primitives: `.v2row` (div or button), `.btn`,
`.btn-primary`, `.btn-quiet`, `.btn-danger`, `label.num` + `.num-l` + `.field` / `.select`, `.badge`,
`photoGrid()` / `photoCapture()` from `ui/photos.js`, `V2.openSheet`, `V2.toast`, `V2.confirmDialog`.
Every new rule is written `[data-v2] .x { }` like the rest of `components.css`.

## 1. The picker (`v2/ui/picker.js`, styles in `v2/ui/components.css`)

**API.** `Picker.html(opts) -> string` and one delegated `input` and `click` listener on the document, installed
when the file loads. `opts`: `{ name, label, items: function () -> [{id, label, sub}] | array, max: 20,
placeholder, value: id|null, extra: function (query) -> html }`. A screen registers its list by name
(`Picker.source(name, fn)`) so the listener can filter without the screen. The chosen id is on the root as
`data-value`; choosing fires a bubbling `picker-change` event with `{ name, id }` on the root.

**Markup.**
```
<div class="pk" data-picker="NAME" data-value="">
  <label class="num pk-find"><span class="num-l">LABEL</span>
    <input class="field" type="search" autocomplete="off" spellcheck="false" data-pk-q placeholder="..."></label>
  <div class="pk-list" data-pk-list role="listbox">  (rows, or a hint line)  </div>
</div>
```
A result row is `button.v2row.pk-row[data-pk-id]` with `.t` = the label and `.sub` = the part number and stock.
Chosen: the box and the list are replaced (on the press, never while typing) by
`div.v2row.pk-chosen` with `.t` = the label and a `.btn-quiet` "Change" (`data-pk-change`).

**Rules, each with a check.**
- Opens with **nothing chosen**, and with the hint "Type a few letters of the name or the number." and no rows.
- Each `input` event redraws **`[data-pk-list]` only**. The input element is never replaced, re-created or
  given a new value by the picker: the cursor and the typed text stay.
- Filter: case-insensitive substring over `label` and `sub` (the Store catalogue's rule, `Store.matches`). No
  stemming, no fuzzy match. At most `max` rows (20); past that, "20 of 143 shown. Type more to narrow."
  (`--t6`, `--ink-dim`). None: "Nothing matched “{q}”". `extra(query)` is drawn after the rows (the receive
  sheet's "Add … as a new part").
- Order: the label typed in full first, then labels that begin with the typed text, then the rest, each in label
  order, case ignored. (Added after the hand run: 58 of the test fleet's parts have "Oil Filter" in their name, and
  in the order the device keeps them the part named just "Oil Filter" was not among the 20 shown, so typing its
  whole name did not show it.)
- Budget: filtering 2,401 parts and drawing 20 rows per keystroke. Measured in the suite on the fixture size.

**Styles.** `.pk-list` is a column, `gap: 0`, rows at `--row-h`, `border-top: 1px solid var(--line)`, max-height
`calc(var(--row-h) * 6)`, `overflow-y: auto`. `.pk-hint` is `--t6` `--ink-dim`, `padding: var(--s2) 0`.

## 2. Job card (`v2/screens/jobcard.js`, `v2/ui/work.css`)

### 2.1 Photos (order item 1 — a fix, recorded here because it changes the tiles)
- `before`, `after` and `bill` photos go through one handler: read → onto the card → queued for upload → the
  card redrawn. A data URL tile says **"Sending"** while there is signal and **"On this phone only"** without;
  a hosted URL tile is the picture.
- **Close pressed while greyed** (`aria-disabled="true"` with `data-why="photos"`): a `warn` toast saying what is
  missing — "Not closed yet. Still needed: 1 before, 2 after." — and the page scrolls to the photos block.
  "Closing..." (the working state) is not that and says nothing.
- After the close: toast "Card closed. Waiting for sign-off." (`ok`), once.

### 2.2 The crew block and its sheet (order item 2)
- Block 6 head row: `h2.jc-head` "Who is on it" and, for `addJob`, `.btn.btn-quiet` with `icon('edit')`
  "Change" (`data-act="jobCrew"`). Absent for everybody else. One `div.v2row` per mechanic: `.t` = name, `.sub`
  = his task (empty when none).
- Sheet title "Who is on it". Body `div.jc-sheet[data-sheet="crew"]` (a div, not a form: Enter must not submit):
  one `div.jc-crewrow` per mechanic = `label.num` "Mechanic" + `select.select` (mechanics, plus anybody already
  on the card) · `label.num` "Doing" + `input.field` with `list="jc-trades"` (the old app's ten trades, drawn in
  the reader's language; `task` is free text in the old app's records, so what is stored is what was picked or
  typed) and the placeholder "e.g. Electrical" · `.btn.btn-quiet` "Remove". A row with nobody chosen reads
  "Choose a mechanic" (the prompt is the first option and is NOT disabled, so the browser shows it and not the
  first mechanic). Under the rows `.btn` with `icon('add')` "Add
  mechanic", then `.btn-primary.jc-wide` "Save". `.jc-crewrow` is a 2-column grid at desk
  (`grid-template-columns: 1fr 1fr auto`) and stacks at yard; `gap: var(--s2)`.
- Add and Remove change the sheet's rows **in place** (insert or remove one `.jc-crewrow`), so a task being
  typed in another row keeps its cursor and its text.
- Save: refused in words, as a toast (`bad`) with the field focused: "The same mechanic is on the job twice";
  on a card that is not away, with no rows: "Pick who to assign this to". Saving: "Saving...". Saved: the sheet
  closes, block 6 shows the new crew, toast "Saved" (`ok`) once.

### 2.3 "I need a part" (order item 3)
- Body `div.jc-sheet[data-sheet="request"]`: the picker (`name="jcPart"`, label "Search a part"), `label.num`
  "Quantity" with `input.field.num-in` (`inputmode="numeric"`, blank), the reason line
  `p.jc-note[data-req-why]` "Choose the part and type how many." and `.btn-primary.jc-wide` "Save",
  `aria-disabled="true"` until both are there. Typing the quantity changes only the button's state and the
  reason line.
- Saved: sheet closes; block 10 shows the request ("Waiting at the store, asked for 09:15"); toast "Asked. The
  store has your request." once. The record: `{id: 'pr-…', partId, partName, qty, status: 'requested', by, at}`,
  the old app's shape.

### 2.4 "This card changed" (order item 7)
Asked only when a field **this sheet writes** changed on the stored card since the sheet opened. Each sheet
carries the opening values of its own fields (`data-was`). A server re-stamp, or another person's change to
another field, is not a reason to ask.

## 3. Store (`v2/screens/store.js`, `v2/ui/store.css`)

### 3.1 Issue a part (order item 3)
Step 2 is the picker (`name="stIssuePart"`). Typing in it, or in the quantity box, never redraws the sheet:
the quantity changes only the confirmation line `p.st-confirm` and the Issue button. Choosing a part or a card
redraws the sheet (the cursor is on the pressed row then, not in a box).

### 3.2 Receive stock (order item 4)
Sheet title "Receive stock". Body `div.st-sheet[data-sheet="receive"]`, top to bottom:
1. Offline warning `p.st-warn` (as today) when there is no signal.
2. `photoGrid(photos, {capture: true, max: 1, name: 'bill'})` -- one photo, because a purchase bill record holds
   one `billPhoto` (app.js:6626). A chosen photo appears at once. "Enter the bill by hand" is offered with no photo.
3. With a photo and signal: `.btn` "Read the bill" (`data-act="stReadBill"`); while reading "Reading the
   bill..." with `skeleton(4)`. Afterwards `p.st-sub` "Read by {model}. Check every line." or, on failure, the
   toast "The bill could not be read. Enter it by hand." and the fields stay empty and editable.
4. `label.num` "Supplier" + `input.field` with `list="st-vendors"`; under it `p.st-sub` "New supplier. It is
   added to the list when you save." when the name is not on the list; and `p.st-warn` for a duplicate bill.
5. `label.num` "Bill number" + `input.field`; `label.num` "Amount" + `input.field.num-in`.
6. `label.num` "Paid or not" + `select.select`: "Unpaid" (first, chosen) / "Paid".
7. `h3.st-step-h` "Parts received"; one `div.st-line` per line: the picker (or, once chosen, the part's name
   with "Change"), `label.num` "How many" + `.num-in`, `label.num` "Price each" + `.num-in`, `.btn-quiet`
   "Remove". A line read from the bill and not matched shows `p.st-sub` "On the bill: {name}" above its picker
   and sits under `p.st-step-h` "Not matched to a part — these do not change stock". `.btn` + `icon('add')`
   "Add a line". `.st-line` is a grid `1fr` at yard, `2fr 1fr 1fr auto` at desk, `gap: var(--s2)`,
   `padding: var(--s2) 0`, `border-top: 1px solid var(--line)`.
8. New part: the picker's `extra` row `button.v2row` "Add “{typed}” as a new part"; pressed, the line shows
   `.t` = the typed name with the badge "New part", and `label.num` "Unit" + `select.select` (pc, set, L, kg,
   m, box — the old app's units).
9. `p.st-confirm` "Saving adds {v} items to stock." and, when the lines' sum differs from the amount by more
   than ₹50 and 5%, `p.st-sub` "The lines add up to {sum}. The bill says {amount}."
10. `.btn-primary.st-wide` "Save". Refusals, as a toast with the field focused: "Type the supplier.", "Type the
    bill amount (₹).", "Type how many on every line." Saving "Saving...". Saved: the sheet closes, toast
    "Saved. 5 items added to stock." (or "Saved. The bill is recorded." with no lines), once.
- Typing anywhere on this sheet never redraws it. Adding or removing a line inserts or removes one `.st-line`.

**Records (the old app's shapes).** `vendors {id: 'vend-…', name, category: '', city: '', phone: '', gstin,
notes: '', isRepairVendor: false, createdAt}`; `parts {id: 'p-…', name, partNo: '', category: 'General', unit,
unitCost, reorderLevel: 0, qty}`; `purchases {id: 'pur-…', supplier, vendorId, billNo, amount, items, lines:
[{partId, qty, cost}], paymentStatus: 'pending'|'paid', paidAt, paidBy, billPhoto, at, by, readByAi?}`;
`ledger {id: 'l-…', partId, type: 'in', qty, jobId: null, reason: 'Purchase from {supplier}', by, at}`.

## 4. Fuel & tyres — Fit tyre / Fit battery (order item 5; `v2/screens/fuel.js`)

- The piece `select.select` gets a first option "A new tyre, not on the list" ("A new battery, not on the
  list"), value `__new`. Chosen, the sheet shows (in place, `hidden` removed) `label.num` "The number on it" +
  `input.field`, `label.num` "What it cost (₹)" + `.num-in`, and for a battery `label.num` "Warranty (months)" +
  `.num-in`. With nothing waiting to be fitted, `__new` is the only choice and is chosen.
- Refusal: "Type the number on it." A number already on the register is said in `p.ft-dim` under the field and
  does not stop the save.
- Record (the old app's, `app.js:5416-5427`): `{id: 'cmp-…', kind, label: '{Kind} {position}', serial, partId:
  null, partExtId: '', busId, position, state: 'in-service', installedAt, installedOdo, lifeKm, maxRefurb,
  lifeMonths, refurbCount: 0, cost, boughtAt, warrantyMonths, history: [{type: 'install', at, odo, busId,
  position, note: 'Fitted'}], createdAt}`.

## 5. Buses — Log service (order item 6; a fix, recorded because the spec it corrects said otherwise)

`screens-assets.md §1.8 (b)` said "one photo or the vendor bill, the photo in `afterPhotos`". The server will
not take that card: a card closed in our yard needs a before **and** an after photo, and a card with an outside
vendor needs the bill in `billPhotos` (`v2_outside.has_proof`). A card it refuses never reaches the server and
"service due" would clear on this phone only. So the sheet asks what the old app asked:
- No vendor typed: two capture controls, "Before the service" (`name="serviceBefore"`) and "After the service"
  (`name="serviceAfter"`), one photo each, and the reason line "A service done here needs one photo before and
  one after."
- A vendor typed: one capture control, "The outside garage’s bill" (`name="serviceBill"`), and "A service at an
  outside garage needs a photo of its bill." Typing or clearing the vendor switches the controls in place.
- Save is `aria-disabled` until the photos the reason line names are there. A chosen photo appears at once and
  the line and the button change in place; nothing else on the sheet is redrawn.
- Saved: the card (`status: 'done'`) and the bus's service fields; toast "Saved. The service is on the bus,
  waiting for sign-off." once; the bus's Service block shows the new date at once.

## 6. Copy, with the Hindi

Words already settled in `HINDI-WORDS.md` are used as they are (पुर्जा, सप्लायर, बिल, स्टॉक, सेव). The old app's
own Hindi is copied where it had the same phrase (`i18n-hi.js` lines 155, 175-177).

| Id | English | Hindi |
|---|---|---|
| pkSearch | Search | खोजें |
| pkStart | Type a few letters of the name or the number. | नाम या नंबर के कुछ अक्षर लिखिए। |
| pkMore | {shown} of {total} shown. Type more to narrow. | {total} में से {shown} दिख रहे। और लिखकर छाँटिए। |
| pkNone | Nothing matched {q} | {q} से कुछ नहीं मिला |
| pkChange | Change | बदलें |
| pkChosen | Chosen | चुना गया |
| jcCrewWho | Mechanic | मैकेनिक |
| jcCrewTask | Doing | क्या कर रहा है |
| jcCrewTaskPh | e.g. Electrical | जैसे बिजली का काम |
| jcCrewAdd | Add mechanic | मैकेनिक जोड़ें |
| jcCrewRemove | Remove | हटाएँ |
| jcCrewTwice | The same mechanic is on the job twice | एक ही मैकेनिक दो बार जुड़ गया है |
| jcCrewEveryone | Every mechanic is already on this job | सारे मैकेनिक पहले से इस काम पर हैं |
| jcCrewNeedOne | Pick who to assign this to | किसे सौंपना है चुनें |
| jcSaved | Saved | सेव हो गया |
| jcCloseNeeds | Not closed yet. Still needed: {before} before, {after} after. | अभी बंद नहीं हुआ। अभी चाहिए: पहले की {before}, बाद की {after}। |
| jcClosedDone | Card closed. Waiting for sign-off. | कार्ड बंद हो गया। जाँच बाकी। |
| jcPhotoUnread | The photo could not be read. Take it again. | फोटो पढ़ी नहीं जा सकी। दोबारा लीजिए। |
| jcReqNeed | Choose the part and type how many. | पुर्जा चुनिए और कितने चाहिए लिखिए। |
| jcReqSaved | Asked. The store has your request. | माँग भेज दी। स्टोर के पास आपकी माँग है। |
| stPayment | Paid or not | चुकाया या नहीं |
| stLinesHead | Parts received | आए हुए पुर्जे |
| stLineAdd | Add a line | लाइन जोड़ें |
| stLineRemove | Remove | हटाएँ |
| stLineQty | How many | कितने |
| stOnBill | On the bill: {name} | बिल पर: {name} |
| stNewPart | Add {q} as a new part | {q} नया पुर्जा जोड़ें |
| stNewPartTag | New part | नया पुर्जा |
| stNewPartUnit | Unit | इकाई |
| stNewSupplier | New supplier. It is added to the list when you save. | नया सप्लायर। सेव करने पर सूची में जुड़ जाएगा। |
| stDupBill | This bill number from this supplier was already entered on {date}. | इस सप्लायर का यह बिल नंबर {date} को पहले ही भरा जा चुका है। |
| stLinesSum | The lines add up to {sum}. The bill says {amount}. | लाइनों का जोड़ {sum} है। बिल में {amount} लिखा है। |
| stNeedSupplier | Type the supplier. | सप्लायर लिखिए। |
| stNeedAmount | Type the bill amount (₹). | बिल की रकम (₹) लिखिए। |
| stNeedLineQty | Type how many on every line. | हर लाइन पर कितने लिखिए। |
| stReceivedN | Saved. {v} items added to stock. | सेव हो गया। स्टॉक में {v} चीज़ें जुड़ीं। |
| stBillSaved | Saved. The bill is recorded. | सेव हो गया। बिल दर्ज हो गया। |
| ftNewTyre | A new tyre, not on the list | नया टायर, सूची में नहीं |
| ftNewBattery | A new battery, not on the list | नई बैटरी, सूची में नहीं |
| ftNewSerial | The number on it | उस पर लिखा नंबर |
| ftNewCost | What it cost (₹) | कितने का आया (₹) |
| ftNewWarranty | Warranty (months) | वारंटी (महीने) |
| ftNeedSerial | Type the number on it. | उस पर लिखा नंबर लिखिए। |
| ftSerialTwiceTyre | A tyre with this number is already on the register. | इस नंबर का टायर पहले से रजिस्टर में है। |
| ftSerialTwiceBattery | A battery with this number is already on the register. | इस नंबर की बैटरी पहले से रजिस्टर में है। |
| bsBeforePhoto | Before the service | सर्विस से पहले |
| bsAfterPhoto | After the service | सर्विस के बाद |
| bsBillPhoto | The outside garage’s bill | बाहर के गैराज का बिल |
| bsNeedBoth | A service done here needs one photo before and one after. | यहाँ हुई सर्विस के लिए एक फोटो पहले की और एक बाद की चाहिए। |
| bsNeedBill | A service at an outside garage needs a photo of its bill. | बाहर के गैराज में हुई सर्विस के लिए उसके बिल की फोटो चाहिए। |
| bsServiceSaved | Saved. The service is on the bus, waiting for sign-off. | सेव हो गया। सर्विस बस पर दर्ज है, जाँच बाकी। |

Added while building, on the same rules: `jcCrewChoose` "Choose a mechanic" / "मैकेनिक चुनिए"; `stLineChange`
"Change" / "बदलें"; `stNeedLinePart` "Choose the part on every line, or remove the line." / "हर लाइन पर पुर्जा चुनिए,
या वह लाइन हटाइए।"; the ten trades `jcTrade*` (Electrical बिजली का काम, Engine इंजन, Brakes ब्रेक, Suspension सस्पेंशन,
Gearbox गियरबॉक्स, Tyres टायर, AC एसी, Body / denting बॉडी / डेंटिंग, Paint पेंट, General आम काम).

The record values stay English and are never translated: `ledger.reason` "Purchase from {supplier}", a new part's
category "General" (`stRecGeneral`, its Hindi empty like the store's other record values), and a new piece's
history note "Fitted" and label "Tyre {position}" / "Battery {position}" (`ftRec*`, read as `.en` only).

## 7. What a builder must not change, and what they may

**Must not:** pre-choose a part, a mechanic or a card; redraw a box that has the cursor; write a field the old
app does not write; add a period spend total or fleet stock value to the receive sheet; make a sheet a `<form>`
that submits on Enter; draw a control a person may not use (absent, not disabled), except Close, which is
greyed with its reason as `screens-work.md §3.14` says.

**May:** the order of fields inside a sheet section; the 20-row cap (not below 10); the wording of a reason
line, with its Hindi changed in the same commit.

## UX decisions this stage had to make (carried back)

1. A data URL tile says "Sending" while there is signal, not "On this phone only": `screens-work.md §3.14`
   already says the new tile shows "Sending"; the bill tiles said "On this phone only" for every data URL.
2. The Log service sheet asks for a before and an after photo, or the bill, not "one photo" (§5).
