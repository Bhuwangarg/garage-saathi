/* Garage Saathi v2: Claims, the list. Plain script, no module system.
 * Test: test_v2_claims_screen.js. Spec: docs/v2/plan/insurance-tracker-ui.md 7.0, 8 (the Claims row), 10;
 * docs/v2/plan/insurance-tracker-frontend-slices.md IN4.
 *
 * "Which claims are open, which have gone quiet, and what has come back?" One list, two sections: the claims the
 * insurer was told about and nobody has closed (Open, quietest first), and the ones that are closed (Closed, newest
 * closing first). A claim not yet told, being drafted or sent, is not here: that is Attention's and the claim sheet's.
 * One exception, above both and for the owner alone (cap `notClaim`): a draft a supervisor suggests not claiming
 * (insurance-tracker-owner-answers.md 6), because nobody but the owner can decide it. `Claim.suggestItems` says which.
 * There is no search and no filter, on purpose (UX 4): a handful of claims a year does not need either.
 *
 * THIS FILE READS NO CLAIM STEP FIELD. v2/ui/claims.js (`Claim`, the sheet) is the one place that knows what an open
 * claim is, what its stage is, which amounts are which, when anything was last written, and which claims are quiet.
 * Every one of those is asked of it (isOpen, isClosed, stageWords, amountsOf, lastWritten, quietItems), so this list
 * and Attention's quiet row cannot disagree about one claim. The only arithmetic here is the three sums and a count of
 * calendar days.
 *
 * RECEIVED LEAVES CASHLESS OUT, AND SAYS SO. A cashless claim is one the insurer paid to the garage: no money came to
 * us, so adding it to "Received" would tell the owner cash arrived that did not. `Claim.amountsOf` already keeps
 * `received` and `cashless` apart; this file sums `received` into Received and `cashless` into the one line under the
 * totals ("Cashless Rs n went to garages and is not in Received."), and adds the two nowhere. A total is never drawn
 * without its count beside it: the freshness line above them is the count.
 *
 * Opening a claim is `Claim.open(incidentId)`, and a route param `claim` opens it over the list, once per arrival.
 */
