/* Saathi Next -- On time: is each scheduled service leaving and reaching its stops on time. Plain script, ES5; global
 * NextOnTime. Styles: next/screens/ontime.css (prefix bt-). Words: prefix bt. Test: test_next_ontime.js.
 * Spec: docs/v2/plan/bus-timing-ui.md (signed off; its section numbers are cited below), docs/v2/plan/bus-timing-ux.md.
 *
 * WHAT IS HERE.
 *   busesTop slot   "On time" at the top of Fleet > Buses (order 5, above "Where the buses are"); fleet.js is not edited
 *   sheet ontime    the three segments Now / Day / What to fix (a large sheet on the phone, the desk's detail pane)
 *   screen ontime   the same body as a desk place (Desk.ITEMS "ontime", after Buses)
 *   sheet btTrip    one trip's stops, and the bus correction as a view inside it (never a third sheet, UI 0.1)
 *
 * THE DATA. Everything comes from the server's bus timing routes through Sync.busRead / Sync.busSave (v2/sync.js), which
 * tell answered / offline / refused / server error apart (UI 0.3). Nothing is written to IndexedDB or localStorage: each
 * open view keeps what it read in its own state object and drops it on close (UX 6). The trip sheet reads the trip out of
 * the open view's payload; it never asks the server for it.
 *
 * WHAT IS NEVER DRAWN. An unknown number as 0 (a dash instead); a "missed" or "unmeasured" stop as late; a dropping point
 * as left early; a GPS-guessed bus without the word "guess". A trip with no bus or no GPS is left out of every figure.
 *
 * THE TIMER RULE (UI 3.1, the busmap rule word for word). One setTimeout chain, never setInterval, armed only after a read
 * settles and only while Now is the segment shown, the view is open, the page visible and the browser online. Cleared on a
 * segment change, on close, on hidden and on offline. Each open view owns its state; every callback checks it first, so a
 * read that settles after close draws nothing and arms nothing. */
