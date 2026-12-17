/* Saathi Next -- the Profile sheet, and the attendance every role shares. Plain script, ES5; globals Profile and,
 * through App.defineSheet, the sheets `profile`, `pfCheck` (the selfie sheet) and `pfRefused`.
 * Spec: saathi-next-ui.md 7.2 (Profile) and 7.8 (the check-in the driver's Me shares), ux.md principle 3 ("You, not
 * a menu") and Sign-in D. Test: test_next_frame.js.
 *
 * Opened by the avatar every home header carries (the frame wires data-act="profile"). Attendance, language, the
 * owner's few extras, what has not been sent, sign out.
 *
 * RULES FROM v2, re-implemented (no v2/ui or v2/screens file is loaded):
 *   - Check in / check out, and its record: v2/screens/me.js checkSheet(), saveCheck(), geo(), metres(), isLate().
 *     The selfie comes first (no photo, no record -- attendance is unverifiable without proof of who came), the
 *     location may fail and the record is saved anyway, marked (`flagged`), after asking. Same store, same fields.
 *   - Whether the person is in: v2/screens/me.js checkedIn() -- the newest of THEIR records dated today says in.
 *   - The photo is made small first, as v2/ui/photos.js shrinkPhoto() does (900 px, JPEG), then uploaded; the data
 *     URL stands if the upload cannot be made, so a capture is never thrown away for want of signal.
 *   - Refused changes, one per record: v2/screens/me.js refusals(), refusalDrop(); the sync calls are Sync.refused,
 *     Sync.retry, Sync.discard.
 *   - The sign-out question: v2/screens/me.js signOut and v2/cache.js REMOVE_ON_SIGN_OUT (the three answers, in the
 *     order ui.md 7.2 gives them).
 *
 * Rows that open sheets this slice does not own ("Who opened what", "Import from Excel", "Garage setup", "Staff
 * logins") open them by name through App.sheet, resolved at the tap: `adoption`, `importExcel`, `garageSetup`,
 * `staffLogins`. No slice in the cut defines them yet; until one does, the tap says so (App.sheet's toast). */
