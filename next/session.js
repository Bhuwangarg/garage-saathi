/* Saathi Next -- session. The non-UI half of v2/boot.js, for the app at /next/.
 *
 * Saathi Next runs on v2's data layer unchanged (v2/db.js, sync.js, pullapply.js, cache.js ...), so it has to do
 * what v2/boot.js does around them: own the state object `S` those modules read, settle the device once, restore or
 * receive a session, scope the replica to the person, wire sync, and read the stores. It does none of boot.js's
 * drawing: the frame (next/app.js) and the sign-in (next/signin.js) are somebody else's. This file calls them
 * through three hooks and never writes markup:
 *
 *   Session.hooks.draw({ route })   draw the frame now (the first paint; a redraw after data arrived)
 *   Session.hooks.askPin(user, note) show the PIN pad for this person, with the reason (an ended session)
 *   Session.hooks.sheets()          draw the open sheets alone: somebody is typing on the screen
 *
 * Each function below names the v2/boot.js function it reproduces, and says what it leaves out and why. Left out on
 * purpose, each one a v2 feature with its own audit history that Saathi Next has not asked for: the density
 * switch (the frame decides desk by width) and the route history (v2/history.js: sheets own the Back button here).
 * "Moving to a new build" (v2/boot.js watchBuild) is told differently: next/sw.js asks the server which build it is at
 * every open, so a deploy arrives with the next open; and a page that is not opened again for days, as on the office PC,
 * loads itself again while nobody is at it ("a page that nobody closes", below).
 *
 * `S` is a plain global on purpose. v2/cache.js reads it at call time ("cache.js needs boot.js (S)") and throws
 * when it is missing, so this file loads before anything calls Cache, and `Cache.scopeTo` runs before any read
 * (REV-AUTH F1, see enter()).
 *
 * Test: test_next_frame.js. */
var S = { user: null, route: null, stack: [], cache: {} };   // v2/boot.js: the same four fields, same owner-less shape

