# Round 9 UI spec: records changed again, lists that go on, and what is refused

Every item restores what the old app does; the old app's behaviour is the specification (ORDER.md). Words are given in
English and, where a Hindi line is not the old app's own, marked [HI DRAFT] for the owner. The server is changed in one
rule, item 1's (`buses.docs`, the audit's decision of 29 Nov: the UX note, `round9-change-and-refuse-ux.md` section 1),
in a commit of its own; nothing else here changes the server.

## 1. A bus's papers

- **Who:** the owner and the supervisor (`mayLink`, the old app's `canDocs` = `addBus`, the server's writers). For
  every other login the controls are absent, not disabled (`test_v2_buses.js` F2 keeps holding).
- **The Papers card** keeps its five rows. Each row becomes a button that opens "Change {paper}" (`bsPaperChange`, [HI
  DRAFT] "{paper} बदलें"); a row with nothing recorded opens "Add {paper}" (`bsPaperAdd`, [HI DRAFT] "{paper} जोड़ें")
  with the type set. "Finish this bus -- add its papers" becomes a button to the first paper not recorded.
- **The sheet** (one sheet, `bs-sheet` `data-sheet="paper"`): the type (fixed when opened from a row), "Paper number"
  (`bsPaperNumber`, [HI DRAFT] "कागज़ का नंबर", from the old app's कागज़ + नंबर), "Expiry date" (the old app's
  `cbExpiryDate`, खत्म होने की तारीख़), a `type="date"` box; the photo, "Take photo of document" (`cbTakeDocPhoto`,
  कागज़ की फोटो लें), optional as in the old app; Save (सेव). On a paper that is recorded: "Remove this paper"
  (`bsPaperRemove`, [HI DRAFT] "यह कागज़ हटाएं"), behind one question that names it (below).
- **Refused, as the old app:** no expiry date. Save is drawn aria-disabled with its reason, "A paper needs its expiry
  date." (`bsPaperNeedsExpiry`, [HI DRAFT] "कागज़ की खत्म होने की तारीख़ डालें।"); the old app's toast was "Enter the
  expiry date". The number may be empty, as there.
- **The date is kept as the old app keeps it** (local midnight) **and read back as the local day,** so an untouched
  save never moves it; the old app's sheet reads it back through `toISOString()` and moves it a day earlier in IST on
  every re-save (seen, not changed: old app).
