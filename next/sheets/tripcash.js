/* Saathi Next -- trip cash. Plain script, ES5; global NextTripCash and the sheets `n4Trips` (every trip), `trip` (one
 * trip: what came back, what is left, closing it) and `tripGive` (an allowance). Words: prefix tc.
 * Spec: docs/v2/plan/saathi-next-parity-ui.md section 13, words 16.9. Tests: test_next_tripcash.js (node),
 * test_next_tripcash_browser.js (Chrome, against a real server).
 *
 * WHO. A `money` holder, which is the owner and either supervisor, and the server takes a trip from the same three roles
 * (and from a driver, who is offered none of this: the owner's answer, 22 Dec 2026).
 *
 * WHAT IS WRITTEN. An allowance is a new trip. An expense line is only ever added, with an id of its own, and never
 * changed or removed here, so the server can put the lines of two phones together by their ids. A trip is closed once
 * and never opened again. A phone that knows a trip is closed adds nothing to it and says so; one that does not know
 * sends its lines, and the server adds them and leaves the trip closed (contract 4.4): they are marked "entered after
 * closing". Who closed it is the server's word; what this file writes is shown until the server has said.
 *
 * An open trip is on the list whatever the period: the cash is still out, and Money's own list used to drop the one that
 * left before the month began. The closed ones are those of Money's period, which their head names: the ones that started
 * in it, as its figures count them, and the ones closed in it, so that who has just closed an older one still has it. */
