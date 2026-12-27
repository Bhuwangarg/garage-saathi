/* Saathi Next: InsureWords, the one file that turns the insurance and claim rules' CODES into words. Plain script, ES5, one global.
 * Spec: docs/v2/plan/insurance-tracker-next-ui.md 2.5 (the functions), 2.6 (a refused save), 7 (Hindi), 8.1 (the words). Test: test_next_insurewords.js.
 *
 * Insure and ClaimRules answer in codes on purpose (they are v2's rule modules, shared with it). Here the codes become
 * words, so the Inbox, the list and the claim cannot word one thing three ways. This file draws nothing, reads nothing
 * but its arguments and S.user, and decides nothing: every number it says it was handed. Insure and ClaimRules are
 * looked up when a function is called, never at load.
 *
 * An id carried from v2 (v2/ui/policy.js, v2/ui/claims.js) keeps v2's text exactly, so a word has one wording in both apps.
 * W.register throws when an id is registered twice with different text: that is the tripwire. A plural pair in v2's
 * table is two ids here, `<id>` for many and `<id>One` for one, as index.html's seam for the v2 modules does it. */
var InsureWords = (function (root) {
  'use strict';

  var WORDS = {
    poBExpired: { en: 'Expired', hi: 'खत्म' },
    poBDays: { en: '{n} days', hi: '{n} दिन' },
    poBDaysOne: { en: '1 day', hi: '{n} दिन' },
    poBInsured: { en: 'Insured', hi: 'बीमा है' },
    poBNone: { en: 'None', hi: 'नहीं' },
    poBOff: { en: 'Off road', hi: 'सड़क से बाहर' },
    poBNotSeen: { en: 'Not seen', hi: 'नहीं दिखी' },
    poSubExpired: { en: 'Expired {date}, {n} days ago', hi: '{date} को खत्म, {n} दिन पहले' },
    poSubExpiredOne: { en: 'Expired {date}, 1 day ago', hi: '{date} को खत्म, {n} दिन पहले' },
    poSubNoExpiry: { en: 'Run-out date not recorded', hi: 'खत्म होने की तारीख़ दर्ज नहीं' },
    poSubNone: { en: 'No policy recorded', hi: 'कोई पॉलिसी दर्ज नहीं' },
    poSubSoon: { en: 'Runs out {date}, in {n} days', hi: '{date} को खत्म, {n} दिन में' },
    poSubSoonOne: { en: 'Runs out {date}, in 1 day', hi: '{date} को खत्म, {n} दिन में' },
    poSubToday: { en: 'Runs out today', hi: 'आज खत्म' },
    poSubInsured: { en: 'Insured to {date}', hi: '{date} तक बीमा' },
    poSubOff: { en: 'Not on the road: {reason}', hi: 'सड़क पर नहीं: {reason}' },
    poInHand: { en: 'In hand: {name}, since {date}', hi: 'काम चालू: {name}, {date} से' },
    poDetailsMissing: { en: 'Details missing', hi: 'जानकारी अधूरी' },
    poDocSending: { en: 'Document still uploading', hi: 'कागज़ अभी अपलोड हो रहा है' },
    poMissing: { en: 'Missing: {list}.', hi: 'अधूरा: {list}।' },
    poMissIns: { en: 'insurer', hi: 'बीमा कंपनी' },
    poMissDoc: { en: 'document', hi: 'कागज़' },
    poMissPrem: { en: 'premium', hi: 'प्रीमियम' },
    poPeriod: { en: '{start} to {expiry}', hi: '{start} से {expiry} तक' },
    poPeriodTo: { en: 'to {expiry}', hi: '{expiry} तक' },
    poNoNumber: { en: '(no number)', hi: '(नंबर नहीं)' },
    poOffSold: { en: 'Sold', hi: 'बिक गई' },
    poOffScrap: { en: 'Scrapped', hi: 'कबाड़ हो गई' },
    poOffDup: { en: 'Duplicate record', hi: 'दोहरा रिकॉर्ड' },
    poOffNotOurs: { en: 'Not ours', hi: 'हमारी नहीं' },
    poOffOther: { en: 'Other', hi: 'और कुछ' },
    poOffNeed: { en: 'Choose why.', hi: 'कारण चुनिए।' },
    poOffOtherWhy: { en: 'Say why', hi: 'कारण लिखिए' },
    poNeedNumber: { en: 'Type the policy number.', hi: 'पॉलिसी नंबर लिखिए।' },
    poNeedExpiry: { en: 'A policy needs the date it runs out.', hi: 'पॉलिसी के खत्म होने की तारीख़ डालिए।' },
    poStartAfter: { en: 'It cannot start after it runs out.', hi: 'यह खत्म होने के बाद शुरू नहीं हो सकती।' },
    poNeedRupees: { en: 'Write the amount in whole rupees.', hi: 'रकम पूरे रुपयों में लिखिए।' },
    poSameNumber: { en: 'This number is also on {reg}. Save it if one policy covers both.', hi: 'यह नंबर {reg} पर भी है। अगर एक पॉलिसी दोनों बसों की है तो सेव कीजिए।' },
    poSameAsOld: { en: 'This is the old policy\'s number. A renewal usually has a new one. Check it.', hi: 'यह पुरानी पॉलिसी का नंबर है। रिन्यू पर आमतौर पर नया नंबर मिलता है। जाँचिए।' },
    poPast: { en: 'This policy has already run out. The bus will still show as expired.', hi: 'यह पॉलिसी पहले ही खत्म हो चुकी है। बस अब भी खत्म दिखेगी।' },
    poOddLength: { en: 'That is {n} days of cover. Check the dates.', hi: 'यह {n} दिन का कवर है। तारीख़ें जाँचिए।' },
    pcHoursLeft: { en: '{n} hours left', hi: '{n} घंटे बाकी' },
    pcHoursLeftOne: { en: '1 hour left', hi: '{n} घंटे बाकी' },
    pcUnderHour: { en: 'Less than an hour left', hi: 'एक घंटे से कम बाकी' },
    pcHoursLate: { en: '{n} hours late', hi: '{n} घंटे देर' },
    pcHoursLateOne: { en: '1 hour late', hi: '{n} घंटे देर' },
    pcStateToldShort: { en: 'Told', hi: 'बताया' },
    pcStageNo: { en: 'Claim number in', hi: 'क्लेम नंबर मिला' },
    pcStageSurveyed: { en: 'Surveyed', hi: 'सर्वे हुआ' },
    pcStageEstimate: { en: 'Estimate sent', hi: 'एस्टीमेट भेजा' },
    pcStageApproved: { en: 'Approved', hi: 'मंज़ूर' },
    pcStagePaid: { en: 'Paid', hi: 'भुगतान हुआ' },
    pcClosedSettled: { en: 'Settled {date}', hi: 'निपटा {date}' },
    pcClosedRejected: { en: 'Rejected {date}', hi: 'नामंज़ूर {date}' },
    pcClosedWithdrawn: { en: 'Withdrawn {date}', hi: 'वापस लिया {date}' },
    pcClosedNot: { en: 'Not claimed', hi: 'क्लेम नहीं किया' },
    pcNotRecorded: { en: 'Not recorded', hi: 'दर्ज नहीं' },
    pcSurveyNeed: { en: 'Write the surveyor\'s name or the survey date.', hi: 'सर्वेयर का नाम या सर्वे की तारीख़ लिखिए।' },
    pcSurveyPhoneBad: { en: 'Write the phone in digits.', hi: 'फ़ोन अंकों में लिखिए।' },
    pcEstNeed: { en: 'Write the amount we claimed.', hi: 'क्लेम की रकम लिखिए।' },
    pcApprNeed: { en: 'Write the approved amount.', hi: 'मंज़ूर रकम लिखिए।' },
    pcPaidNeed: { en: 'Write the amount received.', hi: 'मिली रकम लिखिए।' },
    pcPaidNeedGarage: { en: 'Write which garage.', hi: 'कौन सा गैराज, लिखिए।' },
    pcAmountBad: { en: 'Write the amount in whole rupees.', hi: 'रकम पूरे रुपयों में लिखिए।' },
    pcStepNeedDate: { en: 'Choose the date.', hi: 'तारीख़ चुनिए।' },
    pcNeedWhy: { en: 'Write why.', hi: 'कारण लिखिए।' },
    meInsNeedName: { en: 'Write the insurer\'s name.', hi: 'बीमा कंपनी का नाम लिखिए।' },
    meInsSame: { en: 'An insurer with this name is already in the list.', hi: 'इस नाम की बीमा कंपनी पहले से सूची में है।' },
    meInsBadMail: { en: 'This does not look like one email address: {mail}', hi: 'यह एक ईमेल पता नहीं लगता: {mail}' },
    meInsBadCc: { en: 'This copy address does not look right: {mail}', hi: 'यह कॉपी वाला पता सही नहीं लगता: {mail}' },
    meInsBadHours: { en: 'Write the hours as a whole number, 1 to 720.', hi: 'घंटे पूरी संख्या में लिखिए, 1 से 720।' },
    inRefChanged: { en: 'Not saved: somebody else changed {reg}\'s policy first.', hi: 'सेव नहीं हुआ: {reg} की पॉलिसी पहले किसी और ने बदल दी।' },
    inRefNow: { en: 'This is what is stored now.', hi: 'अब जो सेव है, वह यही है।' },
    inRefPlain: { en: 'Not saved: the server did not accept this change to {reg}.', hi: 'सेव नहीं हुआ: सर्वर ने {reg} का यह बदलाव नहीं माना।' },
    inRefOwn: { en: 'This device still shows what you entered.', hi: 'इस डिवाइस पर अभी वही दिख रहा है जो आपने भरा था।' },
    inRefTake: { en: 'Show what is stored', hi: 'जो सेव है वह दिखाइए' },
    inRefIns: { en: 'The insurer was not saved: somebody else changed the insurers first. Choose it again.', hi: 'बीमा कंपनी सेव नहीं हुई: पहले किसी और ने बीमा कंपनियाँ बदल दीं। फिर से चुनिए।' },
    inRefAgain: { en: 'Enter it again', hi: 'फिर से भरिए' },
    inRefLeave: { en: 'Leave it as it is', hi: 'ऐसे ही रहने दीजिए' },
    inRefHead: { en: 'Not saved ({n})', hi: 'सेव नहीं हुआ ({n})' },
    inRefShort: { en: 'Somebody else changed it first', hi: 'पहले किसी और ने बदल दिया' },
    inRefRow: { en: '{reg}\'s policy', hi: '{reg} की पॉलिसी' },
    inRefInsRow: { en: 'An insurer choice', hi: 'बीमा कंपनी का चुनाव' },
    /* not in the spec's 8.1 table: the controller's ruling for a refused insurer choice that is not a stale one (Hindi is a draft) */
    inRefGarage: { en: 'Not saved: the server did not take this change to the insurers.', hi: 'सेव नहीं हुआ: सर्वर ने बीमा कंपनियों का यह बदलाव नहीं लिया।' },
    /* the old tracker's stage and cover codes, as the import sheet and the claim sheet word them (old-claims-in-app-ui.md 2.4.3, 5.2);
       settled, closed and rejected are lower case on purpose, they sit mid-sentence in the left-out list */
    ocStIntimated: { en: 'Insurer told', hi: 'बीमा कंपनी को बताया' },
    ocStRegistered: { en: 'Claim registered', hi: 'क्लेम दर्ज' },
    ocStSurvey: { en: 'Survey', hi: 'सर्वे' },
    ocStDocs: { en: 'Documents asked for', hi: 'कागज़ माँगे गए' },
    ocStApproved: { en: 'Approved', hi: 'मंज़ूर' },
    ocStPayment: { en: 'Waiting for payment', hi: 'भुगतान का इंतज़ार' },
    ocStGrievance: { en: 'Complaint filed', hi: 'शिकायत दर्ज' },
    ocStSettled: { en: 'settled', hi: 'सेटल' },
    ocStClosed: { en: 'closed', hi: 'बंद' },
    ocStRepudiated: { en: 'rejected by the insurer', hi: 'बीमा कंपनी ने खारिज किया' },
    ocModeOD: { en: 'Own damage', hi: 'अपना नुकसान' },
    ocModeTP: { en: 'Third party', hi: 'थर्ड पार्टी' },
    ocModeCashless: { en: 'Cashless', hi: 'कैशलेस' },
  };
  W.register(WORDS);

  function has(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function num(v) { return typeof v === 'number' && isFinite(v); }
  function text(v) { return typeof v === 'string' ? v.replace(/^\s+|\s+$/g, '') : (v == null ? '' : String(v).replace(/^\s+|\s+$/g, '')); }
  function rules() { return root.Insure; }
  function claims() { return root.ClaimRules; }

  /* ---------- a word, with its values ---------- */

  /* W.t(id + 'One') when n is 1 and that id is registered, else W.t(id); {n} and the other values filled. n may come in `vals`. */
  function say(id, vals, n) {
    if ((n === undefined || n === null) && vals && num(vals.n)) n = vals.n;
    var v = {}, k;
    for (k in (vals || {})) if (has(vals, k)) v[k] = vals[k];
    if (num(n)) v.n = n;
    if (n === 1) { try { return W.t(id + 'One', v); } catch (e) { /* no single form: the many form says it */ } }
    return W.t(id, v);
  }

  /* ---------- a moment, a day, as a person reads it ---------- */

  function locale() { return W.lang() === 'hi' ? 'hi-IN' : 'en-IN'; }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  /* One formatter per language, made when it is first asked for and kept: toLocaleDateString makes one on every call, and a list
     of every bus's policy names a day on each of its rows (as next/screens/inbox.js dateText; the words are the same). */
  var formats = {};
  function date(ms) {
    if (!num(ms)) return '';
    var l = locale();
    try { return (formats[l] || (formats[l] = new Intl.DateTimeFormat(l, { day: 'numeric', month: 'short', year: 'numeric' }))).format(new Date(ms)); }
    catch (e) { return ''; }
  }
  /* A day is 'YYYY-MM-DD', read as the local day it is (Insure.msOf), never through toISOString. */
  function day(d) {
    var R = rules(), ms = R ? R.msOf(R.dayOf(d)) : null;
    return ms === null ? '' : date(ms);
  }
  function time(ms) {
    if (!num(ms)) return '';
    var d = new Date(ms);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function period(start, expiry) {
    var R = rules(), e = day(expiry);
    if (!e) return '';
    return R && R.isDay(start) ? say('poPeriod', { start: day(start), expiry: e }) : say('poPeriodTo', { expiry: e });
  }

  /* ---------- where a bus's policy stands ---------- */

  var OFF_WORD = { sold: 'poOffSold', scrapped: 'poOffScrap', duplicate: 'poOffDup', notours: 'poOffNotOurs', other: 'poOffOther' };
  function offReason(reason, other) {
    if (reason === 'other' && text(other)) return text(other);
    return has(OFF_WORD, reason) ? W.t(OFF_WORD[reason]) : '';
  }

  /* Insure.stateOf's answer -> { line, badge: { text, tone } or null, tone }. Tones are the kit's: red, amber, green, grey.
     A bus not in service is never in a warning's colour (v2's rule: what its policy is, is the sentence beside it). */
  function state(st) {
    if (!st) return { line: '', badge: null, tone: 'grey' };
    var d = st.paper ? rules().dayOf(st.paper.expiry) : null, line, badge, tone;
    if (st.state === 'offroad') {
      line = say('poSubOff', { reason: offReason(st.offroad && st.offroad.reason, st.offroad && st.offroad.otherWhy) });
      badge = { text: W.t('poBOff'), tone: 'grey' }; tone = 'grey';
    } else if (st.state === 'none') {
      line = W.t('poSubNone'); badge = { text: W.t('poBNone'), tone: 'amber' }; tone = 'amber';
    } else if (!d) {
      line = W.t('poSubNoExpiry'); badge = { text: W.t('poBExpired'), tone: 'red' }; tone = 'red';
    } else if (st.state === 'expired') {
      line = say('poSubExpired', { date: day(d) }, st.days); badge = { text: W.t('poBExpired'), tone: 'red' }; tone = 'red';
    } else if (st.state === 'soon') {
      tone = st.urgent ? 'red' : 'amber';
      line = st.days === 0 ? W.t('poSubToday') : say('poSubSoon', { date: day(d) }, st.days);
      badge = { text: say('poBDays', null, st.days), tone: tone };
    } else {
      line = say('poSubInsured', { date: day(d) }); badge = { text: W.t('poBInsured'), tone: 'green' }; tone = 'green';
    }
    if (st.notSeen && st.state !== 'offroad') { badge = { text: W.t('poBNotSeen'), tone: 'grey' }; tone = 'grey'; }
    return { line: line, badge: badge, tone: tone };
  }

  var MISS_WORD = { insurer: 'poMissIns', document: 'poMissDoc', premium: 'poMissPrem' };
  function missing(st) {
    var list = (st && st.missing) || [], parts = [], i;
    for (i = 0; i < list.length; i++) if (has(MISS_WORD, list[i])) parts.push(W.t(MISS_WORD[list[i]]));
    return parts.length ? say('poMissing', { list: parts.join(', ') }) : '';
  }

  /* ---------- the form, a step, an insurer ---------- */

  var WHY_WORD = { needNumber: 'poNeedNumber', needExpiry: 'poNeedExpiry', startAfter: 'poStartAfter', needRupees: 'poNeedRupees',
                   noName: 'meInsNeedName', sameName: 'meInsSame' };
  var WARN_WORD = { sameNumber: 'poSameNumber', sameAsOld: 'poSameAsOld', past: 'poPast', oddLength: 'poOddLength' };
  var OFF_WHY = { needReason: 'poOffNeed', needWhy: 'poOffOtherWhy' };
  var INSURER_WORD = { noName: 'meInsNeedName', sameName: 'meInsSame', badMail: 'meInsBadMail', badCopy: 'meInsBadCc', badHours: 'meInsBadHours' };
  var STEP_WORD = { needSurvey: 'pcSurveyNeed', badPhone: 'pcSurveyPhoneBad', needEstimate: 'pcEstNeed', needApproved: 'pcApprNeed',
                    needPaid: 'pcPaidNeed', badAmount: 'pcAmountBad', needDate: 'pcStepNeedDate', needGarage: 'pcPaidNeedGarage', needWhy: 'pcNeedWhy' };
  var STAGE_WORD = { told: 'pcStateToldShort', number: 'pcStageNo', surveyed: 'pcStageSurveyed', estimate: 'pcStageEstimate',
                     approved: 'pcStageApproved', paid: 'pcStagePaid' };
  var CLOSED_WORD = { settled: 'pcClosedSettled', rejected: 'pcClosedRejected', withdrawn: 'pcClosedWithdrawn', notclaimed: 'pcClosedNot' };
  var STAGE_TONE = { ok: 'green', bad: 'red', neutral: 'grey' };

  /* Insure.formReason's { code, field } */
  function formWhy(p) { return p && has(WHY_WORD, p.code) ? W.t(WHY_WORD[p.code]) : ''; }
  /* one of Insure.formWarnings: { code, vals } */
  function formWarning(w) { return w && has(WARN_WORD, w.code) ? say(WARN_WORD[w.code], w.vals) : ''; }
  /* Insure.offProblem's code */
  function offWhy(code) { return has(OFF_WHY, code) ? W.t(OFF_WHY[code]) : ''; }
  /* ClaimRules.insurerProblem's { code, arg }: the address it names is in the sentence */
  function insurerWhy(p) { return p && has(INSURER_WORD, p.code) ? W.t(INSURER_WORD[p.code], { mail: p.arg === undefined ? '' : p.arg }) : ''; }
  /* ClaimRules.stepProblem's code */
  function stepWhy(code) { return has(STEP_WORD, code) ? W.t(STEP_WORD[code]) : ''; }

  /* ClaimRules.stageInfo's answer -> { text, tone }. Closed, the day written with it, else the server's time of it. */
  function stage(info) {
    if (!info) return { text: '', tone: 'grey' };
    var tone = has(STAGE_TONE, info.tone) ? STAGE_TONE[info.tone] : 'grey', txt;
    if (!info.closed) txt = has(STAGE_WORD, info.code) ? W.t(STAGE_WORD[info.code]) : '';
    else if (!has(CLOSED_WORD, info.code)) txt = '';
    else txt = W.t(CLOSED_WORD[info.code], { date: info.date ? day(info.date) : date(info.at) });
    return { text: txt, tone: tone };
  }

  /* ClaimRules.hours's answer */
  function hours(h) {
    if (!h) return '';
    if (h.late) return say('pcHoursLate', { n: h.n }, h.n);
    if (h.under) return W.t('pcUnderHour');
    return say('pcHoursLeft', { n: h.n }, h.n);
  }

  /* ---------- "somebody else changed that policy first" (spec 2.6) ---------- */

  var STALE = 'stale-unresolved';
  /* what of the garage's settings are the insurers: the list of them, and which policy is whose. The rates and the rest are in
     the same row (meta|garage), and Sync.refused() says which of its fields were changed. */
  var INSURERS = { insurers: 1, policyInsurer: 1 };
  function ofInsurers(r) { return !r.fields || !r.fields.length || r.fields.some(function (f) { return has(INSURERS, String(f).split('/')[0]); }); }

  /* Where a refused key belongs: { bus: id, policy: bool } for a bus or one of its policy records, { garage: true } for the
     insurers (the garage's settings, when it was they that were changed: ofInsurers), null for anything else (Profile words those). */
  function keyOf(key) {
    var i = String(key).indexOf('|'), store = i > 0 ? key.slice(0, i) : '', id = i > 0 ? key.slice(i + 1) : '', m;
    if (store === 'buses') return { bus: id, policy: false };
    if (store === 'meta' && id === 'garage') return { garage: true };
    if (store === 'policies') {
      m = /^po-(.+)-\d{4}-\d{2}-\d{2}$/.exec(id) || /^(?:off|hand)-(.+)$/.exec(id);
      if (m) return { bus: m[1], policy: true };
    }
    return null;
  }

  /* The refused keys (Sync.refused()), grouped by bus: [{ busId, reg, keys, kind, line, more, reason }] in the order the keys
     came. kind is changed (the office: the server's copy is what is stored), own (owner, supervisor: his copy is still on the
     device), insurer, or plain (any other reason). A key whose author is somebody else is left out: only he can clear it. */
  function refusals(list, buses, role, me) {
    var u = root.S && root.S.user;
    role = role || (u && u.role) || '';
    if (me === undefined || me === null) me = u && u.id;
    if (me && typeof me === 'object') me = me.id;
    var R = rules(), C = claims(), groups = [], byBus = {}, rows = [], i, g;
    for (i = 0; i < (list || []).length; i++) {
      var r = list[i], at = r && keyOf(r.key);
      if (!at) continue;
      if (r.by && me && r.by !== me) continue;
      if (at.garage) { if (ofInsurers(r)) groups.push({ garage: true, keys: [r.key], stale: r.reason === STALE, reason: r.reason }); continue; }
      g = byBus[at.bus];
      if (!g) { g = byBus[at.bus] = { busId: at.bus, keys: [], bus: false, policy: false, stale: true, reason: r.reason }; groups.push(g); }
      g.keys.push(r.key);
      if (at.policy) g.policy = true; else g.bus = true;
      if (r.reason !== STALE) { g.stale = false; g.reason = r.reason; }
    }
    for (i = 0; i < groups.length; i++) {
      g = groups[i];
      if (g.garage) {
        rows.push({ busId: null, reg: '', keys: g.keys, kind: g.stale ? 'insurer' : 'plain', reason: g.reason,
                    line: g.stale ? W.t('inRefIns') : W.t('inRefGarage'), more: g.stale ? '' : text(g.reason) });
        continue;
      }
      var bus = null, b;
      for (b = 0; b < (buses || []).length; b++) if (buses[b] && buses[b].id === g.busId) { bus = buses[b]; break; }
      /* a bus's own key counts only when the bus has a policy paper, or a policy of it is refused too */
      if (!g.policy && !(bus && C && C.paperInForce(bus))) continue;
      var reg = bus && R ? R.regOf(bus) : g.busId, kind = !g.stale ? 'plain' : (role === 'office' ? 'changed' : 'own'), line, more;
      if (kind === 'plain') { line = W.t('inRefPlain', { reg: reg }); more = text(g.reason); }
      else {
        line = W.t('inRefChanged', { reg: reg });
        more = kind === 'own' ? W.t('inRefOwn') : (g.policy ? '' : W.t('inRefNow'));
      }
      rows.push({ busId: g.busId, reg: reg, keys: g.keys, kind: kind, line: line, more: more, reason: g.reason });
    }
    return rows;
  }

  var TRACKER_STAGE = {
    intimated: 'ocStIntimated', registered: 'ocStRegistered', survey: 'ocStSurvey', surveyed: 'ocStSurvey', docs: 'ocStDocs',
    approved: 'ocStApproved', payment: 'ocStPayment', grievance: 'ocStGrievance',
    settled: 'ocStSettled', closed: 'ocStClosed', repudiated: 'ocStRepudiated'
  };
  var TRACKER_COVER = { od: 'ocModeOD', tp: 'ocModeTP', cashless: 'ocModeCashless' };

  /* The old tracker's stage code in words. A code not in the table is shown as the tracker wrote it, never hidden. */
  function trackerStage(code) {
    var c = code == null ? '' : String(code).trim();
    if (!c) return '';
    var id = TRACKER_STAGE[c.toLowerCase()];
    return id ? W.t(id) : c.charAt(0).toUpperCase() + c.slice(1);
  }

  /* The cover codes in words, joined ', '. One string is split on commas; an unknown code stays as written. */
  function cover(codes) {
    var list = codes == null ? [] : (Array.isArray(codes) ? codes : String(codes).split(','));
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i] == null ? '' : String(list[i]).trim();
      if (!c) continue;
      var id = TRACKER_COVER[c.toLowerCase()];
      out.push(id ? W.t(id) : c);
    }
    return out.join(', ');
  }

  var api = {
    say: say, date: date, day: day, time: time, period: period, state: state, missing: missing, offReason: offReason,
    formWhy: formWhy, formWarning: formWarning, offWhy: offWhy, insurerWhy: insurerWhy, stepWhy: stepWhy, stage: stage, hours: hours,
    refusals: refusals, trackerStage: trackerStage, cover: cover
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
