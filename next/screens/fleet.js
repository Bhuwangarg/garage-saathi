/* Saathi Next -- Fleet: buses, people, fuel, reviews (and Money for the supervisor). Plain script, ES5; global NextFleet.
 * Styles: next/screens/fleet.css. Test: test_next_owner.js.
 * Spec: saathi-next-ui.md 7.4, ux.md "Owner"/"Supervisor", juice.md decision 17; the look is docs/v2/plan/juice/owner.html (Fleet).
 *
 * ONE FILE, THREE PLACES. The owner and the supervisor reach all of this as the Fleet tab, one segment at a time. The crew
 * manager's and the office's only tab is People, and the office's second is Reviews: `people` and `reviews` are screens of
 * their own that draw the very same bodies, so a crew list cannot differ by where it was opened from.
 *
 * THE SEGMENTS (segments()): Buses, People, Fuel, then one of two. The owner has a Money tab, so the owner's fourth is
 * Reviews. The supervisor has no Money tab (four tabs at most), so the supervisor's fourth is Money, drawn by
 * NextMoney.body -- the same body as the owner's tab, each piece of it behind its own capability, so nothing owner-only
 * is in it. Each segment is behind the capability its v2 screen is behind (fleet, crewPerf, addFuel, crewReviews, money).
 * Whether the person has a Money tab of their own is a fact about the frame's tab table, not a capability; it is the one
 * place this file looks at the role, and it says so here rather than guessing from `money` (both roles hold it).
 *
 * RULES FROM v2, re-implemented:
 *   - where a bus is (jobs.js listCards/busesOf, via NextToday.util.standing): in the workshop, away (a card flagged
 *     outside and none in the shop), or on the road; with the job cards unread, nobody's status is known and none is drawn;
 *   - papers (buses.js papersOf): per kind the latest expiry in the bus's docs; past is red, inside 30 days amber;
 *   - crew seats from Seats.of, never read off the record by hand; a left or archived person sits nowhere;
 *   - the crew score (people.js oneScore): the mean of the parts that have a reading, over the last 90 days -- incidents
 *     (100 less each type's penalty), attendance (100 less the late share), the safety events of the bus a DRIVER is on
 *     (capped at 40). A part with no reading leaves the blend and the score says how many parts it came from; an unknown
 *     score sorts last and is never drawn as 0. The passenger-review part comes from the server's answer (CrewRv) and is
 *     added only when that answer holds a score (ten or more rated reviews);
 *   - a fill (fuel.js validateFill/writeFill): bus, litres over zero, rupees; for diesel the km reading is required
 *     (owner, 7 Dec: no full/part choice and no "odometer broken" skip), never lower than the last (Odo.check). AdBlue keeps
 *     the reading optional. A trip is the run between two diesel fills of a bus (trips(), saathi-next-diesel-ux.md). */
