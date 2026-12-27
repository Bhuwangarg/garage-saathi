/* Saathi Next -- garage setup. Plain script, ES5; global NextSetup. Styles: none of its own (sheets.css has sh-fact and sh-err).
 * Words: prefix gs. Test: test_next_s10.js (node, no browser). Spec: saathi-next-owner-yes-ui.md 6.1 (and 2.2 for the time
 * field), ux G1. Slice S10 of saathi-next-owner-yes.
 *
 * WHAT IS HERE: the sheet `garageSetup` (owner, supervisor), the one place the garage's own record is written: the names,
 * where the garage is (the attendance geofence), the radius, the late time, the labour rate and the late penalty.
 * It writes `meta` key `garage` and nothing else.
 *
 * THE RECORD IS RE-READ AND ONLY WHAT THE SHEET DREW IS CHANGED (v2 setupRecord, ported). The garage row also carries
 * fields this sheet does not draw (and that other slices read); a save that rebuilt the row from the form would delete
 * them. The location moves only when a fix was taken in THIS sheet (`at`), never because the form was saved.
 *
 * A `_redacted` COPY IS NEVER WRITTEN. The server sends a copy without its money fields to a role that may not read
 * them; saving over it would send the gaps back as if they were values (the server refuses it). That copy gets rows of
 * information and no footer.
 *
 * "START FRESH" IS NOT HERE and must not come back: v1's button on this sheet wiped every store on the device and set a
 * known PIN in local storage (ux section 5).
 *
 * THE FIX MUST BE GOOD. A position worse than 100 m is not taken (D7): the geofence would be wrong by more than its own
 * radius, and a guard-gate attendance rule would then mark people late at the wrong place. */
