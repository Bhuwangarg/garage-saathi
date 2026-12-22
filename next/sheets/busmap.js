/* Saathi Next -- where the buses are: a ranked list from /gps/fleet and a picture drawn by the app itself. Plain script, ES5;
 * global NextBusMap. Styles: next/sheets/busmap.css (prefix bm-). Words: prefix bm. Test: test_next_s8.js.
 * Spec: docs/v2/plan/saathi-next-owner-yes-ux.md M1 and saathi-next-owner-yes-ui.md section 4 (slice S8), D1, D2, D9.
 *
 * WHAT IS HERE. One sheet, busMap (large, cap liveMap), and the rows that open it:
 *   busesTop      "Where the buses are" at the top of Fleet > Buses (a new slot, D1)
 *   tonightFoot   the same row at the foot of Tonight
 *   busTop        "Where is it now" on the bus sheet, opens the map with that bus first
 *
 * THE LIST IS THE ANSWER. The picture is a help: rings by distance from the garage on a fixed logarithmic scale, bearing as
 * the angle, no tiles, no library, no network. "Open in Maps" is a plain link; nothing is sent anywhere until it is tapped.
 *
 * THE STREET MAP (owner's answer, 7 Dec) sits on top of the picture when it can: Leaflet 1.9.4 (next/vendor/leaflet/,
 * BSD-2) with OpenStreetMap's public tiles. Leaflet is injected ONCE, only when this sheet is open and the side is
 * showing, so the app shell does not grow and a phone that never opens the map never downloads it. Until it is live, and
 * whenever it cannot be (offline, script failed, three tiles in a row failed with none loaded, no document), the ring
 * picture is what the side shows: it stays the fallback, drawn by the app itself. One marker per bus with a fix, the
 * garage once, bounds fitted on the first draw only; a refresh moves markers, it never rebuilds the map; closing the
 * sheet calls map.remove(). No tile is ever fetched ahead of what is on screen (no prefetch), and next/sw.js keeps
 * exact shell paths only, so a tile is never kept. A marker tap opens a popup with the row's own words and its Maps link.
 *
 * WHAT IS NEVER CALLED. GET /gps invents a track for a plate it does not know (sync_server.py:6460-6472), so this file
 * reads positions through Sync.fleet() (the /gps/fleet read) and nothing else: no Sync.latest, no Sync.gps, no URL ending
 * /gps. Sync.fleet() answers [] on any failure and v2 is not edited, so an online [] is drawn as "No positions came back",
 * never as an empty fleet. test_next_s8.js fails if this file ever names the other calls.
 *
 * THE TIMER RULE. One setTimeout chain, never setInterval, armed only after a read settles and only while the sheet is open,
 * the page visible and the phone online. It is cleared in onClose, on hidden and on offline. A read that settles after the
 * sheet closed draws nothing and arms nothing: each open owns its own state object, and every callback checks it first.
 * The kit runs onClose 270 ms after the sheet starts to leave, so the flag alone is not trusted for that window: the
 * pending timer is the thing cleared, and test_next_s8.js counts pending timers, not just calls. */
