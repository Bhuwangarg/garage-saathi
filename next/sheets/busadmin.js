/* Saathi Next -- buses and fuel: add a bus, papers, tracker, service, fill correction. Plain script, ES5; global NextBusAdmin.
 * Styles: next/sheets/busadmin.css (prefix ba-). Words: prefix ba. Test: test_next_s1.js.
 * Spec: docs/v2/plan/saathi-next-gaps-ux.md F1-F4 and saathi-next-gaps-ui.md section 4 (slice S1).
 *
 * WHAT IS HERE. Five sheets and four slot entries, registered through the seams in next/app.js:
 *   busAdd      from the + on Fleet's Buses segment (slot busesTool)          cap addBus
 *   busPaper    from a paper row on the bus sheet (the host draws the row)    cap addBus
 *   busGps      "Link GPS" on the bus sheet (slot busTop), only while the bus matches no tracker   cap addBus
 *   busService  "Log service" on the bus sheet (slot busTop)                  cap logService
 *   fuelEdit    "Edit this fill" on the fill sheet (slot fillActions)         cap editFuelFill
 * plus "Last seen" (slot busTop, cap liveMap, a row that opens nothing) and "Log diesel" (slot counterMore, cap addFuel,
 * which opens fleet.js's fuelEntry). The pump and place fields of the fill form are drawn by fleet.js's entrySpec from
 * fillExtra() below, so the new-fill form and fuelEdit draw and read them the same way.
 *
 * WHERE THE LOGIC IS. Everything a sheet decides or writes is a plain function that takes ctx and returns a promise
 * (doAddBus, doSavePaper, doRemovePaper, doSaveGps, doSaveService, doEditFill) so test_next_s1.js drives it in node
 * with no DOM; the sheet functions only read the form, call one of those and say what happened. Ported from
 * v2/screens/buses.js (createBus, duplicateOf, serviceCard, stampService, paperDocsSaved, paperDocsRemoved, lastSeen)
 * and v2/screens/fuel.js (parseLatLng, knownPumps, writeFill). v2/ is not edited.
 *
 * RECORD SHAPES ARE v2's, NOT NEW ONES. Rows go to the server whole under last-write-wins, so a field v2 does not know is
 * erased the next time a v2 phone writes the row. Every bus, card and fill below is written with exactly the fields v2
 * writes (see each builder), and every write to an existing row re-reads it from IndexedDB (DB.get) just before the put,
 * never from the cache, which can be seconds stale. */
