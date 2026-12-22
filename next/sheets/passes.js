/* Saathi Next -- tyres, batteries and gate passes. Plain script, ES5. Styles: next/sheets/passes.css (prefix gp-). Words: prefix gp.
 * Test: test_next_s4.js. Spec: docs/v2/plan/saathi-next-gaps-ux.md F10, F11 and docs/v2/plan/saathi-next-gaps-ui.md section 7.
 * Slice S4 of saathi-next-gaps.
 *
 * SHEETS. passes (the register), passNew (issue), pass (the slip), passBack (received back), pieces (the register of
 * tyres and batteries), gpPiece (one piece and what can be done to it), gpFit (fit one). Seven sheets, one file.
 *
 * ROWS ON OTHER SCREENS come through the slot seam in app.js (App.slot): the hosts drew the hooks, this file only adds
 * entries, each with its capability. A role without the cap is never drawn the row.
 *
 * THE RULES ARE v2'S, said again here because no v2 screen file is loaded in Saathi Next (v2/outside.js is, and owns
 * the day arithmetic, the pass number and the serial compare):
 *   - issue: v2/ui/passes.js issueWrite(). The pass, the piece (state 'sent-out' with a 'send-out' history entry) and
 *     the job card (gatePassNo / gatePassId) in ONE putMany, because three puts are three transactions and a stop
 *     between them leaves a slip that nothing points at. The id, the number and the history entry's id are minted when
 *     the sheet OPENS, so a second tap writes the same rows and not a second slip.
 *   - return: returnWrite(). Pass, piece and (outsideJob holders only) the card's external cost, one putMany. The serial
 *     on the part is NEVER pre-filled (the check exists to catch a number in the hand that is not the number on the
 *     paper) and a mismatch never refuses the return: the unit is in the yard whatever the paper says.
 *   - pieces: v2/screens/fuel.js writeFit / writeRemove / newPiece, the same record shapes (the old app's), the same
 *     POSITIONS, the same life numbers.
 * Every write re-reads the rows from IndexedDB just before it puts (two phones, last write wins on a whole row).
 *
 * NESTING. The kit keeps two sheets; a third takes the second's place. So nothing here opens a sheet from a sheet that is
 * already second: a choice (a bus, a piece) is made INSIDE the sheet, in place of its body, and an action that is a
 * different sheet closes this one first (as the Counter's swap does).
 *
 * PRINT. Printing straight from the sheet would fight the fixed, transformed sheet and the frame's overflow:hidden. So
 * Print draws the slip again into a separate .gp-print element on the body, two copies, English labels whatever the app
 * language (D10), prints that, and removes it on afterprint (and after 60 s if afterprint never comes). */
