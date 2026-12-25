/* Garage Saathi v2: Policies, the register, and "Fill in policies" (the walk). Plain script, no module system.
 * Test: test_v2_policies.js. Spec: docs/v2/plan/insurance-tracker-ui.md 2, 3, 10, 11;
 * docs/v2/plan/insurance-tracker-frontend-slices.md IN3; docs/v2/plan/insurance-tracker-ux.md 3 A and B.
 *
 * "Which buses are not insured, and which run out soon?" The register answers it with five counts and one list in
 * need order: Expired (longest first), No policy recorded, Renew soon, Insured, Not on the road. The order IS the
 * filter: there are no tabs, no filter and no sort, only a search by registration.
 *
 * ONLY BUSES IN SERVICE ARE COUNTED (insurance-tracker-owner-answers.md 1): seen by GPS, redBus or a fuel fill in 30
 * days. The others are the last section, "Not seen in 30 days", in no count. Opening the screen asks the server which
 * those are (Policy.refreshActive); until this device has had an answer every bus is counted and the register says so.
 * Buses running with no record are one line at the top, for whoever may add a bus.
 *
 * THIS FILE DECIDES NOTHING ABOUT INSURANCE. v2/ui/policy.js (`Policy`) is the one place that knows whether a bus is
 * insured, how long ago it lapsed, which section it is in, the order inside a section, which buses the walk takes
 * and in what order, how a row reads and how its badge looks. The screen asks (listOf, walkList, stateOf,
 * stateSentence, badgeHtml) and draws; the policy form, its listeners and the one save are Policy's too (formHtml,
 * formWire, save, markOff), so the walk and the sheets cannot write a policy two ways.
 *
 * THE WALK is a view of this screen, route `policies` with `{ walk: 1 }`: one bus at a time, the bus card beside the
 * shared form, Save and next / Skip / Not on the road. Its list is Policy.walkList, built once when it opens (M is
 * fixed). Each bus is read again from the device before it is drawn, and passed over, with the line saying who filled
 * it, when it has gained a current policy or an off-the-road mark meanwhile. After a save the next form opens with
 * the insurer, cover and the two dates of the bus just saved (owner's answer 5) and NEVER its number, premium, IDV or
 * document: those are one bus's own, and a carried number would be one policy written onto two buses.
 *
 * "Bus {n} of {m}" counts the buses settled: saved, marked off the road, passed over, or skipped for the second time.
 * A first Skip settles nothing (the bus waits at the end of the list), so the counter does not move for it.
 *
 * A BACKGROUND REDRAW MUST NOT EAT THE FORM. boot.js redraws the screen on every sync tick once the cursor is out of a
 * field (Save and next has it, for one), and a redraw from the string would drop what is typed and the document
 * chosen. So the walk's main column is one element kept for the walk's life: a redraw draws an empty slot where it
 * goes and the element is put back into the slot as soon as the frame has inserted the body, with the focus where it
 * was. Moving to the next bus redraws only the counter, the status line, the card and the form, never the frame.
 *
 * Route params, each once per arrival: `walk: 1` opens the walk (Attention's counted row, the Fill button); `bus` with
 * `sheet: 'renew'` draws the register with that bus's Renew sheet on top (Attention's per-bus row); `bus` alone opens
 * that bus's policy sheet.
 */
