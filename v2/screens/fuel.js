/* Garage Saathi v2 — screen #10, Fuel & tyres. Plain script, no module system.
 * Test: test_v2_fuel.js. Spec: docs/v2/plan/screens-assets.md section 3 (lines 913-1191).
 *
 * Diesel and AdBlue fills with litres, rupees and odometer; mileage in km/l and
 * diesel cost per km; and the per-piece life of tyres and other rotables —
 * fitting, removing, sending out for repair. The crew manager is the person
 * standing at the pump, which is why they hold `addFuel`, and why the four write
 * buttons are the first thing on the screen.
 *
 * ---------------------------------------------------------------------------
 * THE DEFECT THIS SCREEN EXISTS NOT TO REPEAT. 8db78e7: a per-km figure was
 * divided by a missing odometer read, so ₹45,000 of work became ₹45,000 per
 * kilometre, topped the money-pit list, and sent the owner to inspect a healthy
 * bus. The whole defence is three sentences and none of them is arithmetic in
 * this file:
 *
 *   1. THIS FILE DIVIDES NOTHING BY ANYTHING IT HOLDS. km/l, diesel cost per km,
 *      the plausibility band and the six refusals are `Odo.mileage` and
 *      `Odo.rankMileage` (v2/odo.js, built and tested). This screen consumes the
 *      verdict. test_v2_fuel.js reads this file's source and fails if a division
 *      by litres, kilometres, distance, an odometer or a cost appears in it, or
 *      if `|| 1` / `|| 0` appears anywhere — the shape a defaulted denominator
 *      takes.
 *   2. A NUMBER THE APP DOES NOT BELIEVE IS A DASH WITH ITS REASON BESIDE IT,
 *      drawn through figure(null). Never 0, never the fill before.
 *   3. AN UNUSABLE FIGURE LEAVES A RANKING IN BOTH DIRECTIONS. 8db78e7 put one
 *      at the top; the obvious repair puts it at the bottom ("scores zero, so
 *      it sorts last"), which is the same bug facing the other way — a bus with
 *      no reading that sorts as the best in the fleet is a bus nobody looks at.
 *      `Odo.rankMileage` does not sort such a bus at all: it returns it in
 *      `toCheck`, and this screen draws that list separately under "Readings to
 *      check", with the case that applies. It is excluded from the
 *      falling-mileage flag too: a flag fired by a missing number teaches
 *      people to ignore flags.
 *
 * THE SIX REFUSALS keep apart because the fix for each is different: no reading
 * (ask for it on the next fill); a broken instrument (DO NOT ask — asking is how
 * a wrong number gets typed); a reading lower than the last (refused at entry);
 * zero distance; a result outside Odo's plausibility band; part fills only. The
 * wording is built from `reason` + `params` through Odo's own word ids and never
 * by reading `message`, which is English.
 *
 * THE PLAUSIBILITY BAND (1.5 to 12 km/l) IS ODO'S AND IS A GUESS. It is not
 * tightened or widened here. A band set wrong hides a REAL mileage under
 * "Readings to check" and nothing says a true number was thrown away.
 *
 * THREE NUMBERS IN THIS FILE ARE THE SPEC'S GUESSES, with their arithmetic in
 * the comment beside each: FALL_RATIO, FALL_MIN_SPANS, and the two display caps.
 * One query over the `fuel` store — the median and spread of computable km/l —
 * replaces the first two with measurements (screens-assets.md section 9 item 8).
 *
 * ONE DELEGATED LISTENER per event type, and the click listener returns early on
 * `closest(FIELDS)` BEFORE it reads [data-act] — this screen is full of number
 * fields, so it is the one where a count field that navigated away when tapped
 * (it shipped once) would bite hardest. predeploy-gate.sh checks the ordering
 * statically.
 */