var NextTripCash = (function (root) {
  'use strict';

  W.register({
    tcFind: { en: 'Find a bus', hi: 'बस खोजिए' },
    tcTodayAt: { en: 'today at {0}', hi: 'आज {0} बजे' },
    tcOpenNone: { en: 'Open since {0}, expenses not back', hi: '{0} से चालू, खर्च वापस नहीं आया' },
    tcOpenSome: { en: 'Open since {0}, {1} expenses back so far', hi: '{0} से चालू, अब तक {1} खर्च वापस' },
    tcOpenOne: { en: 'Open since {0}, 1 expense back so far', hi: '{0} से चालू, अब तक 1 खर्च वापस' },
    tcClosedOn: { en: 'Closed {0}', hi: 'बंद: {0}' },
    tcClosedZero: { en: 'Closed, nothing spent', hi: 'बंद, कुछ खर्च नहीं' },
    tcGiven: { en: '{0} given', hi: '{0} दिए' },
    tcGive: { en: 'Give allowance', hi: 'भत्ता दीजिए' },
    tcWhat: { en: 'the trips', hi: 'ट्रिप' },
    tcBus: { en: 'Bus', hi: 'बस' },
    tcDriver: { en: 'Driver', hi: 'ड्राइवर' },
    tcNoDriver: { en: 'No driver named', hi: 'कोई ड्राइवर नहीं लिखा' },
    tcGivenBy: { en: 'Given', hi: 'दिया' },
    tcWhenBy: { en: '{0} by {1}', hi: '{0}, {1} ने' },
    tcAllowance: { en: 'Allowance', hi: 'भत्ता' },
    tcExpenses: { en: 'Expenses', hi: 'खर्च' },
    tcNoExp: { en: 'No expenses back yet', hi: 'अभी कोई खर्च वापस नहीं' },
    tcCash: { en: 'Cash', hi: 'नकद' },
    tcCard: { en: 'Card', hi: 'कार्ड' },
    tcAfterClose: { en: 'entered after closing', hi: 'बंद होने के बाद लिखा गया' },
    tcSpentCash: { en: 'Spent in cash', hi: 'नकद खर्च' },
    tcSpentCard: { en: 'Spent on card', hi: 'कार्ड से खर्च' },
    tcLeft: { en: 'Left of the allowance', hi: 'भत्ते में से बचा' },
    tcLeftSub: { en: 'From the cash expenses written down', hi: 'लिखे गए नकद खर्च के हिसाब से' },
    tcOver: { en: 'Spent beyond the allowance', hi: 'भत्ते से ज़्यादा खर्च' },
    tcClose: { en: 'Close this trip', hi: 'यह ट्रिप बंद कीजिए' },
    tcAdd: { en: 'Add expenses', hi: 'खर्च जोड़िए' },
    tcFrozen: { en: 'Closed trips cannot be changed here.', hi: 'बंद ट्रिप यहाँ बदली नहीं जा सकती।' },
    tcWhatFor: { en: 'What for?', hi: 'किस पर खर्च?' },
    tcKDiesel: { en: 'Diesel on the road', hi: 'रास्ते में डीज़ल' },
    tcKFastag: { en: 'FASTag', hi: 'FASTag' },
    tcKFood: { en: 'Food', hi: 'खाना' },
    tcKBreakdown: { en: 'Breakdown', hi: 'ब्रेकडाउन' },
    tcKPolice: { en: 'Police', hi: 'पुलिस' },
    tcKRto: { en: 'RTO', hi: 'RTO' },
    tcKToll: { en: 'Toll in cash', hi: 'नकद टोल' },
    tcKOther: { en: 'Other', hi: 'अन्य' },
    tcAmount: { en: 'Amount, ₹', hi: 'रकम, ₹' },
    tcRemoveRow: { en: 'Remove this row', hi: 'यह लाइन हटाइए' },
    tcAnother: { en: 'Add another', hi: 'एक और जोड़िए' },
    tcMax: { en: 'Save these 20 first.', hi: 'पहले ये 20 दर्ज कीजिए।' },
    tcSaveExp: { en: 'Save expenses', hi: 'खर्च दर्ज कीजिए' },
    tcExpHint: { en: 'Choose what for and type the amount on every row.', hi: 'हर लाइन पर खर्च किस पर हुआ चुनिए और रकम लिखिए।' },
    tcClosedMeanwhile: { en: 'This trip was closed {0}. Nothing was added.', hi: 'यह ट्रिप {0} बंद हो चुकी है। कुछ नहीं जोड़ा गया।' },
    tcSavedExp: { en: 'Expenses saved', hi: 'खर्च दर्ज हुए' },
    tcCloseTitle: { en: 'Close this trip?', hi: 'यह ट्रिप बंद करें?' },
    tcCloseBody: { en: 'Expenses cannot be added here afterwards.', hi: 'इसके बाद यहाँ खर्च नहीं जोड़े जा सकेंगे।' },
    tcCloseOk: { en: 'Close the trip', hi: 'ट्रिप बंद कीजिए' },
    tcCloseKeep: { en: 'Keep it open', hi: 'चालू रहने दीजिए' },
    tcClosedToast: { en: 'Trip closed', hi: 'ट्रिप बंद हुई' },
    tcNone: { en: 'None', hi: 'कोई नहीं' },
    tcNoneChoice: { en: 'No driver', hi: 'कोई ड्राइवर नहीं' },
    tcOnBus: { en: 'On {0}', hi: '{0} पर' },
    tcNotOnBus: { en: 'Not on a bus', hi: 'किसी बस पर नहीं' },
    tcFindDriver: { en: 'Type a name', hi: 'नाम लिखिए' },
    tcFindBus: { en: 'Type the bus number', hi: 'बस नंबर लिखिए' },
    tcDay: { en: 'Day', hi: 'दिन' },
    tcAllowanceField: { en: 'Allowance, ₹', hi: 'भत्ता, ₹' },
    tcHasOpen: { en: 'This bus has a trip open since {0}.', hi: 'इस बस की ट्रिप {0} से चालू है।' },
    tcOpenThat: { en: 'Open that trip', hi: 'वह ट्रिप खोलिए' },
    tcSaveAllowance: { en: 'Save allowance', hi: 'भत्ता दर्ज कीजिए' },
    tcGiveHint: { en: 'Choose the bus and type the amount.', hi: 'बस चुनिए और रकम लिखिए।' },
    tcBadAmount: { en: 'Type whole rupees.', hi: 'पूरे रुपये लिखिए।' },
    tcSavedAllowance: { en: 'Allowance saved', hi: 'भत्ता दर्ज हुआ' },
    tcGone: { en: 'This trip is no longer here.', hi: 'यह ट्रिप अब यहाँ नहीं है।' }
  });

  var DAY = 86400000;
  var CAP = 200;                                    // rows drawn, then "Show n more" adds as many again
  var MAX_ROWS = 20;                                // expense rows in one save
  var DRIVER_CAP = 50;
  var LOOK_MS = 1000;                               // how often an open sheet asks whether its records are new ones
  var LIST_STORES = ['trips', 'buses', 'drivers'];
  var STORES = ['trips', 'buses', 'drivers', 'users'];
  /* what an expense is for, and how it is usually paid: v2/screens/money.js CATS, the old app's own list */
  var KINDS = [
    { id: 'diesel', word: 'tcKDiesel', mode: 'card' }, { id: 'fastag', word: 'tcKFastag', mode: 'card' },
    { id: 'food', word: 'tcKFood', mode: 'cash' }, { id: 'breakdown', word: 'tcKBreakdown', mode: 'cash' },
    { id: 'police', word: 'tcKPolice', mode: 'cash' }, { id: 'rto', word: 'tcKRto', mode: 'cash' },
    { id: 'toll', word: 'tcKToll', mode: 'cash' }, { id: 'other', word: 'tcKOther', mode: 'cash' }
  ];

  function K() { return root.Kit; }
  function U() { return root.NextToday.util; }
  function M() { return root.NextMoney; }
  function t(id, a) { return W.t(id, a); }
  function esc(s) { return K().esc(s); }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function list(v) { return Array.isArray(v) ? v : null; }
  function live(r) { return !!r && !r._deleted; }
  function cacheNow() { return U().cacheNow(); }
  function loaded(stores) { var c = cacheNow(); return stores.every(function (n) { return Array.isArray(c[n]); }); }
  function arriving(ctx, redraw) { return ctx.arriving ? ctx.arriving(redraw) : ''; }
  function offline() { return !!root.navigator && root.navigator.onLine === false; }

  /* ===== Rules (tested in node) ============================================================================== */

  /* "today at 14:10", "yesterday at 14:10", "3 Dec at 14:10"; a day more than a year back says its year, as Kit.ago does.
     '' for a time that is no date. */
  function when(ts, now) {
    if (!isNum(ts)) return '';
    var d = new Date(ts), n = new Date(now);
    if (!isFinite(d.getTime())) return '';
    var p2 = function (x) { return (x < 10 ? '0' : '') + x; }, hm = p2(d.getHours()) + ':' + p2(d.getMinutes());
    var at = dayStart(ts), today = dayStart(n.getTime());
    if (at === today) return t('tcTodayAt', [hm]);
    if (at === new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1).getTime()) return t('kitYesterdayAt', [hm]);
    if (Math.abs(now - ts) > 365 * DAY) return K().day(ts, true);
    return t('kitDateAt', [d.getDate(), K().month(ts), hm]);
  }
  function dayStart(ts) { var d = new Date(ts); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }
  function ymd(ts) {
    var d = new Date(ts), p2 = function (x) { return (x < 10 ? '0' : '') + x; };
    return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  }
  /* 'yyyy-mm-dd' as that day's local start, or null when it is no day (an empty field, the year half typed) */
  function parseDay(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s == null ? '' : s));
    if (!m || Number(m[1]) < 2000) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return d.getMonth() === Number(m[2]) - 1 ? d.getTime() : null;
  }
  /* today is this moment; an earlier day its own midday, so no time zone puts it into another day or month (v2) */
  function startOf(day, now) {
    var d = parseDay(day);
    if (d === null || d >= dayStart(now)) return now;
    var x = new Date(d);
    return new Date(x.getFullYear(), x.getMonth(), x.getDate(), 12).getTime();
  }

  /* "1,200", "1 200" and "₹1,200" are numbers as people type them; anything else is none */
  function amountOf(v) {
    var s = String(v == null ? '' : v).replace(/[,\s\u20B9]/g, '');
    if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null;
    var n = Math.round(Number(s) * 100) / 100;
    return isNum(n) ? n : null;
  }

  function isOpen(trip) { return trip.status !== 'closed'; }
  function linesOf(trip) { return (list(trip.expenses) || []).filter(function (e) { return !!e && typeof e === 'object'; }); }
  function modeOf(e) { return e.mode === 'card' ? 'card' : 'cash'; }
  function kindOf(id) { for (var i = 0; i < KINDS.length; i++) if (KINDS[i].id === id) return KINDS[i]; return null; }
  function kindName(e) {
    var id = typeof e.cat === 'string' ? e.cat : '', k = kindOf(id);
    return k ? t(k.word) : id || t('n4MTripExp');
  }
  /* Cash and card apart, because only the cash comes out of the allowance. An amount that is no number makes its own sum
     unknown (null), never smaller; expenses that are no list make both so. */
  function sumsOf(trip) {
    var none = trip.expenses === undefined || trip.expenses === null || Array.isArray(trip.expenses) ? 0 : null;
    var s = { cash: none, card: none, all: none };
    linesOf(trip).forEach(function (e) {
      var m = modeOf(e);
      s[m] = s[m] === null || !isNum(e.amount) ? null : s[m] + e.amount;
    });
    ['cash', 'card'].forEach(function (m) { s[m] = paise(s[m]); });
    s.all = s.cash === null || s.card === null ? null : paise(s.cash + s.card);
    s.left = isNum(trip.allowance) && s.cash !== null ? paise(trip.allowance - s.cash) : null;
    return s;
  }
  /* A sum to the paisa: 258.73 + 398.93 + 104.36 + 99.98 is 862.0000000000001 to a computer, and an allowance of 862 spent
     to the last rupee was "Spent beyond the allowance", in red. */
  function paise(v) { return v === null ? null : Math.round(v * 100) / 100; }

  function mapOf(rows) {
    var m = {};
    (list(rows) || []).forEach(function (r) { if (live(r)) m[String(r.id)] = r; });
    return m;
  }
  /* A name, else the id, as every screen here has it; '' for nobody. `coming`: the person may only not have come yet. */
  function isId(v) { return (typeof v === 'string' && v !== '') || isNum(v); }
  function nameIn(maps, id, coming) {
    if (!isId(id)) return '';
    for (var i = 0; i < maps.length; i++) { var r = maps[i][String(id)]; if (r) return String(r.name || r.id); }
    return coming ? '' : String(id);
  }
  function regIn(buses, id) {
    var b = buses[String(id)];
    return b ? String(b.regNo || b.id) : isId(id) ? String(id) : t('shNotRecorded');
  }

  function squash(s) { return String(s == null ? '' : s).toLowerCase().replace(/[\s-]+/g, ''); }
  function words(q) { return String(q || '').toLowerCase().split(/[\s-]+/).filter(Boolean); }
  function has(text, ws) { return ws.every(function (w) { return text.indexOf(w) >= 0; }); }

  /* newest first by what `at` reads, the ones with no time last, and by id where the times are the same */
  function newest(at) {
    return function (a, b) {
      var x = at(a), y = at(b), xn = isNum(x), yn = isNum(y);
      if (xn !== yn) return xn ? -1 : 1;
      if (xn && x !== y) return y - x;
      return String(a.id) < String(b.id) ? -1 : 1;
    };
  }

  /* The trips to list: every open one, then the closed ones that started in the period (money.js: its figures count a
     trip on the day it started) or were closed in it. Each with its bus number squashed for the search, and drawn when it
     is first shown. */
  function listModel(cache, win) {
    var buses = mapOf(cache.buses), drivers = mapOf(cache.drivers), all = (list(cache.trips) || []).filter(live);
    var row = function (trip) { var reg = regIn(buses, trip.busId); return { trip: trip, reg: reg, key: squash(reg), html: '' }; };
    var within = function (ts) { return isNum(ts) && ts >= win.from && ts <= win.to; };
    return {
      drivers: drivers,
      open: all.filter(isOpen).sort(newest(function (x) { return x.startedAt; })).map(row),
      shut: all.filter(function (x) { return !isOpen(x) && (within(x.startedAt) || within(x.closedAt)); })
        .sort(newest(function (x) { return isNum(x.closedAt) ? x.closedAt : x.startedAt; })).map(row)
    };
  }

  /* The open trip of a bus, the newest when it has more than one. */
  function openTripOf(trips, busId) {
    return (list(trips) || []).filter(function (x) { return live(x) && isOpen(x) && String(x.busId) === String(busId); })
      .sort(newest(function (x) { return x.startedAt; }))[0] || null;
  }

  function startedRow(r) { return !!r.kind || String(r.amount).replace(/\s+/g, '') !== ''; }
  function wholeRow(r) { return !!kindOf(r.kind) && amountOf(r.amount) > 0; }
  function rowsReady(rows) { return rows.some(wholeRow) && rows.every(function (r) { return !startedRow(r) || wholeRow(r); }); }

  /* A line's id carries a random part besides the time and its place: two phones must not give two lines one id, for the
     server joins the lists by id and would keep one of them. It is the row's from the start, so a save tapped again
     after one that failed half way (written, but not read back) adds no line twice. */
  function rand() { return Math.floor(Math.random() * 1e6).toString(36); }
  function lineId(now, i) { return 'e-' + now.toString(36) + '-' + i + '-' + rand(); }
  function linesFrom(rows, now, by) {
    return rows.filter(wholeRow).map(function (r) {
      return { id: r.id, cat: r.kind, mode: r.mode === 'card' ? 'card' : 'cash', amount: amountOf(r.amount), note: '', photo: '', at: now, by: by };
    });
  }

  /* ===== Reading and writing ================================================================================= */

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  /* The trip as this device has it now, for a write: from its database, not from the copy on show. */
  function fresh(ctx, id) {
    var D = root.DB;
    if (D && typeof D.get === 'function') return Promise.resolve(D.get('trips', id)).then(function (r) { return live(r) ? r : null; });
    var own = ctx.rows('trips').filter(function (r) { return live(r) && String(r.id) === String(id); })[0];
    return Promise.resolve(own ? clone(own) : null);
  }

  /* -> 'saved', 'closed' (nothing written: it is closed, and `trip` says when) or 'gone' */
  function addLines(ctx, id, rows) {
    return fresh(ctx, id).then(function (trip) {
      if (!trip) return { is: 'gone' };
      if (!isOpen(trip)) return { is: 'closed', trip: trip };
      var had = {};
      linesOf(trip).forEach(function (e) { had[String(e.id)] = true; });
      trip.expenses = (list(trip.expenses) || []).concat(linesFrom(rows, ctx.now(), ctx.user.id).filter(function (e) { return !had[e.id]; }));
      return ctx.write('trips', trip).then(function () { return { is: 'saved' }; });
    });
  }
  function closeTrip(ctx, id) {
    return fresh(ctx, id).then(function (trip) {
      if (!trip) return { is: 'gone' };
      if (!isOpen(trip)) return { is: 'closed' };
      trip.status = 'closed'; trip.closedAt = ctx.now(); trip.closedBy = ctx.user.id;
      return ctx.write('trips', trip).then(function () { return { is: 'saved' }; });
    });
  }
  function newTrip(o, now, by) {
    return { id: o.id, busId: String(o.busId), driverId: o.driverId ? String(o.driverId) : null, fromTo: '', allowance: o.allowance,
      startedAt: startOf(o.day, now), closedAt: null, status: 'active', expenses: [], by: by };
  }

  function pendingTrips() {
    var S1 = root.Sync, out = {};
    try { (S1 && typeof S1.pendingIds === 'function' ? S1.pendingIds('trips') : []).forEach(function (id) { out[String(id)] = true; }); } catch (e) { /* none known */ }
    return out;
  }
  function count(what) {
    try { if (typeof App !== 'undefined' && typeof App.count === 'function') App.count(what); } catch (e) { /* counting never blocks a save */ }
  }

  /* ===== Pieces of drawing =================================================================================== */

  function lockSpec(name, title) {
    return { name: name, title: title, detent: 'medium', body: K().empty({ icon: 'lock', title: t('shNoOpen'), sub: t('shAsk') }) };
  }
  function wrap(text) { return { html: '<span class="sh-wrap">' + esc(text) + '</span>' }; }
  function muted(text) { return { html: '<span class="k-muted">' + esc(text) + '</span>' }; }
  function figure(v) { return { html: '<span class="pa-num">' + esc(U().rupees(v)) + '</span>' }; }
  function kfoot(text) { return '<p class="k-foot">' + esc(text) + '</p>'; }
  function wide(o) { return '<div class="ct-more">' + K().button(o) + '</div>'; }
  function setText(el, sel, text) { var x = el.querySelector(sel); if (x && x.textContent !== text) x.textContent = text; }

  /* The foot: on the desk its element stays and is empty when there is nothing in it (desk.css), on the phone it goes. */
  function setFoot(el, html) {
    var act = el.querySelector('.k-sheet-act'), desk = el.classList.contains('dk-d');
    if (act && act.__tcFoot === html) return;
    if (!html && !desk) { if (act) act.parentNode.removeChild(act); return; }
    if (!act) { act = root.document.createElement('div'); act.className = 'k-sheet-act k-n1'; el.appendChild(act); }
    act.innerHTML = html;
    act.__tcFoot = html;
  }
  /* A primary button that is ready or not, changed where it stands: it is under a finger often enough. */
  function setReady(el, act, ok) {
    var b = el.querySelector('.k-sheet-act [data-act="' + act + '"]'), hint = el.querySelector('.k-sheet-act .k-hint');
    if (b) { if (ok) b.removeAttribute('aria-disabled'); else b.setAttribute('aria-disabled', 'true'); }
    if (hint) { hint.hidden = ok; if (ok) hint.classList.remove('k-hint-err'); }
  }
  function notReady(act, control, label, hint) { return K().button({ label: label, act: act, control: control, disabled: true, hint: hint }); }
  function setLabel(b, text) { var s = b && b.querySelector('span'); if (s) s.textContent = text; }
  function sayErr(el, text, field) {
    var p = el.querySelector('[data-tc-err]');
    if (!p) return;
    p.innerHTML = text ? '<p class="sh-err" role="alert">' + esc(text) + '</p>' : '';
    if (!text) return;
    if (field) field.focus();
    if (p.scrollIntoView) p.scrollIntoView({ block: 'nearest' });
  }

  /* What draws a region again for a reason nobody pressed keeps the focus on the control it was on. */
  function redrawn(el, draw) {
    var a = root.document.activeElement, b = a && a.closest && el.contains(a) ? a.closest('[data-act]') : null;
    var act = b && b.getAttribute('data-act'), args = b && b.getAttribute('data-args');
    draw();
    if (!b || el.contains(b)) return;
    var all = el.querySelectorAll('[data-act="' + act + '"]');
    for (var i = 0; i < all.length; i++) if (all[i].getAttribute('data-args') === args) { all[i].focus({ preventScroll: true }); return; }
  }

  /* An open sheet is not drawn again by the session, which draws screens. So while it is on the page it asks once a second
     whether what it was drawn from is another: a colleague's change, a record that has been sent. */
  function watch(el, sign, draw) {
    if (typeof setInterval !== 'function' || !el || typeof el.isConnected !== 'boolean') return;
    var was = sign(), timer = setInterval(function () {
      if (!el.isConnected) { clearInterval(timer); return; }
      var s = sign();
      if (s.length === was.length && s.every(function (x, i) { return x === was[i]; })) return;
      was = s;
      K().afterPress(function () { if (el.isConnected) redrawn(el, draw); });
    }, LOOK_MS);
    if (timer && timer.unref) timer.unref();
  }
  function signOf(stores) {
    return function () { var c = cacheNow(); return stores.map(function (n) { return c[n]; }).concat([Object.keys(pendingTrips()).join('|')]); };
  }

  /* Every trip list on the page, after a write from here. */
  function repaintLists() {
    var d = root.document, all = d && d.querySelectorAll ? d.querySelectorAll('[data-tc-list]') : [];
    for (var i = 0; i < all.length; i++) if (typeof all[i].__tcDraw === 'function') all[i].__tcDraw();
  }

  /* Several letters in one frame are one drawing. */
  function framed(draw) {
    var due = false, go = root.requestAnimationFrame;
    return function () {
      if (typeof go !== 'function') { draw(); return; }
      if (due) return;
      due = true;
      go.call(root, function () { due = false; draw(); });
    };
  }

  function swap(h, ctx, name, args) { h.close(); setTimeout(function () { ctx.open(name, args); }, 300); }

  /* ===== n4Trips: every trip ================================================================================= */

  function rowHtml(r, m, now, pending, coming) {
    var trip = r.trip, parts = [], right, n = linesOf(trip).length, at, who = nameIn([m.drivers], trip.driverId, coming);
    if (who) parts.push(who);
    if (isOpen(trip)) {
      at = when(trip.startedAt, now);
      if (at) parts.push(n ? (n === 1 ? t('tcOpenOne', [at]) : t('tcOpenSome', [at, n])) : t('tcOpenNone', [at]));
      else parts.push(n ? t('tcExpenses') + ': ' + n : t('tcNoExp'));
      right = isNum(trip.allowance) ? t('tcGiven', [U().rupees(trip.allowance)]) : '\u2014';
    } else {
      at = when(trip.closedAt, now);
      var spent = sumsOf(trip).all;
      parts.push(spent === 0 ? t('tcClosedZero') : at ? t('tcClosedOn', [at]) : t('n4MTripShut'));
      right = spent === 0 ? undefined : t('n4MTripSpent', [U().rupees(spent)]);
    }
    if (pending[String(trip.id)]) parts.push(t('shNotSent'));
    return K().row({ act: 'tcOpen', args: String(trip.id), title: r.reg, sub: wrap(parts.join(' \u00b7 ')), right: right, chevron: true });
  }

  function tripsHtml(m, q, limit, now, pending, coming, period) {
    if (!m.open.length && !m.shut.length) return coming ? K().skeleton(4) : K().empty({ icon: 'money', title: t('n4MNoTrips') });
    var ws = words(q), hit = function (r) { return !ws.length || has(r.key, ws); };
    var open = m.open.filter(hit), shut = m.shut.filter(hit), total = open.length + shut.length;
    if (!total) return coming ? K().skeleton(3) : kfoot(t('shNothing', [String(q).replace(/^\s+|\s+$/g, '')]));
    var draw = function (r) { return r.html || (r.html = rowHtml(r, m, now, pending, coming)); };
    var a = open.slice(0, limit), b = shut.slice(0, limit - a.length);
    return (a.length ? K().group({ head: t('n4MTripOpen'), rows: a.map(draw) }) : '') +
      (b.length ? K().group({ head: [t('n4MTripShut'), period].filter(Boolean).join(' \u00b7 '), rows: b.map(draw) }) : '') +
      (total > a.length + b.length ? '<button type="button" class="k-btn k-btn-plain n4-more" data-act="tcMore">' + esc(t('shMore', [Math.min(CAP, total - a.length - b.length)])) + '</button>' : '');
  }

  function footLine(ctx) {
    var at = U().lastSyncAt();
    return at ? t('shUpdated', [K().ago(at, ctx.now())]) : t('shNotUpdated');
  }

  function tripsSpec(args, ctx) {
    if (!ctx.can('money')) return lockSpec('n4Trips', t('n4MTripsTitle'));
    var period = (args && args.period) || M()._state.period;
    var q = '', limit = CAP, failed = false, late = false, model = null, sign = [], redraw = null, first = true;
    function again() { if (redraw) redraw(); }
    function region() {
      if (failed) return K().error({ title: t('shCouldNot', [t('tcWhat')]), act: 'tcRetry' });
      if (!loaded(LIST_STORES)) return late ? K().skeleton(4) : '';
      var c = cacheNow(), now = ctx.now(), coming = arriving(ctx, again), pending = pendingTrips();
      /* made once from the records as they stand, not once for each letter of a search */
      var s = [c.trips, c.buses, c.drivers, Object.keys(pending).join('|'), dayStart(now), coming, W.lang()];
      if (!model || s.some(function (x, i) { return x !== sign[i]; })) { model = listModel(c, M().windowOf(period, now)); sign = s; }
      return tripsHtml(model, q, limit, now, pending, coming, M().periodName(period, now));
    }
    function foot() { return failed || !loaded(LIST_STORES) || arriving(ctx, again) ? '' : footLine(ctx); }
    return {
      name: 'n4Trips', title: t('n4MTripsTitle'), sub: arriving(ctx, again) || undefined, detent: 'large',
      body: K().search({ id: 'tc-q', placeholder: t('tcFind') }) + '<div data-tc-list>' + region() + '</div><p class="k-foot" data-tc-foot>' + esc(foot()) + '</p>',
      actions: K().button({ label: t('tcGive'), act: 'tcGive', control: 'money-trip-give' }),
      /* The box and the list are set again from the state when this runs once more: the desk draws an entry again from its
         spec, with the body it had when it opened, when what lay over it closes. The first time they stand as `body` has
         just drawn them, and 200 rows are not laid out twice (at 6x that was a third of the opening). */
      onOpen: function (h) {
        var el = h.el, box = el.querySelector('#tc-q'), out = el.querySelector('[data-tc-list]');
        function draw() {
          if (h.el !== el) return;
          out.innerHTML = region();
          setText(el, '.k-sheet-sub', arriving(ctx, again));
          setText(el, '[data-tc-foot]', foot());
        }
        redraw = draw;
        out.__tcDraw = draw;
        function load() {
          Promise.resolve(ctx.load(LIST_STORES)).then(function () { failed = false; draw(); }, function () { failed = true; draw(); });
        }
        box.value = q;
        var typed = framed(draw);
        box.addEventListener('input', function () { q = box.value; limit = CAP; typed(); });
        K().on(el, 'tcOpen', function (b) { ctx.open('trip', { id: String(b.args) }, b); });
        K().on(el, 'tcGive', function (b) { ctx.open('tripGive', {}, b); });
        K().on(el, 'tcMore', function () { limit += CAP; draw(); });
        K().on(el, 'tcRetry', function () { failed = false; draw(); load(); });
        if (!first) draw();
        first = false;
        if (!loaded(LIST_STORES)) {
          load();
          setTimeout(function () { late = true; if (!failed && !loaded(LIST_STORES)) draw(); }, 150);
        }
        var records = signOf(LIST_STORES);
        watch(el, function () { return records().concat([foot()]); }, draw);
      }
    };
  }

  /* ===== trip: one trip ====================================================================================== */

  function whenBy(ts, who, now) {
    var at = when(ts, now);
    return at && who ? t('tcWhenBy', [at, who]) : at || who || t('shNotRecorded');
  }

  function tripHtml(trip, cache, now, coming, closing) {
    var drivers = mapOf(cache.drivers), users = mapOf(cache.users), s = sumsOf(trip), rows, over = s.left !== null && Math.round(-s.left) > 0;      // in whole rupees, as it is said
    var by = function (id) { return nameIn([users, drivers], id, coming); };
    var driver = nameIn([drivers, users], trip.driverId, coming), shutAt = isOpen(trip) ? null : trip.closedAt;
    var out = K().group({ rows: [
      K().row({ title: t('tcDriver'), right: driver || muted(coming && trip.driverId ? coming : t('tcNoDriver')) }),
      K().row({ title: t('tcGivenBy'), sub: wrap(whenBy(trip.startedAt, by(trip.by), now)) }),
      K().row({ title: t('tcAllowance'), right: figure(trip.allowance) })
    ].concat(isOpen(trip) ? [] : [K().row({ title: t('n4MTripShut'), sub: wrap(whenBy(trip.closedAt, by(trip.closedBy), now)) })]) });
    rows = linesOf(trip).map(function (e) {
      var parts = [t(modeOf(e) === 'card' ? 'tcCard' : 'tcCash'), by(e.by), when(e.at, now), isNum(shutAt) && isNum(e.at) && e.at > shutAt ? t('tcAfterClose') : ''];
      return K().row({ title: kindName(e), sub: wrap(parts.filter(Boolean).join(' \u00b7 ')), right: figure(e.amount) });
    });
    out += K().group({ head: t('tcExpenses'), rows: rows.length ? rows : [K().row({ title: muted(t('tcNoExp')) })] });
    out += '<div class="ct-gap"></div>' + K().group({ rows: [
      K().row({ title: t('tcSpentCash'), right: figure(s.cash) }),
      K().row({ title: t('tcSpentCard'), right: figure(s.card) }),
      K().row({ title: t(over ? 'tcOver' : 'tcLeft'), sub: wrap(t('tcLeftSub')), right: over ? { text: U().rupees(-s.left), tone: 'red' } : figure(s.left === null ? null : Math.max(0, s.left)) })
    ] });
    if (!isOpen(trip)) return out + kfoot(t('tcFrozen'));
    return out + wide({ label: t(closing ? 'shSaving' : 'tcClose'), kind: 'secondary', act: 'tcClose', control: 'trip-close' });
  }

  function expRowHtml(r, many) {
    var k = K();
    return '<div data-tc-row="' + r.k + '"><p class="fl-lab-t">' + esc(t('tcWhatFor')) + '</p>' +
      k.chips({ id: 'tcKind', on: r.k + '|' + r.kind, items: KINDS.map(function (x) { return { id: r.k + '|' + x.id, label: t(x.word) }; }) }) +
      '<div data-tc-mode>' + modeHtml(r) + '</div>' +
      k.group({ rows: [k.field({ id: 'tc-amt-' + r.k, label: t('tcAmount'), inputmode: 'decimal', value: r.amount, maxlength: 12 })]
        .concat(many ? [k.row({ act: 'tcRemoveRow', args: String(r.k), title: { html: '<span class="fl-danger">' + esc(t('tcRemoveRow')) + '</span>' } })] : []) }) +
      '<div class="ct-gap"></div></div>';
  }
  function modeHtml(r) {
    return K().segmented({ id: 'tcMode', on: r.k + '|' + r.mode, items: [{ id: r.k + '|cash', label: t('tcCash') }, { id: r.k + '|card', label: t('tcCard') }] });
  }
  function expBodyHtml(rows) {
    var full = rows.length >= MAX_ROWS;
    return '<div data-tc-rows>' + rows.map(function (r) { return expRowHtml(r, rows.length > 1); }).join('') + '</div><div data-tc-err></div>' +
      '<div data-tc-another>' + wide({ label: t('tcAnother'), icon: 'plus', kind: 'secondary', act: 'tcAnother', disabled: full, hint: full ? t('tcMax') : undefined }) + '</div>';
  }

  function tripSpec(args, ctx) {
    if (!ctx.can('money')) return lockSpec('trip', t('n4MTripsTitle'));
    var id = String(args && args.id != null ? args.id : ''), failed = false, late = false, redraw = null;
    var step = null, rows = [], made = 0, busy = '', asking = false;
    function again() { if (redraw) redraw(); }
    function find() { return (list(cacheNow().trips) || []).filter(function (x) { return live(x) && String(x.id) === id; })[0] || null; }
    function title() { var x = find(); return x ? regIn(mapOf(cacheNow().buses), x.busId) : t('n4MTripsTitle'); }
    function body() {
      if (failed) return K().error({ title: t('shCouldNot', [t('tcWhat')]), act: 'tcRetry' });
      if (!loaded(STORES)) return late ? K().skeleton(4) : '';
      var x = find(), coming = arriving(ctx, again);
      if (!x) return coming ? K().skeleton(4) : K().empty({ icon: 'money', title: t('tcGone') });
      return tripHtml(x, cacheNow(), ctx.now(), coming, busy === 'close');
    }
    function foot() {
      var x = failed || !loaded(STORES) ? null : find();
      return x && isOpen(x) ? K().button({ label: t('tcAdd'), act: 'tcAdd', control: 'trip-add' }) : '';
    }
    return {
      name: 'trip', title: title(), detent: 'large', body: body(), actions: foot() || undefined,
      onOpen: function (h) {
        var el = h.el;
        step = null; rows = [];
        function stepOn() { return !!step && step.on(); }
        function view() {                               // the trip itself: drawn whole, for it is short
          h.update(body());
          setText(el, '.k-sheet-title', title());
          setFoot(el, foot());
        }
        function draw() { if (h.el === el && !stepOn()) view(); }
        redraw = draw;
        function load() {
          Promise.resolve(ctx.load(STORES)).then(function () { failed = false; draw(); }, function () { failed = true; draw(); });
        }

        /* ---- the expenses step */
        function rowOf(k) { return rows.filter(function (r) { return String(r.k) === String(k); })[0] || null; }
        function box(k) { return el.querySelector('[data-tc-row="' + k + '"]'); }
        function newRow() { made++; rows.push({ k: made, id: lineId(ctx.now(), made), kind: '', mode: 'cash', byHand: false, amount: '' }); return rows[rows.length - 1]; }
        function changed() {
          h.dirty(rows.some(startedRow));
          setReady(el, 'tcSaveExp', rowsReady(rows));
          sayErr(el, '');
        }
        function drawRows(at) {
          el.querySelector('[data-tc-exp]').innerHTML = expBodyHtml(rows);
          changed();
          var b = at && box(at), chip = b && b.querySelector('.k-chip');
          if (chip) { chip.focus({ preventScroll: true }); if (b.scrollIntoView) b.scrollIntoView({ block: 'nearest' }); }
        }
        function openStep(b) {
          rows = []; newRow();
          step = root.NextStep.open(h, {
            body: '<div data-tc-exp>' + expBodyHtml(rows) + '</div>', footer: notReady('tcSaveExp', 'trip-save', t('tcSaveExp'), t('tcExpHint')), n: 1, from: b,
            guard: function () { return rows.some(startedRow); },
            onBack: function () { step = null; rows = []; view(); }
          });
        }
        function save(b) {
          if (busy || !stepOn() || !rowsReady(rows)) return;
          var mine = step;
          busy = 'exp';
          setLabel(b, t('shSaving'));
          el.querySelector('.k-sheet-body').setAttribute('inert', '');       // what is being saved is not typed over
          function back() {
            busy = '';
            setLabel(b, t('tcSaveExp'));
            var bd = el.querySelector('.k-sheet-body');
            if (bd) bd.removeAttribute('inert');
          }
          addLines(ctx, id, rows).then(function (r) {
            if (r.is !== 'saved') {
              var at = r.trip ? when(r.trip.closedAt, ctx.now()) : '';
              back();
              sayErr(el, r.is === 'gone' ? t('tcGone') : at ? t('tcClosedMeanwhile', [at]) : t('tcFrozen'));
              return;
            }
            count('trip:expenses');
            h.dirty(false);
            K().toast(t(offline() ? 'shSavedPhone' : 'tcSavedExp'));
            K().afterPress(function () { back(); if (mine.on()) mine.end(); repaintLists(); });
          }).catch(function () { back(); K().toast(t('shNotSaved')); });
        }

        /* ---- closing */
        function askClose(b) {
          if (busy || asking) return;
          asking = true;
          K().dialog({ title: t('tcCloseTitle'), body: t('tcCloseBody'), ok: t('tcCloseOk'), cancel: t('tcCloseKeep'), danger: false }).then(function (yes) {
            asking = false;
            if (!yes) { if (b.isConnected) b.focus({ preventScroll: true }); return; }
            busy = 'close';
            draw();
            closeTrip(ctx, id).then(function (r) {
              if (r.is === 'saved') { count('trip:close'); K().toast(t(offline() ? 'shSavedPhone' : 'tcClosedToast')); }
              K().afterPress(function () {
                busy = '';
                draw();
                var ttl = el.querySelector('.k-sheet-title');
                if (ttl) ttl.focus({ preventScroll: true });
                repaintLists();
              });
            }).catch(function () { busy = ''; K().toast(t('shNotSaved')); K().afterPress(draw); });
          });
        }

        K().on(el, 'tcAdd', function (b) { if (!busy) openStep(b); });
        K().on(el, 'tcSaveExp', save);
        K().on(el, 'tcClose', askClose);
        K().on(el, 'tcRetry', function () { failed = false; draw(); load(); });
        K().on(el, 'tcKind', function (b) {
          var p = String(b.args).split('|'), r = rowOf(p[0]), k = kindOf(p[1]);
          if (!r || !k) return;
          r.kind = k.id;
          if (!r.byHand && r.mode !== k.mode) {
            r.mode = k.mode;
            box(r.k).querySelector('[data-tc-mode]').innerHTML = modeHtml(r);
          }
          changed();
        });
        K().on(el, 'tcMode', function (b) {
          var p = String(b.args).split('|'), r = rowOf(p[0]);
          if (r) { r.mode = p[1]; r.byHand = true; }
        });
        K().on(el, 'tcAnother', function () { if (!busy && rows.length < MAX_ROWS) drawRows(newRow().k); });
        K().on(el, 'tcRemoveRow', function (b) {
          if (busy) return;
          var at = rows.indexOf(rowOf(b.args));
          if (at < 0 || rows.length < 2) return;
          rows.splice(at, 1);
          drawRows(rows[Math.min(at, rows.length - 1)].k);
        });
        el.addEventListener('input', function (ev) {
          var m = /^tc-amt-(\d+)$/.exec(String(ev.target && ev.target.id)), r = m && rowOf(m[1]);
          if (r) { r.amount = ev.target.value; changed(); }
        });

        draw();
        if (!loaded(STORES)) {
          load();
          setTimeout(function () { late = true; if (!failed && !loaded(STORES)) draw(); }, 150);
        }
        watch(el, signOf(STORES), function () { if (!busy) draw(); });
      }
    };
  }

  /* ===== tripGive: an allowance ============================================================================== */

  function byText(a, b) { return a.title < b.title ? -1 : a.title > b.title ? 1 : 0; }
  function busItems(buses) {
    return (list(buses) || []).filter(function (b) { return live(b) && !b.archived; }).map(function (b) {
      return { id: String(b.id), title: String(b.regNo || b.id), sub: [b.model, b.company].filter(Boolean).join(' \u00b7 '), key: squash(b.regNo || b.id) };
    }).sort(byText);
  }
  /* Who can drive: on the register, not left or archived, and no conductor (fleet.js crewRows). The bus is the seat's. */
  function driverItems(drivers, buses) {
    var all = list(drivers) || [], seats = root.Seats ? root.Seats.of(all) : null, at = mapOf(buses);
    return all.filter(function (d) { return live(d) && d.status !== 'left' && d.status !== 'archived' && d.crewRole !== 'conductor'; }).map(function (d) {
      var seat = seats ? seats.where(d.id) : null, name = String(d.name || d.id);
      return { id: String(d.id), title: name, sub: seat ? t('tcOnBus', [regIn(at, seat.busId)]) : t('tcNotOnBus'), key: name.toLowerCase() };
    }).sort(byText);
  }
  function findHtml(items, q, cap, first, coming) {
    var ws = words(q), hits = items.filter(function (x) { return has(x.key, ws); }), rows = hits.slice(0, cap).map(function (x) {
      return K().row({ act: 'tcPick', args: x.id, title: x.title, sub: x.sub || undefined });
    });
    if (first && !ws.length) rows.unshift(first);
    return (rows.length ? K().group({ rows: rows }) : '') + (hits.length ? '' : coming ? K().skeleton(3) : ws.length ? kfoot(t('shNothing', [String(q).replace(/^\s+|\s+$/g, '')])) : '') +
      (hits.length > cap ? kfoot(t('ctKeepTyping', [cap])) : '');
  }

  function openHtml(trip, now) {
    if (!trip) return '';
    var at = when(trip.startedAt, now);
    return (at ? '<p class="fl-warn">' + esc(t('tcHasOpen', [at])) + '</p>' : '') + '<div class="ct-gap"></div>' +
      K().group({ rows: [K().row({ act: 'tcOpenThat', args: String(trip.id), title: { html: '<span class="fl-tinttext">' + esc(t('tcOpenThat')) + '</span>' }, chevron: true })] });
  }

  function giveHtml(st, cache, now) {
    var k = K(), today = ymd(now), bus = st.busId ? regIn(mapOf(cache.buses), st.busId) : '', driver = nameIn([mapOf(cache.drivers)], st.driverId);
    return k.group({ rows: [
      k.row({ act: 'tcPickBus', title: t('tcBus'), right: bus || { html: '<span class="ct-tint">' + esc(t('ctChoose')) + '</span>' }, chevron: true }),
      k.row({ act: 'tcPickDriver', title: t('tcDriver'), right: driver || t('tcNone'), chevron: true }),
      k.field({ id: 'tc-day', label: t('tcDay'), type: 'date', value: st.day || today }).replace('type="date"', 'type="date" max="' + today + '"'),
      k.field({ id: 'tc-allow', label: t('tcAllowanceField'), inputmode: 'numeric', value: st.amount, maxlength: 12 })
    ] }) + '<div data-tc-err></div><div data-tc-open>' + openHtml(st.busId ? openTripOf(cache.trips, st.busId) : null, now) + '</div>';
  }

  function tripGiveSpec(args, ctx) {
    if (!ctx.can('money')) return lockSpec('tripGive', t('tcGive'));
    /* `id` is made once: a save that failed half way and is tapped again writes the same trip, not a second one */
    var st = { id: 'trip-' + ctx.now().toString(36) + '-' + rand(), busId: '', driverId: '', day: '', amount: '' }, busy = false, step = null;
    function ready() { return !!st.busId && amountOf(st.amount) > 0; }
    return {
      name: 'tripGive', title: t('tcGive'), detent: 'large', body: giveHtml(st, cacheNow(), ctx.now()),
      actions: notReady('tcSaveGive', 'tripgive-save', t('tcSaveAllowance'), t('tcGiveHint')),
      onOpen: function (h) {
        var el = h.el, fill = null;
        step = null;
        function stepOn() { return !!step && step.on(); }
        function view() { h.update(giveHtml(st, cacheNow(), ctx.now())); setReady(el, 'tcSaveGive', ready()); }
        function drawOpen() {
          var o = el.querySelector('[data-tc-open]');
          if (o) o.innerHTML = openHtml(st.busId ? openTripOf(cacheNow().trips, st.busId) : null, ctx.now());
        }
        function refresh() { if (h.el !== el) return; if (stepOn()) { if (fill) fill(); } else drawOpen(); }

        /* A finder in place of the form: a search and the rows under it. What is found is chosen, and the form is back. */
        function choose(b, o) {
          var q = '', items = null, from = null;
          function html() {
            var c = cacheNow(), coming = arriving(ctx, refresh) || (loaded(STORES) ? '' : t('kitLoading'));
            if (!items || c[o.store] !== from) { items = o.items(c); from = c[o.store]; }
            return findHtml(items, q, o.cap, o.first ? o.first() : '', coming);
          }
          fill = function () { var out = el.querySelector('[data-tc-found]'); if (out) out.innerHTML = html(); };
          step = root.NextStep.open(h, {
            body: K().search({ id: 'tc-find', placeholder: o.placeholder }) + '<div data-tc-found>' + html() + '</div>', from: b,
            onBack: function () { step = null; fill = null; view(); }
          });
          var box = el.querySelector('#tc-find'), typed = framed(function () { if (fill) fill(); });
          box.addEventListener('input', function () { q = box.value; typed(); });
          box.addEventListener('keydown', function (ev) {
            if (ev.key !== 'ArrowDown') return;
            var first = el.querySelector('[data-tc-found] .k-row-tap');
            if (first) { ev.preventDefault(); first.focus(); }
          });
          K().on(el, 'tcPick', function (x) { o.done(String(x.args)); chosen(); });
          K().on(el, 'tcPickNone', function () { o.done(''); chosen(); });
        }
        function chosen() { if (stepOn()) step.end(); h.dirty(true); }

        function save(b) {
          if (busy || !ready()) return;
          var amount = amountOf(st.amount), day = st.day ? parseDay(st.day) : null;
          if (Math.floor(amount) !== amount) { sayErr(el, t('tcBadAmount'), el.querySelector('#tc-allow')); return; }
          if (day !== null && day > dayStart(ctx.now())) { sayErr(el, t('n4FlDateFuture'), el.querySelector('#tc-day')); return; }
          sayErr(el, '');
          busy = true;
          setLabel(b, t('shSaving'));
          el.querySelector('.k-sheet-body').setAttribute('inert', '');
          ctx.write('trips', newTrip({ id: st.id, busId: st.busId, driverId: st.driverId, day: st.day, allowance: amount }, ctx.now(), ctx.user.id)).then(function () {
            h.dirty(false);
            K().toast(t(offline() ? 'shSavedPhone' : 'tcSavedAllowance'));
            K().afterPress(function () { h.close(); repaintLists(); });
          }).catch(function () {
            busy = false;
            setLabel(b, t('tcSaveAllowance'));
            el.querySelector('.k-sheet-body').removeAttribute('inert');
            K().toast(t('shNotSaved'));
          });
        }

        K().on(el, 'tcPickBus', function (b) {
          choose(b, { store: 'buses', cap: CAP, placeholder: t('tcFindBus'), items: function (c) { return busItems(c.buses); }, done: function (id) { st.busId = id; } });
        });
        K().on(el, 'tcPickDriver', function (b) {
          choose(b, { store: 'drivers', cap: DRIVER_CAP, placeholder: t('tcFindDriver'), items: function (c) { return driverItems(c.drivers, c.buses); },
            first: function () { return K().row({ act: 'tcPickNone', title: t('tcNoneChoice') }); }, done: function (id) { st.driverId = id; } });
        });
        K().on(el, 'tcOpenThat', function (b) { if (!busy) swap(h, ctx, 'trip', { id: String(b.args) }); });
        K().on(el, 'tcSaveGive', save);
        el.addEventListener('input', function (ev) {
          var id = ev.target && ev.target.id;
          if (id === 'tc-allow') st.amount = ev.target.value;
          else if (id === 'tc-day') st.day = ev.target.value;
          else return;
          setReady(el, 'tcSaveGive', ready());
          sayErr(el, '');
        });
        /* a day left empty, or half typed, is today again, and says so in the field */
        el.addEventListener('focusout', function (ev) {
          if (!ev.target || ev.target.id !== 'tc-day' || parseDay(ev.target.value) !== null) return;
          st.day = '';
          ev.target.value = ymd(ctx.now());
        });

        view();
        if (!loaded(STORES)) Promise.resolve(ctx.load(STORES)).then(refresh, function () { /* the finders say what they have */ });
        watch(el, signOf(STORES), refresh);
      }
    };
  }

  if (typeof App !== 'undefined') {
    App.defineSheet('n4Trips', tripsSpec, { money: { id: 'money-trip-give', where: 'sheet:n4Trips' } });
    App.defineSheet('trip', tripSpec, { money: { id: 'trip-add', where: 'sheet:trip' } });
    App.defineSheet('tripGive', tripGiveSpec, { money: { id: 'tripgive-save', where: 'sheet:tripGive' } });
  }

  var api = {
    when: when, parseDay: parseDay, startOf: startOf, amountOf: amountOf, linesOf: linesOf, kindName: kindName, sumsOf: sumsOf,
    listModel: listModel, tripsHtml: tripsHtml, tripHtml: tripHtml, openTripOf: openTripOf, rowsReady: rowsReady, lineId: lineId,
    addLines: addLines, closeTrip: closeTrip, newTrip: newTrip, busItems: busItems, driverItems: driverItems, findHtml: findHtml, giveHtml: giveHtml,
    KINDS: KINDS, CAP: CAP, MAX_ROWS: MAX_ROWS
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