var NextOnTime = (function (root) {
  'use strict';

  W.register({
    btTitle: { en: 'On time', hi: 'समय पर' },
    btEntryRunning: { en: 'Running now · Trips: {0}', hi: 'अभी चल रहीं · ट्रिप: {0}' },
    btEntryLate: { en: '{0} late', hi: '{0} देर से' },
    btEntryAllOk: { en: 'All on time', hi: 'सब समय पर' },
    btEntryYday: { en: 'Yesterday · left on time', hi: 'कल · समय पर निकलीं' },
    btEntryNoneYday: { en: 'Yesterday · nothing measured', hi: 'कल · कुछ मापा नहीं गया' },
    btEntryNoFig: { en: 'Figures did not load', hi: 'आंकड़े लोड नहीं हुए' },
    btSegNow: { en: 'Now', hi: 'अभी' },
    btSegDay: { en: 'Day', hi: 'दिन' },
    btSegFix: { en: 'What to fix', hi: 'क्या सुधारें' },
    btAsOf: { en: 'Figures as of {0}', hi: '{0} बजे तक के आंकड़े' },
    btAsOfOld: { en: 'Figures as of {0} · not updated for {1} min', hi: '{0} बजे तक के आंकड़े · {1} मिनट से अपडेट नहीं' },
    btRefresh: { en: 'Refresh', hi: 'ताज़ा करें' },
    btReading: { en: 'Reading', hi: 'पढ़ रहे हैं' },
    btNowCount: { en: 'Trips: {0} · Running late: {1}', hi: 'ट्रिप: {0} · देर से: {1}' },
    btGrpLate: { en: 'Running late · {0}', hi: 'देर से चल रहीं · {0}' },
    btGrpTrouble: { en: 'No bus or no GPS · {0}', hi: 'बस या GPS नहीं · {0}' },
    btGrpOk: { en: 'On time · {0}', hi: 'समय पर · {0}' },
    btGrpBefore: { en: 'Not left yet · {0}', hi: 'अभी निकली नहीं · {0}' },
    btSrcOffice: { en: 'Office', hi: 'ऑफ़िस' },
    btSrcGate: { en: 'Gate check', hi: 'गेट चेक' },
    btSrcRedbus: { en: 'redBus', hi: 'redBus' },
    btSrcGps: { en: 'GPS guess', hi: 'GPS अंदाज़ा' },
    btNoBusKnown: { en: 'No bus known', hi: 'कोई बस पता नहीं' },
    btNext: { en: 'Next {0} at {1}', hi: 'अगला {0} · {1} बजे' },
    btGpsAgo: { en: 'GPS {0}', hi: 'GPS {0}' },
    btNoGpsYet: { en: 'No GPS from this bus yet', hi: 'इस बस से अभी कोई GPS नहीं' },
    btLateN: { en: '{0} min late', hi: '{0} मिनट देर' },
    btOnTime: { en: 'On time', hi: 'समय पर' },
    btSilent: { en: 'GPS silent', hi: 'GPS बंद' },
    btNoGps: { en: 'No GPS', hi: 'GPS नहीं' },
    btNoBus: { en: 'No bus', hi: 'बस नहीं' },
    btLeaves: { en: 'Leaves {0}', hi: '{0} बजे निकलेगी' },
    btRunning: { en: 'Running', hi: 'चल रही' },
    btRunLate: { en: 'Running {0} min late', hi: '{0} मिनट देर से चल रही' },
    btNowNone: { en: 'No trips running now', hi: 'अभी कोई ट्रिप नहीं चल रही' },
    btNowNoneNext: { en: 'The next one leaves at {0}.', hi: 'अगली ट्रिप {0} बजे निकलेगी।' },
    btNowNoneSub: { en: 'Trips show here from an hour before they leave.', hi: 'ट्रिप निकलने से एक घंटा पहले यहाँ दिखती हैं।' },
    btSeeYday: { en: 'See yesterday', hi: 'कल का देखें' },
    btNoTt: { en: 'No timetable loaded yet', hi: 'अभी कोई टाइमटेबल लोड नहीं' },
    btNoTtSub: { en: 'The owner loads it from ITS. Until then there is nothing to measure.', hi: 'मालिक इसे ITS से लोड करते हैं। तब तक मापने को कुछ नहीं।' },
    btPrevDay: { en: 'Previous day', hi: 'पिछला दिन' },
    btNextDay: { en: 'Next day', hi: 'अगला दिन' },
    btNoNext: { en: 'Figures for the next day are not in yet.', hi: 'अगले दिन के आंकड़े अभी नहीं आए।' },
    btDate: { en: '{0} {1} {2}', hi: '{0} {1} {2}' },
    btDow0: { en: 'Sun', hi: 'रवि' },
    btDow1: { en: 'Mon', hi: 'सोम' },
    btDow2: { en: 'Tue', hi: 'मंगल' },
    btDow3: { en: 'Wed', hi: 'बुध' },
    btDow4: { en: 'Thu', hi: 'गुरु' },
    btDow5: { en: 'Fri', hi: 'शुक्र' },
    btDow6: { en: 'Sat', hi: 'शनि' },
    btYesterday: { en: 'Yesterday', hi: 'कल' },
    btToday: { en: 'Today, so far', hi: 'आज, अब तक' },
    btFigDep: { en: 'Left on time', hi: 'समय पर निकलीं' },
    btFigArr: { en: 'Arrived on time', hi: 'समय पर पहुँचीं' },
    btFigStops: { en: 'Stops on time', hi: 'स्टॉप समय पर' },
    btFig15: { en: 'Within 15 min', hi: '15 मिनट के अंदर' },
    btOfTrips: { en: 'of {0} trips measured', hi: '{0} मापी गई ट्रिप में से' },
    btOfStops: { en: 'of {0} stops measured', hi: '{0} मापे गए स्टॉप में से' },
    btNoneMeasured: { en: 'nothing measured', hi: 'कुछ मापा नहीं गया' },
    btLeftOut: { en: '{0} trips ran. Left out: {1} with no bus, {2} with no GPS.', hi: '{0} ट्रिप चलीं। गिनी नहीं गईं: {1} बिना बस, {2} बिना GPS।' },
    btLeftOutNone: { en: '{0} trips ran. None left out.', hi: '{0} ट्रिप चलीं। सब गिनी गईं।' },
    btStopsUnmeasured: { en: '{0} stops not measured (no map point, or no GPS near the stop).', hi: '{0} स्टॉप मापे नहीं गए (नक्शे पर जगह नहीं, या स्टॉप के पास GPS नहीं)।' },
    btTodaySoFar: { en: 'Trips still running are counted when they finish.', hi: 'चल रही ट्रिप खत्म होने पर गिनी जाएँगी।' },
    btGrpTrips: { en: 'Trips, worst first · {0}', hi: 'ट्रिप, सबसे खराब पहले · {0}' },
    btGrpLeftOut: { en: 'Left out · {0}', hi: 'गिनी नहीं गईं · {0}' },
    btDepOk: { en: 'Left on time', hi: 'समय पर निकली' },
    btDepLate: { en: 'Left {0} min late', hi: '{0} मिनट देर से निकली' },
    btDepEarly: { en: 'Left {0} min early', hi: '{0} मिनट पहले निकली' },
    btDepNone: { en: 'Leaving not measured', hi: 'निकलना मापा नहीं गया' },
    btArrOk: { en: 'Arrived on time', hi: 'समय पर पहुँची' },
    btArrLate: { en: 'Arrived {0} min late', hi: '{0} मिनट देर से पहुँची' },
    btArrNotYet: { en: 'Not arrived yet', hi: 'अभी पहुँची नहीं' },
    btArrNone: { en: 'Arrival not measured', hi: 'पहुँचना मापा नहीं गया' },
    btStopsOk: { en: '{0} of {1} stops on time', hi: '{1} में से {0} स्टॉप समय पर' },
    btWorst: { en: 'Worst {0}', hi: 'सबसे देर {0}' },
    btNoStopsMeasured: { en: 'No stops measured', hi: 'कोई स्टॉप मापा नहीं गया' },
    btNoGpsWhy: { en: 'No GPS from this bus. Buses on other GPS companies cannot be measured.', hi: 'इस बस से GPS नहीं आया। दूसरी GPS कंपनी वाली बसें मापी नहीं जा सकतीं।' },
    btDayNone: { en: 'No trips on this day', hi: 'इस दिन कोई ट्रिप नहीं' },
    btDayNoneSub: { en: 'No timetable was loaded for {0}.', hi: '{0} का टाइमटेबल लोड नहीं था।' },
    btFixRange: { en: 'Last 14 days · {0} to {1}', hi: 'पिछले 14 दिन · {0} से {1}' },
    btGrpStops: { en: 'Stops late on most days · {0}', hi: 'ज़्यादातर दिन देर वाले स्टॉप · {0}' },
    btLateDays: { en: 'Late {0} of {1} days · usually {2} min late', hi: '{1} में से {0} दिन देर · आमतौर पर {2} मिनट' },
    btRetime: { en: 'Due {0}. Try {1} in the timetable.', hi: 'समय {0}। टाइमटेबल में {1} करके देखें।' },
    btOps: { en: 'Due {0}. The delay varies by {1} min: for operations.', hi: 'समय {0}। देरी {1} मिनट तक बदलती है: ऑपरेशन देखें।' },
    btBadgeRetime: { en: 'New time', hi: 'नया समय' },
    btBadgeOps: { en: 'Operations', hi: 'ऑपरेशन' },
    btFixFoot: { en: 'Timetable times are changed in ITS, not here.', hi: 'टाइमटेबल का समय ITS में बदलता है, यहाँ नहीं।' },
    btGrpLegs: { en: 'Legs where buses lose time · {0}', hi: 'जहाँ बसें समय खोती हैं · {0}' },
    btLeg: { en: '{0} to {1}', hi: '{0} से {1}' },
    btLegDays: { en: '{0} · {1} days', hi: '{0} · {1} दिन' },
    btLegTimes: { en: 'Timetable {0} · actually {1}', hi: 'टाइमटेबल {0} · असल में {1}' },
    btHm: { en: '{0} h {1} min', hi: '{0} घंटे {1} मिनट' },
    btM: { en: '{0} min', hi: '{0} मिनट' },
    btGap: { en: '+{0} min', hi: '+{0} मिनट' },
    btGrpMatch: { en: 'Service matches to confirm · {0}', hi: 'पक्का करने वाले सर्विस मिलान · {0}' },
    btMatchRb: { en: 'redBus: {0}', hi: 'redBus: {0}' },
    btMatchIts: { en: 'ITS: {0}', hi: 'ITS: {0}' },
    btMatchWhy: { en: 'Same cities, starts {0} min apart', hi: 'वही शहर, {0} मिनट के अंतर पर शुरू' },
    btMatchYes: { en: 'Same service', hi: 'एक ही सर्विस' },
    btMatchNo: { en: 'Not the same', hi: 'अलग सर्विस' },
    btMatchYesQ: { en: 'Confirm this match?', hi: 'यह मिलान पक्का करें?' },
    btMatchYesMsg: { en: 'Buses picked for {0} at the gate or on redBus will count for {1}.', hi: 'गेट या redBus पर {0} के लिए चुनी गई बसें {1} में गिनी जाएँगी।' },
    btMatchYesOk: { en: 'Confirm', hi: 'पक्का करें' },
    btMatchNoQ: { en: 'Mark as not the same?', hi: 'अलग सर्विस मानें?' },
    btMatchNoMsg: { en: 'This pair is taken off the list.', hi: 'यह जोड़ी सूची से हट जाएगी।' },
    btMatchNoOk: { en: 'Not the same', hi: 'अलग सर्विस' },
    btMatched: { en: 'Match confirmed', hi: 'मिलान पक्का हुआ' },
    btUnmatched: { en: 'Marked as not the same', hi: 'अलग सर्विस माना गया' },
    btMatchFoot: { en: "Until a match is confirmed, that trip's bus comes only from a GPS guess or the office.", hi: 'मिलान पक्का होने तक उस ट्रिप की बस सिर्फ़ GPS अंदाज़े या ऑफ़िस से आती है।' },
    btFixNone: { en: 'Nothing to fix in the last 14 days', hi: 'पिछले 14 दिनों में सुधारने को कुछ नहीं' },
    btFixNoneSub: { en: 'No stop was late on most days.', hi: 'कोई स्टॉप ज़्यादातर दिन देर नहीं रहा।' },
    btFixFew: { en: 'Not enough days measured yet', hi: 'अभी काफ़ी दिन मापे नहीं गए' },
    btFixFewSub: { en: 'A stop shows here once it has 3 measured days.', hi: '3 मापे गए दिन होने पर स्टॉप यहाँ दिखता है।' },
    btBusHead: { en: 'Bus', hi: 'बस' },
    btFromOffice: { en: 'Set by the office', hi: 'ऑफ़िस ने लगाई' },
    btFromGate: { en: 'From the gate check', hi: 'गेट चेक से' },
    btFromRedbus: { en: 'From redBus', hi: 'redBus से' },
    btFromGps: { en: 'GPS guess, not confirmed', hi: 'GPS अंदाज़ा, पक्का नहीं' },
    btGuess: { en: 'Guess', hi: 'अंदाज़ा' },
    btGuessFoot: { en: 'It was the only bus at {0} in the hour before the trip. Tap it to confirm or change.', hi: 'ट्रिप से पहले के घंटे में {0} पर यही अकेली बस थी। पक्का करने या बदलने के लिए छुएँ।' },
    btChange: { en: 'Change', hi: 'बदलें' },
    btPickBus: { en: 'Pick the bus that ran this trip', hi: 'यह ट्रिप चलाने वाली बस चुनें' },
    btStopsHead: { en: 'Stops · {0}', hi: 'स्टॉप · {0}' },
    btDueAt: { en: 'Due {0}', hi: 'समय {0}' },
    btArrAt: { en: 'arrived {0}', hi: 'पहुँची {0}' },
    btLeftAt: { en: 'left {0}', hi: 'निकली {0}' },
    btExpAt: { en: 'expected {0}', hi: 'अनुमान {0}' },
    btDropPt: { en: 'Drop point', hi: 'उतरने की जगह' },
    btLeftEarlyN: { en: 'Left {0} min early', hi: '{0} मिनट पहले निकली' },
    btAtStop: { en: 'At the stop', hi: 'स्टॉप पर' },
    btNotYet: { en: 'Not yet', hi: 'अभी नहीं' },
    btExpLate: { en: 'Expected {0} min late', hi: '{0} मिनट देर का अनुमान' },
    btNotMeasured: { en: 'Not measured', hi: 'मापा नहीं गया' },
    btNoGpsAtStop: { en: 'No GPS at stop', hi: 'स्टॉप पर GPS नहीं' },
    btStopsFoot: { en: 'On time means within 5 minutes of the timetable.', hi: 'समय पर यानी टाइमटेबल से 5 मिनट के अंदर।' },
    btNoBusFoot: { en: 'No bus is known for this trip, so its stops are not measured.', hi: 'इस ट्रिप की बस पता नहीं, इसलिए स्टॉप मापे नहीं गए।' },
    btNoGpsFoot: { en: 'This bus sent no GPS, so its stops are not measured.', hi: 'इस बस ने GPS नहीं भेजा, इसलिए स्टॉप मापे नहीं गए।' },
    btTripGone: { en: 'This trip is no longer in the list', hi: 'यह ट्रिप अब सूची में नहीं है' },
    btWhichBus: { en: 'Which bus ran this trip?', hi: 'यह ट्रिप किस बस ने चलाई?' },
    btBackStops: { en: 'Back to the stops', hi: 'स्टॉप पर वापस' },
    btSearchBus: { en: 'Search bus number', hi: 'बस नंबर खोजें' },
    btClearBus: { en: 'No bus', hi: 'कोई बस नहीं' },
    btClearSub: { en: 'Clear it. The trip is left out until a bus is known.', hi: 'हटा दें। बस पता होने तक ट्रिप गिनी नहीं जाएगी।' },
    btCurrent: { en: 'Now', hi: 'अभी' },
    btNoBuses: { en: 'No buses on the register', hi: 'रजिस्टर में कोई बस नहीं' },
    btSaved: { en: 'Saved. The trip is measured again within 10 minutes.', hi: 'सहेजा। ट्रिप 10 मिनट में फिर से मापी जाएगी।' },
    btSaveGone: { en: 'This trip is not in the timetable any more.', hi: 'यह ट्रिप अब टाइमटेबल में नहीं है।' },
    btLoadFail: { en: 'Could not load the figures', hi: 'आंकड़े लोड नहीं हुए' },
    btOfflineSub: { en: 'These figures come from the server. Connect and try again.', hi: 'ये आंकड़े सर्वर से आते हैं। इंटरनेट जोड़कर फिर कोशिश करें।' },
    btRetry: { en: 'Try again', hi: 'फिर कोशिश करें' },
    btSignInAgain: { en: 'Sign in again to see this', hi: 'इसे देखने के लिए फिर से लॉगिन करें' },
    /* "who opened what" labels for the two sheets (adoption.js reads adPl_{name}; UI 8) */
    adPl_ontime: { en: 'On time', hi: 'समय पर' },
    adPl_btTrip: { en: 'Trip stops', hi: 'ट्रिप के स्टॉप' }
  });

  var MIN = 60000, DAY = 86400000, IST = 19800000;
  var NOW_MS = 2 * MIN;            /* Now re-reads every 2 minutes while shown (UI 3.1) */
  var ENTRY_MS = 10 * MIN;         /* the entry row's cache: the recompute period (UI 2) */
  var OLD_MS = 25 * MIN;           /* two missed recomputes and a margin: the sub turns amber (UI 3.0) */
  var LATE_MIN = 5;                /* on time = within 5 min (spec value) */
  var CUT = { trips: 100, leftout: 100, late: 100, trouble: 100, ok: 100, before: 100, stops: 50, legs: 30 };
  var DASH = '\u2014';
  var SRC_WORD = { office: 'btSrcOffice', gate: 'btSrcGate', redbus: 'btSrcRedbus', gps: 'btSrcGps' };
  var FROM_WORD = { office: 'btFromOffice', gate: 'btFromGate', redbus: 'btFromRedbus', gps: 'btFromGps' };
  var RUNNING = { ontime: 1, late: 1, silent: 1, running: 1 };

  /* ===== small helpers ===================================================================================== */

  function Kt() { return root.Kit; }
  function esc(s) { return Kt().esc(s); }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function offline() { return typeof navigator !== 'undefined' && navigator.onLine === false; }
  function hidden() { return typeof document !== 'undefined' && document.visibilityState === 'hidden'; }
  function rnd(v) { return Math.round(Number(v) || 0); }
  function wallNow() { return Date.now(); }

  /* HH:MM in IST whatever the phone's zone (UI 0.2) */
  function hm(ms) {
    if (!isNum(ms)) return DASH;
    var d = new Date(ms + IST);
    return pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes());
  }
  function istDate(ms) {
    var d = new Date(ms + IST);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  function partsOf(date) {
    var p = String(date || '').split('-');
    var d = new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2])));
    return isNaN(d.getTime()) ? null : d;
  }
  function addDays(date, n) {
    var d = partsOf(date);
    if (!d) return date;
    d = new Date(d.getTime() + n * DAY);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  function dayMon(date) {
    var d = partsOf(date);
    return d ? d.getUTCDate() + ' ' + W.t('kitMon' + d.getUTCMonth()) : String(date || '');
  }
  function dateLine(date) {
    var d = partsOf(date);
    return d ? W.t('btDate', [W.t('btDow' + d.getUTCDay()), d.getUTCDate(), W.t('kitMon' + d.getUTCMonth())]) : String(date || '');
  }
  /* "Yesterday" / "Today, so far" / nothing, for a date seen from now */
  function dayWord(date, now) {
    var today = istDate(now);
    if (date === today) return W.t('btToday');
    if (date === addDays(today, -1)) return W.t('btYesterday');
    return '';
  }

  /* a percentage, or null when nothing was measured: null is drawn as a dash, never 0 (UI 3.2) */
  function pct(ok, n) {
    if (!isNum(n) || n <= 0 || !isNum(ok)) return null;
    return Math.round(100 * ok / n);
  }
  function dur(min) {
    var m = Math.max(0, rnd(min)), h = Math.floor(m / 60);
    return h ? W.t('btHm', [h, m % 60]) : W.t('btM', [m]);
  }
  function hmToMin(s) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(s || ''));
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  }
  function lateText(d) { return W.t('btLateN', [Math.max(LATE_MIN + 1, rnd(d))]); }

  /* ===== the rows: pure, no document (the test calls these) ================================================ */

  function busLine(t) {
    if (!t.reg) return W.t('btNoBusKnown');
    var src = SRC_WORD[t.source];
    return String(t.regText || t.reg) + (src ? ' · ' + W.t(src) : '');
  }
  function gpsLine(t, now) {
    return isNum(t.lastPing) ? W.t('btGpsAgo', [Kt().ago(t.lastPing, now)]) : W.t('btNoGpsYet');
  }
  function titleOf(t) { return hm(t.depSched) + ' ' + String(t.route || t.serviceId || ''); }
  function byDep(a, b) { return (a.depSched || 0) - (b.depSched || 0) || String(a.serviceId).localeCompare(String(b.serviceId)); }

  /* the right-hand word of a trip on Now, and its tone (UI 3.1) */
  function nowRight(t) {
    switch (t.state) {
      case 'late': return { right: lateText(t.delayMin), tone: 'red' };
      case 'ontime': case 'running': return { right: W.t('btOnTime'), tone: 'green' };
      case 'silent': return { right: W.t('btSilent'), tone: 'amber' };
      case 'nogps': return { right: W.t('btNoGps'), tone: 'grey' };
      case 'nobus': return { right: W.t('btNoBus'), tone: 'grey' };
      case 'before': return { right: W.t('btLeaves', [hm(t.depSched)]), tone: 'grey' };
      default: return { right: DASH, tone: 'grey', dash: true };
    }
  }

  /* 'set' is this file's own word, never the server's: a bus has just been set on a trip that had none, or in place of one
     that sent nothing. The figures are still the ones of before and are made again within 10 minutes (UI 5.2), so until
     then the trip neither has no bus nor sends no GPS: its row says when it will be measured, and a dash (see pick). */
  function nowRow(t, now) {
    var r = nowRight(t);
    var o = { serviceId: t.serviceId, date: t.date, title: titleOf(t), subs: [busLine(t)], right: r.right, tone: r.tone, dot: r.tone, dash: !!r.dash };
    if (t.state === 'set') { o.subs.push(W.t('btSaved')); o.wrap = true; }
    else if (t.state !== 'nobus') {
      if (t.state === 'before') o.subs.push(gpsLine(t, now));
      else {
        var nx = t.next, parts = [];
        if (nx && nx.name) parts.push(W.t('btNext', [nx.name, hm(isNum(nx.expected) ? nx.expected : nx.sched)]));
        parts.push(gpsLine(t, now));
        o.subs.push(parts.join(' · '));
      }
    }
    return o;
  }

  function trips(json) { return json && Array.isArray(json.trips) ? json.trips.filter(function (t) { return t && typeof t === 'object'; }) : []; }

  /* Now: in  /bus/now's answer and the time;  out { kind: notimetable | none | list, count, groups, nextDep } */
  function rowsNow(json, now) {
    if (!json || typeof json !== 'object') return { kind: 'none', groups: [], count: { trips: 0, late: 0 }, nextDep: null };
    if (json.services === 0) return { kind: 'notimetable', groups: [], count: { trips: 0, late: 0 }, nextDep: null };
    var list = trips(json).filter(function (t) { return t.state !== 'done'; });
    var g = { late: [], trouble: [], ok: [], before: [] };
    var TROUBLE = { silent: 0, nogps: 1, nobus: 2 };
    list.forEach(function (t) {
      if (t.state === 'late') g.late.push(t);
      else if (t.state === 'ontime' || t.state === 'running') g.ok.push(t);
      else if (t.state === 'before') g.before.push(t);
      else g.trouble.push(t);
    });
    g.late.sort(function (a, b) { return (Number(b.delayMin) || 0) - (Number(a.delayMin) || 0) || byDep(a, b); });
    g.trouble.sort(function (a, b) {
      var x = TROUBLE[a.state] === undefined ? 3 : TROUBLE[a.state], y = TROUBLE[b.state] === undefined ? 3 : TROUBLE[b.state];
      return x - y || byDep(a, b);
    });
    g.ok.sort(byDep); g.before.sort(byDep);
    var WORD = { late: 'btGrpLate', trouble: 'btGrpTrouble', ok: 'btGrpOk', before: 'btGrpBefore' };
    var groups = [];
    ['late', 'trouble', 'ok', 'before'].forEach(function (id) {
      if (g[id].length) groups.push({ id: id, head: W.t(WORD[id], [g[id].length]), rows: g[id].map(function (t) { return nowRow(t, now); }) });
    });
    return { kind: list.length ? 'list' : 'none', groups: groups, count: { trips: list.length, late: g.late.length }, nextDep: isNum(json.nextDep) ? json.nextDep : null };
  }

  /* the trips the entry row calls running: left (depSched passed) and neither before nor done (UI 2) */
  function running(json, now) {
    return trips(json).filter(function (t) { return isNum(t.depSched) && t.depSched <= now && t.state !== 'before' && t.state !== 'done'; });
  }

  /* left out of the figures, as the server counts them (bustime_jobs.day_report): no bus; or a bus that sent nothing
     near any stop -- the trip says nogps, or it finished with no stop measured */
  function leftOutKind(t) {
    if (!t.reg || t.state === 'nobus') return 'nobus';
    if (t.state === 'set') return 'set';
    if (t.state === 'nogps' || (t.state === 'done' && !(Number(t.stopsMeasured) > 0))) return 'nogps';
    return null;
  }

  function depWord(t) {
    var d = t.dep;
    if (!d) return W.t('btDepNone');
    if (d.status === 'on_time') return W.t('btDepOk');
    if (d.status === 'late') return W.t('btDepLate', [rnd(d.delayMin)]);
    if (d.status === 'early') return W.t('btDepEarly', [Math.abs(rnd(d.delayMin))]);
    return W.t('btDepNone');
  }
  function arrWord(t) {
    var a = t.arr;
    if (a && (a.status === 'on_time' || a.status === 'early')) return W.t('btArrOk');
    if (a && a.status === 'late') return W.t('btArrLate', [rnd(a.delayMin)]);
    if (RUNNING[t.state] || t.state === 'before') return W.t('btArrNotYet');
    return W.t('btArrNone');
  }

  function dayRow(t) {
    var o = { serviceId: t.serviceId, date: t.date, title: titleOf(t), subs: [busLine(t)] };
    var lo = leftOutKind(t);
    if (lo === 'nobus') { o.right = W.t('btNoBus'); o.tone = 'grey'; o.dot = 'grey'; return o; }
    if (lo === 'set') { o.subs.push(W.t('btSaved')); o.wrap = true; o.right = DASH; o.dash = true; o.tone = 'grey'; o.dot = 'grey'; return o; }
    if (lo === 'nogps') { o.subs.push(W.t('btNoGpsWhy')); o.wrap = true; o.right = W.t('btNoGps'); o.tone = 'grey'; o.dot = 'grey'; return o; }
    o.subs.push(depWord(t) + ' · ' + arrWord(t));
    var w = t.worst, measured = Number(t.stopsMeasured) || 0;
    var late = !!(w && isNum(w.delayMin) && w.delayMin > LATE_MIN);
    o.subs.push(measured > 0 ? W.t('btStopsOk', [Number(t.stopsOk) || 0, measured]) + (late ? ' · ' + W.t('btWorst', [w.name]) : '') : W.t('btNoStopsMeasured'));
    if (late) { o.right = lateText(w.delayMin); o.tone = 'red'; }
    else if (measured > 0 && Number(t.stopsOk) === measured) { o.right = W.t('btOnTime'); o.tone = 'green'; }
    else if (RUNNING[t.state]) { o.right = W.t('btRunning'); o.tone = 'grey'; }
    else { o.right = DASH; o.tone = 'grey'; o.dash = true; }
    o.dot = o.tone;
    return o;
  }

  function fig(label, c, of) {
    c = c || {};
    var v = pct(c.ok, c.n);
    return { label: W.t(label), value: v, of: v === null ? W.t('btNoneMeasured') : W.t(of, [c.n]) };
  }

  /* Day: in /bus/day's answer;  out { kind: notimetable | none | list, date, figs, foot, groups } */
  function rowsDay(json) {
    var out = { kind: 'list', date: json && json.date, figs: [], foot: [], groups: [] };
    if (!json || typeof json !== 'object') { out.kind = 'none'; return out; }
    if (json.services === 0) { out.kind = 'notimetable'; return out; }
    var list = trips(json);
    if (!list.length) { out.kind = 'none'; return out; }
    var h = json.headline || {};
    out.figs = [fig('btFigDep', h.dep, 'btOfTrips'), fig('btFigArr', h.arr, 'btOfTrips'), fig('btFigStops', h.stops, 'btOfStops'), fig('btFig15', h.within15, 'btOfTrips')];
    if (isNum(h.ran)) {
      var nb = Number(h.noBus) || 0, ng = Number(h.noGps) || 0;
      out.foot.push(nb + ng === 0 ? W.t('btLeftOutNone', [h.ran]) : W.t('btLeftOut', [h.ran, nb, ng]));
    }
    if (isNum(h.stopsNotMeasured) && h.stopsNotMeasured > 0) out.foot.push(W.t('btStopsUnmeasured', [h.stopsNotMeasured]));
    if (json.final === false) out.foot.push(W.t('btTodaySoFar'));
    var main = [], nobus = [], nogps = [];
    list.forEach(function (t) {
      var lo = leftOutKind(t);
      if (lo === 'nobus') nobus.push(t); else if (lo) nogps.push(t); else main.push(t);
    });
    main.sort(function (a, b) {
      var x = a.worst && isNum(a.worst.delayMin) ? a.worst.delayMin : null, y = b.worst && isNum(b.worst.delayMin) ? b.worst.delayMin : null;
      if (x !== null && y !== null) return y - x || byDep(a, b);
      if (x !== null) return -1;
      if (y !== null) return 1;
      return byDep(a, b);
    });
    nobus.sort(byDep); nogps.sort(byDep);
    if (main.length) out.groups.push({ id: 'trips', head: W.t('btGrpTrips', [main.length]), rows: main.map(dayRow) });
    var lo2 = nobus.concat(nogps);
    if (lo2.length) out.groups.push({ id: 'leftout', head: W.t('btGrpLeftOut', [lo2.length]), rows: lo2.map(dayRow) });
    return out;
  }

  /* What to fix: in /bus/fix's answer;  out { kind: nothing | few | list, range, stops, legs, matches } */
  function rowsFix(json) {
    json = json && typeof json === 'object' ? json : {};
    var stops = Array.isArray(json.stops) ? json.stops : [], legs = Array.isArray(json.legs) ? json.legs : [], matches = Array.isArray(json.matches) ? json.matches : [];
    var out = { kind: 'list', range: json.from && json.to ? W.t('btFixRange', [dayMon(json.from), dayMon(json.to)]) : '', stops: [], legs: [], matches: [] };
    legs = legs.filter(function (l) { return l && isNum(l.gapMin) && l.gapMin > 0; });
    if (!stops.length && !legs.length && !matches.length) { out.kind = (Number(json.daysMeasured) || 0) >= 3 ? 'nothing' : 'few'; return out; }
    out.stops = stops.map(function (s) {
      var retime = s.action === 'retime' && s.suggested;
      return {
        title: String(s.stop || '') + ' · ' + String(s.dep || '') + ' ' + String(s.route || ''),
        subs: [W.t('btLateDays', [s.lateDays, s.days, rnd(s.medianMin)]), retime ? W.t('btRetime', [s.sched, s.suggested]) : W.t('btOps', [s.sched, rnd(s.spreadMin)])],
        badge: retime ? { text: W.t('btBadgeRetime'), tone: 'blue' } : { text: W.t('btBadgeOps'), tone: 'orange' }
      };
    });
    /* "Legs where buses lose time": a leg the buses run faster than the timetable loses none, so it is not drawn here */
    out.legs = legs.map(function (l) {
      return {
        title: W.t('btLeg', [l.from, l.to]),
        subs: [W.t('btLegDays', [String(l.dep || '') + ' ' + String(l.route || ''), l.days]), W.t('btLegTimes', [dur(l.schedMin), dur(l.actualMin)])],
        right: W.t('btGap', [rnd(l.gapMin)]), tone: 'red'
      };
    });
    out.matches = matches.map(function (m) {
      var a = hmToMin(m.rbStart), b = hmToMin(m.itsStart), gap = a !== null && b !== null ? Math.abs(a - b) : null;
      if (gap !== null && gap > 720) gap = 1440 - gap;
      return {
        rbId: String(m.rbId), itsId: String(m.itsId), rbName: String(m.rbName || m.rbId), itsName: String(m.itsName || m.itsId),
        title: W.t('btMatchRb', [String(m.rbName || m.rbId) + (m.rbStart ? ' ' + m.rbStart : '')]),
        its: W.t('btMatchIts', [String(m.itsName || m.itsId) + (m.itsStart ? ' ' + m.itsStart : '')]),
        why: gap !== null ? W.t('btMatchWhy', [gap]) : ''
      };
    });
    return out;
  }

  /* one trip's stops, in seq order (UI 5.1). A dropping point is never "left early"; missed and unmeasured never late. */
  function stopRows(t) {
    var none = t.state === 'nobus' || t.state === 'nogps' || t.state === 'set';
    var list = (t.stops || []).filter(function (s) { return s && typeof s === 'object'; }).slice().sort(function (a, b) { return (a.seq || 0) - (b.seq || 0); });
    return list.map(function (s, i) {
      var parts = [W.t('btDueAt', [hm(s.sched)])], o = { title: String(s.name || ''), right: '', tone: 'grey', dot: 'grey', wrap: true };
      var drop = s.kind === 'dropping';
      if (!none) {
        var st = s.status;
        if (st === 'early' && drop) st = 'on_time';
        if (st === 'on_time' || st === 'late' || st === 'early') {
          if (i > 0 && isNum(s.arrived)) parts.push(W.t('btArrAt', [hm(s.arrived)]));
          if (isNum(s.left)) parts.push(W.t('btLeftAt', [hm(s.left)]));
        }
        if (st === 'on_time') { o.right = W.t('btOnTime'); o.tone = 'green'; }
        else if (st === 'late') { o.right = lateText(s.delayMin); o.tone = 'red'; }
        else if (st === 'early') { o.right = W.t('btLeftEarlyN', [Math.max(1, Math.abs(rnd(s.delayMin)))]); o.tone = 'red'; }
        else if (st === 'at_stop') { o.right = W.t('btAtStop'); if (isNum(s.arrived)) parts.push(W.t('btArrAt', [hm(s.arrived)])); }
        else if (st === 'pending') {
          if (isNum(s.delayMin) && s.delayMin > LATE_MIN) { o.right = W.t('btExpLate', [rnd(s.delayMin)]); o.tone = 'amber'; }
          else o.right = W.t('btNotYet');
          if (isNum(s.expected)) parts.push(W.t('btExpAt', [hm(s.expected)]));
        }
        else if (st === 'missed') o.right = W.t('btNoGpsAtStop');
        else if (st === 'unmeasured') o.right = W.t('btNotMeasured');
        else { o.right = DASH; o.dash = true; }
        o.dot = o.tone;
      } else o.right = '';
      o.sub = (drop ? W.t('btDropPt') + ' · ' : '') + parts.join(' · ');
      return o;
    });
  }

  /* the entry row's words, from its cache (UI 2) */
  function entryText(c, now) {
    c = c || {};
    if (c.status === 'offline' && !c.now) return { sub: W.t('shOffline'), right: null, seg: 'auto' };
    if (c.status === 'fail' && !c.now) return { sub: W.t('btEntryNoFig'), right: null, seg: 'auto' };
    if (!c.now) return { sub: null, right: null, seg: 'auto' };
    var run = running(c.now, now);
    if (run.length) {
      var late = run.filter(function (t) { return t.state === 'late'; }).length;
      return { sub: W.t('btEntryRunning', [run.length]), right: late ? { text: W.t('btEntryLate', [late]), tone: 'red' } : { text: W.t('btEntryAllOk'), tone: 'green' }, seg: 'now' };
    }
    if (!c.yday) return { sub: null, right: null, seg: 'day' };
    var dep = (c.yday.headline || {}).dep || {}, p = pct(dep.ok, dep.n);
    return p === null ? { sub: W.t('btEntryNoneYday'), right: DASH, seg: 'day' } : { sub: W.t('btEntryYday'), right: p + '%', seg: 'day' };
  }

  /* ===== drawing =========================================================================================== */

  function rowHtml(o, act) {
    var K = Kt(), tag = act ? 'button' : 'div';
    var subs = (o.subs || (o.sub ? [o.sub] : [])).filter(function (s) { return s; }).map(function (s) {
      return '<span class="k-row-sub' + (o.wrap ? ' sh-wrap' : '') + '">' + esc(s) + '</span>';
    }).join('');
    var right = '';
    if (o.right) right = '<span class="k-row-r k-tone-' + esc(o.tone || 'grey') + (o.dash ? ' bt-dash' : '') + '">' + esc(o.right) + '</span>';
    var badge = o.badge ? K.badge(o.badge.text, o.badge.tone) : '';
    var lead = o.dot ? '<span class="k-dot-s k-bg-' + esc(o.dot) + '"></span>' : '';
    var attr = act ? ' type="button" data-act="' + esc(act) + '" data-args="' + esc(JSON.stringify(o.args || { serviceId: o.serviceId, date: o.date })) + '" data-json="1"' : '';
    return '<' + tag + attr + ' class="k-row' + (act ? ' k-row-tap' : '') + '">' + lead +
      '<span class="k-row-main"><span class="k-row-title">' + esc(o.title) + '</span>' + subs + '</span>' + right + badge +
      (act ? '<span class="k-chev">' + root.Icon('chevron', 14) + '</span>' : '') + '</' + tag + '>';
  }

  /* a group of rows, the first `cap` of them, then "Show N more" (UI 3.2 Size) */
  function groupHtml(head, rows, cap, more, act, foot) {
    var K = Kt(), shown = rows.slice(0, cap);
    var html = K.group({ head: head, rows: shown.map(function (r) { return rowHtml(r, act); }), foot: foot });
    if (rows.length > cap) html += K.button({ kind: 'plain', label: W.t('shMore', [rows.length - cap]), act: 'btMore', args: more });
    return html;
  }

  function figsHtml(figs) {
    return '<div class="k-tiles bt-figs">' + figs.map(function (f) {
      var v = f.value === null ? '<span class="bt-dash">' + DASH + '</span>' : esc(f.value) + '<span class="k-tile-unit">%</span>';
      return '<div class="k-tile"><span class="k-tile-label">' + esc(f.label) + '</span><span class="k-tile-value">' + v + '</span><span class="bt-fig-n">' + esc(f.of) + '</span></div>';
    }).join('') + '</div>';
  }

  /* ===== the open view's state ============================================================================= */

  var VIEWS = {}, vid = 0, lastView = null, deskSt = null;

  function newView(ctx, seg, mode) {
    var now = ctx.now();
    var st = {
      id: ++vid, ctx: ctx, mode: mode, seg: seg === 'day' || seg === 'fix' ? seg : 'now', auto: !(seg === 'now' || seg === 'day' || seg === 'fix'),
      date: addDays(istDate(now), -1), now: null, nowAt: 0, days: {}, fix: null, timer: null, alive: true,
      busy: {}, fail: {}, cap: {}, h: null, el: null, listening: false
    };
    /* what a read, the two minutes and a save draw: never under a press (kit.js afterPress) */
    var draw = function () { paint(st); };
    st.later = function () { Kt().afterPress(draw); };
    VIEWS[st.id] = st;
    lastView = st;
    return st;
  }

  function isAlive(st) {
    if (!st.alive) return false;
    if (st.mode === 'screen' && (deskSt !== st || !st.el || st.el.isConnected === false)) { kill(st); return false; }
    return true;
  }
  function stopTimer(st) { if (st.timer !== null) { clearTimeout(st.timer); st.timer = null; } }
  function kill(st) {
    st.alive = false;                      /* first, so nothing in flight can draw or arm */
    stopTimer(st);
    unlisten(st);
    delete VIEWS[st.id];
  }

  function arm(st, delay) {
    stopTimer(st);
    if (!isAlive(st) || st.seg !== 'now' || hidden() || offline()) return;
    st.timer = setTimeout(function () {
      st.timer = null;
      if (!isAlive(st) || st.seg !== 'now') return;
      load(st, 'now');
    }, delay === undefined ? NOW_MS : delay);
  }

  function listen(st) {
    if (st.listening) return;
    st.listening = true;
    st.onVis = function () {
      if (!isAlive(st)) return;
      if (hidden()) { stopTimer(st); return; }
      resume(st);
    };
    st.onOnline = function () { if (isAlive(st)) resume(st); };
    st.onOffline = function () { stopTimer(st); };
    if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('visibilitychange', st.onVis);
    if (root.addEventListener) { root.addEventListener('online', st.onOnline); root.addEventListener('offline', st.onOffline); }
  }
  function unlisten(st) {
    if (!st.listening) return;
    st.listening = false;
    if (typeof document !== 'undefined' && document.removeEventListener) document.removeEventListener('visibilitychange', st.onVis);
    if (root.removeEventListener) { root.removeEventListener('online', st.onOnline); root.removeEventListener('offline', st.onOffline); }
  }
  /* visible or online again, on Now: read at once when what is shown is over 2 minutes old, else the rest of the 2 minutes */
  function resume(st) {
    if (st.seg !== 'now' || st.busy.now) return;
    var age = wallNow() - (st.nowAt || 0);
    if (!st.now || age > NOW_MS) load(st, 'now'); else arm(st, Math.max(0, NOW_MS - age));
  }

  /* ----- reading ----- */

  function read(which, date) {
    var S0 = root.Sync;
    if (offline()) return Promise.resolve({ ok: false, kind: 'offline', status: 0 });
    if (!S0 || typeof S0.busRead !== 'function') return Promise.resolve({ ok: false, kind: 'server', status: 0 });
    return Promise.resolve().then(function () { return S0.busRead(which, date); }).then(function (a) {
      return a && typeof a === 'object' ? a : { ok: false, kind: 'server', status: 0 };
    }, function () { return { ok: false, kind: 'offline', status: 0 }; });
  }
  function save(path, body) {
    var S0 = root.Sync;
    if (offline()) return Promise.resolve({ ok: false, kind: 'offline', status: 0 });
    if (!S0 || typeof S0.busSave !== 'function') return Promise.resolve({ ok: false, kind: 'server', status: 0 });
    return Promise.resolve().then(function () { return S0.busSave(path, body); }).then(function (a) {
      return a && typeof a === 'object' ? a : { ok: false, kind: 'server', status: 0 };
    }, function () { return { ok: false, kind: 'offline', status: 0 }; });
  }
  function failKind(a) {
    if (a.kind === 'offline') return 'offline';
    if (a.kind === 'refused') return a.status === 401 ? 'r401' : 'r403';
    return 'server';
  }
  function keyOf(st, which) { return which === 'day' ? 'day:' + st.date : which; }
  function dataOf(st, which, date) { return which === 'now' ? st.now : which === 'fix' ? st.fix : st.days[date || st.date] || null; }

  /* One read of a segment. A day is kept under its own date, so a fast run of taps on the stepper never draws an older
     day over a newer one: whatever settles is stored where it belongs, and only the date shown is drawn. */
  function load(st, which) {
    var date = st.date, key = which === 'day' ? 'day:' + date : which;
    if (st.busy[key] || !isAlive(st)) return Promise.resolve();
    if (which === 'now') stopTimer(st);
    st.busy[key] = true;
    st.later();
    return read(which, which === 'day' ? date : undefined).then(function (a) {
      st.busy[key] = false;
      if (!isAlive(st)) return;                          /* closed while the read was out: draw nothing, arm nothing */
      var had = dataOf(st, which, date);
      if (a.ok && a.body && typeof a.body === 'object') {
        delete st.fail[key];
        if (which === 'now') { st.now = a.body; st.nowAt = wallNow(); }
        else if (which === 'fix') st.fix = a.body;
        else st.days[date] = a.body;
        entryTake(st, which, date, a.body);
      } else if (had) {
        Kt().toast(W.t('shRefresh', [hm(had.computedAt)]));
      } else st.fail[key] = failKind(a);
      /* 'auto' (UI 3.0): nothing running on Now means Day, yesterday */
      if (which === 'now' && st.auto) {
        st.auto = false;
        if (a.ok && st.seg === 'now' && !running(st.now, st.ctx.now()).length && rowsNow(st.now, st.ctx.now()).kind !== 'notimetable') {
          st.seg = 'day';
          st.later();
          return load(st, 'day');
        }
      }
      st.later();
      if (which === 'now') arm(st);
    });
  }

  /* show a segment: from memory when it was read in this view (Now only when under 2 minutes old), else read it */
  function show(st) {
    stopTimer(st);
    paint(st);
    if (st.seg === 'now') {
      if (st.now && wallNow() - st.nowAt <= NOW_MS) arm(st, Math.max(0, NOW_MS - (wallNow() - st.nowAt)));
      else load(st, 'now');
    } else if (st.seg === 'fix') { if (!st.fix) load(st, 'fix'); }
    else if (!st.days[st.date]) load(st, 'day');
  }

  /* ----- what is drawn ----- */

  function stateHtml(kind) {
    var K = Kt();
    if (kind === 'offline') return K.empty({ icon: 'cloud-off', title: W.t('shOffline'), sub: W.t('btOfflineSub') }) + K.button({ kind: 'secondary', label: W.t('btRetry'), act: 'btRetry' });
    if (kind === 'r403') return K.empty({ icon: 'lock', title: W.t('shNoOpen'), sub: W.t('shAsk') });
    if (kind === 'r401') return K.empty({ icon: 'lock', title: W.t('btSignInAgain') });
    return K.error({ title: W.t('btLoadFail'), act: 'btRetry' });
  }

  function nowHtml(st) {
    var K = Kt();
    if (!st.now) return st.fail.now && !st.busy.now ? stateHtml(st.fail.now) : K.skeleton(5);
    var m = rowsNow(st.now, st.ctx.now());
    if (m.kind === 'notimetable') return K.empty({ icon: 'clock', title: W.t('btNoTt'), sub: W.t('btNoTtSub') });
    if (m.kind === 'none') {
      return K.empty({ icon: 'clock', title: W.t('btNowNone'), sub: m.nextDep !== null ? W.t('btNowNoneNext', [hm(m.nextDep)]) : W.t('btNowNoneSub') }) +
        K.button({ kind: 'secondary', label: W.t('btSeeYday'), act: 'btSeeYday' });
    }
    var html = '<p class="bt-count">' + esc(W.t('btNowCount', [m.count.trips, m.count.late])) + '</p>';
    m.groups.forEach(function (g, i) {
      var head = i === 0 ? { title: g.head, link: { label: st.busy.now ? W.t('btReading') : W.t('btRefresh'), act: 'btRefresh' } } : g.head;
      html += groupHtml(head, g.rows, st.cap[g.id] || CUT[g.id], g.id, 'btTrip');
    });
    return html;
  }

  function stepperHtml(st) {
    var today = istDate(st.ctx.now()), atEnd = st.date >= today, word = dayWord(st.date, st.ctx.now());
    return '<div class="bt-date">' +
      '<button type="button" class="bt-step" data-act="btPrev" aria-label="' + esc(W.t('btPrevDay')) + '">' + root.Icon('back', 18) + '</button>' +
      '<div class="bt-date-t"><span class="bt-date-d">' + esc(dateLine(st.date)) + '</span>' + (word ? '<span class="bt-date-s">' + esc(word) + '</span>' : '') + '</div>' +
      '<button type="button" class="bt-step" data-act="btNext" aria-label="' + esc(W.t('btNextDay')) + '"' +
      (atEnd ? ' aria-disabled="true" data-why="' + esc(W.t('btNoNext')) + '"' : '') + '>' + root.Icon('chevron', 18) + '</button></div>';
  }

  function dayHtml(st) {
    var K = Kt(), d = st.days[st.date], key = 'day:' + st.date, html = stepperHtml(st);
    if (!d) return html + (st.fail[key] && !st.busy[key] ? stateHtml(st.fail[key]) : K.skeleton(5));
    var m = rowsDay(d);
    if (m.kind === 'notimetable') return html + K.empty({ icon: 'clock', title: W.t('btNoTt'), sub: W.t('btNoTtSub') });
    if (m.kind === 'none') return html + K.empty({ icon: 'clock', title: W.t('btDayNone'), sub: W.t('btDayNoneSub', [dateLine(st.date)]) });
    html += figsHtml(m.figs);
    m.foot.forEach(function (f) { html += '<p class="k-foot">' + esc(f) + '</p>'; });
    m.groups.forEach(function (g) { html += groupHtml(g.head, g.rows, st.cap[g.id] || CUT[g.id], g.id, 'btTrip'); });
    return html;
  }

  function matchHtml(mt) {
    var K = Kt(), args = { rbId: mt.rbId, itsId: mt.itsId };
    return '<div class="bt-match" data-match="' + esc(mt.rbId + '|' + mt.itsId) + '">' + rowHtml({ title: mt.title, subs: [mt.its, mt.why] }) +
      '<div class="bt-match-act">' + K.button({ kind: 'secondary', label: W.t('btMatchNo'), act: 'btMatchNo', args: args }) +
      K.button({ kind: 'primary', label: W.t('btMatchYes'), act: 'btMatchYes', args: args }) + '</div></div>';
  }

  function fixHtml(st) {
    var K = Kt();
    if (!st.fix) return st.fail.fix && !st.busy.fix ? stateHtml(st.fail.fix) : K.skeleton(5);
    var m = rowsFix(st.fix);
    if (m.kind === 'nothing') return K.empty({ icon: 'check-circle', title: W.t('btFixNone'), sub: W.t('btFixNoneSub') });
    if (m.kind === 'few') return K.empty({ icon: 'clock', title: W.t('btFixFew'), sub: W.t('btFixFewSub') });
    var html = m.range ? '<p class="bt-count">' + esc(m.range) + '</p>' : '';
    if (m.stops.length) {
      m.stops.forEach(function (r) { r.wrap = true; });
      html += groupHtml(W.t('btGrpStops', [m.stops.length]), m.stops, st.cap.stops || CUT.stops, 'stops', null, W.t('btFixFoot'));
    }
    if (m.legs.length) html += groupHtml(W.t('btGrpLegs', [m.legs.length]), m.legs, st.cap.legs || CUT.legs, 'legs', null);
    if (m.matches.length) html += K.group({ head: W.t('btGrpMatch', [m.matches.length]), rows: m.matches.map(matchHtml), foot: W.t('btMatchFoot') });
    return html;
  }

  function contentHtml(st) { return st.seg === 'day' ? dayHtml(st) : st.seg === 'fix' ? fixHtml(st) : nowHtml(st); }

  function segHtml(st) {
    return '<div class="bt-seg" data-control="bt-seg">' + Kt().segmented({ id: 'btSeg', on: st.seg, items: [
      { id: 'now', label: W.t('btSegNow') }, { id: 'day', label: W.t('btSegDay') }, { id: 'fix', label: W.t('btSegFix') }] }) + '</div>';
  }
  function bodyHtml(st) { return segHtml(st) + '<div class="bt-c">' + contentHtml(st) + '</div>'; }

  /* "Figures as of 21:40", amber with how long when over 25 minutes old (UI 3.0); '' before the first answer */
  function subOf(st) {
    var d = st.seg === 'now' ? st.now : st.seg === 'fix' ? st.fix : st.days[st.date];
    if (!d || !isNum(d.computedAt)) return { text: '', old: false };
    var age = st.ctx.now() - d.computedAt;
    if (age > OLD_MS) return { text: W.t('btAsOfOld', [hm(d.computedAt), Math.round(age / MIN)]), old: true };
    return { text: W.t('btAsOf', [hm(d.computedAt)]), old: false };
  }

  /* the sub line under a sheet's title or the desk header's title, written where it stands (or added when absent) */
  function setSub(box, cls, holder, s) {
    if (!box || typeof box.querySelector !== 'function') return;
    var p = box.querySelector('.' + cls);
    if (!p) {
      if (!s.text) return;
      var h = box.querySelector('.' + holder);
      if (!h || !box.ownerDocument) return;
      p = box.ownerDocument.createElement('p');
      p.className = cls;
      h.appendChild(p);
    }
    p.textContent = s.text;
    if (p.classList) { if (s.old) p.classList.add('k-tone-amber'); else p.classList.remove('k-tone-amber'); }
  }

  /* Draw. Where the frame is already there, the content and the segmented control's state are set in place (so the thumb
     slides and the button tapped keeps focus); else the whole body. */
  function paint(st) {
    if (!isAlive(st)) return;
    var box = st.mode === 'sheet' ? (st.h && st.h.el) : st.el;
    var c = box && typeof box.querySelector === 'function' ? box.querySelector('.bt-c') : null;
    if (c) {
      c.innerHTML = contentHtml(st);
      var seg = box.querySelector('.k-seg');
      if (seg) {
        var ids = ['now', 'day', 'fix'], i = ids.indexOf(st.seg), bs = seg.querySelectorAll('.k-seg-b');
        seg.setAttribute('data-i', String(i));
        for (var j = 0; j < bs.length; j++) { bs[j].classList.toggle('on', j === i); bs[j].setAttribute('aria-selected', String(j === i)); }
      }
    } else if (st.mode === 'sheet') {
      if (st.h) st.h.update(bodyHtml(st));
    } else if (st.el) {
      st.el.innerHTML = '<div class="bt-root">' + Kt().header({ title: W.t('btTitle'), sub: subOf(st).text }) + bodyHtml(st) + '</div>';
    }
    if (st.mode === 'sheet') setSub(box, 'k-sheet-sub', 'k-sheet-ttl', subOf(st));
    else setSub(box, 'k-sub', 'k-header-t', subOf(st));
  }

  /* ----- the acts ----- */

  function wire(st, el) {
    var K = Kt();
    K.on(el, 'btSeg', function (b) {
      var s = String(b.args);
      if (s !== 'now' && s !== 'day' && s !== 'fix') return;
      st.auto = false; st.seg = s;
      show(st);
    });
    K.on(el, 'btRefresh', function () { if (!st.busy.now) load(st, 'now'); });
    K.on(el, 'btRetry', function () { st.fail[keyOf(st, st.seg)] = null; delete st.fail[keyOf(st, st.seg)]; load(st, st.seg); });
    K.on(el, 'btSeeYday', function () { st.seg = 'day'; st.date = addDays(istDate(st.ctx.now()), -1); show(st); });
    K.on(el, 'btPrev', function () { st.date = addDays(st.date, -1); show(st); });
    K.on(el, 'btNext', function () {
      var today = istDate(st.ctx.now());
      if (st.date >= today) return;
      st.date = addDays(st.date, 1);
      show(st);
    });
    K.on(el, 'btMore', function (b) { var g = String(b.args); st.cap[g] = (st.cap[g] || CUT[g] || 100) + (CUT[g] || 100); paint(st); });
    K.on(el, 'btTrip', function (b) {
      var a = b.args || {};
      st.ctx.open('btTrip', { serviceId: String(a.serviceId), date: String(a.date), from: st.seg === 'day' ? 'day' : 'now', view: st.id }, b);
    });
    K.on(el, 'btMatchYes', function (b) { confirmMatch(st, b, true); });
    K.on(el, 'btMatchNo', function (b) { confirmMatch(st, b, false); });
  }

  /* UI 3.3: the service-match confirm control */
  function confirmMatch(st, b, yes) {
    var K = Kt(), a = b.args || {};
    if (offline()) { K.toast(W.t('shOffline')); return; }
    var mt = (st.fix && Array.isArray(st.fix.matches) ? st.fix.matches : []).filter(function (m) { return String(m.rbId) === String(a.rbId) && String(m.itsId) === String(a.itsId); })[0];
    if (!mt) return;
    var q = yes ? { title: W.t('btMatchYesQ'), body: W.t('btMatchYesMsg', [mt.rbName || mt.rbId, mt.itsName || mt.itsId]), ok: W.t('btMatchYesOk') }
      : { title: W.t('btMatchNoQ'), body: W.t('btMatchNoMsg'), ok: W.t('btMatchNoOk'), danger: true };
    return K.dialog(q).then(function (ok) {
      if (!ok || !isAlive(st)) return;
      var block = b.closest ? b.closest('.bt-match') : null;
      var btns = block ? block.querySelectorAll('.k-btn') : [];
      for (var i = 0; i < btns.length; i++) btns[i].setAttribute('aria-disabled', 'true');
      var lab = b.querySelector ? b.querySelector('span') : null;
      if (lab) lab.textContent = W.t('shSaving');
      return save('/bus/map', { rbId: String(mt.rbId), itsId: String(mt.itsId), confirm: !!yes }).then(function (r) {
        if (!isAlive(st)) return;
        if (r.ok) {
          st.fix.matches = st.fix.matches.filter(function (m) { return m !== mt; });
          st.now = null; st.days = {};               /* the next show re-reads them */
          K.toast(W.t(yes ? 'btMatched' : 'btUnmatched'));
          st.later();
          return;
        }
        for (var j = 0; j < btns.length; j++) btns[j].removeAttribute('aria-disabled');
        if (lab) lab.textContent = W.t(yes ? 'btMatchYes' : 'btMatchNo');
        K.toast(W.t(r.kind === 'offline' ? 'shOffline' : r.kind === 'refused' ? 'shNoOpen' : 'shNotSaved'));
      });
    });
  }

  /* ===== the ontime sheet (phone; the desk's detail pane when opened from Fleet > Buses) ================== */

  function lockedHtml() { return Kt().empty({ icon: 'lock', title: W.t('shNoOpen'), sub: W.t('shAsk') }); }

  function ontimeSpec(args, ctx) {
    args = args || {};
    if (!ctx.can('busTiming')) return { name: 'ontime', title: W.t('btTitle'), detent: 'large', body: lockedHtml() };
    var st = newView(ctx, args.seg, 'sheet');
    return {
      name: 'ontime', title: W.t('btTitle'), detent: 'large', body: bodyHtml(st),
      onOpen: function (h) {
        /* the desk calls this again when a trip stacked on it is closed: the same state, a new element */
        if (!st.alive) return;
        st.h = h; lastView = st;
        if (h.el && h.el.addEventListener) wire(st, h.el);
        listen(st);
        if (st.started) { paint(st); if (st.seg === 'now') resume(st); return; }
        st.started = true;
        if (st.auto) load(st, 'now'); else show(st);
      },
      onClose: function () { kill(st); }
    };
  }

  /* ===== the desk place (>= 1280 px) ======================================================================== */

  function renderScreen(el, ctx) {
    if (!ctx.can('busTiming')) { el.innerHTML = '<div class="bt-root">' + Kt().header({ title: W.t('btTitle') }) + lockedHtml() + '</div>'; return; }
    var st = deskSt;
    if (st && st.alive && st.el === el && el.isConnected !== false) {
      st.ctx = ctx;
      el.innerHTML = '';                                 /* the desk redrew the pane: draw it whole from memory */
      paint(st);
      return;
    }
    if (st) kill(st);
    st = deskSt = newView(ctx, 'auto', 'screen');
    st.el = el;
    wire(st, el);
    listen(st);
    paint(st);
    st.started = true;
    load(st, 'now');
  }

  /* ===== the trip sheet ===================================================================================== */

  var lastTrip = null;

  function findTrip(view, a) {
    if (!view) return null;
    var pools = [view.now, view.days[a.date]].concat(Object.keys(view.days).map(function (k) { return view.days[k]; }));
    for (var i = 0; i < pools.length; i++) {
      var list = trips(pools[i]);
      for (var j = 0; j < list.length; j++) if (String(list[j].serviceId) === String(a.serviceId) && String(list[j].date) === String(a.date)) return list[j];
    }
    return null;
  }

  function busRowHtml(t, can) {
    var K = Kt(), src = t.reg ? t.source : null, right;
    if (src === 'gps') right = { html: K.badge(W.t('btGuess'), 'amber') };
    else right = can ? W.t('btChange') : '';
    var o = {
      icon: { name: 'bus', tone: 'grey' }, title: t.reg ? String(t.regText || t.reg) : W.t('btNoBusKnown'),
      sub: t.reg ? (FROM_WORD[src] ? W.t(FROM_WORD[src]) : '') : W.t('btPickBus'), right: right
    };
    if (can) { o.act = 'btChange'; o.control = 'bt-change'; o.chevron = true; }
    return K.row(o);
  }

  function stopsViewHtml(ts) {
    var K = Kt(), t = ts.trip, html = '';
    html += K.group({ head: W.t('btBusHead'), rows: [busRowHtml(t, ts.can)], foot: t.reg && t.source === 'gps' ? W.t('btGuessFoot', [t.originName || '']) : undefined });
    if (ts.args.from === 'now' && t.state !== 'nobus' && t.state !== 'set') {
      var r = nowRight(t);
      var word = t.state === 'late' ? W.t('btRunLate', [Math.max(LATE_MIN + 1, rnd(t.delayMin))]) : r.right;
      html += '<p class="k-foot">' + esc(word + ' · ' + gpsLine(t, ts.ctx.now())) + '</p>';
    }
    var rows = stopRows(t);
    var foot = W.t(t.state === 'nobus' ? 'btNoBusFoot' : t.state === 'nogps' ? 'btNoGpsFoot' : t.state === 'set' ? 'btSaved' : 'btStopsFoot');
    html += K.group({ head: W.t('btStopsHead', [rows.length]), rows: rows.map(function (r) { return rowHtml(r); }), foot: foot });
    return html;
  }

  function busKey(s) { return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, ''); }

  function busesOf(ts) { return (ts.ctx.rows('buses') || []).filter(function (b) { return b && !b._deleted && !b.archived && b.status !== 'archived' && b.regNo; }); }

  function pickListHtml(ts) {
    var K = Kt(), t = ts.trip, q = busKey(ts.q), cur = busKey(t.reg), dis = ts.saving !== null;
    /* while the first copy of the data is arriving (app.js ctx.arriving) a bus that is not listed may only not have come */
    var buses = ts.buses, coming = ts.ctx.arriving ? ts.ctx.arriving(ts.again) : '';
    function row(id, title, sub, right, isCur) {
      var key = id === null ? '' : String(id);
      var r = right;
      if (ts.saving === key) r = W.t('shSaving');
      else if (ts.failed === key) r = { html: '<span class="k-tone-red">' + esc(W.t('shNotSaved')) + '</span>' };
      else if (isCur) r = { html: K.badge(W.t('btCurrent'), 'grey') };
      var h = K.row({ act: 'btPick', args: { reg: id }, title: title, sub: sub, right: r });
      return dis ? h.replace('<button type="button"', '<button type="button" aria-disabled="true"') : h;
    }
    var rows = [row(null, W.t('btClearBus'), W.t('btClearSub'))];
    var hits = buses.filter(function (b) { return !q || busKey(b.regNo).indexOf(q) >= 0; });
    if (!hits.length && coming) return K.group({ rows: rows }) + K.skeleton(3);
    if (!buses.length) return K.group({ rows: rows }) + K.empty({ icon: 'bus', title: W.t('btNoBuses') });
    hits.sort(function (a, b) {
      var x = busKey(a.regNo) === cur ? 0 : 1, y = busKey(b.regNo) === cur ? 0 : 1;
      return x - y || String(a.regNo).localeCompare(String(b.regNo));
    });
    hits.forEach(function (b) { rows.push(row(String(b.regNo), String(b.regNo), undefined, undefined, !!cur && busKey(b.regNo) === cur)); });
    if (!hits.length) rows.push(K.row({ title: { html: '<span class="k-muted">' + esc(W.t('kitNoResults', [ts.q])) + '</span>' } }));
    return K.group({ rows: rows });
  }

  function pickViewHtml(ts) {
    var K = Kt();
    return '<div class="bt-back">' + K.button({ kind: 'plain', icon: 'back', label: W.t('btBackStops'), act: 'btBack' }) + '</div>' +
      K.search({ id: 'bt-q', placeholder: W.t('btSearchBus') }) + '<div class="bt-pick">' + pickListHtml(ts) + '</div>';
  }

  function tripSub(ts) { return ts.mode === 'pick' ? W.t('btWhichBus') : (dayWord(ts.args.date, ts.ctx.now()) || dateLine(ts.args.date)); }

  function drawTrip(ts) {
    if (!ts.h || !ts.open) return;
    ts.h.update(ts.mode === 'pick' ? pickViewHtml(ts) : stopsViewHtml(ts));
    setSub(ts.h.el, 'k-sheet-sub', 'k-sheet-ttl', { text: tripSub(ts), old: false });
    if (ts.mode === 'pick' && ts.h.el && typeof ts.h.el.querySelector === 'function') {
      var q = ts.h.el.querySelector('#bt-q');
      if (q && q.addEventListener) {
        q.value = ts.q;
        q.addEventListener('input', function () {
          ts.q = q.value;
          var box = ts.h.el.querySelector('.bt-pick');
          if (box) box.innerHTML = pickListHtml(ts);
        });
      }
    }
  }

  function showPick(ts) {
    if (!ts.can || !ts.trip) return Promise.resolve();
    ts.mode = 'pick'; ts.q = ''; ts.saving = null; ts.failed = null;
    ts.again = ts.again || function () {               // the list alone, under what is typed
      var box = ts.open && ts.mode === 'pick' && ts.h && ts.h.el ? ts.h.el.querySelector('.bt-pick') : null;
      if (box) { ts.buses = busesOf(ts); box.innerHTML = pickListHtml(ts); }
    };
    return Promise.resolve(ts.ctx.load(['buses'])).then(null, function () { /* the replica already held is drawn */ }).then(function () {
      if (!ts.open) return;
      ts.buses = busesOf(ts);
      drawTrip(ts);
    });
  }

  /* UI 5.2: tap a bus (or No bus), POST /bus/assign, and on 200 back to the stops with the server's answer */
  function pick(ts, reg) {
    var K = Kt();
    if (!ts.can || ts.saving !== null || !ts.trip) return Promise.resolve();
    if (offline()) { K.toast(W.t('shOffline')); return Promise.resolve(); }
    var t = ts.trip;
    ts.saving = reg === null ? '' : String(reg); ts.failed = null;
    drawTrip(ts);
    return save('/bus/assign', { date: String(t.date || ts.args.date), serviceId: String(t.serviceId), reg: reg === null ? null : String(reg) }).then(function (a) {
      var key = ts.saving;
      ts.saving = null;
      if (!ts.open) return;
      if (a.ok) {
        var b = a.body || {}, was = t.reg;
        t.reg = b.reg || null; t.regText = b.regText || null; t.source = b.source || (t.reg ? 'office' : null);
        if (!t.reg) t.state = 'nobus';
        else if (t.reg !== was && (t.state === 'nobus' || t.state === 'nogps')) t.state = 'set';      /* nowRow says what that is */
        ts.mode = 'stops';
        K.afterPress(function () { drawTrip(ts); });
        if (ts.view && isAlive(ts.view)) ts.view.later();
        K.toast(W.t('btSaved'));
        return;
      }
      if (a.kind === 'bad') K.toast(W.t('btSaveGone'));
      else if (a.kind === 'refused') K.toast(W.t('shNoOpen'));
      else if (a.kind === 'offline') K.toast(W.t('shOffline'));
      else { ts.failed = key; K.toast(W.t('shNotSaved')); }
      K.afterPress(function () { drawTrip(ts); });
    });
  }

  function tripSpec(args, ctx) {
    args = args || {};
    var view = VIEWS[args.view] || null, trip = findTrip(view, args);
    var can = !!ctx.can('busTiming');
    if (!can) return { name: 'btTrip', title: W.t('btTitle'), detent: 'large', body: lockedHtml() };
    if (!trip) return { name: 'btTrip', title: W.t('btTitle'), detent: 'large', body: Kt().empty({ icon: 'warning', title: W.t('btTripGone') }) };
    var ts = { args: args, ctx: ctx, view: view, trip: trip, can: can, mode: 'stops', h: null, open: false, q: '', saving: null, failed: null, buses: [] };
    ts.showPick = function () { return showPick(ts); };
    ts.pick = function (reg) { return pick(ts, reg); };
    lastTrip = ts;
    return {
      name: 'btTrip', title: titleOf(trip), sub: tripSub(ts), detent: 'large', body: stopsViewHtml(ts),
      onOpen: function (h) {
        ts.h = h; ts.open = true;
        var K = Kt(), el = h.el;
        if (!el || !el.addEventListener) return;
        K.on(el, 'btChange', function () { showPick(ts); });
        K.on(el, 'btBack', function () { ts.mode = 'stops'; drawTrip(ts); });
        K.on(el, 'btPick', function (b) { var a = b.args || {}; pick(ts, a.reg === null || a.reg === undefined ? null : String(a.reg)); });
      },
      onClose: function () { ts.open = false; if (lastTrip === ts) lastTrip = null; }
    };
  }

  /* ===== the entry row: a module cache, read at most every 10 minutes (UI 2) ================================ */

  /* What is kept 10 minutes is an answer, or the server's failure to give one. No signal is neither: nothing was asked, so
     nothing is kept, and the row asks at the first draw there is a signal for; a question the network lost is asked again
     a minute later. (Kept like an answer, "Needs a connection" stood for ten minutes with the signal back.) */
  var entry = { at: 0, inflight: false, now: null, yday: null, status: null };

  function entryWords(ctx) { return JSON.stringify(entryText(entry, ctx.now())); }
  function entrySaid(ctx, before) { if (entryWords(ctx) !== before && typeof ctx.redraw === 'function') ctx.redraw(); }

  function entryRefresh(ctx) {
    var S0 = root.Sync;
    if (!S0 || typeof S0.busRead !== 'function' || entry.inflight) return;
    if (entry.at && wallNow() - entry.at < ENTRY_MS) return;
    var before = entryWords(ctx);
    if (offline()) { entry.status = 'offline'; entry.ctx = ctx; entrySaid(ctx, before); return; }
    entry.inflight = true;
    read('now').then(function (a) {
      if (!a.ok) return a;
      entry.now = a.body;
      if (running(a.body, ctx.now()).length) return a;
      return read('day', addDays(istDate(ctx.now()), -1)).then(function (b) { if (b.ok) entry.yday = b.body; return b; });
    }).then(function (a) {
      entry.inflight = false;
      entry.status = a.ok ? 'ok' : a.kind === 'offline' ? 'offline' : 'fail';
      entry.at = wallNow() - (entry.status === 'offline' ? ENTRY_MS - MIN : 0);
      entrySaid(ctx, before);
    });
  }

  /* What the open view has just read is the row's answer too: the row does not say the figures did not load over a sheet
     that has drawn them. With nothing running and yesterday not read, the row still has its own reads to make. */
  function entryTake(st, which, date, body) {
    var ctx = st.ctx, now = ctx.now(), yday = addDays(istDate(now), -1), before = entryWords(ctx);
    if (which === 'now') entry.now = body;
    else if (which === 'day' && date === yday) entry.yday = body;
    else return;
    if (entry.now && (running(entry.now, now).length || (entry.yday && entry.yday.date === yday))) { entry.status = 'ok'; entry.at = wallNow(); }
    if (st.mode === 'sheet') entrySaid(ctx, before);
  }

  /* the signal back while the row says there is none: drawn again, and that draw asks */
  if (typeof root.addEventListener === 'function') {
    root.addEventListener('online', function () { if (entry.status === 'offline' && entry.ctx && typeof entry.ctx.redraw === 'function') entry.ctx.redraw(); });
  }

  /* ===== registration ====================================================================================== */

  if (typeof App !== 'undefined') {
    App.defineSheet('ontime', ontimeSpec, { busTiming: { id: 'bt-open', where: 'sheet:ontime' } });
    App.defineSheet('btTrip', tripSpec, { busTiming: { id: 'bt-change', where: 'sheet:btTrip' } });
    App.screen('ontime', { word: 'btTitle', icon: 'clock', render: renderScreen, controls: { busTiming: { id: 'bt-seg', where: 'screen' } } });
    App.slot('busesTop', {
      cap: 'busTiming', icon: 'clock', sheet: 'ontime', order: 5, control: 'bt-open',
      title: function () { return W.t('btTitle'); },
      sub: function (ctx) { entryRefresh(ctx); return entryText(entry, ctx.now()).sub; },
      right: function (ctx) { return entryText(entry, ctx.now()).right; },
      args: function (ctx) { return { seg: entryText(entry, ctx.now()).seg }; }
    });
  }

  var api = {
    hm: hm, pct: pct, istDate: istDate, addDays: addDays, dateLine: dateLine,
    rowsNow: rowsNow, rowsDay: rowsDay, rowsFix: rowsFix, stopRows: stopRows, entryText: entryText, running: running,
    figsHtml: figsHtml, rowHtml: rowHtml,
    sheets: { ontime: ontimeSpec, btTrip: tripSpec }, render: renderScreen,
    _view: function () { return lastView; }, _trip: function () { return lastTrip; },
    _entry: function () { return entry; }, _resetEntry: function () { entry = { at: 0, inflight: false, now: null, yday: null, status: null }; }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.NextOnTime = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
