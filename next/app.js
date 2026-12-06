/* Saathi Next -- the frame. Plain script, ES5, one global (App). Styles: next/frame.css. Test: test_next_frame.js.
 * Spec: saathi-next-frontend-slices.md "N2", saathi-next-ui.md 4.12 (tab bar), 4.13 (sheet), 6 (motion, row M11),
 * 9.1 (which layout), saathi-next-ux.md "Principles" and "Sign-in".
 *
 * WHAT THE FRAME IS. A registry and a stage. Every other slice registers what it draws at load:
 *
 *   App.screen(id, { word, icon, render(el, ctx), controls })    a place: a tab, or the one home of a role
 *   App.defineSheet(name, fn(args, ctx) -> Kit.sheet.open spec)  a thing that slides up over a place
 *
 * and the frame draws the one of each that the signed-in person is on: the role's tabs (the kit's floating pill),
 * one #screen box that scrolls (the document never does, ui.md 1.5), sheets over it. Nothing here knows what a bus
 * is. A screen reaches data only through ctx, so the same screen runs on a phone and in the desk's detail pane.
 *
 * TWO ROOTS. #frame holds the signed-in app; #gate holds the sign-in (SignIn.mount draws into it). They are
 * siblings so the unlock (row M11) can run: the gate scales down and fades while the frame scales up from 96%.
 * The gate belongs to N3 for what is inside it and to this file for the move between them: SignIn never animates
 * its own exit, it calls App.enter(user) and this file does the rest.
 *
 * WHAT IS RESOLVED WHEN. Everything outside this file (SignIn, Desk, NextInbox, Profile) is looked up at the moment
 * it is used, never at load, so the script order in index.html is not a dependency and a slice that has not landed
 * is a missing word on screen, not a blank page.
 *
 * Two names the contract does not list, for N7 (the desk) and N8 (tests), which have to read the registry:
 *   App.registry()        -> { screens: { id: def }, sheets: { name: fn } }
 *   App.context(desk)     -> a ctx, the same one a screen is handed, for the desk to hand its own panes
 * and one optional field on a screen def, `count(ctx) -> number`, for a tab's badge (Inbox).
 * defineSheet takes an optional third argument, a controls object shaped like a screen's, so a sheet module's
 * controls are reachable by App.controls() without registering a place that is not one. */