var NextFleet = (function (root) {
  'use strict';

  /* S0's two shared words, drawn by this file: the bus sheet's five paper rows (UI 2.2) say "Not recorded" for a paper
     nobody has entered, and the person sheet's slot group takes its head from here (the Hindi is the UI doc's lgHead). */
  W.register({
    shNotRecorded: { en: 'Not recorded', hi: 'दर्ज नहीं' },
    shSigningIn: { en: 'Signing in', hi: 'लॉगिन' }
  });

  /* validateFill's sentences for the diesel calendar's forms (saathi-next-diesel-calendar-ui.md 13.1, prefix dc): here,
     because this file says them. */
  W.register({
    dcDateMin: { en: 'Pick a date from {0} on.', hi: '{0} या उसके बाद की तारीख चुनें।' },
    dcOdoLowerOn: { en: 'This is lower than the {1} fill\'s reading, {0} km. If this fill came before {1}, put that date above.', hi: 'यह {1} की फ़िल की रीडिंग {0} किमी से कम है। अगर यह फ़िल {1} से पहले की है, तो ऊपर वह तारीख डालें।' },
    dcAgainLower: { en: 'Reading is lower than the {1} fill\'s ({0} km) — tap Save again to record it', hi: 'रीडिंग {1} की फ़िल ({0} किमी) से कम है — दर्ज करने के लिए फिर से सहेजें दबाइए' }
  });

  W.register({
    n4FlBuses: { en: '{0} buses', hi: '{0} बसें' },
    n4FlBusesRoad: { en: '{0} buses · {1} on the road now', hi: '{0} बसें · {1} अभी सड़क पर' },
    n4FlSearchBus: { en: 'Search bus number or model', hi: 'बस नंबर या मॉडल खोजें' },
    n4FlSearchCrew: { en: 'Search name or bus', hi: 'नाम या बस खोजें' },
    n4FlRoad: { en: 'On road', hi: 'सड़क पर' },
    n4FlShop: { en: 'Workshop', hi: 'वर्कशॉप' },
    n4FlAway: { en: 'Away', hi: 'बाहर' },
    n4FlNoBuses: { en: 'No buses yet', hi: 'अभी कोई बस नहीं' },
    n4FlNoneUnder: { en: 'No buses under {0}.', hi: '{0} में कोई बस नहीं।' },
    n4FlNoMatch: { en: 'Nothing matches “{0}”', hi: '“{0}” से कुछ नहीं मिला' },
    n4FlMore: { en: 'Show {0} more', hi: '{0} और दिखाएँ' },
    n4FlPaperDue: { en: '{0} in {1} d', hi: '{0} · {1} दिन में' },
    n4FlPaperGone: { en: '{0} expired', hi: '{0} खत्म' },
    n4FlPaperToday: { en: '{0} today', hi: '{0} आज' },
    n4FlInDays: { en: 'in {0} d', hi: '{0} दिन में' },
    n4FlToday: { en: 'Today', hi: 'आज' },
    n4FlExpired: { en: 'Expired', hi: 'खत्म' },
    n4FlOdo: { en: 'Odometer', hi: 'ओडोमीटर' },
    n4FlService: { en: 'Service', hi: 'सर्विस' },
    n4FlServiceIn: { en: 'in {0} km', hi: '{0} किमी में' },
    n4FlServiceOver: { en: 'due ({0} km over)', hi: 'बकाया ({0} किमी ऊपर)' },
    n4FlCost: { en: 'Cost, {0}', hi: 'खर्च, {0}' },
    n4FlMileage: { en: 'Mileage', hi: 'माइलेज' },
    n4FlKmpl: { en: '{0} km/l', hi: '{0} किमी/ली' },
    n4FlCrewTonight: { en: 'Crew', hi: 'क्रू' },
    n4FlDriver1: { en: 'Driver 1', hi: 'ड्राइवर 1' },
    n4FlDriver2: { en: 'Driver 2', hi: 'ड्राइवर 2' },
    n4FlConductor: { en: 'Conductor', hi: 'कंडक्टर' },
    n4FlNoCrew: { en: 'No crew on this bus', hi: 'इस बस पर कोई क्रू नहीं' },
    n4FlPapers: { en: 'Papers', hi: 'कागज़ात' },
    n4FlNoPapers: { en: 'No papers on file', hi: 'कोई कागज़ फ़ाइल में नहीं' },
    n4FlHistory: { en: 'History', hi: 'इतिहास' },
    n4FlNoHistory: { en: 'No jobs yet', hi: 'अभी कोई जॉब नहीं' },
    n4FlChallans: { en: 'Challans', hi: 'चालान' },
    n4FlChallanLine: { en: '{0} pending · {1}', hi: '{0} बाकी · {1}' },
    n4FlNewJob: { en: 'New job card', hi: 'नया जॉब कार्ड' },
    n4FlStateRoad: { en: 'On the road', hi: 'सड़क पर' },
    n4FlStateShop: { en: 'In the workshop', hi: 'वर्कशॉप में' },
    n4FlStateAway: { en: 'Away for repair', hi: 'मरम्मत के लिए बाहर' },
    n4FlCrewCount: { en: '{0} crew', hi: '{0} क्रू' },
    n4FlChipWorst: { en: 'Needs you first', hi: 'पहले आपकी ज़रूरत' },
    n4FlChipDocs: { en: 'Papers missing', hi: 'कागज़ात बाकी' },
    n4FlChipLeft: { en: 'Left', hi: 'छोड़ गए' },
    n4FlChipExpiring: { en: 'Expiring', hi: 'खत्म होने वाले' },
    n4FlDocTill: { en: 'till {0}', hi: '{0} तक' },
    n4FlDocWas: { en: 'ended {0}', hi: '{0} को खत्म' },
    n4FlDocGone: { en: '{0} expired', hi: '{0} खत्म हो गया' },
    n4FlDocEnds: { en: '{0} ends in {1} d', hi: '{0} {1} दिन में खत्म' },
    n4FlDocEndsToday: { en: '{0} ends today', hi: '{0} आज खत्म' },
    n4FlNoCrewList: { en: 'No crew under this filter.', hi: 'इस फ़िल्टर में कोई क्रू नहीं।' },
    n4FlScoreFoot: { en: 'Score out of 100 · updated {0}', hi: '100 में स्कोर · {0} अपडेट हुआ' },
    n4FlInc: { en: '{0} incidents', hi: '{0} घटनाएँ' },
    n4FlIncOne: { en: '1 incident', hi: '1 घटना' },
    n4FlDocsMissing: { en: 'Papers missing', hi: 'कागज़ात बाकी' },
    n4FlLeft: { en: 'Left', hi: 'छोड़ गए' },
    n4FlRoleDriver: { en: 'Driver', hi: 'ड्राइवर' },
    n4FlRoleConductor: { en: 'Conductor', hi: 'कंडक्टर' },
    n4FlOnBus: { en: '{0} · {1}', hi: '{0} · {1}' },
    n4FlPeriod90: { en: 'Last 90 days', hi: 'पिछले 90 दिन' },
    n4FlAttendance: { en: 'Days in', hi: 'आए दिन' },
    n4FlIncidents: { en: 'Incidents', hi: 'घटनाएँ' },
    n4FlScore: { en: 'Score', hi: 'स्कोर' },
    n4FlScoreOf: { en: 'from {0} of {1} parts', hi: '{1} में से {0} हिस्सों से' },
    n4FlDocs: { en: 'Papers', hi: 'कागज़ात' },
    n4FlDocMissing: { en: 'Missing', hi: 'नहीं है' },
    n4FlDocOnFile: { en: 'On file', hi: 'फ़ाइल में' },
    n4FlDocLicence: { en: 'Licence', hi: 'लाइसेंस' },
    n4FlDocAadhaar: { en: 'Aadhaar', hi: 'आधार' },
    n4FlDocPan: { en: 'PAN', hi: 'पैन' },
    n4FlDocPolice: { en: 'Police verification', hi: 'पुलिस वेरिफ़िकेशन' },
    n4FlDocMedical: { en: 'Medical', hi: 'मेडिकल' },
    n4FlDocPhoto: { en: 'Photograph', hi: 'फ़ोटो' },
    n4FlDocsHidden: { en: 'Papers are not shown for your login.', hi: 'आपके लॉगिन पर कागज़ात नहीं दिखते।' },
    n4FlReviewsHead: { en: 'Reviews', hi: 'रिव्यू' },
    n4FlNoReviewsOf: { en: 'No reviews traced to this person yet', hi: 'इस व्यक्ति के नाम अभी कोई रिव्यू नहीं' },
    n4FlNotes: { en: 'Notes', hi: 'नोट' },
    n4FlNoNotes: { en: 'No notes yet', hi: 'अभी कोई नोट नहीं' },
    n4FlFuelHead: { en: 'Recent fills', hi: 'हाल की फ़िल' },
    n4FlFuelLog: { en: 'Log a fill', hi: 'फ़िल दर्ज करें' },
    n4FlFuelNone: { en: 'No fills yet', hi: 'अभी कोई फ़िल नहीं' },
    n4FlFuelRow: { en: '{0} L · {1}', hi: '{0} ली · {1}' },
    n4FlDiesel: { en: 'Diesel', hi: 'डीज़ल' },
    n4FlAdblue: { en: 'AdBlue', hi: 'AdBlue' },
    n4FlFillTitle: { en: 'Log a fill', hi: 'फ़िल दर्ज करें' },
    n4FlPickBus: { en: 'Choose the bus', hi: 'बस चुनें' },
    n4FlBusField: { en: 'Bus', hi: 'बस' },
    n4FlLitres: { en: 'Litres', hi: 'लीटर' },
    n4FlAmount: { en: 'Amount (₹)', hi: 'रकम (₹)' },
    n4FlOdoField: { en: 'Odometer (optional)', hi: 'ओडोमीटर (वैकल्पिक)' },
    n4FlKmField: { en: 'Odometer now (km)', hi: 'अभी का ओडोमीटर (किमी)' },
    /* the original app's words (app.js odoBroken, fuOdoOff, fuLastFill...; i18n-hi.js), owner 14 Dec: "like it used to be" */
    n4FlNoKm: { en: 'Odometer not working on this bus', hi: 'इस बस का ओडोमीटर काम नहीं कर रहा' },
    n4FlFull: { en: 'Filled to full (needed for accurate km/l)', hi: 'टंकी फुल भरी (सही km/l के लिए ज़रूरी)' },
    n4FlPartFill: { en: 'Part fill', hi: 'आंशिक फ़िल' },
    n4FlPnLast: { en: 'Last fill', hi: 'पिछली बार डला' },
    n4FlPnSince: { en: 'Run since that fill', hi: 'उसके बाद की दूरी' },
    n4FlPnTank: { en: 'This tank', hi: 'इस टंकी पर' },
    n4FlPnRef: { en: 'Bus reading since', hi: 'उसके बाद बस की रीडिंग' },
    n4FlPnUsual: { en: 'usual {0} km/l', hi: 'आमतौर पर {0} km/l' },
    n4FlPnTypeOdo: { en: 'type the reading above', hi: 'ऊपर रीडिंग लिखिए' },
    n4FlPnTypeLitres: { en: 'type the litres above', hi: 'ऊपर लीटर लिखिए' },
    n4FlPnBack: { en: 'Lower than the last fill. Check the reading.', hi: 'पिछली बार से कम है। रीडिंग जाँचिए।' },
    n4FlPnFirst: { en: 'First fill for this bus — km/l starts from the next one.', hi: 'इस बस का पहला फ़िल: km/l अगली बार से बनेगा।' },
    n4FlPnOdoOff: { en: 'Odometer marked not working — no run or km/l for this fill.', hi: 'ओडोमीटर खराब बताया है — इस फ़िल की दूरी या km/l नहीं बनेगी।' },
    n4FlPnPart: { en: 'part fill — counted in the next full tank', hi: 'आंशिक फ़िल — अगली फुल टंकी में गिनी जाएगी' },
    n4FlAgainLower: { en: 'Reading is lower than last time — tap Save again to record it', hi: 'रीडिंग पिछली बार से कम है — दर्ज करने के लिए फिर से सहेजें दबाइए' },
    n4FlAgainHigher: { en: 'Reading is higher than the {1} fill\'s ({0} km) — tap Save again to record it', hi: 'रीडिंग {1} की फ़िल ({0} किमी) से ज़्यादा है — दर्ज करने के लिए फिर से सहेजें दबाइए' },
    n4FlFillDate: { en: 'Date of fill', hi: 'फ़िल की तारीख' },
    n4FlDateFuture: { en: 'The date cannot be after today.', hi: 'तारीख आज के बाद की नहीं हो सकती।' },
    n4FlDateOld: { en: 'Pick a date in the last 31 days.', hi: 'पिछले 31 दिनों की तारीख चुनें।' },
    n4FlOdoHigher: { en: 'This is higher than the reading of a later fill, {0} km.', hi: 'यह बाद की फ़िल की रीडिंग {0} किमी से ज़्यादा है।' },
    n4FlOdoHigherOn: { en: 'This is higher than the {1} fill\'s reading, {0} km. If this fill came after {1}, put that date above.', hi: 'यह {1} की फ़िल की रीडिंग {0} किमी से ज़्यादा है। अगर यह फ़िल {1} के बाद की है, तो ऊपर वह तारीख डालें।' },
    n4FlLastLogged: { en: 'Last fill logged', hi: 'आखिरी फ़िल दर्ज' },
    n4FlLastLoggedSub: { en: '{0} · by {1}', hi: '{0} · {1} ने' },
    n4FlFillHistory: { en: 'Fill history', hi: 'फ़िल का इतिहास' },
    n4FlLoggedLine: { en: 'Logged {0} by {1}', hi: '{0} {1} ने दर्ज किया' },
    n4FlLoggedLate: { en: 'Logged {0} by {1}, {2} d after the fill', hi: '{0} {1} ने दर्ज किया, फ़िल के {2} दिन बाद' },
    n4FlOnDay: { en: '{0}', hi: '{0} को' },
    n4FlFilledOn: { en: 'Filled on', hi: 'फ़िल की तारीख' },
    n4FlLoggedOn: { en: 'Logged', hi: 'दर्ज किया' },
    n4FlNeedKm: { en: 'Type the km reading.', hi: 'किमी रीडिंग लिखें।' },
    n4FlMonthL: { en: 'Diesel this month', hi: 'इस महीने डीज़ल' },
    n4FlMonthRs: { en: 'Spent this month', hi: 'इस महीने खर्च' },
    n4FlFleetKmpl: { en: 'Fleet km/l', hi: 'फ्लीट किमी/ली' },
    n4FlLitresV: { en: '{0} L', hi: '{0} ली' },
    n4FlByBus: { en: 'By bus, last 30 days', hi: 'बस के हिसाब से, पिछले 30 दिन' },
    n4FlLastTrip: { en: 'Last trip {0}', hi: 'पिछला ट्रिप {0}' },
    n4FlToCheck: { en: 'Readings to check', hi: 'जाँचने लायक रीडिंग' },
    n4FlTrip: { en: 'Trip', hi: 'ट्रिप' },
    n4FlTripKm: { en: '{0} km', hi: '{0} किमी' },
    n4FlTripNoPrev: { en: 'First reading for this bus', hi: 'इस बस की पहली रीडिंग' },
    n4FlTripNoOdo: { en: 'No km reading on this fill', hi: 'इस फ़िल पर किमी रीडिंग नहीं' },
    n4FlTripPart: { en: 'Old part fill, counted into the next trip', hi: 'पुरानी आंशिक फ़िल, अगले ट्रिप में गिनी गई' },
    n4FlTripBack: { en: 'Reading lower than the last one', hi: 'रीडिंग पिछली से कम' },
    n4FlTripSame: { en: 'Reading did not move', hi: 'रीडिंग नहीं बदली' },
    n4FlTripOdd: { en: 'Does not fit: {0} km on {1} L', hi: 'मेल नहीं खाता: {0} किमी पर {1} ली' },
    n4FlTripsNone: { en: 'No trips yet', hi: 'अभी कोई ट्रिप नहीं' },
    n4FlSave: { en: 'Save the fill', hi: 'फ़िल सहेजें' },
    n4FlSaving: { en: 'Saving', hi: 'सहेज रहे हैं' },
    n4FlSaved: { en: 'Saved', hi: 'सहेजा गया' },
    n4FlSaveFailed: { en: 'Could not save. Try again.', hi: 'सहेजा नहीं जा सका। फिर कोशिश करें।' },
    n4FlNeedBus: { en: 'Choose the bus and type the litres.', hi: 'बस चुनें और लीटर लिखें।' },
    n4FlNeedLitres: { en: 'Type the litres.', hi: 'लीटर लिखें।' },
    n4FlNeedRupees: { en: 'Type the amount.', hi: 'रकम लिखें।' },
    n4FlOdoDigits: { en: 'Type the reading as digits only.', hi: 'रीडिंग सिर्फ़ अंकों में लिखें।' },
    n4FlOdoLower: { en: 'This is lower than the last reading, {0} km.', hi: 'यह पिछली रीडिंग {0} किमी से कम है।' },
    n4FlLastKm: { en: 'Last reading {0} km, {1}', hi: 'पिछली रीडिंग {0} किमी, {1}' },
    n4FlLastKmNone: { en: 'No earlier reading for this bus', hi: 'इस बस की कोई पिछली रीडिंग नहीं' },
    n4FlLowerOk: { en: 'The last reading ({0} km) is wrong. Save mine.', hi: 'पिछली रीडिंग ({0} किमी) गलत है। मेरी सहेजें।' },
    n4FlHigherOk: { en: 'The later reading ({0} km, {1}) is wrong. Save mine.', hi: 'बाद की रीडिंग ({0} किमी, {1}) गलत है। मेरी सहेजें।' },
    n4FlOdoBroken: { en: 'The odometer on this bus is marked broken, so no reading is asked.', hi: 'इस बस का ओडोमीटर खराब दर्ज है, इसलिए रीडिंग नहीं पूछी जा रही।' },
    n4FlFillSheet: { en: 'Fill', hi: 'फ़िल' },
    n4FlFillPump: { en: 'Pump', hi: 'पंप' },
    n4FlFillBy: { en: 'Logged by', hi: 'दर्ज किया' },
    n4FlReadingOf: { en: 'Odometer', hi: 'ओडोमीटर' },
    n4FlRvAll: { en: 'All', hi: 'सब' },
    n4FlRvLow: { en: 'Low ratings', hi: 'कम रेटिंग' },
    n4FlRvUntraced: { en: 'Not traced', hi: 'पता नहीं चला' },
    n4FlRvAsking: { en: 'Asking the server who each review is about', hi: 'सर्वर से पूछ रहे हैं कि हर रिव्यू किसके बारे में है' },
    n4FlRvOffline: { en: 'Needs a connection to read the reviews.', hi: 'रिव्यू पढ़ने के लिए नेटवर्क चाहिए।' },
    n4FlRvFailed: { en: 'The reviews could not be read.', hi: 'रिव्यू पढ़े नहीं जा सके।' },
    n4FlRvNone: { en: 'No reviews under {0}.', hi: '{0} में कोई रिव्यू नहीं।' },
    n4FlRvStars: { en: '{0} of 5 stars', hi: '5 में से {0} स्टार' },
    n4FlRvNobody: { en: 'Nobody traced', hi: 'किसी का पता नहीं' },
    n4FlRvSeeAll: { en: 'Show {0} more', hi: '{0} और दिखाएँ' },
    n4FlRvAverage: { en: '{0} reviews counted · average {1}', hi: '{0} रिव्यू गिने · औसत {1}' },
    n4FlRvFew: { en: 'Fewer than 10 reviews count, so no review score yet.', hi: '10 से कम रिव्यू गिने गए, इसलिए रिव्यू स्कोर नहीं।' },
    n4FlLoadError: { en: 'Could not load this', hi: 'यह नहीं खुल सका' }
  });

  var DAY = 86400000;
  var CAP = 200, SOON = 30, SCORE_DAYS = 90, GPS_PEN_CAP = 40, RV_CAP = 30;
  var BUS_STORES = ['buses', 'jobcards', 'drivers', 'fuel', 'challans', 'meta'];
  var CREW_STORES = ['drivers', 'incidents', 'attendance', 'buses'];   // and the GPS events, read apart: see gpsRead
  var FUEL_STORES = ['fuel', 'def', 'buses', 'users'];
  var INCIDENT = { scratch: 3, dent: 8, 'harsh-brake': 5, overspeed: 6, late: 2, cleanliness: 3, accident: 20, other: 4 };
  var GPS_PEN = { overspeed: 4, harshbrake: 3, night: 5, idle: 1 };
  var DOCS = [
    { key: 'license', word: 'n4FlDocLicence', expiry: true }, { key: 'aadhaar', word: 'n4FlDocAadhaar', expiry: false },
    { key: 'pan', word: 'n4FlDocPan', expiry: false }, { key: 'police', word: 'n4FlDocPolice', expiry: true },
    { key: 'medical', word: 'n4FlDocMedical', expiry: true }, { key: 'photo', word: 'n4FlDocPhoto', expiry: false }
  ];
  var PAPER_KINDS = ['insurance', 'fitness', 'puc', 'permit', 'road tax'];
  /* each kind's name in the app language (words.js), as busadmin.js's paper sheet names it. A record's type is the text
     it was saved with ("puc", "road tax"), English whatever the language; drawn as stored, a Hindi screen read "puc" on
     the bus sheet and "road tax" in the list's badge (gaps sweep, A12). */
  var PAPER_WORD = { insurance: 'baPaperIns', fitness: 'baPaperFit', puc: 'baPaperPuc', permit: 'baPaperPermit', 'road tax': 'baPaperTax' };

  function T() { return root.NextToday.util; }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function live(r) { return !!r && !r._deleted; }
  function list(v) { return Array.isArray(v) ? v : null; }
  function Kt() { return root.Kit; }
  function Ic(n, s) { return root.Icon(n, s); }
  function esc(s) { return Kt().esc(s); }
  function normReg(s) { return String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  /* While the first copy of the data is arriving (app.js ctx.arriving): what to say of it, '' once it is here. The rows
     that have come are drawn. None is called missing, and nothing is worked out of what is still coming: where a bus is
     (no card yet reads as on the road), a score, a km/l, a month's litres. */
  function arriving(ctx, redraw) { return T().arriving(ctx, redraw); }

  var state = { seg: 'buses', chip: null, q: '', limit: CAP, view: 'worst', rv: 'all', fuelKind: 'fuel', fuelAll: false, fuelHist: 10, rvQ: '', rvShown: RV_CAP };

  /* ===== which segments ==================================================================================== */

  function segments(role, can) {
    var out = [];
    if (can('fleet')) out.push('buses');
    if (can('crewPerf')) out.push('people');
    if (can('addFuel')) out.push('fuel');
    /* the supervisor's Money is a segment (no Money tab), so Reviews follows it; v2 gives the supervisor crewReviews, and a
       person's reviews group is one person, not "the reviews" */
    if (role !== 'owner' && can('money')) out.push('money');
    if (can('crewReviews')) out.push('reviews');
    if (can('viewStore')) out.push('stock');
    return out;
  }

  /* ===== buses ============================================================================================= */

  /* A bus's papers: per kind, the latest expiry among its docs (a renewed paper is a second record, the older one is
     not "expired"). -> [{kind, label, days}] with days negative once past. */
  function papersOf(bus, now) {
    var best = {}, docs = list(bus && bus.docs) || [], i;
    for (i = 0; i < docs.length; i++) {
      var d = docs[i];
      if (!d || !isNum(d.expiry)) continue;
      var k = String(d.type || '').toLowerCase();
      if (PAPER_KINDS.indexOf(k) < 0) continue;
      if (!best[k] || d.expiry > best[k].expiry) best[k] = { expiry: d.expiry };
    }
    return PAPER_KINDS.filter(function (k) { return best[k]; }).map(function (k) {
      return { kind: k, label: W.t(PAPER_WORD[k]), days: Math.ceil((best[k].expiry - now) / DAY) };
    });
  }
  /* Insurance is judged by Insure.stateOf, never by a date sum here (spec 4.14). `ins` is insuranceStates(): undefined when this page has no
     Insure (a node test of this file alone: the paper's own expiry, as it was), null when the policies are not read, are still arriving
     (the renewal may be among what has not come), or the login holds no `insurance` (no badge from it), else a map of bus id to state. */
  function insuranceWord() { return W.all().insurance ? W.t('insurance') : 'Insurance'; }
  function insuranceDue(st) {
    if (!st || st.offroad || st.notSeen) return null;
    if (st.state === 'expired') return { kind: 'insurance', label: insuranceWord(), days: st.days === null ? -1 : -st.days };
    if (st.state === 'soon') return { kind: 'insurance', label: insuranceWord(), days: st.days };
    return null;
  }
  function insuranceStates(ctx, cache) {
    if (!root.Insure || !root.InsureWords) return undefined;
    if (!ctx || !ctx.can('insurance') || arriving(ctx)) return null;
    var Ca = root.Cache, un = [], i, map = {}, l;
    try { un = Ca && typeof Ca.unread === 'function' ? Ca.unread() || [] : []; } catch (e) { un = []; }
    for (i = 0; i < un.length; i++) if (un[i] === 'buses' || un[i] === 'policies' || un[i] === 'meta') return null;
    if (!list(cache.buses) || !list(cache.policies) || !list(cache.meta)) return null;
    l = root.Insure.listOf(function (n) { return cache[n]; }, ctx.now());
    l.sections.forEach(function (sec) { sec.rows.forEach(function (r) { map[String(r.bus.id)] = r.st; }); });
    return map;
  }
  function urgentPaper(bus, now, ins) {
    var p = papersOf(bus, now), out = null;
    for (var i = 0; i < p.length; i++) {
      if (ins !== undefined && p[i].kind === 'insurance') continue;
      if (p[i].days <= SOON && (!out || p[i].days < out.days)) out = p[i];
    }
    if (ins) { var d = insuranceDue(ins[String(bus.id)]); if (d && (!out || d.days < out.days)) out = d; }
    return out;
  }

  /* Every bus with where it is, for the list. Sorted as the spec says: the workshop first, then away, then papers due
     soonest, then by registration. */
  function busRows(cache, now, coming, ins) {
    var u = T(), buses = list(cache.buses) || [], st = u.standing(cache), known = st.onRoad !== null && !coming, out = [], i;
    for (i = 0; i < buses.length; i++) {
      var b = buses[i];
      if (!live(b)) continue;
      var id = String(b.id);
      var where = !known ? null : (st.shop[id] ? 'shop' : (st.awayBus[id] ? 'away' : 'road'));
      var due = urgentPaper(b, now, ins);
      out.push({ id: b.id, reg: String(b.regNo || b.id), model: String(b.model || ''), where: where, due: due });
    }
    var rank = { shop: 0, away: 1, road: 2 };
    out.sort(function (a, c) {
      var x = a.where === null ? 3 : rank[a.where], y = c.where === null ? 3 : rank[c.where];
      if (x !== y) return x - y;
      if (!!a.due !== !!c.due) return a.due ? -1 : 1;
      if (a.due && c.due && a.due.days !== c.due.days) return a.due.days - c.due.days;
      return a.reg.localeCompare(c.reg);
    });
    return { rows: out, known: known, onRoad: st.onRoad, total: st.total };
  }

  function matches(q, text) {
    var n = String(q || '').toLowerCase().replace(/\s+/g, '');
    return !n || String(text).toLowerCase().replace(/\s+/g, '').indexOf(n) >= 0;
  }

  var WHERE_DOT = { road: 'green', shop: 'amber', away: 'grey' };
  var WHERE_WORD = { road: 'n4FlRoad', shop: 'n4FlShop', away: 'n4FlAway' };

  function busListHtml(model, coming) {
    var K = Kt(), rows = model.rows.filter(function (r) {
      return (!state.chip || r.where === state.chip) && matches(state.q, r.reg + r.model);
    });
    if (!rows.length && coming) return K.skeleton(5);
    if (!model.rows.length) return K.empty({ icon: 'bus', title: W.t('n4FlNoBuses') });
    if (!rows.length) {
      return state.q ? K.group({ rows: [K.row({ title: { html: '<span class="k-muted">' + esc(W.t('n4FlNoMatch', [state.q])) + '</span>' } })] })
        : K.empty({ icon: 'bus', title: W.t('n4FlNoneUnder', [W.t(WHERE_WORD[state.chip])]) });
    }
    var shown = rows.slice(0, state.limit);
    var html = K.group({
      rows: shown.map(function (r) {
        var tag = r.due ? '<span class="k-badge k-b-amber">' + esc(r.due.days < 0 ? W.t('n4FlPaperGone', [r.due.label]) : (r.due.days === 0 ? W.t('n4FlPaperToday', [r.due.label]) : W.t('n4FlPaperDue', [r.due.label, r.due.days]))) + '</span>'
          : (r.where ? '<span class="n4-tag">' + esc(W.t(WHERE_WORD[r.where])) + '</span>' : '');
        return K.row({ act: 'n4Bus', args: String(r.id), dot: r.where ? WHERE_DOT[r.where] : undefined, title: r.reg, sub: r.model, badge: tag, chevron: true });
      })
    });
    if (rows.length > shown.length) html += '<button type="button" class="k-btn k-btn-plain n4-more" data-act="n4FlMore">' + esc(W.t('n4FlMore', [rows.length - shown.length])) + '</button>';
    return html;
  }

  /* A group that carries a control id on its own section (no wrapper: `.k-groupw + .k-groupw` spacing needs siblings). */
  function named(html, id) { return html ? html.replace('<section class="k-groupw"', '<section class="k-groupw" data-control="' + id + '"') : html; }

  /* The search box, with the slice's + beside it when the reader has one (App.slotTool; nothing changes without). */
  function toolbar(searchHtml, ctx, slotName) {
    var plus = typeof App !== 'undefined' && App.slotRows ? App.slotTool(slotName, ctx) : '';
    return plus ? '<div class="sh-tool">' + searchHtml + plus + '</div>' : searchHtml;
  }

  /* A slot's group, '' without App (a node test of this file alone) or without entries. */
  function slotGroup(name, ctx, rec, head) { return typeof App !== 'undefined' && App.slotRows ? App.slotGroup(name, ctx, rec, head) : ''; }

  function busesBody(ctx) {
    var K = Kt(), u = T(), now = ctx.now();
    /* grey rows until all of them are read, which is a moment (today.js ensureLoaded): job cards, papers and policies put the
       buses in another order. The policies are asked for apart: when they cannot be read, the list is here without them. */
    var reading = [u.ensureLoaded(ctx, BUS_STORES), ctx.can('insurance') && u.ensureLoaded(ctx, ['policies'])].some(Boolean), cache = u.cacheNow();
    var coming = arriving(ctx), m = busRows(cache, now, coming, insuranceStates(ctx, cache));
    var count = coming || (m.known && m.onRoad !== null ? W.t('n4FlBusesRoad', [u.group(m.total), u.group(m.onRoad)]) : W.t('n4FlBuses', [u.group(m.rows.length)]));
    var legend = '<div class="n4-legend">' + ['road', 'shop', 'away'].map(function (w) {
      return '<button type="button" class="n4-lg' + (state.chip === w ? ' on' : '') + '" data-act="n4Chip" data-args="' + w + '" aria-pressed="' + (state.chip === w) + '">' +
        '<span class="k-dot-s k-bg-' + WHERE_DOT[w] + '"></span>' + esc(W.t(WHERE_WORD[w])) + '</button>';
    }).join('') + '</div>';
    if (reading || !cache.buses) return K.skeleton(5);
    return toolbar(K.search({ id: 'n4-fq', placeholder: W.t('n4FlSearchBus') }), ctx, 'busesTool') +
      slotGroup('busesTop', ctx) +
      '<p class="n4-count">' + esc(count) + '</p>' + (m.known ? legend : '') + '<div data-n4-list>' + busListHtml(m, coming) + '</div>';
  }

  /* ===== people ============================================================================================ */

  function docsMissing(d) {
    var held = (d && d.docs && typeof d.docs === 'object') ? d.docs : {};
    for (var i = 0; i < DOCS.length; i++) {
      var cur = held[DOCS[i].key];
      if (!cur || (!cur.photo && !cur.number)) return true;
    }
    return false;
  }

  /* The papers that carry a date and are within SOON days of running out, or already have, soonest first: the old
     app's crewExpiring (app.js), which drove its crew bank's "Expiring" filter and the badge on each row. */
  function docsExpiring(d, now) {
    var held = (d && d.docs && typeof d.docs === 'object') ? d.docs : {}, out = [];
    for (var i = 0; i < DOCS.length; i++) {
      var cur = held[DOCS[i].key], at = DOCS[i].expiry && cur && cur.expiry ? whenOf(cur.expiry) : null;
      if (at === null) continue;
      var left = Math.ceil((at - now) / DAY);
      if (left <= SOON) out.push({ key: DOCS[i].key, word: DOCS[i].word, days: left, at: at });
    }
    out.sort(function (a, b) { return a.days - b.days; });
    return out;
  }
  function expiryNote(x) {
    var name = W.t(x.word);
    return x.days < 0 ? W.t('n4FlDocGone', [name]) : x.days === 0 ? W.t('n4FlDocEndsToday', [name]) : W.t('n4FlDocEnds', [name, x.days]);
  }

  /* A crew member's face: the joining photo, else the Photograph document; never a PDF (v2/ui/photos.js crewFace, the old
     app's rule: "use the photo as the profile picture everywhere"). The server strips `docs` for a login outside PII, so
     such a login gets the joining photo or the initials. */
  function faceOf(d) {
    if (!d || typeof d !== 'object') return '';
    var doc = d.docs && typeof d.docs === 'object' && d.docs.photo && typeof d.docs.photo === 'object' ? (d.docs.photo.photo || '') : '';
    var pick = d.photo || doc;
    return typeof pick === 'string' ? pick : '';
  }

  /* ===== the GPS part of a score, without the GPS rows ===================================================== */

  /* A driver's GPS part is 100 less the penalties of their bus's events in the last 90 days, at most 40 off. People
     used to hold every GPS event in the screens' memory to work that out, and a store held there is read again each
     time anything is written to it: with the trackers writing an event every few seconds, every new event re-read
     all 40,000 rows and redrew the screen. The speed audit (#4) measured 1.17 s a read and 3.8-4.4 s of main thread
     in a busy minute on a slowed-down office PC. So People reads the events itself, keeps only what a score can ever
     ask of them, and lets the rows go.

     What it keeps, for each registration: its newest events that carry a penalty, back until they add up to the 40 a
     score can take off. That answers for ANY day, not only the one it was read on, because the 90 days only ever lose
     their OLDEST events: either all the kept ones are still inside them, and the 40 is reached anyway, or every event
     inside them is a kept one. Every penalty is at least 1, so that is never more than 40 events a bus. A kind of event
     whose penalty is not a number (none is today; a kind named like a method of every object would be) made the old
     sum text and the part NaN whenever it fell inside the 90 days; `odd` remembers the newest such event, so it still
     does. */
  function gpsSummary(rows) {
    var by = {}, i, r, p, k, g;
    for (i = 0; i < rows.length; i++) {
      r = rows[i];
      if (!live(r) || !isNum(r.at)) continue;
      p = GPS_PEN[r.type] || 0;
      if (!p) continue;
      k = normReg(r.reg);
      g = by[k] || (by[k] = { evs: [], odd: -Infinity });
      if (typeof p === 'number') g.evs.push([r.at, p]);
      else if (r.at > g.odd) g.odd = r.at;
    }
    for (k in by) {
      g = by[k];
      g.evs.sort(function (a, b) { return b[0] - a[0]; });
      for (i = 0, p = 0; i < g.evs.length && p < GPS_PEN_CAP; i++) p += g.evs[i][1];
      g.evs.length = i;
    }
    return { id: ++gpsIds, by: by };
  }
  /* What the events of one registration take off on a day whose 90 days start at `since` (before the cap of 40). */
  function gpsPenalty(g, since) {
    if (!g) return 0;
    if (g.odd >= since) return NaN;
    var s = 0;
    for (var i = 0; i < g.evs.length && g.evs[i][0] >= since; i++) s += g.evs[i][1];
    return s;
  }

  /* The summary that goes with this copy of the data: of the rows themselves while something holds them (the bus
     sheet's Last seen and the offline bus map read them in), else the one People read for this copy, else null: not
     read yet. Both are keyed weakly, so a summary goes when its rows, or the copy it was read for, go (a sign-out). */
  var gpsIds = 0, gpsOfRows = new WeakMap(), gpsOfCopy = new WeakMap(), GPS_EVERY = 60000;
  function gpsOf(cache) {
    var rows = list(cache && cache.gpsevents), s;
    if (rows) {
      s = gpsOfRows.get(rows);
      if (!s) { s = gpsSummary(rows); gpsOfRows.set(rows, s); }
      return s;
    }
    s = cache && typeof cache === 'object' ? gpsOfCopy.get(cache) : null;
    return s && s.sum ? s.sum : null;
  }

  /* How many times v2/db.js has marked the GPS events written (it counts every mark, and never counts back), or null if
     it cannot say: then they are read again whenever they may be. */
  function gpsWrites() {
    var D = root.DB;
    try { var s = D && D.dirtySnapshot ? D.dirtySnapshot() : null; return s && s.gen ? (s.gen.get('gpsevents') || 0) : null; } catch (e) { return null; }
  }
  /* Whether People reads the events now: never while a read is out, or while something holds the rows anyway; at once
     for a copy nothing was read for; otherwise at most once a minute, and only if they were written since. */
  function gpsWanted(cache) {
    if (list(cache.gpsevents)) return false;
    var g = gpsOfCopy.get(cache);
    if (!g) return true;
    if (g.busy || Date.now() - g.at < GPS_EVERY) return false;
    var w = gpsWrites();
    return !g.sum || w === null || w !== g.writes;
  }
  /* Through Cache.load, so a copy whose owner is not known is not read and a read that fails counts as one, exactly as
     for any store; then the rows are summed up and taken out of S.cache again, so no pull reads them for People. A
     failed read is held as empty, as Cache holds it, and tried again a minute on. Drawn again whatever came back: People
     may be waiting for the first one (gpsFirst). */
  function gpsRead(ctx) {
    var u = T(), cache = u.cacheNow(), w = gpsWrites();
    var g = gpsOfCopy.get(cache) || { sum: null, writes: null, waits: !cache.drivers };
    g.busy = true; g.at = Date.now();
    gpsOfCopy.set(cache, g);
    Promise.resolve(ctx.load(['gpsevents'])).then(function () {
      g.busy = false;
      var now = u.cacheNow(), rows = list(now.gpsevents), C = root.Cache;
      if (rows) {                                           // else not read: the part stays unknown
        var mine = now === cache ? g : { at: g.at, busy: false };
        mine.sum = gpsSummary(rows);
        /* rows back and still unread: the read failed, and Cache held it as empty */
        mine.failed = !!(C && C.isUnread && C.isUnread('gpsevents'));
        mine.writes = mine.failed ? null : w;
        gpsOfCopy.set(now, mine);
        delete now.gpsevents;
      }
      /* a list that stands is put in another order by this, a second after it was drawn on a slow PC: not under a hand */
      ctx.redraw({ arrived: !g.waits });
    }, function () { g.busy = false; ctx.redraw({ arrived: !g.waits }); });
  }
  /* The first read for this copy is still out, and People had no crew to draw when it asked for it. People waits for the
     read then, as it did when the events were one of the stores it asked for together and the one redraw brought the
     crew with them: no score is drawn without its GPS part, only to change a moment later and re-sort the worst-first
     list. With the crew already in memory (another screen read it first), People drew its list at once and put the GPS
     part in when the events came back, and still does: holding it back there would change the screen, not its speed. */
  function gpsFirst(cache) {
    var g = gpsOfCopy.get(cache);
    return !!g && g.busy && !g.sum && g.waits && !list(cache.gpsevents);
  }
  /* While People is on screen, a look once a minute; it stops when People is not there, and People's next draw starts it
     again. Nothing else would tell it: no store the screens hold changes when only the GPS events do. Off screen it goes
     on only while People's last read failed and Cache still counts the events unread. Nothing else tries them again
     then: the pulls re-read what S.cache holds, and People took them out. Unread, they keep the device incomplete
     (Session.replica), and the import would say it has not finished loading for as long as People stayed closed
     (review, 19 Dec). */
  var gpsTimer = null;
  function gpsWatch(ctx) {
    if (gpsTimer || !root.document) return;
    var g = gpsOfCopy.get(T().cacheNow()), wait = g ? g.at + GPS_EVERY - Date.now() : 0;
    gpsTimer = setTimeout(function () {
      gpsTimer = null;
      var d = root.document, cache = T().cacheNow(), was = gpsOfCopy.get(cache), C = root.Cache;
      var shown = !!(d && d.querySelector && d.querySelector('[data-control="fleet-people"]'));
      if (!shown && !(was && was.failed && C && C.isUnread && C.isUnread('gpsevents'))) return;
      if (gpsWanted(cache)) gpsRead(ctx);
      gpsWatch(ctx);
    }, wait > 0 ? wait : GPS_EVERY);
  }

  var scoreMemo = { key: null, map: null };

  /* Scores for the whole crew, once per cache change (people.js scoreIndex). Incidents and attendance are grouped once,
     never searched per person; the GPS events come summed up per registration (gpsOf). `rv` is the server's reviews
     answer body, or null. */
  function scores(cache, now, rvBody) {
    var u = T(), CR = root.CrewRv, gps = gpsOf(cache);
    var sig = u.sigOf(CREW_STORES);
    var key = sig === null ? null : sig + '|' + (gps ? gps.id : '-') + '|' + Math.floor(now / 60000) + '|' + (rvBody ? String(rvBody.asOf || 1) : '0');
    if (key !== null && scoreMemo.key === key) return scoreMemo.map;
    var crew = (list(cache.drivers) || []).filter(live), since = now - SCORE_DAYS * DAY, i, r;
    var inc = list(cache.incidents), att = list(cache.attendance);
    var incBy = {}, attBy = {};
    if (inc) for (i = 0; i < inc.length; i++) { r = inc[i]; if (live(r) && r.driverId && isNum(r.at) && r.at >= since) (incBy[r.driverId] || (incBy[r.driverId] = [])).push(r); }
    if (att) for (i = 0; i < att.length; i++) {
      r = att[i];
      if (!live(r) || !r.userId || r.type !== 'in' || !isNum(r.at) || r.at < since) continue;
      var a = attBy[r.userId] || (attBy[r.userId] = { days: 0, late: 0 });
      a.days++; if (r.late) a.late++;
    }
    var regOf = {};
    (list(cache.buses) || []).forEach(function (b) { if (live(b)) regOf[b.id] = normReg(b.regNo); });
    var map = {};
    crew.forEach(function (d) {
      var parts = [], pen = 0, j;
      var rp = rvBody && CR && CR.personOf ? CR.personOf(rvBody, d.id) : null;
      if (rp && isNum(rp.score)) parts.push({ id: 'rv', sub: rp.score });
      else parts.push({ id: 'rv', sub: null });
      var incs = incBy[d.id] || [];
      for (j = 0; j < incs.length; j++) pen += INCIDENT[incs[j].type] || INCIDENT.other;
      parts.push({ id: 'inc', sub: inc ? Math.max(0, 100 - pen) : null });
      var at = attBy[d.userId || ''];
      parts.push({ id: 'att', sub: at && at.days ? Math.round(100 * (1 - at.late / at.days)) : null });
      if (!gps) parts.push({ id: 'gps', sub: null });
      else if (d.crewRole === 'conductor' || !d.busId) parts.push({ id: 'gps', sub: 100 });
      else parts.push({ id: 'gps', sub: Math.max(0, 100 - Math.min(GPS_PEN_CAP, gpsPenalty(gps.by[regOf[d.busId] || ''], since))) });
      var sum = 0, known = 0;
      parts.forEach(function (p) { if (isNum(p.sub)) { sum += p.sub; known++; } });
      map[d.id] = { id: d.id, score: known ? Math.round(sum / known) : null, known: known, total: parts.length, incidents: incs.length, days: at ? at.days : null, parts: parts };
    });
    if (key !== null) scoreMemo = { key: key, map: map };
    return map;
  }

  function rvBody() {
    var CR = root.CrewRv;
    try { var a = CR && CR.ensure ? CR.ensure() : null; return a && a.body && Array.isArray(a.body.reviews) ? a.body : null; } catch (e) { return null; }
  }

  function crewRows(cache, now, can, coming) {
    var seats = root.Seats ? root.Seats.of(list(cache.drivers) || []) : null;
    var sc = coming ? {} : scores(cache, now, can('crewPerf') ? rvBody() : null);
    var regOf = {};
    (list(cache.buses) || []).forEach(function (b) { if (live(b)) regOf[b.id] = String(b.regNo || b.id); });
    var all = (list(cache.drivers) || []).filter(live), out = [];
    all.forEach(function (d) {
      var gone = d.status === 'left' || d.status === 'archived';
      var seat = seats ? seats.where(d.id) : null;
      out.push({ d: d, id: d.id, name: String(d.name || d.id), role: d.crewRole === 'conductor' ? 'conductor' : 'driver',
        reg: seat ? regOf[seat.busId] || String(seat.busId) : '', gone: gone, left: d.status === 'left', archived: d.status === 'archived',
        docs: can('manageDrivers') ? docsMissing(d) : false, exp: can('manageDrivers') && !gone ? docsExpiring(d, now) : [],
        face: faceOf(d), sc: sc[d.id] || null });
    });
    return out;
  }

  function viewRows(rows, view) {
    var out = rows.filter(function (r) {
      if (view === 'left') return r.left;
      if (r.gone) return false;
      return view === 'docs' ? r.docs : view === 'expiring' ? r.exp.length > 0 : true;
    });
    out.sort(function (a, b) {
      if (view === 'expiring') return a.exp[0].days - b.exp[0].days || a.name.localeCompare(b.name);
      var x = a.sc && a.sc.score, y = b.sc && b.sc.score;
      var xn = !isNum(x), yn = !isNum(y);
      if (xn && yn) return a.name.localeCompare(b.name);
      if (xn) return 1;
      if (yn) return -1;
      return x - y || a.name.localeCompare(b.name);
    });
    return out;
  }

  function pill(score) {
    if (!isNum(score)) return '<span class="n4-pill n4-pill-none">—</span>';
    return '<span class="n4-pill n4-pill-' + (score < 55 ? 'red' : score < 70 ? 'amber' : 'green') + '">' + score + '</span>';
  }

  function peopleListHtml(rows, can, coming) {
    var K = Kt(), view = viewRows(rows, state.view).filter(function (r) { return matches(state.q, r.name + r.reg); });
    if (!view.length && coming) return K.skeleton(5);
    if (!view.length) return state.q ? K.group({ rows: [K.row({ title: { html: '<span class="k-muted">' + esc(W.t('n4FlNoMatch', [state.q])) + '</span>' } })] })
      : K.empty({ icon: 'people', title: W.t('n4FlNoCrewList') });
    var shown = view.slice(0, state.limit);
    var html = K.group({
      rows: shown.map(function (r) {
        var inc = r.sc ? (r.sc.incidents === 1 ? W.t('n4FlIncOne') : W.t('n4FlInc', [r.sc.incidents])) : '';
        var role = W.t(r.role === 'conductor' ? 'n4FlRoleConductor' : 'n4FlRoleDriver');
        var line = r.reg ? W.t('n4FlOnBus', [role, r.reg]) : role;
        var note = [], red = r.sc && isNum(r.sc.score) && r.sc.score < 55;
        if (r.exp.length) { note.push(expiryNote(r.exp[0])); if (r.exp[0].days < 0) red = true; }
        if (r.docs) note.push(W.t('n4FlDocsMissing'));
        if (r.left) note.push(W.t('n4FlLeft'));
        if (inc && r.sc.incidents > 0) note.push(inc);
        return K.row({
          act: 'n4Person', args: String(r.id), avatar: { id: r.id, name: r.name, src: r.face }, title: r.name,
          sub: { html: esc(line) + (note.length ? '<span class="n4-note' + (red ? ' red' : '') + '">' + esc(note.join(' · ')) + '</span>' : '') },
          right: { html: pill(r.sc ? r.sc.score : null) }
        });
      })
    });
    if (view.length > shown.length) html += '<button type="button" class="k-btn k-btn-plain n4-more" data-act="n4FlMore">' + esc(W.t('n4FlMore', [view.length - shown.length])) + '</button>';
    return html;
  }

  function peopleBody(ctx) {
    var K = Kt(), u = T(), now = ctx.now(), reading = u.ensureLoaded(ctx, CREW_STORES), cache = u.cacheNow();
    if (gpsWanted(cache)) gpsRead(ctx);
    gpsWatch(ctx);
    if (ctx.can('crewPerf') && root.CrewRv && root.CrewRv.ensure) { try { root.CrewRv.ensure(); } catch (e) { /* the score waits for it */ } }
    if (reading || !cache.drivers || gpsFirst(cache)) return K.skeleton(5);
    var coming = arriving(ctx), rows = crewRows(cache, now, ctx.can, coming);
    var chips = [{ id: 'worst', label: W.t('n4FlChipWorst') }];
    if (ctx.can('manageDrivers')) chips.push({ id: 'expiring', label: W.t('n4FlChipExpiring') }, { id: 'docs', label: W.t('n4FlChipDocs') });
    chips.push({ id: 'left', label: W.t('n4FlChipLeft') });
    if (!chips.some(function (c) { return c.id === state.view; })) state.view = 'worst';
    var current = rows.filter(function (r) { return !r.gone; }).length;
    var at = u.lastSyncAt();
    return toolbar(K.search({ id: 'n4-fq', placeholder: W.t('n4FlSearchCrew') }), ctx, 'peopleTool') +
      '<div class="n4-chiprow">' + K.chips({ id: 'n4View', on: state.view, items: chips }) + '</div>' + slotGroup('peopleTop', ctx) +
      '<p class="n4-count">' + esc(coming || W.t('n4FlCrewCount', [u.group(current)])) + '</p>' +
      '<div data-n4-list>' + peopleListHtml(rows, ctx.can, coming) + '</div>' +
      (coming ? '' : '<p class="k-foot">' + esc(W.t('n4FlScoreFoot', [at ? K.ago(at, now) : W.t('justNow')])) + '</p>');
  }

  /* ===== fuel ============================================================================================== */

  function fuelRows(cache) {
    var out = [], i;
    var fuel = list(cache.fuel) || [], def = list(cache.def) || [];
    for (i = 0; i < fuel.length; i++) if (live(fuel[i]) && isNum(fuel[i].at)) out.push({ r: fuel[i], kind: 'fuel' });
    for (i = 0; i < def.length; i++) if (live(def[i]) && isNum(def[i].at)) out.push({ r: def[i], kind: 'def' });
    out.sort(function (a, b) { return b.r.at - a.r.at; });
    return out;
  }

  /* WHEN A FILL WAS LOGGED (owner, 7 Dec: "sometimes he puts 2 or 3 days data together"). `at` is the day of the fill,
     `loggedAt` when it was typed in; a record from before loggedAt existed was typed in when it happened, so its
     loggedAt is its at. */
  function loggedAt(r) { return isNum(r.loggedAt) ? r.loggedAt : r.at; }
  function dayStart(ms) { var d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }
  function daysLate(r) { return Math.round((dayStart(loggedAt(r)) - dayStart(r.at)) / DAY); }
  function dayShort(ms) { return Kt().day(ms); }
  /* The old app's maskAadhaar: only the last four digits are ever drawn. */
  function maskAadhaar(n) { var d = String(n || '').replace(/\D/g, ''); return d.length < 5 ? '' : 'XXXX XXXX ' + d.slice(-4); }
  function dayYear(ms) { return Kt().day(ms, true); }
  function whoName(cache, id) {
    if (id == null || id === '') return '—';
    var us = list(cache.users) || [], i;
    for (i = 0; i < us.length; i++) if (us[i] && String(us[i].id) === String(id)) return String(us[i].name || id);
    return String(id);
  }
  /* "Logged 3 h ago by {who}". In Hindi only a date on its own takes को ("5 दिस॰ 2025 को"). "3 घंटे पहले", "कल 14:05 बजे" and
     "2 दिस॰, 09:05 बजे" stand without it, and the line put it after each of them (review, 22 Dec 2026). Kit.ago writes a
     date on its own, the same as Kit.day, for what is over a year old. */
  function loggedText(cache, r, now) {
    var who = whoName(cache, r.by != null ? r.by : r._createdBy), late = daysLate(r), when = Kt().ago(loggedAt(r), now);
    if (when && when === dayYear(loggedAt(r))) when = W.t('n4FlOnDay', [when]);
    return late > 0 ? W.t('n4FlLoggedLate', [when, who, late]) : W.t('n4FlLoggedLine', [when, who]);
  }
  /* the fill typed in last, of either kind -> {r, kind} or null */
  function lastLogged(cache) {
    var best = null;
    fuelRows(cache).forEach(function (e) { if (!best || loggedAt(e.r) > loggedAt(best.r)) best = e; });
    return best;
  }

  /* TRIPS (saathi-next-diesel-ux.md 4). A trip is the run between two diesel fills of one bus: km is this fill's reading
     less the last reading before it, litres are this fill's plus any fill in between with no reading (or an old record
     marked part fill), which ride into it. km/l only inside Odo's band (Odo rule 1: a denominator is never defaulted).
     fills: the fuel store. -> {byFill: {fillId: trip}, byBus: {busId: [trip, oldest first]}}
     trip: {id, busId, at, km, litres, kmpl, why, prevId}; why '' when there is a figure, else first|noodo|part|back|same|odd.
     prevId: the fill whose reading this one is weighed from (the last reading before it), null when there is none. */
  function trips(fills) {
    var band = root.Odo && root.Odo.BAND ? root.Odo.BAND : { min: 1.5, max: 12 };
    var groups = {}, byFill = {}, byBus = {}, i;
    for (i = 0; i < (fills || []).length; i++) {
      var f = fills[i];
      if (!live(f) || !isNum(f.at) || f.busId == null) continue;
      (groups[f.busId] || (groups[f.busId] = [])).push(f);
    }
    Object.keys(groups).forEach(function (k) {
      var seq = groups[k].sort(function (a, b) { return a.at - b.at; }), prev = null, prevId = null, pend = 0, out = [];
      seq.forEach(function (f) {
        var l = isNum(f.litres) && f.litres > 0 ? f.litres : 0, odo = isNum(f.odometer) && f.odometer > 0 ? f.odometer : null;
        var t = { id: f.id, busId: f.busId, at: f.at, km: null, litres: null, kmpl: null, why: '', prevId: prevId };
        if (odo === null) { pend += l; t.why = 'noodo'; }
        else if (f.full === false) { pend += l; t.why = 'part'; }
        else if (prev === null) { t.why = 'first'; prev = odo; prevId = f.id; pend = 0; }
        else if (odo < prev) { t.why = 'back'; prev = odo; prevId = f.id; pend = 0; }
        else if (odo === prev) { t.why = 'same'; pend += l; }
        else {
          t.km = odo - prev; t.litres = pend + l;
          var q = t.litres > 0 ? t.km / t.litres : null;
          if (q !== null && q >= band.min && q <= band.max) t.kmpl = q; else t.why = 'odd';
          prev = odo; prevId = f.id; pend = 0;
        }
        byFill[f.id] = t; out.push(t);
      });
      byBus[k] = out;
    });
    return { byFill: byFill, byBus: byBus };
  }

  /* km over litres of the trips that have a figure, at or after `since` -> {km, litres, kmpl} or null */
  function tripsKmpl(list_, since) {
    var km = 0, lit = 0;
    (list_ || []).forEach(function (t) { if (t.kmpl !== null && t.at >= since) { km += t.km; lit += t.litres; } });
    return lit > 0 ? { km: km, litres: lit, kmpl: km / lit } : null;
  }

  function kmplText(q) { return W.t('n4FlKmpl', [root.fmt && root.fmt.oneDecimal ? root.fmt.oneDecimal(q) : String(Math.round(q * 10) / 10)]); }

  function tripWhy(t) {
    if (!t) return '';
    if (t.why === 'odd') return W.t('n4FlTripOdd', [T().group(t.km), T().group(Math.round(t.litres * 10) / 10)]);
    return W.t({ first: 'n4FlTripNoPrev', noodo: 'n4FlTripNoOdo', part: 'n4FlTripPart', back: 'n4FlTripBack', same: 'n4FlTripSame' }[t.why] || 'n4FlTripNoOdo');
  }

  function monthStart(now) { var d = new Date(now); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); }

  /* The Fuel page's figures. -> {monthL, monthRs, fleet, buses: [{busId, reg, last, kmpl30}], check: [{busId, reg, why, at}]};
     at: of the fill that closes the trip `why` is about. */
  function fuelStats(cache, now) {
    var fuel = list(cache.fuel) || [], tr = trips(fuel), ms = monthStart(now), since30 = now - 30 * DAY;
    var regOf = {};
    (list(cache.buses) || []).forEach(function (b) { if (live(b)) regOf[b.id] = String(b.regNo || b.id); });
    var monthL = 0, monthRs = 0, any = false;
    fuel.forEach(function (f) {
      if (!live(f) || !isNum(f.at) || f.at < ms) return;
      any = true;
      if (isNum(f.litres)) monthL += f.litres;
      if (isNum(f.cost)) monthRs += f.cost;
    });
    var all = [], buses = [], check = [];
    Object.keys(tr.byBus).forEach(function (k) {
      var ts = tr.byBus[k]; all = all.concat(ts);
      var recent = ts.filter(function (t) { return t.at >= since30; });
      if (!recent.length) return;
      var agg = tripsKmpl(ts, since30), lastOk = null, lastAny = recent[recent.length - 1], i;
      for (i = ts.length - 1; i >= 0; i--) if (ts[i].kmpl !== null) { lastOk = ts[i]; break; }
      var busId = recent[0].busId, reg = regOf[busId] || String(busId);
      if (agg) buses.push({ busId: busId, reg: reg, last: lastOk, kmpl30: agg.kmpl });
      else check.push({ busId: busId, reg: reg, why: tripWhy(lastAny), at: lastAny.at });
    });
    buses.sort(function (a, b) { return a.kmpl30 - b.kmpl30 || a.reg.localeCompare(b.reg); });
    check.sort(function (a, b) { return a.reg.localeCompare(b.reg); });
    var fleet = tripsKmpl(all, ms);
    return { monthL: any ? monthL : null, monthRs: any ? monthRs : null, fleet: fleet, buses: buses, check: check, trips: tr };
  }

  function fuelBody(ctx) {
    var K = Kt(), u = T(), now = ctx.now(), reading = u.ensureLoaded(ctx, FUEL_STORES), cache = u.cacheNow();
    if (reading || !cache.fuel || !cache.buses) return K.skeleton(4);
    var regOf = {};
    (list(cache.buses) || []).forEach(function (b) { if (live(b)) regOf[b.id] = String(b.regNo || b.id); });
    var coming = arriving(ctx), st = fuelStats(coming ? {} : cache, now);
    var tiles = '<div class="k-tiles">' +
      K.tile({ label: W.t('n4FlMonthL'), value: st.monthL === null ? '—' : W.t('n4FlLitresV', [u.group(Math.round(st.monthL))]) }) +
      (ctx.can('money') ? K.tile({ label: W.t('n4FlMonthRs'), value: st.monthRs === null ? '—' : u.lakh(st.monthRs, 2) }) : '') +
      K.tile({ label: W.t('n4FlFleetKmpl'), value: st.fleet ? kmplText(st.fleet.kmpl) : '—' }) + '</div>';
    var shown = state.fuelAll ? st.buses : st.buses.slice(0, 8);
    var busRowsH = shown.map(function (b) {
      return K.row({ act: 'n4Bus', args: String(b.busId), title: b.reg, sub: b.last ? W.t('n4FlLastTrip', [kmplText(b.last.kmpl)]) : undefined, right: { text: kmplText(b.kmpl30) }, chevron: true });
    });
    var byBus = busRowsH.length ? K.group({ head: W.t('n4FlByBus'), rows: busRowsH }) +
      (st.buses.length > shown.length ? '<button type="button" class="k-btn k-btn-plain n4-more" data-act="n4FuelAll">' + esc(W.t('n4FlMore', [st.buses.length - shown.length])) + '</button>' : '') : '';
    /* who may put a fill right goes to the month of the trip the row names (diesel calendar, UI 4.2), the others to the bus */
    var toCal = ctx.can('editFuelFill');
    var toCheck = st.check.length ? K.group({ head: W.t('n4FlToCheck'), rows: st.check.map(function (c) {
      return K.row({ act: toCal ? 'n4Cal' : 'n4Bus', args: toCal ? c.busId + '|' + c.at : String(c.busId), title: c.reg, sub: c.why, chevron: true });
    }) }) : '';
    var all = fuelRows(cache), last = coming ? null : lastLogged(cache);
    var lastRows = last ? [K.row({
      act: 'n4Fill', args: last.kind + ':' + last.r.id, icon: { name: 'clock', tone: 'grey' }, title: W.t('n4FlLastLogged'),
      sub: W.t('n4FlLastLoggedSub', [regOf[last.r.busId] || String(last.r.busId || ''), whoName(cache, last.r.by != null ? last.r.by : last.r._createdBy)]),
      right: { text: K.ago(loggedAt(last.r), now) }, chevron: true
    })] : [];
    /* the slot fuelTop (diesel calendar, UI 2.5): rows from other files under the last fill, a group of their own without one */
    if (typeof App !== 'undefined' && App.slotRows) lastRows = lastRows.concat(App.slotRows('fuelTop', ctx));
    var lastH = lastRows.length ? K.group({ rows: lastRows }) : '';
    var rows = all.slice(0, state.fuelHist).map(function (e) {
      var r = e.r, t = e.kind === 'fuel' ? st.trips.byFill[r.id] : null;
      var trip = t && t.km !== null ? ' · ' + W.t('n4FlTripKm', [u.group(t.km)]) + (t.kmpl !== null ? ' · ' + kmplText(t.kmpl) : '') : '';
      var line1 = dayShort(r.at) + ' · ' + W.t('n4FlLitresV', [isNum(r.litres) ? u.group(Math.round(r.litres * 10) / 10) : '—']) + (e.kind === 'def' ? ' · ' + W.t('n4FlAdblue') : trip);
      return K.row({
        act: 'n4Fill', args: e.kind + ':' + r.id, title: regOf[r.busId] || String(r.busId || ''),
        sub: { html: esc(line1) + '<span class="n4-l2' + (daysLate(r) > 0 ? ' n4-late' : '') + '">' + esc(loggedText(cache, r, now)) + '</span>' },
        right: { text: isNum(r.cost) ? u.rupees(r.cost) : '—' }, chevron: true
      });
    });
    var moreHist = all.length > rows.length ? '<button type="button" class="k-btn k-btn-plain n4-more" data-act="n4FuelHist">' + esc(W.t('n4FlMore', [Math.min(20, all.length - rows.length)])) + '</button>' : '';
    var logBtn = ctx.can('addFuel') ? '<div class="n4-fuelbtn">' + K.button({ label: W.t('n4FlFuelLog'), icon: 'plus', act: 'n4FuelNew' }) + '</div>' : '';
    return logBtn + (coming ? '<p class="n4-count">' + esc(coming) + '</p>' : '') + lastH + tiles + byBus + toCheck +
      (rows.length ? K.group({ head: W.t('n4FlFillHistory'), rows: rows }) + moreHist : coming ? K.skeleton(3) : K.empty({ icon: 'fuel', title: W.t('n4FlFuelNone') })) +
      slotGroup('fuelFoot', ctx);
  }

  /* fuel.js validateFill, for this form: strings as typed -> {ok, reason, litres, cost, odo, full}. `last` is the
     highest reading held for the bus (or null); `broken` a bus whose odometer is marked broken.
     For the diesel calendar, each off unless given (UI 2.4): `anyPast` lifts the 31 days; `minDay` ('yyyy-mm-dd' or ms)
     is the first day that may be picked, weighed with the day's other checks, which need `now`; `lastAt` is the day of the
     fill `last` was read on: the refusal names it, and `again` is what the first Save says. */
  function validateFill(v, c) {
    c = c || {};
    var out = { ok: false, reason: '', litres: null, cost: null, odo: null, full: null };
    /* "1,23,456", "9 000" and "₹9,000" are numbers as people type them (owner, 11 Dec: the form would not save) */
    function clean(x) { return String(x == null ? '' : x).replace(/[,\s\u20B9]/g, ''); }
    var lit = /^(\d+\.?\d*|\.\d+)$/.test(clean(v.litres)) ? Number(clean(v.litres)) : null;
    var cost = /^(\d+\.?\d*|\.\d+)$/.test(clean(v.cost)) ? Number(clean(v.cost)) : null;
    /* diesel: the reading is always asked and required (owner, 7 Dec); AdBlue: optional, skipped on a bus marked broken */
    /* "No km reading" ticked (owner, 7 Dec 3:52 PM): the fill is saved without one; its litres ride into the next trip */
    var needOdo = v.kind !== 'def' && !v.noKm;
    var odoText = v.noKm || (c.broken && v.kind === 'def') ? '' : clean(v.odometer);
    var odo = null;
    if (!v.busId) { out.reason = W.t('n4FlNeedBus'); return out; }
    /* the day of the fill (yyyy-mm-dd), when the form has one: not after today, not more than 31 days back */
    if (v.day != null && v.day !== '' && isNum(c.now)) {
      var dms = midnight(v.day);
      if (dms === null || dms > dayStart(c.now)) { out.reason = W.t('n4FlDateFuture'); return out; }
      var min = isNum(c.minDay) ? dayStart(c.minDay) : midnight(c.minDay);
      if (min !== null && dms < min) { out.reason = W.t('dcDateMin', [dayYear(min)]); return out; }
      if (!c.anyPast && dms < dayStart(c.now) - 31 * DAY) { out.reason = W.t('n4FlDateOld'); return out; }
    }
    if (lit === null || !(lit > 0)) { out.reason = W.t('n4FlNeedLitres'); return out; }
    /* the amount may be left empty and is then 0, as in the original app (owner, 14 Dec); text that is not a number is refused */
    if (cost === null && clean(v.cost) !== '') { out.reason = W.t('n4FlNeedRupees'); return out; }
    if (cost === null) cost = 0;
    if (needOdo && odoText === '') { out.reason = W.t('n4FlNeedKm'); return out; }
    if (odoText !== '') {
      if (!/^\d+$/.test(odoText)) { out.reason = W.t('n4FlOdoDigits'); return out; }
      var n = Number(odoText);
      if (n > 0) {
        var O = root.Odo;
        /* lower than the last: refused, unless the person says the last reading is the wrong one (owner, 11 Dec: a wrong
           reading on the bus, from a photo or a typo, had stopped every fill for it) */
        if (isNum(c.last) && c.last > 0 && O && O.check(c.last, n, 0)) {
          if (!c.allowLower) {
            out.lower = c.last;
            if (!isNum(c.lastAt)) { out.reason = W.t('n4FlOdoLower', [T().group(c.last)]); return out; }
            out.reason = W.t('dcOdoLowerOn', [T().group(c.last), dayShort(c.lastAt)]);
            out.again = W.t('dcAgainLower', [T().group(c.last), dayShort(c.lastAt)]);
            return out;
          }
          out.belowLast = c.last;
        }
        /* higher than a later fill (a fill dated back): refused, unless the person says the later reading is the wrong one
           (owner's video, 12 Dec: a back-dated fill above a wrong later reading could not be saved at all) */
        if (isNum(c.next) && c.next > 0 && n > c.next) {
          /* the date is the likelier mistake than the later reading (staff recording, 12 Dec 5:46 PM: the sheet had the later
             reading as this fill's previous one), so the reason names that fill's day and asks for the date first */
          if (!c.allowHigher) { out.reason = isNum(c.nextAt) ? W.t('n4FlOdoHigherOn', [T().group(c.next), dayShort(c.nextAt)]) : W.t('n4FlOdoHigher', [T().group(c.next)]); out.higher = c.next; return out; }
          out.aboveNext = c.next;
        }
        odo = n;
      } else if (needOdo) { out.reason = W.t('n4FlNeedKm'); return out; }
    }
    out.ok = true; out.litres = lit; out.cost = cost; out.odo = odo;
    return out;
  }

  /* the floor for a new reading; the diesel form asks a broken-marked bus too (owner, 7 Dec), so the flag is not read here */
  /* `at` (optional): a fill dated back is checked against the fills before that day only, and nextReading gives the
     lowest reading after it, which it may not pass. The bus's own reading is today's, so it bounds only a fill for today. */
  function lastReading(bus, fills, at) {
    if (!bus) return null;
    var best = !isNum(at) && isNum(bus.odometer) && bus.odometer > 0 ? bus.odometer : null;
    for (var i = 0; i < fills.length; i++) {
      var f = fills[i];
      if (!live(f) || f.busId !== bus.id || !isNum(f.odometer) || !(f.odometer > 0)) continue;
      if (isNum(at) && isNum(f.at) && f.at > at) continue;
      if (best === null || f.odometer > best) best = f.odometer;
    }
    return best;
  }
  /* the reading the new one is checked against, with its day and where it came from -> {km, at, from} or null */
  function lastInfo(bus, fills, at) {
    if (!bus) return null;
    var best = !isNum(at) && isNum(bus.odometer) && bus.odometer > 0 ? { km: bus.odometer, at: isNum(bus.odometerAt) ? bus.odometerAt : null, from: 'bus' } : null;
    for (var i = 0; i < fills.length; i++) {
      var f = fills[i];
      if (!live(f) || f.busId !== bus.id || !isNum(f.odometer) || !(f.odometer > 0)) continue;
      if (isNum(at) && isNum(f.at) && f.at > at) continue;
      if (best === null || f.odometer > best.km) best = { km: f.odometer, at: isNum(f.at) ? f.at : null, from: 'fill' };
    }
    return best;
  }
  function lastKmText(info, hasBus) {
    if (!hasBus) return '';
    if (!info) return W.t('n4FlLastKmNone');
    return W.t('n4FlLastKm', [T().group(info.km), info.at !== null ? dayShort(info.at) : '—']);
  }
  function lowerBox(km, on) {
    return '<label class="fl-switch"><input type="checkbox" id="n4-lowerok" data-control="fuel-lowerok"' + (on ? ' checked' : '') + '><span>' + esc(W.t('n4FlLowerOk', [T().group(km)])) + '</span></label>';
  }
  function higherBox(km, at, on) {
    return '<label class="fl-switch"><input type="checkbox" id="n4-higherok" data-control="fuel-higherok"' + (on ? ' checked' : '') + '><span>' + esc(W.t('n4FlHigherOk', [T().group(km), isNum(at) ? dayShort(at) : '—'])) + '</span></label>';
  }
  function noKmBox(on) {
    return '<label class="fl-switch"><input type="checkbox" id="n4-nokm" data-control="fuel-nokm"' + (on ? ' checked' : '') + '><span>' + esc(W.t('n4FlNoKm')) + '</span></label>';
  }

  function fullBox(on) {
    return '<label class="fl-switch"><input type="checkbox" id="n4-full" data-control="fuel-full"' + (on ? ' checked' : '') + '><span>' + esc(W.t('n4FlFull')) + '</span></label>';
  }

  /* THE ORIGINAL APP'S PANEL under the reading (app.js fuelOdoPanel), redrawn on every key so the person at the pump sees
     the run and the km/l while the slip is still in their hand. o: {at, odo, litres, full, off}; odo and litres are
     numbers or null; o.ref (lastInfo) is the reading the Save checks against, which may be the bus's own (a job card's) and
     higher than the last fill's: then it is said too, and the run is counted from it, so the panel and Save agree.
     The figures come from trips(), the same code the Diesel page uses, so the two never disagree. o.coming: the bus's
     fills are still arriving (arriving()), and that is all it says: the last one here may not be the last. */
  function panelHtml(bus, fills, o) {
    if (!bus) return '';
    o = o || {};
    var u = T();
    function wrap(inner) { return '<div class="n4-fpanel" id="n4-panel" aria-live="polite">' + inner + '</div>'; }
    function line(word) { return wrap('<p class="n4-fp-one">' + esc(W.t(word)) + '</p>'); }
    function row(label, fig, red) { return '<div class="n4-fp-r"><span>' + esc(label) + '</span><b' + (red ? ' class="n4-fp-red"' : '') + '>' + esc(fig) + '</b></div>'; }
    function soft(word) { return { html: '<i>' + esc(W.t(word)) + '</i>' }; }
    function rowH(label, fig, red) { return typeof fig === 'string' ? row(label, fig, red) : '<div class="n4-fp-r"><span>' + esc(label) + '</span>' + fig.html + '</div>'; }
    if (o.off) return line('n4FlPnOdoOff');
    if (o.coming) return wrap('<p class="n4-fp-one">' + esc(o.coming) + '</p>');
    var mine = (fills || []).filter(function (f) { return live(f) && f.busId === bus.id && isNum(f.at); });
    var at = isNum(o.at) ? o.at : Infinity, last = null;
    mine.forEach(function (f) { if (isNum(f.odometer) && f.odometer > 0 && f.at <= at && (!last || f.at > last.at)) last = f; });
    if (!last) return line('n4FlPnFirst');
    var odo = isNum(o.odo) && o.odo > 0 ? o.odo : null, lit = isNum(o.litres) && o.litres > 0 ? o.litres : null;
    var ref = o.ref && isNum(o.ref.km) && o.ref.km > last.odometer ? o.ref : null;
    var run = odo === null ? null : odo - (ref ? ref.km : last.odometer), back = run !== null && run < 0;
    var usualT = tripsKmpl(trips(mine).byBus[bus.id], 0), usual = usualT ? usualT.kmpl : null;
    var tank = soft(odo === null ? 'n4FlPnTypeOdo' : 'n4FlPnTypeLitres'), low = false;
    if (back) tank = '—';
    else if (o.full === false) tank = soft('n4FlPnPart');
    else if (odo !== null && run > 0 && lit !== null) {
      var t = trips(mine.concat([{ id: '\u0000new', busId: bus.id, at: isNum(o.at) ? o.at : Date.now(), litres: lit, odometer: odo }])).byFill['\u0000new'];
      var q = t && t.km !== null && t.litres > 0 ? t.km / t.litres : null;
      if (q !== null) { tank = kmplText(q); low = t.kmpl === null || (usual !== null && q < usual * 0.8); }
    }
    var lastFig = u.group(last.odometer) + ' km' + (isNum(last.litres) && last.litres > 0 ? ' · ' + W.t('n4FlLitresV', [u.group(Math.round(last.litres * 10) / 10)]) : '');
    return wrap(
      row(W.t('n4FlPnLast') + ' · ' + dayShort(last.at) + (last.pump ? ' · ' + String(last.pump) : ''), lastFig) +
      (ref ? row(W.t('n4FlPnRef') + (ref.at !== null ? ' · ' + dayShort(ref.at) : ''), u.group(ref.km) + ' km') : '') +
      rowH(W.t('n4FlPnSince'), run === null ? soft('n4FlPnTypeOdo') : (back ? W.t('n4FlPnBack') : u.group(run) + ' km'), back) +
      rowH(W.t('n4FlPnTank'), tank, low) +
      (usual !== null ? '<p class="n4-fp-usual">' + esc(W.t('n4FlPnUsual', [root.fmt && root.fmt.oneDecimal ? root.fmt.oneDecimal(usual) : String(Math.round(usual * 10) / 10)])) + '</p>' : ''));
  }

  /* a day written yyyy-mm-dd -> its local midnight, or null for what is not one */
  function midnight(day) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ''));
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : null;
  }
  /* the moment a fill dated `day` (yyyy-mm-dd) is put at: now for today, else that day at the same time of day, so
     two fills typed for one day keep the order they were typed in. null for a day that is not a date. */
  function fillAt(day, now) {
    var d = midnight(day);
    if (d === null) return null;
    return d === dayStart(now) ? now : d + (now - dayStart(now));
  }
  /* where a fill dated back goes. fillAt puts it at the time of day it is typed; when that day already has a fill for the
     bus, the km reading decides which came first, since a reading only goes up: after every fill that day with a reading
     at or below it, before every one above it (staff recording, 12 Dec 5:46 PM: a fill typed in the evening for a day
     whose own fill was logged later in that day was put first, and that fill's correct, lower reading read as "later"
     and wrong). Readings that day already out of order leave fillAt's moment. A fill for today is now. */
  function placeAt(bus, fills, day, now, km) {
    var at = fillAt(day, now);
    return at === null || dayStart(at) >= dayStart(now) ? at : placeIn(bus, fills, at, km);
  }
  /* the moment `at`, or the nearest to it that the readings of the bus's other fills that day allow */
  function placeIn(bus, fills, at, km) {
    if (!bus || !isNum(km) || !(km > 0)) return at;
    var d0 = dayStart(at), after = null, before = null;
    for (var i = 0; i < fills.length; i++) {
      var f = fills[i];
      if (!live(f) || f.busId !== bus.id || !isNum(f.odometer) || !(f.odometer > 0) || !isNum(f.at) || dayStart(f.at) !== d0) continue;
      if (f.odometer <= km) { if (after === null || f.at > after) after = f.at; }
      else if (before === null || f.at < before) before = f.at;
    }
    if (after !== null && before !== null && after >= before - 1) return at;
    if (after !== null && at <= after) at = after + 1;
    if (before !== null && at >= before) at = before - 1;
    return Math.max(d0, Math.min(at, d0 + DAY - 1));
  }
  function nextInfo(bus, fills, at) {
    if (!bus || !isNum(at)) return null;
    var best = null;
    for (var i = 0; i < fills.length; i++) {
      var f = fills[i];
      if (!live(f) || f.busId !== bus.id || !isNum(f.odometer) || !(f.odometer > 0) || !isNum(f.at) || f.at <= at) continue;
      if (best === null || f.odometer < best.km) best = { km: f.odometer, at: f.at };
    }
    return best;
  }
  function nextReading(bus, fills, at) { var n = nextInfo(bus, fills, at); return n ? n.km : null; }

  function newId(p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  /* ===== reviews =========================================================================================== */

  function stars(n) {
    var s = '', i;
    for (i = 1; i <= 5; i++) s += '<span class="n4-star' + (i <= n ? ' on' : '') + '">' + Ic('star', 16) + '</span>';
    return '<span class="n4-stars" role="img" aria-label="' + esc(W.t('n4FlRvStars', [n])) + '">' + s + '</span>';
  }

  /* The day of the journey the review is about: the booking's own board time first, the answer's date after (reviews.js
     viewRow). A date that cannot be read is no date, never today's. */
  function reviewDay(r) {
    var ms = null, m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(r.boardAt || r.date || ''));
    if (m) ms = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
    return { ms: ms, text: ms === null ? '' : Kt().day(ms) };
  }

  /* what somebody wrote, or nothing: a field that holds no text is no text, never "[object Object]" */
  function text1(v) { return typeof v === 'string' || typeof v === 'number' ? String(v) : ''; }
  function crewIdsOf(r) {
    return (Array.isArray(r.crew) ? r.crew : []).map(function (c) { return c && c.crewId != null ? String(c.crewId) : ''; }).filter(Boolean);
  }

  /* The reviews of one answer of the server's, newest first, and the crew's names beside them: { names, all: [{ r, ms,
     ids, hay }], by: person id -> theirs }. Made once and kept until the answer or the crew list is another one: a search
     draws at every letter, and putting thousands of reviews in order for each is most of what a letter would cost. `hay` is
     the text a search looks in (next/sheets/reviewfind.js textOf), made for a review the first time one asks. */
  var rvIx = null;
  function reviewIndex(body, drivers) {
    if (rvIx && rvIx.body === body && rvIx.drivers === drivers) return rvIx;
    var names = Object.create(null), by = Object.create(null);
    (list(drivers) || []).forEach(function (d) { if (live(d)) names[d.id] = text1(d.name) || String(d.id); });
    var all = body.reviews.filter(function (r) { return !!r && typeof r === 'object'; }).map(function (r) { return { r: r, ms: reviewDay(r).ms, ids: crewIdsOf(r), hay: null }; });
    all.sort(function (x, y) { return (y.ms || 0) - (x.ms || 0); });
    all.forEach(function (e) {
      e.ids.forEach(function (id, i) { if (e.ids.indexOf(id) === i) (by[id] || (by[id] = [])).push(e); });
    });
    rvIx = { body: body, drivers: drivers, names: names, all: all, by: by };
    return rvIx;
  }
  /* every review of this answer traced to one person, newest first: the person sheet's three, its "See all", and that sheet */
  function reviewsOf(body, drivers, id) { return reviewIndex(body, drivers).by[String(id)] || []; }

  /* Calls fn once a frame however often it is asked for within one: letters typed faster than a slow PC draws make one
     drawing, not one each. Not under a press either (kit.js afterPress). With no frames to wait for (the node suites) fn
     runs at once. */
  function perFrame(fn) {
    var asked = false;
    function go() { asked = false; Kt().afterPress(fn); }
    return function () {
      if (asked) return;
      if (typeof root.requestAnimationFrame !== 'function') { go(); return; }
      asked = true;
      root.requestAnimationFrame(go);
    };
  }

  /* One review: its stars and day, the words, then the bus and the crew it is traced to. `under` is what the screen puts
     below (Reviews: S2's action buttons); the sheet of one person's reviews puts nothing. */
  function rvCard(r, names, coming, under) {
    var tags = '', said = text1(r.comment), reg = text1(r.regNo);
    if (reg) tags += '<span class="k-badge k-b-grey">' + esc(reg) + '</span>';
    crewIdsOf(r).forEach(function (id) { tags += '<span class="k-badge k-b-grey">' + esc(names[id] || coming || W.t('n4FlRvNobody')) + '</span>'; });
    if (!tags) tags = '<span class="k-badge k-b-grey">' + esc(W.t('n4FlRvNobody')) + '</span>';
    return '<div class="n4-card n4-rv">' + '<div class="n4-rv-h">' + (isNum(r.stars) ? stars(r.stars) : '') + '<span class="n4-rv-w">' + esc(reviewDay(r).text) + '</span></div>' +
      (said ? '<p class="n4-rv-t">\u201c' + esc(said) + '\u201d</p>' : '') + '<div class="n4-rv-g">' + tags + '</div>' + (under || '') + '</div>';
  }

  function reviewsAnswer() {
    var CR = root.CrewRv;
    try { return CR && CR.ensure ? CR.ensure() : null; } catch (e) { return null; }
  }
  function reviewsBody(ctx) {
    var K = Kt(), u = T(), reading = u.ensureLoaded(ctx, ['drivers']);
    var a = reviewsAnswer();
    if (reading || !a || !a.body || !Array.isArray(a.body.reviews)) {
      var why = a && a.state === 'offline' ? 'n4FlRvOffline' : (a && a.state === 'failed' ? 'n4FlRvFailed' : 'n4FlRvAsking');
      return (a && (a.state === 'offline' || a.state === 'failed')) ? K.empty({ icon: 'cloud-off', title: W.t(why) }) : K.skeleton(3) + '<p class="k-foot">' + esc(W.t('n4FlRvAsking')) + '</p>';
    }
    if (root.NextReviewFind && root.NextReviewFind.prepare) {
      var ix = reviewIndex(a.body, u.cacheNow().drivers);
      if (!ix.ready) { ix.ready = true; root.NextReviewFind.prepare(ix.all, ix.names, function () { return rvIx === ix; }); }
    }
    /* the box is outside what a letter draws again, so the cursor and the keyboard stay (parity UI 9.1) */
    return (root.NextReviewFind && root.NextReviewFind.textOf ? K.search({ id: 'n4-rvq', placeholder: W.t('rfSearch') }) : '') +
      '<div id="n4-rv-list">' + reviewsList(ctx, a.body) + '</div>';
  }
  /* Under the search box: the chips, each with the number of matches under it, the cards, and Show more. */
  function reviewsList(ctx, body) {
    var K = Kt(), F = root.NextReviewFind, coming = arriving(ctx), ix = reviewIndex(body, T().cacheNow().drivers);
    var ws = F && F.words ? F.words(state.rvQ) : [], all = ix.all;
    if (ws.length) all = all.filter(function (e) { return F.found(e, ws, ix.names); });
    var low = all.filter(function (e) { return isNum(e.r.stars) && e.r.stars <= 2; });
    var untraced = all.filter(function (e) { return !e.ids.length; });
    var which = state.rv === 'low' ? low : state.rv === 'untraced' ? untraced : all;
    /* a name typed while the crew are still on their way finds nobody yet: no number, and not "Nothing matches" */
    var unsure = ws.length > 0 && !!coming;
    function chip(id, word, l) { var o = { id: id, label: W.t(word) }; if (!unsure) o.count = l.length; return o; }
    var chips = K.chips({ id: 'n4Rv', on: state.rv, items: [chip('all', 'n4FlRvAll', all), chip('low', 'n4FlRvLow', low), chip('untraced', 'n4FlRvUntraced', untraced)] });
    var shown = which.slice(0, state.rvShown);
    var cards = shown.map(function (e) {
      var r = e.r;
      return rvCard(r, ix.names, coming,
        /* reviewActions (gaps UI 2.2): S2's button row under the tags, '' for a review traced to nobody or a reader with neither cap */
        (typeof NextCrew !== 'undefined' && NextCrew.reviewButtons ? NextCrew.reviewButtons(ctx, r) : ''));
    }).join('');
    var out = '<div class="n4-chiprow">' + chips + '</div>';
    if (cards) {
      return out + '<div class="n4-rvs">' + cards + '</div>' +
        (which.length > shown.length ? '<button type="button" class="k-btn k-btn-plain n4-more" data-act="n4RvMore">' + esc(W.t('n4FlRvSeeAll', [Math.min(RV_CAP, which.length - shown.length)])) + '</button>' : '');
    }
    if (unsure) return out + '<p class="n4-count">' + esc(coming) + '</p>' + K.skeleton(3);
    if (ws.length && !all.length) return out + '<p class="k-foot">' + esc(W.t('shNothing', [String(state.rvQ).replace(/^\s+|\s+$/g, '')])) + '</p>';
    return out + K.empty({ icon: 'star', title: W.t('n4FlRvNone', [W.t(state.rv === 'low' ? 'n4FlRvLow' : state.rv === 'untraced' ? 'n4FlRvUntraced' : 'n4FlRvAll')]) });
  }

  /* ===== the screens ======================================================================================= */

  function show(o) {
    o = o || {};
    if (o.seg) { state.seg = String(o.seg); state.q = ''; state.limit = CAP; state.rvShown = RV_CAP; }
    state.chip = o.chip || null;
  }

  /* Each segment sits in a wrapper that names its control, so the control is in the markup while the segment is still
     loading or has nothing to say: a control that appears only once the data does is a control that cannot be found. */
  function bodyOf(seg, ctx) {
    if (seg === 'people') return '<div data-control="fleet-people">' + peopleBody(ctx) + '</div>';
    if (seg === 'fuel') return '<div data-control="fleet-fuel">' + fuelBody(ctx) + '</div>';
    if (seg === 'reviews') return '<div data-control="fleet-reviews">' + reviewsBody(ctx) + '</div>';
    if (seg === 'money') return root.NextMoney ? root.NextMoney.body(ctx) : '';
    if (seg === 'stock') return '<div data-control="fleet-stock">' + (root.NextStock ? root.NextStock.body(ctx) : '') + '</div>';
    return '<div data-control="fleet-buses">' + busesBody(ctx) + '</div>';
  }

  /* One delegated wiring for every body here. A change of search or chip repaints only the list, so the box keeps focus. */
  function wire(el, ctx, seg, repaintAll) {
    var K = Kt(), u = T();
    function repaintList() {
      var host = el.querySelector('[data-n4-list]');
      if (!host) { repaintAll(); return; }
      var cache = u.cacheNow(), now = ctx.now(), coming = arriving(ctx);
      host.innerHTML = seg === 'people' ? peopleListHtml(crewRows(cache, now, ctx.can, coming), ctx.can, coming) : busListHtml(busRows(cache, now, coming, insuranceStates(ctx, cache)), coming);
    }
    var box = el.querySelector('#n4-fq');
    if (box) {
      box.value = state.q;
      box.addEventListener('input', function () { state.q = box.value; state.limit = CAP; repaintList(); });
    }
    function drawReviews() {
      var host = el.querySelector('#n4-rv-list'), a = host ? reviewsAnswer() : null;
      if (!host) return;
      if (a && a.body && Array.isArray(a.body.reviews)) host.innerHTML = reviewsList(ctx, a.body); else repaintAll();
    }
    var find = el.querySelector('#n4-rvq'), typing = perFrame(drawReviews);
    if (find) {
      find.value = state.rvQ;
      find.addEventListener('input', function () { state.rvQ = find.value; state.rvShown = RV_CAP; typing(); });
    }
    if (typeof App !== 'undefined' && App.slotRows) K.on(el, 'slot', App.slotOpen(ctx));
    K.on(el, 'n4Bus', function (b) { ctx.open('bus', { id: String(b.args) }, b); });
    K.on(el, 'n4Cal', function (b) {
      var a = String(b.args), i = a.lastIndexOf('|');
      ctx.open('dieselCal', { busId: a.slice(0, i), at: Number(a.slice(i + 1)) }, b);
    });
    K.on(el, 'n4Person', function (b) { ctx.open('person', { id: String(b.args) }, b); });
    K.on(el, 'n4Chip', function (b) { var w = String(b.args); state.chip = state.chip === w ? null : w; state.limit = CAP; repaintAll(); });
    K.on(el, 'n4View', function (b) { state.view = String(b.args); state.limit = CAP; repaintAll(); });
    K.on(el, 'n4Rv', function (b) { state.rv = String(b.args); state.rvShown = RV_CAP; drawReviews(); });
    K.on(el, 'n4RvMore', function () { state.rvShown += RV_CAP; drawReviews(); });
    K.on(el, 'n4FlMore', function () { state.limit += CAP; repaintAll(); });
    K.on(el, 'n4FuelNew', function (b) { ctx.open('fuelEntry', {}, b); });
    K.on(el, 'n4Fill', function (b) { ctx.open('fuelFill', { key: String(b.args) }, b); });
    K.on(el, 'n4FuelAll', function () { state.fuelAll = true; repaintAll(); });
    K.on(el, 'n4FuelHist', function () { state.fuelHist += 20; repaintAll(); });
    if (seg === 'money' && root.NextMoney) root.NextMoney.wire(el, ctx, repaintAll);
    if (seg === 'stock' && root.NextStock) root.NextStock.wire(el, ctx);
  }

  function drawFleet(el, ctx) {
    var K = Kt(), u = ctx.user || {};
    var segs = segments(ctx.role, ctx.can);
    if (segs.indexOf(state.seg) < 0) state.seg = segs[0] || 'buses';
    var labels = { buses: W.t('buses'), people: W.t('people'), fuel: W.t('fuel'), reviews: W.t('reviews'), money: W.t('money'), stock: W.t('fleetStock') };
    var top = '<div class="n4 n4-fleet">' + K.header({ title: W.t('fleet'), avatar: { id: u.id, name: T().avatarName(u) } }) +
      (segs.length > 1 ? '<div data-control="fleet-segments">' + K.segmented({ id: 'n4Seg', on: state.seg, items: segs.map(function (s) { return { id: s, label: labels[s] }; }) }) + '</div>' : '') +
      '<div data-n4-body></div></div>';
    el.innerHTML = top;
    var host = el.querySelector('[data-n4-body]');
    function paint() {
      host.innerHTML = bodyOf(state.seg, ctx);
      wire(el, ctx, state.seg, paint);
      if (state.seg === 'money' && root.NextMoney) root.NextMoney.settle(el);
    }
    K.on(el, 'n4Seg', function (b) { state.seg = String(b.args); if (typeof App !== 'undefined' && App.count) { try { App.count('seg:' + state.seg); } catch (e) { /* counting never blocks */ } } state.q = ''; state.chip = null; state.limit = CAP; state.rvShown = RV_CAP; paint(); });
    paint();
  }

  function drawSolo(seg, title) {
    return function (el, ctx) {
      var K = Kt(), u = ctx.user || {};
      el.innerHTML = '<div class="n4 n4-fleet">' + K.header({ title: W.t(title), avatar: { id: u.id, name: T().avatarName(u) } }) + '<div data-n4-body></div></div>';
      var host = el.querySelector('[data-n4-body]');
      function paint() { host.innerHTML = bodyOf(seg, ctx); wire(el, ctx, seg, paint); }
      paint();
    };
  }

  /* ===== sheets ============================================================================================ */

  function ymd(ms) { var d = new Date(ms); return d.getFullYear() + '-' + (d.getMonth() < 9 ? '0' : '') + (d.getMonth() + 1) + '-' + (d.getDate() < 10 ? '0' : '') + d.getDate(); }

  function busSpec(args, ctx) {
    var K = Kt(), u = T(), cache = u.cacheNow(), now = ctx.now();
    var bus = null;
    (list(cache.buses) || []).forEach(function (b) { if (live(b) && String(b.id) === String(args && args.id)) bus = b; });
    var coming = arriving(ctx);
    if (!bus) return { name: 'bus', title: W.t('buses'), detent: 'large', body: coming ? K.skeleton(4) : K.empty({ icon: 'bus', title: W.t('n4FlNoBuses') }) };
    var st = u.standing(cache), id = String(bus.id);
    var where = st.onRoad === null || coming ? null : (st.shop[id] ? 'shop' : (st.awayBus[id] ? 'away' : 'road'));
    var stateWord = where === 'shop' ? 'n4FlStateShop' : where === 'away' ? 'n4FlStateAway' : 'n4FlStateRoad';
    var tone = where === 'shop' ? 'amber' : where === 'away' ? 'grey' : 'green';
    var head = '<div class="n4-card n4-bushead">' + (where ? K.badge(W.t(stateWord), tone) : '') +
      '<h3 class="n4-bus-n">' + esc(String(bus.regNo || bus.id)) + '</h3><p class="n4-bus-m">' + esc(String(bus.model || '')) + '</p></div>';

    /* stats: only what is known; an unknown is a dash, never 0 */
    var odo = isNum(bus.odometer) && bus.odometer > 0 ? u.group(bus.odometer) + ' km' : '—';
    var service = '—';
    if (isNum(bus.lastServiceOdo) && isNum(bus.serviceIntervalKm) && bus.serviceIntervalKm > 0 && isNum(bus.odometer) && bus.odometer > 0) {
      var left = bus.lastServiceOdo + bus.serviceIntervalKm - bus.odometer;
      service = left >= 0 ? W.t('n4FlServiceIn', [u.group(left)]) : W.t('n4FlServiceOver', [u.group(-left)]);
    }
    var cost = '—', M = root.NextMoney;
    if (M && ctx.can('money') && !coming) {
      var m = M.totals(cache, 'this', now);
      if (!m.missing.length) m.perBus.forEach(function (r) { if (String(r.busId) === id && r.complete) cost = u.lakh(r.total, 2); });
    }
    /* the bus's km/l over its trips of the last 30 days (saathi-next-diesel-ux.md), a dash when no trip gives a figure */
    var kmpl = '—';
    if (list(cache.fuel) && !coming) {
      var agg = tripsKmpl(trips(list(cache.fuel).filter(function (f) { return live(f) && f.busId === bus.id; })).byBus[bus.id], now - 30 * DAY);
      if (agg) kmpl = kmplText(agg.kmpl);
    }
    var monthName = ''; try { monthName = new Date(now).toLocaleDateString(W.lang() === 'hi' ? 'hi-IN' : 'en-IN', { month: 'long' }); } catch (e) { /* none */ }
    var tiles = '<div class="k-tiles">' + K.tile({ label: W.t('n4FlOdo'), value: odo }) + K.tile({ label: W.t('n4FlService'), value: service }) +
      (ctx.can('money') ? K.tile({ label: W.t('n4FlCost', [monthName]), value: cost }) : '') + K.tile({ label: W.t('n4FlMileage'), value: kmpl }) + '</div>';

    /* the crew on this bus, from Seats.of; a tap opens the person */
    var crewRowsH = '', seats = root.Seats ? root.Seats.of(list(cache.drivers) || []).bus(bus.id) : null;
    if (seats) {
      var seatRows = [['d1', 'n4FlDriver1'], ['d2', 'n4FlDriver2'], ['con', 'n4FlConductor']].filter(function (s) { return seats[s[0]]; }).map(function (s) {
        var d = seats[s[0]];
        return K.row({ act: 'n4Person', args: String(d.id), avatar: { id: d.id, name: d.name, src: faceOf(d) }, title: String(d.name || d.id), sub: W.t(s[1]), chevron: true });
      });
      var crewSlot = typeof App !== 'undefined' && App.slotRows ? App.slotRows('busCrew', ctx, bus) : [];
      crewRowsH = K.group({ head: W.t('n4FlCrewTonight'), rows: (seatRows.length ? seatRows : [K.row({ title: { html: '<span class="k-muted">' + esc(coming || W.t('n4FlNoCrew')) + '</span>' } })]).concat(crewSlot) });
    }

    /* All five kinds always draw (UI 2.2): a paper nobody recorded says so, and with addBus every row opens
       busPaper, which is the only way a missing paper gets recorded. Absent S1's sheet the tap says "not available". */
    var have = {};
    papersOf(bus, now).forEach(function (p) { have[p.kind] = p; });
    var canPaper = ctx.can('addBus');
    var insSt = insuranceStates(ctx, cache), canIns = !!(root.Insure && root.InsureWords && ctx.can('insurance'));
    var papers = PAPER_KINDS.map(function (k) {
      /* spec 4.14: the Insurance row says what the policy says (InsureWords.state), opens the policy for who holds `insurance`, else is not pressable */
      if (k === 'insurance' && insSt !== undefined) {
        var io = { title: insuranceWord() }, sti = insSt && insSt[id] ? root.InsureWords.state(insSt[id]) : null;
        if (sti) { io.sub = sti.line; io.dot = sti.tone; }
        if (canIns) { io.act = 'slot'; io.args = { sheet: 'policy', args: { busId: id } }; io.chevron = true; }
        return K.row(io);
      }
      var p = have[k], o = { title: W.t(PAPER_WORD[k]) };
      if (p) o.right = { text: p.days < 0 ? W.t('n4FlExpired') : (p.days === 0 ? W.t('n4FlToday') : W.t('n4FlInDays', [p.days])), tone: p.days < 0 ? 'red' : (p.days <= SOON ? 'amber' : undefined) };
      else o.right = { html: '<span class="k-muted">' + esc(W.t('shNotRecorded')) + '</span>' };
      if (canPaper) { o.act = 'slot'; o.args = { sheet: 'busPaper', args: { busId: id, kind: k } }; o.chevron = true; }
      return K.row(o);
    });
    var papersH = K.group({ head: W.t('n4FlPapers'), rows: papers });

    /* The bus's job cards, for a login that holds job cards (caps.js viewJobs): the crew manager, who opens a bus from
       Diesel, does not (parity UX Q6, the owner's yes of 22 Dec). */
    var hist = '';
    if (ctx.can('viewJobs') && list(cache.jobcards)) {
      var busCards = list(cache.jobcards).filter(function (j) { return live(j) && String(j.busId) === id; });
      var cards = busCards.sort(function (a, b) { return (b.createdAt || b.enterAt || 0) - (a.createdAt || a.enterAt || 0); }).slice(0, 5);
      var histRows = cards.length ? cards.map(function (j) {
        var at = isNum(j.createdAt) ? j.createdAt : (isNum(j.enterAt) ? j.enterAt : null);
        return K.row({ act: 'n4Job', args: String(j.id), title: String(j.problem || j.id), sub: at !== null ? K.ago(at, now) : '', chevron: true });
      }) : [K.row({ title: { html: '<span class="k-muted">' + esc(W.t('n4FlNoHistory')) + '</span>' } })];
      /* Every card of the bus is a sheet away (saathi-next-ui.md 7.4.2). */
      if (busCards.length > 5) {
        histRows.push(K.row({ act: 'slot', args: { sheet: 'jobHistory', args: { busId: id } }, title: W.t('seeAll') + ' ' + busCards.length, chevron: true, control: 'bus-jobs-all' }));
      }
      /* while the first copy is arriving: the cards that are here, and not how many there are */
      if (coming) histRows = cards.length ? histRows.slice(0, 5) : [K.row({ title: { html: '<span class="k-muted">' + esc(coming) + '</span>' } })];
      hist = K.group({ head: W.t('n4FlHistory'), rows: histRows });
    }
    /* and beside it the bus's breakdowns (next/sheets/breakdown.js), '' for a login that may not log one */
    var broke = root.NextBreakdown && root.NextBreakdown.busGroup ? root.NextBreakdown.busGroup(ctx, bus) : '';

    /* what the last check found, when, and the owner's "Check now" (next/sheets/challan.js) */
    var chal = root.NextChallan ? root.NextChallan.group(ctx, bus) : '';
    var btn = ctx.can('addJob') ? '<div class="n4-bus-act" data-control="bus-newjob">' + K.button({ label: W.t('n4FlNewJob'), act: 'n4NewJob', args: id }) + '</div>' : '';
    var foot = slotGroup('busFoot', ctx, bus);      // small rules R4: the owner's last group, set apart from the button
    return {
      name: 'bus', title: String(bus.regNo || bus.id), detent: 'large',
      body: head + tiles + slotGroup('busTop', ctx, bus) + crewRowsH + papersH + hist + broke + chal + btn + (foot ? '<div class="sh-gap"></div>' + foot : ''),
      onOpen: function (h) {
        if (root.NextBreakdown && root.NextBreakdown.wireBus) root.NextBreakdown.wireBus(h, ctx, bus);
        if (root.NextChallan) root.NextChallan.wire(h, ctx, bus);
        if (typeof App !== 'undefined' && App.slotRows) K.on(h.el, 'slot', App.slotOpen(ctx));
        K.on(h.el, 'n4Person', function (b) { ctx.open('person', { id: String(b.args) }, b); });
        K.on(h.el, 'n4Job', function (b) { ctx.open('job', { id: String(b.args) }, b); });
        K.on(h.el, 'n4NewJob', function (b) { ctx.open('newJob', { busId: id }, b); });
      }
    };
  }

  /* An expiry is a number of milliseconds (the old app and crewDoc store one) or a date string. Date.parse of a
     number is NaN, which showed every licence as merely "on file" and never as Expired. (v2/screens/people.js whenOf) */
  function whenOf(date) {
    if (typeof date === 'number') return isFinite(date) ? date : null;
    var str = String(date);
    if (/^\d{10,}$/.test(str)) return Number(str);
    var t = Date.parse(str);
    return t === t ? t : null;
  }

  /* The person sheet's Reviews group: the three newest traced to them, "See all {n}" when there are more, and the score
     line. With no answer of the server's yet it says so; the sheet draws the group again when there is one. */
  function personReviews(d, coming) {
    var K = Kt(), u = T(), id = String(d.id), body = rvBody(), rows, foot;
    function quiet(word) { return [K.row({ title: { html: '<span class="k-muted">' + esc(W.t(word)) + '</span>' } })]; }
    if (!body) {
      var a = reviewsAnswer(), st = a ? a.state : 'failed';
      rows = quiet(st === 'offline' ? 'n4FlRvOffline' : st === 'failed' ? 'n4FlRvFailed' : 'n4FlRvAsking');
    } else {
      var p = root.CrewRv.personOf(body, d.id), theirs = reviewsOf(body, u.cacheNow().drivers, id);
      rows = theirs.slice(0, 3).map(function (e) {
        var r = e.r, said = text1(r.comment);
        return K.row({ title: { html: (isNum(r.stars) ? stars(r.stars) : '') }, sub: said ? '\u201c' + said + '\u201d' : undefined, right: { text: reviewDay(r).text } });
      });
      if (!rows.length) rows = coming ? [K.row({ title: { html: '<span class="k-muted">' + esc(coming) + '</span>' } })] : quiet('n4FlNoReviewsOf');
      /* every one of them is a sheet away (parity UI 9.3) */
      if (theirs.length > 3) rows.push(K.row({ act: 'slot', args: { sheet: 'personReviews', args: { id: id } }, title: W.t('seeAll') + ' ' + u.group(theirs.length), chevron: true, control: 'person-reviews-all' }));
      foot = p && isNum(p.score) ? W.t('n4FlRvAverage', [p.counted, isNum(p.avg) ? p.avg.toFixed(1) : '\u2014']) : (p && p.counted != null ? W.t('n4FlRvFew') : undefined);
    }
    return K.group({ head: W.t('n4FlReviewsHead'), rows: rows, foot: foot });
  }

  function personSpec(args, ctx) {
    var K = Kt(), u = T(), cache = u.cacheNow(), now = ctx.now();
    var d = null;
    (list(cache.drivers) || []).forEach(function (x) { if (live(x) && String(x.id) === String(args && args.id)) d = x; });
    if (!d) return { name: 'person', title: W.t('people'), detent: 'large', body: K.empty({ icon: 'person', title: W.t('n4FlLoadError') }) };
    var coming = arriving(ctx), sc = coming ? null : scores(cache, now, ctx.can('crewPerf') ? rvBody() : null)[d.id];
    var seat = root.Seats ? root.Seats.of(list(cache.drivers) || []).where(d.id) : null;
    var regOf = '';
    if (seat) (list(cache.buses) || []).forEach(function (b) { if (live(b) && String(b.id) === String(seat.busId)) regOf = String(b.regNo || b.id); });
    var role = W.t(d.crewRole === 'conductor' ? 'n4FlRoleConductor' : 'n4FlRoleDriver');
    var head = '<div class="n4-person-h">' + K.avatar({ id: d.id, name: d.name, src: faceOf(d), size: 64 }) + '<h3 class="n4-bus-n">' + esc(String(d.name || d.id)) + '</h3><p class="n4-bus-m">' + esc(regOf ? W.t('n4FlOnBus', [role, regOf]) : role) + '</p></div>';
    /* Days in is counted from selfie check-ins, which crew on the hazri are counted by duty nights instead (crew-hazri UI
       F2): two answers to one question. Without hazri.js (a node test of this file) the row is drawn as before. */
    var onHazri = !!(root.NextHazri && root.NextHazri.onHazri(d, ctx.rows('users')));
    var stat = K.group({
      head: W.t('n4FlPeriod90'),
      rows: (onHazri ? [] : [K.row({ title: W.t('n4FlAttendance'), right: { text: sc && sc.days !== null ? String(sc.days) : '—' } })]).concat([
        K.row({ title: W.t('n4FlIncidents'), right: { text: sc ? String(sc.incidents) : '—' } }),
        K.row({ title: W.t('n4FlScore'), sub: sc ? W.t('n4FlScoreOf', [sc.known, sc.total]) : undefined, right: { html: pill(sc ? sc.score : null) } })
      ])
    });
    /* the head's word is the hazri's own, so it is asked for only when a row survives: without the hazri files W.t
       would throw on it */
    var hzRows = typeof App !== 'undefined' && App.slotRows ? App.slotRows('personHazri', ctx, d) : [];
    var hazri = hzRows.length ? K.group({ head: W.t('hzTitle'), rows: hzRows }) : '';
    var docs;
    if (!ctx.can('manageDrivers')) docs = K.group({ head: W.t('n4FlDocs'), rows: [K.row({ title: { html: '<span class="k-muted">' + esc(W.t('n4FlDocsHidden')) + '</span>' } })] });
    else {
      var held = d.docs && typeof d.docs === 'object' ? d.docs : {};
      docs = K.group({
        head: W.t('n4FlDocs'),
        rows: DOCS.map(function (def) {
          var cur = held[def.key], o = { title: W.t(def.word) };
          var has = !!(cur && (cur.photo || cur.number));
          /* A paper on file opens to be SEEN (crewDocView: its photo, number and expiry, with Update under them); a
             missing one opens crewDoc to be added. Owner, 17 Dec: tapping a document only offered to update it. */
          o.act = 'slot'; o.args = { sheet: has ? 'crewDocView' : 'crewDoc', args: { crewId: String(d.id), kind: def.key } }; o.chevron = true;
          if (!has) o.right = { text: W.t('n4FlDocMissing'), tone: 'amber' };
          else {
            var at = def.expiry && cur.expiry ? whenOf(cur.expiry) : null;
            var left = at === null ? null : Math.ceil((at - now) / DAY);
            var sub = [];
            if (cur.number) sub.push(def.key === 'aadhaar' ? maskAadhaar(cur.number) : String(cur.number));
            if (left !== null && isNum(left)) sub.push(W.t(left < 0 ? 'n4FlDocWas' : 'n4FlDocTill', [dayYear(at)]));
            if (sub.length) o.sub = sub.join(' · ');
            if (left === null || !isNum(left)) o.right = { text: W.t('n4FlDocOnFile') };
            else o.right = { text: left < 0 ? W.t('n4FlExpired') : W.t('n4FlInDays', [left]), tone: left < 0 ? 'red' : (left <= SOON ? 'amber' : undefined) };
          }
          return K.row(o);
        })
      });
    }
    var CR = root.CrewRv, rvH = ctx.can('crewReviews') && CR ? named(personReviews(d, coming), 'person-reviews') : '';
    var notes = '';
    if (ctx.can('crewNote') && list(cache.crewnotes)) {
      var ns = list(cache.crewnotes).filter(function (n) { return live(n) && String(n.crewId || n.driverId) === String(d.id); }).sort(function (a, b) { return (b.at || 0) - (a.at || 0); }).slice(0, 5);
      var noteSlot = typeof App !== 'undefined' && App.slotRows ? App.slotRows('personNotes', ctx, d) : [];
      notes = K.group({ head: W.t('n4FlNotes'), rows: (ns.length ? ns.map(function (n) { return K.row({ title: String(n.text || n.note || ''), sub: isNum(n.at) ? K.ago(n.at, now) : undefined }); }) : [K.row({ title: { html: '<span class="k-muted">' + esc(coming || W.t('n4FlNoNotes')) + '</span>' } })]).concat(noteSlot) });
    }
    return {
      name: 'person', title: String(d.name || d.id), detent: 'large',
      /* UI 5.1: head, 90 days, the hazri, Signing in, papers, reviews, notes, then S2's action groups */
      body: head + stat + hazri + slotGroup('personSignin', ctx, d, W.t('shSigningIn')) + (ctx.can('manageDrivers') ? named(docs, 'person-docs') : docs) +
        rvH + named(notes, 'person-notes') + slotGroup('personActions', ctx, d),
      onOpen: function (h) {
        if (typeof App !== 'undefined' && App.slotRows) K.on(h.el, 'slot', App.slotOpen(ctx));
        if (!rvH) return;
        function drawRv() {
          var g = h.el.querySelector('[data-control="person-reviews"]');
          if (g) g.outerHTML = named(personReviews(d, arriving(ctx, laterRv)), 'person-reviews');
        }
        function laterRv() { K.afterPress(drawRv); }
        arriving(ctx, laterRv);
        /* opened before the server's answer about the reviews (a person out of the duty log, or a bus): it comes in here */
        if (!rvBody() && CR.get) CR.get(false).then(laterRv);
      }
    };
  }

  function fillSpec(args, ctx) {
    var K = Kt(), u = T(), cache = u.cacheNow(), now = ctx.now();
    var parts = String(args && args.key || '').split(':'), kind = parts[0] === 'def' ? 'def' : 'fuel', id = parts.slice(1).join(':');
    var r = null;
    (list(cache[kind]) || []).forEach(function (x) { if (live(x) && String(x.id) === id) r = x; });
    if (!r) return { name: 'fuelFill', title: W.t('n4FlFillSheet'), detent: 'medium', body: K.empty({ icon: 'fuel', title: W.t('n4FlLoadError') }) };
    var reg = '';
    (list(cache.buses) || []).forEach(function (b) { if (live(b) && b.id === r.busId) reg = String(b.regNo || b.id); });
    var rows = [
      K.row({ title: W.t('n4FlBusField'), right: { text: reg || '—' } }),
      K.row({ title: W.t('n4FlLitres'), right: { text: isNum(r.litres) ? u.group(Math.round(r.litres * 10) / 10) : '—' } }),
      K.row({ title: W.t('n4FlAmount'), right: { text: isNum(r.cost) ? u.rupees(r.cost) : '—' } }),
      K.row({ title: W.t('n4FlReadingOf'), right: { text: isNum(r.odometer) && r.odometer > 0 ? u.group(r.odometer) + ' km' : '—' } }),
      K.row({ title: W.t('n4FlFilledOn'), right: { text: dayShort(r.at) } }),
      K.row({ title: W.t('n4FlLoggedOn'), sub: loggedText(cache, r, now), right: { text: K.ago(loggedAt(r), now) } })
    ];
    if (kind === 'fuel') {
      var t = arriving(ctx) ? null : trips((list(cache.fuel) || []).filter(function (f) { return live(f) && f.busId === r.busId; })).byFill[r.id];
      rows.push(K.row({ title: W.t('n4FlTrip'), right: { text: t && t.km !== null ? W.t('n4FlTripKm', [u.group(t.km)]) : '—' } }));
      rows.push(K.row({ title: W.t('n4FlMileage'), sub: t && t.kmpl === null ? tripWhy(t) : undefined, right: { text: t && t.kmpl !== null ? kmplText(t.kmpl) : '—' } }));
    }
    if (kind === 'fuel' && r.full === false) rows.push(K.row({ title: W.t('n4FlPartFill'), right: { text: W.t('n4FlPnPart') } }));
    if (r.pump) rows.push(K.row({ title: W.t('n4FlFillPump'), right: { text: String(r.pump) } }));
    return {
      name: 'fuelFill', title: W.t(kind === 'def' ? 'n4FlAdblue' : 'n4FlDiesel'), detent: 'medium',
      body: K.group({ rows: rows }) + slotGroup('fillActions', ctx, { kind: kind, id: id, rec: r }),
      onOpen: function (h) { if (typeof App !== 'undefined' && App.slotRows) K.on(h.el, 'slot', App.slotOpen(ctx)); }
    };
  }

  /* The fill form, in the original app's order and with its rules (owner, 14 Dec: "make the diesel filling like it used
     to be"; docs/v2/plan/saathi-next-diesel-v1-ux.md): bus, litres and amount, the odometer filled in from the bus, the
     live panel of the last fill and this tank, "Odometer not working", pump and place, "Filled to full", then the date.
     A reading lower than the last (or above a later fill's) is not refused: the first Save says so, the second records
     it. Save is disabled, with its reason beside it, only while the bus, the litres or the reading are missing. The write
     re-reads the bus and the fills at the tap, so a reading another phone logged meanwhile is still weighed.

     FROM THE DIESEL CALENDAR (args.from 'calendar', UI 9) it is the same form for a fill of a day that is being put
     right: diesel only, the bus fixed, any day since the log began, and a reading weighed against the fills just before
     and just after that day, not the highest and lowest: in a clean-up a typo far back would otherwise refuse every
     later fill. args.onDone is told what was saved as soon as it is on the device. */
  function neighbours(bus, fills, at) {
    var before = null, after = null;
    if (bus) fills.forEach(function (f) {
      if (!live(f) || f.busId !== bus.id || !isNum(f.odometer) || !(f.odometer > 0) || !isNum(f.at)) return;
      if (f.at <= at) { if (!before || f.at > before.at) before = f; }
      else if (!after || f.at < after.at) after = f;
    });
    return { before: before, after: after };
  }
  function entrySpec(args, ctx) {
    var K = Kt(), u = T();
    var cache = u.cacheNow();
    var cal = !!(args && args.from === 'calendar');
    if (cal && !ctx.can('editFuelFill')) return root.NextBusAdmin.lockedSpec(W.t('n4FlFillTitle'));
    var form = { busId: args && args.busId != null ? args.busId : null, kind: !cal && args && args.kind === 'def' ? 'def' : 'fuel', busy: false, day: cal && args.day ? args.day : ymd(ctx.now()), noKm: false, full: true, odo: '', odoTouched: false };
    /* the first day of the log: the 1st of the month of the earliest fill of any bus (next/sheets/dieselcal.js) */
    function firstDay() {
      var no = root.NextDieselCal.logStart(list(u.cacheNow().fuel) || [], ctx.now());
      return new Date(Math.floor(no / 12), no % 12, 1).getTime();
    }
    function fleetNow() { return (list(u.cacheNow().buses) || []).filter(live); }     // not only the buses that were here when it opened
    /* Pump and Where (UI 4.7) are drawn and read by next/sheets/busadmin.js, the same code fuelEdit uses; without that file the form is as it was. */
    var BA = root.NextBusAdmin;
    var fx = BA && BA.fillExtra ? BA.fillExtra({ pumps: BA.knownPumps(list(cache.fuel) || []) }) : null;
    function busOf(id) { for (var i = 0, l = fleetNow(); i < l.length; i++) if (l[i].id === id) return l[i]; return null; }
    /* the original fills the reading in from the bus, so only the digits that moved are typed; a typed reading is kept */
    function seed() {
      var b = busOf(form.busId);
      if (b && b.odoBroken === true && form.kind === 'fuel') form.noKm = true;
      if (form.odoTouched || !b) return;
      var last, near;
      if (cal) {
        near = neighbours(b, list(u.cacheNow().fuel) || [], midnight(form.day) + DAY - 1).before;
        last = near ? near.odometer : null;
      } else last = lastReading(b, list(u.cacheNow().fuel) || []);
      form.odo = isNum(last) && last > 0 ? String(last) : '';
    }
    seed();
    function html() {
      var b = busOf(form.busId), diesel = form.kind === 'fuel';
      var broken = form.kind === 'def' && !!(b && root.Odo && root.Odo.mayAsk && !root.Odo.mayAsk(b));
      var noOdo = broken || (diesel && form.noKm);
      var reg = b ? String(b.regNo || b.id) : W.t('n4FlPickBus');
      return (cal ? '' : K.segmented({ id: 'n4Kind', on: form.kind, items: [{ id: 'fuel', label: W.t('n4FlDiesel') }, { id: 'def', label: W.t('n4FlAdblue') }] })) +
        K.group({ rows: [K.row(cal ? { title: W.t('n4FlBusField'), right: { text: reg } } : { act: 'n4PickBus', title: W.t('n4FlBusField'), right: { text: reg }, chevron: true })] }) +
        '<div class="k-group n4-fields">' + K.field({ id: 'n4-lit', label: W.t('n4FlLitres'), inputmode: 'decimal' }) + K.field({ id: 'n4-amt', label: W.t('n4FlAmount'), inputmode: 'decimal' }) +
        (noOdo ? '' : K.field({ id: 'n4-odo', label: W.t(cal ? 'dcKm' : diesel ? 'n4FlKmField' : 'n4FlOdoField'), inputmode: 'numeric', value: form.odo })) + '</div>' +
        (b && diesel ? '<div id="n4-panelhost"></div>' : '') +
        (b && !diesel && !broken ? '<p class="k-foot" id="n4-lastkm"></p>' : '') +
        (diesel ? noKmBox(form.noKm) : '') +
        (broken ? '<p class="k-foot">' + esc(W.t('n4FlOdoBroken')) + '</p>' : '') +
        (fx && diesel ? '<div class="sh-gap"></div>' + fx.html() : '') +
        (diesel ? fullBox(form.full) : '') +
        '<div class="k-group n4-fields">' + K.field({ id: 'n4-day', label: W.t('n4FlFillDate'), type: 'date', value: form.day, min: cal ? ymd(firstDay()) : '', max: cal ? ymd(ctx.now()) : '' }) + '</div>' +
        (fx && !ctx.can('editFuelFill') ? '<p class="k-foot">' + esc(W.t('baNoEdit')) + '</p>' : '') +
        (cal ? '<div id="dc-bill">' + billHtml() + '</div>' : '') +
        '<div class="n4-fuelsave" data-control="fuel-save">' + K.button({ label: W.t('n4FlSave'), act: 'n4Save', disabled: true, hint: W.t('n4FlNeedBus') }) + '</div>';
    }
    /* a fill added to a month before this one changes that month's bill to the bus's company (busadmin.js) */
    function billHtml() {
      var BA_ = root.NextBusAdmin, d = midnight(form.day);
      return BA_ && typeof BA_.billLine === 'function' && d !== null ? BA_.billLine(ctx, [{ busId: form.busId, at: d }]) : '';
    }
    return {
      name: 'fuelEntry', title: W.t('n4FlFillTitle'), detent: 'large', body: html(), page: !!(args && args.page),
      onOpen: function (h) {
        var el = h.el;
        function vals() {
          function v(id) { var i = el.querySelector('#' + id); return i ? i.value : ''; }
          return { busId: form.busId, kind: form.kind, litres: v('n4-lit'), cost: v('n4-amt'), odometer: v('n4-odo'), day: v('n4-day') || (cal ? '' : form.day), noKm: form.kind === 'fuel' && form.noKm };
        }
        function numOf(x) { var t = String(x == null ? '' : x).replace(/[,\s₹]/g, ''); return /^(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : null; }
        /* the moment the fill goes at: its day, and within a day that has other fills, its reading (placeAt) */
        function atOf(b, fills, now) {
          var v = vals(), t = String(v.odometer == null ? '' : v.odometer).replace(/[,\s]/g, '');
          return placeAt(b, fills, v.day, now, !v.noKm && /^\d+$/.test(t) ? Number(t) : null);
        }
        function bounds(b, fills) {
          if (cal) {
            /* placed by its day and, within it, its reading; with no reading typed, after everything that day */
            var v = vals(), t = String(v.odometer).replace(/[,\s]/g, ''), d0 = midnight(v.day);
            var pos = !v.noKm && /^\d+$/.test(t) ? placeAt(b, fills, v.day, ctx.now(), Number(t)) : d0 === null ? null : d0 + DAY - 1;
            var n = pos === null ? {} : neighbours(b, fills, pos);
            return { now: ctx.now(), anyPast: true, minDay: firstDay(), last: n.before ? n.before.odometer : null, lastAt: n.before ? n.before.at : null,
              next: n.after ? n.after.odometer : null, nextAt: n.after ? n.after.at : null };
          }
          var at = atOf(b, fills, ctx.now()), back = at !== null && dayStart(at) < dayStart(ctx.now()), ni = back ? nextInfo(b, fills, at) : null;
          return { now: ctx.now(), last: lastReading(b, fills, back ? at : undefined), next: ni ? ni.km : null, nextAt: ni ? ni.at : null };
        }
        /* validateFill, with the original's second tap: a lower (or higher-than-later) reading is allowed once Save was
           tapped on it; a different reading asks again */
        function judge(c) {
          /* a date box can be emptied, and the calendar's form has no day to fall back on that the person can see */
          if (cal && !vals().day) return { ok: false, reason: W.t('dcDateMin', [dayYear(c.minDay)]) };
          var r = validateFill(vals(), c);
          if (isNum(r.lower)) {
            if (form.lowerFor !== r.lower) { form.lowerFor = r.lower; form.allowLower = false; }
            if (form.allowLower) { c.allowLower = true; r = validateFill(vals(), c); }
          } else if (!isNum(r.belowLast)) { form.lowerFor = null; form.allowLower = false; }
          if (isNum(r.higher)) {
            if (form.higherFor !== r.higher) { form.higherFor = r.higher; form.allowHigher = false; }
            if (form.allowHigher) { c.allowHigher = true; r = validateFill(vals(), c); }
          } else if (!isNum(r.aboveNext)) { form.higherFor = null; form.allowHigher = false; }
          if (!r.ok && isNum(r.lower)) r.again = r.again || W.t('n4FlAgainLower');     // with c.lastAt it names the day
          else if (!r.ok && isNum(r.higher)) r.again = W.t('n4FlAgainHigher', [T().group(r.higher), isNum(c.nextAt) ? dayShort(c.nextAt) : '—']);
          return r;
        }
        function check() {
          var b = busOf(form.busId), fills = list(u.cacheNow().fuel) || [];
          var broken = form.kind === 'def' && !!(b && root.Odo && root.Odo.mayAsk && !root.Odo.mayAsk(b));
          var c = bounds(b, fills), coming = arriving(ctx, filled); c.broken = broken;
          var r = judge(c), v = vals();
          var at = atOf(b, fills, ctx.now()), back = at !== null && dayStart(at) < dayStart(ctx.now());
          if (cal && at !== null && !/\d/.test(v.odometer)) at = dayStart(at) + DAY - 1;
          var bill = el.querySelector('#dc-bill');
          if (bill) K.renew(bill, billHtml());
          var ph = el.querySelector('#n4-panelhost');
          if (ph) {
            var t = String(v.odometer == null ? '' : v.odometer).replace(/[,\s]/g, '');
            ph.innerHTML = panelHtml(b, fills, { at: at === null ? ctx.now() : at, ref: cal ? null : lastInfo(b, fills, back ? at : undefined), odo: /^\d+$/.test(t) ? Number(t) : null, litres: numOf(v.litres), full: form.full, off: form.noKm, coming: coming });
          }
          var lk = el.querySelector('#n4-lastkm'); if (lk) lk.textContent = coming || lastKmText(lastInfo(b, fills, back ? at : undefined), !!b);
          var btn = el.querySelector('[data-act="n4Save"]'), hint = el.querySelector('.n4-fuelsave .k-hint');
          if (btn) btn.setAttribute('aria-disabled', (r.ok || r.again) && !form.busy ? 'false' : 'true');
          if (hint) hint.textContent = r.ok ? '' : (r.again || r.reason);
          return r;
        }
        function redraw() {
          var keep = vals();
          form.day = keep.day;
          if (el.querySelector('#n4-odo') && form.odoTouched) form.odo = keep.odometer;
          form.lowerFor = null; form.allowLower = false; form.higherFor = null; form.allowHigher = false;
          if (fx) fx.read(el);
          h.update(html());
          ['n4-lit', 'n4-amt'].forEach(function (id) { var i = el.querySelector('#' + id); if (i) i.value = keep[{ 'n4-lit': 'litres', 'n4-amt': 'cost' }[id]] || ''; });
          var o = el.querySelector('#n4-odo'); if (o) o.value = form.odo || '';
          check();
        }
        /* from the calendar, a second tap is for the reading and the day it was asked about: either changed takes it away,
           and a reading nobody typed follows the day */
        function moved(target) {
          if (!cal || !target || (target.id !== 'n4-odo' && target.id !== 'n4-day')) return;
          form.lowerFor = null; form.allowLower = false; form.higherFor = null; form.allowHigher = false;
          if (target.id !== 'n4-day' || !target.value) return;
          form.day = target.value;
          if (form.odoTouched) return;
          form.odo = '';
          seed();
          var box = el.querySelector('#n4-odo');
          if (box) box.value = form.odo;
        }
        el.addEventListener('input', function (ev) {
          if (ev.target && ev.target.id === 'n4-odo') { form.odoTouched = true; form.odo = ev.target.value; }
          moved(ev.target);
          check();
        });
        el.addEventListener('change', function (ev) {
          if (ev.target && ev.target.id === 'n4-nokm') { form.noKm = !!ev.target.checked; redraw(); }
          if (ev.target && ev.target.id === 'n4-full') { form.full = !!ev.target.checked; check(); }
        });
        /* The pumps come from the fills, and the reading and the panel need them too: with the fills not loaded yet, or the
           first copy still arriving, they are filled in when they are here. A reading nobody typed is the form's own, so it
           is put right as well: the bus's own may be lower than its last fill's. */
        function filled() {
          if (fx) fx.setPumps(el, BA.knownPumps(list(u.cacheNow().fuel) || []));
          if (!form.odoTouched && busOf(form.busId)) { var o = el.querySelector('#n4-odo'); seed(); if (o) o.value = form.odo; }
          check();
        }
        if (fx) {
          fx.wire(el);
          Promise.resolve(ctx.load(['fuel'])).then(filled, function () { /* the box still takes any pump typed */ });
        }
        K.on(el, 'n4Kind', function (b) { form.kind = String(b.args); redraw(); });
        K.on(el, 'n4PickBus', function () {
          K.picker({
            title: W.t('n4FlPickBus'), search: true,
            items: fleetNow().map(function (b) { return { id: String(b.id), title: String(b.regNo || b.id), sub: String(b.model || '') }; })
          }).then(function (it) {
            if (!it) return;
            form.busId = busOf(it.id) ? busOf(it.id).id : it.id;
            /* a new bus brings its own reading and its own odometer mark; a reading typed by hand stays */
            form.noKm = false; seed(); redraw();
          });
        });
        K.on(el, 'n4Save', function (b) {
          /* the second of two quick taps on Save is not the answer to what the first one asked */
          var ms = Date.now() - form.asked;
          if (form.busy || (ms >= 0 && ms < 600)) return;
          var r = check();
          if (!r.ok && isNum(r.lower) && !form.allowLower) { form.allowLower = true; K.toast(r.again); check(); form.asked = Date.now(); return; }
          if (!r.ok && isNum(r.higher) && !form.allowHigher) { form.allowHigher = true; K.toast(r.again); check(); form.asked = Date.now(); return; }
          if (!r.ok) { K.shake(b.el || el.querySelector('[data-act="n4Save"]')); return; }
          form.busy = true; check();
          var lbl = el.querySelector('[data-act="n4Save"] span'); if (lbl) lbl.textContent = W.t('n4FlSaving');
          var user = ctx.user || {};
          var now = ctx.now(), at = fillAt(vals().day, now);
          var rec = { id: newId(form.kind === 'def' ? 'def-' : 'f-'), busId: form.busId, at: at === null ? now : at, loggedAt: now, by: user.id || null, litres: r.litres, cost: r.cost, odometer: r.odo === null ? 0 : r.odo };
          if (form.kind === 'fuel') rec.full = !!form.full;
          if (form.kind === 'fuel' && form.noKm) rec.noKm = true;
          if (isNum(r.belowLast)) rec.odoBelowLast = r.belowLast;
          if (isNum(r.aboveNext)) rec.odoAboveNext = r.aboveNext;
          if (form.kind === 'fuel' && fx) { fx.read(el); BA.applyFill(rec, fx.value(), false); }
          /* re-read the readings NOW (another phone may have logged a fill since the sheet opened), then write */
          Promise.resolve(ctx.load(['fuel', 'buses'])).then(function () {
            var cur = u.cacheNow(), bus = null;
            (list(cur.buses) || []).forEach(function (x) { if (x.id === form.busId) bus = x; });
            /* the calendar's bus is fixed on its form: one taken off the register meanwhile gets no more fills */
            if (cal && !bus) { form.busy = false; var l1 = el.querySelector('[data-act="n4Save"] span'); if (l1) l1.textContent = W.t('n4FlSave'); check(); K.toast(W.t('baGone')); return null; }
            var c2 = bounds(bus, list(cur.fuel) || []); c2.broken = form.kind === 'def' && !!(bus && root.Odo && root.Odo.mayAsk && !root.Odo.mayAsk(bus));
            var again = judge(c2);
            if (!again.ok) { form.busy = false; var l0 = el.querySelector('[data-act="n4Save"] span'); if (l0) l0.textContent = W.t('n4FlSave'); check(); if (again.again) K.toast(again.again); return null; }
            if (isNum(again.belowLast)) rec.odoBelowLast = again.belowLast; else delete rec.odoBelowLast;
            if (isNum(again.aboveNext)) rec.odoAboveNext = again.aboveNext; else delete rec.odoAboveNext;
            var at2 = atOf(bus, list(cur.fuel) || [], now); if (at2 !== null) rec.at = at2;
            /* back to the month as soon as the fill is on the device: it does not wait for the store to be read again */
            if (cal) return ctx.write('fuel', rec, { early: function (saved) {
              /* the browser's own word, as the other sheets ask it: the sync's status says so only after a try has failed */
              var offline = !!(root.navigator && root.navigator.onLine === false);
              h.close();
              if (typeof args.onDone === 'function') args.onDone({ kind: 'added', rec: saved });
              K.toast(W.t(offline ? 'shSavedPhone' : 'n4FlSaved'));
            } });
            return ctx.write(form.kind === 'def' ? 'def' : 'fuel', rec).then(function () { K.toast(W.t('n4FlSaved')); h.close(); });
          }).then(null, function () { form.busy = false; var l = el.querySelector('[data-act="n4Save"] span'); if (l) l.textContent = W.t('n4FlSave'); check(); K.toast(W.t('n4FlSaveFailed')); });
        });
        check();
      }
    };
  }

  if (typeof App !== 'undefined') {
    App.screen('fleet', {
      word: 'fleet', icon: 'bus', render: drawFleet,
      controls: {
        fleet: { id: 'fleet-buses', where: 'screen' }, crewPerf: { id: 'fleet-people', where: 'screen' },
        addFuel: { id: 'fleet-fuel', where: 'screen' }, crewReviews: { id: 'fleet-reviews', where: 'screen' },
        issuePart: { id: 'stock-issue', where: 'screen' }, receiveStock: { id: 'stock-in', where: 'screen' }, viewStore: { id: 'fleet-stock', where: 'screen' },
        money: { id: 'fleet-segments', where: 'screen' }, bills: { id: 'money-bills', where: 'screen' }, challans: { id: 'money-challans', where: 'screen' }
      }
    });
    App.screen('people', { word: 'people', icon: 'people', render: drawSolo('people', 'people'), controls: { crewPerf: { id: 'fleet-people', where: 'screen' } } });
    /* the crew manager's Diesel tab: the Fuel segment on its own (saathi-next-diesel-ui.md) */
    App.screen('diesel', { word: 'fuel', icon: 'fuel', render: drawSolo('fuel', 'fuel'), controls: { addFuel: { id: 'fleet-fuel', where: 'screen' } } });
    App.screen('reviews', { word: 'reviews', icon: 'star', render: drawSolo('reviews', 'reviews'), controls: { crewReviews: { id: 'fleet-reviews', where: 'screen' } } });
    App.defineSheet('bus', busSpec, { addJob: { id: 'bus-newjob', where: 'sheet:bus' }, checkChallans: { id: 'bus-challan-check', where: 'sheet:bus' } });
    /* UX F14: the person sheet's own groups, by the capability each is behind (the ids are on the groups' sections) */
    App.defineSheet('person', personSpec, {
      manageDrivers: { id: 'person-docs', where: 'sheet:person' },
      crewReviews: { id: 'person-reviews', where: 'sheet:person' },
      crewNote: { id: 'person-notes', where: 'sheet:person' }
    });
    App.defineSheet('fuelEntry', entrySpec, { addFuel: { id: 'fuel-save', where: 'sheet:fuelEntry' }, editFuelFill: { id: 'cal-add', where: 'sheet:fuelEntry' } });
    App.defineSheet('fuelFill', fillSpec);
  }

  var api = {
    segments: segments, busRows: busRows, busListHtml: busListHtml, insuranceStates: insuranceStates, papersOf: papersOf, scores: scores, crewRows: crewRows, viewRows: viewRows, faceOf: faceOf, docsExpiring: docsExpiring,
    dayShort: dayShort, loggedAt: loggedAt, loggedText: loggedText, whoName: whoName, tripWhy: tripWhy, kmplText: kmplText, tripsKmpl: tripsKmpl, monthStart: monthStart, live: live,
    validateFill: validateFill, noKmBox: noKmBox, fullBox: fullBox, panelHtml: panelHtml, lastInfo: lastInfo, lastKmText: lastKmText, lowerBox: lowerBox, higherBox: higherBox, fillAt: fillAt, placeAt: placeAt, placeIn: placeIn, lastReading: lastReading, nextReading: nextReading, nextInfo: nextInfo, daysLate: daysLate, trips: trips, fuelStats: fuelStats, show: show, rvCard: rvCard, reviewDay: reviewDay, reviewIndex: reviewIndex, reviewsOf: reviewsOf, perFrame: perFrame, RV_CAP: RV_CAP, STORES: BUS_STORES, _state: state
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
