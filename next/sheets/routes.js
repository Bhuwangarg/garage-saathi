/* Saathi Next -- routes: where one bus stops and when. Plain script, ES5; global NextRoutes.
 * Styles: next/sheets/routes.css (rt-). Words: prefix rt. Test: test_next_s7.js.
 * Spec: docs/v2/plan/saathi-next-owner-yes-ux.md R1 and saathi-next-owner-yes-ui.md section 3 (slice S7), D12, D13.
 *
 * WHAT IS HERE. Two sheets and one slot entry, registered through the seams in next/app.js:
 *   route      the stops of one bus in order, "Add a stop" at the foot          cap manageRoutes
 *   routeStop  one stop: name, place, radius, go-time, move, remove              cap manageRoutes
 *   "Route"    a row on the bus sheet (slot busTop, order 40)                    cap manageRoutes
 *
 * WHERE THE LOGIC IS. What a sheet decides or writes is a plain function that takes ctx and returns a promise
 * (doSaveStop, doMoveStop, doRemoveStop), so test_next_s7.js drives it in node with no DOM.
 *
 * RECORD SHAPE IS v1'S. { id 'rt-..', busId, name, stops: [{ id 'st-..', name, lat, lng, radiusM, schedTime }] }. The server
 * keeps stops by id (sync_server.py merge), so two people editing different stops do not erase each other, but only if each
 * write starts from the row as it is NOW: every write re-reads the route from IndexedDB (DB.get) just before the put, never
 * from the cache, and edits the one stop by id. Removing the last stop soft-deletes the route, as v1 did.
 *
 * THREE SHEETS DEEP. The kit keeps two sheets open at most (a third replaces the second's body and leaves its buttons
 * behind), and bus -> route -> stop is three. On the phone the route sheet therefore closes itself as the stop opens and is
 * opened again when the stop closes; on the desk the pane has its own back stack and is left alone. Either way the route is
 * drawn from the cache every time it is shown, so it is never a stale copy. */
