/* Saathi Next -- the desk: the three-pane window the owner, the supervisor and the office get from 1280px. Plain
 * script, ES5, one global (Desk). Styles: next/desk.css. Test: test_next_desk.js.
 * Spec: saathi-next-ui.md 7.10 and 9 (sidebar 220, list 400, detail the rest), saathi-next-ux.md "Office". The look is
 * docs/v2/plan/juice/desk-driver-tonight.html, the Windows window, without its title bar: the browser is the window.
 *
 * WHAT THE DESK IS. A frame around screens that already exist. It draws nothing of its own about a bus or a job:
 *
 *   sidebar   the places this role's caps reach (Desk.places), each one an App screen
 *   list      that screen's own render(el, ctx) -- the same function the phone's tab runs, with ctx.desk true
 *   detail    every sheet the screens open. Kit.sheet.setHost(fn) sends a sheet's spec here instead of sliding it
 *             up over the page, so a tap on a row in the list fills the pane beside it
 *
 * so a screen written for the phone needs no second version for the PC, and a cap a screen gates stays gated here.
 *
 * Two exceptions to "every sheet": the picker (Kit.picker is a medium sheet that asks a question and resolves a
 * promise; drawn in the detail it would replace the form it was asked from) stays a modal, and Today -- the one
 * place with no list -- is drawn into the detail itself, with a sheet opened from it replacing it and a
 * "back to Today" above (ui.md 9.5).
 *
 * App.draw hands Desk.mount(el, ctx) once and Desk.redraw(ctx) after that, so a sync that lands does not throw away
 * the open sheet, the selected row or the scroll position. */