var NextBusAdmin = (function (root) {
  'use strict';

  W.register({
    baNew: { en: 'New bus', hi: 'नई बस' },
    baAddBus: { en: 'Add a bus', hi: 'बस जोड़ें' },
    baReg: { en: 'Registration', hi: 'रजिस्ट्रेशन नंबर' },
    baDetails: { en: 'Details', hi: 'ब्योरा' },
    baCompany: { en: 'Company', hi: 'कंपनी' },
    baModel: { en: 'Model', hi: 'मॉडल' },
    baChassis: { en: 'Chassis number', hi: 'चेसिस नंबर' },
    baEngine: { en: 'Engine number', hi: 'इंजन नंबर' },
    baEvery: { en: 'Service every', hi: 'सर्विस हर' },
    baAddSave: { en: 'Add the bus', hi: 'बस जोड़ें' },
    baNeedReg: { en: 'Type the registration', hi: 'रजिस्ट्रेशन नंबर लिखें' },
    baDup: { en: '{0} is already on the register', hi: '{0} पहले से रजिस्टर में है' },
    baAdded: { en: 'Bus added', hi: 'बस जुड़ गई' },
    baPaperNo: { en: 'Number', hi: 'नंबर' },
    baExpiry: { en: 'Expiry date', hi: 'समाप्ति तारीख' },
    baPaperPhoto: { en: 'Photo of the paper', hi: 'कागज़ की फ़ोटो' },
    baPaperSave: { en: 'Save the paper', hi: 'कागज़ सहेजें' },
    baNeedExpiry: { en: 'Choose the expiry date', hi: 'समाप्ति तारीख चुनें' },
    baRemove: { en: 'Remove this paper', hi: 'यह कागज़ हटाएँ' },
    baRemoveQ: { en: 'Remove the {0}?', hi: '{0} हटाएँ?' },
    baRemoveMsg: { en: 'It stays in the bus history.', hi: 'यह बस के इतिहास में रहेगा।' },
    baRemoveOk: { en: 'Remove', hi: 'हटाएँ' },
    baPaperSaved: { en: 'Paper saved', hi: 'कागज़ सहेजा गया' },
    baPaperRemoved: { en: 'Paper removed', hi: 'कागज़ हटा दिया गया' },
    /* the five papers' names (baPaperIns, baPaperFit, baPaperPuc, baPaperPermit, baPaperTax) are in words.js: the bus
       sheet, the bus list and the Inbox name them too */
    baPhotoSending: { en: 'Sending the photo', hi: 'फ़ोटो भेज रहे हैं' },
    baPhotoFail: { en: 'The photo did not go. Take it again, or save without it.', hi: 'फ़ोटो नहीं गई। फिर से लें, या बिना फ़ोटो सहेजें।' },
    baNotRecorded: { en: 'Not recorded', hi: 'दर्ज नहीं' },
    baSeen: { en: 'Last seen {0}', hi: 'आख़िरी बार {0}' },
    baNoPos: { en: 'No position recorded', hi: 'कोई जगह दर्ज नहीं' },
    baNoTracker: { en: 'Not matched to a tracker', hi: 'ट्रैकर से नहीं जुड़ी' },
    baSeenWait: { en: 'Looking for the last position', hi: 'आख़िरी जगह ढूँढ रहे हैं' },
    baLinkGps: { en: 'Link GPS', hi: 'GPS जोड़ें' },
    baTrackerReg: { en: 'Registration as the tracker reports it', hi: 'ट्रैकर में जैसा नंबर है' },
    baGpsSave: { en: 'Save', hi: 'सहेजें' },
    baSaved: { en: 'Saved', hi: 'सहेजा गया' },
    baService: { en: 'Log service', hi: 'सर्विस दर्ज करें' },
    baDate: { en: 'Date', hi: 'तारीख' },
    baOdo: { en: 'Odometer reading', hi: 'मीटर रीडिंग' },
    baOdoBroken: { en: 'This bus is marked with a broken odometer. No reading is asked.', hi: 'इस बस का मीटर ख़राब दर्ज है। रीडिंग नहीं पूछी जाती।' },
    baDone: { en: 'What was done', hi: 'क्या किया गया' },
    baDonePh: { en: 'Oil and filter changed, brakes checked', hi: 'तेल और फ़िल्टर बदला, ब्रेक जाँचे' },
    baMore: { en: 'More', hi: 'और' },
    baHours: { en: 'Labour hours', hi: 'काम के घंटे' },
    baParts: { en: 'Parts used', hi: 'लगे पुर्ज़े' },
    baPartsPh: { en: 'Oil 18 L, oil filter', hi: 'तेल 18 L, ऑयल फ़िल्टर' },
    baVendor: { en: 'Outside vendor', hi: 'बाहर का मिस्त्री' },
    baBefore: { en: 'Before', hi: 'पहले' },
    baAfter: { en: 'After', hi: 'बाद में' },
    baBill: { en: "Vendor's bill", hi: 'मिस्त्री का बिल' },
    baSaveService: { en: 'Save the service', hi: 'सर्विस सहेजें' },
    baNeedDone: { en: 'Write what was done', hi: 'क्या किया लिखें' },
    baNeedOdo: { en: 'Type the reading', hi: 'रीडिंग लिखें' },
    baOdoLow: { en: 'The reading cannot be lower than {0} km', hi: 'रीडिंग {0} km से कम नहीं हो सकती' },
    baNeedBefore: { en: 'Add the before photo', hi: 'पहले की फ़ोटो लगाएँ' },
    baNeedAfter: { en: 'Add the after photo', hi: 'बाद की फ़ोटो लगाएँ' },
    baNeedBill: { en: "Add the vendor's bill", hi: 'मिस्त्री का बिल लगाएँ' },
    baServiceSaved: { en: 'Service saved. The other manager checks it.', hi: 'सर्विस सहेजी गई। दूसरे मैनेजर जाँचेंगे।' },
    baEditFill: { en: 'Edit this fill', hi: 'यह फ़िल बदलें' },
    baSaveChange: { en: 'Save the change', hi: 'बदलाव सहेजें' },
    baFixed: { en: 'Fill corrected', hi: 'फ़िल ठीक हो गया' },
    baPump: { en: 'Pump', hi: 'पंप' },
    baPumpPh: { en: 'HP pump, Ajmer Road', hi: 'HP पंप, अजमेर रोड' },
    baWhere: { en: 'Where (optional)', hi: 'कहाँ (ज़रूरी नहीं)' },
    baWherePh: { en: 'Paste a map link or 26.91, 75.78', hi: 'मैप लिंक या 26.91, 75.78 डालें' },
    baLocate: { en: 'Use my location', hi: 'मेरी जगह लें' },
    baLocating: { en: 'Finding you', hi: 'जगह ढूँढ रहे हैं' },
    baPlace: { en: 'Place read: {0}', hi: 'जगह: {0}' },
    baNoPlace: { en: 'Could not read a place from this', hi: 'इससे जगह नहीं पढ़ी जा सकी' },
    baGeoOff: { en: 'Location is off on this phone', hi: 'इस फ़ोन पर लोकेशन बंद है' },
    baNoEdit: { en: 'A saved fill cannot be changed. Add a correcting fill if it is wrong.', hi: 'सहेजा फ़िल बदला नहीं जा सकता। ग़लत हो तो सुधार वाला फ़िल जोड़ें।' },
    baLogDiesel: { en: 'Log diesel', hi: 'डीज़ल दर्ज करें' },
    /* The sheet's own states (UI 3.3, 3.4): the words the table above does not give. Hindi is the author's draft. */
    baSaving: { en: 'Saving', hi: 'सहेज रहे हैं' },
    baNotSaved: { en: 'Not saved. Try again.', hi: 'सेव नहीं हुआ। फिर कोशिश करें।' },
    baSavedPhone: { en: 'Saved on this phone. It will send when there is a signal.', hi: 'इस फ़ोन पर सेव हुआ। सिग्नल मिलने पर चला जाएगा।' },
    baUnsent: { en: 'Not sent yet', hi: 'अभी भेजा नहीं गया' },
    baNoOpen: { en: 'You cannot open this', hi: 'आप इसे नहीं खोल सकते' },
    baNoOpenSub: { en: 'Ask the owner if you need it.', hi: 'ज़रूरत हो तो मालिक से पूछें।' },
    baGone: { en: 'This is not on the register any more', hi: 'यह अब रजिस्टर में नहीं है' }
  });

  var DAY = 86400000;
  var PAPERS = [
    { key: 'insurance', word: 'baPaperIns', stored: 'Insurance' },
    { key: 'fitness', word: 'baPaperFit', stored: 'Fitness' },
    { key: 'puc', word: 'baPaperPuc', stored: 'PUC' },
    { key: 'permit', word: 'baPaperPermit', stored: 'Permit' },
    { key: 'road tax', word: 'baPaperTax', stored: 'Road tax' }
  ];

  /* ===== small helpers ===================================================================================== */

  function Kt() { return root.Kit; }
  function esc(s) { return Kt().esc(s); }
  function pic(s) { return Kt().pic(s); }                      // the address a record's picture is asked at
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function live(r) { return !!r && !r._deleted; }
  function text(v) { var s = v == null ? '' : String(v).replace(/^\s+|\s+$/g, ''); return s === '' ? null : s; }
  function spaced(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').replace(/^ | $/g, ''); }
  /* the first n characters of typed text, counted as characters: a cut by UTF-16 unit left half of an emoji at the end,
     a lone surrogate that no screen can draw (client sweep, C1) */
  function clip(v, n) { return Array.from(String(v == null ? '' : v)).slice(0, n).join(''); }
  function wholeNum(v) { var s = String(v == null ? '' : v).replace(/^\s+|\s+$/g, ''); if (s === '') return null; var n = Number(s); return isFinite(n) ? n : null; }
  function reading(v) { return isNum(v) && v > 0 ? v : null; }
  function pad(s, n) { s = String(s); while (s.length < n) s = '0' + s; return s; }
  function uid(prefix) { return prefix + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36); }
  function offline() { return typeof navigator !== 'undefined' && navigator.onLine === false; }
  function group(n) { var T = root.NextToday && root.NextToday.util; return T && T.group && isNum(n) ? T.group(n) : String(n); }

  /* v2/screens/buses.js normReg: the registration as the tracker's table and the register both compare it, with the
     digit runs padded ("RJ14PB811" and "RJ14 PB 0811" are one plate). For comparing only; the record keeps what was typed. */
  function normReg(s) {
    var n = String(s == null ? '' : s).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    var m = /^([A-Z]{2})(\d{1,2})([A-Z]{1,3})(\d{1,4})$/.exec(n);
    return m ? m[1] + pad(m[2], 2) + m[3] + pad(m[4], 4) : n;
  }
  /* what the record gets: the typed registration, capitals, runs of spaces made one (UI 3.2) */
  function regText(s) { var r = spaced(s).toUpperCase(); return r === '' ? null : r; }
  function regOk(s) { return String(s == null ? '' : s).replace(/[^A-Za-z0-9]/g, '').length >= 2; }

  function ymd(ms) { var d = new Date(ms); return d.getFullYear() + '-' + pad(d.getMonth() + 1, 2) + '-' + pad(d.getDate(), 2); }
  function localMidnight(s) { var t = new Date(String(s) + 'T00:00:00').getTime(); return isFinite(t) ? t : null; }

  function distinct(arr, cap) {
    var seen = {}, out = [], i;
    for (i = 0; i < arr.length; i++) {
      var s = spaced(arr[i]);
      if (!s || seen[s.toLowerCase()]) continue;
      seen[s.toLowerCase()] = true;
      out.push(s);
      if (cap && out.length >= cap) break;
    }
    return out;
  }
  function options(arr) { return arr.map(function (s) { return '<option value="' + esc(s) + '">'; }).join(''); }

  function rowsOf(ctx, store) { return ctx.rows(store).filter(live); }
  function busById(ctx, id) { var r = rowsOf(ctx, 'buses'); for (var i = 0; i < r.length; i++) if (String(r[i].id) === String(id)) return r[i]; return null; }

  /* A record this phone saved that has not reached the server (UI 3.3). */
  function pendingBadge(store, id) {
    var S = root.Sync, ids = null;
    try { ids = S && typeof S.pendingIds === 'function' ? S.pendingIds(store) : null; } catch (e) { ids = null; }
    return ids && ids.indexOf(String(id)) >= 0 ? Kt().badge(W.t('baUnsent'), 'grey') : '';
  }

  function lockedSpec(title) {
    return { title: title, detent: 'medium', body: Kt().empty({ icon: 'lock', title: W.t('baNoOpen'), sub: W.t('baNoOpenSub') }) };
  }
  function goneSpec(title) {
    return { title: title, detent: 'medium', body: Kt().empty({ icon: 'bus', title: W.t('baGone') }) };
  }

  /* v2/ui/photos.js shrinkPhoto(): long side to `max` px, JPEG. Resolves a data URL, or '' when the file will not decode. */
  function shrink(file, max) {
    return new Promise(function (res) {
      var url = root.URL.createObjectURL(file);
      var img = new root.Image();
      img.onload = function () {
        var k = Math.min(1, max / Math.max(img.width, img.height));
        var c = root.document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * k));
        c.height = Math.max(1, Math.round(img.height * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        root.URL.revokeObjectURL(url);
        res(c.toDataURL('image/jpeg', 0.7));
      };
      img.onerror = function () { root.URL.revokeObjectURL(url); res(''); };
      img.src = url;
    });
  }

  /* ===== the primary button: disabled with the first thing missing (UI 3.3) ================================== */

  function primary(label, hint) { return Kt().button({ label: label, act: 'baSave', disabled: true, hint: hint || '' }); }
  function primaryOf(el) { return el.querySelector('.k-sheet-act [data-act="baSave"]'); }
  /* `need` is the sentence for the first thing missing, or null when the form is valid; `busy` keeps it disabled while a save runs */
  function paint(el, need, busy) {
    var b = primaryOf(el), hint = el.querySelector('.k-sheet-act .k-hint');
    if (b) b.setAttribute('aria-disabled', need || busy ? 'true' : 'false');
    if (hint) hint.textContent = busy ? '' : (need || '');
  }
  function setLabel(el, label) { var s = el.querySelector('.k-sheet-act [data-act="baSave"] span'); if (s) s.textContent = label; }
  function toastSaved(msg) { Kt().toast(offline() ? W.t('baSavedPhone') : msg); }

  /* ===== last seen (F3) ==================================================================================== */

  /* The newest position THIS PHONE HOLDS for a registration, never a call to GET /gps and never "live"
     (v2/screens/buses.js lastSeen). `matched` says whether any event carries this plate at all: false is the Link GPS row. */
  function lastSeen(events, reg) {
    var key = normReg(reg), best = null, matched = false, i, norms = {};
    if (!events || key === '') return { matched: false, at: null };
    for (i = 0; i < events.length; i++) {
      var e = events[i];
      if (!e || e._deleted) continue;
      /* the events carry a few dozen distinct plates in tens of thousands of rows: each spelling is normalised once per scan */
      var raw = e.reg, n = norms[raw];
      if (n === undefined) n = norms[raw] = normReg(raw);
      if (n !== key) continue;
      matched = true;
      if (isNum(e.at) && (best === null || e.at > best)) best = e.at;
    }
    return { matched: matched, at: best };
  }

  function cacheNow() { return (typeof S !== 'undefined' && S && S.cache) || {}; }
  /* One scan per (events array, plate): the title, the Link GPS test and every redraw of the sheet share it */
  var seenMemo = { events: null, key: null, res: null };
  function seenFor(events, reg) {
    var key = normReg(reg);
    if (seenMemo.events === events && seenMemo.key === key) return seenMemo.res;
    var res = lastSeen(events, reg);
    seenMemo = { events: events, key: key, res: res };
    return res;
  }

  var seenLoad = null, seenBus = null, seenCtx = null;
  function seenText(res, now) {
    if (!res.matched) return W.t('baNoTracker');
    if (res.at === null) return W.t('baNoPos');
    return W.t('baSeen', [Kt().ago(res.at, now)]);
  }
  /* gpsevents is not in the cache until something asks (it is the one big store). The bus sheet draws the row at once
     with "Looking for ...", the load is asked for once, and when it lands the row is written over in place and the
     Link GPS row is taken away if the bus turns out to match a tracker. The sheet is not drawn again: that would lose
     the scroll and any open dialog.
     On a first copy of the data the events come last of all, the oldest first (app.js ctx.arriving). Until they are here a
     bus none of them names is not "not matched", and the newest one is not its last: the row goes on looking, and is
     written over when they are. */
  function askEvents(ctx) {
    if (seenLoad) return;
    seenLoad = Promise.resolve(ctx.load(['gpsevents'])).then(function () { seenLoad = null; writeSeen(); }, function () { seenLoad = null; });
  }
  function writeSeen() {
    var d = root.document, bus = seenBus, ev = cacheNow().gpsevents;
    if (!d || !bus || !Array.isArray(ev) || seenComing(seenCtx)) return;
    var res = seenFor(ev, bus.regNo);
    var t = d.querySelector('[data-control="bus-lastseen"] .k-row-title');
    if (t) t.textContent = seenText(res, seenCtx.now());
    var g = d.querySelector('[data-control="bus-gps"]');
    if (g && res.matched && g.parentNode) g.parentNode.removeChild(g);
  }
  /* People takes the events out of the cache again once it has counted them (fleet.js gpsRead) */
  function seenHere() { if (Array.isArray(cacheNow().gpsevents)) writeSeen(); else askEvents(seenCtx); }
  function seenComing(ctx) { return ctx.arriving ? ctx.arriving(seenHere, 'gpsevents') : ''; }
  function lastSeenTitle(ctx, bus) {
    if (!bus) return null;
    var ev = cacheNow().gpsevents;
    seenBus = bus; seenCtx = ctx;
    if (!Array.isArray(ev)) { askEvents(ctx); return W.t('baSeenWait'); }
    return seenComing(ctx) ? W.t('baSeenWait') : seenText(seenFor(ev, bus.regNo), ctx.now());
  }
  function linkGpsTitle(ctx, bus) {
    if (!bus) return null;
    var ev = cacheNow().gpsevents;
    if (Array.isArray(ev) && seenFor(ev, bus.regNo).matched) return null;
    return W.t('baLinkGps');
  }

  /* ===== F1: add a bus ===================================================================================== */

  /* v2 createBus, and only its fields (UX F1). `source` is v2's own mark and is not copied: UX says "only those fields". */
  function busRecord(f, now) {
    var reg = regText(f.regNo);
    if (reg === null) return null;
    now = isNum(now) ? now : Date.now();
    return {
      id: uid('b-'), regNo: reg,
      company: text(f.company) || '', model: text(f.model) || '',
      chassis: text(f.chassis) || '', engine: text(f.engine) || '',
      serviceIntervalKm: wholeNum(f.serviceIntervalKm),
      docs: [], photos: [], createdAt: now, updatedAt: now
    };
  }

  /* Every bus row, deleted ones included (v2 duplicateOf): a deleted bus re-created silently is the bug this stops. */
  function findDup(ctx, reg, exceptId) {
    var D = root.DB, key = normReg(reg);
    var raw = D && typeof D._rawAll === 'function' ? Promise.resolve(D._rawAll('buses')) : Promise.resolve(ctx.rows('buses'));
    return raw.then(function (all) {
      for (var i = 0; i < (all || []).length; i++) {
        var b = all[i];
        if (b && (exceptId == null || String(b.id) !== String(exceptId)) && normReg(b.regNo) === key) return b;
      }
      return null;
    }, function () { return null; });
  }

  /* -> { ok, dup?, id? } */
  function doAddBus(ctx, f) {
    var rec = busRecord(f, ctx.now());
    if (!rec) return Promise.resolve({ ok: false, why: 'reg' });
    return findDup(ctx, rec.regNo, null).then(function (dup) {
      if (dup) return { ok: false, why: 'dup', dup: dup };
      return ctx.write('buses', rec).then(function () { return { ok: true, id: rec.id, rec: rec }; });
    });
  }

  function addSpec(args, ctx) {
    var K = Kt();
    if (!ctx.can('addBus')) return lockedSpec(W.t('baNew'));
    var companies = distinct(rowsOf(ctx, 'buses').map(function (b) { return b.company; }), 40);
    var body =
      K.group({ rows: [K.field({ id: 'ba-reg', label: W.t('baReg'), stack: true, autocap: 'characters', placeholder: 'RJ14 PB 8117', value: args && args.reg ? String(args.reg) : undefined })] }) +
      '<p class="sh-err" id="ba-dup" role="alert" hidden></p>' +
      '<datalist id="ba-companies">' + options(companies) + '</datalist>' +
      K.group({
        head: W.t('baDetails'),
        rows: [
          K.field({ id: 'ba-company', label: W.t('baCompany'), list: 'ba-companies' }),
          K.field({ id: 'ba-model', label: W.t('baModel') }),
          K.field({ id: 'ba-chassis', label: W.t('baChassis'), stack: true, autocap: 'characters' }),
          K.field({ id: 'ba-engine', label: W.t('baEngine'), stack: true, autocap: 'characters' }),
          K.field({ id: 'ba-every', label: W.t('baEvery'), inputmode: 'numeric', unit: 'km', value: '10000' })
        ]
      });
    return {
      name: 'busAdd', title: W.t('baNew'), detent: 'large', body: body,
      actions: [primary(W.t('baAddSave'), W.t('baNeedReg'))],
      onOpen: function (h) {
        var el = h.el, busy = false;
        function v(id) { var i = el.querySelector('#' + id); return i ? i.value : ''; }
        function need() { return regOk(v('ba-reg')) ? null : W.t('baNeedReg'); }
        function dupLine(msg) { var p = el.querySelector('#ba-dup'); if (!p) return; p.textContent = msg || ''; p.hidden = !msg; }
        el.addEventListener('input', function () { dupLine(''); paint(el, need(), busy); });
        K.on(el, 'baSave', function (b) {
          if (busy) return;
          if (need()) { K.shake(b.el || primaryOf(el)); return; }
          busy = true; paint(el, null, true); setLabel(el, W.t('baSaving'));
          doAddBus(ctx, { regNo: v('ba-reg'), company: v('ba-company'), model: v('ba-model'), chassis: v('ba-chassis'), engine: v('ba-engine'), serviceIntervalKm: v('ba-every') }).then(function (r) {
            if (!r.ok) {
              busy = false; setLabel(el, W.t('baAddSave')); paint(el, need(), false);
              if (r.why === 'dup') dupLine(W.t('baDup', [String(r.dup.regNo || v('ba-reg'))]));
              return;
            }
            toastSaved(W.t('baAdded'));
            h.close();
            /* the bus sheet replaces this one; the kit's history step for this sheet settles first */
            setTimeout(function () { ctx.open('bus', { id: r.id }); }, 300);
          }).then(null, function () { busy = false; setLabel(el, W.t('baAddSave')); paint(el, need(), false); K.toast(W.t('baNotSaved')); });
        });
        paint(el, need(), false);
      }
    };
  }

  /* ===== F1: papers ======================================================================================== */

  function paperDef(key) { for (var i = 0; i < PAPERS.length; i++) if (PAPERS[i].key === key) return PAPERS[i]; return null; }
  function paperKeyOf(type) { return String(type == null ? '' : type).replace(/^\s+|\s+$/g, '').toLowerCase(); }
  function paperRemoved(d) { return !!(d && d.removedAt); }
  function paperVer(d) { var v = d && d.ver; return isNum(v) && v > 0 ? Math.floor(v) : 0; }
  function sameNumber(a, b) { return String(a == null ? '' : a).replace(/^\s+|\s+$/g, '').toLowerCase() === String(b == null ? '' : b).replace(/^\s+|\s+$/g, '').toLowerCase(); }
  function expiryMs(v) {
    if (isNum(v)) return v;
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) { var t = Date.parse(v.slice(0, 10) + 'T00:00:00Z'); return isFinite(t) ? t : null; }
    return null;
  }
  /* the paper in force for a kind: the one that runs out last (a renewal under a new number leaves the old one on the record) */
  function paperInForce(docs, key) {
    var best = null, bestAt = -Infinity, i;
    for (i = 0; i < (docs || []).length; i++) {
      var d = docs[i];
      if (!d || paperRemoved(d) || paperKeyOf(d.type) !== key) continue;
      var at = expiryMs(d.expiry);
      if (best === null || (at !== null && at > bestAt)) { best = d; bestAt = at === null ? -Infinity : at; }
    }
    return best;
  }
  function paperIndex(docs, key, number, alsoRemoved) {
    for (var i = 0; i < docs.length; i++) {
      var d = docs[i];
      if (d && paperKeyOf(d.type) === key && sameNumber(text(d.number) || '', number) && (alsoRemoved || !paperRemoved(d))) return i;
    }
    return -1;
  }
  function copyOf(o) { var out = {}, k; for (k in o) if (Object.prototype.hasOwnProperty.call(o, k)) out[k] = o[k]; return out; }
  function markRemoved(d, who, at) { var out = copyOf(d); out.ver = paperVer(d) + 1; out.removedAt = at; out.removedBy = who; return out; }

  /* v2 paperDocsSaved (pure): the bus's papers in, the new list out. The paper the sheet opened, with its number as it was,
     keeps its counter; a new number marks the old copy removed and writes the new one; a number a removed copy has brings
     that copy back with its counter one above; anything else is a new paper under the old app's spelling of its type. */
  function paperDocsSaved(list, o) {
    var docs = (list || []).slice(), k;
    var at = o.had ? paperIndex(docs, o.key, o.oldNumber, false) : -1;
    if (at >= 0 && sameNumber(o.number, o.oldNumber)) {
      var kept = copyOf(docs[at]);
      kept.number = o.number; kept.expiry = o.expiry; kept.photo = o.photo;
      docs[at] = kept;
      return docs;
    }
    if (at >= 0) docs[at] = markRemoved(docs[at], o.who, o.now);
    var back = paperIndex(docs, o.key, o.number, true);
    if (back >= 0) {
      var again = {};
      for (k in docs[back]) if (Object.prototype.hasOwnProperty.call(docs[back], k) && k !== 'removedAt' && k !== 'removedBy') again[k] = docs[back][k];
      again.number = o.number; again.expiry = o.expiry; again.photo = o.photo;
      if (paperRemoved(docs[back])) again.ver = paperVer(docs[back]) + 1;
      docs[back] = again;
      return docs;
    }
    docs.push({ type: paperDef(o.key).stored, number: o.number, expiry: o.expiry, photo: o.photo });
    return docs;
  }
  /* the list a removal writes: the paper marked, kept. null when the paper is not there */
  function paperDocsRemoved(list, o) {
    var docs = (list || []).slice(), at = paperIndex(docs, o.key, o.number, false);
    if (at < 0) return null;
    docs[at] = markRemoved(docs[at], o.who, o.now);
    return docs;
  }

  /* o: { busId, key, number, expiry (ms), photo, oldNumber, had } */
  function doSavePaper(ctx, o) {
    var D = root.DB, who = ctx.user && ctx.user.id != null ? String(ctx.user.id) : '';
    if (!paperDef(o.key) || !isNum(o.expiry)) return Promise.reject(new Error('paper'));
    return Promise.resolve(D.get('buses', o.busId)).then(function (row) {
      if (!row) throw new Error('no bus');
      var now = ctx.now();
      row.docs = paperDocsSaved(row.docs, { key: o.key, oldNumber: o.oldNumber || '', had: !!o.had, number: o.number || '', expiry: o.expiry, photo: o.photo || '', who: who, now: now });
      row.updatedAt = now;
      return ctx.write('buses', row);
    });
  }
  function doRemovePaper(ctx, o) {
    var D = root.DB, who = ctx.user && ctx.user.id != null ? String(ctx.user.id) : '';
    return Promise.resolve(D.get('buses', o.busId)).then(function (row) {
      if (!row) throw new Error('no bus');
      var now = ctx.now(), docs = paperDocsRemoved(row.docs, { key: o.key, number: o.number || '', who: who, now: now });
      if (!docs) throw new Error('no paper');
      row.docs = docs;
      row.updatedAt = now;
      return ctx.write('buses', row);
    });
  }

  function slotHtml(has, src, label, key) {
    return '<label class="ct-slot' + (has ? ' ct-slot-has' : '') + '">' +
      (has ? '<img class="ct-slot-img" alt="" src="' + pic(src) + '">' : root.Icon('camera', 28) + '<span class="ct-slot-t">' + esc(label) + '</span>') +
      '<input class="k-vh" type="file" accept="image/*" capture="environment" data-ba-photo="' + esc(key) + '"></label>';
  }

  function paperSpec(args, ctx) {
    var K = Kt(), def = paperDef(args && args.kind);
    var title = def ? W.t(def.word) : W.t('baPaperNo');
    /* spec 4.14: insurance is a policy now. Whoever calls this, it opens the bus's policy for who holds `insurance` and draws nothing
       itself (no photo box, no Remove, no date box); anybody else gets the lock. The other four papers are below, untouched. */
    if (def && def.key === 'insurance') {
      if (!ctx.can('insurance')) return lockedSpec(title);
      ctx.open('policy', { busId: String(args.busId) });
      return null;
    }
    if (!ctx.can('addBus')) return lockedSpec(title);
    var bus = busById(ctx, args && args.busId);
    if (!bus || !def) return goneSpec(title);
    var cur = paperInForce(bus.docs, def.key);
    var exp = cur ? expiryMs(cur.expiry) : null;
    var st = { url: (cur && text(cur.photo)) || '', shown: (cur && text(cur.photo)) || '', state: '', bad: false };
    var body = pendingBadge('buses', bus.id) +
      K.group({
        rows: [
          K.field({ id: 'ba-pp-no', label: W.t('baPaperNo'), stack: true, autocap: 'characters', value: cur ? text(cur.number) || '' : '' }),
          K.field({ id: 'ba-pp-exp', label: W.t('baExpiry'), type: 'date', value: exp === null ? '' : ymd(exp) })
        ]
      }) + '<div class="sh-gap"></div><div id="ba-pp-ph">' + slotHtml(!!st.shown, st.shown, W.t('baPaperPhoto'), 'paper') + '</div>' +
      '<p class="sh-err" id="ba-pp-err" role="alert" hidden></p>' +
      (cur ? '<div class="sh-gap"></div>' + K.group({ rows: [K.row({ act: 'baRemove', title: { html: '<span class="fl-danger">' + esc(W.t('baRemove')) + '</span>' } })] }) : '');
    return {
      name: 'busPaper', title: title, sub: String(bus.regNo || bus.id), detent: 'large', body: body,
      actions: [primary(W.t('baPaperSave'), exp === null ? W.t('baNeedExpiry') : '')],
      onOpen: function (h) {
        var el = h.el, busy = false;
        function v(id) { var i = el.querySelector('#' + id); return i ? i.value : ''; }
        function need() {
          if (!v('ba-pp-exp')) return W.t('baNeedExpiry');
          if (st.state === 'sending') return W.t('baPhotoSending');
          return null;
        }
        function photoErr() { var p = el.querySelector('#ba-pp-err'); if (p) { p.textContent = st.bad ? W.t('kPicBad') : st.state === 'failed' ? W.t('baPhotoFail') : ''; p.hidden = !p.textContent; } }
        function drawPhoto() { var b = el.querySelector('#ba-pp-ph'); if (b) b.innerHTML = slotHtml(!!st.shown, st.shown, W.t('baPaperPhoto'), 'paper'); photoErr(); paint(el, need(), busy); }
        function photoLater() { K.afterPress(drawPhoto); }      // made small, then sent: neither lands under a press
        el.addEventListener('input', function () { paint(el, need(), busy); });
        el.addEventListener('change', function (ev) {
          var t = ev.target;
          if (!t || !t.getAttribute || t.getAttribute('data-ba-photo') !== 'paper' || !t.files || !t.files[0]) return;
          /* made small as the old app makes a document (1400 px), sent at once, its link kept (v2 takePaperPhoto) */
          shrink(t.files[0], 1400).then(function (data) {
            st.bad = !data;       // its own flag: an upload of the earlier picture may still be on its way
            if (!data) { t.value = ''; photoLater(); return null; }
            st.shown = data; st.state = 'sending'; photoLater();
            return Promise.resolve(root.Sync && typeof root.Sync.uploadPhoto === 'function' ? root.Sync.uploadPhoto(data) : '').then(function (url) { return url; }, function () { return ''; });
          }).then(function (url) {
            if (url === null || url === undefined) return;
            if (url && /^https?:|^\/uploads\//.test(String(url))) { st.url = String(url); st.state = ''; } else st.state = 'failed';
            photoLater();
          });
        });
        K.on(el, 'baSave', function (b) {
          if (busy) return;
          if (need()) { K.shake(b.el || primaryOf(el)); return; }
          busy = true; paint(el, null, true); setLabel(el, W.t('baSaving'));
          doSavePaper(ctx, { busId: bus.id, key: def.key, number: text(v('ba-pp-no')) || '', expiry: localMidnight(v('ba-pp-exp')), photo: st.url, oldNumber: cur ? text(cur.number) || '' : '', had: !!cur }).then(function () {
            toastSaved(W.t('baPaperSaved'));
            h.close();
          }).then(null, function () { busy = false; setLabel(el, W.t('baPaperSave')); paint(el, need(), false); K.toast(W.t('baNotSaved')); });
        });
        K.on(el, 'baRemove', function () {
          if (busy) return;
          K.dialog({ title: W.t('baRemoveQ', [title]), body: W.t('baRemoveMsg'), ok: W.t('baRemoveOk'), cancel: W.t('cancel'), danger: true }).then(function (yes) {
            if (!yes) return null;
            busy = true; paint(el, null, true);
            return doRemovePaper(ctx, { busId: bus.id, key: def.key, number: cur ? text(cur.number) || '' : '' }).then(function () {
              toastSaved(W.t('baPaperRemoved'));
              h.close();
            });
          }).then(null, function () { busy = false; paint(el, need(), false); K.toast(W.t('baNotSaved')); });
        });
        paint(el, need(), false);
      }
    };
  }

  /* ===== F1: link GPS (D9: rewrites bus.regNo) ============================================================== */

  function doSaveGps(ctx, o) {
    var D = root.DB, reg = regText(o.regNo);
    if (reg === null) return Promise.resolve({ ok: false, why: 'reg' });
    return findDup(ctx, reg, o.busId).then(function (dup) {
      if (dup) return { ok: false, why: 'dup', dup: dup };
      return Promise.resolve(D.get('buses', o.busId)).then(function (row) {
        if (!row) throw new Error('no bus');
        row.regNo = reg;
        row.updatedAt = ctx.now();
        return ctx.write('buses', row).then(function () { return { ok: true }; });
      });
    });
  }

  function gpsSpec(args, ctx) {
    var K = Kt();
    if (!ctx.can('addBus')) return lockedSpec(W.t('baLinkGps'));
    var bus = busById(ctx, args && args.busId);
    if (!bus) return goneSpec(W.t('baLinkGps'));
    var body = pendingBadge('buses', bus.id) +
      K.group({ rows: [K.field({ id: 'ba-gps', label: W.t('baTrackerReg'), stack: true, autocap: 'characters', value: String((args && args.regNo) || bus.regNo || '') })] }) +
      '<p class="sh-err" id="ba-dup" role="alert" hidden></p>';
    return {
      name: 'busGps', title: W.t('baLinkGps'), sub: String(bus.regNo || bus.id), detent: 'medium', body: body,
      actions: [primary(W.t('baGpsSave'), '')],
      onOpen: function (h) {
        var el = h.el, busy = false;
        function v() { var i = el.querySelector('#ba-gps'); return i ? i.value : ''; }
        function need() { return regOk(v()) ? null : W.t('baNeedReg'); }
        function dupLine(msg) { var p = el.querySelector('#ba-dup'); if (p) { p.textContent = msg || ''; p.hidden = !msg; } }
        el.addEventListener('input', function () { dupLine(''); paint(el, need(), busy); });
        K.on(el, 'baSave', function (b) {
          if (busy) return;
          if (need()) { K.shake(b.el || primaryOf(el)); return; }
          busy = true; paint(el, null, true); setLabel(el, W.t('baSaving'));
          doSaveGps(ctx, { busId: bus.id, regNo: v() }).then(function (r) {
            if (!r.ok) {
              busy = false; setLabel(el, W.t('baGpsSave')); paint(el, need(), false);
              if (r.why === 'dup') dupLine(W.t('baDup', [String(r.dup.regNo || v())]));
              return;
            }
            toastSaved(W.t('baSaved'));
            h.close();
          }).then(null, function () { busy = false; setLabel(el, W.t('baGpsSave')); paint(el, need(), false); K.toast(W.t('baNotSaved')); });
        });
        paint(el, need(), false);
      }
    };
  }

  /* ===== F2: log service =================================================================================== */

  /* v2 serviceCard: a card at `done`, never `verified`, closed by me and marked closed here, so the other manager's Inbox
     asks for the sign-off ("verifyJob"). The parts text has no field on a card in v2 (its sheet reads the box and drops
     it), so it is kept by appending it to `problem`, which is the one place a card holds free text. */
  function serviceCard(busId, f, who, now) {
    var vendor = text(f.vendor), before = text(f.before), after = text(f.after), bill = text(f.bill);
    var what = text(f.what) || '', parts = text(f.parts);
    var date = text(f.date);
    return {
      id: uid('j-'), busId: String(busId),
      problem: 'Service' + (what || parts ? ' — ' + what + (parts ? (what ? ' (' : '') + 'Parts: ' + parts + (what ? ')' : '') : '') : ''),
      status: 'done', priority: 'low',
      jobDate: date || null,
      closedAt: now, closedBy: who && who.id ? who.id : null,
      _closedHere: who && who.id ? String(who.id) : '1',
      verifiedBy: null, verifiedAt: null,
      assignedTo: who && who.id ? who.id : null, assignees: [],
      labourHours: wholeNum(f.hours),
      odometer: wholeNum(f.odo),
      beforePhotos: !vendor && before ? [before] : [], afterPhotos: !vendor && after ? [after] : [],
      billPhotos: vendor && bill ? [bill] : [],
      partsUsed: [], partRequests: [], coreReturns: [],
      externalVendor: vendor || '', externalCost: null,
      enterAt: null, startAt: null, completeAt: null, outAt: null,
      createdAt: now, updatedAt: now
    };
  }

  /* the first thing missing, in the order the fields appear (UI 4.5); null when the form can be saved.
     `bus` is the row as last read, `st` the photos, `f` the typed fields. */
  function serviceNeed(f, st, bus) {
    var vendor = text(f.vendor);
    if (!text(f.what)) return W.t('baNeedDone');
    if (bus && root.Odo && root.Odo.mayAsk(bus)) {
      var s = String(f.odo == null ? '' : f.odo).replace(/^\s+|\s+$/g, '');
      if (!/^\d+$/.test(s) || !(Number(s) > 0)) return W.t('baNeedOdo');
      var last = reading(bus.odometer);
      if (last !== null && root.Odo.check(last, Number(s), 0)) return W.t('baOdoLow', [group(last)]);
    }
    if (vendor) return st.bill ? null : W.t('baNeedBill');
    if (!st.before) return W.t('baNeedBefore');
    if (!st.after) return W.t('baNeedAfter');
    return null;
  }

  /* Re-read the bus NOW and answer what the reading needs before anything is written: { low: n } when another phone has
     moved the odometer past it, { far: Odo.far(...) } when it is far above the last (asked once), or {}. */
  function checkReading(ctx, busId, km) {
    var D = root.DB, O = root.Odo;
    if (km === null || !O) return Promise.resolve({});
    return Promise.resolve(D.get('buses', busId)).then(function (bus) {
      if (!bus || !O.mayAsk(bus)) return {};
      var last = reading(bus.odometer);
      if (last !== null && O.check(last, km, 0)) return { low: last };
      var far = last !== null ? O.far(last, bus.odometerAt == null ? null : bus.odometerAt, km, ctx.now()) : null;
      return far ? { far: far } : {};
    });
  }

  /* odometer / odometerAt move ONLY when the reading is higher, and a blank reading leaves them where they were
     (v2 stampService: the server writes the same field from the WhatsApp capture) */
  function stampService(ctx, busId, odo, date) {
    var D = root.DB;
    return Promise.resolve(D.get('buses', busId)).then(function (row) {
      if (!row) return null;
      var at = date ? Date.parse(String(date) + 'T00:00:00Z') : NaN;
      row.lastServiceDate = isFinite(at) ? at : ctx.now();
      if (odo !== null) {
        row.lastServiceOdo = odo;
        var had = reading(row.odometer);
        if (had === null || odo > had) { row.odometer = odo; row.odometerAt = ctx.now(); }
      }
      row.updatedAt = ctx.now();
      return ctx.write('buses', row);
    });
  }

  /* The writes, in UX F2's order: each photo marked as this phone's and queued for upload, THEN the card, THEN the bus.
     The card is written closed; a send between the write and the queue would take the close without its photo, which the
     server refuses, so the photos are listed first and the close waits for them. */
  function doSaveService(ctx, o) {
    var f = o.fields, card = serviceCard(o.busId, f, ctx.user, ctx.now());
    var SM = root.Sync, lists = ['beforePhotos', 'afterPhotos', 'billPhotos'], i, j;
    function each(fn) {
      for (i = 0; i < lists.length; i++) for (j = 0; j < card[lists[i]].length; j++) if (/^data:/i.test(card[lists[i]][j])) fn(lists[i], card[lists[i]][j]);
    }
    each(function (l, u) { if (SM && typeof SM.markTaken === 'function') SM.markTaken(card, l, u); });
    each(function (l, u) { if (SM && typeof SM.queuePhoto === 'function') SM.queuePhoto('jobcards', card.id, l, u); });
    return ctx.write('jobcards', card).then(function () {
      return stampService(ctx, o.busId, card.odometer, card.jobDate);
    }).then(function () { return card; });
  }

  function serviceSpec(args, ctx) {
    var K = Kt();
    if (!ctx.can('logService')) return lockedSpec(W.t('baService'));
    var bus = busById(ctx, args && args.busId);
    if (!bus) return goneSpec(W.t('baService'));
    var asks = !!(root.Odo && root.Odo.mayAsk(bus));
    var today = ymd(ctx.now());
    var vendors = distinct(rowsOf(ctx, 'vendors').map(function (x) { return x.name; })
      .concat(rowsOf(ctx, 'jobcards').map(function (j) { return j.externalVendor; }))
      .concat(rowsOf(ctx, 'gatepasses').map(function (g) { return g.vendorName; })), 60);
    var st = { before: '', after: '', bill: '' }, bad = false;
    function photosHtml(asBill) {
      var tk = W.t('kitTakePhoto');
      function cell(label, key) {
        var inp = '<input class="k-vh" type="file" accept="image/*" capture="environment" data-ba-photo="' + key + '">';
        return '<div><p class="fl-lab-t">' + esc(label) + '</p>' + (st[key]
          ? '<label class="ba-ph"><img class="fl-thumb" alt="" src="' + pic(st[key]) + '">' + inp + '</label>'
          : '<label class="fl-add" aria-label="' + esc(tk) + '">' + root.Icon('camera', 22) + inp + '</label>') + '</div>';
      }
      var line = root.Kit.picBad('ba-sv-bad', bad);
      if (asBill) return slotHtml(!!st.bill, st.bill, W.t('baBill'), 'bill') + line;
      return '<div class="fl-thumbs">' + cell(W.t('baBefore'), 'before') + cell(W.t('baAfter'), 'after') + '</div>' + line;
    }
    var body = K.group({
        rows: [K.field({ id: 'ba-sv-date', label: W.t('baDate'), type: 'date', value: today })].concat(asks
          ? [K.field({ id: 'ba-sv-odo', label: W.t('baOdo'), inputmode: 'numeric', unit: 'km'})] : [])
      }) + (asks ? '' : '<p class="sh-fact">' + esc(W.t('baOdoBroken')) + '</p>') +
      K.group({ head: W.t('baDone'), rows: ['<textarea class="me-text" id="ba-sv-what" rows="3" placeholder="' + esc(W.t('baDonePh')) + '"></textarea>'] }) +
      '<datalist id="ba-vendors">' + options(vendors) + '</datalist>' +
      K.group({
        head: W.t('baMore'),
        rows: [
          K.field({ id: 'ba-sv-hours', label: W.t('baHours'), inputmode: 'decimal', unit: 'h' }),
          K.field({ id: 'ba-sv-parts', label: W.t('baParts'), placeholder: W.t('baPartsPh') }),
          K.field({ id: 'ba-sv-vendor', label: W.t('baVendor'), stack: true, list: 'ba-vendors' })
        ]
      }) + '<div class="sh-gap"></div><div id="ba-sv-ph" data-for="here">' + photosHtml(false) + '</div>';
    return {
      name: 'busService', title: W.t('baService'), sub: String(bus.regNo || bus.id), detent: 'large', body: body,
      actions: [primary(W.t('baSaveService'), W.t('baNeedDone'))],
      onOpen: function (h) {
        var el = h.el, busy = false;
        var dateEl = el.querySelector('#ba-sv-date');
        if (dateEl) dateEl.setAttribute('max', today);
        function v(id) { var i = el.querySelector('#' + id); return i ? i.value : ''; }
        function fields() { return { what: v('ba-sv-what'), odo: v('ba-sv-odo'), vendor: v('ba-sv-vendor'), hours: v('ba-sv-hours'), parts: v('ba-sv-parts'), date: v('ba-sv-date') }; }
        function need() { return serviceNeed(fields(), st, busById(ctx, bus.id) || bus); }
        /* the photos are swapped in place when the vendor box fills or empties; the fields above are not drawn again */
        function drawPhotos() {
          var box = el.querySelector('#ba-sv-ph'), want = text(v('ba-sv-vendor')) ? 'bill' : 'here';
          if (box) { box.innerHTML = photosHtml(want === 'bill'); box.setAttribute('data-for', want); }
        }
        function failed() { busy = false; setLabel(el, W.t('baSaveService')); paint(el, need(), false); }
        el.addEventListener('input', function (ev) {
          if (ev.target && ev.target.id === 'ba-sv-vendor') {
            var box = el.querySelector('#ba-sv-ph'), want = text(v('ba-sv-vendor')) ? 'bill' : 'here';
            if (box && box.getAttribute('data-for') !== want) drawPhotos();
          }
          paint(el, need(), busy);
        });
        el.addEventListener('change', function (ev) {
          var t = ev.target, key = t && t.getAttribute ? t.getAttribute('data-ba-photo') : null;
          if (!key || !t.files || !t.files[0]) return;
          shrink(t.files[0], 900).then(function (data) {
            bad = !data;
            if (data) st[key] = data; else t.value = '';
            K.afterPress(function () { drawPhotos(); paint(el, need(), busy); });
          });
        });
        K.on(el, 'baSave', function (b) {
          if (busy) return;
          if (need()) { K.shake(b.el || primaryOf(el)); return; }
          busy = true; paint(el, null, true); setLabel(el, W.t('baSaving'));
          var f = fields(), km = asks ? Number(String(f.odo).replace(/^\s+|\s+$/g, '')) : null;
          var d = f.date && f.date <= today ? f.date : today;
          f.date = d;
          checkReading(ctx, bus.id, km).then(function (c) {
            if (c.low) { failed(); K.toast(W.t('baOdoLow', [group(c.low)])); return null; }
            if (c.far) {
              /* far above the last: asked once, as the job card does (Odo.farText / farWord) */
              return K.dialog({ title: W.t('baOdo'), body: root.Odo.farText(c.far), ok: root.Odo.farWord('odoFarYes'), cancel: root.Odo.farWord('odoFarNo') }).then(function (yes) { if (!yes) { failed(); return null; } return true; });
            }
            return true;
          }).then(function (go) {
            if (!go) return null;
            var vendor = text(f.vendor);
            return doSaveService(ctx, { busId: bus.id, fields: { what: f.what, parts: f.parts, vendor: vendor, hours: f.hours, odo: km, date: d, before: st.before, after: st.after, bill: st.bill } }).then(function () {
              toastSaved(W.t('baServiceSaved'));
              h.close();
            });
          }).then(null, function () { failed(); K.toast(W.t('baNotSaved')); });
        });
        paint(el, need(), false);
      }
    };
  }

  /* ===== F4: pump and place, and the correction ============================================================ */

  /* v2 knownPumps: the pumps of the most recent fills, distinct, as typed (works offline: a datalist from the cache) */
  function knownPumps(fills) {
    var at = function (f) { return f && isNum(f.at) ? f.at : -Infinity; };
    var withPump = (fills || []).filter(function (f) { return live(f) && f.pump; });
    withPump.sort(function (a, b) { return at(b) > at(a) ? 1 : (at(b) < at(a) ? -1 : 0); });
    return distinct(withPump.slice(0, 200).map(function (f) { return f.pump; }), 40);
  }

  /* v2 parseLatLng: a typed "lat, lng", or a map link (?q= ll= daddr= center=, /@lat,lng, !3d..!4d..), in range or not at all */
  function parsePlace(txt) {
    var str = String(txt || ''), i, m;
    var pairs = [/[?&](?:q|ll|daddr|center)=(-?\d{1,3}\.\d+)[,%2C\s]+(-?\d{1,3}\.\d+)/i, /@(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+)/,
                 /!3d(-?\d{1,3}\.\d+)!4d(-?\d{1,3}\.\d+)/, /^\s*(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*$/];
    for (i = 0; i < pairs.length; i++) {
      m = str.match(pairs[i]);
      if (m) {
        var lat = Number(m[1]), lng = Number(m[2]);
        if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat: lat, lng: lng };
      }
    }
    return null;
  }

  /* What a fill form adds to a diesel fill (UI 4.7). The fill gets what v2's writeFill gives it: `pump` and `place` as text
     (place at most 500 characters), and `lat` / `lng` only when a place could be read from the text. The spec's "point"
     is v2's lat/lng pair: a record field v2 does not know is erased by v2's next write of that fill. When the text is
     emptied on a correction, all three are written empty ('' and null), not deleted: the server puts back every field
     an edit leaves out (sync_server.py _merge_stale_fields), so a deleted pump came back on the next sync. */
  function applyFill(rec, x, editing) {
    var pump = spaced(x && x.pump), place = clip(String(x && x.place == null ? '' : x.place).replace(/^\s+|\s+$/g, ''), 500);
    if (pump) rec.pump = pump; else if (editing) rec.pump = '';
    if (place) rec.place = place; else if (editing) { rec.place = ''; rec.lat = null; rec.lng = null; }
    var p = place ? parsePlace(place) : null;
    if (p) { rec.lat = p.lat; rec.lng = p.lng; }
    return rec;
  }

  /* The second group of the fill form: Pump, Where, and "Use my location". Drawn by fleet.js's entrySpec and by fuelEdit
     from the same state, so a redraw of the form keeps what was typed (read() before, html() after). */
  function fillExtra(o) {
    var K = Kt(), st = { pump: spaced(o && o.pump) || '', place: (o && o.place) || '', note: null, busy: false };
    var pumps = (o && o.pumps) || [];
    function noteHtml() {
      if (!st.note) return '<p class="sh-fact" id="ba-note" aria-live="polite"></p>';
      return '<p class="' + (st.note.err ? 'sh-err' : 'sh-fact') + ' ba-note" id="ba-note" aria-live="polite">' + esc(st.note.text) + '</p>';
    }
    function setNote(el, n) {
      st.note = n;
      var p = el && el.querySelector ? el.querySelector('#ba-note') : null;
      if (!p) return;
      p.className = (n && n.err ? 'sh-err' : 'sh-fact') + ' ba-note';
      p.textContent = n ? n.text : '';
    }
    function fmtPlace(p) { return p.lat.toFixed(4) + ', ' + p.lng.toFixed(4); }
    var api = {
      html: function () {
        return '<datalist id="ba-pumps">' + options(pumps) + '</datalist>' +
          K.group({
            rows: [
              K.field({ id: 'ba-pump', label: W.t('baPump'), stack: true, list: 'ba-pumps', placeholder: W.t('baPumpPh'), value: st.pump }),
              K.field({ id: 'ba-place', label: W.t('baWhere'), stack: true, placeholder: W.t('baWherePh'), maxlength: 500, value: st.place })
            ]
          }) +
          '<div class="ba-locate">' + K.button({ kind: 'plain', icon: 'pin', label: st.busy ? W.t('baLocating') : W.t('baLocate'), act: 'baLocate', disabled: st.busy }) + '</div>' + noteHtml();
      },
      read: function (el) {
        var a = el.querySelector('#ba-pump'), b = el.querySelector('#ba-place');
        if (a) st.pump = a.value;
        if (b) st.place = b.value;
      },
      value: function () { return { pump: spaced(st.pump), place: st.place, point: parsePlace(st.place) }; },
      /* the datalist, written over in place when the fills arrive after the form was drawn */
      setPumps: function (el, arr) {
        pumps = arr || [];
        var d = el && el.querySelector ? el.querySelector('#ba-pumps') : null;
        if (d) d.innerHTML = options(pumps);
      },
      wire: function (el, onChange) {
        function changed() { if (typeof onChange === 'function') onChange(); }
        /* the place is read when the box is left, not on every key: "26.9" is not an error while it is being typed. The
           line it adds pushes "Filled to full" down, so it is drawn once the press that left the box is over (kit.js
           afterPress). */
        el.addEventListener('change', function (ev) {
          if (!ev.target || ev.target.id !== 'ba-place') return;
          api.read(el);
          var t = spaced(st.place), p = parsePlace(t);
          K.afterPress(function () { setNote(el, !t ? null : p ? { text: W.t('baPlace', [fmtPlace(p)]) } : { err: true, text: W.t('baNoPlace') }); });
        });
        K.on(el, 'baLocate', function (b) {
          if (st.busy) return;
          var nav = root.navigator, geo = nav && nav.geolocation;
          if (!geo || typeof geo.getCurrentPosition !== 'function') { setNote(el, { err: true, text: W.t('baGeoOff') }); return; }
          st.busy = true;
          var btn = b.el || el.querySelector('[data-act="baLocate"]');
          function idle() {
            st.busy = false;
            var bb = el.querySelector('[data-act="baLocate"]');
            if (bb) { bb.removeAttribute('aria-disabled'); var s = bb.querySelector('span'); if (s) s.textContent = W.t('baLocate'); }
          }
          if (btn) { btn.setAttribute('aria-disabled', 'true'); var sp = btn.querySelector('span'); if (sp) sp.textContent = W.t('baLocating'); }
          geo.getCurrentPosition(function (pos) {
            var lat = Number(pos && pos.coords && pos.coords.latitude), lng = Number(pos && pos.coords && pos.coords.longitude);
            idle();
            if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) { setNote(el, { err: true, text: W.t('baNoPlace') }); return; }
            var box = el.querySelector('#ba-place');
            st.place = lat.toFixed(5) + ', ' + lng.toFixed(5);
            if (box) box.value = st.place;
            setNote(el, { text: W.t('baPlace', [fmtPlace({ lat: lat, lng: lng })]) });
            changed();
          }, function (err) {
            idle();
            setNote(el, { err: true, text: err && err.code === 3 ? W.t('baNoPlace') : W.t('baGeoOff') });
          }, { enableHighAccuracy: true, timeout: 8000 });
        });
      }
    };
    return api;
  }

  /* The highest reading a correction must not go below: other live fills of this bus that are not later than this one.
     (v2 skips the lower-reading check on an edit altogether; UX F4 asks that a lower reading saved meanwhile still blocks, and
     a later fill's higher reading is no reason to refuse a fix to an earlier fill.) Diesel is asked a reading on every bus
     (owner, 7 Dec); an AdBlue fill on a bus marked broken has no floor. */
  function floorFor(bus, fills, rec, kind) {
    if (!bus || (kind === 'def' && root.Odo && root.Odo.mayAsk && !root.Odo.mayAsk(bus))) return null;
    var best = null, i;
    for (i = 0; i < fills.length; i++) {
      var f = fills[i];
      if (!live(f) || String(f.id) === String(rec.id) || f.busId !== rec.busId) continue;
      if (isNum(f.at) && isNum(rec.at) && f.at > rec.at) continue;
      if (reading(f.odometer) !== null && (best === null || f.odometer > best)) best = f.odometer;
    }
    return best;
  }

  /* the latest reading among this bus's other fills that are not later than `rec` -> {km, at, from} or null */
  function lastBefore(bus, fills, rec) {
    if (!bus) return null;
    var best = null, i;
    for (i = 0; i < fills.length; i++) {
      var f = fills[i];
      if (!live(f) || String(f.id) === String(rec.id) || f.busId !== rec.busId || reading(f.odometer) === null) continue;
      if (isNum(f.at) && isNum(rec.at) && f.at > rec.at) continue;
      if (best === null || f.odometer > best.km) best = { km: f.odometer, at: isNum(f.at) ? f.at : null, from: 'fill' };
    }
    return best;
  }

  /* o: { kind, id, vals: {litres, cost, odometer, full}, extra: {pump, place} }  -> { ok, reason? }
     Re-reads the fills and the bus first, so a reading saved meanwhile still blocks (UX section 6). */
  function doEditFill(ctx, o) {
    var D = root.DB, NF = root.NextFleet, kind = o.kind === 'def' ? 'def' : 'fuel';
    return Promise.resolve(ctx.load([kind, 'buses'])).then(function () {
      return Promise.resolve(D.get(kind, o.id));
    }).then(function (rec) {
      if (!rec) throw new Error('gone');
      var bus = busById(ctx, rec.busId), broken = kind === 'def' && !!(bus && root.Odo && root.Odo.mayAsk && !root.Odo.mayAsk(bus));
      var v = { busId: rec.busId, kind: kind, litres: o.vals.litres, cost: o.vals.cost, odometer: o.vals.odometer, noKm: kind === 'fuel' && o.vals.noKm === true };
      var r = NF.validateFill(v, { last: floorFor(bus, rowsOf(ctx, kind), rec, kind), broken: broken, allowLower: o.vals.allowLower === true });
      if (!r.ok) return { ok: false, reason: r.reason };
      rec.litres = r.litres;
      rec.cost = r.cost;
      /* a bus marked broken since this fill was made: the field was not offered, so it was not blank; keep what it holds */
      if (!broken) rec.odometer = r.odo === null ? 0 : r.odo;
      /* What a correction takes away is written as false, '' or null, never deleted: the server puts back every field an
         edit leaves out (sync_server.py _merge_stale_fields), so a tick taken off came back on the next sync, and the
         next correction of a fill whose "Odometer not working" came back saved its reading as 0. */
      rec.odoBelowLast = isNum(r.belowLast) ? r.belowLast : null;
      /* the original app's "Filled to full" is back (owner, 14 Dec), so a fill saved as a part fill by mistake can be put
         right; written true or false as a new fill writes it (fleet.js entrySpec), which v2 reads too (`full === true`) */
      if (kind === 'fuel') { rec.full = o.vals.full !== false; rec.noKm = v.noKm; applyFill(rec, o.extra || {}, true); }
      return ctx.write(kind, rec).then(function () { return { ok: true, rec: rec }; });
    });
  }

  function editSpec(args, ctx) {
    var K = Kt();
    if (!ctx.can('editFuelFill')) return lockedSpec(W.t('baEditFill'));
    var kind = args && args.kind === 'def' ? 'def' : 'fuel', id = args && args.id;
    var r = null;
    rowsOf(ctx, kind).forEach(function (x) { if (String(x.id) === String(id)) r = x; });
    if (!r) return goneSpec(W.t('baEditFill'));
    var bus = busById(ctx, r.busId), reg = bus ? String(bus.regNo || bus.id) : String(r.busId || '');
    var broken = kind === 'def' && !!(bus && root.Odo && root.Odo.mayAsk && !root.Odo.mayAsk(bus));
    /* A fill that holds a reading opens with it, even marked "Odometer not working": that mark was put back over readings
       typed in corrections before 18 Dec (see doEditFill), and v2 keeps it when it saves a reading into such a fill. Drawn
       ticked, the form hid the reading and its next Save wrote 0 over it. Every other screen reads the reading. */
    var form = { busy: false, noKm: kind === 'fuel' && r.noKm === true && reading(r.odometer) === null, full: r.full !== false };
    var fx = kind === 'fuel' ? fillExtra({ pumps: knownPumps(rowsOf(ctx, 'fuel')), pump: r.pump, place: r.place || (isNum(r.lat) && isNum(r.lng) ? r.lat + ', ' + r.lng : '') }) : null;
    var NF = root.NextFleet;
    function num(v) { return isNum(v) ? String(Math.round(v * 100) / 100) : ''; }
    function html() {
      return pendingBadge(kind, r.id) +
        K.group({ rows: [K.row({ title: W.t('n4FlBusField'), right: { text: reg } })] }) +
        '<div class="sh-gap"></div>' +
        '<div class="k-group">' +
        K.field({ id: 'n4-lit', label: W.t('n4FlLitres'), inputmode: 'decimal', value: num(r.litres) }) +
        K.field({ id: 'n4-amt', label: W.t('n4FlAmount'), inputmode: 'decimal', value: num(r.cost) }) +
        (broken || form.noKm ? '' : K.field({ id: 'n4-odo', label: W.t(kind === 'def' ? 'n4FlOdoField' : 'n4FlKmField'), inputmode: 'numeric', value: reading(r.odometer) !== null ? String(r.odometer) : '' })) + '</div>' +
        (!broken && !form.noKm ? '<p class="k-foot" id="n4-lastkm"></p><div id="n4-lowerbox"></div>' : '') +
        (kind === 'fuel' && NF && NF.noKmBox ? NF.noKmBox(form.noKm) : '') +
        (broken ? '<p class="k-foot">' + esc(W.t('n4FlOdoBroken')) + '</p>' : '') +
        (kind === 'fuel' ? '<div class="sh-gap"></div>' + fx.html() : '') +
        (kind === 'fuel' && NF && NF.fullBox ? NF.fullBox(form.full) : '');
    }
    return {
      name: 'fuelEdit', title: W.t('baEditFill'), sub: W.t(kind === 'def' ? 'n4FlAdblue' : 'n4FlDiesel'), detent: 'large', body: html(),
      actions: [primary(W.t('baSaveChange'), '')],
      onOpen: function (h) {
        var el = h.el;
        function v(i) { var n = el.querySelector('#' + i); return n ? n.value : ''; }
        function vals() { return { litres: v('n4-lit'), cost: v('n4-amt'), odometer: v('n4-odo'), noKm: form.noKm, full: form.full, allowLower: !!form.allowLower }; }
        function check() {
          var cur = busById(ctx, r.busId), fills = rowsOf(ctx, kind);
          var vv = { busId: r.busId, kind: kind, litres: v('n4-lit'), cost: v('n4-amt'), odometer: v('n4-odo'), noKm: form.noKm };
          var res = NF.validateFill(vv, { last: floorFor(cur, fills, r, kind), broken: broken });
          /* the reading before this fill, said under the field, and the box that saves one lower than it (owner, 11 Dec) */
          var lk = el.querySelector('#n4-lastkm');
          if (lk && NF.lastKmText) lk.textContent = NF.lastKmText(lastBefore(cur, fills, r), !!cur);
          var lb = el.querySelector('#n4-lowerbox');
          if (lb && NF.lowerBox) {
            if (isNum(res.lower)) { if (form.lowerFor !== res.lower) { form.lowerFor = res.lower; form.allowLower = false; lb.innerHTML = NF.lowerBox(res.lower, false); } }
            else if (!form.allowLower && lb.innerHTML) { lb.innerHTML = ''; form.lowerFor = null; }
          }
          if (form.allowLower && isNum(form.lowerFor)) res = NF.validateFill(vv, { last: floorFor(cur, fills, r, kind), broken: broken, allowLower: true });
          paint(el, res.ok ? null : res.reason, form.busy);
          return res;
        }
        function redraw() {
          var keep = vals();
          form.lowerFor = null; form.allowLower = false;
          if (fx) fx.read(el);
          h.update(html());
          [['n4-lit', 'litres'], ['n4-amt', 'cost'], ['n4-odo', 'odometer']].forEach(function (p) { var n = el.querySelector('#' + p[0]); if (n) n.value = keep[p[1]]; });
          check();
        }
        el.addEventListener('input', check);
        el.addEventListener('change', function (ev) {
          if (ev.target && ev.target.id === 'n4-nokm') { form.noKm = !!ev.target.checked; redraw(); }
          if (ev.target && ev.target.id === 'n4-lowerok') { form.allowLower = !!ev.target.checked; check(); }
          if (ev.target && ev.target.id === 'n4-full') { form.full = !!ev.target.checked; }
        });
        if (fx) fx.wire(el, check);
        K.on(el, 'baSave', function (b) {
          if (form.busy) return;
          if (!check().ok) { K.shake(b.el || primaryOf(el)); return; }
          if (fx) fx.read(el);
          form.busy = true; check(); setLabel(el, W.t('baSaving'));
          doEditFill(ctx, { kind: kind, id: r.id, vals: vals(), extra: fx ? fx.value() : {} }).then(function (res) {
            if (!res.ok) { form.busy = false; setLabel(el, W.t('baSaveChange')); paint(el, res.reason, false); return; }
            toastSaved(W.t('baFixed'));
            h.close();
          }).then(null, function () { form.busy = false; setLabel(el, W.t('baSaveChange')); check(); K.toast(W.t('baNotSaved')); });
        });
        check();
      }
    };
  }

  /* ===== registration ====================================================================================== */

  if (typeof App !== 'undefined') {
    /* The controls each sheet declares (test_next_caps.js reads them). liveMap has a row and no sheet of its own: the
       row's control id is declared on busGps, the one S1 sheet that belongs to the tracker. */
    App.defineSheet('busAdd', addSpec, { addBus: { id: 'bus-add', where: 'sheet:busAdd' } });
    App.defineSheet('busPaper', paperSpec, { addBus: { id: 'bus-paper', where: 'sheet:busPaper' } });
    App.defineSheet('busGps', gpsSpec, { addBus: { id: 'bus-gps', where: 'sheet:busGps' }, liveMap: { id: 'bus-lastseen', where: 'sheet:busGps' } });
    App.defineSheet('busService', serviceSpec, { logService: { id: 'bus-service', where: 'sheet:busService' } });
    App.defineSheet('fuelEdit', editSpec, { editFuelFill: { id: 'fuel-edit', where: 'sheet:fuelEdit' } });

    App.slot('busesTool', { cap: 'addBus', sheet: 'busAdd', title: function () { return W.t('baAddBus'); }, icon: 'plus', order: 10, control: 'bus-add' });
    App.slot('busTop', [
      { cap: 'liveMap', title: lastSeenTitle, icon: 'clock', order: 10, control: 'bus-lastseen' },
      { cap: 'addBus', title: linkGpsTitle, icon: 'pin', sheet: 'busGps', args: function (ctx, bus) { return { busId: bus.id }; }, order: 20, control: 'bus-gps' },
      { cap: 'logService', title: function () { return W.t('baService'); }, icon: 'wrench', sheet: 'busService', args: function (ctx, bus) { return { busId: bus.id }; }, order: 30, control: 'bus-service' }
    ]);
    App.slot('fillActions', {
      cap: 'editFuelFill', title: function () { return W.t('baEditFill'); }, icon: 'fuel', sheet: 'fuelEdit', order: 10, control: 'fuel-edit',
      args: function (ctx, rec) { return { kind: rec.kind, id: rec.id }; }
    });
    App.slot('counterMore', { cap: 'addFuel', title: function () { return W.t('baLogDiesel'); }, icon: 'fuel', sheet: 'fuelEntry', order: 10, control: 'counter-diesel' });
  }

  var api = {
    normReg: normReg, lastSeen: lastSeen, seenText: seenText,
    busRecord: busRecord, findDup: findDup, doAddBus: doAddBus,
    paperDocsSaved: paperDocsSaved, paperDocsRemoved: paperDocsRemoved, paperInForce: paperInForce, doSavePaper: doSavePaper, doRemovePaper: doRemovePaper,
    doSaveGps: doSaveGps,
    serviceCard: serviceCard, serviceNeed: serviceNeed, checkReading: checkReading, doSaveService: doSaveService,
    knownPumps: knownPumps, parsePlace: parsePlace, applyFill: applyFill, fillExtra: fillExtra, floorFor: floorFor, doEditFill: doEditFill,
    lockedSpec: lockedSpec, goneSpec: goneSpec, pendingBadge: pendingBadge,
    sheets: { busAdd: addSpec, busPaper: paperSpec, busGps: gpsSpec, busService: serviceSpec, fuelEdit: editSpec }
  };
  /* ===== R4: correct the odometer (small rules) ============================================================ */

  /* The highest reading wins everywhere, so one typed with a digit too many stays for good. The owner writes the right one.
     `odoFix` names the readings it replaces: the server refuses it when the bus's has moved meanwhile, and does not take
     the wrong one back from a phone that still holds it. Fills and job cards keep their readings, each put right on its
     own page. */
  W.register({
    baOdoFix: { en: 'Correct the odometer', hi: 'मीटर की रीडिंग ठीक करें' },
    adPl_odoFix: { en: 'Correct the odometer', hi: 'मीटर की रीडिंग ठीक करें' },
    baOdoNow: { en: 'Written now', hi: 'अभी दर्ज' },
    baOdoRight: { en: 'Right reading, km', hi: 'सही रीडिंग, किमी' },
    baOdoSvc: { en: 'Reading at the last service, km', hi: 'पिछली सर्विस की रीडिंग, किमी' },
    baOdoLower: { en: 'Type a reading lower than {0} km.', hi: '{0} किमी से कम रीडिंग लिखिए।' },
    baOdoSvcHigh: { en: 'The last service cannot be above the right reading.', hi: 'पिछली सर्विस सही रीडिंग से ऊपर नहीं हो सकती।' },
    baOdoSvcWhy: { en: 'The last service is written at {0} km, which is higher. The next one is counted from it.', hi: 'पिछली सर्विस {0} किमी पर दर्ज है, जो ज़्यादा है। अगली सर्विस उसी से गिनी जाती है।' },
    baOdoHigher: { en: 'Also higher; each is corrected on its own page', hi: 'ये भी ऊपर हैं; हर एक उसी के पन्ने पर ठीक होता है' },
    baOdoSave: { en: 'Save the reading', hi: 'रीडिंग दर्ज करें' },
    baOdoAsk: { en: 'Correct it to {0} km?', hi: '{0} किमी लिखें?' },
    baOdoAskMsg: { en: '{0} had {1} km. Fills and job cards are not changed.', hi: '{0} पर {1} किमी दर्ज था। डीज़ल और जॉब कार्ड नहीं बदलते।' },
    baOdoSaved: { en: 'Reading corrected', hi: 'रीडिंग ठीक हुई' },
    baOdoMoved: { en: 'The reading changed while this was open. Look again.', hi: 'यह खुला था तब रीडिंग बदल गई। फिर देखिए।' }
  });

  /* a reading as it is typed: digits, with or without the commas it is shown with */
  function kmOf(s) { var t = String(s == null ? '' : s).replace(/[,\s]/g, ''); return /^\d+$/.test(t) && Number(t) > 0 ? Number(t) : null; }

  /* What the sheet asks for, and what stops it: `was` and `svc` are the bus's reading and its last service's, `right` and
     `service` are what is typed. The second is asked only when the last service is written above the right reading. */
  function odoFixAsk(was, svc, right, service) {
    var v = kmOf(right), s = kmOf(service), asks;
    if (v === null || !(v < was)) return { v: null, asks: false, service: null, need: W.t('baOdoLower', [group(was)]) };
    asks = svc !== null && svc > v;
    return { v: v, asks: asks, service: asks ? s : null, need: !asks ? null : (s === null ? W.t('baNeedOdo') : (s > v ? W.t('baOdoSvcHigh') : null)) };
  }

  /* The newest five diesel fills, AdBlue fills and job cards of this bus whose reading is above `v`. */
  function higherReadings(ctx, busId, v) {
    var out = [];
    [['fuel', 'n4FlDiesel'], ['def', 'n4FlAdblue'], ['jobcards', 'ctJobCard']].forEach(function (k) {
      rowsOf(ctx, k[0]).forEach(function (r) {
        if (String(r.busId) !== String(busId) || !(reading(r.odometer) > v)) return;
        var at = isNum(r.at) ? r.at : (isNum(r.createdAt) ? r.createdAt : (isNum(r.enterAt) ? r.enterAt : null));
        out.push({ at: at, km: r.odometer, word: k[1] });
      });
    });
    return out.sort(function (a, b) { return (b.at || 0) - (a.at || 0); }).slice(0, 5);
  }

  /* o: { busId, was, svc, odometer, service }, `service` null when it was not asked. The bus is read again: when either
     reading is not the one the sheet showed, nothing is written. */
  function doOdoFix(ctx, o) {
    return Promise.resolve(root.DB.get('buses', o.busId)).then(function (bus) {
      if (!live(bus) || reading(bus.odometer) !== o.was || reading(bus.lastServiceOdo) !== o.svc) return { ok: false, why: 'moved' };
      var now = ctx.now();
      bus.odometer = o.odometer;
      bus.odometerAt = now;
      if (o.service !== null) bus.lastServiceOdo = o.service;
      bus.odoFix = { was: o.was, svcWas: o.service !== null ? o.svc : null, at: now };
      bus.updatedAt = now;
      return ctx.write('buses', bus).then(function () { return { ok: true }; });
    });
  }

  function odoFixBody(ctx, bus) {
    var K = Kt(), was = reading(bus.odometer), svc = reading(bus.lastServiceOdo);
    return pendingBadge('buses', bus.id) +
      K.group({ rows: [K.row({ title: W.t('baOdoNow'), sub: isNum(bus.odometerAt) ? K.day(bus.odometerAt) : '', right: { text: W.t('n4FlTripKm', [group(was)]) } })] }) +
      '<div class="sh-gap"></div>' + K.group({ rows: [K.field({ id: 'ba-odo-right', label: W.t('baOdoRight'), stack: true, inputmode: 'numeric' })] }) +
      '<div id="ba-odo-svc" hidden>' + (svc === null ? '' : '<p class="sh-fact">' + esc(W.t('baOdoSvcWhy', [group(svc)])) + '</p>') +
      '<div class="sh-gap"></div>' + K.group({ rows: [K.field({ id: 'ba-odo-service', label: W.t('baOdoSvc'), stack: true, inputmode: 'numeric' })] }) + '</div>' +
      '<div id="ba-odo-higher"></div>';
  }

  function odoFixSpec(args, ctx) {
    var K = Kt(), title = W.t('baOdoFix');
    if (!ctx.can('correctOdometer')) return lockedSpec(title);
    var bus = busById(ctx, args && args.busId);
    if (!bus || reading(bus.odometer) === null) return goneSpec(title);
    return {
      name: 'odoFix', title: title, sub: String(bus.regNo || bus.id), detent: 'large', body: odoFixBody(ctx, bus),
      actions: [primary(W.t('baOdoSave'), W.t('baOdoLower', [group(bus.odometer)]))],
      onOpen: function (h) {
        var el = h.el, busy = false, loading = true, own = false;      // own: the service reading has been typed by hand
        function box(id) { return el.querySelector('#' + id); }
        function val(id) { var i = box(id); return i ? i.value : ''; }
        function state() { return odoFixAsk(reading(bus.odometer), reading(bus.lastServiceOdo), val('ba-odo-right'), val('ba-odo-service')); }
        function draw() {
          var st = state(), wrap = box('ba-odo-svc'), more = box('ba-odo-higher'), found, html = '';
          var wait = loading ? W.t('kitLoading') : (ctx.arriving ? ctx.arriving(draw) : '');
          if (wrap) wrap.hidden = !st.asks;
          if (st.asks && !own && box('ba-odo-service')) { box('ba-odo-service').value = String(st.v); st = state(); }
          if (wait) html = '<div class="sh-gap"></div>' + K.group({ rows: [K.row({ title: { html: '<span class="k-muted">' + esc(wait) + '</span>' } })] });
          else if (st.v !== null) {
            found = higherReadings(ctx, bus.id, st.v);
            if (found.length) html = K.group({ head: W.t('baOdoHigher'), rows: found.map(function (f) {
              return K.row({ title: W.t(f.word), sub: f.at === null ? '' : K.day(f.at), right: { text: W.t('n4FlTripKm', [group(f.km)]) } });
            }) });
          }
          if (more) K.renew(more, html);
          paint(el, st.need, busy);
        }
        function stop(word) { busy = false; setLabel(el, W.t('baOdoSave')); paint(el, state().need, false); if (word) K.toast(W.t(word)); }
        function moved() {
          return Promise.resolve(ctx.load(['buses'])).then(function () {
            K.toast(W.t('baOdoMoved'));
            bus = busById(ctx, bus.id);
            if (!bus || reading(bus.odometer) === null) { h.close(); return; }
            own = false;
            h.update(odoFixBody(ctx, bus));
            h.dirty(false);
            stop();
            draw();
          });
        }
        el.addEventListener('input', function (ev) {
          if (ev.target && ev.target.id === 'ba-odo-service') own = true;
          draw();
        });
        K.on(el, 'baSave', function (b) {
          if (busy) return;
          var st = state(), was = reading(bus.odometer), svc = reading(bus.lastServiceOdo);
          if (st.need) { K.shake(b.el || primaryOf(el)); return; }
          busy = true; paint(el, null, true);
          K.dialog({ title: W.t('baOdoAsk', [group(st.v)]), body: W.t('baOdoAskMsg', [String(bus.regNo || bus.id), group(was)]), ok: W.t('baOdoSave') }).then(function (yes) {
            if (!yes) { stop(); return null; }
            setLabel(el, W.t('baSaving'));
            return doOdoFix(ctx, { busId: bus.id, was: was, svc: svc, odometer: st.v, service: st.service }).then(function (r) {
              if (!r.ok) return moved();
              K.toast(W.t(offline() ? 'shSavedPhone' : 'baOdoSaved'));
              h.close();
            });
          }).then(null, function () { stop('shNotSaved'); });
        });
        Promise.resolve(ctx.load(['fuel', 'def', 'jobcards'])).then(null, function () {}).then(function () { loading = false; K.afterPress(draw); });
        draw();
      }
    };
  }

  if (typeof App !== 'undefined') {
    App.defineSheet('odoFix', odoFixSpec, { correctOdometer: { id: 'bus-odofix', where: 'sheet:odoFix' } });
    App.slot('busFoot', {
      cap: 'correctOdometer', icon: 'wrench', sheet: 'odoFix', order: 10, control: 'bus-odofix',
      title: function (ctx, bus) { return bus && reading(bus.odometer) !== null ? W.t('baOdoFix') : null; },
      args: function (ctx, bus) { return { busId: bus.id }; }
    });
  }
  api.odoFixAsk = odoFixAsk;
  api.higherReadings = higherReadings;
  api.doOdoFix = doOdoFix;
  api.sheets.odoFix = odoFixSpec;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.NextBusAdmin = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