(function (root) {
  'use strict';

  var ID = 'fuel';

  /* The selector that must be tested BEFORE [data-act] or [data-nav] is read. A
   * named constant satisfies the gate: it counts the selector text and compares
   * the first non-data closest() against the first data-act one. */
  var FIELDS = 'input, select, textarea, label, .num';

  // `meta` since round 8 (item 9): the garage's record names the garage on the gate pass paper.
  var STORES = ['buses', 'fuel', 'def', 'components', 'users', 'gatepasses', 'meta'];

  /* The display caps. Sized against a PLACEHOLDER set on a developer's Mac; the
   * office PC (Windows 7, Chrome 109, Core 2 Duo) has not been measured and
   * screens-assets.md section 0.5 says so. Change them when the reading exists. */
  var FILLS_CAP = 200;
  var PIECES_CAP = 200;

  /* The falling-mileage flag: this bus's current km/l below 0.85 of the median of
   * its previous three computable spans, and only when at least four computable
   * spans exist. 0.85 and four are the SPEC'S GUESSES, chosen so the flag cannot
   * fire on one bad tank or on a bus with almost no history. 0.85 of a 4.2 km/l
   * median is 3.57; a tank of 3.5 is flagged, a tank of 3.6 is not.
   *
   * SPAN_SCAN is this file's own bound, not the spec's: the scan walks back at
   * most this many full-tank spans looking for four computable ones, so one bus
   * with several hundred fills costs a bounded number of Odo.mileage calls. */
  var FALL_RATIO = 0.85;
  var FALL_MIN_SPANS = 4;
  var FALL_PREVIOUS = 3;
  var SPAN_SCAN = 10;

  /* Who may edit a fill, and who may write `buses`. Neither is a capability in
   * caps.js — the server decides both by role (sync_server.py MANAGER_ROLES, and
   * WRITE_ROLES for `buses`: owner and supervisor). A role list in a screen file
   * is the v1 pattern that let permission and reachability diverge, so this asks
   * the nearest capability held by exactly those two roles. When caps.js grows
   * `editFuel` and `writeBusOdometer` these two constants are the only edit. */
  /* Two real capabilities now, minted in caps.js from the server's own
   * WRITE_ROLES rather than borrowed from the garage setup sheet. Correcting an
   * appended fill and writing a bus odometer are both owner+supervisor, but
   * neither is the same question as CREATING a fill, which four roles may do
   * because the crew manager is the person at the pump. */
  var EDIT_FILL_CAP = 'editFuelFill';
  var BUS_ODO_CAP = 'writeBusOdometer';

  var WORDS = {
    /* THE SCREEN'S OWN NAME. `Caps.SCREENS` names this id in its `word` field beside the English
     * `title`, and nothing registered it, so `Shell`'s nameOf() fell through to the title and the
     * nav, the header and every cross-reference to this screen drew UNMARKED English in Hindi mode.
     * Ten of the thirteen were like this. test_v2_words.js now fails on a `word` nobody registers. */
    scFuel: { en: 'Fuel & tyres', hi: 'ईंधन और टायर' },  // NEW, on his fuel (line 13) and catTyres (line 174)
    ftLastFill: { en: 'Last fill: {reg}, {age}', hi: '' },
    ftNoFills: { en: 'No fills yet', hi: '' },
    ftLogDiesel: { en: 'Log diesel', hi: '' },
    ftLogDef: { en: 'Log AdBlue', hi: '' },
    ftFitTyre: { en: 'Fit tyres to a bus', hi: 'बस पर टायर लगाएँ' },  // CHANGED round 8 (item 6): the old app's tyFit
    ftFitBattery: { en: 'Fit batteries to a bus', hi: 'बस पर बैटरी लगाएँ' },  // CHANGED round 8 (item 6): the old app's btFit
    ftTabFills: { en: 'Fills', hi: '' },
    ftTabMileage: { en: 'Mileage', hi: '' },
    ftTabPieces: { en: 'Pieces', hi: '' },
    ftFull: { en: 'Full tank', hi: '' },
    ftPart: { en: 'Part fill', hi: '' },
    ftAdBlue: { en: 'AdBlue', hi: '' },
    ftEdit: { en: 'Edit', hi: '' },
    ftCapLine: { en: 'Showing the newest {shown} of {total} fills.', hi: '' },
    ftPiecesCap: { en: 'Showing {shown} of {total} pieces.', hi: '' },

    ftEmptyFills: { en: 'No fills recorded yet', hi: '' },
    // Round 5 (order item 1): a search over every fill.
    ftFillSearch: { en: 'Find a bus or a pump', hi: 'बस या पंप खोजें…' },
    ftFillNoMatch: { en: 'Nothing matched {q}', hi: '{q} से कुछ नहीं मिला' },
    // Round 5 (the order, item 1): the Pieces tab's own search, and the rest of the pieces past the first 200.
    ftPieceSearch: { en: 'Find a piece, a serial or a bus', hi: 'पुर्जा, सीरियल या बस खोजें…' },
    ftPieceNoMatch: { en: 'No piece matched {q}', hi: '{q} से कोई पुर्जा नहीं मिला' },
    ftPiecesMore: { en: 'Show {n} more', hi: '{n} और दिखाएँ' },
    ftEmptyFillsHint: { en: 'Log the first diesel fill.', hi: '' },
    ftEmptyMileage: { en: 'No mileage yet', hi: '' },
    ftEmptyMileageHint: { en: 'Mileage needs two full tanks on one bus.', hi: '' },
    ftEmptyPieces: { en: 'No tyres, batteries or other pieces recorded', hi: '' },
    ftErrFills: { en: 'Could not read the fills', hi: '' },
    ftErrMileage: { en: 'Could not read the mileage', hi: '' },
    ftErrPieces: { en: 'Could not read the pieces', hi: '' },

    ftCostPerKm: { en: 'Diesel cost per km', hi: '' },
    ftFullTankAgo: { en: 'full tank {age}', hi: '' },
    ftRunSince: { en: '{km} km since the last fill', hi: '' },
    ftToCheck: { en: 'Readings to check', hi: '' },
    ftFalling: { en: 'Mileage down {pct}% on the last three tanks', hi: '' },
    ftKmPerL: { en: 'km/l', hi: '' },
    ftLitreUnit: { en: 'L', hi: '' },

    ftStInService: { en: 'In service', hi: '' },
    ftStRemoved: { en: 'Removed', hi: '' },
    ftStSentOut: { en: 'Sent out for repair', hi: '' },
    ftStRefurb: { en: 'Refurbished', hi: '' },
    ftStScrapped: { en: 'Scrapped', hi: '' },
    ftStUnknown: { en: 'State not recorded', hi: '' },
    ftPosMissing: { en: 'Position not recorded', hi: '' },
    ftNoBus: { en: 'Not on a bus', hi: '' },
    ftEvInstall: { en: 'Fitted {date}', hi: '' },
    ftEvRemove: { en: 'Removed {date}', hi: '' },
    ftEvSend: { en: 'Sent out {date}', hi: '' },
    ftEvReturn: { en: 'Returned {date}', hi: '' },
    ftEvScrap: { en: 'Scrapped {date}', hi: '' },
    ftRegister: { en: 'Open the register in Store', hi: '' },
    ftActFit: { en: 'Fit', hi: '' },
    ftActRemove: { en: 'Remove', hi: '' },
    ftActReturn: { en: 'Back from the vendor', hi: '' },
    ftOutOnPass: { en: 'Out {n} days on {no}', hi: '' },
    ftOutNoPass: { en: 'Out {n} days. No gate pass was made.', hi: '' },
    ftActSend: { en: 'Send out for repair', hi: '' },

    ftSheetEdit: { en: 'Edit fill', hi: '' },
    ftBus: { en: 'Bus', hi: '' },
    ftFindBus: { en: 'Find a bus', hi: '' },
    ftLitres: { en: 'Litres', hi: '' },
    ftLitresHint: { en: 'As printed on the pump slip', hi: '' },
    ftRupees: { en: 'Rupees', hi: '' },
    ftOdoNow: { en: 'Odometer now', hi: '' },
    // Round 8, item 2 (round8-old-app-features-ui.md section 2): the old app's tick and its sentence (odoBroken and
    // fuOdoOff, app.js and i18n-hi.js), and the line for a login that logs fuel but may not write a bus.
    ftOdoNotWorking: { en: 'Odometer not working on this bus', hi: 'इस बस का ओडोमीटर काम नहीं कर रहा' },  // NEW, the old app's
    ftOdoMarkedOff: { en: 'Odometer marked not working — no run or km/l for this fill.',
                      hi: 'ओडोमीटर खराब बताया है — इस फ़िल की दूरी या km/l नहीं बनेगी।' },  // NEW, the old app's
    ftOdoAskSup: { en: "If this bus's odometer is not working, ask the supervisor to mark it.",
                   hi: 'अगर इस बस का ओडोमीटर काम नहीं कर रहा, तो सुपरवाइज़र से निशान लगवाइए।' },  // NEW (draft)
    // ...and on a bus already marked, who can take the mark off (round 8's branch, the audit's early look at 02c4504).
    ftOdoAskSupClear: { en: "If this bus's odometer works again, ask the supervisor to take the mark off.",
                        hi: 'अगर इस बस का ओडोमीटर फिर से काम करने लगे, तो सुपरवाइज़र से निशान हटवाइए।' },  // NEW (draft)
    ftLastReading: { en: 'Last reading {km} km, {date}', hi: '' },
    // Round 6, item 6: the fuel form says what the old one said (fuelOdoPanel, app.js:8238-8262), in the old app's
    // own words and Hindi (app.js:75-78, i18n-hi.js:67-70).
    ftPanelLast: { en: 'Last fill', hi: 'पिछली बार डला' },
    ftPanelSince: { en: 'Run since that fill', hi: 'उसके बाद की दूरी' },
    ftPanelTank: { en: 'This tank', hi: 'इस टंकी पर' },
    ftPanelUsual: { en: 'usual {kmpl} km/l', hi: 'आमतौर पर {kmpl} km/l' },
    ftPanelTypeOdo: { en: 'type the reading above', hi: 'ऊपर रीडिंग लिखिए' },
    ftPanelTypeLitres: { en: 'type the litres above', hi: 'ऊपर लीटर लिखिए' },
    ftPanelBack: { en: 'Lower than the last fill. Check the reading.', hi: 'पिछली बार से कम है। रीडिंग जाँचिए।' },
    ftPanelFirst: { en: 'First fill for this bus: km/l starts from the next one.', hi: 'इस बस का पहला फ़िल: km/l अगली बार से बनेगा।' },
    ftLastReadingNoDate: { en: 'Last reading {km} km', hi: '' },
    ftFillKind: { en: 'Full tank or part fill', hi: '' },
    ftChoose: { en: 'Choose', hi: '' },
    // Round 8, item 5 (round8-old-app-features-ui.md section 5): the old app's pump and place, word for word
    // (fuPump, fuWhere, fuHere and the rest, app.js and i18n-hi.js).
    ftPump: { en: 'Pump / filling station', hi: 'पंप / फ़िलिंग स्टेशन' },  // CHANGED round 8 (was "Pump")
    ftPlace: { en: 'Where (optional)', hi: 'कहाँ (ज़रूरी नहीं)' },  // CHANGED round 8 (was "Place")
    ftPumpPh: { en: 'e.g. Jio-bp, Ajmer Road', hi: 'जैसे जियो-बीपी, अजमेर रोड' },  // NEW, the old app's
    ftPlacePh: { en: 'paste a Google Maps link, or 26.9124, 75.7873', hi: 'गूगल मैप्स लिंक चिपकाइए, या 26.9124, 75.7873' },  // NEW, the old app's
    ftHere: { en: 'Use my location', hi: 'मेरी लोकेशन लीजिए' },  // NEW, the old app's
    ftLocGetting: { en: 'Getting location…', hi: 'लोकेशन ली जा रही है…' },  // NEW (the old app's English; Hindi draft)
    ftLocGot: { en: 'Location captured', hi: 'लोकेशन ले ली' },  // NEW, the old app's
    ftLocFail: { en: 'Could not get the location — check GPS permission', hi: 'लोकेशन नहीं मिली — GPS की अनुमति देखिए' },  // NEW, the old app's
    ftSave: { en: 'Save', hi: '' },
    ftSaving: { en: 'Saving...', hi: '' },
    ftNeedBus: { en: 'Choose the bus', hi: '' },
    ftNeedLitres: { en: 'Enter the litres', hi: '' },
    ftNeedRupees: { en: 'Enter the rupees', hi: '' },
    ftNeedKind: { en: 'Choose full tank or part fill', hi: '' },
    ftOdoDigits: { en: 'Odometer: digits only', hi: '' },
    ftSavedManager: { en: 'Saved', hi: '' },
    ftSavedStaff: { en: 'Saved. A fill cannot be changed. Add a correcting fill if this was wrong.', hi: '' },
    ftNotSent: { en: 'Not sent. The fill is saved on this phone. It will send when there is signal.', hi: '' },
    ftSaveLost: { en: 'Not saved. Nothing was written. Try again.', hi: '' },

    ftPiece: { en: 'Which piece', hi: '' },
    ftNeedPiece: { en: 'Choose the piece', hi: '' },
    ftPosition: { en: 'Which position on the bus', hi: '' },
    ftNeedPosition: { en: 'Say which position', hi: '' },
    ftNoneToFit: { en: 'Nothing of this kind is waiting to be fitted.', hi: '' },
    ftStateAge: { en: '{state}, updated {age}', hi: '' },
    ftFitDone: { en: 'Fitted', hi: '' },
    ftRemoveDone: { en: 'Removed', hi: '' },
    ftChanged: { en: 'This piece changed while you were looking. Nothing was written.', hi: '' },

    /* ---- ROUND 3 (round3-daily-work-ui.md 4): a tyre or a battery that is not on the register yet. ---- */
    ftNewTyre: { en: 'A new tyre, not on the list', hi: 'नया टायर, सूची में नहीं' },
    ftNewBattery: { en: 'A new battery, not on the list', hi: 'नई बैटरी, सूची में नहीं' },
    ftNewSerial: { en: 'The number on it', hi: 'उस पर लिखा नंबर' },
    ftNewCost: { en: 'What it cost (₹)', hi: 'कितने का आया (₹)' },
    ftNewWarranty: { en: 'Warranty (months)', hi: 'वारंटी (महीने)' },
    ftNeedSerial: { en: 'Type the number on it.', hi: 'उस पर लिखा नंबर लिखिए।' },
    ftSerialTwiceTyre: { en: 'A tyre with this number is already on the register.', hi: 'इस नंबर का टायर पहले से रजिस्टर में है।' },
    ftSerialTwiceBattery: { en: 'A battery with this number is already on the register.', hi: 'इस नंबर की बैटरी पहले से रजिस्टर में है।' },
    /* RECORD VALUES, written into a new piece exactly as the old app writes them (app.js:5419, :5425): its label
     * ("Tyre FL") and its first history note. Read as `.en`, never through w(), so the register reads the same
     * whichever language the person who fitted it uses. Their Hindi is there so the table is whole; it is never
     * drawn into a record. */
    ftRecTyre: { en: 'Tyre', hi: 'टायर' },
    ftRecBattery: { en: 'Battery', hi: 'बैटरी' },
    ftRecFitted: { en: 'Fitted', hi: 'लगाया' },

    /* ---- ROUND 8, items 6 and 7 (round8-old-app-features-ui.md sections 6 and 7): the old app's sheet for several
     * tyres or batteries at once with the one coming off (sheetFitPieces), every kind of piece (sheetAddComponent) and
     * scrap (scrapComp), in its words (app.js tyFit and the rest, i18n-hi.js) where it had them. ---- */
    ftRowTyre: { en: 'Tyre {n}', hi: 'टायर {n}' },  // NEW, the old app's tyRow and the number
    ftRowBattery: { en: 'Battery {n}', hi: 'बैटरी {n}' },  // NEW, the old app's btRow
    ftNewTyreNo: { en: 'New tyre number', hi: 'नए टायर का नंबर' },  // NEW, the old app's tyNew
    ftNewBatteryNo: { en: 'New battery number', hi: 'नई बैटरी का नंबर' },  // NEW, the old app's btNew
    ftOldTyre: { en: 'Old tyre coming off', hi: 'जो पुराना टायर उतरा' },  // NEW, the old app's tyOld
    ftOldBattery: { en: 'Old battery coming off', hi: 'जो पुरानी बैटरी उतरी' },  // NEW, the old app's btOld
    ftOldNone: { en: '— none / first fitting —', hi: '— कोई नहीं / पहली बार —' },  // NEW, the old app's tyOldNone
    ftOldOther: { en: 'Not tracked — type the number', hi: 'दर्ज नहीं है — नंबर लिखिए' },  // NEW, the old app's tyOldOther
    ftOldTyreNo: { en: 'Old tyre number', hi: 'पुराने टायर का नंबर' },  // NEW, the old app's tyOldTyped
    ftOldBatteryNo: { en: 'Old battery number', hi: 'पुरानी बैटरी का नंबर' },  // NEW, the old app's btOldTyped
    ftAddTyreRow: { en: '+ Add another tyre', hi: '+ एक और टायर' },  // NEW, the old app's tyAddRow
    ftAddBatteryRow: { en: '+ Add another battery', hi: '+ एक और बैटरी' },  // NEW, the old app's btAddRow
    ftDropRow: { en: 'Remove', hi: 'हटाएँ' },  // NEW, the old app's tyRemoveRow (ftActRemove takes a piece off a bus)
    ftNeedOneTyre: { en: 'Fill in at least one tyre number', hi: 'कम से कम एक टायर नंबर भरिए' },  // NEW, the old app's tyNeedOne
    ftNeedOneBattery: { en: 'Fill in at least one battery number', hi: 'कम से कम एक बैटरी नंबर भरिए' },  // NEW, the old app's btNeedOne
    ftRowNeedPosition: { en: '{row}: say which position', hi: '{row}: जगह बताइए' },  // NEW (draft Hindi)
    ftOldTwice: { en: 'The same old piece is chosen in two rows', hi: 'एक ही पुराना पुर्जा दो लाइनों में चुना है' },  // NEW (draft Hindi)
    ftNewTwice: { en: 'Two rows have the same new number', hi: 'दो लाइनों में एक ही नया नंबर है' },  // NEW (draft Hindi)
    ftFittedTyres: { en: { one: '1 tyre fitted', other: '{n} tyres fitted' }, hi: '{n} टायर लगे' },  // NEW, the old app's tyFitted, counted
    ftFittedBatteries: { en: { one: '1 battery fitted', other: '{n} batteries fitted' }, hi: '{n} बैटरी लगीं' },  // NEW, btFitted
    ftStoredTyres: { en: { one: '1 old tyre moved to the store', other: '{n} old tyres moved to the store' }, hi: '{n} पुराने टायर स्टोर में गए' },  // NEW, tyOldStored
    ftStoredBatteries: { en: { one: '1 old battery moved to the store', other: '{n} old batteries moved to the store' }, hi: '{n} पुरानी बैटरी स्टोर में गईं' },  // NEW, btOldStored
    ftAddPiece: { en: 'Add a piece', hi: 'पुर्जा जोड़ें' },  // NEW (the old app's "Add component")
    ftKind: { en: 'What kind of piece', hi: 'किस तरह का पुर्जा' },  // NEW (draft Hindi)
    ftNeedPieceKind: { en: 'Choose the kind of piece', hi: 'पुर्जे की तरह चुनिए' },  // NEW (draft Hindi)
    ftKindTyre: { en: 'Tyre', hi: 'टायर' },  // NEW, the old app's COMP_KINDS names
    ftKindBattery: { en: 'Battery', hi: 'बैटरी' },
    ftKindAlternator: { en: 'Alternator', hi: 'अल्टरनेटर' },
    ftKindStarter: { en: 'Starter', hi: 'सेल्फ़ स्टार्टर' },  // (draft Hindi)
    ftKindInjector: { en: 'Injector', hi: 'इंजेक्टर' },
    ftKindOther: { en: 'Other piece', hi: 'दूसरा पुर्जा' },  // the old app's "Component"
    ftWhereNow: { en: 'Where it goes now', hi: 'अभी कहाँ जाएगा' },  // NEW (draft Hindi)
    ftKeepStore: { en: 'Keep it in the store', hi: 'स्टोर में रखें' },  // NEW, the old app's "— keep in store —"
    ftFitNow: { en: 'Fit it to a bus now', hi: 'अभी बस पर लगाएँ' },  // NEW, the old app's "Fit to bus now?"
    ftSerialTwiceAny: { en: 'A piece of this kind with this number is already on the register.', hi: 'इस तरह का इस नंबर वाला पुर्जा पहले से रजिस्टर में है।' },  // NEW (draft Hindi)
    ftPieceAdded: { en: 'Added', hi: 'जोड़ा गया' },  // NEW, the old app's "Component added"
    ftStInStore: { en: 'In the store', hi: 'स्टोर में' },  // NEW: a piece never fitted, not "Removed"
    ftEvAdded: { en: 'Added to the store {date}', hi: 'स्टोर में जोड़ा {date}' },  // NEW
    ftActScrap: { en: 'Scrap', hi: 'स्क्रैप' },  // NEW, the old app's
    ftScrapAsk: { en: 'Scrap this piece? It will be marked end-of-life.', hi: 'यह पुर्जा स्क्रैप करें? इसे बेकार मान लिया जाएगा।' },  // NEW, the old app's English (draft Hindi)
    ftScrapOffBus: { en: 'It comes off {reg}.', hi: 'यह {reg} से उतर जाएगा।' },  // NEW (draft Hindi)
    ftScrapDone: { en: 'Scrapped', hi: 'स्क्रैप' },  // NEW, the old app's; Hindi the glossary's "Scrapped"
    // Round 8, item 9 (round8-old-app-features-ui.md section 9): every pass in one list, and a unit's pass opened again.
    ftTabPasses: { en: 'Gate passes', hi: 'गेट पास' },  // NEW, the glossary's गेट पास
    ftSeePass: { en: 'See the gate pass', hi: '' },  // NEW, pending
    ftPassesCap: { en: 'Showing {shown} of {total} gate passes.', hi: '' },  // NEW, pending
    ftErrPasses: { en: 'Could not read the gate passes', hi: '' },  // NEW, pending
    // RECORD VALUES of round 8, written as the old app writes them (read as `.en`, like ftRecFitted above).
    ftRecAlternator: { en: 'Alternator', hi: 'अल्टरनेटर' },
    ftRecStarter: { en: 'Starter', hi: 'सेल्फ़ स्टार्टर' },
    ftRecInjector: { en: 'Injector', hi: 'इंजेक्टर' },
    ftRecOther: { en: 'Component', hi: 'पुर्जा' },
    ftRecFittedFor: { en: 'Fitted, replacing {old}', hi: 'लगाया, {old} की जगह' },
    ftRecReplacedBy: { en: 'Replaced by {new}', hi: '{new} से बदला' },
    ftRecAddedFitted: { en: 'Added & fitted', hi: 'जोड़ा और लगाया' },
    ftRecAddedStore: { en: 'Added to store', hi: 'स्टोर में जोड़ा' },
    ftRecScrapped: { en: 'Scrapped', hi: 'स्क्रैप किया' },
    // The old app's positions (TYRE_POSITIONS, BATTERY_POSITIONS), written into a record as offered: record values.
    ftPosSpare: { en: 'Spare', hi: 'स्पेयर' },
    ftPosBattery1: { en: 'Battery 1', hi: 'बैटरी 1' },
    ftPosBattery2: { en: 'Battery 2', hi: 'बैटरी 2' }
  };

  var registered = false;
  function register() {
    if (registered || !root.W || typeof root.W.register !== 'function') return;
    root.W.register(WORDS);
    registered = true;
  }

  function put(s, vals) {
    return String(s).replace(/\{([A-Za-z0-9]+)\}/g, function (all, k) {
      return vals && Object.prototype.hasOwnProperty.call(vals, k) ? String(vals[k]) : '';
    });
  }

  /* The day count rides on w()'s own {n}, which is how every counted word in the app
   * is filled in; `put` alone would find no {n} in `vals` of a say() call. */
  function sayN(id, n, vals) {
    register();
    var s = registered && typeof root.w === 'function' ? root.w(id, n) : WORDS[id].en.replace('{n}', String(n));
    return vals ? put(s, vals) : s;
  }

  function say(id, vals, n) {
    register();
    /* A count named in the values is the count (round 9): w() takes the count as its second argument and strips a
     * {n} it was not given, so "Show {n} more" read "Show  more" wherever the count came in the values, as the job
     * card's say() already knew (measured: evidence/round9/tools/countword9.js in the audit's folder). */
    if ((n === undefined || n === null) && vals && vals.n !== undefined) n = vals.n;
    var s = registered && typeof root.w === 'function' ? root.w(id, n) : WORDS[id].en;
    return vals ? put(s, vals) : s;
  }

  /* ---------------------------------------------------------------------- *
   * Dependencies, resolved at CALL time (a classic script's top-level const is
   * not a property of window, and the load order is not this file's business).
   * ---------------------------------------------------------------------- */
  function caps() { return (typeof Caps !== 'undefined' && Caps) || root.Caps || null; }
  function router() { return (typeof Router !== 'undefined' && Router) || root.Router || null; }
  function shell() { return (typeof Shell !== 'undefined' && Shell) || root.Shell || null; }
  function cache() { return (typeof Cache !== 'undefined' && Cache) || root.Cache || null; }
  function odo() { return (typeof Odo !== 'undefined' && Odo) || root.Odo || null; }
  function db() { return (typeof DB !== 'undefined' && DB) || root.DB || null; }
  function state() { return (typeof S !== 'undefined' && S) || root.S || null; }
  function doc() { return root.document || null; }
  function ov() { return root.V2 || null; }
  function nowMs() { return Date.now(); }

  function can(role, cap) { var c = caps(); return !!(c && c.can(role, cap)); }
  function draw(name, size) { return typeof root.icon === 'function' ? root.icon(name, { size: size }) : ''; }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fig(v, o) { return typeof root.figure === 'function' ? root.figure(v, o) : ''; }
  function chrome(id, n) { return typeof root.w === 'function' ? root.w(id, n) : id; }

  function newId(prefix) {
    if (typeof uid === 'function') return uid(prefix);
    if (typeof root.uid === 'function') return root.uid(prefix);
    return prefix + nowMs().toString(36) + Math.floor(Math.random() * 1e9).toString(36);
  }

  /* ---------------------------------------------------------------------- *
   * Small readers. None of them defaults a number: a value the app does not
   * hold is null and stays null all the way to figure().
   * ---------------------------------------------------------------------- */
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  /* A reading is a number the app can stand behind: finite and above zero. Zero
   * is the seeded default AND the broken-instrument value (odo.js). */
  function isReading(v) { return isNum(v) && v > 0; }

  /* Should the screen ask this bus for a reading at all? Not when the instrument
   * is broken (case 2): asking is how a wrong number gets typed. Odo.mayAsk is
   * the one rule; this is only a null-safe call to it. */
  function asks(bus) {
    var o = odo();
    return o ? o.mayAsk(bus) : !(bus && bus.odoBroken === true);
  }

  function live(rows) {
    var out = [], i;
    for (i = 0; i < (rows || []).length; i++) if (rows[i] && !rows[i]._deleted) out.push(rows[i]);
    return out;
  }
  function rowsOf(m, name) { return (m && m.cache && m.cache[name]) || []; }
  function busesById(buses) {
    var out = {}, i;
    for (i = 0; i < buses.length; i++) out[buses[i].id] = buses[i];
    return out;
  }
  function regOf(map, id) { var b = map[id]; return b ? (b.regNo || b.id) : String(id == null ? '' : id); }
  function cmpText(a, b) { return String(a).localeCompare(String(b)); }

  function localeOf() {
    return typeof root.W !== 'undefined' && root.W && typeof root.W.lang === 'function' && root.W.lang() === 'hi'
      ? 'hi-IN' : 'en-IN';
  }
  function dayLabel(ts) {
    if (!isNum(ts)) return null;
    var d = new Date(ts);
    if (isNaN(d.getTime())) return null;
    return d.toLocaleDateString(localeOf(), { day: 'numeric', month: 'long' });
  }
  function groupKm(n) { return typeof root.fmt === 'object' ? root.fmt.groupIndian(n) : String(n); }

  /* "2 hours ago", from the chrome's own registered plural words (ui/states.js).
   * A plain phrase, not a figure(): `at` on a figure inside a row adds a block
   * .figure-note, triples the row height and runs the age words once per row
   * (foundation section 2.3 rule 4). A list states its freshness once, in its
   * header; the row's own time is part of its sentence. */
  function agoWords(at) {
    if (!isNum(at)) return '';
    var ms = nowMs() - at;
    if (ms < 0) ms = 0;
    var m = Math.floor(ms / 60000);
    if (m < 1) return chrome('justNow');
    if (m < 60) return chrome('minutesAgo', m);
    var h = Math.floor(m / 60);
    if (h < 24) return chrome('hoursAgo', h);
    return chrome('daysAgo', Math.floor(h / 24));
  }

  /* ====================================================================== *
   * THE ODOMETER VERDICT, as words.
   *
   * `Odo.mileage` returns {ok:false, reason, params, next, message}. `message`
   * is English; a screen that wants Hindi builds the sentence from `reason` and
   * `params` through Odo's own word ids (odo.js header). The six reasons map to
   * six ids and the six stay apart — the fix for each is different.
   * ====================================================================== */
  var REASON_ID = {
    none: 'odoNone',
    lower: 'odoLower',
    same: 'odoSame',
    'part-fill': 'odoPart'
  };

  function refusalId(res) {
    if (!res) return 'odoNone';
    if (res.reason === 'broken') return res.params && res.params.date ? 'odoBroken' : 'odoBrokenUndated';
    if (res.reason === 'implausible') {
      return res.params && res.params.litres != null ? 'odoFit' : 'odoFitNoLitres';
    }
    return REASON_ID[res.reason] || 'odoNone';
  }

  function odoSay(id, params) {
    var s;
    try { s = root.w(id); } catch (e) {
      var o = odo();
      s = o && o.COPY && o.COPY[id] ? o.COPY[id].en : '';
    }
    return put(s, params || {});
  }

  function refusalText(res) {
    return odoSay(refusalId(res), res && res.params);
  }

  /* Which mark and tone a refusal draws with. Never colour alone: every one has
   * a drawing and the words. A broken instrument and a part fill are not
   * somebody's mistake, so they are quiet; the other four are something a person
   * can fix or check, so they are --warn. */
  function refusalTone(res) {
    var r = res && res.reason;
    if (r === 'broken') return { cls: 'ft-dim', mark: 'bad' };
    if (r === 'part-fill') return { cls: 'ft-dim', mark: 'clock' };
    return { cls: 'ft-warn', mark: 'warn' };
  }

  /* ====================================================================== *
   * THE READING THE ENTRY MUST BEAT
   * ====================================================================== */

  /* The highest reading the app holds for this bus: the bus's own stored one and
   * every fill's. null for a broken instrument (nothing to beat, nothing to ask)
   * and for a bus with no reading at all. Highest, not latest — the odometer is
   * forward-only everywhere (927864c, and the server merges `buses.odometer` by
   * max), so a typo that was once accepted high would otherwise lock the field. */
  function lastReading(bus, fills) {
    if (!bus || !asks(bus)) return null;
    var best = null, i, f;
    if (isReading(bus.odometer)) best = { km: bus.odometer, at: isNum(bus.odometerAt) ? bus.odometerAt : null };
    for (i = 0; i < (fills || []).length; i++) {
      f = fills[i];
      if (!f || f._deleted || f.busId !== bus.id || !isReading(f.odometer)) continue;
      best = highest(best, { km: f.odometer, at: isNum(f.at) ? f.at : null });
    }
    return best;
  }

  /* Every bus's highest fill reading in one pass over the fills — the sheet
   * carries a hint per bus and 89 scans of the store would be 89 passes. */
  function readingsByBus(fills) {
    var out = {}, i, f;
    for (i = 0; i < (fills || []).length; i++) {
      f = fills[i];
      if (!f || f._deleted || !isReading(f.odometer)) continue;
      out[f.busId] = highest(out[f.busId] || null, { km: f.odometer, at: isNum(f.at) ? f.at : null });
    }
    return out;
  }

  // The higher of two readings; on a tie, the one that knows WHEN it was taken.
  function highest(a, b) {
    if (!a) return b || null;
    if (!b) return a;
    if (b.km > a.km) return b;
    return b.km === a.km && a.at === null && b.at !== null ? b : a;
  }

  function busReading(bus, byBus) {
    if (!bus || !asks(bus)) return null;
    var own = isReading(bus.odometer) ? { km: bus.odometer, at: isNum(bus.odometerAt) ? bus.odometerAt : null } : null;
    return highest(own, byBus[bus.id] || null);
  }

  /* The bus's last fill that carries a reading: what the form's panel counts from (the old app's lastFillWithOdo). */
  function lastFillOf(list) {
    var best = null, i;
    for (i = 0; i < list.length; i++) {
      var f = list[i];
      if (!f || !isReading(f.odometer) || !isNum(f.at)) continue;
      if (!best || f.at > best.at) best = f;
    }
    return best;
  }

  /* The panel under the odometer, drawn again on every key (round 6, item 6): the last fill, the run since it, this
   * tank's km per litre and the bus's usual -- the four things the old form showed once the bus was chosen
   * (fuelOdoPanel, app.js:8238-8262; asked for on 13 Oct). The usual is Odo.usual, the figure the Mileage tab shows
   * for the same bus. `p` is what the chosen bus's row carries; `odo` and `litres` are what is typed. */
  function panelHtml(p, odoNow, litres) {
    if (!p) return '';
    if (!isReading(p.km)) return '<p class="ft-panel-line">' + draw('fuel', 14) + ' ' + esc(say('ftPanelFirst')) + '</p>';
    var day = dayLabel(p.at);
    var lastTxt = groupKm(p.km) + ' km' + (isNum(p.litres) ? ' · ' + root.fmt.oneDecimal(p.litres) + ' L' : '');
    var tk = odo().tank(p.km, odoNow, litres);
    var run = tk.run, back = tk.back, tank = tk.kmpl;
    var line = function (mark, label, value) {
      return '<p class="ft-panel-line">' + draw(mark, 14) + ' <span class="ft-panel-l">' + esc(label) + '</span> '
        + '<b class="ft-panel-v">' + esc(value) + '</b></p>';
    };
    return line('clock', say('ftPanelLast') + (day ? ' · ' + day : '') + (p.pump ? ' · ' + p.pump : ''), lastTxt)
      + line('map', say('ftPanelSince'), run === null ? say('ftPanelTypeOdo') : back ? say('ftPanelBack') : groupKm(run) + ' km')
      + line('fuel', say('ftPanelTank'), tank !== null ? root.fmt.oneDecimal(tank) + ' km/l'
          : back ? '' : (run !== null && run > 0 ? say('ftPanelTypeLitres') : say('ftPanelTypeOdo')))
      + (isNum(p.usual) ? '<p class="ft-panel-line ft-panel-usual">' + esc(say('ftPanelUsual', { kmpl: root.fmt.oneDecimal(p.usual) })) + '</p>' : '');
  }

  function hintOf(last) {
    if (!last) return '';
    var day = dayLabel(last.at);
    return day ? say('ftLastReading', { km: groupKm(last.km), date: day })
      : say('ftLastReadingNoDate', { km: groupKm(last.km) });
  }

  /* ====================================================================== *
   * PARSING. A field's text becomes a number or null; null is never turned
   * into 0 here. Blank odometer is "no reading" and is stored as 0 only at the
   * very last step, because that is the record's existing shape (v1 writes 0)
   * and odo.js reads 0 as "no reading".
   * ====================================================================== */
  function parseDecimal(s) {
    var t = String(s == null ? '' : s).trim();
    if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return null;
    var n = Number(t);
    return isNum(n) ? n : null;
  }
  function parseWhole(s) {
    var t = String(s == null ? '' : s).trim();
    if (!/^\d+$/.test(t)) return null;
    var n = Number(t);
    return isNum(n) ? n : null;
  }

  /* The odometer field on its own. -> {blank, odo, error}
   *   blank   nothing typed (or only zero): case 1, the fill is saved without one
   *   error   a sentence, or null. Digits only; and never lower than the last
   *           reading — Odo.check owns that rule and its wording (927864c).
   * A broken instrument is never asked, so its field is ignored whatever it holds. */
  function checkOdo(text, lastKm, skipLower) {
    var t = String(text == null ? '' : text).trim();
    if (t === '') return { blank: true, odo: null, error: null };
    var n = parseWhole(t);
    if (n === null) return { blank: false, odo: null, error: say('ftOdoDigits') };
    if (!isReading(n)) return { blank: true, odo: null, error: null };
    var o = odo();
    var low = !skipLower && o && isReading(lastKm) ? o.check(lastKm, n, nowMs()) : null;
    if (low) return { blank: false, odo: n, error: odoSay('odoLower', low.params) };
    return { blank: false, odo: n, error: null };
  }

  /* The fill sheet's whole decision, pure. v: strings as typed (plus `kind`);
   * ctx: {lastKm, broken, edit}. -> {ok, reason, odoError, litres, cost, odo, full}
   * `reason` is the sentence beside a Save that cannot be pressed. */
  function validateFill(v, ctx) {
    var c = ctx || {};
    var out = { ok: false, reason: '', odoError: null, litres: null, cost: null, odo: null, full: null,
      odoKeep: c.broken === true };
    var litres = parseDecimal(v.litres), cost = parseDecimal(v.cost);
    var oc = c.broken ? { blank: true, odo: null, error: null } : checkOdo(v.odometer, c.lastKm, c.edit === true);
    out.odoError = oc.error;
    if (!v.busId) { out.reason = say('ftNeedBus'); return out; }
    if (litres === null || !(litres > 0)) { out.reason = say('ftNeedLitres'); return out; }
    if (cost === null) { out.reason = say('ftNeedRupees'); return out; }
    if (v.kind !== 'def' && v.full !== 'full' && v.full !== 'part') { out.reason = say('ftNeedKind'); return out; }
    if (oc.error) { out.reason = oc.error; return out; }
    out.ok = true;
    out.litres = litres;
    out.cost = cost;
    out.odo = oc.odo;
    out.full = v.kind === 'def' ? null : v.full === 'full';
    return out;
  }

  function validateFit(v, ctx) {
    var c = ctx || {};
    var out = { ok: false, reason: '', odoError: null, odo: null, position: '' };
    var oc = c.broken ? { blank: true, odo: null, error: null } : checkOdo(v.odometer, c.lastKm, false);
    out.odoError = oc.error;
    if (!v.pieceId) { out.reason = say('ftNeedPiece'); return out; }
    out.serial = String(v.serial == null ? '' : v.serial).replace(/\s+/g, ' ').trim();
    if (v.pieceId === NEW_PIECE && !out.serial) { out.reason = say('ftNeedSerial'); return out; }
    if (!v.busId) { out.reason = say('ftNeedBus'); return out; }
    out.position = String(v.position == null ? '' : v.position).replace(/\s+/g, ' ').trim();
    if (!out.position) { out.reason = say('ftNeedPosition'); return out; }
    if (oc.error) { out.reason = oc.error; return out; }
    out.ok = true;
    out.odo = oc.odo;
    return out;
  }

  function validateRemove(v, ctx) {
    var c = ctx || {};
    var out = { ok: false, reason: '', odoError: null, odo: null };
    var oc = c.broken ? { blank: true, odo: null, error: null } : checkOdo(v.odometer, c.lastKm, false);
    out.odoError = oc.error;
    if (oc.error) { out.reason = oc.error; return out; }
    out.ok = true;
    out.odo = oc.odo;
    return out;
  }

  /* ====================================================================== *
   * MILEAGE. Everything here is a call into Odo; the only arithmetic is a
   * subtraction of two readings (run since) and a ratio of two Odo verdicts
   * (the falling flag).
   * ====================================================================== */

  function bySeq(fills) {
    var out = [], i;
    for (i = 0; i < fills.length; i++) if (fills[i] && !fills[i]._deleted && isNum(fills[i].at)) out.push(fills[i]);
    out.sort(function (a, b) { return a.at - b.at; });
    return out;
  }

  /* The computable full-tank spans of one bus, newest first, at most `limit`.
   * Each is `Odo.mileage` over the fills up to and including one full tank, so a
   * span's wording, band and part-fill rule are Odo's and are not re-derived. A
   * span Odo refuses is skipped — it is not a span, and it is never averaged. */
  function spansOf(bus, seq, limit) {
    var o = odo(), out = [], scanned = 0, j;
    var fullAt = [];
    for (j = 0; j < seq.length; j++) if (seq[j].full === true) fullAt.push(j);
    for (j = fullAt.length - 1; j >= 1 && scanned < SPAN_SCAN && out.length < limit; j--) {
      scanned++;
      var r = o.mileage(bus, seq.slice(0, fullAt[j] + 1));
      if (r && r.ok === true && isNum(r.kmpl)) out.push(r.kmpl);
    }
    return out;
  }

  function median3(a, b, c) {
    var s = [a, b, c].sort(function (x, y) { return x - y; });
    return s[1];
  }

  /* -> {pct} or null. `current` and `median` are both Odo verdicts' km/l, so
   * neither can be zero; the guard is here anyway because a ratio is the one
   * place in this file where a divisor exists, and a divisor is never assumed. */
  function fallingFlag(current, previous) {
    if (!isNum(current) || !(current > 0) || previous.length < FALL_PREVIOUS) return null;
    var med = median3(previous[0], previous[1], previous[2]);
    if (!isNum(med) || !(med > 0)) return null;
    if (!(current < FALL_RATIO * med)) return null;
    return { pct: Math.round((1 - current / med) * 100) };
  }

  /* Everything a ranked mileage row shows besides the verdict itself. */
  function extrasOf(bus, fills, result) {
    var seq = bySeq(fills), i, lastFull = null, lastRead = null;
    for (i = seq.length - 1; i >= 0; i--) {
      if (lastFull === null && seq[i].full === true) lastFull = seq[i];
      if (lastRead === null && isReading(seq[i].odometer)) lastRead = seq[i];
    }
    var run = null;
    if (asks(bus) && isReading(bus.odometer) && lastRead && bus.odometer >= lastRead.odometer) {
      run = bus.odometer - lastRead.odometer;
    }
    var spans = spansOf(bus, seq, FALL_MIN_SPANS);
    var flag = spans.length >= FALL_MIN_SPANS ? fallingFlag(result.kmpl, spans.slice(1, 1 + FALL_PREVIOUS)) : null;
    return { fullAt: lastFull ? lastFull.at : null, run: run, falling: flag };
  }

  /* The mileage index: one pass, memoised on the identity of the two arrays it
   * reads (Cache.load keeps the old array when the content is unchanged, so
   * identity is a sound key), never built from a draw function. */
  var memo = null;

  function mileageIndex(buses, fuel) {
    if (memo && memo.buses === buses && memo.fuel === fuel) return memo.value;
    var o = odo();
    var by = {}, i, f;
    for (i = 0; i < fuel.length; i++) {
      f = fuel[i];
      if (!f || f._deleted) continue;
      (by[f.busId] || (by[f.busId] = [])).push(f);
    }
    var sorted = live(buses).sort(function (a, b) { return cmpText(a.regNo || a.id, b.regNo || b.id); });
    var items = [], info = {};
    for (i = 0; i < sorted.length; i++) {
      var b = sorted[i];
      var fills = by[b.id] || [];
      // A bus nobody has filled and whose instrument works has nothing to say.
      if (!fills.length && asks(b)) continue;
      var result = o.mileage(b, fills);
      items.push({ busId: b.id, result: result });
      info[b.id] = { bus: b, fills: fills, result: result };
    }
    var ranking = o.rankMileage(items);
    var ranked = [], toCheck = [];
    for (i = 0; i < ranking.ranked.length; i++) {
      var r = ranking.ranked[i], inf = info[r.busId];
      var ex = extrasOf(inf.bus, inf.fills, r.result);
      var us = typeof o.usual === 'function' ? o.usual(inf.fills) : null;
      ranked.push({ busId: r.busId, reg: inf.bus.regNo || inf.bus.id, result: r.result, kmpl: r.kmpl,
        fullAt: ex.fullAt, run: ex.run, falling: ex.falling, usual: us ? us.kmpl : null });
    }
    for (i = 0; i < ranking.toCheck.length; i++) {
      var c = ranking.toCheck[i], ci = info[c.busId];
      toCheck.push({ busId: c.busId, reg: ci.bus.regNo || ci.bus.id, result: ci.result,
        reason: c.reason, next: c.next });
    }
    memo = { buses: buses, fuel: fuel, value: { ranked: ranked, toCheck: toCheck, fills: live(fuel).length } };
    return memo.value;
  }

  /* ====================================================================== *
   * THE MODEL
   * ====================================================================== */

  var current = 'fills';              // local, never a route: a back press must leave the screen
  var failed = false;                 // the last store read rejected

  function tabsFor(c) {
    var out = [];
    if (c.fuel) out.push('fills', 'mileage');
    if (c.comp) out.push('pieces');
    // Round 8, item 9: every gate pass, for the four logins that make them (`gatePass`), all of whom have this screen.
    if (c.pass) out.push('passes');
    return out;
  }

  function tab(id) {
    if (id === 'fills' || id === 'mileage' || id === 'pieces' || id === 'passes') current = id;
    return current;
  }

  var NEEDS = { fills: ['fuel', 'def', 'buses'], mileage: ['fuel', 'buses'], pieces: ['components', 'buses'],
                passes: ['gatepasses', 'buses'] };

  function notLoaded(m, which) {
    var need = NEEDS[which], i;
    if (!m || !m.cache) return true;
    for (i = 0; i < need.length; i++) if (m.cache[need[i]] === undefined) return true;
    return false;
  }

  function newestFill(fuel, def) {
    var best = null, i, all = fuel.concat(def);
    for (i = 0; i < all.length; i++) {
      if (!all[i] || all[i]._deleted || !isNum(all[i].at)) continue;
      if (!best || all[i].at > best.at) best = all[i];
    }
    return best;
  }

  /* THE FILLS SEARCH (order item 1): over every fill, not only the 200 drawn -- the bus, the pump and the place a row
   * shows, case ignored, anywhere in it. Kept in the page, never in the route, like the tab. */
  var fillQuery = '';
  /* PAST THE CAP, THE REST ARE A PRESS AWAY (round 9, item 5: "lists that stop"), as Pieces and Jobs' Completed: a new
   * search starts again at the first 200. */
  var fillLimit = FILLS_CAP;
  function setFillQuery(q) { fillQuery = q == null ? '' : String(q); fillLimit = FILLS_CAP; return fillQuery; }
  function moreFills() { fillLimit += FILLS_CAP; return fillLimit; }
  function fillHit(rec, reg, q) {
    return !q || [reg, rec.pump, rec.place, rec.busId].join(' ').toLowerCase().indexOf(q) >= 0;
  }

  function fillRows(fuel, def, bmap, byBus) {
    var all = [], i, f;
    var q = fillQuery.toLowerCase().replace(/^\s+|\s+$/g, '');
    for (i = 0; i < fuel.length; i++) if (fuel[i] && !fuel[i]._deleted && fillHit(fuel[i], regOf(bmap, fuel[i].busId), q)) all.push({ store: 'fuel', rec: fuel[i] });
    for (i = 0; i < def.length; i++) if (def[i] && !def[i]._deleted && fillHit(def[i], regOf(bmap, def[i].busId), q)) all.push({ store: 'def', rec: def[i] });
    all.sort(function (a, b) {
      var x = a.rec.at, y = b.rec.at;
      if (!isNum(x) && !isNum(y)) return cmpText(a.rec.id, b.rec.id);
      if (!isNum(x)) return 1;            // a fill with no time sorts last and says nothing about when
      if (!isNum(y)) return -1;
      return y - x || cmpText(a.rec.id, b.rec.id);
    });
    var total = all.length, out = [];
    for (i = 0; i < all.length && i < fillLimit; i++) {
      f = all[i];
      out.push({ store: f.store, rec: f.rec, reg: regOf(bmap, f.rec.busId), bus: bmap[f.rec.busId] || null });
    }
    return { rows: out, total: total };
  }

  var STATE_ORDER = { 'in-service': 0, 'sent-out': 1, removed: 2, refurbished: 3, scrapped: 4 };

  function lastEvent(c) {
    var h = c && c.history, best = null, i;
    if (!h || !h.length) return null;
    for (i = 0; i < h.length; i++) {
      if (!h[i] || typeof h[i].type !== 'string') continue;
      if (!best || (isNum(h[i].at) && (!isNum(best.at) || h[i].at >= best.at))) best = h[i];
    }
    return best;
  }

  /* The slip a sent-out piece is out on: the newest pass of this piece that has
   * not come back. A piece sent out before gate passes existed has none, and that
   * is a state the row says in words (UX 7 counts it down to zero). */
  function openPassOf(c, passes) {
    var best = null, i, p;
    for (i = 0; i < (passes || []).length; i++) {
      p = passes[i];
      if (!p || p._deleted || p.componentId !== c.id || p.status === 'returned') continue;
      if (!best || !isNum(best.issuedAt) || (isNum(p.issuedAt) && p.issuedAt >= best.issuedAt)) best = p;
    }
    return best;
  }

  function lastSendAt(c) {
    var h = (c && c.history) || [], i;
    for (i = h.length - 1; i >= 0; i--) if (h[i] && h[i].type === 'send-out' && isNum(h[i].at)) return h[i].at;
    return null;
  }

  /* THE PIECE JUST FITTED IS IN FRONT OF THE PERSON (round 3, returned: audit point 2). The list is ordered by state,
   * kind and label and draws 200 -- of 375 on the audit's fleet -- so a tyre fitted at RR, "Tyre RR", was past the
   * 200th and never drawn after "Fitted" (one fitted at FL was). A piece changed in the last day comes first, the
   * newest first, and is still first after a reload; the rest keep the register's order. (Round 5's search, below,
   * looks through every piece, and its "Show 200 more" leaves nothing out of reach.) */
  var RECENT_MS = 24 * 3600000;
  function changedLately(c, now) {
    var e = lastEvent(c);
    return e && isNum(e.at) && isNum(now) && now - e.at <= RECENT_MS ? e.at : null;
  }

  /* ROUND 5 (the order, item 1): the Pieces tab gets a search box, and no piece is out of reach. Measured on the
   * audit's fleet: "Showing 200 of 375 pieces", and of 244 tyres 106 were drawn. The search looks through every piece,
   * not the 200 drawn, by what a row shows (the piece, its serial, its kind, the bus it is on and where on it), and
   * "Show 200 more" draws the next 200 of what matches. A new search starts again at 200. */
  var pieceQuery = '', pieceLimit = PIECES_CAP;
  function setPieceQuery(q) { pieceQuery = q == null ? '' : String(q); pieceLimit = PIECES_CAP; return pieceQuery; }
  function morePieces() { pieceLimit += PIECES_CAP; return pieceLimit; }
  function pieceHit(c, reg, q) {
    return !q || [c.label, c.id, c.serial, c.kind, reg, c.position].join(' ').toLowerCase().indexOf(q) >= 0;
  }

  function pieceRows(components, bmap, passes, now) {
    var whole = live(components), all = [], k;
    var q = pieceQuery.toLowerCase().replace(/^\s+|\s+$/g, '');
    for (k = 0; k < whole.length; k++) if (pieceHit(whole[k], whole[k].busId ? regOf(bmap, whole[k].busId) : '', q)) all.push(whole[k]);
    all.sort(function (a, b) {
      var ra = changedLately(a, now), rb = changedLately(b, now);
      if (ra !== null || rb !== null) {
        if (ra === null) return 1;
        if (rb === null) return -1;
        if (rb !== ra) return rb - ra;
      }
      var x = STATE_ORDER[a.state], y = STATE_ORDER[b.state];
      x = x === undefined ? 9 : x;
      y = y === undefined ? 9 : y;
      return x - y || cmpText(a.kind || '', b.kind || '') || cmpText(a.label || a.id, b.label || b.id);
    });
    var out = [], i;
    for (i = 0; i < all.length && i < pieceLimit; i++) {
      var row = { rec: all[i], reg: all[i].busId ? regOf(bmap, all[i].busId) : '', last: lastEvent(all[i]) };
      if (all[i].state === 'sent-out') {
        row.pass = openPassOf(all[i], passes);
        // Outside.daysOut owns the day arithmetic; a piece with no slip is measured from its send-out entry.
        var slip = row.pass || { issuedAt: lastSendAt(all[i]), status: 'out' };
        var d = root.Outside && isNum(now) ? root.Outside.daysOut(slip, now) : null;
        row.days = isNum(d) ? Math.floor(d) : null;
      }
      out.push(row);
    }
    return { rows: out, total: all.length, all: whole.length };
  }

  function model(m) {
    register();
    var me = (m && m.user) || null;
    var role = me ? String(me.role) : ((m && m.role) || null);
    var c = {
      fuel: can(role, 'addFuel'),
      comp: can(role, 'manageComponents'),
      fleet: can(role, 'fleet'),
      store: can(role, 'viewStore'),
      manager: can(role, EDIT_FILL_CAP),
      pass: can(role, 'gatePass')
    };
    takeArrival(m && m.params);
    var tabs = tabsFor(c);
    var which = tabs.indexOf(current) >= 0 ? current : tabs[0];
    var buses = live(rowsOf(m, 'buses')), bmap = busesById(buses);
    var v = {
      role: role, me: me, can: c, tabs: tabs, tab: which,
      density: (m && m.density) || 'yard',
      offline: !!(m && m.offline), stale: !!(m && m.stale),
      loading: !which || notLoaded(m, which), failed: failed,
      last: undefined, fills: null, mileage: null, pieces: null, passes: null, bmap: bmap
    };
    if (c.fuel && m && m.cache && m.cache.fuel !== undefined) {
      var nf = newestFill(live(rowsOf(m, 'fuel')), live(rowsOf(m, 'def')));
      v.last = nf ? { reg: regOf(bmap, nf.busId), at: nf.at } : null;
    }
    if (v.loading) return v;
    if (which === 'fills') {
      var fuel = live(rowsOf(m, 'fuel'));
      v.fills = fillRows(fuel, live(rowsOf(m, 'def')), bmap, readingsByBus(fuel));
    } else if (which === 'mileage') {
      v.mileage = mileageIndex(rowsOf(m, 'buses'), rowsOf(m, 'fuel'));
    } else if (which === 'pieces') {
      v.pieces = pieceRows(rowsOf(m, 'components'), bmap, rowsOf(m, 'gatepasses'), nowMs());
    } else if (which === 'passes') {
      v.passes = passRows(rowsOf(m, 'gatepasses'), bmap, nowMs());
    }
    return v;
  }

  /* ---- Gate passes (round 8, item 9; the old app's viewGatePasses) ----------------------------------------------- *
   * Three counts, a search over EVERY pass (the old app searched the returned ones only), then the passes at a vendor,
   * longest out first, and the passes back, newest first. A row opens the paper (Passes.openPass). */
  var PASSES_CAP = 50, passQuery = '', passLimit = PASSES_CAP;
  function setPassQuery(q) { passQuery = q == null ? '' : String(q); passLimit = PASSES_CAP; return passQuery; }
  function morePasses() { passLimit += PASSES_CAP; return passLimit; }
  function passHit(p, reg, q) {
    return !q || [p.no, p.vendorName, p.unitName, p.unitSerial, p.returnSerial, reg].join(' ').toLowerCase().indexOf(q) >= 0;
  }

  function passRows(passes, bmap, now) {
    var all = live(passes), O = root.Outside, out = [], back = [], late = 0, i;
    var limit = O && isNum(O.OVERDUE_DAYS) ? O.OVERDUE_DAYS : 14;
    var q = passQuery.toLowerCase().replace(/^\s+|\s+$/g, '');
    for (i = 0; i < all.length; i++) {
      var p = all[i], d = O && isNum(now) ? O.daysOut(p, now) : null;
      var r = { rec: p, days: isNum(d) ? Math.floor(d) : null, reg: p.regNo || (p.busId ? regOf(bmap, p.busId) : '') };
      if (p.status === 'returned') back.push(r);
      else { out.push(r); if (r.days !== null && r.days >= limit) late++; }
    }
    var at = function (v) { return isNum(v) ? v : -Infinity; };
    out.sort(function (a, b) { return at(a.rec.issuedAt) - at(b.rec.issuedAt) || cmpText(a.rec.no || '', b.rec.no || ''); });
    back.sort(function (a, b) { return at(b.rec.returnedAt) - at(a.rec.returnedAt) || cmpText(a.rec.no || '', b.rec.no || ''); });
    var list = out.concat(back).filter(function (r) { return passHit(r.rec, r.reg, q); });
    return { counts: { out: out.length, late: late, back: back.length }, rows: list.slice(0, passLimit),
             total: list.length, all: all.length, limit: limit };
  }

  // The pass table's own words, said by passes.js so its table is registered first.
  function pw(id, vals) { return root.Passes && typeof root.Passes.say === 'function' ? root.Passes.say(id, vals) : id; }

  /* ARRIVED FOR A TAB OR A PASS, ONCE PER ARRIVAL (round 8, item 9): Attention's overdue unit opens this screen on Gate
   * passes with that pass's paper open. The arrival is GsHistory's (the way Attention takes a filter); a tab pressed
   * afterwards is the person's own. The paper opens once the passes are read (openPending, after each draw). */
  var tabArrived = null, pendingPass = null, visits = 0;
  function arrivalOf(params) {
    var H = root.GsHistory, k = H && typeof H.arrival === 'function' ? H.arrival() : null;
    return k !== null && k !== undefined ? 'h' + k : 'v' + visits + ':' + JSON.stringify(params == null ? null : params);
  }
  function takeArrival(params) {
    if (!params || (!params.tab && !params.pass) || arrivalOf(params) === tabArrived) return;
    tabArrived = arrivalOf(params);
    if (params.tab) tab(String(params.tab));
    if (params.pass) pendingPass = String(params.pass);
  }
  function openPending() {
    if (!pendingPass) return;
    var c = dataNow();
    if (c.gatepasses === undefined) return;
    var id = pendingPass;
    pendingPass = null;
    if (root.Passes && typeof root.Passes.openPass === 'function') root.Passes.openPass(id, { onSaved: refresh });
  }

  /* ====================================================================== *
   * render
   * ====================================================================== */

  function litresFormat(n) {
    return root.fmt.oneDecimal(n) + ' ' + say('ftLitreUnit');
  }
  function rupeesFormat(n) { return root.fmt.rupees(n); }

  /* Diesel cost per km to two places (spec section 3.6): fmt.rupees is whole
   * rupees, and a per-km figure of 95.10 shown as 95 would hide the one digit
   * the owner compares buses by. Counted in paise as an integer, so float noise
   * cannot flip the last digit. */
  function rupeesTwoPlaces(n) {
    var paise = Math.round(Math.abs(n) * 100);
    var whole = Math.floor(paise / 100), frac = paise - whole * 100;
    return root.fmt.rupees(n < 0 ? -whole : whole) + '.' + (frac < 10 ? '0' : '') + frac;
  }

  function header(v) {
    var line;
    if (!v.can.fuel) line = '';
    else if (v.last) line = say('ftLastFill', { reg: v.last.reg, age: agoWords(v.last.at) });
    else if (v.last === null) line = say('ftNoFills');
    else line = '';
    var extra = '';
    if (v.offline) extra = ' <span class="ft-off">' + draw('offline', 14) + ' ' + esc(chrome('offlineHint')) + '</span>';
    else if (v.stale) extra = ' <span class="ft-off">' + draw('clock', 14) + ' ' + esc(chrome('mayBeOld')) + '</span>';
    if (!line && !extra) return '';
    return '<p class="ft-last">' + esc(line) + extra + '</p>';
  }

  /* The four writes, as buttons, at the top: this person is standing at a pump or
   * at a tyre shop and has one hand. "Log diesel" is the only primary — it is
   * what happens most. Absent without the capability, never disabled. The group
   * carries data-density="yard" so the buttons stay at --tap 48px at desk too. */
  function buttons(v) {
    var tiles = '', list = '';
    if (v.can.fuel) {
      tiles += '<button type="button" class="ft-tile btn btn-primary" data-act="ftLog" data-kind="fuel">'
        + draw('fuel', 28) + '<span>' + esc(say('ftLogDiesel')) + '</span></button>'
        + '<button type="button" class="ft-tile btn" data-act="ftLog" data-kind="def">'
        + draw('fuel', 28) + '<span>' + esc(say('ftLogDef')) + '</span></button>';
    }
    if (v.can.comp) {
      // Round 8 (items 6 and 7): several tyres or batteries in one save, with what each replaces; and a piece of any kind.
      list += '<button type="button" class="ft-li btn" data-act="ftFitMany" data-kind="tyre">'
        + draw('tyre', 20) + '<span>' + esc(say('ftFitTyre')) + '</span></button>'
        + '<button type="button" class="ft-li btn" data-act="ftFitMany" data-kind="battery">'
        + draw('battery', 20) + '<span>' + esc(say('ftFitBattery')) + '</span></button>'
        + '<button type="button" class="ft-li btn" data-act="ftAddPiece">'
        + draw('part', 20) + '<span>' + esc(say('ftAddPiece')) + '</span></button>';
    }
    // Diesel and AdBlue are the two big tiles; the pieces are one inset group of rows under them (the Fuel artboard).
    var out = (tiles ? '<div class="ft-tiles">' + tiles + '</div>' : '') + (list ? '<div class="ft-list">' + list + '</div>' : '');
    return out ? '<div class="ft-top" data-density="yard">' + out + '</div>' : '';
  }

  function tabStrip(v) {
    var label = { fills: 'ftTabFills', mileage: 'ftTabMileage', pieces: 'ftTabPieces', passes: 'ftTabPasses' };
    var out = '', i;
    for (i = 0; i < v.tabs.length; i++) {
      var id = v.tabs[i], on = id === v.tab;
      out += '<button type="button" role="tab" aria-selected="' + (on ? 'true' : 'false') + '"'
        + ' data-act="ftTab" data-tab="' + id + '">' + esc(say(label[id])) + '</button>';
    }
    return '<div class="tabs ft-tabs" role="tablist">' + out + '</div>';
  }

  /* ---- Fills --------------------------------------------------------------- */

  function odoPart(row) {
    var f = row.rec;
    if (isReading(f.odometer)) return '<span>' + esc(root.fmt.km(f.odometer)) + '</span>';
    /* No reading on this fill. A broken instrument is NOT somebody who forgot:
     * it gets Odo's broken sentence and no warning, because the fix is a
     * workshop job and the mark would ask the reader for a number. */
    if (row.bus && !asks(row.bus)) {
      var res = odo().mileage(row.bus, []);
      return '<span class="ft-dim">' + esc(refusalText(res)) + '</span>';
    }
    return '<span class="ft-warn">' + draw('warn', 14) + ' ' + esc(odoSay('odoNone')) + '</span>';
  }

  function fillRow(row, v) {
    var f = row.rec, isDef = row.store === 'def';
    var litres = fig(isNum(f.litres) ? f.litres : null, { format: litresFormat });
    var money = fig(isNum(f.cost) ? f.cost : null, { format: rupeesFormat });
    var t = (isDef ? esc(say('ftAdBlue')) + ' · ' : '') + esc(row.reg) + ' · ' + litres + ' · ' + money;
    var where = [];
    if (f.pump) where.push(String(f.pump));
    if (f.place) where.push(String(f.place));
    var sub = odoPart(row);
    if (where.length) sub += ' · ' + esc(where.join(', '));
    var age = agoWords(f.at);
    if (age) sub += ' · ' + esc(age);
    var act = '';
    /* "Full tank" or "Part fill" leads the second line, not the action column (round 7, phone/findings.md #52: on a
     * phone the badge and Edit took 170 px of the row and left the title 85, so "RJ14 PF 1150 · 14.0 L · ₹697" was
     * drawn "RJ14 PF / 1150 · ..." -- the litres and the rupees gone). It is the same badge, with its word. */
    if (!isDef) {
      sub = '<span class="badge ' + (f.full === true ? 'badge-ok' : 'badge-warn') + '">'
        + esc(say(f.full === true ? 'ftFull' : 'ftPart')) + '</span> ' + sub;
    }
    // A fill cannot be edited by the person who made it: fuel and def are
    // append-only for non-managers (02 section 4.4), so there is no control —
    // absent, not disabled.
    if (v.can.manager) {
      act += '<button type="button" class="btn btn-quiet" data-act="ftEditFill" data-store="' + row.store
        + '" data-id="' + esc(f.id) + '">' + draw('edit', 16) + ' ' + esc(say('ftEdit')) + '</button>';
    }
    return '<div class="v2row v2row-why ft-fill">'
      + '<span class="lead">' + draw('fuel', 20) + '</span>'
      + '<div class="txt"><div class="t">' + t + '</div><div class="sub">' + sub + '</div></div>'
      + (act ? '<div class="act">' + act + '</div>' : '') + '</div>';
  }

  function fillsList(v) {
    if (v.fills.rows.length) return fillsBody(v);
    if (fillQuery.replace(/\s+/g, '') !== '') return root.emptyState(say('ftFillNoMatch', { q: '"' + fillQuery.replace(/^\s+|\s+$/g, '') + '"' }), { icon: 'search' });
    return root.emptyState(say('ftEmptyFills'), { icon: 'fuel', hint: say('ftEmptyFillsHint') });
  }
  /* A letter in the fills search draws the list under the box again, from the model the screen is drawn with; the box
   * keeps the cursor (audit D4). */
  function repaintFills() {
    var Sh = root.Shell;
    var c = root.Router && root.Router.current ? root.Router.current() : null;
    if (!Sh || typeof Sh.model !== 'function' || typeof Sh.into !== 'function' || !Sh.into('[data-ft-fills]', fillsList(model(Sh.model(ID, c ? c.params : null))))) redraw();
  }

  function fillsBody(v) {
    var out = '', i;
    for (i = 0; i < v.fills.rows.length; i++) out += fillRow(v.fills.rows[i], v);
    if (v.fills.total > v.fills.rows.length) {
      out += '<p class="ft-cap">' + esc(say('ftCapLine', { shown: v.fills.rows.length, total: v.fills.total })) + '</p>'
        + '<button type="button" class="btn ft-more" data-act="ftFillsMore">'
        + esc(say('ftPiecesMore', { n: Math.min(FILLS_CAP, v.fills.total - v.fills.rows.length) })) + '</button>';
    }
    return out;
  }

  /* ---- Mileage ------------------------------------------------------------- */

  /* A bus row is an a.v2row ONLY for a holder of `fleet`. For a storekeeper and a
   * crew manager it is a div.v2row — not a link that bounces, not a greyed link
   * (01 section 1.3 item 7). The answer is on the row, so the person who cannot
   * navigate still gets it. A row that does not link has no href, no data-act, no
   * tabindex and no role: it is not a control. */
  function busRow(v, busId, inner, tone) {
    var cls = 'v2row v2row-why ft-bus' + (tone ? ' ' + tone : '');
    if (v.can.fleet) {
      return '<a class="' + cls + '" href="#" data-act="ftOpenBus" data-bus="' + esc(busId) + '">' + inner + '</a>';
    }
    return '<div class="' + cls + '">' + inner + '</div>';
  }

  function rankedRow(v, r) {
    var cost = fig(isNum(r.result.costPerKm) ? r.result.costPerKm : null, { format: rupeesTwoPlaces });
    var line = esc(say('ftCostPerKm')) + ' ' + cost + ' · ' + esc(root.fmt.km(r.result.toKm));
    var age = agoWords(r.fullAt);
    if (age) line += ' · ' + esc(say('ftFullTankAgo', { age: age }));
    var more = '';
    if (r.run !== null) {
      more += '<div class="sub">' + esc(say('ftRunSince', { km: groupKm(r.run) })) + '</div>';
    }
    if (r.falling) {
      more += '<div class="sub ft-warn">' + draw('warn', 14) + ' '
        + esc(say('ftFalling', { pct: r.falling.pct })) + '</div>';
    }
    // The bus's usual beside its last tank: the figure the fuel form shows for it too (Odo.usual, round 6, item 6).
    if (isNum(r.usual)) more += '<div class="sub">' + esc(say('ftPanelUsual', { kmpl: root.fmt.oneDecimal(r.usual) })) + '</div>';
    var act = fig(r.kmpl, { format: root.fmt.oneDecimal, unit: say('ftKmPerL') });
    return busRow(v, r.busId,
      '<span class="lead">' + draw('bus', 20) + '</span>'
      + '<div class="txt"><div class="t">' + esc(r.reg) + '</div><div class="sub">' + line + '</div>' + more + '</div>'
      + '<div class="act">' + act + '</div>', r.falling ? 'warn' : '');
  }

  /* A bus whose figure cannot be used. The dash is figure(null) — which a screen
   * reader hears as "No data" — and the reason is in words beside it. It carries
   * no number of any kind, so it cannot be mistaken for a rank. */
  function checkRow(v, r) {
    var tone = refusalTone(r.result);
    var inner = '<span class="lead">' + draw('bus', 20) + '</span>'
      + '<div class="txt"><div class="t">' + esc(r.reg) + '</div>'
      + '<div class="sub ' + tone.cls + '">' + draw(tone.mark, 14) + ' ' + esc(refusalText(r.result)) + '</div>'
      // The one next step, and only for a case that has one. A broken
      // instrument has none, on purpose: asking for a reading is how a wrong
      // number gets typed.
      + (r.next ? '<div class="sub">' + esc(r.next) + '</div>' : '')
      + '</div><div class="act">' + fig(null) + '</div>';
    return busRow(v, r.busId, inner, '');
  }

  function mileageBody(v) {
    var mi = v.mileage, out = '', i;
    if (mi.fills < 2 || (!mi.ranked.length && !mi.toCheck.length)) {
      return root.emptyState(say('ftEmptyMileage'), { icon: 'fuel', hint: say('ftEmptyMileageHint') });
    }
    for (i = 0; i < mi.ranked.length; i++) out += rankedRow(v, mi.ranked[i]);
    if (mi.toCheck.length) {
      out += '<h3 class="ft-h">' + esc(say('ftToCheck')) + '</h3>';
      for (i = 0; i < mi.toCheck.length; i++) out += checkRow(v, mi.toCheck[i]);
    }
    return out;
  }

  /* ---- Pieces -------------------------------------------------------------- */

  var STATE_WORD = { 'in-service': 'ftStInService', removed: 'ftStRemoved', 'sent-out': 'ftStSentOut',
    refurbished: 'ftStRefurb', scrapped: 'ftStScrapped' };
  var STATE_BADGE = { 'in-service': 'badge-ok', 'sent-out': 'badge-warn' };
  var EVENT_WORD = { install: 'ftEvInstall', remove: 'ftEvRemove', 'send-out': 'ftEvSend',
    'return': 'ftEvReturn', scrap: 'ftEvScrap' };

  function kindMark(kind) { return kind === 'tyre' ? 'tyre' : (kind === 'battery' ? 'battery' : 'part'); }

  function stateWord(s) { return say(STATE_WORD[s] || 'ftStUnknown'); }

  /* A piece put in the store new and never fitted (round 8, item 7) is `removed` with no bus, as the old app writes it,
   * and says "In the store", not "Removed": nothing was ever taken off a bus. */
  function neverFitted(c) {
    var h = (c && c.history) || [], i;
    // Known, not guessed: the first entry is the old app's "Added to store" (an install with no bus), and nothing since
    // put it on a bus or took it off one. A piece with no history keeps "Removed".
    if (!h.length || !h[0] || h[0].type !== 'install' || h[0].busId) return false;
    for (i = 0; i < h.length; i++) if (h[i] && (h[i].type === 'remove' || h[i].busId)) return false;
    return true;
  }
  function stateWordOf(c) { return c && c.state === 'removed' && neverFitted(c) ? say('ftStInStore') : stateWord(c && c.state); }

  function fittable(c) { return c.state === 'removed' || c.state === 'refurbished'; }

  function pieceRow(row, v) {
    var c = row.rec;
    var title = (c.label || c.id) + (c.serial ? ' · ' + c.serial : '');
    var where;
    if (c.state === 'in-service' && c.busId) {
      var pos = String(c.position == null ? '' : c.position).trim();
      where = pos
        ? '<span>' + esc(row.reg + ' · ' + pos) + '</span>'
        : '<span>' + esc(row.reg) + '</span> <span class="ft-warn">' + draw('warn', 14) + ' ' + esc(say('ftPosMissing')) + '</span>';
    } else if (c.state === 'in-service') {
      where = '<span class="ft-warn">' + draw('warn', 14) + ' ' + esc(say('ftPosMissing')) + '</span>';
    } else {
      where = '<span>' + esc(say('ftNoBus')) + '</span>';
    }
    var ev = '';
    if (row.last && EVENT_WORD[row.last.type]) {
      var day = dayLabel(row.last.at);
      // The old app's "Added to store" is an install entry with no bus (saveComponent): it was never fitted.
      var evWord = row.last.type === 'install' && !row.last.busId ? 'ftEvAdded' : EVENT_WORD[row.last.type];
      if (day) ev = '<div class="sub">' + esc(say(evWord, { date: day })) + '</div>';
    }
    var acts = '';
    if (fittable(c)) {
      acts += '<button type="button" class="btn" data-act="ftFit" data-kind="' + esc(c.kind || 'other')
        + '" data-id="' + esc(c.id) + '">' + esc(say('ftActFit')) + '</button>';
    }
    if (c.state === 'in-service') {
      acts += '<button type="button" class="btn" data-act="ftRemove" data-id="' + esc(c.id) + '">'
        + esc(say('ftActRemove')) + '</button>';
    }
    if (c.state === 'in-service' || c.state === 'removed') {
      acts += '<button type="button" class="btn" data-act="ftSend" data-id="' + esc(c.id) + '">'
        + esc(say('ftActSend')) + '</button>';
    }
    /* Scrap (round 8, item 7; the old app's scrapComp): any piece not scrapped already and not at a vendor -- the pass
     * is still out there, and recording it back puts the piece back in service, so it is recorded back first. */
    if (c.state !== 'scrapped' && c.state !== 'sent-out') {
      acts += '<button type="button" class="btn btn-quiet" data-act="ftScrap" data-id="' + esc(c.id) + '">'
        + esc(say('ftActScrap')) + '</button>';
    }
    if (c.state === 'sent-out') {
      // Round 8, item 9: its pass opens again here, to print or to read, beside recording it back.
      if (row.pass && v.can.pass) {
        acts += '<button type="button" class="btn" data-act="ftPass" data-pass="' + esc(row.pass.id) + '">'
          + esc(say('ftSeePass')) + '</button>';
      }
      acts += '<button type="button" class="btn" data-act="ftReturn" data-id="' + esc(c.id) + '">'
        + esc(say('ftActReturn')) + '</button>';
      if (row.days != null) {
        ev += '<div class="sub">' + esc(row.pass
          ? sayN('ftOutOnPass', row.days, { no: row.pass.no })
          : sayN('ftOutNoPass', row.days)) + '</div>';
      }
    }
    return '<div class="ft-piece">'
      + '<div class="v2row v2row-why ft-pc">'
      + '<span class="lead">' + draw(kindMark(c.kind), 20) + '</span>'
      + '<div class="txt"><div class="t">' + esc(title) + '</div><div class="sub">' + where + '</div>' + ev + '</div>'
      + '<div class="act"><span class="badge ' + (STATE_BADGE[c.state] || '') + '">' + esc(stateWordOf(c)) + '</span></div>'
      + '</div>'
      + (acts && v.can.comp ? '<div class="ft-pacts" data-density="yard">' + acts + '</div>' : '')
      + '</div>';
  }

  function piecesBody(v) {
    var out = '';
    // The link into Store's register is ABSENT for a role without viewStore — not
    // a link that bounces, which is the same dead end as the bus row's.
    if (v.can.store) {
      out += '<p class="ft-reg"><a class="btn btn-quiet" href="#" data-nav="store">'
        + esc(say('ftRegister')) + '</a></p>';
    }
    // The box sits above the list it narrows and is never part of what a letter draws again (piecesList).
    return out + '<label class="field ft-piecefind"><span class="sr-only">' + esc(say('ftPieceSearch')) + '</span>'
      + '<input type="search" autocomplete="off" data-ft-piecefind value="' + esc(pieceQuery) + '" placeholder="'
      + esc(say('ftPieceSearch')) + '"></label><div class="ft-pieces" data-ft-pieces>' + piecesList(v) + '</div>';
  }

  function piecesList(v) {
    var out = '', i;
    if (!v.pieces.rows.length) return root.emptyState(say('ftPieceNoMatch', { q: '"' + pieceQuery.replace(/^\s+|\s+$/g, '') + '"' }), { icon: 'search' });
    for (i = 0; i < v.pieces.rows.length; i++) out += pieceRow(v.pieces.rows[i], v);
    if (v.pieces.total > v.pieces.rows.length) {
      out += '<p class="ft-cap">' + esc(say('ftPiecesCap', { shown: v.pieces.rows.length, total: v.pieces.total })) + '</p>'
        + '<button type="button" class="btn ft-more" data-act="ftPiecesMore">'
        + esc(say('ftPiecesMore', { n: Math.min(PIECES_CAP, v.pieces.total - v.pieces.rows.length) })) + '</button>';
    }
    return out;
  }
  /* A letter in the pieces search, or "Show 200 more", draws the list under the box again; the box keeps the cursor. */
  function repaintPieces() {
    var Sh = root.Shell;
    var c = root.Router && root.Router.current ? root.Router.current() : null;
    if (!Sh || typeof Sh.model !== 'function' || typeof Sh.into !== 'function' || !Sh.into('[data-ft-pieces]', piecesList(model(Sh.model(ID, c ? c.params : null))))) redraw();
  }

  /* ---- the view ------------------------------------------------------------ */

  function retry() { reload(); }

  function passesBody(v) {
    var c = v.passes.counts;
    var tile = function (label, n, bad) {
      return '<div class="ft-pc"><span class="ft-pc-l">' + esc(label) + '</span><span class="ft-pc-n' + (bad ? ' jb-bad' : '') + '">'
        + esc(String(n)) + '</span></div>';
    };
    return '<p class="ft-dim ft-passsub">' + esc(pw('ojSub')) + '</p>'
      + '<div class="ft-passcounts">' + tile(pw('ojAtVendor'), c.out, false) + tile(pw('ojOverdue'), c.late, c.late > 0)
      + tile(pw('ojBack'), c.back, false) + '</div>'
      + '<label class="field ft-passfind"><span class="sr-only">' + esc(pw('ojSearch')) + '</span>'
      + '<input type="search" autocomplete="off" data-ft-passfind value="' + esc(passQuery) + '" placeholder="'
      + esc(pw('ojSearch')) + '"></label><div class="ft-passes" data-ft-passes>' + passesList(v) + '</div>';
  }

  function passRowHtml(r) {
    var p = r.rec, back = p.status === 'returned', tone = '', word;
    var sub = [p.no || '', r.reg, p.unitSerial ? '#' + p.unitSerial : '', dayLabel(p.issuedAt) || ''].filter(function (x) { return !!x; }).join(' · ');
    if (back) { tone = p.serialMismatch ? 'badge-bad' : 'badge-ok'; word = pw(p.serialMismatch ? 'ojMismatch' : 'ojBack'); }
    else {
      tone = r.days !== null && r.days >= 14 ? 'badge-bad' : (r.days !== null && r.days >= 7 ? 'badge-warn' : '');
      word = (r.days === null ? '' : r.days + 'd ') + pw('ojOutFor');     // the old app's "12d out"
    }
    return '<button type="button" class="v2row ft-passrow" data-act="ftPass" data-pass="' + esc(p.id) + '">'
      + '<span class="lead">' + draw('doc', 20) + '</span>'
      + '<div class="txt"><div class="t">' + esc(String(p.unitName || '') + ' — ' + String(p.vendorName || '')) + '</div>'
      + '<div class="sub">' + esc(sub) + '</div></div>'
      + '<div class="act"><span class="badge ' + tone + '">' + esc(word) + '</span></div></button>';
  }

  function passesList(v) {
    var out = '', i;
    if (!v.passes.all) return root.emptyState(pw('ojNone'), { icon: 'doc' });
    if (!v.passes.rows.length) return root.emptyState(pw('ojNoMatch', { q: '"' + passQuery.replace(/^\s+|\s+$/g, '') + '"' }), { icon: 'search' });
    for (i = 0; i < v.passes.rows.length; i++) out += passRowHtml(v.passes.rows[i]);
    if (v.passes.total > v.passes.rows.length) {
      out += '<p class="ft-cap">' + esc(say('ftPassesCap', { shown: v.passes.rows.length, total: v.passes.total })) + '</p>'
        + '<button type="button" class="btn ft-more" data-act="ftPassesMore">'
        + esc(say('ftPiecesMore', { n: Math.min(PASSES_CAP, v.passes.total - v.passes.rows.length) })) + '</button>';
    }
    return out;
  }

  function repaintPasses() {
    var Sh = root.Shell;
    var c = root.Router && root.Router.current ? root.Router.current() : null;
    if (!Sh || typeof Sh.model !== 'function' || typeof Sh.into !== 'function' || !Sh.into('[data-ft-passes]', passesList(model(Sh.model(ID, c ? c.params : null))))) redraw();
  }

  function viewBody(v) {
    if (v.failed) {
      var err = v.tab === 'mileage' ? 'ftErrMileage' : (v.tab === 'pieces' ? 'ftErrPieces' : (v.tab === 'passes' ? 'ftErrPasses' : 'ftErrFills'));
      return root.errorState(say(err), retry);
    }
    if (v.loading) return root.skeleton(v.tab === 'pieces' || v.tab === 'passes' ? 6 : (v.tab === 'mileage' ? 6 : 8));
    if (v.tab === 'passes') return passesBody(v);
    if (v.tab === 'fills') {
      // The box sits above the list it narrows and is never part of what a letter draws again (fillsList).
      return '<label class="field ft-fillfind"><span class="sr-only">' + esc(say('ftFillSearch')) + '</span>'
        + '<input type="search" autocomplete="off" data-ft-fillfind value="' + esc(fillQuery) + '" placeholder="'
        + esc(say('ftFillSearch')) + '"></label><div class="ft-fills" data-ft-fills>' + fillsList(v) + '</div>';
    }
    if (v.tab === 'mileage') return mileageBody(v);
    return v.pieces.all ? piecesBody(v) : root.emptyState(say('ftEmptyPieces'), { icon: 'tyre' });
  }

  function render(m) {
    var v = model(m);
    /* The four buttons draw in the first paint and never wait for a store. */
    return '<div class="ft">' + header(v) + buttons(v) + (v.tabs.length ? tabStrip(v) : '')
      + '<div class="ft-view"' + (v.density === 'desk' ? ' data-density="desk"' : '') + '>' + viewBody(v) + '</div></div>';
  }

  /* ====================================================================== *
   * THE SHEETS. Markup only; the values are read back from the DOM by
   * readSheet() and decided by the validate* functions above.
   * ====================================================================== */

  function numField(label, field, kind, hint, extra) {
    return '<label class="num ft-num"' + (extra || '') + '><span class="num-l">' + esc(label) + '</span>'
      + '<input class="field num-in" type="text" inputmode="' + (kind === 'decimal' ? 'decimal' : 'numeric') + '"'
      + ' pattern="' + (kind === 'decimal' ? '[0-9]*[.]?[0-9]*' : '[0-9]*') + '" autocomplete="off" enterkeyhint="done"'
      + ' data-kind="' + kind + '" data-field="' + field + '" aria-invalid="false">'
      + (hint ? '<span class="num-h" data-hint>' + esc(hint) + '</span>' : '<span class="num-h" data-hint></span>')
      + '<span class="num-h ft-err" data-err hidden></span></label>';
  }

  /* The pumps already used, newest first, each once whatever its case (the newest spelling kept), at most 40: the
   * old app's knownPumps (round 8, item 5). Diesel is bought from the same few places. */
  function knownPumps(fills) {
    // A fill with no time sorts last; no `|| 0` (check 0.2: a defaulted number is how a denominator goes wrong).
    var at = function (f) { return f && isNum(f.at) ? f.at : -Infinity; };
    var list = (fills || []).slice().sort(function (a, b) { return at(b) > at(a) ? 1 : (at(b) < at(a) ? -1 : 0); });
    var seen = {}, out = [], i;
    for (i = 0; i < list.length && out.length < 40; i++) {
      var n = String((list[i] && list[i].pump) || '').replace(/\s+/g, ' ').trim();
      if (!n || seen[n.toLowerCase()]) continue;
      seen[n.toLowerCase()] = true;
      out.push(n);
    }
    return out;
  }

  /* A position from what was typed or pasted: the old app's parseLatLng, its four shapes -- ?q= / ll= / daddr= /
   * center= in a link, /@lat,lng, !3d..!4d.. in a place link, and a typed "lat, lng" -- in range or not at all. */
  function parseLatLng(text) {
    var str = String(text || ''), i, m;
    var pairs = [/[?&](?:q|ll|daddr|center)=(-?\d{1,3}\.\d+)[,%2C\s]+(-?\d{1,3}\.\d+)/i, /@(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+)/,
                 /!3d(-?\d{1,3}\.\d+)!4d(-?\d{1,3}\.\d+)/, /^\s*(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*$/];
    for (i = 0; i < pairs.length; i++) {
      m = str.match(pairs[i]);
      if (m) {
        var lat = Number(m[1]), lng = Number(m[2]);
        if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat: lat, lng: lng };
      }
    }
    return null;
  }

  /* "Use my location" (round 8, item 5; the old app's captureFuelLocation): the phone's position, high accuracy,
   * 8 s, written into Where as "26.91240, 75.78730" and kept for this sheet. Refused, timed out or not there: said in
   * words, and the fill still saves without one. */
  function takeHere() {
    var sheet = sheetEl(), nav = root.navigator;
    if (!sheet) return;
    var geo = nav && nav.geolocation;
    if (!geo || typeof geo.getCurrentPosition !== 'function') { toast(say('ftLocFail'), 'warn'); return; }
    toast(say('ftLocGetting'));
    geo.getCurrentPosition(function (pos) {
      var lat = Number(pos && pos.coords && pos.coords.latitude), lng = Number(pos && pos.coords && pos.coords.longitude);
      if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) { toast(say('ftLocFail'), 'warn'); return; }
      sheet.__here = { lat: Number(lat.toFixed(5)), lng: Number(lng.toFixed(5)) };  // five places, as written in the box
      var box = sheet.querySelector('[data-field="place"]');
      if (box) box.value = lat.toFixed(5) + ', ' + lng.toFixed(5);
      toast(say('ftLocGot'), 'ok');
    }, function () { toast(say('ftLocFail'), 'warn'); }, { enableHighAccuracy: true, timeout: 8000 });
  }

  function textField(label, field) {
    return '<label class="num ft-num"><span class="num-l">' + esc(label) + '</span>'
      + '<input class="field" type="text" autocomplete="off" enterkeyhint="done" data-field="' + field + '"></label>';
  }

  /* The bus picker: a search box over a list of radios, the buses this person
   * logged most recently first, NOTHING pre-selected. Each radio carries what the
   * odometer block needs (last reading, hint, broken sentence), so choosing a bus
   * never needs the model. */
  function busPicker(buses, fills, meId) {
    var byBus = readingsByBus(fills);
    var recentRank = {}, i, f, n = 0;
    var mine = [];
    for (i = 0; i < fills.length; i++) if (fills[i] && !fills[i]._deleted && fills[i].by === meId && isNum(fills[i].at)) mine.push(fills[i]);
    mine.sort(function (a, b) { return b.at - a.at; });
    for (i = 0; i < mine.length; i++) {
      f = mine[i];
      if (recentRank[f.busId] === undefined) recentRank[f.busId] = n++;
    }
    var list = buses.slice().sort(function (a, b) {
      var x = recentRank[a.id], y = recentRank[b.id];
      if (x !== undefined && y !== undefined) return x - y;
      if (x !== undefined) return -1;
      if (y !== undefined) return 1;
      return cmpText(a.regNo || a.id, b.regNo || b.id);
    });
    var ofBus = {};
    for (i = 0; i < fills.length; i++) {
      f = fills[i];
      if (f && !f._deleted) (ofBus[f.busId] || (ofBus[f.busId] = [])).push(f);
    }
    var out = '';
    for (i = 0; i < list.length; i++) {
      var b = list[i], last = busReading(b, byBus);
      var note = asks(b) ? '' : refusalText(odo().mileage(b, []));
      var pf = lastFillOf(ofBus[b.id] || []), us = odo().usual ? odo().usual(ofBus[b.id] || []) : null;
      out += '<label class="v2row ft-pick"><span class="lead">' + draw('bus', 20) + '</span>'
        + '<div class="txt ft-pick-main"><div class="t">' + esc(b.regNo || b.id) + '</div></div>'
        + '<div class="act"><input type="radio" class="ft-bus-r" name="ft-bus" value="' + esc(b.id) + '"'
        + ' data-last="' + (last ? last.km : '') + '" data-last-at="' + (last && isNum(last.at) ? last.at : '') + '" data-hint="' + esc(hintOf(last)) + '"'
        + ' data-broken="' + esc(note) + '"'
        + (pf ? ' data-fill-km="' + pf.odometer + '" data-fill-at="' + (isNum(pf.at) ? pf.at : '') + '"'
          + ' data-fill-litres="' + (isNum(pf.litres) ? pf.litres : '') + '" data-fill-pump="' + esc(pf.pump || '') + '"' : '')
        + (us ? ' data-usual="' + us.kmpl + '"' : '')
        + ' aria-label="' + esc(b.regNo || b.id) + '"></div></label>';
    }
    return '<div class="ft-find-box">' + textField(say('ftFindBus'), 'find').replace('class="num ft-num"', 'class="num ft-num ft-find"')
      + '</div><div class="ft-picklist" role="radiogroup" aria-label="' + esc(say('ftBus')) + '">' + out + '</div>';
  }

  function saveBar(id, label) {
    return '<div class="ft-save"><button type="button" class="btn btn-primary ft-save-b" data-act="' + id
      + '" aria-disabled="true">' + esc(label) + '</button>'
      + '<p class="ft-why" data-why role="status"></p></div>';
  }

  /* The odometer block of a sheet. `broken` swaps it for Odo's sentence and NO
   * request: a field here would be an invitation to type a number. */
  function odoBlock(hint, brokenNote, value) {
    var f = numField(say('ftOdoNow'), 'odometer', 'whole', hint);
    if (value) f = f.replace('data-field="odometer"', 'data-field="odometer" value="' + esc(value) + '"');
    return '<div data-odo' + (brokenNote ? ' hidden' : '') + '>' + f + '</div>'
      + '<p class="ft-dim ft-brokennote" data-broken-note' + (brokenNote ? '' : ' hidden') + '>'
      + draw('bad', 14) + ' <span data-broken-text>' + esc(brokenNote || '') + '</span></p>';
  }

  function fillSheet(o) {
    var kind = o.kind === 'def' ? 'def' : 'fuel';
    var edit = o.edit || null;
    var bus = edit ? edit.bus : null;
    var rec = edit ? edit.rec : null;
    var body = '';
    var brokenNote = '';
    var hint = '';
    if (edit) {
      var last = busReading(bus, readingsByBus(o.fills));
      hint = hintOf(last);
      brokenNote = bus && !asks(bus) ? refusalText(odo().mileage(bus, [])) : '';
      body += '<p class="ft-fixed">' + draw('bus', 20) + ' <b>' + esc(bus ? (bus.regNo || bus.id) : rec.busId) + '</b>'
        + '<input type="hidden" data-field="busId" value="' + esc(rec.busId) + '"'
        + ' data-last="' + (last ? last.km : '') + '" data-last-at="' + (last && isNum(last.at) ? last.at : '') + '"></p>';
    } else {
      body += busPicker(o.buses, o.fills, o.meId);
    }
    var litres = numField(say('ftLitres'), 'litres', 'decimal', say('ftLitresHint'));
    var rupees = numField(say('ftRupees'), 'cost', 'decimal', '');
    if (rec) {
      litres = litres.replace('data-field="litres"', 'data-field="litres" value="' + esc(isNum(rec.litres) ? rec.litres : '') + '"');
      rupees = rupees.replace('data-field="cost"', 'data-field="cost" value="' + esc(isNum(rec.cost) ? rec.cost : '') + '"');
    }
    body += litres + rupees;
    body += odoBlock(hint, brokenNote, rec && isReading(rec.odometer) ? String(rec.odometer) : '');
    /* "Odometer not working on this bus" (round 8, item 2): for the logins that write a bus, a tick that follows the
     * chosen bus's mark and sets or clears it on save; for the store and the crew manager, who log fuel but may not
     * write a bus (the server refuses it), one line instead. Both wait for a bus to be chosen. */
    if (kind === 'fuel' && !edit) {
      body += o.mayMark
        ? '<label class="num ft-odotick" data-odo-tick-row hidden><input type="checkbox" data-odo-tick> '
          + esc(say('ftOdoNotWorking')) + '</label>'
        : '<p class="ft-dim ft-odoask" data-odo-ask hidden>' + esc(say('ftOdoAskSup')) + '</p>'
          /* The same login on a bus already marked: it cannot untick the mark, and the line says who can (the audit's
           * early look at 02c4504: "nothing says who can"). One of the two lines at a time, by the chosen bus. */
          + '<p class="ft-dim ft-odoask" data-odo-ask-clear hidden>' + esc(say('ftOdoAskSupClear')) + '</p>';
    }
    // The live panel (round 6, item 6): drawn once a bus is chosen, again on every key (recheck).
    if (kind === 'fuel' && !edit) body += '<div class="ft-panel" data-panel aria-live="polite"></div>';
    if (kind === 'fuel') {
      /* No default selection, and it is required. "Full tank" must not be the
       * default: a part fill recorded as full produces a wrong km/l, the
       * ₹45,000/km bug's sibling. */
      var sel = rec ? (rec.full === true ? 'full' : 'part') : '';
      body += '<label class="num ft-num"><span class="num-l">' + esc(say('ftFillKind')) + '</span>'
        + '<select class="select" data-field="full">'
        + '<option value=""' + (sel === '' ? ' selected' : '') + '>' + esc(say('ftChoose')) + '</option>'
        + '<option value="full"' + (sel === 'full' ? ' selected' : '') + '>' + esc(say('ftFull')) + '</option>'
        + '<option value="part"' + (sel === 'part' ? ' selected' : '') + '>' + esc(say('ftPart')) + '</option>'
        + '</select></label>';
      /* Round 8, item 5: the pumps of earlier fills offered as you type (a datalist works offline and in Chrome 109),
       * the place read as a position when it is a map link or "lat, lng", and "Use my location", which sits beside the
       * box and outside its label (a press inside a label is the field's, and this screen's handler leaves it alone). */
      var pump = textField(say('ftPump'), 'pump')
        .replace('data-field="pump"', 'data-field="pump" list="ft-pumps" placeholder="' + esc(say('ftPumpPh')) + '"');
      var place = textField(say('ftPlace'), 'place')
        .replace('data-field="place"', 'data-field="place" placeholder="' + esc(say('ftPlacePh')) + '"');
      if (rec && rec.pump) pump = pump.replace('data-field="pump"', 'data-field="pump" value="' + esc(rec.pump) + '"');
      if (rec && rec.place) place = place.replace('data-field="place"', 'data-field="place" value="' + esc(rec.place) + '"');
      var pumps = knownPumps(o.fills), opts = '', pi;
      for (pi = 0; pi < pumps.length; pi++) opts += '<option value="' + esc(pumps[pi]) + '">';
      body += pump + '<datalist id="ft-pumps">' + opts + '</datalist>'
        + place.replace('data-field="place"', 'data-field="place" maxlength="500"')
        + '<button type="button" class="btn btn-quiet ft-here" data-act="ftHere">' + draw('map', 16) + ' '
        + esc(say('ftHere')) + '</button>';
    }
    return '<div class="ft-sheet" data-sheet="fill" data-kind="' + kind + '"'
      + (edit ? ' data-edit="' + esc(rec.id) + '" data-store="' + esc(edit.store) + '"' : '') + '>'
      + body + saveBar('ftSaveFill', say('ftSave')) + '</div>';
  }

  function pieceLabel(c) { return (c.label || c.id) + (c.serial ? ' · ' + c.serial : ''); }

  function ageLine(c) {
    return say('ftStateAge', { state: stateWordOf(c), age: agoWords(c.updatedAt) || chrome('timeUnknown') });
  }

  /* A TYRE OR A BATTERY THAT IS NOT ON THE LIST YET (round 3, item 5; audit D2, second half). "Fit tyre" and
   * "Fit battery" only offered a piece already on the register that had been taken off another bus, so a new tyre
   * could never be entered and the register could only shrink; the old app made the piece on fitting
   * (app.js:5403-5456). The piece drop-down now offers "A new tyre, not on the list" first; chosen, the sheet asks
   * the number on it, what it cost, and for a battery its warranty. With nothing waiting to be fitted it is the
   * only thing to fit and is chosen. A sheet opened for ONE named piece (its own row's Fit) offers no new one.
   * Several at once, and the old tyre that came off, are round 8's (the order). */
  var NEW_PIECE = '__new';

  function fitSheet(o) {
    var pieces = [], i;
    for (i = 0; i < o.components.length; i++) {
      var c = o.components[i];
      if (!c || c._deleted || !fittable(c)) continue;
      if (o.pieceId ? c.id !== o.pieceId : c.kind !== o.kind) continue;
      pieces.push(c);
    }
    var canNew = !o.pieceId && (o.kind === 'tyre' || o.kind === 'battery');
    if (!pieces.length && !canNew) {
      return '<div class="ft-sheet" data-sheet="fit"><p class="ft-dim">' + draw('clock', 14) + ' '
        + esc(say('ftNoneToFit')) + '</p></div>';
    }
    var onlyNew = canNew && !pieces.length;
    var opts = onlyNew ? '' : '<option value=""' + (pieces.length === 1 && o.pieceId ? '' : ' selected') + '>' + esc(say('ftChoose')) + '</option>';
    if (canNew) {
      opts += '<option value="' + NEW_PIECE + '"' + (onlyNew ? ' selected' : '') + '>'
        + esc(say(o.kind === 'battery' ? 'ftNewBattery' : 'ftNewTyre')) + '</option>';
    }
    for (i = 0; i < pieces.length; i++) {
      opts += '<option value="' + esc(pieces[i].id) + '"' + (pieces.length === 1 && o.pieceId ? ' selected' : '') + '>'
        + esc(pieceLabel(pieces[i])) + '</option>';
    }
    var ages = '';
    if (o.pieceId && pieces.length === 1) ages = '<p class="ft-age">' + esc(ageLine(pieces[0])) + '</p>';
    /* The new piece's fields. Plain fields, not numField(): recheck() finds the odometer's error line as the FIRST
     * [data-err] on the sheet, and a field above the odometer carrying one would take its errors. */
    var fresh = canNew
      ? '<div class="ft-new" data-newpiece' + (onlyNew ? '' : ' hidden') + '>'
        + '<label class="num ft-num"><span class="num-l">' + esc(say('ftNewSerial')) + '</span>'
        + '<input class="field" type="text" autocomplete="off" enterkeyhint="next" maxlength="40" data-field="serial"></label>'
        + '<p class="ft-dim" data-serial-twice hidden></p>'
        + '<label class="num ft-num"><span class="num-l">' + esc(say('ftNewCost')) + '</span>'
        + '<input class="field num-in" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" enterkeyhint="next" data-field="cost"></label>'
        + (o.kind === 'battery'
          ? '<label class="num ft-num"><span class="num-l">' + esc(say('ftNewWarranty')) + '</span>'
            + '<input class="field num-in" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" enterkeyhint="next" data-field="warranty"></label>'
          : '')
        + '</div>'
      : '';
    return '<div class="ft-sheet" data-sheet="fit" data-kind="' + esc(o.kind || '') + '">' + ages
      + '<label class="num ft-num"><span class="num-l">' + esc(say('ftPiece')) + '</span>'
      + '<select class="select" data-field="pieceId">' + opts + '</select></label>'
      + fresh
      + busPicker(o.buses, o.fills, o.meId)
      + posField(o.kind)
      + odoBlock('', '', '')
      + saveBar('ftSaveFit', say('ftActFit')) + '</div>';
  }

  /* THE OLD APP'S POSITIONS (TYRE_POSITIONS, BATTERY_POSITIONS, app.js), offered as you type; any other is typed. */
  var POSITIONS = { tyre: ['FR', 'FL', 'RR-outer', 'RR-inner', 'RL-outer', 'RL-inner', recordWord('ftPosSpare')],
                    battery: [recordWord('ftPosBattery1'), recordWord('ftPosBattery2'), recordWord('ftPosSpare')] };

  function posList(kind) {
    var list = POSITIONS[kind], out, i;
    if (!list) return '';
    out = '<datalist id="ft-pos-' + kind + '">';
    for (i = 0; i < list.length; i++) out += '<option value="' + esc(list[i]) + '">';
    return out + '</datalist>';
  }

  function posField(kind) {
    var f = textField(say('ftPosition'), 'position');
    return POSITIONS[kind] ? f.replace('data-field="position"', 'data-field="position" list="ft-pos-' + kind + '"') + posList(kind) : f;
  }

  /* ---- several at once (round 8, item 6; the old app's sheetFitPieces) ---------------------------------------- *
   * Four rows for tyres, two for batteries, more to ten. A row's fields are `data-row-field`, never `data-field`, so
   * readSheet's one flat read of the sheet does not mix them; readRows reads them row by row. */
  var FIT_ROWS = { tyre: 4, battery: 2 }, FIT_ROWS_MAX = 10, OLD_OTHER = '__other__';

  // The chosen bus's pieces of this kind in service: what can come off it.
  function onBusOf(kind, busId, components) {
    var out = [], i;
    if (!busId) return out;
    for (i = 0; i < (components || []).length; i++) {
      var c = components[i];
      if (c && !c._deleted && c.state === 'in-service' && String(c.busId) === String(busId) && (c.kind || 'other') === kind) out.push(c);
    }
    out.sort(function (a, b) { return cmpText(a.position || '', b.position || '') || cmpText(a.serial || a.id, b.serial || b.id); });
    return out;
  }

  function oldOptions(kind, busId, components, picked) {
    var list = onBusOf(kind, busId, components), keep = picked === OLD_OTHER, i;
    for (i = 0; i < list.length; i++) if (list[i].id === picked) keep = true;
    var out = '<option value=""' + (keep ? '' : ' selected') + '>' + esc(say('ftOldNone')) + '</option>';
    for (i = 0; i < list.length; i++) {
      var c = list[i];
      out += '<option value="' + esc(c.id) + '"' + (keep && picked === c.id ? ' selected' : '') + '>'
        + esc(String(c.serial || c.label || c.id) + (c.position ? ' · ' + c.position : '')) + '</option>';
    }
    return out + '<option value="' + OLD_OTHER + '"' + (picked === OLD_OTHER ? ' selected' : '') + '>' + esc(say('ftOldOther')) + '</option>';
  }

  function rowText(label, field, extra) {
    return '<label class="num ft-num"><span class="num-l">' + esc(label) + '</span>'
      + '<input class="field" type="text" autocomplete="off" enterkeyhint="next" data-row-field="' + field + '"' + (extra || '') + '></label>';
  }

  function rowNum(label, field) {
    return '<label class="num ft-num"><span class="num-l">' + esc(label) + '</span>'
      + '<input class="field num-in" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" enterkeyhint="next"'
      + ' data-row-field="' + field + '"></label>';
  }

  function fitRow(kind, n, o) {
    var bat = kind === 'battery';
    return '<div class="ft-fitrow" role="group" data-fit-row>'
      + '<div class="ft-fitrow-h"><span class="ft-fitrow-t" data-row-title>' + esc(sayN(bat ? 'ftRowBattery' : 'ftRowTyre', n)) + '</span>'
      + '<button type="button" class="btn btn-quiet" data-act="ftDropRow">' + esc(say('ftDropRow')) + '</button></div>'
      + rowText(say(bat ? 'ftNewBatteryNo' : 'ftNewTyreNo'), 'serial', ' maxlength="40" spellcheck="false"')
      + '<p class="ft-dim" data-row-twice hidden></p>'
      + rowText(say('ftPosition'), 'position', ' maxlength="40" list="ft-pos-' + kind + '"')
      + '<label class="num ft-num"><span class="num-l">' + esc(say(bat ? 'ftOldBattery' : 'ftOldTyre')) + '</span>'
      + '<select class="select" data-row-field="old">' + oldOptions(kind, o.busId, o.components, '') + '</select></label>'
      + '<div data-row-oldtyped hidden>' + rowText(say(bat ? 'ftOldBatteryNo' : 'ftOldTyreNo'), 'oldTyped', ' maxlength="40" spellcheck="false"') + '</div>'
      + rowNum(say('ftNewCost'), 'cost')
      + (bat ? rowNum(say('ftNewWarranty'), 'warranty') : '')
      + '</div>';
  }

  function fitManySheet(o) {
    var kind = o.kind === 'battery' ? 'battery' : 'tyre', rows = '', i;
    for (i = 1; i <= FIT_ROWS[kind]; i++) rows += fitRow(kind, i, o);
    return '<div class="ft-sheet" data-sheet="fitmany" data-kind="' + kind + '">'
      + busPicker(o.buses, o.fills, o.meId)
      + odoBlock('', '', '')
      + posList(kind)
      + '<div class="ft-fitrows" data-fit-rows>' + rows + '</div>'
      + '<button type="button" class="btn btn-quiet ft-addrow" data-act="ftAddRow">'
      + esc(say(kind === 'battery' ? 'ftAddBatteryRow' : 'ftAddTyreRow')) + '</button>'
      + saveBar('ftSaveFitMany', say('ftActFit')) + '</div>';
  }

  function readRows(sheet) {
    var out = [], nodes = sheet.querySelectorAll ? sheet.querySelectorAll('[data-fit-row]') : [], i, j;
    for (i = 0; i < nodes.length; i++) {
      var o = { el: nodes[i], n: i + 1 }, f = nodes[i].querySelectorAll('[data-row-field]');
      for (j = 0; j < f.length; j++) o[f[j].getAttribute('data-row-field')] = f[j].value;
      out.push(o);
    }
    return out;
  }

  /* ALL ROWS OR NONE, decided before anything is written. A row with no new number is not a row. `ctx.onBus` is the
   * chosen bus's pieces in service by id: a piece coming off that is not among them changed under the sheet. */
  function validateFitMany(v, ctx) {
    var c = ctx || {};
    var out = { ok: false, reason: '', odoError: null, odo: null, rows: [] };
    var oc = c.broken ? { blank: true, odo: null, error: null } : checkOdo(v.odometer, c.lastKm, false);
    out.odoError = oc.error;
    var kind = v.kind === 'battery' ? 'battery' : 'tyre';
    if (!v.busId) { out.reason = say('ftNeedBus'); return out; }
    var seenOld = {}, seenNew = {}, rows = v.rows || [], i;
    for (i = 0; i < rows.length; i++) {
      var r = rows[i] || {};
      var serial = String(r.serial == null ? '' : r.serial).replace(/\s+/g, ' ').trim();
      if (!serial) continue;
      var position = String(r.position == null ? '' : r.position).replace(/\s+/g, ' ').trim();
      if (!position) {
        out.reason = say('ftRowNeedPosition', { row: sayN(kind === 'battery' ? 'ftRowBattery' : 'ftRowTyre', r.n || i + 1) });
        return out;
      }
      var key = serial.replace(/\s+/g, '').toLowerCase();
      if (seenNew[key]) { out.reason = say('ftNewTwice'); return out; }
      seenNew[key] = true;
      var oldId = r.old && r.old !== OLD_OTHER ? String(r.old) : null;
      if (oldId) {
        if (seenOld[oldId]) { out.reason = say('ftOldTwice'); return out; }
        seenOld[oldId] = true;
        if (c.onBus && !c.onBus[oldId]) { out.reason = say('ftChanged'); return out; }
      }
      var typed = r.old === OLD_OTHER ? String(r.oldTyped == null ? '' : r.oldTyped).replace(/\s+/g, ' ').trim() : '';
      out.rows.push({ serial: serial, position: position, oldId: oldId, oldTyped: typed,
                      cost: r.cost, warranty: kind === 'battery' ? r.warranty : null });
    }
    if (!out.rows.length) { out.reason = say(kind === 'battery' ? 'ftNeedOneBattery' : 'ftNeedOneTyre'); return out; }
    if (oc.error) { out.reason = oc.error; return out; }
    out.ok = true;
    out.odo = oc.odo;
    return out;
  }

  /* ---- a piece of any kind (round 8, item 7; the old app's sheetAddComponent) ---------------------------------- */
  var ADD_KINDS = ['tyre', 'battery', 'alternator', 'starter', 'injector', 'other'];
  var KIND_WORD = { tyre: 'ftKindTyre', battery: 'ftKindBattery', alternator: 'ftKindAlternator', starter: 'ftKindStarter',
                    injector: 'ftKindInjector', other: 'ftKindOther' };

  function addPieceSheet(o) {
    var opts = '<option value="" selected>' + esc(say('ftChoose')) + '</option>', i;
    for (i = 0; i < ADD_KINDS.length; i++) opts += '<option value="' + ADD_KINDS[i] + '">' + esc(say(KIND_WORD[ADD_KINDS[i]])) + '</option>';
    /* Plain fields above the odometer, not numField(): recheck() reads the FIRST [data-err] as the odometer's. */
    return '<div class="ft-sheet" data-sheet="addpiece">'
      + '<label class="num ft-num"><span class="num-l">' + esc(say('ftKind')) + '</span>'
      + '<select class="select" data-field="kind">' + opts + '</select></label>'
      + '<label class="num ft-num"><span class="num-l">' + esc(say('ftNewSerial')) + '</span>'
      + '<input class="field" type="text" autocomplete="off" enterkeyhint="next" maxlength="40" spellcheck="false" data-field="serial"></label>'
      + '<p class="ft-dim" data-serial-twice hidden></p>'
      + '<label class="num ft-num"><span class="num-l">' + esc(say('ftNewCost')) + '</span>'
      + '<input class="field num-in" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" enterkeyhint="next" data-field="cost"></label>'
      + '<label class="num ft-num"><span class="num-l">' + esc(say('ftNewWarranty')) + '</span>'
      + '<input class="field num-in" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" enterkeyhint="next" data-field="warranty"></label>'
      + '<label class="num ft-num"><span class="num-l">' + esc(say('ftWhereNow')) + '</span><select class="select" data-field="where">'
      + '<option value="store" selected>' + esc(say('ftKeepStore')) + '</option>'
      + '<option value="bus">' + esc(say('ftFitNow')) + '</option></select></label>'
      + '<div data-add-bus hidden>' + busPicker(o.buses, o.fills, o.meId)
      + textField(say('ftPosition'), 'position') + posList('tyre') + posList('battery') + odoBlock('', '', '') + '</div>'
      + saveBar('ftSaveAdd', say('ftAddPiece')) + '</div>';
  }

  function validateAddPiece(v, ctx) {
    var c = ctx || {};
    var out = { ok: false, reason: '', odoError: null, odo: null, position: '', serial: '' };
    if (ADD_KINDS.indexOf(String(v.kind || '')) < 0) { out.reason = say('ftNeedPieceKind'); return out; }
    out.serial = String(v.serial == null ? '' : v.serial).replace(/\s+/g, ' ').trim();
    if (!out.serial) { out.reason = say('ftNeedSerial'); return out; }
    if (v.where !== 'bus') { out.ok = true; return out; }
    var oc = c.broken ? { blank: true, odo: null, error: null } : checkOdo(v.odometer, c.lastKm, false);
    out.odoError = oc.error;
    if (!v.busId) { out.reason = say('ftNeedBus'); return out; }
    out.position = String(v.position == null ? '' : v.position).replace(/\s+/g, ' ').trim();
    if (!out.position) { out.reason = say('ftNeedPosition'); return out; }
    if (oc.error) { out.reason = oc.error; return out; }
    out.ok = true;
    out.odo = oc.odo;
    return out;
  }

  // Is a number already on the register for this kind? Said, not refused: two makers can print the same number.
  function serialTaken(components, kind, serial) {
    var want = String(serial || '').replace(/\s+/g, '').toLowerCase(), i;
    if (!want) return false;
    for (i = 0; i < (components || []).length; i++) {
      var c = components[i];
      if (c && !c._deleted && c.kind === kind && String(c.serial || '').replace(/\s+/g, '').toLowerCase() === want) return true;
    }
    return false;
  }

  function removeSheet(o) {
    var c = o.piece, bus = c.busId ? o.bmap[c.busId] : null;
    var last = busReading(bus, readingsByBus(o.fills));
    var brokenNote = bus && !asks(bus) ? refusalText(odo().mileage(bus, [])) : '';
    return '<div class="ft-sheet" data-sheet="remove" data-id="' + esc(c.id) + '"'
      + ' data-last="' + (last ? last.km : '') + '" data-last-at="' + (last && isNum(last.at) ? last.at : '') + '">'
      + '<p class="ft-fixed">' + draw(kindMark(c.kind), 20) + ' <b>' + esc(pieceLabel(c)) + '</b></p>'
      + '<p class="ft-age">' + esc(ageLine(c)) + '</p>'
      + odoBlock(hintOf(last), brokenNote, '')
      + saveBar('ftSaveRemove', say('ftActRemove')) + '</div>';
  }

  /* There is one send-out sheet and it is Passes' (UI 7): the same slip for all
   * four roles, the bus taken from the piece, no cost asked. This screen draws no
   * sheet of its own for it and no branch varies it by role. */
  function busOfPiece(c, buses) {
    var id = c.busId, h = c.history || [], i;
    for (i = h.length - 1; i >= 0 && !id; i--) if (h[i] && h[i].busId) id = h[i].busId;
    for (i = 0; i < (buses || []).length; i++) if (buses[i].id === id) return buses[i];
    return id ? { id: id, regNo: id } : null;
  }

  function sendSheet(o) {
    return root.Passes.issueSheet({ bus: o.bus || {}, pieces: [o.piece], card: null, piece: o.piece, role: o.role,
      me: o.me, onSaved: o.onSaved });
  }

  function returnSheet(o) {
    return root.Passes.returnSheet({ pass: o.pass || null, piece: o.piece, bus: o.bus || null,
      ageWords: ageLine(o.piece), me: o.me, onSaved: o.onSaved });
  }

  /* ====================================================================== *
   * THE WRITES. Each reads what it is about to change from IndexedDB, never
   * from S.cache (screens-assets.md section 1.8 (b)): `buses` is the most
   * clobbered record in the system and a component's `history` is a whole-record
   * array, so two people editing one piece lose each other's entries.
   * ====================================================================== */

  function mayWriteBus(role) { return can(role, BUS_ODO_CAP); }

  /* A fill. -> {ok:true, rec, busWritten} | {ok:false, reason, message}
   *   o {kind, edit?: record, vals: validateFill()'s answer, busId, pump, place, me}
   * One fuel (or def) row. For a diesel fill, and only then, `buses.odometer` and
   * `odometerAt` — and only when the entered reading is higher than the stored
   * one, read from the database immediately before the put. AdBlue is not a
   * mileage basis, so it does not get to move the odometer. */
  async function writeFill(o) {
    var D = db();
    var kind = o.kind === 'def' ? 'def' : 'fuel';
    var v = o.vals;
    var at = nowMs();
    var bus = await D.get('buses', o.busId);
    var odoValue = v.odo;

    if (!o.edit && bus && asks(bus) && odoValue !== null) {
      /* Re-checked against what is stored NOW, not what the sheet saw when it
       * opened: another phone may have logged a fill since. Never a lower
       * number, whatever the form said. */
      var all = await D.all('fuel');
      var last = lastReading(bus, all);
      var low = last ? odo().check(last.km, odoValue, at) : null;
      if (low) return { ok: false, reason: 'lower', message: odoSay('odoLower', low.params) };
    }

    var rec;
    if (o.edit) {
      rec = Object.assign({}, o.edit);
    } else {
      rec = { id: newId(kind === 'def' ? 'def-' : 'f-'), busId: o.busId, at: at, by: o.me && o.me.id ? o.me.id : null };
    }
    rec.litres = v.litres;
    rec.cost = v.cost;
    // 0 is the record's existing way of saying "no reading" (v1 writes it, odo.js
    // reads it as case 1). It is stored here and nowhere is it divided by.
    // Editing a fill whose bus has since been marked broken must not erase the
    // reading it already carries: the field was not offered, so it was not blank.
    if (!(o.edit && v.odoKeep)) rec.odometer = odoValue === null ? 0 : odoValue;
    if (kind === 'fuel') {
      rec.full = v.full === true;
      // A reading written into a fill Saathi Next marked "Odometer not working" (noKm, a field this screen does not show)
      // ends the mark. Kept under the reading, Next drew the fill with no km box and its next correction wrote 0 over it.
      if (o.edit && odoValue !== null) rec.noKm = false;
      var pump = String(o.pump == null ? '' : o.pump).replace(/\s+/g, ' ').trim();
      var place = String(o.place == null ? '' : o.place).trim().slice(0, 500);
      // Emptied on a correction, a pump or a place is written empty, not deleted: the server puts back every field a
      // write leaves out (sync_server.py _merge_stale_fields), so a deleted one came back on the next sync.
      if (pump) rec.pump = pump; else if (o.edit) rec.pump = '';
      if (place) rec.place = place; else if (o.edit) rec.place = '';
      // The position goes with the place: Next's form fills an empty Where from lat and lng, so a position left on the fill
      // put the place back with the next correction there. This form never shows one, so a fill that has a position and
      // no Where is one whose Where was emptied already.
      if (o.edit && !place) { rec.lat = null; rec.lng = null; }
      // `lat` and `lng` only when there is a position, as the old app writes them: a fill without one keeps the keys
      // it always had (round 8, item 5).
      else if (o.point && isNum(o.point.lat) && isNum(o.point.lng)) { rec.lat = o.point.lat; rec.lng = o.point.lng; }
    }
    await D.put(kind, rec);

    var busWritten = false;
    if (kind === 'fuel' && !o.edit && mayWriteBus(o.me && o.me.role) && (odoValue !== null || typeof o.mark === 'boolean')) {
      var fresh = await D.get('buses', o.busId);            // immediately before the put
      var changed = false;
      // Round 8, item 2: the tick marks the bus with the time, or clears both; an unchanged tick writes nothing.
      if (fresh && typeof o.mark === 'boolean' && (fresh.odoBroken === true) !== o.mark) {
        fresh.odoBroken = o.mark;
        fresh.odoBrokenAt = o.mark ? at : null;
        changed = true;
      }
      if (fresh && odoValue !== null && asks(fresh) && odoValue > (isReading(fresh.odometer) ? fresh.odometer : 0)) {
        fresh.odometer = odoValue;
        fresh.odometerAt = at;
        changed = true;
      }
      if (changed) {
        await D.put('buses', fresh);
        busWritten = true;
      }
    }
    return { ok: true, rec: rec, busWritten: busWritten };
  }

  /* The component writes. Each re-reads the piece, refuses when its state is no
   * longer one the action applies to, and rewrites exactly the fields the spec
   * lists plus one history entry. A fitting does not write `buses`: a tyre fit
   * must not be a path that clobbers an odometer. */
  async function loadPiece(id, allowed) {
    var c = await db().get('components', id);
    if (!c || allowed.indexOf(c.state) < 0) return null;
    return c;
  }

  /* THE OLD APP'S SHAPE for a piece made on fitting (app.js:5416-5427), with its life numbers for the kind
   * (COMP_KINDS, app.js:5079: a tyre is good for 60,000 km and 2 remoulds; a battery for 36 months and 2
   * reconditionings). One "Fitted" history entry; the server derives `refurbCount` from the history. */
  var NEW_KIND = { tyre: { name: 'ftRecTyre', lifeKm: 60000, maxRefurb: 2, lifeMonths: 0 },
                   battery: { name: 'ftRecBattery', lifeKm: 0, maxRefurb: 2, lifeMonths: 36 },
                   // Round 8, item 7: the old app's other four (COMP_KINDS: an alternator 5 rewinds, a starter 4
                   // repairs, an injector 3, any other 3; none counted in km or months).
                   alternator: { name: 'ftRecAlternator', lifeKm: 0, maxRefurb: 5, lifeMonths: 0 },
                   starter: { name: 'ftRecStarter', lifeKm: 0, maxRefurb: 4, lifeMonths: 0 },
                   injector: { name: 'ftRecInjector', lifeKm: 0, maxRefurb: 3, lifeMonths: 0 },
                   other: { name: 'ftRecOther', lifeKm: 0, maxRefurb: 3, lifeMonths: 0 } };

  function recordWord(id) { return WORDS[id].en; }

  // "Tyre FL", or the position alone when it already starts with the kind's name (posLabel, app.js:5104).
  function posLabel(name, pos) {
    if (!pos) return name;
    return String(pos).toLowerCase().indexOf(String(name).toLowerCase()) === 0 ? String(pos) : name + ' ' + pos;
  }

  function newPiece(kind, o, at, odoValue) {
    var k = NEW_KIND[kind] || NEW_KIND.tyre;
    var name = recordWord(k.name);
    return {
      id: 'cmp-' + at.toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36),
      kind: kind, label: posLabel(name, o.vals.position), serial: o.vals.serial,
      partId: null, partExtId: '', busId: o.busId, position: o.vals.position,
      state: 'in-service', installedAt: at, installedOdo: odoValue,
      lifeKm: k.lifeKm, maxRefurb: k.maxRefurb, lifeMonths: k.lifeMonths, refurbCount: 0,
      cost: Number(o.cost) > 0 ? Math.round(Number(o.cost)) : 0,
      // A warranty for a battery on the fit sheets, and for any kind on "Add a piece" (the old app's add sheet).
      boughtAt: at, warrantyMonths: (kind === 'battery' || o.anyWarranty) && Number(o.warranty) > 0 ? Math.round(Number(o.warranty)) : 0,
      history: [{ type: 'install', at: at, odo: odoValue, busId: o.busId, position: o.vals.position, note: recordWord('ftRecFitted') }],
      createdAt: at, updatedAt: at
    };
  }

  /* FITTED AT THE BUS'S OWN READING when none is typed (round 3, returned: audit point 3), as the old app fits a piece
   * (saveFitTyres, app.js:5407: `odo = bus ? (bus.odometer || 0) : 0`); 0 only when the bus has none. It wrote 0, which
   * this app reads as "not known" and the old app -- live beside it -- reads as a reading: a tyre fitted that morning
   * on a bus at 3,62,063 km showed there as "100% worn, 0 km left". A reading that was typed is kept as typed. */
  async function fitOdo(o) {
    if (o.vals.odo !== null && o.vals.odo !== undefined) return o.vals.odo;
    var bus = null;
    try { bus = await db().get('buses', o.busId); } catch (e) { bus = null; }
    var n = bus ? Number(bus.odometer) : 0;
    return isFinite(n) && n > 0 ? Math.round(n) : 0;
  }

  async function writeFit(o) {
    var odoValue = await fitOdo(o);
    if (o.pieceId === NEW_PIECE) {
      var made = newPiece(o.kind, o, nowMs(), odoValue);
      await db().put('components', made);
      return { ok: true, rec: made };
    }
    var c = await loadPiece(o.pieceId, ['removed', 'refurbished']);
    if (!c) return { ok: false, reason: 'changed', message: say('ftChanged') };
    var at = nowMs();
    var next = Object.assign({}, c, {
      busId: o.busId, position: o.vals.position, state: 'in-service', installedAt: at, installedOdo: odoValue,
      history: (c.history || []).concat([{ type: 'install', at: at, odo: odoValue, busId: o.busId, position: o.vals.position }])
    });
    await db().put('components', next);
    return { ok: true, rec: next };
  }

  async function writeRemove(o) {
    var c = await loadPiece(o.pieceId, ['in-service']);
    if (!c) return { ok: false, reason: 'changed', message: say('ftChanged') };
    var at = nowMs();
    var odoValue = o.vals.odo === null ? 0 : o.vals.odo;
    var next = Object.assign({}, c, {
      state: 'removed', busId: null,
      history: (c.history || []).concat([{ type: 'remove', at: at, odo: odoValue, busId: c.busId, position: c.position }])
    });
    await db().put('components', next);
    return { ok: true, rec: next };
  }

  /* SEVERAL AT ONCE, ONE TRANSACTION (round 8, item 6). Every piece coming off is read again first, and one that is no
   * longer in service on this bus stops the whole save: nothing is written. Each new piece is newPiece's (the old app's
   * shape) with `replacedId` / `replacedSerial` and "Fitted, replacing {number}"; each piece coming off goes to the
   * store as Remove leaves it (`state: 'removed'`, `busId: null`, a remove entry) with `replacedById` and the note
   * "Replaced by {number}" (saveFitTyres). A typed old number touches no record. */
  async function writeFitMany(o) {
    var at = nowMs(), i, olds = {};
    for (i = 0; i < o.rows.length; i++) {
      var id = o.rows[i].oldId;
      if (!id) continue;
      var got = await loadPiece(id, ['in-service']);
      if (!got || String(got.busId) !== String(o.busId) || (got.kind || 'other') !== o.kind) {
        return { ok: false, reason: 'changed', message: say('ftChanged') };
      }
      olds[id] = got;
    }
    var odoValue = await fitOdo({ vals: { odo: o.odo }, busId: o.busId });
    var entries = [], fitted = 0, stored = 0;
    for (i = 0; i < o.rows.length; i++) {
      var r = o.rows[i];
      var made = newPiece(o.kind, { vals: { serial: r.serial, position: r.position }, busId: o.busId,
                                    cost: r.cost, warranty: r.warranty }, at, odoValue);
      made.id = 'cmp-' + at.toString(36) + '-' + i + '-' + Math.floor(Math.random() * 1e6).toString(36);
      var old = r.oldId ? olds[r.oldId] : null;
      var oldLabel = old ? String(old.serial || old.label || old.id) : r.oldTyped;
      if (old) made.replacedId = old.id;
      if (oldLabel) {
        made.replacedSerial = oldLabel;
        made.history[0].note = recordWord('ftRecFittedFor').replace('{old}', oldLabel);
      }
      entries.push({ store: 'components', obj: made });
      fitted++;
      if (old) {
        entries.push({ store: 'components', obj: Object.assign({}, old, {
          state: 'removed', busId: null, replacedById: made.id,
          history: (old.history || []).concat([{ type: 'remove', at: at, odo: odoValue, busId: old.busId, position: old.position,
                                                 note: recordWord('ftRecReplacedBy').replace('{new}', made.serial) }])
        }) });
        stored++;
      }
    }
    var d = db();
    if (typeof d.putMany === 'function') await d.putMany(entries);
    else for (i = 0; i < entries.length; i++) await d.put(entries[i].store, entries[i].obj);
    return { ok: true, fitted: fitted, stored: stored, recs: entries.map(function (e) { return e.obj; }) };
  }

  /* A NEW PIECE OF ANY KIND (round 8, item 7; the old app's saveComponent): fitted now, with "Added & fitted", or kept
   * in the store, `state: 'removed'` with no bus and "Added to store", exactly as the old app writes it. */
  async function writeAddPiece(o) {
    var at = nowMs(), toBus = o.where === 'bus';
    var odoValue = toBus ? await fitOdo({ vals: { odo: o.odo }, busId: o.busId }) : 0;
    var made = newPiece(o.kind, { vals: { serial: o.serial, position: toBus ? o.position : '' }, busId: toBus ? o.busId : null,
                                  cost: o.cost, warranty: o.warranty, anyWarranty: true }, at, odoValue);
    if (toBus) {
      made.history[0].note = recordWord('ftRecAddedFitted');
    } else {
      made.state = 'removed'; made.position = ''; made.installedAt = null; made.installedOdo = 0;
      made.history = [{ type: 'install', at: at, note: recordWord('ftRecAddedStore') }];
    }
    await db().put('components', made);
    return { ok: true, rec: made };
  }

  // Scrap (the old app's scrapComp): off any bus, end of life, and a history line. Not from a vendor (pieceRow).
  async function writeScrap(id) {
    var c = await loadPiece(id, ['in-service', 'removed', 'refurbished']);
    if (!c) return { ok: false, reason: 'changed', message: say('ftChanged') };
    var at = nowMs();
    var next = Object.assign({}, c, { state: 'scrapped', busId: null, position: '',
      history: (c.history || []).concat([{ type: 'scrap', at: at, note: recordWord('ftRecScrapped') }]) });
    await db().put('components', next);
    return { ok: true, rec: next };
  }

  /* ====================================================================== *
   * THE WIRING. Nothing below is reached by render().
   * ====================================================================== */

  var bound = false;
  var watching = false;
  var loading = false;

  function reload() {
    failed = false;
    return loadStores();
  }

  function loadStores() {
    var c = cache();
    if (loading || !c || typeof c.load !== 'function') return null;
    loading = true;
    return c.load(STORES).then(function () {
      loading = false;
      failed = false;
      if (c.landed) c.landed(redraw); else redraw();
    }, function () {
      loading = false;
      failed = true;
      if (c.landed) c.landed(redraw); else redraw();
    });
  }

  function redraw() {
    var r = router(), sh = shell();
    var cur = r && r.current ? r.current() : null;
    if (!cur || cur.id !== ID || !sh || typeof sh.mount !== 'function') return;
    sh.mount(ID, cur.params);
    openPending();
  }

  function onRoute(cur) {
    if (!cur || cur.id !== ID) return;
    loadStores();
  }

  function mount() {
    var d = doc();
    if (d && typeof d.addEventListener === 'function' && !bound) {
      bound = true;
      d.addEventListener('click', onClick);
      /* `input` keeps Save and the odometer message honest while a thumb is still
       * on the box; `change` is the belt-and-braces half for a radio or a select.
       * Neither reads [data-act] or [data-nav], so neither can move the route. */
      d.addEventListener('input', onField);
      d.addEventListener('change', onField);
    }
    var rt = router();
    if (!watching && rt && typeof rt.onChange === 'function') {
      watching = true;
      rt.onChange(onRoute);
    }
    visits++;
    loadStores();
    return true;
  }

  /* The other half of `mount()`, and INTEGRATION-NOTES 17's step 2. `Shell.mount`
   * calls it when it mounts a different screen, so what `mount()` added comes
   * off exactly when this screen stops being the one on the page.
   *
   * It removes the SAME function references `mount()` registered — every handler
   * here is a named module-level function for that reason: `removeEventListener`
   * matches on identity, and a fresh closure per mount would remove nothing
   * while looking exactly like this. The flag goes back with them, or the screen
   * would never re-arm. */
  function unmount() {
    var d = doc();
    if (bound && d && typeof d.removeEventListener === 'function') {
      d.removeEventListener('click', onClick);
      d.removeEventListener('input', onField);
      d.removeEventListener('change', onField);
    }
    bound = false;
    /* `watching` stays set and the route subscription stays on, for the reason
     * `attention.js`'s unmount gives: `Router.onChange` has no counterpart and
     * `onRoute` returns on any route that is not this one. Clearing the flag
     * without removing the listener is what would stack a second one. */
    return true;
  }

  function me() {
    var s = state();
    return s && s.user ? s.user : null;
  }

  function dataNow() {
    var s = state();
    return (s && s.cache) || {};
  }

  function onClick(ev) {
    var t = ev && ev.target;
    if (!t || typeof t.closest !== 'function') return;

    /* FIRST, and before anything reads [data-act] or [data-nav]. A count field
     * that navigated away when tapped shipped once (predeploy-gate.sh:508-511).
     * Tapping a litres, rupees or odometer field puts the caret in it and does
     * nothing else; the order of these two lines IS the fix. */
    if (t.closest(FIELDS)) return;

    var el = t.closest('[data-act]');
    if (!el) return;
    var act = el.getAttribute('data-act');
    if (act.indexOf('ft') !== 0) return;               // another screen's control
    if (el.getAttribute('aria-disabled') === 'true') return;
    if (ev.preventDefault) ev.preventDefault();

    if (act === 'ftTab') { tab(el.getAttribute('data-tab')); redraw(); return; }
    if (act === 'ftPiecesMore') { morePieces(); repaintPieces(); return; }
    if (act === 'ftFillsMore') { moreFills(); repaintFills(); return; }
    if (act === 'ftPassesMore') { morePasses(); repaintPasses(); return; }
    if (act === 'ftPass') {
      if (root.Passes && typeof root.Passes.openPass === 'function') root.Passes.openPass(el.getAttribute('data-pass'), { onSaved: refresh });
      return;
    }
    if (act === 'ftOpenBus') {
      var r = router();
      if (r && typeof r.go === 'function') r.go('buses', { busId: el.getAttribute('data-bus') });
      return;
    }
    if (act === 'ftLog') return openFill(el.getAttribute('data-kind'), null);
    if (act === 'ftEditFill') return openFill(null, { store: el.getAttribute('data-store'), id: el.getAttribute('data-id') });
    if (act === 'ftFit') return openFit(el.getAttribute('data-kind'), el.getAttribute('data-id'));
    if (act === 'ftFitMany') return openFitMany(el.getAttribute('data-kind'));
    if (act === 'ftAddRow') return addFitRow();
    if (act === 'ftDropRow') return dropFitRow(el);
    if (act === 'ftSaveFitMany') return saveFitMany(el);
    if (act === 'ftAddPiece') return openAddPiece();
    if (act === 'ftSaveAdd') return saveAddPiece(el);
    if (act === 'ftScrap') return openScrap(el.getAttribute('data-id'));
    if (act === 'ftRemove') return openRemove(el.getAttribute('data-id'));
    if (act === 'ftSend') return openSend(el.getAttribute('data-id'));
    if (act === 'ftReturn') return openReturn(el.getAttribute('data-id'));
    if (act === 'ftHere') return takeHere();
    if (act === 'ftSaveFill') return saveFill(el);
    if (act === 'ftSaveFit') return saveFit(el);
    if (act === 'ftSaveRemove') return saveRemove(el);
  }

  function onField(ev) {
    var t = ev && ev.target;
    if (!t || typeof t.closest !== 'function') return;
    if (t.getAttribute && t.getAttribute('data-ft-fillfind') !== null) { if (ev.type === 'input') { setFillQuery(t.value); repaintFills(); } return; }
    if (t.getAttribute && t.getAttribute('data-ft-piecefind') !== null) { if (ev.type === 'input') { setPieceQuery(t.value); repaintPieces(); } return; }
    if (t.getAttribute && t.getAttribute('data-ft-passfind') !== null) { if (ev.type === 'input') { setPassQuery(t.value); repaintPasses(); } return; }
    if (t.closest('.ft-find')) { findBus(t); return; }
    if (t.closest('.ft-sheet')) recheck();
  }

  /* Case-insensitive substring; `hidden` rather than a class so a filtered row is
   * out of the accessibility tree as well as off the screen. Never removes the
   * radio that is already chosen. */
  function findBus(input) {
    var sheet = input.closest('.ft-sheet');
    if (!sheet || !sheet.querySelectorAll) return;
    var q = String(input.value == null ? '' : input.value).toLowerCase().trim();
    var rows = sheet.querySelectorAll('.ft-pick'), i;
    for (i = 0; i < rows.length; i++) {
      rows[i].hidden = q ? String(rows[i].textContent || '').toLowerCase().indexOf(q) < 0 : false;
    }
  }

  /* ---- reading a sheet ------------------------------------------------------ */

  function sheetEl() {
    var d = doc();
    return d && d.querySelector ? d.querySelector('.ft-sheet') : null;
  }

  function fieldOf(sheet, name) { return sheet.querySelector('[data-field="' + name + '"]'); }

  function readSheet(sheet) {
    var out = {}, nodes = sheet.querySelectorAll ? sheet.querySelectorAll('[data-field]') : [], i;
    for (i = 0; i < nodes.length; i++) out[nodes[i].getAttribute('data-field')] = nodes[i].value;
    var picked = sheet.querySelector('.ft-bus-r:checked');
    if (picked) {
      out.busId = picked.value;
      out.last = picked.getAttribute('data-last');
      out.lastAt = picked.getAttribute('data-last-at');
      out.hint = picked.getAttribute('data-hint');
      out.broken = picked.getAttribute('data-broken');
      var fk = picked.getAttribute('data-fill-km'), us = picked.getAttribute('data-usual');
      out.panel = { km: fk ? Number(fk) : null,
                    at: picked.getAttribute('data-fill-at') ? Number(picked.getAttribute('data-fill-at')) : null,
                    litres: picked.getAttribute('data-fill-litres') ? Number(picked.getAttribute('data-fill-litres')) : null,
                    pump: picked.getAttribute('data-fill-pump') || '', usual: us ? Number(us) : null };
    } else if (out.busId !== undefined) {
      var hid = fieldOf(sheet, 'busId');
      out.last = hid ? hid.getAttribute('data-last') : '';
      out.lastAt = hid ? hid.getAttribute('data-last-at') : '';
    }
    return out;
  }

  function lastKmOf(text) {
    var n = parseWhole(text);
    return n !== null && isReading(n) ? n : null;
  }

  function setText(el, text) { if (el) el.textContent = text; }

  /* Re-decide the open sheet from what is in it: the odometer hint and error, the
   * broken-instrument swap, and whether Save may be pressed, with the reason in
   * words. A write in flight (data-busy) is left alone. */
  function recheck() {
    var sheet = sheetEl();
    if (!sheet) return;
    var kind = sheet.getAttribute('data-sheet');
    var vals = readSheet(sheet);
    var btn = sheet.querySelector('.ft-save-b'), why = sheet.querySelector('[data-why]');
    var result;
    var brokenNow = !!vals.broken;

    if (kind === 'fill' || kind === 'fit' || kind === 'fitmany' || kind === 'addpiece') {
      var block = sheet.querySelector('[data-odo]'), note = sheet.querySelector('[data-broken-note]');
      if (!sheet.getAttribute('data-edit')) {
        // Round 8, item 2: a new bus chosen puts its mark on the tick; the tick then decides the swap.
        var tick = sheet.querySelector('[data-odo-tick]'), tickRow = sheet.querySelector('[data-odo-tick-row]');
        var ask = sheet.querySelector('[data-odo-ask]');
        if (tick && String(vals.busId || '') !== String(sheet.__odoBus || '')) { sheet.__odoBus = vals.busId || ''; tick.checked = !!vals.broken; }
        if (tickRow) tickRow.hidden = !vals.busId;
        if (ask) ask.hidden = !vals.busId || !!vals.broken;
        var askClear = sheet.querySelector('[data-odo-ask-clear]');
        if (askClear) askClear.hidden = !vals.busId || !vals.broken;
        if (tick) brokenNow = !!tick.checked;
        if (block) block.hidden = brokenNow;
        if (note) note.hidden = !brokenNow;
        setText(sheet.querySelector('[data-broken-text]'), tick && tick.checked && !vals.broken ? say('ftOdoMarkedOff') : (vals.broken || ''));
        setText(sheet.querySelector('[data-odo] [data-hint]'), vals.hint || '');
      } else {
        brokenNow = !!(note && !note.hidden);
      }
      var pnl = sheet.querySelector('[data-panel]');
      if (pnl) pnl.innerHTML = vals.panel && !brokenNow ? panelHtml(vals.panel, parseWhole(vals.odometer), parseDecimal(vals.litres)) : '';
    }

    if (kind === 'fill') {
      result = validateFill({
        kind: sheet.getAttribute('data-kind'), busId: vals.busId, litres: vals.litres, cost: vals.cost,
        odometer: vals.odometer, full: vals.full
      }, { lastKm: lastKmOf(vals.last), broken: brokenNow, edit: !!sheet.getAttribute('data-edit') });
    } else if (kind === 'fit') {
      var nb = sheet.querySelector('[data-newpiece]');
      if (nb) nb.hidden = vals.pieceId !== NEW_PIECE;
      var tw = sheet.querySelector('[data-serial-twice]');
      if (tw) {
        var fk = sheet.getAttribute('data-kind');
        var twice = vals.pieceId === NEW_PIECE && serialTaken(dataNow().components || [], fk, vals.serial);
        tw.hidden = !twice;
        setText(tw, twice ? say(fk === 'battery' ? 'ftSerialTwiceBattery' : 'ftSerialTwiceTyre') : '');
      }
      result = validateFit({ pieceId: vals.pieceId, busId: vals.busId, position: vals.position, odometer: vals.odometer,
                             serial: vals.serial },
        { lastKm: lastKmOf(vals.last), broken: brokenNow });
    } else if (kind === 'remove') {
      result = validateRemove({ odometer: vals.odometer }, { lastKm: lastKmOf(sheet.getAttribute('data-last')), broken: brokenNow });
    } else if (kind === 'fitmany') {
      result = recheckFitMany(sheet, vals, brokenNow);
    } else if (kind === 'addpiece') {
      result = recheckAddPiece(sheet, vals, brokenNow);
    } else return;

    var odoIn = fieldOf(sheet, 'odometer'), err = sheet.querySelector('[data-err]');
    if (odoIn) {
      odoIn.setAttribute('aria-invalid', result.odoError ? 'true' : 'false');
      if (err) { err.hidden = !result.odoError; setText(err, result.odoError || ''); }
    }
    if (!btn || btn.getAttribute('data-busy') === 'yes') return;
    if (result.ok) { btn.removeAttribute('aria-disabled'); setText(why, ''); }
    else { btn.setAttribute('aria-disabled', 'true'); setText(why, result.reason); }
  }

  /* ---- opening ---------------------------------------------------------------- */

  function openSheet(title, html) {
    var V = ov();
    if (!V || typeof V.openSheet !== 'function') return;
    V.openSheet(title, html);
  }

  function openFill(kind, edit) {
    var c = dataNow();
    var buses = live(c.buses || []), fills = live(c.fuel || []);
    if (edit) {
      var rec = null, rows = live(c[edit.store] || []), i;
      for (i = 0; i < rows.length; i++) if (rows[i].id === edit.id) rec = rows[i];
      if (!rec) return;
      var bus = null;
      for (i = 0; i < buses.length; i++) if (buses[i].id === rec.busId) bus = buses[i];
      openSheet(say('ftSheetEdit'), fillSheet({ kind: edit.store === 'def' ? 'def' : 'fuel',
        edit: { rec: rec, store: edit.store, bus: bus }, fills: fills }));
    } else {
      openSheet(say(kind === 'def' ? 'ftLogDef' : 'ftLogDiesel'),
        fillSheet({ kind: kind, buses: buses, fills: fills, meId: me() ? me().id : null,
                    mayMark: kind === 'fuel' && !!me() && mayWriteBus(me().role) }));
    }
    recheck();
  }

  function openFit(kind, pieceId) {
    var c = dataNow();
    var fits = { tyre: 'ftFitTyre', battery: 'ftFitBattery' };
    // One named piece's own Fit is "Fit"; "Fit tyres to a bus" is the several-at-once sheet's (round 8).
    openSheet(say(pieceId ? 'ftActFit' : (fits[kind] || 'ftActFit')), fitSheet({
      kind: kind, pieceId: pieceId || null, components: c.components || [],
      buses: live(c.buses || []), fills: live(c.fuel || []), meId: me() ? me().id : null }));
    recheck();
  }

  function openFitMany(kind) {
    var c = dataNow(), k = kind === 'battery' ? 'battery' : 'tyre';
    openSheet(say(k === 'battery' ? 'ftFitBattery' : 'ftFitTyre'), fitManySheet({
      kind: k, components: live(c.components || []), busId: null,
      buses: live(c.buses || []), fills: live(c.fuel || []), meId: me() ? me().id : null }));
    recheck();
  }

  function openAddPiece() {
    var c = dataNow();
    openSheet(say('ftAddPiece'), addPieceSheet({ buses: live(c.buses || []), fills: live(c.fuel || []), meId: me() ? me().id : null }));
    recheck();
  }

  function renumberRows(sheet) {
    var kind = sheet.getAttribute('data-kind'), rows = sheet.querySelectorAll('[data-fit-row]'), i;
    for (i = 0; i < rows.length; i++) setText(rows[i].querySelector('[data-row-title]'), sayN(kind === 'battery' ? 'ftRowBattery' : 'ftRowTyre', i + 1));
    var add = sheet.querySelector('[data-act="ftAddRow"]');
    if (add) add.hidden = rows.length >= FIT_ROWS_MAX;
  }

  function addFitRow() {
    var sheet = sheetEl();
    if (!sheet || sheet.getAttribute('data-sheet') !== 'fitmany') return;
    var box = sheet.querySelector('[data-fit-rows]');
    var n = box ? box.querySelectorAll('[data-fit-row]').length : 0;
    if (!box || n >= FIT_ROWS_MAX) return;
    box.insertAdjacentHTML('beforeend', fitRow(sheet.getAttribute('data-kind'), n + 1,
      { busId: readSheet(sheet).busId || null, components: live(dataNow().components || []) }));
    renumberRows(sheet);
    recheck();
  }

  function dropFitRow(el) {
    var sheet = sheetEl(), row = el && el.closest ? el.closest('[data-fit-row]') : null;
    if (!sheet || !row || !row.parentNode) return;
    row.parentNode.removeChild(row);
    renumberRows(sheet);
    recheck();
  }

  /* The several-at-once sheet's live part: a new bus redraws each row's "coming off" list for it (a piece not on it goes
   * back to "none"; what was typed stays); "Not tracked" opens the typed box; a piece chosen to come off fills an empty
   * position with its own, once per choice; a number on the register already is said. Then validateFitMany. */
  function recheckFitMany(sheet, vals, brokenNow) {
    var kind = sheet.getAttribute('data-kind'), comps = live(dataNow().components || []);
    var rows = readRows(sheet), i;
    if (String(vals.busId || '') !== String(sheet.__fitBus || '')) {
      sheet.__fitBus = vals.busId || '';
      for (i = 0; i < rows.length; i++) {
        var sel = rows[i].el.querySelector('[data-row-field="old"]');
        if (sel) { sel.innerHTML = oldOptions(kind, vals.busId, comps, rows[i].old); rows[i].old = sel.value; }
      }
    }
    var onBus = {}, list = onBusOf(kind, vals.busId, comps);
    for (i = 0; i < list.length; i++) onBus[list[i].id] = list[i];
    for (i = 0; i < rows.length; i++) {
      var r = rows[i], el = r.el;
      var typedBox = el.querySelector('[data-row-oldtyped]');
      if (typedBox) typedBox.hidden = r.old !== OLD_OTHER;
      /* The position follows the piece chosen to come off while the position is the one this filled in (or empty):
       * a keyboard passes through other pieces on its way to the one it wants (a select's type-ahead), and a person
       * may change their mind. A position typed by hand is never overwritten. */
      if (r.old !== el.__old) {
        el.__old = r.old;
        var piece = onBus[r.old], pos = el.querySelector('[data-row-field="position"]');
        var typed = pos ? String(pos.value || '').trim() : '';
        if (pos && (typed === '' || typed === el.__autoPos)) {
          var next = piece && piece.position ? String(piece.position) : '';
          pos.value = next; r.position = next; el.__autoPos = next;
        }
      }
      var tw = el.querySelector('[data-row-twice]');
      if (tw) {
        var twice = serialTaken(comps, kind, r.serial);
        tw.hidden = !twice;
        setText(tw, twice ? say(kind === 'battery' ? 'ftSerialTwiceBattery' : 'ftSerialTwiceTyre') : '');
      }
    }
    return validateFitMany({ kind: kind, busId: vals.busId, odometer: vals.odometer, rows: rows },
                           { lastKm: lastKmOf(vals.last), broken: brokenNow, onBus: onBus });
  }

  function recheckAddPiece(sheet, vals, brokenNow) {
    var busBox = sheet.querySelector('[data-add-bus]');
    if (busBox) busBox.hidden = vals.where !== 'bus';
    var pos = fieldOf(sheet, 'position');
    if (pos) { if (POSITIONS[vals.kind]) pos.setAttribute('list', 'ft-pos-' + vals.kind); else pos.removeAttribute('list'); }
    var tw = sheet.querySelector('[data-serial-twice]');
    if (tw) {
      var twice = !!vals.kind && serialTaken(dataNow().components || [], vals.kind, vals.serial);
      tw.hidden = !twice;
      setText(tw, twice ? say(vals.kind === 'battery' ? 'ftSerialTwiceBattery' : vals.kind === 'tyre' ? 'ftSerialTwiceTyre' : 'ftSerialTwiceAny') : '');
    }
    return validateAddPiece({ kind: vals.kind, serial: vals.serial, where: vals.where, busId: vals.busId,
                              position: vals.position, odometer: vals.odometer },
                            { lastKm: lastKmOf(vals.last), broken: brokenNow });
  }

  async function saveFitMany(btn) {
    var sheet = sheetEl();
    if (!sheet) return;
    var vals = readSheet(sheet), kind = sheet.getAttribute('data-kind'), bat = kind === 'battery';
    var v = recheckFitMany(sheet, vals, !!vals.broken);
    if (!v.ok) { recheck(); return; }
    if (!vals.broken && !(await farOk(sheet, v.odo, lastKmOf(vals.last), lastAtOf(vals.lastAt)))) return;
    busy(btn, true);
    var res;
    try { res = await writeFitMany({ kind: kind, busId: vals.busId, odo: v.odo, rows: v.rows }); } catch (e) {
      busy(btn, false, say('ftActFit'));
      toast(say('ftSaveLost'), 'bad');
      return;
    }
    if (!res.ok) { busy(btn, false, say('ftActFit')); toast(res.message, 'bad'); finished(); return; }
    toast(sayN(bat ? 'ftFittedBatteries' : 'ftFittedTyres', res.fitted)
      + (res.stored ? ' · ' + sayN(bat ? 'ftStoredBatteries' : 'ftStoredTyres', res.stored) : ''));
    if (offlineNow()) toast(say('ftNotSent'), 'warn');
    finished();
  }

  async function saveAddPiece(btn) {
    var sheet = sheetEl();
    if (!sheet) return;
    var vals = readSheet(sheet);
    var v = recheckAddPiece(sheet, vals, !!vals.broken);
    if (!v.ok) { recheck(); return; }
    if (!vals.broken && vals.where === 'bus' && !(await farOk(sheet, v.odo, lastKmOf(vals.last), lastAtOf(vals.lastAt)))) return;
    busy(btn, true);
    var res;
    try {
      res = await writeAddPiece({ kind: vals.kind, serial: v.serial, where: vals.where, busId: vals.busId,
                                  position: v.position, odo: v.odo, cost: vals.cost, warranty: vals.warranty });
    } catch (e) {
      busy(btn, false, say('ftAddPiece'));
      toast(say('ftSaveLost'), 'bad');
      return;
    }
    toast(say('ftPieceAdded'));
    if (offlineNow()) toast(say('ftNotSent'), 'warn');
    finished();
  }

  function openScrap(id) {
    var c = pieceById(id), V = ov();
    if (!c || c.state === 'scrapped' || c.state === 'sent-out' || !V || typeof V.confirmDialog !== 'function') return;
    var reg = c.state === 'in-service' && c.busId ? regOf(busesById(live(dataNow().buses || [])), c.busId) : '';
    V.confirmDialog(say('ftScrapAsk') + (reg ? ' ' + say('ftScrapOffBus', { reg: reg }) : ''),
                    { title: say('ftActScrap'), yes: say('ftActScrap'), danger: true })
      .then(function (yes) {
        if (!yes) return null;
        return writeScrap(id).then(function (res) {
          if (!res.ok) toast(res.message, 'bad');
          else { toast(say('ftScrapDone')); if (offlineNow()) toast(say('ftNotSent'), 'warn'); }
          finished();
        }, function () { toast(say('ftSaveLost'), 'bad'); });
      });
  }

  function pieceById(id) {
    var rows = live(dataNow().components || []), i;
    for (i = 0; i < rows.length; i++) if (rows[i].id === id) return rows[i];
    return null;
  }

  function openRemove(id) {
    var p = pieceById(id), c = dataNow();
    if (!p) return;
    openSheet(say('ftActRemove'), removeSheet({ piece: p, bmap: busesById(live(c.buses || [])), fills: live(c.fuel || []) }));
    recheck();
  }

  function openSend(id) {
    var p = pieceById(id), u = me(), c = dataNow();
    if (!p) return;
    openSheet(say('ftActSend'), sendSheet({ piece: p, bus: busOfPiece(p, live(c.buses || [])),
      role: u ? u.role : null, me: u, onSaved: refresh }));
  }

  function openReturn(id) {
    var p = pieceById(id), u = me(), c = dataNow();
    if (!p) return;
    var pass = openPassOf(p, live(c.gatepasses || []));
    openSheet(say('ftActReturn'), returnSheet({ piece: p, pass: pass, bus: busOfPiece(p, live(c.buses || [])),
      me: u, onSaved: refresh }));
  }

  /* The Passes sheets close themselves (or turn into the slip); this screen only
   * has to read the pieces again once a write has landed. */
  function refresh() {
    var cc = cache();
    if (cc && typeof cc.load === 'function') {
      var pr = cc.load(STORES);
      if (pr && typeof pr.then === 'function') pr.then(redraw, redraw);
    }
  }

  /* ---- saving ----------------------------------------------------------------- */

  /* A write in flight: aria-disabled, and the label says what is happening — the
   * one legitimate use of aria-disabled in this app (foundation section 4 item 4).
   * `data-busy` stops recheck() from re-enabling the button underneath it. */
  function busy(btn, on, label) {
    if (on) {
      btn.setAttribute('aria-disabled', 'true');
      btn.setAttribute('data-busy', 'yes');
      btn.setAttribute('data-label', btn.textContent || '');
      setText(btn, say('ftSaving'));
    } else {
      btn.removeAttribute('data-busy');
      btn.removeAttribute('aria-disabled');
      setText(btn, label);
    }
  }

  function toast(text, kind) {
    var V = ov();
    if (V && typeof V.toast === 'function') V.toast(text, { kind: kind || 'ok' });
  }

  function finished() {
    var V = ov();
    if (V && typeof V.closeSheet === 'function') V.closeSheet();
    var c = cache();
    if (c && typeof c.load === 'function') {
      var p = c.load(STORES);
      if (p && typeof p.then === 'function') p.then(redraw, redraw);
    }
  }

  function offlineNow() {
    var nav = root.navigator;
    return !!(nav && nav.onLine === false);
  }

  /* ROUND 9, item 8: a reading far above the last one is asked about once, before anything is written, in Odo's words
   * (Odo.far: more than 1,600 km for each day since the last reading). -> true to go on. "Change it" writes nothing
   * and puts the cursor back in the reading. Asked against the last reading the sheet already holds for "lower", so
   * the two never disagree on one sheet. The write's own re-check stays the "lower" one: a question needs a person. */
  function lastAtOf(text) { var n = Number(text); return text != null && text !== '' && isNum(n) ? n : null; }
  async function farOk(sheet, km, lastKm, lastAt) {
    var O = odo();
    if (!O || typeof O.far !== 'function' || km == null) return true;
    var f = O.far(lastKm, lastAt, km, nowMs());
    if (!f) return true;
    var V = root.V2;
    if (!V || typeof V.confirmDialog !== 'function') return false;
    // "Change it" puts the cursor back in the reading: the question gives it there as it closes (focusOnNo).
    var inp = sheet && sheet.querySelector ? sheet.querySelector('[data-field="odometer"]') : null;
    var yes = await V.confirmDialog(O.farText(f), { yes: O.farWord('odoFarYes'), no: O.farWord('odoFarNo'), focusOnNo: inp });
    return !!yes;
  }

  async function saveFill(btn) {
    var sheet = sheetEl();
    if (!sheet) return;
    var kind = sheet.getAttribute('data-kind');
    var edit = sheet.getAttribute('data-edit');
    var vals = readSheet(sheet);
    var broken = !!vals.broken || (edit && sheet.querySelector('[data-broken-note]') && !sheet.querySelector('[data-broken-note]').hidden);
    var tick = edit ? null : sheet.querySelector('[data-odo-tick]');
    if (tick) broken = !!tick.checked;                       // round 8, item 2: the tick, for a login that writes a bus
    var v = validateFill({ kind: kind, busId: vals.busId, litres: vals.litres, cost: vals.cost,
      odometer: vals.odometer, full: vals.full }, { lastKm: lastKmOf(vals.last), broken: !!broken, edit: !!edit });
    if (!v.ok) { recheck(); return; }
    if (!edit && !broken && !(await farOk(sheet, v.odo, lastKmOf(vals.last), lastAtOf(vals.lastAt)))) return;
    busy(btn, true);
    var u = me(), res;
    try {
      var existing = null;
      if (edit) {
        existing = await db().get(sheet.getAttribute('data-store'), edit);
        if (!existing) throw new Error('gone');
      }
      // The position (round 8, item 5): a map link or "lat, lng" typed or pasted in Where, else what "Use my
      // location" took for this sheet; none, no position.
      var point = kind === 'fuel' ? (parseLatLng(vals.place) || sheet.__here || null) : null;
      res = await writeFill({ kind: kind, edit: existing, vals: v, busId: vals.busId, pump: vals.pump, place: vals.place, me: u,
                              mark: tick ? !!tick.checked : undefined, point: point });
    } catch (e) {
      busy(btn, false, say('ftSave'));
      toast(say('ftSaveLost'), 'bad');
      return;
    }
    if (!res.ok) {
      busy(btn, false, say('ftSave'));
      toast(res.message, 'bad');
      recheck();
      return;
    }
    toast(u && can(u.role, EDIT_FILL_CAP) ? say('ftSavedManager') : say('ftSavedStaff'));
    if (offlineNow()) toast(say('ftNotSent'), 'warn');
    finished();
  }

  async function saveFit(btn) {
    var sheet = sheetEl();
    if (!sheet) return;
    var vals = readSheet(sheet);
    var v = validateFit({ pieceId: vals.pieceId, busId: vals.busId, position: vals.position, odometer: vals.odometer,
                          serial: vals.serial },
      { lastKm: lastKmOf(vals.last), broken: !!vals.broken });
    if (!v.ok) { recheck(); return; }
    if (!vals.broken && !(await farOk(sheet, v.odo, lastKmOf(vals.last), lastAtOf(vals.lastAt)))) return;
    busy(btn, true);
    var res;
    try {
      res = await writeFit({ pieceId: vals.pieceId, busId: vals.busId, vals: v, kind: sheet.getAttribute('data-kind'),
                             cost: vals.cost, warranty: vals.warranty });
    } catch (e) {
      busy(btn, false, say('ftActFit'));
      toast(say('ftSaveLost'), 'bad');
      return;
    }
    if (!res.ok) { busy(btn, false, say('ftActFit')); toast(res.message, 'bad'); finished(); return; }
    toast(say('ftFitDone'));
    if (offlineNow()) toast(say('ftNotSent'), 'warn');
    finished();
  }

  async function saveRemove(btn) {
    var sheet = sheetEl();
    if (!sheet) return;
    var vals = readSheet(sheet);
    var noteEl = sheet.querySelector('[data-broken-note]');
    var v = validateRemove({ odometer: vals.odometer },
      { lastKm: lastKmOf(sheet.getAttribute('data-last')), broken: !!(noteEl && !noteEl.hidden) });
    if (!v.ok) { recheck(); return; }
    if (!(noteEl && !noteEl.hidden) && !(await farOk(sheet, v.odo, lastKmOf(sheet.getAttribute('data-last')), lastAtOf(sheet.getAttribute('data-last-at'))))) return;
    busy(btn, true);
    var res;
    try { res = await writeRemove({ pieceId: sheet.getAttribute('data-id'), vals: v }); } catch (e) {
      busy(btn, false, say('ftActRemove'));
      toast(say('ftSaveLost'), 'bad');
      return;
    }
    if (!res.ok) { busy(btn, false, say('ftActRemove')); toast(res.message, 'bad'); finished(); return; }
    toast(say('ftRemoveDone'));
    if (offlineNow()) toast(say('ftNotSent'), 'warn');
    finished();
  }

  /* ====================================================================== */

  register();

  function stores() { return STORES.slice(); }

  var api = {
    render: render,
    model: model,
    mount: mount,
    unmount: unmount,
    stores: stores,
    tab: tab,
    // The decisions, pure, for the tests and for the sheets.
    validateFill: validateFill,
    validateFit: validateFit,
    validateRemove: validateRemove,
    farOk: farOk,
    lastReading: lastReading,
    mileageIndex: mileageIndex,
    spansOf: spansOf,
    fallingFlag: fallingFlag,
    fillSheet: fillSheet,
    panelHtml: panelHtml,        // the panel under the odometer (round 6, item 6), pure: what it is given, drawn
    fitSheet: fitSheet,
    removeSheet: removeSheet,
    sendSheet: sendSheet,
    returnSheet: returnSheet,
    writeFill: writeFill,
    writeFit: writeFit,
    writeRemove: writeRemove,
    FILLS_CAP: FILLS_CAP,
    PIECES_CAP: PIECES_CAP,
    pieceRows: pieceRows, setPieceQuery: setPieceQuery, morePieces: morePieces,
    // Round 8 (items 2, 5, 6, 7, 9): the new decisions and writes, pure or through DB, for the tests.
    fitManySheet: fitManySheet, validateFitMany: validateFitMany, writeFitMany: writeFitMany,
    addPieceSheet: addPieceSheet, validateAddPiece: validateAddPiece, writeAddPiece: writeAddPiece, writeScrap: writeScrap,
    oldOptions: oldOptions, onBusOf: onBusOf, POSITIONS: POSITIONS, knownPumps: knownPumps, parseLatLng: parseLatLng,
    passRows: passRows, setPassQuery: setPassQuery, stateWordOf: stateWordOf,
    FALL_RATIO: FALL_RATIO,
    FALL_MIN_SPANS: FALL_MIN_SPANS,
    // Test seam only, the shape of Router._reset: a node suite cannot reload a
    // classic script per case.
    _reset: function () { memo = null; current = 'fills'; failed = false; loading = false; bound = false; watching = false; pieceQuery = ''; pieceLimit = PIECES_CAP; fillLimit = FILLS_CAP;
                          passQuery = ''; passLimit = PASSES_CAP; tabArrived = null; pendingPass = null; },
    _recheck: recheck
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else {
    root.Fuel = api;
    var rt = router();
    if (rt && typeof rt.register === 'function') rt.register(ID, api);
    /* NO `mount()` here. The listener used to go on at script load, which was
     * the only thing that ever installed it (`Shell.mount` rendered and nothing
     * else), and it then outlived the screen for the whole session —
     * INTEGRATION-NOTES 17. `Shell.mount` now calls `mount()` on the way in and
     * `unmount()` on the way out, so a screen's listeners exist exactly while
     * the screen is the one on the page. A screen's load registers and nothing
     * more, which is what `index.html`'s script order has always claimed. */
  }
})(typeof window !== 'undefined' ? window : this);