var NextSetup = (function (root) {
  'use strict';

  W.register({
    gsTitle: { en: 'Garage setup', hi: 'गैराज सेटअप' },
    gsBiz: { en: 'Business name', hi: 'कारोबार का नाम' },
    gsName: { en: 'Garage name', hi: 'गैराज का नाम' },
    gsLoc: { en: 'Garage location', hi: 'गैराज की जगह' },
    gsLocRow: { en: 'Location', hi: 'जगह' },
    gsSet: { en: 'Set', hi: 'तय है' },
    gsNotSet: { en: 'Not set', hi: 'तय नहीं' },
    gsRadius: { en: 'Geofence radius', hi: 'हाज़िरी का दायरा' },
    gsHere: { en: 'Use my location here', hi: 'यहीं की जगह लें' },
    gsAttend: { en: 'Attendance', hi: 'हाज़िरी' },
    gsLate: { en: 'Late after', hi: 'इसके बाद देर' },
    gsLabour: { en: 'Labour', hi: 'मज़दूरी' },
    gsRate: { en: 'Labour rate', hi: 'मज़दूरी दर' },
    gsPenalty: { en: 'Late penalty', hi: 'देरी का जुर्माना' },
    gsPerLate: { en: '₹ per late', hi: 'हर देरी पर ₹' },
    gsFree: { en: 'Free lates a month', hi: 'महीने में माफ़ देरी' },
    gsCap: { en: 'Monthly cap', hi: 'महीने की सीमा' },
    gsSave: { en: 'Save the setup', hi: 'सेटअप सहेजें' },
    gsNeedRadius: { en: 'Type a radius above 0', hi: '0 से ज़्यादा दायरा लिखें' },
    gsNeedLate: { en: 'Type the late time as HH:MM, like 09:30', hi: 'देर का समय HH:MM में लिखें, जैसे 09:30' },
    gsNeedRate: { en: 'Type a labour rate above 0', hi: '0 से ज़्यादा मज़दूरी दर लिखें' },
    gsSaved: { en: 'Setup saved', hi: 'सेटअप सहेजा गया' },
    gsAccuracy: { en: 'Only accurate to {0} m. Step into the open yard and try again.', hi: 'सिर्फ़ {0} m तक सही। खुले आँगन में जाकर फिर कोशिश करें।' },
    gsRefused: { en: 'The server did not accept this. Ask the owner.', hi: 'सर्वर ने इसे नहीं माना। मालिक से पूछें।' },
    gsNotOnCopy: { en: "Not on this phone's copy", hi: 'इस फ़ोन की कॉपी में नहीं' },
    /* not in the UI copy table: the words of the place line (ui 2.1), the same shape the fill form uses (draft Hindi) */
    gsFinding: { en: 'Finding you', hi: 'आपकी जगह ढूँढ रहे हैं' },
    gsPlaceRead: { en: 'Place read: {0}, {1} · within {2} m', hi: 'जगह मिली: {0}, {1} · {2} m के भीतर' },
    gsLocOff: { en: 'Location is off on this phone', hi: 'इस फ़ोन पर लोकेशन बंद है' },
    gsNoFind: { en: 'Could not find you. Try again outside.', hi: 'आपकी जगह नहीं मिली। बाहर जाकर फिर कोशिश करें।' },
    gsLoading: { en: 'Could not read the setup', hi: 'सेटअप पढ़ा नहीं गया' }
  });

  /* ===== The pure rules ===================================================================================== */

  var MAX_ACCURACY_M = 100;
  var TIME_OK = /^([01]\d|2[0-3]):[0-5]\d$/;

  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function trim(s) { return String(s == null ? '' : s).replace(/^\s+|\s+$/g, ''); }
  function esc(s) { return root.Kit.esc(s); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  /* ui 2.2: "630" or "0630" is 06:30 and "6:30" is 06:30. A value that would still not be a time after this is left
     exactly as typed, so the hint can name what was typed. */
  function normTime(s) {
    var v = trim(s), m = /^(\d{1,2}):(\d{2})$/.exec(v) || /^(\d{1,2})(\d{2})$/.exec(v);
    if (!m) return v;
    var c = pad2(Number(m[1])) + ':' + m[2];
    return TIME_OK.test(c) ? c : v;
  }

  /* v2 setupNeed, with the late time held to ui 2.2's HH:MM. -> a word id, or null when the form can be saved */
  function setupNeed(v) {
    if (!(Number(v.radiusM) > 0)) return 'gsNeedRadius';
    if (!TIME_OK.test(normTime(v.lateCutoff))) return 'gsNeedLate';
    if (!(Number(v.labourRate) > 0)) return 'gsNeedRate';
    return null;
  }

  /* v2 setupRecord: every field of the row as it stands, then only the drawn ones changed. `at` is a fix taken in this
     sheet ({lat, lng}) or null, and only a fix moves the location. */
  function setupRecord(cur, v, at) {
    var g = {}, k;
    for (k in (cur || {})) if (has(cur, k)) g[k] = cur[k];
    g.key = 'garage';
    g.name = trim(v.name) || g.name || '';
    g.biz = trim(v.biz) || g.biz || g.name;
    if (at) { g.lat = at.lat; g.lng = at.lng; g.locSet = true; }
    g.radiusM = Number(v.radiusM);
    g.lateCutoff = normTime(v.lateCutoff);
    g.labourRate = Number(v.labourRate);
    g.latePenalty = Number(v.latePenalty) || 0;
    g.lateGraceDays = Number(v.lateGraceDays) || 0;
    g.latePenaltyCap = Number(v.latePenaltyCap) || 0;
    return g;
  }

  function locIsSet(g) { return !!g && g.locSet === true && typeof g.lat === 'number' && typeof g.lng === 'number'; }

  /* a fix is taken only when its accuracy is known and no worse than 100 m (D7) */
  function fixOk(acc) { return typeof acc === 'number' && isFinite(acc) && acc <= MAX_ACCURACY_M; }

  /* ===== Drawing ============================================================================================ */

  function offline() { return typeof navigator !== 'undefined' && navigator.onLine === false; }

  function mutedRight(text) { return { html: '<span class="k-muted">' + esc(text) + '</span>' }; }

  function lockedSpec() {
    return { name: 'garageSetup', title: W.t('gsTitle'), detent: 'large', body: root.Kit.empty({ icon: 'lock', title: W.t('shNoOpen'), sub: W.t('shAsk') }) };
  }

  function offlineBody() {
    var K = root.Kit;
    return K.group({ rows: [K.row({ icon: { name: 'cloud-off', tone: 'grey' }, title: W.t('shOffline') })] });
  }

  function locRow(set) {
    return root.Kit.row({ icon: { name: 'pin', tone: 'grey' }, title: W.t('gsLocRow'), right: { text: set ? W.t('gsSet') : W.t('gsNotSet'), tone: set ? 'green' : 'amber' }, control: 'setup-loc' });
  }

  /* ctx and oldN (how many old claims are on this device) are the sheet's own, for the old-claims row; a caller with neither draws no
     such row, which is what the tests of the form alone get */
  function formBody(g, ctx, oldN) {
    var K = root.Kit;
    var set = locIsSet(g);
    return K.group({ rows: [
      K.field({ id: 'gs-biz', label: W.t('gsBiz'), stack: true, maxlength: 80, value: g.biz || g.name || '' }),
      K.field({ id: 'gs-name', label: W.t('gsName'), stack: true, maxlength: 80, value: g.name || '' })
    ] }) +
    K.group({ head: W.t('gsLoc'), rows: [
      locRow(set),
      K.field({ id: 'gs-radius', label: W.t('gsRadius'), inputmode: 'numeric', unit: 'm', value: g.radiusM == null ? 200 : g.radiusM })
    ] }) +
    K.button({ kind: 'plain', icon: 'pin', label: W.t('gsHere'), act: 'gsHere' }) +
    '<p class="sh-fact" id="gs-place" role="status" aria-live="polite" hidden></p>' +
    K.group({ head: W.t('gsAttend'), rows: [
      K.field({ id: 'gs-late', label: W.t('gsLate'), inputmode: 'numeric', maxlength: 5, placeholder: '06:30', value: g.lateCutoff || '09:30' })
    ] }) +
    K.group({ head: W.t('gsLabour'), rows: [
      K.field({ id: 'gs-rate', label: W.t('gsRate'), inputmode: 'numeric', unit: '₹/hr', value: g.labourRate == null ? '' : g.labourRate })
    ] }) +
    K.group({ head: W.t('gsPenalty'), rows: [
      K.field({ id: 'gs-pen', label: W.t('gsPerLate'), inputmode: 'numeric', unit: '₹', value: g.latePenalty || 0 }),
      K.field({ id: 'gs-free', label: W.t('gsFree'), inputmode: 'numeric', value: g.lateGraceDays || 0 }),
      K.field({ id: 'gs-cap', label: W.t('gsCap'), inputmode: 'numeric', unit: '₹', value: g.latePenaltyCap || 0 })
    ] }) +
    insurersRow(g) +
    oldClaimsRow(ctx, oldN) +
    '<p class="sh-err" id="gs-saveerr" role="alert" hidden></p>';
  }

  /* spec 4.16: one row "Insurers", sub the number of them, above the Save button. The number is the rule module's count of the row as it
     stands (ClaimRules.insurersOf); without the module there is no number, never a 0. */
  function insurersRow(g) {
    var K = root.Kit, C = root.ClaimRules;
    /* the word is insurers.js's (this file's words keep their own prefixes, test_next_s10.js 7); a page without that file draws no row */
    if (!W.all().meIns) return '';
    var o = { act: 'gsInsurers', title: W.t('meIns'), chevron: true };
    if (C && typeof C.insurersOf === 'function') o.sub = String(C.insurersOf(g).length);
    return K.group({ rows: [K.row(o)] });
  }

  /* old-claims-in-app-ui.md 2.2: one row under Insurers, the owner's alone, the door to the sheet that brings the old tracker's claims in.
     The sub says what the device holds: before any old claim is here, what the sheet is for; after, how many came in. The words are
     oldclaims.js's (this file registers none), so a page without that file draws no row. */
  function oldClaimsRow(ctx, oldN) {
    var K = root.Kit, I = root.InsureWords;
    if (!ctx || !W.all().ocRow || !ctx.can('importOldClaims')) return '';
    var n = Number(oldN) > 0 ? Number(oldN) : 0;
    var sub = n > 0 ? (I && I.say ? I.say('ocRowSubDone', { n: n }, n) : W.t('ocRowSubDone', { n: n })) : W.t('ocRowSub');
    return K.group({ rows: [K.row({ act: 'gsOldClaims', control: 'setup-old-claims', icon: { name: 'doc', tone: 'grey' }, title: W.t('ocRow'), sub: sub, chevron: true })] });
  }

  /* the copy the server sent without its money fields: information rows only */
  function redactedBody(g) {
    var K = root.Kit;
    function val(k, fmtv) {
      var v = g[k];
      if (v === undefined || v === null || v === '') return mutedRight(W.t('gsNotOnCopy'));
      return fmtv ? fmtv(v) : String(v);
    }
    var locRight = g.locSet === undefined ? mutedRight(W.t('gsNotOnCopy')) : { text: locIsSet(g) ? W.t('gsSet') : W.t('gsNotSet'), tone: locIsSet(g) ? 'green' : 'amber' };
    return K.group({ rows: [
      K.row({ title: W.t('gsBiz'), right: val('biz') }),
      K.row({ title: W.t('gsName'), right: val('name') }),
      K.row({ icon: { name: 'pin', tone: 'grey' }, title: W.t('gsLocRow'), right: locRight }),
      K.row({ title: W.t('gsRadius'), right: val('radiusM', function (v) { return v + ' m'; }) }),
      K.row({ title: W.t('gsLate'), right: val('lateCutoff') })
    ] });
  }

  function footerHtml() { return root.Kit.button({ label: W.t('gsSave'), act: 'gsSave', disabled: true, hint: '' }); }

  function setFooter(h, html) {
    var a = h.el.querySelector('.k-sheet-act');
    if (!a) return;
    a.innerHTML = html;
    a.style.display = html ? '' : 'none';
  }

  /* ===== The sheet ========================================================================================== */

  function spec(args, ctx) {
    if (!ctx.can('garageSetup')) return lockedSpec();
    var K = root.Kit;
    return {
      name: 'garageSetup', title: W.t('gsTitle'), detent: 'large',
      body: offline() ? offlineBody() : K.skeleton(3),
      actions: [''],
      onClose: function () { if (cleanup) cleanup(); },
      onOpen: function (h) { wire(h, ctx); }
    };
  }
  var cleanup = null;

  function wire(h, ctx) {
    var K = root.Kit, el = h.el, D = root.DB;
    var g = null, at = null, busy = false, mode = 'load', closed = false, finding = false, oldN = 0;

    function q(sel) { return el.querySelector(sel); }
    function val(id) { var i = q('#' + id); return i ? i.value : ''; }
    function vals() {
      return { biz: val('gs-biz'), name: val('gs-name'), radiusM: val('gs-radius'), lateCutoff: val('gs-late'), labourRate: val('gs-rate'),
        latePenalty: val('gs-pen'), lateGraceDays: val('gs-free'), latePenaltyCap: val('gs-cap') };
    }
    function primary() { return q('.k-sheet-act [data-act="gsSave"]'); }
    function paint() {
      var b = primary(), hint = q('.k-sheet-act .k-hint');
      if (mode !== 'form' || !b) return;
      var need = setupNeed(vals());
      b.setAttribute('aria-disabled', need || busy ? 'true' : 'false');
      if (hint) hint.textContent = busy || !need ? '' : W.t(need);
    }
    function setLabel(text) { var s = q('.k-sheet-act [data-act="gsSave"] span'); if (s) s.textContent = text; }
    function line(id, text, kind) {
      var p = q('#' + id);
      if (!p) return;
      p.textContent = text || '';
      p.hidden = !text;
      if (kind) p.className = kind;
    }

    function draw() {
      if (closed) return;
      if (offline()) { mode = 'offline'; h.update(offlineBody()); setFooter(h, ''); return; }
      if (g === null) { mode = 'load'; h.update(K.skeleton(3)); setFooter(h, ''); return; }
      if (g === false) { mode = 'fail'; h.update(K.group({ rows: [K.row({ icon: { name: 'warning', tone: 'red' }, title: W.t('shCouldNot', [W.t('gsTitle')]) })] })); setFooter(h, ''); return; }
      if (g._redacted) { mode = 'redacted'; h.update(redactedBody(g)); setFooter(h, ''); return; }
      mode = 'form';
      h.update(formBody(g, ctx, oldN));
      setFooter(h, footerHtml());
      paint();
    }

    /* the one read: the row as it stands now, not the cache (a second person may have saved a minute ago). No row while
       the first copy of the data is arriving (app.js ctx.arriving) is one that is not here yet: a form of blanks would
       say that nothing has ever been set. */
    function read() {
      if (offline()) { draw(); return; }
      Promise.resolve(D.get('meta', 'garage')).then(function (row) {
        if (!row && ctx.arriving && ctx.arriving(read)) return;
        g = row || { key: 'garage' };
        return oldClaimsHere().then(function (n) { oldN = n; draw(); });
      }, function () { g = false; draw(); });
    }

    /* how many old claims (ids cl-old-) this device holds, for the old-claims row's sub. Not drawn for a login that may not bring them in,
       and a store that cannot be read is no count, never a failed setup. */
    function oldClaimsHere() {
      var C = root.ClaimRules;
      if (!ctx.can('importOldClaims') || !C || !C.OLD_PREFIX) return Promise.resolve(0);
      return Promise.resolve(typeof D._rawAll === 'function' ? D._rawAll('claims') : ctx.rows('claims')).then(function (rows) {
        var n = 0, i;
        for (i = 0; i < (rows || []).length; i++) if (rows[i] && !rows[i]._deleted && C.isOld(rows[i])) n++;
        return n;
      }, function () { return 0; });
    }

    /* The form stands as it is when the signal goes and when it comes back: nothing in it depends on it, and drawing it
       again out of the stored row took away what had been typed. */
    var onOnline = function () { if (mode === 'offline') read(); else if (mode !== 'form') draw(); };
    var onOffline = function () { if (mode !== 'form') draw(); };
    if (root.addEventListener) { root.addEventListener('online', onOnline); root.addEventListener('offline', onOffline); }
    cleanup = function () {
      closed = true;
      if (root.removeEventListener) { root.removeEventListener('online', onOnline); root.removeEventListener('offline', onOffline); }
      cleanup = null;
    };

    el.addEventListener('input', function () { line('gs-saveerr', ''); paint(); });
    /* ui 2.2: the late time is made HH:MM when the field is left, never while it is typed in */
    el.addEventListener('focusout', function (ev) {
      var t = ev && ev.target;
      if (t && t.id === 'gs-late') { t.value = normTime(t.value); paint(); }
    });

    K.on(el, 'gsInsurers', function (b) { App.swap(h, 'insurers', {}, { el: b }); });
    K.on(el, 'gsOldClaims', function (b) { App.swap(h, 'oldClaims', {}, { el: b }); });

    K.on(el, 'gsHere', function (b) {
      if (finding) return;
      var geo = typeof navigator !== 'undefined' ? navigator.geolocation : null;
      if (!geo || !geo.getCurrentPosition) { line('gs-place', W.t('gsLocOff'), 'sh-err'); return; }
      finding = true;
      b.setAttribute('aria-disabled', 'true');
      var lab = b.querySelector('span');
      if (lab) lab.textContent = W.t('gsFinding');
      function done() {
        finding = false;
        if (closed) return;
        b.removeAttribute('aria-disabled');
        if (lab) lab.textContent = W.t('gsHere');
      }
      geo.getCurrentPosition(function (p) {
        done();
        if (closed || !p || !p.coords) return;
        var c = p.coords, acc = Number(c.accuracy);
        if (!fixOk(acc)) { line('gs-place', W.t('gsAccuracy', [isFinite(acc) ? Math.round(acc) : '?']), 'sh-err'); return; }
        at = { lat: Number(c.latitude), lng: Number(c.longitude) };
        line('gs-place', W.t('gsPlaceRead', [at.lat.toFixed(5), at.lng.toFixed(5), Math.round(acc)]), 'sh-fact');
        var r = q('[data-control="setup-loc"] .k-row-r');
        if (r) { r.textContent = W.t('gsSet'); r.className = 'k-row-r k-tone-green'; }
      }, function (e) {
        done();
        if (closed) return;
        line('gs-place', W.t(e && e.code === 1 ? 'gsLocOff' : 'gsNoFind'), 'sh-err');
      }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
    });

    K.on(el, 'gsSave', function (b) {
      if (busy || mode !== 'form' || !ctx.can('garageSetup')) return;
      if (offline()) { K.toast(W.t('shOffline')); return; }
      var v = vals();
      if (setupNeed(v)) { K.shake(b); return; }
      busy = true; paint(); setLabel(W.t('shSaving'));
      function fail() {
        busy = false; setLabel(W.t('gsSave')); paint();
        K.toast(W.t('shNotSaved'));
        line('gs-saveerr', W.t('gsRefused'));
      }
      /* re-read, change only the drawn fields, write the whole row back */
      Promise.resolve(D.get('meta', 'garage')).then(function (cur) {
        if (cur && cur._redacted) throw new Error('a copy without its money fields');
        return ctx.write('meta', setupRecord(cur || { key: 'garage' }, v, at));
      }).then(function () {
        K.toast(W.t('gsSaved'));
        h.close();
      }, function () { if (!closed) fail(); });
    });

    draw();
    if (!offline()) read();
  }

  if (typeof App !== 'undefined' && App.defineSheet) {
    App.defineSheet('garageSetup', spec, { garageSetup: { id: 'setup-save', where: 'sheet:garageSetup' } });
  }

  var api = { formBody: formBody, redactedBody: redactedBody, setupNeed: setupNeed, setupRecord: setupRecord, normTime: normTime, fixOk: fixOk, locIsSet: locIsSet, spec: spec, MAX_ACCURACY_M: MAX_ACCURACY_M };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