var Profile = (function (root) {
  'use strict';

  /* ===== Words (prefix pf: this file's, so no other slice can collide) ===================================== */

  W.register({
    pfTitle: { en: 'Profile', hi: 'प्रोफ़ाइल' },
    pfAttendance: { en: 'Attendance', hi: 'हाज़िरी' },
    pfCheckedInAt: { en: 'Checked in at {0}', hi: '{0} बजे हाज़िरी लगी' },
    pfCheckOut: { en: 'Check out', hi: 'छुट्टी लगाएं' },
    pfCheckingIn: { en: 'Checking in', hi: 'हाज़िरी लग रही है' },
    pfCheckingOut: { en: 'Checking out', hi: 'छुट्टी लग रही है' },
    pfCheckedInToast: { en: 'Checked in at {0}', hi: '{0} बजे हाज़िरी लगी' },
    pfCheckedOutToast: { en: 'Checked out at {0}', hi: '{0} बजे छुट्टी लगी' },
    pfFace: { en: 'Your face', hi: 'आपका चेहरा' },
    pfFaceNeeded: { en: 'Take a photo of your face first.', hi: 'पहले अपने चेहरे की फ़ोटो लीजिए।' },
    pfNoLocationTitle: { en: 'No location', hi: 'लोकेशन नहीं मिली' },
    pfNoLocationMsg: { en: 'Location is off, so this will be marked. Save without it?', hi: 'लोकेशन बंद है, इसलिए यह निशान के साथ दर्ज होगा। बिना लोकेशन के दर्ज करें?' },
    pfSaveWithout: { en: 'Save without it', hi: 'बिना लोकेशन दर्ज करें' },
    pfCheckFailed: { en: 'Could not save. Try again.', hi: 'दर्ज नहीं हो सका। फिर कोशिश करें।' },
    pfAdoption: { en: 'Who opened what', hi: 'किसने क्या खोला' },
    pfImport: { en: 'Import from Excel', hi: 'एक्सेल से लाएं' },
    pfSetup: { en: 'Garage setup', hi: 'गैराज सेटअप' },
    pfStaff: { en: 'Staff logins', hi: 'स्टाफ़ लॉगिन' },
    pfNotSent: { en: 'Not sent', hi: 'भेजा नहीं गया' },
    pfWaiting: { en: '{0} waiting to send', hi: '{0} भेजने के इंतज़ार में' },
    pfRefused: { en: '{0} not accepted by the server', hi: '{0} सर्वर ने नहीं लिए' },
    pfFix: { en: 'Fix', hi: 'ठीक करें' },
    pfDiscard: { en: 'Discard', hi: 'हटाएं' },
    pfSentAgain: { en: 'Sent again', hi: 'फिर भेज दिया' },
    pfDiscardTitle: { en: 'Discard this change?', hi: 'यह बदलाव हटा दें?' },
    pfDiscardMsg: { en: 'It is taken off this phone and is not sent.', hi: 'यह इस फ़ोन से हट जाएगा और भेजा नहीं जाएगा।' },
    pfSignOutTitle: { en: 'Sign out?', hi: 'लॉगआउट करें?' },
    pfSignOutWaiting: { en: '{0} entries are waiting to be sent. They go when you next sign in with signal.', hi: '{0} एंट्री भेजने के इंतज़ार में हैं। अगली बार सिग्नल के साथ लॉगिन करने पर चली जाएँगी।' },
    pfSignOutRemoved: { en: 'Your records are taken off this phone. Your next sign-in downloads them again.', hi: 'आपके रिकॉर्ड इस फ़ोन से हट जाएँगे। अगली बार लॉगिन करने पर फिर डाउनलोड होंगे।' },
    pfSignOutPlain: { en: 'Your next sign-in on this phone needs signal.', hi: 'इस फ़ोन पर अगले लॉगिन के लिए सिग्नल चाहिए।' }
  });

  var ROLE_WORD = {
    owner: 'roleOwner', supervisor: 'roleSupervisor', crewmanager: 'roleCrewManager', store: 'roleStore',
    mechanic: 'roleMechanic', driver: 'roleDriver', conductor: 'roleConductor', office: 'roleOffice'
  };

  /* ===== Pure rules (tested in node) ======================================================================= */

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function clock(ms) { var d = new Date(Number(ms)); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function dayKey(ms) { var d = new Date(Number(ms)); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); }

  /* v2/screens/me.js checkedIn(): this person's records, newest first; the newest dated TODAY decides. Nothing
     today, or a check-out newest, means the next thing is a check in. */
  function state(rows, userId, now) {
    var mine = (rows || []).filter(function (a) { return a && a.userId === userId; })
      .sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    var today = dayKey(now);
    if (mine.length && dayKey(mine[0].at) === today) return { checkedIn: mine[0].type === 'in', at: mine[0].at, type: mine[0].type };
    return { checkedIn: false, at: null, type: null };
  }

  /* The sign-out dialog's sentence, in the order ui.md 7.2 gives: work waiting, else a role whose records are
     taken off the phone at sign-out (Cache.REMOVE_ON_SIGN_OUT; empty today), else the plain one. */
  function signOutMessage(o) {
    if (o.pending > 0) return { id: 'pfSignOutWaiting', args: [o.pending] };
    if ((o.removeRoles || []).indexOf(o.role) >= 0) return { id: 'pfSignOutRemoved' };
    return { id: 'pfSignOutPlain' };
  }

  /* v2/screens/me.js isLate(): by the garage's configured shift start. */
  function isLate(at, cutoff) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(cutoff || ''));
    if (!m) return false;
    var d = new Date(Number(at));
    return (d.getHours() * 60 + d.getMinutes()) > (Number(m[1]) * 60 + Number(m[2]));
  }

  /* v2/screens/me.js metres(): great-circle distance. */
  function metres(a, b, c, d) {
    var R = 6371000, rad = Math.PI / 180;
    var dLat = (c - a) * rad, dLon = (d - b) * rad;
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a * rad) * Math.cos(c * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(s))));
  }

  /* The record v2/screens/me.js saveCheck() writes, field for field. `garage` is the meta row with key 'garage'. */
  function record(o) {
    var g = o.garage, lat = null, lng = null, dist = null;
    if (o.pos && o.pos.coords) {
      lat = o.pos.coords.latitude; lng = o.pos.coords.longitude;
      /* Only against a REAL garage point: until the owner captures one the stored coordinates are a placeholder,
         and a distance off a placeholder means nothing. `dist` stays null instead of lying. */
      if (g && g.locSet) dist = metres(g.lat, g.lng, lat, lng);
    }
    return {
      id: o.id, userId: o.userId || null, type: o.kind, at: o.at, lat: lat, lng: lng, dist: dist, selfie: o.selfie,
      late: o.kind === 'in' && isLate(o.at, (g && g.lateCutoff) || ''),
      flagged: lat === null || !!(g && g.locSet && dist !== null && dist > g.radiusM)
    };
  }

  /* ===== Browser pieces ===================================================================================== */

  function uid(p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  function geo() {
    var nav = root.navigator;
    if (!nav || !nav.geolocation || !nav.geolocation.getCurrentPosition) return Promise.resolve(null);
    return new Promise(function (res) {
      var done = false;
      try {
        nav.geolocation.getCurrentPosition(function (p) { if (!done) { done = true; res(p); } },
          function () { if (!done) { done = true; res(null); } }, { enableHighAccuracy: true, timeout: 8000 });
      } catch (e) { res(null); }
    });
  }

  /* v2/ui/photos.js shrinkPhoto(): long side to `max`, JPEG. Resolves a data URL, or '' when the file will not
     decode. */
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

  function A() { return root.App; }
  function Ki() { return root.Kit; }
  function ic(n, s) { return root.Icon(n, s); }

  /* ===== The attendance sheet (selfie, then location, then save) =========================================== */

  var flow = null;     // { kind, ctx, photo, saving, saved, done }

  /* Resolves { ok, kind, at } when the sheet is closed: ok true if a record was saved. Shared by the Profile
     sheet and the driver's Me (N6 calls Profile.checkIn(ctx) / Profile.checkOut(ctx)). */
  function begin(kind, ctx) {
    return new Promise(function (resolve) {
      flow = { kind: kind, ctx: ctx, photo: '', saving: false, saved: null, resolve: resolve };
      ctx.load(['meta']).catch(function () {});
      ctx.open('pfCheck', { kind: kind });
    });
  }
  function checkIn(ctx) { return begin('in', ctx); }
  function checkOut(ctx) { return begin('out', ctx); }

  function checkSpec(args, ctx) {
    var kind = args && args.kind === 'out' ? 'out' : 'in';
    var K = Ki();
    if (!flow || flow.kind !== kind) flow = { kind: kind, ctx: ctx, photo: '', saving: false, saved: null, resolve: function () {} };
    var f = flow;
    var label = W.t(kind === 'out' ? 'pfCheckOut' : 'checkIn');
    return {
      name: 'pfCheck', title: label, detent: 'large',
      body: K.photo({ id: 'pf-face', label: W.t('pfFace') }),
      actions: [K.button({ label: label, kind: 'primary', act: 'pfSave', disabled: true, control: 'profile-check-save', hint: W.t('pfFaceNeeded') })],
      onClose: function () { var r = f.resolve; flow = null; r({ ok: !!f.saved, kind: kind, at: f.saved }); },
      onOpen: function (h) { wireCheck(h, f); }
    };
  }

  function wireCheck(h, f) {
    var el = h.el, K = Ki();
    var input = el.querySelector('#pf-face');
    var save = el.querySelector('[data-act="pfSave"]');
    var hint = el.querySelector('.k-hint');
    var label = W.t(f.kind === 'out' ? 'pfCheckOut' : 'checkIn');
    /* The FRONT camera: this is a selfie, and the photo slot of the kit asks for the back one. */
    if (input) input.setAttribute('capture', 'user');
    if (input) input.addEventListener('change', function () {
      var file = input.files && input.files[0];
      if (!file) return;
      shrink(file, 900).then(function (data) {
        if (!data) return;
        f.photo = data;
        save.removeAttribute('aria-disabled');
        if (hint) hint.hidden = true;
        var slot = el.querySelector('.k-photo-slot');
        if (slot) slot.style.backgroundImage = 'url(' + data + ')';
        slot && slot.classList.add('pf-has');
        var s = root.Sync;
        if (s && typeof s.uploadPhoto === 'function') {
          Promise.resolve(s.uploadPhoto(data)).then(function (url) { if (url) f.photo = url; }, function () { /* the data URL stands */ });
        }
      });
    });
    K.on(el, 'pfSave', function () {
      if (!f.photo || f.saving) return;
      f.saving = true;
      save.setAttribute('aria-disabled', 'true');
      save.querySelector('span').textContent = W.t(f.kind === 'out' ? 'pfCheckingOut' : 'pfCheckingIn');
      var back = function () { f.saving = false; save.removeAttribute('aria-disabled'); save.querySelector('span').textContent = label; };
      geo().then(function (p) {
        if (p && p.coords) return p;
        /* No position: asked before anything is saved (the old app's confirm). Cancel saves nothing and leaves the
           photo on the sheet. */
        return K.dialog({ title: W.t('pfNoLocationTitle'), body: W.t('pfNoLocationMsg'), ok: W.t('pfSaveWithout') }).then(function (yes) {
          if (!yes) throw { cancelled: true };
          return null;
        });
      }).then(function (p) {
        var ctx = f.ctx, at = ctx.now();
        var garage = null, meta = ctx.rows('meta');
        for (var i = 0; i < meta.length; i++) if (meta[i] && meta[i].key === 'garage') { garage = meta[i]; break; }
        var rec = record({ id: uid('a-'), userId: ctx.user && ctx.user.id, kind: f.kind, at: at, selfie: f.photo, pos: p, garage: garage });
        return ctx.write('attendance', rec).then(function () {
          f.saved = at;
          h.close();
          K.toast(W.t(f.kind === 'out' ? 'pfCheckedOutToast' : 'pfCheckedInToast', [clock(at)]));
        });
      }).then(null, function (e) {
        back();
        if (e && e.cancelled) return;
        K.toast(W.t('pfCheckFailed'));
      });
    });
  }

  /* ===== The Profile sheet ================================================================================= */

  function profileBody(ctx) {
    var K = Ki(), u = ctx.user || {};
    var st = state(ctx.rows('attendance'), u.id, ctx.now());
    var rows = [];

    var top = '<div class="pf-top">' + K.avatar({ id: u.id, name: u.name, size: 64 }) +
      '<h3 class="pf-name">' + K.esc(u.name || '') + '</h3>' +
      '<p class="pf-role">' + K.esc(ROLE_WORD[u.role] ? W.t(ROLE_WORD[u.role]) : String(u.role || '')) + '</p></div>';

    var attendance;
    if (st.checkedIn) {
      attendance = K.row({
        title: W.t('pfCheckedInAt', [clock(st.at)]), icon: { name: 'power', tone: 'green' },
        right: { html: '<button type="button" class="pf-pill" data-act="pfCheckOut" data-control="profile-checkout">' + K.esc(W.t('pfCheckOut')) + '</button>' }
      });
    } else {
      attendance = K.row({ act: 'pfCheckIn', title: W.t('checkIn'), icon: { name: 'power', tone: 'green' }, control: 'profile-checkin' });
    }

    var lang = K.row({
      title: W.t('language'),
      right: { html: '<span class="pf-lang">' + K.segmented({ id: 'pfLang', on: W.lang(), items: [{ id: 'en', label: 'English' }, { id: 'hi', label: 'हिन्दी' }] }) + '</span>' }
    });

    var extra = [];
    if (ctx.can('viewAdoption')) extra.push(K.row({ act: 'pfOpen', args: 'adoption', title: W.t('pfAdoption'), icon: { name: 'people', tone: 'grey' }, chevron: true, control: 'profile-adoption' }));
    if (ctx.can('viewAdoption') && ctx.can('addPurchase')) extra.push(K.row({ act: 'pfOpen', args: 'importExcel', title: W.t('pfImport'), icon: { name: 'box', tone: 'grey' }, chevron: true, control: 'profile-import' }));
    if (ctx.can('garageSetup')) extra.push(K.row({ act: 'pfOpen', args: 'garageSetup', title: W.t('pfSetup'), icon: { name: 'wrench', tone: 'grey' }, chevron: true, control: 'profile-setup' }));
    if (ctx.can('manageStaff')) extra.push(K.row({ act: 'pfOpen', args: 'staffLogins', title: W.t('pfStaff'), icon: { name: 'person', tone: 'grey' }, chevron: true, control: 'profile-staff' }));

    var out = top;
    out += K.group({ head: W.t('pfAttendance'), rows: [attendance] });
    out += K.group({ head: W.t('language'), rows: [lang] });
    if (extra.length) out += K.group({ rows: extra });

    var s = root.Sync, info = {}, refused = [];
    try { info = (s && s.info) ? s.info() : {}; } catch (e) { info = {}; }
    try { refused = (s && s.refused) ? s.refused() : []; } catch (e) { refused = []; }
    var pending = Number(info.pending) || 0;
    if (pending > 0 || refused.length) {
      if (pending > 0) rows.push(K.row({ title: { html: '<span class="k-muted">' + K.esc(W.t('pfWaiting', [pending])) + '</span>' } }));
      if (refused.length) rows.push(K.row({ act: 'pfRefusedOpen', title: W.t('pfRefused', [refused.length]), chevron: true, icon: { name: 'warning', tone: 'red' } }));
      out += K.group({ head: W.t('pfNotSent'), rows: rows });
    }

    out += K.group({ rows: [K.row({ act: 'pfSignOut', title: { html: '<span class="pf-danger">' + K.esc(W.t('signOut')) + '</span>' }, control: 'profile-signout' })] });
    return out;
  }

  function profileSpec(args, ctx) {
    var K = Ki();
    return {
      name: 'profile', title: W.t('pfTitle'),
      /* ui.md 7.2 says the starting detent is medium. The kit (next/kit.js) can leave medium only by a text field
         taking focus: dragging up snaps back and scrolling does not lift it (4.13 asks for both), so the rows below
         the fold -- Sign out among them -- cannot be reached from a medium sheet. Large until the kit has both. */
      detent: 'large',
      body: profileBody(ctx),
      onOpen: function (h) {
        var el = h.el;
        var again = function () {
          var b = el.querySelector('.k-sheet-body');
          if (!b) return;
          h.update(profileBody(ctx));
          el.querySelector('.k-sheet-title').textContent = W.t('pfTitle');
        };
        /* The attendance and the garage row are read now: a device that has not read `attendance` yet must still
           be offered Check in (v2/screens/me.js checkedIn: the right default for both). */
        ctx.load(['attendance', 'meta']).then(again, again);
        K.on(el, 'pfCheckIn', function () { checkIn(ctx).then(function () { again(); }); });
        K.on(el, 'pfCheckOut', function () { checkOut(ctx).then(function () { again(); }); });
        K.on(el, 'pfLang', function (b) { W.setLang(String(b.args)); ctx.redraw(); again(); });
        K.on(el, 'pfOpen', function (b) { A().sheet(String(b.args), undefined, b); });
        K.on(el, 'pfRefusedOpen', function (b) { A().sheet('pfRefused', undefined, b); });
        K.on(el, 'pfSignOut', function () {
          var s = root.Sync, info = {};
          try { info = (s && s.info) ? s.info() : {}; } catch (e) { info = {}; }
          var C = root.Cache;
          var m = signOutMessage({ pending: Number(info.pending) || 0, role: ctx.role, removeRoles: (C && C.REMOVE_ON_SIGN_OUT) || [] });
          K.dialog({ title: W.t('pfSignOutTitle'), body: W.t(m.id, m.args), ok: W.t('signOut'), danger: true }).then(function (yes) {
            if (yes) { h.close(); A().signOut(); }
          });
        });
      }
    };
  }

  /* The refused records one by one, each with the server's own reason (v2/screens/me.js refusals). Fix sends the
     record again (Sync.retry: off the refused list, back on the to-send list); Discard throws the change away,
     asking first (Sync.discard). v2 has a third way, "open it to fix it", which needs each record's own sheet; this
     one stays with the two ui.md 7.2 names.
     Insurance spec 2.6, last row: a refusal of a bus's policy (or of a bus that has one) and of the garage's insurers
     is read through InsureWords.refusals, one row per bus: title inRefRow / inRefInsRow, sub inRefShort when somebody
     else changed it first (any other reason: the server's own sentence, as for every record). Fix is left out for
     stale-unresolved, for every store: sending it again cannot work. Discard stays (for a bus, every key of it). A
     bus's row opens its policy for whoever holds `insurance` (App.swap: Profile, this list, the policy). */
  var STALE = 'stale-unresolved';

  function insRefusals(list, ctx) {
    var IW = root.InsureWords;
    if (!IW || typeof IW.refusals !== 'function' || !ctx) return [];
    try { return IW.refusals(list, ctx.rows('buses'), ctx.role, ctx.user) || []; } catch (e) { return []; }
  }

  function pills(K, key, fix) {
    return '<span class="pf-pills">' +
      (fix ? '<button type="button" class="pf-pill" data-act="pfFix" data-args="' + K.esc(key) + '">' + K.esc(W.t('pfFix')) + '</button>' : '') +
      '<button type="button" class="pf-pill pf-pill-red" data-act="pfDrop" data-args="' + K.esc(key) + '">' + K.esc(W.t('pfDiscard')) + '</button></span>';
  }

  /* One bus's row. The pills cannot sit inside a button, so the part that opens the policy is its own button in the
     kit's row classes, beside them. */
  function insRow(K, g, ctx) {
    var stale = g.kind !== 'plain';
    var title = g.busId ? W.t('inRefRow', { reg: g.reg }) : W.t('inRefInsRow');
    var sub = stale ? W.t('inRefShort') : String(g.reason || '');
    var main = '<span class="k-row-title">' + K.esc(title) + '</span>' + (sub ? '<span class="k-row-sub">' + K.esc(sub) + '</span>' : '');
    var opens = !!(g.busId && ctx && ctx.can && ctx.can('insurance'));
    return '<div class="k-row">' +
      (opens ? '<button type="button" class="k-row-main" data-act="pfPolicy" data-args="' + K.esc(g.busId) + '">' + main + '</button>'
             : '<span class="k-row-main">' + main + '</span>') +
      '<span class="k-row-r">' + pills(K, g.keys.join('\n'), !stale) + '</span>' +
      '</div>';
  }

  function refusedBody(ctx) {
    var K = Ki(), s = root.Sync, list = [];
    try { list = (s && s.refused) ? s.refused() : []; } catch (e) { list = []; }
    if (!list.length) return K.empty({ icon: 'check-circle', title: W.t('pfNotSent') });
    var groups = insRefusals(list, ctx), taken = {}, html = [];
    groups.forEach(function (g) { g.keys.forEach(function (k) { taken[k] = true; }); html.push(insRow(K, g, ctx)); });
    list.forEach(function (r) {
      if (taken[r.key]) return;
      html.push(K.row({ title: r.store + ' ' + r.id, sub: r.reason, right: { html: pills(K, r.key, r.reason !== STALE) } }));
    });
    return K.group({ rows: html });
  }

  function refusedSpec(args, ctx) {
    var K = Ki();
    return {
      name: 'pfRefused', title: W.t('pfNotSent'), detent: 'large', body: refusedBody(ctx),
      onOpen: function (h) {
        var s = root.Sync;
        /* a bus's row carries every refused key of that bus, one a line: each is sent again, as Discard lets go of each */
        K.on(h.el, 'pfFix', function (b) {
          var keys = String(b.args).split('\n'), any = false;
          keys.forEach(function (k) { if (s.retry(k)) any = true; });
          if (any) K.toast(W.t('pfSentAgain'));
          h.update(refusedBody(ctx));
        });
        K.on(h.el, 'pfDrop', function (b) {
          K.dialog({ title: W.t('pfDiscardTitle'), body: W.t('pfDiscardMsg'), ok: W.t('pfDiscard'), danger: true }).then(function (yes) {
            if (!yes) return;
            var keys = String(b.args).split('\n');
            /* every key is tried; one that could not be let go of is said (shNotSaved), and the list shows what is still refused */
            Promise.all(keys.map(function (k) { return Promise.resolve().then(function () { return s.discard(k); }); }))
              .then(function () { h.update(refusedBody(ctx)); }, function () { K.toast(W.t('shNotSaved')); h.update(refusedBody(ctx)); });
          });
        });
        K.on(h.el, 'pfPolicy', function (b) {
          if (!ctx.can('insurance')) return;
          A().swap(h, 'policy', { busId: String(b.args) });
        });
      }
    };
  }

  /* ===== Registration ====================================================================================== */

  if (typeof App !== 'undefined') {
    App.defineSheet('profile', profileSpec, {
      viewAdoption: { id: 'profile-adoption', where: 'sheet:profile' },
      garageSetup: { id: 'profile-setup', where: 'sheet:profile' },
      manageStaff: { id: 'profile-staff', where: 'sheet:profile' }
    });
    App.defineSheet('pfCheck', checkSpec);
    App.defineSheet('pfRefused', refusedSpec);
  }

  var api = { checkIn: checkIn, checkOut: checkOut, state: state, signOutMessage: signOutMessage, record: record, isLate: isLate, metres: metres };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