var Session = (function (root) {
  'use strict';

  var PRUNE_DELAY_MS = 8000;      // v2/boot.js PRUNE_DELAY_MS: housekeeping after the first paint, never before
  var REDRAW_MS = 120;            // v2/boot.js REDRAW_MS: redraws coalesce to one per tick of the poller

  var hooks = { draw: function () {}, askPin: function () {}, sheets: function () {} };
  var started = false;

  /* Every dependency is looked up when it is needed, never captured at load (v2/boot.js pick()): a script order
     mistake is then one failing call, not a blank page. */
  function pick(name) { return (root && root[name]) || null; }
  function db() { return (typeof DB !== 'undefined' && DB) || pick('DB'); }
  function sync() { return (typeof Sync !== 'undefined' && Sync) || pick('Sync'); }
  function cache() { return (typeof Cache !== 'undefined' && Cache) || pick('Cache'); }
  function pullApply() { return (typeof PullApply !== 'undefined' && PullApply) || pick('PullApply'); }
  function signin() { return pick('SignIn'); }

  /* ===== The replica, in one place (v2/boot.js replica) ===================================================== */

  /* `{ behind, complete, filling }`. The logic is boot.js's, line for line: a store this device could not read
     (Cache.unread) makes the replica incomplete, `filling` is narrower than `!complete` so a screen does not draw
     "loading" for ever over a store that cannot be read. */
  function replica() {
    var pa = pullApply(), s = sync();
    var i = (s && s.info) ? s.info() : {};
    if (!pa || !pa.replicaState) return { behind: 0, complete: false, filling: true };
    var r = pa.replicaState(i.lastRev, i.tableMax, i.notStored);
    r.filling = !pa.replicaState(i.lastRev, i.tableMax, 0).complete;
    var c = cache(), held = [];
    try { held = (c && c.unread) ? c.unread() : []; } catch (e) { held = []; }
    if (!held.length) return r;
    return { behind: r.behind, complete: false, filling: r.filling };
  }

  /* ===== Redraw, coalesced (v2/boot.js redraw, editing, redrawOnBlur) ======================================== */

  /* A field on the screen has the cursor: a redraw would throw away what is being typed. (boot.js editing(); the
     screen's scroll box here is #screen, as it is #screen there.) */
  function editing() {
    var d = root && root.document, a = d && d.activeElement;
    if (!a || !a.tagName || typeof a.closest !== 'function') return false;
    if (!/^(INPUT|TEXTAREA|SELECT)$/.test(String(a.tagName))) return false;
    return !!a.closest('#screen');
  }

  var waitingForBlur = false;
  function redrawOnBlur() {
    var d = root && root.document;
    if (waitingForBlur || !d || typeof d.addEventListener !== 'function') return;
    waitingForBlur = true;
    d.addEventListener('focusout', function gone() {
      setTimeout(function () {       // focusout fires BEFORE focus lands on the next field: look after it has
        if (editing()) return;
        d.removeEventListener('focusout', gone, true);
        waitingForBlur = false;
        redraw();
      }, 0);
    }, true);
  }

  /* A LIST DOES NOT MOVE UNDER A HAND ON ITS WAY (small rules R6c). A press that has begun is held (kit.js afterPress);
     between two presses, while somebody scrolls or brings a finger or the mouse to a row, what a pull brought moved the
     rows all the same, and the row under it was another. So what arrives waits until the page has had no pointermove,
     scroll or wheel for STILL_MS, and at most HELD_MS. On a page nobody touches nothing is later for it.
     The page is told of these with its next frame, and a machine that is short of time is late with that: a page under a
     moving hand looked still, and its rows moved (once on GitHub, 25 Dec 2026; the Inbox's list went down by a row 0.1 s
     after a report came). So a page that looks still is looked at again when a frame has come; what is drawn is not seen
     before that anyway. A page that nobody sees gets no frame, and is asked for none. */
  var STILL_MS = 600, HELD_MS = 3000;
  var movedAt = 0, held = null;          // held: what has arrived and waits for a still hand, { since, seen: a frame has come }
  if (root && root.document && typeof root.document.addEventListener === 'function') {
    ['pointermove', 'scroll', 'wheel'].forEach(function (name) {
      root.document.addEventListener(name, function () { movedAt = Date.now(); }, { capture: true, passive: true });
    });
  }
  function whenStill(it) {
    if (held !== it) return;             // drawn meanwhile, with something that did not wait
    var ends = it.since + HELD_MS, wait = Math.min(movedAt + STILL_MS, ends) - Date.now();
    function again() { whenStill(it); }
    if (wait > 0) { it.seen = false; setTimeout(again, wait); return; }
    if (!it.seen && ends > Date.now() && root && root.requestAnimationFrame && !(root.document && root.document.hidden)) {
      it.seen = true;
      root.requestAnimationFrame(again);
      setTimeout(again, ends - Date.now());        // hidden before its frame came
      return;
    }
    held = null;
    redraw();
  }

  var redrawTimer = null, routeChanged = false;
  /* opts.arrived: what comes by itself, which waits for a still hand (above): what a pull brought, and what sync has to
     say, the signal gone or back, a change refused. Any other redraw asked for meanwhile, a save or a tab, is the
     person's own: it draws at once and takes it with it.
     opts.route: the person moved (sign-in, sign-out, a tab). Anything else is a BACKGROUND redraw, and a background
     redraw never lands under a field that has the cursor, nor under a finger: a colleague's change that arrives while a
     row is being pressed is drawn once that press has had its click (kit.js afterPress). */
  function redraw(opts) {
    if (opts && opts.route) routeChanged = true;
    if (opts && opts.arrived) {
      if (!redrawTimer && held === null) { held = { since: Date.now(), seen: false }; whenStill(held); }
      return;
    }
    held = null;
    if (redrawTimer) return;
    redrawTimer = setTimeout(function () {
      redrawTimer = null;
      var moved = routeChanged, K = pick('Kit');
      routeChanged = false;
      if (moved || !K || !K.afterPress) draw(moved);
      else K.afterPress(drawBehind);
    }, REDRAW_MS);
  }
  function drawBehind() {
    if (redrawTimer) return;       // asked for again while it waited, or the press moved the person: that one draws this too
    draw(false);
  }
  function draw(moved) {
    /* The screen waits until the field is left. The open sheets do not: none of them draws over a field (app.js Pages). On
       the desk the box somebody searches in is on the screen, whether it is the list's or the sheet's beside it, and the
       sheet went on saying what was owed before the last bill for as long as the cursor stood there. */
    if (!moved && S.user && editing()) {
      redrawOnBlur();
      try { hooks.sheets(); } catch (e) { if (typeof console !== 'undefined' && console.error) console.error('[next] draw failed', e); }
      return;
    }
    /* A screen that throws must not stop the next redraw: the timer is already cleared. The console line is the
       half that matters (v2/boot.js, the same sentence). */
    try { hooks.draw({ route: moved }); } catch (e) {
      if (typeof console !== 'undefined' && console.error) console.error('[next] draw failed', e);
    }
  }

  /* ===== Reading the stores (v2/boot.js refresh) ============================================================= */

  /* Re-read what the screens already hold, then draw -- but only if some array changed, so a pull that changed
     nothing this device cares about costs nothing (audit A4). */
  function refresh() {
    var c = cache();
    var before = {}, k;
    for (k in S.cache) before[k] = S.cache[k];
    return Promise.resolve(c ? c.load() : null).then(function () {
      var now = S.cache || {};
      var names = Object.keys(now);
      var moved = names.length !== Object.keys(before).length;
      for (var j = 0; !moved && j < names.length; j++) moved = now[names[j]] !== before[names[j]];
      if (moved) redraw({ arrived: true });
    });
  }

  /* Pages that arrive while a pull is still draining. The first sync, and any pull of more than one page, used to call
     refresh() after EVERY page: each page re-read every store the screens hold that the page had touched, and redrew
     the whole screen. In the owner's first sync on a slow office PC that was 56 re-reads (5.8-7.6 s of Cache.load) and
     34 redraws (3.0-3.4 s) for 53 pages (speed audit #2a). The first page of a pull is still read at once: a poll, or
     the server answering a save made on this device, is one page, and is on screen as soon as it lands. The pages after
     it are read at most once every DRAIN_MS, and whatever is still owed is read the moment the pull ends (the status
     leaves 'syncing'), so the screen is never left behind the device for longer than that. A save made here does not
     come this way at all: ctx.write reads its own store and redraws (next/app.js). */
  var DRAIN_MS = 3000;
  var pages = 0, owed = false, readAt = 0, drainTimer = null;
  function readNow() {
    owed = false;
    readAt = Date.now();
    refresh().catch(function () {});
  }
  function pageApplied() {
    pages++;
    if (pages === 1) { readNow(); return; }
    owed = true;
    if (drainTimer) return;
    drainTimer = setTimeout(function () {
      drainTimer = null;
      if (owed) readNow();
    }, Math.max(0, readAt + DRAIN_MS - Date.now()));
  }
  function pullEnded() {
    pages = 0;
    if (drainTimer) { clearTimeout(drainTimer); drainTimer = null; }
    if (owed) readNow();
  }

  /* ===== The session (v2/boot.js restoreSession, actorHere) ================================================== */

  function actorHere(s) {
    if (s && typeof s.setActorHere === 'function') s.setActorHere('');
    else if (s && typeof s.setActor === 'function') s.setActor('');
  }

  /* The signed-in person, or null. The token carries the user id and its expiry, so the role is one get by id --
     never a store scan, because the frame must not wait for data. Resolves { user } when there is a good session,
     or { user: null, expired: <user> } when the session ran out (the PIN pad for the same person, with the reason;
     the data on the device is left where it is), or { user: null }. Measured against the SERVER's clock
     (Sync.now): a phone whose clock runs a day fast must not be sent to the PIN pad on every reload. */
  function restore() {
    var s = sync(), d = db();
    var id = (s && s.tokenUser) ? s.tokenUser() : '', session = tokenHere();
    if (!id || !d || !d.get) { S.user = null; actorHere(s); return Promise.resolve({ user: null }); }
    return Promise.resolve(d.get('users', id)).then(function (u) { return u || null; }, function () { return null; }).then(function (u) {
      if (!u) {
        /* A session for nobody this device can show: ended, and the PIN starts a new one (boot.js, the same case:
           the old app kept its sign-in under another name once and this app synced behind a blank sign-in). */
        if (picsOwed() !== 'out') picsOwed(session);
        if (s && typeof s.logout === 'function') s.logout();
        if (s && typeof s.setActor === 'function') s.setActor('');
        S.user = null;
        return { user: null };
      }
      var exp = (s && s.tokenExpiry) ? s.tokenExpiry() : 0;
      var now = (s && s.now) ? s.now() : Date.now();
      if (exp && exp <= now) {
        if (picsOwed() !== 'out') picsOwed(session);
        if (s && typeof s.logout === 'function') s.logout();
        actorHere(s);
        S.user = null;
        return { user: null, expired: u };
      }
      S.user = u;
      return { user: u };
    });
  }

  /* ===== Sync (v2/boot.js wireSync, statusChanged, reconnect) ================================================ */

  /* What Profile says of refused changes, and what it takes back when nobody is signed in any more. This file writes no
     markup; and what Profile could not say is still on its list. */
  function profile(name, a, b) {
    var P = pick('Profile');
    try { if (P && typeof P[name] === 'function') P[name](a, b); } catch (e) { /* the list still has it */ }
  }

  /* Five callbacks and the absence of a sixth (the one for discarded local edits: Sync.js B3 keeps the key in the
     outbox, so it can no longer fire, and a callback that cannot fire reads as handled conflicts). What replaces it
     is onRefused: a change the server did not take, said at once with its reason, because the person has read "saved"
     (v2/boot.js, the same callback, audit D17), and drawn, for Profile's "not accepted" row. */
  function wireSync() {
    var s = sync();
    if (!s || typeof s.start !== 'function') return false;
    s.start({
      /* v2/sync.js says 'syncing' as each tick's push or first page starts and something else when the tick ends, and
         every page of a drain arrives inside one tick. */
      onStatus: function (st) {
        if (st !== 'syncing') pullEnded();
        if (st === 'synced') { var KP = pick('Kit'); if (KP && KP.picsAgain) KP.picsAgain(); }      // pictures it did not give before
        statusChanged();
      },
      onApplied: function () { pageApplied(); },
      onRefused: function (n, reasons) { if (S.user) profile('refusedNow', n, reasons); redraw({ arrived: true }); },
      onStoreFail: function () { redraw({ arrived: true }); },
      /* 'sent': the card in this device's database holds the photo's link now, and a screen draws from S.cache,
         which still holds the bytes, so a redraw alone would say "Sending" again: read first. 'refused' the same,
         then drawn whatever the read finds. */
      onPhotos: function (what) {
        if (what === 'sent') { refresh().catch(function () {}); return; }
        if (what === 'refused') { refresh().catch(function () {}).then(function () { redraw({ arrived: true }); }); return; }
        redraw({ arrived: true });
      },
      onNoSession: function () { reconnect(); }
    });
    return true;
  }

  /* SIGNED IN WITH NO SESSION: on a PIN this device keeps, while the server could not be reached (the offline
     fallback of v2/login.js). Asked once at a time, quietly, so the moment the server answers they have a session
     and what they saved goes out. The question is the sign-in module's (v2/boot.js asks Login.quietSignIn); this
     asks SignIn.quietSignIn when N3 provides one, and when it does not there is nothing to ask: the person keeps
     working on the device, "Only on this phone" stays true, and the next sign-in with signal sends it. */
  var reconnecting = false, reconnectStopped = false;
  function reconnect() {
    if (reconnecting || reconnectStopped || !S.user) return;
    var L = signin();
    if (!L || typeof L.quietSignIn !== 'function') return;
    reconnecting = true;
    Promise.resolve(L.quietSignIn(S.user)).then(function (r) {
      reconnecting = false;
      if (r === 'refused') expireWhenFree();
      else if (r === 'unknown') reconnectStopped = true;
    }, function () { reconnecting = false; });
  }

  /* The sync status changed -- twice every four seconds on a device that is merely online. Not a redraw each time
     (audit A4: a cursor gone from a search box after one letter). Answered only for what the person can see
     change: this tab's person is no longer the device's, the server refused the session, or one of the facts a
     screen draws changed (the network went or came back, the first copy finished arriving). Drawn once the hand is
     still: at once, it took what had just arrived with it, and the list moved under a finger (25 Dec 2026). */
  var lastSig = null;
  function statusChanged() {
    var s = sync(), i = {};
    try { i = (s && s.info) ? s.info() : {}; } catch (e) { i = {}; }
    if (S.user && i.left) { leaveDevice(); return; }
    if (S.user && i.refused) { expireWhenFree(); return; }
    var r = replica();
    var sig = [i.status === 'offline' || !i.authed ? 'off' : 'on', r.complete ? 1 : 0, r.filling ? 1 : 0].join('|');
    if (sig !== lastSig) { lastSig = sig; redraw({ arrived: true }); }
  }

  /* ===== A session the server refused (v2/boot.js expireWhenFree, expire) ==================================== */

  /* The server answered a poll with 401 (the twelve hours ran out, or the PIN was changed elsewhere). The person
     is sent to the PIN pad for their own name, with a line saying why; their unsent work stays queued under their
     name. Not while they are typing or have a sheet open (taking the screen from under them would lose what they
     are entering): the moment they let go. */
  var expiring = null;
  function expireWhenFree() {
    if (expiring) return;
    var go = function () {
      expiring = null;
      if (!S.user) return;
      var sy = sync();
      try { if (sy && sy.info && sy.info().authed) return; } catch (e) { /* ask the pad */ }
      var d = root && root.document;
      var sheetOpen = !!(d && d.querySelector && d.querySelector('.k-sheet, .k-dialog'));
      if (editing() || sheetOpen) { expiring = setTimeout(go, 1000); return; }
      expire();
    };
    go();
  }

  function expire() {
    if (!S.user) return false;
    var who = S.user;
    actorHere(sync());              // nobody signs local edits until the PIN
    profile('forgetSaid');
    S.user = null;
    S.cache = {};
    S.route = null;
    hooks.askPin(who, 'ended');
    return true;
  }

  /* ===== A tab follows the device (v2/boot.js followDevice, leaveDevice, watchDevice) ======================== */

  /* One person is signed in on a device at a time. When it is no longer this tab's person (they signed out, or
     somebody else signed in, in another tab) this tab leaves at once and signs NOBODY out: no logout, no signer
     written, no kept PIN dropped -- the other tab did what was chosen there. A reload reads the device as it is. */
  var leaving = false;
  function followDevice() {
    if (leaving || !S.user) return;
    var s = sync(), gone = false;
    try { gone = !!(s && typeof s.leftDevice === 'function' && s.leftDevice()); } catch (e) { gone = false; }
    if (gone) leaveDevice();
  }
  function leaveDevice() {
    if (leaving) return;
    leaving = true;
    var s = sync();
    try { if (s && typeof s.leave === 'function') s.leave(); } catch (e) { /* the reload ends it anyway */ }
    profile('forgetSaid');
    S.user = null; S.cache = {}; S.route = null;
    try { root.location.reload(); return; } catch (e) { /* drawn here instead */ }
    leaving = false;
    redraw({ route: true });
  }
  function watchDevice() {
    if (!root || typeof root.addEventListener !== 'function') return;
    var s = sync();
    var names = (s && s.personNames) || ['v2Token', 'v2SyncActor'];
    root.addEventListener('storage', function (e) {
      if (!e || e.key === null || names.indexOf(e.key) >= 0) followDevice();   // null: storage cleared in another tab
    });
    var d = root.document;
    if (d && typeof d.addEventListener === 'function') {
      d.addEventListener('visibilitychange', function () { if (!d.hidden) followDevice(); });
    }
    root.addEventListener('online', function () { outWait = FIRST_WAIT_MS; picturesOut(); });
  }

  /* ===== A page that nobody closes (v2/boot.js watchBuild) =================================================== */

  /* The office PC's page stands open for days, and a new build came with the next open and with nothing else: it ran the
     code of 24 Dec 2026 until the 27th, through eight releases. So a page that is left alone asks which build is newest,
     once each ASK_MS at most, and loads itself again when that is not its own. The worker answers (next/sw.js), with a
     build it has whole, so the page comes from this device, and the same person is back at the same tab, or the same place
     of the desk. The answer is always a fresh one: a page that may move asks first.
     LEFT ALONE: nobody has touched it for REST_MS. Out of sight AWAY_MS will do, for nobody sees it draw itself again.
     LONG_MS with something open, or a search in its box, for that is gone afterwards; a phone's camera, too, puts the page
     out of sight of the sheet that waits for the photo. LONG_MS also as it comes back into sight, for somebody is
     looking at it: a phone stops the clock of a page in its pocket, so that one can move at no other time. And never with
     something typed that is unsaved, nor for somebody let in by the PIN this phone keeps: they have no session, and would
     be asked for it again. */
  var LOOK_MS = 60000, ASK_MS = 1800000, REST_MS = 600000, AWAY_MS = 120000, LONG_MS = 3600000, BACK_MS = 3000;
  var MOVED = 'nextMoved';        // sessionStorage: what this tab loaded itself again for { to: the build, at, who, route, seg: the list of Fleet }
  var touchedAt = Date.now(), askedAt = 0;
  var away = 0;                   // for BACK_MS after it came back into sight: how long it had been left alone by then
  function touched() { touchedAt = Date.now(); away = 0; }
  function leftAlone() {
    var d = root.document, K = pick('Kit'), D = pick('Desk');
    if ((S.user && !sync().info().authed) || K.sheet.typed() || D.typed()) return false;
    var open = d.querySelector('.k-sheet, .k-dialog, .dk-d') ||
      Array.prototype.some.call(d.querySelectorAll('.k-search-in'), function (box) { return box.value; });
    return Date.now() - touchedAt + away >= (open || away ? LONG_MS : d.hidden ? AWAY_MS : REST_MS);
  }
  function askNewest() {
    if (!leftAlone() || Date.now() - askedAt < ASK_MS) return;
    askedAt = Date.now();
    root.navigator.serviceWorker.getRegistration().then(function (reg) {
      if (!reg || !reg.active) return;
      var line = new root.MessageChannel();
      line.port1.onmessage = function (e) { moveTo(e.data.build); };
      reg.active.postMessage({ type: 'gs-newest?' }, [line.port2]);
    }).catch(function () { /* asked again another time */ });
  }
  function moved() {
    try { return JSON.parse(root.sessionStorage.getItem(MOVED)) || {}; } catch (e) { return {}; }
  }
  /* Not twice for one build: what brought the old page back would do so again, and it must not go round. */
  function moveTo(build) {
    if (build === root.document.documentElement.getAttribute('data-build') || build === moved().to || !leftAlone()) return;
    var F = pick('NextFleet');
    try {
      root.sessionStorage.setItem(MOVED, JSON.stringify({ to: build, at: Date.now(), who: S.user && S.user.id, route: S.route, seg: F && F._state.seg }));
    } catch (e) { return; }
    root.location.reload();
  }
  function keepNew() {
    var d = root && root.document, nav = root && root.navigator;
    if (!d || typeof d.addEventListener !== 'function' || !nav || !nav.serviceWorker) return;
    ['pointerdown', 'pointermove', 'keydown', 'wheel'].forEach(function (name) {
      d.addEventListener(name, touched, { capture: true, passive: true });
    });
    d.addEventListener('visibilitychange', function () {
      var alone = Date.now() - touchedAt;
      touched();
      if (d.hidden) return;
      away = alone;
      setTimeout(function () { away = 0; }, BACK_MS);        // it is being read by now
      askNewest();
    });
    nav.serviceWorker.addEventListener('message', touched);    // a tapped alert: the page is about to show what it was about
    setInterval(askNewest, LOOK_MS);
  }

  /* ===== start (v2/boot.js start) ============================================================================ */

  /* One boot per document. Before anyone signs in, the two once-per-device settlements run (what of the sync state
     this build found under shared names is this app's own work; each person's waiting work to their own copy), for
     the reason v2/boot.js gives: Cache.scopeTo counts what the device still owes the server, and nothing may be
     sent before the copies are sorted. Then enter() with no argument reads the session from the token. */
  function start(h) {
    if (started) return Promise.resolve(S.user);
    started = true;
    if (h) setHooks(h);
    watchDevice();
    keepNew();
    var sy = sync();
    var settled = Promise.resolve();
    if (sy && typeof sy.settleOwn === 'function') {
      settled = settled.then(function () { return sy.settleOwn(); }).catch(function () { /* tried again at the next start */ });
    }
    if (sy && typeof sy.settleCopies === 'function') {
      settled = settled.then(function () {
        var ca = cache();
        return sy.settleCopies(ca && ca.KEEP_THROUGH_REBUILD);
      }).catch(function () { /* left where it was: the next start */ });
    }
    return settled.then(function () { return enter(); }).then(function (u) {
      var c = cache();
      setTimeout(function () { if (c) c.prune().catch(function () {}); }, PRUNE_DELAY_MS);
      return u;
    });
  }

  /* ===== Entering the app (v2/boot.js enter) ================================================================= */

  /* Called twice in a life: by start() with no argument (read the session from the token) and by the sign-in with
     the person it has just let in. `user` is passed in rather than read back because the device-PIN path has no
     token and a device that never synced has no `users` row for restore() to find.

     WHOSE REPLICA IS THIS? Asked here, answered before a single store is read (REV-AUTH F1: a shared yard phone
     once handed the next person the last person's rows). scopeTo seals the device synchronously and then spends
     time emptying stores, so it is STARTED here and AWAITED below: awaiting it in front of the first paint would
     be a white page on a Core 2 Duo. */
  function enter(user) {
    var first;
    if (user && user.id) { S.user = user; if (picsOwed() !== 'out') picsOwed(''); first = Promise.resolve({ user: user }); }
    else first = restore();
    return first.then(function (r) {
      reconnectStopped = false;
      picturesOut();
      if (!S.user) {
        if (r && r.expired) hooks.askPin(r.expired, 'ended');
        else hooks.askPin(null, null);
        return null;
      }
      var ch = cache();
      var scoping = (ch && ch.scopeTo && S.user.id) ? ch.scopeTo(S.user.id) : null;
      var was = moved(), F = pick('NextFleet');
      if (!user && was.who === S.user.id && Date.now() - was.at < LOOK_MS) {      // it loaded itself again just now: where it was
        S.route = was.route;
        if (F) F.show({ seg: was.seg });
      }
      hooks.draw({ route: true, entered: !!(user && user.id) });     // first paint: the frame, from the session alone
      wireSync();
      return Promise.resolve(scoping).then(function (out) {
        if (out && out.action === 'unscoped' && typeof console !== 'undefined' && console.error) {
          /* The fail-closed state, and it has to be loud: the device is sealed and every screen will be empty and
             marked stale until a reload. Deciding there was nothing to purge is the next person reading the last
             person's records. */
          console.error('[next] this device cannot be scoped to a person, so it reads nothing: ' + (out.why || 'reason unknown'));
        }
      }, function (e) {
        if (typeof console !== 'undefined' && console.error) console.error('[next] scope failed: ' + String(e && e.message));
      }).then(function () {
        var pa = pullApply(), c = cache();
        /* Only when somebody is signed in: a signed-out device used to read every first store into memory for a
           sign-in that reads users and meta itself. FIRST_STORES is v2/pullapply.js's list, not restated here. */
        if (c && pa && pa.FIRST_STORES && S.user) return c.load(pa.FIRST_STORES).catch(function () {});
      }).then(function () {
        redraw();
        var al = pick('NextAlerts');        // this phone's alerts are this person's, or nobody's; and a tapped one opens
        if (al && S.user) al.entered();
        return S.user;
      });
    });
  }

  /* ===== Signing out (v2/boot.js signOut) ==================================================================== */

  /* No document reload (a reload re-runs the whole boot on a Core 2 Duo to reach a screen that draws in one pass).
     `S.cache` goes with the session: the copies in it were read under the PREVIOUS person's entitlement, and
     leaving them in memory is the next person's screen drawn from rows their role may not see. The stores on disk
     stay (a sign-out is not a device wipe); the next Cache.load reads them under whoever signs in then, because
     enter() scopes the replica first.

     Their kept PIN comes off the device, as v1 and v2 do at a CHOSEN sign-out ("the kept passcode is removed",
     UX Sign-in D). Only here: expire() keeps it. The pad is the sign-in module's, so it is asked to forget
     (SignIn.forgetPin, when it has one); without one, the entry is removed from the same `creds` map v2/login.js
     keeps (an id -> PIN object in localStorage), which is where a sign-in that shares v2's key put it. */
  function forgetPin(id) {
    var L = signin();
    if (L && typeof L.forgetPin === 'function') { L.forgetPin(id); return; }
    try {
      var m = JSON.parse(root.localStorage.getItem('creds') || '{}');
      if (m && Object.prototype.hasOwnProperty.call(m, id)) { delete m[id]; root.localStorage.setItem('creds', JSON.stringify(m)); }
    } catch (e) { /* storage: removed at the next chosen sign-out */ }
  }

  /* THE PICTURES GO WITH THE PERSON: the pass that opens them, and what the browser kept of them. POST /photos/out takes
     both (saathi-next-photos-signed-in-ui.md 2). Asked, and nothing waits for it. What could not be asked, for want of a
     signal, stays owed on this device: asked again when the signal is back, at the next sign-in and at the next open; and
     after 4 seconds, 8, 16, up to 5 minutes, for a phone says "online" before anything gets through, and on the sign-in
     page nothing else asks the server.
       'out'      somebody signed out. Has somebody signed in since, their session goes along, and the pass is theirs.
       a session  that ran out while the app was shut. Only the server knows whether its login is still there: it was
                  deleted, or has another PIN, and the pictures go; it has only run its hours, and they stay for the same
                  person. No pull asks that from the sign-in page. */
  var OWED = 'nextPicturesOut', FIRST_WAIT_MS = 4000, LONGEST_WAIT_MS = 300000;
  var outTimer = null, outWait = FIRST_WAIT_MS;
  function picsOwed(what) {
    try {
      if (what === undefined) return root.localStorage.getItem(OWED) || '';
      if (what) root.localStorage.setItem(OWED, what); else root.localStorage.removeItem(OWED);
    } catch (e) { /* no storage: asked once, now */ }
    return what || '';
  }
  function tokenHere() {
    var s = sync(), names = (s && s.personNames) || ['v2Token'];
    try { return root.localStorage.getItem(names[0]) || ''; } catch (e) { return ''; }
  }
  function picturesOut(what) {
    what = what || picsOwed();
    if (!what) return;
    var session = what === 'out' ? (S.user ? tokenHere() : '') : what;
    function later() {
      if (outTimer || !picsOwed()) return;
      outTimer = setTimeout(function () { outTimer = null; picturesOut(); }, outWait);
      outWait = Math.min(outWait * 2, LONGEST_WAIT_MS);
    }
    try {
      root.fetch('/photos/out', { method: 'POST', keepalive: true, headers: session ? { Authorization: 'Bearer ' + session } : {} })
        .then(function (r) {
          if (!r || !r.ok) { later(); return; }
          outWait = FIRST_WAIT_MS;
          if (picsOwed() === what) picsOwed('');
        }, later);
    } catch (e) { later(); }
  }

  function signOut() {
    var s = sync();
    var was = S.user && S.user.id ? String(S.user.id) : '';
    var who = S.user;
    var role = S.user && S.user.role ? String(S.user.role) : '';
    /* before the session goes: the server is told under it. The next person gets none of this one's alerts, or notes. */
    var al = pick('NextAlerts'), mine = pick('NextMine');
    try { if (al) al.leaving(); } catch (e) { /* a sign-out goes through whatever they say */ }
    try { if (mine && mine.forget) mine.forget(); } catch (e) { /* as above */ }
    if (s && typeof s.logout === 'function') s.logout();
    if (s && typeof s.setActor === 'function') s.setActor('');      // the next person's work must not go out under this name
    profile('forgetSaid');
    S.user = null; S.cache = {}; S.route = null;
    picturesOut(picsOwed('out'));
    if (was) { try { forgetPin(was); } catch (e) { /* the old app's rule: tried at the next sign-out */ } }
    var c = cache();
    /* The copy stays, unless the role is on Cache.REMOVE_ON_SIGN_OUT and nothing of theirs exists only here. Not
       awaited: the pad is drawn at once. */
    if (was && c && typeof c.signedOut === 'function') Promise.resolve(c.signedOut(was, role)).catch(function () {});
    hooks.askPin(who, null);
    return true;
  }

  function setHooks(h) { for (var k in h) hooks[k] = h[k]; }

  var api = {
    S: S, hooks: hooks, setHooks: setHooks,
    start: start, enter: enter, signOut: signOut, expire: expire, redraw: redraw, refresh: refresh, replica: replica,
    restore: restore, editing: editing
  };

  /* v2's data modules reach `Boot` (v2/crewrv.js asks Boot.redraw when the server's review trace arrives), so the
     name has to answer. A page that is grey until then is drawn at once. People has its list, worst first, and the
     reviews put it in another order: that waits for a still hand, as anything that comes by itself. */
  function answered() {
    var d = root && root.document, grey = d && typeof d.querySelector === 'function' && d.querySelector('.k-sk');
    redraw(grey ? undefined : { arrived: true });
  }
  if (root && !root.Boot) root.Boot = { S: S, redraw: answered, replica: replica, enter: enter, signOut: signOut };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : this);
if (typeof module !== 'undefined' && module.exports) module.exports.S = S;