(function (root) {
  'use strict';

  var ID = 'claims';

  /* Held at every screen file by predeploy-gate.sh: a field must never reach the row handler. This screen draws no
   * field today; the guard is here because a field added later would otherwise throw the person off the screen. */
  var FIELDS = 'input, select, textarea, label, .num';

  var CAP = 200;                       // rows over both sections, then "Show {n} more" (UI 7.0)
  var DAY = 86400000;

  /* ====================================================================== *
   * WORDS: UI 7.0 and 10. Hindi is the spec's [HI DRAFT], for the owner to read once.
   * ====================================================================== */

  var WORDS = {
    // The screen's own name: `Caps.SCREENS.claims.word`. Nothing else registers it (test_v2_words.js).
    scClaims: { en: 'Claims', hi: 'क्लेम' },  // NEW (draft)
    csCountOpen: { en: { one: '1 open claim', other: '{n} open claims' }, hi: '{n} खुले क्लेम' },  // [HI DRAFT]
    csClaimed: { en: 'Claimed', hi: 'क्लेम किया' },  // [HI DRAFT]
    csApproved: { en: 'Approved', hi: 'मंज़ूर' },  // [HI DRAFT]
    csReceived: { en: 'Received', hi: 'मिला' },  // [HI DRAFT]
    csNoAmount: { en: { one: '1 open claim has no amount yet.', other: '{n} open claims have no amount yet.' },
                  hi: '{n} खुले क्लेम में अभी कोई रकम नहीं।' },  // [HI DRAFT]; the spec's {k} is the count {n} here
    csCashless: { en: 'Cashless ₹{n} went to garages and is not in Received.',
                  hi: 'कैशलेस ₹{n} गैराज को गया, मिला में नहीं जोड़ा।' },  // [HI DRAFT]
    csOpen: { en: 'Open ({n})', hi: 'खुले ({n})' },  // [HI DRAFT]
    csClosed: { en: 'Closed ({n})', hi: 'बंद ({n})' },  // [HI DRAFT]
    csRowT: { en: '{reg} · accident {date}', hi: '{reg} · दुर्घटना {date}' },  // [HI DRAFT]
    csAmounts: { en: ' · claimed ₹{a} · approved ₹{b} · received ₹{c}', hi: ' · क्लेम ₹{a} · मंज़ूर ₹{b} · मिला ₹{c}' },  // [HI DRAFT]
    csDaysQuiet: { en: { one: '1 day', other: '{n} days' }, hi: '{n} दिन' },  // [HI DRAFT]
    csShown: { en: '{shown} of {total} shown.', hi: '{total} में से {shown} दिखाए।' },  // NEW (draft), Policies' poShown shape
    csMore: { en: 'Show {n} more', hi: '{n} और दिखाएँ' },  // v2's own Hindi (jbMore, bsMore)
    // insurance-tracker-owner-answers.md 6: the suggestions waiting for the owner, above the totals.
    csSuggest: { en: 'Suggested: not claiming ({n})', hi: 'सुझाव: क्लेम न करें ({n})' },  // [HI DRAFT]
    csEmpty: { en: 'No claims yet', hi: 'अभी कोई क्लेम नहीं' },  // [HI DRAFT]
    csEmptyHint: { en: 'A claim starts when an accident is logged on a person: People -> the person -> Incidents. An accident from before the app can be logged with the day it happened, then "Told the insurer another way".',
                   hi: 'क्लेम तब शुरू होता है जब किसी व्यक्ति पर दुर्घटना दर्ज होती है: लोग -> वह व्यक्ति -> घटनाएँ। ऐप से पहले की दुर्घटना उसी दिन की तारीख़ से दर्ज करके "दूसरे तरीके से बताया" किया जा सकता है।' },  // [HI DRAFT]
    csNoOpen: { en: 'No open claims.', hi: 'कोई खुला क्लेम नहीं।' },  // [HI DRAFT]
    csReadFail: { en: 'Could not read the claims on this device.', hi: 'इस डिवाइस पर क्लेम नहीं पढ़ सके।' },  // [HI DRAFT]
    csOffHead: { en: 'No connection. Last updated {time}.', hi: 'कनेक्शन नहीं। आख़िरी अपडेट {time}।' }  // NEW (draft), Buses' bsOffHead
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

  /* ====================================================================== *
   * small helpers
   * ====================================================================== */

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function draw(name, size) { return typeof root.icon === 'function' ? root.icon(name, { size: size }) : ''; }
  function fig(v, o) { return typeof root.figure === 'function' ? root.figure(v, o) : String(v); }
  function money(v) { return (root.fmt && root.fmt.rupees) ? root.fmt.rupees(v) : String(v); }
  function group(v) { return (root.fmt && root.fmt.groupIndian) ? root.fmt.groupIndian(v) : String(v); }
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

  // Whole local calendar days from one moment to another: a note at 23:50 is a day old at 00:10 (the claim sheet's own count).
  function daysBetween(from, to) {
    var a = new Date(from), b = new Date(to);
    a.setHours(0, 0, 0, 0); b.setHours(0, 0, 0, 0);
    return Math.round((b.getTime() - a.getTime()) / DAY);
  }

  /* ====================================================================== *
   * THE MODEL: one pass over the claims, every rule asked of Claim
   * ====================================================================== */

  var shown = CAP;                     // rows drawn over both sections; "Show {n} more" raises it
  var failed = false;                  // the device read was refused: drawn as the error state, not as "no claims"

  // The moment a closed claim closed, newest first: the server's stamp, else the day it names, else the record's own.
  function closedAt(cl) {
    var d = root.Claim.isClosed(cl) || {};
    if (num(d.at)) return d.at;
    if (typeof d.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.date)) {
      var t = new Date(d.date + 'T00:00:00').getTime();
      if (isFinite(t)) return t;
    }
    return num(cl.updatedAt) ? cl.updatedAt : 0;
  }

  // Who decides a suggestion (owner-answers 6). The supervisor who made it reads it on the claim sheet, not here.
  function decides(m) {
    var C = root.Caps;
    return !!(C && typeof C.can === 'function' && C.can(m && m.role, 'notClaim'));
  }

  function byId(list) {
    var out = {}, i;
    for (i = 0; i < list.length; i++) if (list[i] && list[i].id != null) out[list[i].id] = list[i];
    return out;
  }

  function model(m) {
    register();
    var CL = root.Claim;
    var loading = !(m && m.cache) || m.cache.claims === undefined;
    var base = {
      loading: loading, failed: failed, density: (m && m.density) || 'yard',
      offline: !!(m && m.offline), stale: !!(m && m.stale), at: lastSyncAt(),
      claims: 0, suggest: [], open: [], closed: [], totals: null, noAmount: 0, cashless: 0, more: 0, drawn: 0
    };
    if (loading || !CL) return base;

    var now = Date.now();
    var read = function (name) { return rowsOf(m, name); };
    var noteStore = CL.NOTE_STORE;
    var incs = byId(rowsOf(m, 'incidents')), buses = byId(rowsOf(m, 'buses')), drivers = byId(rowsOf(m, 'drivers'));
    var notes = rowsOf(m, noteStore), claims = rowsOf(m, 'claims');

    // Which open claims are quiet is Claim's rule, asked once for all of them (the same answer Attention's quiet row draws).
    var quiet = {}, qi = CL.quietItems(read, now), i;
    for (i = 0; i < qi.length; i++) quiet[qi[i].incidentId] = true;

    var open = [], closed = [];
    var tClaimed = 0, tApproved = 0, tReceived = 0, tCashless = 0, noAmount = 0;
    for (i = 0; i < claims.length; i++) {
      var cl = claims[i];
      if (!cl || cl._deleted) continue;
      var isOpen = CL.isOpen(cl), isClosed = !!CL.isClosed(cl);
      if (!isOpen && !isClosed) continue;            // not told yet: Attention's and the sheet's, never a row here
      var incId = cl.incidentId || String(cl.id).replace(/^cl-/, '');
      var inc = incs[incId] && !incs[incId]._deleted ? incs[incId] : null;
      var f = CL.resolve(inc, cl, null);
      var bus = f.busId ? buses[f.busId] : null;
      var drv = drivers[(inc && inc.driverId) || cl.driverId];
      var amounts = CL.amountsOf(cl);
      var row = {
        incidentId: incId, claimNo: text(cl.claimNo), accidentAt: num(f.accidentAt) ? f.accidentAt : null,
        reg: bus ? text(bus.regNo) : '', driver: drv ? text(drv.name) : '',
        stage: CL.stageWords(cl, now), amounts: amounts, quiet: !!quiet[incId]
      };
      if (isOpen) {
        var lw = CL.lastWritten(cl, CL.notesOf(incId, notes));
        row.days = lw ? Math.max(0, daysBetween(lw.at, now)) : 0;
        open.push(row);
        // The three totals, over open claims. Received is `received` alone: `cashless` has its own line and is added to nothing.
        if (amounts.claimed !== null) tClaimed += amounts.claimed;
        if (amounts.approved !== null) tApproved += amounts.approved;
        if (amounts.received !== null) tReceived += amounts.received;
        if (amounts.cashless !== null) tCashless += amounts.cashless;
        if (amounts.claimed === null && amounts.approved === null && amounts.received === null && amounts.cashless === null) noAmount++;
      } else {
        row.closedAt = closedAt(cl);
        closed.push(row);
      }
    }

    /* QUIETEST FIRST: the most days since anything was written, ties by the accident's date, oldest first (UI 7.0).
     * A claim with no accident date sorts after the dated ones, and the id keeps the order the same every draw. */
    open.sort(function (a, b) {
      if (b.days !== a.days) return b.days - a.days;
      var x = a.accidentAt === null ? Infinity : a.accidentAt, y = b.accidentAt === null ? Infinity : b.accidentAt;
      if (x !== y) return x < y ? -1 : 1;
      return String(a.incidentId).localeCompare(String(b.incidentId));
    });
    closed.sort(function (a, b) {
      return (b.closedAt - a.closedAt) || String(a.incidentId).localeCompare(String(b.incidentId));
    });

    base.claims = open.length + closed.length;
    base.suggest = decides(m) ? CL.suggestItems(read, now) : [];
    base.open = open;
    base.closed = closed;
    base.totals = { claimed: tClaimed, approved: tApproved, received: tReceived };
    base.noAmount = noAmount;
    base.cashless = tCashless;
    return base;
  }

  /* ====================================================================== *
   * RENDER: one string, one insert
   * ====================================================================== */

  function head(v) {
    if (v.loading) {
      return '<p class="bs-fresh">' + esc(typeof root.w === 'function' ? root.w('loading') : '') + '</p>';
    }
    var count = fig(v.open.length, { at: v.offline ? null : v.at, stale: v.stale,
                                     format: function (n) { return say('csCountOpen', null, n); } });
    var off = v.offline
      ? ' <span class="bs-off">' + draw('offline', 14) + ' ' + esc(say('csOffHead', { time: hhmm(v.at) })) + '</span>'
      : '';
    return '<p class="bs-fresh">' + count + off + '</p>';
  }

  function stat(word, value) {
    return '<p class="stat"><span class="k">' + esc(say(word)) + '</span><span class="v">' + fig(value, { format: money }) + '</span></p>';
  }

  // The three totals, and under them only what they leave out, each part only when it applies.
  function totalsHtml(v) {
    var out = '<div class="cs-totals">' + stat('csClaimed', v.totals.claimed) + stat('csApproved', v.totals.approved)
      + stat('csReceived', v.totals.received) + '</div>';
    var why = '';
    if (v.noAmount > 0) why += say('csNoAmount', null, v.noAmount);
    if (v.cashless > 0) why += (why ? ' ' : '') + say('csCashless', { n: group(v.cashless) });
    return out + (why ? '<p class="pe-claim-src">' + esc(why) + '</p>' : '');
  }

  // " · claimed ₹a · approved ₹b · received ₹c", each part that has no amount left out. The template is split on its own separator.
  function amountsLine(a) {
    var parts = say('csAmounts', { a: a.claimed === null ? '' : group(a.claimed), b: a.approved === null ? '' : group(a.approved),
                                   c: a.received === null ? '' : group(a.received) }).split(' · ');
    var have = [a.claimed, a.approved, a.received], out = '', i;
    if (parts.length !== 4) return '';
    for (i = 0; i < 3; i++) if (have[i] !== null) out += ' · ' + parts[i + 1];
    return out;
  }

  function titleOf(r) {
    var CL = root.Claim, date = r.accidentAt === null ? CL.say('pcNotRecorded') : CL.dateWords(r.accidentAt);
    var who = r.reg || r.driver || CL.say('pcNotRecorded');
    return say('csRowT', { reg: who, date: date }) + (r.claimNo ? ' · ' + r.claimNo : '');
  }

  function badgeFor(sw) {
    var mark = sw.tone === 'ok' ? draw('ok', 14) + ' ' : (sw.tone === 'bad' ? draw('bad', 14) + ' ' : '');
    return '<span class="badge' + (sw.tone === 'neutral' ? '' : ' badge-' + sw.tone) + '">' + mark + esc(sw.text) + '</span>';
  }

  function rowHtml(r, closed, desk) {
    var tone = closed ? 'dim' : (r.quiet ? 'warn' : '');
    // Open: the stage, then its amounts. Closed: the closing is the badge, so the line is the amounts alone.
    var sub = closed ? amountsLine(r.amounts).replace(/^ · /, '') : r.stage.text + amountsLine(r.amounts);
    var act = closed
      ? badgeFor(r.stage)
      : '<span class="badge' + (r.quiet ? ' badge-warn' : '') + '">' + draw('clock', 14) + ' ' + esc(say('csDaysQuiet', null, r.days)) + '</span>';
    return '<button type="button" class="v2row cs-row po-row" data-cs-open="' + esc(r.incidentId) + '">'
      + '<span class="lead' + (tone ? ' ' + tone : '') + '">' + draw('doc', desk ? 16 : 20) + '</span>'
      + '<div class="txt"><div class="t">' + esc(titleOf(r)) + '</div>'
      + (sub ? '<div class="sub">' + esc(sub) + '</div>' : '') + '</div>'
      + '<div class="act">' + act + '</div></button>';
  }

  /* The suggestions waiting, longest waiting first, in the claim sheet's own sentence. The reason is the whole point of
   * the row, so it wraps in full at a desk too: `.v2row-why`, and not `.po-row`, which holds a second line to one.
   * Pressing one opens its claim, where it is decided. */
  function suggestHtml(v) {
    var CL = root.Claim, desk = v.density === 'desk', out = '', i;
    if (!v.suggest.length) return '';
    for (i = 0; i < v.suggest.length; i++) {
      var r = v.suggest[i];
      out += '<button type="button" class="v2row v2row-why cs-row" data-cs-open="' + esc(r.incidentId) + '">'
        + '<span class="lead warn">' + draw('doc', desk ? 16 : 20) + '</span>'
        + '<div class="txt"><div class="t">' + esc(titleOf({ reg: r.reg, driver: r.driver, claimNo: '', accidentAt: num(r.accidentAt) ? r.accidentAt : null })) + '</div>'
        + '<div class="sub">' + esc(CL.say('pcSuggestLine', { name: r.by, why: r.why })) + '</div></div>'
        + '<div class="act">' + (r.days === null ? '' : '<span class="badge badge-warn">' + draw('clock', 14) + ' ' + esc(say('csDaysQuiet', null, r.days)) + '</span>')
        + '</div></button>';
    }
    return '<h2 class="po-sec">' + esc(say('csSuggest', { n: v.suggest.length })) + '</h2><div class="cs-list" data-cs-suggest>' + out + '</div>';
  }

  function listHtml(v) {
    var desk = v.density === 'desk', left = shown, out = '', i, take;
    var sec = function (word, n) { return '<h2 class="po-sec">' + esc(say(word, { n: n })) + '</h2>'; };
    var openRows = v.open.slice(0, left);
    left -= openRows.length;
    var closedRows = v.closed.slice(0, Math.max(0, left));
    // Open first: with every claim closed, the Open section is one line saying so in place of rows (UI 7.0).
    out += sec('csOpen', v.open.length);
    if (!v.open.length) out += '<p class="pe-claim-src">' + esc(say('csNoOpen')) + '</p>';
    for (i = 0; i < openRows.length; i++) out += rowHtml(openRows[i], false, desk);
    if (v.closed.length) {
      out += sec('csClosed', v.closed.length);
      for (i = 0; i < closedRows.length; i++) out += rowHtml(closedRows[i], true, desk);
    }
    var total = v.open.length + v.closed.length, drawn = openRows.length + closedRows.length;
    if (drawn < total) {
      take = Math.min(CAP, total - drawn);
      out += '<p class="pe-claim-src">' + esc(say('csShown', { shown: drawn, total: total })) + '</p>'
        + '<button type="button" class="btn" data-act="csMore">' + esc(say('csMore', { n: take }, take)) + '</button>';
    }
    return out;
  }

  function body(v) {
    // A refused read wins over loading: the store never arrives, and a skeleton for ever is not an answer.
    if (v.failed) {
      return typeof root.errorState === 'function' ? root.errorState(say('csReadFail'), retry) : '';
    }
    if (v.loading) {
      return typeof root.skeleton === 'function' ? root.skeleton(v.density === 'desk' ? 20 : 8) : '';
    }
    // A suggestion waiting and no claim told yet: the suggestion is the list. Totals of nothing would say nothing.
    if (!v.claims && v.suggest.length) return suggestHtml(v);
    // A list that HAS claims keeps them offline; only an empty-and-offline list is offlineState().
    if (!v.claims && v.offline) return typeof root.offlineState === 'function' ? root.offlineState() : '';
    if (!v.claims) {
      return typeof root.emptyState === 'function'
        ? root.emptyState(say('csEmpty'), { icon: 'doc', hint: say('csEmptyHint') }) : '';
    }
    return suggestHtml(v) + totalsHtml(v) + '<div class="cs-list">' + listHtml(v) + '</div>';
  }

  function render(m) {
    var v = model(m);
    // No freshness line over the empty state: there is no count to give, and no totals either.
    return '<div class="cs">' + (!v.failed && (v.loading || v.claims || v.suggest.length) ? head(v) : '') + body(v) + '</div>';
  }

  /* ====================================================================== *
   * the read, mount, unmount
   * ====================================================================== */

  var loading = false;
  var opened = null;                   // the route's `claim` param already opened, so a redraw does not open it again

  function storesList() {
    var CL = root.Claim;
    return CL ? ['claims', CL.NOTE_STORE, 'incidents', 'buses', 'drivers', 'users'] : null;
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
    var c = root.Router && root.Router.current ? root.Router.current() : null;
    if (!c || c.id !== ID) return;
    remount();
  }

  function remount() {
    if (root.Shell && typeof root.Shell.mount === 'function') {
      root.Shell.mount(ID, (root.Router && root.Router.current) ? root.Router.current().params : null);
    }
  }

  // The route's `claim` param opens that claim's sheet over the list, once per arrival.
  function openFromRoute() {
    var c = root.Router && root.Router.current ? root.Router.current() : null;
    var id = c && c.id === ID && c.params ? c.params.claim : null;
    if (id == null || id === '') { opened = null; return; }
    if (opened === String(id)) return;
    opened = String(id);
    if (root.Claim && typeof root.Claim.open === 'function') root.Claim.open(String(id));
  }

  var bound = false;
  function mount() {
    // The read is the first statement, above the listener guard (duty.js's mount says why).
    load();
    openFromRoute();
    if (bound) return onClick;
    bound = true;
    var d = root.document;
    if (d && typeof d.addEventListener === 'function') d.addEventListener('click', onClick);
    return onClick;
  }

  function unmount() {
    var d = root.document;
    if (bound && d && typeof d.removeEventListener === 'function') d.removeEventListener('click', onClick);
    bound = false;
    opened = null;
    shown = CAP;
    return true;
  }

  function onClick(ev) {
    var t = ev && ev.target;
    if (!t || typeof t.closest !== 'function') return;
    // The early return, before [data-act] is read: a field's click must never reach the row handler.
    if (t.closest(FIELDS)) return;
    var open = t.closest('[data-cs-open]');
    if (open) {
      if (ev.preventDefault) ev.preventDefault();
      if (root.Claim && typeof root.Claim.open === 'function') root.Claim.open(open.getAttribute('data-cs-open'));
      return;
    }
    var el = t.closest('[data-act]');
    if (!el) return;
    if (el.getAttribute('data-act') === 'csMore') { shown += CAP; remount(); }
  }

  /* ====================================================================== */

  register();

  var api = {
    render: render, model: model, mount: mount, unmount: unmount, listHtml: listHtml,
    CAP: CAP,
    // Test seam only, the shape of Buses._reset: a node suite cannot reload a classic script per case.
    _reset: function () { bound = false; shown = CAP; failed = false; loading = false; opened = null; }
  };

  if (root.Router && typeof root.Router.register === 'function') root.Router.register(ID, api);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Claims = api;
})(typeof window !== 'undefined' ? window : this);
