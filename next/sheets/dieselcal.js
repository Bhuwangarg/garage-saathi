/* Saathi Next -- the diesel calendar: one bus's fills by date, to put the old ones right. Plain script, ES5; global
 * NextDieselCal. Styles: next/sheets/dieselcal.css (prefix dc-). Words: prefix dc. Tests: test_next_dieselcal.js (node),
 * test_next_dieselcal_browser.js. Spec: docs/v2/plan/saathi-next-diesel-calendar-ui.md.
 *
 * It only reads, but for Put back. A fill is corrected on busadmin.js's fuelEdit and added on fleet.js's fuelEntry, each
 * opened as a page over the month, which tells this file what it saved. */
var NextDieselCal = (function (root) {
  'use strict';

  /* The ids busadmin.js's correction form says too (dcSearch, dcKm, dcNoReading, dcChanged, dcRefused, dcSomeone) are
     registered in both files with the same words: W.register refuses two different ones. */
  if (typeof W !== 'undefined') {
    W.register({
      dcTitle: { en: 'Diesel calendar', hi: 'डीज़ल कैलेंडर' },
      dcSearch: { en: 'Bus number', hi: 'बस नंबर' },
      dcBackList: { en: 'the bus list', hi: 'बस सूची' },
      dcBackCal: { en: 'the calendar', hi: 'कैलेंडर' },
      dcMonthBefore: { en: 'Month before', hi: 'पिछला महीना' },
      dcMonthAfter: { en: 'Month after', hi: 'अगला महीना' },
      dcNotStarted: { en: 'The next month has not started.', hi: 'अगला महीना अभी शुरू नहीं हुआ।' },
      dcLogStart: { en: 'No fills were logged before {0}.', hi: '{0} से पहले कोई फ़िल दर्ज नहीं हुई।' },
      dcFills: { en: '{0} fills', hi: '{0} फ़िल' },
      dcFill1: { en: '1 fill', hi: '1 फ़िल' },
      dcKmplDash: { en: 'km/l —', hi: 'किमी/ली —' },
      dcKmplNone: { en: 'No trip this month gives a km/l.', hi: 'इस महीने किसी ट्रिप से किमी/ली नहीं बनता।' },
      dcNoFills: { en: 'No fills in {0}', hi: '{0} में कोई फ़िल नहीं' },
      dcWd0: { en: 'Sun', hi: 'रवि' },
      dcWd1: { en: 'Mon', hi: 'सोम' },
      dcWd2: { en: 'Tue', hi: 'मंगल' },
      dcWd3: { en: 'Wed', hi: 'बुध' },
      dcWd4: { en: 'Thu', hi: 'गुरु' },
      dcWd5: { en: 'Fri', hi: 'शुक्र' },
      dcWd6: { en: 'Sat', hi: 'शनि' },
      dcCellNone: { en: 'no fill', hi: 'कोई फ़िल नहीं' },
      dcCellTo: { en: 'to check', hi: 'जाँचना है' },
      dcCellFuture: { en: 'not yet', hi: 'अभी नहीं' },
      dcNotYet: { en: 'This day has not come yet.', hi: 'यह दिन अभी आया नहीं है।' },
      dcCheckN: { en: '{0} days to check', hi: 'जाँचने लायक {0} दिन' },
      dcCheck1: { en: '1 day to check', hi: 'जाँचने लायक 1 दिन' },
      dcCheck0: { en: 'No days to check', hi: 'जाँचने लायक कोई दिन नहीं' },
      dcEarlier: { en: 'Earlier', hi: 'पहले' },
      dcLater: { en: 'Later', hi: 'बाद में' },
      dcEarlierA: { en: 'Earlier day to check', hi: 'पहले का जाँचने लायक दिन' },
      dcLaterA: { en: 'Later day to check', hi: 'बाद का जाँचने लायक दिन' },
      dcNoOther: { en: 'No other day to check.', hi: 'जाँचने लायक कोई और दिन नहीं।' },
      dcArriving: { en: 'Fills are still arriving. A day may look empty when it is not.', hi: 'फ़िल अभी आ रही हैं। कोई दिन खाली दिख सकता है, जबकि वह खाली नहीं है।' },
      dcNoFill: { en: 'No fill on this day', hi: 'इस दिन कोई फ़िल नहीं' },
      dcMaybe: { en: 'Fills are still arriving. This day may not be empty.', hi: 'फ़िल अभी आ रही हैं। हो सकता है यह दिन खाली न हो।' },
      dcAdd: { en: 'Add a fill on this day', hi: 'इस दिन फ़िल जोड़ें' },
      dcWaitAll: { en: 'Wait until all the fills have arrived.', hi: 'सारी फ़िल आने तक रुकें।' },
      dcNoReading: { en: 'no reading', hi: 'रीडिंग नहीं' },
      dcTrip: { en: 'Trip {0}', hi: 'ट्रिप {0}' },
      dcLower: { en: 'Reading lower than on {0}: {1} km', hi: 'रीडिंग {0} की {1} किमी से कम' },
      dcCopy: { en: 'Looks like a copy of another fill on this day', hi: 'इस दिन की दूसरी फ़िल की नकल जैसी लगती है' },
      dcChanged: { en: 'Changed {0} by {1}', hi: '{0} {1} ने बदली' },
      dcPastWarn: { en: 'Saved after a reading warning', hi: 'रीडिंग की चेतावनी के बाद भी सहेजी गई' },
      dcRefused: { en: 'Not accepted by the server: {0}', hi: 'सर्वर ने नहीं ली: {0}' },
      dcRemovedHead: { en: 'Removed', hi: 'हटाई गई' },
      dcRemovedBy: { en: 'Removed {0} by {1}', hi: '{0} {1} ने हटाई' },
      dcSomeone: { en: 'Someone', hi: 'किसी' },
      dcPutBack: { en: 'Put back', hi: 'वापस लाएँ' },
      dcPuttingBack: { en: 'Putting back', hi: 'वापस ला रहे हैं' },
      dcPutBackDone: { en: 'Fill put back', hi: 'फ़िल वापस आ गई' },
      dcLoadErr: { en: 'Could not load the fills', hi: 'फ़िल लोड नहीं हो सकीं' },
      dcLoadBuses: { en: 'Could not load the buses', hi: 'बसें लोड नहीं हो सकीं' },
      dcKm: { en: 'Km reading', hi: 'किमी रीडिंग' },
      /* the sheets' names for "Who opened what" (next/sheets/adoption.js) */
      adPl_dieselBus: { en: 'Diesel calendar: choose a bus', hi: 'डीज़ल कैलेंडर: बस चुनें' },
      adPl_dieselCal: { en: 'Diesel calendar', hi: 'डीज़ल कैलेंडर' }
    });
  }

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function live(r) { return !!r && !r._deleted; }
  function p2(n) { return (n < 10 ? '0' : '') + n; }

  /* ===== the month, as plain functions ====================================================================== */

  /* A day is 'yyyy-mm-dd' by this device's clock, which sorts as text; a month is years * 12 + the month. */
  function dayKey(ms) { var d = new Date(ms); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); }
  function keyDate(key) { return new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10))); }
  function monthNo(ms) { var d = new Date(ms); return d.getFullYear() * 12 + d.getMonth(); }
  function monthFirst(no) { return new Date(Math.floor(no / 12), no % 12, 1); }
  function monthDays(no) { return new Date(Math.floor(no / 12), no % 12 + 1, 0).getDate(); }

  /* the first month of the log: that of the earliest live diesel fill of any bus, this month with none */
  function logStart(fills, now) {
    var first = null, i;
    for (i = 0; i < fills.length; i++) if (live(fills[i]) && isNum(fills[i].at) && (first === null || fills[i].at < first)) first = fills[i].at;
    return first === null ? monthNo(now) : Math.min(monthNo(first), monthNo(now));
  }

  /* six rows of seven, Sunday first, so the block is as tall in every month: null where there is no day */
  function cells(no, now) {
    var out = [], lead = monthFirst(no).getDay(), days = monthDays(no), today = dayKey(now), i;
    for (i = 0; i < 42; i++) {
      var d = i - lead + 1;
      if (d < 1 || d > days) { out.push(null); continue; }
      var key = dayKey(new Date(Math.floor(no / 12), no % 12, d).getTime());
      out.push({ day: d, key: key, today: key === today, future: key > today });
    }
    return out;
  }

  /* One bus's live fills, oldest first, with what was saved from this calendar laid over the cache, which is re-read
     only after the form has gone. over: {id: {rec} | {gone: true}}. */
  function laid(rows, busId, over) {
    var out = [], seen = {}, i, r, id;
    for (i = 0; i < rows.length; i++) {
      r = rows[i];
      if (!live(r)) continue;
      id = String(r.id);
      if (over[id]) { seen[id] = true; if (over[id].gone) continue; r = over[id].rec; }
      out.push(r);
    }
    for (id in over) if (!seen[id] && !over[id].gone) out.push(over[id].rec);
    return out.filter(function (f) { return live(f) && isNum(f.at) && String(f.busId) === String(busId); }).sort(function (a, b) { return a.at - b.at; });
  }

  /* lets go of what the cache has caught up with: a record at least as new, a removed one it no longer has */
  function settle(rows, over) {
    var have = {}, i, id;
    if (!Object.keys(over).length) return;     // nearly every draw: nothing held, so the store is not walked for it
    for (i = 0; i < rows.length; i++) if (live(rows[i])) have[String(rows[i].id)] = rows[i];
    for (id in over) {
      if (over[id].gone ? !have[id] : (have[id] && (have[id].updatedAt || 0) >= (over[id].rec.updatedAt || 0))) delete over[id];
    }
  }

  function hasReading(f) { return isNum(f.odometer) && f.odometer > 0; }

  /* Two fills of one day with the same litres (within 0.1) and the same reading, or neither with one: typed twice. */
  function copies(fills) {
    var byDay = {}, out = {}, i, j, k, list;
    for (i = 0; i < fills.length; i++) { k = dayKey(fills[i].at); (byDay[k] || (byDay[k] = [])).push(fills[i]); }
    for (k in byDay) {
      list = byDay[k];
      for (i = 0; i < list.length; i++) {
        for (j = i + 1; j < list.length; j++) {
          var a = list[i], b = list[j];
          if (!(Math.abs((a.litres || 0) - (b.litres || 0)) <= 0.1000001)) continue;
          if (hasReading(a) || hasReading(b) ? a.odometer !== b.odometer : false) continue;
          out[a.id] = true; out[b.id] = true;
        }
      }
    }
    return out;
  }

  /* What asks to be looked at (UI 6.8): a trip that runs backwards, stands still or does not fit; a fill that looks like
     a copy; a save the server refused. `trips` is NextFleet.trips of the same fills; refused: {id: reason}.
     -> {byDay: {key: true}, days: [key, sorted], copy: {id: true}} */
  function marks(fills, trips, refused, removed) {
    var byDay = {}, copy = copies(fills);
    fills.forEach(function (f) {
      var t = trips.byFill[f.id];
      if ((t && (t.why === 'back' || t.why === 'same' || t.why === 'odd')) || copy[f.id] || refused[f.id] !== undefined) byDay[dayKey(f.at)] = true;
    });
    (removed || []).forEach(function (f) { if (refused[f.id] !== undefined && isNum(f.at)) byDay[dayKey(f.at)] = true; });
    return { byDay: byDay, days: Object.keys(byDay).sort(), copy: copy };
  }

  /* a month's figures of one bus: its fills, and km over litres of the trips that close in it and have a figure */
  function figures(fills, busTrips, no) {
    var out = { n: 0, litres: 0, cost: 0, kmpl: null }, km = 0, lit = 0;
    fills.forEach(function (f) {
      if (monthNo(f.at) !== no) return;
      out.n++;
      if (isNum(f.litres)) out.litres += f.litres;
      if (isNum(f.cost)) out.cost += f.cost;
    });
    (busTrips || []).forEach(function (t) { if (t.kmpl !== null && monthNo(t.at) === no) { km += t.km; lit += t.litres; } });
    if (lit > 0) out.kmpl = km / lit;
    return out;
  }

  /* the day a month opens on: today in this one, else its first day with a fill, else the 1st */
  function choose(no, fills, now) {
    if (no === monthNo(now)) return dayKey(now);
    var best = null;
    fills.forEach(function (f) { if (monthNo(f.at) === no && (best === null || f.at < best)) best = f.at; });
    return dayKey(best === null ? monthFirst(no).getTime() : best);
  }

  function jump(days, key, dir) {
    var i;
    if (dir > 0) { for (i = 0; i < days.length; i++) if (days[i] > key) return days[i]; }
    else for (i = days.length - 1; i >= 0; i--) if (days[i] < key) return days[i];
    return null;
  }

  /* where a key on a day goes, or null where it does nothing: past today, or before the first month of the log */
  function step(key, name, now, start, fills) {
    var d = keyDate(key), y = d.getFullYear(), m = d.getMonth(), no = y * 12 + m, to = null;
    var by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[name];
    if (by) to = new Date(y, m, d.getDate() + by);
    else if (name === 'Home') to = new Date(y, m, 1);
    else if (name === 'End') to = no === monthNo(now) ? new Date(now) : new Date(y, m + 1, 0);
    else if (name === 'PageUp' || name === 'PageDown') {
      var next = no + (name === 'PageUp' ? -1 : 1);
      return next < start || next > monthNo(now) ? null : choose(next, fills, now);
    } else return null;
    var out = dayKey(to.getTime());
    return out > dayKey(now) || monthNo(to.getTime()) < start ? null : out;
  }

  /* ===== the two sheets ===================================================================================== */

  var DAY_CAP = 200, BUS_CAP = 200, LATE_MS = 600000;

  function Kt() { return root.Kit; }
  function Tu() { return root.NextToday.util; }
  function NF() { return root.NextFleet; }
  function esc(s) { return Kt().esc(s); }
  function cacheNow() { return Tu().cacheNow(); }
  function finePointer() { return typeof root.matchMedia === 'function' && root.matchMedia('(pointer: fine)').matches; }
  function locale() { return W.lang() === 'hi' ? 'hi-IN' : 'en-IN'; }
  function monthName(no, year) {
    try { return monthFirst(no).toLocaleDateString(locale(), year ? { month: 'long', year: 'numeric' } : { month: 'long' }); }
    catch (e) { return ''; }
  }
  function unread(names) {
    var C = root.Cache, un = [];
    try { un = C && typeof C.unread === 'function' ? C.unread() || [] : []; } catch (e) { un = []; }
    return names.some(function (n) { return un.indexOf(n) >= 0; });
  }
  /* one collator: localeCompare with options makes one at every comparison, 26 ms for 100 buses at 6x */
  var byNumber = typeof Intl !== 'undefined' && Intl.Collator ? new Intl.Collator(undefined, { numeric: true }).compare : function (a, b) { return a.localeCompare(b); };
  function liveBuses() {
    return (cacheNow().buses || []).filter(live).sort(function (a, b) { return byNumber(String(a.regNo || a.id), String(b.regNo || b.id)); });
  }
  function busBy(id) {
    var all = cacheNow().buses || [], i;
    for (i = 0; i < all.length; i++) if (live(all[i]) && String(all[i].id) === String(id)) return all[i];
    return null;
  }
  function pendingSet() {
    var S = root.Sync, out = {}, ids = [];
    try { ids = (S && S.pendingIds && S.pendingIds('fuel')) || []; } catch (e) { ids = []; }
    ids.forEach(function (id) { out[String(id)] = true; });
    return out;
  }
  function refusedSet() {
    var S = root.Sync, out = {}, list = [];
    try { list = (S && S.refused && S.refused()) || []; } catch (e) { list = []; }
    list.forEach(function (x) { if (x.store === 'fuel') out[String(x.id)] = x.reason; });
    return out;
  }
  /* the server's reason, in the words Not sent gives it where a fill can get it (screens/profile.js WHY) */
  var WHY = { 'stale-unresolved': 'pfWhyStale', 'this fill was removed, so the change to it was not saved': 'pfWhyFillGone' };
  function whyText(reason) { var id = WHY[reason]; return id && W.all()[id] ? W.t(id) : String(reason); }
  function offline() {
    var S = root.Sync;
    try { return !!(S && S.info && S.info().status === 'offline'); } catch (e) { return false; }
  }
  function loadThen(ctx, names, draw) {
    Promise.resolve(ctx.load(names)).then(draw, function (e) { if (typeof console !== 'undefined') console.error('[next] diesel calendar', e); draw(); });
  }

  /* Put back: the removed fill as this device holds it now, live again. `_deleted` is written false, never taken off:
     the server keeps the `true` a write leaves out. One already put back (by a sync, or another tab) is not written. */
  function putBack(ctx, held, early) {
    var D = root.DB;
    return Promise.resolve(D && D._rawGet ? D._rawGet('fuel', held.id) : null).then(function (cur) {
      var rec = cur || held;
      if (!rec._deleted) { early(rec); return rec; }
      return ctx.write('fuel', Object.assign({}, rec, { _deleted: false, _by: ctx.user && ctx.user.id }), { early: early });
    });
  }

  /* ----- which bus (UI 5) ----------------------------------------------------------------------------------- */

  function busSheet(args, ctx) {
    var K = Kt();
    if (!ctx.can('editFuelFill')) return root.NextBusAdmin.lockedSpec(W.t('dcTitle'));
    var q = '', cap = BUS_CAP, H = null, returned = false;
    function matched() {
      var want = q.toLowerCase().replace(/\s+/g, '');
      return liveBuses().filter(function (b) { return !want || String(b.regNo || b.id).toLowerCase().replace(/\s+/g, '').indexOf(want) >= 0; });
    }
    function listHtml() {
      if (unread(['buses'])) return K.error({ title: W.t('dcLoadBuses'), act: 'dcRetry' });
      if (!cacheNow().buses) return K.skeleton(3);
      if (!liveBuses().length) {
        var coming = ctx.arriving ? ctx.arriving(paint) : '';
        return coming ? '<p class="n4-count">' + esc(coming) + '</p>' + K.skeleton(3) : K.empty({ icon: 'bus', title: W.t('n4FlNoBuses') });
      }
      var all = matched();
      if (!all.length) return K.group({ rows: [K.row({ title: { html: '<span class="k-muted">' + esc(W.t('kitNoResults', [q])) + '</span>' } })] });
      var rows = all.slice(0, cap).map(function (b) {
        return K.row({ act: 'dcBus', args: String(b.id), title: String(b.regNo || b.id), sub: String(b.model || ''), chevron: true });
      });
      return K.group({ rows: rows }) + (all.length > rows.length ? '<button type="button" class="k-btn k-btn-plain n4-more" data-act="dcBusMore">' + esc(W.t('n4FlMore', [all.length - rows.length])) + '</button>' : '');
    }
    function paint() { var host = H && H.el.querySelector('#dc-bl'); if (host) K.renew(host, listHtml()); }
    function box() { return H.el.querySelector('#dc-q'); }
    /* back from a bus's month with a mouse: the next number typed replaces the last one */
    function back() {
      returned = true;
      setTimeout(function () { if (H && finePointer() && box()) { box().focus(); box().select(); } returned = false; }, 0);
    }
    function pick(id, origin) {
      var b = busBy(id);
      if (b) ctx.open('dieselCal', { busId: b.id, page: true, onClose: back }, origin);
    }
    function html() { return K.search({ id: 'dc-q', placeholder: W.t('dcSearch') }) + '<div id="dc-bl">' + listHtml() + '</div>'; }
    return {
      name: 'dieselBus', title: W.t('dcTitle'), sub: W.t('n4FlPickBus'), detent: 'large', backAs: W.t('dcBackList'), body: html(),
      /* not while a month lies over it (inert): it is drawn when that closes */
      fresh: function () { if (H && !(H.el && H.el.hasAttribute && H.el.hasAttribute('inert'))) paint(); },
      onOpen: function (h) {
        H = h;
        var input = box();
        if (!input) return;
        input.value = q;
        paint();
        input.addEventListener('input', function () { q = input.value; cap = BUS_CAP; paint(); });
        input.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter') {
            var one = matched();
            ev.preventDefault();
            if (one.length === 1) pick(one[0].id, h.el.querySelector('[data-act="dcBus"]'));
          } else if (ev.key === 'Escape' && input.value) {
            /* clears the box; only an empty box lets Escape reach the sheet */
            ev.preventDefault();
            ev.stopPropagation();
            input.value = q = '';
            paint();
          }
        });
        K.on(h.el, 'dcBus', function (b) { pick(b.args, b); });
        K.on(h.el, 'dcBusMore', function () { cap += BUS_CAP; paint(); });
        K.on(h.el, 'dcRetry', function () { loadThen(ctx, ['buses'], paint); });
        if (!cacheNow().buses) loadThen(ctx, ['buses'], paint);
        if (finePointer() && !returned) input.focus();
      }
    };
  }

  /* ----- the bus's month (UI 6) ----------------------------------------------------------------------------- */

  function calSheet(args, ctx) {
    var K = Kt();
    args = args || {};
    if (!ctx.can('editFuelFill')) return root.NextBusAdmin.lockedSpec(W.t('dcTitle'));
    var busId = String(args.busId);
    var bus = busBy(busId);
    if (!bus && cacheNow().buses) return root.NextBusAdmin.goneSpec(W.t('dcTitle'));

    var now0 = isNum(args.at) ? args.at : ctx.now();
    /* what this sitting keeps: the month and day shown, what was saved or removed here, and the removed fills */
    var st = { month: monthNo(now0), day: dayKey(now0), cap: DAY_CAP, over: {}, removed: {}, read: false, putting: {}, start: null, focusTo: null, said: null, opened: false };
    var H = null, off = null, draws = 0;

    function fillsNow() {
      var rows = cacheNow().fuel || [];
      settle(rows, st.over);
      return laid(rows, busId, st.over);
    }
    function startNow(coming) {
      if (st.start === null || coming) st.start = logStart((cacheNow().fuel || []), ctx.now());
      return st.start;
    }
    /* the removed fills of this bus, read once: the screens' copy does not hold them */
    function readRemoved() {
      var D = root.DB;
      if (st.read || !D || !D._rawAll) return;
      st.read = true;
      Promise.resolve(D._rawAll('fuel')).then(function (all) {
        (all || []).forEach(function (r) {
          if (r && r._deleted && String(r.busId) === busId && isNum(r.at) && !st.removed[r.id] && !st.over[r.id]) st.removed[r.id] = r;
        });
        draw();
      }, function (e) { st.read = false; if (typeof console !== 'undefined') console.error('[next] removed fills', e); });
    }
    function removedNow(fills) {
      var here = {};
      fills.forEach(function (f) { here[f.id] = true; });
      return Object.keys(st.removed).filter(function (id) { return !here[id]; }).map(function (id) { return st.removed[id]; }).sort(function (a, b) { return a.at - b.at; });
    }
    /* everything a draw and a tap work from, made once from the bus's own fills */
    function model() {
      var coming = ctx.arriving ? ctx.arriving(draw) : '';
      var fills = fillsNow(), trips = NF().trips(fills), refused = refusedSet(), removed = removedNow(fills);
      var byId = {}, byDay = {};
      fills.forEach(function (f) { byId[f.id] = f; var k = dayKey(f.at); (byDay[k] || (byDay[k] = [])).push(f); });
      return { coming: coming, fills: fills, trips: trips, refused: refused, removed: removed, byId: byId, byDay: byDay,
        mark: marks(fills, trips, refused, removed), start: startNow(coming), now: ctx.now() };
    }

    /* ----- what it draws ----- */

    function money(v) { return Tu().rupees(v); }
    function litresText(l) { return W.t('n4FlLitresV', [Tu().group(Math.round(l * 10) / 10)]); }
    function countWord(n) { return n === 1 ? W.t('dcFill1') : W.t('dcFills', [n]); }
    function figuresHtml(m) {
      var f = figures(m.fills, m.trips.byBus[m.fills.length ? m.fills[0].busId : ''], st.month);
      if (!f.n) return '<p class="dc-fig">' + esc(W.t('dcNoFills', [monthName(st.month)])) + '</p>';
      var parts = [esc(countWord(f.n)), esc(litresText(f.litres)), esc(f.kmpl === null ? W.t('dcKmplDash') : NF().kmplText(f.kmpl))];
      if (ctx.can('money')) parts.push('<span data-control="cal-rupees">' + esc(money(f.cost)) + '</span>');
      return '<p class="dc-fig">' + parts.join(' \u00b7 ') + '</p>' + (f.kmpl === null ? '<p class="dc-why">' + esc(W.t('dcKmplNone')) + '</p>' : '');
    }
    function arrow(by, icon, word, why) {
      return '<button type="button" class="dc-arrow" data-act="dcMonth" data-args="' + by + '" aria-label="' + esc(W.t(word)) + '"' +
        (why ? ' aria-disabled="true" data-why="' + esc(why) + '"' : '') + '>' + root.Icon(icon, 18) + '</button>';
    }
    function cellHtml(c, m) {
      if (!c) return '<span class="dc-blank"></span>';
      var n = (m.byDay[c.key] || []).length, marked = !!m.mark.byDay[c.key], sel = c.key === st.day;
      var cls = 'dc-d' + (n ? ' dc-has' : '') + (marked ? ' dc-mark' : '') + (sel ? ' dc-sel' : '') + (c.today ? ' dc-today' : '') + (c.future ? ' dc-off' : '');
      var say = Tu().dateLine(keyDate(c.key).getTime()) + ', ' +
        (c.future ? W.t('dcCellFuture') : (n ? countWord(n) : W.t('dcCellNone')) + (marked ? ', ' + W.t('dcCellTo') : ''));
      var inside = '<span class="dc-n">' + c.day + '</span>';
      if (n > 3) inside += '<span class="dc-many" aria-hidden="true">' + (n > 99 ? '99+' : n) + '</span>';
      else if (n) inside += '<span class="dc-dots" aria-hidden="true">' + new Array(n + 1).join('<i></i>') + '</span>';
      if (marked) inside += '<span class="dc-w">' + root.Icon('warning', 10) + '</span>';
      return '<button type="button" class="' + cls + '" data-act="dcDay" data-args="' + c.key + '" tabindex="' + (sel ? '0' : '-1') + '" aria-pressed="' + sel + '"' +
        (c.today ? ' aria-current="date"' : '') + (c.future ? ' aria-disabled="true" data-why="' + esc(W.t('dcNotYet')) + '"' : '') +
        ' aria-label="' + esc(say) + '">' + inside + '</button>';
    }
    function stepHtml(dir, m) {
      var none = jump(m.mark.days, st.day, dir) === null, back = dir < 0;
      return '<button type="button" class="dc-step" data-act="dcJump" data-args="' + dir + '" aria-label="' + esc(W.t(back ? 'dcEarlierA' : 'dcLaterA')) + '"' +
        (none ? ' aria-disabled="true" data-why="' + esc(W.t('dcNoOther')) + '"' : '') + '>' +
        (back ? root.Icon('back', 14) : '') + '<span>' + esc(W.t(back ? 'dcEarlier' : 'dcLater')) + '</span>' + (back ? '' : root.Icon('chevron', 14)) + '</button>';
    }
    function checkHtml(m) {
      var n = m.mark.days.filter(function (k) { return monthNo(keyDate(k).getTime()) === st.month; }).length;
      var text = n ? '<p class="dc-chk-t">' + root.Icon('warning', 14) + '<span>' + esc(n === 1 ? W.t('dcCheck1') : W.t('dcCheckN', [n])) + '</span></p>'
        : '<p class="dc-chk-t dc-zero">' + esc(W.t('dcCheck0')) + '</p>';
      return '<div class="dc-chk">' + text + stepHtml(-1, m) + stepHtml(1, m) + '</div>';
    }
    function monthHtml(m) {
      var week = '', i;
      for (i = 0; i < 7; i++) week += '<span>' + esc(W.t('dcWd' + i)) + '</span>';
      var name = monthName(st.month, true);
      return '<div class="dc-cal"><div class="dc-bar">' +
        arrow(-1, 'back', 'dcMonthBefore', st.month <= m.start ? W.t('dcLogStart', [monthName(m.start, true)]) : '') +
        '<h3 class="dc-mn">' + esc(name) + '</h3>' +
        arrow(1, 'chevron', 'dcMonthAfter', st.month >= monthNo(m.now) ? W.t('dcNotStarted') : '') + '</div>' +
        figuresHtml(m) +
        '<div class="dc-wk" aria-hidden="true">' + week + '</div>' +
        '<div class="dc-grid" role="group" aria-label="' + esc(name) + '">' + cells(st.month, m.now).map(function (c) { return cellHtml(c, m); }).join('') + '</div>' +
        checkHtml(m) + '<p class="k-vh" aria-live="polite" id="dc-live"></p></div>';
    }

    function line(text, cls) { return '<span class="dc-l sh-wrap' + (cls ? ' ' + cls : '') + '">' + text + '</span>'; }
    function bad(text) { return line(root.Icon('warning', 12) + esc(text), 'dc-bad'); }
    function titleOf(f) {
      return [litresText(isNum(f.litres) ? f.litres : 0), money(isNum(f.cost) ? f.cost : 0),
        hasReading(f) ? Tu().group(f.odometer) + ' km' : W.t('dcNoReading')].join(' \u00b7 ');
    }
    function whoOf(f, pending) {
      var id = pending[String(f.id)] ? ctx.user && ctx.user.id : f._by;
      return id ? NF().whoName(cacheNow(), id) : W.t('dcSomeone');
    }
    function tripLine(f, m) {
      var t = m.trips.byFill[f.id];
      if (!t) return '';
      if (t.kmpl !== null) return line(esc(W.t('dcTrip', [W.t('n4FlTripKm', [Tu().group(t.km)])]) + ' \u00b7 ' + NF().kmplText(t.kmpl)));
      var prev = t.prevId !== null ? m.byId[t.prevId] : null;
      var why = t.why === 'back' && prev ? W.t('dcLower', [NF().dayShort(prev.at), Tu().group(prev.odometer)]) : NF().tripWhy(t);
      var text = W.t('dcKmplDash') + ' \u00b7 ' + why;
      return t.why === 'back' || t.why === 'same' || t.why === 'odd' ? bad(text) : line(esc(text));
    }
    function fillRow(f, m, pending) {
      var t = m.trips.byFill[f.id], cache = cacheNow(), sub = tripLine(f, m);
      var facts = [f.full === false && !(t && t.why === 'part') ? W.t('n4FlPartFill') : '', f.pump ? String(f.pump) : '', f.place ? String(f.place) : ''].filter(Boolean);
      if (facts.length) sub += line(esc(facts.join(' \u00b7 ')));
      sub += line(esc(NF().loggedText(cache, f, m.now)), NF().daysLate(f) > 0 ? 'n4-late' : '');
      if (isNum(f.updatedAt) && f.updatedAt > NF().loggedAt(f) + LATE_MS) sub += line(esc(W.t('dcChanged', [K.ago(f.updatedAt, m.now), whoOf(f, pending)])));
      if ((isNum(f.odoBelowLast) && f.odoBelowLast > 0) || (isNum(f.odoAboveNext) && f.odoAboveNext > 0)) sub += line(esc(W.t('dcPastWarn')), 'dc-warn');
      if (m.mark.copy[f.id]) sub += bad(W.t('dcCopy'));
      if (m.refused[f.id] !== undefined) sub += bad(W.t('dcRefused', [whyText(m.refused[f.id])]));
      else if (pending[String(f.id)]) sub += line(esc(W.t('shNotSent')));
      return K.row({ act: 'dcFill', args: String(f.id), title: titleOf(f), sub: { html: sub }, chevron: true });
    }
    function goneRow(f, m, pending) {
      var id = String(f.id), busy = !!st.putting[id];
      var sub = line(esc(W.t('dcRemovedBy', [isNum(f.updatedAt) ? K.ago(f.updatedAt, m.now) : '', whoOf(f, pending)])));
      if (pending[id]) sub += line(esc(W.t('shNotSent')));
      if (m.refused[id] !== undefined) sub += bad(W.t('dcRefused', [whyText(m.refused[id])]));
      return K.row({ title: titleOf(f), sub: { html: sub }, right: { html: '<button type="button" class="pf-pill dc-put" data-act="dcPutBack" data-args="' + esc(id) + '" data-control="fuel-putback"' +
        (busy ? ' aria-disabled="true" data-why="' + esc(W.t('dcPuttingBack')) + '"' : '') + '>' + esc(W.t(busy ? 'dcPuttingBack' : 'dcPutBack')) + '</button>' } });
    }
    function dayHtml(m) {
      var pending = pendingSet(), all = m.byDay[st.day] || [], shown = all.slice(0, st.cap);
      var html = '<div class="dc-day"><h3 class="dc-dh">' + esc(Tu().dateLine(keyDate(st.day).getTime())) + '</h3>';
      html += K.group({ rows: shown.length ? shown.map(function (f) { return fillRow(f, m, pending); })
        : [K.row({ title: { html: '<span class="k-muted">' + esc(W.t(m.coming ? 'dcMaybe' : 'dcNoFill')) + '</span>' } })] });
      if (all.length > shown.length) html += '<button type="button" class="k-btn k-btn-plain n4-more" data-act="dcMore">' + esc(W.t('n4FlMore', [all.length - shown.length])) + '</button>';
      var gone = m.removed.filter(function (f) { return dayKey(f.at) === st.day; });
      if (gone.length) html += '<div class="dc-gone">' + K.group({ head: W.t('dcRemovedHead'), rows: gone.map(function (f) { return goneRow(f, m, pending); }) }) + '</div>';
      return html + '<div class="dc-add">' + K.button({ kind: 'secondary', icon: 'plus', label: W.t('dcAdd'), act: 'dcAdd', control: 'cal-add', disabled: !!m.coming, hint: m.coming ? W.t('dcWaitAll') : '' }) + '</div></div>';
    }
    function html() {
      var cache = cacheNow();
      if (unread(['fuel', 'buses'])) return K.error({ title: W.t('dcLoadErr'), act: 'dcRetry' });
      if (!cache.fuel || !cache.buses) return K.skeleton(3);
      if (!busBy(busId)) return K.empty({ icon: 'bus', title: W.t('baGone') });
      var m = model(), upd = Tu().updatedLine(ctx, draw);
      return (m.coming ? '<p class="dc-note" role="status">' + root.Icon('clock', 16) + '<span>' + esc(W.t('dcArriving')) + '</span></p>' : '') +
        '<div class="dc-wrap" data-control="cal-month">' + monthHtml(m) + dayHtml(m) + '</div>' +
        (upd ? '<p class="dc-upd">' + esc(upd) + '</p>' : '');
    }

    /* ----- drawing, and where the cursor is after it ----- */

    function body() { return H && H.el ? H.el.querySelector('.k-sheet-body') : null; }
    function find(act, a) { var b = body(); return b ? b.querySelector('[data-act="' + act + '"]' + (a === null ? '' : '[data-args="' + String(a).replace(/["\\]/g, '\\$&') + '"]')) : null; }
    function focus(el) { if (el && el.focus) el.focus({ preventScroll: true }); }
    function draw() {
      var b = body();
      if (!b) return;
      draws++;
      var at = root.document.activeElement, was = at && b.contains(at) && at.getAttribute('data-act') ? { act: at.getAttribute('data-act'), args: at.getAttribute('data-args') } : null;
      H.renew(html());
      var to = st.focusTo || (was && !b.contains(root.document.activeElement) ? was : null);
      st.focusTo = null;
      if (to) focus(find(to.act, to.args) || find('dcDay', st.day));
      /* a screen reader hears the new month while the arrows keep the cursor */
      var live_ = b.querySelector('#dc-live'), fig = b.querySelector('.dc-fig'), name = b.querySelector('.dc-mn');
      if (live_ && fig && name && st.said !== st.month) {
        var first = st.said === null;
        st.said = st.month;
        if (!first) setTimeout(function () { live_.textContent = name.textContent + '. ' + fig.textContent; }, 100);
      }
    }
    function show(key) {
      st.month = monthNo(keyDate(key).getTime());
      st.day = key;
      st.cap = DAY_CAP;
    }

    /* what the correction form, or the fill form, has just saved on this device */
    function done(x) {
      if (!x) return;
      if (x.kind === 'discarded') { st.over = {}; st.removed = {}; st.read = false; readRemoved(); draw(); return; }
      var rec = x.rec, id = String(rec.id);
      if (x.kind === 'removed') {
        st.over[id] = { gone: true };
        st.removed[id] = rec;
        st.focusTo = { act: 'dcPutBack', args: id };
      } else {
        st.over[id] = { rec: rec };
        delete st.removed[id];
        if (String(rec.busId) === busId && isNum(rec.at)) { show(dayKey(rec.at)); st.focusTo = { act: 'dcFill', args: id }; }
        else st.focusTo = { act: 'dcDay', args: st.day };
      }
      draw();
      st.back = Date.now();
    }
    /* The form closes on the first of two quick taps on its Save, and the second falls on what the month has at that
       place: Add a fill, or somebody's fill. A tap anywhere else is the person's next one. */
    function second(ev) {
      var was = st.tap, ms = Date.now() - st.back;
      st.tap = [ev.clientX, ev.clientY];
      if (!was || !(ms >= 0 && ms < 500) || Math.abs(was[0] - ev.clientX) > 40 || Math.abs(was[1] - ev.clientY) > 40) return;
      ev.stopPropagation();
      ev.preventDefault();
    }
    function listen(on) {
      var d = root.document;
      if (!d || !d.addEventListener || !d.removeEventListener || st.listening === on) return;
      st.listening = on;
      d[on ? 'addEventListener' : 'removeEventListener']('click', second, true);
    }

    var spec = {
      name: 'dieselCal', title: bus ? String(bus.regNo || bus.id) : W.t('dcTitle'), sub: W.t('dcTitle'), detent: 'large', backAs: W.t('dcBackCal'), page: !!args.page,
      body: html(),
      /* one turn later: a form that closes after a save asks for this just before it says what it saved (done), and the
         month is then drawn once, with the fill in it */
      fresh: function () {
        var n = draws;
        setTimeout(function () { if (draws === n) draw(); }, 0);
      },
      onClose: function () {
        if (off) off();
        off = null;
        listen(false);
        if (typeof args.onClose === 'function') args.onClose();
      },
      onOpen: function (h) {
        H = h;
        var el = h.el;
        /* the desk draws a sheet again from its first body, which is stale by then; a first opening has just drawn it, and
           working the month out twice is what an office PC would feel */
        if (st.opened) h.renew(html());
        st.said = st.month;
        listen(true);
        /* let go of what a sync has since brought, without drawing under the person reading */
        if (!off && root.App && root.App.onData) off = root.App.onData(function () { settle(cacheNow().fuel || [], st.over); });
        K.on(el, 'dcRetry', function () { loadThen(ctx, ['fuel', 'buses'], draw); });
        K.on(el, 'dcMore', function () { st.cap += DAY_CAP; draw(); });
        K.on(el, 'dcMonth', function (b) {
          var m = model(), next = st.month + Number(b.args);
          if (next < m.start || next > monthNo(m.now)) return;
          show(choose(next, m.fills, m.now));
          draw();
        });
        K.on(el, 'dcJump', function (b) {
          var key = jump(model().mark.days, st.day, Number(b.args));
          if (!key) return;
          show(key);
          draw();
        });
        K.on(el, 'dcDay', function (b, ev) {
          var key = String(b.args), again = key === st.day;
          show(key);
          draw();
          /* Enter or Space on the day already chosen goes down to its fills */
          if (again && ev && ev.detail === 0) { focus(find('dcFill', null) || find('dcAdd', null)); return; }
          var head = body() && body().querySelector('.dc-dh');
          if (head && head.scrollIntoView) head.scrollIntoView({ block: 'nearest' });
        });
        K.on(el, 'dcFill', function (b) { ctx.open('fuelEdit', { kind: 'fuel', id: String(b.args), from: 'calendar', page: true, onDone: done }, b); });
        K.on(el, 'dcAdd', function (b) {
          var cur = busBy(busId);
          if (cur) ctx.open('fuelEntry', { from: 'calendar', busId: cur.id, day: st.day, page: true, onDone: done }, b);
        });
        K.on(el, 'dcPutBack', function (b) {
          var id = String(b.args), held = st.removed[id];
          if (!held || st.putting[id]) return;
          st.putting[id] = true;
          draw();
          var back = function (rec) {
            delete st.putting[id];
            delete st.removed[id];
            st.over[id] = { rec: rec };
            st.focusTo = { act: 'dcFill', args: id };
            draw();
            K.toast(W.t('dcPutBackDone'));
          };
          putBack(ctx, held, back).then(null, function () {
            delete st.putting[id];
            st.focusTo = { act: 'dcPutBack', args: id };
            draw();
            K.toast(W.t('shNotSaved'));
          });
        });
        if (!el.__dcKeys) {
          el.__dcKeys = true;
          el.addEventListener('keydown', function (ev) {
            var t = ev.target;
            if (!t || !t.classList || !t.classList.contains('dc-d') || ev.altKey || ev.ctrlKey || ev.metaKey) return;
            if (!/^(Arrow(Left|Right|Up|Down)|Home|End|Page(Up|Down))$/.test(ev.key)) return;
            ev.preventDefault();
            var m = model(), key = step(t.getAttribute('data-args'), ev.key, m.now, m.start, m.fills);
            if (!key) return;
            show(key);
            st.focusTo = { act: 'dcDay', args: key };
            draw();
          });
        }
        readRemoved();
        if (!cacheNow().fuel || !cacheNow().buses || !cacheNow().users) loadThen(ctx, ['fuel', 'buses', 'users'], draw);
        if (!st.opened && finePointer()) focus(find('dcDay', st.day));
        st.opened = true;
      }
    };
    return spec;
  }

  /* ===== registration ======================================================================================= */

  if (typeof App !== 'undefined') {
    App.defineSheet('dieselBus', busSheet, { editFuelFill: { id: 'cal-bus', where: 'sheet:dieselBus' } });
    App.defineSheet('dieselCal', calSheet, { editFuelFill: { id: 'cal-month', where: 'sheet:dieselCal' }, money: { id: 'cal-rupees', where: 'sheet:dieselCal' } });
    App.slot('fuelTop', { cap: 'editFuelFill', sheet: 'dieselBus', title: function () { return W.t('dcTitle'); }, icon: 'calendar', order: 10, control: 'cal-bus' });
    App.slot('busTop', { cap: 'editFuelFill', sheet: 'dieselCal', title: function () { return W.t('dcTitle'); }, icon: 'calendar', order: 35, control: 'cal-month',
      args: function (ctx, bus) { return { busId: bus.id }; } });
  }

  var api = {
    dayKey: dayKey, monthNo: monthNo, logStart: logStart, cells: cells, laid: laid, settle: settle,
    copies: copies, marks: marks, figures: figures, choose: choose, jump: jump, step: step,
    putBack: putBack, sheets: { dieselBus: busSheet, dieselCal: calSheet }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
