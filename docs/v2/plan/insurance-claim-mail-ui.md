# Insurance claim mail: UI spec (stage 2)

**Stage 2 (UI) of `docs/v2/PIPELINE.md`. Slug: `insurance-claim-mail`.** Written 2026-12-05. Builds to
`insurance-claim-mail-ux.md`, with its last section, "Answered on the owner's behalf (2026-12-05)", taken as signed off:
where that section and the earlier text differ, the last section is what this spec draws. v2 only (`/v2`).

The floor holds: Chrome 109 on Windows 7, no framework, no polyfill, no emoji in a rendered string, icons from
`v2/ui/icons.js` only, motion on `transform` and `opacity` only. Words are given in English and Hindi; every Hindi line
here is new and marked **[HI DRAFT]** for the owner, as round 9 does. The screens' modules register their words with
`hi: ''` today (`people.js`, `attention.js`), so a builder writes each [HI DRAFT] line into its `hi` and the owner reads
the list once; `me.js` already carries drafts in its `hi` with a `// NEW (draft)` comment, and these follow it there.

Not covered by this spec, because the UX doc puts them out of scope: reading the insurer's reply, follow-up mails,
re-sending an accepted mail, surveyor, estimate, settlement, third-party claims, the RC as a sixth paper, FIR, Hindi in
the mail.

---

## 0. What is reused, and the little that is new

**Tokens** (`v2/ui/tokens.css`, the one token file). Nothing is added to it. Used here:

| Use | Token |
|---|---|
| Text, quiet text, surfaces, hairlines | `--ink`, `--ink-dim`, `--surface`, `--surface-raised`, `--line` |
| Send button fill and its text; focus rings | `--accent`, `--accent-ink` |
| Quiet buttons and the "See the mail" disclosure | `--accent-text` |
| Status words and marks (never colour alone) | `--ok` (sent, told), `--warn` (hours left, a warning), `--bad` (late, refused) |
| Space | `--s1` 4, `--s2` 8, `--s3` 12, `--pad` (16 yard / 8 desk) |
| Type | `--t3` sheet title, `--t5` body and fields, `--t6` captions, section heads, reasons |
| Sizes | `--tap` (48 / 32), `--row-h` (56 / 32), `--thumb` (72 / 56), `--btn-max` 320, `--field-max` 480 |
| Line height | `--lh` (Latin 1.4, Hindi 1.7 via `:lang(hi)`) |

There are no radius or shadow tokens in the file; the component layer writes `8px` (controls) and `12px` (cards,
sheets) as border-radius literals, and this spec uses only those two, by reusing the components.

**Components reused, unchanged** (`v2/ui/components.css`, `overlay.js`, `photos.js`, `picker.js`, `states.js`):
the sheet (`V2.openSheet`, one at a time, a centred dialog at a desk since round 7), the confirmation
(`V2.confirmDialog`), the toast (top edge since round 5), `.btn` / `.btn-primary` / `.btn-quiet` / `.btn-danger`,
`.field`, `.select`, `textarea.field`, `label.num` with `.num-l`, `.v2row` (and `button.v2row`), `.v2row-why` with
`.crit` / `.warn` on Attention, `.card`, `.badge-ok|warn|bad`, the photo grid and capture tile (`photoGrid`,
`photoCapture`, their "Sending" / "Not sent" / "On this phone only" words), the bus picker (`Picker.html`), the
skeleton and the empty state, `.v2form`, `.pe-wide`, `.pe-hint`, `.pe-label`, `.pe-err`, `.me-note`, `.me-wide`.

**Icons** (all exist in `icons.js`: no new drawing): `doc` (the claim, an attachment with no photo), `warn` (a thing
that stops Send, a warning), `ok` (sent, told), `bad` (refused), `offline` (no connection), `clock` (hours left),
`alert` (late, on Attention), `bus`, `person`, `camera`, `edit`, `add`, `delete`.

**New CSS: one block, at the end of `v2/ui/people.css`** (section 7 has it whole). It adds no colour and no size of its
own: a section heading, a source caption, the attachment tick row (the Duty board's `.dt-pick` / `.dt-tick` pattern,
written again under `pe-` names because duty.css is that screen's own file), the mail preview box, the sticky Send bar,
the reason line under Send, the refused block, and the state line's fade. `scripts/check-css-floor.sh` (its
`check-floor.py`) was run against exactly that block: "within the Chrome 109 floor", 0 violations. (The check was also
fed a `color-mix()` line to confirm it goes red; it did.) `:has()` is used once and is Chrome 105.

**New capability:** `sendClaim: ['owner', 'supervisor']` in `v2/caps.js` beside `logIncident`, and in People's `gates`.

---

## 1. Log an incident (People -> a person -> Incidents), changed

Module `v2/screens/people.js`, `incidentSheet` / `saveIncident`. Who: `logIncident` (owner, supervisor), as today.

### 1.1 The sheet, top to bottom (phone first)