var NextRoutes = (function (root) {
  'use strict';

  W.register({
    rtRow: { en: 'Route', hi: 'रूट' },
    rtStopsFirst: { en: '{0} stops, first at {1}', hi: '{0} स्टॉप, पहला {1} बजे' },
    rtStopsFirst1: { en: '1 stop, first at {0}', hi: '1 स्टॉप, {0} बजे' },
    rtStops: { en: '{0} stops', hi: '{0} स्टॉप' },
    rtStops1: { en: '1 stop', hi: '1 स्टॉप' },
    rtNone: { en: 'No route', hi: 'कोई रूट नहीं' },
    rtTitle: { en: 'Route', hi: 'रूट' },
    rtStopSub: { en: 'Stop {0} · {1}', hi: 'स्टॉप {0} · {1}' },
    rtNoTime: { en: 'No time', hi: 'समय नहीं' },
    rtNoPlace: { en: 'No place set', hi: 'जगह तय नहीं' },
    rtOnTime: { en: '{0}% on time', hi: '{0}% समय पर' },
    rtFoot: { en: 'On time over the last 30 days.', hi: 'पिछले 30 दिनों में समय पर।' },
    rtAdd: { en: 'Add a stop', hi: 'स्टॉप जोड़ें' },
    rtEmpty: { en: 'No stops yet', hi: 'अभी कोई स्टॉप नहीं' },
    rtBusGone: { en: 'This bus is no longer on the register', hi: 'यह बस अब रजिस्टर में नहीं है' },
    rtNew: { en: 'New stop', hi: 'नया स्टॉप' },
    rtName: { en: 'Name', hi: 'नाम' },
    rtNamePh: { en: 'Sindhi Camp gate', hi: 'सिंधी कैंप गेट' },
    rtWhere: { en: 'Where', hi: 'कहाँ' },
    rtPlaceSet: { en: 'Place set', hi: 'जगह तय है' },
    rtNoPlaceYet: { en: 'No place yet', hi: 'अभी जगह नहीं' },
    rtPaste: { en: 'Paste a place', hi: 'जगह डालें' },
    rtPastePh: { en: 'Paste a map link or 26.91, 75.78', hi: 'मैप लिंक या 26.91, 75.78 डालें' },
    rtDetails: { en: 'Details', hi: 'ब्योरा' },
    rtRadius: { en: 'Radius', hi: 'दायरा' },
    rtGoTime: { en: 'Go-time (optional)', hi: 'चलने का समय (ज़रूरी नहीं)' },
    rtUp: { en: 'Move up', hi: 'ऊपर करें' },
    rtDown: { en: 'Move down', hi: 'नीचे करें' },
    rtMovedUp: { en: 'Moved up', hi: 'ऊपर किया' },
    rtMovedDown: { en: 'Moved down', hi: 'नीचे किया' },
    rtRemove: { en: 'Remove this stop', hi: 'यह स्टॉप हटाएँ' },
    rtRemoveQ: { en: 'Remove {0}?', hi: '{0} हटाएँ?' },
    rtRemoveMsg: { en: 'The other stops keep their order.', hi: 'बाकी स्टॉप उसी क्रम में रहेंगे।' },
    rtRemoveLastQ: { en: 'Remove the last stop?', hi: 'आख़िरी स्टॉप हटाएँ?' },
    rtRemoveLastMsg: { en: 'The route for {0} is removed too.', hi: '{0} का रूट भी हट जाएगा।' },
    rtRemoveOk: { en: 'Remove', hi: 'हटाएँ' },
    rtSave: { en: 'Save the stop', hi: 'स्टॉप सहेजें' },
    rtNeedName: { en: 'Type the stop name', hi: 'स्टॉप का नाम लिखें' },
    rtNeedRadius: { en: 'Radius is at least 10 m', hi: 'दायरा कम से कम 10 m' },
    rtNeedTime: { en: 'Type the time as HH:MM, like 06:30', hi: 'समय HH:MM में लिखें, जैसे 06:30' },
    rtSaved: { en: 'Stop saved', hi: 'स्टॉप सहेजा गया' },
    rtRemoved: { en: 'Stop removed', hi: 'स्टॉप हटाया गया' },
    rtGoneStop: { en: 'This stop was removed on another phone.', hi: 'यह स्टॉप दूसरे फ़ोन से हटा दिया गया।' },
    rtCloseQ: { en: 'Close without saving?', hi: 'बिना सहेजे बंद करें?' },
    rtCloseMsg: { en: 'The place you took is not saved.', hi: 'ली गई जगह सहेजी नहीं गई है।' },
    rtClose: { en: 'Close', hi: 'बंद करें' },
    rtKeep: { en: 'Keep editing', hi: 'बदलते रहें' },
    rtEarlier: { en: 'Place taken earlier', hi: 'पहले ली गई जगह' },
    rtAvgLate: { en: 'Average {0} min late', hi: 'औसतन {0} मिनट देर' },
    rtAvgOnTime: { en: 'On average on time', hi: 'औसतन समय पर' },
    rtLocate: { en: 'Use my location', hi: 'मेरी जगह लें' },
    rtLocating: { en: 'Finding you', hi: 'जगह ढूँढ रहे हैं' },
    rtPlaceRead: { en: 'Place read: {0}', hi: 'जगह: {0}' },
    rtWithin: { en: 'within {0} m', hi: '{0} m के अंदर' },
    rtGeoOff: { en: 'Location is off on this phone', hi: 'इस फ़ोन पर लोकेशन बंद है' },
    rtGeoFail: { en: 'Could not find you. Try again outside.', hi: 'जगह नहीं मिली। बाहर जाकर फिर कोशिश करें।' },
    rtBadPaste: { en: 'Could not read a place from this', hi: 'इससे जगह नहीं पढ़ी जा सकी' },
    /* ui.md 6.5 / D9: the label the adoption screen gives each sheet, in the sheet's own title words */
    adPl_route: { en: 'Route', hi: 'रूट' },
    adPl_routeStop: { en: 'New stop', hi: 'नया स्टॉप' }
  });

  var DAY = 86400000;
  var TIME_OK = /^([01]\d|2[0-3]):[0-5]\d$/;
  /* a place taken or pasted and not saved, kept while the page lives: key 'busId|stopId' or 'busId|new' (ui.md 3.3) */
  var kept = {};

  /* ===== small helpers ===================================================================================== */

  function Kt() { return root.Kit; }
  function esc(s) { return Kt().esc(s); }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function live(r) { return !!r && !r._deleted; }
  function spaced(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').replace(/^ | $/g, ''); }
  /* the first n characters of typed text, counted as characters: a cut by UTF-16 unit left half of an emoji at the end,
     a lone surrogate that no screen can draw (client sweep, C1) */
  function clip(v, n) { return Array.from(String(v == null ? '' : v)).slice(0, n).join(''); }
  function uid(prefix) { return prefix + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36); }
  function offline() { return typeof navigator !== 'undefined' && navigator.onLine === false; }
  function rowsOf(ctx, store) { return ctx.rows(store).filter(live); }
  function busById(ctx, id) { var r = rowsOf(ctx, 'buses'); for (var i = 0; i < r.length; i++) if (String(r[i].id) === String(id)) return r[i]; return null; }
  function regOf(bus) { return String(bus.regNo || bus.id); }

  /* v1 routeForBus: the first route of this bus, deleted ones not counted */
  function routeFor(ctx, busId) {
    var r = rowsOf(ctx, 'routes');
    for (var i = 0; i < r.length; i++) if (String(r[i].busId) === String(busId)) return r[i];
    return null;
  }
  function stopsOf(route) { return route && Array.isArray(route.stops) ? route.stops : []; }

  function pendingBadge(id) {
    var S = root.Sync, ids = null;
    try { ids = S && typeof S.pendingIds === 'function' ? S.pendingIds('routes') : null; } catch (e) { ids = null; }
    return ids && ids.indexOf(String(id)) >= 0 ? Kt().badge(W.t('shNotSent'), 'grey') : '';
  }

  function lockedSpec(title) {
    return { title: title, detent: 'medium', body: Kt().empty({ icon: 'lock', title: W.t('shNoOpen'), sub: W.t('shAsk') }) };
  }

  function primary(label, act, hint, control, disabled) {
    return Kt().button({ label: label, act: act, disabled: !!disabled, hint: hint || '', control: control });
  }
  function primaryOf(el) { return el.querySelector('.k-sheet-act [data-act="rtSave"]'); }
  function paint(el, need, busy) {
    var b = primaryOf(el), hint = el.querySelector('.k-sheet-act .k-hint');
    if (b) b.setAttribute('aria-disabled', need || busy ? 'true' : 'false');
    if (hint) hint.textContent = busy ? '' : (need || '');
  }
  function setLabel(el, label) { var s = el.querySelector('.k-sheet-act [data-act="rtSave"] span'); if (s) s.textContent = label; }
  function toastSaved(msg) { Kt().toast(offline() ? W.t('shSavedPhone') : msg); }

  /* ===== time of day (ui.md 2.2, D13) ======================================================================== */

  /* "630" and "0630" and "6:30" become "06:30". Anything else is returned as typed, never rewritten into something valid. */
  function normTime(s) {
    var t = String(s == null ? '' : s).replace(/^\s+|\s+$/g, ''), m = /^(\d{1,2}):?(\d{2})$/.exec(t);
    if (!m) return t;
    return (m[1].length < 2 ? '0' : '') + m[1] + ':' + m[2];
  }
  function timeOk(s) { return TIME_OK.test(normTime(s)); }

  /* ===== the bus sheet row (ui.md 3.1) ======================================================================= */

  function routeSub(route) {
    var stops = stopsOf(route), n = stops.length, first = null, i;
    if (!route || !n) return W.t('rtNone');
    for (i = 0; i < n; i++) if (stops[i] && stops[i].schedTime) { first = stops[i].schedTime; break; }
    if (first) return n === 1 ? W.t('rtStopsFirst1', [first]) : W.t('rtStopsFirst', [n, first]);
    return n === 1 ? W.t('rtStops1') : W.t('rtStops', [n]);
  }

  /* ===== punctuality (ui.md 3.4), read only ================================================================== */

  /* v1 stopPunctuality (app.js:12286) as written: late is more than 3 minutes, over the rows of this stop that carry a
     deltaMin, here limited to the last 30 days. No rows: onTime is null and nothing is drawn, never "0%". */
  function punctuality(stop, logs, now) {
    var since = now - 30 * DAY, rows = (logs || []).filter(function (t) {
      return t && t.stopId === stop.id && t.deltaMin != null && isNum(t.at) && t.at >= since;
    });
    if (!rows.length) return { n: 0, onTime: null, avgLate: 0 };
    var late = rows.filter(function (t) { return t.deltaMin > 3; }).length;
    var sum = rows.reduce(function (s, t) { return s + Math.max(0, t.deltaMin); }, 0);
    return { n: rows.length, onTime: Math.round((rows.length - late) / rows.length * 100), avgLate: Math.round(sum / rows.length) };
  }

  /* ===== writes ============================================================================================== */

  /* The route as IndexedDB holds it now. The id comes from the cache; when the cache has none, the store is scanned
     once so a route made on another phone seconds ago is found, not doubled (two routes of one bus would hide each other). */
  function freshRoute(ctx, busId) {
    var D = root.DB, cached = routeFor(ctx, busId);
    function scan() {
      if (typeof D._rawAll !== 'function') return null;
      return Promise.resolve(D._rawAll('routes')).then(function (all) {
        for (var i = 0; i < (all || []).length; i++) if (live(all[i]) && String(all[i].busId) === String(busId)) return all[i];
        return null;
      });
    }
    if (!cached) return Promise.resolve(scan());
    return Promise.resolve(D.get('routes', cached.id)).then(function (r) { return live(r) ? r : scan(); });
  }

  /* the first thing missing, in the order the fields appear; null when the stop can be saved. f: { name, radius, time } */
  function stopNeed(f) {
    if (!spaced(f.name)) return W.t('rtNeedName');
    var r = String(f.radius == null ? '' : f.radius).replace(/^\s+|\s+$/g, '');
    if (!/^\d+$/.test(r) || Number(r) < 10) return W.t('rtNeedRadius');
    if (String(f.time == null ? '' : f.time).replace(/\s+/g, '') !== '' && !timeOk(f.time)) return W.t('rtNeedTime');
    return null;
  }

  /* o: { busId, stopId|null, name, radius, time, place: {lat,lng}|null }  -> { ok, reason?, gone?, id? }
     Re-reads the route, edits only the stop with this id, appends a new one; a stop that has gone writes nothing. */
  function doSaveStop(ctx, o) {
    var need = stopNeed(o);
    if (need) return Promise.resolve({ ok: false, reason: need });
    var bus = busById(ctx, o.busId);
    if (!bus) return Promise.resolve({ ok: false, gone: true, reason: W.t('rtBusGone') });
    return freshRoute(ctx, o.busId).then(function (route) {
      var stops, stop = null, i, newRoute = false;
      if (!route) { route = { id: uid('rt-'), busId: bus.id, name: regOf(bus), stops: [] }; newRoute = true; }
      route.stops = stops = stopsOf(route);
      if (o.stopId) {
        for (i = 0; i < stops.length; i++) if (stops[i] && stops[i].id === o.stopId) { stop = stops[i]; break; }
        if (!stop) return { ok: false, gone: true, reason: W.t('rtGoneStop') };
      } else {
        stop = { id: uid('st-'), name: '', lat: null, lng: null, radiusM: 150, schedTime: '' };
        stops.push(stop);
      }
      stop.name = clip(spaced(o.name), 60);
      stop.radiusM = Math.round(Number(o.radius));
      stop.schedTime = String(o.time == null ? '' : o.time).replace(/\s+/g, '') === '' ? '' : normTime(o.time);
      if (o.place && isNum(o.place.lat) && isNum(o.place.lng)) { stop.lat = o.place.lat; stop.lng = o.place.lng; }
      else if (!isNum(stop.lat) || !isNum(stop.lng)) { stop.lat = null; stop.lng = null; }
      return ctx.write('routes', route).then(function () { return { ok: true, route: route, stop: stop, created: newRoute, id: stop.id }; });
    });
  }

  /* dir -1 up, +1 down. Writes at once (D12). { ok, moved } or { ok:false, gone:true } */
  function doMoveStop(ctx, o) {
    return freshRoute(ctx, o.busId).then(function (route) {
      var stops = stopsOf(route), i, at = -1;
      for (i = 0; i < stops.length; i++) if (stops[i] && stops[i].id === o.stopId) { at = i; break; }
      if (at < 0) return { ok: false, gone: true, reason: W.t('rtGoneStop') };
      var to = at + (o.dir < 0 ? -1 : 1);
      if (to < 0 || to >= stops.length) return { ok: true, moved: false };
      var x = stops[at]; stops[at] = stops[to]; stops[to] = x;
      return ctx.write('routes', route).then(function () { return { ok: true, moved: true, route: route }; });
    });
  }

  /* Removes the stop; the last one takes the route with it (soft delete, which syncs as a tombstone, as v1 did). */
  function doRemoveStop(ctx, o) {
    var D = root.DB;
    return freshRoute(ctx, o.busId).then(function (route) {
      var stops = stopsOf(route), keep = stops.filter(function (s) { return s && s.id !== o.stopId; });
      if (!route || keep.length === stops.length) return { ok: false, gone: true, reason: W.t('rtGoneStop') };
      if (!keep.length) {
        return Promise.resolve(D.softDel('routes', route.id)).then(function () { return ctx.load(['routes']); }).then(function () {
          ctx.redraw();
          return { ok: true, routeRemoved: true };
        });
      }
      route.stops = keep;
      return ctx.write('routes', route).then(function () { return { ok: true, routeRemoved: false, route: route }; });
    });
  }

  /* ===== place capture (ui.md 2.1) =========================================================================== */

  function fmtPlace(p, d) { return p.lat.toFixed(d) + ', ' + p.lng.toFixed(d); }
  function parsePlace(txt) { var B = root.NextBusAdmin; return B && B.parsePlace ? B.parsePlace(txt) : null; }

  /* ===== the bus sheet row ===================================================================================== */

  function rowTitle() { return W.t('rtRow'); }
  /* A bus with no route may only be one whose route has not come: while the first copy of the data is arriving (app.js
     ctx.arriving) this row and the sheet behind it say that, never "no stops". */
  function arriving(ctx, redraw) { return ctx.arriving ? ctx.arriving(redraw) : ''; }
  function rowSub(ctx, bus) { var route = routeFor(ctx, bus.id); return (!route && arriving(ctx)) || routeSub(route); }

  /* ===== route ============================================================================================== */

  function routeBody(ctx, bus, redraw) {
    var K = Kt(), route = routeFor(ctx, bus.id), stops = stopsOf(route), now = ctx.now(), logs = ctx.rows('triplog');
    var footer = '';
    var rows = [], any = false;
    stops.slice(0, 200).forEach(function (s, i) {
      var time = s.schedTime ? s.schedTime : W.t('rtNoTime');
      var p = punctuality(s, logs, now), sub = esc(W.t('rtStopSub', [i + 1, time]));
      if (!isNum(s.lat) || !isNum(s.lng)) sub += ' · <span class="k-tone-amber">' + esc(W.t('rtNoPlace')) + '</span>';
      if (p.onTime !== null) any = true;
      rows.push(K.row({
        icon: { name: 'pin', tone: 'grey' }, title: s.name, sub: { html: '<span class="sh-wrap">' + sub + '</span>' },
        right: p.onTime !== null ? W.t('rtOnTime', [p.onTime]) : undefined, chevron: true,
        act: 'rtStop', args: { busId: bus.id, stopId: s.id }
      }));
    });
    var body = (route ? pendingBadge(route.id) : '') + (rows.length ? K.group({ rows: rows }) : arriving(ctx, redraw) ? K.skeleton(3) : K.empty({ icon: 'pin', title: W.t('rtEmpty') }));
    if (any) body += '<p class="k-foot">' + esc(W.t('rtFoot')) + '</p>';
    return body + footer;
  }

  function routeSpec(args, ctx) {
    var K = Kt();
    if (!ctx.can('manageRoutes')) return lockedSpec(W.t('rtTitle'));
    var busId = args && args.busId, bus = busById(ctx, busId);
    if (!bus) return { title: W.t('rtTitle'), detent: 'large', body: K.empty({ icon: 'bus', title: W.t('rtBusGone') }) };
    var cached = !!(root.S && root.S.cache && root.S.cache.routes), drawn = null;
    function again() { if (drawn) drawn(); }
    return {
      name: 'route', title: W.t('rtTitle'), sub: regOf(bus), detent: 'large', body: cached ? routeBody(ctx, bus, again) : '',
      actions: [primary(W.t('rtAdd'), 'rtAdd', '', 'route-add', false)],
      onClose: function () { refreshBusBehind(ctx, bus.id); },
      onOpen: function (h) {
        var el = h.el, done = cached, timer = null;
        function draw() {
          var b = busById(ctx, busId);
          h.update(b ? routeBody(ctx, b, again) : K.empty({ icon: 'bus', title: W.t('rtBusGone') }));
        }
        drawn = draw;
        function openStop(a, origin) {
          /* phone: the kit holds two sheets, so step out of the way and come back when the stop closes (see the header) */
          if (!ctx.desk) h.close();
          ctx.open('routeStop', { busId: busId, stopId: a.stopId, back: !ctx.desk }, ctx.desk ? origin : undefined);
        }
        K.on(el, 'rtStop', function (b) { openStop(b.args || {}, b.el); });
        K.on(el, 'rtAdd', function (b) { openStop({}, b.el); });
        /* back from a stop on the desk lands here again: draw from the cache now, not from the spec's old body */
        if (cached) draw();
        else {
          timer = setTimeout(function () { if (!done) h.update(K.skeleton(3)); }, 150);
          Promise.resolve(ctx.load(['routes', 'triplog', 'buses'])).then(function () { done = true; clearTimeout(timer); draw(); },
            function () { done = true; clearTimeout(timer); draw(); });
        }
      }
    };
  }

  /* The bus sheet beneath was drawn before this sheet changed the route: draw it again in place (the sheet on top of the
     stack is that sheet once this one is closed; on the desk the stack is the pane's and this finds nothing). */
  function refreshBusBehind(ctx, busId) {
    try {
      var top = Kt().sheet.top(), reg = root.App && root.App.registry && root.App.registry().sheets;
      if (!top || !reg || !reg.bus || top.el.getAttribute('data-sheet') !== 'bus') return;
      var spec = reg.bus({ id: busId }, ctx);
      if (spec && typeof spec.body === 'string') top.update(spec.body);
    } catch (e) { /* the bus sheet stays as it was; the next open reads the new row */ }
  }

  /* ===== routeStop ============================================================================================ */

  function stopSpec(args, ctx) {
    var K = Kt();
    if (!ctx.can('manageRoutes')) return lockedSpec(W.t('rtNew'));
    var busId = args && args.busId, stopId = args && args.stopId ? String(args.stopId) : null, back = !!(args && args.back);
    var bus = busById(ctx, busId);
    if (!bus) return { title: W.t('rtNew'), detent: 'large', body: K.empty({ icon: 'bus', title: W.t('rtBusGone') }) };
    var route0 = routeFor(ctx, busId), cur = null, key = busId + '|' + (stopId || 'new');
    if (stopId) stopsOf(route0).forEach(function (s) { if (s && s.id === stopId) cur = s; });
    if (stopId && !cur) return { title: W.t('rtNew'), detent: 'large', body: '<p class="sh-err">' + esc(W.t('rtGoneStop')) + '</p>' };

    /* the form, held here so a redraw (after a move) keeps what was typed */
    var st = {
      name: cur ? cur.name || '' : '', paste: '', radius: cur && cur.radiusM ? String(cur.radiusM) : '150', time: cur ? cur.schedTime || '' : '',
      place: cur && isNum(cur.lat) && isNum(cur.lng) ? { lat: cur.lat, lng: cur.lng } : null,
      note: null, busy: false, saving: false, saved: false, dirtyPlace: false, err: ''
    };
    var earlier = kept[key] || null;
    if (earlier) { st.place = { lat: earlier.lat, lng: earlier.lng }; st.dirtyPlace = true; st.note = { text: W.t('rtEarlier') }; }

    function nowRoute() { return routeFor(ctx, busId); }
    function position() {
      var stops = stopsOf(nowRoute()), i;
      for (i = 0; i < stops.length; i++) if (stops[i] && stops[i].id === stopId) return { i: i, n: stops.length };
      return null;
    }
    function placeRow() {
      return st.place
        ? K.row({ icon: { name: 'pin', tone: 'grey' }, title: W.t('rtPlaceSet'), right: fmtPlace(st.place, 4) })
        : K.row({ icon: { name: 'pin', tone: 'grey' }, title: { html: '<span class="rt-dim">' + esc(W.t('rtNoPlaceYet')) + '</span>' } });
    }
    function noteHtml() {
      return '<p class="' + (st.note && st.note.err ? 'sh-err' : 'sh-fact') + '" id="rt-note" aria-live="polite">' + (st.note ? esc(st.note.text) : '') + '</p>';
    }
    function avgRow() {
      if (!cur) return '';
      var p = punctuality(cur, ctx.rows('triplog'), ctx.now());
      if (p.onTime === null) return '';
      return K.row({ icon: { name: 'clock', tone: 'grey' }, title: p.avgLate > 0 ? W.t('rtAvgLate', [p.avgLate]) : W.t('rtAvgOnTime') });
    }
    function html() {
      var pos = stopId ? position() : null, mv = [];
      if (pos && pos.i > 0) mv.push(K.row({ title: W.t('rtUp'), act: 'rtMove', args: -1 }));
      if (pos && pos.i < pos.n - 1) mv.push(K.row({ title: W.t('rtDown'), act: 'rtMove', args: 1 }));
      return K.group({ rows: [K.field({ id: 'rt-name', label: W.t('rtName'), stack: true, placeholder: W.t('rtNamePh'), maxlength: 60, value: st.name })] }) +
        '<p class="sh-err" id="rt-err" role="alert"' + (st.err ? '' : ' hidden') + '>' + esc(st.err) + '</p>' +
        '<div id="rt-where">' + K.group({ head: W.t('rtWhere'), rows: [placeRow(),
          K.field({ id: 'rt-paste', label: W.t('rtPaste'), stack: true, placeholder: W.t('rtPastePh'), maxlength: 500, value: st.paste })] }) + '</div>' +
        '<div class="rt-locate">' + K.button({ kind: 'plain', icon: 'pin', label: st.busy ? W.t('rtLocating') : W.t('rtLocate'), act: 'rtLocate', disabled: st.busy }) + '</div>' + noteHtml() +
        '<div class="sh-gap"></div>' +
        K.group({ head: W.t('rtDetails'), rows: [
          K.field({ id: 'rt-radius', label: W.t('rtRadius'), inputmode: 'numeric', unit: 'm', maxlength: 5, value: st.radius }),
          K.field({ id: 'rt-time', label: W.t('rtGoTime'), inputmode: 'numeric', maxlength: 5, placeholder: '06:30', value: st.time })
        ].concat(avgRow() ? [avgRow()] : []) }) +
        (mv.length ? '<div class="sh-gap"></div>' + K.group({ rows: mv }) : '') +
        (cur ? '<div class="sh-gap"></div>' + K.group({ rows: [K.row({ act: 'rtRemove', icon: { name: 'close', tone: 'red' }, title: { html: '<span class="rt-danger">' + esc(W.t('rtRemove')) + '</span>' } })] }) : '');
    }

    var spec = {
      name: 'routeStop', title: cur ? cur.name : W.t('rtNew'), sub: regOf(bus), detent: 'large', body: html(),
      actions: [primary(W.t('rtSave'), 'rtSave', '', 'route-stop-save', true)],
      /* An earlier place is carried over from a sheet that was closed unsaved: closing asks again, in this sheet's own words.
         A place taken in THIS sheet makes the kit's dirty check fire (an input event, below); the kit reads confirmClose only
         when it opens, so those words are the kit's own. */
      onClose: function () {
        if (!st.saved && st.dirtyPlace && st.place) kept[key] = { lat: st.place.lat, lng: st.place.lng };
        if (back && !ctx.desk && !st.gone) ctx.open('route', { busId: busId });
      },
      onOpen: function (h) {
        var el = h.el;
        function v(id) { var n = el.querySelector('#' + id); return n ? n.value : ''; }
        function read() { st.name = v('rt-name'); st.paste = v('rt-paste'); st.radius = v('rt-radius'); st.time = v('rt-time'); }
        function need() { read(); return stopNeed(st); }
        function setNote(n) {
          st.note = n;
          var p = el.querySelector('#rt-note');
          if (!p) return;
          p.className = n && n.err ? 'sh-err' : 'sh-fact';
          p.textContent = n ? n.text : '';
        }
        function setErr(msg) {
          st.err = msg || '';
          var p = el.querySelector('#rt-err');
          if (p) { p.textContent = st.err; p.hidden = !st.err; }
        }
        function placeChanged() {
          var r = el.querySelector('#rt-where .k-row');
          if (r) r.outerHTML = placeRow();
          st.dirtyPlace = true;
        }
        function dirty() { try { el.dispatchEvent(new root.Event('input', { bubbles: true })); } catch (e) { /* no DOM events: nothing to mark */ } }
        function redraw() {
          read();
          h.update(html());
          paint(el, need(), st.saving);
        }
        el.addEventListener('input', function (ev) {
          setErr('');
          if (ev.target && ev.target.id === 'rt-paste') {
            var p = parsePlace(st.paste = ev.target.value);
            if (p) { st.place = p; placeChanged(); setNote({ text: W.t('rtPlaceRead', [fmtPlace(p, 5)]) }); }
          }
          paint(el, need(), st.saving);
        });
        /* a map link that did not parse is an error once the box is left, not on every key */
        el.addEventListener('change', function (ev) {
          if (!ev.target) return;
          if (ev.target.id === 'rt-paste') {
            var t = spaced(ev.target.value);
            if (t && !parsePlace(t)) setNote({ err: true, text: W.t('rtBadPaste') });
          } else if (ev.target.id === 'rt-time') {
            ev.target.value = st.time = normTime(ev.target.value);
            paint(el, need(), st.saving);
          }
        });
        el.addEventListener('blur', function (ev) {
          if (ev.target && ev.target.id === 'rt-time') { ev.target.value = st.time = normTime(ev.target.value); paint(el, need(), st.saving); }
        }, true);
        K.on(el, 'rtLocate', function (b) {
          if (st.busy) return;
          var nav = root.navigator, geo = nav && nav.geolocation;
          if (!geo || typeof geo.getCurrentPosition !== 'function') { setNote({ err: true, text: W.t('rtGeoOff') }); return; }
          st.busy = true;
          var btn = b.el || el.querySelector('[data-act="rtLocate"]');
          function idle() {
            st.busy = false;
            var bb = el.querySelector('[data-act="rtLocate"]');
            if (bb) { bb.removeAttribute('aria-disabled'); var s = bb.querySelector('span'); if (s) s.textContent = W.t('rtLocate'); }
          }
          if (btn) { btn.setAttribute('aria-disabled', 'true'); var sp = btn.querySelector('span'); if (sp) sp.textContent = W.t('rtLocating'); }
          geo.getCurrentPosition(function (pos) {
            var c = pos && pos.coords, lat = Number(c && c.latitude), lng = Number(c && c.longitude), acc = Number(c && c.accuracy);
            idle();
            if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) { setNote({ err: true, text: W.t('rtGeoFail') }); return; }
            st.place = { lat: lat, lng: lng };
            placeChanged();
            setNote({ text: W.t('rtPlaceRead', [fmtPlace(st.place, 5)]) + (isFinite(acc) && acc > 0 ? ' · ' + W.t('rtWithin', [Math.round(acc)]) : '') });
            dirty();
            paint(el, need(), st.saving);
          }, function (err) {
            idle();
            setNote({ err: true, text: err && err.code === 1 ? W.t('rtGeoOff') : W.t('rtGeoFail') });
          }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
        });
        K.on(el, 'rtSave', function (b) {
          if (st.saving) return;
          if (need()) { K.shake(b.el || primaryOf(el)); return; }
          st.saving = true; paint(el, null, true); setLabel(el, W.t('shSaving'));
          doSaveStop(ctx, { busId: busId, stopId: stopId, name: st.name, radius: st.radius, time: st.time, place: st.place }).then(function (r) {
            if (!r.ok) {
              st.saving = false; setLabel(el, W.t('rtSave')); paint(el, need(), false);
              if (r.gone) setErr(r.reason);
              return;
            }
            st.saved = true; delete kept[key];
            toastSaved(W.t('rtSaved'));
            h.close();
          }).then(null, function () { st.saving = false; setLabel(el, W.t('rtSave')); paint(el, need(), false); K.toast(W.t('shNotSaved')); });
        });
        K.on(el, 'rtMove', function (b) {
          var dir = Number(b.args) < 0 ? -1 : 1;
          doMoveStop(ctx, { busId: busId, stopId: stopId, dir: dir }).then(function (r) {
            if (!r.ok) { setErr(r.reason); return; }
            K.toast(W.t(dir < 0 ? 'rtMovedUp' : 'rtMovedDown'));
            K.afterPress(redraw);      // "Move up" is tapped again before the first is saved
          }).then(null, function () { K.toast(W.t('shNotSaved')); });
        });
        K.on(el, 'rtRemove', function () {
          var pos = position(), last = pos && pos.n === 1;
          K.dialog({
            title: last ? W.t('rtRemoveLastQ') : W.t('rtRemoveQ', [cur.name]),
            body: last ? W.t('rtRemoveLastMsg', [regOf(bus)]) : W.t('rtRemoveMsg'),
            cancel: W.t('cancel'), ok: W.t('rtRemoveOk'), danger: true
          }).then(function (ok) {
            if (!ok) return null;
            return doRemoveStop(ctx, { busId: busId, stopId: stopId }).then(function (r) {
              if (!r.ok) { setErr(r.reason); return; }
              st.saved = true; delete kept[key];
              K.toast(W.t('rtRemoved'));
              h.close();
            });
          }).then(null, function () { K.toast(W.t('shNotSaved')); });
        });
        paint(el, need(), false);
      }
    };
    /* a place carried over from an earlier close: the sheet opens dirty, and closing asks in this sheet's words */
    if (earlier) spec.confirmClose = { title: W.t('rtCloseQ'), body: W.t('rtCloseMsg'), ok: W.t('rtClose'), cancel: W.t('rtKeep') };
    return spec;
  }

  /* ===== registration ====================================================================================== */

  if (typeof App !== 'undefined') {
    App.defineSheet('route', routeSpec, { manageRoutes: { id: 'route-add', where: 'sheet:route' } });
    App.defineSheet('routeStop', stopSpec, { manageRoutes: { id: 'route-stop-save', where: 'sheet:routeStop' } });
    App.slot('busTop', {
      cap: 'manageRoutes', title: rowTitle, sub: rowSub, icon: 'list', sheet: 'route', order: 40, control: 'bus-route',
      args: function (ctx, bus) { return { busId: bus.id }; }
    });
  }

  var api = {
    normTime: normTime, timeOk: timeOk, routeFor: routeFor, routeSub: routeSub, punctuality: punctuality, stopNeed: stopNeed,
    doSaveStop: doSaveStop, doMoveStop: doMoveStop, doRemoveStop: doRemoveStop, routeBody: routeBody, kept: kept,
    sheets: { route: routeSpec, routeStop: stopSpec }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.NextRoutes = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