var NextBusMap = (function (root) {
  'use strict';

  W.register({
    bmTitle: { en: 'Where the buses are', hi: 'बसें कहाँ हैं' },
    bmWhereNow: { en: 'Where is it now', hi: 'अभी कहाँ है' },
    bmReadAt: { en: 'Read at {0} · {1} with a position', hi: '{0} बजे पढ़ा · {1} की जगह मिली' },
    bmCopy: { en: "This phone's copy · {0} with a position", hi: 'इस फ़ोन की कॉपी · {0} की जगह मिली' },
    bmRefresh: { en: 'Refresh', hi: 'ताज़ा करें' },
    bmReading: { en: 'Reading', hi: 'पढ़ रहे हैं' },
    bmList: { en: 'List', hi: 'सूची' },
    bmPicture: { en: 'Map', hi: 'नक्शा' },
    bmGarageMk: { en: 'Garage', hi: 'गैराज' },
    bmThis: { en: 'This bus', hi: 'यह बस' },
    bmNight: { en: 'Moving at night', hi: 'रात में चल रही' },
    bmMoving: { en: 'Moving', hi: 'चल रही' },
    bmStanding: { en: 'Engine on, standing', hi: 'इंजन चालू, खड़ी' },
    bmParked: { en: 'Parked', hi: 'खड़ी' },
    bmNoPos: { en: 'No position', hi: 'कोई जगह नहीं' },
    bmNoBus: { en: 'Plates with no bus', hi: 'बिना बस वाले नंबर' },
    bmHead: { en: '{0} · {1}', hi: '{0} · {1}' },
    bmWStanding: { en: 'Standing', hi: 'खड़ी' },
    bmWLastEvent: { en: 'Last event', hi: 'आख़िरी घटना' },
    bmKmh: { en: '{0} km/h', hi: '{0} km/h' },
    bmFrom: { en: '{0} km {1} of the garage', hi: 'गैराज से {0} km {1}' },
    bmAtGarage: { en: 'At the garage', hi: 'गैराज पर' },
    bmDirs: { en: 'north / north-east / east / south-east / south / south-west / west / north-west', hi: 'उत्तर / उत्तर-पूर्व / पूर्व / दक्षिण-पूर्व / दक्षिण / दक्षिण-पश्चिम / पश्चिम / उत्तर-पश्चिम' },
    bmSilent: { en: 'Silent for {0}', hi: '{0} से कोई ख़बर नहीं' },
    bmNever: { en: 'Never heard from', hi: 'कभी ख़बर नहीं आई' },
    bmNoMatch: { en: 'Not matched to a tracker', hi: 'ट्रैकर से नहीं जुड़ी' },
    bmMaps: { en: 'Maps', hi: 'मैप' },
    bmLink: { en: 'Link GPS', hi: 'GPS जोड़ें' },
    bmWhich: { en: 'Which bus is {0}?', hi: '{0} कौन सी बस है?' },
    bmAllMatched: { en: 'Every bus is matched to a tracker', hi: 'हर बस ट्रैकर से जुड़ी है' },
    bmAtGarageN: { en: '{0} at the garage', hi: '{0} गैराज पर' },
    bmNoPosN: { en: '{0} buses have no position', hi: '{0} बसों की जगह नहीं' },
    bmPicLabel: { en: 'Picture of {0} buses around the garage. Every bus is in the list.', hi: 'गैराज के आसपास {0} बसों की तस्वीर। हर बस सूची में है।' },
    bmNoGarage: { en: 'Garage location not set', hi: 'गैराज की जगह तय नहीं' },
    bmNoGarageSub: { en: 'Distances need it. Ask the owner.', hi: 'दूरी के लिए ज़रूरी है। मालिक से पूछें।' },
    bmNoneBack: { en: 'No positions came back. Try again.', hi: 'कोई जगह नहीं आई। फिर कोशिश करें।' },
    bmNotKept: { en: 'Positions are not kept on this phone.', hi: 'जगहें इस फ़ोन पर नहीं रखी जातीं।' },
    /* not in the UI table: the length of a silence ("Silent for 3 h"), because Kit.ago reads "3 h ago" and "Silent for 3 h
       ago" is not English. Hindi is the author's draft. */
    bmDurM: { en: '{0} min', hi: '{0} मिनट' },
    bmDurH: { en: '{0} h', hi: '{0} घंटे' },
    bmDurD: { en: '{0} days', hi: '{0} दिन' },
    bmDurD1: { en: '1 day', hi: '1 दिन' },
    /* D9: the label the Places-nobody-opened list uses for this sheet (adoption.js reads adPl_{name}) */
    adPl_busMap: { en: 'Where the buses are', hi: 'बसें कहाँ हैं' }
  });

  var MIN = 60000, DAY = 86400000;
  var FRESH_MS = 30 * MIN;          /* a fix older than this is "parked", whatever it said */
  var REFRESH_MS = 60000;           /* UX default, not measured (UX M1); stage 3 measures it on the office machine */
  var MOVING_KMH = 5;
  var ROW_CAP = 200;
  var RING_KM = [1, 10, 50, 200, 600];
  var R_OUT = 140;
  var VENDOR = 'vendor/leaflet/';   /* relative to index.html's <base>, so it is /next/vendor/leaflet/ at either mount */
  var TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  var TILE_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';
  var TILE_FAILS = 3;
  var STATE_ORDER = ['night', 'moving', 'standing', 'parked'];
  var STATE_WORD = { night: 'bmNight', moving: 'bmMoving', standing: 'bmWStanding', parked: 'bmParked' };
  var STATE_DOT = { night: 'red', moving: 'green', standing: 'amber', parked: 'grey' };
  var GROUP_WORD = { night: 'bmNight', moving: 'bmMoving', standing: 'bmStanding', parked: 'bmParked' };

  /* ===== small helpers ===================================================================================== */

  function Kt() { return root.Kit; }
  function esc(s) { return Kt().esc(s); }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function live(r) { return !!r && !r._deleted; }
  function pad(s, n) { s = String(s); while (s.length < n) s = '0' + s; return s; }
  function r1(v) { return Math.round(v * 10) / 10; }
  function offline() { return typeof navigator !== 'undefined' && navigator.onLine === false; }
  function hidden() { return typeof document !== 'undefined' && document.visibilityState === 'hidden'; }
  function cacheNow() { return (typeof S !== 'undefined' && S && S.cache) || {}; }
  function rowsOf(ctx, store) { var a = ctx && typeof ctx.rows === 'function' ? ctx.rows(store) : cacheNow()[store]; return Array.isArray(a) ? a : []; }

  /* the same rule as NextBusAdmin.normReg and v2/screens/buses.js (a test holds them equal): both sides of every match
     go through it, so "RJ14PB811" and "RJ14 PB 0811" are one plate. Comparing only; nothing here stores it. */
  function normReg(s) {
    var n = String(s == null ? '' : s).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    var m = /^([A-Z]{2})(\d{1,2})([A-Z]{1,3})(\d{1,4})$/.exec(n);
    return m ? m[1] + pad(m[2], 2) + m[3] + pad(m[4], 4) : n;
  }

  /* ===== the arithmetic ==================================================================================== */

  function haversineKm(lat1, lng1, lat2, lng2) {
    var rad = Math.PI / 180, R = 6371;
    var dLat = (lat2 - lat1) * rad, dLng = (lng2 - lng1) * rad;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  }
  /* the initial bearing from point 1 to point 2, degrees clockwise from north, 0 to 360 */
  function bearingDeg(lat1, lng1, lat2, lng2) {
    var rad = Math.PI / 180;
    var p1 = lat1 * rad, p2 = lat2 * rad, dl = (lng2 - lng1) * rad;
    var y = Math.sin(dl) * Math.cos(p2);
    var x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
    return (Math.atan2(y, x) / rad + 360) % 360;
  }
  function dirIndex(deg) { return Math.round(deg / 45) % 8; }
  /* the picture's radial scale: fixed, so it never rescales between refreshes (UI 4.4) */
  function radius(km) { var d = Math.max(0, Math.min(600, km)); return R_OUT * Math.log(1 + d) / Math.log(601); }
  function project(km, deg) {
    var r = radius(km), th = deg * Math.PI / 180;
    return { x: r1(r * Math.sin(th)), y: r1(-r * Math.cos(th)) };
  }
  function mapsUrl(lat, lng) { return 'https://www.google.com/maps/search/?api=1&query=' + Number(lat).toFixed(6) + ',' + Number(lng).toFixed(6); }
  function kmText(d) { return d < 10 ? d.toFixed(1) : String(Math.round(d)); }

  /* UI 4.1: night is the device's local hour 23-04 */
  function isNightHour(now) { var h = new Date(now).getHours(); return h >= 23 || h < 5; }

  /* state of one fix. A fix older than 30 minutes is parked whatever it said; a missing ping time is not fresh. */
  function stateOf(row, now) {
    var age = isNum(row.lastPing) ? now - row.lastPing : Infinity;
    var fresh = age <= FRESH_MS;
    var speed = isNum(row.speedKph) ? row.speedKph : 0;
    if (fresh && speed >= MOVING_KMH) return isNightHour(now) ? 'night' : 'moving';
    if (fresh && row.ignition === true) return 'standing';
    return 'parked';
  }
  function usable(row) {
    return !!row && isNum(row.lat) && isNum(row.lng) && Math.abs(row.lat) <= 90 && Math.abs(row.lng) <= 180;
  }

  /* ===== what this phone holds (offline) =================================================================== */

  /* The newest event per plate, and the newest one that carries lat/lng: one pass over up to ~40,000 rows, kept until the
     array changes (identity or length), never done per draw (UI 4.1). */
  var evMemo = { arr: null, len: -1, idx: null };
  function eventsIndex(arr) {
    if (!Array.isArray(arr)) return {};
    if (evMemo.arr === arr && evMemo.len === arr.length) return evMemo.idx;
    var idx = {}, norms = {}, i, e, raw, k, slot;
    for (i = 0; i < arr.length; i++) {
      e = arr[i];
      if (!e || e._deleted || !isNum(e.at)) continue;
      raw = e.reg;
      k = norms[raw];
      if (k === undefined) k = norms[raw] = normReg(raw);
      if (k === '') continue;
      slot = idx[k] || (idx[k] = { reg: String(raw), at: null, pos: null });
      if (slot.at === null || e.at > slot.at) slot.at = e.at;
      if (usable(e) && (slot.pos === null || e.at > slot.pos.at)) slot.pos = { at: e.at, lat: e.lat, lng: e.lng, reg: String(raw) };
    }
    evMemo = { arr: arr, len: arr.length, idx: idx };
    return idx;
  }

  /* offline rows in the fleet's own shape; every one is parked and says "Last event" (UI 4.1) */
  function offlineRows(idx) {
    var out = [], k;
    for (k in idx) {
      if (!idx[k].pos) continue;
      out.push({ reg: idx[k].pos.reg, lat: idx[k].pos.lat, lng: idx[k].pos.lng, lastPing: idx[k].pos.at, speedKph: 0, ignition: false, _ev: true });
    }
    return out;
  }

  function garageOf(meta) {
    var m = Array.isArray(meta) ? meta : [], i;
    for (i = 0; i < m.length; i++) {
      var g = m[i];
      if (g && g.key === 'garage') {
        if (g.locSet === true && isNum(g.lat) && isNum(g.lng)) return { lat: g.lat, lng: g.lng, radiusM: isNum(g.radiusM) && g.radiusM > 0 ? g.radiusM : 200 };
        return null;
      }
    }
    return null;
  }

  /* ===== the model: rows, states, groups =================================================================== */

  /* in:  buses (live register rows), rows (the fleet's rows, or offline rows), idx (eventsIndex, may be {}), garage, now,
          selReg (the plate the sheet was opened with, or '')
     out: groups [{ id, rows }] in UI 4.2 order, the picture's dots, the counts, and the buses that match no tracker. */
  function buildModel(inp) {
    var now = inp.now, garage = inp.garage || null, idx = inp.idx || {};
    var byKey = {}, i, r, k, e;
    var rows = inp.rows || [];
    for (i = 0; i < rows.length; i++) {
      r = rows[i];
      if (!r) continue;
      k = normReg(r.reg);
      if (k === '') continue;
      var had = byKey[k];
      /* two rows for one plate: the one with a position, then the newer */
      if (!had || (usable(r) && !usable(had)) || (usable(r) === usable(had) && (r.lastPing || 0) > (had.lastPing || 0))) byKey[k] = r;
    }
    var busKeys = {}, entries = [], selKey = inp.selReg ? normReg(inp.selReg) : '';
    var unmatched = [];

    function place(en) {
      if (!en.hasPos || !garage) return;
      var d = haversineKm(garage.lat, garage.lng, en.lat, en.lng);
      en.distKm = d;
      en.atGarage = d * 1000 <= garage.radiusM;
      en.bearing = bearingDeg(garage.lat, garage.lng, en.lat, en.lng);
    }
    function fixEntry(key, row, title) {
      var en = { key: key, title: title, plate: String(row.reg), hasPos: true, lat: row.lat, lng: row.lng, at: isNum(row.lastPing) ? row.lastPing : null, speed: isNum(row.speedKph) ? row.speedKph : 0, ev: row._ev === true };
      en.state = en.ev ? 'parked' : stateOf(row, now);
      place(en);
      return en;
    }

    for (i = 0; i < inp.buses.length; i++) {
      var b = inp.buses[i];
      k = normReg(b.regNo);
      if (k === '' || busKeys[k]) continue;
      busKeys[k] = b;
      r = byKey[k]; e = idx[k];
      if (r && usable(r)) { var f = fixEntry(k, r, String(b.regNo)); f.bus = b; entries.push(f); continue; }
      /* no position: how long since this bus was last heard of, from the fleet row's ping and the events this phone holds */
      var silent = null;
      if (r && isNum(r.lastPing)) silent = r.lastPing;
      if (e && isNum(e.at) && (silent === null || e.at > silent)) silent = e.at;
      var matched = !!r || !!e;
      var nop = { key: k, title: String(b.regNo), plate: String(b.regNo), hasPos: false, state: 'nopos', silentAt: silent, matched: matched, bus: b };
      entries.push(nop);
      if (!matched) unmatched.push(b);
    }
    for (k in byKey) {
      if (busKeys[k] || !usable(byKey[k])) continue;
      var nb = fixEntry(k, byKey[k], String(byKey[k].reg));
      nb.nobus = true;
      entries.push(nb);
    }

    var sel = null, groups = [], g = { nopos: [], nobus: [] }, counts = { night: 0, moving: 0, standing: 0, parked: 0 };
    var by = { night: [], moving: [], standing: [], parked: [] };
    var withPos = 0, atGarageN = 0, pic = [];
    for (i = 0; i < entries.length; i++) {
      e = entries[i];
      if (e.hasPos) {
        withPos++;
        counts[e.state]++;
        if (e.atGarage) atGarageN++; else if (garage) pic.push(e);
      }
      if (selKey && e.key === selKey && e.bus) { sel = e; continue; }
      if (e.nobus) g.nobus.push(e);
      else if (!e.hasPos) g.nopos.push(e);
      else by[e.state].push(e);
    }
    function newest(a, b2) { return (b2.at || 0) - (a.at || 0); }
    if (sel) groups.push({ id: 'this', rows: [sel] });
    STATE_ORDER.forEach(function (s) { by[s].sort(newest); if (by[s].length) groups.push({ id: s, rows: by[s] }); });
    g.nopos.sort(function (a, b2) {
      if (a.silentAt !== null && b2.silentAt !== null) return a.silentAt - b2.silentAt;
      if (a.silentAt !== null) return -1;
      if (b2.silentAt !== null) return 1;
      return a.title < b2.title ? -1 : a.title > b2.title ? 1 : 0;
    });
    if (g.nopos.length) groups.push({ id: 'nopos', rows: g.nopos });
    g.nobus.sort(newest);
    if (g.nobus.length) groups.push({ id: 'nobus', rows: g.nobus });
    return { groups: groups, counts: counts, withPos: withPos, atGarageN: atGarageN, pic: pic, sel: sel, hasGarage: !!garage, noPosN: g.nopos.length + (sel && !sel.hasPos ? 1 : 0), unmatched: unmatched, now: now };
  }

  /* ===== drawing: rows ===================================================================================== */

  function hhmm(ms) { var d = new Date(ms); return pad(d.getHours(), 2) + ':' + pad(d.getMinutes(), 2); }

  function silentFor(ms) {
    var m = Math.max(1, Math.floor(ms / MIN));
    if (m < 60) return W.t('bmDurM', [m]);
    var h = Math.floor(ms / 3600000);
    if (h < 24) return W.t('bmDurH', [h]);
    var d = Math.floor(ms / DAY);
    return d === 1 ? W.t('bmDurD1') : W.t('bmDurD', [d]);
  }
  function ageHtml(at, now) {
    var age = now - at, t = esc(Kt().ago(at, now));
    if (age > DAY) return '<span class="k-tone-red">' + t + '</span>';
    if (age > FRESH_MS) return '<span class="k-tone-amber">' + t + '</span>';
    return t;
  }
  function dirWord(i) { return W.t('bmDirs').split(' / ')[i] || ''; }

  function subHtml(e, now) {
    var parts = [];
    if (!e.hasPos) {
      parts.push(esc(e.silentAt !== null ? W.t('bmSilent', [silentFor(Math.max(0, now - e.silentAt))]) : e.matched ? W.t('bmNever') : W.t('bmNoMatch')));
    } else {
      parts.push(esc(W.t(e.ev ? 'bmWLastEvent' : STATE_WORD[e.state])));
      if (e.state === 'night' || e.state === 'moving') parts.push(esc(W.t('bmKmh', [Math.round(e.speed)])));
      if (e.at !== null) parts.push(ageHtml(e.at, now));
      if (e.distKm !== undefined) parts.push(esc(e.atGarage ? W.t('bmAtGarage') : W.t('bmFrom', [kmText(e.distKm), dirWord(dirIndex(e.bearing))])));
    }
    return { html: '<span class="sh-wrap">' + parts.join(' · ') + '</span>' };
  }

  /* one row. It is a div, not a button: it holds a link or a button of its own, and a button cannot hold either. */
  function rowHtml(e, now, canLink) {
    var K = Kt(), o = { title: e.title, sub: subHtml(e, now) };
    if (e.nobus) o.icon = { name: 'warning', tone: 'grey' };
    else if (!e.hasPos) o.icon = { name: 'clock', tone: 'grey' };
    else o.dot = STATE_DOT[e.state];
    /* A plate with no bus has a position, so it gets the Maps link, and Link GPS beside it for owner and supervisor (UI 4.3
       lists them as two rules; the crew manager gets the link and no button). */
    var acts = '';
    if (e.hasPos) acts += '<a class="bm-go" href="' + esc(mapsUrl(e.lat, e.lng)) + '" target="_blank" rel="noopener noreferrer" data-control="busmap-maps">' + root.Icon('pin', 15) + '<span>' + esc(W.t('bmMaps')) + '</span></a>';
    if (e.nobus && canLink) acts += '<button type="button" class="bm-go" data-act="bmLink" data-args="' + esc(e.plate) + '"><span>' + esc(W.t('bmLink')) + '</span></button>';
    if (acts) o.right = { html: '<span class="bm-acts">' + acts + '</span>' };
    return K.row(o).replace('<div class="k-row"', '<div class="k-row" data-reg="' + esc(e.key) + '"');
  }

  function groupHead(id, n) {
    var word = id === 'this' ? 'bmThis' : id === 'nopos' ? 'bmNoPos' : id === 'nobus' ? 'bmNoBus' : GROUP_WORD[id];
    return id === 'this' ? W.t(word) : W.t('bmHead', [W.t(word), n]);
  }

  /* the groups, capped at 200 rows across all of them, then the "Show more" button (gaps-ui 1) */
  function groupsHtml(model, cap, canLink) {
    var K = Kt(), left = cap, out = '', shown = 0, total = 0;
    model.groups.forEach(function (g) { total += g.rows.length; });
    model.groups.forEach(function (g) {
      if (left <= 0) return;
      var part = g.rows.slice(0, left);
      left -= part.length; shown += part.length;
      out += K.group({ head: groupHead(g.id, g.rows.length), rows: part.map(function (e) { return rowHtml(e, model.now, canLink); }) });
    });
    if (total > shown) out += K.group({ rows: [K.row({ act: 'bmMore', title: W.t('shMore', [total - shown]) })] });
    return out;
  }

  /* what the Picture view shows under the picture: the bus it was opened for and the count of buses it leaves out */
  function pictureFootHtml(model, canLink) {
    var K = Kt(), out = '';
    if (model.sel) out += K.group({ head: groupHead('this', 1), rows: [rowHtml(model.sel, model.now, canLink)] });
    if (model.noPosN) out += K.group({ rows: [K.row({ title: W.t('bmNoPosN', [model.noPosN]) })] });
    return out;
  }

  /* ===== drawing: the picture ============================================================================== */

  function num(v) { return String(r1(v)); }

  /* One string, set once per read. The garage is at (0,0), north up; buses at the garage are a count, not dots; urgent
     states are painted last so they sit on top; the selected bus is last of all (UI 4.4). */
  function pictureSvg(model) {
    var s = '<svg class="bm-svg" viewBox="-160 -160 320 320" width="100%" role="img" aria-label="' + esc(W.t('bmPicLabel', [model.withPos])) + '">';
    RING_KM.forEach(function (km) { s += '<circle class="bm-ring" r="' + num(radius(km)) + '"/>'; });
    s += '<line class="bm-axis" x1="0" y1="-140" x2="0" y2="140"/><line class="bm-axis" x1="-140" y1="0" x2="140" y2="0"/>';
    [10, 50, 200, 600].forEach(function (km) {
      s += '<text class="bm-rl" x="' + num(radius(km) + 3) + '" y="-3">' + (km === 600 ? '600 km+' : km + ' km') + '</text>';
    });
    s += '<text class="bm-cmp" x="0" y="-152">N</text><text class="bm-cmp" x="152" y="0">E</text><text class="bm-cmp" x="0" y="152">S</text><text class="bm-cmp" x="-152" y="0">W</text>';
    s += '<rect class="bm-home" x="-5" y="-5" width="10" height="10" rx="2"/>';
    if (model.atGarageN > 0) s += '<text class="bm-hl" y="18">' + esc(W.t('bmAtGarageN', [model.atGarageN])) + '</text>';
    var selKey = model.sel && model.sel.hasPos ? model.sel.key : null;
    ['parked', 'standing', 'moving', 'night'].forEach(function (st) {
      model.pic.forEach(function (e) {
        if (e.state !== st || e.key === selKey) return;
        var p = project(e.distKm, e.bearing);
        s += '<circle class="bm-p bm-p-' + st + '" r="4.5" cx="' + p.x + '" cy="' + p.y + '" data-reg="' + esc(e.key) + '" aria-hidden="true"/>';
      });
    });
    if (selKey) {
      var se = model.sel, sp = se.distKm !== undefined ? project(se.distKm, se.bearing) : { x: 0, y: 0 };
      var right = sp.x > 60;
      s += '<circle class="bm-p bm-p-sel bm-p-' + se.state + '" r="6.5" cx="' + sp.x + '" cy="' + sp.y + '" data-reg="' + esc(se.key) + '" aria-hidden="true"/>';
      s += '<text class="bm-sl"' + (right ? ' text-anchor="end"' : '') + ' x="' + num(right ? sp.x - 9 : sp.x + 9) + '" y="' + num(sp.y + 4) + '">' + esc(se.title) + '</text>';
    }
    return s + '</svg>';
  }

  function legendHtml(model) {
    var items = STATE_ORDER.filter(function (s) { return model.counts[s] > 0; }).map(function (s) {
      return '<span><i class="k-dot-s k-bg-' + STATE_DOT[s] + '"></i>' + esc(W.t(GROUP_WORD[s]) + ' ' + model.counts[s]) + '</span>';
    });
    return '<div class="bm-leg">' + items.join('') + '</div>';
  }

  function sideHtml(model) {
    return '<div class="bm-pic"><div class="bm-sq">' + pictureSvg(model) + '</div>' + legendHtml(model) + '</div>';
  }

  /* ===== the sheet ========================================================================================= */

  var view = 'list';   /* the segment's choice lives for the session (UI 4.5) */
  var current = null;  /* the open sheet's state, for tests to look at */

  /* the first read counts as "reading" too, so the bar never says Refresh over a skeleton */
  function busy(st) { return st.reading || !st.read; }
  function statusText(st) {
    var m = st.model, ctx = st.ctx;
    if (busy(st)) return W.t('bmReading');
    if (st.failed) return st.readAt ? W.t('shRefresh', [hhmm(st.readAt)]) : W.t('shCouldNot', [W.t('bmTitle')]);
    var n = m ? m.withPos : 0;
    return st.fromPhone ? W.t('bmCopy', [n]) : W.t('bmReadAt', [hhmm(st.readAt), n]);
  }

  function barHtml(st) {
    var K = Kt();
    return '<div class="bm-bar"><p class="sh-fact bm-when' + (st.failed ? ' k-tone-red' : '') + '" aria-live="polite">' + esc(statusText(st)) + '</p>' +
      K.button({ kind: 'plain', label: busy(st) ? W.t('bmReading') : W.t('bmRefresh'), act: 'bmRefresh', disabled: busy(st) }) + '</div>';
  }

  /* the part of the body that depends on the data: what the list region and the picture region hold */
  function regions(st) {
    var K = Kt(), m = st.model, canLink = st.ctx.can('addBus'), r = { side: '', list: '', hasSide: false };
    if (st.mode === 'needs') {
      r.list = K.group({ rows: [K.row({ icon: { name: 'cloud-off', tone: 'grey' }, title: { html: '<span class="k-muted">' + esc(W.t('shOffline')) + '</span>' }, sub: W.t('bmNotKept') })] });
      return r;
    }
    if (!m) { r.list = st.failed ? K.error({ title: W.t('shCouldNot', [W.t('bmTitle')]), act: 'bmRefresh' }) : K.skeleton(4); return r; }
    var lead = '';
    if (st.none) lead = K.error({ title: W.t('bmNoneBack'), act: 'bmRefresh' });
    if (!m.hasGarage) {
      var can = st.ctx.can('garageSetup');
      lead += K.group({ rows: [K.row({ icon: { name: 'pin', tone: 'grey' }, title: W.t('bmNoGarage'), sub: can ? undefined : W.t('bmNoGarageSub'), act: can ? 'bmGarage' : undefined, chevron: can })] });
    }
    r.hasSide = m.hasGarage && m.withPos > 0;
    if (r.hasSide) r.side = sideHtml(m);
    var picOnly = r.hasSide && !st.wide && view === 'picture';
    r.list = lead + (picOnly ? pictureFootHtml(m, canLink) : groupsHtml(m, st.cap, canLink));
    return r;
  }

  /* the frame the in-place updates rely on; it is redrawn whole only when the shape changes (garage set or not, picture or not) */
  function shellKey(st) {
    var m = st.model;
    return [st.mode, m ? 'm' : st.failed ? 'f' : '-', m && m.hasGarage ? 'g' : '-', m && m.hasGarage && m.withPos > 0 ? 'p' : '-', st.none ? 'n' : '-', st.wide ? 'w' : '-'].join('');
  }
  function shellHtml(st) {
    var K = Kt(), r = regions(st);
    var seg = r.hasSide && !st.wide
      ? '<div class="bm-view">' + K.segmented({ id: 'bmView', items: [{ id: 'list', label: W.t('bmList') }, { id: 'picture', label: W.t('bmPicture') }], on: view }) + '</div>' : '';
    var sideHide = !st.wide && view !== 'picture';
    return barHtml(st) + seg + '<div class="bm-split' + (st.wide ? ' bm-wide' : '') + '">' +
      (r.hasSide ? '<div class="bm-street" hidden></div><div class="bm-side"' + (sideHide ? ' hidden' : '') + '>' + r.side + '</div>' : '') +
      '<div class="bm-list">' + r.list + '</div></div>';
  }

  /* Draw after a change. Same shape: the bar's text and button are changed where they stand (so the Refresh button the
     person just tapped keeps focus), and the two regions are set. A new shape: the whole body. */
  function paint(st) {
    var h = st.h;
    if (!h || !st.open) return;
    var key = shellKey(st);
    if (key !== st.shape || !h.el || typeof h.el.querySelector !== 'function') {
      st.shape = key;
      destroyMap(st);                    /* its container is about to be replaced */
      h.update(shellHtml(st));
      syncMap(st);
      return;
    }
    var el = h.el, r = regions(st);
    var when = el.querySelector('.bm-when'), btn = el.querySelector('[data-act="bmRefresh"].k-btn'), side = el.querySelector('.bm-side'), list = el.querySelector('.bm-list');
    if (when) { when.textContent = statusText(st); if (when.classList) { if (st.failed) when.classList.add('k-tone-red'); else when.classList.remove('k-tone-red'); } }
    if (btn) {
      var sp = btn.querySelector ? btn.querySelector('span') : null;
      if (sp) sp.textContent = busy(st) ? W.t('bmReading') : W.t('bmRefresh');
      if (busy(st)) btn.setAttribute('aria-disabled', 'true'); else btn.removeAttribute('aria-disabled');
    }
    if (side) {
      if (r.hasSide) side.innerHTML = r.side;
      var hideIt = !st.wide && view !== 'picture';
      if (hideIt) side.setAttribute('hidden', ''); else side.removeAttribute('hidden');
    }
    if (list && list.innerHTML !== r.list) list.innerHTML = r.list;
    syncMap(st);
  }

  /* ----- the street map ----- */

  var leafletP = null;
  /* Leaflet's stylesheet and script, put in the page once. A failure removes both tags and forgets the promise, so the next
     open tries once more instead of the page holding a dead tag for the rest of the session. */
  function loadLeaflet() {
    if (root.L && typeof root.L.map === 'function') return Promise.resolve(root.L);
    if (leafletP) return leafletP;
    leafletP = new Promise(function (res, rej) {
      var d = root.document;
      if (!d || typeof d.createElement !== 'function' || !d.head) { rej(new Error('no document')); return; }
      var link = d.createElement('link'), sc = d.createElement('script');
      link.rel = 'stylesheet'; link.href = VENDOR + 'leaflet.css';
      sc.src = VENDOR + 'leaflet.js'; sc.async = true;
      function drop() { try { if (link.parentNode) link.parentNode.removeChild(link); if (sc.parentNode) sc.parentNode.removeChild(sc); } catch (e) { /* the tags are only tidied */ } }
      sc.onload = function () { if (root.L && typeof root.L.map === 'function') res(root.L); else { drop(); rej(new Error('no L')); } };
      sc.onerror = function () { drop(); rej(new Error('leaflet did not load')); };
      d.head.appendChild(link); d.head.appendChild(sc);
    });
    leafletP = leafletP.then(null, function (e) { leafletP = null; throw e; });
    return leafletP;
  }

  function sideVisible(st) { return st.wide || view === 'picture'; }
  function streetEl(st) { var el = st.h && st.h.el; return el && typeof el.querySelector === 'function' ? el.querySelector('.bm-street') : null; }
  function splitEl(st) { var el = st.h && st.h.el; return el && typeof el.querySelector === 'function' ? el.querySelector('.bm-split') : null; }

  /* The map is shown instead of the ring while it is live; on a phone only when the person is on the Map segment. */
  function showStreet(st) {
    var s = streetEl(st), sp = splitEl(st);
    if (s) { if (st.map && sideVisible(st)) s.removeAttribute('hidden'); else s.setAttribute('hidden', ''); }
    if (sp && sp.classList) { if (st.map) sp.classList.add('bm-live'); else sp.classList.remove('bm-live'); }
  }

  function popupHtml(e, now) {
    return '<div class="bm-pop"><strong>' + esc(e.title) + '</strong><br>' + subHtml(e, now).html + '<br><a href="' + esc(mapsUrl(e.lat, e.lng)) + '" target="_blank" rel="noopener noreferrer">' + esc(W.t('bmMaps')) + '</a></div>';
  }
  function markIcon(L, e, sel) {
    var cls = 'bm-mk bm-mk-' + e.state + (sel ? ' bm-mk-sel' : '');
    return L.divIcon({ className: 'bm-mkw', html: '<span class="' + cls + '">' + esc(e.title) + '</span>', iconSize: null });
  }

  /* the buses that get a marker: every one with a fix and a bus in the register (a plate with no bus has a row, not a marker) */
  function markable(model) {
    var out = [];
    model.groups.forEach(function (g) { g.rows.forEach(function (e) { if (e.hasPos && !e.nobus) out.push(e); }); });
    return out;
  }

  /* markers by plate key: move the ones there, add the new, drop the gone. The map itself is never rebuilt. */
  function updateMarkers(st) {
    var L = root.L, m = st.model, map = st.map;
    if (!map || !L || !m || st.markModel === m) return;
    st.markModel = m;
    var seen = {}, pts = [], selKey = m.sel && m.sel.hasPos ? m.sel.key : null;
    markable(m).forEach(function (e) {
      seen[e.key] = true; pts.push([e.lat, e.lng]);
      var mk = st.markers[e.key], sel = e.key === selKey;
      if (mk) {
        mk.setLatLng([e.lat, e.lng]);
        if (mk._bmState !== e.state) { mk.setIcon(markIcon(L, e, sel)); mk._bmState = e.state; }
        mk.setPopupContent(popupHtml(e, m.now));
      } else {
        mk = L.marker([e.lat, e.lng], { icon: markIcon(L, e, sel), title: e.title, zIndexOffset: sel ? 1000 : 0 });
        mk.bindPopup(popupHtml(e, m.now));
        mk._bmState = e.state;
        mk.addTo(map);
        st.markers[e.key] = mk;
      }
    });
    Object.keys(st.markers).forEach(function (k) { if (!seen[k]) { map.removeLayer(st.markers[k]); delete st.markers[k]; } });
    if (!st.fitted && pts.length) {
      st.fitted = true;
      try { map.fitBounds(L.latLngBounds(pts), { padding: [30, 30], maxZoom: 15 }); } catch (e2) { /* the default view stays */ }
    }
  }

  function createMap(st, L) {
    var box = streetEl(st), g = garageOf(rowsOf(st.ctx, 'meta'));
    if (!box || !st.model) return;
    box.removeAttribute('hidden');           /* Leaflet measures its container: it must not be display:none when it starts */
    var map = L.map(box, { zoomControl: true, worldCopyJump: false });
    if (map.attributionControl && map.attributionControl.setPrefix) map.attributionControl.setPrefix(false);
    var loaded = 0, failed = 0;
    var tiles = L.tileLayer(TILE_URL, { maxZoom: 19, attribution: TILE_ATTR });
    tiles.on('tileload', function () { loaded++; });
    tiles.on('tileerror', function () {
      failed++;
      if (loaded === 0 && failed >= TILE_FAILS && st.open && st.map === map) { st.noMap = true; destroyMap(st); showStreet(st); }
    });
    tiles.addTo(map);
    if (g) {
      L.marker([g.lat, g.lng], { icon: L.divIcon({ className: 'bm-mkw', html: '<span class="bm-mk bm-mk-home">' + esc(W.t('bmGarageMk')) + '</span>', iconSize: null }), title: W.t('bmGarageMk'), zIndexOffset: -500 }).addTo(map);
      map.setView([g.lat, g.lng], 10);       /* a first view, so the tile layer has bounds before fitBounds */
    } else map.setView([22, 79], 5);
    st.map = map; st.markers = {}; st.fitted = false; st.markModel = null;
    updateMarkers(st);
    showStreet(st);
  }

  function destroyMap(st) {
    var map = st.map;
    st.map = null; st.markers = {}; st.markModel = null; st.fitted = false;
    if (map) { try { map.remove(); } catch (e) { /* the container goes with the sheet */ } }
  }

  /* Called after every paint. Creates the map once the side is showing and Leaflet has loaded; otherwise leaves the ring. */
  function syncMap(st) {
    if (!st.open) return;
    var m = st.model;
    var want = !!m && m.hasGarage && m.withPos > 0 && !st.noMap && !offline() && !!streetEl(st);
    if (!want) { if (st.map) destroyMap(st); showStreet(st); return; }
    if (st.map) { updateMarkers(st); if (sideVisible(st)) { try { st.map.invalidateSize(); } catch (e) { /* sized on the next paint */ } } showStreet(st); return; }
    if (!sideVisible(st) || st.loading) return;
    st.loading = true;
    loadLeaflet().then(function (L) {
      st.loading = false;
      if (!st.open || st.map || st.noMap) return;
      createMap(st, L);
    }, function () {
      st.loading = false;
      if (st.open) st.noMap = true;
    });
  }

  /* ----- reading ----- */

  function arm(st, delay) {
    if (!st.open || hidden() || offline()) return;
    if (st.timer !== null) { clearTimeout(st.timer); st.timer = null; }
    st.timer = setTimeout(function () {
      st.timer = null;
      if (!st.open) return;
      read(st);
    }, delay === undefined ? REFRESH_MS : delay);
  }

  /* While the first copy of the data is arriving (app.js ctx.arriving) nothing is made of the positions: the register and
     the garage's place are part of it, so every bus would stand under "Plates with no bus" with a Link GPS button, and the
     place would be called not set. The sheet goes on reading until they are here; without a connection it could not, and
     then it is made of the GPS events, which come last. */
  function ingest(st, rows, fromPhone, now) {
    var ctx = st.ctx;
    st.fromPhone = fromPhone;
    st.none = !fromPhone && rows.length === 0;
    if (ctx.arriving && (ctx.arriving(st.again) || (fromPhone && ctx.arriving(st.again, 'gpsevents')))) {
      st.model = null;
      st.read = st.failed = fromPhone;
      return;
    }
    var idx = eventsIndex(cacheNow().gpsevents);
    st.model = buildModel({ buses: rowsOf(ctx, 'buses').filter(live), rows: rows, idx: idx, garage: garageOf(rowsOf(ctx, 'meta')), now: now, selReg: st.args.reg || '' });
    st.failed = false;
    st.readAt = now;
    st.read = true;
  }

  /* the stores a read needs, asked of the cache once per open (a refresh every minute must not re-read IndexedDB), and
     again if one has left the cache since: People takes the GPS events it read out again once it has counted them
     (fleet.js gpsRead), which takes this map's too when its read landed while People's was out, and an offline read
     would then say the positions are not kept on this phone */
  function ensure(st, names) {
    var need = names.filter(function (n) { return !st.loaded[n] || cacheNow()[n] === undefined; });
    if (!need.length) return Promise.resolve();
    return Promise.resolve(st.ctx.load(need)).then(function () { need.forEach(function (n) { st.loaded[n] = true; }); });
  }

  function read(st) {
    if (!st.open || st.reading) return;
    var ctx = st.ctx;
    st.reading = true;
    st.mode = st.mode === 'needs' ? 'ok' : st.mode;
    /* a read every minute draws, whoever is pressing what: never under a press (kit.js afterPress) */
    function draw() { paint(st); }
    function later() { Kt().afterPress(draw); }
    later();
    function settled(fn) {
      return function (v) {
        if (!st.open) return;                   /* closed while the read was out: draw nothing, arm nothing */
        st.reading = false;
        fn(v);
        later();
        arm(st);
      };
    }
    var p;
    if (!offline()) {
      p = ensure(st, ['buses', 'meta']).then(function () { return root.Sync.fleet(); }).then(settled(function (rows) {
        ingest(st, Array.isArray(rows) ? rows : [], false, ctx.now());
      }));
    } else if (ctx.role === 'crewmanager') {
      p = ensure(st, ['buses', 'meta']).then(settled(function () { st.mode = 'needs'; st.model = null; st.read = true; st.failed = false; }));
    } else {
      p = ensure(st, ['buses', 'meta', 'gpsevents']).then(settled(function () {
        var ev = cacheNow().gpsevents;
        if (!Array.isArray(ev)) { st.mode = 'needs'; st.model = null; st.read = true; st.failed = false; return; }
        st.mode = 'ok';
        ingest(st, offlineRows(eventsIndex(ev)), true, ctx.now());
      }));
    }
    p.then(null, settled(function () { st.failed = true; st.read = true; }));
  }

  /* ----- the page's own events ----- */

  function listen(st) {
    st.onVis = function () {
      if (!st.open) return;
      if (hidden()) { if (st.timer !== null) { clearTimeout(st.timer); st.timer = null; } return; }
      resume(st);
    };
    st.onOnline = function () { if (st.open) resume(st); };
    st.onOffline = function () { if (st.timer !== null) { clearTimeout(st.timer); st.timer = null; } };
    if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('visibilitychange', st.onVis);
    if (root.addEventListener) { root.addEventListener('online', st.onOnline); root.addEventListener('offline', st.onOffline); }
  }
  function unlisten(st) {
    if (typeof document !== 'undefined' && document.removeEventListener && st.onVis) document.removeEventListener('visibilitychange', st.onVis);
    if (root.removeEventListener) { if (st.onOnline) root.removeEventListener('online', st.onOnline); if (st.onOffline) root.removeEventListener('offline', st.onOffline); }
  }
  /* visible again, or online again: a read at once when the last one is over a minute old, else the rest of the minute */
  function resume(st) {
    if (st.reading) return;
    var age = st.ctx.now() - (st.readAt || 0);
    if (!st.read || age > REFRESH_MS) read(st); else arm(st, Math.max(0, REFRESH_MS - age));
  }

  /* ----- the sheet function ----- */

  function lockedSpec() {
    return { title: W.t('bmTitle'), detent: 'large', body: Kt().empty({ icon: 'lock', title: W.t('shNoOpen'), sub: W.t('shAsk') }) };
  }

  function busMapSpec(args, ctx) {
    var K = Kt();
    args = args || {};
    if (!ctx.can('liveMap')) return lockedSpec();
    var st = { ctx: ctx, args: args, open: false, timer: null, reading: false, read: false, readAt: 0, failed: false, none: false, fromPhone: false, model: null, mode: 'ok', loaded: {}, map: null, markers: {}, markModel: null, fitted: false, noMap: false, loading: false, cap: ROW_CAP, wide: false, shape: null, h: null };
    var body = shellHtml(st);
    st.shape = shellKey(st);
    return {
      name: 'busMap', title: W.t('bmTitle'), detent: 'large', body: body,
      onOpen: function (h) {
        st.h = h; st.open = true; current = st;
        st.again = function () { if (st.open) read(st); };
        /* a desk pane under 660px keeps the phone layout; read once per open (UI 4.5) */
        st.wide = !!ctx.desk && !!h.el && isNum(h.el.clientWidth) && h.el.clientWidth >= 660;
        listen(st);
        var el = h.el;
        K.on(el, 'bmRefresh', function () { if (st.reading) return; read(st); });
        K.on(el, 'bmMore', function () { st.cap += ROW_CAP; paint(st); });
        K.on(el, 'bmView', function (b) { view = b.args === 'picture' ? 'picture' : 'list'; paint(st); });
        K.on(el, 'bmGarage', function (b) { ctx.open('garageSetup', {}, b && b.el); });
        K.on(el, 'bmLink', function (b) { linkGps(st, String(b.args || '')); });
        /* desk hover: the dot with the same plate lights while its row is under the pointer (no transition: it follows the pointer) */
        function hi(on) {
          return function (ev) {
            var row = ev.target && ev.target.closest ? ev.target.closest('[data-reg]') : null;
            if (!row || !row.classList.contains('k-row')) return;
            var dot = el.querySelector('.bm-svg [data-reg="' + String(row.getAttribute('data-reg')).replace(/"/g, '') + '"]');
            if (dot) { if (on) dot.classList.add('bm-p-hi'); else dot.classList.remove('bm-p-hi'); }
          };
        }
        if (el.addEventListener) {
          el.addEventListener('mouseover', hi(true)); el.addEventListener('focusin', hi(true));
          el.addEventListener('mouseout', hi(false)); el.addEventListener('focusout', hi(false));
        }
        read(st);
      },
      onClose: function () {
        st.open = false;                      /* first, so nothing below or in flight can draw or arm */
        destroyMap(st);
        if (st.timer !== null) clearTimeout(st.timer);
        st.timer = null;
        unlisten(st);
        if (current === st) current = null;
      }
    };
  }

  /* Link GPS from a plate with no bus: which bus is it? Then busGps, with the plate typed in (D2). */
  function linkGps(st, plate) {
    var K = Kt(), ctx = st.ctx;
    if (!plate || !st.model) return;
    var items = st.model.unmatched.map(function (b) { return { id: String(b.id), title: String(b.regNo), sub: b.company ? String(b.company) : undefined }; });
    if (!items.length) {
      K.sheet.open({ name: 'busMapPick', title: W.t('bmWhich', [plate]), detent: 'medium', body: K.empty({ icon: 'check-circle', title: W.t('bmAllMatched') }) });
      return;
    }
    K.picker({ title: W.t('bmWhich', [plate]), search: true, items: items }).then(function (it) {
      if (it) ctx.open('busGps', { busId: it.id, regNo: plate });
    });
  }

  /* ===== registration ====================================================================================== */

  if (typeof App !== 'undefined') {
    App.defineSheet('busMap', busMapSpec, { liveMap: { id: 'busmap-open', where: 'sheet:busMap' } });
    var title = function () { return W.t('bmTitle'); };
    App.slot('busesTop', { cap: 'liveMap', title: title, icon: 'pin', sheet: 'busMap', args: function () { return {}; }, order: 10, control: 'busmap-open' });
    App.slot('tonightFoot', { cap: 'liveMap', title: title, icon: 'pin', sheet: 'busMap', args: function () { return {}; }, order: 30, control: 'busmap-open' });
    App.slot('busTop', {
      cap: 'liveMap', title: function (ctx, bus) { return bus ? W.t('bmWhereNow') : null; }, icon: 'pin', sheet: 'busMap', order: 15, control: 'busmap-open',
      args: function (ctx, bus) { return { reg: String(bus.regNo || ''), busId: bus.id }; }
    });
  }

  var api = {
    normReg: normReg, haversineKm: haversineKm, bearingDeg: bearingDeg, dirIndex: dirIndex, radius: radius, project: project, mapsUrl: mapsUrl,
    stateOf: stateOf, eventsIndex: eventsIndex, offlineRows: offlineRows, garageOf: garageOf, buildModel: buildModel,
    rowHtml: rowHtml, groupsHtml: groupsHtml, pictureSvg: pictureSvg, sideHtml: sideHtml, shellHtml: shellHtml,
    loadLeaflet: loadLeaflet, _forgetLoader: function () { leafletP = null; }, markable: markable, TILE_URL: TILE_URL,
    sheets: { busMap: busMapSpec }, _state: function () { return current; }, _setView: function (v) { view = v; }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.NextBusMap = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
