/* Saathi Next -- Tonight: the duty board and the gate round, one screen. Plain script, ES5; global NextTonight, the
 * screen `tonight`, and the sheets `gate` (the ten-item departure check), `seatPicker` (who sits on a seat) and
 * `nightList` ("Which buses run tonight?"). Styles: next/screens/floor.css. Test: test_next_floor.js.
 * Spec: saathi-next-ui.md 7.5.5 (Tonight), 7.5.6 (the gate check), 7.9 (the crew manager's Tonight), ux.md "Supervisor"
 * and "Crew manager". Look: docs/v2/plan/juice/desk-driver-tonight.html, the Supervisor Tonight phone.
 *
 * RULES FROM v2, re-implemented (no v2/screens file is loaded):
 *   - tonight's record, and which buses run: v2/night.js (`nl-<date>`; a bus runs only on `running === true`; NO
 *     record is "nobody has decided", which is not the same as "no buses run tonight") and duty.js tonight()/runningIn().
 *     The date is the hazri night (NextHazri.nightOf, 06:00 to 06:00 IST): until 06:00 this screen keeps the evening.
 *   - who sits where: v2/seats.js, the one seat rule. A bus still needs somebody when Driver 1 OR the conductor is empty
 *     (duty.js needsSomebody): Driver 2 is a relief seat and does not hold the count open.
 *   - a driver is free tonight when they sit on no bus that runs tonight (duty.js tonight() `free`, freeList()).
 *   - filling a seat, emptying one: duty.js seat() and unseat() -- the person's `drivers` record, an APPENDED `dutylog`
 *     row, and (only for a role the server lets write a bus) the bus's v1 field. No `by` is sent: the server stamps it.
 *   - saving the list: duty.js save() -- ONE Night.setRunning per bus whose state changed, so two people picking in the
 *     same minute lose only the buses they disagree about.
 *   - the check for a bus tonight: the one whose `night` (stamped by the server, contract 8) is tonight, or until it is
 *     stamped the one started in this night; never a second one for the same bus.
 *   - the ten items, outcome(), payload(), the release and the send: gate.js GATE_ITEMS, outcome(), payload(), release(),
 *     send(). An item answered "pass" without the photo it needs is NOT answered; a "problem" without a note is not
 *     either. The driver photo must be a HOSTED url, never bytes (gate.js note 5: a data: selfie cannot be patched out).
 *   - go or hold: gate.js decisionOf(), saveDecide() -- by `gateDecide`, on a check that waits, never by the person who
 *     ran it.
 * Neither route nor departure time exists per bus in the records this app syncs, so the card says what is known: the
 * bus's model, and when its check started. */