Inside one `.v2form` (today's controls sit straight in `.ov-body`; the wrapper gives them the `--s3` gap):

1. **What happened** (`peIncKind`), the `.select`, as today.
2. **Bus** (new) (`peIncBus`, [HI DRAFT] "बस"), a `label.num` heading, then one of:
   - **He has a seat** (the one seat rule, `v2/seats.js`, over the device's records): a `.pe-claim-fact` line,
     "{reg} (his seat)" (`peIncBusSeat`, [HI DRAFT] "{0} (उसकी सीट)"), and under it a `.btn-quiet` "Not this bus"
     (`peIncBusOther`, [HI DRAFT] "यह बस नहीं"). Pressing it replaces the line (not the sheet) with the bus picker,
     `Picker.html({ name: 'pe-inc-bus', label: say('peIncFindBus') })`, which opens with nothing chosen (the
     picker's rule 1), its cursor in the box.
   - **He has no seat**: the picker at once, under `.pe-hint` "He has no seat on a bus. Type the bus number if this
     happened on one." (`peIncNoSeat`, [HI DRAFT] "उसकी किसी बस पर सीट नहीं है। अगर यह किसी बस पर हुआ तो बस नंबर
     लिखिए।"). The picker's label: "Type the bus number" (`peIncFindBus`, [HI DRAFT] "बस नंबर लिखिए"; the same
     words as `jcFindBus`, a new id so People does not depend on the job card's module being loaded).
   - The bus is not required to save: v1 does not require it. An Accident saved with no bus says so on the claim (2.3).
3. **What it cost** (`peIncCostField`), as today.
4. **Note** (`peIncNote`), as today.
5. **Photos** (new) (`peIncPhotos`, [HI DRAFT] "फोटो"): `photoGrid([], { capture: true, max: 6, label:
   say('phAdd'), name: 'peIncPhoto' })`, through v2's photo queue, never kept inline. Up to six; the capture tile
   leaves the grid at six. Under the grid, `.photos-hint`: "Photos of the damage. They can go to the insurer with the
   claim." (`peIncPhotosHint`, [HI DRAFT] "नुकसान की फोटो। ये क्लेम के साथ बीमा कंपनी को जा सकती हैं।"), drawn only when
   the kind is Accident (the select's `change` toggles it; nothing else on the sheet moves).
6. **Save** (`peLogSave`), `.btn-primary .pe-wide`, as today.

At a desk: the same order, the sheet as the round 7 centred dialog; the photo tiles are `--thumb` 56.

### 1.2 The write

As today, plus `busId` (the seat's bus or the picked one, else `null`, as v1 writes it), and the photos. How several
photos sit beside v1's single `photo` field is the backend's (stage 3), and is listed at the end of this spec: the UI
needs only that the incident's photos can be read back as a list.

### 1.3 After Save, for an Accident only

The sheet is **not** closed. Its body is replaced in place (the sheet does not re-open, so it does not play its entry
again) by:

- a `.pe-claim-state` line: the `ok` mark in `--ok`, "Accident saved. The insurer has not been told yet."
  (`pcAccidentSaved`, [HI DRAFT] "दुर्घटना सेव हुई। बीमा कंपनी को अभी नहीं बताया गया है।");
- **"Prepare the insurance claim"** (`pcPrepare`, [HI DRAFT] "बीमा क्लेम तैयार करें"), `.btn-primary .pe-wide`, with
  the `doc` mark; it replaces this sheet with the claim (section 2), focus on the sheet's title;
- **"Not now"** (`pcNotNow`, [HI DRAFT] "अभी नहीं"), `.btn-quiet .pe-wide`; closes the sheet. Attention brings it back
  (section 4).

Every other kind closes and redraws as today. A failed save is today's toast (`peSaveFailed`), the button back.

### 1.4 The incident's row on the person's Incidents card

For a holder of `logIncident` only (the claim record is withheld from every other role by the server; for them the row
is exactly today's), an Accident's row:

- becomes a `button.v2row` that opens its claim (section 2); every other kind stays a plain row;
- gains, at the end of its second line, after " · ", one of:
  - "Insurer not told · {hours left}" (`peIncClaimLeft`, [HI DRAFT] "बीमा कंपनी को नहीं बताया · {0}") where
    `{hours left}` is `pcHoursLeft` / `pcHoursLate` (section 2.2), the words in `--warn` / `--bad` through a
    `.badge-warn` / `.badge-bad` in the row's `.act`, beside the cost;
  - "Claim sent {date}" (`peIncClaimSent`, [HI DRAFT] "क्लेम भेजा {0}") with a `.badge-ok` "Sent" (`pcStateSent`);
  - "Insurer told {date}" (`peIncClaimTold`, [HI DRAFT] "बीमा कंपनी को बताया {0}") with a `.badge-ok` "Told"
    (`pcStateToldShort`, [HI DRAFT] "बताया").

On a phone the `.act` column's three-tap cap (round 7) wraps the badge's words; at a desk the row stays one line and the
second line is what is cut, as every desk row.

---

## 2. The claim (one sheet: before sending, sending, sent)

Module: `v2/screens/people.js` (or a `claim` part of it). **A sheet, not a fourteenth screen**: the claim is about one
incident of one person, People already owns the incident and opens sheets from params (as the Gate round opens a
check's panel), and `caps.js` pins thirteen screens. `data-sheet="claim"`, `data-incident="<id>"`.

**Opened from:** 1.3's button; an Accident's row (1.4); Attention's row (section 4), which routes to
`people` with `params: { id: <driverId>, claim: <incidentId> }`; People opens the person's page and then the sheet. If
the person's record is not on the device (removed, or never sent), People opens the sheet over its list, and the
driver part says "His record is not on this device." (`pcNoDriverRec`, [HI DRAFT] "उसका रिकॉर्ड इस डिवाइस पर नहीं है।").

**Who:** the sheet needs `logIncident`; a login without it never reaches it (the row is not a button, the route param is
ignored). Send needs `sendClaim` (2.6).

**Title** (`.ov-title`, `--t3`): "Insurance claim: {reg}" (`pcTitle`, [HI DRAFT] "बीमा क्लेम: {0}"); with no bus,
"Insurance claim: {driver}".

**Loading:** the sheet opens at once with `skeleton(4)` in its body while it reads the incident, the bus, the person,
`meta/garage` and the claim record (if any) from the device: no fleet-wide read, nothing listed. Then the body is drawn
in one string.

**What is typed is kept** on the device as the person types (each field's `input`, at most once every 500 ms, and on
`blur`), so a sheet closed, a phone locked or a page reloaded comes back as it was. Under the state line, `.pe-claim-src`:
"Draft kept on this phone {time}" (`pcDraftKept`, [HI DRAFT] "ड्राफ़्ट इस फ़ोन पर रखा है {0}"). Whether the draft also
syncs to the other devices is the backend's (listed at the end).

### 2.1 Structure, before sending (phone, 360 px)

One `.v2form` column in `.ov-body`, in this order. Each part is a `.pe-claim-h` heading, the content, and a
`.pe-claim-src` caption saying where it came from (the UX doc's B1: "each part saying where it came from").

1. **The state line** (`.pe-claim-state`): a badge and the hours.
   - In the window: `.badge-warn` with the `clock` mark, "Not sent · 31 hours left" (`pcStateDraft` "Not sent",
     [HI DRAFT] "नहीं भेजा"; `pcHoursLeft`).
   - Past it: `.badge-bad` with the `alert` mark, "Not sent · 5 hours late" (`pcHoursLate`).
2. **"Before it can go"** (`pcStopTitle`, [HI DRAFT] "भेजने से पहले") **— only when something stops Send.** A `.card`
   holding one `.v2row` per stopper, in the order below: `.lead` the `warn` mark in `--warn`, `.t` the stopper in
   words, `.act` its fix as a `.btn` (a desk row stays 32 px; on a phone the button's words wrap inside three taps).
   Each fix keeps the draft (it is already kept) and, where it leaves this sheet, replaces it; the place it opens has
   a "Back to the claim" (`pcBackToClaim`, [HI DRAFT] "क्लेम पर वापस") quiet button that re-opens this sheet.

   | Stopper (in this order) | Words | Fix |
   |---|---|---|
   | No bus on the incident | "No bus on this accident." (`pcStopNoBus`, [HI DRAFT] "इस दुर्घटना पर कोई बस नहीं है।") | The bus picker opens in place under the row ("Choose the bus", `pcFixBus`, [HI DRAFT] "बस चुनें"); the choice is kept on the claim, the incident is left as written |
   | The bus has no Insurance paper in force (round 9's "paper that runs out last", a removed one skipped) | "{reg} has no Insurance paper." (`pcStopNoPaper`, [HI DRAFT] "{0} का बीमा कागज़ नहीं है।") | "Open the bus's papers" (`pcFixPaper`, [HI DRAFT] "बस के कागज़ खोलें"): Buses -> the bus, its "Add Insurance" sheet (round 9) |
   | The paper has no number | "The Insurance paper has no policy number." (`pcStopNoNumber`, [HI DRAFT] "बीमा कागज़ पर पॉलिसी नंबर नहीं है।") | The same, its "Change Insurance" sheet |
   | No insurers at all | "No insurers are set up yet." (`pcStopNoInsurers`, [HI DRAFT] "अभी कोई बीमा कंपनी जोड़ी नहीं गई है।") | "Add an insurer" (`meInsAdd`): the insurer sheet (5.3); on its Save the claim re-opens with that insurer linked to this policy |
   | Insurers exist, this policy is not linked | "Policy {number} is not linked to an insurer yet." (`pcStopNoInsurer`, [HI DRAFT] "पॉलिसी {0} अभी किसी बीमा कंपनी से जुड़ी नहीं है।") | No button: the row's fix is the insurer choice in part 3 below, and the row says "Choose it below." (`pcChooseBelow`, [HI DRAFT] "नीचे चुनें।") in its `.sub` |
   | The insurer has no claim address | "{insurer} has no claim email address." (`pcStopNoAddress`, [HI DRAFT] "{0} का क्लेम ईमेल पता नहीं है।") | "Open {insurer}" (`pcFixInsurer`, [HI DRAFT] "{0} खोलें"): its insurer sheet (5.3) |
   | A photo ticked to go is still in this phone's queue | "1 photo is still uploading from this phone." / "{n} photos are ..." (`pcStopUploading`, [HI DRAFT] "{n} फोटो अभी इस फ़ोन से अपलोड हो रही है।") | None; the row goes by itself when the queue empties (the photo module's own event redraws only this card) |
   | The accident's date and time are later than now | "The accident time is later than now." (`pcStopFuture`, [HI DRAFT] "दुर्घटना का समय अभी से बाद का है।") | None: the date box gets `aria-invalid` (2.1 part 5) |

   A photo that failed to upload and sits in the record inline is not a stopper: it is attached from the record (UX
   §6).
3. **To** (`pcTo`, [HI DRAFT] "किसको").
   - **Insurer** (`pcInsurer`, [HI DRAFT] "बीमा कंपनी"). Linked: the name as a `.pe-claim-fact`, a `.btn-quiet`
     "Change" (`pcChange`, [HI DRAFT] "बदलें") beside it that turns the line into the select below. Not linked: a
     `label.num` "Which insurer is policy {number} with?" (`pcInsurerPick`, [HI DRAFT] "पॉलिसी {0} किस बीमा कंपनी की
     है?") and a `.select` whose first option is "Choose an insurer" (`pcInsurerPickPh`, [HI DRAFT] "बीमा कंपनी चुनें"),
     chosen and disabled (People's `selectOf` with a prompt: nothing is chosen that the person did not pick), then the
     insurers by name. Choosing one writes the link to `meta/garage` at once and says, in `.pe-claim-src`, "Kept for
     policy {number} from now on." (`pcInsurerKept`, [HI DRAFT] "अब से पॉलिसी {0} के लिए यही रहेगी।"). Offline the
     select is `disabled` with `.pe-claim-src` "Choosing needs a connection." (`pcInsurerOffline`, [HI DRAFT] "चुनने के
     लिए इंटरनेट चाहिए।"): the garage row is not written offline, as Garage setup.
   - **Claim address** (`pcClaimAddress`, [HI DRAFT] "क्लेम का पता"): the address, `.pe-claim-fact`, or "Not set"
     (`pcNotSet`, [HI DRAFT] "तय नहीं") in `--ink-dim`.
   - **Copy to** (`pcCopyTo`, [HI DRAFT] "कॉपी"): the insurer's copy addresses, comma-separated, then always "and a copy
     to the company's mailbox" (`pcCopyCompany`, [HI DRAFT] "और कंपनी के मेलबॉक्स को एक कॉपी"). The company address is
     the server's (`CLAIM_MAIL_CC`) and is not shown: the phone does not hold it.
   - Caption: "From Garage setup -> Insurers." (`pcSrcIns`, [HI DRAFT] "गैराज सेटिंग -> बीमा कंपनियाँ से।").
4. **The bus** (`pcBus`, [HI DRAFT] "बस"). A plain list of facts, each a `label`-less pair: a `--t6` `--ink-dim` word
   above a `.pe-claim-fact` value: Registration (`pcReg`, [HI DRAFT] "रजिस्ट्रेशन"), Make and model (`pcMake`, [HI
   DRAFT] "मेक और मॉडल"), Chassis number (`pcChassis`, [HI DRAFT] "चेसिस नंबर"), Engine number (`pcEngine`, [HI
   DRAFT] "इंजन नंबर"), Policy number (`pcPolicy`, [HI DRAFT] "पॉलिसी नंबर"), and "Insurance paper runs to {date}"
   (`pcPolicyRuns`, [HI DRAFT] "बीमा कागज़ {0} तक है"). A value the record lacks reads "Not recorded" (`pcNotRecorded`,
   [HI DRAFT] "दर्ज नहीं") in `--ink-dim`; only the policy number stops Send. Caption: "From Buses -> {reg}: the bus
   and its Insurance paper." (`pcSrcBus`, [HI DRAFT] "बसें -> {0} से: बस और उसका बीमा कागज़।"). Not editable here: a
   wrong number is put right on the bus.
5. **When and where** (`pcWhen`, [HI DRAFT] "कब और कहाँ").
   - `.pe-claim-when`: "Date of the accident" (`pcDate`, [HI DRAFT] "दुर्घटना की तारीख़"), `input.field type="date"`,
     and "Time" (`pcTime`, [HI DRAFT] "समय"), `input.field type="time"`, both pre-set to the incident's `at` in local
     time; side by side, wrapping under each other below about 300 px of room. Both are required to hold a value (the
     inputs cannot be cleared to nothing: an emptied box puts the incident's value back on `blur`).
   - Caption under them: "Set to when the incident was logged. Change it if the accident was earlier."
     (`pcSrcWhen`, [HI DRAFT] "जब घटना दर्ज हुई तब का समय है। अगर दुर्घटना पहले हुई तो बदलिए।").
   - "Where it happened" (`pcPlace`, [HI DRAFT] "कहाँ हुई"), `input.field type="text"`, placeholder "e.g. NH 48 near
     Shahpura, towards Jaipur" (`pcPlacePh`, [HI DRAFT] "जैसे NH 48, शाहपुरा के पास, जयपुर की तरफ़"), at most 200
     characters. Empty is allowed (not in the UX doc's stoppers); the mail then says "Place: not given".
6. **The driver** (`pcDriver`, [HI DRAFT] "ड्राइवर"). Facts as part 4: Name, "Licence number" (the old app's
   `cbLicenceNo` words, here `pcLicNo`, लाइसेंस नंबर), "Licence valid to" (`pcLicExp`, लाइसेंस वैधता, the old app's
   `cbLicenceExp`). No licence on his record: one `.pe-claim-why` line with the `warn` mark, "No licence on file. The
   mail will say so." (`pcNoLicence`, [HI DRAFT] "फ़ाइल में लाइसेंस नहीं है। मेल में यही लिखा जाएगा।"); not a
   stopper. Caption: "From People -> {name}." (`pcSrcDriver`, [HI DRAFT] "लोग -> {0} से।").
7. **What happened** (`pcWhat`, [HI DRAFT] "क्या हुआ"). `textarea.field`, 5 rows, pre-filled with the incident's
   note, at most 2,000 characters. Caption **above** the box (the reader must know what kind of writing this is before
   writing, as People's note sheet): "This goes to the insurer as you see it. A change here stays on the claim; the
   incident keeps its own note." (`pcSrcWhat`, [HI DRAFT] "यह बीमा कंपनी को वैसा ही जाएगा जैसा आप देख रहे हैं। यहाँ का
   बदलाव क्लेम पर रहेगा; घटना का अपना नोट वैसा ही रहेगा।"). Empty is allowed; the mail then says "Details to follow
   by phone."
8. **Attachments** (`pcAttach`, [HI DRAFT] "साथ में भेजी जाने वाली चीज़ें"). One `label.v2row.pe-att` per item: `.lead`
   the picture as a `.photo-img` (`--thumb`), or the `doc` mark when there is no photo; `.txt` its name and a `.sub`;
   `.act` the native checkbox `input.pe-tick type="checkbox"`. The whole row is the tick's target.

   | Item | Name | Ticked when opened |
   |---|---|---|
   | Each of the incident's photos, in order | "Damage photo {n}" (`pcAttDamage`, [HI DRAFT] "नुकसान की फोटो {0}") | on |
   | Each photo added here | the same, numbered on | on |
   | The Insurance paper's photo | "Insurance paper" (`pcAttPaper`, [HI DRAFT] "बीमा कागज़") | on |
   | The licence, front | "Driving licence, front" (`pcAttLicFront`, [HI DRAFT] "ड्राइविंग लाइसेंस, आगे") | **off** |
   | The licence, back | "Driving licence, back" (`pcAttLicBack`, [HI DRAFT] "ड्राइविंग लाइसेंस, पीछे") | **off** |

   - Both licence rows carry the `.sub` "Goes only if you tick it." (`pcAttLicWhy`, [HI DRAFT] "टिक करेंगे तभी
     जाएगा।"). Their tick is off every time a draft is first made; once he ticks it, the draft keeps his choice.
   - An item the app does not hold is a row with no checkbox, the `doc` mark and `.sub` "Not kept in the app"
     (`pcAttNotHeld`, [HI DRAFT] "ऐप में नहीं रखा"), so nothing is hidden: the paper's photo, the licence's front or back
     when there is none.
   - The licence photo is not loaded until the row is ticked or its picture pressed (`photos.js` rule 3: a licence
     nobody asked to see is a request nobody asked for); until then its `.lead` is the `doc` mark.
   - A photo still uploading shows the photo module's own "Sending" badge in its `.sub`; "Not sent" likewise.
   - Under the rows, "Add a photo" (`pcAttAdd`, [HI DRAFT] "फोटो जोड़ें"): `photoCapture`, through the queue. At most 12
     damage photos on a claim (the incident's and these together); the tile leaves at 12.
   - Then always, `.pe-claim-src`: "No RC is kept in the app. The mail asks the insurer to say if they need it, or
     anything else." (`pcNoRc`, [HI DRAFT] "ऐप में RC नहीं रखी जाती। मेल में बीमा कंपनी से पूछा गया है कि उन्हें यह या
     कुछ और चाहिए तो बताएं।").
   - Too large for one mail (2.4): the rows that will not go keep their tick and gain `.sub` in `--bad` "Will not go:
     too large" (`pcAttTooBig`, [HI DRAFT] "नहीं जाएगी: बहुत बड़ी"), and one `.pe-claim-why` line under the list: "Too
     large for one mail ({mb} MB is the limit). Untick some, or these will not go: {names}." (`pcTooBig`, [HI DRAFT]
     "एक मेल के लिए बहुत बड़ा ({0} MB सीमा है)। कुछ हटाइए, नहीं तो ये नहीं जाएँगी: {1}।"). A warning, not a stopper
     (UX B3).
9. **The mail** (`pcMail`, [HI DRAFT] "मेल"). "Subject" (`pcSubject`, [HI DRAFT] "विषय") and the subject as a
   `.pe-claim-fact`; then `details.pe-claim-more` with `summary` "See the mail as the insurer gets it" (`pcSeeMail`,
   [HI DRAFT] "मेल वैसा देखिए जैसा बीमा कंपनी को मिलेगा"), closed by default, holding `pre.pe-claim-mail` with the body
   (section 6), rebuilt from the fields above on each kept change. `details` is native (no script to open it).
10. **The Send bar** (`.pe-claim-send`, sticky at the bottom edge of the sheet's body, so a claim with nothing missing
    is open-and-press: the UX doc's two taps from Attention). In it, in order:
    - the refused block (2.5), when the last press was refused;
    - the warning line, when the policy had run out before the accident (2.4);
    - **Send** (`.btn .btn-primary`, full width on a phone, its words wrapping; at a desk as wide as its words up to
      `--btn-max`), with the `doc` mark: "Send to {insurer} ({address})" (`pcSend`, [HI DRAFT] "{0} ({1}) को भेजें");
    - under it, when Send cannot be pressed, its reason (2.6), one `.pe-claim-why` line;
    - **"Told the insurer another way"** (`pcToldBtn`, [HI DRAFT] "बीमा कंपनी को दूसरे तरीके से बताया"),
      `.btn .btn-quiet`, always pressable (online or not, mail set up or not). It opens section 3.

### 2.2 Hours left and late (one rule, used by the sheet, the incident row and Attention)

- **From:** the accident time typed on the claim; with no claim opened yet, the incident's `at`.
- **Window:** the linked insurer's hours; with no insurer linked, or none set on it, **48**.
- **Left** = window - (now - from), in whole hours, rounded down. 1 or more: "{n} hours left" / "1 hour left"
  (`pcHoursLeft`, `{one, other}`, [HI DRAFT] "{n} घंटे बाकी"). Between 0 and 1: "Less than an hour left"
  (`pcUnderHour`, [HI DRAFT] "एक घंटे से कम बाकी"). Below 0: "{n} hours late" / "1 hour late" (`pcHoursLate`, [HI
  DRAFT] "{n} घंटे देर"), n = how far past, rounded up.
- The hours are worked out when the sheet is drawn and when the Attention index is built: they do not tick on screen.
- With no insurer linked the sub-line says so (section 4).

### 2.3 Desk (1024 px and up)

The round 7 sheet: a dialog in the middle of the window, the panel's `max-width: 40rem`, density `desk` (rows 32 px,
`--pad` 8, `--t5` 15). The parts stay one column: the claim is read top to bottom, as the insurer will. The fact pairs of
parts 4 and 6 sit two to a line (a two-column grid, `gap: var(--s2) var(--s4)`, inside the `.v2form`; one column below
480 px of panel). Text fields are capped at `--field-max`. The Send bar stays sticky at the dialog's bottom edge. The
attachment rows grow to hold their 56 px thumbnail (they are never windowed).

### 2.4 Warnings that do not stop Send

- **The policy had run out before the accident date:** the warning line above Send, `warn` mark: "The Insurance paper
  ran out on {expiry}, before the accident on {date}." (`pcExpiredWhy`, [HI DRAFT] "बीमा कागज़ {0} को खत्म हो गया था,
  दुर्घटना ({1}) से पहले।"), and Send's own words become "Policy ran out {expiry}. Send anyway to {insurer}
  ({address})" (`pcSendExpired`, [HI DRAFT] "पॉलिसी {0} को खत्म हो गई थी। फिर भी {1} ({2}) को भेजें"). No second
  dialog. The button keeps `.btn-primary`: the choice is his, and the words carry the warning.
- **The only policy recorded begins after the accident date** (23 Dec; insurance-tracker-contract.md 12.2): the same place and
  mark, "This policy starts on {start}, after the accident on {date}. The one before it is not recorded here."
  (`pcBeginsWhy`, [HI DRAFT] "यह पॉलिसी {start} से शुरू होती है, दुर्घटना ({date}) के बाद। इससे पहले की पॉलिसी यहाँ दर्ज नहीं है।"), and Send's words become "Policy starts {start}. Send anyway to {insurer} ({address})" (`pcSendBegins`, [HI DRAFT] "पॉलिसी {start} से शुरू होती है। फिर भी {insurer} ({address}) को भेजें").
- **Attachments larger than the mail limit:** 2.1 part 8. The limit and the sizes come from the server (listed at the
  end): while it has not answered, nothing is said; Send is not held for it.

### 2.5 Sending, and its answers

**Press.** Send becomes `aria-disabled="true"` and reads "Sending to {insurer}..." (`pcSending`, [HI DRAFT] "{0} को
भेज रहे हैं..."), the parts above are wrapped in a `fieldset` set `disabled` (no edit while it goes), "Told the insurer
another way" is `aria-disabled`, and the sheet's Close still works (closing does not cancel: the request carries on and
its answer is drawn the next time the claim is opened). No spinner: the words say it is working (photos.js's rule). The
press's own `scale(0.97)` is the only movement. The phone uploads nothing at Send: the server fetches the attachments.

**Accepted** (the server wrote the claim as sent): the body is redrawn in place as the sent claim (2.7), its state line
fading in (section 8), and a toast `ok`: "Sent to {insurer}" (`pcSentToast`, [HI DRAFT] "{0} को भेजा गया").

**Already sent by someone else, or by this press's retry** (the server's "sent by"): drawn as accepted, and the state
line adds "Sent by {name} at {time}." (`pcAlreadySent`, [HI DRAFT] "{0} ने {1} बजे भेजा।"); toast `warn` with the same
words. Nothing is sent twice.

**Refused by the mail server:** nothing is written as sent; the draft is as it was; the fieldset is enabled again and
Send has its words back. A `.pe-claim-fail` block appears at the top of the Send bar (the `bad` mark, its words in
`--ink`), and stays until the next press:

| The server's reason | Words |
|---|---|
| The password or login was refused | "Not sent. The mail server refused the password." (`pcFailAuth`, [HI DRAFT] "नहीं भेजा। मेल सर्वर ने पासवर्ड नहीं माना।") |
| The mail server could not be reached | "Not sent. The mail server could not be reached." (`pcFailReach`, [HI DRAFT] "नहीं भेजा। मेल सर्वर तक नहीं पहुँच सके।") |
| An address was refused | "Not sent. The mail server would not take the address {address}." (`pcFailAddress`, [HI DRAFT] "नहीं भेजा। मेल सर्वर ने पता {0} नहीं लिया।") |
| Too large | "Not sent. The attachments are too large for the mail server. Untick some and send again." (`pcFailBig`, [HI DRAFT] "नहीं भेजा। अटैचमेंट मेल सर्वर के लिए बहुत बड़े हैं। कुछ हटाकर फिर भेजिए।") |
| Mail is not set up | "Not sent. Email is not set up on the server." (`pcFailNoMail`, [HI DRAFT] "नहीं भेजा। सर्वर पर ईमेल सेट नहीं है।") |
| Not allowed (the server's refusal of `sendClaim`) | "Not sent. This login may not send claims." (`pcFailPerm`, [HI DRAFT] "नहीं भेजा। यह लॉगिन क्लेम नहीं भेज सकता।") |
| The incident was deleted meanwhile | the whole body becomes the empty state (`empty()`, `delete` mark): "This accident was deleted. Its draft went with it." (`pcGone`, [HI DRAFT] "यह दुर्घटना मिटा दी गई। उसका ड्राफ़्ट भी गया।") |
| Anything else | "Not sent: {the server's words}" (`pcFailOther`, [HI DRAFT] "नहीं भेजा: {0}") |

Under every "Not sent" block, one line: "Nothing was sent. The claim is as you left it." (`pcFailKept`, [HI DRAFT]
"कुछ नहीं भेजा गया। क्लेम वैसा ही है जैसा आपने छोड़ा।"). Plus a toast `bad` with the first line.

**No answer** (the connection dropped, or no reply in 60 s): the block, with the `warn` mark: "No answer from the
server. It may still have gone. Open this claim again in a minute: it will say Sent if it did." (`pcNoAnswer`, [HI
DRAFT] "सर्वर से जवाब नहीं आया। हो सकता है मेल चला गया हो। एक मिनट बाद क्लेम फिर खोलिए: गया होगा तो 'भेजा गया' दिखेगा।").
Send is pressable again; a second press is safe (the server answers "Sent by").

### 2.6 When Send cannot be pressed

Send is drawn, never hidden, `aria-disabled="true"` (not `disabled`, so it keeps focus and a screen reader reads it),
`opacity: 0.5` from the component, and **one** reason under it: the first that applies, in this order. Pressing it
anyway does nothing but move focus to the reason line (`tabindex="-1"` on it).

| Order | When | Reason under Send |
|---|---|---|
| 1 | The login holds `logIncident` but not `sendClaim` | "Only the owner or a supervisor can send a claim. You can still prepare it." (`pcWhyPerm`, [HI DRAFT] "क्लेम सिर्फ़ मालिक या सुपरवाइज़र भेज सकते हैं। आप इसे तैयार कर सकते हैं।") |
| 2 | Offline (the shell's own offline state) | `offline` mark: "Needs a connection. Nothing is sent from this phone later on its own." (`pcWhyOffline`, [HI DRAFT] "इंटरनेट चाहिए। यह फ़ोन बाद में अपने-आप कुछ नहीं भेजेगा।") |
| 3 | The server's health says mail is not set up | "Email is not set up on the server. Use \"Told the insurer another way\", or ask whoever runs the server." (`pcWhyNoMail`, [HI DRAFT] "सर्वर पर ईमेल सेट नहीं है। \"दूसरे तरीके से बताया\" इस्तेमाल कीजिए, या सर्वर चलाने वाले से कहिए।") |
| 4 | The first stopper in "Before it can go" is "no insurer chosen" | "Choose the insurer first." (`pcWhyNoInsurer`, [HI DRAFT] "पहले बीमा कंपनी चुनिए।") |
| 4 | ... is "the insurer has no address" | "{insurer} has no claim email address. Add it in Garage setup -> Insurers." (`pcWhyNoAddress`, [HI DRAFT] "{0} का क्लेम ईमेल पता नहीं है। गैराज सेटिंग -> बीमा कंपनियाँ में जोड़िए।") |
| 4 | ... is any other stopper | that stopper's own words, then " See above." (`pcWhySeeAbove`, [HI DRAFT] " ऊपर देखिए।") |
| 5 | The health answer has not come yet (at most 9 s, as `warmUp`) | "Checking the server..." (`pcWhyChecking`, [HI DRAFT] "सर्वर देख रहे हैं...") |

With no insurer chosen, Send reads "Send to the insurer" (`pcSendNoInsurer`, [HI DRAFT] "बीमा कंपनी को
भेजें"); with no address, "Send to {insurer}". When the health read fails but sync says online, Send is pressable:
the server's own answer (2.5, "Mail is not set up") is the truth.

A login holding neither capability never sees the sheet. Store, mechanic, driver, conductor, crew manager and office:
no row button, no Attention row, no sheet.

### 2.7 The claim, sent

The same sheet. Body, top to bottom:

1. **State line:** `.badge-ok` with the `ok` mark, "Sent" (`pcStateSent`, [HI DRAFT] "भेजा गया"), and "{date}, {time}".
2. **The record of the send**, a `.card` of fact pairs (as 2.1 part 4): Sent by (`pcSentBy`, [HI DRAFT] "किसने
   भेजा"), When (`pcSentAt`, [HI DRAFT] "कब"), From (`pcFrom`, [HI DRAFT] "किस पते से"), To (`pcToAddr`, [HI DRAFT]
   "किस पते पर"), Copy to (`pcCopyTo`), Subject (`pcSubject`), Attached (`pcAttached`, [HI DRAFT] "साथ भेजा"): the
   names, one per line, or "Nothing attached" (`pcAttNone`, [HI DRAFT] "कुछ नहीं भेजा"). All as the server wrote them,
   not as the draft said.
3. `.pe-claim-src`: "Sent means the mail server accepted it. If the mail bounces, the bounce comes to the company's
   mailbox." (`pcAcceptedNote`, [HI DRAFT] "'भेजा गया' का मतलब है कि मेल सर्वर ने इसे ले लिया। अगर मेल लौटता है तो
   वह कंपनी के मेलबॉक्स में आएगा।").
4. `details.pe-claim-more`, "See what was sent" (`pcWhatSent`, [HI DRAFT] "जो भेजा गया वह देखिए"), holding the body as
   sent in `pre.pe-claim-mail`. Read only.
5. **The insurer's claim number** (section 3.2).

Not on it: Send, "Told the insurer another way", any editable part of what was sent.

---

## 3. "Told the insurer another way", and the claim number

### 3.1 Told the insurer another way

Opened by its button in the Send bar (before a send only). It replaces the claim sheet; its Close and "Back to the
claim" (`pcBackToClaim`) re-open the claim with nothing lost.

- **Title:** "Told the insurer another way" (`pcToldBtn`).
- `.pe-label` first: "For an insurer that takes claims only by phone, on its website or through the agent. Nothing is
  emailed." (`pcToldWhy`, [HI DRAFT] "उस बीमा कंपनी के लिए जो क्लेम सिर्फ़ फ़ोन, वेबसाइट या एजेंट से लेती है। कोई ईमेल नहीं
  जाएगा।").
- **How** (`pcToldHow`, [HI DRAFT] "कैसे"): a `.select` with the prompt "Choose how" (`pcToldHowPh`, [HI DRAFT] "कैसे,
  चुनिए") chosen and disabled, then "Phone" (`pcToldPhone`, [HI DRAFT] "फ़ोन"), "Their website (portal)"
  (`pcToldPortal`, [HI DRAFT] "उनकी वेबसाइट (पोर्टल)"), "The agent" (`pcToldAgent`, [HI DRAFT] "एजेंट").
- **Reference (optional)** (`pcToldRef`, [HI DRAFT] "रेफ़रेंस (ज़रूरी नहीं)"), `input.field`, placeholder "Call
  reference, portal number or the agent's name" (`pcToldRefPh`, [HI DRAFT] "कॉल रेफ़रेंस, पोर्टल नंबर या एजेंट का
  नाम"), at most 120 characters.
- **When you told them** (`pcToldWhen`, [HI DRAFT] "कब बताया"): date and time boxes as 2.1 part 5, pre-set to now;
  a time later than now is refused under them, "That is later than now." (`pcToldFuture`, [HI DRAFT] "यह अभी से बाद का
  समय है।").
- **"Record as told"** (`pcToldSave`, [HI DRAFT] "बताया दर्ज करें"), `.btn-primary .pe-wide`. Without a "How":
  `aria-disabled` with "Choose how you told them." (`pcToldNeedHow`, [HI DRAFT] "चुनिए कि कैसे बताया।") under it, in
  `.pe-err`.
- **Works offline:** it is an ordinary record write on the phone, sent with the next sync (it sends nothing to anyone).
- **Saved:** the claim sheet re-opens as told: `.badge-ok` "Told another way" (`pcStateTold`, [HI DRAFT] "दूसरे तरीके
  से बताया"), the line "Told by {name}, {date} {time}, by {how}." (`pcToldBy`, [HI DRAFT] "{0} ने बताया, {1}, {2}
  से।") and the reference when given ("Reference: {ref}", `pcToldRefIs`, [HI DRAFT] "रेफ़रेंस: {0}"), then the claim
  number (3.2). Toast `ok`: "Recorded: insurer told" (`pcToldSaved`, [HI DRAFT] "दर्ज हुआ: बीमा कंपनी को बताया"). No
  Send after it. A failed write: the screen's own `peSaveFailed`, button back.

### 3.2 The insurer's claim number (on a sent or a told claim)

- `label.num` "Insurer's claim number" (`pcClaimNo`, [HI DRAFT] "बीमा कंपनी का क्लेम नंबर"), `input.field`,
  `autocomplete="off"`, placeholder "As the insurer gave it, by mail or phone" (`pcClaimNoPh`, [HI DRAFT] "जैसा बीमा
  कंपनी ने मेल या फ़ोन पर दिया"), at most 60 characters.
- "Save the claim number" (`pcClaimNoSave`, [HI DRAFT] "क्लेम नंबर सेव करें"), `.btn` (not primary: the sheet's main
  act is done), `aria-disabled` while the box is empty or unchanged.
- Saved: the box is replaced by the number as a `.pe-claim-fact` and "Written by {name}, {date}" (`pcClaimNoBy`, [HI
  DRAFT] "{0} ने लिखा, {1}"), with a `.btn-quiet` "Change" (`pcChange`) that brings the box back holding it. Toast `ok`
  "Claim number saved" (`pcClaimNoSaved`, [HI DRAFT] "क्लेम नंबर सेव हुआ"). Works offline, as 3.1.

---

## 4. Attention: an accident nobody has told the insurer about

Module `v2/screens/attention.js`. One new kind, `claim`, appended last to `KINDS` (so the builders' `KINDS[n]` indexes
hold): `{ key: 'claim', cap: 'sendClaim', mark: 'doc', stores: ['incidents', 'claims', 'buses', 'drivers', 'meta'] }`,
its band set per row (below). Who: holders of `sendClaim`. Built once per index, never per draw, as every kind.

**A row** for every live Accident incident with no claim sent or told. Drawn by the existing `drawRow`, `a.v2row
.v2row-why`, nothing new:

- **Title:** "Accident, {reg}, {driver}: insurer not told" (`attClaimT`, [HI DRAFT] "दुर्घटना, {0}, {1}: बीमा कंपनी
  को नहीं बताया"); with no bus, "Accident, {driver}: insurer not told" (`attClaimTNoBus`, [HI DRAFT] "दुर्घटना, {0}:
  बीमा कंपनी को नहीं बताया").
- **Reason (sub), in the window:** "{hours left} to tell {insurer}. Accident {date}, {time}." (`attClaimLeft`, [HI
  DRAFT] "{1} को बताने के लिए {0}। दुर्घटना {2}, {3}।"), `{hours left}` from 2.2.
- **Reason, late:** "{hours late}. {insurer} gives {window} hours." (`attClaimLate`, [HI DRAFT] "{0}। {1} {2} घंटे
  देती है।").
- With no insurer linked, `{insurer}` is "the insurer" (`attClaimTheInsurer`; `attClaimInsurerFirst` where it begins the sentence, [HI DRAFT] "बीमा कंपनी") and the sub ends
  "No insurer chosen yet: 48 hours assumed." (`attClaimNoIns`, [HI DRAFT] "अभी बीमा कंपनी नहीं चुनी: 48 घंटे माने
  गए।").
- **Figure (act):** the hours, `figureOf(hours, 'attUnitH')` ("31 h"); late, the hours late with the same unit, the
  reason saying "late" in words.
- **Tone and band:**
  - in the window: tone `warn` (the `doc` mark in `--warn`), **band 3** ("Waiting", today's work), basis = hours since
    the accident, so the one standing longest comes first, as band 3 already reads;
  - late: tone `crit` (the `doc` mark in `--bad`), **band 1**, basis = hours late, longest late first, as band 1 reads.
- **Press:** `to: 'people', params: { id: <driverId>, claim: <incidentId> }` (section 2).
- **Leaves** when the claim is sent or told, or the incident is deleted. The count can reach zero by construction.

No other part of Attention changes: the 200 cap, the filters, the remainder line, Today's "What needs you" (it reads
the same list).

---

## 5. Insurers (Me -> Garage setup)

Module `v2/screens/me.js`. Who: `garageSetup` (owner, supervisor), the writers of `meta/garage`, exactly as the Garage
setup row (round 9 item 2). Every other login: no row, no sheet. Offline: the row says it needs the network, as Garage
setup does (`mePinOffline` toast), because `meta/garage` is not written offline.

### 5.1 The row

In the Garage setup card (`garageBlock`), a second `button.v2row` under "Garage setup": `.lead` the `doc` mark, `.t`
"Insurers" (`meIns`, [HI DRAFT] "बीमा कंपनियाँ"), `.sub` "{n} insurers · where accident claims are sent" (`meInsHint`,
`{one, other}`, [HI DRAFT] "{n} बीमा कंपनियाँ · दुर्घटना के क्लेम कहाँ जाते हैं"); with none, "None yet · where accident
claims are sent" (`meInsHintNone`, [HI DRAFT] "अभी कोई नहीं · दुर्घटना के क्लेम कहाँ जाते हैं"). A copy of the row the
server sent `_redacted` opens nothing, as Garage setup.

### 5.2 The list sheet

- **Title:** "Insurers" (`meIns`).
- One `button.v2row` per insurer, by name: `.t` the name; `.sub` "{address} · {hours} hours to tell them"
  (`meInsRowSub`, [HI DRAFT] "{0} · बताने के लिए {1} घंटे"); with no address, `.sub` "No claim email address" in
  `--warn` with the `warn` mark (`meInsNoMail`, [HI DRAFT] "क्लेम ईमेल पता नहीं"). Press opens 5.3.
- "Add an insurer" (`meInsAdd`, [HI DRAFT] "बीमा कंपनी जोड़ें"), `.btn .me-wide`, `add` mark, after the rows.
- **Empty:** `empty()` with the `doc` mark: "No insurers yet" (`meInsNone`, [HI DRAFT] "अभी कोई बीमा कंपनी नहीं") and
  the hint "Add the ones that cover the buses, with the email address their claims go to." (`meInsNoneHint`, [HI DRAFT]
  "बसों का बीमा करने वाली कंपनियाँ जोड़िए, उस ईमेल पते के साथ जहाँ उनके क्लेम जाते हैं।"), then the Add button.
- **One insurer:** the one row and the button. **Many:** not windowed or capped; a garage has a handful (more than 50
  would be a different business, and the rows still draw in one string).

### 5.3 One insurer (add or change)

Title "Add an insurer" (`meInsAdd`) or the insurer's name. One `form.v2form`, `data-sheet="insurer"`:

- "Insurer's name" (`meInsName`, [HI DRAFT] "बीमा कंपनी का नाम"), placeholder "As it is written on the policy"
  (`meInsNamePh`, [HI DRAFT] "जैसा पॉलिसी पर लिखा है"). No company is suggested or seeded.
- "Claim email address" (`meInsMail`, [HI DRAFT] "क्लेम का ईमेल पता"), `type="email"`, `autocomplete="off"`,
  `inputmode="email"`.
- "Copy to (optional)" (`meInsCc`, [HI DRAFT] "कॉपी (ज़रूरी नहीं)"), `.pe-hint`-style `me-note` under it: "The agent
  or broker. More than one: put a comma between them." (`meInsCcHint`, [HI DRAFT] "एजेंट या ब्रोकर। एक से ज़्यादा
  हों तो बीच में कॉमा लगाइए।").
- "Hours to tell them after an accident" (`meInsHours`, [HI DRAFT] "दुर्घटना के बाद बताने के घंटे"),
  `inputmode="numeric"`, empty by default, with the note "From the policy. 48 if left empty." (`meInsHoursHint`, [HI
  DRAFT] "पॉलिसी से। खाली छोड़ें तो 48।").
- **Policies with this insurer** (`meInsPolicies`, [HI DRAFT] "इस बीमा कंपनी की पॉलिसियाँ"), read only: one plain
  `.v2row` per linked policy number, `.t` the number, `.sub` the bus it is on now (its registration) or "On no bus now"
  (`meInsPolicyNoBus`, [HI DRAFT] "अभी किसी बस पर नहीं"). None: `me-note` "None yet. A policy is linked the first time
  a claim is prepared for its bus." (`meInsPoliciesNone`, [HI DRAFT] "अभी कोई नहीं। किसी बस का पहला क्लेम तैयार करते
  समय उसकी पॉलिसी जुड़ती है।"). A link is changed from the claim (2.1 part 3), not here.
- The reason line (`me-note`, `data-g-why`, as Garage setup) and **Save** (`meGSave`), `.btn-primary .me-wide`,
  `aria-disabled` with the first reason under the fields, in the order drawn:
  - name empty: "Write the insurer's name." (`meInsNeedName`, [HI DRAFT] "बीमा कंपनी का नाम लिखिए।");
  - the same name (case and spaces ignored) as another insurer: "An insurer with this name is already in the list."
    (`meInsSame`, [HI DRAFT] "इस नाम की बीमा कंपनी पहले से सूची में है।");
  - address not of the shape `x@y.z`, or more than one: "This does not look like one email address: {0}"
    (`meInsBadMail`, [HI DRAFT] "यह एक ईमेल पता नहीं लगता: {0}"). An empty address is allowed (the insurer can be
    saved first and its address added later); its claims then stop at "no claim email address";
  - a copy address not of that shape: "This copy address does not look right: {0}" (`meInsBadCc`, [HI DRAFT] "यह
    कॉपी वाला पता सही नहीं लगता: {0}");
  - hours not a whole number from 1 to 720: "Write the hours as a whole number, 1 to 720." (`meInsBadHours`, [HI
    DRAFT] "घंटे पूरी संख्या में लिखिए, 1 से 720।").
  The field the reason is about gets `aria-invalid="true"`.
- **The write:** `meta/garage` read again, only the insurers part changed, written back whole (`DB.put`), as Garage
  setup's save. Toast `ok` "Insurer saved" (`meInsSaved`, [HI DRAFT] "बीमा कंपनी सेव हुई"). Then the list sheet (5.2)
  re-opens; opened from a claim's fix (2.1 part 2), the claim re-opens instead, with this insurer linked to that
  policy when it came from "No insurers are set up yet".
- **On an insurer that exists: "Remove this insurer"** (`meInsRemove`, [HI DRAFT] "यह बीमा कंपनी हटाएं"),
  `.btn .btn-danger .me-wide`, behind one `V2.confirmDialog` (danger) that names it: "Remove {name}? {n} policies
  point at it; their next claim will ask for an insurer again. Claims already sent keep what was sent."
  (`meInsRemoveAsk`, `{one, other}`, [HI DRAFT] "{0} हटाएं? {n} पॉलिसी इससे जुड़ी हैं; उनके अगले क्लेम में फिर से बीमा
  कंपनी पूछी जाएगी। भेजे जा चुके क्लेम वैसे ही रहेंगे।"); with no policies, "Remove {name}?" (`meInsRemoveAskNone`, [HI
  DRAFT] "{0} हटाएं?"). Yes: "Remove" (`meInsRemoveYes`, [HI DRAFT] "हटाएं"); no: the chrome `cancel`. Toast `ok`
  "Insurer removed" (`meInsRemoved`, [HI DRAFT] "बीमा कंपनी हटाई गई").
- **Not on it:** any SMTP setting, password or server address. Those are the server's environment.

Desk: the round 7 dialog; fields capped at `--field-max`.

---

## 6. The mail (English, built from the claim's fields)

What the person sees under "See the mail" is what the insurer gets (the owner's answer 7). Plain text, no HTML, no
link of any kind. `{...}` are the claim's values; a line whose value is missing says so rather than disappearing.

```
Subject: Claim intimation: {reg}, accident on {date}, policy {policy}

Dear Sir or Madam,

We are writing to tell you of an accident involving a vehicle insured with you.

Policy number: {policy}
Insured: {garage business name}
Vehicle: {reg}, {make and model | "make not recorded"}
Chassis number: {chassis | "not recorded"}
Engine number: {engine | "not recorded"}

Date and time of the accident: {date}, {time}
Place: {place | "not given"}

Driver: {name}
Driving licence: {number}, valid to {expiry}   | "Driving licence: not on our file"

What happened:
{note | "Details to follow by phone."}

Attached: {names, comma-separated | "nothing"}

Please send us the claim number, and tell us if you need any further documents.
We have not attached the vehicle's RC.

{sender's name}
{garage business name}
```

Dates in the mail as "4 Dec 2026", times as "23:40". The licence number and expiry are in the text whether or not the
licence photo is ticked (the UX doc's B1 lists them as part of the claim; the owner's answer 7 is about the photo).

---

## 7. The CSS block (append to `v2/ui/people.css`; floor-checked)

```css
/* insurance-claim-mail-ui.md section 7. Tokens only. */
[data-v2] .pe-claim-h { margin: var(--s3) 0 0; color: var(--ink-dim); font-size: var(--t6); font-weight: 700; line-height: var(--lh); }
[data-v2] .pe-claim-src { margin: 0; color: var(--ink-dim); font-size: var(--t6); line-height: var(--lh); overflow-wrap: anywhere; }
[data-v2] .pe-claim-fact { margin: 0; font-size: var(--t5); line-height: var(--lh); overflow-wrap: anywhere; }
[data-v2] .pe-claim-when { display: flex; flex-wrap: wrap; gap: var(--s2); }
[data-v2] .pe-claim-when > label { flex: 1 1 calc(var(--tap) * 3); min-width: 0; }

[data-v2] label.v2row.pe-att { cursor: pointer; }
[data-v2] label.v2row.pe-att:focus-within { outline: 2px solid var(--accent); outline-offset: -2px; }
[data-v2] .pe-tick { width: var(--tap); height: var(--tap); margin: 0; accent-color: var(--accent); cursor: pointer; }
[data-v2] .pe-att .photo-img { width: var(--thumb); height: var(--thumb); }
[data-v2] label.v2row.pe-att:not(:has(.pe-tick:checked)) .t { color: var(--ink-dim); font-weight: 400; }

[data-v2] .pe-claim-mail {
  margin: 0; padding: var(--s3); max-height: calc(var(--row-h) * 8); overflow: auto;
  background: var(--surface); color: var(--ink); border: 1px solid var(--line); border-radius: 8px;
  font-family: var(--font); font-size: var(--t6); line-height: var(--lh); white-space: pre-wrap; overflow-wrap: anywhere;
}
[data-v2] .pe-claim-more > summary { min-height: var(--tap); display: flex; align-items: center; color: var(--accent-text); font-weight: 600; cursor: pointer; }
[data-v2] .pe-claim-more > summary:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

/* Sticky inside the sheet's body (its scrollport is the padding box, so bottom: 0 is the visible edge). */
[data-v2] .pe-claim-send {
  position: sticky; bottom: 0; z-index: 1;
  display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s2);
  margin: var(--s3) calc(var(--pad) * -1) calc(var(--pad) * -1 - env(safe-area-inset-bottom));
  padding: var(--s3) var(--pad) calc(var(--s3) + env(safe-area-inset-bottom));
  background: var(--surface-raised); box-shadow: inset 0 1px 0 var(--line);
}
[data-v2] .pe-claim-send > .btn { width: 100%; white-space: normal; overflow-wrap: anywhere; }
[data-v2][data-density="desk"] .pe-claim-send > .btn,
[data-v2] [data-density="desk"] .pe-claim-send > .btn { justify-self: start; width: auto; max-width: var(--btn-max); }

[data-v2] .pe-claim-why { display: flex; align-items: flex-start; gap: var(--s2); margin: 0; color: var(--ink); font-size: var(--t6); line-height: var(--lh); }
[data-v2] .pe-claim-why > svg { flex-shrink: 0; color: var(--warn); }
[data-v2] .pe-claim-fail { margin: 0; padding: var(--s2) var(--s3); border: 1px solid var(--line); border-left: 4px solid var(--bad); border-radius: 8px; font-size: var(--t5); line-height: var(--lh); }

[data-v2] .pe-claim-state { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2); opacity: 0; transition: opacity 120ms ease-out; }
[data-v2] .pe-claim-state[data-mounted] { opacity: 1; transition: opacity 200ms ease-out; }
@media (prefers-reduced-motion: reduce) {
  [data-v2] .pe-claim-state, [data-v2] .pe-claim-state[data-mounted] { transition: none; }
}
```

The fact pairs of parts 4 and 6 sit in a `.pe-claim-facts` wrapper (2.3), part of the same checked block:

```css
[data-v2] .pe-claim-facts { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s2); }
[data-v2] [data-density="desk"] .pe-claim-facts { grid-template-columns: repeat(auto-fill, minmax(calc(var(--field-max) / 2), 1fr)); gap: var(--s2) var(--s4); }
```
 Px literals appear only in `outline`, `border` and
`border-radius`, as the component layer's rule allows. The block was written out as a file and run through
`scripts/check-floor.py` (the work behind `check-css-floor.sh`): 0 violations.

---

## 8. Interaction and motion, per control

| Control | Does | Pressed | Focus | Disabled rule | While working |
|---|---|---|---|---|---|
| Incident: Not this bus | swaps the bus line for the picker | `scale(0.97)` 120 ms (`.btn`) | the component ring, `--accent` 2 px, offset 2 | never | - |
| Incident: Save | as today | as `.btn` | as `.btn` | as today | "Saving" (`peSaving`), `aria-disabled` |
| Prepare the insurance claim | replaces the sheet with the claim | as `.btn` | as `.btn` | never | - |
| A stopper's fix | opens the place to fix it (draft kept) | as `.btn` | as `.btn` | never | - |
| Insurer select | links the insurer to the policy, writes `meta/garage` | native | as `.select` | `disabled` offline, with its caption | the caption reads "Saving" (`peSaving`) until the write returns; a failed write puts the select back to "Choose" and says `peSaveFailed` in a toast |
| Date, time, place, note | kept as typed (500 ms) | native | as `.field` | inside the `fieldset` while sending | - |
| Attachment row | ticks / unticks the whole row | none (a label; the checkbox's own) | the row's inset ring (`:focus-within`) | inside the `fieldset` while sending | - |
| See the mail (`summary`) | opens / closes the preview | none | ring, offset 2 | never | - |
| Send | sends (2.5) | as `.btn` | as `.btn` | `aria-disabled` with one reason (2.6) | "Sending to {insurer}..." and the parts disabled |
| Told the insurer another way | opens 3.1 | as `.btn` | as `.btn` | `aria-disabled` only while sending | - |
| Record as told / Save the claim number | writes | as `.btn` | as `.btn` | `aria-disabled` with its reason | "Saving" (`peSaving`) |
| Attention row | opens the claim | `scale(0.97)` (`a.v2row`) | the inset ring | never | - |
| Insurers row, insurer rows, Add, Save, Remove | as 5.x | as `.btn` / `button.v2row` | as the component | Save: first reason (5.3) | "Saving" on Save; Remove behind its question |

**Motion.** Nothing new moves except one fade:

| What | Property | Duration and curve | Why |
|---|---|---|---|
| The sheets (incident, claim, told, insurers) | the overlay's own `transform` + `opacity` | 250 ms in / 180 ms out, ease-out (unchanged) | where a panel came from |
| The claim's state line when the state changes in place (saved -> prepare; draft -> sent; draft -> told) | `opacity` 0 -> 1, by the `data-mounted` pattern | 200 ms ease-out in (120 ms out) | the body is redrawn under a person who just pressed; without it "Sent" appears with nothing to say the screen changed, which on a slow PC reads as nothing happened. Once per claim, not a repeated action |
| Every press | `transform: scale(0.97)` | 120 ms ease-out (unchanged) | a press that shows nothing reads as broken on a slow machine |

Reduced motion: the presses lose their scale and keep opacity (the component's own rule); the state line appears at
once. No spinner, no keyframes, no animation on rows, lists or Attention.

---

## 9. States, every screen

| Screen | Loading | Empty | Error | Offline | Too much | One | No permission |
|---|---|---|---|---|---|---|---|
| Incident sheet | none (draws from the device) | n/a | save fails: `peSaveFailed` toast | saves as today (queued); photos "Sending" | photos capped at 6 | n/a | absent without `logIncident` |
| Claim, draft | `skeleton(4)` | n/a (always an incident) | 2.5 table | opens and is typed into; Send reason 2 | 12 photos max; size warning 2.1 part 8 | one attachment: the list of one | sheet absent without `logIncident`; Send reason 1 without `sendClaim` |
| Claim, sending | - | - | 2.5 | the request fails as "No answer" | - | - | - |
| Claim, sent | as draft | "Nothing attached" | - | readable; claim number saves offline | long attachment list wraps, one per line | - | as draft |
| Told | - | - | `peSaveFailed` | works | - | - | as draft |
| Attention row | Attention's skeleton | no row (count can reach 0) | an accident with no readable time goes to "Could not be ranked" (`attUnranked`), as every kind | rows from the device's records | the 200 cap | one row | kind absent without `sendClaim` |
| Insurers | none | 5.2 empty | a failed write: toast `bad` "Not saved. Try again." (`meInsNotSaved`, new, [HI DRAFT] "सेव नहीं हुआ। फिर कोशिश कीजिए।"), Save back | row refuses, `mePinOffline` toast | not capped | one row | absent without `garageSetup` |

A claim whose incident is deleted before sending: the sheet, if open, becomes `pcGone`; the Attention row leaves. After
sending, the sent claim is kept (UX §6), but its only door is the incident's row on the person's Incidents card; with
the incident deleted there is no door to it in this feature (listed in section 12).

---

## 10. What a builder must not change, and may

**Must not:**
- Put a link to a photo or document anywhere in the mail, the preview or the sent record.
- Add a confirmation after Send. The button that names the address is the confirmation.
- Queue a Send to go later, or retry one on its own.
- Tick the licence by default, or load the licence photo before it is ticked or pressed.
- Hide Send instead of drawing it disabled with its reason; show more than one reason under it.
- Let Send's words drop the insurer's name or address when both are known.
- Show cost, score or penalty on the claim.
- Write the claim as sent from the phone. Only the server's acceptance makes it Sent.
- Add a token, a hex value or a new icon drawing; animate anything but `transform` and `opacity`.
- Show "Told the insurer another way" or Send on a sent claim.

**May:**
- Put the claim's code in its own file under `v2/screens/` loaded by People, if `people.js` grows too long.
- Choose the debounce (300-800 ms) for keeping the draft.
- Word the server's "anything else" refusal from its own message.
- Lay out the desk fact pairs in one column if two collide in Hindi at 1024.

---

## 11. Decisions this spec had to make (they belong back in the UX doc)

1. **The claim is a sheet over People, not a new screen**, reached from Attention by route params (section 2).
2. **Bands on Attention:** in the window, band 3 ("Waiting"); late, band 1. Band 1's tab is named "Safety", so a late
   claim is filed under "Safety". The UX doc says "the things only the owner settles", which matches no tab name.
   Either the tab is renamed or the owner accepts it.
3. **The bus on the incident can be changed** from his seat's bus ("Not this bus"). The UX doc says the bus is written
   from his seat; a driver who was on another bus that night would otherwise make a claim for the wrong vehicle.
   With no seat, a picker; with no bus at all, the claim has a "No bus on this accident" stopper and the bus is kept on
   the claim.
4. **Limits I set:** 6 photos on the incident sheet, 12 on a claim, place 200 characters, note 2,000, reference 120,
   claim number 60, window 1-720 hours, the Send request given up after 60 s.
5. **Empty place and empty note do not stop Send** (the UX doc's stoppers do not list them); the mail says "not given"
   / "Details to follow by phone."
6. **An accident time later than now stops Send**, which the UX doc does not list.
7. **A saved insurer may have no address** (it then stops its claims), so the list can be built before every address
   is known.
8. **The claim number can be changed** after it is written (latest kept, with who and when); the UX doc says "writes
   it, with who and when" and does not say whether it can be corrected.
9. **"Told another way" works offline**; Send does not.
10. **The licence number and expiry go in the mail's text** even when the licence photo is not ticked.

## 12. For stage 3 (the UI needs these; they are not UI decisions)

- **The draft's home and sync:** the UI keeps the draft on the device; whether a `claims` record syncs as a draft
  (so the office PC sees what the phone typed) is the backend's. The UX doc says only "the draft is kept".
- **The mail body:** to keep "what goes is what the sender saw", the server should send the body the phone shows
  (section 6, built from the fields) or build it from the same template in the same order; one source, either way.
- **Size before the press:** "the ones that will not go are named before the press" needs the attachments' sizes and
  the mail limit, which the phone does not hold (the photos are on R2). It needs a server answer (a check call when
  the sheet opens online), or the warning cannot be given before the press and becomes a refusal after it.
- **Health:** a yes/no `mailSet` in `/health` (the UX doc's §6), which 2.6 row 3 reads.
- **Several photos on an incident** beside v1's single `photo` field.
- **A sent claim whose incident was deleted** has no door to it here (People lists incidents); a later "Claims" list
  would be its own feature.

## 13. Gaps settled before build (2026-12-05, on the owner's behalf)

1. **Attachment size:** no pre-press warning. The server checks total attachment size against `CLAIM_MAIL_MAX_MB`
   (default 20) and refuses, naming each attachment that is over, before anything is sent. The refusal table covers it.
2. **Expiry + address on Send:** accepted as written: "Policy ran out {date}. Send anyway to {insurer} ({address})".
3. **Attention bands:** accepted: late claims in band 1 (Safety), in-window in band 3 (Waiting).
4. **Bus on the incident:** accepted as written ("Not this bus", picker, "No bus on this accident" blocks Send).
5. **Where a claim lives:** a new synced store `claims`, one record per incident (`incidentId`), written through the
   normal sync path with the normal role scope (owner/supervisor read and write; nobody else reads it). Deleting the
   incident deletes an unsent claim; a claim with `sentAt` or `toldOtherWayAt` is never deleted.
6. **What the insurer gets = what the sender saw:** the server renders the mail. The claim sheet's preview is fetched
   from the server (`claimPreview`) from the same renderer `claimSend` uses, so the text cannot differ. Sending needs
   the network anyway, so an online-only preview costs nothing.
7. **Reaching a sent claim:** the bus page lists that bus's claims (newest first) and each row opens the claim sheet.
   This is the way in after the incident is deleted.
8. **Section 12 limits and the decisions listed there:** accepted as written.