var App = (function (root) {
  'use strict';

  /* The frame's own words, prefix fr (a slice registers its own ids and never reuses another's, so two slices
     cannot collide in W.register). Guarded: node tests read HOMES without the word table. */
  if (typeof W !== 'undefined') {
    W.register({
      frNoSheet: { en: 'That is not available yet', hi: 'यह अभी उपलब्ध नहीं है' },
      frNoScreen: { en: 'This screen is not available', hi: 'यह स्क्रीन उपलब्ध नहीं है' },
      frNoHome: { en: 'There is no screen for your role. Ask the owner.', hi: 'आपकी भूमिका के लिए कोई स्क्रीन नहीं है। मालिक से पूछें।' },
      frNoSignIn: { en: 'Sign-in did not load', hi: 'साइन-इन नहीं खुला' },
      frSessionEnded: { en: 'Your session ended. Enter your passcode to carry on.', hi: 'आपका सत्र खत्म हो गया। आगे बढ़ने के लिए पासकोड डालें।' }
    });
  }

  /* ===== Homes: UX "The app, by role", fixed in the slice cut ================================================ */

  var HOMES = {
    owner:       { home: 'today',   tabs: ['today', 'inbox', 'money', 'fleet'] },
    supervisor:  { home: 'yard',    tabs: ['yard', 'tonight', 'inbox', 'fleet'] },
    crewmanager: { home: 'tonight', tabs: ['tonight', 'people'] },
    office:      { home: 'people',  tabs: ['people', 'reviews'] },
    mechanic:    { home: 'mywork',  tabs: null },
    store:       { home: 'counter', tabs: null },
    driver:      { home: 'me',      tabs: null },
    conductor:   { home: 'me',      tabs: null }
  };
  /* ui.md 9.1: from 1280px these three get the three-pane desk. Crew manager, store, mechanic and driver keep the
     centred phone layout at every width. */
  var DESK_ROLES = ['owner', 'supervisor', 'office'];
  var DESK_QUERY = '(min-width: 1280px)';

  function homes(role) {
    var h = HOMES[String(role)];
    return h ? { home: h.home, tabs: h.tabs ? h.tabs.slice() : null } : null;
  }

  /* ===== The registry ======================================================================================== */

  var screens = {};
  var sheets = {};
  var sheetControls = {};

  function screen(id, def) {
    if (!id || !def || typeof def.render !== 'function') throw new Error('App.screen: ' + id + ' needs a render(el, ctx)');
    if (screens[id]) throw new Error('App.screen: "' + id + '" is registered twice');
    screens[id] = def;
  }

  function defineSheet(name, fn, controls) {
    if (!name || typeof fn !== 'function') throw new Error('App.defineSheet: ' + name + ' needs a function');
    if (sheets[name]) throw new Error('App.defineSheet: "' + name + '" is registered twice');
    sheets[name] = fn;
    if (controls) sheetControls[name] = controls;
  }

  function controls() {
    var o = {}, k;
    for (k in screens) o[k] = screens[k].controls || {};
    for (k in sheetControls) o[k] = sheetControls[k];
    return o;
  }

  function registry() { return { screens: screens, sheets: sheets }; }

  /* ===== Lookups ============================================================================================= */

  function words() { return typeof W !== 'undefined' ? W : null; }
  function t(id, a) { return words().t(id, a); }
  function kit() { return typeof Kit !== 'undefined' ? Kit : null; }
  function sess() { return typeof Session !== 'undefined' ? Session : null; }
  function state() { return typeof S !== 'undefined' ? S : { user: null, route: null, cache: {} }; }
  function caps() { return root.Caps || null; }
  function role() { var u = state().user; return u && u.role ? String(u.role) : ''; }
  function doc() { return root.document; }
  function reduced() { return typeof root.matchMedia === 'function' && root.matchMedia('(prefers-reduced-motion: reduce)').matches; }

  /* ===== ctx: what a screen or a sheet is handed ============================================================= */

  /* Every field is read live (rows from S.cache at the moment of the call), so a ctx kept by a sheet across a sync
     still sees the new rows. `write` is DB.put and then a re-read of that one store, so the person's own save
     is on screen before the server has heard of it (the local-first rule v2 states). */
  function context(desk) {
    var r = role();
    var st = state();
    var c = {
      user: st.user,
      role: r,
      can: function (cap) { var C = caps(); return !!(C && C.can(r, cap)); },
      now: function () {
        var s = root.Sync;
        try { return (s && s.now) ? s.now() : Date.now(); } catch (e) { return Date.now(); }
      },
      rows: function (store) { var a = state().cache && state().cache[store]; return a || []; },
      load: function (names) {
        var Ca = root.Cache;
        return Promise.resolve(Ca ? Ca.load(names) : null).then(function () { return undefined; });
      },
      write: function (store, obj) {
        var D = root.DB;
        if (!D) return Promise.reject(new Error('no database'));
        return Promise.resolve(D.put(store, obj)).then(function (saved) {
          var Ca = root.Cache;
          return Promise.resolve(Ca ? Ca.load([store]) : null).then(function () {
            if (sess()) sess().redraw();
            return saved || obj;
          });
        });
      },
      open: function (name, args, originEl) { return sheet(name, args, originEl); },
      go: function (id) { return go(id); },
      redraw: function () { if (sess()) sess().redraw(); },
      desk: !!desk
    };
    return c;
  }

  /* ===== Sheets ============================================================================================== */

  /* App.sheet opens any module's sheet by name, resolved at the tap. A name nobody defined is the typo a
     cross-slice call can make and nothing checks until someone taps: it says so on screen and in the console,
     and does not throw into the tap handler. */
  function sheet(name, args, originEl) {
    var fn = sheets[name];
    if (!fn) {
      if (typeof console !== 'undefined' && console.warn) console.warn('[next] no sheet named "' + name + '"');
      if (kit() && words()) kit().toast(t('frNoSheet'));
      return null;
    }
    var K = kit();
    var spec = fn(args, context(isDesk()));
    if (!spec) return null;
    /* A sheet function may return the spec (the contract), or a handle it opened itself (it has .el and
       .close): both work. A spec may carry `onOpen(handle)`, called here right after the kit opens it, which is
       where a sheet wires Kit.on(handle.el, ...) -- the spec is all the sheet function has handed over, so
       without this nothing could be tapped. The kit ignores keys it does not know. */
    if (spec.el && typeof spec.close === 'function') return spec;
    var open = function (s) {
      var o = {};
      for (var k in s) o[k] = s[k];
      if (!o.name) o.name = name;
      if (originEl && !o.origin) o.origin = originEl;
      var h = K.sheet.open(o);
      if (h && typeof s.onOpen === 'function') s.onOpen(h);
      return h;
    };
    if (typeof spec.then === 'function') return spec.then(function (s) { return s ? open(s) : null; });
    return open(spec);
  }

  /* ===== Layout ============================================================================================== */

  var mm = null;
  function wide() {
    if (typeof root.matchMedia !== 'function') return false;
    if (!mm) mm = root.matchMedia(DESK_QUERY);
    return !!mm.matches;
  }
  /* The desk is N7's. Without it (not loaded, not landed) the phone layout stands in, which is the honest failure:
     a person at a wide screen still has every place. */
  function deskAvailable() { return !!(root.Desk && typeof root.Desk.mount === 'function'); }
  function isDesk() { return !!state().user && DESK_ROLES.indexOf(role()) >= 0 && wide() && deskAvailable(); }

  /* ===== Drawing ============================================================================================= */

  var els = { app: null, frame: null, screen: null, tabs: null, gate: null };
  var wired = false;
  var deskUp = false;
  var scrolls = {};            // each tab keeps its own scroll position (4.12)
  var shown = null;            // the screen id now in #screen
  var lastUser = null;         // who was signed in when a session ended, and where they were: the PIN returns them
  var lastRoute = null;

  function build() {
    var app = doc().getElementById('app');
    if (!app) return false;
    els.app = app;
    if (!els.frame) {
      app.innerHTML =
        '<div id="frame" class="fr-frame" hidden>' +
        '<main id="screen" class="fr-screen" tabindex="-1"></main>' +
        '<div id="tabs"></div></div>' +
        '<div id="gate" class="fr-gate" hidden></div>';
      els.frame = doc().getElementById('frame');
      els.screen = doc().getElementById('screen');
      els.tabs = doc().getElementById('tabs');
      els.gate = doc().getElementById('gate');
    }
    if (!wired) {
      wired = true;
      var K = kit();
      /* One delegated click on the whole app. The screens wire their own roots; these two acts belong to the
         frame whatever the screen is: the avatar every home header carries, and the tab bar. */
      K.on(app, 'profile', function (el) { sheet('profile', undefined, el); });
      K.on(app, 'tab', function (el) { tab(String(el.args)); });
      K.on(app, 'signOutNow', function () { signOut(); });
      if (typeof root.matchMedia === 'function') {
        wide();
        var q = mm;
        var onSwitch = function () { if (state().user && sess()) sess().redraw({ route: true }); };
        if (q.addEventListener) q.addEventListener('change', onSwitch); else if (q.addListener) q.addListener(onSwitch);
      }
    }
    return true;
  }

  function tabItems(h) {
    var ctx = context(false);
    return h.tabs.map(function (id) {
      var d = screens[id];
      var count = 0;
      if (d && typeof d.count === 'function') { try { count = Number(d.count(ctx)) || 0; } catch (e) { count = 0; } }
      else if (id === 'inbox') count = inboxCount(ctx);
      return { id: id, label: d && d.word ? t(d.word) : id, icon: d && d.icon ? d.icon : 'list', count: count };
    });
  }

  /* The Inbox tab's badge is how many things need the owner (4.12). N4 exports the pure rule; it is asked at
     draw time so a missing module is a tab with no badge, not an error. */
  function inboxCount(ctx) {
    var N = root.NextInbox;
    if (!N || typeof N.rows !== 'function') return 0;
    try { var rows = N.rows(state().cache || {}, ctx.role, ctx.now()); return rows ? rows.length : 0; } catch (e) { return 0; }
  }

  function place(h) {
    var id = state().route;
    if (id && (id === h.home || (h.tabs && h.tabs.indexOf(id) >= 0))) return id;
    return h.home;
  }

  function drawScreen(id, ctx) {
    var el = els.screen;
    var def = screens[id];
    var K = kit();
    if (shown) scrolls[shown] = el.scrollTop;
    el.setAttribute('data-screen', id);
    if (!def) {
      el.innerHTML = '<div class="fr-pad">' + K.empty({ icon: 'warning', title: t('frNoScreen') }) + '</div>';
    } else {
      def.render(el, ctx);
    }
    el.scrollTop = scrolls[id] || 0;
    shown = id;
  }

  /* draw: the first paint after a sign-in, a tab, a redraw after data arrived, a switch across 1280px. Session
     calls it (hooks.draw) and never writes markup itself. */
  function draw(opts) {
    if (!build()) return;
    var st = state();
    if (!st.user) return;
    var h = homes(st.user.role);
    var K = kit();
    els.frame.hidden = false;
    if (!h) {
      /* A role this app has no home for. Said, with the one way out: never a blank frame. */
      els.frame.className = 'fr-frame';
      els.screen.innerHTML = '<div class="fr-pad">' + K.empty({ icon: 'lock', title: t('frNoHome') }) +
        K.button({ label: t('signOut'), kind: 'secondary', act: 'signOutNow' }) + '</div>';
      els.tabs.innerHTML = '';
      return;
    }
    var wasDesk = deskUp;
    if (isDesk()) {
      els.frame.className = 'fr-frame fr-desk';
      els.tabs.innerHTML = '';
      var dctx = context(true);
      /* Mounted once; later draws ask it to redraw if it can. A desk without redraw() is mounted again, which is
         correct and loses its selection: said in the report so N7 can offer one. */
      if (deskUp && typeof root.Desk.redraw === 'function') root.Desk.redraw(dctx);
      else { if (deskUp) root.Desk.unmount(); root.Desk.mount(els.screen, dctx); }
      deskUp = true;
    } else {
      if (wasDesk) { if (root.Desk && root.Desk.unmount) root.Desk.unmount(); deskUp = false; shown = null; }
      var id = place(h);
      state().route = id;
      els.frame.className = 'fr-frame' + (h.tabs ? ' fr-has-tabs' : '');
      var ctx = context(false);
      drawScreen(id, ctx);
      els.tabs.innerHTML = h.tabs ? K.tabbar({ items: tabItems(h), on: id }) : '';
    }
    if (opts && opts.entered) unlock();
  }

  /* A tab. Instant, nothing animates (4.12). Tapping the one already open goes to its top and clears its search. */
  function tab(id) {
    var st = state();
    var h = homes(st.user && st.user.role);
    if (!h || !h.tabs || h.tabs.indexOf(id) < 0) return;
    if (id === st.route) {
      var behavior = reduced() ? 'auto' : 'smooth';
      if (els.screen.scrollTo) els.screen.scrollTo({ top: 0, behavior: behavior }); else els.screen.scrollTop = 0;
      var box = els.screen.querySelector('.k-search-in');
      if (box && box.value) {
        box.value = '';
        var ev = doc().createEvent('Event');
        ev.initEvent('input', true, false);
        box.dispatchEvent(ev);
      }
      return;
    }
    st.route = id;
    if (sess()) sess().redraw({ route: true });
  }

  function go(id) {
    var st = state();
    var h = homes(st.user && st.user.role);
    if (!h || (id !== h.home && (!h.tabs || h.tabs.indexOf(id) < 0))) {
      if (typeof console !== 'undefined' && console.warn) console.warn('[next] ' + role() + ' has no place "' + id + '"');
      return false;
    }
    st.route = id;
    if (sess()) sess().redraw({ route: true });
    return true;
  }

  /* ===== The gate: sign-in, and the unlock ================================================================== */

  function closeSheets() {
    var K = kit();
    var guard = 4;
    while (guard-- > 0 && K.sheet.top()) K.sheet.close();
  }

  /* Session.hooks.askPin: nobody is signed in. user is the person to open the PIN pad on (a chosen sign-out, or a
     session that ended -- note 'ended' says why), or null for a device that has no one yet: the last person
     who signed in here if there is one (UX Sign-in B), else the welcome (A). */
  function askPin(user, note) {
    if (!build()) return;
    var K = kit();
    if (note === 'ended' && user) { lastUser = user.id; lastRoute = state().route || shown; } else if (!note) { lastUser = null; lastRoute = null; }
    closeSheets();
    if (deskUp && root.Desk && root.Desk.unmount) { root.Desk.unmount(); }
    deskUp = false;
    shown = null;
    var wasUp = !els.frame.hidden;
    els.frame.hidden = true;
    els.screen.innerHTML = '';
    els.tabs.innerHTML = '';
    var g = els.gate;
    g.className = 'fr-gate';
    g.innerHTML = '';
    g.hidden = false;
    var SI = root.SignIn;
    if (!SI || typeof SI.mount !== 'function') {
      g.innerHTML = '<div class="fr-pad">' + K.error({ title: t('frNoSignIn') }) + '</div>';
      return;
    }
    var spec;
    if (user && user.id) {
      spec = { step: 'back', userId: user.id };
      if (note === 'ended') spec.note = t('frSessionEnded');
    } else {
      var recent = [];
      try { recent = (SI.recent && SI.recent()) || []; } catch (e) { recent = []; }
      spec = recent.length ? { step: 'back', userId: recent[0] } : { step: 'welcome' };
    }
    /* Back to the pad for the same person after a chosen sign-out is a crossfade (UX Sign-in D, --d-base). */
    if (wasUp && !reduced()) { g.classList.add('fr-gate-in'); void g.offsetWidth; g.classList.add('fr-gate-on'); }
    SI.mount(g, spec);
  }

  /* Row M11. The frame has been drawn under the gate (draw(opts.entered)), so the gate goes out and the frame
     comes in together, starting only after the frame has painted once: two animation frames. */
  function unlock() {
    var f = els.frame, g = els.gate;
    if (!g || g.hidden || !g.firstChild) { if (g) g.hidden = true; return; }
    f.classList.add('fr-unlock-pre');
    var raf = root.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); };
    raf(function () { raf(function () {
      f.classList.remove('fr-unlock-pre');
      f.classList.add('fr-unlock-in');
      g.classList.add('fr-unlock-out');
      setTimeout(function () {
        f.classList.remove('fr-unlock-in');
        g.className = 'fr-gate';
        g.innerHTML = '';
        g.hidden = true;
        if (els.screen && els.screen.focus) els.screen.focus({ preventScroll: true });
      }, 280);
    }); });
  }

  /* ===== Entering and leaving ================================================================================ */

  /* SignIn.mount calls this with the person it has let in. A session that ended and was answered by the same
     person returns them to the place they were on, if their role still has it. */
  function enter(user) {
    if (user && lastUser === user.id && lastRoute) state().route = lastRoute;
    else state().route = null;
    lastUser = null; lastRoute = null;
    return sess().enter(user);
  }

  function signOut() { return sess().signOut(); }

  /* ===== start =============================================================================================== */

  var started = false;
  function start() {
    if (started) return;
    started = true;
    if (!build()) { started = false; return; }
    /* The two hooks are the whole of the frame's side of Session. */
    sess().start({ draw: draw, askPin: askPin });
  }

  var api = {
    screen: screen,
    defineSheet: defineSheet,
    sheet: sheet,
    homes: homes,
    controls: controls,
    enter: enter,
    signOut: signOut,
    isDesk: isDesk,
    registry: registry,
    context: context,
    start: start,
    /* test seams */
    _draw: draw,
    _askPin: askPin,
    HOMES: HOMES
  };

  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return api; }

  /* Started when the document has been parsed, not when this file ends: the screens, sign-in and desk are scripts
     after this one, and a microtask between two scripts is enough to call SignIn before it exists. */
  if (root && root.document && root.document.getElementById) {
    var boot = function () { if (root.document.getElementById('app')) start(); };
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