var NextTonight = (function (root) {
  'use strict';

  W.register({
    flTSub: { en: '{0} · {1} buses', hi: '{0} · {1} बसें' },
    flTSubOne: { en: '{0} · 1 bus', hi: '{0} · 1 बस' },
    flTSearch: { en: 'Bus or person', hi: 'बस या व्यक्ति' },
    flTChipAll: { en: 'All', hi: 'सभी' },
    flTChipEmpty: { en: 'Empty seats', hi: 'खाली सीट' },
    flTChipNot: { en: 'Not checked', hi: 'जाँच नहीं हुई' },
    flTStaffed: { en: '{0} of {1} staffed', hi: '{1} में से {0} में स्टाफ़' },
    flTSeatsOne: { en: '1 seat still empty', hi: '1 सीट अभी खाली' },
    flTSeatsN: { en: '{0} seats still empty', hi: '{0} सीट अभी खाली' },
    flTAllFilled: { en: 'Every seat is filled', hi: 'हर सीट भरी है' },
    flTRingFoot: { en: '{0} drivers free · {1} of {2} through the gate', hi: '{0} ड्राइवर खाली · {2} में से {1} गेट पार' },
    flTAddFuel: { en: 'Add fuel', hi: 'डीज़ल भरें' },
    flTRunning: { en: 'Buses running tonight', hi: 'आज रात चलने वाली बसें' },
    flTChange: { en: 'Change tonight’s list', hi: 'आज रात की सूची बदलें' },
    flTNoneTitle: { en: 'No buses run tonight', hi: 'आज रात कोई बस नहीं चलेगी' },
    flTUnsetTitle: { en: 'Tonight’s list is not set', hi: 'आज रात की सूची तय नहीं है' },
    flTUnsetSub: { en: 'Ask the office.', hi: 'दफ़्तर से पूछें।' },
    flTChoose: { en: 'Choose tonight’s buses', hi: 'आज रात की बसें चुनें' },
    flTLoadFail: { en: 'Could not load tonight', hi: 'आज रात की सूची नहीं खुली' },
    flTNothingFound: { en: 'Nothing matches that.', hi: 'इससे कुछ नहीं मिला।' },
    flTNothingUnder: { en: 'Nothing under {0}.', hi: '{0} में कुछ नहीं है।' },
    flTSeatD1: { en: 'Driver 1', hi: 'ड्राइवर 1' },
    flTSeatD2: { en: 'Driver 2', hi: 'ड्राइवर 2' },
    flTSeatCon: { en: 'Conductor', hi: 'कंडक्टर' },
    flTEmpty: { en: 'Empty', hi: 'खाली' },
    flTGateNone: { en: 'Not checked', hi: 'जाँच नहीं हुई' },
    flTGateOpen: { en: 'Check started · {0} of 10', hi: 'जाँच शुरू · {0}/10' },
    flTGateAwait: { en: 'Waiting for a decision', hi: 'फ़ैसले का इंतज़ार' },
    flTGateOut: { en: 'Checked out', hi: 'गेट पार' },
    flTGateHeld: { en: 'Held', hi: 'रोकी गई' },
    flTCheckAt: { en: 'check {0}', hi: 'जाँच {0}' },
    flTSeatTitle: { en: '{0} on {1}', hi: '{1} पर {0}' },
    flTFree: { en: 'Free tonight', hi: 'आज रात खाली' },
    flTSeatSearch: { en: 'Search a name', hi: 'नाम खोजें' },
    flTNobodyFree: { en: 'Nobody is free tonight', hi: 'आज रात कोई खाली नहीं' },
    flTRoleDriver: { en: 'Driver', hi: 'ड्राइवर' },
    flTRoleCon: { en: 'Conductor', hi: 'कंडक्टर' },
    flTTakeOff: { en: 'Take {0} off this seat', hi: '{0} को इस सीट से हटाएं' },
    flTSeated: { en: '{0} is on {1}', hi: '{0} अब {1} पर है' },
    flTTakenOff: { en: '{0} is off {1}', hi: '{0} अब {1} पर नहीं है' },
    flTSeatFail: { en: 'Not saved. Try again.', hi: 'सेव नहीं हुआ। फिर कोशिश करें।' },
    /* the hazri's words that only this screen's seat picker says (crew-hazri-ui.md 14.1) */
    hzMarkedTonight: { en: '{0}: {1} tonight.', hi: '{0}: आज रात {1}।' },
    hzFreeAbsent: { en: 'Marked Absent tonight', hi: 'आज रात ग़ैरहाज़िर' },
    hzFreeLeave: { en: 'On leave tonight', hi: 'आज रात अवकाश पर' },
    flTListTitle: { en: 'Which buses run tonight?', hi: 'आज रात कौन सी बसें चलेंगी?' },
    flTListSearch: { en: 'Search a bus number', hi: 'बस नंबर खोजें' },
    flTListSave: { en: 'Save tonight’s list ({0} buses)', hi: 'आज रात की सूची सेव करें ({0} बसें)' },
    flTListSaveOne: { en: 'Save tonight’s list (1 bus)', hi: 'आज रात की सूची सेव करें (1 बस)' },
    flTListSaved: { en: 'Tonight’s list saved', hi: 'आज रात की सूची सेव हुई' },
    flTListNoBuses: { en: 'There are no buses on the roll', hi: 'रोल पर कोई बस नहीं है' },
    /* the gate check */
    flGTitle: { en: 'Gate check', hi: 'गेट चेक' },
    flGWho: { en: 'Who is taking it out', hi: 'बस कौन ले जा रहा है' },
    flGDriverN: { en: 'Driver {0}', hi: 'ड्राइवर {0}' },
    flGElse: { en: 'Somebody else', hi: 'कोई और' },
    flGElseTitle: { en: 'Who is taking this bus out?', hi: 'यह बस कौन ले जा रहा है?' },
    flGNoCrew: { en: 'No driver is crewed to this bus', hi: 'इस बस पर कोई ड्राइवर नहीं है' },
    flGNoCrewHint: { en: 'Put somebody on a driver seat first.', hi: 'पहले किसी को ड्राइवर सीट पर लगाएं।' },
    flGPhotoHead: { en: 'Photo of the driver', hi: 'ड्राइवर की फ़ोटो' },
    flGAgain: { en: 'Take it again', hi: 'फिर से लें' },
    flGStart: { en: 'Start the check', hi: 'जाँच शुरू करें' },
    flGPhotoFirst: { en: 'Photograph the driver first.', hi: 'पहले ड्राइवर की फ़ोटो लें।' },
    flGPhotoSending: { en: 'Sending the photo.', hi: 'फ़ोटो भेजी जा रही है।' },
    flGUpFail: { en: 'The photo could not be sent. Try again when there is a signal.', hi: 'फ़ोटो नहीं जा सकी। सिग्नल आने पर फिर कोशिश करें।' },
    flGItems: { en: 'The ten items', hi: 'दस बातें' },
    flGAnswered: { en: '{0} of 10 answered', hi: '10 में से {0} का जवाब' },
    flGPass: { en: 'Pass', hi: 'ठीक' },
    flGProblem: { en: 'Problem', hi: 'दिक्कत' },
    flGPhotoNeeded: { en: 'A photo is needed to pass this one.', hi: 'इसे ठीक मानने के लिए फ़ोटो चाहिए।' },
    flGWhatWrong: { en: 'What is wrong?', hi: 'क्या दिक्कत है?' },
    flGFailedBefore: { en: 'This failed earlier on this check.', hi: 'यह इस जाँच में पहले फेल हुआ था।' },
    flGHold: { en: 'Hold to release this bus', hi: 'बस छोड़ने के लिए दबाए रखें' },
    flGSend: { en: 'Send for a decision', hi: 'फ़ैसले के लिए भेजें' },
    flGLeft: { en: '{0} items left.', hi: '{0} बातें बाकी।' },
    flGLeftOne: { en: '1 item left.', hi: '1 बात बाकी।' },
    flGReleasing: { en: 'Releasing', hi: 'छोड़ रहे हैं' },
    flGSending: { en: 'Sending', hi: 'भेज रहे हैं' },
    flGSaving: { en: 'Saving', hi: 'सेव हो रहा है' },
    flGReleased: { en: '{0} released', hi: '{0} छोड़ी गई' },
    flGSent: { en: 'Sent for a decision', hi: 'फ़ैसले के लिए भेजा गया' },
    flGStartedBy: { en: 'Started by {0} at {1}. Only the person who started a check can fill it in.', hi: '{0} ने {1} बजे शुरू की। जाँच वही भर सकता है जिसने शुरू की।' },
    flGSentAt: { en: 'Sent at {0}. The owner or a supervisor decides go or hold.', hi: '{0} बजे भेजा गया। मालिक या सुपरवाइज़र जाने या रोकने का फ़ैसला करते हैं।' },
    flGYouRanIt: { en: 'You ran this check, so somebody else decides go or hold.', hi: 'यह जाँच आपने की, इसलिए जाने या रोकने का फ़ैसला कोई और करेगा।' },
    flGAllow: { en: 'Allow out', hi: 'जाने दें' },
    flGHoldIt: { en: 'Hold', hi: 'रोकें' },
    flGReason: { en: 'Reason (required)', hi: 'वजह (ज़रूरी)' },
    flGReasonNeeded: { en: 'Write a reason first.', hi: 'पहले वजह लिखें।' },
    flGDecidedGo: { en: '{0} may go.', hi: '{0} जा सकती है।' },
    flGDecidedHold: { en: '{0} is held.', hi: '{0} रोकी गई।' },
    flGOutReleased: { en: 'Checked out at {0}. All ten passed.', hi: '{0} बजे गेट पार। दसों ठीक थे।' },
    flGOutApproved: { en: 'Allowed out at {0}. Office says go.', hi: '{0} बजे जाने दिया। दफ़्तर ने कहा चलो।' },
    flGOutHeld: { en: 'Held at {0}. Office says hold.', hi: '{0} बजे रोकी गई। दफ़्तर ने कहा रुको।' },
    flGBack: { en: 'Back', hi: 'वापस' },
    flGNotSaved: { en: 'Not saved. That answer was not recorded.', hi: 'सेव नहीं हुआ। वह जवाब दर्ज नहीं हुआ।' },
    flGNoRight: { en: 'Only a supervisor or the owner runs the gate check.', hi: 'गेट चेक सुपरवाइज़र या मालिक करते हैं।' },
    flGItemAc: { en: 'AC', hi: 'एसी' },
    flGWhatAc: { en: 'Cooling, with a photo of the cabin', hi: 'ठंडक, केबिन की फ़ोटो के साथ' },
    flGItemBlankets: { en: 'Blankets', hi: 'कंबल' },
    flGWhatBlankets: { en: 'Clean, counted, and a photo of the rack', hi: 'साफ़, गिने हुए, और रैक की फ़ोटो' },
    flGItemCabin: { en: 'Cabin', hi: 'केबिन' },
    flGWhatCabin: { en: 'Berths, floor and washroom clean, with a photo', hi: 'बर्थ, फ़र्श और वॉशरूम साफ़, फ़ोटो के साथ' },
    flGItemCharging: { en: 'Charging points', hi: 'चार्जिंग पॉइंट' },
    flGWhatCharging: { en: 'Every point works', hi: 'हर पॉइंट चलता है' },
    flGItemWater: { en: 'Water', hi: 'पानी' },
    flGWhatWater: { en: 'Bottles loaded for every berth', hi: 'हर बर्थ के लिए बोतल रखी है' },
    flGItemTyres: { en: 'Tyres and lights', hi: 'टायर और लाइट' },
    flGWhatTyres: { en: 'Tread, pressure, and every lamp', hi: 'ट्रेड, हवा, और हर लाइट' },
    flGItemFuel: { en: 'Fuel', hi: 'डीज़ल' },
    flGWhatFuel: { en: 'Enough for the first leg', hi: 'पहले पड़ाव तक काफ़ी' },
    flGItemPapers: { en: 'Papers', hi: 'कागज़ात' },
    flGWhatPapers: { en: 'Permit, insurance and pollution papers on board', hi: 'परमिट, बीमा और प्रदूषण के कागज़ बस में हैं' },
    flGItemSafety: { en: 'Safety kit', hi: 'सेफ़्टी किट' },
    flGWhatSafety: { en: 'First-aid box, extinguisher, emergency hammer', hi: 'फ़र्स्ट-एड, अग्निशामक, इमरजेंसी हथौड़ा' },
    flGItemUniform: { en: 'Uniform', hi: 'वर्दी' },
    flGWhatUniform: { en: 'Crew in uniform', hi: 'स्टाफ़ वर्दी में' }
  });

  var HOLD_MS = 1500;                  // v2/screens/gate.js HOLD_MS: the owner's number
  var IST = 19800000;
  var STORES = ['nightlist', 'buses', 'drivers', 'dutylog', 'gatechecks', 'users'];
  var SEAT_KEYS = ['d1', 'd2', 'con'];
  var SEAT_WORD = { d1: 'flTSeatD1', d2: 'flTSeatD2', con: 'flTSeatCon' };
  /* gate.js GATE_ITEMS: the server's ten keys, in its order, and which need a photo to pass. */
  var GATE_ITEMS = [
    { k: 'ac', photo: true, name: 'flGItemAc', what: 'flGWhatAc' },
    { k: 'blankets', photo: true, name: 'flGItemBlankets', what: 'flGWhatBlankets' },
    { k: 'cabin', photo: true, name: 'flGItemCabin', what: 'flGWhatCabin' },
    { k: 'charging', photo: false, name: 'flGItemCharging', what: 'flGWhatCharging' },
    { k: 'water', photo: false, name: 'flGItemWater', what: 'flGWhatWater' },
    { k: 'tyres', photo: false, name: 'flGItemTyres', what: 'flGWhatTyres' },
    { k: 'fuel', photo: false, name: 'flGItemFuel', what: 'flGWhatFuel' },
    { k: 'papers', photo: false, name: 'flGItemPapers', what: 'flGWhatPapers' },
    { k: 'safety', photo: false, name: 'flGItemSafety', what: 'flGWhatSafety' },
    { k: 'uniform', photo: false, name: 'flGItemUniform', what: 'flGWhatUniform' }
  ];

  function K() { return root.Kit; }
  function ic(n, s) { return root.Icon(n, s); }
  function esc(s) { return K().esc(s); }
  function pic(s) { return K().pic(s); }                       // the address a record's picture is asked at
  function tt(id, a) { return W.t(id, a); }
  function NJ() { return root.NextJob || null; }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function live(l) { return arr(l).filter(function (x) { return x && !x._deleted; }); }
  function byId(list, id) {
    for (var i = 0; i < (list || []).length; i++) if (list[i] && String(list[i].id) === String(id)) return list[i];
    return null;
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  function clock(ms) {
    if (num(ms) === null) return '';
    var d = new Date(ms + IST);
    return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
  }
  /* The night everything here is filed under: the hazri's, which runs to 06:00 IST the next morning, so a bus ticked at
     00:30 lands on the evening's list. Looked up at each call: hazri.js loads after this file, and a node test that
     loads this file alone keeps the calendar day. */
  function dayKey(ms) {
    var H = root.NextHazri;
    return H && H.nightOf ? H.nightOf(ms) : calendarKey(ms);
  }
  /* v2/night.js dayKey: the calendar day, IST by a fixed offset. A gate check's `date` is still this (contract 8). */
  function calendarKey(ms) {
    var N = root.Night;
    if (N && typeof N.dayKey === 'function') return N.dayKey(ms);
    return new Date(ms + IST).toISOString().slice(0, 10);
  }

  /* ===== Pure rules (tested in node) ======================================================================= */

  function runningIn(rec) {
    var b = (rec && rec.buses) || {};
    return Object.keys(b).filter(function (k) { return b[k] && b[k].running === true; });
  }

  function recFor(cache, date) {
    var rec = null;
    arr(cache && cache.nightlist).forEach(function (r) { if (r && r.id != null && !r._deleted && String(r.date) === date) rec = r; });
    return rec;
  }

  /* gate.js currentCheck(): the check to carry on with for this bus, in ANY status. */
  function currentCheck(checks, busId, now) {
    var tonight = dayKey(now);
    var mine = live(checks).filter(function (c) {
      if (String(c.busId || '') !== String(busId)) return false;
      return (c.night || (num(c.startedAt) ? dayKey(c.startedAt) : '')) === tonight;
    });
    mine.sort(function (a, b) { return (b.startedAt || 0) - (a.startedAt || 0); });
    return mine[0] || null;
  }

  var GATE_STATES = ['none', 'open', 'awaiting', 'released', 'approved', 'held'];
  function gateState(c) {
    if (!c) return 'none';
    var s = String(c.status || 'open');
    return GATE_STATES.indexOf(s) >= 0 ? s : 'open';
  }
  function answered(c) {
    var items = (c && c.items) || {};
    return Object.keys(items).filter(function (k) { return items[k] && items[k].ok != null; }).length;
  }

  /* gate.js outcome(): 'pass', 'fail' or 'incomplete'. The same rule as the server's _gate_outcome, said again so a
     control the server would refuse is never drawn. */
  function outcome(items) {
    var got = items && typeof items === 'object' ? items : {};
    var missing = [], failed = [], n = 0;
    GATE_ITEMS.forEach(function (spec) {
      var it = got[spec.k];
      if (!it || typeof it !== 'object') { missing.push(spec.k); return; }
      if (it.ok === true) {
        if (spec.photo && !it.photo) { missing.push(spec.k); return; }
        n++;
      } else if (it.ok === false) {
        if (!String(it.note == null ? '' : it.note).replace(/^\s+|\s+$/g, '')) { missing.push(spec.k); return; }
        n++; failed.push(spec.k);
      } else missing.push(spec.k);
    });
    return { verdict: missing.length ? 'incomplete' : (failed.length ? 'fail' : 'pass'), answered: n, missing: missing, failed: failed };
  }

  /* gate.js crewOfBus(): who sits on this bus, from the one seat rule: Driver 1, Driver 2, other drivers, the conductor. */
  function crewOfBus(drivers, busId) {
    var Sx = root.Seats;
    if (!Sx) return [];
    var s = Sx.of(live(drivers)).bus(busId), out = [];
    [s.d1, s.d2].forEach(function (d) { if (d) out.push(d); });
    s.over.forEach(function (d) { if (Sx.roleOf(d) === 'driver') out.push(d); });
    if (s.con) out.push(s.con);
    s.over.forEach(function (d) { if (Sx.roleOf(d) === 'conductor') out.push(d); });
    return out;
  }

  /* gate.js payload(): the create record, field for field. It refuses rather than build what the server refuses: no bus
     or no crew record, a driver who is not crewed to THIS bus, a selfie that is bytes. `userId` is NOT sent: it is who
     ran the check and only the token knows. There is no `decision`: a check cannot be decided before it exists. */
  function payload(bus, crew, selfie, o) {
    o = o || {};
    if (!bus || !bus.id || !crew || !crew.id) return null;
    if (String(crew.busId || '') !== String(bus.id)) return null;
    var photo = selfie == null ? '' : String(selfie);
    if (photo === '' || /^data:/i.test(photo)) return null;
    var at = typeof o.at === 'number' ? o.at : Date.now();
    return {
      id: o.id || ('gc-' + at.toString(36) + Math.floor(Math.random() * 1e9).toString(36)),
      busId: String(bus.id), regNo: bus.regNo || '', driverId: String(crew.id), driverName: crew.name || '',
      startedAt: at, date: calendarKey(at), selfie: photo, faceVerified: false,
      lat: o.lat == null ? null : o.lat, lng: o.lng == null ? null : o.lng,
      onDutyBoard: o.onDutyBoard === true, status: 'open', items: {}
    };
  }

  /* gate.js decisionOf(): every other field as read (the server refuses a decision that changes the check), and the
     server stamps who, the role, when and the verdict. */
  function decisionOf(c, v, reason) {
    var o = {};
    Object.keys(c).forEach(function (k) { o[k] = c[k]; });
    o.status = v === 'go' ? 'approved' : 'held';
    o.decision = { reason: reason };
    o.updatedAt = Date.now();
    return o;
  }

  /* One tonight, as data: an Array of the buses that run (the screen draws them, the test reads them) that also carries
     `state` ('loading' | 'unset' | 'none' | 'ready'), `date`, `figures` and `chips`. `opts` is { q, chip }. */
  function rows(cache, now, opts) {
    var o = opts || {}, c = cache || {};
    var out = [];
    out.date = dayKey(now);
    out.figures = { total: 0, staffed: 0, empty: 0, free: 0, through: 0 };
    out.chips = { all: 0, empty: 0, notChecked: 0 };
    if (!Array.isArray(c.nightlist) || !Array.isArray(c.drivers)) { out.state = 'loading'; return out; }
    var rec = recFor(c, out.date);
    if (!rec) { out.state = 'unset'; return out; }
    var ids = runningIn(rec);
    if (!ids.length) { out.state = 'none'; return out; }
    out.state = 'ready';
    var Sx = root.Seats, seats = Sx.of(live(c.drivers)), buses = live(c.buses), taken = {};
    var all = ids.map(function (id) {
      var b = byId(buses, id) || { id: id };
      var s = seats.bus(id), st = {};
      SEAT_KEYS.forEach(function (k) {
        st[k] = s[k] ? { id: String(s[k].id), name: s[k].name || String(s[k].id) } : null;
        if (s[k]) taken[String(s[k].id)] = true;
      });
      var ck = currentCheck(c.gatechecks, id, now);
      var gate = gateState(ck);
      var empty = (st.d1 ? 0 : 1) + (st.con ? 0 : 1);
      return {
        busId: String(id), reg: b.regNo || String(id), model: b.model || b.type || '', seats: st,
        empty: empty, needs: !st.d1 || !st.con,
        gate: gate, check: ck, answered: answered(ck), at: ck ? num(ck.startedAt) : null
      };
    });
    all.forEach(function (r) {
      out.figures.total++;
      if (!r.needs) out.figures.staffed++;
      out.figures.empty += r.empty;
      if (r.gate === 'released' || r.gate === 'approved') out.figures.through++;
    });
    live(c.drivers).forEach(function (p) {
      if (!Sx.active(p) || Sx.roleOf(p) !== 'driver') return;
      if (!taken[String(p.id)]) out.figures.free++;
    });
    out.chips = {
      all: all.length,
      empty: all.filter(function (r) { return r.needs; }).length,
      notChecked: all.filter(function (r) { return r.gate === 'none' || r.gate === 'open'; }).length
    };
    var q = String(o.q || '').toLowerCase().replace(/\s+/g, '');
    all = all.filter(function (r) {
      if (o.chip === 'empty' && !r.needs) return false;
      if (o.chip === 'notChecked' && !(r.gate === 'none' || r.gate === 'open')) return false;
      if (!q) return true;
      var hay = [r.reg, r.seats.d1 && r.seats.d1.name, r.seats.d2 && r.seats.d2.name, r.seats.con && r.seats.con.name].join(' ');
      return hay.toLowerCase().replace(/\s+/g, '').indexOf(q) >= 0;
    });
    /* ui.md 7.5.5: empty seats first, then not checked, then by the bus (no departure time is stored). */
    all.sort(function (a, b) {
      if (a.needs !== b.needs) return a.needs ? -1 : 1;
      var an = a.gate === 'none' || a.gate === 'open', bn = b.gate === 'none' || b.gate === 'open';
      if (an !== bn) return an ? -1 : 1;
      return String(a.reg).localeCompare(String(b.reg));
    });
    all.forEach(function (r) { out.push(r); });
    return out;
  }

  /* A crew member's face, the one rule People uses (fleet.js faceOf); '' when Fleet is not loaded. */
  function crewFace(d) { var F = typeof NextFleet !== 'undefined' ? NextFleet : null; return F && F.faceOf ? F.faceOf(d) : ''; }

  /* duty.js freeList(), with the spec's rule (7.5.5): somebody already on a bus that runs tonight is not offered. */
  function freeList(cache, now, busId, seat) {
    var Sx = root.Seats, c = cache || {};
    var rec = recFor(c, dayKey(now)), ids = runningIn(rec), seats = Sx.of(live(c.drivers)), taken = {};
    ids.forEach(function (b) {
      var s = seats.bus(b);
      SEAT_KEYS.forEach(function (k) { if (s[k]) taken[String(s[k].id)] = true; });
    });
    var want = seat === 'con' ? 'conductor' : 'driver', H = root.NextHazri, tonight = dayKey(now);
    /* somebody already marked away tonight is offered last: he can still be seated, which says he came after all */
    function away(id) {
      var m = H ? H.markOf(c, id, tonight) : null;
      return m === 'absent' || m === 'leave' ? m : null;
    }
    return live(c.drivers).filter(function (p) { return Sx.active(p) && Sx.roleOf(p) === want && !taken[String(p.id)]; })
      .map(function (p) { return { id: String(p.id), name: p.name || String(p.id), role: want, face: crewFace(p), mark: away(String(p.id)) }; })
      .sort(function (a, b) { return (a.mark ? 1 : 0) - (b.mark ? 1 : 0) || String(a.name).localeCompare(String(b.name)); });
  }

  /* ===== Writes ============================================================================================ */

  /* duty.js seat(): the person's record, an appended duty-log row, and the bus's own v1 field for a role the server lets
     write a bus. Resolves true, or false (a toast has said so). */
  function fillSeat(ctx, busId, seat, crewId) {
    var D = root.DB, Sx = root.Seats;
    return Promise.resolve().then(function () {
      return Promise.all([D.get('drivers', String(crewId)), D.get('buses', String(busId)), D.all('drivers')]);
    }).then(function (got) {
      var person = got[0], bus = got[1], roster = got[2];
      if (!person || !bus) throw new Error('no record');
      var holder = Sx.of(live(roster)).bus(busId)[seat];
      var occupied = !!holder && String(holder.id) !== String(crewId);
      var at = Date.now();
      var next = {};
      Object.keys(person).forEach(function (k) { next[k] = person[k]; });
      next.busId = String(busId);
      next.driverSlot = seat === 'con' ? null : (seat === 'd2' ? 2 : 1);
      return D.put('drivers', next).then(function () {
        return D.put('dutylog', {
          id: 'dl-' + at.toString(36) + '-' + String(crewId) + '-' + Math.random().toString(36).slice(2, 6),
          at: at, crewId: String(crewId), crewName: person.name || '', role: seat === 'con' ? 'conductor' : 'driver',
          busId: String(busId), regNo: bus.regNo || '', reason: occupied ? 'seat-taken' : 'assign'
        });
      }).then(function () {
        /* only the owner and the supervisor may write a bus (server WRITE_ROLES; the app's mirror is writeBusOdometer) */
        if (!ctx.can('writeBusOdometer')) return;
        var nb = {};
        Object.keys(bus).forEach(function (k) { nb[k] = bus[k]; });
        if (seat === 'con') nb.conductor = person.name || '';
        else if (seat === 'd1') nb.driverCrew = person.name || '';
        else return;                                  // Driver 2 has no field on `buses`, and none is invented
        return D.put('buses', nb);
      });
    }).then(function () { return ctx.load(['drivers', 'dutylog', 'buses']); })
      .then(function () { ctx.redraw(); return true; }, function () { return false; });
  }

  /* duty.js unseat(): the person's busId and driverSlot to null, one duty-log row with no bus. */
  function emptySeat(ctx, busId, seat, crewId) {
    var D = root.DB;
    return Promise.resolve().then(function () { return Promise.all([D.get('drivers', String(crewId)), D.get('buses', String(busId))]); })
      .then(function (got) {
        var person = got[0], bus = got[1];
        if (!person) throw new Error('no record');
        var at = Date.now(), next = {};
        Object.keys(person).forEach(function (k) { next[k] = person[k]; });
        next.busId = null; next.driverSlot = null;
        return D.put('drivers', next).then(function () {
          return D.put('dutylog', {
            id: 'dl-' + at.toString(36) + '-' + String(crewId) + '-' + Math.random().toString(36).slice(2, 6),
            at: at, crewId: String(crewId), crewName: person.name || '', role: seat === 'con' ? 'conductor' : 'driver',
            busId: null, regNo: '', reason: 'seat-taken'
          });
        }).then(function () {
          if (!bus || !ctx.can('writeBusOdometer')) return;
          var field = seat === 'con' ? 'conductor' : (seat === 'd1' ? 'driverCrew' : null);
          if (field && String(bus[field] || '') === String(person.name || '')) {
            var nb = {};
            Object.keys(bus).forEach(function (k) { nb[k] = bus[k]; });
            nb[field] = '';
            return D.put('buses', nb);
          }
        });
      }).then(function () { return ctx.load(['drivers', 'dutylog', 'buses']); })
      .then(function () { ctx.redraw(); return true; }, function () { return false; });
  }

  /* ===== The screen ======================================================================================== */

  var view = { chip: 'all', q: '' };

  /* One night has one name: the hazri's, when it is loaded. */
  function dateLine(date) {
    var H = root.NextHazri;
    if (H && H.nightName) return H.nightName(date);
    var d = new Date(date + 'T12:00:00Z'), loc = W.lang() === 'hi' ? 'hi-IN' : 'en-IN';
    try {
      return d.toLocaleDateString(loc, { weekday: 'long', timeZone: 'UTC' }) + ', ' + d.getUTCDate() + ' ' + d.toLocaleDateString(loc, { month: 'long', timeZone: 'UTC' });
    } catch (e) { return date; }
  }

  function gatePill(r) {
    var map = { none: ['flTGateNone', 'none'], open: ['flTGateOpen', 'warn'], awaiting: ['flTGateAwait', 'warn'],
      released: ['flTGateOut', 'ok'], approved: ['flTGateOut', 'ok'], held: ['flTGateHeld', 'bad'] };
    var m = map[r.gate];
    return '<span class="fl-gpill fl-g-' + m[1] + '">' + esc(tt(m[0], [r.answered])) + '</span>';
  }

  function seatHtml(r, key, mayPick) {
    var p = r.seats[key];
    var inner = '<span class="fl-seat-l">' + esc(tt(SEAT_WORD[key])) + '</span><span class="fl-seat-n">' + esc(p ? p.name : tt('flTEmpty')) + '</span>';
    var cls = 'fl-seat' + (p ? '' : ' fl-seat-empty');
    if (!mayPick) return '<div class="' + cls + '">' + inner + '</div>';
    return '<button type="button" class="' + cls + ' k-press" data-act="flSeat" data-json="1" data-args="' +
      esc(JSON.stringify({ busId: r.busId, seat: key })) + '" data-control="tonight-seats">' + inner + '</button>';
  }

  function cardHtml(r, ctx) {
    var mayGate = ctx.can('gateCheck'), mayPick = ctx.can('assignDriver');
    var sub = [r.model, r.at !== null ? tt('flTCheckAt', [clock(r.at)]) : ''].filter(Boolean).join(' · ');
    var head = '<span class="fl-bhead-t"><span class="fl-bus">' + esc(r.reg) + '</span>' + (sub ? '<span class="fl-sub">' + esc(sub) + '</span>' : '') + '</span>' +
      gatePill(r) + (mayGate ? '<span class="k-chev">' + ic('chevron', 14) + '</span>' : '');
    var h = mayGate
      ? '<button type="button" class="fl-bhead k-press" data-act="flGate" data-args="' + esc(r.busId) + '" data-control="tonight-gate">' + head + '</button>'
      : '<div class="fl-bhead">' + head + '</div>';
    return '<article class="fl-bcard">' + h + '<div class="fl-seats">' + SEAT_KEYS.map(function (k) { return seatHtml(r, k, mayPick); }).join('') + '</div></article>';
  }

  function ringHtml(f) {
    var C = 2 * Math.PI * 29, frac = f.total ? f.staffed / f.total : 0;
    var line = f.empty ? (f.empty === 1 ? tt('flTSeatsOne') : tt('flTSeatsN', [f.empty])) : tt('flTAllFilled');
    return '<section class="fl-ring"><svg class="fl-ring-g" width="72" height="72" viewBox="0 0 72 72" aria-hidden="true">' +
      '<circle class="fl-ring-t" cx="36" cy="36" r="29" fill="none" stroke-width="9"></circle>' +
      '<circle class="fl-ring-p" cx="36" cy="36" r="29" fill="none" stroke-width="9" stroke-linecap="round" stroke-dasharray="' +
      (Math.round(frac * C * 10) / 10) + ' ' + (Math.round(C * 10) / 10) + '" transform="rotate(-90 36 36)"></circle></svg>' +
      '<div class="fl-ring-b"><p class="fl-ring-h">' + esc(tt('flTStaffed', [f.staffed, f.total])) + '</p>' +
      '<p class="fl-ring-s">' + esc(line) + '</p>' +
      '<p class="fl-ring-f">' + esc(tt('flTRingFoot', [f.free, f.through, f.total])) + '</p></div></section>';
  }

  var CHIP_WORD = { all: 'flTChipAll', empty: 'flTChipEmpty', notChecked: 'flTChipNot' };

  function listHtml(list, ctx) {
    if (!list.length) {
      if (view.q) return '<p class="k-foot fl-empty">' + esc(tt('flTNothingFound')) + '</p>';
      return '<p class="k-foot fl-empty">' + esc(tt('flTNothingUnder', [tt(CHIP_WORD[view.chip])])) + '</p>';
    }
    return '<div class="fl-cards">' + list.map(function (r) { return cardHtml(r, ctx); }).join('') + '</div>';
  }

  var asked = {}, askedOf = null;              // of this copy in memory: a sign-in begins a new one on the same open page (today.js asksNow)
  function copyNow() { return (typeof S !== 'undefined' && S && S.cache) || null; }
  /* -> true while they are being read and one of them is not in memory yet (today.js ensureLoaded says why that is asked) */
  function ensureLoaded(ctx) {
    var key = ctx.user ? ctx.user.id : '', stores = storesFor(ctx);
    if (askedOf !== copyNow()) asked = {};
    if (!asked[key]) {
      var here = asked, load = ctx.load(stores);
      here[key] = 'out';
      askedOf = copyNow();                     // after the asking: that begins a new copy itself when another person's was open
      load.then(function () { here[key] = 'in'; ctx.redraw(); }, function () { here[key] = ''; });
    }
    var c = cacheNow();
    return asked[key] === 'out' && stores.some(function (n) { return c[n] === undefined; });
  }
  /* the hazri's records are asked for only by a reader who may see them */
  function storesFor(ctx) {
    var H = root.NextHazri;
    if (!H || !ctx.can('hazri')) return STORES;
    return STORES.concat(H.STORES.filter(function (s) { return STORES.indexOf(s) < 0; }));
  }
  function cacheNow() { return (typeof S !== 'undefined' && S && S.cache) || {}; }

  function render(el, ctx) {
    var K1 = K(), now = ctx.now(), u = ctx.user || {};
    /* until all of it is read nothing below the title is drawn that can be pressed: the rows, and what stands under them, moved when the rest came */
    var reading = ensureLoaded(ctx), cache = cacheNow();
    var opts = { q: view.q, chip: view.chip === 'all' ? null : view.chip };
    var list = rows(cache, now, opts), state = reading ? 'loading' : list.state;
    var sub = state === 'ready' ? (list.figures.total === 1 ? tt('flTSubOne', [dateLine(list.date)]) : tt('flTSub', [dateLine(list.date), list.figures.total])) : dateLine(list.date);
    var html = '<div class="fl fl-tonight">' + K1.header({ title: tt('tonight'), sub: sub, avatar: { id: u.id, name: u.name } });

    /* ui.md 7.9: the crew manager's Tonight carries the fuel button; the supervisor adds fuel from Fleet. It is drawn
       whatever the duty board says: a fill at the pump does not wait for tonight's seats to be set (owner, 7 Dec). */
    if (ctx.role === 'crewmanager' && ctx.can('addFuel')) html += '<div class="fl-cta">' + K1.button({ label: tt('flTAddFuel'), icon: 'fuel', kind: 'secondary', act: 'flFuel', control: 'tonight-fuel' }) + '</div>';
    /* the hazri's row, in every state: it is about earlier nights too */
    if (!reading && typeof App !== 'undefined' && App.slotRows) html += App.slotGroup('tonightTop', ctx);
    if (state === 'loading') html += K1.skeleton(3);
    else if (state === 'unset' || state === 'none') {
      html += K1.empty({ icon: state === 'none' ? 'moon' : 'warning', title: tt(state === 'none' ? 'flTNoneTitle' : 'flTUnsetTitle'), sub: state === 'unset' ? tt('flTUnsetSub') : '' });
      if (ctx.can('assignDriver')) html += '<div class="fl-cta">' + K1.button({ label: tt('flTChoose'), kind: 'secondary', act: 'flList', control: 'tonight-seats' }) + '</div>';
    } else {
      html += K1.search({ id: 'fl-tn-q', placeholder: tt('flTSearch') });
      html += K1.chips({ id: 'flTChip', on: view.chip, items: [
        { id: 'all', label: tt('flTChipAll'), count: list.chips.all },
        { id: 'empty', label: tt('flTChipEmpty'), count: list.chips.empty },
        { id: 'notChecked', label: tt('flTChipNot'), count: list.chips.notChecked }
      ] });
      html += ringHtml(list.figures);
      html += '<div class="k-section"><h2 class="k-section-t">' + esc(tt('flTRunning')) + '</h2></div>';
      html += '<div id="fl-tn-list">' + listHtml(list, ctx) + '</div>';
      if (ctx.can('assignDriver')) html += K1.group({ rows: [K1.row({ act: 'flList', title: { html: '<span class="fl-tinttext">' + esc(tt('flTChange')) + '</span>' }, chevron: true })] });
    }
    /* tonightFoot: its own group at the very foot, whatever Tonight is showing */
    if (!reading && typeof App !== 'undefined' && App.slotRows) html += App.slotGroup('tonightFoot', ctx);
    html += '</div>';
    el.innerHTML = html;

    var q = el.querySelector('#fl-tn-q');
    if (q) {
      q.value = view.q;
      q.addEventListener('input', function () {
        view.q = q.value;
        el.querySelector('#fl-tn-list').innerHTML = listHtml(rows(cacheNow(), ctx.now(), { q: view.q, chip: view.chip === 'all' ? null : view.chip }), ctx);
      });
    }
    if (typeof App !== 'undefined' && App.slotRows) K1.on(el, 'slot', App.slotOpen(ctx));
    K1.on(el, 'flTChip', function (b) { view.chip = String(b.args); ctx.redraw(); });
    K1.on(el, 'flGate', function (b) { ctx.open('gate', { busId: String(b.args) }, b); });
    K1.on(el, 'flSeat', function (b) { ctx.open('seatPicker', b.args, b); });
    K1.on(el, 'flList', function (b) { ctx.open('nightList', {}, b); });
    K1.on(el, 'flFuel', function (b) { ctx.open('fuelEntry', {}, b); });
  }

  /* ===== Seat picker ======================================================================================= */

  /* args: { busId, seat }, and from a person's night (crew-hazri-ui.md 10) { why, page, backAs }: with `why` the mark is
     already written there, so nothing is asked and none is written for the man who leaves. */
  function seatSpec(args, ctx) {
    var K1 = K(), busId = String(args.busId), seat = String(args.seat);
    var bus = byId(ctx.rows('buses'), busId) || { regNo: busId };
    var reg = bus.regNo || busId;
    var H = root.NextHazri, U = root.NextHazriUi;
    var hazri = !!H && !!U && ctx.can('hazri');
    var busy = false;                                 // one change at a time: a second tap would move two people

    function holderNow() { return root.Seats.of(live(ctx.rows('drivers'))).bus(busId)[seat] || null; }
    function onList() { return runningIn(recFor({ nightlist: ctx.rows('nightlist') }, dayKey(ctx.now()))).indexOf(busId) >= 0; }

    function listBody(q) {
      var n = String(q || '').toLowerCase().replace(/\s+/g, ''), holder = holderNow();
      var people = freeList({ nightlist: ctx.rows('nightlist'), drivers: ctx.rows('drivers'), hazri: hazri ? ctx.rows('hazri') : [] }, ctx.now(), busId, seat)
        .filter(function (p) { return !n || String(p.name).toLowerCase().replace(/\s+/g, '').indexOf(n) >= 0; });
      var rowsHtml = people.length ? people.map(function (p) {
        var row = { act: 'flPick', args: p.id, avatar: { id: p.id, name: p.name, src: p.face }, title: p.name, right: tt(p.role === 'conductor' ? 'flTRoleCon' : 'flTRoleDriver') };
        if (p.mark) row.sub = tt(p.mark === 'absent' ? 'hzFreeAbsent' : 'hzFreeLeave');
        return K1.row(row);
      }).join('') : K1.row({ title: { html: '<span class="k-muted">' + esc(tt('flTNobodyFree')) + '</span>' } });
      return '<div class="k-section"><h2 class="k-section-t">' + esc(tt('flTFree')) + '</h2></div><div class="k-group">' + rowsHtml + '</div>' +
        (holder ? '<div class="k-group fl-takeoff">' + K1.row({ act: 'flOff', title: { html: '<span class="fl-danger">' + esc(tt('flTTakeOff', [holder.name || holder.id])) + '</span>' } }) + '</div>' : '');
    }

    /* Seats `newId`, or with none takes the holder off. Whoever held the seat leaves it first, so that he is not left on
       the bus as Driver 2 or in the overflow. On tonight's list a hazri reader is asked why he leaves: the absence is on
       record with no other step. The mark is written before the seat: he did not come, whatever happens to the seat. */
    function change(h, newId) {
      if (busy) return;
      var holder = holderNow();
      if (!newId && !holder) return;
      var person = newId ? byId(ctx.rows('drivers'), newId) : null, newName = (person && person.name) || newId;
      var leaving = holder && String(holder.id) !== String(newId) ? holder : null;
      var leavingName = leaving ? leaving.name || leaving.id : '';
      var asks = !!leaving && hazri && !args.why && onList();
      function done(ok) { if (!ok) throw new Error('not saved'); return ok; }
      busy = true;
      var asked = asks ? U.askWhy(h, { name: leavingName, seatWord: tt(SEAT_WORD[seat]), reg: reg, newName: newId ? newName : undefined }) : Promise.resolve('move');
      asked.then(function (why) {
        if (why === null) { busy = false; return; }   // Back, or the sheet closed: nothing is written
        var marked = why === 'absent' || why === 'leave';
        var first = marked ? H.write(ctx, { crewId: String(leaving.id), date: dayKey(ctx.now()), mark: why, via: 'seat' }) : Promise.resolve();
        return first.then(function () { return leaving ? emptySeat(ctx, busId, seat, leaving.id).then(done) : true; })
          .then(function () { return newId ? fillSeat(ctx, busId, seat, newId).then(done) : true; })
          /* seating a man marked away tonight writes On duty for him; nothing is asked */
          .then(function () { return newId && hazri ? H.markSeated(ctx, String(newId), busId, seat) : false; })
          .then(function (came) {
            h.close();
            var said = newId ? tt('flTSeated', [newName, reg]) : tt('flTTakenOff', [leavingName, reg]), marks = [];
            if (marked) marks.push(tt('hzMarkedTonight', [leavingName, U.markWord(why)]));
            if (came) marks.push(tt('hzMarkedTonight', [newName, U.markWord('duty')]));
            K1.toast(marks.length ? said + (W.lang() === 'hi' ? '। ' : '. ') + marks.join(' ') : said);
          });
      }).then(null, function () {
        busy = false;
        K1.toast(tt('flTSeatFail'));
        var body = h.el.querySelector('#fl-sp-body'), q = h.el.querySelector('#fl-sp-q');
        if (body) body.innerHTML = listBody(q ? q.value : '');
      });
    }

    var spec = {
      name: 'seatPicker', title: tt('flTSeatTitle', [tt(SEAT_WORD[seat]), reg]), detent: 'large', page: !!args.page,
      body: K1.search({ id: 'fl-sp-q', placeholder: tt('flTSeatSearch') }) + '<div id="fl-sp-body">' + listBody('') + '</div>',
      onOpen: function (h) {
        var q = h.el.querySelector('#fl-sp-q'), body = h.el.querySelector('#fl-sp-body');
        q.addEventListener('input', function () { body.innerHTML = listBody(q.value); });
        K1.on(h.el, 'flPick', function (b) { change(h, String(b.args)); });
        K1.on(h.el, 'flOff', function () { change(h, null); });
      }
    };
    if (args.backAs !== undefined) spec.backAs = args.backAs;
    return spec;
  }

  /* ===== Tonight's list ==================================================================================== */

  function listSpec(args, ctx) {
    var K1 = K(), date = dayKey(ctx.now());
    var rec = recFor({ nightlist: ctx.rows('nightlist') }, date);
    var was = {}, picks = {};
    runningIn(rec).forEach(function (id) { was[id] = true; picks[id] = true; });
    var buses = live(ctx.rows('buses')).slice().sort(function (a, b) { return String(a.regNo || a.id).localeCompare(String(b.regNo || b.id)); });

    function count() { return Object.keys(picks).filter(function (k) { return picks[k]; }).length; }
    function rowsHtml(q) {
      var n = String(q || '').toLowerCase().replace(/\s+/g, '');
      var hit = buses.filter(function (b) { return !n || String(b.regNo || b.id).toLowerCase().replace(/\s+/g, '').indexOf(n) >= 0; });
      if (!hit.length) return K1.row({ title: { html: '<span class="k-muted">' + esc(buses.length ? tt('kitNoResults', [q]) : tt('flTListNoBuses')) + '</span>' } });
      return hit.map(function (b) {
        return K1.row({ act: 'flTick', args: String(b.id), title: b.regNo || b.id, sub: b.model || '', right: picks[String(b.id)] ? { html: '<span class="fl-check">' + ic('check', 18) + '</span>' } : '' });
      }).join('');
    }
    function footer() { return [K1.button({ label: count() === 1 ? tt('flTListSaveOne') : tt('flTListSave', [count()]), act: 'flListSave', control: 'tonight-seats' })]; }

    return {
      name: 'nightList', title: tt('flTListTitle'), detent: 'large',
      body: K1.search({ id: 'fl-nl-q', placeholder: tt('flTListSearch') }) + '<div class="k-group" id="fl-nl-rows">' + rowsHtml('') + '</div>',
      actions: footer(),
      onOpen: function (h) {
        var q = h.el.querySelector('#fl-nl-q'), box = h.el.querySelector('#fl-nl-rows');
        function paint() {
          box.innerHTML = rowsHtml(q.value);
          var NJx = NJ();
          if (NJx) NJx.setFooter(h, footer()[0]);
        }
        q.addEventListener('input', paint);
        K1.on(h.el, 'flTick', function (b) { picks[b.args] = !picks[b.args]; paint(); });
        K1.on(h.el, 'flListSave', function (b) {
          if (b.getAttribute('aria-disabled') === 'true') return;
          b.setAttribute('aria-disabled', 'true');
          /* duty.js save(): one Night.setRunning per bus whose state CHANGED; a bus left alone is not written. */
          var ids = Object.keys(picks).concat(Object.keys(was)).filter(function (id, i, a) { return a.indexOf(id) === i; })
            .filter(function (id) { return !!picks[id] !== !!was[id]; });
          var chain = Promise.resolve();
          ids.forEach(function (id) { chain = chain.then(function () { return root.Night.setRunning(date, id, !!picks[id]); }); });
          chain.then(function () { return ctx.load(['nightlist']); }).then(function () {
            ctx.redraw(); h.close(); K1.toast(tt('flTListSaved'));
          }, function () { b.removeAttribute('aria-disabled'); K1.toast(tt('flTSeatFail')); });
        });
      }
    };
  }

  /* ===== The gate check ==================================================================================== */

  function upload(dataUrl) {
    var s = root.Sync;
    if (!dataUrl || !s || typeof s.uploadPhoto !== 'function') return Promise.resolve('');
    return Promise.resolve(s.uploadPhoto(dataUrl)).then(function (url) {
      /* No `|| dataUrl`: bytes in a record are LIVE-ISSUES 9, and on a fixed field they can never be patched out. */
      return typeof url === 'string' && url && !/^data:/i.test(url) ? url : '';
    }, function () { return ''; });
  }

  function gateSpec(args, ctx) {
    var K1 = K(), busId = String(args.busId), me = ctx.user || {};
    var st = { driverId: null, selfie: '', upFail: false, uploading: false, itemFail: '', picBad: '', problem: {}, busy: '', pickElse: false, decide: null, reason: '', reasonErr: false, sentAgain: false };
    /* The check this sheet last drew for somebody who decides it, and which sending of it: { id, sent }. A go or a hold is
       about that one. It is kept here and not in onOpen because the desk opens the sheet again from this same spec. */
    var drawn = null;
    /* The writes of this check, one after another (write() below); here for the same reason. */
    var writes = Promise.resolve();
    var again = null;                    // draws this sheet again, once it is open
    var holdTimer = null;
    var bus = byId(ctx.rows('buses'), busId) || { id: busId, regNo: busId };

    function check() { return currentCheck(ctx.rows('gatechecks'), busId, ctx.now()); }
    /* The check this phone made has no `userId` until the server stamps it from the token; until then it is ours (only
       this device can hold an unsynced record, and the server re-checks the owner on every write). */
    function isMine(c) { return !!c && (!c.userId || String(c.userId) === String(me.id)); }
    function mayDecide(c) { return gateState(c) === 'awaiting' && !isMine(c) && ctx.can('gateDecide'); }
    /* inbox.js sendingOf(): the server's stamp of this sending; a check with none is the same only as another with none */
    function sendingOf(c) { return c.sentAt === undefined ? null : c.sentAt; }
    function nameOf(id) {
      var u = byId(ctx.rows('users'), id) || byId(ctx.rows('drivers'), id);
      return (u && u.name) || '';
    }

    function itemHtml(spec, c, fillable) {
      var it = (c && c.items && c.items[spec.k]) || {};
      var passed = it.ok === true, failed = it.ok === false;
      var dis = fillable ? '' : ' aria-disabled="true"';
      var needPhoto = spec.photo && !it.photo;
      var h = '<article class="fl-icard"><p class="fl-iname">' + esc(tt(spec.name)) + '</p><p class="fl-iwhat">' + esc(tt(spec.what)) + '</p>' +
        '<div class="fl-ibtns"><button type="button" class="fl-ib' + (passed ? ' fl-ib-pass' : '') + '" data-act="gItem" data-args="' + spec.k + ':pass"' +
        (needPhoto || !fillable ? ' aria-disabled="true"' : '') + '>' + esc(tt('flGPass')) + '</button>' +
        '<button type="button" class="fl-ib' + (failed ? ' fl-ib-fail' : '') + '" data-act="gItem" data-args="' + spec.k + ':fail"' + dis + '>' + esc(tt('flGProblem')) + '</button></div>';
      if (spec.photo) {
        h += '<div class="fl-thumbs">' + (it.photo ? '<img class="fl-thumb" src="' + pic(it.photo) + '" alt="">' : '') +
          (fillable ? '<label class="fl-add" aria-label="' + esc(tt('kitTakePhoto')) + '">' + ic('camera', 22) + '<input class="k-vh" type="file" accept="image/*" capture="environment" data-gphoto="' + spec.k + '"></label>' : '') + '</div>';
        if (needPhoto && fillable) h += '<p class="fl-note">' + esc(tt('flGPhotoNeeded')) + '</p>';
        if (st.picBad === spec.k) h += '<p class="fl-err" role="alert">' + esc(tt('kPicBad')) + '</p>';
        if (st.itemFail === spec.k) h += '<p class="fl-err">' + esc(tt('flGUpFail')) + '</p>';
      }
      if (failed || st.problem[spec.k]) {
        h += '<label class="fl-lab"><span>' + esc(tt('flGWhatWrong')) + '</span><textarea class="fl-text" rows="2" data-gnote="' + spec.k + '"' + (fillable ? '' : ' readonly') + '>' + esc(it.note || '') + '</textarea></label>';
      }
      if (c && c.failedBefore && arr(c.failedBefore).indexOf(spec.k) >= 0) h += '<p class="fl-warn">' + esc(tt('flGFailedBefore')) + '</p>';
      return h + '</article>';
    }

    function crewRows(crew) {
      return crew.map(function (d, i) {
        var picked = d.id === st.driverId;
        var seatName = Seats_label(d, crew);
        return K1.row({ act: 'gDriver', args: String(d.id), avatar: { id: d.id, name: d.name, src: crewFace(d) }, title: d.name || d.id, sub: seatName,
          right: picked ? { html: '<span class="fl-check">' + ic('check', 18) + '</span>' } : '' });
      }).join('');
    }
    function Seats_label(d, crew) {
      var s = root.Seats.of(live(ctx.rows('drivers'))).bus(busId);
      if (s.d1 && s.d1.id === d.id) return tt('flGDriverN', [1]);
      if (s.d2 && s.d2.id === d.id) return tt('flGDriverN', [2]);
      return root.Seats.roleOf(d) === 'conductor' ? tt('flTSeatCon') : tt('flTRoleDriver');
    }

    /* what is drawn, and the footer, from the one record and the ephemeral state */
    function model() {
      var c = check(), s = gateState(c), mine = isMine(c);
      var crew = crewOfBus(ctx.rows('drivers'), busId);
      var head = '';
      var body = '', foot = '', hint = '';
      if (!c) {
        if (!ctx.can('gateCheck')) return { head: head, body: '<p class="k-foot fl-empty">' + esc(tt('flGNoRight')) + '</p>', foot: '' };
        var drivers = crew.filter(function (d) { return root.Seats.roleOf(d) === 'driver'; });
        var first = drivers.slice(0, 2), rest = crew.filter(function (d) { return first.indexOf(d) < 0; });
        if (!st.driverId && drivers.length) st.driverId = String(drivers[0].id);
        if (!drivers.length) {
          /* nobody on this bus, or the first copy of the data is still arriving (app.js ctx.arriving) and they have not come */
          var coming = ctx.arriving ? ctx.arriving(again) : '';
          body += K1.group({ head: tt('flGWho'), rows: [K1.row({ title: { html: '<span class="k-muted">' + esc(coming || tt('flGNoCrew')) + '</span>' } })], foot: coming ? undefined : tt('flGNoCrewHint') });
        } else {
          var r = crewRows(first);
          if (rest.length) r += K1.row({ act: 'gElse', title: tt('flGElse'), chevron: true });
          body += K1.group({ head: tt('flGWho'), rows: [r] });
        }
        body += '<section class="fl-block"><p class="fl-block-t">' + esc(tt('flGPhotoHead')) + '</p><div class="fl-thumbs">' +
          (st.selfie ? '<img class="fl-thumb" src="' + pic(st.selfie) + '" alt="">' : '') +
          '<label class="fl-add" aria-label="' + esc(tt('kitTakePhoto')) + '">' + ic('camera', 22) + '<input class="k-vh" type="file" accept="image/*" capture="environment" data-gphoto="selfie"></label></div>' +
          (st.selfie ? '<button type="button" class="fl-tint" data-act="gAgain">' + ic('camera', 16) + '<span>' + esc(tt('flGAgain')) + '</span></button>' : '') + '</section>';
        var ready = !!st.selfie && !!st.driverId && !st.busy;
        hint = st.picBad === 'selfie' ? tt('kPicBad') : st.upFail ? tt('flGUpFail') : st.uploading ? tt('flGPhotoSending') : !st.selfie ? tt('flGPhotoFirst') : '';
        foot = K1.button({ label: st.busy === 'start' ? tt('flGSaving') : tt('flGStart'), act: 'gStart', control: 'gate-start', disabled: !ready, hint: hint });
        return { head: head, body: body, foot: foot };
      }

      var o = outcome(c.items);
      var fillable = mine && (s === 'open' || s === 'held') && ctx.can('gateCheck');
      var decides = mayDecide(c);
      if (decides && st.sentAgain) body += '<div class="fl-callout fl-callout-warn" role="alert">' + esc(tt('gateSentAgain')) + '</div>';
      if (s === 'awaiting') body += '<div class="fl-callout fl-callout-warn">' + esc(tt('flGSentAt', [clock(c.updatedAt || c.startedAt)])) + '</div>' +
        (mine ? '<p class="k-foot">' + esc(tt('flGYouRanIt')) + '</p>' : '');
      if (s === 'released') body += '<div class="fl-callout fl-callout-ok">' + esc(tt('flGOutReleased', [clock(c.updatedAt || c.startedAt)])) + '</div>';
      if (s === 'approved') body += '<div class="fl-callout fl-callout-ok">' + esc(tt('flGOutApproved', [clock(c.updatedAt)])) + '</div>' + reasonLine(c);
      /* Said while it is gone over again too (open, with a decision on it): what the office wrote is what is being put right. */
      if (s === 'held' || (s === 'open' && c.decision)) body += '<div class="fl-callout fl-callout-bad">' + esc(tt('flGOutHeld', [clock((c.decision && c.decision.at) || c.updatedAt)])) + '</div>' + reasonLine(c);
      if (!mine && (s === 'open' || s === 'held')) body += '<p class="k-foot">' + esc(tt('flGStartedBy', [nameOf(c.userId) || '—', clock(c.startedAt)])) + '</p>';
      body += '<div class="k-section"><h2 class="k-section-t">' + esc(tt('flGItems')) + '</h2><span class="k-foot fl-count">' + esc(tt('flGAnswered', [o.answered])) + '</span></div>';
      body += GATE_ITEMS.map(function (spec) { return itemHtml(spec, c, fillable); }).join('');

      if (fillable) {
        if (o.verdict === 'pass') {
          foot = '<button type="button" class="k-btn k-btn-primary fl-hold" data-hold="1"' + (st.busy ? ' aria-disabled="true"' : '') + ' data-control="gate-release"><span>' + esc(st.busy === 'release' ? tt('flGReleasing') : tt('flGHold')) + '</span></button>';
        } else if (o.verdict === 'fail') {
          foot = K1.button({ label: st.busy === 'send' ? tt('flGSending') : tt('flGSend'), act: 'gSend', control: 'gate-start', disabled: !!st.busy });
        } else {
          var left = 10 - o.answered;
          foot = K1.button({ label: tt('flGHold'), act: 'gNone', control: 'gate-start', disabled: true, hint: left === 1 ? tt('flGLeftOne') : tt('flGLeft', [left]) });
        }
      } else if (decides) {
        if (st.decide) {
          foot = K1.button({ label: tt(st.decide === 'go' ? 'flGAllow' : 'flGHoldIt'), act: 'gDecideSave', control: 'gate-decide' });
          body += '<section class="fl-block"><label class="fl-lab"><span>' + esc(tt('flGReason')) + '</span><textarea class="fl-text" id="fl-g-reason" rows="3">' + esc(st.reason) + '</textarea></label>' +
            (st.reasonErr ? '<p class="fl-err">' + esc(tt('flGReasonNeeded')) + '</p>' : '') + '</section>';
        } else {
          foot = K1.button({ label: tt('flGAllow'), act: 'gDecide', args: 'go', control: 'gate-decide' }) + K1.button({ label: tt('flGHoldIt'), kind: 'secondary', act: 'gDecide', args: 'hold', control: 'gate-decide' });
        }
      }
      return { head: head, body: body, foot: foot, two: decides && !st.decide };
    }
    function reasonLine(c) {
      var r = c.decision && c.decision.reason;
      return r ? '<p class="fl-note">' + esc(r) + '</p>' : '';
    }

    function sheetTitle() {
      var c = check();
      return (c ? '<div class="fl-badges">' + gateBadge(c) + '</div>' : '') + '<h3 class="fl-gbus">' + esc(bus.regNo || busId) + '</h3>';
    }
    function gateBadge(c) {
      var s = gateState(c);
      var map = { open: ['flTGateOpen', 'orange'], awaiting: ['flTGateAwait', 'orange'], released: ['flTGateOut', 'green'], approved: ['flTGateOut', 'green'], held: ['flTGateHeld', 'red'] };
      return map[s] ? K1.badge(tt(map[s][0], [answered(c)]), map[s][1]) : '';
    }

    return {
      name: 'gate', title: tt('flGTitle'), detent: 'large', body: '',
      onReturn: function () { again(); },            // at the desk, from under another sheet, as it was left (desk.js showTop)
      onOpen: function (h) {
        var NJx = NJ();
        /* what a save or an upload that landed draws: not under a press, and not over the list of drivers (jobcard.js) */
        var later = again = NJx.drawLater(h, paint);
        function paint() {
          var scroller = h.el.querySelector('.k-sheet-body');
          var top = scroller ? scroller.scrollTop : 0;
          var typed = h.el.querySelector('#fl-g-reason');
          if (typed) st.reason = typed.value;                  // the box is drawn again with what they typed
          /* What is wrong with an item, half typed when a photo lands: its box is drawn again too, and they type on in it. */
          var at = root.document && root.document.activeElement, note = at && h.el.contains(at) ? at.getAttribute('data-gnote') : null;
          var line = note ? { v: at.value, a: at.selectionStart, z: at.selectionEnd } : null;
          /* SENT TO THE OFFICE AGAIN since this sheet last drew it: somebody else held it, and the one who ran it went over
             the bus again. It waits as before, and what is drawn now is not what the person was deciding on, so the sheet
             says so, from its top, and the decision starts again from the two buttons. */
          var c = check();
          if (mayDecide(c)) {
            if (drawn && (drawn.id !== c.id || drawn.sent !== sendingOf(c))) { st.sentAgain = true; st.decide = null; top = 0; }
            drawn = { id: c.id, sent: sendingOf(c) };
          }
          var m = model();
          h.update('<div class="fl-gtop">' + sheetTitle() + '</div>' + m.body);
          NJx.setFooter(h, m.foot, m.two ? 2 : 1);
          if (scroller) scroller.scrollTop = top;
          var again = note && h.el.querySelector('[data-gnote="' + note + '"]:not([readonly])');
          if (again) { again.value = line.v; again.focus({ preventScroll: true }); again.setSelectionRange(line.a, line.z); }
          wireHold();
        }
        function wireHold() {
          var b = h.el.querySelector('[data-hold]');
          if (!b) return;
          function stop() { if (holdTimer === null) return; root.clearTimeout(holdTimer); holdTimer = null; b.removeAttribute('data-holding'); }
          function go(ev) {
            if (holdTimer !== null || b.getAttribute('aria-disabled') === 'true') return;
            if (ev.type === 'keydown' && ev.key !== ' ' && ev.key !== 'Enter') return;
            if (ev.repeat) return;
            if (ev.cancelable) ev.preventDefault();
            b.setAttribute('data-holding', '1');
            holdTimer = root.setTimeout(function () {
              holdTimer = null;
              if (!b.isConnected) return;       // redrawn under the finger: do nothing
              b.removeAttribute('data-holding');
              release();
            }, HOLD_MS);
          }
          ['pointerdown', 'keydown'].forEach(function (t) { b.addEventListener(t, go); });
          ['pointerup', 'pointercancel', 'pointerleave', 'keyup', 'blur'].forEach(function (t) { b.addEventListener(t, stop); });
        }

        /* THE WRITES OF A CHECK GO ONE AFTER ANOTHER (22 Dec 2026). Leaving a note's box by pressing the next item makes two
           in one moment, the note and the answer. Each used to start from the copy in hand, which had neither yet, so the
           one that came second wrote the other out of the check again: the note was gone, or the answer (measured with a
           finger: of ten items in a row that were not right, one was kept with its note). So they stand in a line, and each
           starts from the check as it is stored when its turn comes. The release and the sending stand in the same line,
           behind the last answer and the last note, and go only if the check is still what the button said of it. One that
           fails says so, and the next one still goes. `change` sets its fields on the stored check, or returns false to
           leave it; resolves whether it was written, and rejects when it could not be. */
        function write(change) {
          var c = check(), id = c && c.id;
          var mine = writes.then(function () { return id ? root.DB.get('gatechecks', id) : null; }).then(function (rec) {
            /* what the server takes: only from whoever started the check, and only while it is open or held */
            if (!rec || !isMine(rec) || (rec.status !== 'open' && rec.status !== 'held') || change(rec) === false) return false;
            return ctx.write('gatechecks', rec).then(function () { return true; });
          });
          writes = mine.then(null, function () {});
          return mine;
        }
        /* One answer (gate.js writeItem) */
        function writeItem(key, patch) {
          return write(function (rec) {
            var items = rec.items = rec.items || {}, was = items[key] || {};
            var next = items[key] = { ok: was.ok, photo: was.photo || '', note: was.note || '' };
            ['ok', 'photo', 'note'].forEach(function (f) { if (f in patch) next[f] = patch[f]; });
            if (rec.status === 'held') rec.status = 'open';    // gone over again: the server refuses an answer on a check still "held"
          }).then(later, function () { K1.toast(tt('flGNotSaved')); });
        }
        function setStatus(status, verdict) {
          return write(function (rec) {
            if (outcome(rec.items).verdict !== verdict) return false;
            rec.status = status;
          });
        }
        function notSaved() { st.busy = ''; K1.toast(tt('flGNotSaved')); later(); }
        function release() {
          var c = check();
          if (!c || outcome(c.items).verdict !== 'pass') return;
          st.busy = 'release'; paint();
          setStatus('released', 'pass').then(function (ok) {
            st.busy = '';
            if (!ok) { later(); return; }                      // an answer before it in the line changed it: the sheet shows what it is now
            h.close();
            K1.toast(tt('flGReleased', [bus.regNo || busId]));
            kick();
          }, notSaved);
        }
        function kick() { var s = root.Sync; if (s && typeof s.kick === 'function') { try { s.kick(); } catch (e) { /* the queue has it */ } } }

        h.el.addEventListener('change', function (ev) {
          var t = ev.target, nm;
          if (!t || !t.getAttribute) return;
          if ((nm = t.getAttribute('data-gnote'))) { writeItem(nm, { note: t.value }); return; }
          nm = t.getAttribute('data-gphoto');
          if (!nm || !t.files || !t.files[0]) return;
          var file = t.files[0];
          if (nm === 'selfie') { st.uploading = true; st.upFail = false; paint(); }
          NJx.shrink(file, 900).then(function (data) {
            /* no picture at all: said as that, not as a signal that failed, and an earlier photo stays */
            if (!data) {
              t.value = ''; st.picBad = nm;
              if (nm === 'selfie') st.uploading = false;
              later();
              return;
            }
            if (st.picBad === nm) st.picBad = '';
            return upload(data).then(function (url) {
            if (nm === 'selfie') { st.uploading = false; st.selfie = url; st.upFail = url === ''; later(); return; }
            if (url === '') { st.itemFail = nm; later(); return; }
            st.itemFail = '';
            writeItem(nm, { photo: url });
            });
          });
        });

        K1.on(h.el, 'gDriver', function (b) { st.driverId = String(b.args); paint(); });
        K1.on(h.el, 'gAgain', function () { st.selfie = ''; st.upFail = false; st.picBad = ''; paint(); });
        K1.on(h.el, 'gElse', function () {
          var crew = crewOfBus(ctx.rows('drivers'), busId).slice(2);
          NJx.pickInto(h, {
            placeholder: tt('flTSeatSearch'),
            items: crew.map(function (d) { return { id: String(d.id), title: d.name || d.id, sub: Seats_label(d, crew) }; }),
            back: paint, pick: function (it) { st.driverId = it.id; paint(); }
          });
        });
        K1.on(h.el, 'gStart', function (b) {
          if (b.getAttribute('aria-disabled') === 'true') return;
          var crew = byId(ctx.rows('drivers'), st.driverId), now = ctx.now();
          if (check()) { paint(); return; }                    // never a second check for one bus tonight
          var rec = payload(bus, crew, st.selfie, { at: now, onDutyBoard: crewOfBus(ctx.rows('drivers'), busId).some(function (d) { return String(d.id) === String(st.driverId); }) });
          if (!rec) { st.upFail = true; paint(); return; }
          st.busy = 'start'; paint();
          ctx.write('gatechecks', rec).then(function () { st.busy = ''; st.selfie = ''; later(); }, function () { st.busy = ''; st.upFail = true; later(); });
        });
        K1.on(h.el, 'gItem', function (b) {
          if (b.getAttribute('aria-disabled') === 'true') return;
          var p = String(b.args).split(':'), key = p[0];
          if (p[1] === 'pass') { st.problem[key] = false; writeItem(key, { ok: true }); }
          else { st.problem[key] = true; writeItem(key, { ok: false }); }
        });
        K1.on(h.el, 'gSend', function (b) {
          if (b.getAttribute('aria-disabled') === 'true') return;
          var c = check();
          if (!c || outcome(c.items).verdict !== 'fail') return;
          st.busy = 'send'; paint();
          setStatus('awaiting', 'fail').then(function (ok) {
            st.busy = '';
            if (ok) { K1.toast(tt('flGSent')); kick(); }
            later();
          }, notSaved);
        });
        K1.on(h.el, 'gDecide', function (b) {
          st.decide = String(b.args); st.reasonErr = false; paint();
          /* A reason typed for the sending before is in the box, and the box is under the ten items: seen before it is saved.
             Its card is what is brought into view, not the box: on Chrome 109 the textarea (a scroller itself) came to
             rest a pixel short, its bottom under the sheet's edge (test_next_gate.js G3, red there every time). */
          var box = st.reason ? h.el.querySelector('#fl-g-reason') : null;
          var card = box && typeof box.closest === 'function' ? box.closest('.fl-block') : null;
          if (box) (card || box).scrollIntoView({ block: 'nearest' });
        });
        K1.on(h.el, 'gDecideSave', function () {
          if (st.busy) return;                                 // the second tap of a double tap
          var box = h.el.querySelector('#fl-g-reason');
          var reason = String(box && box.value || '').replace(/^\s+|\s+$/g, '');
          if (!reason) { st.reasonErr = true; paint(); return; }
          var D = root.DB, was = drawn;
          st.busy = 'decide';
          /* read again: still waiting, not ours, and ours to decide (the server's three rules), and the sending on this sheet */
          Promise.resolve(was && D.get('gatechecks', was.id)).then(function (fresh) {
            if (!fresh || !mayDecide(fresh)) { h.close(); K1.toast(tt('n4Gone')); return null; }
            if (sendingOf(fresh) !== was.sent) {
              st.busy = '';
              if (D.markDirty) D.markDirty('gatechecks');      // a copy another tab wrote marks nothing in this one (v2/db.js)
              return ctx.load(['gatechecks']).then(function () { if (h.el.isConnected) paint(); else K1.toast(tt('gateSentAgain')); });
            }
            var v = st.decide;
            return ctx.write('gatechecks', decisionOf(fresh, v, reason)).then(function () {
              h.close(); K1.toast(tt(v === 'go' ? 'flGDecidedGo' : 'flGDecidedHold', [bus.regNo || busId])); kick();
            });
          }).then(null, function () { st.busy = ''; K1.toast(tt('flGNotSaved')); });
        });
        paint();
      }
    };
  }

  if (typeof App !== 'undefined') {
    App.screen('tonight', {
      word: 'tonight', icon: 'moon', render: render,
      controls: {
        gateCheck: { id: 'tonight-gate', where: 'screen' },
        assignDriver: { id: 'tonight-seats', where: 'screen' },
        addFuel: { id: 'tonight-fuel', where: 'screen' }
      }
    });
    App.defineSheet('gate', gateSpec, {
      gateCheck: { id: 'gate-start', where: 'sheet:gate' },
      gateDecide: { id: 'gate-decide', where: 'sheet:gate' }
    });
    App.defineSheet('seatPicker', seatSpec, { assignDriver: { id: 'tonight-seats', where: 'sheet:seatPicker' } });
    App.defineSheet('nightList', listSpec, { assignDriver: { id: 'tonight-seats', where: 'sheet:nightList' } });
  }

  var api = {
    rows: rows, freeList: freeList, currentCheck: currentCheck, outcome: outcome, payload: payload, decisionOf: decisionOf,
    gateState: gateState, runningIn: runningIn, dayKey: dayKey, dateLine: dateLine, crewOfBus: crewOfBus, fillSeat: fillSeat, emptySeat: emptySeat,
    view: view, STORES: STORES, GATE_ITEMS: GATE_ITEMS, HOLD_MS: HOLD_MS
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