var Desk = (function (root) {
  'use strict';

  if (typeof W !== 'undefined') {
    W.register({
      dkWorkshop: { en: 'Workshop', hi: 'वर्कशॉप' },
      dkNothing: { en: 'Nothing selected', hi: 'कुछ चुना नहीं गया' },
      dkMenu: { en: 'Places', hi: 'जगहें' },
      dkBack: { en: 'Back to {0}', hi: '{0} पर वापस' }
    });
  }

  /* ===== Places: what the sidebar holds ===================================================================== */

  /* ui.md 9.3. One entry per sidebar item, in the order a role reads them (the three roles' lists are this one
     list filtered). `caps` is any-of: the place is drawn only if the role holds one. `sec` is the section it sits
     under, by role (the owner's Inbox is under TODAY, the supervisor's under INBOX). `screen` is the App screen the
     list pane runs; `seg` is the Fleet segment to put it on first (N4's NextFleet.show), because Buses and Fuel are
     two views of the one Fleet screen. The supervisor's Money is a Fleet segment (Juice decision 17), not the owner's
     Money screen: it is its own entry so it is a place here too, and `fmoney` is where it is reached. */
  var ITEMS = [
    { id: 'today', screen: 'today', word: 'today', icon: 'today', roles: ['owner'], caps: ['dashboard'], sec: { owner: 'today' }, wide: true },
    { id: 'yard', screen: 'yard', word: 'yard', icon: 'yard', roles: ['supervisor'], caps: ['viewJobs'], sec: { supervisor: 'workshop' } },
    { id: 'tonight', screen: 'tonight', word: 'tonight', icon: 'moon', roles: ['supervisor'], caps: ['gateCheck', 'assignDriver'], sec: { supervisor: 'workshop' } },
    { id: 'inbox', screen: 'inbox', word: 'inbox', icon: 'inbox', roles: ['owner', 'supervisor', 'office'], caps: ['viewAttention'], sec: { owner: 'today', supervisor: 'inbox', office: 'inbox' }, urgent: true },
    { id: 'money', screen: 'money', word: 'money', icon: 'money', roles: ['owner', 'office'], caps: ['money'], sec: { owner: 'money', office: 'money' } },
    { id: 'buses', screen: 'fleet', seg: 'buses', word: 'buses', icon: 'bus', roles: ['owner', 'supervisor', 'office'], caps: ['fleet'], sec: { owner: 'fleet', supervisor: 'fleet', office: 'fleet' } },
    { id: 'ontime', screen: 'ontime', word: 'btTitle', icon: 'clock', roles: ['owner', 'supervisor'], caps: ['busTiming'], sec: { owner: 'fleet', supervisor: 'fleet' } },
    { id: 'people', screen: 'people', word: 'people', icon: 'people', roles: ['owner', 'supervisor', 'office'], caps: ['crewPerf'], sec: { owner: 'fleet', supervisor: 'fleet', office: 'fleet' } },
    { id: 'insurance', screen: 'insurance', word: 'insurance', icon: 'shield', roles: ['owner', 'supervisor', 'office'], caps: ['insurance'], sec: { owner: 'fleet', supervisor: 'fleet', office: 'fleet' }, urgent: true },
    { id: 'fuel', screen: 'fleet', seg: 'fuel', word: 'fuel', icon: 'fuel', roles: ['owner', 'supervisor'], caps: ['addFuel'], sec: { owner: 'fleet', supervisor: 'fleet' } },
    { id: 'stock', screen: 'fleet', seg: 'stock', word: 'fleetStock', icon: 'box', roles: ['owner', 'supervisor'], caps: ['viewStore'], sec: { owner: 'fleet', supervisor: 'fleet' } },
    { id: 'reviews', screen: 'reviews', word: 'reviews', icon: 'star', roles: ['owner', 'supervisor', 'office'], caps: ['crewReviews'], sec: { owner: 'fleet', supervisor: 'fleet', office: 'fleet' } },
    { id: 'fmoney', screen: 'fleet', seg: 'money', word: 'money', icon: 'money', roles: ['supervisor'], caps: ['money'], sec: { supervisor: 'fleet' } }
  ];
  var SEC_WORD = { today: 'today', inbox: 'inbox', money: 'money', fleet: 'fleet', workshop: 'dkWorkshop' };
  var ROLE_WORD = {
    owner: 'roleOwner', supervisor: 'roleSupervisor', crewmanager: 'roleCrewManager', store: 'roleStore',
    mechanic: 'roleMechanic', driver: 'roleDriver', conductor: 'roleConductor', office: 'roleOffice'
  };

  function holds(role, caps) {
    var C = root.Caps;
    if (!C || typeof C.can !== 'function') return false;
    for (var i = 0; i < caps.length; i++) if (C.can(role, caps[i])) return true;
    return false;
  }

  /* -> [{ id, screen, seg, word, icon, section, wide, urgent }] for this role, only what its caps reach. */
  function places(role) {
    var r = String(role || ''), out = [];
    for (var i = 0; i < ITEMS.length; i++) {
      var it = ITEMS[i];
      if (it.roles.indexOf(r) < 0 || !holds(r, it.caps)) continue;
      out.push({ id: it.id, screen: it.screen, seg: it.seg || null, word: it.word, icon: it.icon, section: it.sec[r] || 'fleet', wide: !!it.wide, urgent: !!it.urgent });
    }
    return out;
  }

  /* ===== helpers ============================================================================================ */

  function K() { return root.Kit; }
  function esc(s) { return K().esc(s); }
  function doc() { return root.document; }
  function t(id, a) { return root.W.t(id, a); }
  function has(v) { return v !== undefined && v !== null && v !== ''; }
  /* a title or sub may be a string or { html } (the kit's txt()) */
  function txt(v) { return v && typeof v === 'object' && v.html !== undefined ? String(v.html) : esc(v); }
  function plain(v) { return v && typeof v === 'object' && v.html !== undefined ? String(v.html).replace(/<[^>]*>/g, '') : String(v == null ? '' : v); }
  function ic(n, s) { return root.Icon(n, s); }
  function app() { return root.App || null; }
  function sessionState() { return typeof S !== 'undefined' ? S : null; }
  function avatarName(u) { return String(u && u.name || '').replace(/\s*[(\[].*$/, '').trim() || String(u && u.id || ''); }

  /* Every place's count, asked of the screen's own rule so the sidebar can never say a different number than the
     list: Inbox and Insurance are the screen's count() (Insurance's is null, so no number, until its data is read); Buses and People are the rows the replica already holds (not asked for:
     a number that waits on a load is a number that jumps); Yard is N5's count of buses in the yard (the figure under its own title). Anything
     unknown is no number, never zero. */
  function countOf(p, ctx) {
    try {
      var A = app(), def = A && A.registry().screens[p.screen];
      if ((p.id === 'inbox' || p.id === 'insurance') && def && typeof def.count === 'function') return Number(def.count(ctx)) || 0;
      if (p.id === 'buses' || p.id === 'people') {
        var rows = ctx.rows(p.id === 'buses' ? 'buses' : 'drivers'), n = 0;
        for (var i = 0; i < rows.length; i++) if (rows[i] && !rows[i]._deleted) n++;
        return n;
      }
      if (p.id === 'yard' && root.NextYard && typeof root.NextYard.counts === 'function') {
        var s = sessionState();
        var c = root.NextYard.counts((s && s.cache) || {}, ctx.now(), ctx.user);
        return c && typeof c.buses === 'number' ? c.buses : 0;
      }
    } catch (e) { /* a count that cannot be worked out is not drawn */ }
    return 0;
  }

  /* ===== state ============================================================================================== */

  var up = null;   // the mounted desk, or null
  /* what in a list is a row you can choose: the kit's row, Money's category line (N4's .n4-cat) and the Yard's job card (N5's .fl-card) */
  var ROW = '.k-row[data-act], .n4-cat[data-act], .fl-card[data-act]';

  function keyOf(row) { return (row.getAttribute('data-act') || '') + '\u0001' + (row.getAttribute('data-args') || ''); }

  /* ===== sidebar ============================================================================================ */

  function sideHtml() {
    var ctx = up.ctx, u = ctx.user || {}, html = '', last = '';
    up.places.forEach(function (p) {
      if (p.section !== last) {
        last = p.section;
        html += '<p class="dk-sec">' + esc(t(SEC_WORD[p.section] || p.section)) + '</p>';
      }
      var n = countOf(p, ctx), on = p.id === up.placeId;
      html += '<button type="button" class="dk-item' + (on ? ' on' : '') + '" data-act="dkGo" data-args="' + esc(p.id) + '"' +
        (on ? ' aria-current="page"' : '') + '>' +
        '<span class="dk-item-l">' + ic(p.icon, 17) + '<span>' + esc(t(p.word)) + '</span></span>' +
        (n ? '<span class="dk-count' + (p.urgent ? ' dk-count-ink' : '') + '">' + esc(n) + '</span>' : '') + '</button>';
    });
    return html;
  }

  function paintSide() {
    var nav = up.root.querySelector('.dk-nav');
    if (nav) K().renew(nav, sideHtml());
  }

  function footHtml() {
    var u = up.ctx.user || {}, nm = avatarName(u);
    return '<button type="button" class="dk-user" data-act="profile">' + K().avatar({ id: u.id, name: nm, size: 30 }) +
      '<span class="dk-user-t"><span class="dk-user-n">' + esc(nm) + '</span>' +
      '<span class="dk-user-r">' + esc(ROLE_WORD[u.role] ? t(ROLE_WORD[u.role]) : String(u.role || '')) + '</span></span></button>';
  }

  /* ===== detail ============================================================================================= */

  function emptyDetail() {
    up.detail.innerHTML = '<div class="dk-none">' + esc(t('dkNothing')) + '</div>';
  }

  /* The kit's own class names are kept on the pieces a sheet's code looks for (.k-sheet-title, .k-sheet-sub,
     .k-sheet-head, .k-sheet-body, .k-sheet-act): jobcard and the profile sheet rewrite them in place by those names,
     and a sheet written for the phone has to keep working here. desk.css restyles them under .dk. */
  function entryHtml(spec, backLabel) {
    var acts = spec.actions ? (Array.isArray(spec.actions) ? spec.actions : [spec.actions]) : [];
    return '<div class="dk-d" data-sheet="' + esc(spec.name || '') + '">' +
      (backLabel ? '<button type="button" class="dk-back" data-act="dkBack">' + ic('back', 13) + '<span>' + esc(backLabel) + '</span></button>' : '') +
      '<div class="k-sheet-head dk-d-head"><div class="k-sheet-ttl"><h2 class="k-sheet-title" tabindex="-1">' + txt(spec.title) + '</h2>' +
      (has(spec.sub) ? '<p class="k-sheet-sub">' + txt(spec.sub) + '</p>' : '') + '</div></div>' +
      '<div class="k-sheet-body dk-d-body">' + (spec.body || '') + '</div>' +
      '<div class="k-sheet-act k-n' + (acts.length || 1) + ' dk-d-acts">' + acts.join('') + '</div></div>';
  }

  /* What the "back" above the head says: the one beneath it in the stack, or Today when the stack stands on Today. */
  function backLabelFor(i) {
    if (i > 0) { var s = up.stack[i - 1].spec; return t('dkBack', [plain(has(s.backAs) ? s.backAs : s.title)]); }
    var p = placeById(up.placeId);
    return p && p.wide ? t('dkBack', [t(p.word)]) : '';
  }

  function paintEntry(i) {
    var e = up.stack[i];
    up.detail.innerHTML = entryHtml(e.spec, backLabelFor(i));
    var el = up.detail.firstChild;
    e.h.el = el;
    K().said(bodyOf(e), e.spec.body || '');
    /* typing marks the entry, as the kit marks a sheet and by its rule (kit.js typed: a search box is not typing), on
       each element it is drawn onto */
    el.addEventListener('input', function (ev) { if (K().typed(ev)) e.dirty = true; });
    return el;
  }

  /* The kit's handle, name for name (kit.js handleOf). `pane` says which it is: a sheet opened from one here lies over it in
     the pane's own stack, so App.swap has nothing to close and nothing to bring back. */
  function handleFor(entry) {
    function draw(html, over) {
      var b = entry.h.el && bodyOf(entry);
      if (!b) return;
      var s = b.scrollTop;
      if (over) { K().said(b, html); K().keepPlace(b, function () { b.innerHTML = html; }); } else if (!K().renew(b, html)) return;
      b.scrollTop = s;
    }
    return {
      el: null,
      pane: true,
      update: function (html) { draw(html, true); },
      renew: function (html) { draw(html, false); },
      dirty: function (on) { if (on !== undefined) entry.dirty = !!on; return entry.dirty; },      // kit.js handleOf
      clean: function () { entry.dirty = false; },
      ask: function () { return new Promise(function (go) { if (entry.dirty) askFirst(entry, function () { go(true); }, function () { go(false); }); else go(true); }); },
      close: function () { closeEntry(entry); }
    };
  }

  /* The sheet's `close()` -- after a save, after "Done": the one beneath comes back, or the pane empties. */
  function closeEntry(entry) {
    if (!up) return;
    var i = up.stack.indexOf(entry);
    if (i < 0) return;
    var top = i === up.stack.length - 1;
    up.stack.splice(i, 1);
    if (entry.h) K().shut(entry.h.el);                // two quick clicks on its Save: the second is for nothing that stands there now
    if (entry.spec.onClose) { try { entry.spec.onClose(); } catch (e) { /* a close hook must not stop the pane */ } }
    if (!top) return;
    showTop();
  }

  /* A sheet that something is filled in on. What stands in its boxes stands nowhere else. (A search does: its list keeps it.) */
  function isForm(el) { return !!el.querySelector('input:not([type="file"]):not(.k-search-in), textarea, select'); }
  function bodyOf(e) { return e.h.el.querySelector('.k-sheet-body'); }

  /* The one beneath is in front again, scrolled to where it was left. A form comes back on the element it was filled in
     on, as it does on the phone. Drawn from its spec it came back empty: the office typed a new driver's lines, was asked
     "Already in the crew bank?", went back to correct the number and found nothing there (22 Dec 2026). One that also
     shows a record that others change is told that it is back (`onReturn` of its spec) and says so itself, around what was
     typed: a gate check sent to the office again (inbox.js, tonight.js). Every other sheet is drawn again, and says what
     is true by now (app.js, Pages). */
  function showTop() {
    var n = up.stack.length;
    if (!n) { restoreBase(); return; }
    var e = up.stack[n - 1];
    function placed() { if (up && up.stack[n - 1] === e && bodyOf(e)) bodyOf(e).scrollTop = e.at || 0; }
    if (isForm(e.h.el)) {
      up.detail.innerHTML = '';
      up.detail.appendChild(e.h.el);
      placed();
      if (typeof e.spec.onReturn === 'function') e.spec.onReturn(e.h);     // what it has to say may stand at its top
    } else {
      paintEntry(n - 1);
      if (typeof e.spec.onOpen === 'function') e.spec.onOpen(e.h);
      placed();
    }
  }

  /* The pane when no sheet is in it: Today's screen on the one place that has no list, else "Nothing selected" and
     no row marked. */
  function restoreBase() {
    var p = placeById(up.placeId);
    if (p && p.wide) { drawBase(); return; }
    up.selKey = null;
    mark();
    emptyDetail();
  }

  function clearStack() {
    var old = up.stack;
    up.stack = [];
    old.forEach(function (e) { if (e.spec.onClose) { try { e.spec.onClose(); } catch (x) { /* see closeEntry */ } } });
  }

  /* The entry nearest the top that was typed in, or that opened with confirmClose (the kit counts that as typed from
     the start), or null. */
  function unsaved() {
    for (var i = up.stack.length - 1; i >= 0; i--) if (up.stack[i].dirty) return up.stack[i];
    return null;
  }

  /* Client sweep, 17 Dec, F6: the list and the sidebar stay live beside the pane, and a click there took a half-typed
     form away without a word. Before the pane lets typing go it asks what the phone's sheet asks when it is closed
     (kit.js requestClose), in the sheet's own words if it opened with some. `go` runs on Discard; on "Keep editing"
     nothing changes and `stay` runs, as it does if the desk was taken down (signed out, locked) while it asked. */
  function askFirst(e, go, stay) {
    var me = up, cc = e.spec.confirmClose || {};
    K().dialog({ title: has(cc.title) ? cc.title : t('kitDiscardTitle'), body: has(cc.body) ? cc.body : t('kitDiscardMsg'),
      ok: has(cc.ok) ? cc.ok : t('kitDiscard'), cancel: has(cc.cancel) ? cc.cancel : t('kitKeepEditing'), danger: true }).then(function (ok) {
      if (ok && up === me) go();
      else if (stay) stay();
    });
  }

  /* Kit.sheet.open lands here while the desk is mounted. */
  function host(spec) {
    if (!up) return null;
    /* the picker is a modal question, not a place: let the kit draw it, with the host stepped out of the way */
    /* pinOnce (D3) is the same: a shown PIN must not sit in the pane's back stack, where it would be kept and
       drawn again. spec.modal opts a sheet out of the pane the way the picker is. */
    if (spec && (spec.name === 'picker' || spec.modal === true)) {
      K().sheet.setHost(null);
      try { return K().sheet.open(spec); } finally { if (up) K().sheet.setHost(host); }
    }
    var origin = spec.origin;
    var inDetail = origin && origin.closest && origin.closest('.dk-d');
    var push = origin ? !!inDetail : up.stack.length > 0;
    var typed = push ? null : unsaved();
    if (typed) {
      /* A row or a button in the list, with typing in the pane: nothing opens until the person says Discard. So the
         caller gets no handle -- App.sheet, which every open from the list goes through, takes null as nothing opened
         -- and the desk runs the spec's onOpen itself when it draws it, as showTop does. A sheet that never opens is
         told so through its onClose. */
      var key = up.pending || null;
      askFirst(typed, function () {
        var h = openEntry(spec, false, key);
        if (typeof spec.onOpen === 'function') spec.onOpen(h);
      }, function () { if (spec.onClose) { try { spec.onClose(); } catch (x) { /* see closeEntry */ } } });
      return null;
    }
    /* App.sheet calls spec.onOpen(handle) itself, right after this returns */
    return openEntry(spec, push, up.pending || null);
  }

  function openEntry(spec, push, key) {
    if (!push) {
      clearStack();
      up.selKey = key;
    }
    var under = up.stack[up.stack.length - 1];
    if (under && bodyOf(under)) under.at = bodyOf(under).scrollTop;
    var entry = { spec: spec, h: null, at: 0, dirty: !!spec.confirmClose };
    entry.h = handleFor(entry);
    up.stack.push(entry);
    paintEntry(up.stack.length - 1);
    if (!push) mark();
    return entry.h;
  }

  /* ===== list =============================================================================================== */

  function placeById(id) {
    for (var i = 0; i < up.places.length; i++) if (up.places[i].id === id) return up.places[i];
    return null;
  }

  function screenDef(p) {
    var A = app();
    return A ? A.registry().screens[p.screen] : null;
  }

  /* Who opened what: a place counts once when it is chosen, not on every redraw a sync causes */
  var lastCounted = null;
  function renderInto(el, p) {
    var def = screenDef(p);
    try {
      if (!def) throw new Error('no screen ' + p.screen);
      def.render(el, up.ctx);
      if (lastCounted !== p.id) {
        lastCounted = p.id;
        var A0 = app();
        try { if (A0 && typeof A0.opened === 'function') A0.opened(p.screen); } catch (e0) { /* counting never blocks a draw */ }
        try { if (p.seg && A0 && typeof A0.count === 'function') A0.count('seg:' + p.seg); } catch (e1) { /* same */ }
      }
      /* the Fleet screen is titled Fleet; here it is two places, and the sidebar says which */
      var ti = p.seg ? el.querySelector('.k-title') : null;
      if (ti) ti.textContent = t(p.word);
    } catch (e) {
      if (typeof console !== 'undefined' && console.error) console.error('[next desk] ' + p.screen + ': ' + (e && e.stack || e));
      el.innerHTML = K().error({ title: t('frNoScreen') });
    }
  }

  /* The row the person last chose stays marked through every redraw: found again by what it opens, not by where it
     was in the list. */
  function mark() {
    if (!up || !up.listEl) return;
    var rows = up.listEl.querySelectorAll(ROW);
    for (var i = 0; i < rows.length; i++) {
      var on = up.selKey !== null && keyOf(rows[i]) === up.selKey;
      if (on) { rows[i].classList.add('dk-sel'); rows[i].setAttribute('aria-current', 'true'); }
      else { rows[i].classList.remove('dk-sel'); rows[i].removeAttribute('aria-current'); }
    }
  }

  function drawBase() {
    var d = up.detail;
    K().keepPlace(d, function () {
      d.innerHTML = '<div class="dk-base"></div>';
      up.baseEl = d.firstChild;
      renderInto(up.baseEl, placeById(up.placeId));
    });
  }

  function drawList(keepScroll) {
    var p = placeById(up.placeId);
    var pane = up.root.querySelector('.dk-list');
    up.root.className = 'dk' + (p && p.wide ? ' dk-wide' : '');
    if (!p) return;
    if (p.wide) { pane.innerHTML = ''; up.listEl = null; return; }
    var top = keepScroll && up.listEl ? up.listEl.scrollTop : 0;
    if (!keepScroll || !up.listEl || !up.listEl.isConnected) {
      /* a new element per place: Kit.on keeps its handlers on the element, so the last place's cannot answer here */
      pane.innerHTML = '<div class="dk-list-body" tabindex="-1"></div>';
      up.listEl = pane.firstChild;
      up.listEl.addEventListener('click', function (ev) {
        var r = ev.target && ev.target.closest ? ev.target.closest(ROW) : null;
        up.pending = r ? keyOf(r) : null;
        setTimeout(function () { if (up) up.pending = null; }, 0);
      }, true);
    }
    K().keepPlace(up.listEl, function () { renderInto(up.listEl, p); });
    up.listEl.scrollTop = top;
    mark();
  }

  /* ===== places ============================================================================================= */

  function routeToPlace(route) {
    var NF = root.NextFleet, seg = NF && NF._state ? NF._state.seg : null, hit = null;
    for (var i = 0; i < up.places.length; i++) {
      var p = up.places[i];
      if (p.screen !== route) continue;
      if (!hit || (p.seg && p.seg === seg)) hit = p;
    }
    return hit;
  }

  /* followed: a screen sent the person here (ctx.go) and has already set what it wants shown, a chip included; the
     desk does not set the Fleet segment again, which would clear it. */
  function select(id, followed) {
    var p = placeById(id);
    if (!p) return;
    /* the person's own choice of place, with typing in the pane, asks first (F6); on Discard the pane is let go before
       the move, so the move does not ask again. A followed move is a screen's own: Today's tiles, drawn only while the
       pane holds no sheet, so nothing typed can be in it. */
    var typed = followed ? null : unsaved();
    if (typed) { askFirst(typed, function () { clearStack(); select(id); }); return; }
    var s = sessionState();
    clearStack();
    up.placeId = p.id;
    up.selKey = null;
    up.listEl = null;
    if (!followed && p.seg && root.NextFleet && typeof root.NextFleet.show === 'function') root.NextFleet.show({ seg: p.seg });
    /* the route is kept in step so the frame (and a go() from a screen) agree with where the desk is */
    if (s) { s.route = p.screen; up.lastRoute = p.screen; }
    paintSide();
    drawList(false);
    if (p.wide) drawBase(); else emptyDetail();
  }

  /* ===== keyboard (ui.md 9.4) ============================================================================== */

  function typing(el) {
    return !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
  }

  function onKey(ev) {
    if (!up || doc().querySelector('.k-dialog, .k-sheet')) return;
    var el = ev.target, k = ev.key;
    if (k === 'Escape' && el && el.classList && el.classList.contains('k-search-in')) {
      if (el.value) {
        el.value = '';
        var e2 = doc().createEvent('Event');
        e2.initEvent('input', true, false);
        el.dispatchEvent(e2);
        ev.preventDefault();
      }
      return;
    }
    if (typing(el)) return;
    if (k === '/' && up.listEl) {
      var box = up.listEl.querySelector('.k-search-in');
      if (box) { ev.preventDefault(); box.focus(); }
      return;
    }
    if (!up.listEl || (k !== 'ArrowDown' && k !== 'ArrowUp' && k !== 'Home' && k !== 'End' && k !== 'Enter')) return;
    if (up.detail.contains(el) || (up.root.querySelector('.dk-side') && up.root.querySelector('.dk-side').contains(el))) return;
    var rows = up.listEl.querySelectorAll(ROW);
    if (!rows.length) return;
    var cur = -1, i;
    for (i = 0; i < rows.length; i++) if (rows[i].classList.contains('dk-sel')) cur = i;
    if (k === 'Enter') {
      /* What Tab has reached is what Enter presses: another row, a button above the list. With a row chosen every one of
         them led into the pane, and "Add bus" could not be opened without a mouse (25 Dec 2026). */
      var on = el && el.closest ? el.closest('button, a[href], [data-act]') : null;
      if (on && !on.classList.contains('dk-sel')) return;
      var f = up.detail.querySelector('button, input, select, textarea, [tabindex]');
      if (f && cur >= 0) { ev.preventDefault(); f.focus(); }
      return;
    }
    var next = k === 'Home' ? 0 : k === 'End' ? rows.length - 1 : k === 'ArrowDown' ? Math.min(rows.length - 1, cur + 1) : Math.max(0, cur < 0 ? 0 : cur - 1);
    ev.preventDefault();
    rows[next].click();
    if (el !== up.listEl && up.listEl.contains(el) && rows[next].focus) rows[next].focus({ preventScroll: true });      // the keyboard's place goes along
    if (rows[next].scrollIntoView) rows[next].scrollIntoView({ block: 'nearest' });
  }

  /* ===== leaving the page ================================================================================== */

  /* Back, a reload or closing the tab, with typing in the pane (F6): the desk keeps no history of its own (a sheet here
     is the pane, not a page), so Back leaves the app, and the browser is asked to ask first. It asks in its own words.
     A tab whose person left the device (session.js leaveDevice) has nobody signed in by the time it reloads, and goes
     without a question: that reload is the app's, not the person's. */
  function onLeave(ev) {
    var s = sessionState();
    if (!up || !s || !s.user || !unsaved()) return;
    ev.preventDefault();
    ev.returnValue = t('kitDiscardMsg');   // Chrome before 119 (the office's 109) asks only when this is set; it shows its own words
  }

  /* ===== mount, redraw, unmount ============================================================================ */

  function mount(el, ctx) {
    if (up) unmount();
    var list = places(ctx.role);
    el.innerHTML =
      '<div class="dk">' +
      '<nav class="dk-side" aria-label="' + esc(t('dkMenu')) + '">' +
      '<div class="dk-brand"><span class="dk-brand-i">' + ic('logo', 22) + '</span><span class="dk-brand-t"><span class="dk-brand-n">Garage Saathi</span><span class="dk-brand-s"></span></span></div>' +
      '<div class="dk-nav"></div><div class="dk-foot"></div></nav>' +
      '<section class="dk-list"></section>' +
      '<article class="dk-detail" tabindex="-1"></article></div>';
    up = {
      el: el, root: el.firstChild, ctx: ctx, places: list, placeId: null, stack: [], selKey: null, pending: null,
      listEl: null, baseEl: null, lastRoute: null, detail: null, onKey: onKey
    };
    up.detail = up.root.querySelector('.dk-detail');
    K().on(up.root.querySelector('.dk-side'), 'dkGo', function (b, ev) {
      if (b.args === up.placeId) return;
      select(String(b.args));
      /* chosen with a key (a click that no pointer made counts none): on into the list, where Tab, the arrows and Enter go on */
      var to = up && up.placeId === b.args && ev && ev.detail === 0 ? up.listEl || up.detail : null;
      if (to && to.focus) to.focus({ preventScroll: true });
    });
    K().on(up.detail, 'dkBack', function () {
      var e = up.stack[up.stack.length - 1];
      /* the pane's own Back closes the sheet as the phone's X does, and like it asks first when it was typed in */
      if (e && e.dirty) askFirst(e, function () { closeEntry(e); });
      else if (e) closeEntry(e);
    });
    up.root.querySelector('.dk-foot').innerHTML = footHtml();
    doc().body.classList.add('dk-on');
    doc().addEventListener('keydown', onKey);
    root.addEventListener('beforeunload', onLeave);
    K().sheet.setHost(host);

    if (!list.length) {
      up.detail.innerHTML = '<div class="dk-none">' + esc(t('frNoHome')) + '</div>';
      return;
    }
    var s = sessionState();
    var first = (s && s.route && routeToPlace(s.route)) || list[0];
    select(first.id);
    brand();
  }

  /* The company line under the name, if the garage record carries one (Juice: "Mahalaxmi Travels"). Nothing is
     invented when it does not. */
  function brand() {
    var s = sessionState(), C = root.Cost, g = null;
    try { g = C && C.garageOf ? C.garageOf((s && s.cache) || {}) : null; } catch (e) { g = null; }
    var name = g && (g.name || g.garageName || g.company);
    var sub = up.root.querySelector('.dk-brand-s');
    if (sub) sub.textContent = name ? String(name) : '';
  }

  function redraw(ctx) {
    if (!up) { mount(root.document.getElementById('screen'), ctx); return; }
    up.ctx = ctx;
    if (!up.places.length) return;
    var s = sessionState();
    /* A screen moved the person (Today's "Money" tile calls ctx.go): follow it, as the phone's tab would. */
    if (s && s.route && s.route !== up.lastRoute) {
      var p = routeToPlace(s.route);
      up.lastRoute = s.route;
      if (p && p.id !== up.placeId) { select(p.id, true); return; }
    }
    paintSide();
    drawList(true);
    brand();
    var cur = placeById(up.placeId);
    if (cur && cur.wide && !up.stack.length) {
      var keep = up.baseEl ? up.baseEl.scrollTop : 0;
      drawBase();
      up.baseEl.scrollTop = keep;
    }
  }

  function unmount() {
    if (!up) return;
    var u = up;
    up = null;
    K().sheet.setHost(null);
    doc().removeEventListener('keydown', u.onKey);
    root.removeEventListener('beforeunload', onLeave);
    doc().body.classList.remove('dk-on');
    u.stack.forEach(function (e) { if (e.spec.onClose) { try { e.spec.onClose(); } catch (x) { /* unmounting */ } } });
    if (u.el) u.el.innerHTML = '';
  }

  /* _handleFor: a test seam, so the pane's handle can be read without a page */
  /* is something typed in the pane that a move away from it would ask about? */
  function typedIn() { return !!(up && unsaved()); }

  var api = { mount: mount, redraw: redraw, unmount: unmount, places: places, typed: typedIn, ITEMS: ITEMS, _handleFor: handleFor };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