- **The write:** the bus read again (`DB.get`), the one paper changed, every other paper and field written back as
  read, `updatedAt` stamped (`stampService`'s shape); the photo through v2's photo queue, never kept inline (an inline
  picture would travel to every login, since every login is sent buses).
- **The paper in force.** The server keeps a bus's papers by type and number (`_MERGE_UNION_BY`), so a renewal under a
  new number (a new policy, a new PUC) leaves the old paper on the record, and the old app has done this to its own
  renewals since 4 Nov. Every new-app reader -- the Papers card (`papersOf`), the bus's needs (`needRows`), its badge
  (`badgeOf`) and Attention (`busPaperRows`) -- reads, for each type, **the paper that runs out last**, not the first
  in the list (today) nor every one (Attention today): one function both screens call (types matched case-blind, a
  removed paper skipped), so Attention's row id is one per bus and type. So after a renewal, under the same number or
  a new one, the bus's page and Attention show the new date and Attention's count falls by one. The old app's bus page
  shows the new date too, and beside it, under a new number, the old paper "EXPIRED", as it does after its own
  renewals.
- **Remove** (the audit's decision; the UX note, section 1). On a paper that is recorded, "Remove this paper"
  (`bsPaperRemove`, [HI DRAFT] "यह कागज़ हटाएं"), behind one question that names it and says what the old app will do:
  "Remove {paper} {number}? The new app stops showing it. The old app will still list it." (`bsPaperRemoveAsk`, [HI
  DRAFT] "{paper} {number} हटाएं? नया ऐप इसे दिखाना बंद कर देगा। पुराना ऐप इसे दिखाता रहेगा।"), Remove / Keep it. The
  write marks the paper, `removedAt` (now) and `removedBy` (the login's id), and raises its counter, `ver` (missing
  counts as 0), by one; every other paper and field is written back as read.
- **Removed papers.** Under the Papers card, when the bus has any, a quiet line "Removed papers ({n})"
  (`bsPapersRemoved`, [HI DRAFT] "हटाए गए कागज़ ({n})") opens a sheet listing them, each with its number, its expiry, who
  removed it and when ("Removed by {name}, {date}", `bsPaperRemovedBy`, [HI DRAFT] "{name} ने हटाया, {date}"). Read only:
  nothing is undone from here; adding the paper again is "Add {paper}" with the same number.
- **Added again on purpose.** "Add {paper}" with a type and number that a removed paper has writes that paper unmarked,
  its counter one above the removed one's, with the new expiry and photo: one paper, back, not two.
- **The server's rule** (`sync_server.py`, `_merge_stale_fields` for `buses.docs` only): for two copies of one paper,
  when their counters differ and either is marked removed, the higher counter wins; otherwise the incoming copy wins,
  as today; the winner keeps the higher counter. A paper one side has and the other does not is kept, as today. The
  server's own answer about a bus's papers (`agent_doc`) leaves a removed paper out.
- **Type names read case-blind** (a bundled `"Road Tax"` is Road tax, today "Not recorded"); a paper of another type
  (`"Registration"`) is written back untouched and not drawn.
- **Proves it** (check on the real-shaped records, the old app's bus page opened in it): two buses whose insurance ran
  out, one renewed under its own number and the other under a new one: for each, the bus's page, Attention's Papers
  tab and the old app's bus page show the new date, and Attention's count falls by one.

## 2. The garage's settings

- **Who:** the owner and the supervisor (`garageSetup`, the server's writers of `meta/garage`; both are sent the whole
  row). Today Me draws the row inside the owner's block (`ownerBlock`, `viewAdoption`), so the supervisor never sees
  it: the row is drawn for `garageSetup` alone. `test_v2_me.js` "block 8 ... is present for <role> exactly when
  viewAdoption is" asserts it absent for the supervisor and changes on purpose. Every other login: no row, no sheet
  (the crew manager, the office, a driver and a conductor are sent the row without its money fields).
- **The sheet**, "Garage setup" (`meSetup`, गैराज सेटिंग), the old app's fields in its order, every word new (the old
  app has none of them in Hindi; [HI DRAFT] each):
  - "Business name (shown to staff)" (`meGBiz`), "Garage full name" (`meGName`);
  - the check-in area: "Staff must be within this distance of the garage to check in." (`meGAreaWhy`); "Set at {lat},
    {lng}" (`meGAreaSet`) or "Not set: stand in the garage and press the button below, or the check-in distance means
    nothing." (`meGAreaNone`, --warn); the button "Use my location as the garage" (`meGUseHere`, from the old app's
    `fuHere` मेरी लोकेशन लीजिए); "Location captured" / the old app's `fuLocGot`, `fuLocFail` as they are;
  - "Distance allowed (m)" (`meGRadius`), "Late after (HH:MM)" (`meGLate`);
  - **"Labour rate (₹ an hour)"** (`meGRate`, [HI DRAFT] "मज़दूरी दर (₹ प्रति घंटा)", glossary मज़दूरी);
  - "Mechanic late penalty (0 for none)" (`meGPenalty`): "₹ a late" (`meGPenEach`), "Free lates a month"
    (`meGPenGrace`), "Monthly cap (₹, 0 for none)" (`meGPenCap`);
  - Save (सेव). Not drawn: "Start fresh" (wipes a device) and "Import from Excel" (the order).
- **Refused, said under the field** (the old app kept the old value silently, which reads as saved): a labour rate
  that is blank or 0 ("The labour rate must be more than 0.", `meGRateNeeded`), a late time not HH:MM ("Write the time
  as 09:30.", `meGLateBad`), a distance that is blank or 0 ("The distance must be more than 0.", `meGRadiusNeeded`).
  Save is aria-disabled with the first reason under it.
- **The write:** `meta/garage` read again, only the fields the sheet drew changed, written back whole (`DB.put`, as
  the old app); a copy marked `_redacted` is never written (the server refuses it) and the sheet is not drawn over
  one. The position is taken by `geo()`, once (8 s), only on the button. Offline the row says it needs the network, as
  today (`needsNetwork`; `test_v2_me.js` 909-915 keeps holding).
- **Proves it** (the order gives none for item 2; this is mine): the supervisor sets the labour rate to ₹300; a job
  card's labour is priced at ₹300 an hour on the new app's card and in the old app's cost; the old app's sheet shows
  300; the crew manager has no row. Red on the start commit at "the supervisor has no Garage setup row".

## 3. A crew member's record

Who sees which field: the UX note's table. Every word below is the old app's, with its Hindi, unless marked.

- **Who:** the owner, the supervisor and the crew manager (`manageDrivers`, the server's writers; all three are sent
  every record whole). Salary only with `canSalary` (`money`: owner, supervisor). Everyone else: none of these
  controls, absent.
- **The person's pane** gains, on an active record, "Edit details" (`cbEditDetails` जानकारी बदलें) and "Archive this
  record" (`cbArchiveBtn` रिकॉर्ड पुराना करें) beside "Mark as left"; on an archived record "Bring back"
  (`cbRestoreBtn` वापस लाएं) **in place of** "Mark as left" (today `rollCard` offers an archived record "Mark as
  left").
- **Edit details**, the old app's `sheetCrewProfile` fields in its order: Full name, Phone, Alternate phone, Joining
  date, Date of birth, Address, Blood group (the old app's nine choices), Monthly salary ₹ (with `canSalary` only),
  Emergency contact, Their phone, Relation, Reference, Reference phone; Save. Not in it, as there: licence, Aadhaar,
  bus, role, photo.
  - Refused: an empty name, "Name cannot be empty" (`cbNeedNameNotEmpty`), under the field, Save aria-disabled.
  - A phone already on another active record asks once (`cbDupPhoneOn` "That phone is already on: {who}" and
    `cbSaveAnyway`), in v2's question, not the browser's.
  - Dates shown as the local day and kept as the old app keeps them (local midnight), so an untouched save moves
    nothing (the old app's sheet shows them a day early in IST; seen, not changed).
  - The write: the record read again, copied key by key, only the drawn fields changed (salary kept when not drawn),
    `D.put('drivers', rec)`; toast `cbSaved` जानकारी सेव हुई.
- **Archive:** with open work (an active trip, or open job cards on his login, as `crewOpenWork`) one question that
  says what is open ([HI DRAFT]: the old app's is English only); without, none, as the old app. It writes `status:
  'archived'`, `archivedAt`, keeps his bus on the record, and a duty row when his seat changes, as `putCrew`; toast
  `cbArchivedToast`. The server stops his login while he is archived (`_sync_disabled_login`): the question, when
  there is one, and the toast say so ("His login stops until he is brought back.", `peArchiveLogin`, [HI DRAFT]).
- **Bring back:** `status: 'active'`, `archivedAt: null`, `rejoinedAt`; back in his seat as the old app's `_takeSeat`,
  written by the Duty board's own seat writer (`duty.js` `seat`: the seat, the duty row, the bus's v1 field), so the
  board, People and the old app read one seat. When that seat is someone else's now, one question first that names him
  ("{seat} on {bus} is {other}'s now. Bring {name} back to it? {other} comes off it.", `peRestoreSeatAsk`, [HI
  DRAFT]); the old app unseated him without a word. Cancel writes nothing. Toast `cbRestoredToast` दोबारा काम पर.
- **A document's number and expiry.** The document sheet gains, for the kinds that have them (`DRIVER_DOCS`: licence
  number and expiry; Aadhaar number; PAN number; police and medical expiry): the number (`{doc} ` + `cbNumberWord`,
  placeholder `cbEnterOrScan` without the scan) and "Expiry date" (`cbExpiryDate`). A stored Aadhaar opens masked and
  read-only with "Show full number" (`cbShowFull`, for `mayReveal`: owner and supervisor; the crew manager's is the
  open owner question) and "Change" (`cbChangeWord`). A new document needs its photo, as the old app
  (`cbDocNeedPhoto`); a document that has one takes its number and expiry without a new one (as the old app's sheet,
  which opens holding the photo the document has). The expiry is kept as the old app's document sheet keeps it (the day's UTC
  midnight), so its sheet reads back the same day. The write replaces that one document whole, as the server's keyed
  map does.
- **Joining** ("New joining", `cbNewJoining` नई भर्ती): the old app's form in its order -- driver or conductor, his
  photo (take or upload), Full name*, Phone* (10 digits), Alternate phone, Licence no. (* for a driver), Licence
  expiry, Aadhaar no. (12 digits), Joining date (today), Date of birth, Assign to bus, Address, Blood group, Monthly
  salary ₹ (with `canSalary` only), the emergency contact's three and the reference's two; "Add to the bank"
  (`cbAddBtn`); the note `cbDocsLater`. Refusals as the old app (`cbNeedName`, `cbNeedPhone`, `cbNeedLicence`,
  `cbNeedAadhaar12`), each under its field, all at once. Duplicates by phone, Aadhaar (8 digits or more) or licence
  (5 characters or more) over every status, the old app's three, beside v2's own name match, which stays: a name
  alone is a question, never a block. A bus chosen seats him through the same writer (a driver in
  the first free driver seat, as `_takeSeat`), and a seat held asks as Bring back does. The record has the old app's
  shape (`commitNewCrew`), `docs.license` and `docs.aadhaar` included. `screens-money-people.md` §2.7 ("created on the
  first save with the minimum") changes to the order, and `test_v2_people.js` 1033-1051's `known` field list grows to
  the old app's fields, on purpose.
- **Seen, not asked:** a v2 leaver's reason is a key (`left`, `dismissed`...) that the old app shows raw (it reads
  `lr*` keys); a removed document comes back (the server's keyed map). Listed for the audit.
- **Proves it:** archive a person and bring him back (his seat and login as before); give a licence a number and an
  expiry 10 days off: the row says "expires in 10 days" and the old app's document sheet shows the same number and
  date.

## 4. A job card after it is made

- **Who and when:** the owner and the supervisor (`mayCrew`, `addJob`), on a card that is not signed off (open, in
  progress, or done and waiting for the second signature), as the old app's `actionsForJob`. A mechanic has no actions
  block, and still has none (`test_v2_work.js` 652-663 keeps holding).
- **"Edit the card"** (`jcEditCard`, [HI DRAFT] "कार्ड बदलें") in the card's actions; the sheet: "Problem reported"
  (`jcEditProblem`, [HI DRAFT] "बताई गई समस्या"), "How urgent?" with v2's three priority words (`jcPrioHigh`,
  `jcPrioMedium`, `jcPrioLow`), "Notes (optional)" (`jcEditNotes`, [HI DRAFT] "नोट (ज़रूरी नहीं)", placeholder the old
  app's "Any extra detail for the mechanic", [HI DRAFT]), and the labour hours with the close sheet's steppers
  (`jcHoursLess`, `jcHoursMore`, `jcHoursValue`); Save. The bus and the crew keep their own controls (Change the bus,
  the crew sheet), so the old app's "reassign" is not repeated here.
- **Refused, as the old app:** an empty problem, "Describe the problem" (`describeProblem` समस्या बताएं), said at the
  field with `aria-invalid`, as the card's other sheets refuse (`flag`): the button is not greyed, because on this
  card a disabled button on a slow machine reads as broken.
- **The notes are drawn** in the fault block under the problem, for everyone who sees the card, the mechanic included
  ("Notes", `jcNotes`, [HI DRAFT] "नोट"); today they are drawn nowhere.
- **Hours only go up.** The server keeps the larger of the stored and the sent hours (`_MERGE_NONNULL_MAX`), so a
  lower figure would be accepted and then come back up at the next pull, unsaid. The sheet's minus stops at the hours
  the card holds, and says why under the steppers: "Hours can only be raised: the card holds {h}." (`jcHoursFloor`,
  [HI DRAFT] "घंटे सिर्फ़ बढ़ाए जा सकते हैं: कार्ड पर {h} हैं।"). A card with no hours has no floor but the close
  sheet's 0.5. **The same floor in round 6's close sheet**, whose minus today goes below the card's hours to 0.5 and
  shows a figure the server will not keep. Lowering hours needs the server's rule changed: said in the report, not
  done (the order's stop).
- **The write:** `saveFields(id, patch, openedAt, was)`, only the changed keys; "This card changed" asked only when
  one of these four changed under the sheet; a `"stale"` refusal re-applied as today.
- **Proves it** (mine; the order gives none for item 4): the supervisor edits a done card's problem, priority and
  notes and raises its hours from 2 to 3: the new app's card and the old app's card show all four, and the mechanic's
  card shows the notes; the minus stops at 3 with its reason; a signed-off card offers no edit. Red on the start
  commit at "no Edit on the card".

## 5. Lists that go on, and the catalogue's caption

**One pattern, Jobs -> Completed's** (jobs.js `limit`, `jobsMore`, `repaintList`; Fuel's Pieces the same):
- Past its cap a list keeps its remainder line and draws under it one button, "Show {n} more" (`{n} और दिखाएँ`, the
  words v2 already has in `jbMore` and `ftPiecesMore`), with n the cap or what is left if less. A press draws the next
  n rows under the drawn ones, into the list under the box (`Shell.into`), never the box.
- A new search, filter or tab starts the list at its first cap again, as Jobs does.
- **Focus:** the press puts the focus on the first row it drew (or the remainder line where rows take no focus). Jobs'
  and Fuel's buttons drop it to the page (`Shell.into` replaces the button the focus was on); seen, not changed here:
  not in the order.
- **A search covers every row of the list,** before the cap, as Fuel's fills and Store's Pieces already do: the rows
  are filtered in the model, then capped.

| List | Show more | Search (every row) | Words |
|---|---|---|---|
| Store -> Pieces | yes, 200 at a time | already over every piece | -- |
| Store -> Bills | yes, 200 at a time | **new:** supplier, what was bought (`items`, and the names of the parts on its lines), bill number | the box's label on the Bills tab: "Search supplier, item or bill number" (`stSearchBills`, [HI DRAFT] "सप्लायर, सामान या बिल नंबर खोजें"); the old app's "Search supplier or item…" has no Hindi; nothing found: `stNoMatch` as today |
| Store -> Requests | yes (the same cap and line as Pieces and Bills; not in the order's table) | not asked | -- |
| Fuel -> fills | yes, 200 at a time | already over every fill | -- |
| People -> crew, and its found list | yes, under both, 200 at a time | already over everybody in the filter | the count lines (`peCountCap`, `peFoundCap`) stay as they are; the button goes under them |
| A bus's history | yes, 50 at a time | **new:** the problem and the mechanics, over every card of the bus; the row's second line gains the mechanics' names, as the old app's row (`histLi`: date · crew) | "Search problem or mechanic…" (`bsHistorySearch`, Hindi cut from the old app's `histSearch`: "समस्या या मैकेनिक खोजें…"); nothing found: "Nothing matched {q}" (`bsHistoryNoMatch`, [HI DRAFT] from `peFindNone`: "{q} से कुछ नहीं मिला") |
| Money -> Trip cash | in the trips list, 200 at a time | **new:** by bus | below |

- **A bus's history reads `users`** for the mechanics' names (the server sends `users` to every login,
  `v2_perms.STORE_READ_ROLES`); the screen does not read it today.
- **"All trips, {n} in this period" opens the trips**, in the Trip cash card, in place (as "See all" reveals its
  table: no new route). Every trip of the period, open first, then the most recently closed (`tripsOf`'s order), the
  rows as today, 200 at a time, with a box "Find a bus" (`moTripFind`, [HI DRAFT] "बस खोजें…") over every trip of the
  period. "All trips" and "See all {n} buses" no longer share one flag: "See all" still reveals the per-bus table, and
  only it.
- **The catalogue stays windowed (§20).** The caption under it says what the list holds, not what the window drew:
  "{total} parts in this list" (`stCatCount`, [HI DRAFT] "इस सूची में {total} पुर्जे"), and with a search or a filter
  "{total} of {all} parts in this list" (`stCatCountOf`, [HI DRAFT] "{all} में से {total} पुर्जे इस सूची में"). The
  header's "Search is the only way through {v} parts." is not true either (the box scrolls to every row): it becomes
  "Search is the quickest way through {v} parts." (`stSearchOnly`, [HI DRAFT] "{v} पुर्जों में खोजना सबसे जल्दी है।").
  `test_v2_store.js` "the header says search is the only way through a catalogue this size" changes on purpose with
  it.
- **Seen, not asked:** a stock count of one category stops at 200 lines with nothing said (`sessionRows`, `LIST_CAP`);
  the spec scopes a count to one category of "twenty to sixty lines". Not in D8: asked of the audit rather than done.
  Other caps (Attention 200, the gate board 200, Me's usage 200, Money's buses 200, a job card's blocks 20) are not in
  D8 and are not touched.
- Checks that change on purpose: none of the pinned cap lines (`test_v2_fuel.js` 5.5 counts one `ft-cap`,
  `test_v2_people.js` the exact "1,240 people. 200 shown. Use the search or a filter.", `test_v2_buses.js` G10 the
  exact "50 of 60 shown, newest first.") change; each gains its button beside it. The Store header check changes
  (above).

## 6. Check-in

Check in and check out alike: the old app's one `doAttendance(type)` asks both for the photo and both before saving
with no position.

- **The photo is taken with the front camera.** `photoCapture(label, name, opts)` takes `{ facing: 'user' }` and
  writes `capture="user"`; with no option it writes `capture="environment"` as today (the one test that pins the
  default keeps holding). On a desk browser `capture` is ignored and a file can be chosen; that is the browser's, and
  the note says so.
- **No photo, no record.** The sheet's Check in / Check out is drawn aria-disabled until a photo is on the sheet, with
  its reason under it: "Your photo is needed first." (`meFaceNeeded`, [HI DRAFT] "पहले आपकी फोटो चाहिए।"). The old
  app's toast was "Face capture required to mark attendance"; the reason under a disabled button is the v2 form of it
  (3.7: a write that cannot be made yet is a disabled control with its reason).
- **No position: asked first.** With no position the one question: "Your location could not be found. Save this
  without it?" (`meNoGpsAsk`, [HI DRAFT] "आपकी लोकेशन नहीं मिली। इसके बिना सेव करें?"), buttons "Save without it" /
  "Cancel" (`meNoGpsYes`, [HI DRAFT] "लोकेशन के बिना सेव करें"; chrome `cancel`). Yes saves as today (`lat: null`,
  `flagged: true`); Cancel saves nothing and leaves the photo on the sheet. The old app's was the browser's own "Could
  not get your location. Mark attendance without GPS verification?" (English only).
- **Not asked:** the old app's face matching (`captureFace` with its detector, `faceVerified`); v2 has none, and the
  note says so. The too-far question is not in the order (the record is flagged, as today).
- Changes to checks on purpose: `test_v2_me.js` 830-843 presses Check in with no photo and expects a write.

## 7. "Change my PIN"

- **Two boxes**, as the old app: "New PIN" (`mePinNew`, नया पिन) and "Confirm PIN" (`mePinConfirm`, [HI DRAFT] "पिन
  फिर से डालें"), both four digits (`inputmode="numeric" pattern="[0-9]*" maxlength="4"`).
- **Not the same:** "The two PINs are not the same." (`mePinMismatch`, [HI DRAFT] "दोनों पिन एक जैसे नहीं हैं।"),
  under the second box, nothing sent. The old app's words were "PINs do not match".
- Neither app nor the server asks for the current PIN; this does not either.
- Seen, not asked: every failure says "Not saved. Try again." -- the server's own reason ("choose a different PIN") is
  lost (sync.js setPin). Said in the note as found, for the owner to decide.

## 8. An odometer reading far above the last one

"Far" is the UX note's: more than 1,600 km for each day since the last reading (the day of the last counts as day
one), or more than 1,600 km when the last reading has no day.

- **One rule, in `v2/odo.js`**, beside the lower rule (`check`): `far(lastKm, lastAt, nextKm, now)`, with
  `FAR_KM_A_DAY = 1600` (the server's `ODO_MAX_DAILY_KM`, named in the comment). Every place below uses it.
- **Asked once, on Save, before anything is written,** in v2's question: "This reading, {next} km, is {more} km more
  than the last one, {last} km on {date}. Save it anyway?" (`odoFarAsk`, [HI DRAFT] "यह रीडिंग, {next} किमी, पिछली
  रीडिंग ({date} को {last} किमी) से {more} किमी ज़्यादा है। फिर भी सेव करें?"); with no day for the last: "... than
  the last one, {last} km. Save it anyway?" (`odoFarAskNoDay`, [HI DRAFT]). Buttons "Save it" (`odoFarYes`, [HI DRAFT]
  "सेव करें") and "Change it" (`odoFarNo`, [HI DRAFT] "बदलें"). "Change it" closes the question, writes nothing and
  puts the cursor in the reading. The answer holds for that reading only: a reading typed again is asked about again.
- **Where**, each against the last reading it already uses for "lower", so the two never disagree on one screen:

| Place | The last reading | Lower |
|---|---|---|
| Fuel -> fill (asked on the sheet; the write's own re-check stays the lower one: a question needs a person) | `lastReading(bus, fills)`, its day from the sheet's `data-last-at` | refused, as today |
| Fuel -> several at once, Add a piece (fitted now) | the sheet's `data-last` and `data-last-at` | refused, as today |
| Fuel -> fit / remove a piece | the sheet's `data-last` | refused, as today |
| The job card's odometer sheet | `lastOdo(c)` | refused, as today |
| **Jobs -> New job card** | **the fuel form's `lastReading`** (the order: "the same check as the fuel form"); Jobs reads the bus's fills when the sheet opens, not at mount | **refused, new** (as the fuel form) |
| Buses -> Make a job, Log service | `bus.odometer` (its day from `odometerAt`, often none) | a sentence, saved, as today (not refused there today; not asked) |

- **The day** is the last reading's own: a fill's `at`, a card's `enterAt`/`createdAt`, the bus's `odometerAt`; dates
  in words as `dateName` writes them. A reading with the odometer marked broken is not asked about.
- **Not done:** a wrong high reading the server already holds cannot be lowered (`_MERGE_MAX`); the order puts it to
  the owner.
- **Proves it** (on the real-shaped records): at the fuel form and at Jobs -> New job card, a reading 1,80,000 km
  above the last is asked about with both readings and the day of the last; "Change it" writes nothing; "Save it"
  writes it; a reading 300 km above after one day is not asked; a lower one at the new-job sheet is refused. The old
  app's fill list and job card show the saved reading. Red on the start commit at "no question".

## 9. "Mark paid"

The one "Mark paid" in v2 is Store's bill sheet (`billSheet`, `markPaid`), for the logins holding `bills` (owner,
supervisor, store), as the old app's `togglePaid` for `addPurchase`.

- **A question that names the supplier and the amount**, in v2's question, before anything is written: "Mark the bill
  from {supplier}, {amount}, paid?" (`stPaidAsk`, [HI DRAFT] "{supplier} का {amount} का बिल चुकाया दर्ज करें?"), with
  the amount in rupees as the sheet writes it; a bill with no supplier says "Mark this bill, {amount}, paid?"
  (`stPaidAskNoSupplier`, [HI DRAFT]). Buttons "Mark paid" (`stMarkPaid`, pending as it was: the glossary has no word
  for it, its `stPayment` being "चुकाया या नहीं") and
  "Cancel" (chrome `cancel`). Yes writes as today (`paymentStatus`, `paidAt`, `paidBy`, the three fields the server
  lets the store change); Cancel writes nothing and leaves the sheet open.
- **A write that fails says so** ("Not saved. Try again.", the screen's own failure words) and puts the button back;
  today `markPaid` leaves it reading "Saving" and says nothing.
- Nothing in either app takes a payment back; the order does not ask for that.
- Changes to checks on purpose: `test_v2_store.js` "a saved bill says in words that it cannot be changed, and Mark
  paid is a control that works" (one click, then one put) answers the question first.
- **Proves it** (mine; the order gives none): the store marks a bill paid: the question names the supplier and the
  amount; Cancel writes nothing; Mark paid writes it, and the old app's bills list shows it paid.

## 10. A failed gate check, decided

Where: the UX note (the Gate round's panel for that check, §15; Attention's row leads there).

- **Who and when:** a login holding `gateDecide` (owner, supervisor), on a check that is `awaiting`, not run by that
  login. The runner keeps today's "you ran it" words (`gateYouRanIt`) and no control. Everyone else: absent.
- **On the panel of a waiting check,** under "Sent at {0}. The owner or a supervisor decides go or hold.", two
  buttons, the old app's words without its marks: "Go" (`gcGo` चलो, `data-act="go"`) and "Hold" (`gcHold` रुको,
  `data-act="hold"`, the danger tone).
- **The sheet** (one, titled "Go" or "Hold" with the bus's registration): "Reason (required)" (`gcReason` वजह
  (ज़रूरी)), its placeholder by the choice (`gcReasonGoPh`, `gcReasonHoldPh`, both with Hindi); the button says the
  choice again (Go accent, Hold danger). Refused: an empty reason, "Write a reason first" (`gcReasonNeeded` पहले वजह
  लिखें), under the box, the button aria-disabled.
- **The write:** the check read again; `status: 'approved' | 'held'` and `decision: { reason }`, every other field as
  read (the server refuses a decision that changes the check, and stamps who, the role, when and the verdict). A
  refusal is said in the server's own words on the check's panel ("Not saved: {why}", `gateDecideRefused`, [HI
  DRAFT]), as the job card says its own (its block 2b): the decision is written on the phone first and sent after, as
  every write is, so the server's answer comes with the next send, after the sheet has closed.
- **After:** the panel shows the outcome as today (`gateHeldReason`, `gateApprovedReason`); the toast "Saved. {bus} is
  held." / "Saved. {bus} may go." (`gateDecidedHold`, `gateDecidedGo`, [HI DRAFT]); the old app's "Decision sent to
  the driver" is not used (there is no driver in this round's check, §16).
- **Who decided, said truly.** The board row said "The owner said hold" whoever decided (`gateHeldSub`,
  `gateApprovedSub`); with supervisors deciding it is the old app's "Office says hold" / "Office says go" now, in the
  same two ids, pending as the row's other words are, so the row is never half one language (the old app's Hindi,
  `gcHeld` ऑफिस: रुको and `gcApproved` ऑफिस: चलो, is on the round's list); and the panel names the person from
  `decision.by` ("Decided by {0}.", `gateDecidedBy`, pending with its line). Attention's "Bus {0} waits for go or
  hold" (`attGateWaits`) is pending for the same reason.
- **Attention's row** says what it is: "Bus {0} waits for go or hold" (`attGateWaits`, [HI DRAFT]) in place of "Bus
  {0} held at the gate", which it is not yet. It goes to `gate` with `{ busId, checkId }`, and the Gate round opens
  that check's panel from those params (today `gate.js` reads only `list`). A waiting check from an earlier night,
  which no board row lists (§8), opens over the board the same way, its night said ("Check of {date}", `gateCheckOf`,
  [HI DRAFT]).
- **Checks that change on purpose:** `test_v2_gate.js` "no decide control exists on this screen for ANY role or
  status, the owner included" becomes: present for owner and supervisor on a waiting check they did not run, absent
  for the runner, for any other status and for every other login. "the runner ... is offered NO decide control" and "a
  held check shows the outcome and the office's reason" hold unchanged. `screens-work.md` 899-902 changes to §15.
- **Proves it** (the order's): a supervisor runs a check and sends it; he is not offered the decision; the owner holds
  it with a reason from Attention's row; the server holds the decision (who, when, why), and the old app's check page
  shows the bus held with the reason.

## 11. The driver's and the conductor's page

§7: small. Me only; not the old app's "My Bus" page.

- **His bus and seat,** at the top under the greeting: "My bus: {reg}" (`myBus` मेरी बस + the registration) and his
  seat in the Duty board's own words (Driver 1, Driver 2, Conductor: `dtSeatDriver1`, `dtSeatDriver2`,
  `dtSeatConductor`, with the old app's Hindi), from the one seat rule (`v2/seats.js`) over what his device holds. The
  server sends him only his own crew record, so the seat shown is the one his record names; when it names none, the
  bus alone. None at all: the old app's "No bus assigned yet. Ask your supervisor." (`noBusAssigned`, with Hindi).
  Seen, said in the report: where the board decides a seat from other people's records, his page cannot know it
  without the server sending more.
- **His reports,** under the report button: "My reports" (`myReports` मेरी रिपोर्ट), his own (`driverreports`, which
  the server sends him as his own rows; Me reads it from now on), newest first, at most 20, each the problem, then the
  area and the date, then its state in words that hold in both apps:
  - open, no job: "Sent to the office" (`meRepSent`, [HI DRAFT] "ऑफिस को भेजी गई");
  - a job made for it (a `jobId`, or `addressed`): "Taken up: a job is made" (`meRepTaken`, [HI DRAFT] "काम शुरू: जॉब
    कार्ड बना");
  - cancelled: "Cancelled" (`meRepCancelled`, [HI DRAFT] "रद्द"). Not "Fixed": v2's Make a job marks a report
    addressed when the card is made, the old app only at sign-off, and his device is sent no job cards to tell them
    apart. Listed for the audit; cancelling is not asked.
- **Speak,** when the microphone is refused or speaking fails: the recogniser's `error` is heard and said under the
  box, never a toast: refused ("The phone did not allow the microphone. Allow it in the phone's settings, or type
  it.", `meSpeakDenied`, [HI DRAFT]); nothing heard ("Nothing was heard. Press Speak and talk.", `meSpeakNothing`, [HI
  DRAFT]); anything else ("Speaking did not work. Type it instead.", `meSpeakFailed`, [HI DRAFT]). While it listens,
  the button says "Listening. Press to stop." (`meSpeakListening`, [HI DRAFT]) and a second press stops it, as the old
  app's; `onend` puts the button back.
- **The documents row and its sheet agree:** both count a document on his record when it has a photo, a number or an
  expiry (the old app's `docHeld`), and both say an expiry the same way. The sheet says, per document, "On your
  record" (`meDocHeld`) with "Expires in {n} days" inside a month (the row's own words, `meDocExpiresIn`), "Expires
  {date}" beyond it and "Ran out {date}" once it has passed, or "Not on your record"; `meNoDocs`
  only when none is held. The sheet still draws no number (rule 3).
- **Proves it** (mine; the order gives none): driver u-d1 signs in: Me names his bus and seat; a report he sends is
  listed "Sent to the office", and "Taken up" after the office makes a job from it; with the microphone refused (the
  page's permission denied), Speak says so; the row and the sheet both say his licence expires in 10 days.
  `test_v2_me.js`'s word counts (1145-1157) grow on purpose with the new ids.
