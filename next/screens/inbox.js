/* Saathi Next -- Inbox: what needs the owner's (or the supervisor's) decision. Plain script, ES5; global NextInbox.
 * Styles: next/screens/owner.css. Test: test_next_owner.js.
 * Spec: saathi-next-ui.md 7.3.2, ux.md "Owner", saathi-next-juice.md (decision 18: no Dismiss); the look is
 * docs/v2/plan/juice/owner.html (Inbox).
 *
 * THE RULE IS v2's ATTENTION, MOVED INTO A MODULE (ui.md 7.3.2 "that rule moves into the shared inbox module"):
 * v2/screens/attention.js index(), KINDS, the twelve row builders and compare(). Same kinds, same capability per kind
 * checked BEFORE the query, same declared stores (a builder that reads an undeclared store throws: that is what makes
 * a kind's declaration more than a comment), same identity rules (a gate check you ran, a card you closed yourself,
 * are never in your queue), same four bands and the same comparator (band, then the band's own basis, then id).
 * A kind whose stores are not all read is not built at all: a count drawn off a gap is the lie that file is about.
 *
 *   NextInbox.index(cache, role, now, meId)  -> { rows, unranked, away, counts, skipped }   (v2 Attention.index, and put away)
 *   NextInbox.rows(cache, role, now, meId, coming)  -> the rows in the order the list draws them: ranked, then unranked
 *   NextInbox.stores(role)                   -> the stores a role's held kinds read (v2 Attention.stores)
 * `meId` defaults to the signed-in user (S.user), because the frame's tab badge calls rows(cache, role, now). `coming`
 * is true while the first copy of the records is arriving (app.js ctx.arriving): the kinds marked `whole` are not built
 * then.
 *
 * THE FOUR INSURANCE KINDS (spec insurance-tracker-next-ui.md 4.13, 11.5): claim, insurance, quietClaim, notClaim. WHICH items there are is
 * Insure.attentionItems, ClaimRules.attentionItems / quietItems / suggestItems, the very rules v2's Attention calls through
 * Policy and Claim; nothing of them is restated here (no window, no day count). This file words, bands and ranks them as v2
 * does. `band` is a function of the item where v2's is: a late claim is band 1, a lapsed policy band 1.
 *   NextInbox.openItem(ctx, item, el)   what a press on a row opens; the Inbox and Today's three rows both call it
 *
 * WHAT IS DIFFERENT FROM ATTENTION, ON PURPOSE. The list is flat, as Juice draws it and ux.md says ("one list, worst
 * first"), with the four chips; ui.md's per-kind group headers would put the bands in a different order from the
 * ranking and so contradict "worst first". Dismiss is not built (juice.md decision 18: it needs a server rule).
 *
 * A ROW PUT AWAY FOR 7 DAYS (saathi-next-follow-up-ui.md section 2) is a row of `meta` whose key is `away:` and the row's
 * id. index() takes such a row out before anything is counted and hands it back as `away`. It comes back by itself when
 * the 7 days are over or a number of its matter is larger than it was (`was`, on the row). Only a row with a `was` can be
 * put away: a gate check and a driver's report have none, so no record can hide them. */