(function (root) {
  'use strict';

  var ID = 'policies';

  /* Held at every screen file by predeploy-gate.sh: a field must never reach the row handler. The search box and the
   * walk's form are fields; the form's own presses are Policy.formWire's, on its own element. */
  var FIELDS = 'input, select, textarea, label, .num';

  var CAP = 200;                       // rows across all sections, then "Show {n} more" (UI 2.4)
  var INS_NK = '_nk', INS_NEW = '_new';   // Policy's insurer select values that are not an insurer id (policy.js INS_*)

  /* ====================================================================== *
   * WORDS: UI 2, 3 and 10. Hindi is the spec's [HI DRAFT], for the owner to read once.
   * poMore, poOffBtn, poNoNumber, poFrom, poSaving and poNotSaved are Policy's and are drawn through Policy.say.
   * ====================================================================== */

  var WORDS = {
    // The screen's own name: `Caps.SCREENS.policies.word`. Nothing else registers it (test_v2_words.js).
    scPolicies: { en: 'Policies', hi: 'पॉलिसियाँ' },  // [HI DRAFT]
    poCountBuses: { en: { one: '1 bus', other: '{n} buses' }, hi: '{n} बसें' },  // [HI DRAFT]
    poAsOf: { en: 'No connection. Last updated {time}.', hi: 'कनेक्शन नहीं। आख़िरी अपडेट {time}।' },  // NEW (draft), Buses' bsOffHead
    poCExpired: { en: 'Expired', hi: 'खत्म हो चुकी' },  // [HI DRAFT]
    poCNone: { en: 'No policy recorded', hi: 'कोई पॉलिसी दर्ज नहीं' },  // [HI DRAFT]
    poCSoon: { en: 'Renew soon', hi: 'जल्दी रिन्यू करें' },  // [HI DRAFT]
    poCInsured: { en: 'Insured', hi: 'बीमा है' },  // [HI DRAFT]
    poCOff: { en: 'Not on the road', hi: 'सड़क पर नहीं' },  // [HI DRAFT]
    poFill: { en: 'Fill in policies', hi: 'पॉलिसियाँ भरें' },  // [HI DRAFT]
    poFillN: { en: { one: 'Fill in policies (1 bus)', other: 'Fill in policies ({n} buses)' }, hi: 'पॉलिसियाँ भरें ({n} बसें)' },  // [HI DRAFT]
    poFillHint: { en: 'One bus after another. Stop whenever you like; it starts again at the first bus still without a policy.',
                  hi: 'एक के बाद एक बस। जब चाहें रुकिए; अगली बार यह उस पहली बस से शुरू होगा जिसकी पॉलिसी अभी नहीं है।' },  // [HI DRAFT]
    poSearch: { en: 'Search registration', hi: 'रजिस्ट्रेशन खोजें' },  // [HI DRAFT]
    poSecExpired: { en: 'Expired ({n})', hi: 'खत्म हो चुकी ({n})' },  // [HI DRAFT]
    poSecNone: { en: 'No policy recorded ({n})', hi: 'कोई पॉलिसी दर्ज नहीं ({n})' },  // [HI DRAFT]
    poSecSoon: { en: 'Renew soon ({n})', hi: 'जल्दी रिन्यू करें ({n})' },  // [HI DRAFT]
    poSecInsured: { en: 'Insured ({n})', hi: 'बीमा है ({n})' },  // [HI DRAFT]
    poSecOff: { en: 'Not on the road ({n})', hi: 'सड़क पर नहीं ({n})' },  // [HI DRAFT]
    poSecNotSeen: { en: 'Not seen in 30 days ({n})', hi: '30 दिन से नहीं दिखीं ({n})' },  // NEW (draft)
    poNotSeenWhy: { en: 'No GPS, redBus duty or fuel fill in 30 days. These are not counted above.',
                    hi: '30 दिन में न GPS, न redBus ड्यूटी, न डीज़ल। ये ऊपर की गिनती में नहीं हैं।' },  // NEW (draft)
    poNotChecked: { en: 'Could not check which buses are running, so every bus is counted.',
                    hi: 'कौन सी बसें चल रही हैं, यह पता नहीं चल सका, इसलिए हर बस गिनी गई है।' },  // NEW (draft)
    poUnlisted: { en: { one: '1 bus is running but is not in the bus list: {regs}', other: '{n} buses are running but are not in the bus list: {regs}' },
                  hi: '{n} बसें चल रही हैं पर बसों की सूची में नहीं हैं: {regs}' },  // NEW (draft)
    poRegsMore: { en: 'and {n} more', hi: 'और {n}' },  // NEW (draft)
    poRegsFewer: { en: 'Show fewer', hi: 'कम दिखाएँ' },  // NEW (draft)
    poShown: { en: '{shown} shown. {more} more.', hi: '{shown} दिखाई गईं। {more} और।' },  // [HI DRAFT]
    poEmpty: { en: 'No buses yet', hi: 'अभी कोई बस नहीं' },  // [HI DRAFT]
    poEmptyHint: { en: 'Buses added on the Buses screen appear here.', hi: 'बसें स्क्रीन पर जोड़ी गई बसें यहाँ दिखेंगी।' },  // [HI DRAFT]
    poNoMatch: { en: 'Nothing matched {q}', hi: '{q} से कुछ नहीं मिला' },  // [HI DRAFT]
    poReadFail: { en: 'Could not read the buses on this device.', hi: 'इस डिवाइस पर बसें नहीं पढ़ सके।' },  // [HI DRAFT]
    // The walk (UI 3).
    poStop: { en: 'Stop for now', hi: 'अभी रुकिए' },  // [HI DRAFT]
    poPassed: { en: 'Passed over {reg}: {name} entered it at {time}.', hi: '{reg} छोड़ी: {name} ने {time} बजे भर दी।' },  // [HI DRAFT]
    poPassedAnon: { en: 'Passed over {reg}: it was filled in meanwhile.', hi: '{reg} छोड़ी: इसे इस बीच भर दिया गया।' },  // NEW (draft): no name to give
    poWalkN: { en: 'Bus {n} of {m}', hi: 'बस {n} / {m}' },  // [HI DRAFT]
    poSavedLine: { en: 'Saved {reg}.', hi: '{reg} सेव हुई।' },  // [HI DRAFT]
    poSkippedLine: { en: 'Skipped {reg}.', hi: '{reg} छोड़ी।' },  // [HI DRAFT]
    poOffLine: { en: '{reg} marked not on the road.', hi: '{reg} सड़क पर नहीं, दर्ज हुआ।' },  // [HI DRAFT]
    poDocsUp: { en: { one: '1 document still uploading. You can go on.', other: '{n} documents still uploading. You can go on.' },
                hi: '{n} कागज़ अभी अपलोड हो रहे हैं। आप आगे बढ़ सकते हैं।' },  // [HI DRAFT]
    poNoMake: { en: 'Make not recorded', hi: 'मेक दर्ज नहीं' },  // [HI DRAFT]
    poSeated: { en: 'Seated: {names}', hi: 'सीट पर: {names}' },  // [HI DRAFT]
    poNobody: { en: 'Nobody seated', hi: 'कोई सीट पर नहीं' },  // [HI DRAFT]
    poLast: { en: 'Last policy: {number}, ran to {date}', hi: 'पिछली पॉलिसी: {number}, {date} तक' },  // [HI DRAFT]
    poNever: { en: 'No policy ever recorded', hi: 'कभी कोई पॉलिसी दर्ज नहीं' },  // [HI DRAFT]
    poDrive: { en: 'Open its Drive folder', hi: 'इसका ड्राइव फ़ोल्डर खोलें' },  // [HI DRAFT]
    poNoDrive: { en: 'No Drive folder linked.', hi: 'कोई ड्राइव फ़ोल्डर नहीं जुड़ा।' },  // [HI DRAFT]
    poSaveNext: { en: 'Save and next', hi: 'सेव करें और अगली' },  // [HI DRAFT]
    poSkip: { en: 'Skip', hi: 'छोड़िए' },  // [HI DRAFT]
    poLeaveAsk: { en: 'Leave {reg} without saving?', hi: '{reg} को बिना सेव किए छोड़ें?' },  // [HI DRAFT]
    poLeaveYes: { en: 'Leave', hi: 'छोड़ दीजिए' },  // [HI DRAFT]
    poLeaveNo: { en: 'Stay', hi: 'रुकिए' },  // [HI DRAFT]
    poDocFailedLater: { en: '{reg}: the document did not send. Attach it again from its policy.',
                        hi: '{reg}: कागज़ नहीं गया। उसकी पॉलिसी से फिर लगाइए।' },  // [HI DRAFT]
    poWalkDone: { en: 'Done for now', hi: 'अभी के लिए हो गया' },  // [HI DRAFT]
    poWalkTally: { en: '{saved} saved, {skipped} skipped, {off} marked not on the road.',
                   hi: '{saved} सेव हुईं, {skipped} छोड़ी गईं, {off} सड़क पर नहीं।' },  // [HI DRAFT]
    poWalkAgain: { en: { one: 'Go through the 1 skipped again', other: 'Go through the {n} skipped again' },
                   hi: 'छोड़ी गई {n} बसें फिर से देखिए' },  // [HI DRAFT]
    poBack: { en: 'Back to Policies', hi: 'पॉलिसियों पर वापस' },  // [HI DRAFT]
    poWalkNone: { en: 'Every bus on the road has a policy recorded.', hi: 'सड़क पर चल रही हर बस की पॉलिसी दर्ज है।' }  // [HI DRAFT]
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

  // A count named in the values is the count: w() takes it as its second argument and strips a {n} it was not given.
  function say(id, vals, n) {
    register();
    if ((n === undefined || n === null) && vals && vals.n !== undefined) n = vals.n;
    var s;
    if (registered && typeof root.w === 'function') s = root.w(id, n);
    else {
      var e = WORDS[id].en;
      s = typeof e === 'string' ? e : (n === 1 ? e.one : e.other);
      if (n !== undefined && n !== null) s = String(s).replace(/\{n\}/g, String(n));
    }
    return vals ? put(s, vals) : s;
  }
  // Policy's own words (poMore, poOffBtn, poNoNumber, poSaving, poNotSaved and a save's refusal).
  function pSay(id, vals, n) { var P = root.Policy; return P && typeof P.say === 'function' ? P.say(id, vals, n) : ''; }

  /* ====================================================================== *
   * small helpers
   * ====================================================================== */

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function draw(name, size) { return typeof root.icon === 'function' ? root.icon(name, { size: size }) : ''; }
  function fig(v, o) { return typeof root.figure === 'function' ? root.figure(v, o) : String(v); }
  function num(v) { return typeof v === 'number' && isFinite(v); }
  function text(v) { return v == null ? '' : String(v).replace(/^\s+|\s+$/g, ''); }
  function rowsOf(m, name) {
    var a = m && m.cache && m.cache[name];
    return (a && typeof a.length === 'number') ? a : [];
  }
  function hhmm(ms) {
    if (!num(ms)) return '';
    var d = new Date(ms), h = d.getHours(), mi = d.getMinutes();
    return (h < 10 ? '0' : '') + h + ':' + (mi < 10 ? '0' : '') + mi;
  }
  function lastSyncAt() {
    var s = root.Sync;
    if (!s || typeof s.info !== 'function') return null;
    try { var i = s.info(); return i && i.lastSyncAt ? i.lastSyncAt : null; } catch (e) { return null; }
  }
  function nowMs() { var s = root.Sync; try { return s && typeof s.now === 'function' ? s.now() : Date.now(); } catch (e) { return Date.now(); } }
  // Policy's rule for "no connection" (policy.js offline()), so the form drawn and the save agree about the insurer.
  function offlineNow() {
    var s = root.Sync, i = {};
    try { i = s && typeof s.info === 'function' ? s.info() : {}; } catch (e) { i = {}; }
    return !!((i && i.status === 'offline') || (root.navigator && root.navigator.onLine === false));
  }
  function regOf(bus) { return text(bus && bus.regNo) || String((bus && bus.id) || ''); }
  function kick() { var s = root.Sync; if (s && typeof s.kick === 'function') { try { s.kick(); } catch (e) { /* the next tick sends it */ } } }
  function toast(t, kind) { var V = root.V2; if (V && typeof V.toast === 'function') V.toast(t, { kind: kind }); }
  function locale() { var W = root.W; return W && typeof W.lang === 'function' && W.lang() === 'hi' ? 'hi-IN' : 'en-IN'; }
  // A paper's expiry (local-midnight ms, or 'YYYY-MM-DD') as the day it names.
  function dayWords(v) {
    var d = null;
    if (num(v)) d = new Date(v);
    else if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) d = new Date(Number(v.slice(0, 4)), Number(v.slice(5, 7)) - 1, Number(v.slice(8, 10)));
    if (!d || !isFinite(d.getTime())) return '';
    try { return d.toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) { return ''; }
  }

  // The search: Buses' matching, on the registration only (case and spaces ignored, any part of it).
  function squash(s) { return String(s == null ? '' : s).replace(/[^A-Za-z0-9]/g, '').toUpperCase(); }
  function pad(s, n) { var out = String(s); while (out.length < n) out = '0' + out; return out; }
  function normReg(s) {
    var n = squash(s), m = /^([A-Z]{2})(\d{1,2})([A-Z]{1,3})(\d{1,4})$/.exec(n);
    return m ? m[1] + pad(m[2], 2) + m[3] + pad(m[4], 4) : n;
  }
  function matches(bus, q) {
    if (q === '') return true;
    var reg = regOf(bus);
    return squash(reg).indexOf(squash(q)) >= 0 || normReg(reg).indexOf(normReg(q)) >= 0;
  }

  function doc() { return root.document || null; }
  function screenNode() { var d = doc(); return d && typeof d.getElementById === 'function' ? d.getElementById('screen') : null; }
  function isLive(node) {
    if (!node) return false;
    if (typeof node.isConnected === 'boolean') return node.isConnected;
    var d = doc();
    return !!(d && d.documentElement && typeof d.documentElement.contains === 'function' && d.documentElement.contains(node));
  }
  function focusEl(el) { if (el && typeof el.focus === 'function') { try { el.focus(); } catch (e) { /* not focusable now */ } } }
  function find(sel) { var s = screenNode(); return s && typeof s.querySelector === 'function' ? s.querySelector(sel) : null; }
  function setText(el, t) { if (el) el.textContent = t; }
  // One string, one insert: the frame's own way (shell.js put), for the walk's column and the off panel.
  function fill(el, html) {
    if (!el || typeof el.insertAdjacentHTML !== 'function') return false;
    el.innerHTML = '';
    el.insertAdjacentHTML('afterbegin', html);
    return true;
  }
  function here() {
    var c = root.Router && typeof root.Router.current === 'function' ? root.Router.current() : null;
    return !!(c && c.id === ID);
  }

  /* ====================================================================== *
   * THE REGISTER: the model, every rule asked of Policy
   * ====================================================================== */

  // The five tiles in the spec's order (UI 2.1 table), each with its section's heading word. Presentation only: which
  // section a bus is in, and the order of the list, are Policy.listOf's.
  var TILES = [
    { key: 'expired', word: 'poCExpired', tone: 'bad' },
    { key: 'none', word: 'poCNone', tone: 'warn' },
    { key: 'soon', word: 'poCSoon', tone: 'warn' },
    { key: 'insured', word: 'poCInsured', tone: 'ok' },
    { key: 'offroad', word: 'poCOff', tone: 'dim' }
  ];
  var SEC_WORD = { expired: 'poSecExpired', none: 'poSecNone', soon: 'poSecSoon', insured: 'poSecInsured', offroad: 'poSecOff', notseen: 'poSecNotSeen' };

  var shown = CAP;                     // rows drawn across the sections; "Show {n} more" raises it
  var failed = false;                  // the device read was refused: drawn as the error state, not as "no buses"
  var query = '';                      // the search box, kept here so a redraw keeps it
  var cacheRef = null;                 // the cache the last draw read (the walk's names, seats, and other buses)

  function mayAddBus() {
    var C = root.Caps, u = root.S && root.S.user;
    return !!(C && typeof C.can === 'function' && u && C.can(u.role, 'addBus'));
  }

  function model(m) {
    register();
    var P = root.Policy;
    var loading = !(m && m.cache) || !P || m.cache.buses === undefined || m.cache[P.STORE] === undefined;
    var base = {
      loading: loading, failed: failed, density: (m && m.density) || 'yard',
      offline: !!(m && m.offline), stale: !!(m && m.stale), at: lastSyncAt(),
      buses: 0, counts: null, sections: [], q: text(query), matched: 0, notSeen: 0, checked: true, unlisted: []
    };
    if (loading) return base;
    var read = function (name) { return rowsOf(m, name); };
    var l = P.listOf(read, nowMs()), i;
    base.counts = l.counts;
    base.notSeen = l.notSeen;
    base.checked = l.checked;
    if (mayAddBus()) base.unlisted = l.unlisted;
    for (i = 0; i < TILES.length; i++) base.buses += l.counts[TILES[i].key] || 0;
    // Search filters every bus before the cap; the sections keep Policy's order and Policy's order inside each.
    for (i = 0; i < l.sections.length; i++) {
      var rows = l.sections[i].rows;
      if (base.q) rows = rows.filter(function (r) { return matches(r.bus, base.q); });
      if (!rows.length) continue;
      base.sections.push({ key: l.sections[i].key, rows: rows });
      base.matched += rows.length;
    }
    return base;
  }

  /* ====================================================================== *
   * RENDER the register: one string, one insert
   * ====================================================================== */

  function head(v) {
    if (v.loading) {
      return '<p class="bs-fresh">' + esc(typeof root.w === 'function' ? root.w('loading') : '') + '</p>';
    }
    var count = fig(v.buses, { at: v.offline ? null : v.at, stale: v.stale,
                               format: function (n) { return say('poCountBuses', null, n); } });
    var off = v.offline
      ? ' <span class="bs-off">' + draw('offline', 14) + ' ' + esc(say('poAsOf', { time: hhmm(v.at) })) + '</span>'
      : '';
    return '<p class="bs-fresh">' + count + off + '</p>';
  }

  // What the counts below do not say: the buses running with no record, and that nobody could say which are running.
  // Of those buses REGS are named and the rest are behind a press: on a phone every one is more of a line the list is under.
  var REGS = 4, regsOpen = false;
  function notesHtml(v) {
    var n = v.unlisted.length, rest = n - REGS, out = '';
    if (n) {
      out += '<p class="pe-claim-why">' + draw('warn', 14) + ' <span>'
        + esc(say('poUnlisted', { regs: (regsOpen ? v.unlisted : v.unlisted.slice(0, REGS)).join(', ') }, n))
        + (rest > 0 ? ' <button type="button" class="btn btn-quiet" data-act="poRegs" aria-expanded="' + regsOpen + '">'
          + esc(regsOpen ? say('poRegsFewer') : say('poRegsMore', null, rest)) + '</button>' : '') + '</span></p>';
    }
    if (!v.checked) out += '<p class="pe-claim-src">' + esc(say('poNotChecked')) + '</p>';
    return out ? '<div class="po-notes">' + out + '</div>' : '';
  }

  function tilesHtml(v) {
    var out = '<div class="po-counts">', i;
    for (i = 0; i < TILES.length; i++) {
      var t = TILES[i], n = v.counts[t.key] || 0;
      out += '<button type="button" class="po-count ' + t.tone + '" data-act="poCount" data-po-sec="' + t.key + '"'
        + (n ? '' : ' aria-disabled="true"') + '><span class="stat"><span class="k">' + esc(say(t.word)) + '</span>'
        + '<span class="v">' + fig(n) + '</span></span></button>';
    }
    return out + '</div>';
  }

  // The row's colour: bad expired or urgent, warn none or soon, ok insured, dim off the road (UI 2.2) or not seen.
  function toneOf(st) {
    if (st.notSeen) return 'dim';
    if (st.state === 'expired' || (st.state === 'soon' && st.urgent)) return 'bad';
    if (st.state === 'none' || st.state === 'soon') return 'warn';
    return st.state === 'insured' ? 'ok' : 'dim';
  }

  function rowHtml(r, desk) {
    var P = root.Policy, st = r.st;
    return '<button type="button" class="v2row po-row" data-po-bus="' + esc(r.bus.id) + '" title="' + esc(P.stateSentence(st)) + '">'
      + '<span class="lead ' + toneOf(st) + '">' + draw('shield', desk ? 16 : 20) + '</span>'
      + '<div class="txt"><div class="t">' + esc(regOf(r.bus)) + '</div>'
      + '<div class="sub">' + P.stateSentence(st, { html: true }) + '</div></div>'
      + '<div class="act">' + P.badgeHtml(st) + '</div></button>';
  }

  // The sections and their rows, up to `shown` across all of them; a section split by the cap keeps its heading once.
  function listHtml(v) {
    if (v.q && !v.matched) {
      return typeof root.emptyState === 'function' ? root.emptyState(say('poNoMatch', { q: v.q }), { icon: 'search' }) : '';
    }
    var desk = v.density === 'desk', left = shown, out = '', i, j;
    for (i = 0; i < v.sections.length && left > 0; i++) {
      var s = v.sections[i], take = Math.min(left, s.rows.length);
      out += '<h2 class="po-sec" tabindex="-1" data-po-sec="' + s.key + '">' + esc(say(SEC_WORD[s.key], { n: s.rows.length })) + '</h2>';
      if (s.key === 'notseen') out += '<p class="pe-claim-src">' + esc(say('poNotSeenWhy')) + '</p>';
      for (j = 0; j < take; j++) out += rowHtml(s.rows[j], desk);
      left -= take;
    }
    var drawn = Math.min(shown, v.matched), more = v.matched - drawn;
    if (more > 0) {
      var next = Math.min(CAP, more);
      out += '<p class="pe-claim-src">' + esc(say('poShown', { shown: drawn, more: more })) + '</p>'
        + '<button type="button" class="btn" data-act="poMore">' + esc(pSay('poMore', { n: next }, next)) + '</button>';
    }
    return out;
  }

  function registerHtml(v) {
    // A refused read wins over loading: the store never arrives, and a skeleton for ever is not an answer.
    if (v.failed) return typeof root.errorState === 'function' ? root.errorState(say('poReadFail'), retry) : '';
    if (v.loading) return head(v) + (typeof root.skeleton === 'function' ? root.skeleton(v.density === 'desk' ? 20 : 8) : '');
    var none = !v.buses && !v.notSeen;
    if (none && v.offline) return typeof root.offlineState === 'function' ? root.offlineState() : '';
    if (none) {
      return typeof root.emptyState === 'function' ? root.emptyState(say('poEmpty'), { icon: 'bus', hint: say('poEmptyHint') }) : '';
    }
    var n = (v.counts.expired || 0) + (v.counts.none || 0);
    var fillBtn = n > 0 ? '<button type="button" class="btn btn-primary" data-act="poFill">' + esc(say('poFillN', null, n)) + '</button>' : '';
    var hint = n > 0 ? '<p class="pe-claim-src">' + esc(say('poFillHint')) + '</p>' : '';
    var box = '<label class="field bs-find"><span class="sr-only">' + esc(say('poSearch')) + '</span>'
      + '<input type="search" autocomplete="off" data-po-find value="' + esc(query) + '"'
      + ' placeholder="' + esc(say('poSearch')) + '"></label>';
    var out = '<div class="po-top">' + head(v) + notesHtml(v) + '</div>' + tilesHtml(v);
    // A phone: Fill above the search. A desk: beside it in .po-bar, the hint under the bar (UI 2.1, 2.3).
    if (v.density === 'desk') out += '<div class="po-bar">' + box + fillBtn + '</div>' + hint;
    else out += fillBtn + hint + '<div class="po-bar">' + box + '</div>';
    return out + '<div class="po-results" data-po-results>' + listHtml(v) + '</div>';
  }

  /* ====================================================================== *
   * THE WALK: its state, kept here for the walk's life
   * ====================================================================== */

  /* { queue: ids still to settle (not the one drawn), M, again: {id: true} skipped once, cur: the bus drawn,
   *   carried: { fromReg, insurer, newInsurer, cover, start, expiry } or null, line: the last thing that happened,
   *   tally: { saved, skipped, off }, skipped: ids skipped twice, uploading: documents still on their way,
   *   done, none: nothing to walk when it opened, token: the read in flight, node / unwire / hooks: the kept column,
   *   focus: where the focus goes after the next draw, saving } */
  var walk = null;
  var pendingFocus = null;             // 'fill': back on the register from the walk, the focus goes to Fill (UI 3.4)
  var focusWas = null;                 // what had the focus when the frame redrew over the kept column
  var settling = false;
  var opened = null;                   // the route's bus/sheet already opened, so a redraw does not open it again

  function newWalk(ids, carried) {
    var w = { queue: ids.slice(), M: ids.length, again: {}, cur: null, carried: carried || null, line: '',
              tally: { saved: 0, skipped: 0, off: 0 }, skipped: [], uploading: 0, done: ids.length === 0,
              none: ids.length === 0, token: 0, node: null, unwire: null, hooks: null, focus: 'next', saving: false };
    w.hooks = hooksFor(w);
    return w;
  }

  function dropNode(w) {
    if (!w) return;
    if (w.unwire) { try { w.unwire(); } catch (e) { /* the element is gone */ } }
    w.unwire = null;
    w.node = null;
  }

  function endWalk() {
    if (!walk) return;
    dropNode(walk);
    walk.token++;
    walk = null;
  }

  // The walk opens once per arrival on `{ walk: 1 }`, over the cache just drawn: Policy's list, M fixed from here.
  function ensureWalk(m) {
    if (walk) return;
    var P = root.Policy;
    walk = newWalk(P.walkList(function (name) { return rowsOf(m, name); }, nowMs()), null);
    if (!walk.done) Promise.resolve().then(advance);
  }

  // The rows one bus is judged by, read again from the device (UI 3: before each bus is drawn).
  function readBus(id) {
    var D = root.DB, P = root.Policy;
    var fromCache = function () {
      var c = cacheRef || {}, list = c.buses || [], recs = c[P.STORE] || [], meta = c.meta || [], bus = null, g = null, i;
      for (i = 0; i < list.length; i++) if (list[i] && list[i].id === id && !list[i]._deleted) bus = list[i];
      for (i = 0; i < meta.length; i++) if (meta[i] && meta[i].key === 'garage') g = meta[i];
      return { bus: bus, records: recs, garage: g };
    };
    if (!D || typeof D.get !== 'function' || typeof D.all !== 'function') return Promise.resolve(fromCache());
    return Promise.all([D.get('buses', id), D.all(P.STORE), D.get('meta', 'garage')]).then(function (r) {
      var bus = r[0] && !r[0]._deleted ? r[0] : null;
      return { bus: bus, records: r[1] || [], garage: r[2] || null };
    }, fromCache);
  }

  function userName(id) {
    var list = (cacheRef && cacheRef.users) || [], me = root.S && root.S.user, i;
    if (!id) return '';
    if (me && me.id === id) return text(me.name);
    for (i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return text(list[i].name);
    return '';
  }

  /* Who filled a bus that is passed over, and when. An off-the-road mark carries Policy's own `by`/`at`; a policy's are
   * the server's stamps on its record (contract 4.1.1), the one place this file reads a record field. A record not yet
   * pulled back carries none: the line then says only that it was filled. */
  function passedLine(bus, st) {
    var who = null, at = null;
    if (st.state === 'offroad' && st.offroad) { who = st.offroad.by; at = st.offroad.at; }
    else if (st.record) { who = st.record.enteredBy || st.record.changedBy || null; at = st.record.enteredAt || st.record.changedAt || null; }
    var name = userName(who);
    return name && num(at) ? say('poPassed', { reg: regOf(bus), name: name, time: hhmm(at) }) : say('poPassedAnon', { reg: regOf(bus) });
  }

  // The next bus that still needs a policy; a bus that has gained one, or an off mark, is passed over on the way.
  function nextWalkable(w, token) {
    if (!w.queue.length) return Promise.resolve(null);
    var id = w.queue.shift(), P = root.Policy;
    return readBus(id).then(function (d) {
      if (walk !== w || w.token !== token) return null;
      if (!d.bus) return nextWalkable(w, token);            // deleted meanwhile: there is nothing to fill
      var st = P.stateOf(d.bus, d.records, nowMs(), d.garage);
      if (st.state !== 'expired' && st.state !== 'none') {
        w.line = passedLine(d.bus, st);
        return nextWalkable(w, token);
      }
      return { busId: id, bus: d.bus, st: st, garage: d.garage };
    });
  }

  function advance() {
    var w = walk;
    if (!w) return Promise.resolve(null);
    var token = ++w.token;
    return nextWalkable(w, token).then(function (next) {
      if (walk !== w || w.token !== token) return null;
      if (next) {
        w.cur = next;
        w.hooks.garage = next.garage;
        w.hooks.buses = (cacheRef && cacheRef.buses) || null;
      } else {
        w.cur = null;
        w.done = true;
      }
      paint();
      return next;
    });
  }

  function counterWords(w) {
    var n = Math.max(1, Math.min(w.M, w.M - w.queue.length));
    return say('poWalkN', { n: n, m: w.M });
  }
  function upWords(w) { return w.uploading > 0 ? say('poDocsUp', null, w.uploading) : ''; }

  /* ---------- what the next form opens with ---------- */

  // The insurer carried, as an id this garage's list still holds. A new insurer typed on the last bus was added to
  // the list by name (Policy's linkAfter), so it is carried as the insurer it became.
  function carriedInsurer(c, garage) {
    var C = root.Claim, list = C && typeof C.insurersOf === 'function' ? C.insurersOf(garage) : [], i;
    var want = c.insurer === INS_NEW ? squash(c.newInsurer).toLowerCase() : '';
    if (c.insurer === INS_NK) return INS_NK;
    for (i = 0; i < list.length; i++) {
      if (want ? squash(list[i].name).toLowerCase() === want : list[i].id === c.insurer) return list[i].id;
    }
    return '';
  }

  /* THE CARRY (owner's answer 5): the insurer, the cover and the two dates of the bus just saved, and nothing else.
   * The number, the premium, the IDV and the document are that bus's own and are never put on the next one. Offline
   * the insurer is not carried: the select is disabled and the link is not written. */
  function carriedNow(w, online) {
    var c = w.carried;
    if (!c) return null;
    return { fromReg: c.fromReg, insurer: online ? carriedInsurer(c, w.cur.garage) : '', cover: c.cover, start: c.start, expiry: c.expiry };
  }
  function valuesNow(carried) {
    var c = carried || {};
    return { insurer: text(c.insurer), newInsurer: '', number: '', start: text(c.start), expiry: text(c.expiry),
             premium: '', idv: '', cover: text(c.cover), doc: null };
  }
  function carryFrom(vals, reg) {
    return { fromReg: reg, insurer: text(vals.insurer), newInsurer: text(vals.newInsurer), cover: text(vals.cover),
             start: text(vals.start), expiry: text(vals.expiry) };
  }

  /* ---------- the walk, drawn ---------- */

  function formPart(w) {
    var P = root.Policy, online = !offlineNow(), carried = carriedNow(w, online);
    var more = '<button type="button" class="btn" data-act="poSkip">' + esc(say('poSkip')) + '</button>'
      + '<button type="button" class="btn btn-quiet" data-act="poOffBtn">' + esc(pSay('poOffBtn')) + '</button>';
    return P.formHtml({ mode: 'walk', bus: w.cur.bus, st: w.cur.st, garage: w.cur.garage, online: online,
                        carried: carried, values: valuesNow(carried), now: nowMs(), buses: (cacheRef && cacheRef.buses) || null,
                        submitWord: say('poSaveNext'), submitAct: 'poSaveNext', more: more });
  }

  function seatedNames(busId) {
    var Se = root.Seats;
    if (!Se || typeof Se.of !== 'function') return '';
    var s = Se.of((cacheRef && cacheRef.drivers) || []).bus(busId), out = [];
    if (s.d1) out.push(text(s.d1.name));
    if (s.d2) out.push(text(s.d2.name));
    if (s.con) out.push(text(s.con.name));
    return out.filter(function (x) { return !!x; }).join(', ');
  }
  function driveHref(v) {
    var s = text(v);
    if (!s) return '';
    return /^https:\/\//i.test(s) ? s : 'https://drive.google.com/drive/folders/' + encodeURIComponent(s);
  }

  // The bus card's inside (UI 3.1 part 2): what tells a running bus from a duplicate record, and its Drive folder.
  function cardInner(cur) {
    var bus = cur.bus, st = cur.st, make = text(text(bus.company) + ' ' + text(bus.model)), names = seatedNames(bus.id);
    var out = '<p class="po-reg">' + esc(regOf(bus)) + '</p>';
    out += make ? '<p class="pe-claim-fact">' + esc(make) + '</p>' : '<p class="pe-claim-fact pe-claim-dim">' + esc(say('poNoMake')) + '</p>';
    out += '<p class="pe-claim-fact' + (names ? '' : ' pe-claim-dim') + '">' + draw('seat', 16) + ' '
      + esc(names ? say('poSeated', { names: names }) : say('poNobody')) + '</p>';
    if (st.paper) {
      out += '<p class="pe-claim-fact">' + esc(say('poLast', { number: text(st.paper.number) || pSay('poNoNumber'), date: dayWords(st.paper.expiry) })) + '</p>';
    } else out += '<p class="pe-claim-fact pe-claim-dim">' + esc(say('poNever')) + '</p>';
    var href = driveHref(bus.docsFolderId);
    out += href
      ? '<a class="btn btn-quiet" data-po-drive href="' + esc(href) + '" target="_blank" rel="noopener">' + esc(say('poDrive')) + '</a>'
      : '<p class="pe-claim-fact pe-claim-dim">' + esc(say('poNoDrive')) + '</p>';
    return out;
  }

  /* The card comes AFTER the form in the markup, so the Drive link is the last stop of Tab (UI 3.5: an Enter on it in
   * the middle of typing would lose his place), and `grid-row: 2` puts it back where the eye wants it: above the form,
   * on a phone and, as a strip, at a desk (insurance.css .po-who). */
  function cardHtml(cur) {
    return '<div class="card po-who" data-po-who style="grid-row: 2">' + cardInner(cur) + '</div>';
  }

  function endHtml(w) {
    var t = w.tally, out = '<div class="po-walk">';
    if (typeof root.emptyState === 'function') {
      out += w.none
        ? root.emptyState(say('poWalkNone'), { icon: 'ok' })
        : root.emptyState(say('poWalkDone'), { icon: 'ok', hint: say('poWalkTally', { saved: t.saved, skipped: t.skipped, off: t.off }) });
    }
    out += '<div class="po-acts">';
    if (!w.none && w.skipped.length) {
      out += '<button type="button" class="btn" data-act="poWalkAgain">' + esc(say('poWalkAgain', null, w.skipped.length)) + '</button>';
    }
    return out + '<button type="button" class="btn btn-primary" data-act="poBack">' + esc(say('poBack')) + '</button></div></div>';
  }

  // o.slot: the walk's column is alive on the screen, so the redraw leaves a place for it rather than a new form.
  function walkHtml(m, o) {
    var w = walk;
    if (!w) return '';
    if (w.done) return endHtml(w);
    var top = '<div class="po-walk-top">'
      + '<p class="po-walk-n" data-po-walk-n aria-live="polite">' + esc(w.cur ? counterWords(w) : '') + '</p>'
      + '<button type="button" class="btn btn-quiet" data-act="poStop">' + esc(say('poStop')) + '</button>'
      + '<div style="flex-basis: 100%"><p class="pe-claim-src" data-po-walk-line aria-live="polite">' + esc(w.line) + '</p>'
      + '<p class="pe-claim-src" data-po-docs-up aria-live="polite"' + (w.uploading > 0 ? '' : ' hidden') + '>' + esc(upWords(w)) + '</p></div>'
      + '</div>';
    if (!w.cur) return '<div class="po-walk">' + top + (typeof root.skeleton === 'function' ? root.skeleton(4) : '') + '</div>';
    // The slot holds the column's height, so the page does not shrink under the reader while the column is away.
    var tall = o && o.slot && w.node && num(w.node.offsetHeight) && w.node.offsetHeight > 0 ? ' style="min-height: ' + w.node.offsetHeight + 'px"' : '';
    var main = o && o.slot ? '<div data-po-walk-slot' + tall + '></div>' : '<div data-po-walk-main>' + formPart(w) + '</div>';
    return '<div class="po-walk">' + top + main + cardHtml(w.cur) + '</div>';
  }

  /* ---------- after the frame has inserted the body ---------- */

  // What has the focus as the frame is about to redraw, so it can be given back after.
  function focusNow() {
    var d = doc(), a = d && d.activeElement, w = walk;
    if (!a || typeof a.getAttribute !== 'function') return null;
    if (w && w.node && typeof w.node.contains === 'function' && w.node.contains(a)) return { el: a };
    var act = a.getAttribute('data-act');
    if (act && find('[data-act="' + act + '"]') === a) return { act: act };
    if (a.getAttribute('data-po-drive') !== null && find('[data-po-drive]') === a) return { drive: true };
    return null;
  }
  function giveBack(was) {
    if (!was) return;
    if (was.el && isLive(was.el)) focusEl(was.el);
    else if (was.act) focusEl(find('[data-act="' + was.act + '"]'));
    else if (was.drive) focusEl(find('[data-po-drive]'));
  }

  // UI 3.4: the number when an insurer is filled in (carried), else the insurer; offline, the insurer is disabled.
  function focusForm(w) {
    var form = w.node && w.node.querySelector ? w.node.querySelector('[data-po-form]') : null;
    if (!form) return;
    var ins = form.querySelector('[data-po-f="insurer"]'), nb = form.querySelector('[data-po-f="number"]');
    if (ins && !ins.disabled && !text(ins.value)) focusEl(ins);
    else focusEl(nb || ins);
  }

  function applyFocus() {
    var w = walk;
    if (!w) {
      if (pendingFocus === 'fill') focusEl(find('[data-act="poFill"]'));
      pendingFocus = null;
      return;
    }
    if (!w.focus) return;
    if (w.done) { w.focus = null; focusEl(find('[data-act="poWalkAgain"]') || find('[data-act="poBack"]')); return; }
    // Kept for the draw that has the form: the first draw of a walk is its skeleton, while the first bus is read.
    if (!w.node || typeof w.node.querySelector !== 'function' || !w.node.querySelector('[data-po-form]')) return;
    w.focus = null;
    focusForm(w);
  }

  function wire(w, el) {
    var P = root.Policy;
    dropNode(w);
    w.node = el;
    w.unwire = P && typeof P.formWire === 'function' ? P.formWire(el, w.hooks) : null;
  }

  function settleDom() {
    settling = false;
    openFromRoute();
    var w = walk, scr = screenNode(), was = focusWas;
    focusWas = null;
    if (!scr || typeof scr.querySelector !== 'function') return;
    if (w) {
      var slot = scr.querySelector('[data-po-walk-slot]');
      if (slot && w.node && slot.parentNode) {
        slot.parentNode.replaceChild(w.node, slot);
        giveBack(was);
        return;
      }
      var main = scr.querySelector('[data-po-walk-main]');
      if (main && main !== w.node) wire(w, main);
      else if (!main) dropNode(w);
    }
    applyFocus();
  }
  function afterDraw() {
    if (settling) return;
    settling = true;
    Promise.resolve().then(settleDom);
  }

  /* The next bus, drawn in place: the counter and the status line (both aria-live, so they are said), the card, the
   * form. The frame is not redrawn. When the parts are not on the screen (the first bus, the end) the screen is. */
  function paint() {
    var w = walk;
    if (!w || !here()) return;
    var Sh = root.Shell, live = w.node && isLive(w.node);
    if (w.done || !w.cur || !live || !find('[data-po-who]') || !(Sh && typeof Sh.into === 'function')) {
      dropNode(w);
      remount();
      return;
    }
    setText(find('[data-po-walk-n]'), counterWords(w));
    setText(find('[data-po-walk-line]'), w.line);
    drawUp(w);
    Sh.into('[data-po-who]', cardInner(w.cur));
    fill(w.node, formPart(w));
    applyFocus();
  }
  function drawUp(w) {
    var el = find('[data-po-docs-up]');
    if (!el) return;
    el.textContent = upWords(w);
    if (w.uploading > 0) el.removeAttribute('hidden'); else el.setAttribute('hidden', '');
  }

  /* ---------- the presses ---------- */

  function busy(btn, on) {
    if (!btn || typeof btn.setAttribute !== 'function') return;
    if (on) {
      btn._poWord = btn.textContent;
      btn.setAttribute('data-busy', 'true');
      btn.setAttribute('aria-disabled', 'true');
      btn.textContent = pSay('poSaving');
    } else {
      btn.removeAttribute('data-busy');
      btn.removeAttribute('aria-disabled');
      if (btn._poWord != null) btn.textContent = btn._poWord;
    }
  }

  /* A document still on its way when he moved on keeps going, and is on its record for the queue as well; one that will
   * never go is said, by registration (UI 3.4). That is a PDF the server finds too large: the queue tries anything else
   * again, and makes a picture smaller. */
  function follow(w, vals, reg) {
    var d = vals && vals.doc;
    if (!d || d.state !== 'sending' || !d.pending) return;
    var wait = Promise.resolve(d.pending).then(function () { return d.type !== 'pdf' || d.state !== 'big'; });
    w.uploading++;
    wait.then(function (ok) {
      w.uploading = Math.max(0, w.uploading - 1);
      if (walk === w) drawUp(w);
      if (!ok) toast(say('poDocFailedLater', { reg: reg }), 'bad');
    });
  }

  /* Save and next (UI 3.4): the one save, then the next bus at once. No question in between (the UX doc's "no
   * confirmation dialogs"): the status line says what was saved. A failed device write keeps the same bus. */
  function saveNext(vals, btn) {
    var w = walk, cur = w && w.cur, P = root.Policy;
    if (!w || !cur || w.saving || !P) return Promise.resolve(false);
    w.saving = true;
    busy(btn, true);
    var reg = regOf(cur.bus);
    var fail = function (id) {
      w.saving = false;
      busy(btn, false);
      toast(id && id !== 'poNotSaved' ? pSay(id) : pSay('poNotSaved'), 'bad');
      return false;
    };
    return P.save({ mode: 'walk', busId: cur.busId, vals: vals, now: nowMs() }).then(function (r) {
      if (!r || !r.ok) return fail(r && r.reason && r.reason.id);
      w.saving = false;
      kick();                          // the frontend cut: every walk save asks for a sync at once
      w.tally.saved++;
      w.line = say('poSavedLine', { reg: reg });
      w.carried = carryFrom(vals, reg);
      follow(w, vals, reg);
      if (walk !== w) return true;
      w.focus = 'next';
      return advance().then(function () { return true; });
    }, function () { return fail('poNotSaved'); });
  }

  // Skip (UI 3.4): nothing written; the bus goes to the end of the list, once. Skipped again, it is left for this walk.
  function skip() {
    var w = walk, cur = w && w.cur;
    if (!w || !cur || w.saving) return Promise.resolve(false);
    if (w.again[cur.busId]) { w.tally.skipped++; w.skipped.push(cur.busId); }
    else { w.again[cur.busId] = true; w.queue.push(cur.busId); }
    w.line = say('poSkippedLine', { reg: regOf(cur.bus) });
    w.focus = 'next';
    return advance().then(function () { return true; });
  }

  // "Not on the road", from its panel's own button (Policy.offPanelHtml's poOffSaveNext): the mark, then the next bus.
  function markOff(reason, other, btn) {
    var w = walk, cur = w && w.cur, P = root.Policy;
    if (!w || !cur || w.saving || !P) return Promise.resolve(false);
    w.saving = true;
    busy(btn, true);
    var reg = regOf(cur.bus);
    return Promise.resolve().then(function () { return P.markOff(cur.busId, reason, other); }).then(function () {
      w.saving = false;
      kick();
      w.tally.off++;
      w.line = say('poOffLine', { reg: reg });
      if (walk !== w) return true;
      w.focus = 'next';
      return advance().then(function () { return true; });
    }, function () {
      w.saving = false;
      busy(btn, false);
      toast(pSay('poNotSaved'), 'bad');
      return false;
    });
  }

  function openOff() {
    var w = walk, P = root.Policy;
    if (!w || !w.node || typeof w.node.querySelector !== 'function') return;
    var panel = w.node.querySelector('[data-po-off-panel]');
    if (!panel) {
      var form = w.node.querySelector('[data-po-form]');
      if (!form || typeof form.insertAdjacentHTML !== 'function') return;
      // After the form, not in it: Enter in "Say why" must not submit the policy.
      form.insertAdjacentHTML('afterend', P.offPanelHtml({ walk: true }));
    }
    focusEl(w.node.querySelector('[data-po-off="reason"]'));
  }

  function toRegister() {
    endWalk();
    pendingFocus = 'fill';
    var H = root.GsHistory, R = root.Router;
    // The walk's entry becomes the register's: Back from the register then leaves Policies, not re-enters the walk.
    if (H && typeof H.inPlace === 'function') H.inPlace();
    if (R && typeof R.go === 'function') R.go(ID, null);
  }

  /* Stop for now (UI 3.4): back to the register. One question only when this bus's number, premium, IDV or document
   * holds something typed; carried fields alone do not ask. `vals` is what the form holds, read from it when not given. */
  function stop(vals) {
    var w = walk, P = root.Policy;
    if (!w) return Promise.resolve(false);
    if (vals === undefined) {
      var form = w.node && typeof w.node.querySelector === 'function' ? w.node.querySelector('[data-po-form]') : null;
      vals = form && P ? P.formVals(form) : null;
    }
    var typed = !!(w.cur && vals && (text(vals.number) || text(vals.premium) || text(vals.idv) || vals.doc));
    var V = root.V2;
    var ask = typed && V && typeof V.confirmDialog === 'function'
      ? V.confirmDialog(say('poLeaveAsk', { reg: regOf(w.cur.bus) }), { yes: say('poLeaveYes'), no: say('poLeaveNo'), focusOnNo: true })
      : Promise.resolve(true);
    return Promise.resolve(ask).then(function (yes) {
      if (!yes) return false;
      if (walk === w) toRegister();
      return true;
    });
  }

  // "Go through the {n} skipped again": a new walk over the buses skipped twice, the carry kept.
  function walkAgain() {
    var w = walk;
    if (!w || !w.skipped.length) return Promise.resolve(null);
    var ids = w.skipped.slice(), carried = w.carried;
    endWalk();
    walk = newWalk(ids, carried);
    return advance();
  }

  function hooksFor(w) {
    return {
      garage: null, buses: null, now: nowMs,
      onSubmit: function (vals, btn) { if (walk === w) saveNext(vals, btn); },
      onOff: function (reason, other, btn) { if (walk === w) markOff(reason, other, btn); },
      onOffCancel: function () { focusEl(find('[data-act="poOffBtn"]')); },
      onAct: function () {}
    };
  }

  /* ====================================================================== *
   * render, the read, mount, unmount
   * ====================================================================== */

  function render(m) {
    register();
    cacheRef = (m && m.cache) || null;
    var params = (m && m.params) || {};
    var v = model(m), out;
    if (!params.walk && walk) endWalk();
    if (params.walk && !v.loading && !v.failed) {
      ensureWalk(m);
      var live = !!(walk.node && isLive(walk.node));
      focusWas = live ? focusNow() : null;
      out = walkHtml(m, { slot: live });
    } else out = registerHtml(v);
    afterDraw();
    return '<div class="po">' + out + '</div>';
  }

  var loading = false;

  function storesList() {
    var P = root.Policy;
    // Seats reads `drivers` alone (seats.js), so the walk's "Seated" needs no duty log.
    return P ? ['buses', P.STORE, 'meta', 'users', 'drivers'] : null;
  }

  // `c`, not `C`: the name the other screens keep for the cache, so a reader sees one idiom.
  function load() {
    var c = root.Cache, list = storesList();
    if (loading || !c || typeof c.load !== 'function' || !list) return null;
    loading = true;
    return c.load(list).then(function () { loading = false; failed = false; if (c.landed) c.landed(reread); else reread(); },
                             function () { loading = false; failed = true; if (c.landed) c.landed(reread); else reread(); });
  }

  // The error state's Retry asks the device again; redrawing the same cache would print the same sentence.
  function retry() {
    failed = false;
    load();
  }

  function reread() {
    if (!here()) return;
    remount();
  }

  function remount() {
    if (root.Shell && typeof root.Shell.mount === 'function') {
      root.Shell.mount(ID, (root.Router && root.Router.current) ? root.Router.current().params : null);
    }
  }

  // The route's `bus` opens that bus's Renew sheet (with `sheet: 'renew'`) or its policy sheet, once per arrival.
  function openFromRoute() {
    var c = root.Router && root.Router.current ? root.Router.current() : null, P = root.Policy;
    var p = c && c.id === ID && c.params ? c.params : null;
    var bus = p && p.bus != null && p.bus !== '' && !p.walk ? String(p.bus) : null;
    if (!bus) { opened = null; return; }
    var key = bus + '|' + (p.sheet === 'renew' ? 'renew' : 'policy');
    if (opened === key || !P) return;
    opened = key;
    if (p.sheet === 'renew') P.renew(bus);
    else P.open(bus);
  }

  var bound = false;
  function mount() {
    // The read is the first statement, above the listener guard (duty.js's mount says why).
    load();
    // Which buses are in service: Policy's to ask, at most once in ten minutes, and to redraw if the answer is another.
    if (root.Policy && typeof root.Policy.refreshActive === 'function') root.Policy.refreshActive();
    openFromRoute();
    if (bound) return onClick;
    bound = true;
    var d = doc();
    if (d && typeof d.addEventListener === 'function') {
      d.addEventListener('click', onClick);
      d.addEventListener('input', onInput);
    }
    return onClick;
  }

  function unmount() {
    var d = doc();
    if (bound && d && typeof d.removeEventListener === 'function') {
      d.removeEventListener('click', onClick);
      d.removeEventListener('input', onInput);
    }
    bound = false;
    opened = null;
    shown = CAP;
    regsOpen = false;
    query = '';
    pendingFocus = null;
    endWalk();
    return true;
  }

  // A typed letter redraws the results box only (Buses' data-bs-results pattern): the box with the cursor stays.
  function repaintResults() {
    var Sh = root.Shell, c = root.Router && root.Router.current ? root.Router.current() : null;
    if (Sh && typeof Sh.into === 'function' && typeof Sh.model === 'function'
        && Sh.into('[data-po-results]', listHtml(model(Sh.model(ID, c ? c.params : null))))) return;
    remount();
  }

  // The notes alone are drawn again, and the press keeps the focus: what was typed in the search is not touched.
  function toggleRegs() {
    regsOpen = !regsOpen;
    var Sh = root.Shell, c = root.Router && root.Router.current ? root.Router.current() : null, box = find('.po-notes');
    if (box && Sh && typeof Sh.model === 'function') box.outerHTML = notesHtml(model(Sh.model(ID, c ? c.params : null)));
    else remount();
    focusEl(find('[data-act="poRegs"]'));
  }

  function onInput(ev) {
    var t = ev && ev.target;
    if (!t || typeof t.getAttribute !== 'function' || t.getAttribute('data-po-find') === null) return;
    query = String(t.value == null ? '' : t.value);
    shown = CAP;
    repaintResults();
  }

  // A tile: the focus to its section's heading. A heading past the cap is drawn first, so the press lands somewhere.
  function toSection(key) {
    var h = find('h2.po-sec[data-po-sec="' + key + '"]');
    if (!h) {
      var Sh = root.Shell, c = root.Router && root.Router.current ? root.Router.current() : null;
      var v = Sh && typeof Sh.model === 'function' ? model(Sh.model(ID, c ? c.params : null)) : null, start = 0, i;
      for (i = 0; v && i < v.sections.length; i++) {
        if (v.sections[i].key === key) {
          shown = Math.max(shown, start + Math.min(CAP, v.sections[i].rows.length));
          repaintResults();
          h = find('h2.po-sec[data-po-sec="' + key + '"]');
          break;
        }
        start += v.sections[i].rows.length;
      }
    }
    focusEl(h);
  }

  function onClick(ev) {
    var t = ev && ev.target;
    if (!t || typeof t.closest !== 'function') return;
    // The early return, before [data-act] is read: a field's click must never reach the row handler.
    if (t.closest(FIELDS)) return;
    var row = t.closest('button.po-row'), scr = screenNode();
    // A row of this list, not one a sheet over it draws with the same class.
    if (row && row.getAttribute('data-po-bus') && !(scr && typeof scr.contains === 'function' && !scr.contains(row))) {
      if (ev.preventDefault) ev.preventDefault();
      if (root.Policy && typeof root.Policy.open === 'function') root.Policy.open(row.getAttribute('data-po-bus'));
      return;
    }
    var el = t.closest('[data-act]');
    if (!el || el.getAttribute('aria-disabled') === 'true' || el.getAttribute('data-busy') === 'true') return;
    var act = el.getAttribute('data-act');
    if (act === 'poMore') {
      var before = shown;
      shown += CAP;
      repaintResults();
      var rows = screenNode() && screenNode().querySelectorAll ? screenNode().querySelectorAll('.po-row') : [];
      focusEl(rows[before]);
    } else if (act === 'poCount') toSection(el.getAttribute('data-po-sec'));
    else if (act === 'poRegs') toggleRegs();
    else if (act === 'poFill') { if (root.Router && typeof root.Router.go === 'function') root.Router.go(ID, { walk: 1 }); }
    else if (act === 'poStop') stop();
    else if (act === 'poSkip') skip();
    else if (act === 'poOffBtn') openOff();
    else if (act === 'poWalkAgain') walkAgain();
    else if (act === 'poBack') toRegister();
  }

  /* ====================================================================== */

  register();

  var api = {
    render: render, model: model, mount: mount, unmount: unmount, listHtml: listHtml, walkHtml: walkHtml,
    CAP: CAP,
    // Test seams. `_walk` drives the walk as its presses do, without a page: a node suite has no DOM to press in.
    _walk: {
      state: function () { return walk; },
      save: function (vals) { return saveNext(vals, null); },
      skip: skip,
      off: function (reason, other) { return markOff(reason, other, null); },
      stop: stop,
      again: walkAgain
    },
    _reset: function () { bound = false; shown = CAP; regsOpen = false; failed = false; loading = false; opened = null; query = ''; pendingFocus = null; endWalk(); }
  };

  if (root.Router && typeof root.Router.register === 'function') root.Router.register(ID, api);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Policies = api;
})(typeof window !== 'undefined' ? window : this);
