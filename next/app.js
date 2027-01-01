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
 * and two for sheets (insurance spec 2.2):
 *   App.onData(fn) -> off()               called after every draw: an open sheet is told a sync landed
 *   App.swap(h, name, args, opts)         a sheet from inside a sheet: h leaves, the new one takes its place, h comes back after
 * and the slot seam the gaps slices draw through (saathi-next-gaps-ui.md 2.1):
 *   App.slot(name, entry | [entry])      a slice adds a row to a place an existing screen drew a hook for
 *   App.slotRows(name, ctx, rec)         the host asks for the Kit.row strings (or the group's link) of that hook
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
      /* Shared words for the gaps slices (saathi-next-gaps-ui.md 10), prefix sh. */
      shSaving: { en: 'Saving', hi: 'सहेज रहे हैं' },
      shNotSaved: { en: 'Not saved. Try again.', hi: 'सहेजा नहीं गया। फिर कोशिश करें।' },
      shSavedPhone: { en: 'Saved on this phone. It will send when there is a signal.', hi: 'इस फ़ोन पर सहेजा। सिग्नल मिलने पर चला जाएगा।' },
      shOffline: { en: 'Needs a connection', hi: 'इंटरनेट चाहिए' },
      shNotSent: { en: 'Not sent yet', hi: 'अभी भेजा नहीं गया' },
      shMore: { en: 'Show {0} more', hi: '{0} और दिखाएँ' },
      shUpdated: { en: 'Updated {0}', hi: '{0} अपडेट हुआ' },
      shNothing: { en: 'Nothing matches {0}', hi: '{0} से कुछ नहीं मिला' },
      shCouldNot: { en: 'Could not load {0}', hi: '{0} लोड नहीं हुआ' },
      shRefresh: { en: 'Could not refresh · {0}', hi: 'ताज़ा नहीं हुआ · {0}' },
      shNoOpen: { en: 'You cannot open this', hi: 'आप इसे नहीं खोल सकते' },
      shAsk: { en: 'Ask the owner if you need it.', hi: 'ज़रूरत हो तो मालिक से पूछें।' },
      frSessionEnded: { en: 'Your session ended. Enter your passcode to carry on.', hi: 'आपका सत्र खत्म हो गया। आगे बढ़ने के लिए पासकोड डालें।' }
    });
  }

  /* ===== Homes: UX "The app, by role", fixed in the slice cut ================================================ */

  var HOMES = {
    owner:       { home: 'today',   tabs: ['today', 'inbox', 'money', 'fleet'] },
    supervisor:  { home: 'yard',    tabs: ['yard', 'tonight', 'inbox', 'fleet'] },
    crewmanager: { home: 'tonight', tabs: ['tonight', 'diesel', 'people', 'reviews'] },
    office:      { home: 'people',  tabs: ['people', 'insurance', 'reviews'] },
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

  /* ===== Slots ================================================================================================ */

  /* A slot is a named hook an existing screen draws once; a slice adds rows to it from its own file and never edits
     the host. An entry is { cap, sheet, args, title, sub, icon, right, control, order, link }:
       cap      required. The entry is dropped unless ctx.can(cap). No cap, no row: deny by default, so a slice that
                forgets its capability draws for nobody, not for everybody.
       title / sub / right / args   a value, or a function (ctx, rec) -> value. A title that gives null drops the row
                ("Make PINs (0)", "Link GPS" on a matched bus).
       order    integer, ascending. The order does not depend on which script loaded first; ties keep load order.
       link     true: the entry is the group head's link (slotLink), not a row.
       sheet    absent: an information row, no act and no chevron.
     The host wires one Kit.on(el, 'slot', ...) that calls ctx.open(b.args.sheet, b.args.args, b). */
  var slots = {};

  function slot(name, entry) {
    if (!name) throw new Error('App.slot: needs a slot name');
    var list = Array.isArray(entry) ? entry : [entry];
    list.forEach(function (e) {
      if (!e || typeof e !== 'object') throw new Error('App.slot: "' + name + '" needs an entry object');
      (slots[name] = slots[name] || []).push(e);
    });
  }

  function val(v, ctx, rec) { return typeof v === 'function' ? v(ctx, rec) : v; }

  /* the entries that survive the cap test and the null-title test, in order, resolved to plain values */
  function slotEntries(name, ctx, rec) {
    var out = [];
    (slots[name] || []).forEach(function (e, i) {
      if (typeof e.cap !== 'string' || !e.cap || !ctx || typeof ctx.can !== 'function' || !ctx.can(e.cap)) return;
      var title;
      try { title = val(e.title, ctx, rec); } catch (x) { title = null; }
      if (title === null || title === undefined || title === '') return;
      out.push({ e: e, i: i, title: title, ord: typeof e.order === 'number' ? e.order : 1000 });
    });
    out.sort(function (a, b) { return a.ord - b.ord || a.i - b.i; });
    return out;
  }

  /* `range` [from, below]: only the entries whose order is in it, for a host with rows of its own in between. */
  function slotRows(name, ctx, rec, range) {
    var K = kit();
    return slotEntries(name, ctx, rec).filter(function (x) { return !x.e.link && (!range || (x.ord >= range[0] && x.ord < range[1])); }).map(function (x) {
      var e = x.e, o = { title: x.title, act: undefined };
      var sub = val(e.sub, ctx, rec), right = val(e.right, ctx, rec);
      if (sub !== null && sub !== undefined && sub !== '') o.sub = sub;
      if (right !== null && right !== undefined && right !== '') o.right = right;
      if (e.icon) o.icon = { name: e.icon, tone: 'grey' };
      if (e.control) o.control = e.control;
      if (e.sheet) {
        o.act = 'slot';
        o.chevron = true;
        o.args = { sheet: e.sheet, args: val(e.args, ctx, rec) };
      }
      return K.row(o);
    });
  }

  /* The group head's link, for an entry with link:true: { label, act, args } in the shape Kit.group takes as
     head.link, or null when there is none for this reader. The host passes it as head: { title, link }. */
  function slotLink(name, ctx, rec) {
    var found = slotEntries(name, ctx, rec).filter(function (x) { return x.e.link; })[0];
    if (!found) return null;
    var e = found.e;
    var l = { label: found.title, act: 'slot', args: { sheet: e.sheet, args: val(e.args, ctx, rec) } };
    if (e.control) l.control = e.control;
    return l;
  }

  /* A whole slot as its own group (no head unless the host gives one), or '' when no entry survives: the host
     pastes the result in and never has to test for emptiness. */
  function slotGroup(name, ctx, rec, head) {
    var rows = slotRows(name, ctx, rec);
    if (!rows.length) return '';
    return kit().group({ head: head, rows: rows });
  }

  /* The + beside a search box (busesTool, peopleTool): the first entry that survives, drawn as the sh-plus button
     (next/sheets/sheets.css), its title as the aria-label. '' when the reader has no entry, so a role without the
     capability sees the search box alone, exactly as before. */
  function slotTool(name, ctx, rec) {
    var found = slotEntries(name, ctx, rec).filter(function (x) { return !x.e.link && x.e.sheet; })[0];
    if (!found) return '';
    var e = found.e, K = kit();
    return '<button type="button" class="sh-plus" data-act="slot" data-args="' + K.esc(JSON.stringify({ sheet: e.sheet, args: val(e.args, ctx, rec) })) + '" data-json="1"' +
      (e.control ? ' data-control="' + K.esc(e.control) + '"' : '') + ' aria-label="' + K.esc(found.title) + '">' + root.Icon('plus', 18) + '</button>';
  }

  /* The one handler every slot host wires: Kit.on(el, 'slot', App.slotOpen(ctx)). */
  function slotOpen(ctx) {
    return function (b) { var a = b.args || {}; usageCount('acts', 'slot:' + a.sheet); ctx.open(a.sheet, a.args, b); };
  }

  /* ===== The usage counter (saathi-next-owner-yes S10, ui 6.4) ================================================== */

  /* Saathi Next writes the `usage` store in v1's row shape, so "Who opened what" has something to read. Three rules,
     each of which a later edit could break without anyone seeing it:
       1. CODE NAMES ONLY. A key is a registered screen id or sheet name plus a fixed suffix, checked by usageKey()
          against the registry. Nothing typed, no label, no argument and no id from `args` is ever a key: nothing here
          listens to `input`, and the only event read is the tap on a sheet's primary button, for the button and not for
          what the person typed. test_next_s10.js types a marker into three sheets and fails if it reaches the row.
       2. THE `n:` PREFIX on every key tells Saathi Next use apart from v1's rows, which share the store and the shape.
       3. WRITES ARE LOW-RATE: counts collect in memory, and go out every 20 s while there is anything new, and when
          the page is hidden. The row is read again before the put and the counts are added to what is there (the
          server merges with max, so one person on two phones on one day is under-counted; the sheet says so). */
  var USAGE_ACTS = ['importExcel:add', 'companyBill:copy', 'seg:money', 'seg:stock', 'seg:people', 'seg:fuel', 'seg:reviews', 'seg:buses',
    'bill:read', 'part:level', 'supplier:details', 'trip:expenses', 'trip:close'];       // the named acts that are not a slot tap or a save
  var USAGE_MS = 20000;
  var usageQ = {};                                          // row id -> counts not yet written
  var usageTimer = null, usageWired = false;

  function usageDay(ms) {
    var d = new Date(ms);
    return d.getFullYear() + '-' + (d.getMonth() < 9 ? '0' : '') + (d.getMonth() + 1) + '-' + (d.getDate() < 10 ? '0' : '') + d.getDate();
  }

  /* bucket 'screens': a registered screen id or sheet name. bucket 'acts': 'slot:' + a sheet, a sheet or screen +
     ':save', or one of the two named acts. Anything else is not counted (null). */
  function usageKey(bucket, name) {
    name = String(name);
    if (bucket === 'screens') return (screens[name] || sheets[name]) ? 'n:' + name : null;
    var m = /^slot:(.+)$/.exec(name);
    if (m) return sheets[m[1]] ? 'n:' + name : null;
    m = /^(.+):save$/.exec(name);
    if (m) return (sheets[m[1]] || screens[m[1]]) ? 'n:' + name : null;
    return USAGE_ACTS.indexOf(name) >= 0 ? 'n:' + name : null;
  }

  function usageCount(bucket, name) {
    var u = state().user;
    if (!u || !u.id) return;                                // nothing is counted before sign-in
    var key = usageKey(bucket, name);
    if (key === null) return;
    var now = Date.now(), date = usageDay(now), id = u.id + '|' + date;
    var q = usageQ[id];
    if (!q) q = usageQ[id] = { id: id, userId: u.id, name: u.name, role: u.role, date: date, screens: {}, acts: {}, taps: 0, firstAt: now, lastAt: now };
    q[bucket][key] = (q[bucket][key] || 0) + 1;
    if (bucket === 'acts') q.taps++;
    q.lastAt = now;
    usageStart();
  }

  function usageStart() {
    if (usageWired) return;
    usageWired = true;
    if (typeof setInterval === 'function') {
      usageTimer = setInterval(function () { usageFlush(); }, USAGE_MS);
      if (usageTimer && typeof usageTimer.unref === 'function') usageTimer.unref();
    }
    var d = doc();
    if (d && d.addEventListener) {
      d.addEventListener('visibilitychange', function () { if (d.hidden) usageFlush(); });
      if (root.addEventListener) root.addEventListener('pagehide', function () { usageFlush(); });
    }
  }

  function usageAdd(into, from) {
    ['screens', 'acts'].forEach(function (b) {
      var o = into[b] = into[b] || {};
      Object.keys(from[b] || {}).forEach(function (k) { o[k] = (Number(o[k]) || 0) + from[b][k]; });
    });
    into.taps = (Number(into.taps) || 0) + (from.taps || 0);
    into.lastAt = Math.max(Number(into.lastAt) || 0, from.lastAt || 0);
    into.firstAt = into.firstAt ? Math.min(Number(into.firstAt), from.firstAt) : from.firstAt;
  }

  /* Never throws and never blocks a tap: counting must not break the app (v1's own rule). A write that fails puts the
     counts back, but only for the person still signed in: a copy that has been switched away is not written into. */
  function usageFlush() {
    var D = root.DB, ids = Object.keys(usageQ), jobs = [];
    if (!D || !ids.length) return Promise.resolve();
    ids.forEach(function (id) {
      var q = usageQ[id];
      delete usageQ[id];
      jobs.push(Promise.resolve().then(function () { return D.get('usage', id); }).then(function (cur) {
        var row = cur || { id: id, userId: q.userId, name: q.name, role: q.role, date: q.date, screens: {}, acts: {}, slow: {}, taps: 0 };
        if (!row.slow) row.slow = {};
        usageAdd(row, q);
        return D.put('usage', row);
      }).then(null, function () {
        var u = state().user;
        if (!u || u.id !== q.userId) return;
        var back = usageQ[id];
        if (back) usageAdd(back, q); else usageQ[id] = q;
      }));
    });
    return Promise.all(jobs).then(function () { return undefined; });
  }

  /* Hooked on a sheet's own element: a tap on its primary button, then the sheet closing within 10 s, is a save.
     A Save that fails leaves the sheet open, so it is not counted; a primary that only closes ("Done") is counted
     as a save of that sheet, which is a fair thing to call the person finishing it. */
  function usageWatch(name, spec) {
    var st = { tapped: 0 }, orig = spec.onClose;
    spec.onClose = function () {
      if (st.tapped && Date.now() - st.tapped < 10000) usageCount('acts', name + ':save');
      if (orig) orig();
    };
    return function (el) {
      if (!el || !el.addEventListener) return;
      el.addEventListener('click', function (ev) {
        var b = ev && ev.target && ev.target.closest ? ev.target.closest('.k-sheet-act .k-btn-primary') : null;
        if (b && b.getAttribute('aria-disabled') !== 'true') st.tapped = Date.now();
      });
    };
  }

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
  /* resolves when no press is on (kit.js afterPress): at once, or just after the one that is */
  function noPress() {
    return new Promise(function (go) {
      var K = kit();
      if (K && K.afterPress) K.afterPress(function () { go(); }); else go();
    });
  }

  /* ===== ctx: what a screen or a sheet is handed ============================================================= */

  /* Every field is read live (rows from S.cache at the moment of the call), so a ctx kept by a sheet across a sync
     still sees the new rows. `write` is DB.put and then a re-read of that one store, so the person's own save
     is on screen before the server has heard of it (the local-first rule v2 states).
     Its third argument is DB.put's `own`, or { own, early }. early(record) runs as soon as the record is on the device,
     before the re-read, which is the slow part of a save: for a form that goes back at once (the diesel calendar, UI 2.3).
     From then on the save has happened, so nothing that fails after it, early itself included, is handed back as a failed
     save: it would be saved a second time. It is logged. */
  function clockNow() {
    var s = root.Sync;
    try { return (s && s.now) ? s.now() : Date.now(); } catch (e) { return Date.now(); }
  }
  function context(desk) {
    var r = role();
    var st = state();
    var c = {
      user: st.user,
      role: r,
      can: function (cap) { var C = caps(); return !!(C && C.can(r, cap)); },
      now: clockNow,
      rows: function (store) { var a = state().cache && state().cache[store]; return a || []; },
      /* Read, and handed over when nobody is pressing: a sheet that asked for its stores draws itself again with them,
         and that draw would take the button from under the finger. */
      load: function (names) {
        var Ca = root.Cache;
        return Promise.resolve(Ca ? Ca.load(names) : null).then(noPress, function (e) { return noPress().then(function () { throw e; }); });
      },
      write: function (store, obj, opts) {
        var D = root.DB;
        if (!D) return Promise.reject(new Error('no database'));
        var own = typeof opts === 'string' ? opts : opts && opts.own;
        var early = opts && typeof opts.early === 'function' ? opts.early : null;
        function late(e) { if (typeof console !== 'undefined' && console.error) console.error('[next] after a save', e); }
        return Promise.resolve(D.put(store, obj, own)).then(function (saved) {
          var rec = saved || obj;
          if (early) { try { early(rec); } catch (e) { late(e); } }
          var shown = new Promise(function (go) { go(root.Cache ? root.Cache.load([store]) : null); }).then(function () {
            if (sess()) sess().redraw();
            return rec;
          });
          return early ? shown.then(null, function (e) { late(e); return rec; }) : shown;
        });
      },
      /* Several records of one store as write() writes one: one transaction (DB.putMany), so a cut part way keeps all of
         them or none, and one read of the store again after it. The crew hazri's Leave of up to 61 nights was a
         transaction and a whole re-read of the store per night: 61 re-reads, seconds of a PC answering late, and a
         power cut part way kept the first nights only (review the-floor-1 and the-floor-3). */
      writeMany: function (store, objs, opts) {
        var D = root.DB;
        if (!D || typeof D.putMany !== 'function') return Promise.reject(new Error('no database'));
        var early = opts && typeof opts.early === 'function' ? opts.early : null;
        function late(e) { if (typeof console !== 'undefined' && console.error) console.error('[next] after a save', e); }
        return Promise.resolve(D.putMany(objs.map(function (o) { return { store: store, obj: o }; }))).then(function () {
          if (early) { try { early(objs); } catch (e) { late(e); } }
          var shown = new Promise(function (go) { go(root.Cache ? root.Cache.load([store]) : null); }).then(function () {
            if (sess()) sess().redraw();
            return objs;
          });
          return early ? shown.then(null, function (e) { late(e); return objs; }) : shown;
        });
      },
      open: function (name, args, originEl) { return sheet(name, args, originEl); },
      go: function (id) { return go(id); },
      /* { arrived: true }: something came by itself, and a list that stands does not move under a hand (session.js redraw) */
      redraw: function (opts) { if (sess()) sess().redraw(opts && opts.arrived === true ? { arrived: true } : undefined); },
      arriving: arriving,
      desk: !!desk
    };
    return c;
  }

  /* ===== The first copy ====================================================================================== */

  /* On a first sign-in the stores fill page by page, in seconds on a good line and in minutes on a bad one, and a list
     that is empty meanwhile is empty because its rows are not here yet. A mechanic with seven jobs read "No job for you
     right now", and a supervisor "0 buses in the workshop" (review, 22 Dec 2026). So until the first copy is whole a
     screen calls nothing empty and gives no figure of the whole: it draws the kit's skeleton, as it does over a store
     it has not read, and says "Loading" where its count stands. The rows that have come are drawn as they come. The
     live app's Today does the same (v2/screens/today.js, audit A5).

     Session.replica().filling asks this of every poll. Here it is asked of the first copy alone:
       - once one whole sync is done (Sync's lastSyncAt, which each person's copy has of its own) it is never asked
         again, so a morning's catching up takes no list away;
       - it ends at the top of the server's table as it stood when the copy began. What is saved meanwhile puts that top
         up again and `filling` with it, and a tracker saves an event every few seconds;
       - it ends when the stores have been read again, not when the last page is on the device: in between, a screen
         would still say it of the rows it read before.
     A store that cannot be read has no part in it, so no screen waits for one.
     The GPS events come after everything else (PullApply's last pass) and can take as long again. Nothing waits for them
     but what is made of them alone. */
  var LOOK_MS = 300;
  var copies = { most: copyOf(null), gps: copyOf(null) };
  var plain = 0;               // how often the answer was given to somebody with no redraw of its own (see sheet())

  function copyOf(id) { return { who: id, top: 0, due: false, again: [] }; }
  function syncInfo() {
    var s = root.Sync;
    try { return s && s.info ? s.info() : null; } catch (e) { return null; }
  }
  function here(k, i) {
    var c = copies[k];
    if (!c.top) c.top = Number(i.tableMax) || 0;
    return !!i.lastSyncAt || (c.top > 0 && (k === 'gps' ? i.lastRevDeferred : i.lastRev) >= c.top);
  }

  /* ctx.arriving(redraw): '' when the first copy is on the device, else what to say of it: "Loading", or that it needs a
     connection. `redraw` is an open sheet's own, called once when the copy is here: Session draws the screen again and
     never a sheet. ctx.arriving(redraw, 'gpsevents') asks it of the GPS events. */
  function arriving(redraw, store) {
    var k = store === 'gpsevents' ? 'gps' : 'most', u = state().user, i = syncInfo();
    if (!u || !i) return '';
    if (copies[k].who !== u.id) copies[k] = copyOf(u.id);
    var c = copies[k];
    if (!c.due) {
      if (here(k, i)) return '';
      c.due = true;
      look(k);
    }
    if (typeof redraw !== 'function') plain++;
    else if (c.again.indexOf(redraw) < 0) c.again.push(redraw);
    return t(i.status === 'offline' || i.status === 'nosession' ? 'shOffline' : 'kitLoading');
  }
  function look(k) {
    var c = copies[k];
    setTimeout(function () {
      var u = state().user, i = syncInfo();
      if (c !== copies[k]) return;
      if (!u || u.id !== c.who || !i) { copies[k] = copyOf(null); return; }     // signed out, and the open sheets with it
      if (!here(k, i)) { look(k); return; }
      var ctx = context(false), done = function () {
        if (c !== copies[k]) return;
        var again = c.again;
        c.due = false;
        c.again = [];
        underTyping(function (onScreen) {
          again.forEach(function (fn) {
            try { fn(); } catch (e) { if (typeof console !== 'undefined' && console.error) console.error('[next] draw failed', e); }
          });
          /* Session leaves a screen alone while somebody types in a search box on it, and until they left the box it
             would say "Loading" over the rows that have come. So it is drawn now, and they type on. */
          if (onScreen) draw(); else ctx.redraw();
        });
      };
      ctx.load(Object.keys(state().cache || {})).then(done, done);
    }, LOOK_MS);
  }

  /* ===== Pages =============================================================================================== */

  /* The sheets that are read and not filled in. Such a sheet is drawn from its spec when it opens, and it went on saying
     what it said then. At the desk a person whose note had just been saved still had "No notes yet", a bus whose company
     had been saved "Not recorded", and a renamed person the old name; on the phone too a job card made from a bus was not
     among the bus's cards (real saves, 22 Dec 2026). What people do next is enter it again. So the open ones are drawn
     again with every redraw of the screen, which a save brings and a change made elsewhere too, and when the sheet over one
     closes: only if they say something else by then (kit.js renew), and scrolled to where they were.
     There are two kinds. The ones named here have nothing of their own: each is made again from its spec. One that keeps
     something, what is searched for or which list is on show, or that has more to draw than its body, says in its spec how it
     draws itself: `fresh(handle)`. The lists of bills, suppliers, passes, tyres and parts running low, every job card and
     the job card itself had no such thing, and a storekeeper's list said "Unpaid" of a bill the owner had paid while it was
     open (a review, the same day).
     A step or a list that stands in a sheet in place of its view (step.js; jobcard.js pickInto) is never drawn over: when
     it ends it draws the view itself, from the records as they are by then. (A step that is only read says how it is
     drawn again, step.js `fresh`.) A form is no page and has no `fresh`: what stands in its boxes would go.
     test_next_pages_browser.js. */
  var PAGES = ['bus', 'person', 'profile', 'yardMech', 'mechBoard', 'myScore', 'gpPiece', 'ctBill', 'moneyCategory', 'n4Costliest',
    'n4Bills', 'n4Challans', 'byCompany', 'companyBill', 'crewDocView'];
  var pages = [];              // the open ones, each as what draws it again; the one in front is last
  function drawPages() {
    if (!state().user) return;
    pages.slice().forEach(function (again) {
      try { again(); } catch (e) { if (typeof console !== 'undefined' && console.error) console.error('[next] draw failed', e); }
    });
  }
  /* a title, a sub-line or a body as it is put on the sheet: text, or { html } */
  function said(v) { return !v ? '' : v.html !== undefined ? String(v.html) : kit().esc(v); }

  /* ===== Sheets ============================================================================================== */

  /* App.sheet opens any module's sheet by name, resolved at the tap. A name nobody defined is the typo a
     cross-slice call can make and nothing checks until someone taps: it says so on screen and in the console,
     and does not throw into the tap handler. */
  function sheet(name, args, originEl, via) {
    var fn = sheets[name];
    if (!fn) {
      if (typeof console !== 'undefined' && console.warn) console.warn('[next] no sheet named "' + name + '"');
      if (kit() && words()) kit().toast(t('frNoSheet'));
      return null;
    }
    var K = kit();
    usageCount('screens', name);
    var was = plain;
    var spec = fn(args, context(isDesk()));
    var waits = plain !== was;                 // it says of something that it is still arriving, and is drawn once
    if (!spec) return null;
    /* A sheet function may return the spec (the contract), or a handle it opened itself (it has .el and
       .close): both work. A spec may carry `onOpen(handle)`, called here right after the kit opens it, which is
       where a sheet wires Kit.on(handle.el, ...) -- the spec is all the sheet function has handed over, so
       without this nothing could be tapped. It may carry `fresh(handle)` too (Pages, above). The kit ignores keys it does
       not know. */
    if (spec.el && typeof spec.close === 'function') { spec.name = name; spec.args = args; return spec; }
    var open = function (s) {
      var o = {}, h = null, run = s.onOpen;
      for (var k in s) o[k] = s[k];
      if (!o.name) o.name = name;
      if (originEl && !o.origin) o.origin = originEl;
      var wire = usageWatch(o.name, o), closed = o.onClose, page = PAGES.indexOf(name) >= 0, own = s.fresh;
      /* As it is now: by its own `fresh`, else made again and drawn if it says something else. `o` too: the desk draws a
         sheet again from it. A sheet whose own record had not come had nothing to wire until now, unless it has been closed
         or is under another. When the record went, the same name can give another sheet (a paper that was taken off its
         person: the form for a new one), and that one is not drawn in this one's place.
         (One that hands over a promise of its spec is not made again. None does.) */
      var again = function () {
        if (!h) return;
        if (h.el.__step && h.el.__step.fresh) h.el.__step.fresh();
        if (h.el.querySelector('.fl-backrow')) return;
        if (typeof own === 'function') { own(h); return; }
        var n = fn(args, context(isDesk()));
        if (!n || n.body === undefined || (n.name || name) !== o.name) return;
        ['title', 'sub'].forEach(function (k) {
          var line = h.el.querySelector('.k-sheet-' + k), was = said(o[k]);
          o[k] = n[k];
          if (line && said(n[k]) !== was) line.innerHTML = said(n[k]);
        });
        o.body = n.body;
        h.renew(n.body);
        if (typeof run !== 'function' && typeof n.onOpen === 'function') {
          run = n.onOpen;
          own = n.fresh;
          enlist();
          if (h.el.isConnected) run(h);
        }
      };
      var enlist = function () { if ((page || typeof own === 'function') && pages.indexOf(again) < 0) pages.push(again); };
      /* The kit and the desk run it themselves where a sheet opens after a question ("Discard this?"), and the desk each
         time it draws the sheet: that is where its handle is known in every case. */
      o.onOpen = function (x) {
        h = x;
        h.name = name;
        h.args = args;
        h.via = via || null;
        enlist();
        if (typeof run === 'function') run(x);
        if (waits) { waits = false; arriving(again); }              // ...so it is made again when the copy is here
      };
      o.onClose = function () {
        var i = pages.indexOf(again);
        if (i >= 0) pages.splice(i, 1);
        closed();
        /* the one under it is in front again: on the phone it stands there and may be pressed by now, at the desk it is
           drawn next, from its spec */
        if (K.afterPress) K.afterPress(drawPages); else drawPages();
      };
      /* the way back (App.swap): when this sheet closes, by any way, the one it replaced is opened again. The hook reads
         h.via when it runs, so swap can clear it on a sheet it closes itself */
      var onClosing = o.onClosing;
      o.onClosing = function () {
        if (onClosing) onClosing();
        if (h && h.via) comeBack(h.via);
      };
      var up = K.sheet.open(o);
      if (up) { wire(up.el); o.onOpen(up); }
      return up;
    };
    if (typeof spec.then === 'function') return spec.then(function (s) { return s ? open(s) : null; });
    return open(spec);
  }

  /* The kit's own wait before a closed sheet is gone is 270 ms; a new one opens after this. */
  var SWAP_MS = 300;

  /* The sheet a swap replaced comes back: the same name and args, and its own way back kept. Not after a sign-out
     (every sheet is closed then, and nobody is there to see it). */
  function comeBack(via) {
    setTimeout(function () { if (state().user) sheet(via.name, via.args, null, via.via); }, SWAP_MS);
  }

  /* App.swap(h, name, args, opts): a sheet opened from inside a sheet, with the way back. The kit's third sheet takes
     the second's place for good, so this closes h, opens the new one in its place and, when that closes, opens h
     again. opts: { el } the origin element, { back: false } close h and do not come back. Answers a promise of the
     new handle, or null when he chose Keep editing. */
  function swap(h, name, args, opts) {
    opts = opts || {};
    var K = kit();
    if (!h || h.pane || !K || (opts.back !== false && K.sheet.depth() < 2)) return Promise.resolve(sheet(name, args, opts.el));
    var go = function () {
      var via = opts.back !== false && h.name ? { name: h.name, args: h.args, via: h.via } : null;
      h.via = null;                         /* h is leaving for this one: its own way back is not taken now */
      h.close();
      return new Promise(function (resolve) {
        setTimeout(function () { resolve(sheet(name, args, opts.el, via)); }, SWAP_MS);
      });
    };
    if (typeof h.ask !== 'function') return go();
    return h.ask().then(function (ok) { return ok ? go() : null; });
  }

  /* ===== Data ================================================================================================ */

  var dataFns = [];

  /* App.onData(fn) -> off(). An open sheet is not told when a sync lands; draw() calls every fn once it has drawn.
     A sheet subscribes in onOpen and calls off() in onClose. */
  function onData(fn) {
    dataFns.push(fn);
    return function () {
      var i = dataFns.indexOf(fn);
      if (i >= 0) dataFns.splice(i, 1);
    };
  }

  function dataDrawn() {
    dataFns.slice().forEach(function (fn) { try { fn(); } catch (e) { /* one sheet's hook must not stop the others */ } });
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
    if (shown !== id) usageCount('screens', id);     // a screen is opened when it changes, not on every redraw of it
    if (!def) {
      el.innerHTML = '<div class="fr-pad">' + K.empty({ icon: 'warning', title: t('frNoScreen') }) + '</div>';
    } else {
      K.keepPlace(el, function () { def.render(el, ctx); });
    }
    el.scrollTop = scrolls[id] || 0;
    shown = id;
  }

  /* draw: the first paint after a sign-in, a tab, a redraw after data arrived, a switch across 1280px. Session
     calls it (hooks.draw) and never writes markup itself. */
  function draw(opts) {
    if (paint(opts)) dataDrawn();
  }

  /* true when something was drawn */
  function paint(opts) {
    if (!build()) return false;
    var st = state();
    if (!st.user) return false;
    var h = homes(st.user.role);
    var K = kit();
    els.frame.hidden = false;
    if (!h) {
      /* A role this app has no home for. Said, with the one way out: never a blank frame. */
      els.frame.className = 'fr-frame';
      els.screen.innerHTML = '<div class="fr-pad">' + K.empty({ icon: 'lock', title: t('frNoHome') }) +
        K.button({ label: t('signOut'), kind: 'secondary', act: 'signOutNow' }) + '</div>';
      els.tabs.innerHTML = '';
      return true;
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
      K.keepPlace(els.tabs, function () { els.tabs.innerHTML = h.tabs ? K.tabbar({ items: tabItems(h), on: id }) : ''; });
    }
    drawPages();
    if (opts && opts.entered) unlock();
    return true;
  }

  /* fn draws screens or sheets again, and somebody may be typing in a search box of one. A screen and a sheet keep what is
     searched for and put it in the new box; here the cursor is put back where it was. fn is told whether that box is on
     the screen (on the desk a sheet is too). */
  function underTyping(fn) {
    var box = doc() && doc().activeElement;
    if (!box || !box.classList || !box.classList.contains('k-search-in')) { fn(false); return; }
    var from = box.selectionStart, to = box.selectionEnd, within = box.closest('[data-sheet]') || doc();
    fn(!!box.closest('#screen'));
    var now = within.querySelector('#' + box.id);
    if (!now) return;
    now.focus({ preventScroll: true });
    now.setSelectionRange(from, to);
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
    var guard = 20;                                          // two sheets, and the pages on them (kit.js openPage)
    while (guard-- > 0 && K.sheet.top()) K.sheet.close();
  }

  /* Session.hooks.askPin: nobody is signed in. user is the person to open the PIN pad on (a chosen sign-out, or a
     session that ended -- note 'ended' says why), or null for a device that has no one yet: the last person
     who signed in here if there is one (UX Sign-in B), else the welcome (A). */
  var asked = 0;               // how often the gate has been put up: unlock() below
  function askPin(user, note) {
    if (!build()) return;
    asked++;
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
     comes in together, starting only after the frame has painted once: two animation frames. Somebody who signs out
     before it is over, or a session that ends then, has the gate up again: that one stays. It was emptied and hidden
     with the frame hidden too, and the page was blank until it was loaded again. */
  function unlock() {
    var f = els.frame, g = els.gate, was = asked;
    if (!g || g.hidden || !g.firstChild) { if (g) g.hidden = true; return; }
    f.classList.add('fr-unlock-pre');
    var raf = root.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); };
    raf(function () { raf(function () {
      f.classList.remove('fr-unlock-pre');
      if (was !== asked) return;
      f.classList.add('fr-unlock-in');
      g.classList.add('fr-unlock-out');
      setTimeout(function () {
        f.classList.remove('fr-unlock-in');
        if (was !== asked) return;
        /* The screen has the focus from here, unless somebody was quicker: what Tab has reached meanwhile, or the
           field of a page opened at once, keeps it. */
        var at = doc().activeElement, free = !at || at === doc().body || g.contains(at);
        g.className = 'fr-gate';
        g.innerHTML = '';
        g.hidden = true;
        if (free && els.screen && els.screen.focus) els.screen.focus({ preventScroll: true });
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

  /* An error nobody caught used to be silence: a button that did nothing (owner, 11 Dec). Now the person is told, once
     in 20 s at most. A lost connection is not this: sync says that itself, and a fetch that failed is left out. */
  var lastOops = 0;
  function oops(err) {
    var m = String((err && (err.message || err.name)) || err || '');
    if (/Failed to fetch|NetworkError|AbortError|Load failed|ResizeObserver/i.test(m)) return;
    if (typeof console !== 'undefined' && console.error) console.error('[next] uncaught', err);
    var now = Date.now();
    if (now - lastOops < 20000 || !kit() || !words()) return;
    lastOops = now;
    kit().toast(t('kitWentWrong'));
  }
  function watchErrors() {
    if (!root.addEventListener) return;
    root.addEventListener('error', function (ev) { if (ev && ev.target && ev.target !== root) return; oops(ev && (ev.error || ev.message)); });
    root.addEventListener('unhandledrejection', function (ev) { oops(ev && ev.reason); });
  }

  var started = false;
  function start() {
    if (started) return;
    started = true;
    watchErrors();
    root.Kit.setClock(clockNow);
    if (!build()) { started = false; return; }
    /* The three hooks are the whole of the frame's side of Session. */
    sess().start({ draw: draw, askPin: askPin, sheets: drawPages });
  }

  var api = {
    screen: screen,
    defineSheet: defineSheet,
    sheet: sheet,
    swap: swap,
    onData: onData,
    homes: homes,
    controls: controls,
    enter: enter,
    signOut: signOut,
    isDesk: isDesk,
    registry: registry,
    slot: slot,
    slotRows: slotRows,
    slotLink: slotLink,
    slotTool: slotTool,
    slotGroup: slotGroup,
    slotOpen: slotOpen,
    context: context,
    start: start,
    /* the usage counter: App.count('importExcel:add') for the two named acts, App.opened(id) for a place a host draws
       itself (the desk renders screens without drawScreen). Both take code names only; anything else is dropped. */
    count: function (act) { usageCount('acts', act); },
    opened: function (id) { usageCount('screens', id); },
    /* test seams */
    _usage: { key: usageKey, queue: function () { return usageQ; }, flush: usageFlush },
    _draw: draw,
    _askPin: askPin,
    _resetSlots: function () { slots = {}; },
    HOMES: HOMES
  };

  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return api; }

  /* Started when the document has been parsed, not when this file ends: the screens, sign-in and desk are scripts
     after this one, and a microtask between two scripts is enough to call SignIn before it exists. */
  if (root && root.document && root.document.getElementById) {
    /* A page that opens itself again starts nothing; index.html does that for an error until the app has started. */
    var boot = function () {
      if (root.__opensAgain || !root.document.getElementById('app')) return;
      start();
      root.__started = true;
    };
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