var NextInbox = (function (root) {
  'use strict';

  W.register({
    n4CAll: { en: 'All', hi: 'सब' },
    n4CSafety: { en: 'Safety', hi: 'सुरक्षा' },
    n4CMoney: { en: 'Money', hi: 'पैसा' },
    n4CPapers: { en: 'Papers', hi: 'कागज़ात' },
    n4CWaiting: { en: 'Waiting', hi: 'इंतज़ार' },
    n4CSignOff: { en: 'Sign-off', hi: 'साइन-ऑफ़' },
    n4IWaitingN: { en: '{0} waiting', hi: '{0} इंतज़ार में' },
    n4IUpdated: { en: '{0} waiting · updated {1}', hi: '{0} इंतज़ार में · {1} अपडेट हुआ' },
    n4ISearch: { en: 'Search', hi: 'खोजें' },
    n4ISearchAsk: { en: 'Search, or ask about the business', hi: 'खोजें, या कारोबार के बारे में पूछें' },
    n4IEmpty: { en: 'Nothing needs you', hi: 'आपके लिए कुछ नहीं है' },
    n4IChecked: { en: 'Checked {0}', hi: '{0} जाँचा गया' },
    n4INothingUnder: { en: 'Nothing under {0}.', hi: '{0} में कुछ नहीं है।' },
    n4IMore: { en: '{0} shown. {1} more. Use the filters above.', hi: '{0} दिख रहे हैं। {1} और हैं। ऊपर के फ़िल्टर इस्तेमाल करें।' },
    n4IUnranked: { en: 'Could not be ranked ({0})', hi: 'क्रम तय नहीं हो सका ({0})' },
    n4INoTime: { en: 'no time recorded', hi: 'समय दर्ज नहीं' },
    n4ILoadFail: { en: 'Could not load the inbox', hi: 'इनबॉक्स नहीं खुला' },
    n4IHours: { en: '{0}h', hi: '{0} घं' },
    n4IDaysShort: { en: '{0}d', hi: '{0} दि' },
    n4ILeft: { en: '{0}d left', hi: '{0} दिन बाकी' },
    n4IOver: { en: '{0}d over', hi: '{0} दिन ऊपर' },
    n4ISeatsShort: { en: '{0} empty', hi: '{0} खाली' },
    n4IDay: { en: '{0} day', hi: '{0} दिन' },
    n4IDays: { en: '{0} days', hi: '{0} दिन' },
    n4IGateWaits: { en: 'Waits for go or hold.', hi: 'जाने या रोकने के फ़ैसले का इंतज़ार।' },
    n4IGateFail: { en: '{0} failed the check. Waits for go or hold.', hi: '{0} चेक में फ़ेल। जाने या रोकने के फ़ैसले का इंतज़ार।' },
    n4IUnsafe: { en: '{0}. Reported {1} ago, no job card yet.', hi: '{0}। {1} पहले बताया गया, जॉब कार्ड अभी नहीं।' },
    n4IUnsafeToday: { en: '{0}. Reported today, no job card yet.', hi: '{0}। आज बताया गया, जॉब कार्ड अभी नहीं।' },
    n4IStockN: { en: '{0} missing', hi: '{0} कम' },
    n4IStockWhy: { en: 'The shelf count on {0} was {1} under the book. Nobody has explained it.', hi: '{0} की शेल्फ़ गिनती किताब से {1} कम थी। किसी ने वजह नहीं बताई।' },
    n4IPilfer: { en: 'parts off the book', hi: 'बिना एंट्री के पुर्ज़े' },
    n4IPilferWhy: { en: '{0} issues with no card in 30 days, against a team average of {1}.', hi: '30 दिन में बिना कार्ड के {0} पुर्ज़े, टीम का औसत {1}।' },
    n4IChallanN: { en: '{0} unpaid challans', hi: '{0} बिना भरे चालान' },
    n4IChallanOne: { en: '1 unpaid challan', hi: '1 बिना भरा चालान' },
    n4IChallanWhy: { en: 'Oldest is from {0}. Checked {1} ago.', hi: 'सबसे पुराना {0} का है। {1} पहले जाँचा गया।' },
    n4IChallanOnly: { en: 'Checked {0} ago.', hi: '{0} पहले जाँचा गया।' },
    n4IPaperIn: { en: '{0} expires in {1}.', hi: '{0} {1} में खत्म होगा।' },
    n4IPaperGone: { en: '{0} expired {1} ago.', hi: '{0} {1} पहले खत्म हो गया।' },
    n4ISecond: { en: '{0}. Closed {1} ago by {2}. Needs a second signature.', hi: '{0}। {1} पहले {2} ने बंद किया। दूसरे दस्तख़त चाहिए।' },
    n4IBreakN: { en: '{0} breakdowns', hi: '{0} ब्रेकडाउन' },
    n4IBreakWhy: { en: '{0} breakdowns in 30 days: {1}. The fleet average is {2}.', hi: '30 दिन में {0} ब्रेकडाउन: {1}। बेड़े का औसत {2} है।' },
    n4IBreakWhyN: { en: '{0} breakdowns in 30 days: {1}.', hi: '30 दिन में {0} ब्रेकडाउन: {1}।' },
    n4INoDriver: { en: 'No driver tonight', hi: 'आज रात ड्राइवर नहीं' },
    n4INoConductor: { en: 'No conductor tonight', hi: 'आज रात कंडक्टर नहीं' },
    n4INoCrew: { en: 'No crew tonight', hi: 'आज रात क्रू नहीं' },
    n4ISeatWhy: { en: '{0}. Picked to run tonight, {1} still empty.', hi: '{0}। आज रात चलने के लिए चुनी गई, {1} अभी खाली।' },
    n4ISeats1: { en: '1 seat', hi: '1 सीट' },
    n4ISeats2: { en: '2 seats', hi: '2 सीट' },
    n4IOutside: { en: 'At {0}. Out {1} days, the limit is {2}.', hi: '{0} के पास। {1} दिन से बाहर, सीमा {2} है।' },
    n4IOldBill: { en: 'Bill of {0}. Unpaid for {1} days.', hi: '{0} का बिल। {1} दिन से बकाया।' },
    n4IBillNoName: { en: 'A supplier bill', hi: 'सप्लायर का बिल' },
    n4ILicence: { en: 'Licence', hi: 'लाइसेंस' },
    n4IPolice: { en: 'Police verification', hi: 'पुलिस वेरिफ़िकेशन' },
    n4IMedical: { en: 'Medical', hi: 'मेडिकल' }
  });

  /* The hazri row's words (crew-hazri-ui.md 14.1). Here and not in the sheets: node loads this file without them. The night
     itself is named with hzNightOf, which hazriui.js registers: the row is made only where the hazri is loaded. */
  W.register({
    hzInbox: { en: 'Hazri: {0} to settle', hi: 'हाज़िरी: {0} तय करने हैं' },
    hzInboxOne: { en: 'Hazri: 1 to settle', hi: 'हाज़िरी: 1 तय करना है' },
    hzInboxMany: { en: '{0} nights. Oldest: {1}', hi: '{0} रातें। सबसे पुरानी: {1}' }
  });

  /* spec 8.6: the words of the four insurance kinds. Registered here, whole; a word another file registers too (poSubNoExpiry in
     insurewords.js, attClaimNoIns in sheets/claims.js, insurance in screens/insurance.js) is the same text, which W.register accepts. */
  W.register({
    insurance: { en: 'Insurance', hi: 'बीमा' },
    attInsSoon: { en: 'Insurance runs out in {n} days.', hi: 'बीमा {n} दिन में खत्म होगा।' },
    attInsSoonOne: { en: 'Insurance runs out in {n} day.', hi: 'बीमा {n} दिन में खत्म होगा।' },
    attInsToday: { en: 'Insurance runs out today.', hi: 'बीमा आज खत्म होगा।' },
    attInsExpired: { en: 'Insurance expired {n} days ago. No newer policy is recorded.', hi: 'बीमा {n} दिन पहले खत्म हुआ। कोई नई पॉलिसी दर्ज नहीं है।' },
    attInsExpiredOne: { en: 'Insurance expired {n} day ago. No newer policy is recorded.', hi: 'बीमा {n} दिन पहले खत्म हुआ। कोई नई पॉलिसी दर्ज नहीं है।' },
    attInsHand: { en: 'In hand: {name}, since {date}.', hi: 'काम चालू: {name}, {date} से।' },
    attInsNoneT: { en: '{n} buses have no current insurance recorded', hi: '{n} बसों का कोई चालू बीमा दर्ज नहीं' },
    attInsNoneTOne: { en: '{n} bus has no current insurance recorded', hi: '{n} बसों का कोई चालू बीमा दर्ज नहीं' },
    attInsNoneWhy: { en: '{a} with none at all, {b} lapsed more than 60 days ago. Fill them in, or mark the ones not on the road.', hi: '{a} का कोई बीमा नहीं, {b} का 60 दिन से ज़्यादा पहले खत्म। भरिए, या जो बसें सड़क पर नहीं हैं उन्हें दर्ज कीजिए।' },
    attInsNoneA: { en: '{a} with none at all.', hi: '{a} का कोई बीमा नहीं।' },
    attInsNoneB: { en: '{b} lapsed more than 60 days ago.', hi: '{b} का 60 दिन से ज़्यादा पहले खत्म।' },
    poSubNoExpiry: { en: 'Run-out date not recorded', hi: 'खत्म होने की तारीख़ दर्ज नहीं' },
    attClaimT: { en: 'Accident, {0}, {1}: insurer not told', hi: 'दुर्घटना, {0}, {1}: बीमा कंपनी को नहीं बताया' },
    attClaimTNoBus: { en: 'Accident, {0}: insurer not told', hi: 'दुर्घटना, {0}: बीमा कंपनी को नहीं बताया' },
    attClaimLeft: { en: '{0} to tell {1}. Accident {2}, {3}.', hi: '{1} को बताने के लिए {0}। दुर्घटना {2}, {3}।' },
    attClaimLate: { en: '{0}. {1} gives {2} hours.', hi: '{0}। {1} {2} घंटे देती है।' },
    attClaimTheInsurer: { en: 'the insurer', hi: 'बीमा कंपनी' },
    attClaimInsurerFirst: { en: 'The insurer', hi: 'बीमा कंपनी' },
    attClaimNoIns: { en: 'No insurer chosen yet: 48 hours assumed.', hi: 'अभी बीमा कंपनी नहीं चुनी: 48 घंटे माने गए।' },
    attClaimQuiet: { en: 'Claim {claimNo}, {reg}: nothing for {n} days', hi: 'क्लेम {claimNo}, {reg}: {n} दिन से कुछ नहीं' },
    attClaimQuietNoNo: { en: 'Claim on {reg}: nothing for {n} days', hi: '{reg} का क्लेम: {n} दिन से कुछ नहीं' },
    attClaimLook: { en: 'Claim {claimNo}, {reg}: look again today', hi: 'क्लेम {claimNo}, {reg}: आज फिर देखिए' },
    attClaimLookNoNo: { en: 'Claim on {reg}: look again today', hi: '{reg} का क्लेम: आज फिर देखिए' },
    attClaimQuietWhyImport: { en: '{stage}. Brought in from the old tracker {date}.', hi: '{stage}। पुराने ट्रैकर से {date} को लाया गया।' },
    attClaimQuietWhy: { en: '{stage}. Last written {date} by {name}.', hi: '{stage}। आख़िरी बार {date} को {name} ने लिखा।' },
    attClaimLookNote: { en: 'Note: {text}', hi: 'नोट: {text}' },
    attClaimSuggest: { en: 'Claim on {reg}: {name} suggests not claiming', hi: '{reg} का क्लेम: {name} का सुझाव, क्लेम न करें' },
    attClaimSuggestWhy: { en: 'Suggested {date}. Reason: {why}', hi: '{date} को सुझाव दिया। कारण: {why}' }
  });

  /* put a row away, see what was put away, bring one back. awWhyKind and awWhyOwn are for Profile's "Not sent". */
  W.register({
    awPut: { en: 'Put away for 7 days', hi: '7 दिन के लिए अलग रखें' },
    awPutSub: { en: 'Back on {0}, or earlier if it gets worse', hi: '{0} को वापस आएगा, बिगड़े तो पहले' },
    awPutPlain: { en: 'Back on {0}', hi: '{0} को वापस आएगा' },
    awDone: { en: 'Put away until {0}', hi: '{0} तक अलग रखा' },
    awWho: { en: 'Put away by {0} until {1}', hi: '{0} ने {1} तक अलग रखा' },
    awList: { en: 'Put away ({0})', hi: 'अलग रखे ({0})' },
    awTitle: { en: 'Put away', hi: 'अलग रखे' },
    awNone: { en: 'Nothing is put away', hi: 'कुछ भी अलग नहीं रखा है' },
    awBack: { en: 'Bring back', hi: 'वापस लाएं' },
    awIsBack: { en: 'Back in the Inbox', hi: 'इनबॉक्स में वापस' },
    awWhyKind: { en: 'A gate check or a driver\'s report cannot be put away', hi: 'गेट चेक या ड्राइवर की रिपोर्ट अलग नहीं रखी जा सकती' },
    awWhyOwn: { en: 'Parts you took yourself are for somebody else to put away', hi: 'आपके अपने निकाले पुर्जों की लाइन कोई दूसरा ही अलग रख सकता है' },
    /* a report the crew ticked "not safe to drive" */
    n4IUnsafeTick: { en: 'Not safe to drive. {0}', hi: 'चलाना सुरक्षित नहीं। {0}' }
  });

  var HOUR = 3600000, DAY = 86400000;
  var AWAY_MS = 7 * DAY;
  var CAP = 200;
  var EXPIRY_DAYS = 30, PILFER_DAYS = 30, PILFER_MIN = 2, PILFER_OVER = 3, BREAK_DAYS = 30, BREAK_MIN = 3;
  var EMPTY = [];

  /* chip -> the dot colour the kit knows, the tile tone, the icon; shared with Today's three rows */
  var TONE = { safety: 'red', money: 'blue', waiting: 'amber', papers: 'purple' };
  var ICON = { safety: 'warning', money: 'money', waiting: 'clock', papers: 'doc' };
  var BANDS = [
    { filter: 'safety', band: 1, word: 'n4CSafety' },
    { filter: 'money', band: 2, word: 'n4CMoney' },
    { filter: 'waiting', band: 3, word: 'n4CWaiting' },
    { filter: 'papers', band: 4, word: 'n4CPapers' }
  ];
  var CHIPS = ['all', 'safety', 'money', 'papers', 'waiting'];
  function chipOfBand(band) { for (var i = 0; i < BANDS.length; i++) if (BANDS[i].band === band) return BANDS[i].filter; return 'waiting'; }

  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function live(arr) { var out = []; for (var i = 0; i < arr.length; i++) if (arr[i] && !arr[i]._deleted) out.push(arr[i]); return out; }
  function indexById(arr) { var m = Object.create(null); for (var i = 0; i < arr.length; i++) if (arr[i] && arr[i].id) m[arr[i].id] = arr[i]; return m; }
  function busName(buses, id) { var b = buses[id]; return b && b.regNo ? String(b.regNo) : String(id == null ? '' : id); }
  function personName(users, id) { var u = users[id]; return u && u.name ? String(u.name) : String(id == null ? '' : id); }
  function pad(s, n) { var out = String(s); while (out.length < n) out = '0' + out; return out; }
  /* attention.js normReg: the `challans` store is keyed by it and a bus by its own id */
  function normReg(s) {
    var n = String(s == null ? '' : s).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    var m = /^([A-Z]{2})(\d{1,2})([A-Z]{1,3})(\d{1,4})$/.exec(n);
    return m ? m[1] + pad(m[2], 2) + m[3] + pad(m[4], 4) : n;
  }
  function whenMs(v) {
    if (typeof v === 'number' && isFinite(v)) return v;
    if (typeof v !== 'string' || v === '') return null;
    var t = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(v) ? v + 'T00:00:00Z' : v);
    return isFinite(t) ? t : null;
  }
  function daysBetween(a, b) { return Math.round((b - a) / DAY); }
  function caps() { return root.Caps || null; }
  function T() { return root.NextToday ? root.NextToday.util : null; }

  function locale() { return W.lang() === 'hi' ? 'hi-IN' : 'en-IN'; }
  /* One Intl.DateTimeFormat per language and pattern, made the first time it is asked for and kept. toLocaleDateString
     builds a new one on every call, and a date is named on most rows of the index, which the Inbox badge asks for on
     every redraw: 1.4 s of the owner's first sync on a slow office PC went there (speed audit #2c, CPU profile). The
     words are the same byte for byte: toLocaleDateString makes the same formatter from the same language and options,
     and throws it away. Only a date that is no date is still handed to the browser's own call: format() throws on it,
     where every toLocale call writes "Invalid Date", as this did before. */
  var PATTERN = { day: { day: 'numeric', month: 'long' }, dayYear: { day: 'numeric', month: 'long', year: 'numeric' }, weekday: { weekday: 'long' }, time: { hour: '2-digit', minute: '2-digit' } };
  var formats = {};
  function dateText(ms, name) {
    var d = new Date(ms), l = locale(), k = l + '|' + name;
    if (isNaN(d.getTime())) return d.toLocaleDateString(l);
    return (formats[k] || (formats[k] = new Intl.DateTimeFormat(l, PATTERN[name]))).format(d);
  }
  function dateName(ms) {
    if (ms === null || ms === undefined) return '';
    var K = root.Kit;
    try { return dateText(ms, K && K.otherYear && K.otherYear(ms) ? 'dayYear' : 'day'); } catch (e) { return String(ms); }
  }
  function dayName(ms) {
    if (ms === null || ms === undefined) return '';
    try { return dateText(ms, 'weekday'); } catch (e) { return dateName(ms); }
  }
  function dayCount(n) { return W.t(n === 1 ? 'n4IDay' : 'n4IDays', [n]); }
  function agoDays(at, now) { return at === null ? '' : dayCount(Math.max(0, Math.round((now - at) / DAY))); }
  function money(v) { var t = T(); return t ? t.lakh(v, 1) : String(v); }

  /* ===== the rows ========================================================================================== */

  /* `rank` is the band's own basis with its direction folded in, so the comparator is numeric (attention.js row()):
     bands 1 and 3 read longest-standing first, band 2 biggest money first, band 4 nearest to today first on either
     side of it. `act` is the figure on the right: { text, tone }. */
  function row(kind, o) {
    var basis = num(o.basis), band = o.band || kind.band;
    return {
      id: kind.key + ':' + o.id, kind: kind.key, band: band, chip: o.band ? chipOfBand(band) : kind.chip, tone: o.tone || kind.tone,
      title: o.title, why: o.why, act: o.act || null, facts: o.facts || [], links: o.links || [], busId: o.busId || null,
      ref: o.ref || null, basis: basis,
      /* the numbers that say how bad the matter is, not known as 0; null for a row that cannot be put away */
      was: o.was ? o.was.map(function (v) { return num(v) || 0; }) : null,
      own: !!o.own,                                      // about the person who reads it: for somebody else to put away
      rank: basis === null ? null : (band === 4 ? Math.abs(basis) : -basis)
    };
  }

  function actHours(h) { return h === null ? null : { text: W.t('n4IHours', [Math.round(h)]) }; }
  function actDays(d) { return d === null ? null : { text: W.t('n4IDaysShort', [Math.round(d)]) }; }
  function actMoney(v) { return v === null ? null : { text: money(Math.round(v)) }; }

  var fact = function (id, v) { return { label: id, value: v }; };

  function gateRows(read, me, now) {
    var buses = indexById(read('buses')), checks = live(read('gatechecks')), out = [], bad = [];
    for (var i = 0; i < checks.length; i++) {
      var g = checks[i];
      if (g.status !== 'awaiting') continue;
      if (me && g.userId === me.id) continue;          // you ran this check, so somebody else decides
      var since = num(g.sentAt) || num(g.startedAt);
      var hours = since === null ? null : (now - since) / HOUR;
      var failed = failedItems(g.items);
      var reg = busName(buses, g.busId);
      var r = row(KINDS[0], {
        id: g.id, basis: hours, title: reg,
        why: failed ? W.t('n4IGateFail', [failed]) : W.t('n4IGateWaits'),
        act: actHours(hours), busId: g.busId, ref: { checkId: g.id, sent: sendingOf(g) },
        facts: [fact('n4FBus', reg), fact('n4FWhen', since === null ? '' : clock(since)), fact('n4FFailed', failed)],
        links: [{ word: 'n4LBus', sheet: 'bus', args: { id: g.busId } }]
      });
      (r.rank === null ? bad : out).push(r);
    }
    return { rows: out, unranked: bad };
  }
  /* Which sending of a check this is. The server stamps `sentAt` each time the one who ran the check sends it to the
     office, and its items cannot change until the next time, so a decision made on one sending says nothing of another.
     One that carries no `sentAt` is the same only as another that carries none. */
  function sendingOf(g) { return g.sentAt === undefined ? null : g.sentAt; }
  function failedItems(items) {
    if (!items || typeof items !== 'object') return '';
    var keys = Object.keys(items), out = [];
    for (var i = 0; i < keys.length; i++) { var it = items[keys[i]]; if (it && it.ok === false) out.push(String(it.label || keys[i])); }
    return out.join(', ');
  }
  function clock(ms) {
    try { return dateText(ms, 'time'); } catch (e) { return ''; }
  }

  /* the part of the bus in the reader's language: the record carries the English word (me.js AREAS) */
  function areaName(v) { return root.NextMe && root.NextMe.areaWord ? root.NextMe.areaWord(v) : String(v); }

  function unsafeRows(read, me, now) {
    var buses = indexById(read('buses')), reports = live(read('driverreports')), out = [], bad = [];
    for (var i = 0; i < reports.length; i++) {
      var r = reports[i];
      if (r.status !== 'open' || r.jobId) continue;        // answered, or being answered
      var at = num(r.at), hours = at === null ? null : (now - at) / HOUR;
      var reg = busName(buses, r.busId), text = String(r.problem || ''), what = r.category ? areaName(r.category) : text;
      var why = hours !== null && Math.round(hours / 24) < 1 ? W.t('n4IUnsafeToday', [what]) : W.t('n4IUnsafe', [what, agoDays(at, now)]);
      var made = row(KINDS[1], {
        id: r.id, basis: hours, title: reg, why: r.unsafe === true ? W.t('n4IUnsafeTick', [why]) : why,
        act: hours !== null && hours < 24 ? actHours(Math.max(1, hours)) : actDays(hours === null ? null : hours / 24),
        busId: r.busId, ref: { busId: r.busId, fault: String(r.problem || r.category || ''), reportId: r.id },
        facts: [fact('n4FBus', reg), fact('n4FWhat', text || what), fact('n4FWhen', at === null ? '' : dateName(at))],
        links: [{ word: 'n4LBus', sheet: 'bus', args: { id: r.busId } }]
      });
      (made.rank === null ? bad : out).push(made);
    }
    return { rows: out, unranked: bad };
  }

  function stockRows(read, me, now) {
    var parts = indexById(read('parts')), audits = live(read('audits')), moves = live(read('stockmoves')), newest = null, i;
    for (i = 0; i < audits.length; i++) { var a = audits[i]; if (num(a.at) === null) continue; if (!newest || a.at > newest.at) newest = a; }
    if (!newest) return { rows: [], unranked: [] };
    var explained = Object.create(null);
    for (i = 0; i < moves.length; i++) { var m = moves[i]; if (m.justified === true && num(m.at) !== null && m.at > newest.at) explained[m.partId] = true; }
    var lines = newest.lines || EMPTY, out = [], bad = [];
    for (i = 0; i < lines.length; i++) {
      var l = lines[i], short = -num(l.variance);
      if (!(short > 0) || explained[l.partId]) continue;
      var p = parts[l.partId];
      var value = num(l.value) || (p && num(p.unitCost) !== null ? short * p.unitCost : null);
      var name = String((p && p.name) || l.partId);
      var made = row(KINDS[2], {
        id: newest.id + '/' + l.partId, was: [], basis: value, title: name, why: W.t('n4IStockWhy', [dayName(newest.at), String(short)]),
        act: actMoney(value), ref: { partId: l.partId },
        facts: [fact('n4FPart', name), fact('n4FMissing', W.t('n4IStockN', [short])), fact('n4FAmount', value === null ? '' : money(value))],
        links: [{ word: 'n4LPart', sheet: 'part', args: { id: l.partId } }]
      });
      (made.rank === null ? bad : out).push(made);
    }
    return { rows: out, unranked: bad };
  }

  function pilferRows(read, me, now) {
    var users = indexById(read('users')), ledger = live(read('ledger')), since = now - PILFER_DAYS * DAY;
    var byPerson = Object.create(null), value = Object.create(null), total = 0, people = 0, i;
    for (i = 0; i < ledger.length; i++) {
      var l = ledger[i];
      if (l.type !== 'out' || l.jobId || num(l.at) === null || l.at < since) continue;
      var k = String(l.by == null ? '' : l.by);
      if (!has(byPerson, k)) { byPerson[k] = 0; value[k] = 0; people++; }
      byPerson[k]++;
      value[k] += Math.abs(num(l.qty) || 0) * (num(l.unitCost) || 0);
      total++;
    }
    if (people < 2) return { rows: [], unranked: [] };      // one person and no peers is no baseline
    var keys = Object.keys(byPerson), out = [], bad = [];
    for (i = 0; i < keys.length; i++) {
      var key = keys[i], n = byPerson[key], avg = (total - n) / (people - 1);
      if (n < PILFER_MIN || n < Math.max(avg, 1) * PILFER_OVER) continue;
      var v = value[key] > 0 ? value[key] : null, who = personName(users, key);
      var made = row(KINDS[3], {
        id: key, was: [n], own: key === String(me.id) && me.role !== 'owner', basis: v, title: who, why: W.t('n4IPilferWhy', [String(n), String(Math.round(avg))]),
        act: actMoney(v), ref: { userId: key },
        facts: [fact('n4FWho', who), fact('n4FWhat', W.t('n4IPilfer')), fact('n4FAmount', v === null ? '' : money(v))]
      });
      (made.rank === null ? bad : out).push(made);
    }
    return { rows: out, unranked: bad };
  }

  function oldestPending(list) {
    if (!list || !list.length) return null;
    var min = null;
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (!c || c.status !== 'Pending') continue;
      var t = whenMs(c.date);
      if (t !== null && (min === null || t < min)) min = t;
    }
    return min;
  }
  function challanRows(read, me, now) {
    var C = root.NextChallan, buses = live(read('buses')), snaps = C ? C.current(read('challans')) : live(read('challans')), byReg = Object.create(null), out = [], bad = [], i;
    for (i = 0; i < buses.length; i++) byReg[normReg(buses[i].regNo)] = buses[i];
    for (i = 0; i < snaps.length; i++) {
      var c = snaps[i], n = num(c.pendingCount);
      if (!(n > 0)) continue;
      var b = byReg[normReg(c.rc)], fine = num(c.pendingFine), checked = num(c.fetchedAt), oldest = oldestPending(c.challans);
      var reg = String((b && b.regNo) || c.rc);
      var made = row(KINDS[4], {
        id: String(c.rc), was: [n, fine], basis: fine, title: reg,
        why: (n === 1 ? W.t('n4IChallanOne') : W.t('n4IChallanN', [n])) + '. ' +
          (oldest === null ? W.t('n4IChallanOnly', [agoDays(checked, now)]) : W.t('n4IChallanWhy', [dateName(oldest), agoDays(checked, now)])),
        act: actMoney(fine), busId: b ? b.id : null,
        facts: [fact('n4FBus', reg), fact('n4FCount', String(n)), fact('n4FAmount', fine === null ? '' : money(fine))],
        links: [{ word: 'n4LChallans', sheet: 'n4Challans', args: {} }].concat(b ? [{ word: 'n4LBus', sheet: 'bus', args: { id: b.id } }] : [])
      });
      (made.rank === null ? bad : out).push(made);
    }
    return { rows: out, unranked: bad };
  }

  function oldBillRows(read, me, now) {
    var rows = live(read('purchases')), out = [], bad = [];
    for (var i = 0; i < rows.length; i++) {
      var p = rows[i];
      if (p.paymentStatus === 'paid') continue;
      var age = num(p.at) !== null ? Math.floor((now - p.at) / DAY) : null;
      if (age === null || age <= 30) continue;          // v2/screens/money.js oldBills(): more than 30 days
      var u = T(), amt = u ? u.billAmount(p) : num(p.amount), who = p.supplier && typeof p.supplier !== 'object' ? String(p.supplier) : W.t('n4IBillNoName');
      var made = row(KINDS[11], {
        id: String(p.id), was: [amt], basis: amt, title: who, why: W.t('n4IOldBill', [dateName(p.at), age]),
        act: actMoney(amt), ref: { billId: p.id },
        facts: [fact('n4FWho', who), fact('n4FWhen', dateName(p.at)), fact('n4FAmount', amt === null ? '' : money(amt))],
        links: [{ word: 'n4LBills', sheet: 'n4Bills', args: {} }]
      });
      (made.rank === null ? bad : out).push(made);
    }
    return { rows: out, unranked: bad };
  }

  /* attention.js papersInForce(): the paper that runs out last per type; a paper marked removed is not there */
  function papersInForce(docs) {
    var by = {}, order = [];
    for (var j = 0; j < docs.length; j++) {
      var d = docs[j];
      if (!d || d.removedAt) continue;
      var k = String(d.type == null ? '' : d.type).replace(/^\s+|\s+$/g, '').toLowerCase();
      var cur = by[k];
      if (!cur) { by[k] = d; order.push(k); continue; }
      var a = whenMs(d.expiry), b = whenMs(cur.expiry);
      if (a !== null && (b === null || a > b)) by[k] = d;
    }
    return order.map(function (k) { return by[k]; });
  }

  /* attention.js paperRow(): a paper with a RECORDED expiry inside 30 days of today, either side of it. A paper nobody
     has entered is not a row: that is a count nobody could ever clear. */
  function paperRow(kind, holder, label, expiry, now, id, o) {
    var at = whenMs(expiry);
    if (at === null) return null;
    var days = daysBetween(now, at);
    if (days > EXPIRY_DAYS) return null;
    var over = days < 0, n = over ? -days : days;
    return row(kind, {
      id: id, was: [over ? 1 : 0], basis: days, tone: over ? 'crit' : 'warn', title: String(holder == null ? '' : holder),
      why: over ? W.t('n4IPaperGone', [label, dayCount(n)]) : W.t('n4IPaperIn', [label, dayCount(n)]),
      act: { text: over ? W.t('n4IOver', [n]) : W.t('n4ILeft', [n]) }, busId: o.busId || null, ref: o.ref,
      facts: [fact(o.whoLabel, String(holder == null ? '' : holder)), fact('n4FPaper', label), fact('n4FExpiry', dateName(at))],
      links: o.links
    });
  }
  /* the paper type the `insurance` kind owns, as a paper's own text compares (trimmed, case-blind): a stored value, not a word */
  var INSURANCE_PAPER = 'insurance';
  function paperKind(t) { return String(t == null ? '' : t).replace(/^\s+|\s+$/g, '').toLowerCase(); }
  function busPaperRows(read, me, now) {
    var buses = live(read('buses')), out = [], bad = [];
    for (var i = 0; i < buses.length; i++) {
      var b = buses[i], docs = papersInForce(b.docs || EMPTY);
      for (var j = 0; j < docs.length; j++) {
        var d = docs[j];
        /* The Insurance paper is the `insurance` kind's: a bus is never in the Inbox twice, and the other four papers keep this kind
           (spec 4.13; v2/screens/attention.js busPaperRows). */
        if (!d || paperKind(d.type) === INSURANCE_PAPER) continue;
        var made = paperRow(KINDS[5], b.regNo, paperLabel(d.type), d.expiry, now, b.id + '/' + (d.type || j),
          { busId: b.id, whoLabel: 'n4FBus', ref: { busId: b.id }, links: [{ word: 'n4LBus', sheet: 'bus', args: { id: b.id } }] });
        if (made) (made.rank === null ? bad : out).push(made);
      }
    }
    return { rows: out, unranked: bad };
  }
  /* a paper's type is the text the record carries ("insurance", "road tax"), English whatever the app language: one of
     the five kinds is named by its word (words.js), as the bus sheet names it, so a Hindi screen does not say "Road tax"
     (gaps sweep, A12); any other was typed by hand and is shown as typed, with a capital */
  var PAPER_WORD = { insurance: 'baPaperIns', fitness: 'baPaperFit', puc: 'baPaperPuc', permit: 'baPaperPermit', 'road tax': 'baPaperTax' };
  function paperLabel(type) {
    var s = String(type == null ? '' : type).replace(/^\s+|\s+$/g, ''), k = s.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(PAPER_WORD, k)) return W.t(PAPER_WORD[k]);
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
  }

  var CREW_DOC = { license: 'n4ILicence', police: 'n4IPolice', medical: 'n4IMedical' };
  function crewPaperRows(read, me, now) {
    var crew = live(read('drivers')), out = [], bad = [];
    for (var i = 0; i < crew.length; i++) {
      var d = crew[i], docs = d.docs || null;
      if (!docs) continue;
      for (var key in CREW_DOC) {
        if (!has(CREW_DOC, key)) continue;
        var cur = docs[key];
        if (!cur) continue;
        var made = paperRow(KINDS[6], d.name, W.t(CREW_DOC[key]), cur.expiry, now, d.id + '/' + key,
          { whoLabel: 'n4FWho', ref: { crewId: d.id }, links: [{ word: 'n4LPerson', sheet: 'person', args: { id: d.id } }] });
        if (made) (made.rank === null ? bad : out).push(made);
      }
    }
    return { rows: out, unranked: bad };
  }

  function verifyRows(read, me, now) {
    var buses = indexById(read('buses')), users = indexById(read('users')), cards = live(read('jobcards')), out = [], bad = [];
    for (var i = 0; i < cards.length; i++) {
      var j = cards[i];
      if (j.status !== 'done' || j.verifiedBy) continue;
      if (me && j.closedBy === me.id) continue;          // never your own close, whatever your role
      var at = num(j.closedAt), hours = at === null ? null : (now - at) / HOUR;
      var reg = busName(buses, j.busId), who = personName(users, j.closedBy);
      var made = row(KINDS[7], {
        id: j.id, was: [at], basis: hours, title: reg, why: W.t('n4ISecond', [String(j.problem || ''), agoDays(at, now), who]),
        act: actDays(hours === null ? null : hours / 24), busId: j.busId, ref: { jobId: j.id },
        facts: [fact('n4FBus', reg), fact('n4FWhat', String(j.problem || '')), fact('n4FWho', who), fact('n4FWhen', at === null ? '' : dateName(at))],
        links: [{ word: 'n4LJob', sheet: 'job', args: { id: j.id, jobId: j.id } }, { word: 'n4LBus', sheet: 'bus', args: { id: j.busId } }]
      });
      (made.rank === null ? bad : out).push(made);
    }
    return { rows: out, unranked: bad };
  }

  function outsideUnitRows(read, me, now) {
    var O = root.Outside, passes = live(read('gatepasses'));
    if (!O) return { rows: [], unranked: [] };
    var limit = O.OVERDUE_DAYS, out = [];
    for (var i = 0; i < passes.length; i++) {
      var p = passes[i];
      if (p.status !== 'out') continue;
      var d = O.daysOut(p, now);
      if (d === null) continue;
      var days = Math.floor(d);
      if (days < limit) continue;
      var unit = (String(p.unitName || '') + ' ' + String(p.unitSerial || '')).replace(/^\s+|\s+$/g, '');
      out.push(row(KINDS[10], {
        id: p.id, was: [], basis: limit - days, title: unit || String(p.id), why: W.t('n4IOutside', [String(p.vendorName || ''), days, limit]),
        act: actDays(days), busId: p.busId || null, ref: { passId: p.id },
        facts: [fact('n4FUnit', unit), fact('n4FVendor', String(p.vendorName || '')), fact('n4FDays', dayCount(days))],
        links: p.jobId ? [{ word: 'n4LJob', sheet: 'job', args: { id: p.jobId, jobId: p.jobId } }] : (p.busId ? [{ word: 'n4LBus', sheet: 'bus', args: { id: p.busId } }] : [])
      }));
    }
    return { rows: out, unranked: [] };
  }

  /* The average is over EVERY bus in the fleet, to one decimal. v2's attention.js still takes it over the buses that broke
     down alone, so a bus that broke down three times while no other did was "on the average" and never said (parity UI
     11.4, D6). A breakdown of a bus that has left the fleet counts in neither figure. What failed is said in words
     (next/sheets/breakdown.js, which loads after this file and is there by the time anything is drawn). An average that
     would read 0.0 is not said: three breakdowns of one bus of a hundred and ten, in the first weeks of writing them down. */
  function breakdownRows(read, me, now) {
    var buses = indexById(live(read('buses'))), list = live(read('breakdowns')), since = now - BREAK_DAYS * DAY;
    var per = Object.create(null), total = 0, fleet = Object.keys(buses).length, B = root.NextBreakdown, i;
    for (i = 0; i < list.length; i++) {
      var b = list[i], k = String(b.busId == null ? '' : b.busId);
      if (num(b.at) === null || b.at < since || !buses[k]) continue;
      if (!per[k]) per[k] = { last: 0, all: [] };
      if (b.at > per[k].last) per[k].last = b.at;
      per[k].all.push(b);
      total++;
    }
    if (!total) return { rows: [], unranked: [] };
    var avg = total / fleet, F = root.fmt, keys = Object.keys(per), out = [], bad = [];
    for (i = 0; i < keys.length; i++) {
      var key = keys[i], e = per[key], n = e.all.length;
      if (n < BREAK_MIN || n <= avg) continue;
      var what = B && B.systemsText ? B.systemsText(e.all) : '', hours = (now - e.last) / HOUR, reg = busName(buses, key);
      var made = row(KINDS[8], {
        id: key, was: [n], basis: hours, title: reg,
        why: Math.round(avg * 10) ? W.t('n4IBreakWhy', [String(n), what, F && F.oneDecimal ? F.oneDecimal(avg) : avg.toFixed(1)]) : W.t('n4IBreakWhyN', [String(n), what]),
        act: { text: String(n) }, busId: key,
        facts: [fact('n4FBus', reg), fact('n4FCount', W.t('n4IBreakN', [n])), fact('n4FWhat', what)],
        links: [{ word: 'n4LBus', sheet: 'bus', args: { id: key } }]
      });
      (made.rank === null ? bad : out).push(made);
    }
    return { rows: out, unranked: bad };
  }

  /* attention.js seatRows() over duty.js tonight(): only buses somebody picked to run tonight are a denominator, and a
     bus is short exactly when Driver 1 or the conductor seat is empty on the one seat rule (v2/seats.js). */
  function seatRows(read, me, now) {
    var buses = indexById(read('buses')), S = root.Seats, N = root.Night;
    if (!S || !N) return { rows: [], unranked: [] };
    /* the hazri night, as Tonight files the list (crew-hazri-ux.md 10): until 06:00 these are the evening's seats */
    var H = root.NextHazri, date = H ? H.nightOf(now) : N.dayKey(now), rec = null, nl = read('nightlist'), i;
    for (i = 0; i < nl.length; i++) if (nl[i] && nl[i].id != null && !nl[i]._deleted && String(nl[i].date) === date) rec = nl[i];
    if (!rec) return { rows: [], unranked: [] };
    var seats = S.of(live(read('drivers'))), busesRec = rec.buses || {};
    var ids = Object.keys(busesRec).filter(function (b) { return busesRec[b] && busesRec[b].running === true; });
    var at = num(rec.updatedAt) || num(rec.at), hours = at === null ? null : (now - at) / HOUR, out = [], bad = [];
    for (i = 0; i < ids.length; i++) {
      var st = seats.bus(ids[i]);
      if (st.d1 && st.con) continue;
      var empty = (st.d1 ? 0 : 1) + (st.con ? 0 : 1);
      var label = empty === 2 ? 'n4INoCrew' : (st.d1 ? 'n4INoConductor' : 'n4INoDriver');
      var reg = busName(buses, ids[i]);
      var made = row(KINDS[9], {
        id: ids[i], was: [Number(date.replace(/-/g, '')), empty], basis: hours, title: reg, why: W.t('n4ISeatWhy', [W.t(label), W.t(empty === 1 ? 'n4ISeats1' : 'n4ISeats2')]),
        act: { text: W.t('n4ISeatsShort', [empty]) }, busId: ids[i],
        facts: [fact('n4FBus', reg), fact('n4FWhat', W.t(label))],
        links: [{ word: 'n4LBus', sheet: 'bus', args: { id: ids[i] } }]
      });
      (made.rank === null ? bad : out).push(made);
    }
    return { rows: out, unranked: bad };
  }

  /* One row while a night that has ended has something open, from 09:00 IST the morning after: the hours between the
     night's end and then are the crew manager's, on Tonight. No `was`, so it cannot be put away (UX 3.5). */
  function hazriRows(read, me, now) {
    var H = root.NextHazri, none = { rows: [], unranked: [] };
    if (!H) return none;
    var cache = {};
    H.STORES.forEach(function (s) { cache[s] = read(s); });
    var wait = (H.INBOX_HOUR - H.END_HOUR) * HOUR;
    var due = H.open(cache, now).nights.filter(function (n) { return n.ended && now >= n.endedAt + wait; });
    if (!due.length) return none;
    var total = due.reduce(function (sum, n) { return sum + n.n; }, 0), oldest = due[0];
    var hours = (now - oldest.endedAt) / HOUR, name = H.nightName(oldest.date);
    return { rows: [row(KINDS[16], {
      id: 'open', basis: hours, title: total === 1 ? W.t('hzInboxOne') : W.t('hzInbox', [total]),
      why: due.length === 1 ? W.t('hzNightOf', [name]) : W.t('hzInboxMany', [due.length, name]),
      act: actHours(hours), ref: { date: oldest.date }
    })], unranked: [] };
  }

  /* ===== the four insurance kinds: which items is the rule modules' answer; here they are worded, banded and ranked ====== */

  function IW() { return root.InsureWords; }
  // a follow-up's own words in a row are cut to this many characters (spec UI 5.2, as v2/screens/attention.js NOTE_CUT): no ellipsis, the claim holds the whole note
  var NOTE_CUT = 80;
  function cut(s, n) { var v = String(s == null ? '' : s); return v.length > n ? v.slice(0, n).replace(/\s+$/g, '') : v; }
  function fill(id, vals, n) { return IW().say(id, vals, n); }

  /* v2 claimRows over ClaimRules.attentionItems: an accident whose insurer has not been told. In the insurer's window it is
     band 3, longest standing first; past it, band 1 and the hours late. No time to read is "Could not be ranked". */
  function claimRows(read, me, now) {
    var C = root.ClaimRules;
    if (!C || typeof C.attentionItems !== 'function') return { rows: [], unranked: [] };
    var items = C.attentionItems(read, now) || EMPTY, out = [], bad = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i], who = it.driver || '', h = it.h, late = !!(h && h.late);
      var title = it.reg ? W.t('attClaimT', [it.reg, who]) : W.t('attClaimTNoBus', [who]);
      var ins = it.insurer || W.t(late ? 'attClaimInsurerFirst' : 'attClaimTheInsurer'), sub = '';      /* the late line begins a sentence with it */
      if (late) sub = W.t('attClaimLate', [IW().hours(h), ins, String(it.window)]);
      else if (h) sub = W.t('attClaimLeft', [IW().hours(h), ins, dateName(it.from), clock(it.from)]);
      if (!it.insurer) sub = (sub ? sub + ' ' : '') + W.t('attClaimNoIns');
      var made = row(KINDS[12], {
        id: it.incidentId, band: late ? 1 : 3, tone: late ? 'crit' : 'warn',
        basis: h ? (late ? h.n : (now - it.from) / HOUR) : null,
        title: title, why: sub, act: h ? actHours(h.n) : null, ref: { incidentId: it.incidentId }
      });
      (made.rank === null ? bad : out).push(made);
    }
    return { rows: out, unranked: bad };
  }

  /* v2 insuranceRows over Insure.attentionItems: one row for a bus running out (band 4, nearest first) or lapsed (band 1, in
     HOURS, the band's one basis), and ONE counted row for every bus with none at all or lapsed longer ago. */
  function insuranceRows(read, me, now) {
    var P = root.Insure;
    if (!P || typeof P.attentionItems !== 'function') return { rows: [], unranked: [] };
    var items = P.attentionItems(read, now) || EMPTY, out = [], bad = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.kind === 'none') {
        out.push(row(KINDS[13], {
          id: 'none', basis: 0, title: fill('attInsNoneT', { n: it.count }, it.count), why: noneWhy(it.a, it.b),
          act: { text: String(it.count) }, ref: { walk: true }
        }));
        continue;
      }
      var lapsed = it.kind === 'expired', days = num(it.days);
      var sub = lapsed
        ? (days === null ? W.t('poSubNoExpiry') : fill('attInsExpired', { n: days }, days))
        : (days === 0 ? W.t('attInsToday') : fill('attInsSoon', { n: days }, days));
      if (it.inHand) sub += ' ' + W.t('attInsHand', { name: it.inHand.name, date: dateName(num(it.inHand.at)) });
      var reg = String(it.reg == null ? '' : it.reg);
      var made = row(KINDS[13], {
        id: it.busId, band: lapsed ? 1 : 4, tone: lapsed || it.kind === 'urgent' ? 'crit' : 'warn',
        basis: days === null ? null : (lapsed ? days * DAY / HOUR : days),
        title: reg + ' \u00b7 ' + W.t('insurance'), why: sub, act: actDays(days), busId: it.busId, ref: { busId: it.busId }
      });
      (made.rank === null ? bad : out).push(made);
    }
    return { rows: out, unranked: bad };
  }
  // the counted row's reason: both halves, or the one that is not 0 alone
  function noneWhy(a, b) {
    if (a > 0 && b > 0) return W.t('attInsNoneWhy', { a: a, b: b });
    return a > 0 ? W.t('attInsNoneA', { a: a }) : W.t('attInsNoneB', { b: b });
  }

  /* v2 quietClaimRows over ClaimRules.quietItems: told, and nothing written since. Band 3; basis the hours since anything was written. */
  function quietClaimRows(read, me, now) {
    var C = root.ClaimRules;
    if (!C || typeof C.quietItems !== 'function') return { rows: [], unranked: [] };
    var items = C.quietItems(read, now) || EMPTY, users = indexById(read('users')), out = [], bad = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i], on = it.reg || it.driver || '';
      var word = it.look ? (it.claimNo ? 'attClaimLook' : 'attClaimLookNoNo') : (it.claimNo ? 'attClaimQuiet' : 'attClaimQuietNoNo');
      /* a write the server has not stamped has no `by`: it was made on this device, so the name is the reader's own, not "by ." */
      var by = it.lastBy || (me ? personName(users, me.id) : '');
      /* an old claim nobody has touched since it came in: the import was the last write, and the owner who pressed it is not its writer */
      var sub = it.byImport ? W.t('attClaimQuietWhyImport', { stage: IW().stage(it.stage).text, date: dateName(num(it.lastAt)) })
        : W.t('attClaimQuietWhy', { stage: IW().stage(it.stage).text, date: dateName(num(it.lastAt)), name: by });
      if (it.look && it.note) sub += ' ' + W.t('attClaimLookNote', { text: cut(it.note, NOTE_CUT) });
      var at = num(it.lastAt);
      var made = row(KINDS[14], {
        id: it.incidentId, basis: at === null ? null : (now - at) / HOUR,
        title: W.t(word, { claimNo: it.claimNo || '', reg: on, n: it.days }), why: sub, act: actDays(num(it.days)), ref: { incidentId: it.incidentId }
      });
      (made.rank === null ? bad : out).push(made);
    }
    return { rows: out, unranked: bad };
  }

  /* v2 suggestRows over ClaimRules.suggestItems: a supervisor would not claim, the owner decides. Band 3; basis the hours since. */
  function suggestRows(read, me, now) {
    var C = root.ClaimRules;
    if (!C || typeof C.suggestItems !== 'function') return { rows: [], unranked: [] };
    var items = C.suggestItems(read, now) || EMPTY, out = [], bad = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i], at = num(it.at), hours = at === null ? null : (now - at) / HOUR;
      var made = row(KINDS[15], {
        id: it.incidentId, basis: hours,
        title: W.t('attClaimSuggest', { reg: it.reg || it.driver || '', name: it.by }),
        why: W.t('attClaimSuggestWhy', { date: dateName(at), why: it.why }), act: actHours(hours), ref: { incidentId: it.incidentId }
      });
      (made.rank === null ? bad : out).push(made);
    }
    return { rows: out, unranked: bad };
  }

  /* A kind's store list with the one store another file names (Insure.STORE, ClaimRules.NOTE_STORE): read when asked, never captured at
     load, and without that module on the page the store is not asked for and the kind's builder finds nothing to call. */
  function withStore(list, name) { return name ? list.concat([name]) : list; }
  function policyStore() { var P = root.Insure; return P && typeof P.STORE === 'string' ? P.STORE : null; }
  function noteStore() { var C = root.ClaimRules; return C && typeof C.NOTE_STORE === 'string' ? C.NOTE_STORE : null; }

  /* The sixteen kinds, in attention.js's order (the builders above index into it). `cap` is the narrowest capability
     that already guards the thing the row is about; `stores` is the declaration the reader enforces. `whole`: the row is
     worked out over every record of its stores (a shortage nobody has explained since, a person or a bus against all the
     others, a seat nobody holds, a bus with no policy, an accident with no claim), so while the first copy of them is
     arriving it would be about what has not come. */
  var KINDS = [
    { key: 'gateDecide', cap: 'gateDecide', band: 1, chip: 'safety', tone: 'crit', stores: ['gatechecks', 'buses'], build: gateRows },
    { key: 'unsafe', cap: 'fleet', band: 1, chip: 'safety', tone: 'crit', stores: ['driverreports', 'buses'], build: unsafeRows },
    { key: 'stock', cap: 'issuePart', band: 2, chip: 'money', tone: 'crit', stores: ['audits', 'parts', 'stockmoves'], whole: true, build: stockRows },
    { key: 'pilferage', cap: 'insights', band: 2, chip: 'money', tone: 'crit', stores: ['ledger', 'users'], whole: true, build: pilferRows },
    { key: 'challan', cap: 'challans', band: 2, chip: 'money', tone: 'crit', stores: ['challans', 'buses'], build: challanRows },
    { key: 'busPaper', cap: 'fleet', band: 4, chip: 'papers', tone: 'warn', stores: ['buses'], build: busPaperRows },
    { key: 'crewPaper', cap: 'manageDrivers', band: 4, chip: 'papers', tone: 'warn', stores: ['drivers'], build: crewPaperRows },
    { key: 'verifyJob', cap: 'verifyJob', band: 3, chip: 'waiting', tone: 'ok', stores: ['jobcards', 'buses', 'users'], build: verifyRows },
    { key: 'breakdown', cap: 'logIncident', band: 3, chip: 'waiting', tone: 'warn', stores: ['breakdowns', 'buses'], whole: true, build: breakdownRows },
    { key: 'seat', cap: 'assignDriver', band: 3, chip: 'waiting', tone: 'warn', stores: ['nightlist', 'drivers', 'dutylog', 'buses'], whole: true, build: seatRows },
    { key: 'outsideUnit', cap: 'outsideJob', band: 4, chip: 'papers', tone: 'warn', stores: ['gatepasses', 'buses'], build: outsideUnitRows },
    { key: 'oldBill', cap: 'money', band: 2, chip: 'money', tone: 'warn', stores: ['purchases'], build: oldBillRows },
    /* the four insurance kinds. `band` is the one a row has unless it names its own (a late claim and a lapsed policy are band 1) */
    { key: 'claim', cap: 'sendClaim', band: 3, chip: 'waiting', tone: 'warn', get stores() { return withStore(['incidents', 'claims', 'buses', 'drivers', 'meta'], policyStore()); }, whole: true, build: claimRows },
    { key: 'insurance', cap: 'insurance', band: 4, chip: 'papers', tone: 'warn', get stores() { return withStore(['buses', 'meta', 'users'], policyStore()); }, whole: true, build: insuranceRows },
    { key: 'quietClaim', cap: 'logIncident', band: 3, chip: 'waiting', tone: 'warn', get stores() { return withStore(['claims', 'incidents', 'buses', 'drivers', 'users'], noteStore()); }, whole: true, build: quietClaimRows },
    { key: 'notClaim', cap: 'notClaim', band: 3, chip: 'waiting', tone: 'warn', stores: ['claims', 'incidents', 'buses', 'drivers', 'users'], build: suggestRows },
    /* appended: the builders name their kind by its place here. The stores are read at call time: hazri.js loads later. */
    { key: 'hazri', cap: 'hazri', band: 3, chip: 'waiting', tone: 'warn', get stores() { return root.NextHazri ? root.NextHazri.STORES : []; }, whole: true, build: hazriRows }
  ];

  function holds(kind, role) { var C = caps(); return !!(C && role && C.can(role, kind.cap)); }

  function stores(role) {
    var out = [];
    for (var i = 0; i < KINDS.length; i++) {
      if (!holds(KINDS[i], role)) continue;
      for (var j = 0; j < KINDS[i].stores.length; j++) if (out.indexOf(KINDS[i].stores[j]) < 0) out.push(KINDS[i].stores[j]);
    }
    if (out.length && out.indexOf('meta') < 0) out.push('meta');       // what was put away
    return out.sort();
  }

  /* ===== put away ========================================================================================== */

  /* The key of a row's record: the server refuses these characters in an id, and a key longer than this. */
  function awayKey(id) {
    return Array.from(('away:' + id).replace(/[<>"'`&\x00-\x1f]/g, '_')).slice(0, 190).join('');
  }
  /* The records of `meta` that say "away", by key. None while the store has not been read: nothing is hidden on a guess. */
  function awayRecords(cache, unread) {
    var out = Object.create(null), list = cache && !unread.meta && cache.meta || EMPTY;
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (m && !m._deleted && m.state === 'away' && String(m.key).indexOf('away:') === 0) out[m.key] = m;
    }
    return out;
  }
  /* Still away: the 7 days are not over, and no number of the matter is larger than when it was put away. */
  function staysAway(rec, r, now) {
    if (!r.was || !(num(rec.until) > now)) return false;
    for (var i = 0; i < r.was.length; i++) if (r.was[i] > (rec.was && num(rec.was[i]) || 0)) return false;
    return true;
  }

  function reader(kind, cache) {
    return function (name) {
      if (kind.stores.indexOf(name) === -1) throw new Error('inbox: kind ' + kind.key + ' read an undeclared store: ' + name);
      var a = cache && cache[name];
      return (a && a.length) ? a : EMPTY;
    };
  }

  function unreadNames() {
    var C = root.Cache;
    try { return (C && C.unread) ? C.unread() : []; } catch (e) { return []; }
  }

  function compare(a, b) {
    if (a.band !== b.band) return a.band - b.band;
    if (a.rank !== b.rank) return a.rank - b.rank;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  }

  function currentUserId() { return (typeof S !== 'undefined' && S && S.user) ? S.user.id : null; }

  function index(cache, role, now, meId, unread, coming) {
    var id = meId === undefined ? currentUserId() : meId;
    var me = { id: id, role: role };
    var un = {}, i;
    var names = unread === undefined ? unreadNames() : unread;
    for (i = 0; i < names.length; i++) un[names[i]] = true;
    var ranked = [], unranked = [], skipped = [];
    for (i = 0; i < KINDS.length; i++) {
      var k = KINDS[i];
      if (!holds(k, role)) continue;                    // BEFORE the query: an unheld kind reads nothing
      var miss = !!(coming && k.whole);
      for (var j = 0; j < k.stores.length; j++) if (!cache || cache[k.stores[j]] === undefined || un[k.stores[j]]) miss = true;
      if (miss) { skipped.push(k.key); continue; }      // a kind that cannot see its own rows is not built
      var got = k.build(reader(k, cache), me, now);
      ranked = ranked.concat(got.rows);
      unranked = unranked.concat(got.unranked);
    }
    /* what is put away leaves before anything is counted: the tab's number, the chips and Today all read this */
    var put = awayRecords(cache, un), away = [];
    var stays = function (r) {
      var rec = put[awayKey(r.id)];
      if (!rec || !staysAway(rec, r, now)) return true;
      r.away = rec;
      away.push(r);
      return false;
    };
    ranked = ranked.filter(stays);
    unranked = unranked.filter(stays);
    ranked.sort(compare);
    var counts = { all: ranked.length + unranked.length };
    for (i = 0; i < BANDS.length; i++) counts[BANDS[i].filter] = 0;
    for (i = 0; i < ranked.length; i++) counts[ranked[i].chip]++;
    return { rows: ranked, unranked: unranked, away: away, counts: counts, skipped: skipped.sort(), at: now };
  }

  /* The index is rebuilt only when a store it reads has a new signature, or the minute turns (attention.js
     cachedIndex: never from a draw function). The Inbox tab's badge and the Today list ask for it on every redraw. */
  var memo = { key: null, out: null };
  function rows(cache, role, now, meId, coming) {
    var t = T(), names = stores(role);
    var sig = t ? t.sigOf(names) : null;
    var key = sig === null ? null : role + '|' + (meId === undefined ? currentUserId() : meId) + '|' + sig + '|' + Math.floor(now / 60000) + '|' + W.lang() + '|' + (cache ? 1 : 0) + '|' + unreadNames().join(',') + '|' + (coming ? 1 : 0);
    var ix;
    if (key !== null && memo.key === key) ix = memo.out;
    else { ix = index(cache, role, now, meId, undefined, coming); if (key !== null) memo = { key: key, out: ix }; }
    return ix.rows.concat(ix.unranked);
  }
  /* true when every kind this role holds has been read: a list that is not whole may not say "nothing" (spec 2.4) */
  function whole(cache, role, now, meId, coming) { return indexMemo(cache, role, now, meId, coming).skipped.length === 0; }
  function indexMemo(cache, role, now, meId, coming) { rows(cache, role, now, meId, coming); return memo.out || index(cache, role, now, meId, undefined, coming); }

  /* ===== the screen ======================================================================================== */

  function Kt() { return root.Kit; }
  function Ic(n, s) { return root.Icon(n, s); }
  function esc(s) { return Kt().esc(s); }

  var state = { chip: 'all', q: '' };
  var askState = { busy: false };

  function chipWord(c) {
    return W.t(c === 'all' ? 'n4CAll' : c === 'safety' ? 'n4CSafety' : c === 'money' ? 'n4CMoney' : c === 'papers' ? 'n4CPapers' : 'n4CWaiting');
  }

  function rowHtml(r, ranked) {
    var K = Kt();
    var tone = r.act && r.act.tone ? r.act.tone : (r.tone === 'crit' ? 'red' : (r.tone === 'warn' ? 'amber' : 'grey'));
    return K.row({
      act: 'n4Item', args: r.id, icon: { name: ICON[r.chip], tone: TONE[r.chip] }, title: r.title,
      sub: ranked === false ? r.why + ' · ' + W.t('n4IUnranked', [W.t('n4INoTime')]) : r.why,
      right: r.act ? { text: r.act.text, tone: tone } : undefined
    });
  }

  function matches(r, q) {
    if (!q) return true;
    return (String(r.title) + ' ' + String(r.why)).toLowerCase().indexOf(q) >= 0;
  }

  /* `waiting`: the first copy of the records is still arriving (app.js ctx.arriving), or a kind has not been read yet
     (insurance spec 2.4): what is not here may only not have come yet. */
  function listHtml(ix, ctx, waiting) {
    var K = Kt();
    var q = state.q.replace(/^\s+|\s+$/g, '').toLowerCase();
    var all = ix.rows.concat(ix.unranked), shown = [], i;
    for (i = 0; i < all.length; i++) {
      var r = all[i];
      if (state.chip !== 'all' && r.chip !== state.chip) continue;
      if (!matches(r, q)) continue;
      shown.push({ r: r, ranked: ix.rows.indexOf(r) >= 0 });
    }
    var out = '';
    if (q && ctx.can('insights')) {
      out += K.group({ head: W.t('n4AskHead'), rows: [K.row({
        act: 'n4Ask', icon: { name: 'chat', tone: 'blue' }, title: W.t('n4AskTitle', [state.q.replace(/^\s+|\s+$/g, '')]),
        sub: offline() ? W.t('n4AskOffline') : W.t('n4AskSub'), chevron: true
      })] });
    }
    if (!shown.length && waiting) return out + K.skeleton(out ? 2 : 4);
    /* the way to what was put away: the last row of the whole list, also when nothing else waits */
    var put = !q && state.chip === 'all' && ix.away.length
      ? K.group({ rows: [K.row({ act: 'awList', title: W.t('awList', [ix.away.length]), chevron: true, control: 'inbox-away-list' })] }) : '';
    if (!shown.length) {
      if (!q && state.chip === 'all') return out + K.empty({ icon: 'check-circle', title: W.t('n4IEmpty'), sub: W.t('n4IChecked', [W.t('justNow')]) }) + put;
      return out + K.group({ rows: [K.row({ title: { html: '<span class="k-muted">' + esc(state.chip === 'all' ? W.t('kitNoResults', [state.q]) : W.t('n4INothingUnder', [chipWord(state.chip)])) + '</span>' } })] });
    }
    var cut = shown.slice(0, CAP);
    out += K.group({
      rows: cut.map(function (s) { return rowHtml(s.r, s.ranked); }),
      foot: shown.length > CAP ? W.t('n4IMore', [CAP, shown.length - CAP]) : undefined
    });
    return out + put;
  }

  function offline() { return !!(root.navigator && root.navigator.onLine === false); }

  /* A control id for a capability whose row is data-dependent (a breakdown row exists only on a day with a breakdown):
     the wrapper names the control while the list is loading or empty, as Fleet's segments do. Absent without the cap. */
  function wrapControl(held, id, html) { return held ? '<div data-control="' + id + '">' + html + '</div>' : html; }

  /* what a press on a row opens (spec 4.13). The kind is looked at first and each of the four opens its own sheet, by a literal name;
     every other kind opens `inboxItem` as before. The Inbox and Today's three rows both come here. */
  function openItem(ctx, item, el) {
    var r = item || {}, ref = r.ref || {};
    if (r.kind === 'claim' || r.kind === 'quietClaim' || r.kind === 'notClaim') return ctx.open('claim', { incidentId: ref.incidentId }, el);
    if (r.kind === 'insurance') {
      if (ref.walk) return ctx.open('insWalk', {}, el);
      return ctx.open('insForm', { busId: ref.busId, mode: 'renew' }, el);
    }
    if (r.kind === 'hazri') return ctx.open('hazriNight', { date: ref.date }, el);
    return ctx.open('inboxItem', { id: String(r.id) }, el);
  }

  /* The screen is drawn in regions (spec 2.3): the first draw writes the whole, and a draw on the same element after that builds
     each region as a string, compares it with the last, and touches the page only where it differs. So a sync landing never
     replaces the search box, what is typed in it, or the scroll. */
  function region(el, name) { return el.querySelector('[data-r="' + name + '"]'); }
  function put(el, s, name, html) {
    if (s.r[name] === html) return;
    var node = region(el, name);
    if (!node) return;
    node.innerHTML = html;
    s.r[name] = html;
  }

  /* 'fail': a store the device could not read (Cache.unread) or a load that was refused; it wins over loading. */
  function readFailed(ctx, names, ix, loadState) {
    if (!names.length) return false;
    if (loadState === 'fail') return ix.skipped.length > 0;     // refused, and something is still not read
    var un = unreadNames(), held = Object.create(null), i, j;
    for (i = 0; i < KINDS.length; i++) {
      if (!holds(KINDS[i], ctx.role)) continue;
      for (j = 0; j < KINDS[i].stores.length; j++) held[KINDS[i].stores[j]] = true;
    }
    for (i = 0; i < un.length; i++) if (held[un[i]]) return true;
    return false;
  }

  /* the list region: the error (wins over loading), the skeleton, or the rows */
  function listPart(s) {
    var K = Kt();
    if (s.failed) return K.error({ title: W.t('n4ILoadFail'), act: 'inRetry' }) + (s.ix.counts.all ? listHtml(s.ix, s.ctx) : '');
    return s.loading ? K.skeleton(4) : listHtml(s.ix, s.ctx, !!s.coming || s.ix.skipped.length > 0);
  }

  function render(el, ctx) {
    var K = Kt(), u = ctx.user || {}, U = root.NextToday ? root.NextToday.util : null;
    var names = stores(ctx.role);
    var loadState = U ? U.loadTracked(ctx, names) : 'ok';
    var cache = U ? U.cacheNow() : {};
    var now = ctx.now();
    var coming = U ? U.arriving(ctx) : '';
    var ix = indexMemo(cache, ctx.role, now, u.id, coming);
    var at = U ? U.lastSyncAt() : null;
    /* A count is drawn only when every kind this role holds has been read: a kind left out is not a 0 (spec 2.4). */
    var complete = !coming && !ix.skipped.length;
    /* Until then the line under the title keeps its place, empty: drawn without it the list stood higher, and went down
       under a finger on its way to the first row. */
    var sub = coming || (!complete ? '\u00a0' : at ? W.t('n4IUpdated', [ix.counts.all, K.ago(at, now)]) : W.t('n4IWaitingN', [ix.counts.all]));
    /* The supervisor's "This week, in a sentence" (UX F14): a reader with dashboard whose home is not Today has no other
       place to see it. The owner's home is Today, which already draws it. */
    var summary = '';
    if (ctx.can('dashboard') && root.NextToday && root.NextToday.summaryBlock && root.App && typeof root.App.homes === 'function' && root.App.homes(ctx.role) && root.App.homes(ctx.role).home !== 'today') {
      root.NextToday.util.ensureLoaded(ctx, ['digest']);
      summary = root.NextToday.summaryBlock(cache, now, coming);
    }
    var loading = !!(names.length && ix.skipped.length === holdsCount(ctx.role) && ix.skipped.length > 0);
    var caps = [ctx.can('insights'), ctx.can('logIncident'), ctx.can('dashboard')].join();

    var s = el.__n4i, mount = s ? el.querySelector('[data-n4-root]') : null;
    var again = !!(s && mount && s.role === ctx.role && s.caps === caps);
    if (!again) s = el.__n4i = { r: {}, role: ctx.role, caps: caps };
    s.ctx = ctx; s.ix = ix; s.failed = readFailed(ctx, names, ix, loadState); s.loading = loading; s.names = names; s.coming = coming;

    var parts = {
      head: K.header({ title: W.t('inbox'), sub: sub, avatar: { id: u.id, name: T().avatarName(u) } }),
      chips: K.chips({
        id: 'n4Chip', on: state.chip,
        items: CHIPS.map(function (c) { return { id: c, label: chipWord(c), count: complete ? ix.counts[c] : undefined }; })
      }),
      list: listPart(s),
      sum: summary
    };
    if (again) {
      put(el, s, 'head', parts.head); put(el, s, 'chips', parts.chips); put(el, s, 'list', parts.list); put(el, s, 'sum', parts.sum);
    } else {
      el.innerHTML = '<div class="n4 n4-inbox" data-n4-root="1"><div data-r="head">' + parts.head + '</div>' +
        '<div class="n4-chipbar" data-r="chips">' + parts.chips + '</div>' +
        '<div' + (ctx.can('insights') ? ' data-control="inbox-ask"' : '') + '>' + K.search({ id: 'n4-inbox-q', placeholder: ctx.can('insights') ? W.t('n4ISearchAsk') : W.t('n4ISearch') }) + '</div>' +
        wrapControl(ctx.can('logIncident'), 'inbox-breakdown',
          '<div class="n4-list" data-n4-list data-r="list" data-control="inbox-list">' + parts.list + '</div>') +
        wrapControl(ctx.can('dashboard'), 'inbox-summary', '<div data-r="sum">' + parts.sum + '</div>') + '</div>';
      s.r = { head: parts.head, chips: parts.chips, list: parts.list, sum: parts.sum };
      var box0 = el.querySelector('#n4-inbox-q');
      if (box0) box0.value = state.q;
    }

    /* the search box: one listener per element; only the results below it are replaced */
    if (!el.__n4iWired) {
      el.__n4iWired = true;
      el.addEventListener('input', function (ev) {
        var t = ev.target, cur = el.__n4i;
        if (!t || t.id !== 'n4-inbox-q' || !cur) return;
        state.q = t.value;
        put(el, cur, 'list', listPart(cur));
      });
      el.addEventListener('keydown', function (ev) {
        var t = ev.target, cur = el.__n4i;
        if (!t || t.id !== 'n4-inbox-q' || !cur) return;
        if (ev.key === 'Enter' && cur.ctx.can('insights') && t.value.replace(/\s+/g, '')) ask(cur.ctx);
      });
    }

    K.on(el, 'n4Chip', function (b) { state.chip = String(b.args); render(el, ctx); });
    K.on(el, 'n4Item', function (b) {
      var all = s.ix.rows.concat(s.ix.unranked), id = String(b.args), r = null;
      for (var i = 0; i < all.length; i++) if (all[i].id === id) { r = all[i]; break; }
      if (r) openItem(ctx, r, b); else ctx.open('inboxItem', { id: id }, b);
    });
    K.on(el, 'n4Ask', function () { ask(ctx); });
    K.on(el, 'awList', function (b) { ctx.open('inboxAway', {}, b); });
    K.on(el, 'inRetry', function () { if (U) U.retry(ctx, names); });
  }
  function holdsCount(role) { var n = 0; for (var i = 0; i < KINDS.length; i++) if (holds(KINDS[i], role)) n++; return n; }

  /* ===== Ask (the advisor): v2/screens/attention.js send() -- Sync.ai({question}); the answer is text ========== */

  W.register({
    n4AskHead: { en: 'ASK', hi: 'पूछें' },
    n4AskTitle: { en: 'Ask: “{0}”', hi: 'पूछें: “{0}”' },
    n4AskSub: { en: 'Answer from your records', hi: 'आपके रिकॉर्ड से जवाब' },
    n4AskOffline: { en: 'Needs a connection', hi: 'कनेक्शन चाहिए' },
    n4AnswerTitle: { en: 'Answer', hi: 'जवाब' },
    n4AnswerThinking: { en: 'Thinking', hi: 'सोच रहा है' },
    n4AnswerFail: { en: 'The answer did not come back. Try again.', hi: 'जवाब नहीं आया। फिर कोशिश करें।' },
    n4AnswerFoot: { en: 'Written by Claude from your records · {0}', hi: 'आपके रिकॉर्ड से Claude ने लिखा · {0}' },
    n4TryAgain: { en: 'Try again', hi: 'फिर कोशिश करें' }
  });

  function ask(ctx) {
    var q = state.q.replace(/^\s+|\s+$/g, '');
    if (!q) return;
    if (offline()) { Kt().toast(W.t('n4AskOffline')); return; }
    ctx.open('n4Answer', { q: q });
  }

  function answerSpec(args, ctx) {
    var K = Kt(), q = String(args && args.q || '');
    var body = function (inner, foot, again) {
      return '<h3 class="n4-q">' + esc(q) + '</h3><div class="n4-card n4-answer">' + inner + '</div>' + (foot ? '<p class="k-foot">' + esc(foot) + '</p>' : '') +
        (again ? K.button({ label: W.t('n4TryAgain'), kind: 'secondary', act: 'n4Again' }) : '');
    };
    return {
      name: 'n4Answer', title: W.t('n4AnswerTitle'), detent: 'large',
      body: body('<span class="k-muted">' + esc(W.t('n4AnswerThinking')) + '</span>'),
      onOpen: function (h) {
        var run = function () {
          h.update(body('<span class="k-muted">' + esc(W.t('n4AnswerThinking')) + '</span>'));
          var s = root.Sync;
          if (!s || typeof s.ai !== 'function') { h.update(body(esc(W.t('n4AnswerFail')), '', true)); return; }
          Promise.resolve(s.ai({ question: q })).then(function (res) {
            var text = res && res.text ? String(res.text) : '';
            if (text) h.update(body(esc(text), W.t('n4AnswerFoot', [W.t('justNow')]), false));
            else h.update(body(esc(W.t('n4AnswerFail')), '', true));
          }, function () { h.update(body(esc(W.t('n4AnswerFail')), '', true)); });
        };
        K.on(h.el, 'n4Again', run);
        run();
      }
    };
  }

  /* ===== the item sheet ==================================================================================== */

  W.register({
    n4FBus: { en: 'Bus', hi: 'बस' },
    n4FWho: { en: 'Who', hi: 'कौन' },
    n4FWhen: { en: 'When', hi: 'कब' },
    n4FWhat: { en: 'What', hi: 'क्या' },
    n4FAmount: { en: 'Amount', hi: 'रकम' },
    n4FFailed: { en: 'Failed', hi: 'फ़ेल' },
    n4FPart: { en: 'Part', hi: 'पुर्ज़ा' },
    n4FMissing: { en: 'Missing', hi: 'कम' },
    n4FCount: { en: 'Count', hi: 'गिनती' },
    n4FPaper: { en: 'Paper', hi: 'कागज़' },
    n4FExpiry: { en: 'Runs out', hi: 'खत्म होता है' },
    n4FUnit: { en: 'Unit', hi: 'यूनिट' },
    n4FVendor: { en: 'Vendor', hi: 'वेंडर' },
    n4FDays: { en: 'Out for', hi: 'बाहर' },
    n4LBus: { en: 'Open the bus', hi: 'बस खोलें' },
    n4LJob: { en: 'Open the job card', hi: 'जॉब कार्ड खोलें' },
    n4LPart: { en: 'Open the part', hi: 'पुर्ज़ा खोलें' },
    n4LPerson: { en: 'Open the person', hi: 'व्यक्ति खोलें' },
    n4LChallans: { en: 'Open challans', hi: 'चालान खोलें' },
    n4LBills: { en: 'Open the bills', hi: 'बिल खोलें' },
    n4LTonight: { en: 'Open Tonight', hi: 'आज रात खोलें' },
    n4AgeBadge: { en: '{0}', hi: '{0}' },
    n4AllowOut: { en: 'Allow out', hi: 'जाने दें' },
    n4Hold: { en: 'Hold', hi: 'रोकें' },
    n4Reason: { en: 'Reason', hi: 'वजह' },
    n4ReasonPh: { en: 'For example: AC will be fixed at the Mathura stop', hi: 'जैसे: AC मथुरा स्टॉप पर ठीक होगा' },
    n4ReasonFirst: { en: 'Write a reason first', hi: 'पहले वजह लिखें' },
    n4HoldAsk: { en: 'Hold this bus?', hi: 'यह बस रोकें?' },
    n4HoldAskMsg: { en: '{0} will not leave until it is cleared.', hi: '{0} तब तक नहीं जाएगी जब तक उसे मंज़ूरी न मिले।' },
    n4MayGo: { en: '{0} may go.', hi: '{0} जा सकती है।' },
    n4IsHeld: { en: '{0} is held.', hi: '{0} रोकी गई।' },
    n4SignOff: { en: 'Sign off', hi: 'साइन-ऑफ़ करें' },
    n4SignedOff: { en: 'Signed off', hi: 'साइन-ऑफ़ हो गया' },
    n4MakeJob: { en: 'Make a job card', hi: 'जॉब कार्ड बनाएं' },
    n4NotSaved: { en: 'Not saved. Try again.', hi: 'सेव नहीं हुआ। फिर कोशिश करें।' },
    n4SavedPhone: { en: 'Saved on this phone. It will send when there is a signal.', hi: 'इस फ़ोन पर सेव हुआ। सिग्नल मिलने पर चला जाएगा।' }
  });

  function findRow(id, ctx) {
    var cache = root.NextToday ? root.NextToday.util.cacheNow() : {};
    var all = rows(cache, ctx.role, ctx.now(), ctx.user && ctx.user.id);
    for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
    return null;
  }

  function itemTitle(r) { return W.t(r.kind === 'verifyJob' ? 'n4CSignOff' : chipKey(r.chip)); }
  function chipKey(c) { return c === 'safety' ? 'n4CSafety' : c === 'money' ? 'n4CMoney' : c === 'papers' ? 'n4CPapers' : 'n4CWaiting'; }

  function factsGroup(r) {
    var K = Kt(), rowsH = [];
    r.facts.forEach(function (f) {
      if (f.value === '' || f.value === null || f.value === undefined) return;
      rowsH.push(K.row({ title: { html: '<span class="k-muted">' + esc(W.t(f.label)) + '</span>' }, right: { text: String(f.value) } }));
    });
    return rowsH.length ? K.group({ rows: rowsH }) : '';
  }

  function linksGroup(r) {
    var K = Kt();
    if (!r.links.length) return '';
    return K.group({ rows: r.links.map(function (l, i) { return K.row({ act: 'n4Link', args: String(i), title: W.t(l.word), chevron: true }); }) });
  }

  function itemBody(r, ctx) {
    var K = Kt();
    var age = r.act ? '<span class="n4-agepill">' + esc(r.act.text) + '</span>' : '';
    var head = '<div class="n4-badges">' + K.badge(itemTitle(r), r.chip === 'safety' ? 'red' : r.chip === 'money' ? 'blue' : r.chip === 'papers' ? 'purple' : 'amber') + age + '</div>' +
      '<h3 class="n4-item-t">' + esc(r.title) + '</h3><p class="n4-item-s">' + esc(r.why) + '</p>';
    var extra = '';
    if (r.kind === 'gateDecide' && ctx.can('gateDecide')) {
      extra = '<div class="k-section"><h2 class="k-section-t">' + esc(W.t('n4Reason')) + '</h2></div>' +
        '<textarea class="n4-reason" id="n4-reason" rows="3" placeholder="' + esc(W.t('n4ReasonPh')) + '"></textarea>' +
        '<p class="k-hint" id="n4-reason-hint">' + esc(W.t('n4ReasonFirst')) + '</p>';
    }
    return head + factsGroup(r) + extra + linksGroup(r) + putGroup(r, ctx);
  }

  /* One tap and no second question: it can be brought back. Not on a gate check or a driver's report (no `was`). */
  function putGroup(r, ctx) {
    if (!r.was || r.own || !ctx.can('viewAttention')) return '';
    /* a count that cannot grow, and a paper that has run out already, cannot get worse */
    var worse = r.was.length && !((r.kind === 'busPaper' || r.kind === 'crewPaper') && r.was[0]);
    var K = Kt();
    return K.group({ rows: [K.row({ act: 'awPut', icon: { name: 'clock', tone: 'grey' }, title: W.t('awPut'),
      sub: { html: '<span class="sh-wrap">' + esc(W.t(worse ? 'awPutSub' : 'awPutPlain', [dateName(ctx.now() + AWAY_MS)])) + '</span>' }, control: 'inbox-away' })] });
  }

  /* One record per row, read again just before it is written; `tap` is new for each tap, so that the server knows the
     same tap sent twice and does not start the 7 days again. */
  function writeAway(ctx, id, fields) {
    var D = root.DB, key = awayKey(id), now = ctx.now();
    if (!D) return Promise.reject(new Error('no database'));
    return Promise.resolve(D.get('meta', key)).then(function (cur) {
      var rec = Object.assign({}, cur || {}, fields, {
        key: key, tap: 't-' + now.toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36),
        at: now, by: ctx.user && ctx.user.id, updatedAt: now
      });
      return ctx.write('meta', rec).then(function () { return rec; });
    });
  }

  /* what a press on "Put away" or "Bring back" does, once however often it is pressed */
  function awayTap(b, ctx, id, fields, said, done) {
    var K = Kt();
    if (b.getAttribute('aria-disabled') === 'true') return;
    b.setAttribute('aria-disabled', 'true');
    writeAway(ctx, id, fields).then(function () {
      K.toast(offline() ? W.t('n4SavedPhone') : said);
      done();
    }, function () { b.removeAttribute('aria-disabled'); K.toast(W.t('n4NotSaved')); });
  }

  /* the rows put away: what each is about (one bus can have two), who put it away and until when, and the way back */
  function awayGroup(list, ctx) {
    var K = Kt(), users = indexById(ctx.rows('users'));
    return K.group({ rows: list.map(function (r) {
      return K.row({
        title: r.title,
        sub: { html: '<span class="sh-wrap">' + esc(r.why) + '<br>' + esc(W.t('awWho', [personName(users, r.away.by), dateName(num(r.away.until))])) + '</span>' },
        right: { html: '<button type="button" class="pf-pill" data-act="awBack" data-args="' + esc(r.id) + '">' + esc(W.t('awBack')) + '</button>' }
      });
    }) });
  }
  function wireBack(h, ctx, done) {
    Kt().on(h.el, 'awBack', function (b) { awayTap(b, ctx, String(b.args), { state: 'back' }, W.t('awIsBack'), done); });
  }
  function awayList(ctx) {
    var cache = root.NextToday ? root.NextToday.util.cacheNow() : {};
    return indexMemo(cache, ctx.role, ctx.now(), ctx.user && ctx.user.id).away;
  }

  function awaySpec(args, ctx) {
    var K = Kt();
    function body() {
      var list = awayList(ctx);
      return list.length ? awayGroup(list, ctx) : K.empty({ icon: 'check-circle', title: W.t('awNone') });
    }
    function draw(h) { h.update(body()); }
    return {
      name: 'inboxAway', title: W.t('awTitle'), detent: 'large', body: body(),
      onOpen: function (h) { wireBack(h, ctx, function () { draw(h); }); },
      fresh: draw
    };
  }

  /* The decision footer by kind (ui.md 7.3.2 table, minus Dismiss: juice.md decision 18). Each button is drawn only
     where the person may press it: gate go/hold needs gateDecide, sign-off needs verifyJob, a job card needs addJob. */
  function itemActions(r, ctx) {
    var K = Kt();
    if (r.kind === 'gateDecide' && ctx.can('gateDecide')) {
      return [
        K.button({ label: W.t('n4AllowOut'), kind: 'primary', act: 'n4Go', disabled: true, control: 'inbox-gate-go' }),
        K.button({ label: W.t('n4Hold'), kind: 'secondary', act: 'n4HoldIt', disabled: true, control: 'inbox-gate-hold' })
      ];
    }
    if (r.kind === 'verifyJob' && ctx.can('verifyJob')) return [K.button({ label: W.t('n4SignOff'), kind: 'primary', act: 'n4Sign', control: 'inbox-signoff' })];
    if (r.kind === 'unsafe' && ctx.can('addJob')) return [K.button({ label: W.t('n4MakeJob'), kind: 'primary', act: 'n4MakeJob', control: 'inbox-makejob' })];
    return null;
  }

  function itemSpec(args, ctx) {
    var id = String(args && args.id), r = findRow(id, ctx);
    if (!r) return goneSpec(id, ctx);
    var me = ctx.user && ctx.user.id;
    var acts = itemActions(r, ctx);
    return {
      name: 'inboxItem', title: itemTitle(r), detent: 'large',
      body: itemBody(r, ctx), actions: acts || undefined,
      onOpen: function (h) { if (!showGone(h, r.id, ctx) && !showSentAgain(h, r, ctx, me)) wireItem(h, r, ctx, me); },
      /* with a box for the reason it comes back at the desk as it was left (desk.js showTop) */
      onReturn: function (h) { if (!showGone(h, r.id, ctx)) showSentAgain(h, r, ctx, me); }
    };
  }

  /* An item that has left the list has been decided, and its sheet says so. A driver's report leaves it when a job card
     answers it (jobcard.js answerReport), and its sheet then leads to that card. */
  function goneSpec(id, ctx) {
    /* somebody put it away while its sheet was open (or it was opened from a place that still showed it) */
    var put = awayList(ctx).filter(function (r) { return r.id === id; });
    if (put.length) {
      return {
        name: 'inboxItem', title: W.t('awTitle'), detent: 'medium', body: awayGroup(put, ctx),
        onOpen: function (h) { wireBack(h, ctx, function () { h.close(); }); }
      };
    }
    var K = Kt(), rep = id.indexOf('unsafe:') === 0 ? indexById(ctx.rows('driverreports'))[id.slice(7)] : null;
    var card = rep && !rep._deleted && rep.jobId ? String(rep.jobId) : '';
    var gone = { links: card ? [{ word: 'n4LJob', sheet: 'job', args: { id: card, jobId: card } }] : [] };
    return {
      name: 'inboxItem', title: W.t(card ? chipKey('safety') : 'inbox'), detent: 'medium',
      body: K.empty({ icon: 'check-circle', title: W.t('n4Gone') }) + linksGroup(gone),
      onOpen: function (h) { wireLinks(h, gone, ctx); }
    };
  }

  /* The sheet of an item that has left the list, drawn again where it stands as goneSpec draws it. The phone keeps a
     report's sheet open under the job card made from it, and the desk draws a sheet again from the spec it first opened
     with each time it comes back to the top of the pane (desk.js showTop): both went on offering "Make a job card" for
     a report the card had answered, and a second press made a second card for it. Left alone: a sheet no longer on the
     page (closed, or another took its place), and one whose row is still in the list. */
  function showGone(h, id, ctx) {
    var el = h && h.el;
    if (!el || !el.isConnected || findRow(id, ctx)) return false;
    var s = goneSpec(id, ctx), ti = el.querySelector('.k-sheet-title'), act = el.querySelector('.k-sheet-act');
    if (ti) ti.textContent = s.title;
    if (act && act.parentNode) act.parentNode.removeChild(act);
    h.update(s.body);
    s.onOpen(h);
    return true;
  }

  /* THE CHECK THIS SHEET SHOWS WAS SENT TO THE OFFICE AGAIN SINCE. Somebody else held it, and the one who ran it went over
     the bus again and sent it back, still waiting, with other items failing perhaps: what the person read here is no
     longer what they would decide on. The sheet says so at its top and is drawn again where it stands from the check as
     it is now; what they typed as the reason stays, theirs to keep or change. Drawn in answer to a tap (`tapped`), both
     buttons stay off for a moment and say why: the second tap of a double tap would decide a check nobody has read. */
  var READ_MS = 1500;
  function showSentAgain(h, r, ctx, me, tapped) {
    var el = h && h.el, now = r.kind === 'gateDecide' && el && el.isConnected ? findRow(r.id, ctx) : null;
    if (!now || now.ref.sent === r.ref.sent) return false;
    var box = el.querySelector('#n4-reason'), typed = box ? box.value : '', body = el.querySelector('.k-sheet-body');
    h.update('<div class="fl-callout fl-callout-warn" role="alert">' + esc(W.t('gateSentAgain')) + '</div>' + itemBody(now, ctx));
    box = el.querySelector('#n4-reason');
    if (box) box.value = typed;
    if (body) body.scrollTop = 0;
    wireItem(h, now, ctx, me, tapped);
    return true;
  }

  function wireLinks(h, r, ctx) {
    Kt().on(h.el, 'n4Link', function (b) {
      var l = r.links[Number(b.args)];
      if (l) ctx.open(l.sheet, l.args, b);
    });
  }

  function wireItem(h, r, ctx, me, wait) {
    var K = Kt(), el = h.el;
    wireLinks(h, r, ctx);
    K.on(el, 'awPut', function (b) {
      /* `was` as this sheet showed it: what got worse since comes back at once */
      awayTap(b, ctx, r.id, { kind: r.kind, row: r.id, state: 'away', was: r.was.slice(), until: ctx.now() + AWAY_MS },
        W.t('awDone', [dateName(ctx.now() + AWAY_MS)]), function () { h.close(); });
    });
    var box = el.querySelector('#n4-reason');
    var goB = el.querySelector('[data-act="n4Go"]'), holdB = el.querySelector('[data-act="n4HoldIt"]');
    var hint = el.querySelector('#n4-reason-hint');
    var reason = function () { return box ? box.value.replace(/^\s+|\s+$/g, '') : ''; };
    /* n4Sign's guard, for two buttons: while a decision is being saved both stay off, and come back only if the save
       fails. A double tap on Allow out, or Allow out tapped while a Hold was saving, wrote the check twice and said
       so twice. It is a flag and not only the attribute because typing in the reason box hands the buttons back. */
    var busy = !!wait;                                  // drawn again under a tap (showSentAgain): off until it can have been read
    var arm = function () {
      var ok = !!reason() && !busy;
      [goB, holdB].forEach(function (x) { if (!x) return; if (ok) x.removeAttribute('aria-disabled'); else x.setAttribute('aria-disabled', 'true'); });
      if (hint) hint.hidden = !!reason();
    };
    if (box) { box.addEventListener('input', arm); arm(); }
    if (wait) {
      [goB, holdB].forEach(function (x) { if (x) x.setAttribute('data-why', W.t('gateSentAgain')); });
      root.setTimeout(function () {
        busy = false; arm();
        [goB, holdB].forEach(function (x) { if (x) x.removeAttribute('data-why'); });
      }, READ_MS);
    }
    var decide = function (v) {
      var D = root.DB;
      if (!D || !reason() || busy) return;
      busy = true; arm();
      Promise.resolve(D.get('gatechecks', r.ref.checkId)).then(function (c) {
        /* gate.js saveDecide(): the check read again -- still waiting, not this person's own, and theirs to decide */
        if (!c || c.status !== 'awaiting' || String(c.userId || '') === String(me || '') || !ctx.can('gateDecide')) { K.toast(W.t('n4Gone')); h.close(); ctx.redraw(); return null; }
        /* ... and the sending on this sheet: another one is shown, and nothing is written */
        if (sendingOf(c) !== r.ref.sent) {
          if (D.markDirty) D.markDirty('gatechecks');        // a copy another tab wrote marks nothing in this one (v2/db.js)
          return ctx.load(['gatechecks']).then(function () {
            ctx.redraw();
            if (showGone(h, r.id, ctx) || showSentAgain(h, r, ctx, me, true)) return;
            busy = false; arm(); K.toast(W.t('gateSentAgain'));
          });
        }
        var rec = Object.assign({}, c, { status: v === 'go' ? 'approved' : 'held', decision: { reason: reason() }, updatedAt: Date.now() });
        return ctx.write('gatechecks', rec).then(function () {
          K.toast(W.t(v === 'go' ? 'n4MayGo' : 'n4IsHeld', [r.title]));
          if (root.Sync && root.Sync.kick) root.Sync.kick();
          h.close();
        });
      }).then(null, function () { busy = false; arm(); K.toast(W.t('n4NotSaved')); });
    };
    K.on(el, 'n4Go', function () { decide('go'); });
    K.on(el, 'n4HoldIt', function () {
      if (!reason()) return;
      K.dialog({ title: W.t('n4HoldAsk'), body: W.t('n4HoldAskMsg', [r.title]), ok: W.t('n4Hold'), danger: true }).then(function (yes) { if (yes) decide('hold'); });
    });
    K.on(el, 'n4Sign', function (b) {
      var D = root.DB;
      if (!D || b.getAttribute('aria-disabled') === 'true') return;
      b.setAttribute('aria-disabled', 'true');
      /* jobcard.js verify(): read again; the closer never signs; three fields and nothing else */
      Promise.resolve(D.get('jobcards', r.ref.jobId)).then(function (c) {
        if (!c || c.status !== 'done' || c.verifiedBy || String(c.closedBy || '') === String(me || '')) { K.toast(W.t('n4Gone')); h.close(); ctx.redraw(); return null; }
        c.status = 'verified'; c.verifiedBy = me; c.verifiedAt = Date.now(); c.updatedAt = Date.now();
        return ctx.write('jobcards', c).then(function () { K.toast(W.t('n4SignedOff')); if (root.Sync && root.Sync.kick) root.Sync.kick(); h.close(); });
      }).then(null, function () { b.removeAttribute('aria-disabled'); K.toast(W.t('n4NotSaved')); });
    });
    K.on(el, 'n4MakeJob', function (b) {
      /* N5's `newJob` sheet; bus and fault are handed under both the names a job form would use. Once its card has
         answered the report, this sheet, which the person comes back to, shows the report answered. */
      ctx.open('newJob', { busId: r.ref.busId, bus: r.ref.busId, fault: r.ref.fault, problem: r.ref.fault, reportId: r.ref.reportId,
        onSaved: function () { showGone(h, r.id, ctx); } }, b);
    });
  }

  if (typeof App !== 'undefined') {
    App.screen('inbox', {
      word: 'inbox', icon: 'inbox', render: render,
      count: function (ctx) {
        var cache = root.NextToday ? root.NextToday.util.cacheNow() : {};
        return rows(cache, ctx.role, ctx.now(), ctx.user && ctx.user.id, root.NextToday ? root.NextToday.util.arriving(ctx) : '').length;
      },
      controls: {
        viewAttention: { id: 'inbox-list', where: 'screen' },
        insights: { id: 'inbox-ask', where: 'screen' },
        /* UX F14: the breakdown rows are behind logIncident; the supervisor's summary card is behind dashboard */
        logIncident: { id: 'inbox-breakdown', where: 'screen' },
        dashboard: { id: 'inbox-summary', where: 'screen' }
      }
    });
    App.defineSheet('inboxItem', itemSpec, {
      gateDecide: { id: 'inbox-gate-go', where: 'sheet:inboxItem' },
      verifyJob: { id: 'inbox-signoff', where: 'sheet:inboxItem' },
      addJob: { id: 'inbox-makejob', where: 'sheet:inboxItem' }
    });
    App.defineSheet('n4Answer', answerSpec);
    App.defineSheet('inboxAway', awaySpec);
  }

  var api = { dateName: dateName, dayName: dayName, clock: clock, index: index, rows: rows, stores: stores, compare: compare, openItem: openItem, whole: whole, KINDS: KINDS, BANDS: BANDS, CHIPS: CHIPS, awayKey: awayKey, CAP: CAP, TONE: TONE, ICON: ICON, _state: state };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