var NextPasses = (function (root) {
  'use strict';

  /* ===== Words (prefix gp). The first block is the owner's table (UI 7.7); the second is what that table did not
     name and the build needed, with Hindi drafts for the owner's review. ======================================= */

  var WORDS = {
    gpPasses: { en: 'Gate passes', hi: 'गेट पास' },
    gpAtVendorN: { en: '{0} at the vendor', hi: '{0} मिस्त्री के पास' },
    gpAtVendor: { en: 'At the vendor', hi: 'मिस्त्री के पास' },
    gpOld: { en: 'Out 14+ days', hi: '14+ दिन से बाहर' },
    gpBackChip: { en: 'Back', hi: 'वापस आए' },
    gpAll: { en: 'All', hi: 'सब' },
    gpSearch: { en: 'Search vendor, part, serial or bus', hi: 'मिस्त्री, पुर्ज़ा, सीरियल या बस खोजें' },
    gpRowSub: { en: '{0} · Pass {1}', hi: '{0} · पास {1}' },
    gpDaysOut: { en: '{0} d out', hi: '{0} दिन से बाहर' },
    gpToday: { en: 'Today', hi: 'आज' },
    gpBackOn: { en: 'Back {0}', hi: '{0} को वापस' },
    gpNone: { en: 'No gate passes yet', hi: 'अभी कोई गेट पास नहीं' },
    gpNoneVendor: { en: 'Nothing at the vendor', hi: 'मिस्त्री के पास कुछ नहीं' },
    gpNoneOld: { en: 'Nothing out 14 days or more', hi: '14 दिन से ज़्यादा बाहर कुछ नहीं' },
    gpNoneBack: { en: 'Nothing came back in 30 days', hi: '30 दिन में कुछ वापस नहीं आया' },
    gpSendOut: { en: 'Send a unit out', hi: 'पुर्ज़ा बाहर भेजें' },
    gpSendRepair: { en: 'Send out for repair', hi: 'मरम्मत के लिए भेजें' },
    gpTitle: { en: 'Gate pass {0}', hi: 'गेट पास {0}' },
    gpFromBus: { en: 'From the bus', hi: 'बस से' },
    gpReg: { en: 'Registration', hi: 'रजिस्ट्रेशन नंबर' },
    gpEngine: { en: 'Engine number', hi: 'इंजन नंबर' },
    gpChassis: { en: 'Chassis number', hi: 'चेसिस नंबर' },
    gpNotOnReg: { en: 'Not on the register', hi: 'रजिस्टर में नहीं' },
    gpVendor: { en: 'Vendor', hi: 'मिस्त्री' },
    gpPart: { en: 'Part sent', hi: 'भेजा गया पुर्ज़ा' },
    gpPartPh: { en: 'Alternator', hi: 'अल्टरनेटर' },
    gpSerial: { en: 'Serial number', hi: 'सीरियल नंबर' },
    gpPiece: { en: 'Tracked piece', hi: 'दर्ज पुर्ज़ा' },
    gpNoPiece: { en: 'None', hi: 'कोई नहीं' },
    gpRemark: { en: 'Remark', hi: 'टिप्पणी' },
    gpRemarkPh: { en: 'Rewinding', hi: 'रिवाइंडिंग' },
    gpIssue: { en: 'Issue the pass', hi: 'पास जारी करें' },
    gpNeedVendor: { en: 'Type the vendor', hi: 'मिस्त्री का नाम लिखें' },
    gpNeedPart: { en: 'Type the part', hi: 'पुर्ज़ा लिखें' },
    gpIssued: { en: 'Pass issued', hi: 'पास जारी हुआ' },
    gpOutDays: { en: 'Out · {0} d', hi: 'बाहर · {0} दिन' },
    gpBack: { en: 'Back', hi: 'वापस' },
    gpNotSent: { en: 'Not sent yet', hi: 'अभी भेजा नहीं गया' },
    gpKind: { en: 'Gate pass', hi: 'गेट पास' },
    gpNo: { en: 'No. {0}', hi: 'नं. {0}' },
    gpForJob: { en: 'For job card', hi: 'जॉब कार्ड के लिए' },
    gpCharged: { en: 'Vendor charged', hi: 'मिस्त्री ने लिए' },
    gpIssuedBy: { en: 'Issued by', hi: 'जारी किया' },
    gpReceivedBy: { en: 'Received by', hi: 'प्राप्त किया' },
    gpAuth: { en: 'Auth. Sig', hi: 'अधिकृत हस्ताक्षर' },
    gpPrint: { en: 'Print', hi: 'प्रिंट' },
    gpReceived: { en: 'Received back', hi: 'वापस मिला' },
    gpBackOnDate: { en: 'Back on', hi: 'वापसी की तारीख' },
    gpSerialBack: { en: 'Serial on return', hi: 'वापसी पर सीरियल' },
    gpNoMatch: { en: 'Did not match', hi: 'मेल नहीं खाया' },
    gpBillPhoto: { en: 'Bill photo', hi: 'बिल की फ़ोटो' },
    gpSentWith: { en: 'Sent out with serial {0}', hi: 'सीरियल {0} के साथ भेजा था' },
    gpSerialRet: { en: 'Serial on the returned part', hi: 'लौटे पुर्ज़े का सीरियल' },
    gpChargedF: { en: 'What they charged', hi: 'उन्होंने कितना लिया' },
    gpWhere: { en: 'Where it goes', hi: 'कहाँ जाएगा' },
    gpOnBus: { en: 'Back on {0}', hi: 'वापस {0} पर' },
    gpShelf: { en: 'On the shelf as a spare', hi: 'स्पेयर के रूप में शेल्फ़ पर' },
    gpMarkRec: { en: 'Mark as received', hi: 'वापस मिला दर्ज करें' },
    gpNeedSerial: { en: 'Type the serial on the part', hi: 'पुर्ज़े का सीरियल लिखें' },
    gpNeedWhere: { en: 'Choose where it goes', hi: 'कहाँ जाएगा चुनें' },
    gpMarked: { en: 'Marked as received', hi: 'वापस मिला दर्ज हुआ' },
    gpMismatchT: { en: 'The serial does not match', hi: 'सीरियल मेल नहीं खाता' },
    gpMismatchM: { en: 'Sent out: {0}. Came back: {1}.', hi: 'भेजा: {0}। लौटा: {1}।' },
    gpLookAgain: { en: 'Look again', hi: 'फिर देखें' },
    gpFlag: { en: 'Record it and flag it', hi: 'दर्ज करें और निशान लगाएँ' },
    gpAlready: { en: 'Received on {0} by {1}', hi: '{0} को {1} ने लिया' },
    gpPieces: { en: 'Tyres and batteries', hi: 'टायर और बैटरी' },
    gpPiecesN: { en: '{0} pieces', hi: '{0} पीस' },
    gpPiecesOne: { en: '1 piece', hi: '1 पीस' },
    gpFitRemove: { en: 'Fit, remove or send out', hi: 'लगाएँ, उतारें या भेजें' },
    gpStInService: { en: 'In service', hi: 'चालू' },
    gpStRemoved: { en: 'Removed', hi: 'उतारा गया' },
    gpStSentOut: { en: 'Sent out', hi: 'बाहर भेजा' },
    gpStRefurb: { en: 'Refurbished', hi: 'ठीक होकर आया' },
    gpStScrapped: { en: 'Scrapped', hi: 'कबाड़' },
    gpSearchP: { en: 'Search piece, serial or bus', hi: 'पीस, सीरियल या बस खोजें' },
    gpNoPieces: { en: 'No tyres or batteries recorded', hi: 'कोई टायर या बैटरी दर्ज नहीं' },
    gpFitA: { en: 'Fit a piece', hi: 'पीस लगाएँ' },
    gpState: { en: 'State', hi: 'हालत' },
    gpBus: { en: 'Bus', hi: 'बस' },
    gpPos: { en: 'Position', hi: 'जगह' },
    gpSince: { en: 'Since', hi: 'कब से' },
    gpWarranty: { en: 'Warranty', hi: 'वारंटी' },
    gpRemoveFrom: { en: 'Remove from {0}', hi: '{0} से उतारें' },
    gpRemoveQ: { en: 'Remove {0} from {1}?', hi: '{1} से {0} उतारें?' },
    gpRemoveMsg: { en: 'It goes on the shelf as removed.', hi: 'यह उतारे गए के रूप में शेल्फ़ पर जाएगा।' },
    gpFitOn: { en: 'Fit on a bus', hi: 'बस पर लगाएँ' },
    gpBackVendor: { en: 'Back from the vendor', hi: 'मिस्त्री से वापस' },
    gpNewTyre: { en: 'A new tyre, not on the list', hi: 'नया टायर, सूची में नहीं' },
    gpNewBattery: { en: 'A new battery, not on the list', hi: 'नई बैटरी, सूची में नहीं' },
    /* owner, 12 Dec: "remode tyre option bhi aana chahiye" - staff were typing RIMOD into the number */
    gpNewRemould: { en: 'A remould tyre, not on the list', hi: 'रिमोल्ड टायर, सूची में नहीं' },
    gpNumberOn: { en: 'Number on it', hi: 'उस पर लिखा नंबर' },
    gpNumberPh: { en: 'Type it as written on the piece', hi: 'पीस पर जैसा लिखा है वैसा लिखें' },
    gpCost: { en: 'Cost', hi: 'क़ीमत' },
    gpMonths: { en: 'months', hi: 'महीने' },
    gpFitIt: { en: 'Fit it', hi: 'लगाएँ' },
    gpNeedPiece: { en: 'Choose the piece', hi: 'पीस चुनें' },
    gpNeedNo: { en: 'Type the number on it', hi: 'उस पर लिखा नंबर लिखें' },
    gpNeedBus: { en: 'Choose the bus', hi: 'बस चुनें' },
    gpNeedPos: { en: 'Choose the position', hi: 'जगह चुनें' },
    /* owner, 12 Dec: "konsi date me gaadi me tyre lage" - the day the piece went on the bus, for pieces fitted before
       they were entered here */
    gpFitDate: { en: 'Fitted on', hi: 'किस तारीख को लगा' },
    gpFitDateFuture: { en: 'The date cannot be after today', hi: 'तारीख आज के बाद की नहीं हो सकती' },
    gpFitDateBad: { en: 'Choose the date it was fitted', hi: 'लगने की तारीख चुनें' },
    gpFitDateBefore: { en: 'This piece came off on {0}. Pick that day or later', hi: 'यह पीस {0} को उतरा था। वह दिन या उसके बाद चुनें' },
    gpFitDateTaken: { en: 'The piece there now went on on {0}. Pick that day or later', hi: 'अभी लगा पीस {0} को लगा था। वह दिन या उसके बाद चुनें' },
    gpTakenT: { en: '{0} on {1} has {2}', hi: '{1} पर {0} में {2} लगा है' },
    gpTakenM: { en: 'It comes off and goes on the shelf.', hi: 'वह उतरकर शेल्फ़ पर जाएगा।' },
    gpSwap: { en: 'Swap them', hi: 'बदल दें' },
    gpFitted: { en: 'Fitted on {0}', hi: '{0} पर लगाया' },
    /* Not in the owner's table (the build needed them): to be reviewed with it. */
    gpEngineNo: { en: 'Engine no.', hi: 'इंजन नं.' },
    gpChassisNo: { en: 'Chassis no.', hi: 'चेसिस नं.' },
    gpPartKv: { en: 'Part', hi: 'पुर्ज़ा' },
    gpSerialNo: { en: 'Serial no.', hi: 'सीरियल नं.' },
    gpRegKv: { en: 'Registration', hi: 'रजिस्ट्रेशन' },
    gpPieceL: { en: 'Piece', hi: 'पीस' },
    gpNoNumber: { en: 'no number', hi: 'नंबर नहीं' },
    gpWarrantyIn: { en: 'In warranty to {0}', hi: '{0} तक वारंटी में' },
    gpWarrantyEnded: { en: 'Warranty ended {0}', hi: '{0} को वारंटी खत्म' },
    gpNotRecorded: { en: 'Not recorded', hi: 'दर्ज नहीं' },
    gpRemove: { en: 'Remove', hi: 'उतारें' },
    gpBackTo: { en: 'Back', hi: 'पीछे' },
    gpChoose: { en: 'Choose', hi: 'चुनें' },
    gpSearchBus: { en: 'Search a bus', hi: 'बस खोजें' },
    gpFitPieceHead: { en: 'Piece', hi: 'पीस' },
    gpPosHead: { en: 'Position', hi: 'जगह' },
    gpRemoved: { en: 'Removed from the bus', hi: 'बस से उतारा' },
    gpSent: { en: 'Sent out', hi: 'बाहर भेजा' },
    gpNoOpenPass: { en: 'No open gate pass for this piece', hi: 'इस पीस का कोई खुला गेट पास नहीं' },
    gpSpare: { en: 'Spare', hi: 'स्पेयर' },
    gpBattery1: { en: 'Battery 1', hi: 'बैटरी 1' },
    gpBattery2: { en: 'Battery 2', hi: 'बैटरी 2' },
    gpOutLine: { en: '{0} at the vendor', hi: '{0} मिस्त्री के पास' },
    gpBillPhotoSlot: { en: 'Vendor\'s bill', hi: 'मिस्त्री का बिल' },
    gpPassPart: { en: 'Pass {0} · {1}', hi: 'पास {0} · {1}' },
    gpChanged: { en: 'This piece was changed on another phone. Look again.', hi: 'यह पीस दूसरे फ़ोन पर बदल गया। फिर देखें।' }
  };
  if (typeof W !== 'undefined') W.register(WORDS);
  function t(id, a) { return W.t(id, a); }

  /* The slip's print labels, English whatever the app language (D10). A fixed table, not W. The two copies' labels are
     print words only: kept in W they carried their English in the Hindi slot (gaps sweep, A12). */
  var PRINT_EN = {
    gpOffice: 'Office copy', gpVendorCopy: 'Vendor copy',
    gpKind: 'Gate pass', gpNo: 'No. {0}', gpRegKv: 'Registration', gpEngineNo: 'Engine no.', gpChassisNo: 'Chassis no.',
    gpPartKv: 'Part', gpSerialNo: 'Serial no.', gpVendor: 'Vendor', gpRemark: 'Remark', gpForJob: 'For job card',
    gpCharged: 'Vendor charged', gpIssuedBy: 'Issued by', gpReceivedBy: 'Received by', gpAuth: 'Auth. Sig'
  };
  var MON_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var APP_NAME = 'Garage Saathi';

  /* ===== Small helpers ======================================================================================== */

  var DAY = 86400000, CAP = 200, SEARCH_CAP = 50, OVERDUE = 14;
  var PASS_STORES = ['gatepasses', 'components', 'buses', 'jobcards', 'users', 'meta'];
  var PIECE_STORES = ['components', 'buses', 'gatepasses'];

  function esc(s) { return root.Kit.esc(s); }
  function K() { return root.Kit; }
  function str(v) { return typeof v === 'string' ? v : (v === null || v === undefined ? '' : String(v)); }
  function trim(v) { return str(v).replace(/\s+/g, ' ').replace(/^ | $/g, ''); }
  function isNum(n) { return typeof n === 'number' && isFinite(n); }
  function live(rows) { return (rows || []).filter(function (r) { return r && !r._deleted; }); }
  function byId(rows, id) { for (var i = 0; i < (rows || []).length; i++) if (rows[i] && !rows[i]._deleted && String(rows[i].id) === String(id)) return rows[i]; return null; }
  function regOf(buses, id) { var b = byId(buses, id); return b ? str(b.regNo || b.id) : (id ? str(id) : ''); }
  function nameOf(users, id) { var u = byId(users, id); return u ? str(u.name || u.id) : str(id); }
  function clone(x) { return x === null || x === undefined ? x : JSON.parse(JSON.stringify(x)); }
  function squash(s) { return str(s).toLowerCase().replace(/\s+/g, ''); }
  function normSerial(s) { return str(s).toUpperCase().replace(/[\s-]/g, ''); }
  function dm(ms) { return K().day(ms); }
  function dmy(ms) { return K().day(ms, true); }
  function ymd(ms) { var d = new Date(ms); return d.getFullYear() + '-' + (d.getMonth() < 9 ? '0' : '') + (d.getMonth() + 1) + '-' + (d.getDate() < 10 ? '0' : '') + d.getDate(); }
  function dayStart(ms) { var d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }
  /* 'yyyy-mm-dd' -> local midnight, or NaN */
  function parseDay(s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(s)); return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : NaN; }
  function dmyEn(ms) { var d = new Date(ms); return d.getDate() + ' ' + MON_EN[d.getMonth()] + ' ' + d.getFullYear(); }
  function mint(prefix, now) { return prefix + now.toString(36) + '-' + Math.floor(Math.random() * 1e9).toString(36); }
  function fill(s, a) { return s.replace(/\{(\d+)\}/g, function (m, k) { return a && a[k] !== undefined ? String(a[k]) : m; }); }
  function pendingIn(store, id) {
    var S = root.Sync;
    try { return !!(S && typeof S.pendingIds === 'function' && S.pendingIds(store).indexOf(String(id)) >= 0); } catch (e) { return false; }
  }

  /* ===== Passes: the rules ==================================================================================== */

  /* Whole days out, from v2/outside.js (which owns the arithmetic); null while the slip has no issue time, never 0. */
  function daysOut(p, now) {
    var O = root.Outside, d = O ? O.daysOut(p, now) : null;
    return isNum(d) ? Math.floor(d) : null;
  }
  function isOpen(p) { return p.status !== 'returned'; }
  /* green under 7 days, amber 7-13, red 14 and over (UI 7.1) */
  function ageTone(days) { return days >= OVERDUE ? 'red' : (days >= 7 ? 'amber' : 'green'); }

  function passHit(p, buses, q) {
    if (!q) return true;
    var hay = [p.vendorName, p.unitName, p.unitSerial, p.regNo || regOf(buses, p.busId), p.no].join(' ');
    return squash(hay).indexOf(q) >= 0;
  }

  /* The register: the four chip counts are over the whole store, the rows are the chosen chip and the search. Open
     first, oldest first; then returned, newest first (UX F10). */
  function passModel(passes, buses, now, view, query) {
    var all = live(passes), open = [], back = [], old = 0, recent = 0, cut = now - 30 * DAY, q = squash(query);
    all.forEach(function (p) {
      if (isOpen(p)) { open.push(p); var d = daysOut(p, now); if (d !== null && d >= OVERDUE) old++; }
      else { back.push(p); if ((p.returnedAt || 0) >= cut) recent++; }
    });
    open.sort(function (a, b) { return (a.issuedAt || 0) - (b.issuedAt || 0); });
    back.sort(function (a, b) { return (b.returnedAt || 0) - (a.returnedAt || 0); });
    var pick;
    if (view === 'old') pick = open.filter(function (p) { var d = daysOut(p, now); return d !== null && d >= OVERDUE; });
    else if (view === 'back') pick = back.filter(function (p) { return (p.returnedAt || 0) >= cut; });
    else if (view === 'all') pick = open.concat(back);
    else pick = open;
    return {
      rows: pick.filter(function (p) { return passHit(p, buses, q); }),
      counts: { vendor: open.length, old: old, back: recent, all: all.length }, total: all.length
    };
  }

  /* One pass as the slip says it: every value a plain string, ready for either language's labels. */
  function slipModel(p, cache, now) {
    var bus = byId(cache.buses, p.busId), card = p.jobId ? byId(cache.jobcards, p.jobId) : null, job = null;
    if (card) {
      var at = isNum(card.enterAt) ? card.enterAt : card.createdAt;
      job = { problem: str(card.problem), at: isNum(at) ? at : null };
    }
    return {
      id: p.id, no: str(p.no), at: p.issuedAt, garage: garageName(cache), reg: str(p.regNo || (bus && bus.regNo) || ''),
      engine: str(p.engineNo), chassis: str(p.chassisNo), part: str(p.unitName), serial: str(p.unitSerial),
      vendor: str(p.vendorName), remark: str(p.remark), job: job,
      charged: p.status === 'returned' && isNum(p.cost) ? p.cost : null,
      issuer: p.issuedBy ? nameOf(cache.users, p.issuedBy) : ''
    };
  }

  function garageName(cache) {
    var C = root.Cost, g = null;
    try { g = C && C.garageOf ? C.garageOf({ meta: cache.meta || [] }) : null; } catch (e) { g = null; }
    var n = g ? trim(g.biz || g.name || g.garageName || g.company) : '';
    return n || APP_NAME;
  }

  /* The slip, drawn with whichever labels it is given: the app language on screen (t), the fixed English table in print
     (L). `blank` is what an empty value draws: a dash on screen, nothing on paper (room to write). */
  function slipHtml(m, L, o) {
    o = o || {};
    var blank = o.blank === undefined ? '' : o.blank, fmtDate = o.date || dmyEn, rupee = o.rupee || function (n) { return '₹' + n; };
    function kv(label, value) { return '<dt>' + esc(label) + '</dt><dd>' + esc(value === '' || value === null ? blank : value) + '</dd>'; }
    var job = m.job ? (m.job.problem + (m.job.at !== null ? (m.job.problem ? ' · ' : '') + fmtDate(m.job.at) : '')) : blank;
    var rows = kv(L('gpRegKv'), m.reg) + kv(L('gpEngineNo'), m.engine) + kv(L('gpChassisNo'), m.chassis) +
      kv(L('gpPartKv'), m.part) + kv(L('gpSerialNo'), m.serial) + kv(L('gpVendor'), m.vendor) + kv(L('gpRemark'), m.remark) +
      kv(L('gpForJob'), job);
    if (o.charged && m.charged !== null) rows += kv(L('gpCharged'), rupee(m.charged));
    return '<div class="gp-slip"><div class="gp-top"><span class="gp-org">' + esc(m.garage) + '</span>' +
      '<span class="gp-no">' + esc(L('gpNo', [m.no]) + (isNum(m.at) ? ' · ' + fmtDate(m.at) : '')) + '</span></div>' +
      '<p class="gp-kind">' + esc(L('gpKind')) + '</p><dl class="gp-kv">' + rows + '</dl>' +
      '<div class="gp-sig"><div>' + esc(L('gpIssuedBy')) + '<span>' + esc(m.issuer) + '</span></div>' +
      '<div>' + esc(L('gpReceivedBy')) + '<span></span></div><div>' + esc(L('gpAuth')) + '<span></span></div></div></div>';
  }

  /* The two copies for the printer: office, then vendor, a dashed line between (passes.css). English, always. */
  function printHtml(m) {
    var L = function (id, a) { return fill(PRINT_EN[id], a); };
    function copy(label) { return '<div class="gp-copy"><p class="gp-copy-t">' + esc(label) + '</p>' + slipHtml(m, L, { date: dmyEn }) + '</div>'; }
    return copy(L('gpOffice')) + copy(L('gpVendorCopy'));
  }

  /* The write of an issue. Pure: rows in, the rows to put out. `o.existing` is the pass already written under this id
     (a second save updates it, never makes another). */
  function buildIssue(o) {
    var v = o.vals, vendor = trim(v.vendor), part = trim(v.part), now = o.now, me = o.me || {};
    if (!o.id || !o.no) return { ok: false, reason: 'draft' };
    if (vendor === '') return { ok: false, reason: 'vendor' };
    if (part === '') return { ok: false, reason: 'part' };
    if (!o.bus) return { ok: false, reason: 'bus' };
    var ex = o.existing && o.existing.status === 'returned' ? o.existing : null;
    if (ex) return { ok: true, pass: ex, replay: true, entries: [] };
    var base = o.existing || {};
    var pass = {
      id: o.id, no: o.no, status: 'out', vendorName: vendor, busId: o.bus.id,
      jobId: o.card ? o.card.id : (base.jobId || null), componentId: o.piece ? o.piece.id : null,
      regNo: str(o.bus.regNo), engineNo: str(o.bus.engine), chassisNo: str(o.bus.chassis),
      unitName: part, unitSerial: trim(v.serial), remark: trim(v.remark),
      issuedBy: base.issuedBy || me.id || '', issuedAt: base.issuedAt || now
    };
    var entries = [{ store: 'gatepasses', obj: pass }], piece = null, card = null;
    if (o.piece) {
      piece = clone(o.piece);
      if (!hasEntry(piece, o.hid)) {
        if (piece.state !== 'in-service' && piece.state !== 'removed') return { ok: false, reason: 'changed' };
        piece.state = 'sent-out';
        piece.history = (piece.history || []).concat([{ id: o.hid, type: 'send-out', at: now, busId: piece.busId || null,
          position: piece.position || '', vendor: vendor, passId: pass.id, note: pass.remark }]);
      }
      entries.push({ store: 'components', obj: piece });
    }
    if (o.card) {
      card = clone(o.card);
      card.gatePassNo = pass.no;
      card.gatePassId = pass.id;
      if (!card.externalVendor) card.externalVendor = vendor;
      entries.push({ store: 'jobcards', obj: card });
    }
    return { ok: true, pass: pass, piece: piece, card: card, entries: entries };
  }

  function hasEntry(piece, hid) {
    var h = (piece && piece.history) || [], i;
    for (i = 0; i < h.length; i++) if (h[i] && h[i].id === hid) return true;
    return false;
  }
  function lastSend(piece) {
    var h = (piece && piece.history) || [], i;
    for (i = h.length - 1; i >= 0; i--) if (h[i] && h[i].type === 'send-out') return h[i];
    return null;
  }

  /* The write of a return (v2 returnWrite). `o.mayCost` is outsideJob (D12): without it the cost stays null and the card
     is not touched, because the server refuses an externalCost from anyone else (contract 6.1). */
  function buildReturn(o) {
    var pass = o.pass ? clone(o.pass) : null, piece = o.piece ? clone(o.piece) : null, me = o.me || {}, now = o.now;
    var O = root.Outside;
    if (!o.hid) return { ok: false, reason: 'draft' };
    var replay = piece ? hasEntry(piece, o.hid) : false;
    if (pass && pass.status === 'returned' && !replay) return { ok: false, reason: 'returned', pass: pass };
    if (piece && !replay && piece.state !== 'sent-out') return { ok: false, reason: 'changed' };
    if (!pass && !piece) return { ok: false, reason: 'changed' };
    var serial = trim(o.serial), cost = o.mayCost ? money(o.cost) : null, entries = [], card = null;
    if (pass && !replay) {
      pass.status = 'returned';
      pass.returnedAt = now;
      pass.returnedBy = me.id || '';
      pass.returnSerial = serial;
      pass.serialMismatch = O ? O.mismatch(pass, serial) : false;      // the server derives its own
      pass.cost = cost;
      pass.returnRemark = trim(o.remark);
      pass.billPhoto = str(o.bill);
    }
    if (pass) entries.push({ store: 'gatepasses', obj: pass });
    if (piece && !replay) {
      var send = lastSend(piece), busId = piece.busId || (send && send.busId) || null;
      var back = o.where !== 'shelf' && !!busId;
      var entry = { id: o.hid, type: 'return', at: now, busId: busId, position: piece.position || (send && send.position) || '',
        vendor: pass ? pass.vendorName : (send && send.vendor) || '', note: trim(o.remark), passId: pass ? pass.id : null };
      if (!pass) { entry.cost = cost; entry.billPhoto = str(o.bill); }
      piece.state = back ? 'in-service' : 'refurbished';
      piece.busId = back ? busId : null;
      if (back) piece.position = entry.position;
      piece.refurbCount = (Number(piece.refurbCount) || 0) + 1;     // the server derives it from the return entries
      piece.history = (piece.history || []).concat([entry]);
    }
    if (piece) entries.push({ store: 'components', obj: piece });
    if (pass && pass.jobId && !replay && o.mayCost && o.card && cost !== null) {
      card = clone(o.card);
      var total = 0;
      (o.passes || []).forEach(function (x) {
        if (x && !x._deleted && x.jobId === pass.jobId && x.status === 'returned' && x.id !== pass.id && isNum(x.cost)) total += x.cost;
      });
      card.externalCost = total + cost;
      entries.push({ store: 'jobcards', obj: card });
    }
    return { ok: true, pass: pass, piece: piece, card: card, entries: entries, replay: replay, mismatch: pass ? !!pass.serialMismatch : false };
  }

  function money(v) {
    var s = trim(v);
    if (s === '') return null;                         // null, never 0, when nothing is known
    var n = Number(s);
    return isFinite(n) && n >= 0 ? n : null;
  }

  /* ===== Pieces: the rules ==================================================================================== */

  /* v2/screens/fuel.js POSITIONS, same labels and order for the kinds that have a list. */
  function positionsFor(kind) {
    if (kind === 'tyre') return ['FR', 'FL', 'RR-outer', 'RR-inner', 'RL-outer', 'RL-inner', 'Spare'];
    if (kind === 'battery') return ['Battery 1', 'Battery 2', 'Spare'];
    return null;
  }
  var STATES = ['in-service', 'removed', 'sent-out', 'refurbished', 'scrapped'];
  var STATE_WORD = { 'in-service': 'gpStInService', removed: 'gpStRemoved', 'sent-out': 'gpStSentOut', refurbished: 'gpStRefurb', scrapped: 'gpStScrapped' };
  var STATE_CHIP = { 'in-service': 'gpStInService', removed: 'gpStRemoved', 'sent-out': 'gpStSentOut', refurbished: 'gpStRefurb', scrapped: 'gpStScrapped' };

  function changedAt(c) {
    var h = c.history || [], at = 0, i;
    for (i = 0; i < h.length; i++) if (h[i] && isNum(h[i].at) && h[i].at > at) at = h[i].at;
    return at || (isNum(c.updatedAt) ? c.updatedAt : (isNum(c.installedAt) ? c.installedAt : 0));
  }

  function pieceModel(components, buses, state, query, partId) {
    var all = live(components), q = squash(query), counts = {}, rows = [];
    if (partId) all = all.filter(function (c) { return String(c.partId) === String(partId); });
    STATES.forEach(function (s) { counts[s] = 0; });
    all.forEach(function (c) { if (counts[c.state] !== undefined) counts[c.state]++; });
    all.forEach(function (c) {
      if (c.state !== state) return;
      var hay = [c.label, c.id, c.serial, c.kind, c.busId ? regOf(buses, c.busId) : '', c.position].join(' ');
      if (!q || squash(hay).indexOf(q) >= 0) rows.push(c);
    });
    rows.sort(function (a, b) { return changedAt(b) - changedAt(a); });
    return { rows: rows, counts: counts, total: all.length };
  }

  /* boughtAt plus warrantyMonths. A piece with no warranty recorded answers null: never "ended" (store.js:661). */
  function warrantyOf(c, now) {
    var months = Number(c.warrantyMonths), at = c.boughtAt;
    if (!(months > 0) || !isNum(at)) return null;
    var d = new Date(at);
    d.setMonth(d.getMonth() + Math.round(months));
    return { end: d.getTime(), active: d.getTime() >= now };
  }

  function pieceTitle(c) { return str(c.label || c.id) + ' · ' + (c.serial ? str(c.serial) : t('gpNoNumber')); }
  function busOfPiece(c, buses) {
    var id = c.busId, h = c.history || [], i;
    for (i = h.length - 1; i >= 0 && !id; i--) if (h[i] && h[i].busId) id = h[i].busId;
    var b = byId(buses, id);
    return b || (id ? { id: id, regNo: id } : null);
  }
  function openPassOf(c, passes) {
    var best = null;
    live(passes).forEach(function (p) {
      if (p.componentId === c.id && isOpen(p) && (!best || (p.issuedAt || 0) > (best.issuedAt || 0))) best = p;
    });
    return best;
  }

  /* life numbers for a piece made on fitting: the old app's COMP_KINDS, as v2 newPiece has them */
  var LIFE = { tyre: { name: 'Tyre', lifeKm: 60000, maxRefurb: 2, lifeMonths: 0 }, battery: { name: 'Battery', lifeKm: 0, maxRefurb: 2, lifeMonths: 36 } };

  function posLabel(name, pos) {
    if (!pos) return name;
    return String(pos).toLowerCase().indexOf(name.toLowerCase()) === 0 ? String(pos) : name + ' ' + pos;
  }

  function newPiece(kind, o, at, odo) {
    /* a remould tyre is a tyre, marked remould: true and named so, with the tyre's positions and life */
    var remould = kind === 'remould';
    if (remould) kind = 'tyre';
    var k = LIFE[kind];
    var rec = {
      id: 'cmp-' + at.toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36),
      kind: kind, label: posLabel(k.name, o.position), serial: trim(o.number), partId: null, partExtId: '',
      busId: o.busId, position: o.position, state: 'in-service', installedAt: at, installedOdo: odo,
      lifeKm: k.lifeKm, maxRefurb: k.maxRefurb, lifeMonths: k.lifeMonths, refurbCount: 0,
      cost: Number(o.cost) > 0 ? Math.round(Number(o.cost)) : 0,
      boughtAt: at, warrantyMonths: kind === 'battery' && Number(o.months) > 0 ? Math.round(Number(o.months)) : 0,
      history: [{ type: 'install', at: at, odo: odo, busId: o.busId, position: o.position, note: 'Fitted' }],
      createdAt: at, updatedAt: at
    };
    if (remould) { rec.remould = true; rec.label = posLabel('Remould tyre', o.position); rec.history[0].note = 'Fitted (remould)'; }
    return rec;
  }

  function busOdo(bus) { var n = bus ? Number(bus.odometer) : 0; return isFinite(n) && n > 0 ? Math.round(n) : 0; }

  /* Fit. `o.piece` is a shelf piece (removed or refurbished) or null with `o.newKind`; `o.taken` is the piece in that
     position on that bus that has to come off first. A fitting does not write `buses`: a tyre fit must not be a path that
     clobbers an odometer. */
  /* The moment a fitting is recorded at. Today (or no day): now. An earlier day (owner, 12 Dec: tyres fitted before they
     were entered): noon of that day, so it sorts inside its own day whatever the time zone. */
  function fitAt(day, now) {
    var d = parseDay(day);
    if (!isNum(d) || d >= dayStart(now)) return now;
    return d + 12 * 3600000;
  }
  /* The bus's km reading on the day of a back-dated fitting: the last diesel reading of that bus on or before that day.
     With none, the bus's reading now (what every fitting used before the date was asked). */
  function odoOn(bus, fills, at, now) {
    if (at >= dayStart(now)) return busOdo(bus);
    var end = dayStart(at) + 86400000, best = null;
    live(fills).forEach(function (f) {
      if (String(f.busId) !== String(bus.id) || !isNum(f.at) || f.at >= end || !(isNum(f.odometer) && f.odometer > 0)) return;
      if (!best || f.at > best.at) best = f;
    });
    return best ? Math.round(best.odometer) : busOdo(bus);
  }
  /* The last day a shelf piece (or the piece in the way) was moved: a fitting cannot be dated before it. */
  function lastMoved(c) {
    var h = (c && c.history) || [], at = 0;
    for (var i = 0; i < h.length; i++) if (h[i] && isNum(h[i].at) && h[i].at > at) at = h[i].at;
    if (!at && c && isNum(c.installedAt)) at = c.installedAt;
    return at;
  }

  function buildFit(o) {
    var now = o.now, at = fitAt(o.day, now), odo = odoOn(o.bus, o.fills, at, now), entries = [], rec;
    var logged = at === now ? null : now;
    if (o.taken) {
      if (o.taken.state !== 'in-service' || String(o.taken.busId) !== String(o.bus.id)) return { ok: false, reason: 'changed' };
      var off = clone(o.taken);
      off.state = 'removed'; off.busId = null;
      var offH = { type: 'remove', at: at, odo: odo, busId: o.taken.busId, position: o.taken.position };
      if (logged) offH.loggedAt = logged;
      off.history = (off.history || []).concat([offH]);
      off.updatedAt = now;
      entries.push({ store: 'components', obj: off });
    }
    if (o.piece) {
      if (o.piece.state !== 'removed' && o.piece.state !== 'refurbished') return { ok: false, reason: 'changed' };
      rec = clone(o.piece);
      rec.busId = o.bus.id; rec.position = o.position; rec.state = 'in-service'; rec.installedAt = at; rec.installedOdo = odo;
      var inH = { type: 'install', at: at, odo: odo, busId: o.bus.id, position: o.position };
      if (logged) inH.loggedAt = logged;
      rec.history = (rec.history || []).concat([inH]);
      rec.updatedAt = now;
    } else {
      rec = newPiece(o.newKind, { number: o.number, busId: o.bus.id, position: o.position, cost: o.cost, months: o.months }, at, odo);
      if (logged) { rec.history[0].loggedAt = logged; rec.createdAt = now; rec.updatedAt = now; }
    }
    entries.push({ store: 'components', obj: rec });
    return { ok: true, piece: rec, entries: entries };
  }

  function buildRemove(o) {
    if (!o.piece || o.piece.state !== 'in-service') return { ok: false, reason: 'changed' };
    var c = clone(o.piece);
    var h = { type: 'remove', at: o.now, odo: busOdo(o.bus), busId: c.busId, position: c.position };
    c.state = 'removed'; c.busId = null;
    c.history = (c.history || []).concat([h]);
    return { ok: true, piece: c, entries: [{ store: 'components', obj: c }] };
  }

  /* ===== Reading and writing ================================================================================== */

  function cacheOf(ctx) {
    return { gatepasses: ctx.rows('gatepasses'), components: ctx.rows('components'), buses: ctx.rows('buses'), jobcards: ctx.rows('jobcards'),
      users: ctx.rows('users'), meta: ctx.rows('meta') };
  }

  /* A fresh read of one row, from IndexedDB when it is there (two phones: last write wins on the whole row), else from the
     copy this phone holds. */
  function fresh(ctx, store, id) {
    var D = root.DB;
    if (id === null || id === undefined || id === '') return Promise.resolve(null);
    if (D && typeof D.get === 'function') return Promise.resolve(D.get(store, id)).then(function (r) { return r && !r._deleted ? r : null; });
    return Promise.resolve(byId(ctx.rows(store), id));
  }

  /* One save is one transaction when the database offers it (v2 does); else one put after another, in order. */
  function commit(ctx, entries) {
    var D = root.DB, stores = [];
    entries.forEach(function (e) { if (stores.indexOf(e.store) < 0) stores.push(e.store); });
    var done = function () { refreshAll(); return ctx.load(stores).then(function () { ctx.redraw(); }, function () {}); };
    if (D && typeof D.putMany === 'function') return Promise.resolve(D.putMany(entries)).then(done);
    var chain = Promise.resolve();
    entries.forEach(function (e) { chain = chain.then(function () { return ctx.write(e.store, e.obj); }); });
    return chain.then(function () { refreshAll(); });
  }

  /* The sheets open under another redraw their lists when a write lands (a register behind a closed piece sheet), but
     never under a press (kit.js afterPress). */
  var refreshers = [];
  function refreshAll() {
    refreshers.slice().forEach(function (f) { K().afterPress(function () { try { f(); } catch (e) { /* a sheet that has gone */ } }); });
  }
  function track(fn) { refreshers.push(fn); return function () { var i = refreshers.indexOf(fn); if (i >= 0) refreshers.splice(i, 1); }; }

  function offline() { return typeof root.navigator !== 'undefined' && root.navigator && root.navigator.onLine === false; }

  /* the flow the sheets call; exported so a node test runs the real thing against a fake database */
  function issueFlow(ctx, st) {
    var bus = st.bus, now = ctx.now();
    return Promise.all([fresh(ctx, 'gatepasses', st.id), st.piece ? fresh(ctx, 'components', st.piece.id) : null,
      st.card ? fresh(ctx, 'jobcards', st.card.id) : null]).then(function (r) {
      if (st.piece && !r[1]) return { ok: false, reason: 'changed' };
      if (st.card && !r[2]) return { ok: false, reason: 'changed' };
      var res = buildIssue({ id: st.id, no: st.no, hid: st.hid, vals: st.vals, bus: bus, card: r[2], piece: r[1], existing: r[0], me: ctx.user, now: now });
      if (!res.ok || !res.entries.length) return res;
      return commit(ctx, res.entries).then(function () { return res; });
    });
  }

  function returnFlow(ctx, st) {
    var pid = st.pass ? st.pass.id : null, cid = st.piece ? st.piece.id : (st.pass && st.pass.componentId) || null;
    return Promise.all([fresh(ctx, 'gatepasses', pid), fresh(ctx, 'components', cid)]).then(function (r) {
      var pass = r[0], piece = r[1];
      if (pid && !pass) return { ok: false, reason: 'changed' };
      var jobId = pass && pass.jobId;
      return Promise.all([jobId && ctx.can('outsideJob') ? fresh(ctx, 'jobcards', jobId) : null,
        root.DB && typeof root.DB.all === 'function' ? Promise.resolve(root.DB.all('gatepasses')) : Promise.resolve(ctx.rows('gatepasses'))]).then(function (x) {
        var res = buildReturn({ pass: pass, piece: piece, card: x[0], passes: x[1], serial: st.serial, cost: st.cost, bill: st.photo,
          remark: st.remark, where: st.where, hid: st.hid, me: ctx.user, mayCost: ctx.can('outsideJob'), now: ctx.now() });
        if (!res.ok) return res;
        return commit(ctx, res.entries).then(function () {
          if (/^data:/i.test(str(st.photo)) && res.pass && root.Sync && typeof root.Sync.queuePhoto === 'function' && !res.replay) {
            root.Sync.queuePhoto('gatepasses', res.pass.id, 'billPhoto', st.photo);
          }
          return res;
        });
      });
    });
  }

  function fitFlow(ctx, st) {
    return Promise.all([fresh(ctx, 'buses', st.busId), st.pieceId ? fresh(ctx, 'components', st.pieceId) : null,
      st.takenId ? fresh(ctx, 'components', st.takenId) : null]).then(function (r) {
      if (!r[0] || (st.pieceId && !r[1]) || (st.takenId && !r[2])) return { ok: false, reason: 'changed' };
      var res = buildFit({ bus: r[0], piece: r[1], newKind: st.newKind, number: st.number, cost: st.cost, months: st.months,
        position: st.position, taken: r[2], now: ctx.now(), day: st.day, fills: ctx.rows('fuel') });
      if (!res.ok) return res;
      return commit(ctx, res.entries).then(function () { return res; });
    });
  }

  function removeFlow(ctx, pieceId) {
    return fresh(ctx, 'components', pieceId).then(function (c) {
      return fresh(ctx, 'buses', c && c.busId).then(function (bus) {
        var res = buildRemove({ piece: c, bus: bus, now: ctx.now() });
        if (!res.ok) return res;
        return commit(ctx, res.entries).then(function () { return res; });
      });
    });
  }

  /* ===== Sheet plumbing ======================================================================================= */

  function denied() {
    return { title: t('shNoOpen'), detent: 'medium', body: K().empty({ icon: 'lock', title: t('shNoOpen'), sub: t('shAsk') }) };
  }
  function heading(text) { return '<div class="k-section"><h2 class="k-section-t">' + esc(text) + '</h2></div>'; }
  function wrapSub(html) { return '<div class="gp-wrap">' + html + '</div>'; }
  function moreBtn(act, n) { return '<button type="button" class="k-btn k-btn-plain n4-more" data-act="' + act + '">' + esc(t('shMore', [n])) + '</button>'; }
  function mutedRow(text) { return K().group({ rows: [K().row({ title: { html: '<span class="k-muted">' + esc(text) + '</span>' } })] }); }
  /* While the first copy of the data is arriving (app.js ctx.arriving): what to say of it, '' once it is here. A pass or a
     piece that is not in the register may only not have come, so nothing is called empty and nothing is counted. */
  function arriving(ctx, redraw) { return ctx.arriving ? ctx.arriving(redraw) : ''; }
  function setSub(el, text) { var s = el.querySelector('.k-sheet-sub'); if (s) s.textContent = text; }
  function swap(h, ctx, name, args) { h.close(); setTimeout(function () { ctx.open(name, args); }, 300); }

  /* a button's label while its write runs ("Saving"), and back */
  function setBusy(b, on, label) {
    if (!b) return;
    var s = b.querySelector('span');
    if (on) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
    if (s) s.textContent = on ? t('shSaving') : label;
  }
  function setFoot(el, act, ok, reason) {
    var b = el.querySelector('[data-act="' + act + '"]'), hint = el.querySelector('.k-hint');
    if (b) { if (ok) b.removeAttribute('aria-disabled'); else b.setAttribute('aria-disabled', 'true'); }
    if (hint) { hint.hidden = ok; hint.textContent = ok ? '' : reason; }
  }

  /* A choice made inside the sheet, in place of its body: a list (with a search when it is long), and "Back". c.items()
     makes the list out of the stores as they are, and wireChooser hands back what draws it: under a letter typed, and once
     more when the first copy of them is here. */
  function chooserHtml(c) {
    return K().group({ rows: [K().row({ act: 'gpChoiceBack', title: { html: '<span class="gp-tint">' + esc(t('gpBackTo')) + '</span>' } })] }) + '<div class="sh-gap"></div>' +
      (c.search ? K().search({ id: 'gp-cq', placeholder: c.search }) : '') + '<div class="gp-clist"></div>';
  }
  function chooserList(c, coming) {
    var q = squash(c.q), hits = c.items().filter(function (it) { return !q || squash(it.title + ' ' + (it.sub || '')).indexOf(q) >= 0; });
    var rows = hits.slice(0, SEARCH_CAP).map(function (it) { return K().row({ act: 'gpChoice', args: String(it.id), title: it.title, sub: it.sub }); });
    return rows.length ? K().group({ rows: rows }) : coming ? K().skeleton(2) : mutedRow(t('shNothing', [c.q || '']));
  }
  function wireChooser(h, st, ctx, redraw) {
    var el = h.el;
    function fill() {
      var list = st.choose && el.querySelector('.gp-clist');
      if (list) list.innerHTML = chooserList(st.choose, arriving(ctx, fill));
    }
    K().on(el, 'gpChoice', function (b) {
      var c = st.choose, it = c && c.items().filter(function (x) { return String(x.id) === String(b.args); })[0];
      st.choose = null;
      if (it) c.done(it);
      redraw();
    });
    K().on(el, 'gpChoiceBack', function () { st.choose = null; redraw(); });
    el.addEventListener('input', function (ev) {
      if (!st.choose || !ev.target || ev.target.id !== 'gp-cq') return;
      st.choose.q = ev.target.value;
      fill();
    });
    return fill;
  }

  /* v2/screens/jobs.js-style bus list for the choosers */
  function busItems(buses) {
    return live(buses).filter(function (b) { return !b.archived; })
      .map(function (b) { return { id: b.id, title: str(b.regNo || b.id), sub: str(b.model || '') }; })
      .sort(function (a, b) { return a.title < b.title ? -1 : (a.title > b.title ? 1 : 0); });
  }

  /* loading: a skeleton only if the stores are not there 150 ms after open, a retry row if the read failed */
  function loader(h, ctx, stores, draw, state) {
    var timer = setTimeout(function () { if (!state.ready) h.update(K().skeleton(3)); }, 150);
    var run = function () {
      state.failed = false;
      return Promise.resolve(ctx.load(stores)).then(function () { state.ready = true; }, function () { state.ready = true; state.failed = true; })
        .then(function () { clearTimeout(timer); draw(); });
    };
    return run;
  }

  /* ===== passes: the register ================================================================================= */

  function passesBody(st, ctx, cache) {
    var now = ctx.now(), m = passModel(cache.gatepasses, cache.buses, now, st.view, st.q), k = K(), coming = arriving(ctx, st.draw);
    var n = coming ? {} : m.counts;
    var items = [{ id: 'vendor', label: t('gpAtVendor'), count: n.vendor }, { id: 'old', label: t('gpOld'), count: n.old },
      { id: 'back', label: t('gpBackChip'), count: n.back }, { id: 'all', label: t('gpAll'), count: n.all }];
    if (!m.total && coming) return k.skeleton(4);
    if (!m.total) return k.empty({ icon: 'truck', title: t('gpNone') });
    return '<div class="n4-chiprow">' + k.chips({ id: 'gpView', on: st.view, items: items }) + '</div>' +
      k.search({ id: 'gp-q', placeholder: t('gpSearch') }) + '<div class="gp-list">' + passRowsHtml(st, m, now, cache, coming) + '</div>' +
      (st.failed ? '<p class="k-foot gp-red">' + esc(t('shRefresh', [''])) + '</p>' : '');
  }

  function passRowsHtml(st, m, now, cache, coming) {
    var k = K(), shown = m.rows.slice(0, st.shown);
    if (!m.rows.length && coming) return k.skeleton(3);
    if (!m.rows.length) {
      return mutedRow(st.q ? t('shNothing', [st.q]) : t(st.view === 'old' ? 'gpNoneOld' : (st.view === 'back' ? 'gpNoneBack' : 'gpNoneVendor')));
    }
    var rows = shown.map(function (p) {
      var reg = str(p.regNo || regOf(cache.buses, p.busId)), o = { act: 'gpOpen', args: String(p.id), chevron: true,
        title: str(p.unitName) + (reg ? ' · ' + reg : ''), sub: t('gpRowSub', [str(p.vendorName), str(p.no)]) };
      if (isOpen(p)) {
        var d = daysOut(p, now);
        if (d !== null) o.badge = k.badge(d === 0 ? t('gpToday') : t('gpDaysOut', [d]), ageTone(d));
      } else if (isNum(p.returnedAt)) o.right = t('gpBackOn', [dm(p.returnedAt)]);
      return k.row(o);
    });
    return wrapSub(k.group({ rows: rows })) + (m.rows.length > shown.length ? moreBtn('gpMore', m.rows.length - shown.length) : '');
  }

  function passesSpec(args, ctx) {
    if (!ctx.can('gatePass')) return denied();
    var st = { view: 'vendor', q: '', shown: CAP, ready: false, failed: false, draw: function () { if (drawn) drawn(); } }, off, drawn = null;
    function sub() { return arriving(ctx, st.draw) || t('gpAtVendorN', [passModel(ctx.rows('gatepasses'), ctx.rows('buses'), ctx.now(), 'vendor', '').counts.vendor]); }
    return {
      name: 'passes', title: t('gpPasses'), sub: sub(), detent: 'large',
      body: '',
      onOpen: function (h) {
        var el = h.el, ready = function () { return PASS_STORES.every(function (n) { return root.S && root.S.cache ? root.S.cache[n] !== undefined : true; }); };
        var draw = function () {
          var q = el.querySelector('#gp-q'), had = q === document.activeElement;
          h.update(st.failed && !ctx.rows('gatepasses').length ? K().error({ title: t('shCouldNot', [t('gpPasses')]), act: 'gpRetry' }) : passesBody(st, ctx, cacheOf(ctx)));
          setSub(el, sub());
          q = el.querySelector('#gp-q');
          if (q) { q.value = st.q; if (had) q.focus(); }
        };
        drawn = draw;
        var run = loader(h, ctx, PASS_STORES, draw, st);
        if (ready()) { st.ready = true; draw(); }
        run();
        off = track(draw);
        K().on(el, 'gpView', function (b) { st.view = String(b.args); st.shown = CAP; draw(); });
        K().on(el, 'gpMore', function () { st.shown += CAP; draw(); });
        K().on(el, 'gpRetry', function () { run(); });
        K().on(el, 'gpOpen', function (b) { ctx.open('pass', { id: String(b.args) }, b); });
        el.addEventListener('input', function (ev) {
          if (!ev.target || ev.target.id !== 'gp-q') return;
          st.q = ev.target.value; st.shown = CAP;
          var list = el.querySelector('.gp-list');
          if (list) list.innerHTML = passRowsHtml(st, passModel(ctx.rows('gatepasses'), ctx.rows('buses'), ctx.now(), st.view, st.q), ctx.now(), cacheOf(ctx), arriving(ctx, st.draw));
        });
      },
      onClose: function () { if (off) off(); }
    };
  }

  /* ===== passNew: issue ======================================================================================= */

  function knownVendors(cache) {
    var seen = {}, out = [];
    live(cache.gatepasses).forEach(function (p) { add(p.vendorName); });
    live(cache.jobcards).forEach(function (c) { add(c.externalVendor); });
    function add(n) { n = trim(n); if (n && !seen[n.toLowerCase()]) { seen[n.toLowerCase()] = 1; out.push(n); } }
    return out.sort();
  }

  function fromBusBlock(bus) {
    function line(label, value) {
      return '<div class="fl-line"><span>' + esc(label) + '</span><span class="fl-qty' + (value ? '' : ' gp-dim') + '">' + esc(value || t('gpNotOnReg')) + '</span></div>';
    }
    return '<section class="fl-block"><p class="fl-block-t">' + esc(t('gpFromBus')) + '</p>' +
      line(t('gpReg'), bus ? str(bus.regNo) : '') + line(t('gpEngine'), bus ? str(bus.engine) : '') + line(t('gpChassis'), bus ? str(bus.chassis) : '') + '</section>';
  }

  function issueBody(st, cache) {
    var k = K(), vendors = knownVendors(cache);
    var piece = st.piece ? pieceTitle(st.piece) : t('gpNoPiece');
    return fromBusBlock(st.bus) + '<div class="sh-gap"></div>' +
      '<datalist id="gp-vendors">' + vendors.map(function (v) { return '<option value="' + esc(v) + '">'; }).join('') + '</datalist>' +
      k.group({ rows: [
        k.field({ id: 'gp-vendor', label: t('gpVendor'), stack: true, list: 'gp-vendors', value: st.vals.vendor }),
        k.field({ id: 'gp-part', label: t('gpPart'), stack: true, placeholder: t('gpPartPh'), value: st.vals.part }),
        k.field({ id: 'gp-serial', label: t('gpSerial'), stack: true, autocap: 'characters', value: st.vals.serial })] }) +
      '<div class="sh-gap"></div>' +
      k.group({ rows: [k.row({ act: 'gpPickPiece', title: t('gpPiece'), right: piece, chevron: true })] }) +
      '<div class="sh-gap"></div>' + heading(t('gpRemark')) +
      '<div class="k-group"><textarea class="me-text" id="gp-remark" rows="3" placeholder="' + esc(t('gpRemarkPh')) + '">' + esc(st.vals.remark) + '</textarea></div>';
  }

  function issueReason(st) {
    if (!trim(st.vals.vendor)) return t('gpNeedVendor');
    if (!trim(st.vals.part)) return t('gpNeedPart');
    return '';
  }

  /* The sheet shows the slip in the same panel once the pass is made. */
  function slipSheetBody(p, ctx) {
    var cache = cacheOf(ctx), m = slipModel(p, cache, ctx.now());
    var L = function (id, a) { return t(id, a); };
    var out = '';
    if (pendingIn('gatepasses', p.id)) out += '<p class="gp-pending">' + K().badge(t('gpNotSent'), 'grey') + '</p>';
    out += slipHtml(m, L, { blank: '—', date: dmy, charged: ctx.can('outsideJob'), rupee: function (n) { return '₹' + n; } });
    if (p.status === 'returned') {
      var rows = [K().row({ title: t('gpBackOnDate'), right: isNum(p.returnedAt) ? dmy(p.returnedAt) : '' }),
        K().row({ title: t('gpReceivedBy'), right: p.returnedBy ? nameOf(cache.users, p.returnedBy) : '' })];
      var bad = !!p.serialMismatch;
      rows.push(K().row({ title: t('gpSerialBack'), right: { html: '<span class="' + (bad ? 'gp-bad' : '') + '">' + esc(str(p.returnSerial)) + '</span>' },
        badge: bad ? K().badge(t('gpNoMatch'), 'red') : '' }));
      if (p.billPhoto) rows.push(K().row({ act: 'gpBill', title: t('gpBillPhoto'), chevron: true, icon: { name: 'camera', tone: 'grey' } }));
      out += '<div class="sh-gap"></div>' + K().group({ rows: rows });
    }
    return out;
  }

  function passSubHtml(p, now) {
    var k = K(), html;
    if (isOpen(p)) { var d = daysOut(p, now); html = k.badge(d === null ? t('gpAtVendor') : t('gpOutDays', [d]), d === null ? 'grey' : ageTone(d)); }
    else html = k.badge(t('gpBack'), 'green');
    if (pendingIn('gatepasses', p.id)) html += ' ' + k.badge(t('gpNotSent'), 'grey');
    return { html: html };
  }

  function passActions(p, ctx) {
    var k = K(), acts = [k.button({ label: t('gpPrint'), kind: 'secondary', icon: 'print', act: 'gpPrint', control: 'pass-print' })];
    if (isOpen(p) && ctx.can('gatePass')) acts.push(k.button({ label: t('gpReceived'), kind: 'primary', act: 'gpReceive', control: 'pass-back' }));
    return acts;
  }

  function passNewSpec(args, ctx) {
    if (!ctx.can('gatePass')) return denied();
    args = args || {};
    var cache = cacheOf(ctx), now = ctx.now(), O = root.Outside, k = K();
    var card = args.jobId ? byId(cache.jobcards, args.jobId) : null;
    var piece = args.pieceId ? byId(cache.components, args.pieceId) : null;
    var bus = card ? byId(cache.buses, card.busId) : (piece ? busOfPiece(piece, cache.buses) : null);
    var id = mint('gp-', now), hid = mint('h-', now);
    var st = { id: id, no: O ? O.passNo(id, now) : id, hid: hid, bus: bus, card: card, piece: piece, choose: null, working: false,
      vals: { vendor: card ? str(card.externalVendor) : '', part: piece ? str(piece.label) : '', serial: piece ? str(piece.serial) : '', remark: '' } };
    if (piece && !trim(st.vals.part)) st.vals.part = '';
    return {
      name: 'passNew', title: t('gpTitle', [st.no]), sub: bus ? str(bus.regNo) : undefined, detent: 'large',
      body: issueBody(st, cache),
      actions: [k.button({ label: t('gpIssue'), kind: 'primary', act: 'gpIssue', disabled: true, control: 'pass-issue', hint: issueReason(st) })],
      onOpen: function (h) {
        var el = h.el;
        var foot = function () { var r = issueReason(st); setFoot(el, 'gpIssue', !r && !st.working, r); };
        var draw = function () {
          h.update(st.choose ? chooserHtml(st.choose) : issueBody(st, cacheOf(ctx)));
          if (st.choose) fill();
          foot();
        };
        ctx.load(PASS_STORES).then(draw, function () {});
        var fill = wireChooser(h, st, ctx, draw);
        el.addEventListener('input', function (ev) {
          var i = ev.target && ev.target.id;
          if (i === 'gp-vendor') st.vals.vendor = ev.target.value;
          else if (i === 'gp-part') st.vals.part = ev.target.value;
          else if (i === 'gp-serial') st.vals.serial = ev.target.value;
          else if (i === 'gp-remark') st.vals.remark = ev.target.value;
          else return;
          foot();
        });
        K().on(el, 'gpPickPiece', function () {
          var items = function () {
            var out = [{ id: '', title: t('gpNoPiece') }];
            live(cacheOf(ctx).components).forEach(function (c) {
              if (st.bus && String(c.busId) === String(st.bus.id) && c.state === 'in-service') out.push({ id: c.id, title: pieceTitle(c), sub: str(c.position) });
            });
            return out;
          };
          st.choose = { items: items, q: '', done: function (it) {
            var c = it.id ? byId(cacheOf(ctx).components, it.id) : null;
            st.piece = c;
            if (c) { st.vals.part = st.vals.part || str(c.label); st.vals.serial = st.vals.serial || str(c.serial); }
          } };
          draw();
        });
        K().on(el, 'gpIssue', function (b) {
          if (st.working) return;
          var r = issueReason(st);
          if (r) { k.shake(b); return; }
          st.working = true; setBusy(b, true);
          issueFlow(ctx, st).then(function (res) {
            st.working = false;
            if (!res.ok) { setBusy(b, false, t('gpIssue')); k.toast(t('shNotSaved')); return; }
            k.toast(offline() ? t('shSavedPhone') : t('gpIssued'));
            /* The slip is its own sheet: this one is dirty (the kit cannot be told it is clean), so its X would ask
               "Discard this?" over a pass that is already written. */
            swap(h, ctx, 'pass', { id: res.pass.id });
          }, function () { st.working = false; setBusy(b, false, t('gpIssue')); k.toast(t('shNotSaved')); });
        });
      }
    };
  }

  /* ===== pass: the slip ======================================================================================= */

  function passSpec(args, ctx) {
    if (!ctx.can('gatePass')) return denied();
    var id = args && (args.id || args.passId), p = byId(ctx.rows('gatepasses'), id), k = K();
    if (!p) return { title: t('gpPasses'), detent: 'medium', body: k.empty({ icon: 'truck', title: t('gpNone') }) };
    var off;
    return {
      name: 'pass', title: t('gpTitle', [str(p.no)]), sub: passSubHtml(p, ctx.now()), detent: 'large',
      body: slipSheetBody(p, ctx), actions: passActions(p, ctx),
      onOpen: function (h) {
        var el = h.el;
        var again = function () {
          var q = byId(ctx.rows('gatepasses'), id);
          if (!q) return;
          h.update(slipSheetBody(q, ctx));
          var sub = el.querySelector('.k-sheet-sub');
          if (sub) sub.innerHTML = passSubHtml(q, ctx.now()).html;
          /* returned on another phone: "Received back" is gone on this draw */
          if (!isOpen(q)) { var b = el.querySelector('[data-act="gpReceive"]'); if (b) b.parentNode.removeChild(b); }
        };
        ctx.load(PASS_STORES).then(again, again);
        off = track(again);
        K().on(el, 'gpPrint', function () { var q = byId(ctx.rows('gatepasses'), id) || p; printSlip(slipModel(q, cacheOf(ctx), ctx.now())); });
        K().on(el, 'gpReceive', function () { swap(h, ctx, 'passBack', { passId: id }); });
        K().on(el, 'gpBill', function () {
          var q = byId(ctx.rows('gatepasses'), id) || p;
          if (q.billPhoto) h.update('<div class="ct-bill-photo"><img class="ct-bill-img" alt="" src="' + esc(q.billPhoto) + '"></div>' + '<div class="sh-gap"></div>' +
            K().group({ rows: [K().row({ act: 'gpBillBack', title: { html: '<span class="gp-tint">' + esc(t('gpBackTo')) + '</span>' } })] }));
        });
        K().on(el, 'gpBillBack', again);
      },
      onClose: function () { if (off) off(); }
    };
  }

  /* ===== print ================================================================================================ */

  function printSlip(m) {
    var d = root.document;
    if (!d || !d.body) return;
    var host = d.createElement('div'), done = false;
    host.className = 'gp-print';
    host.innerHTML = printHtml(m);
    d.body.appendChild(host);
    function clean() {
      if (done) return;
      done = true;
      if (host.parentNode) host.parentNode.removeChild(host);
      if (typeof root.removeEventListener === 'function') root.removeEventListener('afterprint', clean);
    }
    if (typeof root.addEventListener === 'function') root.addEventListener('afterprint', clean);
    setTimeout(clean, 60000);
    if (typeof root.print === 'function') root.print(); else clean();
  }

  /* ===== passBack: received back ============================================================================== */

  function shrink(file, max) {
    return new Promise(function (res) {
      var url = root.URL.createObjectURL(file), img = new root.Image();
      img.onload = function () {
        var f = Math.min(1, max / Math.max(img.width, img.height)), c = root.document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * f));
        c.height = Math.max(1, Math.round(img.height * f));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        root.URL.revokeObjectURL(url);
        res(c.toDataURL('image/jpeg', 0.7));
      };
      img.onerror = function () { root.URL.revokeObjectURL(url); res(''); };
      img.src = url;
    });
  }

  function backReason(st) {
    if (st.pass && trim(st.pass.unitSerial) && !trim(st.serial)) return t('gpNeedSerial');
    if (st.piece && !st.where) return t('gpNeedWhere');
    return '';
  }

  function backBody(st, ctx, cache) {
    var k = K(), out = '';
    var sent = st.pass ? trim(st.pass.unitSerial) : '';
    if (sent) out += '<p class="sh-fact">' + esc(t('gpSentWith', [sent])) + '</p>';
    out += k.group({ rows: [k.field({ id: 'gp-serial-back', label: t('gpSerialRet'), stack: true, autocap: 'characters', value: st.serial })] }) + '<div class="sh-gap"></div>';
    out += '<label class="ct-slot' + (st.photo ? ' ct-slot-has' : '') + '">' +
      (st.photo ? '<img class="ct-slot-img" alt="" src="' + esc(st.photo) + '">' : root.Icon('camera', 28) + '<span class="ct-slot-t">' + esc(t('gpBillPhotoSlot')) + '</span>') +
      '<input class="k-vh" id="gp-bill-photo" type="file" accept="image/*" capture="environment"></label>';
    if (ctx.can('outsideJob')) {
      out += '<div class="sh-gap"></div>' + k.group({ rows: [k.field({ id: 'gp-cost', label: t('gpChargedF'), inputmode: 'numeric', unit: '₹', value: st.cost })] });
    }
    out += '<div class="sh-gap"></div>' + heading(t('gpRemark')) +
      '<div class="k-group"><textarea class="me-text" id="gp-back-remark" rows="3">' + esc(st.remark) + '</textarea></div>';
    if (st.piece) {
      var items = [];
      if (st.busId) items.push({ id: 'back', label: t('gpOnBus', [regOf(cache.buses, st.busId)]) });
      items.push({ id: 'shelf', label: t('gpShelf') });
      out += '<div class="sh-gap"></div>' + heading(t('gpWhere')) + k.chips({ id: 'gpWhere', on: st.where, items: items });
    }
    return out;
  }

  function alreadyBody(p, ctx) {
    var cache = cacheOf(ctx);
    return '<div class="fl-callout fl-callout-ok">' + esc(t('gpAlready', [isNum(p.returnedAt) ? dmy(p.returnedAt) : '', p.returnedBy ? nameOf(cache.users, p.returnedBy) : ''])) + '</div>';
  }

  function passBackSpec(args, ctx) {
    if (!ctx.can('gatePass')) return denied();
    args = args || {};
    var cache = cacheOf(ctx), k = K(), pass = args.passId ? byId(cache.gatepasses, args.passId) : null;
    var piece = args.pieceId ? byId(cache.components, args.pieceId) : (pass && pass.componentId ? byId(cache.components, pass.componentId) : null);
    if (!pass && piece) pass = openPassOf(piece, cache.gatepasses);
    if (!pass && !piece) return { title: t('gpReceived'), detent: 'medium', body: k.empty({ icon: 'truck', title: t('gpNoOpenPass') }) };
    var send = lastSend(piece), busId = piece ? (piece.busId || (send && send.busId) || null) : null;
    var st = { pass: pass, piece: piece, busId: busId, hid: mint('h-', ctx.now()), serial: '', cost: '', remark: '', photo: '', where: '', working: false };
    var done = pass && pass.status === 'returned';
    return {
      name: 'passBack', title: t('gpReceived'), sub: pass ? t('gpPassPart', [str(pass.no), str(pass.unitName)]) : pieceTitle(piece), detent: 'large',
      body: done ? alreadyBody(pass, ctx) : backBody(st, ctx, cache),
      actions: done ? undefined : [k.button({ label: t('gpMarkRec'), kind: 'primary', act: 'gpMark', disabled: true, control: 'pass-back-save', hint: backReason(st) })],
      onOpen: function (h) {
        if (done) return;
        var el = h.el;
        var foot = function () { var r = backReason(st); setFoot(el, 'gpMark', !r && !st.working, r); };
        var draw = function () { h.update(backBody(st, ctx, cacheOf(ctx))); foot(); };
        foot();
        el.addEventListener('input', function (ev) {
          var i = ev.target && ev.target.id;
          if (i === 'gp-serial-back') st.serial = ev.target.value;
          else if (i === 'gp-cost') st.cost = ev.target.value;
          else if (i === 'gp-back-remark') st.remark = ev.target.value;
          else return;
          foot();
        });
        el.addEventListener('change', function (ev) {
          if (!ev.target || ev.target.id !== 'gp-bill-photo') return;
          var file = ev.target.files && ev.target.files[0];
          if (!file) return;
          shrink(file, 900).then(function (data) { if (data) { st.photo = data; k.afterPress(draw); } });
        });
        K().on(el, 'gpWhere', function (b) { st.where = String(b.args); foot(); });
        K().on(el, 'gpMark', function (b) {
          if (st.working) return;
          var r = backReason(st);
          if (r) { k.shake(b); return; }
          var go = function () {
            st.working = true; setBusy(b, true);
            returnFlow(ctx, st).then(function (res) {
              st.working = false;
              if (res.ok) { k.toast(offline() ? t('shSavedPhone') : t('gpMarked')); h.close(); return; }
              if (res.reason === 'returned' && res.pass) {
                /* returned on another phone while this sheet was open */
                h.update(alreadyBody(res.pass, ctx));
                var act = el.querySelector('.k-sheet-act'); if (act) act.parentNode.removeChild(act);
                return;
              }
              setBusy(b, false, t('gpMarkRec'));
              k.toast(res.reason === 'changed' ? t('gpChanged') : t('shNotSaved'));
            }, function () { st.working = false; setBusy(b, false, t('gpMarkRec')); k.toast(t('shNotSaved')); });
          };
          if (st.pass && root.Outside && root.Outside.mismatch(st.pass, st.serial)) {
            k.dialog({ title: t('gpMismatchT'), body: t('gpMismatchM', [str(st.pass.unitSerial), trim(st.serial)]), cancel: t('gpLookAgain'), ok: t('gpFlag'), danger: true })
              .then(function (yes) { if (yes) go(); });
          } else go();
        });
      }
    };
  }

  /* ===== pieces: the register ================================================================================= */

  function piecesBody(st, ctx, cache) {
    var k = K(), now = ctx.now(), m = pieceModel(cache.components, cache.buses, st.state, st.q, st.partId), coming = arriving(ctx, st.draw);
    if (!m.total && coming) return k.skeleton(4);
    if (!m.total) return k.empty({ icon: 'tyre', title: t('gpNoPieces') });
    var items = STATES.map(function (s) { return { id: s, label: t(STATE_CHIP[s]), count: coming ? undefined : m.counts[s] }; });
    return '<div class="n4-chiprow">' + k.chips({ id: 'gpState', on: st.state, items: items }) + '</div>' +
      k.search({ id: 'gp-q', placeholder: t('gpSearchP') }) + '<div class="gp-list">' + pieceRowsHtml(st, m, now, cache, coming) + '</div>' +
      (st.failed ? '<p class="k-foot gp-red">' + esc(t('shRefresh', [''])) + '</p>' : '');
  }

  function pieceRowsHtml(st, m, now, cache, coming) {
    var k = K();
    if (!m.rows.length && coming) return k.skeleton(3);
    if (!m.rows.length) return mutedRow(st.q ? t('shNothing', [st.q]) : t(STATE_WORD[st.state]));
    var shown = m.rows.slice(0, st.shown);
    var rows = shown.map(function (c) {
      var reg = c.busId ? regOf(cache.buses, c.busId) : '', at = changedAt(c);
      var sub = c.state === 'in-service' ? [reg, str(c.position)].filter(function (x) { return !!x; }).join(' · ') : t(STATE_WORD[c.state] || 'gpStRemoved');
      return k.row({ act: 'gpOpenPiece', args: String(c.id), chevron: true, icon: { name: c.kind === 'battery' ? 'power' : 'tyre', tone: 'grey' },
        title: pieceTitle(c), sub: sub, right: at ? k.ago(at, now) : '' });
    });
    return wrapSub(k.group({ rows: rows })) + (m.rows.length > shown.length ? moreBtn('gpMore', m.rows.length - shown.length) : '');
  }

  function piecesSpec(args, ctx) {
    if (!ctx.can('manageComponents')) return denied();
    var st = { state: 'in-service', q: '', shown: CAP, partId: args && args.partId ? String(args.partId) : '', ready: false, failed: false, draw: function () { if (drawn) drawn(); } }, off, drawn = null, k = K();
    function sub() {
      var n = pieceModel(ctx.rows('components'), ctx.rows('buses'), 'in-service', '', st.partId).total;
      return arriving(ctx, st.draw) || (n === 1 ? t('gpPiecesOne') : t('gpPiecesN', [n]));
    }
    return {
      name: 'pieces', title: t('gpPieces'), sub: sub(), detent: 'large', body: '',
      actions: [k.button({ label: t('gpFitA'), kind: 'primary', act: 'gpFitNew', control: 'pieces-fit' })],
      onOpen: function (h) {
        var el = h.el;
        var draw = function () {
          var q = el.querySelector('#gp-q'), had = q === document.activeElement;
          h.update(st.failed && !ctx.rows('components').length ? k.error({ title: t('shCouldNot', [t('gpPieces')]), act: 'gpRetry' }) : piecesBody(st, ctx, cacheOf(ctx)));
          setSub(el, sub());
          q = el.querySelector('#gp-q');
          if (q) { q.value = st.q; if (had) q.focus(); }
        };
        drawn = draw;
        var run = loader(h, ctx, PIECE_STORES, draw, st);
        if (!root.S || !root.S.cache || PIECE_STORES.every(function (s) { return root.S.cache[s] !== undefined; })) { st.ready = true; draw(); }
        run();
        off = track(draw);
        K().on(el, 'gpState', function (b) { st.state = String(b.args); st.shown = CAP; draw(); });
        K().on(el, 'gpMore', function () { st.shown += CAP; draw(); });
        K().on(el, 'gpRetry', function () { run(); });
        K().on(el, 'gpOpenPiece', function (b) { ctx.open('gpPiece', { id: String(b.args) }, b); });
        K().on(el, 'gpFitNew', function () { swap(h, ctx, 'gpFit', {}); });
        el.addEventListener('input', function (ev) {
          if (!ev.target || ev.target.id !== 'gp-q') return;
          st.q = ev.target.value; st.shown = CAP;
          var list = el.querySelector('.gp-list');
          if (list) list.innerHTML = pieceRowsHtml(st, pieceModel(ctx.rows('components'), ctx.rows('buses'), st.state, st.q, st.partId), ctx.now(), cacheOf(ctx), arriving(ctx, st.draw));
        });
      },
      onClose: function () { if (off) off(); }
    };
  }

  /* ===== gpPiece: one piece =================================================================================== */

  function pieceBody(c, ctx) {
    var k = K(), cache = cacheOf(ctx), now = ctx.now(), reg = c.busId ? regOf(cache.buses, c.busId) : '';
    var w = warrantyOf(c, now), warn;
    if (!w) warn = { html: '<span class="k-muted">' + esc(t('gpNotRecorded')) + '</span>' };
    else if (w.active) warn = { html: '<span class="gp-green">' + esc(t('gpWarrantyIn', [dmy(w.end)])) + '</span>' };
    else warn = t('gpWarrantyEnded', [dmy(w.end)]);
    var at = changedAt(c);
    var facts = [k.row({ title: t('gpState'), right: t(STATE_WORD[c.state] || 'gpStRemoved') }),
      k.row({ title: t('gpBus'), right: reg || '–' }), k.row({ title: t('gpPos'), right: str(c.position) || '–' }),
      k.row({ title: t('gpSince'), right: at ? dmy(at) : '–' }), k.row({ title: t('gpWarranty'), right: warn })];
    var acts = [];
    if (c.state === 'in-service') {
      acts.push(k.row({ act: 'gpRemove', title: { html: '<span class="fl-danger">' + esc(t('gpRemoveFrom', [reg || str(c.busId)])) + '</span>' }, icon: { name: 'close', tone: 'red' } }));
      acts.push(k.row({ act: 'gpSend', title: t('gpSendRepair'), icon: { name: 'truck', tone: 'grey' }, chevron: true }));
    } else if (c.state === 'removed' || c.state === 'refurbished') {
      acts.push(k.row({ act: 'gpFitThis', title: t('gpFitOn'), icon: { name: 'bus', tone: 'grey' }, chevron: true }));
      acts.push(k.row({ act: 'gpSend', title: t('gpSendRepair'), icon: { name: 'truck', tone: 'grey' }, chevron: true }));
    } else if (c.state === 'sent-out') {
      acts.push(k.row({ act: 'gpBackV', title: t('gpBackVendor'), icon: { name: 'check-circle', tone: 'green' }, chevron: true }));
    }
    return (pendingIn('components', c.id) ? '<p class="gp-pending">' + k.badge(t('gpNotSent'), 'grey') + '</p>' : '') +
      k.group({ rows: facts }) + (acts.length ? '<div class="sh-gap"></div>' + k.group({ rows: acts }) : '');
  }

  function gpPieceSpec(args, ctx) {
    if (!ctx.can('manageComponents')) return denied();
    var id = args && args.id, c = byId(ctx.rows('components'), id), k = K();
    if (!c) return { title: t('gpPieces'), detent: 'medium', body: k.empty({ icon: 'tyre', title: t('gpNoPieces') }) };
    return {
      name: 'gpPiece', title: pieceTitle(c), sub: c.serial ? str(c.serial) : undefined, detent: 'large', body: pieceBody(c, ctx),
      onOpen: function (h) {
        var el = h.el, cur = function () { return byId(ctx.rows('components'), id) || c; };
        var again = function () { var q = byId(ctx.rows('components'), id); if (q) h.update(pieceBody(q, ctx)); };
        ctx.load(PIECE_STORES).then(again, again);
        K().on(el, 'gpSend', function () { swap(h, ctx, 'passNew', { pieceId: id }); });
        K().on(el, 'gpFitThis', function () { swap(h, ctx, 'gpFit', { pieceId: id }); });
        K().on(el, 'gpBackV', function () {
          var open = openPassOf(cur(), ctx.rows('gatepasses'));
          swap(h, ctx, 'passBack', open ? { passId: open.id } : { pieceId: id });
        });
        K().on(el, 'gpRemove', function () {
          var q = cur(), reg = q.busId ? regOf(ctx.rows('buses'), q.busId) : '', ser = q.serial ? str(q.serial) : pieceTitle(q);
          k.dialog({ title: t('gpRemoveQ', [ser, reg]), body: t('gpRemoveMsg'), ok: t('gpRemove'), danger: true }).then(function (yes) {
            if (!yes) return;
            removeFlow(ctx, id).then(function (res) {
              if (!res.ok) { k.toast(res.reason === 'changed' ? t('gpChanged') : t('shNotSaved')); again(); return; }
              k.toast(offline() ? t('shSavedPhone') : t('gpRemoved'));
              again();
            }, function () { k.toast(t('shNotSaved')); });
          });
        });
      }
    };
  }

  /* ===== gpFit: fit one ======================================================================================= */

  function fitKind(st, cache) {
    if (st.newKind) return st.newKind === 'remould' ? 'tyre' : st.newKind;
    var c = st.pieceId ? byId(cache.components, st.pieceId) : null;
    return c ? (c.kind || 'other') : '';
  }

  function fitReason(st, cache, now) {
    if (!st.pieceId && !st.newKind) return t('gpNeedPiece');
    if (st.newKind && !trim(st.number)) return t('gpNeedNo');
    if (!st.busId) return t('gpNeedBus');
    if (!trim(st.position)) return t('gpNeedPos');
    var d = parseDay(st.day);
    if (!isNum(d) || d < new Date(2000, 0, 1).getTime()) return t('gpFitDateBad');
    if (isNum(now) && d > dayStart(now)) return t('gpFitDateFuture');
    var piece = st.pieceId ? byId(cache.components, st.pieceId) : null, moved = lastMoved(piece);
    if (moved && d < dayStart(moved)) return t('gpFitDateBefore', [dm(moved)]);
    return '';
  }

  function fitBody(st, cache) {
    var k = K(), kind = fitKind(st, cache), out = '';
    var piece = st.newKind ? t(st.newKind === 'tyre' ? 'gpNewTyre' : (st.newKind === 'remould' ? 'gpNewRemould' : 'gpNewBattery')) : (st.pieceId && byId(cache.components, st.pieceId) ? pieceTitle(byId(cache.components, st.pieceId)) : '');
    out += k.group({ rows: [k.row({ act: 'gpPickFitPiece', title: t('gpFitPieceHead'), right: piece || t('gpChoose'), chevron: true })] });
    if (st.newKind) {
      var rows = [k.field({ id: 'gp-number', label: t('gpNumberOn'), stack: true, autocap: 'characters', value: st.number, placeholder: t('gpNumberPh') }),
        k.field({ id: 'gp-fcost', label: t('gpCost'), inputmode: 'numeric', unit: '₹', value: st.cost })];
      if (st.newKind === 'battery') rows.push(k.field({ id: 'gp-months', label: t('gpWarranty'), inputmode: 'numeric', unit: t('gpMonths'), value: st.months }));
      out += '<div class="sh-gap"></div>' + k.group({ rows: rows });
    }
    var bus = st.busId ? byId(cache.buses, st.busId) : null;
    out += '<div class="sh-gap"></div>' + k.group({ rows: [k.row({ act: 'gpPickBus', title: t('gpBus'), right: bus ? str(bus.regNo || bus.id) : t('gpChoose'), chevron: true }),
      k.field({ id: 'gp-fday', label: t('gpFitDate'), type: 'date', value: st.day })] });
    if (kind) {
      var list = positionsFor(kind);
      out += '<div class="sh-gap"></div>';
      if (list) {
        out += heading(t('gpPosHead')) +
          k.chips({ id: 'gpPosition', on: st.position, items: list.map(function (p) { return { id: p, label: posWord(p) }; }) });
      } else {
        out += k.group({ rows: [k.field({ id: 'gp-position', label: t('gpPosHead'), stack: true, value: st.position })] });
      }
    }
    return out;
  }
  function posWord(p) { return p === 'Spare' ? t('gpSpare') : (p === 'Battery 1' ? t('gpBattery1') : (p === 'Battery 2' ? t('gpBattery2') : p)); }

  function gpFitSpec(args, ctx) {
    if (!ctx.can('manageComponents')) return denied();
    args = args || {};
    var cache0 = cacheOf(ctx), k = K();
    var st = { pieceId: args.pieceId && byId(cache0.components, args.pieceId) ? String(args.pieceId) : '', newKind: '', number: '', cost: '', months: '',
      busId: '', position: '', day: ymd(ctx.now()), choose: null, working: false };
    return {
      name: 'gpFit', title: t('gpFitA'), detent: 'large',
      body: fitBody(st, cache0),
      actions: [k.button({ label: t('gpFitIt'), kind: 'primary', act: 'gpFitSave', disabled: true, control: 'pieces-fit-save', hint: fitReason(st, cache0, ctx.now()) })],
      onOpen: function (h) {
        var el = h.el;
        var foot = function () { var r = fitReason(st, cacheOf(ctx), ctx.now()); setFoot(el, 'gpFitSave', !r && !st.working, r); };
        /* the date input: no day after today in the browser's own picker either */
        var capDay = function () { var i = el.querySelector('#gp-fday'); if (i) i.setAttribute('max', ymd(ctx.now())); };
        var draw = function () { h.update(st.choose ? chooserHtml(st.choose) : fitBody(st, cacheOf(ctx))); if (st.choose) fill(); capDay(); foot(); };
        capDay();
        ctx.load(PIECE_STORES).then(draw, function () {});
        /* diesel readings date a back-dated fitting's km; a role that cannot read them fits with the bus's reading now */
        Promise.resolve().then(function () { return ctx.load(['fuel']); }).then(function () {}, function () {});
        var fill = wireChooser(h, st, ctx, draw);
        el.addEventListener('input', function (ev) {
          var i = ev.target && ev.target.id;
          if (i === 'gp-number') st.number = ev.target.value;
          else if (i === 'gp-fcost') st.cost = ev.target.value;
          else if (i === 'gp-months') st.months = ev.target.value;
          else if (i === 'gp-position') st.position = ev.target.value;
          else if (i === 'gp-fday') st.day = ev.target.value;
          else return;
          foot();
        });
        K().on(el, 'gpPosition', function (b) { st.position = String(b.args); foot(); });
        K().on(el, 'gpPickFitPiece', function () {
          var items = function () {
            return live(cacheOf(ctx).components).filter(function (c) { return c.state === 'removed' || c.state === 'refurbished'; })
              .sort(function (a, b) { return changedAt(b) - changedAt(a); })
              .map(function (c) { return { id: c.id, title: pieceTitle(c), sub: str(c.kind) }; })
              .concat([{ id: 'new-tyre', title: t('gpNewTyre') }, { id: 'new-remould', title: t('gpNewRemould') }, { id: 'new-battery', title: t('gpNewBattery') }]);
          };
          st.choose = { items: items, q: '', search: items().length > 12 ? t('gpSearchP') : '', done: function (it) {
            var before = fitKind(st, cacheOf(ctx));
            if (it.id === 'new-tyre' || it.id === 'new-remould' || it.id === 'new-battery') { st.newKind = it.id.slice(4); st.pieceId = ''; }
            else { st.pieceId = String(it.id); st.newKind = ''; }
            if (fitKind(st, cacheOf(ctx)) !== before) st.position = '';
          } };
          draw();
        });
        K().on(el, 'gpPickBus', function () {
          st.choose = { items: function () { return busItems(cacheOf(ctx).buses); }, q: '', search: t('gpSearchBus'), done: function (it) { st.busId = String(it.id); } };
          draw();
        });
        K().on(el, 'gpFitSave', function (b) {
          if (st.working) return;
          var cache = cacheOf(ctx), r = fitReason(st, cache, ctx.now());
          if (r) { k.shake(b); return; }
          var kind = fitKind(st, cache), bus = byId(cache.buses, st.busId), reg = bus ? str(bus.regNo || bus.id) : '';
          var taken = null;
          live(cache.components).forEach(function (c) {
            if (c.state === 'in-service' && String(c.busId) === String(st.busId) && (c.kind || 'other') === kind &&
              trim(c.position).toLowerCase() === trim(st.position).toLowerCase() && String(c.id) !== String(st.pieceId)) taken = c;
          });
          var go = function (takenId) {
            st.working = true; setBusy(b, true);
            st.takenId = takenId || '';
            fitFlow(ctx, st).then(function (res) {
              st.working = false;
              if (res.ok) { k.toast(offline() ? t('shSavedPhone') : t('gpFitted', [reg])); h.close(); return; }
              setBusy(b, false, t('gpFitIt'));
              k.toast(res.reason === 'changed' ? t('gpChanged') : t('shNotSaved'));
            }, function () { st.working = false; setBusy(b, false, t('gpFitIt')); k.toast(t('shNotSaved')); });
          };
          /* the piece in the way comes off on the fitting's day: not before it went on */
          if (taken && parseDay(st.day) < dayStart(lastMoved(taken))) {
            k.shake(b); k.toast(t('gpFitDateTaken', [dm(lastMoved(taken))])); return;
          }
          if (taken) {
            k.dialog({ title: t('gpTakenT', [posWord(st.position), reg, str(taken.serial || taken.label || taken.id)]), body: t('gpTakenM'), cancel: t('cancel'), ok: t('gpSwap') })
              .then(function (yes) { if (yes) go(taken.id); });
          } else go('');
        });
      }
    };
  }

  /* ===== Registration ========================================================================================= */

  
  function register() {
    if (typeof App === 'undefined') return;
    App.defineSheet('passes', passesSpec, { gatePass: { id: 'passes-list', where: 'sheet:passes' } });
    App.defineSheet('passNew', passNewSpec, { gatePass: { id: 'pass-issue', where: 'sheet:passNew' } });
    App.defineSheet('pass', passSpec, { gatePass: { id: 'pass-print', where: 'sheet:pass' } });
    App.defineSheet('passBack', passBackSpec, { gatePass: { id: 'pass-back-save', where: 'sheet:passBack' } });
    App.defineSheet('pieces', piecesSpec, { manageComponents: { id: 'pieces-fit', where: 'sheet:pieces' } });
    App.defineSheet('gpPiece', gpPieceSpec, { manageComponents: { id: 'piece-actions', where: 'sheet:gpPiece' } });
    App.defineSheet('gpFit', gpFitSpec, { manageComponents: { id: 'pieces-fit-save', where: 'sheet:gpFit' } });

    var passesRow = function (order) {
      return { cap: 'gatePass', sheet: 'passes', title: function () { return t('gpPasses'); }, icon: 'truck', order: order,
        right: function (ctx) {
          var n = passModel(ctx.rows('gatepasses'), ctx.rows('buses'), ctx.now(), 'vendor', '').counts.vendor;
          return n && !arriving(ctx) ? String(n) : null;
        } };
    };
    var piecesRow = function (order) { return { cap: 'manageComponents', sheet: 'pieces', title: function () { return t('gpPieces'); }, icon: 'tyre', order: order }; };
    App.slot('yardAway', passesRow(10));
    App.slot('counterMore', passesRow(30));
    App.slot('tonightFoot', passesRow(20));
    App.slot('fuelFoot', piecesRow(10));
    App.slot('counterMore', piecesRow(20));
    App.slot('tonightFoot', piecesRow(10));
    App.slot('partActions', { cap: 'manageComponents', sheet: 'pieces', icon: 'tyre', order: 10,
      title: function () { return t('gpFitRemove'); }, args: function (ctx, part) { return { partId: part && part.id !== undefined ? String(part.id) : '' }; } });
    /* the host (the job sheet) draws this only for outsideJob holders on an open card too: the title says no otherwise */
    App.slot('jobActions', { cap: 'gatePass', sheet: 'passNew', icon: 'truck', order: 10,
      title: function (ctx, card) {
        var done = card && (card.status === 'done' || card.status === 'verified');
        return ctx.can('outsideJob') && card && !done ? t('gpSendOut') : null;
      },
      args: function (ctx, card) { return { jobId: card && card.id !== undefined ? String(card.id) : '' }; } });
  }
  register();

  var api = {
    WORDS: WORDS, passModel: passModel, pieceModel: pieceModel, ageTone: ageTone, daysOut: daysOut, warrantyOf: warrantyOf,
    slipModel: slipModel, slipHtml: slipHtml, printHtml: printHtml, buildIssue: buildIssue, buildReturn: buildReturn,
    buildFit: buildFit, buildRemove: buildRemove, positionsFor: positionsFor, issueFlow: issueFlow, returnFlow: returnFlow,
    fitFlow: fitFlow, removeFlow: removeFlow, passesBody: passesBody, piecesBody: piecesBody, pieceBody: pieceBody, issueBody: issueBody,
    backBody: backBody, fitBody: fitBody, fitReason: fitReason, printSlip: printSlip, _refreshers: refreshers
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
